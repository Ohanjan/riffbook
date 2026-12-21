/* Riffbook: a 3D guitar, drawn with three.js (vendor/three, MIT). Everything is modelled here in code:
   the neck with real fret spacing, a rosewood board painted on a canvas, frets, dots, nut, strings of
   different gauges, a headstock with tuners, the body with its pickups and bridge (or a sound hole on an
   acoustic). While a tab plays, the notes being played glow on their frets, the next ones wait as dark
   discs, the strings shiver, and the camera glides along the neck to follow the hand.
   three.js is only loaded when a guitar is first shown. Without WebGL, callers keep the flat neck. */
(function () {
  'use strict';

  const SRC = document.currentScript ? document.currentScript.src : '';
  const VER = (SRC.match(/[?&]v=([^&]+)/) || [])[1] || '1';
  let threeP = null;
  const loadThree = () => {
    if (!threeP) threeP = import(new URL(`vendor/three/three.module.min.js?v=${VER}`, document.baseURI).href);
    return threeP;
  };
  function supported() {
    try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; }
  }
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Sizes are in centimetres. A 648 mm scale, frets placed as on a real guitar.
  const SCALE = 64.8;
  const fretX = (f) => SCALE - SCALE / Math.pow(2, f / 12);
  const MARKS = [3, 5, 7, 9, 15, 17, 19, 21];

  // ---------- textures painted on canvases ----------
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  // A small seeded random, so the wood looks the same every time.
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function rosewood(T) {
    const [c, g] = canvas(2048, 256);
    const r = rng(7);
    g.fillStyle = '#2a1810'; g.fillRect(0, 0, 2048, 256);
    // Long grain lines that wander a little, lighter and darker.
    for (let i = 0; i < 260; i++) {
      const y = r() * 256, a = 0.04 + r() * 0.12, light = r() < 0.4;
      g.strokeStyle = light ? `rgba(120,70,40,${a})` : `rgba(8,3,1,${a * 1.6})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      let yy = y;
      g.moveTo(0, yy);
      for (let x = 0; x <= 2048; x += 64) { yy += (r() - 0.5) * 1.6; g.lineTo(x, yy); }
      g.stroke();
    }
    // Pores.
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.3})`; g.fillRect(r() * 2048, r() * 256, 1 + r() * 4, 1); }
    // Broad colour changes along the board.
    const grad = g.createLinearGradient(0, 0, 2048, 0);
    grad.addColorStop(0, 'rgba(90,45,20,0.18)'); grad.addColorStop(0.3, 'rgba(0,0,0,0.12)'); grad.addColorStop(0.6, 'rgba(110,55,25,0.14)'); grad.addColorStop(1, 'rgba(0,0,0,0.1)');
    g.fillStyle = grad; g.fillRect(0, 0, 2048, 256);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  function finish(T, kind) {
    const [c, g] = canvas(512, 512);
    if (kind === 'acoustic') {
      // Spruce: pale with fine straight grain.
      g.fillStyle = '#d9b77c'; g.fillRect(0, 0, 512, 512);
      const r = rng(3);
      for (let i = 0; i < 180; i++) {
        const y = r() * 512;
        g.strokeStyle = `rgba(140,90,40,${0.05 + r() * 0.12})`; g.lineWidth = 0.5 + r() * 1.5;
        g.beginPath(); g.moveTo(0, y); g.lineTo(512, y + (r() - 0.5) * 6); g.stroke();
      }
      const v = g.createRadialGradient(256, 256, 120, 256, 256, 380);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(90,40,10,0.55)');
      g.fillStyle = v; g.fillRect(0, 0, 512, 512);
    } else if (kind === 'bass') {
      const v = g.createRadialGradient(300, 256, 40, 300, 256, 330);
      v.addColorStop(0, '#2b3a44'); v.addColorStop(0.7, '#141b21'); v.addColorStop(1, '#07090b');
      g.fillStyle = v; g.fillRect(0, 0, 512, 512);
    } else {
      // A deep red burst, dark at the edges.
      const v = g.createRadialGradient(300, 256, 30, 300, 256, 330);
      v.addColorStop(0, '#d0621f'); v.addColorStop(0.35, '#9b1c10'); v.addColorStop(0.75, '#4a0a06'); v.addColorStop(1, '#140302');
      g.fillStyle = v; g.fillRect(0, 0, 512, 512);
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  // A note: a glowing disc (now), a dark disc (next) or a bare number (fret numbers by the neck).
  function noteTexture(T, label, style) {
    const [c, g] = canvas(128, 128);
    if (style === 'now') {
      const v = g.createRadialGradient(52, 46, 4, 64, 64, 60);
      v.addColorStop(0, '#fff1d6'); v.addColorStop(0.35, '#ffad4a'); v.addColorStop(0.8, '#ff5a00'); v.addColorStop(1, '#c43c00');
      g.fillStyle = v; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
      g.lineWidth = 5; g.strokeStyle = 'rgba(255,245,225,0.95)'; g.stroke();
      g.fillStyle = '#2a0d00';
    } else if (style === 'next') {
      const v = g.createRadialGradient(52, 46, 4, 64, 64, 60);
      v.addColorStop(0, '#5e4a40'); v.addColorStop(1, '#1d1410');
      g.fillStyle = v; g.beginPath(); g.arc(64, 64, 55, 0, Math.PI * 2); g.fill();
      g.lineWidth = 8; g.strokeStyle = '#ff9a45'; g.stroke();
      g.fillStyle = '#ffe2c4';
    } else {
      g.fillStyle = style === 'mark' ? 'rgba(255,236,214,0.95)' : 'rgba(255,236,214,0.5)';
    }
    g.font = `800 ${label.length > 1 ? 58 : 66}px Archivo, system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, 64, 68);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  function glowTexture(T) {
    const [c, g] = canvas(128, 128);
    const v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    v.addColorStop(0, 'rgba(255,170,60,0.9)'); v.addColorStop(0.35, 'rgba(255,110,10,0.35)'); v.addColorStop(1, 'rgba(255,90,0,0)');
    g.fillStyle = v; g.fillRect(0, 0, 128, 128);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  // ---------- the guitar ----------
  class Guitar {
    constructor(T, box) {
      this.T = T;
      this.box = box;
      this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.renderer.outputColorSpace = T.SRGBColorSpace;
      this.renderer.toneMapping = T.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;
      this.canvas = this.renderer.domElement;
      this.canvas.className = 'g3d-canvas';
      box.appendChild(this.canvas);
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; if (this.onLost) this.onLost(); });

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(34, 2, 0.5, 400);
      this.scene.add(new T.HemisphereLight(0xfff1e0, 0x24160f, 1.4));
      const key = new T.DirectionalLight(0xfff0dd, 2.6); key.position.set(-18, 40, 26); this.scene.add(key);
      const fill = new T.DirectionalLight(0x9fb8ff, 0.6); fill.position.set(40, 14, -30); this.scene.add(fill);
      // A warm light that sits on the notes being played, so the wood around them glows.
      this.noteLight = new T.PointLight(0xff8a2a, 0, 9, 1.6);
      this.scene.add(this.noteLight);

      this.cache = { num: {}, now: {}, next: {} };
      this.glowTex = glowTexture(T);
      this.root = null;
      this.sprites = [];
      this.aim = { x: 4, span: 0 };
      this.cam = null;
      this.last = performance.now();
      this.running = false;
      this.visible = true;
      this.frame = this.frame.bind(this);

      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(box);
      this.io = new IntersectionObserver((es) => { this.visible = es.some((e) => e.isIntersecting); if (this.visible) this.kick(); });
      this.io.observe(box);
      this.onVis = () => { if (!document.hidden) this.kick(); };
      document.addEventListener('visibilitychange', this.onVis);
      this.resize();
    }

    tex(kind, label) {
      const c = this.cache[kind];
      if (!c[label]) c[label] = noteTexture(this.T, String(label), kind === 'num' ? (MARKS.includes(Number(label)) || label === 12 || label === 24 ? 'mark' : 'plain') : kind);
      return c[label];
    }

    // Builds the instrument for a part: tuning (MIDI, highest string first), inst, capo.
    setPart(p) {
      const T = this.T;
      const key = `${p.tuning.length}|${p.inst}|${p.capo || 0}|${p.frets}`;
      if (key === this.partKey) return;
      this.partKey = key;
      if (this.root) { this.scene.remove(this.root); this.disposeTree(this.root); }
      const root = new T.Group();
      this.root = root;
      this.scene.add(root);
      const n = p.tuning.length, inst = p.inst, bass = inst === 'bass', acoustic = inst === 'acoustic';
      this.n = n;
      this.capo = p.capo || 0;
      const frets = this.frets = acoustic ? Math.max(20, Math.min(24, p.frets || 20)) : 24;
      const s0 = bass ? 0.95 : 0.72, s1 = bass ? 1.6 : 1.05;
      const sp = (x) => s0 + (s1 - s0) * (x / SCALE);
      const edge = 0.38;
      const hw = (x) => (sp(x) * (n - 1)) / 2 + edge;
      this.zOf = (row, x) => (row - (n - 1) / 2) * sp(x);
      const yNut = 0.2, yBridge = 0.55;
      this.yOf = (x) => yNut + (yBridge - yNut) * (x / SCALE);
      const xEnd = fretX(frets) + 1.1;
      this.xEnd = xEnd;
      const phong = (o) => new T.MeshPhongMaterial(o);
      const metal = phong({ color: 0xd8d8d8, specular: 0xffffff, shininess: 110 });
      const dark = phong({ color: 0x111111, specular: 0x444444, shininess: 40 });

      // Fretboard: a tapered slab. Top in rosewood, the long edges bound in cream.
      const boardG = new T.BoxGeometry(xEnd, 0.6, 1, 1, 1, 1);
      const pos = boardG.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + xEnd / 2;
        pos.setXYZ(i, x, pos.getY(i) - 0.3, pos.getZ(i) * 2 * hw(x));
      }
      boardG.computeVertexNormals();
      const wood = rosewood(T);
      const side = phong({ color: 0x2a170e, shininess: 10 });
      const binding = phong({ color: 0xeadfc6, shininess: 30 });
      root.add(new T.Mesh(boardG, [side, side, phong({ map: wood, specular: 0x2a2018, shininess: 18 }), side, binding, binding]));

      // The back of the neck, rounded, running from the nut to where it meets the body.
      const heel = acoustic ? fretX(14) : fretX(16);
      const back = new T.CylinderGeometry(hw(0), hw(heel), heel + 0.6, 28, 1, true, 0, Math.PI);
      back.rotateZ(-Math.PI / 2);
      back.translate((heel + 0.6) / 2 - 0.6, -0.6, 0);
      const neckWood = phong({ color: acoustic ? 0x6b3a1e : bass ? 0x7a4a28 : 0x5a2a14, specular: 0x332211, shininess: 40, side: T.DoubleSide });
      const backM = new T.Mesh(back, neckWood);
      backM.scale.y = 0.55;
      root.add(backM);

      // Frets: nickel wire, half sunk into the board.
      const fretG = new T.CylinderGeometry(0.075, 0.075, 1, 12);
      fretG.rotateX(Math.PI / 2);
      const fretsM = new T.InstancedMesh(fretG, metal, frets);
      const m = new T.Matrix4();
      for (let f = 1; f <= frets; f++) {
        const x = fretX(f);
        m.compose(new T.Vector3(x, 0, 0), new T.Quaternion(), new T.Vector3(1, 1, hw(x) * 2 - 0.05));
        fretsM.setMatrixAt(f - 1, m);
      }
      root.add(fretsM);

      // Dots, mother-of-pearl.
      const pearl = phong({ color: 0xf1eadb, specular: 0xffffff, shininess: 80, emissive: 0x16130e });
      const dotG = new T.CircleGeometry(bass ? 0.36 : 0.3, 28);
      dotG.rotateX(-Math.PI / 2);
      const dot = (x, z) => { const d = new T.Mesh(dotG, pearl); d.position.set(x, 0.006, z); root.add(d); };
      for (let f = 1; f <= frets; f++) {
        const x = (fretX(f) + fretX(f - 1)) / 2;
        if (MARKS.includes(f)) dot(x, 0);
        if (f === 12 || f === 24) { dot(x, -hw(x) * 0.42); dot(x, hw(x) * 0.42); }
      }

      // Fret numbers along the far edge of the neck.
      for (let f = 1; f <= frets; f++) {
        const x = (fretX(f) + fretX(f - 1)) / 2;
        const s = new T.Sprite(new T.SpriteMaterial({ map: this.tex('num', f), transparent: true, depthWrite: false }));
        s.position.set(x, 0.4, -hw(x) - 0.95);
        s.scale.set(1.1, 1.1, 1);
        root.add(s);
      }

      // Nut, in bone.
      const nut = new T.Mesh(new T.BoxGeometry(0.4, 0.42, hw(0) * 2), phong({ color: 0xf2e9d2, shininess: 50 }));
      nut.position.set(-0.2, 0.0, 0);
      root.add(nut);

      // Headstock, angled back, with a tuner for every string along its far edge.
      const hl = 5 + n * 2.3;
      const hs = new T.Shape();
      const w0 = hw(0);
      hs.moveTo(0, w0);
      hs.lineTo(-1.2, w0 + 0.05);
      hs.bezierCurveTo(-hl * 0.45, w0 + 0.7, -hl * 0.85, w0 + 0.4, -hl, w0 - 0.5);
      hs.bezierCurveTo(-hl - 1.2, w0 - 1.6, -hl - 1.1, -w0 - 2.0, -hl + 0.4, -w0 - 2.4);
      hs.bezierCurveTo(-hl * 0.65, -w0 - 2.9, -hl * 0.3, -w0 - 2.2, -1.6, -w0 - 0.3);
      hs.lineTo(0, -w0);
      hs.closePath();
      const headG = new T.ExtrudeGeometry(hs, { depth: 1.3, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 3, curveSegments: 24 });
      headG.rotateX(Math.PI / 2);
      const headFace = phong({ color: bass ? 0x101418 : acoustic ? 0x2a1a10 : 0x1a0d08, specular: 0x666666, shininess: 70 });
      const head = new T.Group();
      head.add(new T.Mesh(headG, headFace));
      const posts = [];
      for (let row = 0; row < n; row++) {
        const k = n - 1 - row; // the low string's tuner is nearest the nut
        const x = -2.4 - k * ((hl - 4.2) / Math.max(1, n - 1));
        const z = -w0 * 0.35;
        const post = new T.Mesh(new T.CylinderGeometry(0.2, 0.24, 0.9, 14), metal);
        post.position.set(x, 0.45, z);
        head.add(post);
        const shaft = new T.Mesh(new T.CylinderGeometry(0.13, 0.13, 2.0, 10), metal);
        shaft.rotation.x = Math.PI / 2;
        shaft.position.set(x, -0.5, z - 1.6);
        head.add(shaft);
        const button = new T.Mesh(new T.SphereGeometry(0.55, 18, 12), metal);
        button.scale.set(0.55, 1, 1.1);
        button.position.set(x, -0.5, -w0 - 2.6 + (x / hl) * 0.4);
        head.add(button);
        posts.push(new T.Vector3(x, 0.85, z));
      }
      head.position.set(-0.4, -0.15, 0);
      head.rotation.z = 0.12; // tips away from the strings, as headstocks do
      root.add(head);
      head.updateMatrixWorld(true);

      // Body.
      const body = new T.Group();
      const bodyTop = -0.6;
      let outline;
      if (acoustic) {
        outline = new T.Shape();
        const a = heel - 0.4;
        outline.moveTo(a, 3.4);
        outline.bezierCurveTo(a + 1, 9, a + 4, 13, a + 9, 13.5);
        outline.bezierCurveTo(a + 14, 14, a + 15, 10.5, a + 20, 12.2);
        outline.bezierCurveTo(a + 28, 15, a + 34, 21, a + 40, 17);
        outline.bezierCurveTo(a + 45, 13, a + 45, -13, a + 40, -17);
        outline.bezierCurveTo(a + 34, -21, a + 28, -15, a + 20, -12.2);
        outline.bezierCurveTo(a + 15, -10.5, a + 14, -14, a + 9, -13.5);
        outline.bezierCurveTo(a + 4, -13, a + 1, -9, a, -3.4);
        outline.closePath();
      } else {
        const a = heel - 1;
        outline = new T.Shape();
        outline.moveTo(a + 1, 3.4);
        outline.bezierCurveTo(a, 6, a - 4, 8.5, a - 2.5, 10.2); // lower horn
        outline.bezierCurveTo(a + 0.5, 12.5, a + 7, 11.5, a + 11, 12.8);
        outline.bezierCurveTo(a + 17, 14.5, a + 24, 18.5, a + 32, 16.5);
        outline.bezierCurveTo(a + 39, 14.5, a + 41, 6, a + 40.5, 0);
        outline.bezierCurveTo(a + 41, -6, a + 39, -15, a + 31, -16.8);
        outline.bezierCurveTo(a + 23, -18.5, a + 16, -14, a + 10, -13);
        outline.bezierCurveTo(a + 4, -12, a - 2, -14, a - 5.5, -11.8); // upper horn, a little longer
        outline.bezierCurveTo(a - 7.5, -10.2, a - 1, -6.5, a + 1, -3.4);
        outline.closePath();
      }
      const depth = acoustic ? 9 : 3.6;
      const bodyG = new T.ExtrudeGeometry(outline, { depth, bevelEnabled: true, bevelThickness: acoustic ? 0.25 : 0.7, bevelSize: acoustic ? 0.25 : 0.7, bevelSegments: 4, curveSegments: 40 });
      bodyG.rotateX(Math.PI / 2);
      bodyG.translate(0, bodyTop - (acoustic ? 0.25 : 0.7), 0);
      bodyG.computeBoundingBox();
      const bb = bodyG.boundingBox;
      // Map the finish across the top of the body.
      const uv = bodyG.attributes.uv, bp = bodyG.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (bp.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (bp.getZ(i) - bb.min.z) / (bb.max.z - bb.min.z));
      const lacquer = phong({ map: finish(T, inst), specular: acoustic ? 0x332a20 : 0xffffff, shininess: acoustic ? 30 : 120 });
      body.add(new T.Mesh(bodyG, lacquer));
      if (acoustic) {
        const holeX = xEnd + 5.2;
        const rosette = new T.Mesh(new T.RingGeometry(4.3, 5.1, 64), phong({ color: 0x2b1a10, shininess: 40 }));
        rosette.rotateX(-Math.PI / 2); rosette.position.set(holeX, bodyTop + 0.02, 0); body.add(rosette);
        const ring = new T.Mesh(new T.RingGeometry(4.55, 4.75, 64), phong({ color: 0xe8dcc0, shininess: 60 }));
        ring.rotateX(-Math.PI / 2); ring.position.set(holeX, bodyTop + 0.03, 0); body.add(ring);
        const hole = new T.Mesh(new T.CircleGeometry(4.3, 64), new T.MeshBasicMaterial({ color: 0x080503 }));
        hole.rotateX(-Math.PI / 2); hole.position.set(holeX, bodyTop + 0.015, 0); body.add(hole);
        const bridge = new T.Mesh(new T.BoxGeometry(2.6, 0.7, hw(SCALE) * 2 + 4), phong({ color: 0x1e120b, shininess: 40 }));
        bridge.position.set(SCALE + 0.9, bodyTop + 0.35, 0); body.add(bridge);
        const saddle = new T.Mesh(new T.BoxGeometry(0.25, 0.4, hw(SCALE) * 2 + 0.4), phong({ color: 0xf2e9d2, shininess: 50 }));
        saddle.position.set(SCALE, bodyTop + 0.85, 0); body.add(saddle);
      } else {
        // Pickups with a pole piece under every string.
        const pickup = (x) => {
          const w = hw(x) * 2 + 1.4;
          const pu = new T.Mesh(new T.BoxGeometry(bass ? 2.4 : 1.9, 0.75, w), dark);
          pu.position.set(x, bodyTop + 0.37, 0);
          body.add(pu);
          const ring = new T.Mesh(new T.BoxGeometry((bass ? 2.4 : 1.9) + 0.5, 0.3, w + 0.5), phong({ color: 0x1c1c1c, shininess: 60 }));
          ring.position.set(x, bodyTop + 0.12, 0);
          body.add(ring);
          for (let row = 0; row < n; row++) {
            const pole = new T.Mesh(new T.CylinderGeometry(0.16, 0.16, 0.12, 12), metal);
            pole.position.set(x, bodyTop + 0.78, this.zOf(row, x));
            body.add(pole);
          }
        };
        if (bass) pickup(SCALE - 9);
        else { pickup(xEnd + 3.2); pickup(SCALE - 3.6); }
        const plate = new T.Mesh(new T.BoxGeometry(3.6, 0.35, hw(SCALE) * 2 + 1.6), metal);
        plate.position.set(SCALE + 1.4, bodyTop + 0.18, 0);
        body.add(plate);
        for (let row = 0; row < n; row++) {
          const sad = new T.Mesh(new T.BoxGeometry(0.9, 0.5, sp(SCALE) * 0.8), metal);
          sad.position.set(SCALE + 0.3, bodyTop + 0.55, this.zOf(row, SCALE));
          body.add(sad);
        }
        const knob = (x, z) => {
          const k = new T.Mesh(new T.CylinderGeometry(0.8, 0.9, 0.9, 24), phong({ color: 0x0e0e0e, specular: 0x999999, shininess: 90 }));
          k.position.set(x, bodyTop + 0.45, z);
          body.add(k);
        };
        knob(SCALE + 6, 9.5); knob(SCALE + 9.5, 7.5); knob(SCALE + 9, 12);
      }
      root.add(body);

      // Capo.
      if (this.capo) {
        const x = fretX(this.capo) - 0.45;
        const capo = new T.Mesh(new T.CylinderGeometry(0.32, 0.32, hw(x) * 2 + 1, 18), phong({ color: 0x151515, shininess: 30 }));
        capo.rotation.x = Math.PI / 2;
        capo.position.set(x, 0.55, 0);
        root.add(capo);
      }

      // Strings: thicker toward the low end; wound strings are darker (bronze on an acoustic).
      this.strings = [];
      const wound = (row) => bass || row >= n - (acoustic ? 4 : 3);
      for (let row = 0; row < n; row++) {
        const t = n > 1 ? row / (n - 1) : 0;
        const r = bass ? 0.07 + t * 0.06 : 0.032 + t * 0.05;
        const col = wound(row) ? (acoustic ? 0xc59a5c : 0xa9a9a9) : 0xf0f0f0;
        const mat = phong({ color: col, specular: 0xffffff, shininess: wound(row) ? 50 : 120, emissive: 0x000000 });
        const a = new T.Vector3(-0.2, yNut + 0.06, this.zOf(row, 0));
        const b = new T.Vector3(SCALE, this.yOf(SCALE), this.zOf(row, SCALE));
        const mesh = this.segment(a, b, r, mat);
        root.add(mesh);
        // Behind the nut, on to its tuner post.
        const post = posts[row].clone().applyMatrix4(head.matrixWorld);
        root.add(this.segment(a, post, r, mat));
        this.strings.push({ mesh, mat, base: mesh.position.clone(), hit: -1 });
      }

      // Note discs, reused.
      this.sprites.forEach((s) => { this.scene.remove(s.disc); this.scene.remove(s.glow); s.disc.material.dispose(); s.glow.material.dispose(); });
      this.sprites = [];
      this.kick();
    }

    segment(a, b, r, mat) {
      const T = this.T;
      const len = a.distanceTo(b);
      const g = new T.CylinderGeometry(r, r, len, 8, 1, true);
      const mesh = new T.Mesh(g, mat);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      return mesh;
    }

    // Where a note sits: just behind its fret, slightly above the string.
    spot(row, fret) {
      const f = fret + this.capo;
      const x = f > 0 ? fretX(f) - 0.36 * (fretX(f) - fretX(f - 1)) : -1.1;
      return { x, y: this.yOf(Math.max(0, x)) + 0.5, z: this.zOf(row, Math.max(0, x)) };
    }

    sprite(i) {
      const T = this.T;
      if (!this.sprites[i]) {
        const disc = new T.Sprite(new T.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
        const glow = new T.Sprite(new T.SpriteMaterial({ map: this.glowTex, transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending }));
        disc.renderOrder = 20; glow.renderOrder = 19;
        this.scene.add(glow); this.scene.add(disc);
        this.sprites[i] = { disc, glow };
      }
      return this.sprites[i];
    }

    // now: [{row, fret}], next: [[{row, fret}], ...] (soonest first). hit: a new beat just started.
    show(now, next, playing, hit) {
      if (!this.root) return;
      let i = 0;
      this.playing = playing;
      const place = (note, kind, fade) => {
        if (note.row < 0 || note.row >= this.n || note.fret + this.capo > this.frets) return null;
        const s = this.sprite(i++), p = this.spot(note.row, note.fret);
        s.disc.visible = true;
        s.disc.material.map = this.tex(kind, note.fret);
        s.disc.material.opacity = fade;
        s.disc.material.needsUpdate = true;
        const size = kind === 'now' ? 0.86 : 0.78 * (0.7 + fade * 0.3);
        s.size = size;
        s.disc.scale.set(size * 0.55, size * 0.55, 1);
        s.disc.position.set(p.x, p.y, p.z);
        s.glow.visible = kind === 'now';
        s.glow.position.set(p.x, p.y - 0.1, p.z);
        s.glow.scale.set(2.7, 2.7, 1);
        s.born = performance.now();
        s.kind = kind;
        return p;
      };
      const taken = new Set();
      const keyOf = (x) => `${x.row}/${x.fret}`;
      const nowPts = now.map((x) => { taken.add(keyOf(x)); return place(x, 'now', 1); }).filter(Boolean);
      const nextPts = [];
      next.forEach((beat, k) => beat.forEach((x) => {
        if (taken.has(keyOf(x))) return;
        taken.add(keyOf(x));
        const p = place(x, 'next', k === 0 ? 0.95 : 0.5);
        if (p && k === 0) nextPts.push(p);
      }));
      for (; i < this.sprites.length; i++) { this.sprites[i].disc.visible = false; this.sprites[i].glow.visible = false; }
      if (playing && hit) {
        const t = performance.now();
        now.forEach((x) => { const s = this.strings[x.row]; if (s) s.hit = t; });
      }
      // The camera aims a little ahead, between what's sounding and what's next.
      const xs = nowPts.length ? nowPts : nextPts;
      if (xs.length) {
        const mid = xs.reduce((a, p) => a + p.x, 0) / xs.length;
        const ahead = nowPts.length && nextPts.length ? nextPts.reduce((a, p) => a + p.x, 0) / nextPts.length : mid;
        const all = nowPts.concat(nextPts).map((p) => p.x);
        this.aim = { x: mid * 0.7 + ahead * 0.3, span: Math.max(...all) - Math.min(...all) };
      }
      if (nowPts.length) {
        const c = nowPts.reduce((a, p) => ({ x: a.x + p.x / nowPts.length, y: a.y + p.y / nowPts.length, z: a.z + p.z / nowPts.length }), { x: 0, y: 0, z: 0 });
        this.noteLight.position.set(c.x, c.y + 1.2, c.z);
        this.noteLight.intensity = playing ? 26 : 12;
      } else this.noteLight.intensity = 0;
      this.kick();
    }

    resize() {
      const w = this.box.clientWidth, h = this.box.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.kick();
    }

    // Where the camera wants to be for the current aim. Narrow screens stand further back.
    goal() {
      const T = this.T;
      const x = Math.max(-1.5, Math.min(this.xEnd || 40, this.aim.x));
      const narrow = Math.max(0, 1.7 - this.camera.aspect);
      // A short frame shows everything smaller, so the camera comes closer to keep the notes readable.
      const short = Math.max(0.68, Math.min(1, (this.box.clientHeight || 340) / 340));
      const back = (0.88 + narrow * 0.25 + Math.min(0.35, this.aim.span / 40)) * short;
      return {
        pos: new T.Vector3(x - 1.2 * back, 14.5 * back, 9.5 * back),
        look: new T.Vector3(x + 2.6, -0.6, 0.2),
      };
    }

    kick() {
      if (this.running || this.lost || !this.visible || document.hidden) return;
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    }

    frame(now) {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      const g = this.goal();
      let busy = false;
      if (!this.cam || reduceMotion()) {
        this.cam = { pos: g.pos.clone(), look: g.look.clone() };
      } else {
        const k = 1 - Math.exp(-dt * 3.2);
        this.cam.pos.lerp(g.pos, k);
        this.cam.look.lerp(g.look, k);
        busy = this.cam.pos.distanceTo(g.pos) > 0.01;
      }
      this.camera.position.copy(this.cam.pos);
      this.camera.lookAt(this.cam.look);
      // Plucked strings shiver and glow, then settle.
      const t = performance.now();
      (this.strings || []).forEach((s) => {
        const age = (t - s.hit) / 1000;
        if (s.hit < 0 || age > 0.6) {
          if (s.hit >= 0) { s.mesh.position.copy(s.base); s.mat.emissive.setHex(0x000000); s.hit = -1; }
          return;
        }
        busy = true;
        const d = 1 - age / 0.6;
        s.mesh.position.set(s.base.x, s.base.y + (reduceMotion() ? 0 : Math.sin(age * 90) * 0.05 * d), s.base.z);
        s.mat.emissive.setRGB(0.9 * d * d, 0.35 * d * d, 0);
      });
      // New discs pop in.
      this.sprites.forEach((s) => {
        if (!s.disc.visible) return;
        const age = (t - s.born) / 1000;
        const e = age < 0.18 && !reduceMotion() ? 0.55 + 0.45 * (1 - Math.pow(1 - age / 0.18, 3)) : 1;
        if (e < 1) busy = true;
        s.disc.scale.set(s.size * e, s.size * e, 1);
        if (s.glow.visible) { s.glow.material.opacity = 0.75 + Math.sin(t / 160) * 0.2; busy = busy || this.playing; }
      });
      this.renderer.render(this.scene, this.camera);
      if (busy && this.visible && !document.hidden && !this.lost) requestAnimationFrame(this.frame);
      else this.running = false;
    }

    disposeTree(o) {
      o.traverse((x) => {
        if (x.geometry) x.geometry.dispose();
        const ms = Array.isArray(x.material) ? x.material : x.material ? [x.material] : [];
        ms.forEach((m) => { if (m.map && !this.isShared(m.map)) m.map.dispose(); m.dispose(); });
      });
    }
    isShared(tex) {
      if (tex === this.glowTex) return true;
      return Object.values(this.cache).some((c) => Object.values(c).includes(tex));
    }

    dispose() {
      this.running = false;
      this.ro.disconnect();
      this.io.disconnect();
      document.removeEventListener('visibilitychange', this.onVis);
      if (this.root) this.disposeTree(this.root);
      this.sprites.forEach((s) => { s.disc.material.dispose(); s.glow.material.dispose(); });
      Object.values(this.cache).forEach((c) => Object.values(c).forEach((t) => t.dispose()));
      this.glowTex.dispose();
      this.renderer.dispose();
      try { this.renderer.forceContextLoss(); } catch (e) { /* already gone */ }
      this.canvas.remove();
    }
  }

  // What a beat of a part asks of the guitar: the notes sounding now and the next two beats with notes.
  function fromBeat(beat, n) {
    const notes = (b) => (b && b.notes ? b.notes : []).filter((x) => !x.isDead).map((x) => ({ row: n - x.string, fret: x.fret }));
    const next = [];
    let b = beat ? beat.nextBeat : null;
    while (b && next.length < 2) {
      const ns = notes(b);
      if (ns.length) next.push(ns);
      b = b.nextBeat;
    }
    return { now: notes(beat), next };
  }

  // A guitar in a box. Resolves when it is drawn; rejects when 3D can't run here, so the caller can
  // keep the flat neck.
  async function create(box) {
    if (!supported()) throw new Error('no-webgl');
    const T = await loadThree();
    return new Guitar(T, box);
  }

  window.RBGuitar3D = { create, fromBeat, supported };
})();
