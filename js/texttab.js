// Plain-text tab (the e|--3--5--| kind) to alphaTex.
// Text tabs carry no rhythm, so note lengths are guessed from the spacing between notes.
(function () {
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const STANDARD = {
    4: ['G2', 'D2', 'A1', 'E1'],
    5: ['G2', 'D2', 'A1', 'E1', 'B0'],
    6: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'],
    7: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2', 'B1'],
    8: ['E4', 'B3', 'G3', 'D3', 'A2', 'E2', 'B1', 'F#1'],
  };

  // A tab line: optional string name, then a run of dashes, frets and technique letters.
  const LINE = /^\s*([A-Ga-g](?:#|b)?\d?)?\s*([|:])?([-0-9|:hpbrs\/\\~xXvt*().^<>=PMHN ]*-{2,}[-0-9|:hpbrs\/\\~xXvt*().^<>=PMHN ]*)\s*$/;

  function noteIndex(name) {
    let n = name.charAt(0).toUpperCase() + name.slice(1).replace(/\d/g, '');
    if (FLAT[n]) n = FLAT[n];
    return NAMES.indexOf(n);
  }

  // String names, low string last as written. Octaves are assigned upwards from a low starting octave.
  function tuningFrom(labels, count) {
    if (labels.some((l) => !l || noteIndex(l) < 0)) return STANDARD[count] || null;
    const bass = count <= 5;
    let prev = -1;
    const out = [];
    for (let i = labels.length - 1; i >= 0; i--) {
      const idx = noteIndex(labels[i]);
      let midi;
      if (prev < 0) {
        // Lowest string: octave 2 for guitar (E2, D2, C2), octave 1 for bass. B and A on 7/8 strings sit lower.
        const oct = bass ? 1 : idx >= 9 && count >= 7 ? 1 : 2;
        midi = (oct + 1) * 12 + idx;
        if (bass && idx >= 11) midi -= 12; // low B on a 5-string bass is B0
      } else {
        midi = prev + 1;
        while (midi % 12 !== idx) midi++;
      }
      prev = midi;
      out.unshift(NAMES[midi % 12] + (Math.floor(midi / 12) - 1));
    }
    return out;
  }

  function collectBlocks(text) {
    const blocks = [];
    let cur = [];
    for (const raw of text.replace(/\t/g, '    ').split(/\r?\n/)) {
      const m = raw.match(LINE);
      if (m) cur.push({ label: m[1] || '', body: (m[2] ? '' : '') + m[3].replace(/\s+$/, '') });
      else if (cur.length) { blocks.push(cur); cur = []; }
    }
    if (cur.length) blocks.push(cur);
    // A block is one system of the tab: 4 to 8 strings. Longer runs are split into groups of the first block's size.
    const out = [];
    let size = 0;
    for (const b of blocks) {
      if (b.length < 4) continue;
      if (b.length <= 8) { out.push(b); size = size || b.length; continue; }
      const s = size || 6;
      for (let i = 0; i + s <= b.length; i += s) out.push(b.slice(i, i + s));
    }
    return out;
  }

  function parseBlock(lines) {
    const width = Math.max(...lines.map((l) => l.body.length));
    const bars = [];
    let beats = [];
    let barStart = 0;
    const taken = lines.map(() => new Set());
    for (let c = 0; c < width; c++) {
      const chars = lines.map((l) => l.body[c] || '');
      const pipes = chars.filter((ch) => ch === '|').length;
      if (pipes > lines.length / 2) {
        if (beats.length) bars.push({ beats, start: barStart, end: c });
        beats = [];
        barStart = c + 1;
        continue;
      }
      const notes = [];
      lines.forEach((l, s) => {
        if (taken[s].has(c)) return;
        const ch = chars[s];
        if (/\d/.test(ch)) {
          let len = 1;
          const two = l.body.slice(c, c + 2);
          if (/^\d\d$/.test(two) && Number(two) <= 30) len = 2;
          for (let k = 1; k < len; k++) taken[s].add(c + k);
          const fret = Number(l.body.slice(c, c + len));
          const after = l.body[c + len] || '';
          notes.push({ s: s + 1, fret, fx: effectOf(after) });
        } else if (ch === 'x' || ch === 'X') {
          notes.push({ s: s + 1, dead: true, fx: '' });
        }
      });
      if (notes.length) beats.push({ col: c, notes });
    }
    if (beats.length) bars.push({ beats, start: barStart, end: width });
    return bars;
  }

  function effectOf(ch) {
    if (ch === 'h' || ch === 'p' || ch === 'H' || ch === 'P') return 'h';
    if (ch === '/' || ch === '\\' || ch === 's') return 'sl';
    if (ch === 'b') return 'b (0 4)';
    if (ch === '~' || ch === 'v') return 'v';
    return '';
  }

  const DUR = [32, 16, 8, 4, 2, 1];
  function durationFor(gap, unit) {
    const eighths = gap / unit; // the most common gap counts as an eighth note
    let best = 8, bestErr = Infinity;
    for (const d of DUR) {
      const err = Math.abs(Math.log2(8 / d) - Math.log2(eighths));
      if (err < bestErr) { bestErr = err; best = d; }
    }
    return best;
  }

  function mode(values) {
    const count = new Map();
    let best = values[0] || 2, n = 0;
    for (const v of values) {
      const k = (count.get(v) || 0) + 1;
      count.set(v, k);
      if (k > n || (k === n && v < best)) { n = k; best = v; }
    }
    return best;
  }

  const esc = (s) => String(s).replace(/\\/g, '').replace(/"/g, "'");

  function convert(text, opts = {}) {
    const blocks = collectBlocks(text || '');
    if (!blocks.length) return { ok: false, error: 'No tab lines found. Each string needs its own line, like  e|---0---3---|' };
    const count = blocks[0].length;
    const tuning = tuningFrom(blocks[0].map((l) => l.label), count);
    if (!tuning) return { ok: false, error: `A tab with ${count} strings isn't supported yet.` };

    const allBars = [];
    for (const b of blocks) {
      if (b.length !== count) continue;
      allBars.push(...parseBlock(b));
    }
    const gaps = [];
    for (const bar of allBars) {
      for (let i = 1; i < bar.beats.length; i++) gaps.push(bar.beats[i].col - bar.beats[i - 1].col);
    }
    const unit = Math.max(1, mode(gaps));

    const out = [];
    let notes = 0;
    for (const bar of allBars) {
      const parts = bar.beats.map((beat, i) => {
        const next = i + 1 < bar.beats.length ? bar.beats[i + 1].col : Math.max(bar.end, beat.col + unit);
        const d = durationFor(Math.max(1, next - beat.col), unit);
        notes += beat.notes.length;
        const ns = beat.notes.map((n) => (n.dead ? `x.${n.s}` : `${n.fret}.${n.s}`) + (n.fx ? `{${n.fx}}` : ''));
        return (ns.length === 1 ? ns[0] : `(${ns.join(' ')})`) + `.${d}`;
      });
      if (parts.length) out.push(parts.join(' '));
    }
    if (!notes) return { ok: false, error: 'Found tab lines, but no fret numbers on them.' };

    const bass = count <= 5;
    const instrument = opts.instrument || (bass ? 'electricbassfinger' : 'acousticguitarsteel');
    const head = [
      `\\title "${esc(opts.title || 'Untitled')}"`,
      opts.artist ? `\\artist "${esc(opts.artist)}"` : '',
      `\\tempo ${Math.round(opts.tempo || 90)}`,
      `\\track ("${bass ? 'Bass' : 'Guitar'}") { instrument ${instrument} }`,
      `\\tuning (${tuning.join(' ')})`,
      '.',
    ].filter(Boolean);
    return { ok: true, tex: head.join('\n') + '\n' + out.join(' |\n'), bars: out.length, notes, strings: count, tuning };
  }

  window.TextTab = { convert, tuningFrom };
})();
