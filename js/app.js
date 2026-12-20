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
      if (player) { player.destroy(); player = null; }
      if (spin) { spin.destroy(); spin = null; }
      if (r.name !== 'tab') Cover.apply(null);
      document.body.dataset.route = r.name;
      view.classList.remove('enter');
      const fn = ROUTES[r.name] || ROUTES.library;
      await fn(r.arg, seq);
      if (seq !== renderSeq) return;
      void view.offsetWidth;
      view.classList.add('enter');
      markNav(r.name);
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

  function header() {
    const u = Cloud.enabled && Cloud.auth.user();
    $('#acct').innerHTML = Cloud.enabled
      ? (u ? `<a href="#/account" class="acct-link" data-route="account">${esc(u.email)}</a>` : '<a href="#/signin" class="btn btn-small" data-route="signin">Sign in</a>')
      : '';
    $('#navCommunity').hidden = !Cloud.enabled;
  }

  // ---------- library ----------
  async function library(_, seq) {
    const [items, stats] = await Promise.all([Store.list().catch((e) => { toast(e.message); return []; }), Store.stats().catch(() => ({ week: 0, streak: 0, days: [], byTab: new Map() }))]);
    if (seq !== renderSeq) return;
    const starter = Store.starter();
    const max = Math.max(60, ...stats.days.map((d) => d.seconds));
    const dayName = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'narrow' });
    const where = Store.signedIn() ? 'in your account' : 'in this browser';
    view.innerHTML = `
      <section class="lib-head">
        <div class="lib-title">
          <h1>Library</h1>
          <p class="lede">Open a tab, slow it down, loop the hard part. Your tabs are private and stay ${where}.</p>
          <div class="row-btns"><a class="btn btn-accent" href="#/add">Add a tab</a>${!Cloud.enabled || Store.signedIn() ? '' : '<a class="btn" href="#/register">Create an account</a>'}</div>
        </div>
        <dl class="stats">
          <div><dt>Minutes this week</dt><dd class="num">${mins(stats.week)}</dd></div>
          <div><dt>Day streak</dt><dd class="num">${stats.streak}</dd></div>
          <div class="week" aria-label="Practice over the last 7 days">
            ${stats.days.map((d) => `<span class="bar-col" title="${d.day}: ${mins(d.seconds)} min"><i style="--h:${Math.round((d.seconds / max) * 100)}%"></i><b>${dayName(d.day)}</b></span>`).join('')}
          </div>
        </dl>
      </section>

      <section class="index">
        <header class="index-head"><h2>Your tabs</h2><span class="count num">${pad(items.length)}</span></header>
        ${items.length ? `<ol class="rows">${items.map((it, i) => row(it, i, stats.byTab)).join('')}</ol>`
          : `<div class="empty"><p>No tabs yet. Upload a Guitar Pro or MusicXML file, or paste a text tab.</p><a class="btn" href="#/add">Add a tab</a></div>`}
      </section>

      <section class="index">
        <header class="index-head"><h2>Starter songs</h2><span class="count num">${pad(starter.length)}</span></header>
        <p class="index-note">Public-domain melodies and exercises written for this site.</p>
        <ol class="rows">${starter.map((it, i) => row(it, i, stats.byTab)).join('')}</ol>
      </section>`;
  }
  function row(it, i, byTab) {
    const p = byTab.get(it.id) || 0;
    const tag = it.starter ? it.level : it.public ? 'Public' : 'Private';
    const kind = it.kind === 'file' ? (it.ext || 'file').toUpperCase() : it.starter ? '' : 'Text';
    return `<li style="--i:${i}"><a class="row" href="#/tab/${encodeURIComponent(it.id)}">
      <span class="row-rec">${Cover.record(it, { thumb: true })}${Cover.sleeve(it, { thumb: true })}</span>
      <span class="row-main"><span class="row-title">${esc(it.title)}</span><span class="row-artist">${esc(it.artist || 'Unknown artist')}</span></span>
      <span class="row-meta">${kind ? `<span>${esc(kind)}</span>` : ''}<span class="tag ${it.public && !it.starter ? 'tag-public' : ''}">${esc(tag)}</span></span>
      <span class="row-time num">${p ? `${mins(p)} min` : ''}</span>
    </a></li>`;
  }

  // ---------- add a tab ----------
  async function add() {
    const signed = Store.signedIn();
    view.innerHTML = `
      <section class="page-narrow">
        <h1>Add a tab</h1>
        <p class="lede">Everything you add is private: only you can open it${signed ? ', on any device you sign in on' : ' in this browser'}.</p>
        <div class="seg seg-large" role="tablist" aria-label="How to add">
          <button role="tab" aria-selected="true" data-mode="file">Upload a file</button>
          <button role="tab" aria-selected="false" data-mode="text">Paste a text tab</button>
        </div>
        <form id="addForm" class="form" novalidate>
          <div class="mode-file">
            <label class="drop" id="drop">
              <input type="file" id="file" accept="${ACCEPT.map((x) => '.' + x).join(',')}">
              <span class="drop-big">Drop a file here or choose one</span>
              <span class="drop-small">Guitar Pro (.gp, .gpx, .gp5, .gp4, .gp3), MusicXML (.xml, .musicxml, .mxl), Capella (.capx) or alphaTex (.tex). Up to 5 MB.</span>
              <span class="drop-name" id="fileName"></span>
            </label>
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
          <div class="cover-pick">
            <span class="cover-pick-sleeve" id="coverPrev"></span>
            <label class="field"><span>Cover <em>(optional)</em></span><input type="file" id="coverFile" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"></label>
            <p class="hint">An image for the record sleeve. The tab’s page takes its colours from it. You can also pick a plain colour later.</p>
          </div>
          <label class="check">
            <input type="checkbox" id="rights" required>
            <span>I have the right to use this file and cover for my own practice. I understand uploads are private and I’m responsible for what I add (see the <a href="terms.html" target="_blank">terms</a>).</span>
          </label>
          <p class="form-error" id="addErr" role="alert"></p>
          <div class="row-btns"><button class="btn btn-accent" type="submit">Save and open</button><button class="btn btn-quiet" type="button" id="previewBtn" hidden>Preview</button></div>
        </form>
        <div class="preview" id="preview" hidden></div>
      </section>`;

    let mode = 'file';
    let file = null;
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
      err.textContent = '';
    }));
    const pick = (f) => {
      if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (!ACCEPT.includes(ext)) { err.textContent = 'That file type isn’t supported. Use Guitar Pro, MusicXML or Capella files.'; return; }
      if (f.size > MAX_FILE) { err.textContent = 'That file is over 5 MB.'; return; }
      err.textContent = '';
      file = f;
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
        ? `Found ${r.bars} ${r.bars === 1 ? 'bar' : 'bars'} and ${r.notes} notes on ${r.strings} strings (${r.tuning.join(' ')}). Note lengths are guessed from the spacing.`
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
        const saved = await Store.save(item);
        location.hash = `#/tab/${encodeURIComponent(saved.id)}`;
      } catch (ex) {
        err.textContent = ex.message || 'Couldn’t save the tab.';
        btn.disabled = false;
      }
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
    Cover.apply(item.palette);
    view.innerHTML = `
      <section class="tab-page">
        <aside class="deck">
          <a class="back" href="#/">Library</a>
          <div class="record" data-el="record">
            ${Cover.record(item)}
            ${mine ? `<button class="sleeve-btn" data-act="cover" aria-label="Change cover">${Cover.sleeve(item)}<span class="sleeve-hint">Change cover</span></button>` : `<span class="sleeve-btn">${Cover.sleeve(item)}</span>`}
          </div>
          <div class="tab-title">
            <h1>${esc(item.title)}</h1>
            <p class="tab-artist">${esc(item.artist || 'Unknown artist')} <span class="tag ${item.public && !item.starter ? 'tag-public' : ''}">${label}</span></p>
            ${item.note ? `<p class="tab-note">${esc(item.note)}</p>` : ''}
          </div>
          <div class="tab-actions">
            ${mine ? '<button class="btn btn-small" data-act="cover">Cover</button>' : ''}
            ${mine ? `<button class="btn btn-small" data-act="video">${item.youtube && item.youtube.id ? 'Change video' : 'Add YouTube video'}</button>` : ''}
            ${mine ? '<button class="btn btn-small" data-act="edit">Edit</button>' : ''}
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
      onChange: persist,
      onPractice: (s) => Store.logPractice(item.id, s).catch(() => {}),
      onPlay: (on, speed) => { rec.classList.toggle('is-playing', on); if (spin) spin.set(on, speed); },
      onSpeed: (speed) => { if (spin) spin.set(spin.playing, speed); },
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
      Cover.apply(next.palette);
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
    d.addEventListener('close', () => { if (!saved) Cover.apply(before.palette); }, { once: true });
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
      ${textish ? `<label class="field"><span>${item.raw ? 'Tab text' : 'alphaTex source'}</span><textarea name="body" rows="12" spellcheck="false">${esc(item.raw || item.tex)}</textarea></label>` : ''}
      <p class="form-error" role="alert"></p>
      <div class="row-btns"><button class="btn btn-accent" value="ok">Save</button><button class="btn btn-quiet" value="cancel" formnovalidate>Cancel</button></div>`,
    async (f) => {
      const title = f.title.value.trim();
      if (!title) throw new Error('Give the song a title.');
      item.title = title;
      item.artist = f.artist.value.trim();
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
    view.innerHTML = `
      <section class="page-wide">
        <h1>Community</h1>
        <p class="lede">Tabs people chose to share: their own songs, public-domain music, or songs they have permission for. Private tabs never appear here.</p>
        <label class="field search"><span class="sr">Search</span><input id="q" type="search" placeholder="Search by song or artist" autocomplete="off"></label>
        <ol class="rows" id="commList"></ol>
      </section>`;
    const list = $('#commList');
    const load = async (q) => {
      list.innerHTML = '<li class="muted">Loading…</li>';
      try {
        const rows = await Cloud.data.community(q);
        if (seq !== renderSeq) return;
        list.innerHTML = rows.length
          ? rows.map((r, i) => `<li style="--i:${i}"><a class="row" href="#/tab/${encodeURIComponent(r.id)}"><span class="row-rec">${Cover.record({ ...r, coverThumb: r.cover_thumb }, { thumb: true })}${Cover.sleeve({ ...r, coverThumb: r.cover_thumb }, { thumb: true })}</span><span class="row-main"><span class="row-title">${esc(r.title)}</span><span class="row-artist">${esc(r.artist || 'Unknown artist')}</span></span><span class="row-meta"><span>${esc(RIGHTS[r.rights] ? { own: 'Original', pd: 'Public domain', permission: 'With permission' }[r.rights] : '')}</span></span><span class="row-time"></span></a></li>`).join('')
          : `<li class="muted">${q ? 'Nothing matches that search.' : 'No public tabs yet.'}</li>`;
      } catch (e) { list.innerHTML = `<li class="muted">${esc(e.message)}</li>`; }
    };
    let t;
    $('#q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value.trim()), 250); });
    load('');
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
    add,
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
