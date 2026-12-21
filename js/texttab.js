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

  // ---- finding the tab lines ----
  // Text copied from web pages and programs brings long dashes, box-drawing bars and odd spaces.
  function normalize(text) {
    return String(text || '')
      .replace(/\t/g, '    ')
      .replace(/[\u2010-\u2015\u2212\u2500\u2501\u2504\u2505\u254C\u254D\uFE58\uFE63\uFF0D]/g, '-')
      .replace(/[\u2502\u2503\u2506\u2507\u00A6\uFF5C]/g, '|')
      .replace(/[\u00A0\u2000-\u200B\u202F\u3000]/g, ' ');
  }
  const TABCHARS = /[-0-9|:hpbrstvxXHPBRST\/\\~*().^<>\[\]=g ]/;
  // A string's line: an optional name (e, B, D#…), an optional bar line, then dashes and frets.
  // Text after the last bar line (x2, "repeat", a chord name) is left out instead of losing the line.
  function tabLine(raw) {
    const m = raw.match(/^\s*([A-Ga-g](?:#|b)?\d?)?\s*([|:]{0,2})(.*)$/);
    if (!m) return null;
    const label = m[1] || '';
    let body = m[3];
    if (!label && !m[2] && !/^\s*-/.test(body)) return null;
    const last = body.lastIndexOf('|');
    if (last >= 0) {
      const tail = body.slice(last + 1);
      if (!/^[-0-9hpbrstvxX\/\\~*().^<>=]*\s*$/.test(tail) || /\s\S/.test(tail)) body = body.slice(0, last + 1);
    } else {
      // No closing bar line: stop where the tab runs into words.
      const words = body.search(/\s{2,}[A-Za-z(]/);
      if (words > 0) body = body.slice(0, words);
    }
    body = body.replace(/\s+$/, '');
    const dashes = (body.match(/-/g) || []).length;
    if (dashes < 3) return null;
    let odd = 0;
    for (const ch of body) if (!TABCHARS.test(ch)) odd++;
    if (odd > body.length * 0.1) return null;
    // Palm-mute and let-ring lines (PM----|, let ring---) have words and no frets.
    if (!label && /[A-Za-z]{2}/.test(body) && !/\d/.test(body)) return null;
    if (!label && !/\d/.test(body) && /[A-Za-z]/.test(body)) return null;
    return { label, body };
  }

  // Systems of 4 to 8 string lines, each with the part it belongs to. A "Track 2" style heading, or
  // a system with a different number of strings, starts a new part.
  function collectSystems(text) {
    const systems = [];
    let cur = [], part = 0, heading = false;
    const flush = () => {
      if (!cur.length) return;
      // Extra lines without a string name in a named system are markings, not strings.
      let lines = cur;
      if (lines.filter((l) => l.label).length >= 4) lines = lines.filter((l) => l.label);
      if (lines.length >= 4) {
        const size = lines.length <= 8 ? lines.length : (systems.length ? systems[systems.length - 1].lines.length : 6);
        if (heading) part++;
        heading = false;
        for (let i = 0; i + size <= lines.length; i += size) systems.push({ lines: lines.slice(i, i + size), part });
      }
      cur = [];
    };
    for (const raw of normalize(text).split(/\r?\n/)) {
      const t = tabLine(raw);
      if (t) { cur.push(t); continue; }
      flush();
      if (/^\s*(track|part)\s*\d+\b/i.test(raw) && systems.length) heading = true;
    }
    flush();
    // Number the parts: by heading, then by string count.
    const parts = [];
    for (const sys of systems) {
      let p = parts.find((x) => x.key === sys.part && x.count === sys.lines.length);
      if (!p) { p = { key: sys.part, count: sys.lines.length, systems: [] }; parts.push(p); }
      p.systems.push(sys.lines);
    }
    return parts;
  }

  // ---- reading one system ----
  // Each string's notes with their column. A bend's target (7b9, 7b9r7) and a harmonic's brackets
  // belong to the note; they are not notes of their own.
  function notesOn(body, s) {
    const out = [];
    let c = 0;
    while (c < body.length) {
      const ch = body[c];
      if (ch === 'x' || ch === 'X') { out.push({ s, c, end: c, dead: true }); c++; continue; }
      if (!/\d/.test(ch)) { c++; continue; }
      const len = /\d/.test(body[c + 1] || '') && Number(body.slice(c, c + 2)) <= 30 ? 2 : 1;
      const fret = Number(body.slice(c, c + len));
      const n = { s, c, end: c + len - 1, fret };
      if (body[c - 1] === '<' || body[c - 1] === '[') n.nh = 1;
      if (body[c - 1] === '(') n.ghost = 1;
      let k = c + len;
      if (body[k] === '>' || body[k] === ']' || body[k] === ')') k++;
      const fx = body[k];
      if (fx === 'b' || fx === 'B') {
        const t = (body.slice(k + 1).match(/^\(?\d{1,2}\)?/) || [''])[0];
        const to = t ? Number(t.replace(/\D/g, '')) : fret + 2;
        let j = k + 1 + t.length, rel = false;
        if (body[j] === 'r' || body[j] === 'R') { rel = true; j++; j += (body.slice(j).match(/^\(?\d{1,2}\)?/) || [''])[0].length; }
        n.bend = { amt: to > fret ? Math.min(12, (to - fret) * 2) : 4, rel };
        k = j;
      } else if (fx === 'h' || fx === 'p' || fx === 'H' || fx === 'P') n.fx = 'h';
      else if (fx === '/' || fx === '\\' || fx === 's') n.fx = 'sl';
      else if (fx === '~' || fx === 'v') n.fx = 'v';
      out.push(n);
      c = n.bend ? k : c + len;
    }
    return out;
  }

  function readSystem(lines) {
    const width = Math.max(...lines.map((l) => l.body.length));
    // Bar lines: columns where most strings have a |.
    const pipes = [];
    for (let c = 0; c < width; c++) {
      if (lines.filter((l) => l.body[c] === '|').length > lines.length / 2) pipes.push(c);
    }
    const all = [];
    lines.forEach((l, s) => all.push(...notesOn(l.body, s)));
    all.sort((a, b) => a.c - b.c || a.s - b.s);
    // Notes on different strings that start in the same column, or inside a two-digit fret, are one chord.
    const beats = [];
    for (const n of all) {
      const b = beats[beats.length - 1];
      if (b && n.c <= b.end && !b.notes.some((m) => m.s === n.s)) { b.notes.push(n); b.end = Math.max(b.end, n.end); }
      else beats.push({ col: n.c, end: n.end, notes: [n] });
    }
    // Cut into bars at the bar lines. Empty bars are kept: they are rests.
    const edges = [-1, ...pipes, width];
    const bars = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const start = edges[i] + 1, end = edges[i + 1];
      const inBar = beats.filter((b) => b.col >= start && b.col < end);
      if (end - start < 2 && !inBar.length) continue; // || or a bar line at the very edge
      if (!inBar.length && (i === 0 || i === edges.length - 2) && end - start < 4) continue; // a stub before the first or after the last bar line
      bars.push({ start, end, beats: inBar, ruled: pipes.length > 0 });
    }
    return bars;
  }

  // ---- rhythm ----
  // Text tabs have no rhythm, only spacing. Inside a bar the spacing is read as time: the bar is cut
  // into sixteenths (thirty-seconds when the notes are closer) and every note starts on the nearest
  // one, so each bar is exactly full and parts played together stay together.
  // Grids a bar can be cut into, with the note values that fill a run of steps: [steps, value, dotted, tuplet].
  const GRIDS = {
    16: [[16, 1, 0, 0], [12, 2, 1, 0], [8, 2, 0, 0], [6, 4, 1, 0], [4, 4, 0, 0], [3, 8, 1, 0], [2, 8, 0, 0], [1, 16, 0, 0]],
    32: [[32, 1, 0, 0], [24, 2, 1, 0], [16, 2, 0, 0], [12, 4, 1, 0], [8, 4, 0, 0], [6, 8, 1, 0], [4, 8, 0, 0], [3, 16, 1, 0], [2, 16, 0, 0], [1, 32, 0, 0]],
    12: [[12, 1, 0, 0], [9, 2, 1, 0], [6, 2, 0, 0], [4, 2, 0, 3], [3, 4, 0, 0], [2, 4, 0, 3], [1, 8, 0, 3]],
    24: [[24, 1, 0, 0], [18, 2, 1, 0], [12, 2, 0, 0], [8, 2, 0, 3], [6, 4, 0, 0], [4, 4, 0, 3], [3, 8, 0, 0], [2, 8, 0, 3], [1, 16, 0, 3]],
  };
  function fitBar(bar, unit) {
    const beats = bar.beats;
    if (!beats.length) return { slots: [], res: 16 };
    // A little padding before the first note is layout, not a rest.
    let origin = bar.origin;
    if (origin == null) origin = beats[0].col - bar.start <= Math.max(2, unit) ? beats[0].col : bar.start + 1;
    // How long the bar is, counted in the gap between its notes: tabs space notes evenly and pad the
    // ends, so a bar of 4 eighths and a rest is about 8 gaps wide, not as wide as its dashes.
    const width = Math.max(1, bar.end - origin);
    const gaps = beats.slice(1).map((x, i) => x.col - beats[i].col).sort((p, q) => p - q);
    const g = gaps.length ? gaps[gaps.length >> 1] : Math.max(1, unit || 2);
    const last = beats[beats.length - 1].col - origin;
    let span = width;
    if (bar.origin == null) {
      let bestD = Infinity;
      for (const k of [4, 8, 16, 32, 6, 12, 24]) {
        const sp = k * g;
        // Triplet counts (6, 12, 24 to a bar) only when the bar has about that many notes.
        if (sp <= last || (k % 3 === 0 && beats.length < k * 0.75)) continue;
        const d = Math.abs(sp - width);
        if (d < bestD - 1e-9) { bestD = d; span = sp; }
      }
    }
    const pos = beats.map((b) => (b.col - origin) / span);
    // The grid that puts the notes closest to where they are written. Sixteenths are preferred, then
    // thirty-seconds; triplets only win when the spacing clearly asks for them (twelve even notes).
    let best = null;
    for (const [res, cost] of [[16, 0], [32, 0.004], [12, 0.01], [24, 0.014]]) {
      const slots = pos.map((x) => Math.round(x * res));
      if (!slots.every((x, i) => x >= 0 && x < res && (i === 0 || x > slots[i - 1]))) continue;
      const err = pos.reduce((e, x, i) => e + Math.abs(x - slots[i] / res), 0) / pos.length + cost;
      if (!best || err < best.err) best = { slots, res, err };
    }
    if (best) return best;
    // Too crowded even for thirty-seconds: keep the order, a thirty-second apart where they bunch up.
    const slots = [];
    pos.forEach((x, i) => slots.push(Math.min(32 - (pos.length - i), Math.max(i ? slots[i - 1] + 1 : 0, Math.round(x * 32)))));
    return { slots, res: 32 };
  }
  function beatTex(b) {
    const ns = b.notes.map((n) => {
      const fx = [];
      if (n.fx) fx.push(n.fx);
      if (n.bend) fx.push(n.bend.rel ? `b (0 ${n.bend.amt} 0)` : `b (0 ${n.bend.amt})`);
      if (n.nh) fx.push('nh');
      if (n.ghost) fx.push('g');
      return (n.dead ? `x.${n.s + 1}` : `${n.fret}.${n.s + 1}`) + (fx.length ? `{${fx.join(' ')}}` : '');
    });
    return ns.length === 1 ? ns[0] : `(${ns.join(' ')})`;
  }
  function barTex(bar, unit) {
    const { slots, res } = fitBar(bar, unit);
    const table = GRIDS[res];
    const out = [];
    // A note, then rests if its length isn't one note value (five sixteenths: a quarter and a rest).
    const put = (what, len) => {
      let first = true;
      while (len > 0) {
        const [l, d, dots, tu] = table.find((x) => x[0] <= len);
        const fx = [dots ? 'd' : '', tu ? `tu ${tu}` : ''].filter(Boolean).join(' ');
        out.push(`${first && what ? what : 'r'}.${d}${fx ? `{${fx}}` : ''}`);
        first = false;
        len -= l;
      }
    };
    if (!slots.length) put(null, res);
    else {
      if (slots[0] > 0) put(null, slots[0]);
      bar.beats.forEach((b, i) => put(beatTex(b), (i + 1 < slots.length ? slots[i + 1] : res) - slots[i]));
    }
    return out.join(' ');
  }

  const esc = (s) => String(s).replace(/\\/g, '').replace(/"/g, "'");

  function convert(text, opts = {}) {
    const parts = collectSystems(text);
    if (!parts.length) return { ok: false, error: 'No tab lines found. Each string needs its own line, like  e|---0---3---|' };
    // The usual gap between notes, for telling layout padding from a rest.
    const gaps = [];
    const read = parts.map((p) => p.systems.flatMap(readSystem));
    read.flat().forEach((bar) => bar.beats.forEach((b, i) => { if (i) gaps.push(b.col - bar.beats[i - 1].col); }));
    gaps.sort((a, b) => a - b);
    const unit = gaps.length ? gaps[gaps.length >> 1] : 2;
    let notes = 0;
    const tracks = [];
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      const tuning = tuningFrom(p.systems[0].map((l) => l.label), p.count);
      if (!tuning) { if (k === 0) return { ok: false, error: `A tab with ${p.count} strings isn't supported yet.` }; continue; }
      const bars = read[k];
      const texBars = [];
      for (const bar of bars) {
        // Too many notes for one bar of four beats, or no bar lines at all: cut it by spacing.
        if (bar.beats.length > 16 || (!bar.ruled && bar.beats.length > 8)) {
          const per = unit * 8; // the usual gap is an eighth, so eight of them make a bar
          const from = bar.beats[0].col;
          for (let s0 = from; s0 < bar.end; s0 += per) texBars.push(barTex({ start: s0, origin: s0, end: s0 + per, beats: bar.beats.filter((b) => b.col >= s0 && b.col < s0 + per) }, unit));
        } else texBars.push(barTex(bar, unit));
        notes += bar.beats.reduce((s, b) => s + b.notes.length, 0);
      }
      tracks.push({ count: p.count, tuning, bars: texBars });
    }
    if (!notes) return { ok: false, error: 'Found tab lines, but no fret numbers on them.' };
    // Parts can differ in length when a tab leaves one out for a while; shorter ones end in rests.
    const nBars = Math.max(...tracks.map((t) => t.bars.length));
    const body = tracks.map((t, k) => {
      const bass = t.count <= 5;
      const instrument = k === 0 && opts.instrument ? opts.instrument : bass ? 'electricbassfinger' : 'acousticguitarsteel';
      const name = bass ? 'Bass' : tracks.length > 1 ? `Guitar ${k + 1}` : 'Guitar';
      const bars = t.bars.concat(Array(nBars - t.bars.length).fill('r.1'));
      bars[0] = `\\ts (4 4) ${bars[0]}`;
      const lines = [];
      for (let i = 0; i < bars.length; i += 4) lines.push(bars.slice(i, i + 4).join(' | '));
      return { top: [`\\track ("${name}") { instrument ${instrument} }`, `\\tuning (${t.tuning.join(' ')})`], body: lines.join(' |\n') };
    });
    const head = [
      `\\title "${esc(opts.title || 'Untitled')}"`,
      opts.artist ? `\\artist "${esc(opts.artist)}"` : '',
      `\\tempo ${Math.round(opts.tempo || 90)}`,
    ].filter(Boolean);
    const tex = [...head, ...body[0].top, '.', body[0].body, ...body.slice(1).flatMap((t) => [...t.top, t.body])].join('\n');
    return { ok: true, tex, bars: nBars, notes, strings: tracks[0].count, tuning: tracks[0].tuning, parts: tracks.length };
  }

  window.TextTab = { convert, tuningFrom };
})();
