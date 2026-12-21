// The tab editor: type frets into a grid or click a fretboard, and the score is redrawn underneath as you go.
// The editor keeps its own plain model of the song and writes alphaTex from it; the player only ever sees that text.
(() => {
  'use strict';

  const WHOLE = 3840; // ticks in a whole note, the same scale alphaTab uses
  const MAX_FRET = 24;
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const DURS = [1, 2, 4, 8, 16, 32];
  const DUR_NAME = { 1: 'Whole', 2: 'Half', 4: 'Quarter', 8: 'Eighth', 16: 'Sixteenth', 32: 'Thirty-second' };
  const STD6 = [
    { id: 'std', name: 'Standard', t: [64, 59, 55, 50, 45, 40] },
    { id: 'dropd', name: 'Drop D', t: [64, 59, 55, 50, 45, 38] },
    { id: 'eb', name: 'E flat standard', t: [63, 58, 54, 49, 44, 39] },
    { id: 'd', name: 'D standard', t: [62, 57, 53, 48, 43, 38] },
    { id: 'dropc', name: 'Drop C', t: [62, 57, 53, 48, 43, 36] },
    { id: 'c', name: 'C standard', t: [60, 55, 51, 46, 41, 36] },
    { id: 'dropb', name: 'Drop B', t: [61, 56, 52, 47, 42, 35] },
    { id: 'dadgad', name: 'DADGAD', t: [62, 57, 55, 50, 45, 38] },
    { id: 'openg', name: 'Open G', t: [62, 59, 55, 50, 43, 38] },
    { id: 'opend', name: 'Open D', t: [62, 57, 54, 50, 45, 38] },
  ];
  // Tunings by number of strings, high string first.
  const TUNINGS = {
    6: STD6,
    7: [
      { id: 'std7', name: 'Standard', t: [64, 59, 55, 50, 45, 40, 35] },
      { id: 'dropa7', name: 'Drop A', t: [64, 59, 55, 50, 45, 40, 33] },
      { id: 'a7', name: 'A standard', t: [62, 57, 53, 48, 43, 38, 33] },
    ],
    8: [
      { id: 'std8', name: 'Standard', t: [64, 59, 55, 50, 45, 40, 35, 30] },
      { id: 'drope8', name: 'Drop E', t: [64, 59, 55, 50, 45, 40, 35, 28] },
    ],
    4: [{ id: 'bass', name: 'Bass standard', t: [43, 38, 33, 28] }, { id: 'dropdbass', name: 'Bass drop D', t: [43, 38, 33, 26] }],
    5: [{ id: 'bass5', name: '5-string bass', t: [43, 38, 33, 28, 23] }],
  };
  const findTuning = (t) => (TUNINGS[t.length] || []).find((x) => x.t.join() === t.join());
  const INST = { acoustic: 'Acoustic guitar', electric: 'Electric guitar', bass: 'Bass' };
  const DRIVE_PROG = { clean: 'electricguitarclean', crunch: 'overdrivenguitar', lead: 'distortionguitar', metal: 'distortionguitar' };
  const baseTone = () => { const t = { ...(window.RBTone ? RBTone.DEFAULT : { drive: 'clean', gain: 5, bass: 5, mid: 5, treble: 5, reverb: 2, nylon: false }) }; delete t.inst; return t; };
  function soundOf(song) {
    if (song.inst === 'acoustic') return song.tone.nylon ? 'acousticguitarnylon' : 'acousticguitarsteel';
    if (song.inst === 'bass') return 'electricbassfinger';
    return DRIVE_PROG[song.tone.drive] || 'electricguitarclean';
  }
  // The tone settings that go with the tab (and to the amp while playing). There is one amp for the
  // whole song, since it sits on the synth's mixed output; it follows the first layer's instrument.
  const toneOf = (song) => ({ inst: song.layers && song.active > 0 ? song.layers[0].inst : song.inst, ...song.tone });
  // Older drafts and tabs only had a sound name; work out the instrument from it.
  function normalize(song) {
    if (!song.tone) song.tone = baseTone();
    song.tone = { ...baseTone(), ...song.tone };
    delete song.tone.inst;
    if (!song.inst) {
      const snd = song.sound || '';
      song.inst = /bass/.test(snd) || (song.tuning.length <= 5 && song.tuning[0] < 50) ? 'bass' : /acoustic/.test(snd) ? 'acoustic' : 'electric';
      if (snd === 'acousticguitarnylon') song.tone.nylon = true;
      if (snd === 'overdrivenguitar') song.tone.drive = 'crunch';
      if (snd === 'distortionguitar') song.tone.drive = 'lead';
    }
    delete song.sound;
    return ensureLayers(song);
  }

  // Note effects: the key that toggles each, the model field, and how the grid writes it.
  const FX = [
    { k: 'h', p: 'h', label: 'Hammer / pull', title: 'Hammer-on or pull-off to the next note (H)' },
    { k: 's', p: 'sl', label: 'Slide', title: 'Slide into the next note (S)' },
    { k: 'b', p: 'b', label: 'Bend', title: 'Bend a whole step; press again for a half step (B)' },
    { k: 'v', p: 'v', label: 'Vibrato', title: 'Vibrato (V)' },
    { k: 'm', p: 'pm', label: 'Palm mute', title: 'Palm mute the whole beat (M)' },
    { k: 'e', p: 'lr', label: 'Let ring', title: 'Let the whole beat ring (E)' },
    { k: 'x', p: 'x', label: 'Dead note', title: 'Muted, no pitch (X)' },
    { k: 'n', p: 'nh', label: 'Harmonic', title: 'Natural harmonic (N)' },
    { k: 'g', p: 'g', label: 'Ghost', title: 'Ghost note, played softly (G)' },
    { k: 'l', p: 't', label: 'Tie', title: 'Hold the note from the beat before (L)' },
  ];
  const BEAT_FX = ['pm', 'lr'];

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const texStr = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const noteName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  const pitchName = (m) => NAMES[((m % 12) + 12) % 12];
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- rhythm maths ----------
  const tupRatio = (n) => { if (!n || n < 2) return 1; let p = 1; while (p * 2 < n) p *= 2; return p / n; };
  const beatTicks = (bt) => (WHOLE / bt.d) * (bt.dots === 2 ? 1.75 : bt.dots ? 1.5 : 1) * tupRatio(bt.tu);
  const sameTs = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
  function tsAt(song, i) {
    for (let k = Math.min(i, song.bars.length - 1); k >= 0; k--) if (song.bars[k].ts) return song.bars[k].ts;
    return [4, 4];
  }
  const barLen = (ts) => (WHOLE * ts[0]) / ts[1];
  function fillOf(song, i) {
    const have = song.bars[i].beats.reduce((a, b) => a + beatTicks(b), 0);
    const want = barLen(tsAt(song, i));
    return { have, want, state: Math.abs(have - want) < 1 ? 'full' : have < want ? 'short' : 'over' };
  }
  const emptyBeat = (d) => ({ d: d || 4, dots: 0, tu: 0, notes: {} });
  // Empty beats that fill a bar: as many of the chosen length as fit, then the largest that fit the rest.
  function fillBeats(len, d) {
    const out = [];
    let left = len;
    while (left >= WHOLE / d - 0.5) { out.push(emptyBeat(d)); left -= WHOLE / d; }
    for (const x of DURS) while (left >= WHOLE / x - 0.5) { out.push(emptyBeat(x)); left -= WHOLE / x; }
    return out.length ? out : [emptyBeat(d)];
  }
  const fits = (left) => DURS.find((d) => WHOLE / d <= left + 0.5) || 32;
  const hasNotes = (bar) => bar.beats.some((b) => Object.keys(b.notes).length);
  function durText(lenTicks) {
    for (const d of DURS) {
      const t = WHOLE / d;
      if (Math.abs(lenTicks - t) < 1) return `${d === 8 ? 'an' : 'a'} ${DUR_NAME[d].toLowerCase()} note`;
      if (Math.abs(lenTicks - t * 1.5) < 1) return `a dotted ${DUR_NAME[d].toLowerCase()} note`;
    }
    const q = lenTicks / (WHOLE / 4);
    return `${Math.round(q * 100) / 100} beats`;
  }

  function blank() {
    return { title: '', artist: '', tempo: 120, inst: 'electric', tone: baseTone(), tuning: STD6[0].t.slice(), capo: 0, bars: [{ ts: [4, 4], tempo: null, section: '', beats: fillBeats(WHOLE, 4) }], layers: [{ id: 'l0', name: '' }], active: 0 };
  }

  // ---------- layers ----------
  // A song can have several parts played together: lead, rhythm, bass. Bars are shared, with their time
  // signatures, tempo changes and sections. The layer being edited lives in the song's own fields (inst,
  // tuning, capo and each bar's beats), so the editing code only ever sees one part. The others wait in
  // song.layers (instrument, tuning, capo) and in each bar's other[id] (their beats).
  function ensureLayers(song) {
    if (!Array.isArray(song.layers) || !song.layers.length) { song.layers = [{ id: 'l0', name: '' }]; song.active = 0; }
    if (!(song.active >= 0 && song.active < song.layers.length)) song.active = 0;
    const L = song.layers[song.active];
    delete L.inst; delete L.tuning; delete L.capo;
    return song;
  }
  // A layer's settings, whichever one is being edited.
  function layerAt(song, k) {
    const L = song.layers[k];
    return k === song.active ? { id: L.id, name: L.name, inst: song.inst, tuning: song.tuning, capo: song.capo || 0 } : { ...L, capo: L.capo || 0 };
  }
  function layerName(song, k) {
    const L = layerAt(song, k);
    if (L.name) return L.name;
    const what = INST[L.inst] || 'Guitar';
    return song.layers.length > 1 ? `${what} ${k + 1}` : what;
  }
  // A layer's beats in bar i. A layer with nothing written there yet rests.
  function beatsAt(song, i, k) {
    const bar = song.bars[i];
    if (k === song.active) return bar.beats;
    const id = song.layers[k].id;
    return (bar.other && bar.other[id]) || fillBeats(barLen(tsAt(song, i)), 4);
  }
  function switchLayer(song, k) {
    if (k === song.active || !song.layers[k]) return;
    const from = song.layers[song.active], to = song.layers[k];
    Object.assign(from, { inst: song.inst, tuning: song.tuning.slice(), capo: song.capo || 0 });
    song.bars.forEach((bar, i) => {
      bar.other = bar.other || {};
      bar.other[from.id] = bar.beats;
      bar.beats = bar.other[to.id] || fillBeats(barLen(tsAt(song, i)), 4);
      delete bar.other[to.id];
    });
    song.inst = to.inst; song.tuning = to.tuning.slice(); song.capo = to.capo || 0;
    delete to.inst; delete to.tuning; delete to.capo;
    song.active = k;
  }
  function addLayer(song, L) {
    let n = 0;
    while (song.layers.some((x) => x.id === `l${n}`)) n++;
    song.layers.push({ id: `l${n}`, name: L.name || '', inst: L.inst, tuning: L.tuning.slice(), capo: L.capo || 0 });
    return song.layers.length - 1;
  }
  function removeLayer(song, k) {
    if (song.layers.length < 2 || !song.layers[k]) return;
    if (k === song.active) switchLayer(song, k === 0 ? 1 : k - 1);
    const id = song.layers[k].id;
    song.bars.forEach((bar) => { if (bar.other) { delete bar.other[id]; if (!Object.keys(bar.other).length) delete bar.other; } });
    song.layers.splice(k, 1);
    if (song.active > k) song.active--;
  }
  const layersHaveNotes = (song, i) => song.layers.some((L, k) => k !== song.active && beatsAt(song, i, k).some((b) => Object.keys(b.notes).length));

  // ---------- model -> alphaTex ----------
  function noteTex(n, row) {
    const fret = n.x ? 'x' : n.t ? '-' : n.f;
    const fx = [];
    if (n.h) fx.push('h');
    if (n.sl) fx.push('sl');
    if (n.b) fx.push(`b (0 ${n.b})`);
    if (n.v) fx.push('v');
    if (n.pm) fx.push('pm');
    if (n.lr) fx.push('lr');
    if (n.nh) fx.push('nh');
    if (n.g) fx.push('g');
    return `${fret}.${row + 1}${fx.length ? `{${fx.join(' ')}}` : ''}`;
  }
  function beatTex(bt) {
    const rows = Object.keys(bt.notes).map(Number).sort((a, b) => a - b);
    let s = !rows.length ? 'r' : rows.length === 1 ? noteTex(bt.notes[rows[0]], rows[0]) : `(${rows.map((r) => noteTex(bt.notes[r], r)).join(' ')})`;
    s += `.${bt.d}`;
    const fx = [];
    if (bt.dots === 2) fx.push('dd'); else if (bt.dots) fx.push('d');
    if (bt.tu) fx.push(`tu ${bt.tu}`);
    if (fx.length) s += `{${fx.join(' ')}}`;
    return s;
  }
  function toTex(song) {
    if (!song.layers) song = { ...song, layers: [{ id: 'l0', name: '' }], active: 0 };
    const head = [window.RBTone ? RBTone.comment(toneOf(song)) : '', `\\title "${texStr(song.title || 'Untitled')}"`].filter(Boolean);
    if (song.artist) head.push(`\\artist "${texStr(song.artist)}"`);
    head.push(`\\tempo ${song.tempo}`);
    // One track per layer. The bars' time signatures, tempo changes and sections are written in the first.
    const tracks = song.layers.map((x, k) => {
      const L = layerAt(song, k);
      const top = [`\\track ("${texStr(layerName(song, k))}") { instrument ${soundOf({ inst: L.inst, tone: song.tone })} }`, `\\tuning (${L.tuning.map(noteName).join(' ')})`];
      if (L.capo) top.push(`\\capo ${L.capo}`);
      const bars = song.bars.map((bar, i) => {
        const meta = [];
        if (k === 0) {
          const ts = tsAt(song, i);
          if (i === 0 || !sameTs(ts, tsAt(song, i - 1))) meta.push(`\\ts (${ts[0]} ${ts[1]})`);
          if (i > 0 && bar.tempo) meta.push(`\\tempo ${bar.tempo}`);
          if (bar.section) meta.push(`\\section "${texStr(bar.section)}"`);
        }
        return [...meta, ...beatsAt(song, i, k).map(beatTex)].join(' ');
      });
      const lines = [];
      for (let i = 0; i < bars.length; i += 4) lines.push(bars.slice(i, i + 4).join(' | '));
      return { top, body: lines.join(' |\n') };
    });
    return [...head, ...tracks[0].top, '.', tracks[0].body, ...tracks.slice(1).flatMap((t) => [...t.top, t.body])].join('\n');
  }

  // ---------- score -> model (opening an existing tab) ----------
  function fromScore(score) {
    const lost = new Set();
    const tun = (st) => (st.stringTuning && st.stringTuning.tunings) || st.tuning || [];
    // Every part with strings becomes a layer; drums and other parts without a tab are left out.
    const parts = score.tracks.filter((t) => t.staves.some((st) => tun(st).length));
    if (!parts.length) throw new Error('This tab has no guitar or bass part the editor can open.');
    if (parts.length < score.tracks.length) lost.add('the parts without a tab (such as drums)');
    const instOf = (prog, tuning) => (prog === 24 || prog === 25 ? 'acoustic' : (prog >= 32 && prog <= 39) || (tuning.length <= 5 && tuning[0] < 50) ? 'bass' : 'electric');
    const tone = baseTone();
    const p0 = parts[0].playbackInfo ? parts[0].playbackInfo.program : 25;
    if (p0 === 24) tone.nylon = true;
    else if (p0 === 29) tone.drive = 'crunch';
    else if (p0 === 30 || p0 === 31) tone.drive = 'lead';
    // The bars, their time signatures, tempo changes and sections, are shared by every layer.
    const meta = [];
    let lastTs = null;
    score.masterBars.forEach((mb, i) => {
      const ts = [mb.timeSignatureNumerator, mb.timeSignatureDenominator];
      const autos = mb.tempoAutomations || (mb.tempoAutomation ? [mb.tempoAutomation] : []);
      meta.push({
        ts: !lastTs || !sameTs(ts, lastTs) ? ts : null,
        tempo: i > 0 && autos.length ? Math.round(autos[0].value) : null,
        section: mb.section ? (mb.section.text || mb.section.marker || '') : '',
        full: ts,
      });
      lastTs = ts;
      if (mb.isRepeatStart || mb.repeatCount > 0 || mb.alternateEndings) lost.add('repeat signs');
    });
    const layers = parts.map((track) => {
      const st = track.staves.find((x) => tun(x).length);
      const tuning = tun(st).slice();
      const n = tuning.length;
      const prog = track.playbackInfo ? track.playbackInfo.program : 25;
      const bars = meta.map((m, i) => {
        const bar = st.bars[i];
        const beats = [];
        if (bar) {
          if (bar.voices.slice(1).some((v) => v.beats.some((bt) => !bt.isEmpty && bt.notes.length))) lost.add('second voices');
          for (const bt of bar.voices[0].beats) {
            if (bt.isEmpty) continue;
            if (bt.graceType) { lost.add('grace notes'); continue; }
            let d = bt.duration;
            if (d < 1) d = 1;
            if (d > 32) { d = 32; lost.add('notes shorter than a thirty-second'); }
            const beat = { d, dots: Math.min(bt.dots || 0, 2), tu: bt.tupletNumerator > 1 && bt.tupletNumerator !== bt.tupletDenominator ? bt.tupletNumerator : 0, notes: {} };
            for (const note of bt.notes) {
              const row = n - note.string;
              if (row < 0 || row >= n) continue;
              const o = { f: note.fret };
              if (note.isDead) o.x = 1;
              if (note.isTieDestination) o.t = 1;
              if (note.isHammerPullOrigin) o.h = 1;
              if (note.slideOutType) o.sl = 1;
              if (note.hasBend && note.bendPoints && note.bendPoints.length) o.b = Math.max(1, Math.min(8, Math.max(...note.bendPoints.map((p) => p.value))));
              if (note.vibrato || bt.vibrato) o.v = 1;
              if (note.isPalmMute) o.pm = 1;
              if (note.isLetRing) o.lr = 1;
              if (note.harmonicType === 1) o.nh = 1; else if (note.harmonicType) lost.add('artificial harmonics');
              if (note.isGhost) o.g = 1;
              beat.notes[row] = o;
            }
            beats.push(beat);
          }
        }
        return beats.length ? beats : fillBeats(barLen(m.full), 4);
      });
      // A name that only says the instrument (as older tabs were saved) follows the instrument instead.
      const name = Object.values(INST).includes(track.name) || /^(Electric guitar|Acoustic guitar|Bass|Guitar) \d+$/.test(track.name || '') ? '' : track.name || '';
      return { name, inst: instOf(prog, tuning), tuning, capo: st.capo || 0, bars };
    });
    const first = layers[0];
    const song = {
      title: score.title || '', artist: score.artist || '', tempo: Math.round(score.tempo) || 120,
      inst: first.inst, tone, tuning: first.tuning, capo: first.capo,
      bars: meta.map((m, i) => {
        const bar = { ts: m.ts, tempo: m.tempo, section: m.section, beats: first.bars[i] };
        if (layers.length > 1) bar.other = Object.fromEntries(layers.slice(1).map((L, k) => [`l${k + 1}`, L.bars[i]]));
        return bar;
      }),
      layers: layers.map((L, k) => (k === 0 ? { id: 'l0', name: L.name } : { id: `l${k}`, name: L.name, inst: L.inst, tuning: L.tuning, capo: L.capo })),
      active: 0,
    };
    if (!song.bars.length) { const b = blank(); song.bars = b.bars; }
    return { song, lost: [...lost] };
  }
  function readTex(tex) {
    const imp = new alphaTab.importer.AlphaTexImporter();
    imp.initFromString(tex, new alphaTab.Settings());
    return imp.readScore();
  }
  function parseTex(tex) {
    const score = readTex(tex);
    const out = { ...fromScore(score), score };
    const t = window.RBTone && RBTone.fromTex(tex);
    if (t) { out.song.inst = t.inst || out.song.inst; const tone = { ...t }; delete tone.inst; out.song.tone = { ...baseTone(), ...tone }; }
    return out;
  }
  function parseBytes(bytes) {
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(bytes), new alphaTab.Settings());
    return { ...fromScore(score), score };
  }

  // Would saving over this tab lose anything? alphaTab writes both versions out as text and the bars must match.
  // Anything the editor doesn't model (tremolo, accents, lyrics, bend shapes…) shows up as a difference.
  function chordSorted(line) {
    if (line[0] !== '(') return line;
    let depth = 0, end = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '(' || c === '{') depth++;
      else if (c === ')' || c === '}') { depth--; if (depth === 0 && c === ')') { end = i; break; } }
    }
    if (end < 0) return line;
    const parts = [];
    let d = 0, cur = '';
    for (const c of line.slice(1, end)) {
      if (c === '(' || c === '{') d++;
      if (c === ')' || c === '}') d--;
      if (c === ' ' && d === 0) { if (cur) parts.push(cur); cur = ''; } else cur += c;
    }
    if (cur) parts.push(cur);
    return `(${parts.sort().join(' ')})${line.slice(end + 1)}`;
  }
  function bars(score) {
    const lines = new alphaTab.exporter.AlphaTexExporter().exportToString(score, new alphaTab.Settings()).split('\n').map((l) => l.trim()).filter(Boolean);
    const k = lines.findIndex((l) => /^(r|x|-|\d|\()/.test(l));
    return lines.slice(Math.max(0, k)).map(chordSorted).join('\n');
  }
  function lossless(score, song) {
    try { return bars(score) === bars(readTex(toTex(song))); } catch (e) { return false; }
  }

  // ---------- plucked-string sound for instant feedback while typing ----------
  const Pluck = (() => {
    let ctx = null;
    const cache = new Map();
    function buffer(midi) {
      if (cache.has(midi)) return cache.get(midi);
      const sr = ctx.sampleRate;
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const period = Math.max(2, Math.round(sr / freq));
      const len = Math.floor(sr * 1.4);
      const buf = ctx.createBuffer(1, len, sr);
      const y = buf.getChannelData(0);
      // Karplus-Strong: a burst of noise fed through a short averaging delay line sounds like a plucked string.
      for (let i = 0; i < period; i++) y[i] = Math.random() * 2 - 1;
      const decay = midi < 45 ? 0.998 : 0.996;
      for (let i = period; i < len; i++) y[i] = decay * 0.5 * (y[i - period] + y[i - period - 1 >= 0 ? i - period - 1 : 0]);
      cache.set(midi, buf);
      return buf;
    }
    return {
      play(midis) {
        try {
          ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
          if (ctx.state === 'suspended') ctx.resume();
          const t = ctx.currentTime;
          midis.forEach((m, i) => {
            const src = ctx.createBufferSource();
            src.buffer = buffer(m);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.32 / Math.sqrt(midis.length), t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
            src.connect(g).connect(ctx.destination);
            src.start(t + i * 0.012);
            src.stop(t + 1.4);
          });
        } catch (e) { /* no audio here; the editor works without it */ }
      },
    };
  })();

  // ---------- grid text for one note ----------
  function cellText(n, prevFret) {
    if (n.x) return 'x';
    if (n.t) return prevFret == null ? '( )' : `(${prevFret})`;
    let s = String(n.f);
    if (n.nh) s = `<${s}>`;
    if (n.g) s = `(${s})`;
    if (n.b) s += `b${n.f + Math.round(n.b / 2)}`;
    if (n.sl) s += '/';
    if (n.h) s += 'h';
    if (n.v) s += '~';
    return s;
  }
  const beatWidth = (bt) => Math.round(Math.max(30, 30 + 20 * Math.log2(beatTicks(bt) / 240)));

  // Beams: eighths and shorter are joined within each beat (each dotted quarter in 3/8, 6/8, 9/8, 12/8),
  // broken by rests. Every column draws its own half of a beam, out to the side its neighbour is on.
  const FLAGS = { 8: 1, 16: 2, 32: 3 };
  function beamsOf(beats, ts) {
    const unit = ts[1] === 8 && ts[0] % 3 === 0 ? 1440 : 960;
    let pos = 0;
    const info = beats.map((bt) => {
      const t = beatTicks(bt), g = Math.floor(pos / unit), end = Math.floor((pos + t - 1) / unit);
      pos += t;
      const rest = !Object.keys(bt.notes).length;
      return { g: g === end ? g : -1 - pos, fl: FLAGS[bt.d] || 0, rest };
    });
    const joins = (a, b) => a && b && !a.rest && !b.rest && a.fl && b.fl && a.g === b.g && a.g >= 0;
    return info.map((x, i) => {
      if (!x.fl) return '';
      const L = info[i - 1], R = info[i + 1], inL = joins(L, x), inR = joins(x, R);
      let h = '';
      for (let k = 1; k <= x.fl; k++) {
        const l = inL && L.fl >= k, r = inR && R.fl >= k;
        if (l || r) h += `<u class="b${k}${l ? ' l' : ''}${r ? ' r' : ''}"></u>`;
        else h += `<u class="b${k} ${inL && !inR ? 'hl' : 'hr'}"></u>`;
      }
      return h;
    });
  }

  function noteIcon(d) {
    const head = d <= 2 ? '<ellipse cx="7" cy="17" rx="4.6" ry="3.4" transform="rotate(-20 7 17)" fill="none" stroke="currentColor" stroke-width="1.6"/>' : '<ellipse cx="7" cy="17" rx="4.6" ry="3.4" transform="rotate(-20 7 17)"/>';
    const stem = d >= 2 ? '<rect x="10.6" y="2" width="1.5" height="15"/>' : '';
    let flags = '';
    for (let i = 0; i < Math.log2(d) - 2; i++) flags += `<path d="M12 ${2 + i * 4}c3 2 5 4 4 8c-.5-2.5-2-4-4-5z"/>`;
    return `<svg viewBox="0 0 20 22" width="18" height="20" fill="currentColor" aria-hidden="true">${head}${stem}${flags}</svg>`;
  }
  const ICON = {
    undo: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    redo: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
    down: '<svg viewBox="0 0 12 8" width="10" height="7" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1 1l5 5 5-5"/></svg>',
  };
  const KNOBS = [
    { k: 'gain', label: 'Gain', drive: true },
    { k: 'bass', label: 'Bass' },
    { k: 'mid', label: 'Middle' },
    { k: 'treble', label: 'Treble' },
    { k: 'reverb', label: 'Room' },
  ];
  const stringOptions = (m) => { let o = ''; for (let x = 76; x >= 21; x--) o += `<option value="${x}" ${x === m ? 'selected' : ''}>${noteName(x)}</option>`; return o; };

  // ---------- the editor ----------
  class Editor {
    constructor(root, opts) {
      this.root = root;
      this.opts = opts;
      this.song = normalize(opts.song || blank());
      this.mode = opts.mode || 'new';
      this.cur = { b: 0, i: 0, s: 0 };
      this.undoStack = [];
      this.redoStack = [];
      this.clip = null;
      this.lastDigit = null;
      this.dirty = false;
      this.hear = localStorage.getItem('rb.ed.hear') !== 'off';
      this.showScore = localStorage.getItem('rb.ed.score') === 'on';
      this.lastAmp = this.song.tone.drive !== 'clean' ? this.song.tone.drive : 'lead';
      this.draftKey = opts.draftKey;
      this.restoreDraft();
      if (window.RBTone) RBTone.set(toneOf(this.song));
      this.render();
      this.paint();
      this.makePlayer();
      this.onLeave = (e) => { if (this.dirty) { e.preventDefault(); e.returnValue = ''; } };
      window.addEventListener('beforeunload', this.onLeave);
      this.onDocDown = (e) => { if (!e.target.closest('.ed-pop-wrap')) this.closePops(); };
      document.addEventListener('pointerdown', this.onDocDown);
      // A new tab starts by choosing what it's for.
      // (A tab made from a recording already has one, and isn't saved yet.)
      if (opts.ready) this.dirty = true;
      else if (this.mode === 'new' && !this.restored) setTimeout(() => this.openInstrument(true), 60);
    }

    destroy() {
      window.removeEventListener('beforeunload', this.onLeave);
      document.removeEventListener('pointerdown', this.onDocDown);
      if (this.resizeWatch) this.resizeWatch.disconnect();
      clearTimeout(this.texTimer);
      clearTimeout(this.draftTimer);
      clearTimeout(this.tryTimer);
      clearTimeout(this.hearTimer);
      if (this.dirty) this.writeDraft();
    }

    // ---- drafts: nothing typed is lost on a reload ----
    restoreDraft() {
      try {
        const d = JSON.parse(localStorage.getItem(this.draftKey) || 'null');
        // A draft older than the saved tab (saved later on another device) is not brought back.
        const fresh = d && (!this.opts.updated || d.at > this.opts.updated);
        if (fresh && d.song && d.song.bars && d.song.bars.length && JSON.stringify(normalize(d.song)) !== JSON.stringify(this.song)) {
          this.saved = clone(this.song);
          this.song = d.song;
          this.dirty = true;
          this.restored = d.at;
        }
      } catch (e) { /* a broken draft is ignored */ }
    }
    writeDraft() {
      try { localStorage.setItem(this.draftKey, JSON.stringify({ song: this.song, at: Date.now() })); } catch (e) { /* storage full */ }
    }
    clearDraft() { localStorage.removeItem(this.draftKey); }

    render() {
      const s = this.song;
      const lost = this.opts.lost && this.opts.lost.length;
      this.root.innerHTML = `
        <div class="ed">
          <header class="ed-head">
            <div class="ed-names">
              <input class="ed-title" data-el="title" value="${esc(s.title)}" placeholder="Untitled" aria-label="Song title" maxlength="120" autocomplete="off">
              <input class="ed-artist" data-el="artist" value="${esc(s.artist)}" placeholder="Artist" aria-label="Artist" maxlength="120" autocomplete="off">
            </div>
            <div class="ed-save">
              <span class="ed-state" data-el="state" aria-live="polite"></span>
              <div class="ed-pop-wrap">
                <button class="btn btn-small btn-quiet" data-pop="more" aria-expanded="false">More ${ICON.down}</button>
                <div class="ed-pop ed-pop-right ed-pop-list" data-popid="more" hidden>
                  <button class="ed-item" data-act="saveCopy" data-el="saveCopy" ${this.mode === 'own' ? '' : 'hidden'}>Save a copy</button>
                  <button class="ed-item" data-act="exportGp">Download as Guitar Pro (.gp)</button>
                  <button class="ed-item" data-act="exportTex">Download as text (.tex)</button>
                </div>
              </div>
              <button class="btn btn-accent btn-small" data-act="save" data-el="saveBtn">${this.mode === 'own' ? 'Save' : 'Save to library'}</button>
            </div>
          </header>
          ${this.restored ? `<p class="ed-note" data-el="restoredNote">Your unsaved changes from ${new Date(this.restored).toLocaleString()} are back. <button class="linklike" data-act="discardDraft">Discard them</button></p>` : ''}
          ${lost ? `<p class="ed-note">The editor can’t show ${this.opts.lost.join(', ')} yet, so they were left out. Saving makes a new tab; the original stays as it was.</p>` : ''}

          <div class="ed-setup">
            <button class="ed-inst" data-act="inst" aria-haspopup="dialog">
              <span class="ed-inst-k">Instrument</span>
              <span class="ed-inst-v" data-el="instSum"></span>
              <span class="ed-inst-c">Change</span>
            </button>
            <label class="ed-tempo"><span>Tempo</span><input type="number" data-el="tempo" min="20" max="400" value="${s.tempo}" inputmode="numeric"><span>BPM</span></label>
          </div>

          <div class="ed-toolbar" role="toolbar" aria-label="Writing tools">
            <div class="ed-group" role="group" aria-label="Note length">
              ${DURS.map((d) => `<button class="ed-tool ed-dur" data-act="dur" data-v="${d}" title="${DUR_NAME[d]} note" aria-label="${DUR_NAME[d]} note" aria-pressed="false">${noteIcon(d)}</button>`).join('')}
            </div>
            <div class="ed-group">
              <button class="ed-tool" data-act="dot" aria-pressed="false" title="Dotted: half as long again (.)">Dot</button>
              <button class="ed-tool" data-act="triplet" aria-pressed="false" title="Three in the time of two (T)">Triplet</button>
              <button class="ed-tool" data-act="rest" title="Clear the beat (R)">Rest</button>
            </div>
            <div class="ed-pop-wrap">
              <button class="ed-tool ed-menu-btn" data-pop="fx" aria-expanded="false">Effects<span class="ed-count" data-el="fxCount"></span> ${ICON.down}</button>
              <div class="ed-pop ed-pop-list" data-popid="fx" hidden>
                ${FX.map((f) => `<button class="ed-item" data-act="fx" data-v="${f.p}" aria-pressed="false"><span data-label>${esc(f.label)}</span><kbd>${f.k.toUpperCase()}</kbd></button>`).join('')}
              </div>
            </div>
            <div class="ed-pop-wrap">
              <button class="ed-tool ed-menu-btn" data-pop="bar" aria-expanded="false"><span data-el="barName">Bar 1</span> ${ICON.down}</button>
              <div class="ed-pop ed-pop-form" data-popid="bar" hidden>
                <label class="ed-field"><span>Time signature</span><span class="ed-ts-in"><input type="number" data-el="tsNum" min="1" max="32" inputmode="numeric" aria-label="Beats in the bar"><span class="ed-slash">/</span><select data-el="tsDen" aria-label="Beat length">${[2, 4, 8, 16].map((d) => `<option>${d}</option>`).join('')}</select></span></label>
                <label class="ed-field"><span>Section name</span><input data-el="section" maxlength="40" placeholder="Verse, chorus…" autocomplete="off"></label>
                <label class="ed-field" data-el="barTempoField"><span>Tempo from here</span><input type="number" data-el="barTempo" min="20" max="400" placeholder="Same as before" inputmode="numeric"></label>
                <div class="ed-pop-btns">
                  <button class="ed-item" data-act="addBar">Add a bar after <kbd>Ctrl Enter</kbd></button>
                  <button class="ed-item" data-act="dupBar">Duplicate <kbd>Ctrl D</kbd></button>
                  <button class="ed-item" data-act="copyBar">Copy <kbd>Ctrl C</kbd></button>
                  <button class="ed-item" data-act="pasteBar">Paste over it <kbd>Ctrl V</kbd></button>
                  <button class="ed-item ed-danger" data-act="delBar">Delete bar</button>
                </div>
              </div>
            </div>
            <span class="ed-spacer"></span>
            <button class="ed-tool ed-icon" data-act="undo" aria-label="Undo" title="Undo (Ctrl+Z)">${ICON.undo}</button>
            <button class="ed-tool ed-icon" data-act="redo" aria-label="Redo" title="Redo (Ctrl+Y)">${ICON.redo}</button>
            <div class="ed-pop-wrap">
              <button class="ed-tool" data-pop="keys" aria-expanded="false">Keys</button>
              <div class="ed-pop ed-pop-right ed-keys" data-popid="keys" hidden>
                <dl>
                  <dt>Arrows</dt><dd>Move. Right at the end adds a beat or a bar.</dd>
                  <dt>0–9</dt><dd>Fret. Two digits quickly for 10–24.</dd>
                  <dt>Delete</dt><dd>Remove the note, or the empty beat</dd>
                  <dt>[ ]</dt><dd>Shorter, longer</dd>
                  <dt>. T R</dt><dd>Dot, triplet, rest</dd>
                  <dt>I</dt><dd>Insert a beat</dd>
                  <dt>Enter</dt><dd>Hear this beat</dd>
                  <dt>Space</dt><dd>Play from here, or stop</dd>
                  <dt>Drag, Shift</dt><dd>Drag across beats, or Shift+click or Shift+arrows, to select. Click a bar number for the whole bar.</dd>
                  <dt>Ctrl A</dt><dd>Select everything</dd>
                  <dt>Alt ↑ ↓</dt><dd>Move the selected notes a fret up or down</dd>
                  <dt>Esc</dt><dd>Deselect</dd>
                  <dt>Ctrl Z, Ctrl Y</dt><dd>Undo, redo</dd>
                  <dt>Ctrl S</dt><dd>Save</dd>
                </dl>
              </div>
            </div>
          </div>

          <div class="ed-layers" data-el="layers"></div>
          <div class="ed-sheet" data-el="sheet" tabindex="0" role="application" aria-label="Tab. Arrow keys move, number keys write frets." aria-describedby="edStatus"></div>
          <p class="ed-status" id="edStatus" data-el="status" aria-live="polite"></p>
          <div class="ed-selbar" data-el="selbar" hidden>
            <span class="ed-selbar-n" data-el="selCount"></span>
            <button class="ed-tool" data-act="fx" data-v="pm" aria-pressed="false">Palm mute</button>
            <button class="ed-tool" data-act="fx" data-v="lr" aria-pressed="false">Let ring</button>
            <button class="ed-tool" data-act="copySel">Copy</button>
            <button class="ed-tool" data-act="clearSel">Clear notes</button>
            <button class="ed-tool" data-act="moveSel" data-v="1" title="Every selected note one fret higher (Alt+Up)">Fret +1</button>
            <button class="ed-tool" data-act="moveSel" data-v="-1" title="Every selected note one fret lower (Alt+Down)">Fret −1</button>
            <button class="linklike" data-act="deselect">Deselect</button>
          </div>

          <div class="ed-board-wrap">
            <div class="ed-board-head">
              <span class="ed-label">Fretboard</span>
              <span class="ed-board-hint">Tap several strings, or drag across them, to make a chord.</span>
              <label class="check check-small"><input type="checkbox" data-el="hear" ${this.hear ? 'checked' : ''}><span>Hear notes as I write</span></label>
            </div>
            <div class="ed-board" data-el="board"></div>
            <div class="ed-board-acts">
              <button class="btn btn-small btn-quiet" data-act="clearBeat">Clear beat</button>
              <button class="btn btn-small" data-act="prevBeat">Previous beat</button>
              <button class="btn btn-small btn-accent" data-act="nextBeat">Next beat</button>
            </div>
          </div>

          <div class="ed-preview${this.showScore ? '' : ' is-folded'}" data-el="preview">
            <button class="ed-fold" data-act="fold" aria-expanded="${this.showScore}">${ICON.down}<span>Sheet music</span></button>
            <div class="ed-preview-body" data-el="player"></div>
          </div>
        </div>
        <dialog class="dlg dlg-inst" data-el="dlg"></dialog>`;
      this.el = {};
      this.root.querySelectorAll('[data-el]').forEach((n) => { this.el[n.dataset.el] = n; });
      this.paintInstSum();
      this.paintLayers();
      this.bind();
    }

    // ---- layers: tabs like the edges of stacked sheets, one per part ----
    paintLayers(flip) {
      const s = this.song;
      const many = s.layers.length > 1;
      this.el.layers.innerHTML = `<div class="sheet-tabs" role="tablist" aria-label="Layers">${s.layers.map((L, k) => {
        const on = k === s.active, x = layerAt(s, k);
        return `<div class="sheet-tab${on ? ' is-on' : ''}">
          <button class="sheet-tab-btn" role="tab" aria-selected="${on}" data-act="layer" data-k="${k}" title="${esc(INST[x.inst] || '')}, ${x.tuning.length} strings">
            <span class="sheet-tab-n">${k + 1}</span><span class="sheet-tab-name">${esc(layerName(s, k))}</span>
          </button>
          ${on ? `<div class="ed-pop-wrap">
            <button class="sheet-tab-more" data-pop="layer" aria-expanded="false" aria-label="Layer settings">${ICON.down}</button>
            <div class="ed-pop ed-pop-form" data-popid="layer" hidden>
              <label class="ed-field"><span>Layer name</span><input data-layer-name maxlength="40" value="${esc(L.name || '')}" placeholder="${esc(layerName({ ...s, layers: s.layers.map((y, j) => (j === k ? { ...y, name: '' } : y)) }, k))}" autocomplete="off"></label>
              <div class="ed-pop-btns">
                <button class="ed-item" data-act="inst">Instrument and tuning</button>
                <button class="ed-item ed-danger" data-act="delLayer" ${many ? '' : 'disabled'}>Delete this layer</button>
              </div>
            </div>
          </div>` : ''}
        </div>`;
      }).join('')}</div>
      <button class="sheet-add" data-act="addLayer" title="Another part that plays along: rhythm, lead, bass">+ Layer</button>`;
      this.el.sheet.classList.toggle('has-layers', many);
      this.el.sheet.dataset.behind = String(Math.min(3, s.layers.length - 1));
      if (flip) {
        const sh = this.el.sheet;
        sh.classList.remove('is-flip');
        void sh.offsetWidth;
        sh.classList.add('is-flip');
      }
    }
    toLayer(k) {
      if (k === this.song.active || !this.song.layers[k]) return;
      switchLayer(this.song, k);
      this.sel = null;
      this.lastDigit = null;
      this.clampCursor();
      this.paintInstSum();
      this.paintLayers(true);
      this.barHtml = null;
      this.paint();
      if (this.player) this.player.showTracks([k]);
      if (this.dirty) this.writeDraft();
    }
    newLayer() {
      if (this.song.layers.length >= 8) { this.say('A tab can have up to 8 layers.'); return; }
      this.edit((s) => { switchLayer(s, addLayer(s, { name: '', inst: s.inst, tuning: s.tuning, capo: s.capo })); });
      this.paintInstSum();
      this.paintLayers(true);
      this.say(`Layer ${this.song.active + 1} added. It plays along with the others.`);
      this.openInstrument(false);
    }
    delLayer() {
      const s = this.song;
      if (s.layers.length < 2) return;
      const name = layerName(s, s.active);
      this.edit((song) => removeLayer(song, song.active));
      this.paintInstSum();
      this.paintLayers(true);
      if (this.player) this.player.showTracks([this.song.active]);
      this.say(`${name} deleted. Undo brings it back.`);
    }

    paintInstSum() {
      const s = this.song, t = s.tone;
      const tun = findTuning(s.tuning);
      const parts = [INST[s.inst]];
      if (s.inst === 'electric' && s.tuning.length !== 6) parts.push(`${s.tuning.length} strings`);
      parts.push(tun ? tun.name : s.tuning.map(pitchName).reverse().join(' '));
      if (s.inst === 'acoustic') parts.push(t.nylon ? 'Nylon strings' : 'Steel strings');
      if (s.inst === 'electric') parts.push(t.drive === 'clean' ? 'Clean' : `${window.RBTone ? RBTone.AMPS[t.drive].name : t.drive} amp`);
      if (s.capo) parts.push(`Capo ${s.capo}`);
      this.el.instSum.textContent = parts.join(' · ');
      // A layer without a name of its own is called after its instrument.
      if (this.el.layers && this.el.layers.childElementCount) this.paintLayers();
    }

    bind() {
      const el = this.el;
      this.root.addEventListener('click', (e) => this.onClick(e));
      el.title.addEventListener('input', () => { this.song.title = el.title.value; this.touched(); });
      el.artist.addEventListener('input', () => { this.song.artist = el.artist.value; this.touched(); });
      el.tempo.addEventListener('change', () => {
        const v = Math.max(20, Math.min(400, Math.round(Number(el.tempo.value)) || 120));
        el.tempo.value = v;
        this.edit((s) => { s.tempo = v; });
      });
      el.tsNum.addEventListener('change', () => this.setTs());
      el.tsDen.addEventListener('change', () => this.setTs());
      el.section.addEventListener('change', () => this.edit((s) => { s.bars[this.cur.b].section = el.section.value.trim(); }));
      el.barTempo.addEventListener('change', () => {
        const v = Math.round(Number(el.barTempo.value));
        if (this.cur.b > 0) this.edit((s) => { s.bars[this.cur.b].tempo = v >= 20 && v <= 400 ? v : null; });
      });
      el.layers.addEventListener('change', (e) => {
        if (!e.target.matches('[data-layer-name]')) return;
        const v = e.target.value.trim().slice(0, 40);
        this.edit((s) => { s.layers[s.active].name = v; });
        this.paintLayers();
      });
      el.layers.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-layer-name]')) { e.preventDefault(); e.target.blur(); } });
      el.hear.addEventListener('change', () => { this.hear = el.hear.checked; localStorage.setItem('rb.ed.hear', this.hear ? 'on' : 'off'); });
      el.sheet.addEventListener('keydown', (e) => this.onKey(e));
      el.sheet.addEventListener('pointerdown', (e) => this.sheetDown(e));
      el.sheet.addEventListener('pointermove', (e) => this.sheetMove(e));
      ['pointerup', 'pointercancel'].forEach((t) => el.sheet.addEventListener(t, () => { this.drag = null; }));
      // Fretboard: several fingers at once, or a drag across the strings, build a chord on the current beat.
      el.board.addEventListener('pointerdown', (e) => this.boardDown(e));
      el.board.addEventListener('pointermove', (e) => this.boardMove(e));
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => el.board.addEventListener(t, (e) => this.boardUp(e)));
      // Keyboard (Enter or Space on a fret) arrives as a click with no pointer.
      el.board.addEventListener('click', (e) => {
        const f = e.target.closest('[data-f]');
        if (!f || e.detail !== 0) return;
        this.boardTap(Number(f.dataset.r), Number(f.dataset.f), false);
        this.audition();
      });
      this.root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.root.querySelector('.ed-pop:not([hidden])')) { e.preventDefault(); this.closePops(); el.sheet.focus({ preventScroll: true }); return; }
        if (e.key === 'Escape' && this.sel) { e.preventDefault(); this.deselect(); }
      });
    }

    // ---- small menus ----
    closePops(except) {
      this.root.querySelectorAll('.ed-pop').forEach((p) => {
        if (p === except) return;
        p.hidden = true;
        const b = this.root.querySelector(`[data-pop="${p.dataset.popid}"]`);
        if (b) b.setAttribute('aria-expanded', 'false');
      });
    }
    togglePop(id) {
      const pop = this.root.querySelector(`[data-popid="${id}"]`);
      const open = pop.hidden;
      this.closePops(pop);
      pop.hidden = !open;
      this.root.querySelector(`[data-pop="${id}"]`).setAttribute('aria-expanded', String(open));
    }

    onClick(e) {
      if (window.RBTone) RBTone.wake();
      const pb = e.target.closest('[data-pop]');
      if (pb && this.root.contains(pb)) { this.togglePop(pb.dataset.pop); return; }
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b) || b.closest('dialog')) return;
      const a = b.dataset.act;
      const keep = () => this.el.sheet.focus({ preventScroll: true });
      const close = () => { this.closePops(); keep(); };
      switch (a) {
        case 'undo': this.undo(); break;
        case 'redo': this.redo(); break;
        case 'dur': this.setDur(Number(b.dataset.v)); keep(); break;
        case 'dot': this.toggleDot(); keep(); break;
        case 'triplet': this.toggleTriplet(); keep(); break;
        case 'rest': this.rest(); keep(); break;
        case 'clearBeat': this.clearBeat(); keep(); break;
        case 'prevBeat': this.left(); keep(); break;
        case 'nextBeat': this.right(); keep(); break;
        case 'fx': this.toggleFx(b.dataset.v); close(); break;
        case 'addBar': this.addBar(); close(); break;
        case 'dupBar': this.dupBar(); close(); break;
        case 'copyBar': this.copyBar(); close(); break;
        case 'pasteBar': this.pasteBar(); close(); break;
        case 'copySel': this.copySel(); keep(); break;
        case 'clearSel': this.rest(); keep(); break;
        case 'moveSel': this.moveFrets(Number(b.dataset.v)); keep(); break;
        case 'deselect': this.deselect(); keep(); break;
        case 'delBar': this.delBar(); close(); break;
        case 'inst': this.closePops(); this.openInstrument(false); break;
        case 'layer': this.toLayer(Number(b.dataset.k)); keep(); break;
        case 'addLayer': this.newLayer(); break;
        case 'delLayer': this.closePops(); this.delLayer(); keep(); break;
        case 'fold':
          this.showScore = !this.showScore;
          localStorage.setItem('rb.ed.score', this.showScore ? 'on' : 'off');
          this.el.preview.classList.toggle('is-folded', !this.showScore);
          b.setAttribute('aria-expanded', String(this.showScore));
          break;
        case 'save': this.save(false); break;
        case 'saveCopy': this.closePops(); this.save(true); break;
        case 'exportGp': this.closePops(); this.exportGp(); break;
        case 'exportTex': this.closePops(); this.exportTex(); break;
        case 'discardDraft':
          if (this.saved) { this.song = normalize(this.saved); this.saved = null; }
          this.clearDraft();
          this.dirty = false;
          this.restored = null;
          this.undoStack = []; this.redoStack = [];
          if (window.RBTone) RBTone.set(toneOf(this.song));
          this.boardBuilt = null;
          this.render(); this.paint(); this.makePlayer();
          break;
        default:
      }
    }

    // ---- instrument and tone ----
    openInstrument(first) {
      const d = this.el.dlg;
      let custom = false;
      const draw = () => {
        const s = this.song, t = s.tone, n = s.tuning.length;
        const tun = custom ? null : findTuning(s.tuning);
        const list = TUNINGS[n] || [];
        const amps = window.RBTone ? RBTone.AMPS : {};
        const driven = s.inst === 'electric' && t.drive !== 'clean';
        // Keep focus on the same control after redrawing, so keyboard users don't lose their place.
        const fa = d.contains(document.activeElement) ? document.activeElement : null;
        const fk = fa && (fa.dataset.knob ? `[data-knob="${fa.dataset.knob}"]` : fa.dataset.i ? `[data-i="${fa.dataset.i}"]${fa.dataset.v != null ? `[data-v="${fa.dataset.v}"]` : ''}` : null);
        d.innerHTML = `<form method="dialog" class="dlg-form inst-form">
          <h2>${first ? 'What are you writing for?' : s.layers.length > 1 ? `${esc(layerName(s, s.active))}: instrument` : 'Instrument and sound'}</h2>
          <div class="inst-pick inst-pick-3" role="radiogroup" aria-label="Instrument">
            ${['acoustic', 'electric', 'bass'].map((k) => `
              <button type="button" class="inst-card" role="radio" aria-checked="${s.inst === k}" data-i="inst" data-v="${k}">
                <b>${INST[k]}</b><span>${k === 'acoustic' ? 'Steel or nylon strings, with the sound of a room' : k === 'electric' ? '6, 7 or 8 strings, clean or through an amp' : '4 or 5 strings'}</span>
              </button>`).join('')}
          </div>
          ${s.inst === 'electric' || s.inst === 'bass' ? `<div class="inst-row"><span class="inst-k">Strings</span><div class="seg" role="group" aria-label="Number of strings">${(s.inst === 'bass' ? [4, 5] : [6, 7, 8]).map((k) => `<button type="button" aria-pressed="${n === k}" data-i="strings" data-v="${k}">${k}</button>`).join('')}</div></div>` : ''}
          ${s.inst === 'acoustic' ? `<div class="inst-row"><span class="inst-k">Strings</span><div class="seg" role="group" aria-label="String type"><button type="button" aria-pressed="${!t.nylon}" data-i="nylon" data-v="0">Steel</button><button type="button" aria-pressed="${!!t.nylon}" data-i="nylon" data-v="1">Nylon</button></div></div>` : ''}
          <div class="inst-row"><span class="inst-k">Tuning</span>
            <select data-i="tuning" aria-label="Tuning">${list.map((x) => `<option value="${x.id}" ${tun && tun.id === x.id ? 'selected' : ''}>${esc(x.name)} (${x.t.map(pitchName).reverse().join(' ')})</option>`).join('')}<option value="custom" ${tun ? '' : 'selected'}>My own tuning</option></select>
          </div>
          ${tun ? '' : `<div class="inst-row"><span class="inst-k">Each string</span><div class="ed-strings">${s.tuning.map((m, r) => `<select data-i="string" data-row="${r}" aria-label="String ${r + 1}">${stringOptions(m)}</select>`).join('')}</div></div>`}
          <div class="inst-row"><span class="inst-k">Capo</span><input type="number" min="0" max="12" value="${s.capo}" data-i="capo" inputmode="numeric" aria-label="Capo fret"></div>
          ${s.active > 0 ? `<p class="hint">Every layer plays through one amp. Its sound is set on layer 1, ${esc(layerName(s, 0))}.</p>` : ''}
          ${s.inst === 'electric' && s.active === 0 ? `
            <div class="inst-row"><span class="inst-k">Sound</span><div class="seg" role="group" aria-label="Sound"><button type="button" aria-pressed="${!driven}" data-i="drive" data-v="clean">Clean</button><button type="button" aria-pressed="${driven}" data-i="drive" data-v="${this.lastAmp}">Distortion</button></div></div>
            ${driven ? `<div class="amp-pick" role="radiogroup" aria-label="Amp">${['crunch', 'lead', 'metal'].map((k) => `<button type="button" class="amp-card" role="radio" aria-checked="${t.drive === k}" data-i="drive" data-v="${k}"><b>${amps[k].name}</b><span>${esc(amps[k].about)}</span></button>`).join('')}</div>` : ''}` : ''}
          <div class="knobs" ${s.active > 0 ? 'hidden' : ''}>
            ${KNOBS.filter((k) => !k.drive || driven).map((k) => `<label class="knob"><span>${k.label}</span><input type="range" min="0" max="10" step="1" value="${t[k.k]}" data-knob="${k.k}"><output>${t[k.k]}</output></label>`).join('')}
          </div>
          <div class="row-btns">
            <button class="btn btn-accent" value="ok">${first ? 'Start writing' : 'Done'}</button>
            <button type="button" class="btn" data-i="try">Hear it</button>
          </div>
        </form>`;
        if (fk) { const n = d.querySelector(fk); if (n) n.focus({ preventScroll: true }); }
      };
      const change = (fn) => {
        this.edit(fn);
        if (window.RBTone) RBTone.set(toneOf(this.song));
        this.paintInstSum();
        draw();
      };
      d.onclick = (e) => {
        const b = e.target.closest('[data-i]');
        if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
        const v = b.dataset.v;
        switch (b.dataset.i) {
          case 'inst': if (v !== this.song.inst) { custom = false; this.setInstrument(v); draw(); } break;
          case 'strings': if (Number(v) !== this.song.tuning.length) { custom = false; this.setTuning(TUNINGS[v][0].t.slice()); draw(); } break;
          case 'nylon': change((s) => { s.tone.nylon = v === '1'; }); break;
          case 'drive': if (v !== 'clean') this.lastAmp = v; change((s) => { s.tone.drive = v; }); this.tryTone(); break;
          case 'try': this.tryTone(); break;
          default:
        }
      };
      d.onchange = (e) => {
        const x = e.target;
        if (x.dataset.i === 'tuning') {
          if (x.value === 'custom') { custom = true; draw(); return; }
          const t = (TUNINGS[this.song.tuning.length] || []).find((y) => y.id === x.value);
          if (t) { custom = false; this.setTuning(t.t.slice()); draw(); }
        } else if (x.dataset.i === 'string') {
          const t = this.song.tuning.slice();
          t[Number(x.dataset.row)] = Number(x.value);
          this.setTuning(t);
          draw();
        } else if (x.dataset.i === 'capo') {
          const v = Math.max(0, Math.min(12, Math.round(Number(x.value)) || 0));
          change((s) => { s.capo = v; });
        } else if (x.dataset.knob) {
          this.tryTone();
        }
      };
      d.oninput = (e) => {
        const x = e.target;
        if (!x.dataset.knob) return;
        this.song.tone[x.dataset.knob] = Number(x.value);
        x.nextElementSibling.textContent = x.value;
        if (window.RBTone) RBTone.set(toneOf(this.song));
        this.touched();
      };
      d.onclose = () => { this.el.sheet.focus({ preventScroll: true }); };
      draw();
      d.showModal();
    }
    setInstrument(inst) {
      const n = this.song.tuning.length;
      this.edit((s) => {
        s.inst = inst;
        if (inst === 'acoustic') s.tone.reverb = Math.max(s.tone.reverb, 3);
      });
      // Acoustic guitars here have six strings, and a bass four or five.
      if (inst === 'bass' && n > 5) this.setTuning(TUNINGS[4][0].t.slice());
      else if (inst !== 'bass' && (n < 6 || (inst === 'acoustic' && n !== 6))) this.setTuning(STD6[0].t.slice());
      if (window.RBTone) RBTone.set(toneOf(this.song));
      this.paintInstSum();
    }
    // A short power-chord riff through the current sound.
    tryTone() {
      clearTimeout(this.tryTimer);
      (this.riffTimers || []).forEach(clearTimeout);
      this.tryTimer = setTimeout(() => {
        const s = this.song, n = s.tuning.length, low = n - 1;
        const chord = (f, pm) => {
          const notes = {};
          [0, 2, 2].slice(0, Math.min(3, n)).forEach((add, k) => { notes[low - k] = pm ? { f: f + add, pm: 1 } : { f: f + add }; });
          return { d: 8, notes };
        };
        const riff = [chord(0, 1), chord(0, 1), chord(0), chord(3), chord(5)];
        const at = [0, 170, 340, 720, 1100];
        if (this.canHear()) this.riffTimers = riff.map((bt, k) => setTimeout(() => this.hearBeat(bt), at[k]));
        else this.riffTimers = riff.map((bt, k) => setTimeout(() => Pluck.play(this.midisOf(bt)), at[k]));
      }, 120);
    }

    // Notes are heard through the same synth and amp as playback, so what you hear while writing is what plays.
    canHear() {
      const p = this.player;
      return !!(p && p.ready && p.api && typeof p.api.playBeat === 'function' && !p.playing);
    }
    hearBeat(bt) {
      const s = this.song;
      const key = JSON.stringify([s.tuning, s.capo, s.inst, s.tone.drive, s.tone.nylon, bt.notes]);
      this.heard = this.heard || new Map();
      let beat = this.heard.get(key);
      if (!beat) {
        try {
          const one = { ...s, title: '', artist: '', tempo: 120, layers: null, active: 0, bars: [{ ts: [4, 4], tempo: null, section: '', beats: [{ d: 2, dots: 0, tu: 0, notes: bt.notes }] }] };
          beat = readTex(RBTone.playTex(toTex(one))).tracks[0].staves[0].bars[0].voices[0].beats[0];
        } catch (e) { beat = null; }
        if (this.heard.size > 300) this.heard.clear();
        if (beat) this.heard.set(key, beat);
      }
      if (beat) this.player.api.playBeat(beat);
      else Pluck.play(this.midisOf(bt));
    }
    midisOf(bt) {
      const s = this.song;
      return Object.entries(bt.notes).filter(([, n]) => !n.x).map(([r, n]) => s.tuning[r] + (s.capo || 0) + n.f + (n.nh ? 12 : 0));
    }

    // ---- editing ----
    snapshot() {
      this.undoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      if (this.undoStack.length > 400) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    edit(fn, opts) {
      if (!(opts && opts.noUndo)) this.snapshot();
      // Edits that add or remove beats shift positions, so the selection goes; edits on it keep it.
      if (!(opts && opts.keepSel)) this.sel = null;
      fn(this.song);
      this.clampCursor();
      this.touched(true);
    }
    touched(repaint) {
      this.dirty = true;
      if (repaint) this.paint();
      this.paintState();
      clearTimeout(this.texTimer);
      this.texTimer = setTimeout(() => { if (this.player) this.player.setTex(toTex(this.song)); }, 450);
      clearTimeout(this.draftTimer);
      this.draftTimer = setTimeout(() => this.writeDraft(), 400);
    }
    restoreFrom(json) {
      const o = JSON.parse(json);
      this.sel = null;
      // The title and artist have their own undo in the text boxes; leave them as typed.
      o.song.title = this.song.title; o.song.artist = this.song.artist;
      const layerWas = this.song.active, countWas = this.song.layers.length;
      this.song = o.song; this.cur = o.cur;
      this.el.tempo.value = this.song.tempo;
      if (window.RBTone) RBTone.set(toneOf(this.song));
      this.paintInstSum();
      // Undoing an edit made on another layer goes back to that layer.
      this.paintLayers(layerWas !== this.song.active || countWas !== this.song.layers.length);
      if (this.player && layerWas !== this.song.active) this.player.showTracks([this.song.active]);
      this.clampCursor();
      this.touched(true);
    }
    undo() {
      const prev = this.undoStack.pop();
      if (!prev) return;
      this.redoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      this.restoreFrom(prev);
    }
    redo() {
      const next = this.redoStack.pop();
      if (!next) return;
      this.undoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      this.restoreFrom(next);
    }

    clampCursor() {
      const c = this.cur, s = this.song;
      c.b = Math.max(0, Math.min(c.b, s.bars.length - 1));
      c.i = Math.max(0, Math.min(c.i, s.bars[c.b].beats.length - 1));
      c.s = Math.max(0, Math.min(c.s, s.tuning.length - 1));
    }
    curBar() { return this.song.bars[this.cur.b]; }
    curBeat() { return this.curBar().beats[this.cur.i]; }

    // Strings are counted from the top, so a 7th string is added below and the others keep their notes.
    setTuning(t) {
      const n = t.length;
      const lost = this.song.bars.some((b) => b.beats.some((bt) => Object.keys(bt.notes).some((r) => Number(r) >= n)));
      this.edit((s) => {
        s.tuning = t;
        for (const b of s.bars) for (const bt of b.beats) for (const r of Object.keys(bt.notes)) if (Number(r) >= n) delete bt.notes[r];
      });
      this.paintInstSum();
      if (lost) this.say('Notes on strings that are no longer there were removed. Undo brings them back.');
    }

    setNote(fret, combine) {
      const c = { ...this.cur };
      this.edit((s) => {
        const bt = s.bars[c.b].beats[c.i];
        const old = bt.notes[c.s] || {};
        const n = { ...old, f: fret };
        delete n.x; delete n.t;
        // Palm mute and let ring belong to the whole beat: a new note joins them.
        const other = Object.values(bt.notes)[0];
        if (!bt.notes[c.s] && other) BEAT_FX.forEach((p) => { if (other[p]) n[p] = 1; });
        bt.notes[c.s] = n;
        this.pop = { ...c };
      }, { noUndo: combine });
      this.audition([c.s]);
    }
    clearNote() {
      const bt = this.curBeat();
      if (!bt.notes[this.cur.s]) return false;
      this.edit(() => { delete bt.notes[this.cur.s]; });
      return true;
    }
    digit(d) {
      const c = this.cur, now = performance.now();
      const n = this.curBeat().notes[c.s];
      const L = this.lastDigit;
      if (L && L.b === c.b && L.i === c.i && L.s === c.s && now - L.t < 900 && n && !n.x && !n.t && n.f > 0 && n.f * 10 + d <= MAX_FRET) {
        this.lastDigit = null;
        this.setNote(n.f * 10 + d, true);
        return;
      }
      this.lastDigit = { ...c, t: now };
      this.setNote(d);
    }
    setDur(d) { this.edit(() => { this.selBeats().forEach((bt) => { bt.d = d; }); }, { keepSel: true }); }
    stepDur(dir) {
      const k = DURS.indexOf(this.curBeat().d);
      const next = DURS[Math.max(0, Math.min(DURS.length - 1, k + dir))];
      if (next !== this.curBeat().d || this.sel) this.setDur(next);
    }
    toggleDot() { const on = !this.selBeats().every((bt) => bt.dots); this.edit(() => { this.selBeats().forEach((bt) => { bt.dots = on ? 1 : 0; }); }, { keepSel: true }); }
    toggleTriplet() { const on = !this.selBeats().every((bt) => bt.tu); this.edit(() => { this.selBeats().forEach((bt) => { bt.tu = on ? 3 : 0; }); }, { keepSel: true }); }
    rest() {
      if (!this.selBeats().some((bt) => Object.keys(bt.notes).length)) return;
      this.edit(() => { this.selBeats().forEach((bt) => { bt.notes = {}; }); }, { keepSel: true });
    }
    toggleFx(p) {
      if (this.sel) { this.fxOnSel(p); return; }
      const bt = this.curBeat(), c = this.cur;
      const n = bt.notes[c.s];
      if (BEAT_FX.includes(p)) {
        const notes = Object.values(bt.notes);
        if (!notes.length) { this.say('Write a note on this beat first.'); return; }
        const on = !notes.every((x) => x[p]);
        this.edit(() => { Object.values(bt.notes).forEach((x) => { if (on) x[p] = 1; else delete x[p]; }); });
        return;
      }
      if (!n && p !== 'x' && p !== 't') { this.say('Write a note on this string first.'); return; }
      this.edit(() => {
        const note = bt.notes[c.s] || (bt.notes[c.s] = { f: 0 });
        if (p === 'b') {
          note.b = note.b === 4 ? 2 : note.b ? 0 : 4;
          if (!note.b) delete note.b;
        } else if (note[p]) {
          delete note[p];
          if (!n && (p === 'x' || p === 't')) delete bt.notes[c.s];
        } else {
          note[p] = 1;
          if (p === 'x') delete note.t;
          if (p === 't') { delete note.x; const pf = this.prevFret(c.b, c.i, c.s); if (pf != null) note.f = pf; }
        }
      });
      if (p === 'x' || p === 't') this.audition([c.s]);
    }
    prevFret(b, i, s) {
      for (let bb = b; bb >= 0; bb--) {
        const beats = this.song.bars[bb].beats;
        for (let ii = bb === b ? i - 1 : beats.length - 1; ii >= 0; ii--) {
          const n = beats[ii].notes[s];
          if (n && !n.x) return n.f;
        }
      }
      return null;
    }

    // Moving right past the end grows the tab: first fill the bar, then start a new one.
    right() {
      const c = this.cur, bar = this.curBar();
      this.lastDigit = null;
      if (c.i < bar.beats.length - 1) { c.i++; this.cursorMoved(); return; }
      const f = fillOf(this.song, c.b);
      if (f.state === 'short') {
        const d = WHOLE / this.curBeat().d <= f.want - f.have + 0.5 ? this.curBeat().d : fits(f.want - f.have);
        this.edit(() => { bar.beats.push(emptyBeat(d)); c.i++; });
        return;
      }
      if (c.b < this.song.bars.length - 1) { c.b++; c.i = 0; this.cursorMoved(); return; }
      const d = this.curBeat().d;
      this.edit((s) => { s.bars.push({ ts: null, tempo: null, section: '', beats: fillBeats(barLen(tsAt(s, c.b)), d) }); c.b++; c.i = 0; });
    }
    left() {
      const c = this.cur;
      this.lastDigit = null;
      if (c.i > 0) c.i--;
      else if (c.b > 0) { c.b--; c.i = this.curBar().beats.length - 1; }
      this.cursorMoved();
    }
    jumpBar(dir) {
      const c = this.cur;
      c.b = Math.max(0, Math.min(this.song.bars.length - 1, c.b + dir));
      c.i = 0;
      this.lastDigit = null;
      this.cursorMoved();
    }
    insertBeat() { this.edit(() => { this.curBar().beats.splice(this.cur.i, 0, emptyBeat(this.curBeat().d)); }); }
    removeBeat() {
      const bar = this.curBar();
      if (bar.beats.length <= 1) return;
      this.edit(() => { bar.beats.splice(this.cur.i, 1); });
    }
    fillGap(b) {
      const f = fillOf(this.song, b);
      if (f.state !== 'short') return;
      const last = this.song.bars[b].beats[this.song.bars[b].beats.length - 1];
      this.edit((s) => {
        const add = [];
        let left = f.want - f.have;
        const pref = last ? last.d : 4;
        while (left > 0.5) { const d = WHOLE / pref <= left + 0.5 ? pref : fits(left); add.push(emptyBeat(d)); left -= WHOLE / d; }
        s.bars[b].beats.push(...add);
        this.cur = { b, i: s.bars[b].beats.length - add.length, s: this.cur.s };
      });
    }
    setTs() {
      const num = Math.max(1, Math.min(32, Math.round(Number(this.el.tsNum.value)) || 4));
      const den = Number(this.el.tsDen.value) || 4;
      const b = this.cur.b;
      this.edit((s) => {
        s.bars[b].ts = [num, den];
        // Empty bars that follow this time signature are refilled to the new length.
        for (let k = b; k < s.bars.length; k++) {
          if (k > b && s.bars[k].ts) break;
          if (!hasNotes(s.bars[k])) s.bars[k].beats = fillBeats(barLen([num, den]), den >= 8 ? 8 : 4);
          // The other layers' empty bars too; one with nothing written there simply rests at the new length.
          const other = s.bars[k].other;
          if (other) Object.keys(other).forEach((id) => { if (!hasNotes({ beats: other[id] })) delete other[id]; });
        }
      });
    }
    addBar() {
      const c = this.cur;
      this.edit((s) => {
        s.bars.splice(c.b + 1, 0, { ts: null, tempo: null, section: '', beats: fillBeats(barLen(tsAt(s, c.b)), this.curBeat().d) });
        c.b++; c.i = 0;
      });
    }
    dupBar() {
      const c = this.cur;
      this.edit((s) => {
        const copy = clone(s.bars[c.b]);
        copy.ts = null; copy.section = ''; copy.tempo = null;
        s.bars.splice(c.b + 1, 0, copy);
        c.b++; c.i = 0;
      });
    }
    copyBar() { this.clip = { bars: [clone(this.curBar().beats)] }; this.say(`Copied bar ${this.cur.b + 1}.`); }
    // Whole bars are copied as bars; a run of beats is copied as beats.
    copySel() {
      if (!this.sel) { this.copyBar(); return; }
      const [lo, hi] = this.selRange(), s = this.song;
      const whole = lo.i === 0 && hi.i === s.bars[hi.b].beats.length - 1;
      if (whole) {
        this.clip = { bars: s.bars.slice(lo.b, hi.b + 1).map((b) => clone(b.beats)) };
        this.say(lo.b === hi.b ? `Copied bar ${lo.b + 1}.` : `Copied bars ${lo.b + 1}–${hi.b + 1}.`);
      } else {
        this.clip = { beats: this.selPositions().map(({ b, i }) => clone(s.bars[b].beats[i])) };
        this.say(`Copied ${this.clip.beats.length} beats. Ctrl+V puts them in at the cursor.`);
      }
    }
    pasteBar() {
      if (!this.clip) { this.say('Copy a bar or a selection first.'); return; }
      const c = this.cur, clip = clone(this.clip), n = this.song.tuning.length;
      // Copied on a layer with more strings: the notes on strings this layer doesn't have are left out.
      let dropped = false;
      const fit = (beat) => { Object.keys(beat.notes).forEach((r) => { if (Number(r) >= n) { delete beat.notes[r]; dropped = true; } }); return beat; };
      (clip.bars || [clip.beats]).forEach((beats) => beats.forEach(fit));
      if (dropped) this.say(`Notes on strings this layer doesn't have were left out.`);
      if (clip.bars) {
        // Bars paste over the bar at the cursor and the ones after it, adding bars at the end if needed.
        this.edit((s) => {
          clip.bars.forEach((beats, k) => {
            const at = c.b + k;
            if (s.bars[at]) s.bars[at].beats = beats;
            else s.bars.push({ ts: null, tempo: null, section: '', beats });
          });
        });
        this.sel = { a: { b: c.b, i: 0 }, z: { b: c.b + clip.bars.length - 1, i: this.song.bars[c.b + clip.bars.length - 1].beats.length - 1 } };
        c.i = 0;
      } else {
        this.edit(() => { this.curBar().beats.splice(c.i, 0, ...clip.beats); });
        this.sel = { a: { b: c.b, i: c.i }, z: { b: c.b, i: c.i + clip.beats.length - 1 } };
      }
      this.cursorMoved();
    }
    delBar() {
      const c = this.cur;
      if (this.song.bars.length === 1) { this.edit((s) => { s.bars[0].beats = fillBeats(barLen(tsAt(s, 0)), 4); c.i = 0; }); return; }
      // Bars are shared, so the bar goes from every layer.
      if (layersHaveNotes(this.song, c.b)) this.say(`Bar ${c.b + 1} was removed from every layer. Undo brings it back.`);
      this.edit((s) => {
        const gone = s.bars.splice(c.b, 1)[0];
        // Keep the time signature if the deleted bar was the one that set it.
        if (gone.ts && s.bars[c.b] && !s.bars[c.b].ts) s.bars[c.b].ts = gone.ts;
        if (c.b >= s.bars.length) c.b = s.bars.length - 1;
        c.i = 0;
      });
    }

    // ---- selection ----
    // A run of beats, possibly across bars. a is where it started, z where it ends (the cursor).
    selRange() {
      const { a, z } = this.sel;
      return (a.b < z.b || (a.b === z.b && a.i <= z.i)) ? [a, z] : [z, a];
    }
    selPositions() {
      if (!this.sel) return [{ b: this.cur.b, i: this.cur.i }];
      const [lo, hi] = this.selRange(), out = [];
      for (let b = lo.b; b <= hi.b; b++) {
        const n = this.song.bars[b].beats.length;
        for (let i = b === lo.b ? lo.i : 0; i <= (b === hi.b ? Math.min(hi.i, n - 1) : n - 1); i++) out.push({ b, i });
      }
      return out;
    }
    selBeats() { return this.selPositions().map(({ b, i }) => this.song.bars[b].beats[i]); }
    validSel() {
      const s = this.sel;
      if (!s) return;
      const ok = (p) => this.song.bars[p.b] && p.i < this.song.bars[p.b].beats.length;
      if (!ok(s.a) || !ok(s.z) || (s.a.b === s.z.b && s.a.i === s.z.i && !s.bars)) this.sel = null;
    }
    deselect() { this.sel = null; this.cursorMoved(); }
    selectAll() {
      const s = this.song, last = s.bars.length - 1;
      this.sel = { a: { b: 0, i: 0 }, z: { b: last, i: s.bars[last].beats.length - 1 }, bars: true };
      this.cur.b = last; this.cur.i = s.bars[last].beats.length - 1;
      this.cursorMoved();
    }
    selectBars(from, to) {
      const lo = Math.min(from, to), hi = Math.max(from, to);
      this.sel = { a: { b: lo, i: 0 }, z: { b: hi, i: this.song.bars[hi].beats.length - 1 }, bars: true, from };
      this.cur.b = to; this.cur.i = to === hi ? this.song.bars[hi].beats.length - 1 : 0;
      this.cursorMoved();
    }
    // Shift+arrows: grow or shrink the selection a beat at a time (with Ctrl, to the end of the bar).
    extendSel(dir, wholeBar) {
      const c = this.cur, s = this.song;
      if (!this.sel) this.sel = { a: { b: c.b, i: c.i }, z: { b: c.b, i: c.i } };
      let { b, i } = c;
      if (wholeBar) {
        if (dir > 0) { if (i === s.bars[b].beats.length - 1 && b < s.bars.length - 1) b++; i = s.bars[b].beats.length - 1; }
        else { if (i === 0 && b > 0) b--; i = 0; }
      } else if (dir > 0) {
        if (i < s.bars[b].beats.length - 1) i++; else if (b < s.bars.length - 1) { b++; i = 0; }
      } else if (i > 0) i--; else if (b > 0) { b--; i = s.bars[b].beats.length - 1; }
      c.b = b; c.i = i;
      this.sel.z = { b, i };
      this.sel.bars = false;
      this.validSel();
      this.cursorMoved();
    }
    // Effects on a selection: on for every note if any is missing it, otherwise off for all.
    fxOnSel(p) {
      const beats = this.selBeats().filter((bt) => Object.keys(bt.notes).length);
      const notes = beats.flatMap((bt) => Object.values(bt.notes));
      if (!notes.length) { this.say('There are no notes in the selection yet.'); return; }
      if (p === 'b') {
        const first = notes[0].b;
        const next = first === 4 ? 2 : first ? 0 : 4;
        this.edit(() => { notes.forEach((n) => { if (n.x) return; if (next) n.b = next; else delete n.b; }); }, { keepSel: true });
        return;
      }
      const on = !notes.every((n) => n[p]);
      this.edit(() => {
        this.selPositions().forEach(({ b, i }) => {
          Object.entries(this.song.bars[b].beats[i].notes).forEach(([r, n]) => {
            if (!on) { delete n[p]; return; }
            n[p] = 1;
            if (p === 'x') delete n.t;
            if (p === 't') { delete n.x; const pf = this.prevFret(b, i, Number(r)); if (pf != null) n.f = pf; }
          });
        });
      }, { keepSel: true });
      const name = (FX.find((f) => f.p === p) || {}).label || p;
      this.say(`${name} ${on ? 'on' : 'off'} for ${beats.length} beat${beats.length === 1 ? '' : 's'}.`);
    }
    // Alt+Up/Down: the selected notes (or the note at the cursor) move a fret.
    moveFrets(d) {
      const notes = this.sel ? this.selBeats().flatMap((bt) => Object.values(bt.notes)) : [this.curBeat().notes[this.cur.s]].filter(Boolean);
      const real = notes.filter((n) => !n.x && !n.t);
      if (!real.length) { this.say(this.sel ? 'There are no notes in the selection yet.' : 'Write a note here first.'); return; }
      if (real.some((n) => n.f + d < 0 || n.f + d > MAX_FRET)) { this.say(d > 0 ? `A note is already at fret ${MAX_FRET}.` : 'A note is already open (fret 0).'); return; }
      this.edit(() => { real.forEach((n) => { n.f += d; }); }, { keepSel: true });
      if (!this.sel) this.audition([this.cur.s]);
    }
    // Mouse: drag across beats to select. Bar numbers select whole bars.
    beatAt(x, y) {
      const el = document.elementFromPoint(x, y);
      if (!el || !this.el.sheet.contains(el)) return null;
      const col = el.closest('.ebt');
      if (col) return { b: Number(col.dataset.b), i: Number(col.dataset.i), s: el.closest('[data-s]') ? Number(el.closest('[data-s]').dataset.s) : null };
      const bar = el.closest('.eb');
      return bar ? { b: Number(bar.dataset.b), bar: true } : null;
    }
    sheetDown(e) {
      const el = this.el.sheet;
      if (window.RBTone) RBTone.wake();
      const gap = e.target.closest('.eb-gap');
      if (gap) { e.preventDefault(); this.fillGap(Number(gap.dataset.b)); el.focus({ preventScroll: true }); return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const top = e.target.closest('.eb-top');
      if (top) {
        e.preventDefault();
        const b = Number(top.closest('.eb').dataset.b), sel = this.sel;
        if (e.shiftKey && sel) this.selectBars(sel.bars && sel.from != null ? sel.from : this.selRange()[0].b, b);
        else if (e.pointerType !== 'mouse' && sel && sel.bars && sel.from != null && !(sel.a.b === b && sel.z.b === b)) this.selectBars(sel.from, b);
        else if (sel && sel.bars && sel.a.b === b && sel.z.b === b && e.pointerType !== 'mouse') this.deselect();
        else this.selectBars(b, b);
        if (e.pointerType !== 'touch') this.drag = { bars: true, from: b, id: e.pointerId };
        el.focus({ preventScroll: true });
        return;
      }
      const c = e.target.closest('[data-s]');
      if (!c) return;
      e.preventDefault();
      const at = { b: Number(c.dataset.b), i: Number(c.dataset.i) };
      if (e.shiftKey) {
        const anchor = this.sel ? this.sel.a : { b: this.cur.b, i: this.cur.i };
        this.sel = { a: anchor, z: at };
      } else this.sel = null;
      this.cur = { ...at, s: Number(c.dataset.s) };
      this.lastDigit = null;
      this.validSel();
      this.cursorMoved();
      // Only a mouse or pen drags to select; a finger scrolls the sheet.
      if (e.pointerType !== 'touch') this.drag = { anchor: this.sel ? this.sel.a : at, id: e.pointerId };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
      el.focus({ preventScroll: true });
    }
    sheetMove(e) {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) { this.drag = null; return; }
      const hit = this.beatAt(e.clientX, e.clientY);
      if (!hit) return;
      if (d.bars) { if (!this.sel || this.cur.b !== hit.b) this.selectBars(d.from, hit.b); return; }
      if (hit.bar) return;
      if (hit.b === this.cur.b && hit.i === this.cur.i) return;
      this.sel = { a: d.anchor, z: { b: hit.b, i: hit.i } };
      this.cur.b = hit.b; this.cur.i = hit.i;
      this.validSel();
      this.cursorMoved();
    }

    // ---- fretboard gestures ----
    // One gesture (any number of fingers, any amount of dragging) is one undo step.
    boardEdit(fn) {
      const g = this.gesture;
      this.edit(fn, { noUndo: !!(g && g.started) });
      if (g) g.started = true;
    }
    // Put a note on a string of the current beat; tapping the note that's already there takes it off.
    boardTap(row, fret, dragging) {
      const c = this.cur;
      c.s = row;
      const bt = this.curBeat(), had = bt.notes[row];
      if (had && !had.x && !had.t && had.f === fret) {
        if (dragging) return 'same';
        this.boardEdit(() => { delete bt.notes[row]; });
        return 'off';
      }
      this.boardEdit((s) => {
        const beat = s.bars[c.b].beats[c.i];
        const n = { ...(beat.notes[row] || {}), f: fret };
        delete n.x; delete n.t;
        // Palm mute and let ring belong to the whole beat: a new note joins them.
        const other = Object.values(beat.notes).find((x) => x !== beat.notes[row]);
        if (!beat.notes[row] && other) BEAT_FX.forEach((p) => { if (other[p]) n[p] = 1; });
        beat.notes[row] = n;
        this.pop = { b: c.b, i: c.i, s: row };
      });
      return 'on';
    }
    fretAt(x, y) {
      const el = document.elementFromPoint(x, y);
      const f = el && el.closest('[data-f]');
      return f && this.el.board.contains(f) ? { r: Number(f.dataset.r), f: Number(f.dataset.f), el: f } : null;
    }
    boardDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const hit = this.fretAt(e.clientX, e.clientY);
      if (!hit) return;
      if (e.pointerType === 'mouse') e.preventDefault(); // keep typing focus on the sheet
      // The board keeps hearing this finger even if it leaves, so letting go anywhere ends the gesture.
      try { this.el.board.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
      if (!this.gesture) this.gesture = { started: false, ptrs: new Map() };
      const res = this.boardTap(hit.r, hit.f, false);
      this.gesture.ptrs.set(e.pointerId, { r: hit.r, f: hit.f, off: res === 'off' });
      hit.el.classList.add('is-held');
      this.hearSoon(60);
    }
    boardMove(e) {
      const g = this.gesture, p = g && g.ptrs.get(e.pointerId);
      if (!p || p.off) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return;
      const hit = this.fretAt(e.clientX, e.clientY);
      if (!hit || (hit.r === p.r && hit.f === p.f)) return;
      // A quick drag can jump over a string between two moves: fill in the ones it passed.
      const step = hit.r > p.r ? 1 : -1;
      let added = false;
      for (let r = p.r + step; r !== hit.r && hit.r !== p.r; r += step) {
        const f = Math.round(p.f + ((hit.f - p.f) * (r - p.r)) / (hit.r - p.r));
        if (this.boardTap(r, f, true) === 'on') added = true;
      }
      p.r = hit.r; p.f = hit.f;
      if (this.boardTap(hit.r, hit.f, true) === 'on' || added) {
        this.el.board.querySelectorAll('.is-held').forEach((x) => x.classList.remove('is-held'));
        const btn = this.el.board.querySelector(`[data-r="${hit.r}"][data-f="${hit.f}"]`);
        if (btn) btn.classList.add('is-held');
        this.hearSoon(140);
      }
    }
    boardUp(e) {
      const g = this.gesture;
      if (!g || !g.ptrs.has(e.pointerId)) return;
      g.ptrs.delete(e.pointerId);
      if (g.ptrs.size) return;
      this.gesture = null;
      this.el.board.querySelectorAll('.is-held').forEach((x) => x.classList.remove('is-held'));
    }
    // Plays the whole beat once things settle, so a chord is heard as a chord.
    hearSoon(ms) {
      clearTimeout(this.hearTimer);
      this.hearTimer = setTimeout(() => this.audition(), ms);
    }
    clearBeat() {
      if (!Object.keys(this.curBeat().notes).length) return;
      this.edit(() => { this.curBeat().notes = {}; });
    }

    audition(rows) {
      if (!this.hear) return;
      const bt = this.curBeat();
      // Just the notes asked for, with what changes their sound (palm mute, harmonic, dead note).
      const notes = {};
      (rows || Object.keys(bt.notes).map(Number)).forEach((r) => {
        const n = bt.notes[r];
        if (!n) return;
        const f = n.t ? (this.prevFret(this.cur.b, this.cur.i, r) || 0) : n.f;
        const one = { f };
        ['pm', 'nh', 'x'].forEach((p) => { if (n[p]) one[p] = 1; });
        notes[r] = one;
      });
      if (!Object.keys(notes).length) return;
      if (this.canHear()) this.hearBeat({ d: 4, notes });
      else { const m = this.midisOf({ notes }); if (m.length) Pluck.play(m); }
    }

    // ---- keyboard ----
    onKey(e) {
      const k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (window.RBTone) RBTone.wake();
      const done = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { done(); this.moveFrets(k === 'ArrowUp' ? 1 : -1); return; }
      if (e.shiftKey && (k === 'ArrowRight' || k === 'ArrowLeft')) { done(); this.extendSel(k === 'ArrowRight' ? 1 : -1, ctrl); return; }
      if (k === 'Escape' && this.sel) { done(); this.deselect(); return; }
      // Moving the cursor without Shift lets go of the selection.
      if (this.sel && !e.shiftKey && /^(Arrow|Home|End)/.test(k)) { this.sel = null; }
      if (ctrl) {
        const lk = k.toLowerCase();
        if (lk === 'a') { done(); this.selectAll(); return; }
        if (lk === 'z' && !e.shiftKey) { done(); this.undo(); return; }
        if (lk === 'y' || (lk === 'z' && e.shiftKey)) { done(); this.redo(); return; }
        if (lk === 'c') { done(); if (this.sel) this.copySel(); else this.copyBar(); return; }
        if (lk === 'v') { done(); this.pasteBar(); return; }
        if (lk === 'd') { done(); this.dupBar(); return; }
        if (lk === 's') { done(); this.save(false); return; }
        if (k === 'Enter') { done(); this.addBar(); return; }
        if (k === 'ArrowRight') { done(); this.jumpBar(1); return; }
        if (k === 'ArrowLeft') { done(); this.jumpBar(-1); return; }
        if ((k === 'Delete' || k === 'Backspace') && e.shiftKey) { done(); this.delBar(); return; }
        return;
      }
      if (e.altKey) return;
      if (/^[0-9]$/.test(k)) { done(); this.digit(Number(k)); return; }
      switch (k) {
        case 'ArrowRight': done(); this.right(); return;
        case 'ArrowLeft': done(); this.left(); return;
        case 'ArrowUp': done(); if (this.cur.s > 0) { this.cur.s--; this.lastDigit = null; this.cursorMoved(); } return;
        case 'ArrowDown': done(); if (this.cur.s < this.song.tuning.length - 1) { this.cur.s++; this.lastDigit = null; this.cursorMoved(); } return;
        case 'Home': done(); this.cur.i = 0; this.cursorMoved(); return;
        case 'End': done(); this.cur.i = this.curBar().beats.length - 1; this.cursorMoved(); return;
        case 'Delete': case 'Backspace': done(); if (this.sel) this.rest(); else if (!this.clearNote()) this.removeBeat(); return;
        case '[': case '-': done(); this.stepDur(1); return;
        case ']': case '+': case '=': done(); this.stepDur(-1); return;
        case '.': done(); this.toggleDot(); return;
        case 'Enter': done(); this.audition(); return;
        case ' ': done(); this.playFromCursor(); return;
        default:
      }
      const lk = k.toLowerCase();
      if (lk === 't') { done(); this.toggleTriplet(); return; }
      if (lk === 'r') { done(); this.rest(); return; }
      if (lk === 'i' || k === 'Insert') { done(); this.insertBeat(); return; }
      if (lk === 'p') { done(); this.toggleFx('h'); return; }
      const fx = FX.find((f) => f.k === lk);
      if (fx) { done(); this.toggleFx(fx.p); }
    }

    // ---- drawing ----
    paint() {
      const s = this.song, n = s.tuning.length;
      const last = new Array(n).fill(null);
      const html = s.bars.map((bar, b) => {
        const f = fillOf(s, b);
        const ts = tsAt(s, b);
        const showTs = b === 0 || !sameTs(ts, tsAt(s, b - 1));
        const marks = [];
        if (bar.section) marks.push(`<span class="eb-sec">${esc(bar.section)}</span>`);
        if (b > 0 && bar.tempo) marks.push(`<span class="eb-tempo">${bar.tempo} BPM</span>`);
        const beams = beamsOf(bar.beats, ts);
        // A tuplet's number is written once, under the middle note of each group of three (or five...).
        const tuMark = bar.beats.map(() => false);
        for (let i = 0; i < bar.beats.length;) {
          const tu = bar.beats[i].tu;
          if (!tu) { i++; continue; }
          let j = i;
          while (j < bar.beats.length && bar.beats[j].tu === tu && j - i < tu) j++;
          tuMark[Math.floor((i + j - 1) / 2)] = true;
          i = j;
        }
        const beats = bar.beats.map((bt, i) => {
          const cells = [];
          for (let r = 0; r < n; r++) {
            const note = bt.notes[r];
            const txt = note ? cellText(note, last[r]) : '';
            if (note && !note.x) last[r] = note.t ? last[r] : note.f;
            cells.push(`<span class="ec" data-b="${b}" data-i="${i}" data-s="${r}">${txt ? `<b>${esc(txt)}</b>` : ''}</span>`);
          }
          const notes = Object.values(bt.notes);
          const pm = notes.length && notes.every((x) => x.pm), lr = notes.length && notes.every((x) => x.lr);
          return `<div class="ebt" data-b="${b}" data-i="${i}" style="width:${beatWidth(bt)}px">
            <span class="ebt-fx">${pm ? 'PM' : lr ? 'LR' : ''}</span>
            ${cells.join('')}
            <span class="est d${bt.d}${bt.dots ? ' dot' : ''}${notes.length ? '' : ' rest'}">${beams[i]}${bt.tu && tuMark[i] ? `<i>${bt.tu}</i>` : ''}</span>
          </div>`;
        }).join('');
        const gap = f.state === 'short' ? `<button type="button" class="eb-gap" data-b="${b}" style="width:${Math.max(24, Math.round(((f.want - f.have) / (WHOLE / 4)) * 30))}px" title="This bar is ${durText(f.want - f.have)} short. Click to fill it with rests." aria-label="Fill the rest of bar ${b + 1}">${'<i></i>'.repeat(n)}</button>` : '';
        return `<div class="eb is-${f.state}" data-b="${b}" style="--n:${n}">
          <div class="eb-top"><span class="eb-n">${b + 1}</span>${showTs ? `<span class="eb-ts">${ts[0]}/${ts[1]}</span>` : ''}${marks.join('')}</div>
          <div class="eb-body">${b === 0 ? `<div class="eb-tun">${s.tuning.map((m) => `<span>${pitchName(m)}</span>`).join('')}</div>` : ''}${beats}${gap}</div>
        </div>`;
      });
      // Only bars whose drawing changed are replaced, so the sheet doesn't rebuild under the cursor.
      const sheet = this.el.sheet, prev = this.barHtml;
      if (!prev || prev.length !== html.length || !sheet.contains(this.caret)) {
        sheet.innerHTML = html.join('');
        this.caret = this.caret || document.createElement('div');
        this.caret.className = 'ed-caret';
        this.caret.setAttribute('aria-hidden', 'true');
        sheet.appendChild(this.caret);
        this.caretPlaced = false;
      } else {
        const els = sheet.querySelectorAll(':scope > .eb');
        html.forEach((h, k) => { if (h !== prev[k] && els[k]) els[k].outerHTML = h; });
      }
      this.barHtml = html;
      if (this.pop) {
        const p = sheet.querySelector(`.ec[data-b="${this.pop.b}"][data-i="${this.pop.i}"][data-s="${this.pop.s}"] b`);
        if (p) p.classList.add('is-pop');
        this.pop = null;
      }
      this.cursorMoved(true);
    }

    cursorMoved(fromPaint) {
      const c = this.cur, sheet = this.el.sheet;
      this.clampCursor();
      sheet.querySelectorAll('.is-cur, .is-curcol, .is-curbar').forEach((x) => x.classList.remove('is-cur', 'is-curcol', 'is-curbar'));
      const bar = sheet.querySelector(`.eb[data-b="${c.b}"]`);
      if (bar) bar.classList.add('is-curbar');
      const col = sheet.querySelector(`.ebt[data-b="${c.b}"][data-i="${c.i}"]`);
      if (col) col.classList.add('is-curcol');
      const cell = col && col.querySelector(`[data-s="${c.s}"]`);
      if (cell) {
        cell.classList.add('is-cur');
        this.placeCaret(cell);
        if (!fromPaint || document.activeElement === sheet) {
          const r = cell.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
          if (r.top < sr.top || r.bottom > sr.bottom || r.left < sr.left || r.right > sr.right) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
      this.paintSel();
      this.paintTools();
      this.paintBoard();
      this.paintStatus();
    }
    paintSel() {
      const sheet = this.el.sheet;
      sheet.querySelectorAll('.is-sel, .is-selbar').forEach((x) => x.classList.remove('is-sel', 'is-selbar'));
      this.validSel();
      const bar = this.el.selbar;
      if (!this.sel) { bar.hidden = true; this.el.status.hidden = false; return; }
      const pos = this.selPositions();
      pos.forEach(({ b, i }) => { const col = sheet.querySelector(`.ebt[data-b="${b}"][data-i="${i}"]`); if (col) col.classList.add('is-sel'); });
      const [lo, hi] = this.selRange();
      const whole = lo.i === 0 && hi.i === this.song.bars[hi.b].beats.length - 1;
      if (whole) for (let b = lo.b; b <= hi.b; b++) { const e = sheet.querySelector(`.eb[data-b="${b}"]`); if (e) e.classList.add('is-selbar'); }
      const where = whole ? (lo.b === hi.b ? `bar ${lo.b + 1}` : `bars ${lo.b + 1}–${hi.b + 1}`) : (lo.b === hi.b ? `in bar ${lo.b + 1}` : `in bars ${lo.b + 1}–${hi.b + 1}`);
      this.el.selCount.textContent = `${pos.length} beat${pos.length === 1 ? '' : 's'} selected · ${where}`;
      const notes = pos.flatMap(({ b, i }) => Object.values(this.song.bars[b].beats[i].notes));
      bar.querySelectorAll('[data-act="fx"]').forEach((x) => x.setAttribute('aria-pressed', String(notes.length > 0 && notes.every((n) => n[x.dataset.v]))));
      bar.hidden = false;
      this.el.status.hidden = true;
    }

    // The cursor box glides to the new cell instead of jumping.
    placeCaret(cell) {
      const sheet = this.el.sheet;
      cell = cell || sheet.querySelector('.ec.is-cur');
      if (!this.caret || !cell) return;
      if (!this.resizeWatch && window.ResizeObserver) {
        // Bars re-wrap when the window or the page around the sheet changes size; keep the box on its cell.
        this.resizeWatch = new ResizeObserver(() => { this.caretPlaced = false; this.placeCaret(); });
        this.resizeWatch.observe(sheet);
      }
      const r0 = sheet.getBoundingClientRect(), r1 = cell.getBoundingClientRect();
      const x = r1.left - r0.left + sheet.scrollLeft - sheet.clientLeft, y = r1.top - r0.top + sheet.scrollTop - sheet.clientTop;
      const st = this.caret.style;
      if (!this.caretPlaced) { st.transition = 'none'; this.caretPlaced = true; requestAnimationFrame(() => { st.transition = ''; }); }
      st.transform = `translate(${x}px, ${y}px)`;
      st.width = `${r1.width}px`;
      st.height = `${r1.height}px`;
      this.caret.classList.remove('is-blink');
      void this.caret.offsetWidth;
      this.caret.classList.add('is-blink');
    }

    paintTools() {
      const bt = this.curBeat(), n = bt.notes[this.cur.s], beats = this.selBeats();
      // With a selection, a button shows as on only when it's on for all of it.
      const notes = this.sel ? beats.flatMap((x) => Object.values(x.notes)) : Object.values(bt.notes);
      this.root.querySelectorAll('.ed-toolbar [data-act="dur"]').forEach((x) => x.setAttribute('aria-pressed', String(beats.every((y) => y.d === Number(x.dataset.v)))));
      this.root.querySelector('[data-act="dot"]').setAttribute('aria-pressed', String(beats.every((y) => y.dots)));
      this.root.querySelector('[data-act="triplet"]').setAttribute('aria-pressed', String(beats.every((y) => y.tu)));
      let on = 0;
      this.root.querySelectorAll('.ed-toolbar [data-act="fx"]').forEach((x) => {
        const p = x.dataset.v;
        const pressed = BEAT_FX.includes(p) || this.sel ? notes.length > 0 && notes.every((y) => y[p]) : !!(n && n[p]);
        if (pressed) on++;
        x.setAttribute('aria-pressed', String(pressed));
        if (p === 'b') x.querySelector('[data-label]').textContent = n && n.b === 2 ? 'Half bend' : 'Bend';
      });
      this.el.fxCount.textContent = on ? ` · ${on}` : '';
      const bar = this.curBar(), ts = tsAt(this.song, this.cur.b), el = this.el;
      el.barName.textContent = `Bar ${this.cur.b + 1}`;
      if (document.activeElement !== el.tsNum) el.tsNum.value = ts[0];
      el.tsDen.value = String(ts[1]);
      if (document.activeElement !== el.section) el.section.value = bar.section || '';
      el.barTempoField.hidden = this.cur.b === 0;
      if (document.activeElement !== el.barTempo) el.barTempo.value = bar.tempo || '';
      this.root.querySelector('[data-act="undo"]').disabled = !this.undoStack.length;
      this.root.querySelector('[data-act="redo"]').disabled = !this.redoStack.length;
    }

    // The guitar: a neck drawn with wood, frets, strings and inlays, from the headstock to the body.
    // Frets get narrower up the neck as on a real one, but never too narrow to tap.
    paintBoard() {
      const s = this.song, n = s.tuning.length, bt = this.curBeat();
      const marks = [3, 5, 7, 9, 15, 17, 19, 21];
      const key = `${s.tuning.join()}|${s.capo}|${s.inst}`;
      const board = this.el.board;
      if (this.boardBuilt !== key) {
        const wide = [], narrow = [];
        for (let f = 1; f <= MAX_FRET; f++) {
          const k = 0.45 + 0.55 * Math.pow(2, -(f - 1) / 12);
          wide.push(`minmax(${Math.round(68 * k)}px,${k.toFixed(3)}fr)`);
          narrow.push(`${Math.max(38, Math.round(58 * k))}px`);
        }
        const bass = s.inst === 'bass';
        const wound = (r) => bass || r >= n - (s.inst === 'acoustic' ? 4 : 3);
        let deco = '<span class="fb-head"></span><span class="fb-nut"></span>';
        let nums = '<span></span><span>0</span>';
        for (let f = 1; f <= MAX_FRET; f++) {
          const dbl = f === 12 || f === 24;
          deco += `<span class="fb-fret">${marks.includes(f) ? '<b class="dot"></b>' : dbl ? '<b class="dot d1"></b><b class="dot d2"></b>' : ''}</span>`;
          nums += `<span class="${marks.includes(f) || dbl ? 'm' : ''}">${f}</span>`;
        }
        deco += '<span class="fb-body"><b class="pickup"></b></span>';
        nums += '<span></span>';
        let rows = '';
        for (let r = 0; r < n; r++) {
          const w = bass ? 2.4 + (r / Math.max(1, n - 1)) * 1.8 : 1 + (r / Math.max(1, n - 1)) * 2.2;
          rows += `<div class="fb-row${wound(r) ? ' wound' : ''}" style="--w:${w.toFixed(2)}px"><span class="fb-name">${pitchName(s.tuning[r])}</span>`;
          for (let f = 0; f <= MAX_FRET; f++) {
            rows += `<button type="button" class="fb-f${f === 0 ? ' open' : ''}" data-r="${r}" data-f="${f}" aria-label="${pitchName(s.tuning[r])} string, ${f === 0 ? 'open' : `fret ${f}`}"><i>${f}</i></button>`;
          }
          rows += '<span class="fb-end" aria-hidden="true"></span></div>';
        }
        // Dots sit between strings, never on one, whatever the number of strings.
        const k = Math.max(1, Math.round(n / 3)), pct = (x) => `${((x / n) * 100).toFixed(2)}%`;
        const dots = `--mid:${pct(Math.floor(n / 2))};--d1:${pct(k)};--d2:${pct(n - k)}`;
        board.dataset.inst = s.inst;
        board.innerHTML = `<div class="neck" style="--cols:${wide.join(' ')};--cols-s:${narrow.join(' ')}">
          <div class="fb-nums" aria-hidden="true">${nums}</div>
          <div class="fb-wood">
            <div class="fb-deco" aria-hidden="true" style="${dots}">${deco}</div>
            ${rows}
          </div>
        </div>`;
        this.boardBuilt = key;
      }
      board.querySelectorAll('.on, .row-cur').forEach((x) => x.classList.remove('on', 'row-cur'));
      const rowEl = board.querySelectorAll('.fb-row')[this.cur.s];
      if (rowEl) rowEl.classList.add('row-cur');
      const lit = [];
      Object.entries(bt.notes).forEach(([r, note]) => {
        if (note.x) return;
        const f = note.t ? this.prevFret(this.cur.b, this.cur.i, Number(r)) : note.f;
        const btn = board.querySelector(`[data-r="${r}"][data-f="${f}"]`);
        if (btn) { btn.classList.add('on'); lit.push(btn); }
      });
      // Follow the notes along the neck, unless a finger is on it.
      if (!this.gesture && lit.length) this.panBoard(lit);
    }
    // Slides the neck so the given frets are in view, like a camera following the hand.
    panBoard(cells) {
      const board = this.el.board;
      if (board.scrollWidth <= board.clientWidth + 2) return;
      const box = board.getBoundingClientRect();
      let lo = Infinity, hi = -Infinity;
      cells.forEach((c) => { const r = c.getBoundingClientRect(); lo = Math.min(lo, r.left); hi = Math.max(hi, r.right); });
      const pad = 70;
      if (lo >= box.left + 40 && hi <= box.right - 20) return;
      const mid = (lo + hi) / 2 - box.left + board.scrollLeft;
      const left = hi - lo > box.width - pad ? lo - box.left + board.scrollLeft - 40 : mid - box.width / 2;
      board.scrollTo({ left: Math.max(0, left), behavior: reduceMotion() ? 'auto' : 'smooth' });
    }

    paintStatus() {
      const c = this.cur, s = this.song, f = fillOf(s, c.b);
      let txt = `Bar ${c.b + 1} of ${s.bars.length} · beat ${c.i + 1} · ${pitchName(s.tuning[c.s])} string`;
      if (f.state === 'short') txt += ` · this bar is ${durText(f.want - f.have)} short`;
      if (f.state === 'over') txt += ` · this bar is ${durText(f.have - f.want)} too long`;
      this.el.status.textContent = txt;
      this.el.status.classList.toggle('is-warn', f.state === 'over');
    }

    paintState() {
      this.el.state.textContent = this.dirty ? 'Not saved' : (this.mode === 'own' ? 'Saved' : '');
      this.root.querySelector('[data-act="undo"]').disabled = !this.undoStack.length;
      this.root.querySelector('[data-act="redo"]').disabled = !this.redoStack.length;
    }

    say(msg) { if (this.opts.toast) this.opts.toast(msg); }

    // ---- preview and playback ----
    makePlayer() {
      if (this.player) this.player.destroy();
      this.player = new RBPlayer.Player(this.el.player, { kind: 'tex', tex: toTex(this.song) }, {
        toast: this.opts.toast,
        layer: () => this.song.active,
        onBeat: (beat) => this.playhead(beat),
        onBeatDown: (beat) => {
          if (!beat || !beat.voice || this.trackOf(beat) !== this.song.active) return;
          const b = beat.voice.bar.index, i = beat.index;
          if (this.song.bars[b] && this.song.bars[b].beats[i]) { this.cur.b = b; this.cur.i = i; this.cursorMoved(); }
        },
        onPlay: (on) => { if (!on) this.el.sheet.querySelectorAll('.is-play').forEach((x) => x.classList.remove('is-play')); },
      });
      if (this.opts.onPlayer) this.opts.onPlayer(this.player);
      this.paintState();
    }
    trackOf(beat) { try { return beat.voice.bar.staff.track.index; } catch (e) { return -1; } }
    playhead(beat) {
      const sheet = this.el.sheet, board = this.el.board;
      sheet.querySelectorAll('.is-play').forEach((x) => x.classList.remove('is-play'));
      board.querySelectorAll('.is-sound').forEach((x) => x.classList.remove('is-sound'));
      if (!beat || !beat.voice || this.trackOf(beat) !== this.song.active) return;
      const col = sheet.querySelector(`.ebt[data-b="${beat.voice.bar.index}"][data-i="${beat.index}"]`);
      if (col) col.classList.add('is-play');
      // The notes being played light up on the neck too, and the neck follows them.
      if (!this.player || !this.player.playing) return;
      const n = this.song.tuning.length, lit = [];
      (beat.notes || []).forEach((note) => {
        if (note.isDead) return;
        const cell = board.querySelector(`[data-r="${n - note.string}"][data-f="${note.fret}"]`);
        if (cell) { cell.classList.add('is-sound'); lit.push(cell); }
      });
      if (lit.length && !this.gesture) this.panBoard(lit);
    }
    // Brings the player up to date with the grid, then runs fn.
    synced(fn) {
      const p = this.player;
      const tex = toTex(this.song);
      if (p.item.tex === tex) { fn(); return; }
      clearTimeout(this.texTimer);
      const once = () => { p.api.midiLoaded.off(once); setTimeout(fn, 30); };
      p.api.midiLoaded.on(once);
      p.setTex(tex);
    }
    playFromCursor() {
      const p = this.player;
      if (!p || !p.ready || !p.api) { this.say('The sound is still loading.'); return; }
      if (p.playing) { p.api.pause(); return; }
      this.synced(() => {
        const mb = p.api.score && p.api.score.masterBars[this.cur.b];
        if (mb) {
          let t = mb.start;
          for (let i = 0; i < this.cur.i; i++) t += beatTicks(this.curBar().beats[i]);
          p.api.tickPosition = t;
        }
        p.api.play();
      });
    }

    // ---- saving and export ----
    async save(asCopy) {
      const s = this.song;
      if (!s.title.trim()) { this.el.title.focus(); this.say('Give the song a title first.'); return; }
      if (this.mode === 'own' && !asCopy) { this.doSave({ asCopy: false }); return; }
      const d = this.el.dlg;
      d.onclick = null; d.onchange = null; d.oninput = null; d.onclose = null;
      d.innerHTML = `<form method="dialog" class="dlg-form">
        <h2>${asCopy ? 'Save a copy' : 'Save to your library'}</h2>
        <p class="hint">${this.opts.signedIn ? 'Only you can open it, on any device you sign in on.' : 'It’s kept private in this browser. Sign in to have it on every device.'}</p>
        <label class="field"><span>Genre <em>(sets the look of its page)</em></span><select data-el="dGenre">${this.opts.genreOptions || ''}</select></label>
        <label class="check"><input type="checkbox" data-el="dRights" required><span>I have the right to use this music for my own practice and I’m responsible for what I add (see the <a href="terms.html" target="_blank">terms</a>).</span></label>
        <p class="form-error" data-el="dErr" role="alert"></p>
        <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>
      </form>`;
      const f = d.querySelector('form');
      const q = (k) => d.querySelector(`[data-el="${k}"]`);
      if (this.opts.genre) q('dGenre').value = this.opts.genre;
      f.addEventListener('submit', async (e) => {
        const btn = e.submitter;
        if (!btn || btn.value !== 'ok') return;
        e.preventDefault();
        if (!q('dRights').checked) { q('dErr').textContent = 'Tick the box to confirm.'; return; }
        btn.disabled = true;
        const ok = await this.doSave({ asCopy: true, genre: q('dGenre').value || null });
        if (ok) d.close(); else btn.disabled = false;
      });
      d.showModal();
    }
    async doSave(extra) {
      const tex = toTex(this.song);
      this.el.state.textContent = 'Saving…';
      try {
        const saved = await this.opts.onSave({ tex, title: this.song.title.trim(), artist: this.song.artist.trim(), ...extra });
        this.dirty = false;
        this.clearDraft();
        if (saved && saved.draftKey) this.draftKey = saved.draftKey;
        if (this.mode !== 'own') {
          this.mode = 'own';
          this.el.saveBtn.textContent = 'Save';
          this.el.saveCopy.hidden = false;
        }
        this.paintState();
        this.say('Saved to your library.');
        return true;
      } catch (e) {
        this.paintState();
        this.say(e.message || 'Couldn’t save.');
        return false;
      }
    }
    fileName(ext) { return `${(this.song.title || 'Untitled').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Untitled'}.${ext}`; }
    download(data, name, type) {
      const url = URL.createObjectURL(new Blob([data], { type }));
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    exportTex() { this.download(toTex(this.song), this.fileName('tex'), 'text/plain'); }
    exportGp() {
      const p = this.player;
      if (!p || !p.api || !p.api.score) { this.say('The score is still loading.'); return; }
      this.synced(() => {
        const score = p.api.score, s = this.song;
        // The player uses a clean guitar into the amp; the file should name each layer's real sound.
        const progs = score.tracks.map((t) => t.playbackInfo.program);
        const PROGS = { acousticguitarnylon: 24, acousticguitarsteel: 25, electricguitarclean: 27, overdrivenguitar: 29, distortionguitar: 30, electricbassfinger: 33 };
        score.tracks.forEach((t, k) => { if (s.layers[k]) t.playbackInfo.program = PROGS[soundOf({ inst: layerAt(s, k).inst, tone: s.tone })] || progs[k]; });
        try {
          const data = new alphaTab.exporter.Gp7Exporter().export(score, p.api.settings);
          this.download(data, this.fileName('gp'), 'application/octet-stream');
        } catch (e) { this.say('Couldn’t make the Guitar Pro file.'); }
        score.tracks.forEach((t, k) => { t.playbackInfo.program = progs[k]; });
      });
    }
  }

  window.RBEditor = {
    mount: (root, opts) => new Editor(root, opts),
    blank, toTex, parseTex, parseBytes, fromScore, lossless, fillOf, beatTicks, TUNINGS,
    normalize, switchLayer, addLayer, removeLayer, layerName, layerAt,
  };
})();

