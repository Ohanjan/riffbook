// Guitar tone: the synth plays a plain guitar, and this chain shapes it in the browser,
// like a guitar going into a pedal, an amp and a speaker cabinet, recorded in a room.
// Everything the page plays (the score player and the editor's note sounds) passes through it.
(() => {
  'use strict';

  // Each amp has its own voice, not just more or less gain:
  //   tight  low cut before the drive, so low notes stay clear instead of flubby
  //   push   a mid boost before the drive (like a pedal in front of the amp)
  //   lo/hi  pre-gain range in dB, set by the Gain knob
  //   two    a second drive stage (more compression, more sustain)
  //   midF/mid  the amp's own mid curve after the drive (Metal scoops it)
  //   cab    where the speaker cabinet starts to roll off
  //   width  how far it spreads left and right, like two takes of the same part
  //   echo   a quiet delay behind the notes
  const AMPS = {
    clean: { name: 'Clean', lo: 0, hi: 12, tight: 60, pushF: 800, push: 0, midF: 700, mid: 0, low: 1, pres: 1.5, cab: 6800, res: 1.5, width: 0.35, echo: 0, comp: true },
    crunch: { name: 'Crunch', about: 'Light break-up, like a small amp turned up', lo: 10, hi: 30, tight: 90, pushF: 900, push: 3, midF: 850, mid: 2.5, low: 1, pres: 2, cab: 5600, res: 2, width: 0.5, echo: 0 },
    lead: { name: 'Lead', about: 'Smooth, singing gain for solos', lo: 18, hi: 38, tight: 140, pushF: 720, push: 7, midF: 650, mid: 1.5, low: 0, pres: 1.5, cab: 4700, res: 2, width: 0.6, echo: 0.2, two: 6 },
    metal: { name: 'Metal', about: 'Tight, heavy high gain for riffs', lo: 12, hi: 42, tight: 190, pushF: 1000, push: 4, midF: 520, mid: -6, low: 6.5, pres: 2.5, cab: 4500, res: 3.5, width: 1, echo: 0, two: 10, asym: true },
  };
  const DEFAULT = { inst: 'electric', drive: 'clean', gain: 5, bass: 5, mid: 5, treble: 5, reverb: 2, nylon: false };

  // The synth plays loud (peaks near full scale); bring it down before the drive.
  const TRIM = 0.25;
  // The drive curve takes input up to ±1 and squeezes it like tanh(R·x).
  const R = 24;
  // Output level in dB by sound: [at gain 0, change by gain 10], applied along √gain, which follows how loudness
  // actually grows with drive. Measured so switching sounds or turning Gain doesn't jump in volume.
  const LEVEL = { clean: [9.7, -10.9], crunch: [-1.2, -10.6], lead: [-8.4, -4.2], metal: [-0.6, -10.5], acoustic: [9.9, 0] };

  let tone = null; // null: sound passes straight through
  const chains = new Map();
  const curves = {};
  const rawConnect = AudioNode.prototype.connect;
  const link = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) rawConnect.call(nodes[i], nodes[i + 1]); };
  const dB = (v) => Math.pow(10, v / 20);

  function curve(asym) {
    const key = asym ? 'a' : 's';
    if (curves[key]) return curves[key];
    const n = 8192, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * R;
      // The metal curve clips its lower half harder, which adds the even harmonics of a pushed valve.
      c[i] = asym ? (x >= 0 ? Math.tanh(x) : Math.tanh(x * 1.3) * 0.9) : Math.tanh(x);
    }
    return (curves[key] = c);
  }

  // Last in line: leaves normal levels alone and rounds off anything that would go past full scale.
  // Takes input up to ±2 (scaled by half before it).
  let safe = null;
  function safety() {
    if (safe) return safe;
    const n = 4096;
    safe = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x);
      safe[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19));
    }
    return safe;
  }

  // A room: decaying noise, slightly different on each side, darker as it fades.
  function room(ctx) {
    const len = Math.floor(ctx.sampleRate * 1.8);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const a = 0.25 + 0.7 * t; // smoothing grows with time: the tail loses its top end
        lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
        d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1) * 2.2;
      }
    }
    return buf;
  }

  // studio: for rendering a layer ahead of time. The mix adds the room, so the chain leaves its own out.
  function build(ctx, dest, studio) {
    const f = (type, freq, q, gain) => {
      const n = ctx.createBiquadFilter();
      n.type = type; n.frequency.value = freq;
      if (q != null) n.Q.value = q;
      if (gain != null) n.gain.value = gain;
      return n;
    };
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const c = {
      ctx,
      src: g(1),
      bypass: g(0),
      input: g(TRIM),
      comp: ctx.createDynamicsCompressor(),
      tight: f('highpass', 20, 0.7),
      push: f('peaking', 800, 0.8, 0),
      preLp: f('lowpass', 7000, 0.6),
      pre: g(1),
      drive: ctx.createWaveShaper(),
      inter: f('highpass', 20, 0.6),
      pre2: g(1),
      drive2: ctx.createWaveShaper(),
      dc: f('highpass', 28, 0.7),
      bass: f('lowshelf', 120, null, 0),
      low: f('peaking', 95, 1.1, 0),
      mid: f('peaking', 700, 0.8, 0),
      ampMid: f('peaking', 700, 0.9, 0),
      treble: f('highshelf', 2800, null, 0),
      pres: f('peaking', 3000, 1.2, 0),
      res: f('peaking', 110, 2.2, 0),
      cab: [f('lowpass', 20000, 0.8), f('lowpass', 20000, 0.6), f('lowpass', 20000, 0.55), f('lowpass', 20000, 0.5)],
      cabHp: f('highpass', 20, 0.7),
      level: g(1),
      mix: g(1),
      echo: ctx.createDelay(1),
      echoFb: g(0.32),
      echoLp: f('lowpass', 2600, 0.7),
      echoWet: g(0),
      left: g(1),
      rightDry: g(1),
      dbl: ctx.createDelay(0.05),
      dblLfo: ctx.createOscillator(),
      dblDepth: g(0.00025),
      rightWet: g(0),
      merge: ctx.createChannelMerger(2),
      dry: g(1),
      verb: ctx.createConvolver(),
      wet: g(0),
      limitIn: g(0.5),
      limit: ctx.createWaveShaper(),
    };
    c.drive.oversample = '4x';
    c.drive2.oversample = '4x';
    c.echo.delayTime.value = 0.36;
    c.dbl.delayTime.value = 0.014;
    c.dblLfo.frequency.value = 0.37;
    if (!studio) c.verb.buffer = room(ctx);
    c.limit.curve = safety();
    c.limit.oversample = studio ? 'none' : '4x';

    link(c.input, c.comp, c.tight, c.push, c.preLp, c.pre, c.drive, c.inter, c.pre2, c.drive2, c.dc,
      c.bass, c.low, c.mid, c.ampMid, c.treble, c.pres, c.res, ...c.cab, c.cabHp, c.level, c.mix);
    // Echo: a soft repeat that loses its top end each time round.
    link(c.level, c.echo, c.echoLp, c.echoFb, c.echo);
    link(c.echoLp, c.echoWet, c.mix);
    // Width: the right side also hears a copy a few milliseconds late that drifts slightly, like a second take.
    rawConnect.call(c.mix, c.left); rawConnect.call(c.left, c.merge, 0, 0);
    rawConnect.call(c.mix, c.rightDry); rawConnect.call(c.rightDry, c.merge, 0, 1);
    link(c.mix, c.dbl, c.rightWet); rawConnect.call(c.rightWet, c.merge, 0, 1);
    link(c.dblLfo, c.dblDepth); rawConnect.call(c.dblDepth, c.dbl.delayTime);
    c.dblLfo.start();
    link(c.merge, c.dry, c.limitIn);
    if (!studio) link(c.merge, c.verb, c.wet, c.limitIn);
    // With no tone the sound skips the amp entirely and keeps its own stereo.
    link(c.src, c.input);
    link(c.src, c.bypass, c.limitIn);
    rawConnect.call(c.limitIn, c.limit);
    rawConnect.call(c.limit, dest || ctx.destination);
    c.meter = ctx.createAnalyser();
    c.meter.fftSize = 2048;
    rawConnect.call(c.limit, c.meter);
    return c;
  }

  function apply(c, t) {
    const now = c.ctx.currentTime;
    const offline = typeof OfflineAudioContext !== 'undefined' && c.ctx instanceof OfflineAudioContext;
    const set = (p, v) => { if (offline) p.value = v; else p.setTargetAtTime(v, now, 0.025); };
    const cab = (hz) => c.cab.forEach((n) => set(n.frequency, hz));
    const comp = (th, ratio) => { set(c.comp.threshold, th); set(c.comp.ratio, ratio); };
    if (!t) {
      // Untouched: tabs opened from files play as the file says.
      set(c.bypass.gain, 1); comp(0, 1);
      c.drive.curve = null; c.drive2.curve = null;
      [c.tight, c.inter, c.dc, c.cabHp].forEach((n) => set(n.frequency, 20));
      set(c.preLp.frequency, 20000); cab(20000);
      [c.push, c.bass, c.low, c.mid, c.ampMid, c.treble, c.pres, c.res].forEach((n) => set(n.gain, 0));
      [c.left, c.rightDry, c.rightWet, c.echoWet, c.wet].forEach((n) => set(n.gain, 0));
      return;
    }
    const knob = (v) => (Math.max(0, Math.min(10, Number(v))) - 5) / 5; // -1 … 1
    const acoustic = t.inst !== 'electric';
    const amp = acoustic ? null : AMPS[t.drive] || AMPS.clean;
    const gain = Math.max(0, Math.min(10, Number(t.gain))) / 10;
    set(c.bypass.gain, 0);
    set(c.left.gain, 1);

    if (acoustic) {
      comp(-22, 2.5);
      c.drive.curve = null; c.drive2.curve = null;
      set(c.tight.frequency, 75); set(c.push.gain, 0); set(c.preLp.frequency, 20000);
      set(c.pre.gain, 1); set(c.pre2.gain, 1); set(c.inter.frequency, 20); set(c.dc.frequency, 20);
      // A guitar body: some warmth low down, a dip where it gets boxy, air on top.
      set(c.low.frequency, 210); set(c.low.gain, 2.5);
      set(c.ampMid.frequency, 450); set(c.ampMid.gain, -2.5);
      set(c.pres.frequency, 5200); set(c.pres.gain, 2.5);
      set(c.res.gain, 0); cab(18000); set(c.cabHp.frequency, 20);
      set(c.level.gain, dB(LEVEL.acoustic[0]));
      set(c.echoWet.gain, 0);
      const width = t.width != null ? t.width : 0.2;
      set(c.rightWet.gain, width * 0.75); set(c.rightDry.gain, 1 - width * 0.75);
    } else {
      const driven = !amp.comp;
      if (driven) comp(0, 1); else comp(-24, 3);
      const preDb = amp.lo + (amp.hi - amp.lo) * gain;
      // A second stage takes some of the gain; together they compress more smoothly than one.
      const stage2 = amp.two ? amp.two * (0.5 + gain) : 0;
      set(c.tight.frequency, amp.tight);
      set(c.push.frequency, amp.pushF); set(c.push.gain, amp.push);
      set(c.preLp.frequency, driven ? 5800 : 12000);
      c.drive.curve = curve(!!amp.asym);
      set(c.pre.gain, dB(preDb - stage2) / R);
      if (amp.two) {
        c.drive2.curve = curve(false);
        set(c.inter.frequency, amp.tight * 0.8);
        set(c.pre2.gain, dB(stage2) / R);
      } else {
        c.drive2.curve = null;
        set(c.inter.frequency, 20);
        set(c.pre2.gain, 1);
      }
      set(c.dc.frequency, 28);
      set(c.low.frequency, 95); set(c.low.gain, amp.low);
      set(c.ampMid.frequency, amp.midF); set(c.ampMid.gain, amp.mid);
      set(c.pres.frequency, 3000); set(c.pres.gain, amp.pres);
      set(c.res.gain, amp.res);
      cab(amp.cab); set(c.cabHp.frequency, driven ? 70 : 55);
      const lv = LEVEL[t.drive] || LEVEL.clean;
      set(c.level.gain, dB(lv[0] + lv[1] * Math.sqrt(gain)));
      // Studio sound sets its own width and echo per layer (a doubled part is spread by two takes instead).
      const width = t.width != null ? t.width : amp.width;
      set(c.echoWet.gain, t.echo != null ? t.echo : amp.echo);
      set(c.rightWet.gain, width * 0.7); set(c.rightDry.gain, 1 - width * 0.7);
    }
    // The tone knobs: ±9 dB on bass and treble, ±7 on middle.
    set(c.bass.gain, knob(t.bass) * 9);
    set(c.mid.gain, knob(t.mid) * 7);
    set(c.treble.gain, knob(t.treble) * 9);
    const w = Math.max(0, Math.min(10, Number(t.reverb))) / 10;
    set(c.wet.gain, w * 0.5); set(c.dry.gain, 1 - w * 0.2);
  }

  // Anything connected straight to the speakers is sent through the chain instead.
  AudioNode.prototype.connect = function connect(dest, ...rest) {
    if (dest instanceof AudioDestinationNode && !(typeof OfflineAudioContext !== 'undefined' && dest.context instanceof OfflineAudioContext)) {
      let c = chains.get(this.context);
      if (!c) {
        try { c = build(this.context); chains.set(this.context, c); apply(c, tone); } catch (e) { c = null; }
      }
      if (c) return rawConnect.call(this, c.src, ...rest);
    }
    return rawConnect.call(this, dest, ...rest);
  };

  // ---- How notes are played ----
  // A guitar isn't a keyboard: a string keeps sounding until it's played again or muted, and the
  // strings of a chord are hit one after another by the pick. alphaTab plays every note for exactly
  // its written length and starts every chord note on the same sample, which sounds stiff and choppy.
  // These two hooks change only what is heard; the tab, its markings and saved files stay as written.
  const feel = { ring: true, strum: true };
  const GUITAR = (p) => p >= 24 && p <= 31;
  const DRIVEN = (p) => p === 29 || p === 30;
  function ringsOn(note) {
    const prog = note.beat.voice.bar.staff.track.playbackInfo.program;
    if (!GUITAR(prog) || DRIVEN(prog) || prog === 28) return false;
    // Through a driven amp, notes left ringing into each other turn to mud, as on a real amp.
    if (tone && tone.inst === 'electric' && tone.drive !== 'clean') return false;
    return true;
  }
  const Gen = window.alphaTab && alphaTab.midi && alphaTab.midi.MidiFileGenerator;
  const proto = Gen && Gen.prototype;
  if (proto && typeof proto.NS === 'function' && typeof proto.SS === 'function') {
    const length = proto.NS, strum = proto.SS;
    // Note length: let it ring until the same string is played again, a rest, or a bar has passed.
    proto.NS = function ringLength(note, ticks, tempo) {
      if (!feel.ring || note.isLetRing || note.isPalmMute || note.isDead || note.isStaccato || !note.isStringed || !ringsOn(note)) return length.call(this, note, ticks, tempo);
      note.isLetRing = true;
      try { return length.call(this, note, ticks, tempo); } finally { note.isLetRing = false; }
    };
    // Chords: a quick pick stroke across the strings, down on the beat and up between beats.
    proto.SS = function strumOffsets(beat) {
      if (!feel.strum || beat.brushType || beat.notes.length < 2) return strum.call(this, beat);
      const prog = beat.voice.bar.staff.track.playbackInfo.program;
      if (!GUITAR(prog)) return strum.call(this, beat);
      const sounding = beat.notes.filter((n) => !n.isTieDestination).length;
      if (sounding < 2) return strum.call(this, beat);
      const quarter = 960, pos = beat.playbackStart % quarter;
      const up = beat.pickStroke === 1 || (beat.pickStroke !== 2 && pos !== 0 && pos % (quarter / 2) === 0 && beat.playbackDuration <= quarter / 2);
      beat.brushType = up ? 1 : 2;
      // About 4 ms between strings at 120 BPM: tight enough to read as one chord.
      beat.brushDuration = (sounding - 1) * 8;
      try { return strum.call(this, beat); } finally { beat.brushType = 0; beat.brushDuration = 0; }
    };
  }
  // Picking dynamics: notes off the beat are played a little lighter, the way a hand does it.
  if (Gen && typeof Gen.PS === 'function') {
    const force = Gen.PS;
    Gen.PS = function pickForce(note) {
      const v = force.call(this, note);
      if (!feel.strum || !GUITAR(note.beat.voice.bar.staff.track.playbackInfo.program)) return v;
      const pos = note.beat.playbackStart % 960;
      const lighter = pos === 0 ? 0 : pos % 480 === 0 ? 6 : 10;
      return Math.max(1, v - lighter);
    };
  }

  const MARK = /^\/\/ riffbook (\{.*\})\s*$/m;
  window.RBTone = {
    AMPS,
    DEFAULT,
    LEVEL,
    set(t) { tone = t ? { ...DEFAULT, ...t } : null; chains.forEach((c) => apply(c, tone)); },
    get: () => tone,
    feel,
    routed: () => chains.size,
    // Browsers keep sound paused until the page is used; call from a key or click handler.
    wake() { chains.forEach((c) => { if (c.ctx.state === 'suspended') c.ctx.resume().catch(() => {}); }); },
    // How loud the speakers are right now, 0 to 1.
    peak() {
      let p = 0;
      const d = new Float32Array(2048);
      chains.forEach((c) => { c.meter.getFloatTimeDomainData(d); for (const v of d) p = Math.max(p, Math.abs(v)); });
      return p;
    },
    // Runs a recording through a tone without playing it (used to check levels).
    async render(samples, sampleRate, t) { // samples: one channel, or [left, right]
      const chans = Array.isArray(samples) ? samples : [samples];
      const ctx = new OfflineAudioContext(2, chans[0].length, sampleRate);
      const src = ctx.createBufferSource();
      const buf = ctx.createBuffer(chans.length, chans[0].length, sampleRate);
      chans.forEach((ch, k) => buf.copyToChannel(ch, k));
      src.buffer = buf;
      const c = build(ctx, ctx.destination);
      apply(c, t ? { ...DEFAULT, ...t } : null);
      rawConnect.call(src, c.src);
      src.start();
      return ctx.startRendering();
    },
    // Runs a rendered part through a tone and gives it back at another sample rate (Studio sound).
    async process(buffer, t, outRate, channels) {
      const len = Math.ceil((buffer.length * outRate) / buffer.sampleRate);
      const ctx = new OfflineAudioContext(channels || 2, len, outRate);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const c = build(ctx, ctx.destination, true);
      apply(c, t ? { ...DEFAULT, ...t } : null);
      rawConnect.call(src, c.src);
      src.start();
      return ctx.startRendering();
    },
    // Straight to the speakers, past the amp: for sound that has been through it already.
    direct: (node, dest) => rawConnect.call(node, dest),
    room,
    // The tone travels with the tab as a comment on its first line; other programs ignore it.
    fromTex(tex) {
      const m = MARK.exec(tex || '');
      if (!m) return null;
      try { return { ...DEFAULT, ...JSON.parse(m[1]) }; } catch (e) { return null; }
    },
    comment: (t) => `// riffbook ${JSON.stringify(t)}`,
    // Driven sounds are played as a clean guitar into the amp; the saved file still says distortion.
    playTex(tex) {
      const t = this.fromTex(tex);
      if (!t || t.inst !== 'electric' || t.drive === 'clean') return tex;
      return tex.replace(/instrument (distortionguitar|overdrivenguitar)/g, 'instrument electricguitarclean');
    },
  };
})();
