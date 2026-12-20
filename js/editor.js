// The tab editor: type frets into a grid or click a fretboard, and the score is redrawn underneath as you go.
// The editor keeps its own plain model of the song and writes alphaTex from it; the player only ever sees that text.
(() => {
  'use strict';

  const WHOLE = 3840; // ticks in a whole note, the same scale alphaTab uses
  const MAX_FRET = 24;
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const DURS = [1, 2, 4, 8, 16, 32];
  const DUR_NAME = { 1: 'Whole', 2: 'Half', 4: 'Quarter', 8: 'Eighth', 16: 'Sixteenth', 32: 'Thirty-second' };
  const TUNINGS = [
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
    { id: 'std7', name: '7-string', t: [64, 59, 55, 50, 45, 40, 35] },
    { id: 'std8', name: '8-string', t: [64, 59, 55, 50, 45, 40, 35, 30] },
    { id: 'bass', name: 'Bass', t: [43, 38, 33, 28] },
    { id: 'dropdbass', name: 'Bass, drop D', t: [43, 38, 33, 26] },
    { id: 'bass5', name: '5-string bass', t: [43, 38, 33, 28, 23] },
  ];
  const SOUNDS = [
    { id: 'acousticguitarsteel', name: 'Acoustic guitar', prog: [25] },
    { id: 'acousticguitarnylon', name: 'Nylon guitar', prog: [24] },
    { id: 'electricguitarclean', name: 'Clean electric', prog: [26, 27, 28] },
    { id: 'overdrivenguitar', name: 'Overdrive', prog: [29] },
    { id: 'distortionguitar', name: 'Distortion', prog: [30, 31] },
    { id: 'electricbassfinger', name: 'Bass', prog: [32, 33, 34, 35, 36, 37, 38, 39] },
  ];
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
    return { title: '', artist: '', tempo: 120, sound: 'acousticguitarsteel', tuning: TUNINGS[0].t.slice(), capo: 0, bars: [{ ts: [4, 4], tempo: null, section: '', beats: fillBeats(WHOLE, 4) }] };
  }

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
    const sound = SOUNDS.find((x) => x.id === song.sound) || SOUNDS[0];
    const head = [`\\title "${texStr(song.title || 'Untitled')}"`];
    if (song.artist) head.push(`\\artist "${texStr(song.artist)}"`);
    head.push(`\\tempo ${song.tempo}`);
    head.push(`\\track ("${texStr(sound.name)}") { instrument ${sound.id} }`);
    head.push(`\\tuning (${song.tuning.map(noteName).join(' ')})`);
    if (song.capo) head.push(`\\capo ${song.capo}`);
    head.push('.');
    const bars = song.bars.map((bar, i) => {
      const meta = [];
      const ts = tsAt(song, i);
      if (i === 0 || !sameTs(ts, tsAt(song, i - 1))) meta.push(`\\ts (${ts[0]} ${ts[1]})`);
      if (i > 0 && bar.tempo) meta.push(`\\tempo ${bar.tempo}`);
      if (bar.section) meta.push(`\\section "${texStr(bar.section)}"`);
      return [...meta, ...bar.beats.map(beatTex)].join(' ');
    });
    const lines = [];
    for (let i = 0; i < bars.length; i += 4) lines.push(bars.slice(i, i + 4).join(' | '));
    return `${head.join('\n')}\n${lines.join(' |\n')}`;
  }

  // ---------- score -> model (opening an existing tab) ----------
  function fromScore(score) {
    const lost = new Set();
    const tun = (st) => (st.stringTuning && st.stringTuning.tunings) || st.tuning || [];
    const track = score.tracks.find((t) => t.staves.some((st) => tun(st).length));
    if (!track) throw new Error('This tab has no guitar or bass part the editor can open.');
    if (score.tracks.length > 1) lost.add('the other instruments');
    const st = track.staves.find((s) => tun(s).length);
    const tuning = tun(st).slice();
    const n = tuning.length;
    const prog = track.playbackInfo ? track.playbackInfo.program : 25;
    const sound = (SOUNDS.find((x) => x.prog.includes(prog)) || (n <= 5 && tuning[0] < 50 ? SOUNDS[5] : SOUNDS[0])).id;
    const song = { title: score.title || '', artist: score.artist || '', tempo: Math.round(score.tempo) || 120, sound, tuning, capo: st.capo || 0, bars: [] };
    let lastTs = null;
    st.bars.forEach((bar, i) => {
      const mb = score.masterBars[i];
      const ts = [mb.timeSignatureNumerator, mb.timeSignatureDenominator];
      const autos = mb.tempoAutomations || (mb.tempoAutomation ? [mb.tempoAutomation] : []);
      const b = {
        ts: !lastTs || !sameTs(ts, lastTs) ? ts : null,
        tempo: i > 0 && autos.length ? Math.round(autos[0].value) : null,
        section: mb.section ? (mb.section.text || mb.section.marker || '') : '',
        beats: [],
      };
      lastTs = ts;
      if (mb.isRepeatStart || mb.repeatCount > 0 || mb.alternateEndings) lost.add('repeat signs');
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
        b.beats.push(beat);
      }
      if (!b.beats.length) b.beats = fillBeats(barLen(ts), 4);
      song.bars.push(b);
    });
    if (!song.bars.length) song.bars = blank().bars;
    return { song, lost: [...lost] };
  }
  function readTex(tex) {
    const imp = new alphaTab.importer.AlphaTexImporter();
    imp.initFromString(tex, new alphaTab.Settings());
    return imp.readScore();
  }
  function parseTex(tex) {
    const score = readTex(tex);
    return { ...fromScore(score), score };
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

  function noteIcon(d) {
    const head = d <= 2 ? '<ellipse cx="7" cy="17" rx="4.6" ry="3.4" transform="rotate(-20 7 17)" fill="none" stroke="currentColor" stroke-width="1.6"/>' : '<ellipse cx="7" cy="17" rx="4.6" ry="3.4" transform="rotate(-20 7 17)"/>';
    const stem = d >= 2 ? '<rect x="10.6" y="2" width="1.5" height="15"/>' : '';
    let flags = '';
    for (let i = 0; i < Math.log2(d) - 2; i++) flags += `<path d="M12 ${2 + i * 4}c3 2 5 4 4 8c-.5-2.5-2-4-4-5z"/>`;
    return `<svg viewBox="0 0 20 22" width="18" height="20" fill="currentColor" aria-hidden="true">${head}${stem}${flags}</svg>`;
  }

  // ---------- the editor ----------
  class Editor {
    constructor(root, opts) {
      this.root = root;
      this.opts = opts;
      this.song = opts.song || blank();
      this.mode = opts.mode || 'new';
      this.cur = { b: 0, i: 0, s: 0 };
      this.undoStack = [];
      this.redoStack = [];
      this.clip = null;
      this.lastDigit = null;
      this.dirty = false;
      this.hear = localStorage.getItem('rb.ed.hear') !== 'off';
      this.draftKey = opts.draftKey;
      this.restoreDraft();
      this.render();
      this.paint();
      this.makePlayer();
      this.onLeave = (e) => { if (this.dirty) { e.preventDefault(); e.returnValue = ''; } };
      window.addEventListener('beforeunload', this.onLeave);
    }

    destroy() {
      window.removeEventListener('beforeunload', this.onLeave);
      clearTimeout(this.texTimer);
      clearTimeout(this.draftTimer);
      if (this.dirty) this.writeDraft();
    }

    // ---- drafts: nothing typed is lost on a reload ----
    restoreDraft() {
      try {
        const d = JSON.parse(localStorage.getItem(this.draftKey) || 'null');
        // A draft older than the saved tab (saved later on another device) is not brought back.
        const fresh = !this.opts.updated || d.at > this.opts.updated;
        if (d && fresh && d.song && d.song.bars && d.song.bars.length && JSON.stringify(d.song) !== JSON.stringify(this.song)) {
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
      const tun = TUNINGS.find((t) => t.t.join() === s.tuning.join());
      this.root.innerHTML = `
        <div class="ed">
          <header class="ed-head">
            <div class="ed-names">
              <input class="ed-title" data-el="title" value="${esc(s.title)}" placeholder="Untitled" aria-label="Song title" maxlength="120" autocomplete="off">
              <input class="ed-artist" data-el="artist" value="${esc(s.artist)}" placeholder="Artist" aria-label="Artist" maxlength="120" autocomplete="off">
            </div>
            <div class="ed-save">
              <span class="ed-state" data-el="state" aria-live="polite"></span>
              <button class="btn btn-quiet btn-small" data-act="undo" title="Undo (Ctrl+Z)">Undo</button>
              <button class="btn btn-quiet btn-small" data-act="redo" title="Redo (Ctrl+Y)">Redo</button>
              <div class="ed-menu">
                <button class="btn btn-small" data-act="exportMenu" aria-expanded="false">Download</button>
                <div class="ed-pop" data-el="exportPop" hidden>
                  <button data-act="exportGp">Guitar Pro file (.gp)</button>
                  <button data-act="exportTex">alphaTex text (.tex)</button>
                </div>
              </div>
              ${this.mode === 'own' ? '<button class="btn btn-small" data-act="saveCopy">Save a copy</button>' : ''}
              <button class="btn btn-accent btn-small" data-act="save">${this.mode === 'own' ? 'Save' : 'Save to library'}</button>
            </div>
          </header>
          ${this.restored ? `<p class="ed-note" data-el="restoredNote">Restored the changes you hadn’t saved (${new Date(this.restored).toLocaleString()}). <button class="linklike" data-act="discardDraft">Discard them</button></p>` : ''}
          ${this.opts.lost && this.opts.lost.length ? `<p class="ed-note">The editor can’t show ${this.opts.lost.join(', ')} yet, so they were left out. Saving will create a new tab and keep the original as it was.</p>` : ''}

          <div class="ed-song" role="group" aria-label="Song settings">
            <label class="ed-field"><span>Tempo</span><input type="number" data-el="tempo" min="20" max="400" value="${s.tempo}" inputmode="numeric"></label>
            <label class="ed-field"><span>Tuning</span><select data-el="tuningPreset">
              ${TUNINGS.map((t) => `<option value="${t.id}" ${tun && tun.id === t.id ? 'selected' : ''}>${esc(t.name)} (${t.t.map(pitchName).reverse().join(' ')})</option>`).join('')}
              <option value="custom" ${tun ? '' : 'selected'}>Custom</option>
            </select></label>
            <div class="ed-strings" data-el="strings" role="group" aria-label="String tuning"></div>
            <label class="ed-field"><span>Capo</span><input type="number" data-el="capo" min="0" max="12" value="${s.capo}" inputmode="numeric"></label>
            <label class="ed-field"><span>Sound</span><select data-el="sound">${SOUNDS.map((x) => `<option value="${x.id}" ${x.id === s.sound ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
          </div>

          <div class="ed-tools" role="toolbar" aria-label="Note tools">
            <div class="ed-group" role="group" aria-label="Note length">
              ${DURS.map((d) => `<button class="ed-tool ed-dur" data-act="dur" data-v="${d}" title="${DUR_NAME[d]} note" aria-label="${DUR_NAME[d]} note" aria-pressed="false">${noteIcon(d)}</button>`).join('')}
              <button class="ed-tool" data-act="dot" aria-pressed="false" title="Dotted: half as long again (.)">Dot</button>
              <button class="ed-tool" data-act="triplet" aria-pressed="false" title="Triplet: three in the time of two (T)">Triplet</button>
              <button class="ed-tool" data-act="rest" title="Clear the beat to a rest (R)">Rest</button>
            </div>
            <div class="ed-group" role="group" aria-label="Effects">
              ${FX.map((f) => `<button class="ed-tool" data-act="fx" data-v="${f.p}" aria-pressed="false" title="${esc(f.title)}">${esc(f.label)}</button>`).join('')}
            </div>
          </div>

          <div class="ed-bar" role="group" aria-label="This bar">
            <span class="ed-bar-name" data-el="barName">Bar 1</span>
            <label class="ed-field ed-ts"><span>Time</span><input type="number" data-el="tsNum" min="1" max="32" inputmode="numeric" aria-label="Beats in the bar"><span class="ed-slash">/</span><select data-el="tsDen" aria-label="Beat length">${[2, 4, 8, 16].map((d) => `<option>${d}</option>`).join('')}</select></label>
            <label class="ed-field"><span>Section</span><input data-el="section" maxlength="40" placeholder="Verse, chorus…" autocomplete="off"></label>
            <label class="ed-field" data-el="barTempoField"><span>Tempo change</span><input type="number" data-el="barTempo" min="20" max="400" placeholder="none" inputmode="numeric"></label>
            <div class="ed-bar-btns">
              <button class="btn btn-small btn-quiet" data-act="addBar" title="New bar after this one (Ctrl+Enter)">Add bar</button>
              <button class="btn btn-small btn-quiet" data-act="dupBar" title="Repeat this bar after itself (Ctrl+D)">Duplicate</button>
              <button class="btn btn-small btn-quiet" data-act="copyBar" title="Ctrl+C">Copy</button>
              <button class="btn btn-small btn-quiet" data-act="pasteBar" title="Paste over this bar (Ctrl+V)">Paste</button>
              <button class="btn btn-small btn-quiet" data-act="delBar" title="Ctrl+Shift+Delete">Delete bar</button>
            </div>
          </div>

          <div class="ed-sheet" data-el="sheet" tabindex="0" role="application" aria-label="Tab. Arrow keys move, number keys write frets." aria-describedby="edStatus"></div>
          <p class="ed-status" id="edStatus" data-el="status" aria-live="polite"></p>

          <div class="ed-board-wrap">
            <div class="ed-board-head">
              <span class="ed-board-title">Fretboard</span>
              <span class="hint">Click a fret to put it on the current beat. Click it again to remove it.</span>
              <label class="check check-small"><input type="checkbox" data-el="hear" ${this.hear ? 'checked' : ''}><span>Hear notes as I write</span></label>
            </div>
            <div class="ed-board" data-el="board"></div>
          </div>

          <details class="ed-keys">
            <summary>Keyboard shortcuts</summary>
            <dl>
              <dt>Arrow keys</dt><dd>Move between beats and strings. Right on the last beat adds a new beat or bar.</dd>
              <dt>0–9</dt><dd>Fret number. Type two digits quickly for 10–24.</dd>
              <dt>Delete, Backspace</dt><dd>Remove the note; on an empty spot, remove the beat.</dd>
              <dt>[ and ]</dt><dd>Shorter or longer note</dd>
              <dt>. T R</dt><dd>Dotted, triplet, rest</dd>
              <dt>H S B V M E X N G L</dt><dd>Hammer/pull, slide, bend, vibrato, palm mute, let ring, dead note, harmonic, ghost, tie</dd>
              <dt>I</dt><dd>Insert a beat before this one</dd>
              <dt>Enter</dt><dd>Hear this beat</dd>
              <dt>Space</dt><dd>Play from here, or stop</dd>
              <dt>Ctrl+Enter, Ctrl+D</dt><dd>New bar, duplicate bar</dd>
              <dt>Ctrl+C, Ctrl+V</dt><dd>Copy and paste a bar</dd>
              <dt>Ctrl+Z, Ctrl+Y</dt><dd>Undo, redo</dd>
            </dl>
          </details>

          <div class="ed-preview">
            <div class="ed-preview-head"><span class="ed-board-title">Score</span><span class="hint">Redrawn as you write. Click a beat in the score to jump to it.</span></div>
            <div data-el="player"></div>
          </div>
        </div>
        <dialog class="dlg" data-el="dlg"></dialog>`;
      this.el = {};
      this.root.querySelectorAll('[data-el]').forEach((n) => { this.el[n.dataset.el] = n; });
      this.renderStrings();
      this.bind();
    }

    renderStrings() {
      const opts = (sel) => { let h = ''; for (let m = 76; m >= 21; m--) h += `<option value="${m}" ${m === sel ? 'selected' : ''}>${noteName(m)}</option>`; return h; };
      this.el.strings.innerHTML = this.song.tuning.map((m, r) => `<select data-row="${r}" aria-label="String ${r + 1}">${opts(m)}</select>`).join('');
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
      el.capo.addEventListener('change', () => {
        const v = Math.max(0, Math.min(12, Math.round(Number(el.capo.value)) || 0));
        el.capo.value = v;
        this.edit((s) => { s.capo = v; });
      });
      el.sound.addEventListener('change', () => this.edit((s) => { s.sound = el.sound.value; }));
      el.tuningPreset.addEventListener('change', () => {
        const t = TUNINGS.find((x) => x.id === el.tuningPreset.value);
        if (t) this.setTuning(t.t.slice());
      });
      el.strings.addEventListener('change', (e) => {
        const r = Number(e.target.dataset.row);
        const t = this.song.tuning.slice();
        t[r] = Number(e.target.value);
        this.setTuning(t);
      });
      el.tsNum.addEventListener('change', () => this.setTs());
      el.tsDen.addEventListener('change', () => this.setTs());
      el.section.addEventListener('change', () => this.edit((s) => { s.bars[this.cur.b].section = el.section.value.trim(); }));
      el.barTempo.addEventListener('change', () => {
        const v = Math.round(Number(el.barTempo.value));
        if (this.cur.b > 0) this.edit((s) => { s.bars[this.cur.b].tempo = v >= 20 && v <= 400 ? v : null; });
      });
      el.hear.addEventListener('change', () => { this.hear = el.hear.checked; localStorage.setItem('rb.ed.hear', this.hear ? 'on' : 'off'); });
      el.sheet.addEventListener('keydown', (e) => this.onKey(e));
      el.sheet.addEventListener('pointerdown', (e) => {
        const c = e.target.closest('[data-s]');
        const gap = e.target.closest('.eb-gap');
        if (gap) { e.preventDefault(); this.fillGap(Number(gap.dataset.b)); el.sheet.focus({ preventScroll: true }); return; }
        if (!c) return;
        e.preventDefault();
        this.cur = { b: Number(c.dataset.b), i: Number(c.dataset.i), s: Number(c.dataset.s) };
        this.lastDigit = null;
        this.cursorMoved();
        el.sheet.focus({ preventScroll: true });
      });
      el.board.addEventListener('click', (e) => {
        const f = e.target.closest('[data-f]');
        if (!f) return;
        const row = Number(f.dataset.r), fret = Number(f.dataset.f);
        this.cur.s = row;
        const n = this.curBeat().notes[row];
        if (n && !n.x && !n.t && n.f === fret) this.clearNote();
        else this.setNote(fret);
      });
      // Close the download menu when clicking elsewhere.
      this.root.addEventListener('pointerdown', (e) => {
        if (!e.target.closest('.ed-menu')) this.toggleExport(false);
      });
    }

    onClick(e) {
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b)) return;
      const a = b.dataset.act;
      const keep = () => this.el.sheet.focus({ preventScroll: true });
      switch (a) {
        case 'undo': this.undo(); break;
        case 'redo': this.redo(); break;
        case 'dur': this.setDur(Number(b.dataset.v)); keep(); break;
        case 'dot': this.toggleDot(); keep(); break;
        case 'triplet': this.toggleTriplet(); keep(); break;
        case 'rest': this.rest(); keep(); break;
        case 'fx': this.toggleFx(b.dataset.v); keep(); break;
        case 'addBar': this.addBar(); keep(); break;
        case 'dupBar': this.dupBar(); keep(); break;
        case 'copyBar': this.copyBar(); keep(); break;
        case 'pasteBar': this.pasteBar(); keep(); break;
        case 'delBar': this.delBar(); keep(); break;
        case 'save': this.save(false); break;
        case 'saveCopy': this.save(true); break;
        case 'exportMenu': this.toggleExport(); break;
        case 'exportGp': this.toggleExport(false); this.exportGp(); break;
        case 'exportTex': this.toggleExport(false); this.exportTex(); break;
        case 'discardDraft':
          if (this.saved) { this.song = this.saved; this.saved = null; }
          this.clearDraft();
          this.dirty = false;
          this.restored = null;
          this.undoStack = []; this.redoStack = [];
          this.render(); this.paint(); this.makePlayer();
          break;
        default:
      }
    }

    toggleExport(force) {
      const pop = this.el.exportPop;
      const open = force === undefined ? pop.hidden : force;
      pop.hidden = !open;
      this.root.querySelector('[data-act="exportMenu"]').setAttribute('aria-expanded', String(open));
    }

    // ---- editing ----
    snapshot() {
      this.undoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      if (this.undoStack.length > 400) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    edit(fn, opts) {
      if (!(opts && opts.noUndo)) this.snapshot();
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
    undo() {
      const prev = this.undoStack.pop();
      if (!prev) return;
      this.redoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      const o = JSON.parse(prev);
      // The title and artist have their own undo in the text boxes; leave them as typed.
      o.song.title = this.song.title; o.song.artist = this.song.artist;
      this.song = o.song; this.cur = o.cur;
      this.afterHistory();
    }
    redo() {
      const next = this.redoStack.pop();
      if (!next) return;
      this.undoStack.push(JSON.stringify({ song: this.song, cur: this.cur }));
      const o = JSON.parse(next);
      o.song.title = this.song.title; o.song.artist = this.song.artist;
      this.song = o.song; this.cur = o.cur;
      this.afterHistory();
    }
    afterHistory() {
      const s = this.song, el = this.el;
      el.title.value = s.title; el.artist.value = s.artist; el.tempo.value = s.tempo; el.capo.value = s.capo; el.sound.value = s.sound;
      const tun = TUNINGS.find((t) => t.t.join() === s.tuning.join());
      el.tuningPreset.value = tun ? tun.id : 'custom';
      this.renderStrings();
      this.clampCursor();
      this.touched(true);
    }

    clampCursor() {
      const c = this.cur, s = this.song;
      c.b = Math.max(0, Math.min(c.b, s.bars.length - 1));
      c.i = Math.max(0, Math.min(c.i, s.bars[c.b].beats.length - 1));
      c.s = Math.max(0, Math.min(c.s, s.tuning.length - 1));
    }
    curBar() { return this.song.bars[this.cur.b]; }
    curBeat() { return this.curBar().beats[this.cur.i]; }

    setTuning(t) {
      const n = t.length, lost = this.song.bars.some((b) => b.beats.some((bt) => Object.keys(bt.notes).some((r) => Number(r) >= n)));
      this.edit((s) => {
        s.tuning = t;
        for (const b of s.bars) for (const bt of b.beats) for (const r of Object.keys(bt.notes)) if (Number(r) >= n) delete bt.notes[r];
        if (n <= 5 && t[0] < 50 && s.sound !== 'electricbassfinger') s.sound = 'electricbassfinger';
        else if (n > 5 && s.sound === 'electricbassfinger') s.sound = 'acousticguitarsteel';
      });
      this.el.sound.value = this.song.sound;
      const tun = TUNINGS.find((x) => x.t.join() === t.join());
      this.el.tuningPreset.value = tun ? tun.id : 'custom';
      this.renderStrings();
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
    setDur(d) {
      this.edit(() => {
        const bt = this.curBeat();
        bt.d = d;
        if (d === 32 && bt.dots === 2) bt.dots = 1;
      });
    }
    stepDur(dir) {
      const k = DURS.indexOf(this.curBeat().d);
      const next = DURS[Math.max(0, Math.min(DURS.length - 1, k + dir))];
      if (next !== this.curBeat().d) this.setDur(next);
    }
    toggleDot() { this.edit(() => { const bt = this.curBeat(); bt.dots = bt.dots ? 0 : 1; }); }
    toggleTriplet() { this.edit(() => { const bt = this.curBeat(); bt.tu = bt.tu ? 0 : 3; }); }
    rest() { if (Object.keys(this.curBeat().notes).length) this.edit(() => { this.curBeat().notes = {}; }); }
    toggleFx(p) {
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
    insertBeat() {
      const c = this.cur;
      this.edit(() => { this.curBar().beats.splice(c.i, 0, emptyBeat(this.curBeat().d)); });
    }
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
    copyBar() { this.clip = clone(this.curBar().beats); this.say(`Copied bar ${this.cur.b + 1}.`); }
    pasteBar() {
      if (!this.clip) { this.say('Copy a bar first.'); return; }
      const beats = clone(this.clip);
      this.edit(() => { this.curBar().beats = beats; this.cur.i = 0; });
      this.say(`Pasted into bar ${this.cur.b + 1}.`);
    }
    delBar() {
      const c = this.cur;
      if (this.song.bars.length === 1) { this.edit((s) => { s.bars[0].beats = fillBeats(barLen(tsAt(s, 0)), 4); c.i = 0; }); return; }
      this.edit((s) => {
        const gone = s.bars.splice(c.b, 1)[0];
        // Keep the time signature if the deleted bar was the one that set it.
        if (gone.ts && s.bars[c.b] && !s.bars[c.b].ts) s.bars[c.b].ts = gone.ts;
        if (c.b === 0 && !s.bars[0].ts) s.bars[0].ts = tsAt({ bars: [gone] }, 0);
        if (c.b >= s.bars.length) c.b = s.bars.length - 1;
        c.i = 0;
      });
    }

    audition(rows) {
      if (!this.hear) return;
      const bt = this.curBeat(), s = this.song;
      const midis = (rows || Object.keys(bt.notes).map(Number)).map((r) => {
        const n = bt.notes[r];
        if (!n || n.x) return null;
        const f = n.t ? (this.prevFret(this.cur.b, this.cur.i, r) || 0) : n.f;
        return s.tuning[r] + (s.capo || 0) + f + (n.nh ? 12 : 0);
      }).filter((m) => m != null);
      if (midis.length) Pluck.play(midis);
    }

    // ---- keyboard ----
    onKey(e) {
      const k = e.key, ctrl = e.ctrlKey || e.metaKey;
      const done = () => { e.preventDefault(); e.stopPropagation(); };
      if (ctrl) {
        const lk = k.toLowerCase();
        if (lk === 'z' && !e.shiftKey) { done(); this.undo(); return; }
        if (lk === 'y' || (lk === 'z' && e.shiftKey)) { done(); this.redo(); return; }
        if (lk === 'c') { done(); this.copyBar(); return; }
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
        case 'Tab': return;
        case 'Delete': case 'Backspace': done(); if (!this.clearNote()) this.removeBeat(); return;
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
        const beats = bar.beats.map((bt, i) => {
          const cells = [];
          for (let r = 0; r < n; r++) {
            const note = bt.notes[r];
            const txt = note ? cellText(note, last[r]) : '';
            if (note && !note.x) last[r] = note.t ? last[r] : note.f;
            cells.push(`<span class="ec${note ? ' has' : ''}" data-b="${b}" data-i="${i}" data-s="${r}">${txt ? `<b>${esc(txt)}</b>` : ''}</span>`);
          }
          const notes = Object.values(bt.notes);
          const pm = notes.length && notes.every((x) => x.pm), lr = notes.length && notes.every((x) => x.lr);
          return `<div class="ebt" data-b="${b}" data-i="${i}" style="width:${beatWidth(bt)}px">
            <span class="ebt-fx">${pm ? 'PM' : lr ? 'LR' : ''}</span>
            ${cells.join('')}
            <span class="est d${bt.d}${bt.dots ? ' dot' : ''}${notes.length ? '' : ' rest'}">${bt.tu ? `<i>${bt.tu}</i>` : ''}</span>
          </div>`;
        }).join('');
        const gap = f.state === 'short' ? `<button type="button" class="eb-gap" data-b="${b}" style="width:${Math.max(24, Math.round(((f.want - f.have) / (WHOLE / 4)) * 30))}px" title="This bar is ${durText(f.want - f.have)} short. Click to fill it with rests." aria-label="Fill the rest of bar ${b + 1}"></button>` : '';
        return `<div class="eb is-${f.state}" data-b="${b}" style="--n:${n}">
          <div class="eb-top"><span class="eb-n">${b + 1}</span>${showTs ? `<span class="eb-ts">${ts[0]}/${ts[1]}</span>` : ''}${marks.join('')}</div>
          <div class="eb-body">${b === 0 ? `<div class="eb-tun">${s.tuning.map((m) => `<span>${pitchName(m)}</span>`).join('')}</div>` : ''}${beats}${gap}</div>
        </div>`;
      }).join('');
      this.el.sheet.innerHTML = html;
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
        if (!fromPaint || document.activeElement === sheet) {
          const r = cell.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
          if (r.top < sr.top || r.bottom > sr.bottom) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
      this.paintTools();
      this.paintBoard();
      this.paintStatus();
    }

    paintTools() {
      const bt = this.curBeat(), n = bt.notes[this.cur.s], notes = Object.values(bt.notes);
      this.root.querySelectorAll('[data-act="dur"]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.v) === bt.d)));
      this.root.querySelector('[data-act="dot"]').setAttribute('aria-pressed', String(!!bt.dots));
      this.root.querySelector('[data-act="triplet"]').setAttribute('aria-pressed', String(!!bt.tu));
      this.root.querySelectorAll('[data-act="fx"]').forEach((x) => {
        const p = x.dataset.v;
        const on = BEAT_FX.includes(p) ? notes.length > 0 && notes.every((y) => y[p]) : !!(n && n[p]);
        x.setAttribute('aria-pressed', String(on));
        if (p === 'b') x.textContent = n && n.b === 2 ? 'Half bend' : 'Bend';
      });
      const bar = this.curBar(), ts = tsAt(this.song, this.cur.b);
      const el = this.el;
      el.barName.textContent = `Bar ${this.cur.b + 1}`;
      if (document.activeElement !== el.tsNum) el.tsNum.value = ts[0];
      el.tsDen.value = String(ts[1]);
      if (document.activeElement !== el.section) el.section.value = bar.section || '';
      el.barTempoField.hidden = this.cur.b === 0;
      if (document.activeElement !== el.barTempo) el.barTempo.value = bar.tempo || '';
      this.root.querySelector('[data-act="undo"]').disabled = !this.undoStack.length;
      this.root.querySelector('[data-act="redo"]').disabled = !this.redoStack.length;
    }

    paintBoard() {
      const s = this.song, n = s.tuning.length, bt = this.curBeat();
      const frets = MAX_FRET;
      const marks = [3, 5, 7, 9, 15, 17, 19, 21];
      if (!this.boardBuilt || this.boardBuilt !== `${s.tuning.join()}|${s.capo}`) {
        let h = '<div class="fb-nums"><span></span>';
        for (let f = 0; f <= frets; f++) h += `<span class="${marks.includes(f) || f === 12 || f === 24 ? 'm' : ''}">${f}</span>`;
        h += '</div>';
        for (let r = 0; r < n; r++) {
          h += `<div class="fb-row" style="--w:${(1 + (r / Math.max(1, n - 1)) * 1.6).toFixed(2)}px"><span class="fb-name">${pitchName(s.tuning[r])}</span>`;
          for (let f = 0; f <= frets; f++) {
            const inlay = (marks.includes(f) && r === Math.floor(n / 2)) || ((f === 12 || f === 24) && (r === Math.floor(n / 2) - 1 || r === Math.floor(n / 2) + 1 - (n % 2 ? 0 : 0)));
            h += `<button type="button" class="fb-f${f === 0 ? ' open' : ''}${inlay ? ' inlay' : ''}" data-r="${r}" data-f="${f}" aria-label="${pitchName(s.tuning[r])} string, ${f === 0 ? 'open' : `fret ${f}`}"><i></i></button>`;
          }
          h += '</div>';
        }
        this.el.board.innerHTML = h;
        this.boardBuilt = `${s.tuning.join()}|${s.capo}`;
      }
      this.el.board.querySelectorAll('.on, .row-cur').forEach((x) => x.classList.remove('on', 'row-cur'));
      this.el.board.querySelectorAll('.fb-row')[this.cur.s]?.classList.add('row-cur');
      Object.entries(bt.notes).forEach(([r, note]) => {
        if (note.x) return;
        const f = note.t ? this.prevFret(this.cur.b, this.cur.i, Number(r)) : note.f;
        const btn = this.el.board.querySelector(`[data-r="${r}"][data-f="${f}"]`);
        if (btn) btn.classList.add('on');
      });
    }

    paintStatus() {
      const c = this.cur, s = this.song, f = fillOf(s, c.b);
      const bt = this.curBeat(), n = bt.notes[c.s];
      const str = `${pitchName(s.tuning[c.s])} string`;
      const what = n ? (n.x ? 'dead note' : n.t ? 'tied note' : `fret ${n.f}`) : 'empty';
      let fill = '';
      if (f.state === 'short') fill = ` · Bar is ${durText(f.want - f.have)} short`;
      if (f.state === 'over') fill = ` · Bar is ${durText(f.have - f.want)} too long`;
      this.el.status.textContent = `Bar ${c.b + 1} of ${s.bars.length} · beat ${c.i + 1} · ${str} · ${what} · ${DUR_NAME[bt.d].toLowerCase()}${bt.dots ? ', dotted' : ''}${bt.tu ? ', triplet' : ''}${fill}`;
      this.el.status.classList.toggle('is-warn', f.state === 'over');
    }

    paintState() {
      const st = this.el.state;
      st.textContent = this.dirty ? 'Not saved yet' : (this.mode === 'own' ? 'Saved' : '');
      this.root.querySelector('[data-act="undo"]').disabled = !this.undoStack.length;
      this.root.querySelector('[data-act="redo"]').disabled = !this.redoStack.length;
    }

    say(msg) { if (this.opts.toast) this.opts.toast(msg); }

    // ---- preview and playback ----
    makePlayer() {
      if (this.player) this.player.destroy();
      this.player = new RBPlayer.Player(this.el.player, { kind: 'tex', tex: toTex(this.song) }, {
        toast: this.opts.toast,
        onBeat: (beat) => this.playhead(beat),
        onBeatDown: (beat) => {
          if (!beat || !beat.voice) return;
          const b = beat.voice.bar.index, i = beat.index;
          if (this.song.bars[b] && this.song.bars[b].beats[i]) { this.cur.b = b; this.cur.i = i; this.cursorMoved(); }
        },
        onPlay: (on) => { if (!on) this.el.sheet.querySelectorAll('.is-play').forEach((x) => x.classList.remove('is-play')); },
      });
      if (this.opts.onPlayer) this.opts.onPlayer(this.player);
      this.paintState();
    }
    playhead(beat) {
      const sheet = this.el.sheet;
      sheet.querySelectorAll('.is-play').forEach((x) => x.classList.remove('is-play'));
      if (!beat || !beat.voice) return;
      const col = sheet.querySelector(`.ebt[data-b="${beat.voice.bar.index}"][data-i="${beat.index}"]`);
      if (col) col.classList.add('is-play');
    }
    playFromCursor() {
      const p = this.player;
      if (!p || !p.ready || !p.api) { this.say('The sound is still loading.'); return; }
      if (p.playing) { p.api.pause(); return; }
      // Bring the preview up to date first, then start from the beat under the cursor.
      clearTimeout(this.texTimer);
      const tex = toTex(this.song);
      const start = () => {
        const score = p.api.score;
        const mb = score && score.masterBars[this.cur.b];
        if (mb) {
          let t = mb.start;
          for (let i = 0; i < this.cur.i; i++) t += beatTicks(this.curBar().beats[i]);
          p.api.tickPosition = t;
        }
        p.api.play();
      };
      if (p.item.tex !== tex) {
        const once = () => { p.api.midiLoaded.off(once); setTimeout(start, 30); };
        p.api.midiLoaded.on(once);
        p.setTex(tex);
      } else start();
    }

    // ---- saving and export ----
    async save(asCopy) {
      const s = this.song;
      if (!s.title.trim()) { this.el.title.focus(); this.say('Give the song a title first.'); return; }
      const direct = this.mode === 'own' && !asCopy;
      if (direct) return this.doSave({ asCopy: false });
      const d = this.el.dlg;
      d.innerHTML = `<form method="dialog" class="dlg-form">
        <h2>${asCopy ? 'Save a copy' : 'Save to your library'}</h2>
        <p class="hint">${this.opts.signedIn ? 'It stays private: only you can open it, on any device you sign in on.' : 'It stays private, in this browser. Sign in to keep it on every device.'}</p>
        <label class="field"><span>Genre <em>(sets the mood of its page)</em></span><select data-el="dGenre">${this.opts.genreOptions || ''}</select></label>
        <label class="check"><input type="checkbox" data-el="dRights" required><span>I have the right to use this music for my own practice. I understand tabs are private and I’m responsible for what I add (see the <a href="terms.html" target="_blank">terms</a>).</span></label>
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
          const bar = this.root.querySelector('.ed-save');
          bar.querySelector('[data-act="save"]').textContent = 'Save';
          if (!bar.querySelector('[data-act="saveCopy"]')) bar.querySelector('[data-act="save"]').insertAdjacentHTML('beforebegin', '<button class="btn btn-small" data-act="saveCopy">Save a copy</button>');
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
      const go = () => {
        try {
          const data = new alphaTab.exporter.Gp7Exporter().export(p.api.score, p.api.settings);
          this.download(data, this.fileName('gp'), 'application/octet-stream');
        } catch (e) { this.say('Couldn’t make the Guitar Pro file.'); }
      };
      const tex = toTex(this.song);
      if (p.item.tex !== tex) {
        clearTimeout(this.texTimer);
        const once = () => { p.api.scoreLoaded.off(once); setTimeout(go, 0); };
        p.api.scoreLoaded.on(once);
        p.setTex(tex);
      } else go();
    }
  }

  window.RBEditor = {
    mount: (root, opts) => new Editor(root, opts),
    blank, toTex, parseTex, parseBytes, fromScore, lossless, fillOf, beatTicks, TUNINGS,
  };
})();
