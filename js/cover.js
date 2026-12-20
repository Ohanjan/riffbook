// Covers: the sleeve image or colour of a tab, the record that spins while it plays,
// and the page colours taken from the cover.
(function () {
  const HEX = /^#[0-9a-f]{6}$/i;
  const DATA_IMG = /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SWATCHES = [
    ['#ff4f00', 'Orange'], ['#e4002b', 'Red'], ['#7a1212', 'Oxblood'], ['#f4c300', 'Yellow'], ['#1f5c3a', 'Green'],
    ['#002fa7', 'Blue'], ['#5b3f8c', 'Violet'], ['#141414', 'Black'], ['#8a8a90', 'Grey'], ['#efeadf', 'Bone'],
  ];

  // ---------- colour maths ----------
  const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hslToHex(h, s, l) {
    s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
  }
  function lum(hex) {
    const c = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // Move a colour's lightness away from the background until it reaches the contrast asked for.
  function fit(h, s, l, bg, ratio) {
    const up = lum(bg) < 0.18;
    let hex = hslToHex(h, s, l);
    for (let i = 0; i < 60 && contrast(hex, bg) < ratio; i++) {
      l = up ? l + 0.015 : l - 0.015;
      if (l <= 0 || l >= 1) { l = up ? 1 : 0; hex = hslToHex(h, s, l); break; }
      hex = hslToHex(h, s, l);
    }
    return hex;
  }
  const best = (bg) => (contrast('#ffffff', bg) >= contrast('#0b0b0b', bg) ? '#ffffff' : '#0b0b0b');

  // ---------- palette of an image ----------
  function extract(data) {
    const buckets = new Map();
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const v = buckets.get(key) || [0, 0, 0, 0];
      v[0] += r; v[1] += g; v[2] += b; v[3]++;
      buckets.set(key, v);
      total++;
    }
    let dom = null, acc = null, accScore = 0;
    for (const [, v] of buckets) {
      const rgb = [v[0] / v[3], v[1] / v[3], v[2] / v[3]];
      if (!dom || v[3] > dom[3]) dom = [...rgb, v[3]];
      const share = v[3] / total;
      if (share < 0.004) continue;
      const [, s, l] = rgbToHsl(...rgb);
      if (s < 0.28 || l < 0.14 || l > 0.9) continue;
      const score = Math.pow(s, 1.5) * (1 - Math.abs(l - 0.52) * 1.5) * Math.sqrt(share);
      if (score > accScore) { accScore = score; acc = rgb; }
    }
    return { base: dom ? rgbToHex(dom[0], dom[1], dom[2]) : '#111111', accent: acc ? rgbToHex(...acc) : null };
  }

  function validPalette(p) {
    if (!p || typeof p !== 'object' || !HEX.test(p.base || '')) return null;
    return { base: p.base.toLowerCase(), accent: HEX.test(p.accent || '') ? p.accent.toLowerCase() : null };
  }
  const validImage = (s) => (typeof s === 'string' && s.length < 400000 && DATA_IMG.test(s) ? s : null);

  // ---------- genres ----------
  // Each genre has a mood (type width and weight, texture, record speed) and colours used when a tab has no cover.
  const GENRES = {
    blackmetal: { label: 'Black metal / DSBM', mood: 'abyss', palette: { base: '#0e0e0e', accent: '#d9d3c7' } },
    doom: { label: 'Doom / Sludge', mood: 'abyss', palette: { base: '#1d1813', accent: '#c07a2c' } },
    metal: { label: 'Metal', mood: 'heavy', palette: { base: '#151515', accent: '#d01c2a' } },
    punk: { label: 'Punk / Hardcore', mood: 'raw', palette: { base: '#f1eee6', accent: '#f0216a' }, rpm: 1.35 },
    rock: { label: 'Rock', mood: 'drive', palette: { base: '#1a1e27', accent: '#ff5a1f' } },
    indie: { label: 'Indie / Alternative', mood: 'plain', palette: { base: '#e4ebe2', accent: '#2c7048' } },
    blues: { label: 'Blues', mood: 'smoke', palette: { base: '#0f1c38', accent: '#e3a63d' } },
    jazz: { label: 'Jazz', mood: 'smoke', palette: { base: '#2a1b12', accent: '#d9a24a' } },
    folk: { label: 'Folk / Acoustic', mood: 'paper', palette: { base: '#ebe1cb', accent: '#8a5728' } },
    classical: { label: 'Classical', mood: 'concert', palette: { base: '#f2eee6', accent: '#7c1c2b' } },
    pop: { label: 'Pop', mood: 'bright', palette: { base: '#fce6ee', accent: '#de1474' } },
    other: { label: 'Other', mood: '', palette: null },
  };
  const genre = (k) => (Object.prototype.hasOwnProperty.call(GENRES, k) ? GENRES[k] : null);

  // ---------- colour mode ----------
  // System, light or dark. Dark always wins: light covers then get the dark version of their colours.
  const MODES = ['system', 'light', 'dark'];
  const sysDark = matchMedia('(prefers-color-scheme: dark)');
  const getMode = () => { try { const m = localStorage.getItem('rb.mode'); return MODES.includes(m) ? m : 'system'; } catch (e) { return 'system'; } };
  const isDark = () => getMode() === 'dark' || (getMode() === 'system' && sysDark.matches);
  function setMode(m) {
    try { localStorage.setItem('rb.mode', m); } catch (e) { /* private mode */ }
    document.documentElement.dataset.mode = isDark() ? 'dark' : 'light';
    apply(last.palette, last.genre);
    window.dispatchEvent(new CustomEvent('rb-mode'));
  }
  sysDark.addEventListener('change', () => { if (getMode() === 'system') setMode('system'); });

  // ---------- theme ----------
  function theme(p, forceDark) {
    const [H, S] = rgbToHsl(...hexToRgb(p.base));
    const dark = forceDark || lum(p.base) < 0.2;
    const t = {};
    if (dark) {
      t.paper = hslToHex(H, Math.min(S, 0.42), 0.1);
      t.panel = hslToHex(H, Math.min(S, 0.36), 0.14);
      t.rule = hslToHex(H, Math.min(S, 0.26), 0.26);
      t.ink = hslToHex(H, Math.min(S, 0.2), 0.94);
      t['ink-2'] = hslToHex(H, Math.min(S, 0.14), 0.74);
      t['ink-3'] = hslToHex(H, Math.min(S, 0.12), 0.58);
    } else {
      t.paper = hslToHex(H, Math.min(S, 0.55), 0.94);
      t.panel = hslToHex(H, Math.min(S, 0.45), 0.9);
      t.rule = hslToHex(H, Math.min(S, 0.3), 0.8);
      t.ink = hslToHex(H, Math.min(S, 0.35), 0.09);
      t['ink-2'] = hslToHex(H, Math.min(S, 0.25), 0.32);
      t['ink-3'] = hslToHex(H, Math.min(S, 0.2), 0.37);
    }
    // The score sheet: light in light mode (even on dark covers), dark in dark mode.
    if (forceDark) {
      t.sheet = hslToHex(H, Math.min(S, 0.3), 0.135);
      t['sheet-ink'] = hslToHex(H, Math.min(S, 0.15), 0.9);
      t['sheet-rule'] = hslToHex(H, Math.min(S, 0.12), 0.42);
    } else {
      t.sheet = dark ? hslToHex(H, Math.min(S, 0.2), 0.965) : hslToHex(H, Math.min(S, 0.35), 0.985);
      t['sheet-ink'] = hslToHex(H, Math.min(S, 0.2), 0.08);
      t['sheet-rule'] = hslToHex(H, Math.min(S, 0.12), 0.72);
    }
    // Accent: the cover's most vivid colour, or the base colour if it is vivid itself, or plain ink for grey covers.
    let a = p.accent ? rgbToHsl(...hexToRgb(p.accent)) : S >= 0.25 ? rgbToHsl(...hexToRgb(p.base)) : null;
    if (!a) a = [H, Math.min(S, 0.2), dark ? 0.86 : 0.16];
    t.accent = fit(a[0], a[1], a[2], t.paper, 3.2);
    t['accent-ink'] = fit(a[0], a[1], a[2], t.paper, 4.6);
    t['sheet-accent'] = fit(a[0], a[1], a[2], t.sheet, 3.2);
    t['on-accent'] = best(t.accent);
    t['on-ink'] = t.paper;
    t.dark = dark;
    return t;
  }

  const LIGHT = { sheet: '#ffffff', 'sheet-ink': '#111111', 'sheet-rule': '#b9b9be', 'sheet-accent': '#ff4f00', dark: false, paper: '#ffffff' };
  const DARK_BASE = { base: '#151515', accent: '#ff4f00' };
  const VARS = ['paper', 'panel', 'rule', 'ink', 'ink-2', 'ink-3', 'sheet', 'sheet-ink', 'sheet-rule', 'accent', 'accent-ink', 'sheet-accent', 'on-accent', 'on-ink'];
  let last = { palette: null, genre: null };
  let current = LIGHT;
  // Colours: the tab's own cover first, then its genre's colours, then the site's defaults.
  function apply(palette, genreKey) {
    last = { palette, genre: genreKey || null };
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="theme-color"]');
    const g = genre(genreKey);
    root.dataset.mood = g && g.mood ? g.mood : '';
    root.dataset.mode = isDark() ? 'dark' : 'light';
    let p = validPalette(palette) || (g && g.palette) || null;
    if (!p && isDark()) p = DARK_BASE;
    if (!p) {
      VARS.forEach((k) => root.style.removeProperty('--' + k));
      root.style.removeProperty('color-scheme');
      if (meta) meta.content = '#ffffff';
      current = LIGHT;
      return current;
    }
    const t = theme(p, isDark());
    VARS.forEach((k) => root.style.setProperty('--' + k, t[k]));
    root.style.colorScheme = t.dark ? 'dark' : 'light';
    if (meta) meta.content = t.paper;
    current = t;
    return t;
  }

  // ---------- making a cover from a picked image ----------
  async function fromFile(file) {
    if (!file) throw new Error('Choose an image.');
    if (file.size > 25 * 1024 * 1024) throw new Error('That image is over 25 MB.');
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { throw new Error('This image couldn’t be opened. Try a JPEG, PNG or WebP file.'); }
    const side = Math.min(bmp.width, bmp.height);
    const sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
    const draw = (px) => {
      const c = document.createElement('canvas');
      c.width = c.height = px;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, sx, sy, side, side, 0, 0, px, px);
      return c;
    };
    // Re-drawing on a canvas keeps only the pixels: camera data such as location is not stored.
    const big = draw(512);
    let cover = big.toDataURL('image/jpeg', 0.84);
    for (const q of [0.74, 0.62, 0.5]) { if (cover.length <= 280000) break; cover = big.toDataURL('image/jpeg', q); }
    const coverThumb = draw(96).toDataURL('image/jpeg', 0.76);
    const small = draw(48);
    const palette = extract(small.getContext('2d').getImageData(0, 0, 48, 48).data);
    if (bmp.close) bmp.close();
    return { cover, coverThumb, palette };
  }

  // ---------- markup ----------
  // A sleeve: the cover image, or a printed sleeve in the chosen colour with the title on it.
  function sleeve(item, { thumb = false } = {}) {
    const img = validImage(thumb ? item.coverThumb || item.cover : item.cover || item.coverThumb);
    if (img) return `<span class="sleeve"><img src="${esc(img)}" alt="" decoding="async"></span>`;
    const p = validPalette(item.palette);
    const style = p ? ` style="--s-bg:${p.base};--s-ink:${best(p.base)}"` : '';
    // Long single words get smaller type so they fit on one line instead of breaking mid-word.
    const longest = Math.max(0, ...String(item.title || '').split(/\s+/).map((w) => w.length));
    const fit = longest > 9 ? ` style="font-size:${Math.max(7, Math.floor(140 / longest))}cqw"` : '';
    return `<span class="sleeve sleeve-print${p ? '' : ' sleeve-plain'}"${style}><span class="sleeve-in"><i aria-hidden="true"></i><b${fit}>${esc(item.title)}</b><small>${esc(item.artist || '')}</small></span></span>`;
  }
  function label(item, thumb) {
    const img = validImage(thumb ? item.coverThumb || item.cover : item.cover || item.coverThumb);
    const p = validPalette(item.palette);
    if (img) return `<span class="disc-label"><img src="${esc(img)}" alt="" decoding="async"></span>`;
    return `<span class="disc-label"${p ? ` style="--s-bg:${p.base}"` : ''}></span>`;
  }
  function record(item, { thumb = false } = {}) {
    return `<span class="disc" aria-hidden="true"><span class="disc-face">${label(item, thumb)}</span><span class="disc-sheen"></span></span>`;
  }

  // ---------- the spinning record ----------
  // 33⅓ rpm at 100% speed. The record speeds up and slows down like a turntable, and stops where it is.
  class Spin {
    constructor(el) {
      this.el = el;
      this.angle = 0;
      this.omega = 0;
      this.playing = false;
      this.speed = 1;
      this.raf = 0;
      this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    set(playing, speed) {
      if (speed != null) this.speed = speed;
      this.playing = playing;
      if (this.still || this.raf) return;
      let last = performance.now();
      const step = (now) => {
        const dt = Math.min(0.5, (now - last) / 1000);
        last = now;
        const target = this.playing ? 200 * this.speed : 0;
        this.omega += (target - this.omega) * Math.min(1, dt * (this.playing ? 3.2 : 2.2));
        this.angle = (this.angle + this.omega * dt) % 360;
        this.el.style.transform = `rotate(${this.angle.toFixed(2)}deg)`;
        if (!this.playing && this.omega < 0.6) { this.omega = 0; this.raf = 0; return; }
        this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
    destroy() { cancelAnimationFrame(this.raf); this.raf = 0; }
  }

  window.Cover = {
    SWATCHES, GENRES, genre, fromFile, extract, apply, theme, contrast, validPalette, validImage, sleeve, record, Spin,
    getMode, setMode, isDark, current: () => current, rpm: (k) => (genre(k) && genre(k).rpm) || 1,
  };
})();
