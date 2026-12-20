// Guitar tone: the synth plays a plain guitar, and this chain shapes it in the browser:
// an acoustic or clean electric with some room, or a driven amp into a speaker cabinet.
// Everything the page plays (the score player and the editor's note sounds) passes through it.
(() => {
  'use strict';

  const AMPS = {
    clean: { name: 'Clean' },
    crunch: { name: 'Crunch', about: 'Light break-up, like a small amp turned up', min: 2, max: 28, tight: 70, push: 2, pres: 2, cab: 6400 },
    lead: { name: 'Lead', about: 'Smooth, singing gain for solos', min: 6, max: 80, tight: 95, push: 5, pres: 3, cab: 5800 },
    metal: { name: 'Metal', about: 'Tight, heavy high gain for riffs', min: 22, max: 260, tight: 170, push: 7, pres: 4, cab: 5000, asym: true },
  };
  const DEFAULT = { inst: 'electric', drive: 'clean', gain: 5, bass: 5, mid: 5, treble: 5, reverb: 2, nylon: false };

  let tone = null; // null: sound passes straight through
  const chains = new Map();
  const curves = new Map();
  const rawConnect = AudioNode.prototype.connect;
  const link = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) rawConnect.call(nodes[i], nodes[i + 1]); };

  function curve(amp, gain) {
    const key = `${amp.name}|${gain}`;
    if (curves.has(key)) return curves.get(key);
    const k = amp.min * Math.pow(amp.max / amp.min, gain / 10);
    const n = 4096, c = new Float32Array(n);
    const norm = Math.tanh(k), normNeg = Math.tanh(k * 0.7);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      // The metal amp clips its two halves differently, which gives the harder, more harmonic edge.
      c[i] = amp.asym && x < 0 ? (Math.tanh(k * 0.7 * x) / normNeg) * 0.88 : Math.tanh(k * x) / norm;
    }
    curves.set(key, c);
    return c;
  }

  // A room: two seconds of decaying noise, slightly different on each side.
  function room(ctx) {
    const len = Math.floor(ctx.sampleRate * 2.2);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 220 ? i / 220 : 1);
    }
    return buf;
  }

  function build(ctx) {
    const filter = (type, freq, q, gain) => {
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq;
      if (q != null) f.Q.value = q;
      if (gain != null) f.gain.value = gain;
      return f;
    };
    const c = {
      ctx,
      input: ctx.createGain(),
      tight: filter('highpass', 20, 0.7),
      push: filter('peaking', 900, 0.9, 0),
      shaper: ctx.createWaveShaper(),
      bass: filter('lowshelf', 110, null, 0),
      mid: filter('peaking', 700, 0.7, 0),
      treble: filter('highshelf', 3200, null, 0),
      pres: filter('peaking', 2600, 1, 0),
      cab1: filter('lowpass', 20000, 0.7),
      cab2: filter('lowpass', 20000, 0.5),
      out: ctx.createGain(),
      dry: ctx.createGain(),
      wet: ctx.createGain(),
      verb: ctx.createConvolver(),
    };
    c.shaper.oversample = '4x';
    c.verb.buffer = room(ctx);
    link(c.input, c.tight, c.push, c.shaper, c.bass, c.mid, c.treble, c.pres, c.cab1, c.cab2, c.out);
    link(c.out, c.dry, ctx.destination);
    link(c.out, c.verb, c.wet, ctx.destination);
    return c;
  }

  function apply(c) {
    const now = c.ctx.currentTime;
    const set = (p, v) => p.setTargetAtTime(v, now, 0.03);
    const t = tone;
    if (!t) {
      c.shaper.curve = null;
      set(c.tight.frequency, 20); set(c.push.gain, 0); set(c.pres.gain, 0);
      set(c.bass.gain, 0); set(c.mid.gain, 0); set(c.treble.gain, 0);
      set(c.cab1.frequency, 20000); set(c.cab2.frequency, 20000);
      set(c.out.gain, 1); set(c.dry.gain, 1); set(c.wet.gain, 0);
      return;
    }
    const amp = t.inst === 'electric' ? AMPS[t.drive] : null;
    const db = (v) => (Number(v) - 5) * 2.4;
    if (amp && amp.min) {
      c.shaper.curve = curve(amp, Number(t.gain));
      set(c.tight.frequency, amp.tight); set(c.push.gain, amp.push); set(c.pres.gain, amp.pres);
      set(c.cab1.frequency, amp.cab); set(c.cab2.frequency, amp.cab * 1.35);
      set(c.out.gain, 0.3);
    } else {
      c.shaper.curve = null;
      set(c.tight.frequency, t.inst === 'acoustic' ? 70 : 45); set(c.push.gain, 0); set(c.pres.gain, t.inst === 'acoustic' ? 1.5 : 0);
      set(c.cab1.frequency, 16000); set(c.cab2.frequency, 20000);
      set(c.out.gain, 1);
    }
    set(c.bass.gain, db(t.bass)); set(c.mid.gain, db(t.mid)); set(c.treble.gain, db(t.treble));
    const w = Math.max(0, Math.min(10, Number(t.reverb))) / 10;
    set(c.wet.gain, w * 0.55); set(c.dry.gain, 1 - w * 0.25);
  }

  // Anything connected straight to the speakers is sent through the chain instead.
  AudioNode.prototype.connect = function connect(dest, ...rest) {
    if (dest instanceof AudioDestinationNode) {
      let c = chains.get(this.context);
      if (!c) {
        try { c = build(this.context); chains.set(this.context, c); apply(c); } catch (e) { c = null; }
      }
      if (c) return rawConnect.call(this, c.input, ...rest);
    }
    return rawConnect.call(this, dest, ...rest);
  };

  const MARK = /^\/\/ riffbook (\{.*\})\s*$/m;
  window.RBTone = {
    AMPS,
    DEFAULT,
    set(t) { tone = t ? { ...DEFAULT, ...t } : null; chains.forEach(apply); },
    get: () => tone,
    routed: () => chains.size,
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
