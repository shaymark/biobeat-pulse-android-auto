// כביש ללא קצה – Endless Road. Three.js r170 (vendored), procedural road, Web Audio.
import * as THREE from './three.module.min.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---------------- settings ----------------
const DEF = { speed: 1, turns: 1, mode: 'day', cam: 'chase', sens: 1, music: 1, mute: 0 };
let S = Object.assign({}, DEF);
try { Object.assign(S, JSON.parse(localStorage.getItem('roadSettings') || '{}')); } catch (e) {}
['speed', 'turns', 'mode', 'cam', 'sens', 'music'].forEach((k) => { if (qs.has(k)) S[k] = isNaN(+qs.get(k)) ? qs.get(k) : +qs.get(k); });
const save = () => localStorage.setItem('roadSettings', JSON.stringify(S));
const SPEED = [20, 27, 35];                         // m/s base (72 / 97 / 126 km/h)
const SENS = [0.7, 1, 1.45];
const TURN = [
  { gap: [8, 13], ang: [35, 55], R: [45, 62], reveal: 1.6, gentle: 0.45 },
  { gap: [5, 9], ang: [40, 75], R: [34, 48], reveal: 1.3, gentle: 0.6 },
  { gap: [3, 6], ang: [45, 90], R: [27, 40], reveal: 1.05, gentle: 0.75 },
];
const bestKey = () => 'roadBest_' + S.speed + '_' + S.turns;
const getBest = () => +localStorage.getItem(bestKey()) || 0;

// ---------------- renderer ----------------
const canvas = $('gl');
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: DPR < 1.5, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let resScale = 1;
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.7, 2600);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(DPR * resScale);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = (S.cam === 'driver' ? 70 : 62) * (w / h < 1.2 ? 1.25 : 1);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------- procedural textures ----------------
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function noise(g, n, s, cols, rMin, rMax) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; const r = rand(rMin, rMax); g.fillRect(Math.random() * s, Math.random() * s, r, r); }
}
const asphaltTex = canvasTex(512, (g, s) => {
  g.fillStyle = '#45484d'; g.fillRect(0, 0, s, s);
  noise(g, 26000, s, ['#3a3d42', '#505359', '#2f3236', '#5a5d62', '#43464b'], 1, 2.6);
  g.globalAlpha = 0.18;
  for (let i = 0; i < 14; i++) { g.fillStyle = Math.random() < .5 ? '#2a2c30' : '#55585d'; g.beginPath(); g.ellipse(rand(0, s), rand(0, s), rand(20, 90), rand(8, 30), rand(0, 3), 0, 7); g.fill(); }
  g.globalAlpha = 0.5; g.strokeStyle = '#26282b'; g.lineWidth = 1;
  for (let i = 0; i < 6; i++) { g.beginPath(); let x = rand(0, s), y = rand(0, s); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += rand(-14, 14); y += rand(4, 16); g.lineTo(x, y); } g.stroke(); }
  // tyre tracks (two darker bands per lane)
  g.globalAlpha = 0.10; g.fillStyle = '#1d1f22';
  [0.14, 0.33, 0.64, 0.84].forEach((u) => g.fillRect(u * s - s * 0.045, 0, s * 0.09, s));
  g.globalAlpha = 1;
});
const grassTex = canvasTex(512, (g, s) => {
  g.fillStyle = '#4f6b2c'; g.fillRect(0, 0, s, s);
  noise(g, 30000, s, ['#5b7a33', '#45602a', '#6a8a3a', '#3f5524', '#738f40'], 1, 3);
  g.globalAlpha = .25; for (let i = 0; i < 40; i++) { g.fillStyle = Math.random() < .5 ? '#7f8f45' : '#3b4f22'; g.beginPath(); g.arc(rand(0, s), rand(0, s), rand(10, 50), 0, 7); g.fill(); }
  g.globalAlpha = .6; g.strokeStyle = '#86a24a'; for (let i = 0; i < 2500; i++) { const x = rand(0, s), y = rand(0, s); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(-2, 2), y - rand(3, 7)); g.stroke(); }
  g.globalAlpha = 1;
});
const gravelTex = canvasTex(256, (g, s) => {
  g.fillStyle = '#7d7262'; g.fillRect(0, 0, s, s);
  noise(g, 7000, s, ['#6b6152', '#91856f', '#5c5447', '#a39782', '#776c5c'], 1.5, 4);
});
const dashTex = canvasTex(64, (g, s) => { g.clearRect(0, 0, s, s); g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, s, s * 0.45); });
dashTex.colorSpace = THREE.SRGBColorSpace;

