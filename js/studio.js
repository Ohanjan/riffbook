// Studio sound: the song is rendered ahead of time, one layer at a time, each with its own sound,
// then mixed like a recording. The live synth is still used while this gets ready and in the editor,
// where every change has to be heard at once.
//
//   rhythm guitar  through the amp, played twice (two sets of samples) and spread hard left and right
//   lead guitar    through a smoother lead amp, in the middle, with a little echo
//   bass           its own bass amp: clean low end, a bit of grit, steady level
//   drums, others  kept as they are
// The layers stay apart until they reach the speakers, so muting one is instant. A glue compressor,
// a room and a limiter sit on the mix.
(() => {
  'use strict';

  const SF_MAIN = 'vendor/soundfont/FluidR3Mono_GM.sf3';
  const SF_ALT = 'vendor/alphatab/soundfont/sonivox.sf2';
    // Memory for the finished layers. Long songs with many layers are kept at a lower sample rate to fit.
  const BUDGET = 130e6;

  const fonts = {};
  const font = (url) => (fonts[url] = fonts[url] || fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('Sound set not found'))))
    .then((b) => new Uint8Array(b))
    .catch((e) => { delete fonts[url]; throw e; }));

  const dB = (v) => Math.pow(10, v / 20);
  const isPerc = (t) => t.staves.some((s) => s.isPercussion) || t.playbackInfo.primaryChannel === 9;
  function roleOf(t) {
    if (isPerc(t)) return 'drums';
    const p = t.playbackInfo.program;
    if (p >= 32 && p <= 39) return 'bass';
    if (p >= 24 && p <= 31) {
      if (/lead|solo/i.test(t.name || '')) return 'lead';
      return 'rhythm';
    }
    return 'other';
  }

  // ---- rendering one layer with alphaTab's synth ----
  // The tempo is scaled for practice speeds, so slow playback keeps its pitch. alphaTab builds the
  // song's MIDI before its first await, so the score is put back straight after the call.
  function exportAt(api, opt, speed) {
    const bars = api.score.masterBars;
    if (speed === 1 || !bars.length) return api.exportAudio(opt);
    const first = bars[0].tempoAutomations;
    // A song with no tempo marking plays at 120: give it one for the length of the call.
    const added = !first.length && alphaTab.model.Automation.buildTempoAutomation(false, 0, 120, 2);
    if (added) first.push(added);
    const saved = bars.map((mb) => mb.tempoAutomations.map((a) => a.value));
    bars.forEach((mb) => mb.tempoAutomations.forEach((a) => { a.value *= speed; }));
    try { return api.exportAudio(opt); } finally {
      bars.forEach((mb, i) => mb.tempoAutomations.forEach((a, k) => { a.value = saved[i][k]; }));
      if (added) first.splice(first.indexOf(added), 1);
    }
  }
  // One layer as the synth plays it, at the given sample rate; mono when only one channel is wanted.
  async function renderRaw(api, { only, sf, speed, metronome, rate, mono, lengthHint, alive }) {
    const opt = new alphaTab.synth.AudioExportOptions();
    opt.soundFonts = [sf];
    opt.sampleRate = rate;
    opt.masterVolume = 1;
    opt.metronomeVolume = metronome ? 1 : 0;
    api.score.tracks.forEach((t, i) => opt.trackVolume.set(i, i === only ? 1 : 0));
    const ex = await exportAt(api, opt, speed);
    const chans = mono ? 1 : 2;
    const make = (len) => new AudioBuffer({ numberOfChannels: chans, length: len, sampleRate: rate });
    let buf = make(Math.max(rate, Math.ceil(lengthHint * 1.05) + rate * 2));
    let at = 0;
    try {
      for (;;) {
        if (!alive()) return null;
        const ch = await ex.render(4000);
        if (!ch) break;
        const n = ch.samples.length >> 1, x = ch.samples;
        if (at + n > buf.length) {
          const bigger = make(Math.ceil((at + n) * 1.25));
          for (let c = 0; c < chans; c++) bigger.copyToChannel(buf.getChannelData(c).subarray(0, at), c);
          buf = bigger;
        }
        if (mono) {
          const m = new Float32Array(n);
          for (let i = 0; i < n; i++) m[i] = 0.5 * (x[2 * i] + x[2 * i + 1]);
          buf.copyToChannel(m, 0, at);
        } else {
          const l = new Float32Array(n), r = new Float32Array(n);
          for (let i = 0; i < n; i++) { l[i] = x[2 * i]; r[i] = x[2 * i + 1]; }
          buf.copyToChannel(l, 0, at); buf.copyToChannel(r, 1, at);
        }
        at += n;
      }
    } finally { try { ex.destroy(); } catch (e) { /* gone already */ } }
    if (at === buf.length) return buf;
    const out = make(Math.max(1, at));
    for (let c = 0; c < chans; c++) out.copyToChannel(buf.getChannelData(c).subarray(0, at), c);
    return out;
  }

  // ---- shaping one layer ----
  // A bass amp: deep and even, with a little grit when the guitars are driven.
  async function bassAmp(buffer, outRate, grit) {
    const len = Math.ceil((buffer.length * outRate) / buffer.sampleRate);
    const ctx = new OfflineAudioContext(1, len, outRate);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const f = (type, hz, q, gain) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = hz; if (q != null) n.Q.value = q; if (gain != null) n.gain.value = gain; return n; };
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const hp = f('highpass', 33, 0.7);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.ratio.value = 4; comp.attack.value = 0.008; comp.release.value = 0.14; comp.knee.value = 8;
    const low = f('lowshelf', 90, null, 3);
    const box = f('peaking', 420, 1, -3.5);
    const click = f('peaking', 2200, 1.1, 2.5);
    const top = f('lowpass', 5200, 0.7);
    const clean = g(1);
    const drive = ctx.createWaveShaper();
    const c = new Float32Array(2048);
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * 4) / Math.tanh(4); }
    drive.curve = c; drive.oversample = '2x';
    const driveIn = f('highpass', 180, 0.7), driveOut = f('lowpass', 2400, 0.7), driveMix = g(grit ? 0.32 : 0.1);
    src.connect(hp); hp.connect(comp); comp.connect(low); low.connect(box);
    box.connect(clean); clean.connect(click);
    box.connect(driveIn); driveIn.connect(drive); drive.connect(driveOut); driveOut.connect(driveMix); driveMix.connect(click);
    click.connect(top); top.connect(ctx.destination);
    src.start();
    return ctx.startRendering();
  }
  // Drums and other instruments: only a gentle compressor, at the layer sample rate.
  async function plain(buffer, outRate, squeeze) {
    const len = Math.ceil((buffer.length * outRate) / buffer.sampleRate);
    const ctx = new OfflineAudioContext(2, len, outRate);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = squeeze ? -18 : -30; comp.ratio.value = squeeze ? 3 : 1.5; comp.attack.value = 0.01; comp.release.value = 0.15;
    src.connect(comp); comp.connect(ctx.destination);
    src.start();
    return ctx.startRendering();
  }
  // Two takes of the same riff, one on each side. The second comes a few milliseconds late.
  function pairUp(a, b, rate) {
    const len = Math.max(a.length, b.length);
    const out = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: rate });
    const late = Math.round(rate * 0.011);
    const L = new Float32Array(len), R = new Float32Array(len);
    const a0 = a.getChannelData(0), b0 = b.getChannelData(0);
    for (let i = 0; i < a0.length; i++) L[i] = a0[i];
    for (let i = 0; i + late < len && i < b0.length; i++) R[i + late] = b0[i];
    out.copyToChannel(L, 0); out.copyToChannel(R, 1);
    return out;
  }
  // How loud a layer is where it plays (silent stretches don't count), in dB.
  function loudness(buf) {
    const block = 4096;
    let sum = 0, n = 0;
    const chans = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c));
    for (let i = 0; i < buf.length; i += block) {
      let s = 0;
      const end = Math.min(buf.length, i + block);
      for (const d of chans) for (let k = i; k < end; k++) s += d[k] * d[k];
      const ms = s / ((end - i) * chans.length);
      if (ms > 1e-6) { sum += ms; n++; }
    }
    return n ? 10 * Math.log10(sum / n) : -100;
  }
  // Each part's level in the mix, in dB of loudness where it plays.
  const TARGET = { rhythm: -21, lead: -20.5, bass: -21.5, drums: -21, other: -22 };

  // About how long the song is at full speed (repeats counted), for sizing buffers ahead.
  function songSeconds(score) {
    let tempo = score.tempo || 120, sec = 0;
    const bars = score.masterBars;
    for (let i = 0; i < bars.length; i++) {
      const mb = bars[i];
      if (mb.tempoAutomations && mb.tempoAutomations.length) tempo = mb.tempoAutomations[0].value || tempo;
      const len = (mb.calculateDuration() / 960) * (60 / tempo);
      sec += len * (mb.isRepeatEnd ? Math.max(1, mb.repeatCount || 2) : 1);
    }
    return sec + 2;
  }

  // ---- the whole song ----
  // Renders every layer. Returns null if cancelled.
  async function render(api, o) {
    const alive = o.alive || (() => true);
    const tracks = api.score.tracks;
    const tone = o.tone || null;
    const driven = !!(tone && tone.inst === 'electric' && tone.drive !== 'clean');
    const roles = tracks.map((t) => roleOf(t));
    // Rhythm parts through a driven amp are doubled (up to two of them).
    let doubles = 0;
    const plan = roles.map((r) => {
      const dbl = r === 'rhythm' && driven && doubles < 2;
      if (dbl) doubles++;
      return { role: r, dbl };
    });
    const durationSec = Math.max(1, songSeconds(api.score) / o.speed);
    const channels = plan.reduce((n, p) => n + (p.dbl || p.role === 'drums' || p.role === 'other' || (p.role === 'rhythm' && !driven) ? 2 : 1), 0) + (o.metronome ? 1 : 0);
    const budget = window.RBStudio.budget || BUDGET;
    const fits = (ch) => [44100, 32000, 24000, 22050].find((r) => r * ch * durationSec * 4 <= budget);
    // Each layer is kept apart (instant mute) when that fits at 32 kHz or better. Otherwise the layers
    // are mixed into one as they're made, and muting one renders the song again without it.
    let rate = fits(channels);
    const premixed = !(rate >= 32000);
    if (premixed) rate = fits(2);
    // Too long to keep in memory even as one mix: this song keeps the live sound.
    if (!rate) { const e = new Error('Too big for Studio sound'); e.tooBig = true; throw e; }
    const muted = new Set(premixed ? o.muted || [] : []);
    const steps = plan.reduce((n, p) => n + (p.dbl ? 2 : 1), 0) + (o.metronome ? 1 : 0);
    let done = 0;
    const tick = () => { done++; if (o.onProgress && alive()) o.onProgress(done / steps); };
    const main = await font(SF_MAIN);
    const alt = doubles ? await font(SF_ALT).catch(() => null) : null;
    const lengthHint = durationSec * rate;
    const raw = (i, sf, mono) => renderRaw(api, { only: i, sf, speed: o.speed, rate, mono, lengthHint, alive });
    // The synth is quick; the amps take longer. Two layers go through their amps at once (each runs on
    // its own thread), and no more, to keep memory down.
    const busy = [];
    const queue = async (job) => { if (busy.length >= 2) await busy.shift(); const p = job(); busy.push(p.catch(() => {})); return p; };
    const parts = [];
    let mixBuf = null;
    // In a premixed song each finished layer is added to the mix and let go straight away.
    const addToMix = (x) => {
      const level = dB(Math.min(12, TARGET[x.role] - loudness(x.buffer)));
      const len = x.buffer.length;
      if (!mixBuf || mixBuf.length < len) {
        const bigger = new AudioBuffer({ numberOfChannels: 2, length: Math.max(len, mixBuf ? mixBuf.length : 0), sampleRate: rate });
        if (mixBuf) for (let c = 0; c < 2; c++) bigger.copyToChannel(mixBuf.getChannelData(c), c);
        mixBuf = bigger;
      }
      for (let c = 0; c < 2; c++) {
        const to = mixBuf.getChannelData(c), from = x.buffer.getChannelData(Math.min(c, x.buffer.numberOfChannels - 1));
        for (let k = 0; k < len; k++) to[k] += from[k] * level;
      }
      return null;
    };
    const keep = (p) => parts.push(premixed ? p.then(addToMix) : p);
    for (let i = 0; i < tracks.length; i++) {
      const { role, dbl } = plan[i];
      if (muted.has(i)) { tick(); if (dbl) tick(); continue; }
      const guitar = role === 'rhythm' || role === 'lead';
      const r1 = await raw(i, main, guitar || role === 'bass');
      if (!r1) return null;
      if (guitar) {
        const t = tone && { ...tone, reverb: 0 };
        if (t && role === 'lead') { if (driven) t.drive = 'lead'; t.width = 0; }
        if (t && dbl) { t.width = 0; t.echo = 0; }
        const one = dbl || role === 'lead';
        const a = queue(() => RBTone.process(r1, t, rate, one ? 1 : 2).then((b) => { tick(); return b; }));
        if (dbl && alt) {
          const r2 = await raw(i, alt, true);
          if (!r2) return null;
          // The second take: a touch brighter, less low end and a little more gain, as another guitar would be.
          const t2 = { ...t, treble: Math.min(10, Number(t.treble) + 0.8), bass: Math.max(0, Number(t.bass) - 0.5), gain: Math.min(10, Number(t.gain) + 0.4) };
          const b = queue(() => RBTone.process(r2, t2, rate, 1).then((x) => { tick(); return x; }));
          keep(Promise.all([a, b]).then(([x, y]) => ({ i, role, buffer: pairUp(x, y, rate) })));
        } else {
          if (dbl) tick();
          keep(a.then((x) => ({ i, role, buffer: x })));
        }
      } else if (role === 'bass') {
        keep(queue(() => bassAmp(r1, rate, driven)).then((x) => { tick(); return { i, role, buffer: x }; }));
      } else {
        keep(queue(() => plain(r1, rate, role === 'drums')).then((x) => { tick(); return { i, role, buffer: x }; }));
      }
    }
    const made = await Promise.all(parts);
    if (!alive()) return null;
    const stems = premixed
      ? (mixBuf ? [{ track: -2, role: 'mix', buffer: mixBuf, level: 1 }] : [])
      : made.map(({ i, role, buffer }) => ({ track: i, role, buffer, level: dB(Math.min(12, TARGET[role] - loudness(buffer))) }));
    if (o.metronome) {
      const click = await renderMetronome(api, o, rate, lengthHint, alive);
      if (!click) return null;
      stems.push(click);
      tick();
    }
    return { stems, speed: o.speed, rate, premixed, muted: [...muted], reverb: tone ? Number(tone.reverb) : 2 };
  }
  async function renderMetronome(api, o, rate, lengthHint, alive) {
    const raw = await renderRaw(api, { only: -1, sf: await font(SF_MAIN), speed: o.speed, metronome: true, rate, lengthHint, alive });
    if (!raw) return null;
    const buf = await plain(raw, rate, false);
    return { track: -1, role: 'metronome', buffer: buf, level: dB(Math.min(12, -14 - loudness(buf))) };
  }

  // ---- playing it ----
  // Plays the layers in step and tells alphaTab where it is. Positions in and out are in the song's
  // time at the current practice speed, which is what alphaTab expects from outside audio.
  class Deck {
    constructor() {
      this.ctx = null;
      this.mix = null;
      this.speed = 1; // the speed the layers were rendered at
      this.rate = 1; // the speed asked for now
      this.pos = 0; // seconds into the layers
      this.playing = false;
      this.muted = new Set();
      this.metronome = false;
      this.volume = 1;
    }
    ensure() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
      const ctx = this.ctx = new AudioContext({ latencyHint: 'playback' });
      const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
      const bus = g(1);
      const glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -16; glue.ratio.value = 2.2; glue.attack.value = 0.025; glue.release.value = 0.25; glue.knee.value = 6;
      const send = ctx.createBiquadFilter(); send.type = 'highpass'; send.frequency.value = 280;
      const verb = ctx.createConvolver(); verb.buffer = RBTone.room(ctx);
      const wet = g(0.1);
      // Level, then a limiter, then a soft ceiling for whatever the limiter lets through.
      const master = g(1);
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -4; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.1; limit.knee.value = 0;
      const ceiling = ctx.createWaveShaper();
      const n = 4096, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.22 * Math.tanh((a - 0.75) / 0.22)); }
      ceiling.curve = curve; ceiling.oversample = '2x';
      const ceilIn = g(0.5);
      bus.connect(glue); glue.connect(master);
      glue.connect(send); send.connect(verb); verb.connect(wet); wet.connect(master);
      master.connect(limit); limit.connect(ceilIn); ceilIn.connect(ceiling);
      RBTone.direct(ceiling, ctx.destination);
      this.meter = ctx.createAnalyser(); this.meter.fftSize = 2048;
      ceiling.connect(this.meter);
      this.bus = bus; this.wet = wet; this.master = master;
    }
    get duration() { return this.mix && this.mix.stems.length ? Math.max(...this.mix.stems.map((s) => s.buffer.duration)) : 0; }
    // Song time at the asked speed <-> seconds into the layers.
    toOuter(sec) { return (sec * this.speed) / this.rate; }
    toInner(sec) { return (sec * this.rate) / this.speed; }
    now() {
      if (!this.playing) return this.pos;
      return Math.max(0, Math.min(this.duration, this.pos + (this.ctx.currentTime - this.t0)));
    }
    load(mix) {
      const was = this.playing, at = this.toOuter(this.now());
      if (was) this.stopSources();
      this.ensure();
      if (this.mix) this.mix.stems.forEach((s) => s.out && s.out.disconnect());
      this.mix = mix;
      this.speed = mix.speed;
      window.RBStudio.current = this; // for checking it from the console
      this.wet.gain.value = 0.05 + (Math.max(0, Math.min(10, mix.reverb)) / 10) * 0.3;
      for (const s of mix.stems) {
        s.out = this.ctx.createGain();
        s.out.gain.value = this.gainOf(s);
        let node = s.out;
        if (s.buffer.numberOfChannels === 1) {
          const p = this.ctx.createStereoPanner();
          p.pan.value = s.role === 'bass' || s.role === 'lead' ? 0 : 0;
          s.out.connect(p); node = p;
        }
        node.connect(this.bus);
      }
      this.pos = this.toInner(at);
      if (was) this.startSources();
    }
    gainOf(s) {
      if (s.role === 'metronome') return this.metronome ? s.level : 0;
      return this.muted.has(s.track) ? 0 : s.level;
    }
    setMuted(track, on) {
      if (on) this.muted.add(track); else this.muted.delete(track);
      this.refreshGains();
    }
    setMetronome(on) { this.metronome = on; this.refreshGains(); }
    hasMetronome() { return !!(this.mix && this.mix.stems.some((s) => s.role === 'metronome')); }
    refreshGains() {
      if (!this.mix || !this.ctx) return;
      for (const s of this.mix.stems) if (s.out) s.out.gain.setTargetAtTime(this.gainOf(s), this.ctx.currentTime, 0.015);
    }
    setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
    startSources() {
      if (!this.mix) return;
      const when = this.ctx.currentTime + 0.04;
      this.sources = this.mix.stems.map((s) => {
        const src = this.ctx.createBufferSource();
        src.buffer = s.buffer;
        src.connect(s.out);
        if (this.pos < s.buffer.duration) src.start(when, this.pos);
        return src;
      });
      this.t0 = when;
      this.playing = true;
    }
    stopSources() {
      this.pos = this.now();
      (this.sources || []).forEach((src) => { try { src.stop(); } catch (e) { /* never started */ } src.disconnect(); });
      this.sources = null;
      this.playing = false;
    }
    play() { this.ensure(); if (!this.playing) this.startSources(); }
    pause() { if (this.playing) this.stopSources(); }
    seek(outerSec) {
      const was = this.playing;
      if (was) this.stopSources();
      this.pos = Math.max(0, Math.min(this.duration, this.toInner(outerSec)));
      if (was) this.startSources();
    }
    close() {
      this.pause();
      if (this.ctx) this.ctx.close().catch(() => {});
      this.ctx = null; this.mix = null;
    }
  }

  window.RBStudio = { render, Deck, roleOf };
})();
