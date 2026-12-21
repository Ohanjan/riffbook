// Screens and routing.
(function () {
  const C = window.RB_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pad = (n) => String(n).padStart(2, '0');
  const mins = (s) => Math.round(s / 60);
  const ACCEPT = ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'xml', 'musicxml', 'mxl', 'capx', 'tex'];
  const RIGHTS = {
    own: 'I wrote this song',
    pd: 'The song is in the public domain',
    permission: 'I have the rights holder’s permission',
  };
  const MAX_FILE = 5 * 1024 * 1024;
  // Recordings are turned into a tab on this device and never stored or uploaded.
  const AUDIO = ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'webm'];
  const MAX_AUDIO = 80 * 1024 * 1024;
  const MAX_LISTEN = 240; // seconds of a recording turned into a tab at once
  const MAX_LENGTH = 20 * 60; // longer recordings would need too much memory to open
  let pendingAudio = null; // a tab made from a recording, on its way to the editor

  document.title = C.name;
  document.querySelectorAll('[data-name]').forEach((n) => { n.textContent = C.name; });

  // ---------- toast ----------
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ---------- router ----------
  let player = null;
  let spin = null;
  let editor = null;
  let renderSeq = 0;
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [name, ...rest] = h.split('/');
    return { name: name || 'library', arg: decodeURIComponent(rest.join('/')) };
  }
  async function go() {
    const r = route();
    const seq = ++renderSeq;
    const swap = async () => {
      if (editor) { editor.destroy(); editor = null; }
      if (player) { player.destroy(); player = null; }
      if (spin) { spin.destroy(); spin = null; }
      if (!['tab', 'library', 'lectern', 'community'].includes(r.name)) Cover.apply(null);
      document.body.dataset.route = r.name;
      view.classList.remove('enter');
      const fn = ROUTES[r.name] || ROUTES.library;
      await fn(r.arg, seq);
      if (seq !== renderSeq) return;
      void view.offsetWidth;
      view.classList.add('enter');
      markNav(r.name === 'create' ? 'add' : r.name);
      window.scrollTo(0, 0);
    };
    pluck();
    let ran = null;
    const once = () => (ran = ran || swap());
    if (document.startViewTransition && !reduceMotion() && !document.hidden && view.childElementCount) {
      const t = document.startViewTransition(once);
      t.ready.catch(() => {});
      t.finished.catch(() => {});
      // A page that isn't being drawn (background tab) never starts the transition; don't wait for it.
      await Promise.race([t.updateCallbackDone.catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
      if (!ran) { t.skipTransition(); await once(); }
    } else await once();
  }
  function markNav(name) {
    document.querySelectorAll('.nav a').forEach((a) => {
      a.toggleAttribute('aria-current', a.dataset.route === name);
    });
  }
  // The six string lines under the header vibrate briefly when the page changes.
  function pluck() {
    if (reduceMotion()) return;
    const s = $('.strings');
    s.classList.remove('pluck');
    void s.offsetWidth;
    s.classList.add('pluck');
  }

  const MODE_NEXT = { system: 'light', light: 'dark', dark: 'system' };
  const MODE_TEXT = { system: 'Auto', light: 'Light', dark: 'Dark' };
  const MODE_ICON = {
    system: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 .75v2M8 13.25v2M.75 8h2M13.25 8h2M2.9 2.9l1.4 1.4M11.7 11.7l1.4 1.4M2.9 13.1l1.4-1.4M11.7 4.3l1.4-1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    dark: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.6 10.4A6.25 6.25 0 0 1 5.6 2.4a6.25 6.25 0 1 0 8 8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  };
  function modeButton() {
    const b = $('#modeBtn');
    const m = Cover.getMode();
    b.innerHTML = `${MODE_ICON[m]}<span>${MODE_TEXT[m]}</span>`;
    b.setAttribute('aria-label', `Colour mode: ${MODE_TEXT[m]}. Change to ${MODE_TEXT[MODE_NEXT[m]]}`);
  }
  function header() {
    const u = Cloud.enabled && Cloud.auth.user();
    $('#acct').innerHTML = Cloud.enabled
      ? (u ? `<a href="#/account" class="acct-link" data-route="account">${esc(u.email)}</a>` : '<a href="#/signin" class="btn btn-small" data-route="signin">Sign in</a>')
      : '';
    $('#navCommunity').hidden = !Cloud.enabled;
  }

  // ---------- the record flow: sleeves in a vertical column, the middle one facing you ----------
  // Sleeves above the middle tilt away at the top, sleeves below tilt away at the bottom.
  // Scroll, drag, the arrow keys or the rail move through them. The middle record gives the page its colours
  // as soon as it reaches the middle, and slides out of its sleeve once the column stops.
  function shelf({ kind, items, headHTML, filtersHTML = '', stage, empty, addSlot = false }) {
    const pickKey = `rb.pick.${kind}`;
    const still = reduceMotion();
    view.innerHTML = `
      <section class="shelf shelf-${kind}">
        <div class="dig-head">${headHTML}${filtersHTML}</div>
        <div class="dig">
          <div class="flow" tabindex="0" role="listbox" aria-label="${kind === 'lectern' ? 'Lessons' : 'Records'}" data-el="flow">
            <div class="flow-track" data-el="track"></div>
            <div class="rail" data-el="rail"></div>
            <span class="flow-pos num" aria-hidden="true" data-el="pos"></span>
          </div>
        </div>
        <section class="stage" data-el="stage" aria-live="polite"></section>
      </section>`;
    const $$ = (k) => view.querySelector(`[data-el="${k}"]`);
    const flow = $$('flow'), track = $$('track'), stageEl = $$('stage'), rail = $$('rail');
    let list = [], els = [], ticks = [];
    let pos = 0, target = 0, raf = 0, last = 0, snapTimer = 0, shownTimer = 0;
    let shown = -1; // the record whose colours and details are on the page
    let out = -1; // the record slid out of its sleeve
    let size = 0;

    const ADD = { id: '__add', add: true, title: 'Add a tab' };
    const href = (it) => (it.add ? '#/add' : `#/tab/${encodeURIComponent(it.id)}`);
    const measure = () => { const r = els[0] && els[0].getBoundingClientRect(); size = (els[0] && els[0].offsetHeight) || (r ? r.height : 300); };

    function paint(filtered) {
      list = addSlot ? [...filtered, ADD] : filtered;
      track.innerHTML = list.map((it, i) => {
        const sleeve = it.add
          ? '<span class="sleeve sleeve-add"><span class="ci-plus" aria-hidden="true"></span><b>Add a tab</b></span>'
          : Cover.sleeve(it);
        return `<div class="fs" role="option" id="fs-${kind}-${i}" data-i="${i}" aria-selected="false" aria-label="${esc(it.title)}${it.artist ? ', ' + esc(it.artist) : ''}">${it.add ? '' : Cover.record(it)}${sleeve}</div>`;
      }).join('');
      els = [...track.children];
      rail.innerHTML = list.length > 1 ? list.map((it, i) => `<button type="button" tabindex="-1" data-i="${i}" aria-label="${esc(it.title)}"></button>`).join('') : '';
      ticks = [...rail.children];
      shown = -1; out = -1;
      if (!list.length) { stageEl.innerHTML = empty; Cover.apply(null); $$('pos').textContent = ''; return; }
      let start = 0;
      try { const id = localStorage.getItem(pickKey); const k = list.findIndex((x) => x.id === id); if (k >= 0) start = k; } catch (e) { /* ignore */ }
      if (!filtered.length) start = 0;
      measure();
      pos = target = start;
      show(start);
      frame(performance.now());
    }

    // ----- placing the sleeves -----
    function layout() {
      for (let i = 0; i < els.length; i += 1) {
        const el = els[i];
        const d = i - pos, a = Math.abs(d), s = Math.sign(d);
        if (a > 2.9) { if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
        el.style.visibility = '';
        const near = Math.min(a, 1), far = Math.max(0, a - 1);
        // Neighbours tuck their near edge just behind the middle sleeve, like cards in a column.
        // Neighbours slide under the middle sleeve and tilt back, lined up straight above and below it.
        const y = s * (near * 0.6 + far * 0.5) * size;
        const x = 0;
        const z = -(near * 120 + far * 80);
        const rx = -s * (near * 40 + far * 10);
        // ...and turn slightly toward the right.
        const ry = near * 9 + far * 3;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg)`;
        el.style.opacity = String(Math.max(0, Math.min(1, 2.8 - a)).toFixed(3));
        el.style.setProperty('--shade', Math.min(0.6, a * 0.2).toFixed(3));
        el.style.zIndex = String(100 - Math.round(a * 10));
      }
    }
    function frame(now) {
      const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
      last = now;
      if (still) pos = target;
      else pos += (target - pos) * (1 - Math.exp(-dt * 10));
      if (Math.abs(target - pos) < 0.002) pos = target;
      layout();
      // The page follows the record nearest the middle while the column moves.
      const near = Math.max(0, Math.min(list.length - 1, Math.round(pos)));
      if (near !== shown) { clearTimeout(shownTimer); shownTimer = setTimeout(() => show(near), 90); }
      if (pos === target && Number.isInteger(target)) { raf = 0; last = 0; clearTimeout(shownTimer); show(target); slideOut(target); return; }
      raf = requestAnimationFrame(frame);
    }
    function go(t, { snap = true } = {}) {
      target = Math.max(0, Math.min(list.length - 1, t));
      if (snap) target = Math.round(target);
      if (out !== -1 && target !== out) { els[out] && els[out].classList.remove('is-out'); out = -1; }
      if (!raf) raf = requestAnimationFrame(frame);
    }

    // ----- the record in the middle -----
    function show(i) {
      if (shown === i || !list[i]) return;
      shown = i;
      const it = list[i];
      els.forEach((el, k) => el.setAttribute('aria-selected', String(k === i)));
      ticks.forEach((b, k) => b.toggleAttribute('aria-current', k === i));
      flow.setAttribute('aria-activedescendant', `fs-${kind}-${i}`);
      $$('pos').textContent = `${pad(i + 1)} / ${pad(list.length)}`;
      try { if (!it.add) localStorage.setItem(pickKey, it.id); } catch (e) { /* ignore */ }
      if (it.add) {
        Cover.apply(null);
        stageEl.innerHTML = `<div class="stage-inner">
          <p class="stage-kicker">New</p><h2 class="stage-title">Add a tab</h2>
          <p class="stage-summary">Upload a Guitar Pro or MusicXML file, or paste a text tab. It stays private unless you choose to share it.</p>
          <div class="row-btns"><a class="btn btn-accent" href="#/add">Add a tab</a></div></div>`;
        return;
      }
      Cover.apply(it.palette, it.genre);
      stageEl.innerHTML = `<div class="stage-inner">${stage(it)}</div>`;
      // Lists only carry a small thumbnail; fetch the full cover for the record in the middle.
      if (it.coverThumb && !it.cover && !it.starter) {
        Store.cover(it.id).then((c) => {
          if (!c || !Cover.validImage(c)) return;
          it.cover = c;
          const el = els[list.indexOf(it)];
          if (el) el.querySelectorAll('img').forEach((img) => { img.src = c; });
        });
      }
    }
    function slideOut(i) {
      if (out === i || !els[i] || list[i].add) return;
      out = i;
      els[i].style.setProperty('--rpm', String(Cover.rpm(list[i].genre)));
      els[i].classList.add('is-out');
    }

    // ----- input -----
    flow.addEventListener('wheel', (e) => {
      const step = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaMode === 2 ? e.deltaY * 3 : e.deltaY / 100;
      if ((step > 0 && target >= list.length - 1) || (step < 0 && target <= 0)) return; // let the page scroll past the ends
      e.preventDefault();
      go(target + Math.max(-1, Math.min(1, step)), { snap: false });
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => go(Math.round(target)), 120);
    }, { passive: false });

    let drag = null;
    flow.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.rail')) return;
      drag = { y: e.clientY, t0: target, moved: false, v: 0, ly: e.clientY, lt: performance.now() };
      flow.setPointerCapture(e.pointerId);
    });
    flow.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dy) < 6) return;
      drag.moved = true;
      const now = performance.now();
      drag.v = (e.clientY - drag.ly) / Math.max(1, now - drag.lt);
      drag.ly = e.clientY; drag.lt = now;
      // Like scrolling a list: drag up to bring the next record to the middle.
      go(drag.t0 - dy / (size * 0.66 || 200), { snap: false });
    });
    flow.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) { go(target - d.v * 1.6); return; }
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const fs = hit && hit.closest('.fs');
      if (!fs) return;
      const i = Number(fs.dataset.i);
      if (i === target && pos === target) location.hash = href(list[i]);
      else go(i);
    });
    flow.addEventListener('pointercancel', () => { if (drag) { drag = null; go(target); } });
    flow.addEventListener('keydown', (e) => {
      const k = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 4, PageUp: -4 }[e.key];
      if (k) { e.preventDefault(); go(Math.round(target) + k); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(list.length - 1); }
      else if ((e.key === 'Enter' || e.key === ' ') && list[shown]) { e.preventDefault(); location.hash = href(list[shown]); }
    });
    rail.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(Number(b.dataset.i)); });
    const ro = new ResizeObserver(() => { measure(); layout(); });
    ro.observe(flow);

    paint(items);
    return { paint, get selected() { return list[shown]; }, root: view.querySelector('.shelf') };
  }

  // Long single words get smaller type, so a title like "Greensleeves" never breaks mid-word.
  const fitTitle = (t) => {
    const longest = Math.max(0, ...String(t || '').split(/\s+/).map((w) => w.length));
    return longest > 8 ? ` style="--fit:${Math.max(0.45, 8 / longest).toFixed(2)}"` : '';
  };
  const GENRE_OPTS = (cur) => `<option value="">No genre</option>${Object.entries(Cover.GENRES).map(([k, g]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}`;
  const genreLabel = (k) => (Cover.genre(k) ? Cover.genre(k).label : '');
  function chips(name, values, cur, label) {
    return `<div class="chips" role="radiogroup" aria-label="${label}">${values.map(([v, t]) => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}" ${v === cur ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`;
  }

  // ---------- library: your songs ----------
  async function library(_, seq) {
    const [mine, stats] = await Promise.all([Store.list().catch((e) => { toast(e.message); return []; }), Store.stats().catch(() => ({ week: 0, streak: 0, days: [], byTab: new Map() }))]);
    if (seq !== renderSeq) return;
    const songs = Store.starter().filter((s) => !s.lesson);
    // Sorted like a record shop: by genre, then by title.
    const order = Object.keys(Cover.GENRES);
    const rank = (x) => (Cover.genre(x.genre) ? order.indexOf(x.genre) : order.length);
    const all = [...mine, ...songs].sort((a, b) => rank(a) - rank(b) || String(a.title).localeCompare(String(b.title)));
    const where = Store.signedIn() ? 'in your account' : 'in this browser';
    const present = [...new Set(all.map((x) => x.genre).filter((g) => Cover.genre(g)))];
    let filter = '';
    const max = Math.max(60, ...stats.days.map((d) => d.seconds));
    const dayName = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'narrow' });
    const statsHTML = `
      <dl class="stats stats-small">
        <div><dt>Minutes this week</dt><dd class="num">${mins(stats.week)}</dd></div>
        <div><dt>Day streak</dt><dd class="num">${stats.streak}</dd></div>
        <div class="week" aria-label="Practice over the last 7 days">
          ${stats.days.map((d) => `<span class="bar-col" title="${d.day}: ${mins(d.seconds)} min"><i style="--h:${Math.round((d.seconds / max) * 100)}%"></i><b>${dayName(d.day)}</b></span>`).join('')}
        </div>
      </dl>`;
    const sh = shelf({
      kind: 'library',
      items: all,
      addSlot: true,
      headHTML: `<header class="crate-head"><h1>Library</h1><span class="count num">${pad(all.length)}</span></header>
        <p class="crate-note">Your songs stay private ${where}.</p>`,
      filtersHTML: present.length > 1 ? chips('genre', [['', 'All'], ...present.map((g) => [g, Cover.genre(g).label])], '', 'Filter by genre') : '',
      empty: `<div class="stage-empty"><p>No records with that genre.</p></div>`,
      stage: (it) => {
        const p = stats.byTab.get(it.id) || 0;
        const tag = it.starter ? 'Public domain' : it.public ? 'Public' : 'Private';
        const fmt = it.kind === 'file' ? (it.ext || 'file').toUpperCase() : it.starter ? 'Tab' : 'Text tab';
        return `
          <p class="stage-kicker">${esc([genreLabel(it.genre), tag].filter(Boolean).join(' · '))}</p>
          <h2 class="stage-title"${fitTitle(it.title)}>${esc(it.title)}</h2>
          <p class="stage-artist">${esc(it.artist || 'Unknown artist')}</p>
          <div class="row-btns"><a class="btn btn-accent" href="#/tab/${encodeURIComponent(it.id)}">Open</a>${it.starter ? '' : `<a class="btn" href="#/tab/${encodeURIComponent(it.id)}">Change cover or genre</a>`}</div>
          <dl class="stage-facts"><div><dt>Practised</dt><dd class="num">${mins(p)} min</dd></div><div><dt>Format</dt><dd>${esc(fmt)}</dd></div></dl>
          ${statsHTML}`;
      },
    });
    sh.root.addEventListener('change', (e) => {
      if (e.target.name !== 'genre') return;
      filter = e.target.value;
      sh.paint(filter ? all.filter((x) => x.genre === filter) : all);
    });
  }

  // ---------- lectern: lessons by level ----------
  const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  const CATEGORIES = ['Warm-up', 'Technique', 'Scales', 'Chords', 'Rhythm', 'Theory'];
  async function lectern(_, seq) {
    const stats = await Store.stats().catch(() => ({ byTab: new Map() }));
    if (seq !== renderSeq) return;
    const lessons = Store.starter().filter((s) => s.lesson);
    let level = 'all';
    try { level = localStorage.getItem('rb.level') || 'all'; } catch (e) { /* ignore */ }
    let cat = '';
    let q = '';
    const pick = () => lessons.filter((l) => (level === 'all' || l.level === level) && (!cat || l.category === cat)
      && (!q || `${l.title} ${l.summary} ${l.category}`.toLowerCase().includes(q)))
      .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
    const sh = shelf({
      kind: 'lectern',
      items: pick(),
      headHTML: `<header class="crate-head"><h1>Lectern</h1><span class="count num" data-el="count">${pad(pick().length)}</span></header>
        <p class="crate-note">Lessons written for this site, each with an exercise to play along with.</p>`,
      filtersHTML: `
        <div class="levels" role="radiogroup" aria-label="Your level">${[['all', 'All levels'], ...LEVELS.map((l) => [l, l])].map(([v, t]) => `<label><input type="radio" name="level" value="${v}" ${v === level ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
        <label class="field search crate-search"><span class="sr">Search lessons</span><input type="search" name="q" placeholder="Search: scales, bends, triads…" autocomplete="off"></label>
        ${chips('cat', [['', 'All'], ...CATEGORIES.map((c) => [c, c])], '', 'Category')}`,
      empty: `<div class="stage-empty"><p>No lessons match. Try another level or category.</p></div>`,
      stage: (it) => `
        <p class="stage-kicker">${esc(it.category)} · ${esc(it.level)}</p>
        <h2 class="stage-title"${fitTitle(it.title)}>${esc(it.title)}</h2>
        <p class="stage-summary">${esc(it.summary || it.note || '')}</p>
        <div class="row-btns"><a class="btn btn-accent" href="#/tab/${encodeURIComponent(it.id)}">Start lesson</a></div>
        <dl class="stage-facts"><div><dt>Practised</dt><dd class="num">${mins(stats.byTab.get(it.id) || 0)} min</dd></div><div><dt>Level</dt><dd>${esc(it.level)}</dd></div></dl>`,
    });
    const refresh = () => { const l = pick(); sh.paint(l); view.querySelector('[data-el="count"]').textContent = pad(l.length); };
    sh.root.addEventListener('change', (e) => {
      if (e.target.name === 'level') { level = e.target.value; try { localStorage.setItem('rb.level', level); } catch (x) { /* ignore */ } refresh(); }
      if (e.target.name === 'cat') { cat = e.target.value; refresh(); }
    });
    let t;
    sh.root.querySelector('[name="q"]').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim().toLowerCase(); refresh(); }, 200); });
  }

  // ---------- add a tab ----------
  async function add() {
    const signed = Store.signedIn();
    view.innerHTML = `
      <section class="page-narrow">
        <h1>Add a tab</h1>
        <p class="lede">Everything you add is private: only you can open it${signed ? ', on any device you sign in on' : ' in this browser'}.</p>
        <div class="seg seg-large" role="tablist" aria-label="How to add">
          <a class="seg-link" href="#/create">Write one in the editor</a>
          <button role="tab" aria-selected="true" data-mode="file">Upload a file</button>
          <button role="tab" aria-selected="false" data-mode="text">Paste a text tab</button>
        </div>
        <form id="addForm" class="form" novalidate>
          <div class="mode-file">
            <label class="drop" id="drop">
              <input type="file" id="file" accept="${[...ACCEPT, ...AUDIO].map((x) => '.' + x).join(',')}">
              <span class="drop-big">Drop a file here or choose one</span>
              <span class="drop-small">Guitar Pro (.gp, .gpx, .gp5, .gp4, .gp3), MusicXML (.xml, .musicxml, .mxl), Capella (.capx) or alphaTex (.tex), up to 5 MB. Or a recording (MP3, WAV, OGG, M4A, FLAC) to turn into a tab.</span>
              <span class="drop-name" id="fileName"></span>
            </label>
            <div class="au" id="au" hidden>
              <p class="au-note">The recording stays on this device. It’s listened to here, in your browser, and never uploaded or saved. Only the tab you make from it is kept.</p>
              <audio id="auPlayer" controls preload="metadata"></audio>
              <div class="au-range">
                <label class="field"><span>From</span><input id="auFrom" inputmode="decimal" autocomplete="off" value="0:00"></label>
                <button class="btn btn-small btn-quiet" type="button" data-au-set="auFrom">Start here</button>
                <label class="field"><span>To</span><input id="auTo" inputmode="decimal" autocomplete="off"></label>
                <button class="btn btn-small btn-quiet" type="button" data-au-set="auTo">End here</button>
              </div>
              <p class="hint" id="auLen"></p>
              <div class="au-opts">
                <label class="field"><span>Guitar sound</span><select id="auSound">
                  <option value="clean">Clean electric</option>
                  <option value="acoustic">Acoustic</option>
                  <option value="distorted">Distorted</option>
                </select></label>
                <label class="field"><span>Tuning</span><select id="auTuning"><option value="auto">Find it (6 strings)</option>${[6, 7, 8].map((n) => `<optgroup label="${n} strings">${RBEditor.TUNINGS[n].map((t) => `<option value="${t.t.join(',')}">${esc(t.name)}${n === 6 ? '' : ` (${n})`}</option>`).join('')}</optgroup>`).join('')}</select></label>
                <label class="field"><span>Tempo <em>(blank: find it)</em></span><input id="auBpm" type="number" min="40" max="240" inputmode="numeric" placeholder="Auto"></label>
                <label class="field"><span>Beats per bar</span><select id="auBeats"><option value="4">4</option><option value="3">3</option></select></label>
                <label class="field"><span>Parts</span><select id="auParts">
                  <option value="split">Guitar, lead and bass as layers</option>
                  <option value="one">One guitar part</option>
                </select></label>
              </div>
              <p class="hint">Works best on a part where the guitar plays alone or stands out. Expect to fix some notes in the editor afterwards; with drums, bass or vocals in the mix it will miss more. Layers are split by how high the notes are: bass below the guitar, and (with a distorted sound) a melody high over the chords. Two guitars playing in the same range stay on one layer.</p>
              <div class="au-progress" id="auProg" hidden>
                <span class="au-bar"><i id="auBar"></i></span>
                <span class="au-status" id="auStatus"></span>
                <button class="btn btn-small btn-quiet" type="button" id="auCancel">Cancel</button>
              </div>
            </div>
          </div>
          <div class="mode-text" hidden>
            <label class="field"><span>Tab text</span>
              <textarea id="text" rows="12" spellcheck="false" placeholder="e|-------0---3---|&#10;B|-----1-------1-|&#10;G|---0-----------|&#10;D|-2-------------|&#10;A|---------------|&#10;E|---------------|"></textarea>
            </label>
            <p class="hint" id="textInfo">Text tabs don’t include rhythm, so note lengths are guessed from the spacing. Use the preview to check.</p>
            <label class="field field-inline"><span>Tempo</span><input id="tempo" type="number" min="30" max="300" value="90" inputmode="numeric"> <span>BPM</span></label>
          </div>
          <div class="two">
            <label class="field"><span>Song title</span><input id="title" autocomplete="off" maxlength="120" required></label>
            <label class="field"><span>Artist <em>(optional)</em></span><input id="artist" autocomplete="off" maxlength="120"></label>
          </div>
          <label class="field field-genre"><span>Genre <em>(sets the mood of its page)</em></span><select id="genre">${GENRE_OPTS('')}</select></label>
          <div class="cover-pick" id="coverPick">
            <span class="cover-pick-sleeve" id="coverPrev"></span>
            <label class="field"><span>Cover <em>(optional)</em></span><input type="file" id="coverFile" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"></label>
            <p class="hint">An image for the record sleeve. The tab’s page takes its colours from it. You can also pick a plain colour later.</p>
          </div>
          <label class="check">
            <input type="checkbox" id="rights" required>
            <span>I have the right to use this file and cover for my own practice. I understand uploads are private and I’m responsible for what I add (see the <a href="terms.html" target="_blank">terms</a>).</span>
          </label>
          <p class="form-error" id="addErr" role="alert"></p>
          <div class="row-btns"><button class="btn btn-accent" type="submit" id="addBtn">Save and open</button><button class="btn btn-quiet" type="button" id="previewBtn" hidden>Preview</button></div>
        </form>
        <div class="preview" id="preview" hidden></div>
      </section>`;

    let mode = 'file';
    let file = null;
    let audio = null; // {file, url, buffer}
    let cancelled = false;
    let cover = null;
    const showCover = () => {
      $('#coverPrev').innerHTML = Cover.sleeve({ ...(cover || {}), title: $('#title').value.trim() || 'Untitled', artist: $('#artist').value.trim() });
    };
    showCover();
    ['input', 'change'].forEach((ev) => { $('#title').addEventListener(ev, () => { if (!cover) showCover(); }); $('#artist').addEventListener(ev, () => { if (!cover) showCover(); }); });
    $('#coverFile').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { cover = await Cover.fromFile(f); showCover(); err.textContent = ''; }
      catch (ex) { cover = null; e.target.value = ''; err.textContent = ex.message; showCover(); }
    });
    const form = $('#addForm');
    const err = $('#addErr');
    view.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.mode;
      view.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      $('.mode-file').hidden = mode !== 'file';
      $('.mode-text').hidden = mode !== 'text';
      $('#previewBtn').hidden = mode !== 'text';
      showAudio();
      err.textContent = '';
    }));
    // ---- a recording, turned into a tab here ----
    const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}${t % 1 >= 0.05 ? '.' + Math.round((t % 1) * 10) % 10 : ''}`;
    const secs = (v) => {
      v = String(v || '').trim().replace(',', '.');
      if (!v) return null;
      const m = v.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
      return m ? (Number(m[1] || 0) * 60 + Number(m[2])) : NaN;
    };
    const isAudio = () => mode === 'file' && audio && file === audio.file;
    function showAudio() {
      const on = isAudio();
      $('#au').hidden = !on;
      $('#coverPick').hidden = on;
      $('#addBtn').textContent = on ? 'Turn into a tab' : 'Save and open';
    }
    const auPlayer = $('#auPlayer');
    const range = () => {
      const len = audio && audio.duration;
      const a = secs($('#auFrom').value), b = secs($('#auTo').value);
      return { from: a == null ? 0 : a, to: b == null ? len : b, len };
    };
    const showRange = () => {
      const { from, to, len } = range();
      const el = $('#auLen');
      if (!len) { el.textContent = ''; return; }
      if (Number.isNaN(from) || Number.isNaN(to)) { el.textContent = 'Write times as minutes:seconds, like 1:05.'; return; }
      const part = Math.max(0, Math.min(to, len) - from);
      el.textContent = part > MAX_LISTEN
        ? `That’s ${clock(part)}. Pick a part up to ${clock(MAX_LISTEN)} long, then do the next part separately.`
        : `${clock(part)} of ${clock(len)} will be turned into a tab.`;
    };
    ['input', 'change'].forEach((ev) => { $('#auFrom').addEventListener(ev, showRange); $('#auTo').addEventListener(ev, showRange); });
    view.querySelectorAll('[data-au-set]').forEach((b) => b.addEventListener('click', () => {
      $('#' + b.dataset.auSet).value = clock(auPlayer.currentTime || 0);
      showRange();
    }));
    auPlayer.addEventListener('loadedmetadata', () => {
      if (!audio) return;
      audio.duration = auPlayer.duration;
      $('#auFrom').value = '0:00';
      $('#auTo').value = clock(Math.min(auPlayer.duration, MAX_LISTEN));
      showRange();
    });
    $('#auCancel').addEventListener('click', () => { cancelled = true; });
    const pickAudio = (f) => {
      if (f.size > MAX_AUDIO) { err.textContent = 'That recording is over 80 MB. Cut out the part you want first.'; return; }
      if (audio) URL.revokeObjectURL(audio.url);
      audio = { file: f, url: URL.createObjectURL(f), buffer: null, duration: 0 };
      auPlayer.src = audio.url;
      if (window.RBTranscribe) RBTranscribe.getModel().catch(() => {}); // start fetching the note finder now
    };
    if (!window.RBTranscribe) {
      const s = document.createElement('script');
      s.src = `js/transcribe.js?v=${(document.querySelector('script[src*="js/app.js"]').src.match(/v=(\d+)/) || [])[1] || ''}`;
      document.head.appendChild(s);
    }

    const pick = (f) => {
      if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const sound = AUDIO.includes(ext) || /^audio\//.test(f.type);
      if (!sound && !ACCEPT.includes(ext)) { err.textContent = 'That file type isn’t supported. Use Guitar Pro, MusicXML or Capella files, or a recording.'; return; }
      if (!sound && f.size > MAX_FILE) { err.textContent = 'That file is over 5 MB.'; return; }
      err.textContent = '';
      if (sound) pickAudio(f);
      file = f;
      showAudio();
      $('#fileName').textContent = f.name;
      $('#drop').classList.add('has-file');
      if (!$('#title').value) $('#title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
    };
    $('#file').addEventListener('change', (e) => pick(e.target.files[0]));
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => pick(e.dataTransfer.files[0]));

    const convert = () => TextTab.convert($('#text').value, { title: $('#title').value.trim() || 'Untitled', artist: $('#artist').value.trim(), tempo: Number($('#tempo').value) || 90 });
    $('#text').addEventListener('input', () => {
      const r = convert();
      $('#textInfo').textContent = r.ok
        ? `Found ${r.bars} ${r.bars === 1 ? 'bar' : 'bars'} and ${r.notes} notes on ${r.strings} strings (${r.tuning.join(' ')})${r.parts > 1 ? `, in ${r.parts} parts` : ''}. Note lengths are guessed from the spacing.`
        : ($('#text').value.trim() ? r.error : 'Text tabs don’t include rhythm, so note lengths are guessed from the spacing. Use the preview to check.');
    });
    let previewPlayer = null;
    $('#previewBtn').addEventListener('click', () => {
      const r = convert();
      if (!r.ok) { err.textContent = r.error; return; }
      err.textContent = '';
      const box = $('#preview');
      box.hidden = false;
      if (previewPlayer) previewPlayer.destroy();
      previewPlayer = new RBPlayer.Player(box, { kind: 'tex', tex: r.tex }, { toast });
      player = previewPlayer;
      box.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const title = $('#title').value.trim();
      if (mode === 'file' && !file) { err.textContent = 'Choose a file first.'; return; }
      if (mode === 'text' && !$('#text').value.trim()) { err.textContent = 'Paste a tab first.'; return; }
      if (!title) { err.textContent = 'Give the song a title.'; $('#title').focus(); return; }
      if (!$('#rights').checked) { err.textContent = 'Tick the box to confirm you can use this file.'; return; }
      const btn = form.querySelector('[type=submit]');
      if (isAudio()) { listen(btn, title); return; }
      btn.disabled = true;
      try {
        let item;
        if (mode === 'file') {
          const ext = file.name.split('.').pop().toLowerCase();
          const bytes = await file.arrayBuffer();
          item = ext === 'tex'
            ? { kind: 'tex', tex: new TextDecoder().decode(bytes), title, artist: $('#artist').value.trim() }
            : { kind: 'file', ext, bytes, title, artist: $('#artist').value.trim() };
        } else {
          const r = convert();
          if (!r.ok) { err.textContent = r.error; btn.disabled = false; return; }
          item = { kind: 'tex', tex: r.tex, source: 'text', raw: $('#text').value, title, artist: $('#artist').value.trim() };
        }
        if (cover) Object.assign(item, cover);
        item.genre = $('#genre').value || null;
        const saved = await Store.save(item);
        location.hash = `#/tab/${encodeURIComponent(saved.id)}`;
      } catch (ex) {
        err.textContent = ex.message || 'Couldn’t save the tab.';
        btn.disabled = false;
      }
    });

    // The recording is read and listened to in memory only; nothing of it goes to Store or the cloud.
    async function listen(btn, title) {
      const { from, to, len } = range();
      if (Number.isNaN(from) || Number.isNaN(to)) { err.textContent = 'Write times as minutes:seconds, like 1:05.'; return; }
      // The whole file is opened in memory, so very long ones (or ones whose length can't be read) are refused.
      if (len > MAX_LENGTH || (!len && audio.file.size > 25 * 1024 * 1024)) { err.textContent = `That recording is too long to open here. Cut out the part you want first (up to ${MAX_LENGTH / 60} minutes).`; return; }
      if (len && to - from > MAX_LISTEN + 0.5) { err.textContent = `Pick a part up to ${clock(MAX_LISTEN)} long.`; return; }
      if (to - from < 1) { err.textContent = 'Pick at least a second of the recording.'; return; }
      const bpm = Number($('#auBpm').value) || 0;
      if (bpm && (bpm < 40 || bpm > 240)) { err.textContent = 'Use a tempo between 40 and 240, or leave it blank.'; return; }
      btn.disabled = true;
      cancelled = false;
      auPlayer.pause();
      const prog = $('#auProg');
      prog.hidden = false;
      const show = (label, p) => {
        $('#auStatus').textContent = label + (p > 0 && p < 1 ? ` ${Math.round(p * 100)}%` : '…');
        $('#auBar').style.width = `${Math.round(p * 100)}%`;
      };
      try {
        show('Opening the recording', 0);
        for (let i = 0; !window.RBTranscribe && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
        if (!window.RBTranscribe) throw new Error('The note finder couldn’t be loaded. Check your connection and try again.');
        if (!audio.buffer) audio.buffer = await RBTranscribe.decode(audio.file);
        if (cancelled) throw new Error('cancelled');
        const dur = audio.buffer.duration;
        const end = Number.isFinite(to) ? Math.min(to, dur) : Math.min(dur, from + MAX_LISTEN);
        if (end - from > MAX_LISTEN + 0.5) throw new Error(`Pick a part up to ${clock(MAX_LISTEN)} long.`);
        const sound = $('#auSound').value;
        const res = await RBTranscribe.transcribe(audio.buffer, {
          from, to: end, bpm, beats: Number($('#auBeats').value) || 4,
          tuning: $('#auTuning').value === 'auto' ? null : $('#auTuning').value.split(',').map(Number),
          split: $('#auParts').value === 'split',
          sound, distorted: sound === 'distorted',
          title, artist: $('#artist').value.trim(),
        }, show, () => cancelled);
        pendingAudio = { song: res.song, genre: $('#genre').value || '' };
        // Let go of the recording before leaving the page.
        auPlayer.removeAttribute('src');
        auPlayer.load();
        URL.revokeObjectURL(audio.url);
        audio = null; file = null;
        const parts = res.parts.length > 1 ? `, on ${res.parts.length} layers (${res.parts.map((x) => x.replace(/ \(.*\)$/, '')).join(', ').toLowerCase()})` : '';
        const named = (RBEditor.TUNINGS[res.tuning.length] || []).find((t) => t.t.join() === res.tuning.join());
        const tuned = $('#auTuning').value === 'auto' && named ? ` in ${named.name.replace(/^Standard$/, 'standard tuning')}` : '';
        toast(`Found ${res.notes} ${res.notes === 1 ? 'note' : 'notes'} at ${res.bpm} BPM${tuned}${parts}. Check it over, then save.`);
        location.hash = '#/create/from-audio';
      } catch (ex) {
        prog.hidden = true;
        btn.disabled = false;
        if (ex.message !== 'cancelled') err.textContent = ex.message || 'Couldn’t turn that recording into a tab.';
      }
    }
  }

  // ---------- the editor ----------
  async function create(id, seq) {
    let item = null, song = null, lost = [], score = null;
    // A tab just made from a recording: kept as a draft at once, so a reload doesn't lose it.
    const fromAudio = id === 'from-audio';
    const heard = fromAudio ? pendingAudio : null;
    pendingAudio = null;
    if (heard) {
      song = heard.song;
      try { localStorage.setItem('rb.draft.from-audio', JSON.stringify({ song, at: Date.now() })); } catch (e) { /* storage full */ }
    }
    if (id && !fromAudio) {
      view.innerHTML = '<div class="page-loading"><span class="strings-loader" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span></div>';
      try { item = await Store.get(id); } catch (e) { item = null; }
      if (seq !== renderSeq) return;
      const mine = item && !item.starter && item.mine !== false;
      if (!item || (!mine && !item.starter)) {
        view.innerHTML = `<section class="page-narrow"><h1>Tab not found</h1><p class="lede">Only your own tabs and the starter songs can be opened in the editor.</p><a class="btn" href="#/create">Start a new tab</a></section>`;
        return;
      }
      try {
        ({ song, lost, score } = item.kind === 'file' ? RBEditor.parseBytes(item.bytes) : RBEditor.parseTex(item.tex || ''));
        // Saving over a tab must not drop anything from it; if the editor can't hold all of it, save as a new tab instead.
        if (!lost.length && !RBEditor.lossless(score, song)) lost = ['some of its markings (such as tremolo picking, accents, bend shapes or lyrics)'];
      } catch (e) {
        view.innerHTML = `<section class="page-narrow"><h1>This tab can’t be edited</h1><p class="lede">${esc(e.message || 'The editor couldn’t read it.')}</p><a class="btn" href="#/tab/${encodeURIComponent(id)}">Back to the tab</a></section>`;
        return;
      }
      if (!song.title) song.title = item.title || '';
      if (!song.artist) song.artist = item.artist || '';
    }
    const mine = item && !item.starter && item.mine !== false;
    let mode = mine && item.kind === 'tex' && !lost.length ? 'own' : item ? 'copy' : 'new';
    view.innerHTML = '<section class="ed-page"></section>';
    editor = RBEditor.mount(view.firstElementChild, {
      song: song || undefined,
      lost,
      mode,
      draftKey: `rb.draft.${id || 'new'}`,
      ready: !!heard,
      updated: item && item.updated ? new Date(item.updated).getTime() : 0,
      signedIn: Store.signedIn(),
      genre: item && item.genre ? item.genre : heard ? heard.genre : '',
      genreOptions: GENRE_OPTS(item && item.genre ? item.genre : heard ? heard.genre : ''),
      toast,
      onPlayer: (p) => { player = p; },
      onSave: async ({ tex, title, artist, asCopy, genre }) => {
        if (mode === 'own' && !asCopy) {
          const saved = await Store.save({ ...item, tex, title, artist, raw: null, source: 'editor' });
          item = { ...item, ...saved };
          return saved;
        }
        const fresh = { kind: 'tex', tex, title, artist, source: 'editor', genre: genre === undefined ? (item && item.genre) || null : genre };
        // A copy of your own tab keeps its cover; starter songs keep their colour.
        if (item && mine) ['cover', 'coverThumb', 'palette'].forEach((k) => { if (item[k] !== undefined) fresh[k] = item[k]; });
        else if (item && item.palette) fresh.palette = item.palette;
        const saved = await Store.save(fresh);
        localStorage.removeItem(`rb.draft.${id || 'new'}`);
        item = saved; mode = 'own'; id = saved.id;
        history.replaceState(null, '', `#/create/${encodeURIComponent(saved.id)}`);
        return { ...saved, draftKey: `rb.draft.${saved.id}` };
      },
    });
  }

  // ---------- one tab ----------
  async function tab(id, seq) {
    view.innerHTML = '<div class="page-loading"><span class="strings-loader" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span></div>';
    let item;
    try { item = await Store.get(id); } catch (e) { item = null; }
    if (seq !== renderSeq) return;
    if (!item) {
      view.innerHTML = `<section class="page-narrow"><h1>Tab not found</h1><p class="lede">It may have been deleted, or it’s private to someone else.</p><a class="btn" href="#/">Back to the library</a></section>`;
      return;
    }
    const mine = !item.starter && (item.mine !== false);
    const signed = Store.signedIn();
    const label = item.starter ? 'Starter song' : item.public ? 'Public' : 'Private';
    Cover.apply(item.palette, item.genre);
    view.innerHTML = `
      <section class="tab-page">
        <aside class="deck">
          <a class="back" href="${item.lesson ? '#/lectern' : '#/'}">${item.lesson ? 'Lectern' : 'Library'}</a>
          <div class="record" data-el="record">
            ${Cover.record(item)}
            ${mine ? `<button class="sleeve-btn" data-act="cover" aria-label="Change cover">${Cover.sleeve(item)}<span class="sleeve-hint">Change cover</span></button>` : `<span class="sleeve-btn">${Cover.sleeve(item)}</span>`}
          </div>
          <div class="tab-title">
            <h1>${esc(item.title)}</h1>
            <p class="tab-artist">${item.lesson ? `${esc(item.category)} <span class="tag">${esc(item.level)}</span>` : `${esc(item.artist || 'Unknown artist')} <span class="tag ${item.public && !item.starter ? 'tag-public' : ''}">${label}</span>`}${genreLabel(item.genre) && !item.lesson ? ` <span class="tag">${esc(genreLabel(item.genre))}</span>` : ''}</p>
            ${item.body ? `<div class="lesson-body">${item.body.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : item.note ? `<p class="tab-note">${esc(item.note)}</p>` : ''}
          </div>
          <div class="tab-actions">
            ${mine ? '<button class="btn btn-small" data-act="cover">Cover</button>' : ''}
            ${mine ? `<button class="btn btn-small" data-act="video">${item.youtube && item.youtube.id ? 'Change video' : 'Add YouTube video'}</button>` : ''}
            ${(mine && item.kind === 'tex') || item.starter ? `<a class="btn btn-small" href="#/create/${encodeURIComponent(item.id)}">${mine ? 'Edit tab' : 'Edit a copy'}</a>` : ''}
            ${mine && item.kind === 'file' ? `<a class="btn btn-small" href="#/create/${encodeURIComponent(item.id)}">Edit a copy</a>` : ''}
            ${mine ? '<button class="btn btn-small" data-act="edit">Details</button>' : ''}
            ${mine && signed ? `<button class="btn btn-small" data-act="share">${item.public ? 'Sharing: public' : 'Sharing'}</button>` : ''}
            ${mine ? '<button class="btn btn-small btn-quiet" data-act="delete">Delete</button>' : ''}
            ${!mine && item.public && !item.starter ? '<button class="btn btn-small btn-quiet" data-act="report">Report</button>' : ''}
          </div>
        </aside>
        <div class="tab-body"><div id="playerRoot"></div></div>
      </section>
      <dialog id="dlg" class="dlg"></dialog>`;
    const rec = view.querySelector('.record');
    spin = new Cover.Spin(rec.querySelector('.disc-face'));

    const persist = async (it) => {
      if (!mine) return;
      try {
        const saved = await Store.save(it);
        Object.assign(item, { ...saved, bytes: item.bytes });
      } catch (e) { toast(e.message || 'Couldn’t save.'); }
    };
    player = new RBPlayer.Player($('#playerRoot'), item, {
      toast,
      sound: true,
      neck: true,
      onChange: persist,
      onPractice: (s) => Store.logPractice(item.id, s).catch(() => {}),
      onPlay: (on, speed) => { rec.classList.toggle('is-playing', on); if (spin) spin.set(on, speed * Cover.rpm(item.genre)); },
      onSpeed: (speed) => { if (spin) spin.set(spin.playing, speed * Cover.rpm(item.genre)); },
    });
    if (item.youtube && item.youtube.id) player.mountVideo();

    view.querySelector('.deck').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      ({ cover: coverDialog, video: videoDialog, edit: editDialog, share: shareDialog, delete: deleteDialog, report: reportDialog })[b.dataset.act](item, persist);
    });
  }

  function openDialog(html, onSubmit) {
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog" class="dlg-form">${html}</form>`;
    d.showModal();
    const f = d.querySelector('form');
    f.addEventListener('submit', async (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      const errEl = f.querySelector('.form-error');
      if (errEl) errEl.textContent = '';
      try {
        const ok = await onSubmit(f, e.submitter);
        if (ok !== false) d.close();
      } catch (ex) { if (errEl) errEl.textContent = ex.message || 'Something went wrong.'; }
    });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    return d;
  }

  function coverDialog(item, persist) {
    const before = { cover: item.cover || null, coverThumb: item.coverThumb || null, palette: item.palette || null };
    let next = { ...before };
    const has = before.cover || before.palette;
    const d = openDialog(`
      <h2>Cover</h2>
      <p>Choose an image for the record sleeve, or a plain colour. The page takes its colours from the cover.</p>
      <div class="cover-edit">
        <span class="cover-pick-sleeve" data-el="prev"></span>
        <div class="cover-opts">
          <label class="btn btn-small cover-file">Choose an image<input type="file" name="img" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"></label>
          <fieldset class="swatches"><legend>Plain colour</legend>
            ${Cover.SWATCHES.map(([c, n]) => `<label class="swatch" style="--c:${c}" title="${n}"><input type="radio" name="color" value="${c}"><span class="sr">${n}</span></label>`).join('')}
          </fieldset>
        </div>
      </div>
      <p class="hint">Use an image you have the right to use. If you make this tab public, its cover is public too. Images are cropped to a square and stored small, without camera data such as location.</p>
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button>${has ? '<button class="btn btn-quiet" value="remove">Remove cover</button>' : ''}<button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f, sub) => {
      if (sub && sub.value === 'remove') next = { cover: null, coverThumb: null, palette: null };
      Object.assign(item, next);
      await persist(item);
      saved = true;
      go();
      return true;
    });
    let saved = false;
    const f = d.querySelector('form');
    const show = () => {
      f.querySelector('[data-el="prev"]').innerHTML = Cover.sleeve({ ...item, ...next });
      Cover.apply(next.palette, item.genre);
    };
    show();
    f.img.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        next = await Cover.fromFile(file);
        f.querySelectorAll('[name=color]').forEach((x) => { x.checked = false; });
        f.querySelector('.form-error').textContent = '';
        show();
      } catch (ex) { e.target.value = ''; f.querySelector('.form-error').textContent = ex.message; }
    });
    f.addEventListener('change', (e) => {
      if (e.target.name !== 'color') return;
      next = { cover: null, coverThumb: null, palette: { base: e.target.value, accent: null } };
      f.img.value = '';
      show();
    });
    d.addEventListener('close', () => { if (!saved) Cover.apply(before.palette, item.genre); }, { once: true });
  }

  function videoDialog(item, persist) {
    const has = item.youtube && item.youtube.id;
    openDialog(`
      <h2>YouTube video</h2>
      <p>Paste a link to play the video next to the tab. You can then sync them so the tab follows the video. The video plays through YouTube’s own player.</p>
      <label class="field"><span>Video link</span><input name="url" inputmode="url" autocomplete="off" placeholder="https://www.youtube.com/watch?v=…" value="${has ? `https://www.youtube.com/watch?v=${esc(item.youtube.id)}` : ''}"></label>
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button>${has ? '<button class="btn btn-quiet" value="remove">Remove video</button>' : ''}<button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f, sub) => {
      if (sub && sub.value === 'remove') { player.removeVideo(); await persist(item); toast('Video removed'); return true; }
      const ok = await player.setVideo(f.url.value);
      if (!ok) throw new Error('That doesn’t look like a YouTube link.');
      await persist(item);
      view.querySelector('[data-act="video"]').textContent = 'Change video';
      return true;
    });
  }

  function editDialog(item, persist) {
    const textish = item.kind === 'tex';
    openDialog(`
      <h2>Edit</h2>
      <div class="two">
        <label class="field"><span>Song title</span><input name="title" maxlength="120" value="${esc(item.title)}" required></label>
        <label class="field"><span>Artist</span><input name="artist" maxlength="120" value="${esc(item.artist || '')}"></label>
      </div>
      <label class="field"><span>Genre</span><select name="genre">${GENRE_OPTS(item.genre || '')}</select></label>
      ${textish ? `<label class="field"><span>${item.raw ? 'Tab text' : 'alphaTex source'}</span><textarea name="body" rows="12" spellcheck="false">${esc(item.raw || item.tex)}</textarea></label>` : ''}
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f) => {
      const title = f.title.value.trim();
      if (!title) throw new Error('Give the song a title.');
      item.title = title;
      item.artist = f.artist.value.trim();
      item.genre = f.genre.value || null;
      if (textish) {
        if (item.raw) {
          const tempo = Number((item.tex.match(/\\tempo (\d+)/) || [])[1]) || 90;
          const r = TextTab.convert(f.body.value, { title, artist: item.artist, tempo });
          if (!r.ok) throw new Error(r.error);
          item.raw = f.body.value;
          item.tex = r.tex;
        } else item.tex = f.body.value;
      }
      await persist(item);
      go();
      return true;
    });
  }

  function shareDialog(item, persist) {
    openDialog(`
      <h2>Sharing</h2>
      <p>Tabs are private unless you make them public. Only make a tab public if you have the right to share it, and its cover. Tabs of other artists’ songs stay private.</p>
      <fieldset class="radios">
        <label class="check"><input type="radio" name="vis" value="private" ${item.public ? '' : 'checked'}><span><b>Private.</b> Only you can open it.</span></label>
        <label class="check"><input type="radio" name="vis" value="public" ${item.public ? 'checked' : ''}><span><b>Public.</b> Anyone can find and open it in Community.</span></label>
      </fieldset>
      <label class="field"><span>Why you can share it</span>
        <select name="rights"><option value="">Choose one</option>${Object.entries(RIGHTS).map(([k, v]) => `<option value="${k}" ${item.rights === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      </label>
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f) => {
      const pub = f.vis.value === 'public';
      if (pub && !f.rights.value) throw new Error('Choose why you can share this tab.');
      item.public = pub;
      item.rights = pub ? f.rights.value : null;
      await persist(item);
      toast(pub ? 'This tab is now public' : 'This tab is private');
      go();
      return true;
    });
  }

  function deleteDialog(item) {
    openDialog(`
      <h2>Delete “${esc(item.title)}”?</h2>
      <p>The tab, its video link and its sync points are removed. This can’t be undone.</p>
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-danger" value="ok">Delete</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async () => {
      await Store.remove(item);
      toast('Tab deleted');
      location.hash = '#/';
      return true;
    });
  }

  function reportDialog(item) {
    openDialog(`
      <h2>Report this tab</h2>
      <p>Tell us what’s wrong. Copyright owners can also write to ${C.contactEmail ? `<a href="mailto:${esc(C.contactEmail)}">${esc(C.contactEmail)}</a>` : 'the contact on the <a href="copyright.html">copyright page</a>'}.</p>
      <label class="field"><span>Reason</span>
        <select name="reason" required>
          <option value="copyright">It infringes my copyright</option>
          <option value="unlicensed">It’s someone else’s song shared without permission</option>
          <option value="offensive">Offensive or abusive content</option>
          <option value="other">Something else</option>
        </select>
      </label>
      <label class="field"><span>Details</span><textarea name="details" rows="4" maxlength="2000" required></textarea></label>
      <label class="field"><span>Your email <em>(so we can reply)</em></span><input name="email" type="email" autocomplete="email" maxlength="200"></label>
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Send report</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f) => {
      if (!f.details.value.trim()) throw new Error('Add a few words about the problem.');
      await Cloud.data.report(item.id, f.reason.value, f.details.value.trim(), f.email.value.trim());
      toast('Report sent. Thank you.');
      return true;
    });
  }

  // ---------- community ----------
  async function community(_, seq) {
    if (!Cloud.enabled) { location.hash = '#/'; return; }
    const SHARE = { own: 'Original', pd: 'Public domain', permission: 'With permission' };
    const map = (r) => ({ ...r, coverThumb: r.cover_thumb });
    let rows = [];
    try { rows = (await Cloud.data.community('')).map(map); } catch (e) { toast(e.message); }
    if (seq !== renderSeq) return;
    const sh = shelf({
      kind: 'community',
      items: rows,
      headHTML: `<header class="crate-head"><h1>Community</h1></header>
        <p class="crate-note">Tabs people chose to share: their own songs, public-domain music, or songs they have permission for. Private tabs never appear here.</p>`,
      filtersHTML: '<label class="field search crate-search"><span class="sr">Search</span><input type="search" name="q" placeholder="Search by song or artist" autocomplete="off"></label>',
      empty: '<div class="stage-empty"><p>No public tabs match.</p></div>',
      stage: (it) => `
        <p class="stage-kicker">${esc([genreLabel(it.genre), SHARE[it.rights]].filter(Boolean).join(' · '))}</p>
        <h2 class="stage-title"${fitTitle(it.title)}>${esc(it.title)}</h2>
        <p class="stage-artist">${esc(it.artist || 'Unknown artist')}</p>
        <div class="row-btns"><a class="btn btn-accent" href="#/tab/${encodeURIComponent(it.id)}">Open</a></div>`,
    });
    let t;
    sh.root.querySelector('[name="q"]').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(async () => {
        try { const r = (await Cloud.data.community(e.target.value.trim())).map(map); if (seq === renderSeq) sh.paint(r); } catch (x) { toast(x.message); }
      }, 250);
    });
  }

  // ---------- accounts ----------
  function needCloud() {
    if (Cloud.enabled) return false;
    view.innerHTML = `<section class="page-narrow"><h1>Accounts aren’t set up yet</h1><p class="lede">This copy of the site isn’t connected to an account server, so everything is kept in this browser. It still works fully without an account.</p><a class="btn" href="#/">Back to the library</a></section>`;
    return true;
  }

  function authPage(kind) {
    if (needCloud()) return;
    if (Cloud.auth.user() && kind !== 'newpass') { location.hash = '#/account'; return; }
    const reg = kind === 'register';
    const titles = { signin: 'Sign in', register: 'Create an account', reset: 'Reset your password', newpass: 'Choose a new password' };
    view.innerHTML = `
      <section class="page-narrow auth">
        <h1>${titles[kind]}</h1>
        ${reg ? '<p class="lede">An account keeps your tabs, videos and practice time on every device you sign in on. Your tabs stay private.</p>' : ''}
        ${kind === 'reset' ? '<p class="lede">We’ll email you a link to choose a new password.</p>' : ''}
        <form class="form" id="authForm" novalidate>
          ${kind !== 'newpass' ? '<label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required maxlength="200"></label>' : ''}
          ${kind !== 'reset' ? `<label class="field"><span>${kind === 'newpass' ? 'New password' : 'Password'}</span><input name="password" type="password" autocomplete="${kind === 'signin' ? 'current-password' : 'new-password'}" minlength="8" required></label>` : ''}
          ${reg ? `<label class="check"><input type="checkbox" name="terms" required><span>I agree to the <a href="terms.html" target="_blank">terms</a> and have read the <a href="privacy.html" target="_blank">privacy policy</a>.</span></label>` : ''}
          <p class="form-error" role="alert"></p>
          <p class="form-ok" role="status"></p>
          <div class="row-btns"><button class="btn btn-accent" type="submit">${{ signin: 'Sign in', register: 'Create account', reset: 'Send link', newpass: 'Save password' }[kind]}</button></div>
          ${C.googleSignIn && (kind === 'signin' || kind === 'register') ? `<div class="or"><span>or</span></div><a class="btn btn-wide" href="${esc(Cloud.auth.googleUrl())}">Continue with Google</a>` : ''}
        </form>
        <p class="auth-alt">
          ${kind === 'signin' ? '<a href="#/register">Create an account</a><a href="#/reset">Forgot your password?</a>' : ''}
          ${reg || kind === 'reset' ? '<a href="#/signin">I already have an account</a>' : ''}
        </p>
      </section>`;
    const f = $('#authForm');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const er = f.querySelector('.form-error'), ok = f.querySelector('.form-ok');
      er.textContent = ''; ok.textContent = '';
      const email = f.email ? f.email.value.trim() : '';
      const pw = f.password ? f.password.value : '';
      if (f.email && !/^\S+@\S+\.\S+$/.test(email)) { er.textContent = 'Enter your email address.'; return; }
      if (f.password && pw.length < 8) { er.textContent = 'Passwords need at least 8 characters.'; return; }
      if (reg && !f.terms.checked) { er.textContent = 'Agree to the terms to create an account.'; return; }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        if (kind === 'signin') { await Cloud.auth.login(email, pw); afterSignIn(); }
        else if (reg) {
          const r = await Cloud.auth.register(email, pw);
          if (r.signedIn) afterSignIn();
          else { ok.textContent = 'Check your inbox and open the link we sent to finish creating your account.'; f.reset(); }
        } else if (kind === 'reset') { await Cloud.auth.sendReset(email); ok.textContent = 'If there’s an account with that email, a reset link is on its way.'; }
        else { await Cloud.auth.setPassword(pw); toast('Password saved'); location.hash = '#/account'; }
      } catch (ex) { er.textContent = ex.message; }
      btn.disabled = false;
    });
  }

  async function afterSignIn() {
    header();
    const n = await Store.guestCount().catch(() => 0);
    location.hash = n ? '#/account' : '#/';
    Store.flushPractice();
  }

  async function account(_, seq) {
    if (needCloud()) return;
    const u = Cloud.auth.user();
    if (!u) { location.hash = '#/signin'; return; }
    const guest = await Store.guestCount().catch(() => 0);
    if (seq !== renderSeq) return;
    view.innerHTML = `
      <section class="page-narrow">
        <h1>Account</h1>
        <p class="lede">Signed in as <b>${esc(u.email)}</b>.</p>
        ${guest ? `<div class="callout"><p>${guest} ${guest === 1 ? 'tab is' : 'tabs are'} saved in this browser from before you signed in. Move ${guest === 1 ? 'it' : 'them'} into your account to use ${guest === 1 ? 'it' : 'them'} everywhere. ${guest === 1 ? 'It stays' : 'They stay'} private.</p><button class="btn btn-accent" data-act="move">Move ${guest} ${guest === 1 ? 'tab' : 'tabs'}</button></div>` : ''}
        <div class="acct-list">
          <button class="acct-row" data-act="export"><span>Download my data</span><small>Your tabs, files, video links, sync points and practice time in one file.</small></button>
          <a class="acct-row" href="#/newpass"><span>Change password</span></a>
          <button class="acct-row" data-act="signout"><span>Sign out</span></button>
          <button class="acct-row danger" data-act="delete"><span>Delete my account</span><small>Removes your tabs, files, videos, sync points and practice history from our server.</small></button>
        </div>
        <dialog id="dlg" class="dlg"></dialog>
      </section>`;
    view.querySelector('section').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'move') {
        b.disabled = true;
        try {
          const n = await Store.moveGuestTabs((d, t) => { b.textContent = `Moving ${d} of ${t}…`; });
          toast(`Moved ${n} ${n === 1 ? 'tab' : 'tabs'}`);
          go();
        } catch (ex) { toast(ex.message); b.disabled = false; }
      } else if (b.dataset.act === 'export') {
        b.disabled = true;
        try {
          const data = await Store.exportAll();
          const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = `${C.name.toLowerCase()}-data-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch (ex) { toast(ex.message || 'Couldn’t prepare the download.'); }
        b.disabled = false;
      } else if (b.dataset.act === 'signout') {
        await Cloud.auth.logout();
        header();
        location.hash = '#/';
      } else if (b.dataset.act === 'delete') {
        openDialog(`
          <h2>Delete your account?</h2>
          <p>Everything in your account is deleted from our server: tabs, uploaded files, video links, sync points and practice history. This can’t be undone.</p>
          <label class="field"><span>Type DELETE to confirm</span><input name="confirm" autocomplete="off"></label>
          <p class="form-error" role="alert"></p>
          <div class="row-btns"><button class="btn btn-danger" value="ok">Delete account</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
        async (f) => {
          if (f.confirm.value.trim() !== 'DELETE') throw new Error('Type DELETE to confirm.');
          await Cloud.data.deleteAccount();
          header();
          toast('Your account was deleted');
          location.hash = '#/';
          return true;
        });
      }
    });
  }

  const ROUTES = {
    library,
    lectern,
    add,
    create,
    tab,
    community,
    signin: () => authPage('signin'),
    register: () => authPage('register'),
    reset: () => authPage('reset'),
    newpass: () => authPage('newpass'),
    account,
  };

  // ---------- start ----------
  async function start() {
    if (Cloud.enabled) {
      try {
        const r = await Cloud.auth.fromRedirect();
        if (r && r.error) toast(r.error);
        if (r && r.type === 'recovery') location.hash = '#/newpass';
        else if (r) { toast('You’re signed in'); }
      } catch (e) { toast(e.message); }
    }
    header();
    modeButton();
    $('#modeBtn').addEventListener('click', () => Cover.setMode(MODE_NEXT[Cover.getMode()]));
    // The score is drawn in the page's colours, so a tab page is redrawn when the mode changes.
    window.addEventListener('rb-mode', () => { modeButton(); if (route().name === 'tab') go(); });
    window.addEventListener('hashchange', go);
    await go();
    Store.flushPractice();
    // No offline cache while developing locally, so edits show up on reload.
    if ('serviceWorker' in navigator && location.protocol !== 'file:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  start();
})();
