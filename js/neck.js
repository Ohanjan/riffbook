/* Riffbook: the guitar neck. Drawn in HTML and CSS (styles.css, "The guitar neck"), used by the editor,
   where frets are buttons you tap, and by tab pages, where it shows what is being played. */
(function () {
  'use strict';

  const MAX_FRET = 24;
  const MARKS = [3, 5, 7, 9, 15, 17, 19, 21];
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // o: { tuning: MIDI notes, highest string first; names: a name per string; inst: 'electric' | 'acoustic' | 'bass';
  //      interactive: frets are buttons (the editor) or plain marks (tab pages) }
  function build(board, o) {
    const n = o.tuning.length, bass = o.inst === 'bass';
    // Frets get narrower up the neck as on a real one, but never too narrow to tap.
    const wide = [], narrow = [];
    for (let f = 1; f <= MAX_FRET; f++) {
      const k = 0.45 + 0.55 * Math.pow(2, -(f - 1) / 12);
      wide.push(`minmax(${Math.round(68 * k)}px,${k.toFixed(3)}fr)`);
      narrow.push(`${Math.max(38, Math.round(58 * k))}px`);
    }
    const wound = (r) => bass || r >= n - (o.inst === 'acoustic' ? 4 : 3);
    let deco = '<span class="fb-head"></span><span class="fb-nut"></span>';
    let nums = '<span></span><span>0</span>';
    for (let f = 1; f <= MAX_FRET; f++) {
      const dbl = f === 12 || f === 24;
      deco += `<span class="fb-fret">${MARKS.includes(f) ? '<b class="dot"></b>' : dbl ? '<b class="dot d1"></b><b class="dot d2"></b>' : ''}</span>`;
      nums += `<span class="${MARKS.includes(f) || dbl ? 'm' : ''}">${f}</span>`;
    }
    deco += '<span class="fb-body"><b class="pickup"></b></span>';
    nums += '<span></span>';
    let rows = '';
    for (let r = 0; r < n; r++) {
      const w = bass ? 2.4 + (r / Math.max(1, n - 1)) * 1.8 : 1 + (r / Math.max(1, n - 1)) * 2.2;
      const name = o.names[r];
      rows += `<div class="fb-row${wound(r) ? ' wound' : ''}" style="--w:${w.toFixed(2)}px"><span class="fb-name">${name}</span>`;
      for (let f = 0; f <= MAX_FRET; f++) {
        rows += o.interactive
          ? `<button type="button" class="fb-f${f === 0 ? ' open' : ''}" data-r="${r}" data-f="${f}" aria-label="${name} string, ${f === 0 ? 'open' : `fret ${f}`}"><i>${f}</i></button>`
          : `<span class="fb-f${f === 0 ? ' open' : ''}" data-r="${r}" data-f="${f}"><i>${f}</i></span>`;
      }
      rows += '<span class="fb-end" aria-hidden="true"></span></div>';
    }
    // Dots sit between strings, never on one, whatever the number of strings.
    const k = Math.max(1, Math.round(n / 3)), pct = (x) => `${((x / n) * 100).toFixed(2)}%`;
    const dots = `--mid:${pct(Math.floor(n / 2))};--d1:${pct(k)};--d2:${pct(n - k)}`;
    board.dataset.inst = o.inst;
    board.innerHTML = `<div class="neck" style="--cols:${wide.join(' ')};--cols-s:${narrow.join(' ')}">
      <div class="fb-nums" aria-hidden="true">${nums}</div>
      <div class="fb-wood">
        <div class="fb-deco" aria-hidden="true" style="${dots}">${deco}</div>
        ${rows}
      </div>
    </div>`;
  }

  // Slides the neck so the given frets are in view, like a camera following the hand.
  function pan(board, cells) {
    if (!cells.length || board.scrollWidth <= board.clientWidth + 2) return;
    const box = board.getBoundingClientRect();
    let lo = Infinity, hi = -Infinity;
    cells.forEach((c) => { const r = c.getBoundingClientRect(); lo = Math.min(lo, r.left); hi = Math.max(hi, r.right); });
    if (lo >= box.left + 40 && hi <= box.right - 20) return;
    const mid = (lo + hi) / 2 - box.left + board.scrollLeft;
    const left = hi - lo > box.width - 70 ? lo - box.left + board.scrollLeft - 40 : mid - box.width / 2;
    board.scrollTo({ left: Math.max(0, left), behavior: reduceMotion() ? 'auto' : 'smooth' });
  }

  window.RBNeck = { build, pan, MAX_FRET };
})();