// ---------------- sky, mountains, ground ----------------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, bot: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, sunSize: { value: 0.9995 } },
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w; }',
  fragmentShader: `uniform vec3 top,hor,bot,sunCol,sunDir; uniform float sunSize; varying vec3 vD;
    void main(){ float h = vD.y; vec3 c = h>0. ? mix(hor, top, pow(clamp(h,0.,1.),0.55)) : mix(hor, bot, clamp(-h*6.,0.,1.));
      float sd = dot(normalize(vD), normalize(sunDir));
      c += sunCol * (smoothstep(sunSize, sunSize+0.0004, sd) * 1.6 + pow(max(sd,0.), 180.) * 0.6 + pow(max(sd,0.), 9.) * 0.18);
      gl_FragColor = vec4(c,1.); }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

const stars = (() => {
  const n = 1400, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const th = Math.random() * 6.283, y = Math.random() * 0.95 + 0.05, r = Math.sqrt(1 - y * y);
    p.set([Math.cos(th) * r * 1800, y * 1800, Math.sin(th) * r * 1800], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: .9 }));
  m.frustumCulled = false; scene.add(m); return m;
})();

const mountains = (() => {
  const seg = 160, R = 1500, pos = [], col = [], idx = [];
  const layers = [{ r: R, h: [60, 220], c: 0.0 }, { r: R * 0.82, h: [25, 110], c: 0.35 }];
  layers.forEach((L, li) => {
    const base = pos.length / 3, ph = Math.random() * 10;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const n = 0.5 + 0.28 * Math.sin(a * 3 + ph) + 0.15 * Math.sin(a * 7.3 + ph * 2) + 0.07 * Math.sin(a * 17 + ph * 3);
      const h = lerp(L.h[0], L.h[1], n);
      pos.push(Math.cos(a) * L.r, -20, Math.sin(a) * L.r, Math.cos(a) * L.r, h, Math.sin(a) * L.r);
      col.push(L.c, L.c, L.c, L.c + 0.25, L.c + 0.25, L.c + 0.25);
      if (i < seg) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(col.filter((_, i) => i % 3 === 0), 1));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: false, depthWrite: false,
    uniforms: { far: { value: new THREE.Color() }, near: { value: new THREE.Color() }, hor: { value: new THREE.Color() } },
    vertexShader: 'attribute float shade; varying float vS; varying float vY; void main(){ vS=shade; vY=position.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 far,near,hor; varying float vS; varying float vY; void main(){ vec3 c = mix(far, near, clamp(vS*2.,0.,1.)); c = mix(hor, c, clamp(vY/90.+0.35,0.,1.)); gl_FragColor=vec4(c,1.); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -9; scene.add(mesh); return mesh;
})();

const GROUND = 3000, GSNAP = 16;
grassTex.repeat.set(GROUND / 16, GROUND / 16);
const groundMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, metalness: 0 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND, 48, 48), groundMat);
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

// ---------------- lights ----------------
const hemi = new THREE.HemisphereLight(0xffffff, 0x445522, 1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 80 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const headL = new THREE.SpotLight(0xfff3d6, 0, 160, 0.5, 0.5, 1.3);
headL.castShadow = false; scene.add(headL, headL.target);

// ---------------- track (procedural road) ----------------
const DS = 2;                    // metres between samples
const VIEW = 380, BEHIND = 12;   // samples drawn ahead / behind
const W0 = 8.0, SHOULDER = 1.3, CAR_HALF = 0.86;
const T = { base: 0, k: [], w: [], X: [], Z: [], th: [], feat: [], gen: 0 };
let feats = [], widthKeys = [], genCurveUntil = 0, nextSharpS = 0, wState = null;
function resetTrack() {
  T.base = 0; T.k = []; T.w = []; T.X = [0]; T.Z = [0]; T.th = [0]; T.feat = []; T.gen = 0;
  feats = []; widthKeys = [{ s: 0, w: W0 * 1.1 }, { s: 160, w: W0 * 1.1 }]; genCurveUntil = 180; nextSharpS = 260; wState = { s: 160, w: W0 * 1.1 };
  ensureTrack(0);
}
function widthAt(s) {
  while (widthKeys.length > 2 && widthKeys[1].s < s - 100) widthKeys.shift();
  for (let i = 0; i < widthKeys.length - 1; i++) { const a = widthKeys[i], b = widthKeys[i + 1];
    if (s <= b.s) return lerp(a.w, b.w, (s - a.s) / Math.max(0.001, b.s - a.s)); }
  return widthKeys[widthKeys.length - 1].w;
}
function planWidth(toS, v) {
  while (wState.s < toS) {
    const gap = v * rand(2.6, 5.5), s0 = wState.s + gap;
    widthKeys.push({ s: s0, w: wState.w });
    const r = Math.random();
    if (r < 0.55) {                       // narrow (sometimes to half), then sudden or gradual return
      const nw = W0 * (Math.random() < 0.45 ? rand(0.5, 0.56) : rand(0.6, 0.78));
      const ramp = rand(22, 40), hold = rand(50, 140);
      widthKeys.push({ s: s0 + ramp, w: nw }, { s: s0 + ramp + hold, w: nw });
      const sudden = Math.random() < 0.55, back = Math.random() < 0.35 ? W0 * rand(1.25, 1.45) : W0;
      widthKeys.push({ s: s0 + ramp + hold + (sudden ? 3 : rand(18, 30)), w: back });
      wState = { s: s0 + ramp + hold + 30, w: back };
    } else if (r < 0.8) {                 // sudden widening
      const nw = W0 * rand(1.3, 1.55), hold = rand(40, 90);
      widthKeys.push({ s: s0 + 3, w: nw }, { s: s0 + 3 + hold, w: nw }, { s: s0 + hold + rand(30, 50), w: W0 });
      wState = { s: s0 + hold + 50, w: W0 };
    } else { wState = { s: s0 + 20, w: W0 }; widthKeys.push({ s: s0 + 20, w: W0 }); }
  }
}
function planCurves(toS, v) {
  const cfg = TURN[S.turns];
  while (T.gen * DS < toS) {
    const s = T.gen * DS;
    if (s >= genCurveUntil) {
      // new gentle section: straight or long readable curve (sometimes S)
      if (Math.random() < cfg.gentle) {
        const R = rand(170, 420) * (Math.random() < .5 ? -1 : 1), L = rand(110, 280);
        feats.push({ type: 'g', s0: s, s1: s + L, k: 1 / R, ramp: 45 });
        genCurveUntil = s + L + rand(10, 50);
      } else genCurveUntil = s + rand(60, 160);
    }
    if (s >= nextSharpS) {
      const R = rand(cfg.R[0], cfg.R[1]), ang = rand(cfg.ang[0], cfg.ang[1]) * Math.PI / 180;
      const L = R * ang, dir = Math.random() < .5 ? -1 : 1;
      feats.push({ type: 's', s0: s, s1: s + L, k: dir / R, ramp: 5, revealed: false, a: 0, done: false });
      nextSharpS = s + L + v * rand(cfg.gap[0], cfg.gap[1]);
    }
    let k = 0, sharp = null;
    for (let i = feats.length - 1; i >= 0; i--) {
      const f = feats[i]; if (s > f.s1 + 1 || s < f.s0) continue;
      const p = Math.min(smooth((s - f.s0) / f.ramp), smooth((f.s1 - s) / f.ramp));
      if (f.type === 'g') k += f.k * p; else { sharp = f; T.feat[T.gen - T.base] = { f, p }; }
    }
    if (!sharp) T.feat[T.gen - T.base] = null;
    T.k[T.gen - T.base] = k;
    T.w[T.gen - T.base] = widthAt(s);
    T.gen++;
  }
  if (feats.length > 40) feats = feats.filter((f) => f.s1 > (T.base - 10) * DS);
}
function ensureTrack(carS) {
  const v = SPEED[S.speed] * 1.3;
  planWidth(carS + (VIEW + 120) * DS, v);
  planCurves(carS + (VIEW + 60) * DS, v);
  // drop old samples
  const drop = Math.floor(carS / DS) - BEHIND - 30 - T.base;
  if (drop > 200) { ['k', 'w', 'X', 'Z', 'th', 'feat'].forEach((a) => T[a].splice(0, drop)); T.base += drop; }
}
const kShown = (gi) => { const i = gi - T.base, ft = T.feat[i]; return T.k[i] + (ft ? ft.f.k * ft.p * ft.f.a : 0); };
function integrate(fromG, toG) {
  for (let g = fromG; g < toG; g++) {
    const i = g - T.base, th = T.th[i], k = kShown(g);
    const thm = th + k * DS * 0.5;
    T.X[i + 1] = T.X[i] + Math.sin(thm) * DS; T.Z[i + 1] = T.Z[i] - Math.cos(thm) * DS; T.th[i + 1] = th + k * DS;
  }
}

// ---------------- road ribbons ----------------
const ROWS = VIEW + BEHIND;
function ribbon(mat, y, uS, vS, order) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(ROWS * 2 * 3), uv = new Float32Array(ROWS * 2 * 2), nor = new Float32Array(ROWS * 2 * 3), idx = [];
  for (let i = 0; i < ROWS * 2; i++) nor[i * 3 + 1] = 1;
  for (let r = 0; r < ROWS - 1; r++) { const a = r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = order; scene.add(m);
  return { m, g, pos, uv, y, uS, vS };
}
const asphaltMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.82, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
const gravelMat = new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
const lineMat = new THREE.MeshStandardMaterial({ color: 0xf4f4ef, roughness: 0.55, emissive: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
const dashMat = new THREE.MeshStandardMaterial({ color: 0xffd44a, map: dashTex, transparent: true, alphaTest: 0.4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
const R_ASPH = ribbon(asphaltMat, 0.05, 8, 8, 1);
const R_SHL = ribbon(gravelMat, 0.035, 4, 4, 0), R_SHR = ribbon(gravelMat, 0.035, 4, 4, 0);
const R_LL = ribbon(lineMat, 0.07, 1, 4, 2), R_LR = ribbon(lineMat, 0.07, 1, 4, 2);
const R_C = ribbon(dashMat, 0.07, 1, 12, 2);
function fillRibbon(R, g0, Ox, Oz, latA, latB, vBase) {
  const { pos, uv, y, uS, vS } = R;
  for (let r = 0; r < ROWS; r++) {
    const g = Math.max(T.base, g0 + r), i = g - T.base, th = T.th[i], cx = T.X[i] - Ox, cz = T.Z[i] - Oz;
    const rx = Math.cos(th), rz = Math.sin(th), w = T.w[i];
    const a = latA(w), b = latB(w), o = r * 6, u = r * 4, vv = (g * DS - vBase) / vS;
    pos[o] = cx + rx * a; pos[o + 1] = y; pos[o + 2] = cz + rz * a;
    pos[o + 3] = cx + rx * b; pos[o + 4] = y; pos[o + 5] = cz + rz * b;
    uv[u] = a / uS; uv[u + 1] = vv; uv[u + 2] = b / uS; uv[u + 3] = vv;
  }
  R.g.attributes.position.needsUpdate = true; R.g.attributes.uv.needsUpdate = true;
}

// ---------------- roadside objects ----------------
const TREES = 420, POSTS = 64;
const trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.24, 2.2, 6).translate(0, 1.1, 0),
  new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 }), TREES);
const crownGeo = new THREE.ConeGeometry(1.6, 4.6, 7).translate(0, 4.2, 0);
const crownMesh = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), TREES);
const bushMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.3, 0).translate(0, 0.9, 0),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), TREES);
const postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.0, 0.12).translate(0, 0.5, 0),
  new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 }), POSTS);
const reflMat = new THREE.MeshStandardMaterial({ color: 0xff8a1c, emissive: 0xff7a00, emissiveIntensity: 0.2 });
const reflMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.16, 0.13).translate(0, 0.86, 0), reflMat, POSTS);
[trunkMesh, crownMesh, bushMesh, postMesh, reflMesh].forEach((m) => { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; scene.add(m); });
const objs = [];   // {g, lat, kind, s, h, rot, color}
let objGen = 0;
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color();
function spawnObjects(toG) {
  while (objGen < toG) {
    const i = objGen - T.base;
    if (i >= 0 && i < T.w.length) {
      for (const side of [-1, 1]) {
        if (Math.random() < 0.34) {
          const w = Math.max(T.w[i], W0 * 1.5);
          const kind = Math.random() < 0.62 ? 'tree' : 'bush';
          objs.push({ g: objGen, lat: side * (w / 2 + SHOULDER + rand(4, 34)), kind, sc: rand(0.75, 1.45), rot: rand(0, 6.3), hue: rand(-0.04, 0.05), l: rand(-0.08, 0.06) });
        }
      }
      if (objGen % 13 === 0) for (const side of [-1, 1]) objs.push({ g: objGen, side, kind: 'post' });
    }
    objGen++;
  }
}
function placeObjects(Ox, Oz, carG) {
  let nt = 0, nb = 0, np = 0;
  for (let j = objs.length - 1; j >= 0; j--) if (objs[j].g < carG - BEHIND) objs.splice(j, 1);
  for (const o of objs) {
    const i = o.g - T.base; if (i < 0 || o.g > carG + VIEW) continue;
    const th = T.th[i], rx = Math.cos(th), rz = Math.sin(th);
    const lat = o.kind === 'post' ? o.side * (T.w[i] / 2 + SHOULDER + 0.35) : o.lat;
    tmpV.set(T.X[i] - Ox + rx * lat, 0, T.Z[i] - Oz + rz * lat);
    if (o.kind === 'post') {
      if (np >= POSTS) continue;
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -th); tmpS.set(1, 1, 1); tmpM.compose(tmpV, tmpQ, tmpS);
      postMesh.setMatrixAt(np, tmpM); reflMesh.setMatrixAt(np, tmpM); np++;
    } else if (o.kind === 'tree') {
      if (nt >= TREES) continue;
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, o.rot); tmpS.set(o.sc, o.sc * rand(0.98, 1.02), o.sc); tmpM.compose(tmpV, tmpQ, tmpS);
      trunkMesh.setMatrixAt(nt, tmpM); crownMesh.setMatrixAt(nt, tmpM);
      crownMesh.setColorAt(nt, tmpC.setHSL(0.27 + o.hue, 0.45, 0.24 + o.l * 0.6)); nt++;
    } else {
      if (nb >= TREES) continue;
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, o.rot); tmpS.set(o.sc * 1.2, o.sc * 0.8, o.sc); tmpM.compose(tmpV, tmpQ, tmpS);
      bushMesh.setMatrixAt(nb, tmpM); bushMesh.setColorAt(nb, tmpC.setHSL(0.25 + o.hue, 0.4, 0.27 + o.l)); nb++;
    }
  }
  trunkMesh.count = crownMesh.count = nt; bushMesh.count = nb; postMesh.count = reflMesh.count = np;
  [trunkMesh, crownMesh, bushMesh, postMesh, reflMesh].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
}

// ---------------- the car ----------------
const car = new THREE.Group(); scene.add(car);
const paint = new THREE.MeshPhysicalMaterial({ color: 0xc8102e, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1118, metalness: 0.9, roughness: 0.05 });
const black = new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.7 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.2 });
const tailMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0808, emissiveIntensity: 0.8 });
const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dd, emissiveIntensity: 0.4 });
function profile(pts) { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]); return s; }
let cabin;
{
  // side profiles in (z, y); car faces -z. Length ~4.4 m
  const body = profile([[-2.2, 0.32], [-2.25, 0.6], [-2.05, 0.78], [-0.9, 0.86], [1.4, 0.9], [2.12, 0.86], [2.2, 0.62], [2.15, 0.32], [1.65, 0.3], [1.55, 0.48], [1.15, 0.6], [0.75, 0.48], [0.65, 0.3], [-1.05, 0.3], [-1.15, 0.48], [-1.55, 0.6], [-1.95, 0.48], [-2.05, 0.32]]);
  const bg = new THREE.ExtrudeGeometry(body, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 3, curveSegments: 4 });
  bg.translate(0, 0, -0.86); bg.rotateY(Math.PI / 2);
  const bm = new THREE.Mesh(bg, paint); bm.castShadow = true; car.add(bm);
  const cab = profile([[-0.95, 0.86], [-0.35, 1.32], [0.85, 1.34], [1.45, 0.9]]);
  const cg = new THREE.ExtrudeGeometry(cab, { depth: 1.42, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 });
  cg.translate(0, 0, -0.71); cg.rotateY(Math.PI / 2);
  cabin = new THREE.Mesh(cg, glass); cabin.castShadow = true; car.add(cabin);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 1.05), paint); roof.position.set(0, 1.36, -0.24); cabin.add(roof);
  const wheelG = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 20).rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.21, 0.21, 0.27, 12).rotateZ(Math.PI / 2);
  car.wheels = [];
  [[-0.86, -1.36], [0.86, -1.36], [-0.86, 1.32], [0.86, 1.32]].forEach(([x, z]) => {
    const w = new THREE.Group(); w.position.set(x, 0.34, z);
    const t = new THREE.Mesh(wheelG, black); t.castShadow = true; w.add(t); w.add(new THREE.Mesh(rimG, chrome));
    car.add(w); car.wheels.push(w);
  });
  [[-0.62, 2.26], [0.62, 2.26]].forEach(([x, z]) => { const t = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.06), tailMat); t.position.set(x, 0.74, z); car.add(t); });
  [[-0.6, -2.27], [0.6, -2.27]].forEach(([x, z]) => { const h = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.06), headMat); h.position.set(x, 0.68, z); car.add(h); });
  const rearB = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 0.14), black); rearB.position.set(0, 0.4, 2.28); car.add(rearB);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.02), new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 })); plate.position.set(0, 0.56, 2.33); car.add(plate);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10).rotateX(Math.PI / 2), chrome); pipe.position.set(0.55, 0.32, 2.3); car.add(pipe);
  const trunkLine = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.02), black); trunkLine.position.set(0, 0.86, 2.2); car.add(trunkLine);
  [[-0.98, -0.25], [0.98, -0.25]].forEach(([x, z]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.22), paint); m.position.set(x, 1.0, z); car.add(m); });
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.05), black); grille.position.set(0, 0.5, -2.3); car.add(grille);
  const shadowBlob = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 4.9), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
  shadowBlob.rotation.x = -Math.PI / 2; shadowBlob.position.y = 0.075; car.add(shadowBlob);
}

// ---------------- rain ----------------
const RAIN = 1400;
const rainGeo = new THREE.BufferGeometry(); const rainPos = new Float32Array(RAIN * 6);
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3).setUsage(THREE.DynamicDrawUsage));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaab4c4, transparent: true, opacity: 0.45 }));
rain.frustumCulled = false; scene.add(rain);
const drops = []; for (let i = 0; i < RAIN; i++) drops.push([rand(-40, 40), rand(0, 26), rand(-70, 10)]);

// ---------------- atmosphere modes ----------------
const MODES = {
  day: { top: 0x2f6fd0, hor: 0xcfe2f2, bot: 0x8aa0a8, fog: 0xc3d6e6, near: 60, far: 760, hemi: [0xdfeeff, 0x4d5a2e, 1.15], sun: [0xfff1d8, 3.1], sunDir: [0.35, 0.85, -0.45], exp: 1.0, mFar: 0x7d93a8, mNear: 0x4f6548, grass: 0xffffff, head: 0, wet: false },
  sunset: { top: 0x23285e, hor: 0xffa560, bot: 0x6a4a50, fog: 0xe9a27c, near: 40, far: 640, hemi: [0xffb98a, 0x3a2d3a, 0.75], sun: [0xff9a50, 2.6], sunDir: [-0.25, 0.12, -1], exp: 1.05, mFar: 0x6b4a6a, mNear: 0x3b3040, grass: 0xd9b48c, head: 0, wet: false },
  night: { top: 0x02040c, hor: 0x111a33, bot: 0x050608, fog: 0x070b16, near: 8, far: 300, hemi: [0x3a4c80, 0x0b0c10, 0.35], sun: [0x8fa6ff, 0.45], sunDir: [-0.4, 0.7, 0.3], exp: 1.2, mFar: 0x0b1224, mNear: 0x080a12, grass: 0x8899aa, head: 900, wet: false },
  rain: { top: 0x4a5462, hor: 0x9aa4ae, bot: 0x6c737a, fog: 0x8b949c, near: 12, far: 270, hemi: [0xc9d3dd, 0x3a4036, 1.0], sun: [0xdde6f0, 0.75], sunDir: [0.2, 0.9, 0.2], exp: 0.95, mFar: 0x6e7880, mNear: 0x50585a, grass: 0xb8c0b0, head: 300, wet: true },
};
let M = MODES.day;
const pmrem = new THREE.PMREMGenerator(renderer);
function applyMode() {
  M = MODES[S.mode] || MODES.day;
  skyMat.uniforms.top.value.set(M.top); skyMat.uniforms.hor.value.set(M.hor); skyMat.uniforms.bot.value.set(M.bot);
  skyMat.uniforms.sunDir.value.set(...M.sunDir).normalize();
  skyMat.uniforms.sunCol.value.set(S.mode === 'rain' ? 0x000000 : S.mode === 'night' ? 0x9fb0d0 : M.sun[0]);
  skyMat.uniforms.sunSize.value = S.mode === 'night' ? 0.99985 : 0.99955;
  scene.fog = new THREE.Fog(M.fog, M.near, M.far);
  mountains.material.uniforms.far.value.set(M.mFar); mountains.material.uniforms.near.value.set(M.mNear); mountains.material.uniforms.hor.value.set(M.fog);
  mountains.visible = S.mode !== 'rain';
  hemi.color.set(M.hemi[0]); hemi.groundColor.set(M.hemi[1]); hemi.intensity = M.hemi[2];
  sun.color.set(M.sun[0]); sun.intensity = M.sun[1];
  renderer.toneMappingExposure = M.exp;
  stars.visible = S.mode === 'night';
  rain.visible = M.wet;
  groundMat.color.set(M.grass);
  headL.intensity = M.head;
  tailMat.emissiveIntensity = M.head ? 1.4 : 0.8; headMat.emissiveIntensity = M.head ? 3 : 0.4;
  reflMat.emissiveIntensity = S.mode === 'night' ? 1.6 : S.mode === 'rain' ? 0.8 : 0.2;
  lineMat.emissive.set(S.mode === 'night' ? 0x2a2a28 : 0x000000);
  asphaltMat.roughness = M.wet ? 0.32 : 0.82; asphaltMat.metalness = M.wet ? 0.18 : 0; asphaltMat.color.set(M.wet ? 0xb9bcc2 : 0xffffff);
  // environment reflections from the sky
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  if (scene.environment) scene.environment.dispose();
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = S.mode === 'night' ? 0.25 : 0.8;
  scene.background = null;
  resize();
}

// ---------------- audio (Web Audio, all procedural) ----------------
const Audio = {
  ctx: null, master: null, musicGain: null, sfx: null, eng: null, rumble: null, wind: null, nextNote: 0, step: 0, timer: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = S.mute ? 0 : 0.9; this.master.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.connect(this.master);
    this.musicGain = c.createGain(); this.musicGain.gain.value = S.music ? 0.32 : 0; this.musicGain.connect(comp);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(comp);
    // noise buffer
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    // engine: two detuned saws + sub, low-passed
    const eg = c.createGain(); eg.gain.value = 0; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 3;
    const o1 = c.createOscillator(), o2 = c.createOscillator(), o3 = c.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; o3.type = 'square'; o2.detune.value = 14;
    const g3 = c.createGain(); g3.gain.value = 0.5;
    o1.connect(lp); o2.connect(lp); o3.connect(g3); g3.connect(lp); lp.connect(eg); eg.connect(this.sfx);
    [o1, o2, o3].forEach((o) => o.start());
    this.eng = { g: eg, lp, o1, o2, o3 };
    const mkNoise = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.sfx); s.start(); return { g, fl }; };
    this.rumble = mkNoise('bandpass', 90, 0.8); this.wind = mkNoise('highpass', 1800, 0.3); this.rainN = mkNoise('highpass', 3500, 0.2);
    this.nextNote = c.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  },
  setMute(m) { if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05); },
  setMusic(on) { if (this.musicGain) this.musicGain.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.2); },
  drive(v, onShoulder, active) {
    if (!this.ctx) return; const t = this.ctx.currentTime, e = this.eng;
    const rpm = 0.35 + ((v % 9) / 9) * 0.25 + v / 60;                       // cheap "gear" feel
    const f = 38 + rpm * 70;
    e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f, t, 0.05); e.o3.frequency.setTargetAtTime(f / 2, t, 0.05);
    e.lp.frequency.setTargetAtTime(380 + v * 22, t, 0.1);
    e.g.gain.setTargetAtTime(active ? 0.11 : 0.0, t, 0.15);
    this.rumble.g.gain.setTargetAtTime(active && onShoulder ? 0.9 : 0, t, 0.04);
    this.wind.g.gain.setTargetAtTime(active ? Math.min(0.05, v / 900) : 0, t, 0.3);
    this.rainN.g.gain.setTargetAtTime(M.wet ? 0.07 : 0, t, 0.5);
  },
  blip(freq, dur = 0.12, type = 'square', vol = 0.25) {
    if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.02);
  },
  crash() {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2500, t); f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    const g = c.createGain(); g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t); s.stop(t + 1.4);
  },
  // synthwave-ish loop: Am – F – C – G, 116 bpm, 16th steps
  schedule() {
    const c = this.ctx; if (!c) return;
    const spb = 60 / 116 / 4;
    while (this.nextNote < c.currentTime + 0.12) { this.playStep(this.step, this.nextNote); this.nextNote += spb; this.step = (this.step + 1) % 64; }
  },
  playStep(st, t) {
    if (!S.music || S.mute) return;
    const c = this.ctx, bar = Math.floor(st / 16), s16 = st % 16;
    const roots = [57, 53, 48, 55], chord = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]][bar];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const note = (m, dur, type, vol, cut) => { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = type; o.frequency.value = mtof(m); f.type = 'lowpass'; f.frequency.value = cut;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(this.musicGain); o.start(t); o.stop(t + dur + 0.05); };
    if (s16 % 2 === 0) note(roots[bar] - 24 + (s16 % 4 === 2 ? 12 : 0), 0.22, 'sawtooth', 0.28, 520);
    const arp = chord[(st >> 0) % 3] + roots[bar] + (s16 >= 8 ? 12 : 0);
    note(arp, 0.16, 'square', 0.07, 2400);
    if (s16 % 4 === 0) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(g); g.connect(this.musicGain); o.start(t); o.stop(t + 0.25); }
    if (s16 % 2 === 1) { const s = c.createBufferSource(); s.buffer = this.noiseBuf; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
      const g = c.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); s.connect(f); f.connect(g); g.connect(this.musicGain); s.start(t, Math.random()); s.stop(t + 0.06); }
    if (s16 === 0) chord.forEach((iv) => note(roots[bar] + iv, 1.9, 'triangle', 0.05, 1500));
  },
};

// ---------------- game state ----------------
const G = { state: 'menu', s: 0, x: 0, v: 0, t: 0, off: 0, yaw: 0, latV: 0, bonus: 0, sharpOk: 0, crashT: 0, count: 0, auto: qs.has('auto') };
let time = 0, steerPx = 0, wheel = 0, wheelT = -9, wheelHeld = false, keyDir = 0, nudge = 0, camHead = 0, camPos = new THREE.Vector3(), camInit = false;
function newRun(st) {
  resetTrack(); objs.length = 0; objGen = 0;
  Object.assign(G, { s: 0, x: 0, v: SPEED[S.speed], t: 0, off: 0, yaw: 0, latV: 0, bonus: 0, sharpOk: 0, crashT: 0, state: st });
  steerPx = 0; nudge = 0; wheel = 0; camInit = false;
}
const DRIFT = 0.14, LAT_MAX = 7.5, WHEEL_FULL = 0.3, WHEEL_HOLD = 0.08;
function carGeom() {
  const g = Math.floor(G.s / DS), f = G.s / DS - g, i = g - T.base;
  const th = lerp(T.th[i], T.th[i + 1], f), X = lerp(T.X[i], T.X[i + 1], f), Z = lerp(T.Z[i], T.Z[i + 1], f);
  const k = lerp(kShown(g), kShown(g + 1), f), w = lerp(T.w[i], T.w[i + 1], f);
  return { g, th, X: X + Math.cos(th) * G.x, Z: Z + Math.sin(th) * G.x, k, w };
}
function updateFeatures(carS) {
  const reveal = TURN[S.turns].reveal;
  for (const f of feats) {
    if (f.type !== 's') continue;
    if (!f.revealed && carS >= f.s0 - G.v * reveal) { f.revealed = true; f.tr = time; }
    f.a = f.revealed ? smooth((time - f.tr) / 0.22) : 0;
    if (!f.done && G.state === 'play' && carS > f.s1) { f.done = true; if (f.clean !== false) { G.sharpOk++; G.bonus += 25; popup('פנייה חדה! +25'); Audio.blip(880, 0.1, 'triangle', 0.2); } }
    if (G.state === 'play' && carS > f.s0 && carS < f.s1 && G.off > 0) f.clean = false;
  }
}
let popT = 0;
function popup(txt) { const p = $('popup'); p.textContent = txt; p.classList.add('on'); popT = time + 1.1; }

function physics(dt) {
  const st = G.state, playing = st === 'play';
  if (st === 'pause') return;
  const cg = carGeom();
  const sens = SENS[S.sens] * (10 / Math.max(320, window.innerWidth));
  let dx = 0;
  if (playing || st === 'count') {
    dx = steerPx * sens; steerPx = 0;
    // cruise-style wheel: a drag sets it, it holds while input keeps coming, then eases back to centre (~0.4s)
    if (!wheelHeld && time - wheelT > WHEEL_HOLD) wheel *= Math.exp(-dt / 0.12);
    if (Math.abs(wheel) < 0.004) wheel = 0;
    dx += wheel * LAT_MAX * dt;
    dx += keyDir * 7.5 * dt;
    if (nudge) { const n = Math.sign(nudge) * Math.min(Math.abs(nudge), 10 * dt); nudge -= n; dx += n; }
    if (G.auto) dx += (-(G.x) * 2.5 + cg.k * G.v * G.v * DRIFT) * dt;
  } else if (st === 'menu') {
    dx = (-(G.x) * 2.5 + cg.k * G.v * G.v * DRIFT) * dt; steerPx = 0;
  }
  if (st === 'crash') { G.v = Math.max(0, G.v - 22 * dt); G.yaw += dt * 2.4 * Math.sign(G.x || 1); G.crashT += dt; if (G.crashT > 1.4) endRun(); }
  else if (st !== 'over') {
    const grip = M.wet ? 1.18 : 1;
    const drift = st === 'count' ? 0 : -cg.k * G.v * G.v * DRIFT * grip * dt;
    G.x += dx + drift;
    G.latV = lerp(G.latV, (dx + drift) / Math.max(dt, 1e-3), 0.2);
    G.yaw = lerp(G.yaw, Math.atan2(G.latV, G.v || 1) * 0.9, 0.25);
  }
  if (st === 'count') { G.v = SPEED[S.speed]; }
  else if (playing) {
    G.t += dt;
    const base = SPEED[S.speed] * (1 + Math.min(0.35, G.t / 200));
    const half = cg.w / 2, edge = Math.abs(G.x) + CAR_HALF - half;
    const onShoulder = edge > 0;
    G.v = onShoulder ? Math.max(base * 0.55, G.v - 14 * dt) : lerp(G.v, base, 0.02);
    if (onShoulder) G.off += dt; else G.off = Math.max(0, G.off - dt * 2);
    $('vignette').style.opacity = clamp((edge + 0.8) / 1.2, 0, 1).toFixed(2);
    if (Math.abs(G.x) - CAR_HALF > half + SHOULDER * 0.6 || G.off > 0.9) crash();
    Audio.drive(G.v, onShoulder, true);
  } else Audio.drive(G.v, false, st === 'menu' ? false : st !== 'over');
  if (st !== 'over') G.s += G.v * dt;
}
function crash() { G.state = 'crash'; G.crashT = 0; Audio.crash(); $('vignette').style.opacity = '1'; }
function fmtT(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + String(s).padStart(2, '0'); }
const score = () => Math.floor(G.s - 0) + G.bonus;
function endRun() {
  G.state = 'over'; G.v = 0;
  const sc = score(), best = getBest(), rec = sc > best;
  if (rec) localStorage.setItem(bestKey(), sc);
  $('oDist').textContent = sc.toLocaleString('he-IL'); $('oTime').textContent = fmtT(G.t); $('oTurns').textContent = G.sharpOk;
  $('overTitle').textContent = rec && sc > 0 ? '🏆 שיא חדש!' : 'ירדת מהכביש!';
  $('oBest').innerHTML = rec ? 'השיא הקודם: <b>' + best.toLocaleString('he-IL') + '</b> מ\'' : 'שיא: <b>' + best.toLocaleString('he-IL') + '</b> מ\'';
  show('over'); $('vignette').style.opacity = '0';
  Audio.blip(rec ? 660 : 220, 0.4, 'triangle', 0.3);
}

// ---------------- render update ----------------
const upV = new THREE.Vector3(0, 1, 0);
function updateScene(dt) {
  ensureTrack(G.s);
  const carG = Math.floor(G.s / DS);
  integrate(carG, carG + VIEW + 2);
  updateFeatures(G.s);
  spawnObjects(carG + VIEW);
  const cg = carGeom();
  const Ox = cg.X, Oz = cg.Z;             // floating origin = the car
  const g0 = carG - BEHIND, vBase = Math.floor((g0 * DS) / 240) * 240;
  fillRibbon(R_ASPH, g0, Ox, Oz, (w) => -w / 2, (w) => w / 2, vBase);
  fillRibbon(R_SHL, g0, Ox, Oz, (w) => -w / 2 - SHOULDER, (w) => -w / 2 + 0.02, vBase);
  fillRibbon(R_SHR, g0, Ox, Oz, (w) => w / 2 - 0.02, (w) => w / 2 + SHOULDER, vBase);
  fillRibbon(R_LL, g0, Ox, Oz, (w) => -w / 2 + 0.16, (w) => -w / 2 + 0.32, vBase);
  fillRibbon(R_LR, g0, Ox, Oz, (w) => w / 2 - 0.32, (w) => w / 2 - 0.16, vBase);
  fillRibbon(R_C, g0, Ox, Oz, () => -0.07, () => 0.07, vBase);
  placeObjects(Ox, Oz, carG);
  // car
  const heading = cg.th + G.yaw;
  car.position.set(0, 0, 0);
  car.rotation.set(0, -heading, 0);
  car.rotation.z = clamp(-G.latV * 0.012, -0.06, 0.06);
  const spin = (G.v * dt) / 0.34; car.wheels.forEach((w) => (w.children[0].rotation.x -= spin, w.children[1].rotation.x -= spin));
  cabin.visible = S.cam !== 'driver';
  // camera
  const fx = Math.sin(heading), fz = -Math.cos(heading);
  if (!camInit) { camHead = heading; camInit = true; }
  camHead = lerp(camHead, cg.th + G.yaw * 0.45, 1 - Math.exp(-dt * 5));
  const cfx = Math.sin(camHead), cfz = -Math.cos(camHead);
  if (S.cam === 'driver') {
    camera.position.set(fx * 0.1 - Math.cos(heading) * 0.36, 1.18, fz * 0.1 - Math.sin(heading) * 0.36);
    camera.lookAt(fx * 30, 0.9, fz * 30);
  } else {
    const back = 6.4 + G.v * 0.03;
    camPos.set(-cfx * back, 2.35 + G.v * 0.012, -cfz * back);
    camera.position.copy(camPos);
    camera.lookAt(cfx * 12, 0.9, cfz * 12);
  }
  if (G.state === 'play' && G.off > 0) { camera.position.x += rand(-0.04, 0.04); camera.position.y += rand(-0.03, 0.03); }
  sky.position.copy(camera.position); stars.position.copy(camera.position);
  mountains.position.set(camera.position.x, 0, camera.position.z);
  // ground snapped to texture period so it never slides
  const gx = Math.round(Ox / GSNAP) * GSNAP, gz = Math.round(Oz / GSNAP) * GSNAP;
  ground.position.set(gx - Ox, 0, gz - Oz);
  // lights follow the car
  const sd = skyMat.uniforms.sunDir.value;
  sun.position.set(sd.x * 40, sd.y * 40, sd.z * 40); sun.target.position.set(0, 0, 0);
  if (sd.y < 0.3) sun.position.set(sd.x * 40, 14, sd.z * 40);
  headL.position.set(fx * 2.1, 0.75, fz * 2.1); headL.target.position.set(fx * 40, 0, fz * 40);
  // rain
  if (rain.visible) {
    const fall = 26 * dt, mv = G.v * dt;
    for (let i = 0; i < RAIN; i++) {
      const d = drops[i]; d[1] -= fall; d[2] += mv;
      if (d[1] < 0 || d[2] > 12) { d[0] = rand(-40, 40); d[1] = rand(14, 28); d[2] = rand(-80, 0); }
      // drop coordinates are in car-local space (z forward = -)
      const lx = d[0], lz = d[2], wx = Math.cos(heading) * lx - Math.sin(heading) * lz, wz = Math.sin(heading) * lx + Math.cos(heading) * lz;
      const o = i * 6; rainPos[o] = wx; rainPos[o + 1] = d[1]; rainPos[o + 2] = wz;
      rainPos[o + 3] = wx; rainPos[o + 4] = d[1] + 0.7; rainPos[o + 5] = wz + 0.25;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
}

// ---------------- UI ----------------
function show(id) { ['menu', 'pause', 'over'].forEach((p) => $(p).classList.toggle('hidden', p !== id)); }
function paintSegs() {
  document.querySelectorAll('.seg').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(S[seg.dataset.k]) === b.dataset.v)));
  $('bestMenu').textContent = getBest().toLocaleString('he-IL');
  $('muteBtn').textContent = S.mute ? '🔇' : '🔊';
}
document.querySelectorAll('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const k = seg.dataset.k, v = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v;
  S[k] = v; save(); paintSegs(); Audio.blip(520, 0.06, 'triangle', 0.15);
  if (k === 'mode') applyMode();
  if (k === 'cam') resize();
  if (k === 'music') Audio.setMusic(!!v);
  if (k === 'turns' || k === 'speed') newRun('menu');
}));
function start() {
  Audio.init(); newRun('count'); show(null);
  $('hud').classList.remove('hidden'); $('pauseBtn').classList.remove('hidden'); $('hint').classList.remove('hidden'); $('steer').classList.remove('hidden');
  let n = 3; const c = $('count'); c.classList.remove('hidden');
  const tick = () => {
    if (G.state !== 'count') return;
    c.textContent = n > 0 ? n : 'סע!'; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    Audio.blip(n > 0 ? 440 : 880, n > 0 ? 0.15 : 0.35, 'square', 0.22);
    if (n === 0) { G.state = 'play'; setTimeout(() => c.classList.add('hidden'), 700); setTimeout(() => $('hint').classList.add('hidden'), 4500); return; }
    n--; setTimeout(tick, 800);
  };
  tick();
}
function toMenu() { newRun('menu'); show('menu'); paintSegs(); $('hud').classList.add('hidden'); $('pauseBtn').classList.add('hidden'); $('count').classList.add('hidden'); $('hint').classList.add('hidden'); $('steer').classList.add('hidden'); }
function pause() { if (G.state !== 'play') return; G.state = 'pause'; show('pause'); Audio.drive(0, false, false); }
function resume() { if (G.state !== 'pause') return; show(null); G.state = 'play'; Audio.init(); }
$('startBtn').onclick = start; $('againBtn').onclick = start;
$('oMenuBtn').onclick = toMenu; $('pMenuBtn').onclick = toMenu;
$('resumeBtn').onclick = resume;
$('pauseBtn').onclick = () => (G.state === 'pause' ? resume() : pause());
$('homeBtn').onclick = () => { location.href = '/'; };
$('muteBtn').onclick = () => { S.mute = S.mute ? 0 : 1; save(); paintSegs(); Audio.init(); Audio.setMute(S.mute); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---- steering input: drag turns a wheel (held while dragging, eases back after); quick tap on a side = small nudge ----
// dx in CSS px. Used by pointer drags and by the Android Auto app bridge (v2.3+), which forwards raw scroll deltas.
function steerInput(dx) {
  if (!isFinite(dx) || !dx) return;
  const full = WHEEL_FULL * Math.max(320, window.innerWidth) / SENS[S.sens];
  // reversing direction snaps through centre so corrections feel immediate
  if (wheel && Math.sign(dx) !== Math.sign(wheel) && Math.abs(dx) > 2) wheel *= 0.35;
  wheel = clamp(wheel + dx / full, -1, 1);
  wheelT = time;
}
window.EndlessRoadInput = window.AAInput = {
  v: 1,
  steer(dx) { if (G.state === 'play' || G.state === 'count') steerInput(+dx); return G.state; },
  end() { wheelHeld = false; wheelT = Math.min(wheelT, time); return true; },
  tap(x) { if (G.state === 'play') { nudge += (x < window.innerWidth / 2 ? -1 : 1) * 1.3; return true; } return false; },
  get wheel() { return wheel; },
};
// Works with the Android Auto app (its drags arrive as touch drags from the screen centre, taps as taps).
let ptr = null;
const isUI = (el) => el.closest && el.closest('button,.panel');
window.addEventListener('pointerdown', (e) => {
  if (isUI(e.target)) return;
  ptr = { id: e.pointerId, x: e.clientX, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false, moves: 0 };
  wheelHeld = e.pointerType !== 'mouse' || e.buttons > 0;
}, { passive: true });
window.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x; ptr.x = e.clientX;
  if (Math.abs(e.clientX - ptr.x0) + Math.abs(e.clientY - ptr.y0) > 10) ptr.moved = true;
  ptr.moves++;
  if (G.state === 'play' || G.state === 'count') steerInput(dx);
}, { passive: true });
const endPtr = (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  // A tap (no movement at all) on a side = small nudge. Tiny synthetic drags are steering, not taps.
  if (!ptr.moves && !ptr.moved && performance.now() - ptr.t < 350 && G.state === 'play') nudge += (e.clientX < window.innerWidth / 2 ? -1 : 1) * 1.3;
  ptr = null; wheelHeld = false; wheelT = time;
};
window.addEventListener('pointerup', endPtr); window.addEventListener('pointercancel', endPtr);
['touchmove', 'touchstart'].forEach((t) => document.addEventListener(t, (e) => { if (!isUI(e.target)) e.preventDefault(); }, { passive: false }));
document.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = 1;
  if (e.code === 'Space' || e.code === 'KeyP' || e.code === 'Escape') { G.state === 'play' ? pause() : resume(); e.preventDefault(); }
  if (e.code === 'Enter' && (G.state === 'menu' || G.state === 'over')) start();
  if (e.code === 'KeyM') $('muteBtn').onclick();
  keyDir = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
});
window.addEventListener('keyup', (e) => { keys[e.code] = 0; keyDir = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0); });

// ---------------- main loop with adaptive resolution ----------------
let last = performance.now(), acc = 0, frames = 0, fpsT = 0, fps = 60;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  physics(dt);
  { const sw = $('steer').firstChild, p = Math.abs(wheel) * 50; sw.style.width = p.toFixed(1) + '%'; sw.style.left = (wheel < 0 ? 50 - p : 50).toFixed(1) + '%'; }
  if (G.state !== 'pause') updateScene(dt);
  if (G.state === 'play' || G.state === 'crash') {
    $('hDist').textContent = score().toLocaleString('he-IL');
    $('hSpeed').textContent = Math.round(G.v * 3.6);
    $('hTime').textContent = fmtT(G.t);
  }
  if (popT && time > popT) { $('popup').classList.remove('on'); popT = 0; }
  renderer.render(scene, camera);
  frames++; fpsT += dt;
  if (fpsT > 1.5) {
    fps = frames / fpsT; frames = 0; fpsT = 0;
    if (!G.fixedRes) {
      if (fps < 45 && resScale > 0.5) { resScale = Math.max(0.5, resScale - 0.15); resize(); }
      else if (fps > 58 && resScale < 1) { resScale = Math.min(1, resScale + 0.1); resize(); }
    }
  }
  requestAnimationFrame(loop);
}
// test / debug hooks
window.__road = { G, S, R_ASPH, R_LL, T, camera, scene, ground, get fps() { return fps; }, get res() { return resScale; }, start, pause, resume, toMenu,
  steer(px) { steerInput(px); }, get wheel() { return wheel; }, get time() { return time; }, tick(n, dt = 1 / 60) { for (let i = 0; i < n; i++) { time += dt; physics(dt); updateScene(dt); } renderer.render(scene, camera); } };
if (qs.has('fixedres')) G.fixedRes = true;

applyMode(); newRun('menu'); paintSegs(); resize();
if (qs.has('autostart')) { start(); }
requestAnimationFrame((t) => { last = t; loop(t); });
