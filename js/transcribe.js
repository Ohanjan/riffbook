// Audio to tab. Everything runs on this device: the recording is never uploaded.
// 1. Spotify's Basic Pitch model (Apache-2.0) finds the notes. Its decoding is ported below from
//    basic-pitch-ts (src/inference.ts and src/toMidi.ts, v1.0.1); the constants are copied from there.
// 2. The notes are fitted to a beat grid, then to strings and frets, and handed to the editor.
(() => {
  'use strict';

  // ---- Basic Pitch constants (from basic-pitch-ts) ----
  const AUDIO_SAMPLE_RATE = 22050;
  const FFT_HOP = 256;
  const ANNOTATIONS_FPS = Math.floor(AUDIO_SAMPLE_RATE / FFT_HOP);
  const AUDIO_WINDOW_LENGTH = 2;
  const AUDIO_N_SAMPLES = AUDIO_SAMPLE_RATE * AUDIO_WINDOW_LENGTH - FFT_HOP;
  const N_OVERLAPPING_FRAMES = 30;
  const N_OVERLAP_OVER_2 = Math.floor(N_OVERLAPPING_FRAMES / 2);
  const OVERLAP_LENGTH_FRAMES = N_OVERLAPPING_FRAMES * FFT_HOP;
  const HOP_SIZE = AUDIO_N_SAMPLES - OVERLAP_LENGTH_FRAMES;
  const ANNOT_N_FRAMES = ANNOTATIONS_FPS * AUDIO_WINDOW_LENGTH;
  const WINDOW_OFFSET = (FFT_HOP / AUDIO_SAMPLE_RATE) * (ANNOT_N_FRAMES - AUDIO_N_SAMPLES / FFT_HOP) + 0.0018;
  const MIDI_OFFSET = 21;
  const MAX_FREQ_IDX = 87;
  const OUT = { frames: 'Identity_1', onsets: 'Identity_2', contours: 'Identity' };

  const base = (document.currentScript && document.currentScript.src) ? new URL('../', document.currentScript.src).href : '';
  let tfLoad = null;
  let modelLoad = null;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = res; s.onerror = () => rej(new Error('The note finder couldn’t be loaded. Check your connection and try again.'));
      document.head.appendChild(s);
    });
  }
  async function getModel() {
    if (!tfLoad) {
      tfLoad = (async () => {
        if (!window.tf) await loadScript(base + 'vendor/tfjs/tf.min.js');
        try { await tf.setBackend('webgl'); } catch (e) { await tf.setBackend('cpu'); }
        await tf.ready();
      })();
      tfLoad.catch(() => { tfLoad = null; });
    }
    await tfLoad;
    if (!modelLoad) {
      modelLoad = tf.loadGraphModel(base + 'vendor/basic-pitch/model/model.json');
      modelLoad.catch(() => { modelLoad = null; });
    }
    return modelLoad;
  }

  // ---- audio ----
  async function decode(file) {
    const bytes = await file.arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, 44100);
    try { return await ctx.decodeAudioData(bytes); } catch (e) { throw new Error('This browser couldn’t read that audio file. Try an MP3 or WAV.'); }
  }
  // The chosen part, as mono at the model's sample rate.
  async function prepare(buffer, from, to) {
    const len = Math.max(1, Math.ceil((to - from) * AUDIO_SAMPLE_RATE));
    const ctx = new OfflineAudioContext(1, len, AUDIO_SAMPLE_RATE);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(0, from, to - from);
    const out = await ctx.startRendering();
    return out.getChannelData(0);
  }

  // ---- the model (port of BasicPitch.evaluateModel) ----
  async function runModel(audio, onProgress, cancelled) {
    const model = await getModel();
    const frames = [], onsets = [];
    const nOut = Math.floor(audio.length * (ANNOTATIONS_FPS / AUDIO_SAMPLE_RATE));
    // Overlapping 2-second windows, cut here the way tf.signal.frame(…, padEnd = true) would.
    // (Doing it in TensorFlow joins every window in one GPU step, which fails for long recordings.)
    const wav = new Float32Array(Math.floor(OVERLAP_LENGTH_FRAMES / 2) + audio.length);
    wav.set(audio, Math.floor(OVERLAP_LENGTH_FRAMES / 2));
    const starts = [];
    for (let st = 0; st < wav.length; st += HOP_SIZE) starts.push(st);
    {
      const n = starts.length;
      for (let i = 0; i < n; i++) {
        if (cancelled()) throw new Error('cancelled');
        onProgress(i / n);
        const win = new Float32Array(AUDIO_N_SAMPLES);
        win.set(wav.subarray(starts[i], Math.min(wav.length, starts[i] + AUDIO_N_SAMPLES)));
        const [fr, on] = tf.tidy(() => {
          const res = model.execute(tf.tensor3d(win, [1, AUDIO_N_SAMPLES, 1]), [OUT.frames, OUT.onsets]);
          return res.map((r) => {
            const cut = r.slice([0, N_OVERLAP_OVER_2, 0], [-1, r.shape[1] - 2 * N_OVERLAP_OVER_2, -1]);
            return cut.reshape([cut.shape[0] * cut.shape[1], cut.shape[2]]);
          });
        });
        const a = await fr.array(), b = await on.array();
        fr.dispose(); on.dispose();
        for (let k = 0; k < a.length && frames.length < nOut; k++) { frames.push(a[k]); onsets.push(b[k]); }
        if (frames.length >= nOut) break;
        await new Promise((r) => setTimeout(r, 0)); // let the page breathe
      }
      onProgress(1);
    }
    return { frames, onsets };
  }

  // ---- decoding (port of outputToNotesPoly and helpers) ----
  function globalMax(a) { let m = 0; for (const row of a) for (const v of row) if (v > m) m = v; return m; }
  function inferredOnsets(onsets, frames, nDiff = 2) {
    const W = frames[0].length, zero = new Array(W).fill(0);
    const diff = frames.map((row, r) => row.map((v, c) => {
      let m = Infinity;
      for (let n = 1; n <= nDiff; n++) { const prev = r - n >= 0 ? frames[r - n] : zero; m = Math.min(m, v - prev[c]); }
      return r < nDiff ? 0 : Math.max(m, 0);
    }));
    const oMax = globalMax(onsets), dMax = globalMax(diff) || 1;
    return onsets.map((row, r) => row.map((v, c) => Math.max(v, (oMax * diff[r][c]) / dMax)));
  }
  function toNotes(frames, onsets, o) {
    const onsetThresh = o.onsetThresh, frameThresh = o.frameThresh, minNoteLen = o.minNoteLen, energyTol = 11;
    const nFrames = frames.length;
    if (!nFrames) return [];
    // Constrain to the instrument's range.
    const lo = Math.max(0, o.minMidi - MIDI_OFFSET), hi = Math.min(88, o.maxMidi - MIDI_OFFSET + 1);
    for (const a of [frames, onsets]) for (const row of a) { row.fill(0, 0, lo); row.fill(0, hi); }
    const ons = o.inferOnsets === false ? onsets : inferredOnsets(onsets, frames);
    // Onset peaks (argrelmax over time, order 1) above the threshold, latest first.
    const starts = [];
    for (let c = 0; c < 88; c++) {
      for (let r = 0; r < nFrames; r++) {
        const v = ons[r][c];
        // The model is shy about the lowest strings (their overtones are louder), so they need less.
        if (v <= (c + MIDI_OFFSET < (o.lowBelow || 0) ? o.lowOnsetThresh : onsetThresh)) continue;
        if ((r > 0 && !(v > ons[r - 1][c])) || (r < nFrames - 1 && !(v > ons[r + 1][c]))) continue;
        starts.push([r, c]);
      }
    }
    starts.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const energy = frames.map((f) => f.slice());
    const notes = [];
    for (const [s, f] of starts) {
      if (s >= nFrames - 1) continue;
      let i = s + 1, k = 0;
      while (i < nFrames - 1 && k < energyTol) { k = energy[i][f] < frameThresh ? k + 1 : 0; i++; }
      i -= k;
      if (i - s <= minNoteLen) continue;
      for (let j = s; j < i; j++) { energy[j][f] = 0; if (f < MAX_FREQ_IDX) energy[j][f + 1] = 0; if (f > 0) energy[j][f - 1] = 0; }
      let amp = 0; for (let j = s; j < i; j++) amp += frames[j][f];
      notes.push({ start: s, dur: i - s, pitch: f + MIDI_OFFSET, amp: amp / (i - s) });
    }
    // Melodia trick: pick up held notes whose start was missed.
    for (let guard = 0; guard < (o.melodia === false ? 0 : 5000); guard++) {
      let best = 0, bi = 0, bf = 0;
      for (let r = 0; r < nFrames; r++) { const row = energy[r]; for (let c = 0; c < 88; c++) if (row[c] > best) { best = row[c]; bi = r; bf = c; } }
      if (best <= frameThresh) break;
      energy[bi][bf] = 0;
      const clear = (r) => { energy[r][bf] = 0; if (bf < MAX_FREQ_IDX) energy[r][bf + 1] = 0; if (bf > 0) energy[r][bf - 1] = 0; };
      let i = bi + 1, k = 0;
      while (i < nFrames - 1 && k < energyTol) { k = energy[i][bf] < frameThresh ? k + 1 : 0; clear(i); i++; }
      const iEnd = i - 1 - k;
      i = bi - 1; k = 0;
      while (i > 0 && k < energyTol) { k = energy[i][bf] < frameThresh ? k + 1 : 0; clear(i); i--; }
      const iStart = i + 1 + k;
      if (iEnd - iStart <= minNoteLen) continue;
      let amp = 0; for (let j = iStart; j < iEnd; j++) amp += frames[j][bf];
      notes.push({ start: iStart, dur: iEnd - iStart, pitch: bf + MIDI_OFFSET, amp: amp / (iEnd - iStart) });
    }
    const time = (fr) => (fr * FFT_HOP) / AUDIO_SAMPLE_RATE - WINDOW_OFFSET * Math.floor(fr / ANNOT_N_FRAMES);
    return notes.map((n) => ({ t: time(n.start), d: time(n.start + n.dur) - time(n.start), p: n.pitch, a: n.amp })).sort((a, b) => a.t - b.t || a.p - b.p);
  }

  // Under distortion the model hears every note of a power chord start, but some fade too fast to
  // count as notes. Where a found note has a strong start a fifth or an octave away at the same
  // moment, add that note too.
  function completeChords(notes, frames, onsets, o) {
    if (!o.complete) return notes;
    const fps = AUDIO_SAMPLE_RATE / FFT_HOP, out = notes.slice();
    const have = (p, t) => out.some((n) => n.p === p && Math.abs(n.t - t) < 0.06);
    for (const n of notes) {
      for (const k of [-7, 5, 12, -12, 7, -5]) {
        const p = n.p + k, c = p - MIDI_OFFSET;
        if (c < 0 || c > MAX_FREQ_IDX || p < o.minMidi || p > o.maxMidi || have(p, n.t)) continue;
        const i = Math.round(n.t * fps);
        let on = 0, fr = 0, cnt = 0;
        for (let j = Math.max(0, i - 3); j <= i + 3 && j < onsets.length; j++) on = Math.max(on, onsets[j][c]);
        for (let j = i; j < i + 8 && j < frames.length; j++) { fr += frames[j][c]; cnt++; }
        if (on > o.completeOnset && cnt && fr / cnt > o.completeFrame) out.push({ t: n.t, d: n.d, p, a: Math.min(n.a, fr / cnt) });
      }
    }
    return out.sort((a, b) => a.t - b.t || a.p - b.p);
  }

  // Tremolo picking: one pitch held while it is picked again and again, fast. The note finder sees
  // each pick as a note too short to count, so most of them were lost. Find those runs in the raw
  // activations and turn each into one long note that remembers how fast it was picked.
  const timeOf = (fr) => (fr * FFT_HOP) / AUDIO_SAMPLE_RATE - WINDOW_OFFSET * Math.floor(fr / ANNOT_N_FRAMES);
  function tremolos(notes, frames, onsets, o) {
    if (!o.tremolo || !frames.length) return notes;
    const fps = AUDIO_SAMPLE_RATE / FFT_HOP, n = frames.length, out = [];
    const lo = Math.max(0, o.minMidi - MIDI_OFFSET), hi = Math.min(88, o.maxMidi - MIDI_OFFSET + 1);
    for (let c = lo; c < hi; c++) {
      let r = 0;
      while (r < n) {
        if (frames[r][c] < o.tremFrame) { r++; continue; }
        // The run lasts while the pitch sounds, allowing the short dips between picks.
        let end = r, gap = 0, i = r;
        while (i < n && gap <= 4) { if (frames[i][c] >= o.tremFrame) { end = i; gap = 0; } else gap++; i++; }
        const s = r;
        r = end + 1;
        if (end - s < o.tremMinLen * fps) continue;
        const peaks = [], heights = [];
        for (let j = Math.max(1, s - 3); j <= end && j < n - 1; j++) {
          const v = onsets[j][c];
          if (v > o.tremOnset && v >= onsets[j - 1][c] && v > onsets[j + 1][c]) { peaks.push(j); heights.push(v); }
        }
        if (peaks.length < 4) continue;
        const gaps = peaks.slice(1).map((p, k) => p - peaks[k]).sort((a, b) => a - b);
        const med = gaps[gaps.length >> 1];
        // Between about 6 and 28 picks a second, and picked all the way through.
        if (med < 3 || med > 15 || peaks.length < (0.6 * (end - s)) / med) continue;
        let amp = 0;
        for (let j = s; j <= end; j++) amp += frames[j][c];
        heights.sort((a, b) => a - b);
        out.push({
          t: timeOf(s), d: timeOf(end + 1) - timeOf(s), p: c + MIDI_OFFSET, a: amp / (end - s + 1), tr: fps / med,
          h: heights[heights.length >> 1], // how sharp the picks are
          ir: (gaps[Math.floor(gaps.length * 0.75)] - gaps[Math.floor(gaps.length * 0.25)]) / med, // how unevenly they come
        });
      }
    }
    // Distortion makes a held chord flutter in a way that looks a little like picking, so it only
    // counts where the runs around it, together, have sharp and even picks.
    const mid = (a) => { const x = a.slice().sort((p, q) => p - q); return x[x.length >> 1]; };
    const real = out.filter((x) => {
      const near = out.filter((y) => y.t < x.t + x.d + o.tremNear && y.t + y.d > x.t - o.tremNear);
      return near.length >= 4 && mid(near.map((y) => y.h)) >= o.tremSharp && mid(near.map((y) => y.ir)) <= o.tremEven;
    });
    out.length = 0;
    real.forEach((x) => { delete x.h; delete x.ir; out.push(x); });
    if (!out.length) return notes;
    const inside = (m) => out.some((x) => x.p === m.p && m.t >= x.t - 0.05 && m.t < x.t + x.d);
    return notes.filter((m) => !inside(m)).concat(out).sort((a, b) => a.t - b.t || a.p - b.p);
  }

  // ---- from notes to a tab ----
  // A plucked string also sounds an octave, an octave and a fifth, two octaves… above itself, and the
  // model often reports those as notes. Drop a note that sits on one of those steps above a note
  // starting with it, unless it is clearly louder, or it is the octave of a power chord.
  const OVERTONES = [12, 19, 24, 28, 31, 36];
  function dropOvertones(notes, o) {
    return notes.filter((n) => !notes.some((m) => {
      if (m === n || Math.abs(m.t - n.t) > 0.06) return false;
      const k = n.p - m.p;
      if (!OVERTONES.includes(k)) return false;
      if (k === 12 && notes.some((x) => x.p === m.p + 7 && Math.abs(x.t - m.t) < 0.06)) return false;
      const ratio = m.p < 48 ? o.lowRatio : o.ratio;
      return n.a < m.a * ratio;
    }));
  }

  // Notes that start together (within a pick stroke) are one chord.
  function chords(notes, o) {
    const groups = [];
    for (const n of notes) {
      const g = groups[groups.length - 1];
      // The strings of a tremolo-picked chord are found a little apart, so they get more room.
      if (g && n.t - g.t < (n.tr || g.tr ? 0.08 : 0.04)) { g.notes.push(n); if (n.tr) g.tr = Math.max(g.tr, n.tr); }
      else groups.push({ t: n.t, notes: [n], tr: n.tr || 0 });
    }
    for (const g of groups) {
      // One note per pitch.
      const byP = new Map();
      for (const n of g.notes) { const x = byP.get(n.p); if (!x || n.a > x.a) byP.set(n.p, n); }
      let ns = [...byP.values()].sort((a, b) => a.p - b.p);
      if (o.distorted && ns.length > 1) {
        // Distortion adds overtones the model hears as notes: keep the root, its fifth and octave, and
        // a third or a high fifth only when it is clearly there.
        const root = ns[0].p;
        const chord = ns.filter((n) => {
          const k = n.p - root;
          return [0, 5, 7, 12].includes(k) || ([3, 4, 15, 16, 19].includes(k) && n.a > 0.3) || (k < 12 && n.a > 0.5);
        }).slice(0, 4);
        ns = chord;
      }
      g.notes = ns.slice(0, o.tuning.length);
      g.a = g.notes.reduce((s, n) => s + n.a, 0);
    }
    return groups.filter((g) => g.notes.length);
  }

  // Tempo from how the note starts repeat (autocorrelation, leaning towards 120 BPM).
  function findTempo(groups, length) {
    const fps = 100, n = Math.ceil(length * fps) + 1, env = new Float32Array(n);
    for (const g of groups) { const i = Math.round(g.t * fps); for (let k = -2; k <= 2; k++) if (i + k >= 0 && i + k < n) env[i + k] += g.a * Math.exp(-(k * k) / 2); }
    const ac = (lag) => { const l0 = Math.floor(lag), fr = lag - l0; let s = 0; for (let i = 0; i + l0 + 1 < n; i++) s += env[i] * (env[i + l0] * (1 - fr) + env[i + l0 + 1] * fr); return s; };
    let best = 120, bestScore = -1;
    for (let bpm = 60; bpm <= 200; bpm += 0.5) {
      const lag = (60 / bpm) * fps;
      const prior = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
      const score = (ac(lag) + 0.5 * ac(lag / 2) + 0.25 * ac(lag * 2)) * prior;
      if (score > bestScore) { bestScore = score; best = bpm; }
    }
    // Halves and doubles fit the same notes; keep it where tabs are easy to read.
    while (best < 80) best *= 2;
    while (best > 180) best /= 2;
    return Math.round(best);
  }

  // Every fret a pitch can be played at, on every string.
  function places(p, tuning, maxFret) {
    const out = [];
    tuning.forEach((open, row) => { const f = p - open; if (f >= 0 && f <= maxFret) out.push({ row, f }); });
    return out;
  }
  // Choose strings and frets for the whole run at once, keeping the hand where it can reach.
  function fingering(events, tuning, maxFret, w = {}) {
    const posW = w.posW == null ? 0.15 : w.posW, moveW = w.moveW == null ? 1.2 : w.moveW, shapeW = w.shapeW == null ? 1.5 : w.shapeW;
    const combosOf = (pitches) => {
      let combos = [[]];
      pitches.forEach((p) => {
        const next = [];
        for (const c of combos) for (const pl of places(p, tuning, maxFret)) if (!c.some((x) => x.row === pl.row)) next.push([...c, pl]);
        combos = next.slice(0, 400);
      });
      return combos;
    };
    const options = events.map((ev) => {
      // If a chord can't be fingered, drop its highest notes until it can.
      let ps = ev.pitches.slice(), combos = combosOf(ps);
      while (!combos.length && ps.length > 1) { ps = ps.slice(0, -1); combos = combosOf(ps); }
      if (!combos.length) combos = [[]];
      return combos.map((c) => {
        const fretted = c.filter((x) => x.f > 0).map((x) => x.f);
        const lo = fretted.length ? Math.min(...fretted) : 0, hi = fretted.length ? Math.max(...fretted) : 0;
        const span = hi - lo;
        const pos = fretted.length ? fretted.reduce((s, f) => s + f, 0) / fretted.length : null;
        const low = c.length > 1 ? Math.max(...c.map((x) => x.row)) : null; // a chord's lowest string
        // A chord that skips a string in the middle has to mute it; strummed chords avoid that.
        const gaps = c.length > 1 ? (low - Math.min(...c.map((x) => x.row)) + 1 - c.length) : 0;
        return { c, pos, low, own: (span > 4 ? 10 * (span - 4) : span * 0.5) + (pos || 0) * posW + gaps * 2 };
      }).sort((a, b) => a.own - b.own).slice(0, 40);
    });
    // Dynamic programming over the choices: own cost plus hand movement.
    let prev = options[0].map((o) => ({ cost: o.own, pos: o.pos, low: o.low, back: -1 }));
    const trail = [prev];
    for (let i = 1; i < options.length; i++) {
      const cur = options[i].map((o) => {
        let best = Infinity, bk = 0;
        prev.forEach((p, j) => {
          const move = o.pos == null || p.pos == null ? 0 : Math.abs(o.pos - p.pos);
          // Chords that follow each other keep their shape on the same string, like a power chord sliding.
          const shape = o.low != null && p.low != null && o.low !== p.low ? shapeW : 0;
          const c = p.cost + o.own + move * moveW + shape;
          if (c < best) { best = c; bk = j; }
        });
        const lastPos = o.pos == null ? prev[bk].pos : o.pos;
        return { cost: best, pos: lastPos, low: o.low == null ? prev[bk].low : o.low, back: bk };
      });
      trail.push(cur);
      prev = cur;
    }
    let k = prev.reduce((bi, x, j) => (x.cost < prev[bi].cost ? j : bi), 0);
    const out = new Array(options.length);
    for (let i = options.length - 1; i >= 0; i--) { out[i] = options[i][k].c; k = trail[i][k].back; }
    return out;
  }

  const PIECES = [[16, 1, 0], [12, 2, 1], [8, 2, 0], [6, 4, 1], [4, 4, 0], [3, 8, 1], [2, 8, 0], [1, 16, 0]];
  // Split a run of sixteenths into note lengths, largest first, none longer than max.
  function split(len, max = 16) {
    const out = [];
    while (len > 0) { const p = PIECES.find((x) => x[0] <= len && x[0] <= max); out.push(p); len -= p[0]; }
    return out;
  }

  // Tunings to try when the person leaves it to us, by the lowest string.
  const AUTO_TUNINGS = [[64, 59, 55, 50, 45, 40], [63, 58, 54, 49, 44, 39], [64, 59, 55, 50, 45, 38], [62, 57, 53, 48, 43, 36], [61, 56, 52, 47, 42, 35]];
  // The guitar's lowest string: the lowest note that is played as the root of a chord, with its fifth
  // above it or the bass an octave under it.
  function findTuning(notes) {
    const score = {};
    const near = (n, k) => notes.some((m) => m.p === n.p + k && m.t < n.t + n.d && m.t + m.d > n.t);
    for (const n of notes) {
      if (n.p >= 33 && n.p <= 45 && (near(n, 7) || near(n, -12) || near(n, -24))) score[n.p] = (score[n.p] || 0) + n.d * n.a;
    }
    const max = Math.max(0, ...Object.values(score));
    if (!max) return AUTO_TUNINGS[0].slice();
    const low = Math.min(...Object.keys(score).map(Number).filter((p) => score[p] >= max * 0.15));
    return (AUTO_TUNINGS.find((t) => t[t.length - 1] <= low) || AUTO_TUNINGS[AUTO_TUNINGS.length - 1]).slice();
  }
  function bassTuning(notes) {
    const ps = notes.map((n) => n.p).sort((a, b) => a - b);
    const low = ps.length ? ps[Math.floor(ps.length * 0.03)] : 28;
    return low >= 28 ? [43, 38, 33, 28] : low >= 26 ? [43, 38, 33, 26] : [43, 38, 33, 28, 23];
  }
  // The strings of a tremolo-picked chord start and stop a little apart, so taken one by one they
  // read like an arpeggio. Cut the tremolo into stretches where the part's lowest note (its highest,
  // for a melody) stays the same, and make each stretch one chord of the notes heard through most of it.
  function tremoloBlocks(notes, o) {
    const trem = notes.filter((n) => n.tr);
    if (!trem.length) return notes;
    const step = 0.02, t0 = Math.min(...trem.map((n) => n.t)), t1 = Math.max(...trem.map((n) => n.t + n.d));
    const runs = [];
    for (let t = t0; t < t1; t += step) {
      let key = null;
      for (const n of trem) if (n.t <= t && n.t + n.d > t && (key == null || (o.top ? n.p > key : n.p < key))) key = n.p;
      const last = runs[runs.length - 1];
      if (last && last.key === key) last.end = t + step;
      else runs.push({ key, start: t, end: t + step });
    }
    // A blip shorter than a pick or two belongs to what is around it.
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.key != null && r.end - r.start < 0.15 && runs.length > 1) {
        const into = runs[i - 1] && runs[i - 1].key != null ? runs[i - 1] : runs[i + 1] && runs[i + 1].key != null ? runs[i + 1] : null;
        if (into) { into.start = Math.min(into.start, r.start); into.end = Math.max(into.end, r.end); runs.splice(i, 1); i = Math.max(-1, i - 2); }
      }
    }
    const blocks = [];
    for (const r of runs) {
      const last = blocks[blocks.length - 1];
      if (r.key == null) continue;
      if (last && last.key === r.key && r.start - last.end < 0.03) { last.end = r.end; continue; }
      blocks.push({ ...r });
    }
    const out = [];
    for (const b of blocks) {
      const len = b.end - b.start;
      if (len < 0.12) continue;
      const over = (n) => Math.max(0, Math.min(n.t + n.d, b.end) - Math.max(n.t, b.start));
      let members = trem.filter((n) => over(n) >= Math.min(0.3, len * 0.4) || n.p === b.key && over(n) > 0);
      if (o.single) members = members.filter((n) => n.p === b.key);
      const byP = new Map();
      for (const n of members) { const x = byP.get(n.p); if (!x || over(n) > over(x)) byP.set(n.p, n); }
      const rates = members.map((n) => n.tr).sort((x, y) => x - y);
      const tr = rates[rates.length >> 1];
      for (const n of byP.values()) out.push({ t: b.start, d: len, p: n.p, a: n.a, tr });
    }
    // Plain notes starting inside a tremolo stretch are its own strings ringing over; they would cut it short.
    const covered = (m) => out.some((x) => m.t >= x.t - 0.05 && m.t < x.t + x.d - 0.05);
    return notes.filter((m) => !m.tr && !covered(m)).concat(out).sort((x, y) => x.t - y.t || x.p - y.p);
  }
  const rests = (len) => split(len).map(([, d, dots]) => (dots ? { d, notes: {}, dots: 1 } : { d, notes: {} }));

  function toSong(notes, o) {
    const maxFret = 22;
    const tuning = o.tuning ? o.tuning.slice() : findTuning(notes);
    const gLow = Math.min(...tuning), gHigh = Math.max(...tuning) + maxFret;
    const inRange = (n, a, b) => n.p >= a && n.p <= b && n.a >= o.minAmp;
    // Notes under the guitar's lowest string are the bass. Overtones are only looked for inside each
    // part: a guitar chord an octave over the bass is real, not the bass ringing.
    const gNotes = dropOvertones(notes.filter((n) => inRange(n, gLow, gHigh)), o);
    const bNotes = o.split ? dropOvertones(notes.filter((n) => inRange(n, 23, gLow - 1)), o) : [];
    // Under distortion, a note well above the chord that is sounding when it starts (and not one of
    // that chord's own notes) is a second guitar playing a melody over it.
    let rNotes = gNotes, lNotes = [];
    if (o.split && o.distorted) {
      rNotes = [];
      for (const n of gNotes) {
        let low = n.p;
        for (const m of gNotes) if (m.p < low && m.t <= n.t + 0.04 && m.t + m.d > n.t) low = m.p;
        const k = n.p - low;
        (k > 12 && ![15, 16, 19, 24].includes(k) ? lNotes : rNotes).push(n);
      }
    }
    rNotes = tremoloBlocks(rNotes, {});
    lNotes = tremoloBlocks(lNotes, { top: true, single: true });
    let lGroups = lNotes.length ? chords(lNotes, { ...o, distorted: false, tuning }).map((g) => ({ ...g, notes: g.notes.slice(-1) })) : [];
    if (lGroups.length < 6) { rNotes = tremoloBlocks(gNotes, {}); lGroups = []; }
    const groups = chords(rNotes, { ...o, tuning });
    const bTuning = bassTuning(bNotes);
    const bGroups = chords(tremoloBlocks(bNotes, { single: true }), { ...o, distorted: false, tuning: bTuning }).map((g) => ({ ...g, notes: g.notes.slice(0, 1) }));
    const parts = [
      { name: o.split ? 'Guitar' : '', inst: o.sound === 'acoustic' ? 'acoustic' : 'electric', tuning, groups },
      { name: 'Lead guitar', inst: 'electric', tuning, groups: lGroups },
      // Not just "Bass": the editor reads a bare instrument name as no name at all.
      { name: 'Bass (low notes)', inst: 'bass', tuning: bTuning, groups: bGroups },
    ].filter((p, k) => k === 0 || p.groups.length >= 4);
    if (parts.length > 1 && parts[1].name === 'Lead guitar') parts[0].name = 'Rhythm guitar';
    const all = parts.flatMap((p) => p.groups).sort((x, y) => x.t - y.t);
    if (!all.length) return null;
    const bpm = o.bpm || findTempo(all, o.length);
    const s16 = 60 / bpm / 4;
    // The grid's offset that lands the most notes on sixteenths.
    let phase = 0, bestErr = Infinity;
    for (let k = 0; k < 24; k++) {
      const ph = (k / 24) * s16;
      let err = 0; for (const g of all) { const x = (g.t - ph) / s16; err += g.a * (x - Math.round(x)) ** 2; }
      if (err < bestErr) { bestErr = err; phase = ph; }
    }
    // Snap to sixteenths; notes landing on the same one join.
    parts.forEach((part) => {
      const strings = part.tuning.length, events = [];
      for (const g of part.groups) {
        const slot = Math.round((g.t - phase) / s16);
        const end = Math.max(...g.notes.map((n) => n.t + n.d));
        const last = events[events.length - 1];
        if (last && last.slot === slot) {
          g.notes.forEach((n) => { if (!last.pitches.includes(n.p) && last.pitches.length < strings) last.pitches.push(n.p); });
          last.end = Math.max(last.end, end); last.a += g.a; last.tr = Math.max(last.tr, g.tr || 0);
        } else events.push({ slot, pitches: g.notes.map((n) => n.p), end, a: g.a, tr: g.tr || 0 });
      }
      events.forEach((e) => e.pitches.sort((x, y) => x - y));
      part.events = events;
    });
    // Where the bar lines fall: the pickup that puts the strongest notes on the beats.
    const BAR = (o.beats || 4) * 4; // sixteenths in a bar
    const first = Math.min(...parts.filter((p) => p.events.length).map((p) => p.events[0].slot));
    const lead = parts[0].events.length ? parts[0].events : parts.flatMap((p) => p.events);
    let pad = 0, padScore = -1;
    for (let p = 0; p < BAR; p++) {
      let sc = 0;
      for (const e of lead) { const x = (e.slot - first + p) % BAR; sc += e.a * (x === 0 ? 3 : x % 4 === 0 ? 1.2 : x % 2 === 0 ? 0.3 : 0); }
      if (sc > padScore + 1e-9) { padScore = sc; pad = p; }
    }
    // Each part is laid out on the same grid: the note, held with ties while it rings, then rests
    // up to the next one. Tremolo-picked notes are picked again in every piece instead of tied.
    parts.forEach((part) => {
      const events = part.events;
      events.forEach((e) => { e.slot = e.slot - first + pad; });
      const frets = fingering(events, part.tuning, maxFret, o);
      const timeline = [];
      if (events.length && events[0].slot > 0) timeline.push({ from: 0, len: events[0].slot, notes: null });
      events.forEach((e, i) => {
        const startT = (e.slot - pad + first) * s16 + phase;
        const held = Math.max(1, Math.round((e.end - startT) / s16));
        const gap = i + 1 < events.length ? Math.max(1, events[i + 1].slot - e.slot) : Math.min(16, held);
        const ring = Math.min(gap, held);
        const notes = {};
        (frets[i] || []).forEach((x) => { notes[x.row] = { f: x.f }; });
        const per = e.tr * s16; // picks in a sixteenth
        const tp = e.tr ? (per >= 1.5 ? 32 : per >= 0.75 ? 16 : 8) : 0;
        if (!tp && o.distorted && part.inst !== 'bass' && ring <= 2 && gap <= 2 && Object.keys(notes).length) Object.values(notes).forEach((n) => { n.pm = 1; });
        timeline.push({ from: e.slot, len: ring, notes, tp });
        if (gap > ring) timeline.push({ from: e.slot + ring, len: gap - ring, notes: null });
      });
      const bars = [];
      const beatAt = (slot) => { const b = Math.floor(slot / BAR); while (bars.length <= b) bars.push([]); return bars[b]; };
      for (const seg of timeline) {
        let at = seg.from, left = seg.len, firstPiece = true;
        while (left > 0) {
          const room = BAR - (at % BAR), take = Math.min(left, room);
          // A note can carry at most three tremolo marks, each halving its length: thirty-seconds fit
          // on a quarter note at most, sixteenths on a half.
          for (const [len, d, dots] of split(take, seg.tp === 32 ? 4 : seg.tp === 16 ? 8 : 16)) {
            let notes = {};
            const hasNotes = seg.notes && Object.keys(seg.notes).length;
            if (seg.notes) {
              if (firstPiece) notes = seg.notes;
              else notes = Object.fromEntries(Object.entries(seg.notes).map(([r, n]) => [r, seg.tp ? { ...n } : { f: n.f, t: 1 }]));
              firstPiece = false;
            }
            const bt = { d, notes };
            if (dots) bt.dots = 1;
            if (seg.tp && hasNotes && seg.tp > d) bt.tp = seg.tp;
            beatAt(at).push(bt);
            at += len;
          }
          left -= take;
        }
      }
      part.bars = bars;
    });
    const nBars = Math.max(1, ...parts.map((p) => p.bars.length));
    const fill = (beats) => {
      const used = (beats || []).reduce((s, b) => s + (16 / b.d) * (b.dots ? 1.5 : 1), 0);
      return (beats || []).concat(rests(BAR - Math.round(used)));
    };
    const ids = parts.map((p, k) => `l${k}`);
    const bars = [];
    for (let i = 0; i < nBars; i++) {
      const bar = { ts: i ? null : [BAR / 4, 4], tempo: null, section: '', beats: fill(parts[0].bars[i]) };
      if (parts.length > 1) bar.other = Object.fromEntries(parts.slice(1).map((p, k) => [ids[k + 1], fill(p.bars[i])]));
      bars.push(bar);
    }
    const layers = parts.length > 1
      ? parts.map((p, k) => (k === 0 ? { id: 'l0', name: p.name } : { id: ids[k], name: p.name, inst: p.inst, tuning: p.tuning.slice(), capo: 0 }))
      : [{ id: 'l0', name: '' }];
    return {
      bpm,
      tuning,
      parts: parts.map((p) => p.name || 'Guitar'),
      notes: parts.reduce((s, p) => s + p.events.reduce((t, e) => t + e.pitches.length, 0), 0),
      song: {
        title: o.title || 'Untitled', artist: o.artist || '', tempo: bpm,
        inst: parts[0].inst,
        tone: (() => { const t = { ...(window.RBTone ? RBTone.DEFAULT : {}), drive: o.distorted ? 'lead' : 'clean' }; delete t.inst; return t; })(),
        tuning: tuning.slice(), capo: 0, bars, layers, active: 0,
      },
    };
  }

  // The settings the model and the clean-up use, tuned by transcribing the Lectern lessons rendered
  // clean and through the Metal amp and comparing with their tabs. Distortion needs a firmer hand.
  function settings(o) {
    return {
      onsetThresh: 0.6,
      frameThresh: o.distorted ? 0.35 : 0.3,
      minNoteLen: 11, // ~128 ms, Basic Pitch's own default
      inferOnsets: false, // extra starts guessed from loudness jumps were mostly ringing strings
      melodia: false, // and the second pass mostly found overtones
      lowBelow: o.distorted ? 0 : 48, // under a clean tone, the lowest notes get a lower bar
      lowOnsetThresh: 0.45,
      ratio: 1.3, lowRatio: o.distorted ? 1.3 : 2,
      complete: !!o.distorted, completeOnset: 0.55, completeFrame: 0.15, // fill in power chords
      minAmp: 0,
      tremolo: true, tremFrame: 0.2, tremOnset: 0.3, tremMinLen: 0.3, tremSharp: 0.44, tremEven: 0.7, tremNear: 4, // tremolo picking: runs of fast picks on one held pitch
    };
  }

  // Turn a part of an audio file into a song the editor can open.
  async function transcribe(buffer, o, onProgress, cancelled) {
    const from = Math.max(0, o.from || 0), to = Math.min(buffer.duration, o.to || buffer.duration);
    if (to - from < 1) throw new Error('Pick at least a second of the recording.');
    onProgress('Getting the note finder ready', 0);
    await getModel();
    onProgress('Listening', 0);
    const audio = await prepare(buffer, from, to);
    let out;
    try { out = await runModel(audio, (p) => onProgress('Listening', p), cancelled); }
    catch (e) {
      // If the graphics card gives up partway (it happens on some machines), run on the processor instead.
      if (e.message === 'cancelled' || tf.getBackend() === 'cpu') throw e;
      await tf.setBackend('cpu');
      out = await runModel(audio, (p) => onProgress('Listening (slower)', p), cancelled);
    }
    const { frames, onsets } = out;
    onProgress('Writing the tab', 1);
    await new Promise((r) => setTimeout(r, 0));
    const st = settings(o);
    const tun = o.tuning || AUTO_TUNINGS[0];
    // Listen down to a five-string bass's low B when the bass gets its own layer or the tuning is to be found.
    const range = { minMidi: o.split || !o.tuning ? 23 : Math.min(...tun), maxMidi: Math.max(...tun) + 22 };
    const found = toNotes(frames.map((r) => r.slice()), onsets.map((r) => r.slice()), { ...st, ...range });
    const notes = tremolos(completeChords(found, frames, onsets, { ...st, ...range }), frames, onsets, { ...st, ...range });
    const res = toSong(notes, { ...o, ...st, length: to - from });
    if (!res) throw new Error('No guitar notes were found in that part. Try a part where the guitar is clearer.');
    res.raw = notes;
    return res;
  }

  window.RBTranscribe = { decode, transcribe, toSong, settings, getModel, prepare, runModel, toNotes, dropOvertones, completeChords, tremolos, findTuning };
})();
