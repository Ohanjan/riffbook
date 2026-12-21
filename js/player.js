// The tab player: alphaTab for drawing and sound, plus looping, speed trainer, practice timer and YouTube sync.
(function () {
  const AT = 'vendor/alphatab/';
  const ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12v12H6z"/></svg>',
    sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path class="cross" d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };
  // What a part is played on, from its sound.
  function partKind(t) {
    if (t.staves.some((st) => st.isPercussion)) return 'Drums';
    const p = t.playbackInfo ? t.playbackInfo.program : -1;
    if (p === 24) return 'Nylon guitar';
    if (p === 25) return 'Acoustic guitar';
    if (p >= 26 && p <= 31) return p >= 29 ? 'Distorted guitar' : 'Electric guitar';
    if (p >= 32 && p <= 39) return 'Bass';
    return t.staves.some((st) => st.tuning && st.tuning.length) ? 'Strings' : 'Part';
  }
  const fmt = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const ytId = (url) => {
    const m = String(url || '').trim().match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{11}$/.test(String(url || '').trim()) ? String(url).trim() : null;
  };

  // alphaTab's labels default to Georgia and Arial; use the site's typeface, upright, at the same sizes.
  let fontsCache = null;
  function elementFonts() {
    if (fontsCache) return fontsCache;
    fontsCache = {};
    new alphaTab.Settings().display.resources.elementFonts.forEach((v, k) => {
      const n = alphaTab.NotationElement[k];
      if (!n) return;
      fontsCache[n.charAt(0).toLowerCase() + n.slice(1)] = v.toCssString()
        .replace(/italic /, '')
        .replace(/Georgia, serif|Arial, sans-serif/, 'Archivo, "Helvetica Neue", Arial, sans-serif');
    });
    return fontsCache;
  }

  let ytReady = null;
  function loadYouTube() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (!ytReady) {
      ytReady = new Promise((resolve, reject) => {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(); };
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.onerror = () => { ytReady = null; reject(new Error('YouTube could not be reached.')); };
        document.head.appendChild(s);
      });
    }
    return ytReady;
  }

  // The better guitar sounds (FluidR3 Mono, 24 MB) arrive after the small built-in set, so playing never waits.
  // Downloaded once per visit; the service worker keeps it after that.
  const BETTER_SF = 'vendor/soundfont/FluidR3Mono_GM.sf3';
  let betterSound = null;
  const getBetterSound = () => (betterSound = betterSound || fetch(BETTER_SF)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((b) => (b ? new Uint8Array(b) : null))
    .catch(() => null));

  const isGuitar = (p) => p >= 24 && p <= 31;
  function soundOptions(item) {
    const T = window.RBTone, saved = item.kind !== 'file' && T && T.fromTex(item.tex || '');
    const list = [
      saved && ['saved', 'As saved'],
      ['acoustic', 'Acoustic'], ['nylon', 'Nylon acoustic'], ['clean', 'Clean electric'],
      ['crunch', 'Crunch'], ['lead', 'Lead'], ['metal', 'Metal'],
    ].filter(Boolean);
    return list.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  }

  class Player {
    constructor(root, item, hooks) {
      this.root = root;
      this.item = item;
      this.hooks = hooks || {};
      // Library songs and lessons get a Sound menu; the choice is remembered for each tab.
      this.soundKey = this.hooks.sound && item.id ? `rb.sound.${item.id}` : null;
      this.sound = this.soundKey ? localStorage.getItem(this.soundKey) : null;
      this.speed = 100;
      this.trainer = { on: false, step: 5, target: 100 };
      this.notation = localStorage.getItem('rb.notation') || 'tab';
      this.scale = Number(localStorage.getItem('rb.zoom')) || 1;
      // The guitar under the score: '3d', 'flat' or 'off'.
      const nm = localStorage.getItem('rb.neck');
      this.neckMode = nm === 'off' || nm === 'flat' ? nm : '3d';
      this.useVideo = false;
      // Studio sound (tab pages): the song rendered ahead, layer by layer. Until it's ready the live synth plays.
      this.studioWanted = !!this.soundKey && !!window.RBStudio && localStorage.getItem('rb.studio') !== 'off';
      this.studioLive = false;
      this.deck = null;
      this.syncing = null;
      this.playSeconds = 0;
      this.render();
      this.create();
    }

    render() {
      const it = this.item;
      this.root.innerHTML = `
        <div class="player">
          <div class="player-main">
            <div class="sheets" data-el="sheets" hidden></div>
            <div class="score-scroll" data-el="scroll">
              <div class="score-loading" data-el="loading"><span class="strings-loader" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>Loading tab</div>
              <div class="score" data-el="score"></div>
            </div>
            <div class="tab-neck" data-el="neck" hidden>
              <div class="g3d" data-el="g3d" hidden aria-hidden="true"></div>
              <div class="ed-board neck-show" data-el="neckBoard" aria-hidden="true"></div>
            </div>
          </div>
          <aside class="video-side" data-el="videoSide" ${it.youtube && it.youtube.id ? '' : 'hidden'}>
            <div class="video-frame"><div data-el="yt"></div></div>
            <div class="sync-box" data-el="syncBox"></div>
          </aside>
          <div class="transport" role="toolbar" aria-label="Playback" data-el="transport">
            <div class="t-group t-main">
              <button class="t-play" data-act="play" aria-label="Play" disabled>${ICON.play}</button>
              <button class="t-btn t-icon" data-act="stop" aria-label="Back to start" disabled>${ICON.stop}</button>
              <div class="t-folio" aria-live="off">
                <span class="folio-label">Bar</span>
                <span class="folio-num" data-el="bar"><span>1</span></span>
                <span class="folio-of" data-el="barOf">/ –</span>
              </div>
              <span class="t-time" data-el="time">0:00 / 0:00</span>
              <button class="t-btn t-tools" data-act="tools" aria-expanded="false" title="Speed, loop, metronome and more">Practice<span class="t-tools-val" data-el="toolsVal"></span></button>
            </div>
            <div class="t-group t-speed">
              <label class="t-label" for="speed">Speed</label>
              <button class="t-btn t-small" data-act="slower" aria-label="Slower">−</button>
              <input id="speed" type="range" min="25" max="150" step="5" value="100" data-el="speed">
              <button class="t-btn t-small" data-act="faster" aria-label="Faster">+</button>
              <output class="t-val" data-el="speedVal">100%</output>
            </div>
            <div class="t-group t-toggles">
              <button class="t-btn" data-act="loop" aria-pressed="false" title="Drag across the tab to pick a section, then loop it">Loop</button>
              <button class="t-btn" data-act="trainer" aria-pressed="false" title="Each time the loop repeats, speed goes up until it reaches 100%">Speed trainer</button>
              <button class="t-btn" data-act="metronome" aria-pressed="false">Metronome</button>
              <button class="t-btn" data-act="countin" aria-pressed="false">Count-in</button>
              <button class="t-btn" data-act="videosound" data-el="soundRow" aria-pressed="false" title="Hear the video instead of the built-in sound. The tab follows the video." ${it.youtube && it.youtube.id ? '' : 'hidden'}>Video sound</button>
              ${this.soundKey && window.RBStudio ? `<button class="t-btn t-studio" data-act="studio" aria-pressed="${this.studioWanted}" title="The whole song prepared ahead with a mixed, recorded sound. Turn off to hear the plain live sound.">Studio sound<span class="t-studio-state" data-el="studioState"></span></button>` : ''}
              ${this.soundKey ? `<label class="t-sound"><span class="t-label">Sound</span><select data-el="sound" aria-label="Guitar sound">${soundOptions(it)}</select></label>` : ''}
              <button class="t-btn" data-act="more" aria-expanded="false">More</button>
            </div>
            <div class="t-more" data-el="more" hidden>
              <div class="more-row">
                <span class="t-label">Show</span>
                <div class="seg" role="group" aria-label="Notation">
                  <button data-act="notation" data-v="tab" aria-pressed="${this.notation === 'tab'}">Tab</button>
                  <button data-act="notation" data-v="both" aria-pressed="${this.notation === 'both'}">Tab + notes</button>
                  <button data-act="notation" data-v="score" aria-pressed="${this.notation === 'score'}">Notes</button>
                </div>
              </div>
              <div class="more-row">
                <span class="t-label">Size</span>
                <div class="seg" role="group" aria-label="Size">
                  <button data-act="zoom" data-v="0.8" aria-pressed="${this.scale === 0.8}">S</button>
                  <button data-act="zoom" data-v="1" aria-pressed="${this.scale === 1}">M</button>
                  <button data-act="zoom" data-v="1.25" aria-pressed="${this.scale === 1.25}">L</button>
                </div>
              </div>
              ${this.hooks.neck ? `<div class="more-row">
                <span class="t-label">Guitar neck</span>
                <div class="seg" role="group" aria-label="Guitar neck">
                  <button data-act="neck" data-v="3d" aria-pressed="${this.neckMode === '3d'}">3D</button>
                  <button data-act="neck" data-v="flat" aria-pressed="${this.neckMode === 'flat'}">Flat</button>
                  <button data-act="neck" data-v="off" aria-pressed="${this.neckMode === 'off'}">Hide</button>
                </div>
              </div>` : ''}
              <div class="more-row" data-el="trainerRow">
                <span class="t-label">Trainer</span>
                <label class="inline">Add <select data-el="trStep"><option>2</option><option selected>5</option><option>10</option></select> % each loop, up to
                  <select data-el="trTarget"><option>80</option><option>90</option><option selected>100</option><option>110</option><option>125</option></select> %</label>
              </div>
            </div>
          </div>
        </div>`;
      this.el = {};
      this.root.querySelectorAll('[data-el]').forEach((n) => { this.el[n.dataset.el] = n; });
      this.root.addEventListener('click', (e) => this.onClick(e));
      // Leave room under the page for the playback bar, however many lines it wraps onto.
      if (window.ResizeObserver) {
        this.barRO = new ResizeObserver(() => this.root.style.setProperty('--t-h', `${Math.ceil(this.el.transport.getBoundingClientRect().height)}px`));
        this.barRO.observe(this.el.transport);
      }
      this.el.speed.addEventListener('input', () => {
        const v = Number(this.el.speed.value);
        this.setSpeed(this.useVideo && this.yt ? this.nextVideoRate(v, 0) : v);
      });
      if (this.el.sound) this.el.sound.addEventListener('change', () => this.setSound(this.el.sound.value));
      this.el.trStep.addEventListener('change', () => { this.trainer.step = Number(this.el.trStep.value); });
      this.el.trTarget.addEventListener('change', () => { this.trainer.target = Number(this.el.trTarget.value); });
      this.keys = (e) => this.onKey(e);
      document.addEventListener('keydown', this.keys);
      this.renderSyncBox();
    }

    settings() {
      // Score colours follow the page: dark ink on a light sheet, or light ink on a dark sheet in dark mode.
      const c = (window.Cover && Cover.current()) || {};
      const ink = c['sheet-ink'] || '#111111', rule = c['sheet-rule'] || '#b9b9be', accent = c['sheet-accent'] || '#ff4f00';
      const soft = `rgba(${[1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)).join(',')},0.45)`;
      const font = (size, extra = '') => `${extra} ${size}px Archivo, "Helvetica Neue", Arial, sans-serif`.trim();
      return {
        core: { fontDirectory: AT + 'font/', engine: 'svg', useWorkers: true, includeNoteBounds: false },
        display: {
          staveProfile: this.notation === 'tab' ? 'Tab' : this.notation === 'score' ? 'Score' : 'ScoreTab',
          scale: this.scale,
          layoutMode: 'Page',
          resources: {
            mainGlyphColor: ink, secondaryGlyphColor: soft, staffLineColor: rule, barSeparatorColor: rule,
            barNumberColor: accent, scoreInfoColor: ink,
            effectFont: font(11), tablatureFont: font(13, '500'), graceFont: font(10),
            fingeringFont: font(13), inlineFingeringFont: font(11), numberedNotationFont: font(13), numberedNotationGraceFont: font(10),
            elementFonts: elementFonts(),
          },
        },
        notation: { elements: { scoreTitle: false, scoreSubTitle: false, scoreArtist: false, scoreAlbum: false, scoreWords: false, scoreMusic: false, scoreWordsAndMusic: false, scoreCopyright: false } },
        player: {
          enablePlayer: true,
          playerMode: this.useVideo || this.studioLive ? alphaTab.PlayerMode.EnabledExternalMedia : alphaTab.PlayerMode.EnabledSynthesizer,
          soundFont: AT + 'soundfont/sonivox.sf2',
          enableCursor: true,
          enableAnimatedBeatCursor: true,
          enableUserInteraction: true,
          enablePlaybackRangeSelection: false,
          scrollElement: this.el.scroll,
          scrollOffsetY: -40,
          scrollMode: 'Continuous',
        },
      };
    }

    create() {
      if (this.api) { this.flushPractice(); this.api.destroy(); this.el.score.innerHTML = ''; }
      this.el.loading.hidden = false;
      this.ready = false;
      this.setPlayEnabled(false);
      const api = new alphaTab.AlphaTabApi(this.el.score, this.settings());
      this.api = api;
      this.upgrading = false;
      this.betterSound = false;
      api.scoreLoaded.on((score) => this.onScore(score));
      api.renderFinished.on(() => { this.el.loading.hidden = true; this.root.classList.add('is-rendered'); });
      api.playerReady.on(() => {
        this.ready = true;
        this.setPlayEnabled(true);
        if (this.useVideo) this.attachVideoHandler();
        else if (this.studioLive) this.attachStudioHandler();
        else this.upgradeSound(api);
        this.applyState();
        if (this.studioWanted && !this.useVideo && !this.studioMix && !this.studioJob) this.prepareStudio();
      });
      api.playerStateChanged.on((e) => this.onState(e));
      api.playerPositionChanged.on((e) => this.onPosition(e));
      api.playedBeatChanged.on((beat) => { this.setBar(beat.voice.bar.index + 1); this.neckBeat(beat); if (this.hooks.onBeat) this.hooks.onBeat(beat); });
      api.playerFinished.on(() => this.onLoopEnd());
      // Drag across beats to pick a section; releasing loops it. A plain click just moves the cursor.
      let dragStart = null;
      api.beatMouseDown.on((beat) => { dragStart = beat; if (this.hooks.onBeatDown) this.hooks.onBeatDown(beat); });
      api.beatMouseMove.on((beat) => { if (dragStart && beat && beat !== dragStart) api.highlightPlaybackRange(dragStart, beat); });
      api.beatMouseUp.on((beat) => {
        const start = dragStart;
        dragStart = null;
        if (!start || !beat || beat === start) return;
        api.applyPlaybackRangeFromHighlight();
        this.loop = true;
        api.isLooping = true;
        this.press('loop', true);
        this.hasRange = true;
        this.hooks.toast && this.hooks.toast('Looping that section. Press Loop to stop.');
      });
      api.error.on((e) => { this.el.loading.innerHTML = `<p class="score-error">This tab couldn’t be opened. ${String((e && e.message) || '').slice(0, 160)}</p>`; });
      const it = this.item;
      try {
        const T = window.RBTone;
        if (it.kind === 'file' && it.bytes) { if (T) T.set(null); api.load(new Uint8Array(it.bytes)); }
        else { if (T) T.set(T.fromTex(it.tex)); api.tex(T ? T.playTex(it.tex || '') : it.tex || ''); }
      } catch (e) {
        this.el.loading.innerHTML = `<p class="score-error">This tab couldn’t be opened. ${String(e.message || e).slice(0, 160)}</p>`;
      }
    }

    upgradeSound(api) {
      if (this.upgrading) return;
      this.upgrading = true;
      getBetterSound().then((bytes) => {
        if (!bytes || this.api !== api) return;
        // A copy, because the worker takes ownership of what it is sent.
        try { api.loadSoundFont(bytes.slice(), false); this.betterSound = true; } catch (e) { /* keep the built-in sounds */ }
      });
    }

    // The editor swaps in new text as you type; the sound and settings stay loaded.
    setTex(tex) {
      this.item.tex = tex;
      if (!this.api) return;
      const T = window.RBTone;
      if (T) T.set(T.fromTex(tex));
      try { this.api.tex(T ? T.playTex(tex) : tex); } catch (e) { /* the error handler shows it */ }
    }

    onScore(score) {
      this.score = score;
      // Files without a tab staff (plain MusicXML, piano parts) have nothing to draw in tab-only view: show notes instead.
      const hasTab = score.tracks.some((t) => t.staves.some((st) => st.showTablature && st.tuning && st.tuning.length));
      if (!hasTab && this.notation === 'tab') {
        this.api.settings.display.staveProfile = alphaTab.StaveProfile.Score;
        this.api.updateSettings();
        this.noTab = true;
        this.root.querySelectorAll('[data-act="notation"]').forEach((x) => { x.disabled = x.dataset.v !== 'score'; x.setAttribute('aria-pressed', String(x.dataset.v === 'score')); });
      }
      this.el.barOf.textContent = `/ ${score.masterBars.length}`;
      if (this.soundKey) {
        this.programs = score.tracks.map((t) => t.playbackInfo.program);
        this.applySound(true);
      }
      // One layer is shown at a time, like the top sheet of a stack; every layer keeps playing.
      const tracks = score.tracks;
      if (this.hooks.layer) this.shownTracks = [Math.max(0, Math.min(tracks.length - 1, this.hooks.layer()))];
      if (!this.shownTracks || this.shownTracks.some((i) => !tracks[i])) this.shownTracks = [0];
      this.muted = (this.muted || []).filter((i) => tracks[i]);
      if (this.muted.length) this.api.changeTrackMute(this.muted.map((i) => tracks[i]), true);
      this.paintSheets();
      this.paintNeck();
      if (tracks.length > 1) this.api.renderTracks(this.shownTracks.map((i) => tracks[i]));
      if (this.useVideo && this.item.youtube && this.item.youtube.sync && this.item.youtube.sync.length) {
        score.applyFlatSyncPoints(this.item.youtube.sync);
        this.api.updateSyncPoints();
      }
      this.hooks.onScore && this.hooks.onScore(score);
    }

    // ---- sound ----
    // The choice made in the menu, or a sensible one from the instrument the tab was written for.
    soundChoice() {
      const opts = this.el.sound ? [...this.el.sound.options].map((o) => o.value) : [];
      if (this.sound && opts.includes(this.sound)) return this.sound;
      if (opts.includes('saved')) return 'saved';
      const g = (this.programs || []).find(isGuitar);
      return g === 24 ? 'nylon' : g === 25 ? 'acoustic' : g === 29 ? 'crunch' : g === 30 ? 'metal' : 'clean';
    }
    // Guitar parts are played as a plain acoustic or clean electric guitar and shaped by the amp,
    // instead of the General MIDI overdrive and distortion samples, which don't sound like a guitar.
    applySound(reload) {
      const T = window.RBTone, score = this.score;
      if (!T || !score || !this.programs) return;
      const choice = this.soundChoice();
      if (this.el.sound) this.el.sound.value = choice;
      if (choice === 'saved') {
        T.set(T.fromTex(this.item.tex));
        score.tracks.forEach((t, i) => { t.playbackInfo.program = this.programs[i]; });
      } else {
        const acoustic = choice === 'acoustic' || choice === 'nylon';
        T.set(acoustic ? { ...T.DEFAULT, inst: 'acoustic', nylon: choice === 'nylon', reverb: 3 } : { ...T.DEFAULT, inst: 'electric', drive: choice });
        const prog = choice === 'nylon' ? 24 : choice === 'acoustic' ? 25 : 27;
        score.tracks.forEach((t, i) => { if (isGuitar(this.programs[i])) t.playbackInfo.program = prog; });
      }
      if (reload) { try { this.api.loadMidiForScore(); } catch (e) { /* plays with the last sound */ } }
    }
    setSound(choice) {
      this.sound = choice;
      try { localStorage.setItem(this.soundKey, choice); } catch (e) { /* not remembered */ }
      if (window.RBTone) RBTone.wake();
      // Keep playing from the same spot, in the new sound.
      const api = this.api, was = this.playing, at = api.tickPosition;
      if (was) {
        // The synth says it's ready once at once and again when its worker has the new song; play after the last.
        let wait = 0;
        const start = () => { if (this.api !== api) return; api.tickPosition = at; api.play(); };
        const go = () => { clearTimeout(wait); wait = setTimeout(start, 120); };
        api.playerReady.on(go);
        setTimeout(() => api.playerReady.off(go), 3000);
      }
      this.applySound(true);
      if (this.studioWanted) this.prepareStudio(300);
    }

    // ---------- Studio sound ----------
    // Renders the song in the background. A newer request cancels an older one.
    prepareStudio(wait) {
      if (!this.studioWanted || !this.score || !window.RBStudio || this.gone) return;
      clearTimeout(this.studioWait);
      if (wait) { this.studioWait = setTimeout(() => this.prepareStudio(), wait); return; }
      const job = {};
      this.studioJob = job;
      const api = this.api, speed = this.speed / 100;
      const alive = () => this.studioJob === job && this.api === api && !this.gone;
      this.studioProgress = 0;
      this.paintStudio();
      // Wait a moment after the page opens, so the tab draws and the live sound loads first.
      setTimeout(async () => {
        if (!alive()) return;
        try {
          const rApi = await this.renderer();
          if (!alive()) return;
          const mix = await RBStudio.render(rApi, {
            speed,
            tone: window.RBTone ? RBTone.get() : null,
            metronome: !!this.metronome || !!(this.deck && this.deck.hasMetronome()),
            muted: this.muted || [],
            alive,
            onProgress: (f) => { if (alive()) { this.studioProgress = f; this.paintStudio(); } },
          });
          if (!mix || !alive()) return;
          this.studioJob = null;
          this.studioMix = mix;
          if (!this.deck) this.deck = new RBStudio.Deck();
          this.deck.muted = new Set(this.muted || []);
          this.deck.metronome = !!this.metronome;
          this.deck.rate = this.speed / 100;
          this.deck.load(mix);
          this.paintStudio();
          if (!this.studioLive) this.useStudio(true);
          else if (mix.speed !== this.speed / 100) this.prepareStudio(300);
        } catch (e) {
          if (this.studioJob === job) this.studioJob = null;
          this.studioFailed = e && e.tooBig ? 'big' : true;
          if (!(e && e.tooBig)) console.warn('Studio sound could not be prepared:', e);
          this.paintStudio();
        }
      }, this.studioMix ? 0 : 900);
    }
    // A hidden second player that only renders sound, sharing the song with the one on screen. Rendering
    // through the visible one would start a new synth each time, which stops what is playing.
    renderer() {
      if (this.rApi && this.rScore === this.score) return this.rReady;
      this.dropRenderer();
      const box = document.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:1px;overflow:hidden;visibility:hidden';
      document.body.appendChild(box);
      const api = new alphaTab.AlphaTabApi(box, {
        core: { fontDirectory: AT + 'font/', engine: 'svg', useWorkers: true },
        player: { enablePlayer: true, playerMode: alphaTab.PlayerMode.EnabledSynthesizer, soundFont: AT + 'soundfont/sonivox.sf2', enableCursor: false, enableUserInteraction: false },
      });
      this.rApi = api; this.rBox = box; this.rScore = this.score;
      this.rReady = new Promise((resolve, reject) => {
        api.playerReady.on(() => resolve(api));
        api.error.on((e) => reject(e));
      });
      api.renderScore(this.score, [0]);
      return this.rReady;
    }
    dropRenderer() {
      if (!this.rApi) return;
      try { this.rApi.destroy(); } catch (e) { /* gone already */ }
      this.rBox.remove();
      this.rApi = null; this.rBox = null; this.rScore = null; this.rReady = null;
    }
    // Switches between the live synth and the prepared song, keeping the place and playing on.
    useStudio(on) {
      on = !!(on && this.studioWanted && this.studioMix && !this.useVideo && !this.countIn && !this.syncing);
      if (on === this.studioLive || !this.api) { this.paintStudio(); return; }
      const api = this.api, was = this.playing, at = api.tickPosition;
      if (was) api.pause();
      if (!on && this.deck) this.deck.pause();
      this.studioLive = on;
      this.ready = false;
      // The new player gets ready and loads the song (each load puts it back at the start), sometimes more
      // than once: set the place when that has settled.
      let settle = 0;
      const done = () => {
        api.playerReady.off(go); api.midiLoaded.off(go);
        if (this.api !== api) return;
        api.tickPosition = at;
        if (was) setTimeout(() => { if (this.api === api) api.play(); }, 40);
      };
      const go = () => { clearTimeout(settle); settle = setTimeout(done, 120); };
      api.playerReady.on(go);
      api.midiLoaded.on(go);
      api.settings.player.playerMode = on ? alphaTab.PlayerMode.EnabledExternalMedia : alphaTab.PlayerMode.EnabledSynthesizer;
      api.updateSettings();
      this.paintStudio();
    }
    attachStudioHandler() {
      const deck = this.deck, api = this.api, self = this;
      if (!deck || !api.player || !api.player.output) return;
      const push = () => { if (self.api === api && api.player && api.player.output && api.player.output.updatePosition) api.player.output.updatePosition(deck.toOuter(deck.now()) * 1000); };
      const timer = (on) => { clearInterval(self.studioTimer); if (on) self.studioTimer = setInterval(push, 40); };
      api.player.output.handler = {
        get backingTrackDuration() { return deck.toOuter(deck.duration) * 1000; },
        get playbackRate() { return deck.rate; },
        // alphaTab moves to the new position before it says the new speed; setSpeed tells the deck first.
        set playbackRate(v) { deck.rate = v; },
        get masterVolume() { return deck.volume; },
        set masterVolume(v) { deck.setVolume(v); },
        seekTo(ms) { deck.seek(ms / 1000); push(); },
        play() { deck.play(); timer(true); },
        // No position report here: at the end of the song alphaTab pauses from inside the report itself.
        pause() { deck.pause(); timer(false); },
      };
    }
    paintStudio() {
      const box = this.el.studioState;
      if (!box) return;
      let txt = '';
      if (this.studioWanted) {
        if (this.studioFailed && !this.studioMix) txt = this.studioFailed === 'big' ? 'song too long' : 'unavailable';
        else if (this.studioJob) txt = `${Math.round((this.studioProgress || 0) * 100)}%`;
        else if (this.studioMix && !this.studioLive && this.countIn) txt = 'off for count-in';
      }
      box.textContent = txt ? ` · ${txt}` : '';
      const b = box.parentElement;
      b.classList.toggle('is-busy', !!this.studioJob);
      b.classList.toggle('is-live', this.studioLive);
    }

    // The layer tabs above the score (tab pages only; the editor has its own).
    paintSheets() {
      const tracks = this.score ? this.score.tracks : [];
      const box = this.el.sheets;
      const show = tracks.length > 1 && !this.hooks.layer;
      box.hidden = !show;
      this.root.classList.toggle('has-sheets', show);
      this.el.scroll.dataset.behind = show ? String(Math.min(3, tracks.length - 1)) : '0';
      if (!show) return;
      box.innerHTML = `<div class="sheet-tabs" role="tablist" aria-label="Layers">${tracks.map((t, i) => {
        const on = this.shownTracks.includes(i), muted = this.muted.includes(i);
        // The kind of part, unless the name already says it ("Bass 2").
        const kind = partKind(t), said = (t.name || '').toLowerCase().includes(kind.split(' ').pop().toLowerCase());
        return `<div class="sheet-tab${on ? ' is-on' : ''}${muted ? ' is-muted' : ''}">
          <button class="sheet-tab-btn" role="tab" aria-selected="${on}" data-act="track" data-i="${i}">
            <span class="sheet-tab-n">${i + 1}</span><span class="sheet-tab-name">${esc(t.name || `Layer ${i + 1}`)}</span>${said ? '' : `<span class="sheet-tab-kind">${kind}</span>`}
          </button>
          <button class="sheet-tab-mute" data-act="mute" data-i="${i}" aria-pressed="${muted}" aria-label="${muted ? 'Unmute' : 'Mute'} ${esc(t.name || `layer ${i + 1}`)}" title="Mute or unmute this layer">${ICON.sound}</button>
        </div>`;
      }).join('')}</div>`;
    }
    // The guitar under the score (tab pages): the part on top of the stack, with the notes being played
    // lit up and the next ones waiting. In 3D when the browser can draw it, otherwise the flat neck.
    paintNeck() {
      const box = this.el.neck;
      if (!box) return;
      const t = this.hooks.neck && this.neckMode !== 'off' && this.score ? this.score.tracks[(this.shownTracks || [0])[0]] : null;
      const st = t && !t.staves.some((x) => x.isPercussion) ? t.staves.find((x) => x.stringTuning && x.stringTuning.tunings && x.stringTuning.tunings.length) : null;
      box.hidden = !st;
      this.root.classList.toggle('has-neck', !!st);
      this.neck = null;
      if (!st || !window.RBNeck) { this.root.classList.remove('has-neck3d'); return; }
      const tuning = st.stringTuning.tunings.slice();
      const prog = t.playbackInfo ? t.playbackInfo.program : 25;
      const inst = prog === 24 || prog === 25 ? 'acoustic' : (prog >= 32 && prog <= 39) || (tuning.length <= 5 && tuning[0] < 50) ? 'bass' : 'electric';
      let top = 0;
      st.bars.forEach((b) => b.voices.forEach((v) => v.beats.forEach((bt) => bt.notes.forEach((x) => { if (x.fret > top) top = x.fret; }))));
      this.neck = { track: t.index, n: tuning.length, staff: st };
      // 3D: made once, then rebuilt for each part. Until it's ready, and if it can't run, the flat neck shows.
      const want3d = this.neckMode === '3d' && !this.g3dFailed && window.RBGuitar3D && RBGuitar3D.supported();
      if (want3d && !this.g3dP) {
        this.g3dP = RBGuitar3D.create(this.el.g3d).then((g) => {
          if (this.gone) { g.dispose(); return; }
          this.g3d = g;
          g.onLost = () => { this.g3dFailed = true; this.dropG3d(); this.paintNeck(); };
          this.paintNeck();
        }).catch(() => { this.g3dFailed = true; this.g3dP = null; this.paintNeck(); });
      }
      const use3d = want3d && !!this.g3d;
      this.el.g3d.hidden = !use3d;
      this.el.neckBoard.hidden = use3d;
      this.root.classList.toggle('has-neck3d', use3d);
      if (use3d) this.g3d.setPart({ tuning, inst, capo: st.capo || 0, frets: top });
      else {
        const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
        RBNeck.build(this.el.neckBoard, { tuning, names: tuning.map((m) => NAMES[((m % 12) + 12) % 12]), inst, interactive: false });
      }
      if (this.lastBeat && this.lastBeat.voice.bar.staff.track.index === t.index) { this.neckBeat(this.lastBeat, true); return; }
      // Nothing played yet: the first notes wait on the neck.
      try {
        let first = st.bars[0].voices[0].beats[0];
        while (first && !first.notes.length && first.nextBeat) first = first.nextBeat;
        if (use3d) { const w = RBGuitar3D.fromBeat({ notes: [], nextBeat: first }, tuning.length); this.g3d.show([], w.next, false, false); return; }
        const cells = (first ? first.notes : []).filter((x) => !x.isDead).map((x) => this.el.neckBoard.querySelector(`[data-r="${tuning.length - x.string}"][data-f="${x.fret}"]`)).filter(Boolean);
        cells.forEach((c) => c.classList.add('is-next'));
        RBNeck.pan(this.el.neckBoard, cells);
      } catch (e) { /* an empty part */ }
    }
    dropG3d() {
      if (this.g3d) { try { this.g3d.dispose(); } catch (e) { /* gone */ } }
      this.g3d = null;
      this.g3dP = null;
    }
    neckBeat(beat, again) {
      const fresh = beat !== this.lastBeat && !again;
      this.lastBeat = beat;
      const nk = this.neck, board = this.el.neckBoard;
      if (!nk || !beat || !beat.voice) return;
      let track = -1;
      try { track = beat.voice.bar.staff.track.index; } catch (e) { /* unknown */ }
      if (track !== nk.track) return;
      if (this.g3d && !this.el.g3d.hidden) {
        const w = RBGuitar3D.fromBeat(beat, nk.n);
        this.g3d.show(w.now, w.next, this.playing, fresh);
        return;
      }
      board.querySelectorAll('.on, .is-sound, .is-next').forEach((x) => x.classList.remove('on', 'is-sound', 'is-next'));
      const cells = (b) => (b && b.notes ? b.notes : []).filter((note) => !note.isDead)
        .map((note) => board.querySelector(`[data-r="${nk.n - note.string}"][data-f="${note.fret}"]`)).filter(Boolean);
      const now = cells(beat);
      now.forEach((c) => c.classList.add(this.playing ? 'is-sound' : 'on'));
      // The next notes to play, waiting as dark discs.
      let next = beat.nextBeat;
      while (next && !next.notes.length && next.nextBeat) next = next.nextBeat;
      cells(next).forEach((c) => { if (!c.classList.contains('is-sound') && !c.classList.contains('on')) c.classList.add('is-next'); });
      RBNeck.pan(board, now.length ? now : cells(next));
    }

    // Brings another layer to the top of the stack. Playback carries on.
    showTracks(list, flip) {
      const tracks = this.score ? this.score.tracks : null;
      if (!tracks || !list.every((i) => tracks[i])) return;
      if (this.shownTracks && list.join() === this.shownTracks.join()) return;
      this.shownTracks = list;
      this.paintSheets();
      this.paintNeck();
      if (flip) {
        const sc = this.el.scroll;
        sc.classList.remove('is-flip');
        void sc.offsetWidth;
        sc.classList.add('is-flip');
      }
      try { this.api.renderTracks(list.map((i) => tracks[i])); } catch (e) { /* stays on the last one */ }
    }

    applyState() {
      const api = this.api;
      api.playbackSpeed = this.speed / 100;
      api.metronomeVolume = this.metronome ? 1 : 0;
      api.countInVolume = this.countIn ? 1 : 0;
      api.isLooping = !!this.loop;
    }

    setPlayEnabled(on) {
      this.root.querySelector('[data-act="play"]').disabled = !on;
      this.root.querySelector('[data-act="stop"]').disabled = !on;
    }

    onState(e) {
      const playing = e.state === 1;
      this.playing = playing;
      const b = this.root.querySelector('[data-act="play"]');
      b.innerHTML = playing ? ICON.pause : ICON.play;
      b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      this.root.classList.toggle('is-playing', playing);
      if (this.lastBeat) this.neckBeat(this.lastBeat);
      if (this.hooks.onPlay) this.hooks.onPlay(playing, this.speed / 100);
      if (playing) {
        this.tickStart = performance.now();
        clearInterval(this.practiceTimer);
        this.practiceTimer = setInterval(() => this.flushPractice(), 30000);
      } else {
        this.flushPractice();
        clearInterval(this.practiceTimer);
      }
    }

    flushPractice() {
      if (this.tickStart) {
        const now = performance.now();
        if (this.playing) {
          this.playSeconds += (now - this.tickStart) / 1000;
          this.tickStart = now;
        } else {
          this.playSeconds += (now - this.tickStart) / 1000;
          this.tickStart = 0;
        }
      }
      if (this.playSeconds >= 1 && this.hooks.onPractice) {
        const s = this.playSeconds;
        this.playSeconds = 0;
        this.hooks.onPractice(s);
      }
    }

    onPosition(e) {
      const s = Math.floor(e.currentTime / 1000);
      if (s === this.lastSec && e.endTime === this.lastEnd) return;
      this.lastSec = s; this.lastEnd = e.endTime;
      this.el.time.textContent = `${fmt(e.currentTime)} / ${fmt(e.endTime)}`;
    }

    // Bar counter: the new number slides in over the old one.
    setBar(n) {
      if (n === this.bar) return;
      const up = !this.bar || n > this.bar;
      this.bar = n;
      const box = this.el.bar;
      const old = box.firstElementChild;
      const next = document.createElement('span');
      next.textContent = n;
      if (reduceMotion() || !old) { box.replaceChildren(next); return; }
      next.className = up ? 'in-up' : 'in-down';
      old.className = up ? 'out-up' : 'out-down';
      box.appendChild(next);
      setTimeout(() => { if (old.parentNode) old.remove(); }, 260);
    }

    // YouTube only plays at the rates its player offers (often 25% steps), so in video mode speed moves between those.
    videoRates() {
      try { return (this.yt.getAvailablePlaybackRates() || [1]).map((r) => Math.round(r * 100)).filter((r) => r >= 25 && r <= 150); } catch (e) { return [100]; }
    }
    nextVideoRate(v, dir) {
      const rates = this.videoRates();
      if (dir > 0) return rates.find((r) => r > this.speed && r >= Math.min(v, rates[rates.length - 1])) || rates.find((r) => r > this.speed) || this.speed;
      if (dir < 0) return [...rates].reverse().find((r) => r < this.speed) || this.speed;
      return rates.reduce((a, r) => (Math.abs(r - v) < Math.abs(a - v) ? r : a), rates[0]);
    }

    onLoopEnd() {
      if (!this.loop || !this.trainer.on) return;
      if (this.speed < this.trainer.target) {
        const want = Math.min(this.trainer.target, this.speed + this.trainer.step);
        this.setSpeed(this.useVideo && this.yt ? Math.min(this.trainer.target, this.nextVideoRate(want, 1)) : want);
        this.hooks.toast && this.hooks.toast(`Speed ${this.speed}%`);
      }
    }

    setSpeed(v) {
      this.speed = Math.max(25, Math.min(150, Math.round(v / 5) * 5 || v));
      this.el.speed.value = this.speed;
      this.el.speedVal.textContent = `${this.speed}%`;
      this.el.speed.style.setProperty('--p', ((this.speed - 25) / 125) * 100 + '%');
      if (this.deck && this.studioLive) this.deck.rate = this.speed / 100;
      if (this.api) this.api.playbackSpeed = this.speed / 100;
      // Studio sound is made again at the new speed (so slow playback keeps its pitch); until then the
      // last one keeps playing, with the tab following it.
      if (this.studioWanted && this.studioMix && this.studioMix.speed !== this.speed / 100) this.prepareStudio(600);
      if (this.hooks && this.hooks.onSpeed) this.hooks.onSpeed(this.speed / 100);
      this.paintToolsBtn();
    }
    // On phones the practice tools fold behind one button; it shows what's switched on.
    paintToolsBtn() {
      if (!this.el.toolsVal) return;
      const on = [this.loop && 'loop', this.metronome && 'click'].filter(Boolean);
      this.el.toolsVal.textContent = this.speed !== 100 ? ` · ${this.speed}%` : '';
      this.el.toolsVal.parentElement.classList.toggle('has-on', on.length > 0 || !!this.countIn);
    }

    press(act, on) {
      const b = this.root.querySelector(`[data-act="${act}"]`);
      if (b) b.setAttribute('aria-pressed', String(!!on));
      this.paintToolsBtn();
    }

    onClick(e) {
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b)) return;
      const api = this.api;
      switch (b.dataset.act) {
        case 'play':
          // Phones only let sound start from a tap: wake the prepared song's audio here.
          if (this.studioLive && this.deck) this.deck.ensure();
          // While syncing, and in video mode, the play button drives the video.
          if ((this.syncing || this.useVideo) && this.yt) {
            const st = this.yt.getPlayerState(); // 1 playing, 3 buffering
            if (st === 1 || st === 3) this.yt.pauseVideo(); else this.yt.playVideo();
          } else api.playPause();
          break;
        case 'stop':
          if (this.useVideo && this.yt) { this.yt.pauseVideo(); }
          api.stop();
          this.setBar(1);
          break;
        case 'slower': this.setSpeed(this.useVideo && this.yt ? this.nextVideoRate(this.speed - 5, -1) : this.speed - 5); break;
        case 'faster': this.setSpeed(this.useVideo && this.yt ? this.nextVideoRate(this.speed + 5, 1) : this.speed + 5); break;
        case 'loop':
          this.loop = !this.loop;
          api.isLooping = this.loop;
          this.press('loop', this.loop);
          if (this.loop && !api.playbackRange && this.hooks.toast) this.hooks.toast('Looping the whole song. Drag across bars to loop just that part.');
          if (!this.loop) {
            this.trainer.on = false;
            this.press('trainer', false);
            api.playbackRange = null;
            api.clearPlaybackRangeHighlight();
          }
          break;
        case 'trainer':
          this.trainer.on = !this.trainer.on;
          this.press('trainer', this.trainer.on);
          if (this.trainer.on) {
            if (!this.loop) { this.loop = true; api.isLooping = true; this.press('loop', true); }
            if (this.speed >= this.trainer.target) this.setSpeed(Math.max(25, this.trainer.target - 30));
            this.hooks.toast && this.hooks.toast(`Starting at ${this.speed}%. Adds ${this.trainer.step}% each loop.`);
          }
          break;
        case 'metronome':
          this.metronome = !this.metronome;
          api.metronomeVolume = this.metronome ? 1 : 0;
          if (this.deck) this.deck.setMetronome(this.metronome);
          // The click is a layer of its own in Studio sound; it's made the first time it's asked for.
          if (this.metronome && this.studioMix && !this.deck.hasMetronome()) this.prepareStudio();
          this.press('metronome', this.metronome);
          break;
        case 'countin':
          this.countIn = !this.countIn;
          api.countInVolume = this.countIn ? 1 : 0;
          // A count-in needs the live sound: the prepared song has no bar before the first.
          if (this.studioWanted) this.useStudio(!this.countIn);
          this.press('countin', this.countIn);
          break;
        case 'tools': {
          const open = !this.el.transport.classList.contains('is-open');
          this.el.transport.classList.toggle('is-open', open);
          b.setAttribute('aria-expanded', String(open));
          break;
        }
        case 'more': {
          const open = this.el.more.hidden;
          this.el.more.hidden = !open;
          b.setAttribute('aria-expanded', String(open));
          break;
        }
        case 'notation':
          this.notation = b.dataset.v;
          localStorage.setItem('rb.notation', this.notation);
          b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          api.settings.display.staveProfile = alphaTab.StaveProfile[this.notation === 'tab' ? 'Tab' : this.notation === 'score' ? 'Score' : 'ScoreTab'];
          api.updateSettings(); api.render();
          break;
        case 'zoom':
          this.scale = Number(b.dataset.v);
          localStorage.setItem('rb.zoom', String(this.scale));
          b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          api.settings.display.scale = this.scale;
          api.updateSettings(); api.render();
          break;
        case 'track': this.showTracks([Number(b.dataset.i)], true); break;
        case 'neck':
          this.neckMode = b.dataset.v;
          try { localStorage.setItem('rb.neck', this.neckMode); } catch (err) { /* not remembered */ }
          b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          this.paintNeck();
          break;
        case 'mute': {
          const i = Number(b.dataset.i), t = this.score.tracks[i];
          const on = !this.muted.includes(i);
          api.changeTrackMute([t], on);
          if (this.deck) this.deck.setMuted(i, on);
          // A big song is kept as one mix: it's made again without the muted layer.
          if (this.studioMix && this.studioMix.premixed) this.prepareStudio(300);
          this.muted = on ? [...this.muted, i] : this.muted.filter((x) => x !== i);
          b.setAttribute('aria-pressed', String(on));
          b.setAttribute('aria-label', `${on ? 'Unmute' : 'Mute'} ${t.name || `layer ${i + 1}`}`);
          break;
        }
        case 'studio':
          this.studioWanted = !this.studioWanted;
          try { localStorage.setItem('rb.studio', this.studioWanted ? 'on' : 'off'); } catch (err) { /* not remembered */ }
          this.press('studio', this.studioWanted);
          if (window.RBTone) RBTone.wake();
          if (!this.studioWanted) this.useStudio(false);
          else if (this.studioMix) this.useStudio(true);
          else this.prepareStudio();
          this.paintStudio();
          break;
        case 'videosound':
          this.setSource(!this.useVideo);
          break;
        case 'sync-start': this.startSync(); break;
        case 'sync-tap': this.tapSync(); break;
        case 'sync-done': this.finishSync(true); break;
        case 'sync-cancel': this.finishSync(false); break;
        case 'sync-nudge': this.nudgeSync(Number(b.dataset.ms)); break;
        default: break;
      }
    }

    onKey(e) {
      if (e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (this.syncing && (e.key === 'b' || e.key === 'B' || e.key === 'Enter')) { e.preventDefault(); this.tapSync(); return; }
      if (e.key === ' ' && !e.target.closest('button')) {
        e.preventDefault();
        this.root.querySelector('[data-act="play"]').click();
      }
    }

    // ---------- YouTube ----------
    async setVideo(url) {
      const id = ytId(url);
      if (!id) return false;
      const prevId = this.item.youtube && this.item.youtube.id;
      this.item.youtube = { id, sync: prevId === id ? (this.item.youtube.sync || []) : [] };
      this.el.videoSide.hidden = false;
      this.root.querySelector('[data-el="soundRow"]').hidden = false;
      this.root.classList.add('has-video');
      await this.mountVideo();
      this.renderSyncBox();
      return true;
    }

    removeVideo() {
      if (this.useVideo) this.setSource(false);
      if (this.yt) { try { this.yt.destroy(); } catch (e) { /* already gone */ } this.yt = null; }
      this.item.youtube = null;
      this.el.videoSide.hidden = true;
      this.root.querySelector('[data-el="soundRow"]').hidden = true;
      this.root.classList.remove('has-video');
    }

    async mountVideo() {
      const v = this.item.youtube;
      if (!v || !v.id) return;
      this.root.classList.add('has-video');
      try { await loadYouTube(); } catch (e) { this.hooks.toast && this.hooks.toast(e.message); return; }
      if (this.yt) {
        try { this.yt.cueVideoById(v.id); return; } catch (e) { /* recreate below */ }
      }
      const holder = document.createElement('div');
      this.el.yt.replaceChildren(holder);
      await new Promise((resolve) => {
        this.yt = new YT.Player(holder, {
          host: 'https://www.youtube-nocookie.com',
          videoId: v.id,
          playerVars: { autoplay: 0, rel: 0, modestbranding: 1, playsinline: 1 },
          events: {
            onReady: () => resolve(),
            onStateChange: (e) => this.onYtState(e.data),
            onPlaybackRateChange: (e) => { if (this.useVideo) this.setSpeed(e.data * 100); },
            onError: () => { this.hooks.toast && this.hooks.toast('This video can’t be played here. The uploader may have turned off embedding.'); resolve(); },
          },
        });
      });
    }

    onYtState(s) {
      this.ytState = s;
      if (this.syncing) this.onState({ state: s === 1 ? 1 : 0 });
      if (!this.useVideo && !this.syncing) return;
      clearInterval(this.ytTimer);
      const push = () => { if (this.api && this.api.player && this.api.player.output && this.api.player.output.updatePosition && this.yt) this.api.player.output.updatePosition(this.yt.getCurrentTime() * 1000); };
      if (s === 1) {
        if (this.useVideo) {
          this.ytTimer = setInterval(push, 50);
          if (this.pendingSeek != null) { this.yt.seekTo(this.pendingSeek / 1000, true); this.pendingSeek = null; }
          this.api.play();
        }
      } else if (s === 2) {
        if (this.useVideo) { push(); this.api.pause(); }
      } else if (s === 0) {
        if (this.useVideo) this.api.stop();
      }
    }

    attachVideoHandler() {
      const yt = () => this.yt;
      const self = this;
      this.api.player.output.handler = {
        get backingTrackDuration() { return yt() ? yt().getDuration() * 1000 : 0; },
        get playbackRate() { return yt() ? yt().getPlaybackRate() : 1; },
        set playbackRate(v) { if (yt()) yt().setPlaybackRate(v); },
        get masterVolume() { return yt() ? yt().getVolume() / 100 : 1; },
        set masterVolume(v) { if (yt()) yt().setVolume(v * 100); },
        seekTo(ms) {
          const p = yt();
          if (!p) return;
          // YouTube starts playing when seeking a video that hasn't started; hold the seek until play is pressed.
          const st = p.getPlayerState();
          if (st === -1 || st === 5) { self.pendingSeek = ms; return; }
          p.seekTo(ms / 1000, true);
        },
        play() { if (yt()) yt().playVideo(); },
        pause() { if (yt()) yt().pauseVideo(); },
      };
    }

    setSource(video) {
      if (video === this.useVideo) return;
      if (video && !this.yt) { this.hooks.toast && this.hooks.toast('The video is still loading.'); return; }
      if (this.yt) this.yt.pauseVideo();
      if (this.deck) this.deck.pause();
      this.useVideo = video;
      this.studioLive = !video && !!(this.studioWanted && this.studioMix && !this.countIn);
      this.press('videosound', video);
      this.root.classList.toggle('source-video', video);
      if (video) this.setSpeed(this.nextVideoRate(this.speed, 0));
      this.create();
      if (video && !(this.item.youtube.sync || []).length && this.hooks.toast) this.hooks.toast('Sync the video so the tab follows it: open “Sync with tab” under the video.');
    }

    renderSyncBox() {
      const box = this.el.syncBox;
      if (!box) return;
      const v = this.item.youtube;
      if (!v || !v.id) { box.innerHTML = ''; return; }
      if (this.syncing) {
        const n = this.syncing.points.length;
        box.innerHTML = `
          <p class="sync-step">${n === 0 ? 'Play the video. Tap the button (or press B) right when bar 1 starts.' : `Tap again on the first beat of bar ${n + 1}. More taps make it follow tempo changes. Done when you’re happy.`}</p>
          <button class="btn btn-accent sync-tap" data-act="sync-tap">${n === 0 ? 'Bar 1 starts now' : `Bar ${n + 1}`}</button>
          <div class="row-btns"><button class="btn" data-act="sync-done" ${n ? '' : 'disabled'}>Done</button><button class="btn btn-quiet" data-act="sync-cancel">Cancel</button></div>`;
        return;
      }
      const has = (v.sync || []).length;
      box.innerHTML = `
        <div class="sync-head"><span class="t-label">Video sync</span><span class="sync-state">${has ? `${has} ${has === 1 ? 'point' : 'points'} set` : 'Not synced'}</span></div>
        <div class="row-btns">
          <button class="btn" data-act="sync-start">${has ? 'Sync again' : 'Sync with tab'}</button>
          ${has ? '<button class="btn btn-quiet" data-act="sync-nudge" data-ms="-100" title="Tab 0.1 s earlier">−0.1 s</button><button class="btn btn-quiet" data-act="sync-nudge" data-ms="100" title="Tab 0.1 s later">+0.1 s</button>' : ''}
        </div>`;
    }

    startSync() {
      this.syncing = { points: [] };
      if (this.useVideo) this.setSource(false);
      this.api.stop();
      this.yt.seekTo(0, true);
      this.yt.pauseVideo();
      this.renderSyncBox();
      this.el.syncBox.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
    }

    tapSync() {
      if (!this.syncing || !this.yt) return;
      if (this.ytState !== 1) { this.hooks.toast && this.hooks.toast('Start the video first.'); return; }
      const bars = this.score ? this.score.masterBars.length : 0;
      const n = this.syncing.points.length;
      if (n >= bars) return;
      this.syncing.points.push({ barIndex: n, barPosition: 0, barOccurence: 0, millisecondOffset: Math.round(this.yt.getCurrentTime() * 1000) });
      const btn = this.el.syncBox.querySelector('.sync-tap');
      if (btn && !reduceMotion()) btn.animate([{ transform: 'scale(0.96)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'ease-out' });
      this.renderSyncBox();
    }

    finishSync(save) {
      const pts = this.syncing ? this.syncing.points : [];
      this.syncing = null;
      if (this.yt) this.yt.pauseVideo();
      if (save && pts.length) {
        this.item.youtube.sync = pts;
        this.hooks.onChange && this.hooks.onChange(this.item);
        this.renderSyncBox();
        this.setSource(true);
      } else this.renderSyncBox();
    }

    nudgeSync(ms) {
      const pts = (this.item.youtube && this.item.youtube.sync) || [];
      if (!pts.length) return;
      for (const p of pts) p.millisecondOffset = Math.max(0, p.millisecondOffset + ms);
      this.hooks.onChange && this.hooks.onChange(this.item);
      if (this.useVideo && this.score) { this.score.applyFlatSyncPoints(pts); this.api.updateSyncPoints(); }
      this.hooks.toast && this.hooks.toast(ms < 0 ? 'Tab moved 0.1 s earlier' : 'Tab moved 0.1 s later');
    }

    destroy() {
      this.gone = true;
      this.dropG3d();
      if (this.barRO) this.barRO.disconnect();
      this.flushPractice();
      clearInterval(this.practiceTimer);
      clearInterval(this.ytTimer);
      clearInterval(this.studioTimer);
      clearTimeout(this.studioWait);
      this.studioJob = null;
      if (this.deck) this.deck.close();
      this.dropRenderer();
      document.removeEventListener('keydown', this.keys);
      try { if (this.api) this.api.destroy(); } catch (e) { /* ignore */ }
      try { if (this.yt) this.yt.destroy(); } catch (e) { /* ignore */ }
    }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  window.RBPlayer = { Player, ytId };
})();
