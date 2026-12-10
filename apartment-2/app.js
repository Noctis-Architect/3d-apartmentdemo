import * as THREE from 'three';
import { RoomEnvironment } from '../lib/three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, mergeVertices } from '../lib/three/addons/utils/BufferGeometryUtils.js';
import { OrbitControls } from '../lib/three/addons/controls/OrbitControls.js';
import { GLTFLoader } from '../lib/three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/three/addons/loaders/RGBELoader.js';
import { KTX2Loader } from '../lib/three/addons/loaders/KTX2Loader.js';

// ───────────────────────── plan scale ─────────────────────────
// All plan coordinates below are pixels measured on plan.webp (1485×2000) in this folder.
// Outer walls: x 195→936 (9.50 m), y 245→1750 (19.30 m)  →  78 px per metre.
const S = 78, OX = 195, OZ = 245;
const X = p => (p - OX) / S, Z = p => (p - OZ) / S;
const H = 3.0;          // ceiling height
const DOOR_H = 2.15;
const PARAPET = H + 0.45;
const isTouch = matchMedia('(pointer:coarse)').matches;
if (isTouch) document.body.classList.add('touch');

// ───────────────────────── renderer ─────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// ───────── quality tier: picked from the GPU / device, overridable with ?q=low|medium|high (remembered) ─────────
const GPU = (() => { try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; } catch { return ''; } })();
const QUAL = (() => {
  const q = new URLSearchParams(location.search).get('q') || localStorage.getItem('apt2-quality');
  if (['low', 'medium', 'high'].includes(q)) return q;
  if (/llvmpipe|swiftshader|software|microsoft basic/i.test(GPU)) return 'low';
  if (isTouch || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4) return 'low';
  if (/intel|mali|adreno|powervr|vivante/i.test(GPU)) return 'medium';
  return 'high';
})();
// pr = render resolution relative to the screen: high renders above the screen's own resolution (super-sampling →
// clean edges, sharp texture detail), low renders slightly below it (fast on integrated GPUs / old phones)
const TQ = { low: { pr: .8, shadow: 1024, tex: '1k', ao: '2k', aniso: 2 }, medium: { pr: 1, shadow: 2048, tex: '1k', ao: '2k', aniso: 8 }, high: { pr: 1.6, shadow: 4096, tex: '2k', ao: '4k', aniso: 16 } }[QUAL];
let pixelRatio = Math.min(2.5, Math.min(devicePixelRatio, QUAL === 'high' ? 3 : 1.5) * TQ.pr);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = QUAL === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;   // everything is static → bake shadow maps once
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 2000);
camera.rotation.order = 'YXZ';

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

// ───────────────────────── seeded random ─────────────────────────
let seed = 7;
const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ───────────────────────── procedural textures ─────────────────────────
const maxAniso = Math.min(TQ.aniso, renderer.capabilities.getMaxAnisotropy());
function canvasTex(size, draw, metres, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  if (metres) t.repeat.set(1 / metres, 1 / metres);
  return t;
}
function marble(base, vein, grout) {
  return (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      const x = R() * s, y = R() * s, r = 40 + R() * 180;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const v = R() > .5 ? 255 : 0;
      gr.addColorStop(0, `rgba(${v},${v},${v},${0.03 + R() * 0.05})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let i = 0; i < 22; i++) {
      let x = R() * s, y = R() * s, a = R() * Math.PI * 2;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 90; k++) { a += (R() - .5) * .45; x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y); }
      g.strokeStyle = vein.replace('A', (0.06 + R() * 0.3).toFixed(2)); g.lineWidth = .4 + R() * 2.4; g.stroke();
    }
    if (grout) {
      g.fillStyle = grout;
      for (const k of [0, s / 2]) { g.fillRect(k - 1, 0, 2, s); g.fillRect(0, k - 1, s, 2); }
    }
  };
}
function woodDraw(tint) {
  return (g, s) => {
    const rows = 8, rh = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -R() * 600;
      while (x < s) {
        const len = 380 + R() * 520;
        const b = [tint[0] + (R() - .5) * 26, tint[1] + (R() - .5) * 22, tint[2] + (R() - .5) * 18].map(v => v | 0);
        g.fillStyle = `rgb(${b})`; g.fillRect(x, r * rh, len, rh);
        for (let k = 0; k < 30; k++) {
          g.strokeStyle = `rgba(${b[0] - 55},${b[1] - 48},${b[2] - 38},${0.08 + R() * 0.22})`;
          g.lineWidth = .5 + R() * 1.5;
          const yy = r * rh + R() * rh, amp = R() * 2.5, ph = R() * 9;
          g.beginPath(); g.moveTo(x, yy);
          for (let xx = x; xx <= x + len; xx += 30) g.lineTo(xx, yy + Math.sin(xx * 0.012 + ph) * amp);
          g.stroke();
        }
        g.fillStyle = 'rgba(30,18,10,.45)'; g.fillRect(x, r * rh, 2, rh);
        x += len;
      }
      g.fillStyle = 'rgba(30,18,10,.4)'; g.fillRect(0, r * rh, s, 2);
    }
  };
}
function tileDraw(base, grout, n, noise = 0.04) {
  return (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${R() > .5 ? 255 : 0},${R() > .5 ? 255 : 0},${R() > .5 ? 255 : 0},${R() * noise})`; g.fillRect(R() * s, R() * s, 2, 2); }
    g.fillStyle = grout; const st = s / n;
    for (let i = 0; i < n; i++) { g.fillRect(i * st - 1.5, 0, 3, s); g.fillRect(0, i * st - 1.5, s, 3); }
  };
}
const pebbleDraw = (g, s) => {
  g.fillStyle = '#8e8a82'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    const x = R() * s, y = R() * s, r = 5 + R() * 13, c = 150 + R() * 90 | 0;
    g.fillStyle = `rgb(${c},${c - 6},${c - 14})`; g.beginPath(); g.ellipse(x, y, r, r * (.6 + R() * .4), R() * 3, 0, 7); g.fill();
  }
};
const rugDraw = (g, s) => {
  const c = s / 2;
  g.fillStyle = '#d9cfbf'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 20000; i++) { const v = R() > .5 ? 255 : 60; g.fillStyle = `rgba(${v},${v},${v - 10},${R() * .05})`; g.fillRect(R() * s, R() * s, 2, 2); }
  const ring = (r, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); };
  ring(c * .965, 18, '#9c8a72'); ring(c * .9, 2, '#9c8a72');
};
const aoTex = canvasTex(8, (g, s) => {
  // used along wall/furniture bases: dark at v=0 → clear at v=1
  const c = g.canvas; c.height = 128; const gr = g.createLinearGradient(0, 128, 0, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(.35, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
}, 0, false);
aoTex.wrapS = aoTex.wrapT = THREE.ClampToEdgeWrapping; aoTex.repeat.set(1, 1);

// ───────────────────────── materials ─────────────────────────
const MATS = [];
function withMaps(m, p) { if (p.__pbr) p.__pbr(m); return m; }
function strip(p) { const q = { ...p }; delete q.__pbr; return q; }
function matP(p, env = 0.7) { const m = new THREE.MeshPhysicalMaterial(strip(p)); m.envMapIntensity = env; m.userData.env = env; MATS.push(m); return withMaps(m, p); }
function mat(p, env = 0.7) { const m = new THREE.MeshStandardMaterial(strip(p)); m.envMapIntensity = env; m.userData.env = env; MATS.push(m); return withMaps(m, p); }
const loader = new THREE.TextureLoader();
function tx(file, metres, srgb = true) {
  const t = loader.load('../tex/' + file, () => { dirty = 3; renderer.shadowMap.needsUpdate = true; });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso; t.repeat.set(1 / metres, 1 / metres); return t;
}
const T = {
  rug: canvasTex(1024, rugDraw, 0),
};
// Poly Haven (CC0) PBR sets in assets/tex/<1k|2k>/: diffuse, OpenGL normal, ARM (AO / roughness / metal; roughness = green)
const texDone = () => { dirty = 3; renderer.shadowMap.needsUpdate = true; };
// Textures are KTX2 (Basis Universal): they stay compressed on the GPU, ~4–8× less video memory than JPG.
const ktx2 = new KTX2Loader().setTranscoderPath('../lib/three/addons/libs/basis/').detectSupport(renderer);
const ktxCache = {};
function ktx(path) { return ktxCache[path] ||= new Promise(res => ktx2.load(path, res, undefined, () => res(null))); }
function pbr(id, metres, o = {}) {
  // maps arrive asynchronously; the material factory hands itself to __pbr
  return {
    roughness: o.rough ?? 1,
    __pbr: m => {
      const maps = [['normalMap', 'nor_gl'], ['roughnessMap', 'arm']]; if (o.diff !== false) maps.push(['map', 'diff']);
      for (const [slot, kind] of maps) ktx(`assets/tex/${TQ.tex}/${id}_${kind}.ktx2`).then(src => {
        if (!src) return;
        const t = src.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
        t.repeat.set(1 / metres, 1 / metres); if (o.rot) t.rotation = o.rot;
        if (slot === 'map') t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true; for (const mm of [m, ...(m.userData.clones || [])]) { mm[slot] = t; mm.needsUpdate = true; } texDone();
      });
    },
  };
}
const NS = v => new THREE.Vector2(v, v);
const M = {
  wall: mat({ color: 0xf1eee8, ...pbr('plastered_wall_04', 2.4, { diff: false, rough: 1 }), normalScale: NS(.35) }, .65),
  wallExt: mat({ color: 0xe8e0d3, roughness: .95, normalMap: tx('painted_plaster_wall_nor_gl_1k.jpg', 2.5, false), normalScale: NS(.6) }, .5),
  ceil: mat({ color: 0xf8f6f2, roughness: .95 }, .6),
  skirt: mat({ color: 0xeae5dd, roughness: .45 }, .6),
  marble: mat({ ...pbr('marble_01', 1.5, { rough: .9 }), normalScale: NS(.5) }, .9),
  marbleDark: mat({ map: tx('marble_01_diff_2k.jpg', 1.3), color: 0x5a5650, roughness: .18 }, .9),
  quartz: matP({ map: canvasTex(1024, (g, s) => {
    g.fillStyle = '#f0eee9'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 26000; i++) { const c = R(); g.fillStyle = c < .5 ? `rgba(160,152,140,${R() * .35})` : c < .8 ? `rgba(255,255,255,${R() * .5})` : `rgba(110,104,96,${R() * .3})`; const r = .6 + R() * 1.6; g.fillRect(R() * s, R() * s, r, r); }
    for (let i = 0; i < 6; i++) { let x = R() * s, y = R() * s, a = R() * 6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 60; k++) { a += (R() - .5) * .3; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); } g.strokeStyle = 'rgba(150,142,132,.12)'; g.lineWidth = 1 + R() * 2; g.stroke(); }
  }, 0.9), roughness: .22, clearcoat: .6, clearcoatRoughness: .08 }, .9),
  oak: mat({ ...pbr('herringbone_parquet', 2.6), normalScale: NS(.8) }, .7),
  walnut: matP({ ...pbr('walnut_veneer', 1.8, { rough: .8 }), color: 0xc9bdb0, normalScale: NS(.4), clearcoat: .3, clearcoatRoughness: .35 }, .7),
  walnutV: matP({ ...pbr('walnut_veneer', 1.8, { rough: .8, rot: Math.PI / 2 }), color: 0xc9bdb0, normalScale: NS(.4), clearcoat: .3, clearcoatRoughness: .35 }, .7),
  veneer: mat({ ...pbr('white_oak_veneer', .5, { rough: .8 }) }, .7),
  tile: mat({ ...pbr('floor_tiles_06', 3.0, { rough: .8 }), normalScale: NS(.7) }, .9),
  wallTile: mat({ ...pbr('long_white_tiles', 1.27, { rough: .5 }), normalScale: NS(.6) }, .9),
  darkTile: mat({ map: tx('marble_01_diff_2k.jpg', .8), color: 0x5e5a55, roughness: .3 }, .9),
  pave: mat({ ...pbr('patterned_paving', 2.0) }, .5),
  pebble: mat({ map: tx('gravel_floor_diff_1k.jpg', 1.4), roughness: .95 }, .5),
  grass: mat({ map: tx('aerial_grass_rock_diff_1k.jpg', 7), color: 0xa9c98a, roughness: 1 }, .4),
  glass: mat({ color: 0xbcd3dc, roughness: .04, metalness: 0, transparent: true, opacity: .14, depthWrite: false }, 1.6),
  frame: mat({ color: 0x2b2b2d, roughness: .4, metalness: .6 }, .8),
  cab: matP({ color: 0xd8d1c6, roughness: .42, clearcoat: .55, clearcoatRoughness: .22, normalMap: tx('painted_plaster_wall_nor_gl_1k.jpg', .5, false), normalScale: NS(.06) }, .75),   // lacquered MDF, warm greige
  cabDark: mat({ color: 0x2f2c29, roughness: .5 }, .7),
  steel: mat({ color: 0xc9c9c9, roughness: .25, metalness: 1 }, 1),
  brass: mat({ color: 0xb8975e, roughness: .35, metalness: 1 }, 1),
  black: mat({ color: 0x151515, roughness: .3 }, .8),
  blackGlass: mat({ color: 0x0b0b0c, roughness: .06 }, 1.2),
  ceramic: mat({ color: 0xf6f6f4, roughness: .1 }, 1),
  water: mat({ color: 0x8fbccc, roughness: .02, transparent: true, opacity: .6 }, 1.4),
  mirror: mat({ color: 0xdfe6ea, roughness: .02, metalness: 1 }, 1.4),
  door: matP({ color: 0xf0ebe3, roughness: .4, clearcoat: .45, clearcoatRoughness: .25, normalMap: tx('painted_plaster_wall_nor_gl_1k.jpg', .5, false), normalScale: NS(.05) }, .75),
  fireDoor: mat({ color: 0x6d7072, roughness: .45, metalness: .5 }, .8),
  doorEntry: mat({ map: tx('dark_wood_diff_1k.jpg', 1.0), color: 0xb9b3aa, roughness: .4 }, .7),
  fabric: mat({ color: 0xe4ddd1, ...pbr('rough_linen', .45, { diff: false }), normalScale: NS(1) }, .5),
  linen: mat({ color: 0xf3f0ea, ...pbr('rough_linen', .6, { diff: false }), normalScale: NS(.6) }, .5),
  beige: mat({ color: 0xc9b9a0, roughness: 1, normalMap: tx('hessian_230_nor_gl_1k.jpg', .35, false), normalScale: NS(.8) }, .5),
  sage: mat({ color: 0x8c9884, roughness: 1, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .3, false) }, .5),
  navy: mat({ color: 0x34405a, roughness: 1, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .3, false) }, .5),
  velvet: mat({ color: 0x8a7a6a, ...pbr('velour_velvet', .4, { diff: false }), normalScale: NS(.8) }, .5),
  leather: mat({ map: tx('fabric_leather_02_diff_1k.jpg', .8), normalMap: tx('fabric_leather_02_nor_gl_1k.jpg', .8, false), roughness: .55 }, .6),
  rug: mat({ map: T.rug, roughness: 1, normalMap: tx('hessian_230_nor_gl_1k.jpg', .25, false), normalScale: NS(1.2) }, .4),
  leaf: mat({ color: 0x41602f, roughness: .6, side: THREE.DoubleSide }, .5),
  cypress: mat({ color: 0x2f4527, roughness: .9, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .5, false), normalScale: NS(2) }, .4),
  pot: mat({ color: 0xcfc8bd, roughness: .8 }, .6),
  trunk: mat({ color: 0x5a4636, roughness: 1 }, .4),
};
const EMIS = [];
function glow(color, k) { const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: k }); m.userData.k = k; EMIS.push(m); return m; }
const G = { down: glow(0xfff3e0, 2.2), led: glow(0xffd9a8, 3.0), lamp: glow(0xffe2b8, 1.6) };
const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false });

// ───────────────────────── geometry buckets (merged per material) ─────────────────────────
const groups = { base: new THREE.Group(), ceil: new THREE.Group(), stage: new THREE.Group(), ext: new THREE.Group() };
Object.values(groups).forEach(g => scene.add(g));
const buckets = new Map();
const floorMeshes = [];
function add(gn, m, geo, o = {}) {
  const key = gn + m.uuid + (o.cast === false ? 0 : 1) + (o.floor ? 'f' : '') + (o.nobake ? 'n' : '');
  if (!buckets.has(key)) buckets.set(key, { gn, m, o, geos: [] });
  buckets.get(key).geos.push(geo.index ? geo : geo);
}
function worldUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  if (!uv) return g;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    if (ny > .5) uv.setXY(i, p.getX(i), -p.getZ(i));
    else if (nx > .5) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}
function box(gn, m, x1, y1, z1, x2, y2, z2, o) {
  [x1, x2] = [Math.min(x1, x2), Math.max(x1, x2)]; [z1, z2] = [Math.min(z1, z2), Math.max(z1, z2)];
  const g = new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1);
  g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  add(gn, m, worldUV(g), o);
}
const pbox = (gn, m, a, b, c, d, y1, y2, o) => box(gn, m, X(a), y1, Z(b), X(c), y2, Z(d), o);
function put(gn, m, geo, x, y, z, ry = 0, o) { geo.rotateY(ry); geo.translate(x, y, z); add(gn, m, o?.uv ? worldUV(geo) : geo, o); }
function seg(gn, m, x1, z1, x2, z2, y, w, h) {
  const len = Math.hypot(x2 - x1, z2 - z1), g = new THREE.BoxGeometry(len, h, w);
  g.rotateY(-Math.atan2(z2 - z1, x2 - x1)); g.translate((x1 + x2) / 2, y, (z1 + z2) / 2); add(gn, m, g, { cast: false });
}
const bakeMeshes = [];       // static, opaque architecture that receives the baked ambient occlusion
function flush() {
  for (const b of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(b.geos, false), b.m);
    if ((b.gn === 'base' || b.gn === 'ceil') && !b.o.nobake && !b.m.transparent && !EMIS.includes(b.m) && b.m !== aoMat) { mesh.name = 'bk' + bakeMeshes.length; bakeMeshes.push(mesh); }
    mesh.castShadow = b.o.cast !== false && !b.m.transparent; mesh.receiveShadow = true;
    if (b.o.floor) floorMeshes.push(mesh);
    groups[b.gn].add(mesh);
  }
  buckets.clear();
}

// collision rectangles (metres)
const solids = [];
const stageSolids = [];
let staging = false;
const cur = () => staging ? 'stage' : 'base';
const solidM = (x1, z1, x2, z2, tag, y1 = 0, y2 = H) => { const o = { x1: Math.min(x1, x2), z1: Math.min(z1, z2), x2: Math.max(x1, x2), z2: Math.max(z1, z2), tag, y1, y2 }; solids.push(o); if (staging) stageSolids.push(o); return o; };
const solidP = (a, b, c, d, tag) => solidM(X(a), Z(b), X(c), Z(d), tag);

// soft contact-shadow strips (fake ambient occlusion) around a footprint
const aoGeos = { base: [], stage: [] }, aoCeil = [];
function aoRect(x1, z1, x2, z2, w = .28, y = .006, gn = cur(), down = false) {
  const sides = [
    [(x1 + x2) / 2, z1 - w / 2, x2 - x1, 0],          // north side, dark edge toward +z (the object)
    [(x1 + x2) / 2, z2 + w / 2, x2 - x1, Math.PI],
    [x1 - w / 2, (z1 + z2) / 2, z2 - z1, Math.PI / 2],
    [x2 + w / 2, (z1 + z2) / 2, z2 - z1, -Math.PI / 2],
  ];
  for (const [cx, cz, len, ry] of sides) {
    const g = new THREE.PlaneGeometry(len, w);
    g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
    if (down) g.rotateY(Math.PI); // keep the dark edge on the object side when facing down
    g.rotateY(ry); g.translate(cx, y, cz);
    (down ? aoCeil : aoGeos[gn]).push(g);
  }
}

// ───────────────────────── building elements ─────────────────────────
function wall(a, b, c, d, top = H, m = M.wall) {
  pbox('base', m, a, b, c, d, 0, top);
  // skirting board hugging every face
  box('base', M.skirt, X(a) - .012, 0, Z(b) - .012, X(c) + .012, .085, Z(d) + .012);
  solidP(a, b, c, d, 'wall');
  aoRect(X(a), Z(b), X(c), Z(d), .3);
  aoRect(X(a), Z(b), X(c), Z(d), .22, H - .004, 'base', true);
}
function extWall(a, b, c, d) {
  pbox('base', M.wall, a, b, c, d, 0, H);
  pbox('base', M.wallExt, a, b, c, d, H, PARAPET);
  box('base', M.skirt, X(a) - .012, 0, Z(b) - .012, X(c) + .012, .085, Z(d) + .012);
  solidP(a, b, c, d, 'wall');
  aoRect(X(a), Z(b), X(c), Z(d), .3);
  aoRect(X(a), Z(b), X(c), Z(d), .22, H - .004, 'base', true);
}
function win(a, b, c, d, sill, head, ext = false) {
  const x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d), along = (x2 - x1) > (z2 - z1);
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, len = along ? x2 - x1 : z2 - z1;
  if (sill > .01) {
    box('base', M.wall, x1, 0, z1, x2, sill, z2);
    box('base', M.quartz, along ? x1 : x1 - .04, sill, along ? z1 - .04 : z1, along ? x2 : x2 + .04, sill + .03, along ? z2 + .04 : z2);
  }
  box('base', ext ? M.wall : M.wall, x1, head, z1, x2, H, z2);
  if (ext) box('base', M.wallExt, x1, H, z1, x2, PARAPET, z2);
  const y0 = sill > .01 ? sill + .03 : 0, t = .012, fd = .07, fw = .05;
  if (along) box('base', M.glass, x1, y0, cz - t, x2, head, cz + t, { cast: false });
  else box('base', M.glass, cx - t, y0, z1, cx + t, head, z2, { cast: false });
  const rail = (y1, y2) => along ? box('base', M.frame, x1, y1, cz - fd / 2, x2, y2, cz + fd / 2) : box('base', M.frame, cx - fd / 2, y1, z1, cx + fd / 2, y2, z2);
  rail(y0, y0 + fw); rail(head - fw, head);
  const n = Math.max(1, Math.round(len / 1.25));
  for (let i = 0; i <= n; i++) {
    const p = (along ? x1 : z1) + len * i / n, q1 = p - (i === 0 ? 0 : i === n ? fw : fw / 2), q2 = q1 + fw;
    if (along) box('base', M.frame, q1, y0, cz - fd / 2, q2, head, cz + fd / 2);
    else box('base', M.frame, cx - fd / 2, y0, q1, cx + fd / 2, head, q2);
  }
  solidM(x1, z1, x2, z2, 'win');
}
// ───────── openable leaves: room doors, cabinet and wardrobe doors ─────────
const leaves = [], clickable = [];
const SLOTS = [];   // places where a downloaded model replaces a placeholder
function leaf(o) {
  // o.hx/hz hinge (world), o.dir = closed direction hinge→free edge, o.out = side it swings to
  const { hx, hz, y0, w, h, th, dir, out, mat: lm, maxA = Math.PI / 2, open = 0, inset = 1, gn = 'base' } = o;
  const pivot = new THREE.Group(); pivot.position.set(hx, y0, hz);
  const base = Math.atan2(-dir[1], dir[0]);
  const zs = (Math.sin(base) * out[0] + Math.cos(base) * out[1]) > 0 ? 1 : -1;
  const L = { pivot, base, sign: -zs, ang: open, target: open, maxA, maxA0: maxA, hx, hz, w, th, dir, out, room: !!o.room };
  const g = softGeo(w, h, th, o.room ? .006 : .004); g.translate(w / 2, h / 2, inset * zs * th / 2);
  L.y0 = y0; L.h = h;
  if (o.room) for (const gy of [h * .36, h * .72]) for (const sd of [-1, 1]) {   // two routed grooves on each face
    const gr = new THREE.Mesh(new THREE.BoxGeometry(w - .16, .006, .004), M.cabDark); gr.position.set(w / 2, gy, inset * zs * th / 2 + sd * th / 2); pivot.add(gr);
  }
  const leafMesh = new THREE.Mesh(g, lm); leafMesh.castShadow = leafMesh.receiveShadow = true; pivot.add(leafMesh);
  const tag = m => { m.userData.leaf = L; clickable.push(m); };
  tag(leafMesh);
  const hm = o.handleMat || M.steel;
  if (o.room) {                                   // lever handles on both faces
    for (const sd of [-1, 1]) {
      const hg = new THREE.Mesh(new THREE.BoxGeometry(.13, .018, .018), hm); hg.position.set(w - .12, 1.02 - y0, inset * zs * th / 2 + sd * (th / 2 + .03)); pivot.add(hg); tag(hg);
      const rg = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .03, 16).rotateX(Math.PI / 2), hm); rg.position.set(w - .07, 1.02 - y0, inset * zs * th / 2 + sd * (th / 2 + .015)); pivot.add(rg); tag(rg);
    }
  } else if (o.handle) {                          // slim vertical pull near the free edge
    const hl = o.handle.len, hg = new THREE.Mesh(new THREE.BoxGeometry(.012, hl, .012), hm);
    hg.position.set(w - .04, o.handle.y, zs * (th + .02)); pivot.add(hg); tag(hg);
    for (const e of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(.01, .01, .02), hm); st.position.set(w - .04, o.handle.y + e * (hl / 2 - .02), zs * (th + .01)); pivot.add(st); }
  }
  pivot.rotation.y = base + L.sign * L.ang;
  groups[gn].add(pivot);
  if (o.room) { L.solid = solidM(0, 0, 0, 0, 'door'); leafSolid(L); }
  leaves.push(L);
  return L;
}
// sample points across a leaf at angle a (free edge + body), used for collisions
function leafPts(L, a) {
  const c = Math.cos(a), sn = Math.sin(a), pts = [];
  for (const t of [.25, .5, .75, 1]) {
    const dx = (L.dir[0] * c + L.out[0] * sn) * L.w * t, dz = (L.dir[1] * c + L.out[1] * sn) * L.w * t;
    pts.push([L.hx + dx + L.out[0] * Math.cos(a) * L.th * 0, L.hz + dz]);
  }
  return pts;
}
function hitsStatic(L, a) {
  const pts = leafPts(L, a), ly1 = L.y0, ly2 = L.y0 + L.h;
  for (const s of solids) {
    if (s.off || s === L.solid || s.tag === 'door') continue;
    if (s.y2 <= ly1 + .01 || s.y1 >= ly2 - .01) continue;                      // different height band
    if (L.hx >= s.x1 - .02 && L.hx <= s.x2 + .02 && L.hz >= s.z1 - .02 && L.hz <= s.z2 + .02) continue; // its own carcass / jamb
    for (const [x, z] of pts) if (x > s.x1 + .005 && x < s.x2 - .005 && z > s.z1 + .005 && z < s.z2 - .005) return true;
  }
  return false;
}
function hitsLeaves(L, a) {      // another open leaf already in the way (e.g. corner cabinets)
  if (L.slide) return false;
  const pts = leafPts(L, a);
  for (const K of leaves) {
    if (K === L || K.slide || K.ang < .05 || K.y0 > L.y0 + L.h || K.y0 + K.h < L.y0) continue;
    const kp = leafPts(K, K.ang), kx1 = Math.min(K.hx, kp[3][0]) - .03, kx2 = Math.max(K.hx, kp[3][0]) + .03, kz1 = Math.min(K.hz, kp[3][1]) - .03, kz2 = Math.max(K.hz, kp[3][1]) + .03;
    for (const [x, z] of pts.slice(1)) if (x > kx1 && x < kx2 && z > kz1 && z < kz2) return true;
  }
  return false;
}
function hitsPlayer(L, a) {
  if (doll) return false;
  const r = RAD + .02;
  for (const [x, z] of leafPts(L, a)) if (Math.hypot(x - me.x, z - me.z) < r) return true;
  const c = Math.cos(a), sn = Math.sin(a);   // also the segment's closest point
  const ex = L.hx + (L.dir[0] * c + L.out[0] * sn) * L.w, ez = L.hz + (L.dir[1] * c + L.out[1] * sn) * L.w;
  const vx = ex - L.hx, vz = ez - L.hz, t = Math.max(0, Math.min(1, ((me.x - L.hx) * vx + (me.z - L.hz) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(L.hx + vx * t - me.x, L.hz + vz * t - me.z) < r;
}
// how far each leaf may open before touching a wall, a cabinet or furniture
function computeSwingLimits() {
  for (const L of leaves) {
    if (L.slide) continue;
    let lim = L.maxA0;
    for (let a = .12; a <= L.maxA0 + 1e-6; a += .03) if (hitsStatic(L, a)) { lim = Math.max(.15, a - .05); break; }
    L.maxA = lim;
    if (L.target > lim) L.target = lim;
    if (L.ang > lim) { L.ang = lim; L.pivot.rotation.y = L.base + L.sign * L.ang; leafSolid(L); }
  }
}
function leafSolid(L) {
  if (!L.solid) return;
  const c = Math.cos(L.ang), sn = Math.sin(L.ang);
  const ex = L.hx + (L.dir[0] * c + L.out[0] * sn) * L.w, ez = L.hz + (L.dir[1] * c + L.out[1] * sn) * L.w, t = L.th;
  Object.assign(L.solid, { x1: Math.min(L.hx, ex) - t, z1: Math.min(L.hz, ez) - t, x2: Math.max(L.hx, ex) + t, z2: Math.max(L.hz, ez) + t });
}
function door(a, b, c, d, hinge, swing, o = {}) {
  const h = o.h || DOOR_H, x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d), along = (x2 - x1) > (z2 - z1);
  if (o.ext) { box('base', M.wall, x1, h, z1, x2, H, z2); box('base', M.wallExt, x1, H, z1, x2, PARAPET, z2); }
  else box('base', M.wall, x1, h, z1, x2, H, z2);
  const c0 = .05, e = .018;
  if (along) {
    box('base', M.door, x1, 0, z1 - e, x1 + c0, h, z2 + e); box('base', M.door, x2 - c0, 0, z1 - e, x2, h, z2 + e);
    box('base', M.door, x1, h - c0, z1 - e, x2, h, z2 + e);
  } else {
    box('base', M.door, x1 - e, 0, z1, x2 + e, h, z1 + c0); box('base', M.door, x1 - e, 0, z2 - c0, x2 + e, h, z2);
    box('base', M.door, x1 - e, h - c0, z1, x2 + e, h, z2);
  }
  const L = (along ? x2 - x1 : z2 - z1) - 2 * c0 - .01, th = o.thick || .045, st = hinge === 'start';
  let hx, hz, dir, out;
  if (along) { hx = st ? x1 + c0 : x2 - c0; hz = swing > 0 ? z2 : z1; dir = [st ? 1 : -1, 0]; out = [0, swing]; }
  else { hz = st ? z1 + c0 : z2 - c0; hx = swing > 0 ? x2 : x1; dir = [0, st ? 1 : -1]; out = [swing, 0]; }
  leaf({ hx, hz, y0: .006, w: L, h: h - c0 - .012, th, dir, out, mat: o.mat || M.door, room: true, inset: -1, open: o.closed ? 0 : Math.PI / 2, maxA: Math.PI / 2 });
}


// ───────── furniture builders ─────────
// ───────── furniture builders ─────────
// local frame for a cabinet: u runs along the front, v goes from the front (0) to the back (D)
function cabFrame(x1, z1, x2, z2, face) {
  const along = face === 'n' || face === 's';
  const u1 = along ? x1 : z1, u2 = along ? x2 : z2, D = along ? z2 - z1 : x2 - x1;
  const out = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[face];
  const W = (u, v) => face === 'n' ? [u, z1 + v] : face === 's' ? [u, z2 - v] : face === 'e' ? [x2 - v, u] : [x1 + v, u];
  const B = (gn, m, ua, ub, y1, y2, va, vb, opt) => { const [ax, az] = W(ua, va), [bx, bz] = W(ub, vb); box(gn, m, ax, y1, az, bx, y2, bz, opt); };
  return { along, u1, u2, D, out, W, B };
}
function carcass(gn, outM, inM, x1, y1, z1, x2, y2, z2, face, shelves = []) {
  const f = cabFrame(x1, z1, x2, z2, face), t = .018;
  f.B(gn, inM, f.u1, f.u2, y1, y2, f.D - t, f.D);                 // back
  f.B(gn, outM, f.u1, f.u1 + t, y1, y2, 0, f.D);                  // sides
  f.B(gn, outM, f.u2 - t, f.u2, y1, y2, 0, f.D);
  f.B(gn, inM, f.u1, f.u2, y1, y1 + t, 0, f.D);                   // bottom
  f.B(gn, outM, f.u1, f.u2, y2 - t, y2, 0, f.D);                  // top
  for (const sy of shelves) f.B(gn, inM, f.u1 + t, f.u2 - t, sy, sy + t, .02, f.D - t);
  return f;
}
function doorsOn(f, y1, y2, n, lm, gn, handle, maxA = 1.75) {
  const len = f.u2 - f.u1, gap = .003, dw = len / n;
  for (let i = 0; i < n; i++) {
    const leftHinge = n === 1 || i % 2 === 0;
    const ua = f.u1 + i * dw + gap, ub = f.u1 + (i + 1) * dw - gap;
    const [hx, hz] = f.W(leftHinge ? ua : ub, 0), [ex, ez] = f.W(leftHinge ? ub : ua, 0);
    const w = Math.hypot(ex - hx, ez - hz);
    leaf({ hx, hz, y0: y1 + gap, w, h: y2 - y1 - 2 * gap, th: .02, dir: [(ex - hx) / w, (ez - hz) / w], out: f.out, mat: lm, gn, maxA, handle: handle && { len: handle.len, y: handle.y(y2 - y1) } });
  }
}
function cabinetRun(a, b, c, d, face, o = {}) {
  // base cabinet: toe-kick, hollow carcass with a shelf, opening doors, stone top
  const x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d), h = o.h || .87, top = o.top ?? .04, gn = o.gn || 'base';
  const kick = .07, m = o.m || M.cab;
  const f = cabFrame(x1, z1, x2, z2, face);
  f.B(gn, M.cabDark, f.u1, f.u2, 0, kick, .05, f.D);
  if (o.solid) box(gn, m, x1, kick, z1, x2, h, z2);
  else { carcass(gn, m, M.veneer, x1, kick, z1, x2, h, z2, face, [kick + (h - kick) * .48]);
    doorsOn(f, kick, h, Math.max(1, Math.round((f.u2 - f.u1) / (o.door || .6))), m, gn, { len: .16, y: hh => hh - .1 }); }
  if (top) { const [ax, az] = f.W(f.u1, -.02), [bx, bz] = f.W(f.u2, f.D); box(gn, o.topM || M.quartz, ax, h, az, bx, h + top, bz); }
  solidM(x1, z1, x2, z2, 'cab', 0, h + top);
  aoRect(x1, z1, x2, z2, .18, .006, gn);
}
function upper(x1, z1, x2, z2, face, y1, y2, door = .55) {
  const f = carcass('base', M.cab, M.veneer, x1, y1, z1, x2, y2, z2, face, [y1 + (y2 - y1) * .5]);
  doorsOn(f, y1, y2, Math.max(1, Math.round((f.u2 - f.u1) / door)), M.cab, 'base', { len: .16, y: () => .1 });
  solidM(x1, z1, x2, z2, 'upper', y1, y2);
}
const GARM = [0xe9e4da, 0x2f3542, 0x8b8f86, 0xc9b79c, 0x5b4a3c, 0xf1efe9, 0x45556b].map(c => mat({ color: c, roughness: 1 }, .4));
function wardrobe(a, b, c, d, face, h = 2.45, gn = 'base', kind = 'clothes') {
  const x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d);
  box(gn, M.wall, x1, h, z1, x2, H, z2);            // bulkhead to ceiling
  const f = carcass(gn, M.walnut, M.veneer, x1, 0, z1, x2, h, z2, face, kind === 'clothes' ? [.42, h - .4] : [.35, .7, 1.05, 1.4, 1.75]);
  if (kind === 'clothes') {
    const rv = f.D / 2;
    { const [ax, az] = f.W(f.u1, rv - .01), [bx, bz] = f.W(f.u2, rv + .01); box(gn, M.steel, ax, h - .47, az, bx, h - .45, bz); }
    for (let u = f.u1 + .08; u < f.u2 - .06; u += .07 + R() * .07) {          // hanging garments
      const len = .75 + R() * .45, m = GARM[(R() * GARM.length) | 0];
      const [ax, az] = f.W(u, rv - .23), [bx, bz] = f.W(u + .03, rv + .23);
      box(gn, m, ax, h - .46 - len, az, bx, h - .48, bz, { cast: false });
    }
    for (let u = f.u1 + .05; u < f.u2 - .3; u += .32) {                        // folded stacks on the low shelf
      const m = GARM[(R() * GARM.length) | 0], [ax, az] = f.W(u, .08), [bx, bz] = f.W(u + .26, f.D - .06);
      box(gn, m, ax, .44, az, bx, .44 + .08 + R() * .12, bz, { cast: false });
    }
  } else {
    for (const sy of [.37, .72, 1.07, 1.42]) for (let u = f.u1 + .04; u < f.u2 - .2; u += .26) {   // shoes / boxes
      const m = GARM[(R() * GARM.length) | 0], [ax, az] = f.W(u, .05), [bx, bz] = f.W(u + .2, f.D - .08);
      box(gn, m, ax, sy, az, bx, sy + .1, bz, { cast: false });
    }
  }
  doorsOn(f, .01, h - .01, Math.max(1, Math.round((f.u2 - f.u1) / .5)), M.walnutV, gn, { len: .7, y: hh => hh * .45 }, 1.9);
  solidM(x1, z1, x2, z2); aoRect(x1, z1, x2, z2, .2, .006, gn);
}
// Upholstery: box with rounded edges and corners
function softGeo(w, h, d, r = .03) {
  r = Math.max(.002, Math.min(r, w / 2 - .003, h / 2 - .003, d / 2 - .003));
  const sw = w - 2 * r, sh = h - 2 * r, rc = Math.max(.0005, Math.min(r, sw / 2 - .0005, sh / 2 - .0005));
  const sp = new THREE.Shape(), x0 = -sw / 2, y0 = -sh / 2;
  sp.moveTo(x0 + rc, y0); sp.lineTo(x0 + sw - rc, y0); sp.quadraticCurveTo(x0 + sw, y0, x0 + sw, y0 + rc);
  sp.lineTo(x0 + sw, y0 + sh - rc); sp.quadraticCurveTo(x0 + sw, y0 + sh, x0 + sw - rc, y0 + sh);
  sp.lineTo(x0 + rc, y0 + sh); sp.quadraticCurveTo(x0, y0 + sh, x0, y0 + sh - rc);
  sp.lineTo(x0, y0 + rc); sp.quadraticCurveTo(x0, y0, x0 + rc, y0);
  let g = new THREE.ExtrudeGeometry(sp, { depth: Math.max(.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 5, curveSegments: 5 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4); g.computeVertexNormals();
  return g;
}
function softMesh(parent, m, x0, y0, z0, x3, y3, z3, r = .03) {
  const g = softGeo(x3 - x0, y3 - y0, z3 - z0, r);
  const me = new THREE.Mesh(g, m); me.position.set((x0 + x3) / 2, (y0 + y3) / 2, (z0 + z3) / 2);
  me.castShadow = me.receiveShadow = true; parent.add(me); return me;
}
// Bed (head against `head` side)
function bed(a, b, c, d, head, p) {
  const x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d);
  const g = new THREE.Group();
  const W = head === 'n' ? x2 - x1 : z2 - z1, L = head === 'n' ? z2 - z1 : x2 - x1;
  const B = (m, x0, y0, z0, x3, y3, z3, r = .03) => softMesh(g, m, x0, y0, z0, x3, y3, z3, r);
  B(p.frame, -W / 2, .08, .1, W / 2, .33, L, .03);              // upholstered base
  B(M.black, -W / 2 + .12, 0, .25, W / 2 - .12, .09, L - .12, .005); // recessed plinth
  const n = 6, pw = (W + .16) / n;                              // channel-tufted headboard
  for (let i = 0; i < n; i++) B(p.head, -W / 2 - .08 + i * pw + .003, .0, 0, -W / 2 - .08 + (i + 1) * pw - .003, 1.25, .11, .045);
  B(M.linen, -W / 2 + .02, .3, .12, W / 2 - .02, .56, L - .02, .06);   // mattress
  B(p.duvet, -W / 2 - .03, .26, L * .36, W / 2 + .03, .6, L + .03, .07); // duvet drapes over the sides
  B(p.throw, -W / 2 - .045, .3, L * .74, W / 2 + .045, .615, L * .92, .05); // folded throw
  for (const s of [-1, 1]) {
    const pg = new THREE.SphereGeometry(.5, 24, 12); pg.scale(W * .4, .16, .32);
    const pm = new THREE.Mesh(pg, M.linen); pm.position.set(s * W * .23, .64, .3); pm.rotation.x = -.35; pm.castShadow = true; g.add(pm);
    const ag = new THREE.SphereGeometry(.5, 24, 12); ag.scale(W * .3, .14, .26);
    const am = new THREE.Mesh(ag, p.throw); am.position.set(s * W * .2, .66, .48); am.rotation.x = -.5; am.castShadow = true; g.add(am);
  }
  if (head === 'n') { g.position.set((x1 + x2) / 2, 0, z1); }
  else if (head === 'w') { g.rotation.y = Math.PI / 2; g.position.set(x1, 0, (z1 + z2) / 2); }
  else { g.rotation.y = -Math.PI / 2; g.position.set(x2, 0, (z1 + z2) / 2); }
  groups[cur()].add(g);
  solidM(x1, z1, x2, z2); aoRect(x1, z1, x2, z2, .3);
}
function nightstand(a, b, c, d) {
  const x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d), cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  box(cur(), M.walnut, x1, .08, z1, x2, .55, z2);
  box(cur(), M.brass, x1 + .02, 0, z1 + .02, x2 - .02, .08, z2 - .02);
  const base = new THREE.CylinderGeometry(.06, .08, .3, 24); put(cur(), M.ceramic, base, cx, .7, cz);
  const shade = new THREE.CylinderGeometry(.11, .15, .2, 32, 1, true); put(cur(), G.lamp, shade, cx, .93, cz, 0, { cast: false });
  solidM(x1, z1, x2, z2); aoRect(x1, z1, x2, z2, .15);
}
function stool(px, pz, gn = cur(), ry = 0) {
  const x = X(px), z = Z(pz), g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
  const P = (m, geo, y) => { const me = new THREE.Mesh(geo, m); me.position.y = y; me.castShadow = me.receiveShadow = true; g.add(me); };
  P(M.leather, new THREE.CylinderGeometry(.19, .17, .07, 28), .66); P(M.black, new THREE.CylinderGeometry(.025, .025, .6, 12), .33); P(M.black, new THREE.CylinderGeometry(.2, .22, .025, 28), .012);
  groups[gn].add(g);
  solidM(x - .22, z - .22, x + .22, z + .22);
  SLOTS.push({ id: 'bar_chair_round_01', g, w: .46, d: .46, hgt: .78 });
}
const leafShape = new THREE.Shape();
leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(.11, .12, .02, .34); leafShape.quadraticCurveTo(-.1, .14, 0, 0);
function plant(x, z, s = 1, gn = cur()) {
  put(gn, M.pot, new THREE.CylinderGeometry(.23 * s, .17 * s, .48 * s, 32), x, .24 * s, z);
  put(gn, M.pebble, new THREE.CylinderGeometry(.215 * s, .215 * s, .01, 32), x, .475 * s, z, 0, { cast: false, uv: true });
  for (let k = 0; k < 5; k++) {                         // stems
    const a = k / 5 * Math.PI * 2 + R(), lean = .12 + R() * .18, hgt = (.9 + R() * .8) * s;
    const st = new THREE.CylinderGeometry(.008, .012, hgt, 5); st.translate(0, hgt / 2, 0); st.rotateZ(lean); st.rotateY(a);
    put(gn, M.trunk, st, x, .46 * s, z, 0, { cast: false });
    const tx0 = Math.sin(lean) * hgt, ty = Math.cos(lean) * hgt;
    for (let i = 0; i < 9; i++) {                      // leaves along the upper part of each stem
      const t = .35 + .65 * i / 9, sc = (.75 + R() * .5) * s;
      const lg = new THREE.ShapeGeometry(leafShape, 5); lg.scale(sc, sc, sc);
      lg.rotateX(-Math.PI / 2 + .5 + R() * .7); lg.rotateY(R() * Math.PI * 2);
      const px = -Math.cos(a) * tx0 * t, pz = Math.sin(a) * tx0 * t;
      put(gn, M.leaf, lg, x + px, .46 * s + ty * t, z + pz);
    }
  }
  solidM(x - .26 * s, z - .26 * s, x + .26 * s, z + .26 * s);
}

// ═════════════════════════ THE PLAN (apartment-2/plan.webp) ═════════════════════════
// Coordinates are pixels on plan.webp (1485×2000). Outer walls x 195→936, y 245→1750 at 78 px/m.
const FLOOR = 3.2;
const BALC = [[447, 252, 680, 337], [648, 1543, 774, 1742]];           // balconies 16, 17

// ───────── sliding glass doors ─────────
const sliderGroups = {};
function slider(o) {
  // panel occupies x1..x2 / z1..z2 (metres) when closed, slides by `travel` metres along its long axis
  const { x1, z1, x2, z2, travel, h = 2.3, group, gn = 'base' } = o, y0 = .01;
  const along = (x2 - x1) > (z2 - z1), W = x2 - x1, D = z2 - z1, s = Math.sign(travel);
  const pivot = new THREE.Group(); pivot.position.set(x1, y0, z1);
  const L = { slide: true, pivot, ang: 0, target: 0, maxA: Math.abs(travel), maxA0: Math.abs(travel), dirv: along ? [s, 0] : [0, s], bx: x1, bz: z1, ex: W, ez: D, y0, h, group };
  const mk = (m, a1, b1, c1, a2, b2, c2) => { const g = new THREE.BoxGeometry(a2 - a1, b2 - b1, c2 - c1); g.translate((a1 + a2) / 2, (b1 + b2) / 2, (c1 + c2) / 2); const me = new THREE.Mesh(g, m); me.castShadow = !m.transparent; me.receiveShadow = true; me.userData.leaf = L; clickable.push(me); pivot.add(me); };
  const fw = .05;
  if (along) {
    mk(M.frame, 0, 0, 0, fw, h, D); mk(M.frame, W - fw, 0, 0, W, h, D); mk(M.frame, 0, 0, 0, W, fw * 1.6, D); mk(M.frame, 0, h - fw, 0, W, h, D);
    mk(M.glass, fw, fw, D * .35, W - fw, h - fw, D * .65);
    const hx = s < 0 ? W - .07 : .05;                                  // pull on the trailing edge
    for (const sd of [-1, 1]) mk(M.steel, hx, .85, D / 2 + sd * D / 2 - .01, hx + .02, 1.25, D / 2 + sd * D / 2 + sd * .02 + .01);
  } else {
    mk(M.frame, 0, 0, 0, W, h, fw); mk(M.frame, 0, 0, D - fw, W, h, D); mk(M.frame, 0, 0, 0, W, fw * 1.6, D); mk(M.frame, 0, h - fw, 0, W, h, D);
    mk(M.glass, W * .35, fw, fw, W * .65, h - fw, D - fw);
  }
  groups[gn].add(pivot);
  L.solid = solidM(x1, z1, x2, z2, 'door');
  leaves.push(L); if (group) (sliderGroups[group] ||= []).push(L);
  return L;
}
function sliderPos(L) {
  const x = L.bx + L.dirv[0] * L.ang, z = L.bz + L.dirv[1] * L.ang;
  L.pivot.position.set(x, L.y0, z);
  Object.assign(L.solid, { x1: x, z1: z, x2: x + L.ex, z2: z + L.ez });
}
function opening(a, b, c, d, h = DOOR_H) { pbox('base', M.wall, a, b, c, d, h, H); }
// tiles / cladding on a wall face (px rectangle, very thin)
const clad = (m, a, b, c, d, y1, y2) => pbox('base', m, a, b, c, d, y1, y2, { cast: false });
function railing(a, b, c, d) {                     // glass balustrade with steel cap
  pbox('base', M.glass, a, b, c, d, .02, 1.0, { cast: false });
  const along = (c - a) > (d - b);
  if (along) { const m = (b + d) / 2; pbox('base', M.steel, a, m - 2, c, m + 2, 1.0, 1.04); pbox('base', M.steel, a, m - 1, c, m + 1, 0, .03); }
  else { const m = (a + c) / 2; pbox('base', M.steel, m - 2, b, m + 2, d, 1.0, 1.04); pbox('base', M.steel, m - 1, b, m + 1, d, 0, .03); }
  solidP(a, b, c, d, 'win');
}
function rod(gn, m, x1, y1, z1, x2, y2, z2, r = .022) {
  const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2), len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 12);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2); add(gn, m, g, { cast: false });
}

// ───────── floors ─────────
const fl = (m, a, b, c, d, y = 0) => pbox('base', m, a, b, c, d, y - .06, y, { floor: true });
fl(M.marble, 211, 245, 921, 935);                // everything north of the stair
fl(M.marble, 211, 935, 650, 1735);               // living
fl(M.marble, 650, 1209, 921, 1750);              // kitchen, pantry, balcony 17
fl(M.marble, 650, 935, 748, 1027);               // stair landing (our floor)
const floorOver = (m, a, b, c, d) => pbox('base', m, a, b, c, d, -.02, .003, { floor: true });
floorOver(M.oak, 211, 260, 437, 637);            // bedroom 15
floorOver(M.oak, 445, 350, 687, 597); floorOver(M.oak, 445, 597, 635, 637);   // bedroom 14
floorOver(M.oak, 695, 260, 921, 597);            // master 11
floorOver(M.oak, 642, 605, 807, 762);            // walk-in closet 12
floorOver(M.tile, 211, 645, 350, 745);           // laundry 9
floorOver(M.tile, 211, 752, 350, 915);           // bath 10
floorOver(M.tile, 357, 752, 507, 915);           // WC 4
floorOver(M.tile, 815, 605, 921, 762);           // WC 13
floorOver(M.tile, 786, 1540, 921, 1735);         // pantry kitchen 7
floorOver(M.pave, 447, 252, 680, 337);           // balcony 16
floorOver(M.pave, 648, 1543, 774, 1742);         // balcony 17
floorOver(M.darkTile, 211, 788, 268, 850);       // shower tray in bath 10

// ───────── shell ─────────
// north façade (bedrooms, balcony 16)
extWall(195, 245, 255, 260); wall(211, 260, 230, 280);
win(255, 245, 410, 260, .8, 2.6, true);
extWall(410, 245, 447, 260); wall(437, 260, 447, 282);
railing(447, 245, 662, 252);
extWall(662, 245, 722, 260); wall(662, 260, 695, 282);
win(722, 245, 877, 260, .8, 2.6, true);
extWall(877, 245, 936, 260); wall(902, 260, 921, 280);
// party walls
extWall(195, 260, 211, 1735);
extWall(921, 260, 936, 1735);
// south façade (living, balcony 17, pantry)
extWall(195, 1735, 240, 1750); wall(211, 1716, 230, 1735);
win(240, 1735, 605, 1750, 0, 2.7, true);
extWall(605, 1735, 670, 1750); wall(636, 1716, 670, 1735);
railing(670, 1742, 774, 1750);
extWall(774, 1735, 786, 1750);
win(786, 1735, 876, 1750, 1.05, 2.4, true);
extWall(876, 1735, 936, 1750); wall(902, 1716, 921, 1735);
// structural columns that stand proud of the walls
wall(211, 745, 230, 780); wall(211, 1207, 230, 1242);

// bedroom 15 / balcony 16 / bedroom 14
door(437, 282, 447, 337, 'end', 1);              // bedroom 15 → balcony
wall(437, 337, 445, 645);                        // 15 | 14
wall(445, 337, 490, 350);
win(490, 337, 643, 350, .85, 2.5);               // bedroom 14 → balcony
wall(643, 337, 695, 350);
door(680, 282, 695, 337, 'end', -1);             // master → balcony
wall(687, 350, 695, 597);                        // 14 | 11
// row of bedroom doors on the private corridor
wall(211, 637, 357, 645); wall(350, 599, 357, 637);
door(357, 637, 427, 645, 'end', -1);             // bedroom 15
wall(427, 637, 437, 645);
door(445, 637, 512, 645, 'start', -1);           // bedroom 14
wall(512, 637, 642, 645);
wall(635, 597, 695, 605);                        // 14 | closet
wall(635, 605, 642, 657);
door(635, 657, 642, 725, 'end', 1);              // walk-in closet 12
wall(635, 725, 642, 745);
// master suite: closet opening, WC 13
opening(695, 597, 762, 605);
wall(762, 597, 817, 605);
door(817, 597, 872, 605, 'start', 1);            // WC 13
wall(872, 597, 921, 605);
wall(807, 605, 815, 762);
wall(902, 745, 921, 762);
// laundry 9, bath 10, WC 4
wall(350, 645, 357, 647);
door(350, 647, 357, 705, 'start', -1);           // laundry
wall(350, 705, 357, 922);
wall(211, 745, 290, 752);
door(290, 745, 345, 752, 'end', 1);              // bath (through the laundry)
wall(345, 745, 357, 752);
wall(357, 745, 455, 752);
door(455, 745, 500, 752, 'end', 1);              // WC 4
wall(500, 745, 507, 812);
wall(462, 812, 507, 820); wall(462, 820, 470, 915);
wall(211, 915, 507, 922);
opening(507, 745, 635, 752, 2.35);               // corridor → entrance lobby
opening(507, 915, 635, 922, 2.6);                // lobby → living
// building core: columns, core wall, entrance, lift, stair
wall(635, 745, 670, 780); wall(670, 762, 921, 780);
wall(637, 780, 650, 822);
door(637, 822, 650, 892, 'start', -1, { h: 2.3, mat: M.doorEntry, thick: .06 });   // apartment entrance
wall(635, 892, 650, 1207);
wall(770, 780, 785, 790); wall(770, 887, 785, 922);
wall(785, 780, 921, 922);                        // lift shaft (solid)
wall(650, 922, 652, 935);
door(652, 922, 722, 935, 'start', 1, { mat: M.fireDoor, thick: .05 });              // stair door
wall(722, 922, 921, 935);
wall(905, 935, 921, 1209);
wall(635, 1207, 670, 1242); wall(670, 1209, 921, 1224); wall(902, 1224, 921, 1242);
// kitchen / balcony 17 / pantry 7
wall(636, 1532, 696, 1543);
pbox('base', M.wall, 696, 1532, 774, 1543, 2.32, H);                            // head over the slider
pbox('base', M.frame, 696, 1532, 774, 1543, 0, .012, { cast: false });
slider({ x1: X(696), z1: Z(1543) + .005, x2: X(774), z2: Z(1543) + .045, travel: -.6, h: 2.3 });
wall(774, 1532, 786, 1735);
pbox('base', M.wall, 786, 1532, 876, 1540, 2.32, H);
pbox('base', M.frame, 786, 1532, 876, 1540, 0, .012, { cast: false });
slider({ x1: X(786), z1: Z(1532) + .004, x2: X(833), z2: Z(1532) + .034, travel: X(830) - X(786), h: 2.3, group: 'pantry' });
slider({ x1: X(829), z1: Z(1532) + .05, x2: X(876), z2: Z(1532) + .08, travel: 0.0001, h: 2.3, group: 'pantry' });
wall(876, 1532, 921, 1540);
wall(636, 1543, 648, 1552);
win(636, 1552, 648, 1716, 0, 2.6);               // living → balcony 17 glazing

// ───────── ceilings ─────────
const CT = .25;
const slab = (a, b, c, d, y = H) => pbox('ceil', M.ceil, a, b, c, d, y, y + CT);
slab(195, 245, 936, 935); slab(195, 935, 650, 1750); slab(650, 1209, 936, 1750); slab(905, 935, 936, 1209);
slab(650, 935, 905, 1027);                       // under the landing of the floor above
slab(650, 1027, 905, 1209, H + FLOOR);           // stair shaft lid one floor up
// living: dropped ceiling at 2.8 with two recessed coffers (the dashed rectangles)
const sY = 2.8, RA = [236, 951, 606, 1307], RB = [236, 1345, 606, 1705];
for (const r of [[211, 922, 636, 951], [211, 1307, 636, 1345], [211, 1705, 636, 1735], [211, 951, 236, 1307], [606, 951, 636, 1307], [211, 1345, 236, 1705], [606, 1345, 636, 1705]])
  pbox('ceil', M.ceil, r[0], r[1], r[2], r[3], sY, H);
for (const [a, b, c, d] of [RA, RB]) {
  const e = .012;
  box('ceil', G.led, X(a), sY - e, Z(b) - .01, X(c), sY, Z(b) + .01, { cast: false });
  box('ceil', G.led, X(a), sY - e, Z(d) - .01, X(c), sY, Z(d) + .01, { cast: false });
  box('ceil', G.led, X(a) - .01, sY - e, Z(b), X(a) + .01, sY, Z(d), { cast: false });
  box('ceil', G.led, X(c) - .01, sY - e, Z(b), X(c) + .01, sY, Z(d), { cast: false });
  // hidden cove strip inside the recess
  box('ceil', G.led, X(a) + .02, H - .03, Z(b) + .02, X(c) - .02, H - .02, Z(b) + .04, { cast: false });
  box('ceil', G.led, X(a) + .02, H - .03, Z(d) - .04, X(c) - .02, H - .02, Z(d) - .02, { cast: false });
}
const inside = (px, pz, r) => px > r[0] && px < r[2] && pz > r[1] && pz < r[3];
const ceilY = (px, pz) => (px > 211 && px < 636 && pz > 922 && pz < 1735 && !inside(px, pz, RA) && !inside(px, pz, RB)) ? sY : H;
const downlights = [
  [275, 330], [385, 330], [275, 560], [385, 560],                     // bedroom 15
  [490, 410], [630, 410], [490, 560], [600, 560],                     // bedroom 14
  [745, 320], [860, 320], [745, 545], [860, 545],                     // master 11
  [560, 295], [700, 650], [700, 715],                                 // balcony 16, closet
  [860, 650], [860, 725], [400, 695], [500, 695], [590, 695],         // WC 13, corridor
  [300, 695], [285, 805], [285, 880], [410, 785], [410, 865],         // laundry, bath, WC 4
  [570, 800], [570, 880], [710, 850], [700, 980],                     // lobby, landing, stair
  [330, 1045], [510, 1045], [330, 1215], [510, 1215],                 // living coffer A
  [330, 1440], [510, 1440], [330, 1615], [510, 1615],                 // living coffer B
  [420, 936], [420, 1326], [420, 1720],                               // soffit bands
  [760, 1300], [840, 1300], [760, 1460], [840, 1460],                 // kitchen
  [830, 1600], [830, 1680], [710, 1640],                              // pantry, balcony 17
];
for (const [px, pz] of downlights) {
  const y = ceilY(px, pz);
  const g = new THREE.CylinderGeometry(.045, .045, .01, 20); g.translate(X(px), y - .004, Z(pz));
  add('ceil', G.down, g, { cast: false });
  const r = new THREE.TorusGeometry(.05, .008, 6, 20); r.rotateX(Math.PI / 2); r.translate(X(px), y - .006, Z(pz));
  add('ceil', M.steel, r, { cast: false });
}

// ───────── extra builders ─────────
// kind: 'modern' = the owner's 3-seater «مبل مدرن راحتی» (2.2 m), 'a466' = the single armchair «آوا»; both from their own signed .mash files
const MASH_SIZE = { modern: [2.2, .95], a466: [.86, .9] };
function sofa(a, b, c, d, face, m = M.fabric, cush = [M.navy, M.beige], kind = 'modern') {
  let x1 = X(a), x2 = X(c), z1 = Z(b), z2 = Z(d); const D0 = MASH_SIZE[kind][1];
  { const along0 = face === 's' || face === 'n', mid = along0 ? (x1 + x2) / 2 : (z1 + z2) / 2, hw = MASH_SIZE[kind][0] / 2;
    if (along0) { x1 = mid - hw; x2 = mid + hw; } else { z1 = mid - hw; z2 = mid + hw; } }
  if (face === 's') z2 = Math.max(z2, z1 + D0); if (face === 'n') z1 = Math.min(z1, z2 - D0);
  if (face === 'e') x2 = Math.max(x2, x1 + D0); if (face === 'w') x1 = Math.min(x1, x2 - D0);
  const along = face === 's' || face === 'n', W = along ? x2 - x1 : z2 - z1, D = along ? z2 - z1 : x2 - x1;
  const g = new THREE.Group(), S = (mm, x0, y0, z0, x3, y3, z3, r = .05) => softMesh(g, mm, x0, y0, z0, x3, y3, z3, r);
  const aw = .17, n = W > 1.5 ? 3 : 2, sw = (W - 2 * aw) / n;
  S(m, -W / 2, .1, 0, W / 2, .42, D, .04);                          // base
  S(m, -W / 2, .1, 0, W / 2, .8, .2, .06);                          // back
  S(m, -W / 2, .1, 0, -W / 2 + aw, .64, D, .05); S(m, W / 2 - aw, .1, 0, W / 2, .64, D, .05);   // arms
  for (let i = 0; i < n; i++) {
    const u0 = -W / 2 + aw + i * sw, u1 = u0 + sw;
    S(m, u0 + .006, .4, .18, u1 - .006, .56, D - .01, .06);
    const bc = S(m, u0 + .01, .5, .14, u1 - .01, .92, .36, .08); bc.rotation.x = -.12;
  }
  cush.forEach((cm, i) => { const p = S(cm, -.07, -.21, -.21, .07, .21, .21, .06); p.position.set((i ? 1 : -1) * (W / 2 - aw - .24), .74, .42); p.rotation.set(-.25, (i ? -1 : 1) * .3, 0); });
  for (const [lx, lz] of [[-W / 2 + .06, .06], [W / 2 - .06, .06], [-W / 2 + .06, D - .06], [W / 2 - .06, D - .06]]) {
    const lg = new THREE.Mesh(new THREE.CylinderGeometry(.018, .014, .1, 10), M.brass); lg.position.set(lx, .05, lz); lg.castShadow = true; g.add(lg);
  }
  if (face === 's') { g.position.set((x1 + x2) / 2, 0, z1); }
  else if (face === 'n') { g.rotation.y = Math.PI; g.position.set((x1 + x2) / 2, 0, z2); }
  else if (face === 'e') { g.rotation.y = Math.PI / 2; g.position.set(x1, 0, (z1 + z2) / 2); }
  else { g.rotation.y = -Math.PI / 2; g.position.set(x2, 0, (z1 + z2) / 2); }
  groups[cur()].add(g);
  solidM(x1, z1, x2, z2); aoRect(x1, z1, x2, z2, .25, .007);
  SLOTS.push({ mash: kind, g });
}
const glassTop = matP({ color: 0xe4efec, roughness: .04, metalness: 0, transparent: true, opacity: .28, ior: 1.5, specularIntensity: 1 }, 1);
function coffeeTable(a, b, c, d, size = .92) {
  const cx = X((a + c) / 2), cz = Z((b + d) / 2), h = size / 2, g = new THREE.Group(); g.position.set(cx, 0, cz);
  softMesh(g, M.walnut, -h + .08, 0, -h + .08, h - .08, .34, h - .08, .01); softMesh(g, M.quartz, -h, .34, -h, h, .38, h, .01);
  groups[cur()].add(g);
  solidM(cx - h, cz - h, cx + h, cz + h); aoRect(cx - h, cz - h, cx + h, cz + h, .15, .007);
  SLOTS.push({ id: 'modern_coffee_table_02', g, w: size, d: size, then: top => {
    // the model is a lattice on a base; a real table of this kind carries a 10 mm tempered-glass top
    const gl = new THREE.Mesh(new THREE.BoxGeometry(size + .04, .01, size + .04), glassTop); gl.position.y = top + .005; g.add(gl);
    SLOTS.push({ id: 'ceramic_vase_01', g, at: [.18, top + .01, -.12], hgt: .32 });
  } });
}
const rectRug = canvasTex(1024, (g, s) => {
  g.fillStyle = '#cfc4b3'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 20000; i++) { const v = R() > .5 ? 255 : 60; g.fillStyle = `rgba(${v},${v},${v - 10},${R() * .05})`; g.fillRect(R() * s, R() * s, 2, 2); }
  g.strokeStyle = '#8f7d66'; g.lineWidth = 26; g.strokeRect(40, 40, s - 80, s - 80);
  g.lineWidth = 3; g.strokeRect(84, 84, s - 168, s - 168);
}, 0);
const rugMat = mat({ map: rectRug, roughness: 1, normalMap: tx('hessian_230_nor_gl_1k.jpg', .25, false), normalScale: NS(1.2) }, .4);
function rug(cx, cz, w, d) { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.translate(cx, .008, cz); add(cur(), rugMat, g, { cast: false }); }
function chandelier(cx, cz, r = .55) {
  const ch = new THREE.TorusGeometry(r, .025, 10, 96); ch.rotateX(Math.PI / 2); ch.translate(cx, 2.42, cz); add('ceil', G.lamp, ch, { cast: false });
  const ch2 = new THREE.TorusGeometry(r, .03, 10, 96); ch2.rotateX(Math.PI / 2); ch2.translate(cx, 2.45, cz); add('ceil', M.brass, ch2, { cast: false });
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; put('ceil', M.black, new THREE.CylinderGeometry(.002, .002, H - 2.45, 4), cx + Math.cos(a) * r, (H + 2.45) / 2, cz + Math.sin(a) * r, 0, { cast: false }); }
}
function wcToilet(px, pz, facing) {                 // wall-hung toilet: px,pz = wall point, facing = [dx,dz]
  const x = X(px), z = Z(pz), [dx, dz] = facing, ry = Math.atan2(dx, dz);
  const tank = new THREE.BoxGeometry(.38, .42, .12); tank.translate(0, .82, .06); put('base', M.ceramic, tank, x, 0, z, ry);
  const bowl = new THREE.CylinderGeometry(.18, .15, .36, 28); bowl.scale(1, 1, 1.4); bowl.translate(0, .22, .34); put('base', M.ceramic, bowl, x, 0, z, ry);
  const seat = new THREE.CylinderGeometry(.185, .185, .02, 28); seat.scale(1, 1, 1.4); seat.translate(0, .41, .34); put('base', M.ceramic, seat, x, 0, z, ry);
  const ex = x + dx * .3, ez = z + dz * .3; solidM(ex - .25, ez - .3, ex + .25, ez + .3);
}
function basin(px, pz, facing, mirrorTop = 1.9) {   // wall-hung basin + mirror; px,pz = wall point
  const x = X(px), z = Z(pz), [dx, dz] = facing, ry = Math.atan2(dx, dz);
  const b = new THREE.BoxGeometry(.5, .13, .4); b.translate(0, .82, .2); put('base', M.ceramic, b, x, 0, z, ry);
  const w = new THREE.BoxGeometry(.38, .02, .26); w.translate(0, .885, .2); put('base', M.steel, w, x, 0, z, ry, { cast: false });
  const t = new THREE.CylinderGeometry(.013, .013, .18, 12); t.translate(0, .97, .05); put('base', M.steel, t, x, 0, z, ry);
  const sp = new THREE.BoxGeometry(.02, .02, .12); sp.translate(0, 1.05, .1); put('base', M.steel, sp, x, 0, z, ry);
  const mi = new THREE.BoxGeometry(.6, mirrorTop - 1.05, .01); mi.translate(0, (1.05 + mirrorTop) / 2, .008); put('base', M.mirror, mi, x, 0, z, ry, { cast: false });
  const cx = x + dx * .2, cz = z + dz * .2; solidM(cx - (dz ? .25 : .2), cz - (dx ? .25 : .2), cx + (dz ? .25 : .2), cz + (dx ? .25 : .2), 'cab', .7, .9);
}

// ───────── bedrooms ─────────
const P1 = { frame: M.fabric, head: M.fabric, duvet: M.linen, throw: M.sage };
const P2 = { frame: M.beige, head: M.beige, duvet: M.linen, throw: M.navy };
const P3 = { frame: M.velvet, head: M.velvet, duvet: M.linen, throw: M.beige };
staging = true;
bed(213, 370, 359, 500, 'w', P1); nightstand(213, 330, 245, 362); nightstand(213, 508, 245, 540);    // 15
bed(540, 404, 685, 535, 'e', P2); nightstand(655, 368, 685, 400); nightstand(655, 540, 685, 572);    // 14
bed(771, 370, 915, 500, 'e', P3); nightstand(885, 334, 915, 366); nightstand(885, 504, 915, 536);    // master 11
pbox('stage', M.velvet, 735, 400, 765, 470, 0, .45); solidP(735, 400, 765, 470);                     // bench at the foot
staging = false;
wardrobe(211, 599, 350, 637, 'n');
wardrobe(512, 599, 635, 637, 'n');
box('base', M.walnut, X(921) - .03, 0, Z(330), X(921), H, Z(540));                                   // accent panel behind master bed
// walk-in closet 12
wardrobe(770, 605, 807, 762, 'w');
wardrobe(642, 727, 770, 762, 'n');
staging = true; put('stage', M.velvet, new THREE.CylinderGeometry(.28, .28, .42, 40), X(705), .21, Z(668)); solidP(690, 653, 720, 683); staging = false;

// ───────── WC 13 (master) ─────────
clad(M.wallTile, 919.8, 605, 921, 745, 0, 2.4); clad(M.wallTile, 815, 760.8, 902, 762, 0, 2.4);
clad(M.wallTile, 815, 605, 816.2, 762, 0, 2.4); clad(M.wallTile, 872, 605, 902, 606.2, 0, 2.4);
wcToilet(921, 676, [-1, 0]);
basin(921, 626, [-1, 0]);
put('base', M.steel, new THREE.CylinderGeometry(.01, .01, .25, 10), X(860), .55, Z(760) - .03);     // bidet spray
put('base', M.black, new THREE.CylinderGeometry(.06, .06, .004, 20), X(860), .004, Z(740), 0, { cast: false });

// ───────── laundry 9 ─────────
clad(M.wallTile, 211, 645, 212.2, 745, 0, 1.3);
pbox('base', M.ceramic, 212, 647, 255, 685, 0, .86); solidP(212, 647, 255, 685);
{ const dg = new THREE.CylinderGeometry(.17, .17, .02, 32); dg.rotateZ(Math.PI / 2); put('base', M.blackGlass, dg, X(255) + .01, .45, Z(666)); }
pbox('base', M.steel, 212, 647, 230, 685, .86, .87, { cast: false });
pbox('base', M.oak, 211, 645, 255, 690, 1.45, 1.48);                       // shelf over the washer
for (let i = 0; i < 3; i++) pbox('stage', [M.linen, M.beige, M.sage][i], 216 + i * 12, 652, 226 + i * 12, 682, 1.48, 1.62 + R() * .08);
wardrobe(211, 687, 255, 745, 'e', 2.2, 'base', 'shelves');

// ───────── bath 10 (shower + jacuzzi) ─────────
clad(M.wallTile, 211, 752, 212.2, 915, 0, 2.4); clad(M.wallTile, 348.8, 752, 350, 915, 0, 2.4);
clad(M.wallTile, 211, 913.8, 350, 915, 0, 2.4); clad(M.wallTile, 211, 752, 290, 753.2, 0, 2.4);
put('base', M.steel, new THREE.CylinderGeometry(.012, .012, 1.1, 10), X(211) + .02, 1.65, Z(818));
put('base', M.steel, new THREE.BoxGeometry(.3, .012, .012), X(211) + .16, 2.2, Z(818));
put('base', M.steel, new THREE.CylinderGeometry(.12, .12, .012, 32), X(211) + .3, 2.19, Z(818));
put('base', M.steel, new THREE.CylinderGeometry(.03, .03, .12, 16).rotateZ(Math.PI / 2), X(211) + .06, 1.1, Z(818));
box('base', M.glass, X(268) - .006, 0, Z(788), X(268) + .006, 2.0, Z(838), { cast: false });            // shower screen
box('base', M.frame, X(268) - .012, 1.98, Z(788), X(268) + .012, 2.01, Z(838));
solidM(X(268) - .01, Z(788), X(268) + .01, Z(838));
// jacuzzi: tub shell with a rim, water surface inside
pbox('base', M.ceramic, 213, 862, 347, 913, 0, .3); solidP(213, 862, 347, 913);
for (const r of [[213, 862, 347, 869], [213, 906, 347, 913], [213, 869, 220, 906], [340, 869, 347, 906]]) pbox('base', M.ceramic, ...r, .3, .55);
pbox('base', M.water, 220, 869, 340, 906, .3, .47, { cast: false });
for (const px of [250, 310]) put('base', M.steel, new THREE.CylinderGeometry(.025, .025, .01, 16), X(px), .471, Z(888), 0, { cast: false });
put('base', M.steel, new THREE.CylinderGeometry(.015, .015, .12, 12).rotateX(Math.PI / 2), X(280), .66, Z(913) - .06);
basin(350, 830, [-1, 0], 1.85);

// ───────── WC 4 ─────────
clad(M.wallTile, 357, 752, 358.2, 915, 0, 1.3); clad(M.wallTile, 357, 913.8, 462, 915, 0, 1.3); clad(M.wallTile, 460.8, 820, 462, 915, 0, 1.3);
basin(357, 772, [1, 0], 1.8);
wcToilet(385, 915, [0, -1]);
{ const sg = new THREE.CylinderGeometry(.17, .17, .012, 28); sg.scale(1, 1, 1.6); put('base', M.ceramic, sg, X(431), .009, Z(888), 0, { cast: false });
  const hg = new THREE.CylinderGeometry(.08, .08, .014, 24); hg.scale(1, 1, 2); put('base', M.black, hg, X(431), .01, Z(893), 0, { cast: false }); }
pbox('base', M.ceramic, 418, 911, 444, 915, 1.2, 1.5);

// ───────── entrance lobby 3 ─────────
wardrobe(470, 820, 507, 915, 'e', 2.2, 'base', 'shelves');
box('base', M.mirror, X(507) - .012, 1.0, Z(760), X(507) - .002, 2.0, Z(805), { cast: false });
pbox('stage', M.beige, 590, 828, 626, 886, 0, .012, { cast: false });       // door mat

// ───────── kitchen 6 ─────────
cabinetRun(670, 1224, 757, 1267, 's');
pbox('base', M.steel, 757, 1224, 802, 1272, 0, 2.0); solidP(757, 1224, 802, 1272);                  // fridge
pbox('base', M.black, 757, 1271, 802, 1272.6, 1.2, 1.205, { cast: false });
for (const y of [[.4, 1.1], [1.3, 1.85]]) pbox('base', M.steel, 762, 1272, 763.5, 1276, y[0], y[1]);
box('base', M.wall, X(757), 2.0, Z(1224), X(802), H, Z(1272));
cabinetRun(802, 1224, 902, 1267, 's');
pbox('base', M.cab, 902, 1242, 921, 1267, .07, .87); pbox('base', M.quartz, 902, 1242, 921, 1267, .87, .91); solidP(902, 1242, 921, 1267);
cabinetRun(876, 1267, 921, 1532, 'w');
const uh1 = 1.5, uh2 = 2.38, UD = .36;
upper(X(670), Z(1224), X(757), Z(1224) + UD, 's', uh1, uh2);
upper(X(802), Z(1224), X(921), Z(1224) + UD, 's', uh1, uh2);
upper(X(921) - UD, Z(1224) + UD, X(921), Z(1295), 'w', uh1, uh2, .4);
upper(X(921) - UD, Z(1362), X(921), Z(1532), 'w', uh1, uh2);
box('base', M.wall, X(670), uh2, Z(1224), X(757), H, Z(1224) + UD); box('base', M.wall, X(802), uh2, Z(1224), X(921), H, Z(1224) + UD);
box('base', M.wall, X(921) - UD, uh2, Z(1224) + UD, X(921), H, Z(1532));
box('base', M.marbleDark, X(670), .91, Z(1224), X(757), uh1, Z(1224) + .012);
box('base', M.marbleDark, X(802), .91, Z(1224), X(921), uh1, Z(1224) + .012);
box('base', M.marbleDark, X(921) - .012, .91, Z(1224) + UD, X(921), uh1, Z(1532));
// cooktop + hood
pbox('base', M.blackGlass, 880, 1305, 917, 1352, .91, .918, { cast: false });
for (const [px, pz] of [[892, 1316], [907, 1316], [892, 1341], [907, 1341]]) { const t = new THREE.TorusGeometry(.065, .005, 6, 24); t.rotateX(Math.PI / 2); put('base', M.steel, t, X(px), .92, Z(pz)); }
pbox('base', M.steel, 879, 1295, 921, 1362, 1.62, 1.72);
pbox('base', M.steel, 896, 1310, 921, 1347, 1.72, H);
// sink + dishwasher front
pbox('base', M.steel, 882, 1402, 914, 1440, .905, .912, { cast: false });
pbox('base', M.black, 885, 1405, 911, 1437, .906, .914, { cast: false });
{ const fx = X(916), fz = Z(1421); put('base', M.steel, new THREE.CylinderGeometry(.015, .018, .32, 16), fx, 1.07, fz);
  const arc = new THREE.TorusGeometry(.1, .013, 10, 24, Math.PI); arc.rotateY(Math.PI / 2); put('base', M.steel, arc, fx - .1, 1.23, fz); }
pbox('base', M.steel, 875, 1442, 876.5, 1478, .1, .84, { cast: false });
// island + 8 stools
cabinetRun(640, 1328, 692, 1532, 'e', { h: .9, solid: true, top: 0 });
pbox('base', M.quartz, 632, 1322, 700, 1532, .9, .95);
staging = true; for (const pz of [1360, 1407, 1457, 1505]) { stool(615, pz, 'stage', -Math.PI / 2); stool(718, pz, 'stage', Math.PI / 2); } staging = false;
for (const pz of [1375, 1430, 1485]) {
  const x = X(666), z = Z(pz);
  put('base', M.black, new THREE.CylinderGeometry(.003, .003, H - 1.95, 4), x, (H + 1.95) / 2, z, 0, { cast: false });
  put('base', M.brass, new THREE.SphereGeometry(.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), x, 1.82, z, 0, { cast: false });
  put('base', G.lamp, new THREE.CircleGeometry(.12, 24).rotateX(Math.PI / 2), x, 1.818, z, 0, { cast: false });
}

// ───────── pantry kitchen 7 ─────────
cabinetRun(876, 1540, 921, 1690, 'w');
cabinetRun(786, 1690, 921, 1735, 'n');
pbox('base', M.blackGlass, 880, 1544, 917, 1590, .91, .918, { cast: false });
for (const [px, pz] of [[892, 1555], [907, 1555], [892, 1579], [907, 1579]]) { const t = new THREE.TorusGeometry(.06, .005, 6, 24); t.rotateX(Math.PI / 2); put('base', M.steel, t, X(px), .92, Z(pz)); }
pbox('base', M.steel, 879, 1540, 921, 1595, 1.62, 1.72); pbox('base', M.steel, 898, 1550, 921, 1585, 1.72, H);
upper(X(921) - UD, Z(1600), X(921), Z(1690), 'w', uh1, uh2);
box('base', M.wall, X(921) - UD, uh2, Z(1600), X(921), H, Z(1690));
box('base', M.marbleDark, X(921) - .012, .91, Z(1540), X(921), uh1, Z(1690));
pbox('base', M.steel, 790, 1700, 818, 1730, .905, .912, { cast: false });
pbox('base', M.black, 793, 1703, 815, 1727, .906, .914, { cast: false });
put('base', M.steel, new THREE.CylinderGeometry(.013, .016, .28, 14), X(804), 1.05, Z(1733));
for (let i = 0; i < 7; i++) pbox('base', M.steel, 822 + i * 4, 1702, 823 + i * 4, 1728, .91, .95, { cast: false });

// ───────── living room ─────────
staging = true;
{
  const cA = [X(421), Z(1129)], cB = [X(426), Z(1528)];
  rug(cA[0], cA[1], 3.1, 2.95); rug(cB[0], cB[1], 2.7, 2.55);
  sofa(342, 1001, 482, 1050, 's', M.fabric, [M.navy, M.sage]);
  sofa(276, 1056, 322, 1189, 'e', M.fabric, [], 'a466');
  sofa(504, 1056, 550, 1189, 'w', M.fabric, [], 'a466');
  sofa(339, 1212, 480, 1260, 'n', M.fabric, [M.sage, M.navy]);
  coffeeTable(387, 1102, 439, 1155);
  sofa(342, 1400, 482, 1449, 's', M.beige, [M.navy, M.linen]);
  sofa(504, 1455, 550, 1587, 'w', M.beige, [], 'a466');
  sofa(339, 1611, 480, 1660, 'n', M.beige, [M.linen, M.navy]);
  coffeeTable(387, 1507, 439, 1560);
  // TV wall (zone B)
  box('base', M.marbleDark, X(211), 0, Z(1405), X(211) + .03, sY, Z(1665));
  box('stage', M.walnut, X(211) + .03, .2, Z(1425), X(211) + .42, .46, Z(1645));
  box('stage', M.black, X(211) + .05, 1.0, Z(1484), X(211) + .1, 1.74, Z(1588));
  solidM(X(211), Z(1425), X(211) + .42, Z(1645)); aoRect(X(211), Z(1425), X(211) + .42, Z(1645), .15, .007);
  chandelier(cA[0], cA[1], .6); chandelier(cB[0], cB[1], .5);
  potted(232, 1702, 'potted_plant_01', 1.45); potted(590, 1700, 'potted_plant_02', .95); potted(250, 950, 'potted_plant_02', .9);
  potted(500, 300, 'potted_plant_01', 1.2); potted(655, 300, 'potted_plant_02', .8);    // balcony 16
  potted(755, 1720, 'potted_plant_01', 1.3);                                           // balcony 17
  potted(600, 1095, 'potted_plant_02', .85);                                           // corner by sofa A
}
staging = false;

// ───────── real furniture models (Poly Haven, CC0) replace the placeholders as they load ─────────
function potted(px, pz, id, hgt) {
  const g = new THREE.Group(); g.position.set(X(px), 0, Z(pz)); groups.stage.add(g);
  const r = hgt * .22; stageSolids.push(solidM(X(px) - r, Z(pz) - r, X(px) + r, Z(pz) + r));
  SLOTS.push({ id, g, w: hgt * .62, d: hgt * .62, hgt, fallback: () => { const pm = new THREE.Mesh(new THREE.CylinderGeometry(.22, .16, .45, 24), M.pot); pm.position.y = .22; g.add(pm); } });
}
// curtains: sheer full-width voile + gathered drapes at both ends, on a ceiling track
const sheerMat = mat({ color: 0xf6f3ec, ...pbr('rough_linen', .35, { diff: false }), normalScale: NS(.6), transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false }, .4);
const drapeMat = mat({ color: 0xcfc2ad, ...pbr('rough_linen', .45, { diff: false }), normalScale: NS(.9), side: THREE.DoubleSide }, .4);
function foldGeo(w, h, amp, pitch) {
  const nx = Math.max(8, Math.round(w / pitch * 8)), g = new THREE.PlaneGeometry(w, h, nx, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, Math.sin((x + w / 2) / pitch * Math.PI * 2) * amp); }
  g.computeVertexNormals(); return g;
}
function curtain(a, c, zEdge, inward, top = H - .04) {
  const x1 = X(a), x2 = X(c), z = Z(zEdge) + inward * .13, w = x2 - x1, h = top - .02;
  const sheer = new THREE.Mesh(foldGeo(w - .1, h, .025, .11), sheerMat); sheer.position.set((x1 + x2) / 2, .02 + h / 2, z); groups.stage.add(sheer);
  for (const sd of [-1, 1]) {
    const dw = Math.min(.5, w * .16), d = new THREE.Mesh(foldGeo(dw, h, .045, .13), drapeMat);
    d.position.set(sd < 0 ? x1 + dw / 2 + .02 : x2 - dw / 2 - .02, .02 + h / 2, z + inward * .05); d.castShadow = d.receiveShadow = true; groups.stage.add(d);
  }
  box('stage', M.steel, x1, top, z - .01, x2, top + .025, z + inward * .07, { cast: false });
}
staging = true;
curtain(255, 410, 260, 1); curtain(722, 877, 260, 1); curtain(490, 643, 350, 1, 2.55);
curtain(240, 605, 1735, -1, sY - .03);
staging = false;
// wall art and small decor
function wallArt(id, px, pz, face, y, hgt, off = .015) {
  const g = new THREE.Group(); g.position.set(X(px), y, Z(pz)); g.rotation.y = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[face]; g.translateZ(off); groups.stage.add(g);
  SLOTS.push({ id, g, w: 2, d: .08, hgt, back: true, centerY: true });
}
wallArt('hanging_picture_frame_01', 211, 435, 'e', 1.75, .75);           // above bed 15
wallArt('hanging_picture_frame_02', 211, 1122, 'e', 1.55, .6);           // living, behind sofa A
wallArt('hanging_picture_frame_02', 921, 435, 'w', 1.72, .55, .06);           // master, on the walnut panel
wallArt('hanging_picture_frame_01', 687, 470, 'w', 1.75, .7);            // bedroom 14 above the bed
{ const g = new THREE.Group(); g.position.set(X(666), .95, Z(1450)); groups.stage.add(g); SLOTS.push({ id: 'ceramic_vase_03', g, w: .2, d: .2, hgt: .38 }); }

// ───────── stair core: four short flights around a central core ─────────
// risers per the plan: top flight x 748→816 (4), right z 1027→1117 (5), bottom x 816→748 (4), left z 1117→1027 (5)
const RISE = FLOOR / 18;
const stone = M.marble;
const stairGn = y => y > 1.2 ? 'ceil' : 'base';
function tread(a, b, c, d, y, dir) {
  const gn = stairGn(y);
  pbox(gn, stone, a, b, c, d, y - .2, y); pbox(gn, M.marbleDark, a, b, c, d, y - .2, y - .17, { cast: false });
  // anti-slip nosing on both edges of a tread so each step reads clearly
  if (dir === 'x') for (const e of [a, c]) pbox(gn, M.black, e - 1.2, b + 3, e + 1.2, d - 3, y, y + .003, { cast: false });
  if (dir === 'z') for (const e of [b, d]) pbox(gn, M.black, a + 3, e - 1.2, c - 3, e + 1.2, y, y + .003, { cast: false });
}
function stairSet(base) {
  const lv = k => base + k * RISE;
  if (base < 0) tread(650, 935, 748, 1027, base);                                 // TL landing
  [748, 771, 793].forEach((p, i) => tread(p, 935, [771, 793, 816][i], 1027, lv(i + 1), 'x'));      // top flight (+x)
  tread(816, 935, 905, 1027, lv(4));                                                // TR landing
  [1027, 1050, 1072, 1095].forEach((p, i) => tread(812, p, 905, [1050, 1072, 1095, 1117][i], lv(5 + i), 'z'));   // right flight (+z)
  tread(812, 1117, 905, 1209, lv(9));                                               // BR landing
  [816, 793, 771].forEach((p, i) => tread([793, 771, 748][i], 1114, p, 1209, lv(10 + i), 'x'));     // bottom flight (−x)
  tread(650, 1117, 748, 1209, lv(13));                                              // BL landing
  [1117, 1095, 1072, 1050].forEach((p, i) => tread(650, [1095, 1072, 1050, 1027][i], 752, p, lv(14 + i), 'z'));  // left flight (−z)
  // handrail fixed to the core
  const r = (p1, p2) => rod(stairGn(Math.min(p1[1], p2[1])), M.steel, ...p1, ...p2, .02);
  const hr = .9, cx1 = X(752), cx2 = X(812), cz1 = Z(1031), cz2 = Z(1114), o = .06;
  r([X(748), lv(.5) + hr, cz1 - o], [X(816), lv(3.5) + hr, cz1 - o]);
  r([cx2 + o, lv(4.5) + hr, Z(1027)], [cx2 + o, lv(8.5) + hr, Z(1117)]);
  r([X(816), lv(9.5) + hr, cz2 + o], [X(748), lv(12.5) + hr, cz2 + o]);
  r([cx1 - o, lv(13.5) + hr, Z(1117)], [cx1 - o, lv(17.5) + hr, Z(1027)]);
}
stairSet(-FLOOR); stairSet(0); stairSet(FLOOR);
pbox('base', M.marbleDark, 650, 935, 905, 1209, -FLOOR - .45, -FLOOR - .2);       // pit
pbox('base', M.wall, 752, 1031, 812, 1114, -FLOOR - .2, 1.2);                     // central core
pbox('ceil', M.wall, 752, 1031, 812, 1114, 1.2, H + FLOOR);
// shaft walls continue above and below our storey
for (const [a, b, c, d, below] of [[635, 935, 650, 1209, 1], [905, 935, 921, 1209, 1], [650, 922, 921, 935, 0], [650, 1209, 921, 1224, 0]]) {
  if (below) pbox('base', M.wall, a, b, c, d, -FLOOR - .45, 0);
  pbox('ceil', M.wall, a, b, c, d, H, H + FLOOR);
}
solidP(748, 935, 905, 1027, 'stair'); solidP(650, 1027, 905, 1209, 'stair');
// lift front on the landing
{
  const fx = X(770), zc = Z(838.5);
  box('base', M.marbleDark, fx - .015, 0, zc - .62, fx, 2.32, zc + .62);
  box('base', M.steel, fx - .03, 0, zc - .46, fx - .015, 2.15, zc + .46);
  box('base', M.black, fx - .034, 0, zc - .002, fx - .03, 2.15, zc + .002, { cast: false });
  box('base', M.black, fx - .025, 1.1, Z(900) - .04, fx - .01, 1.24, Z(900) + .04, { cast: false });
  box('base', G.down, fx - .036, 2.2, zc - .12, fx - .03, 2.26, zc + .12, { cast: false });
}
box('base', M.brass, X(637) - .01, 1.55, Z(906), X(637), 1.67, Z(918));                               // unit number plate

// ───────── context: this storey sits in a mid-rise block, neighbours on both party walls ─────────
let mountains = null;
const BELOW = 5 * FLOOR, ABOVE = 3 * FLOOR, GROUND = -BELOW;
function facadeDraw(base, frameCol) {
  return (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${R() * .04})`; g.fillRect(R() * s, R() * s, 3, 3); }
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, s * .02, s, 4);
    const wx = s * .25, ww = s * .5, wy = s * .2, wh = s * .5;
    g.fillStyle = frameCol; g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
    const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, '#5d6b78'); gr.addColorStop(1, '#2a323b');
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = frameCol; g.fillRect(wx + ww / 2 - 3, wy, 6, wh);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(wx, wy + wh, ww, 6);
  };
}
function facadeMat(base, frameCol) { const t = canvasTex(512, facadeDraw(base, frameCol), 0); t.repeat.set(1 / 3, 1 / FLOOR); return mat({ map: t, roughness: .85 }, .5); }
const FAC = [facadeMat('#d8cbb6', '#3a3a3a'), facadeMat('#c9c3b8', '#2b2b2b'), facadeMat('#e2dccf', '#6d5b48'), facadeMat('#b8aa94', '#2e2e2e'), facadeMat('#d3d0ca', '#444')];
const OWN = FAC[2];
for (const [a, b, c, d] of [[195, 245, 936, 935], [195, 1209, 936, 1750], [195, 935, 635, 1209], [921, 935, 936, 1209]]) {
  pbox('ext', OWN, a, b, c, d, GROUND, -.07, { cast: false });
  pbox('ceil', OWN, a, b, c, d, H + .25, H + .25 + ABOVE, { cast: false, nobake: true });
  pbox('ext', M.marbleDark, a - (a === 195 ? 4 : 0), b - (b === 245 ? 4 : 0), c + (c === 936 ? 4 : 0), d + (d === 1750 ? 4 : 0), -.3, -.07, { cast: false });   // slab edge
}
// attached neighbours on the party walls: west one taller, east one lower (its roof is visible)
const W0 = X(195), E0 = X(936), N0 = Z(245), S0 = Z(1750);
box('ext', FAC[0], W0 - 10, GROUND, N0 + 1.5, W0, GROUND + 5 * FLOOR, S0 - .5, { cast: false });
box('ext', M.wallExt, W0 - 10.1, GROUND + 5 * FLOOR, N0 + 1.4, W0, GROUND + 5 * FLOOR + .6, S0 - .4, { cast: false });
box('ext', FAC[3], E0, GROUND, N0 + 2.5, E0 + 10, GROUND + 4 * FLOOR, S0 - 1, { cast: false });
box('ext', M.wallExt, E0, GROUND + 4 * FLOOR, N0 + 2.4, E0 + 10.1, GROUND + 4 * FLOOR + .6, S0 - .9, { cast: false });
box('ext', M.pebble, E0 + .2, GROUND + 4 * FLOOR + .01, N0 + 2.6, E0 + 9.9, GROUND + 4 * FLOOR + .05, S0 - 1.1, { cast: false });
// ground, street in front (south), yards behind
box('ext', mat({ color: 0x5b5e62, roughness: .95 }, .3), -400, GROUND - .2, -400, 400, GROUND, 400, { cast: false });
box('ext', M.pave, -60, GROUND, S0 + .1, 70, GROUND + .02, S0 + 3.5, { cast: false });
box('ext', M.grass, W0 - 30, GROUND, N0 - 9, E0 + 30, GROUND + .03, N0 - .1, { cast: false });
const NB = [];
for (let i = 0; i < 80; i++) {
  const a = R() * Math.PI * 2, d = 30 + R() * 150, cx = 4.75 + Math.cos(a) * d, cz = 9.65 + Math.sin(a) * d;
  if (cz > S0 && cz < S0 + 22 && Math.abs(cx - 4.75) < 60) continue;           // keep the street open
  if (Math.abs(cx - 4.75) < 26 && cz > N0 - 14 && cz < S0 + 22) continue;      // our own block
  const w = 10 + R() * 14, dd = 16 + R() * 14, floors = 4 + ((R() * 9) | 0);
  NB.push([cx - w / 2, cz - dd / 2, cx + w / 2, cz + dd / 2, GROUND + floors * FLOOR]);
}
for (const [x1, z1, x2, z2, top] of NB) {
  box('ext', FAC[(R() * FAC.length) | 0], x1, GROUND, z1, x2, top, z2, { cast: false });
  box('ext', M.wallExt, x1 - .1, top, z1 - .1, x2 + .1, top + .6, z2 + .1, { cast: false });
}
{
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
  const ridge = (col, amp, base, k) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, 256);
    for (let x = 0; x <= 2048; x += 8) g.lineTo(x, base - amp * (.5 + .5 * Math.sin(x * .00307 * 2 + k) * Math.sin(x * .00614 * 3 + k * 2) + .25 * Math.sin(x * .0368 + k)));
    g.lineTo(2048, 256); g.fill(); };
  ridge('rgba(150,165,182,.9)', 110, 210, 1); ridge('rgba(120,134,150,.95)', 70, 235, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(700, 700, 140, 64, 1, true), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, depthWrite: false }));
  m.position.set(4.75, GROUND + 55, 9.65); groups.ext.add(m); mountains = m;
}


flush();
// contact-shadow strips
for (const gn of ['base', 'stage']) if (aoGeos[gn].length) { const m = new THREE.Mesh(mergeGeometries(aoGeos[gn]), aoMat); m.renderOrder = 1; groups[gn].add(m); }
if (aoCeil.length) { const m = new THREE.Mesh(mergeGeometries(aoCeil), aoMat); m.renderOrder = 1; groups.ceil.add(m); }

// ───────────────────────── lights ─────────────────────────
const hemi = new THREE.HemisphereLight(0xdde7f2, 0x9a8a76, .55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 4.2);
const HC = new THREE.Vector3(4.75, 0, 9.65);
sun.position.copy(HC).add(new THREE.Vector3(-7, 13, 10));
sun.target.position.copy(HC); scene.add(sun, sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(TQ.shadow, TQ.shadow);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
sun.shadow.bias = -.0004; sun.shadow.normalBias = .025; sun.shadow.radius = 3;
const roomLights = [];
for (const [px, pz, k, y] of [
  [421, 1129, 1, 2.5], [426, 1528, 1, 2.5], [760, 1390, .9, 2.6], [840, 1620, .5, 2.6], [570, 840, .6, 2.5], [500, 695, .6, 2.6],
  [320, 450, .8, 2.6], [560, 470, .8, 2.6], [800, 430, .9, 2.6], [280, 840, .5, 2.4], [710, 860, .5, 2.6], [860, 690, .4, 2.4],
  [700, 1165, .8, .4],                                    // stairwell (lights the flights going down)
]) {
  roomLights.push({ p: new THREE.Vector3(X(px), y, Z(pz)), k });
}
// Every point light costs every pixel, even in rooms behind walls. A small fixed pool follows the visitor and
// takes the nearest fixtures (a light reaches 6.5 m). The pool size stays fixed, so shaders never recompile.
const lightPool = Array.from({ length: { low: 3, medium: 5, high: 7 }[QUAL] }, () => { const l = new THREE.PointLight(0xffd8a8, 0, 6.5, 1.6); scene.add(l); return l; });
let lightMul = 2.6, lightAt = new THREE.Vector3(1e9, 0, 0);
function assignLights(x, z, force) {
  if (!force && Math.hypot(x - lightAt.x, z - lightAt.z) < .25) return;
  lightAt.set(x, 0, z);
  const near = roomLights.map(r => [Math.hypot(r.p.x - x, r.p.z - z), r]).sort((a, b) => a[0] - b[0]);
  lightPool.forEach((l, i) => { const r = near[i][1]; l.position.copy(r.p); l.intensity = r.k * lightMul; });
}

// ───────────────────────── sky ─────────────────────────
function skyTex(day) {
  return canvasTex(512, (g, s) => {
    const gr = g.createLinearGradient(0, 0, 0, s);
    if (day) { gr.addColorStop(0, '#6f9ccc'); gr.addColorStop(.48, '#cfe0ee'); gr.addColorStop(.52, '#d9d4c8'); gr.addColorStop(1, '#8f8a7c'); }
    else { gr.addColorStop(0, '#05070d'); gr.addColorStop(.5, '#1a2236'); gr.addColorStop(.52, '#0d0e10'); gr.addColorStop(1, '#050505'); }
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
}
const SKY = { day: skyTex(true), night: skyTex(false) };
SKY.day.mapping = SKY.night.mapping = THREE.EquirectangularReflectionMapping;
// real sky photographs (Poly Haven HDRIs) for the background and for reflections / image-based light
const ENV = { day: scene.environment, night: scene.environment };
{
  const rl = new RGBELoader();
  const load = (file, key) => rl.load('assets/hdri/' + file, t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    SKY[key] = t; ENV[key] = pmrem.fromEquirectangular(t).texture;
    applyLighting();
  });
  load(`kloofendal_48d_partly_cloudy_puresky_${QUAL === 'high' ? '2k' : '1k'}.hdr`, 'day');
  load('satara_night_1k.hdr', 'night');
}

let night = false;
function applyLighting() {
  scene.background = night ? SKY.night : SKY.day;
  scene.environment = night ? ENV.night : ENV.day;
  scene.backgroundIntensity = night ? .35 : 1;
  scene.fog = new THREE.Fog(night ? 0x0b0e16 : 0xcfd8e0, 90, 650);
  if (mountains) mountains.material.opacity = night ? .25 : 1;
  sun.intensity = night ? 0 : 5.5;
  hemi.intensity = night ? .04 : .22;
  for (const m of MATS) m.envMapIntensity = m.userData.env * (night ? .08 : .5);
  for (const m of EMIS) m.emissiveIntensity = m.userData.k * (night ? 2.2 : .9);
  lightMul = night ? 9 : 2.6; assignLights(lightAt.x, lightAt.z, true);
  renderer.toneMappingExposure = night ? 1.05 : 1.0;
  renderer.shadowMap.needsUpdate = true; dirty = 3;
}

// ───────────────────────── walking ─────────────────────────
const EYE = 1.6, RAD = .27;
const me = { x: X(560), z: Z(1640), yaw: 0.45, pitch: -0.04 };
let vel = { x: 0, z: 0 }, goal = null, fly = null, dirty = 3;
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; dirty = 3; });
addEventListener('keyup', e => { keys[e.code] = false; });
function blocked(x, z, r = RAD) { for (const s of solids) if (!s.off && x > s.x1 - r && x < s.x2 + r && z > s.z1 - r && z < s.z2 + r) return true; return false; }
function resolve(x, z) {
  for (let it = 0; it < 3; it++) for (const s of solids) {
    if (!s.off && x > s.x1 - RAD && x < s.x2 + RAD && z > s.z1 - RAD && z < s.z2 + RAD) {
      const dl = x - (s.x1 - RAD), dr = s.x2 + RAD - x, du = z - (s.z1 - RAD), dd = s.z2 + RAD - z, m = Math.min(dl, dr, du, dd);
      if (m === dl) x = s.x1 - RAD; else if (m === dr) x = s.x2 + RAD; else if (m === du) z = s.z1 - RAD; else z = s.z2 + RAD;
    }
  }
  return [x, z];
}
function step(dt) {
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / fly.d);
    const e = fly.t < .5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2;
    me.x = fly.a.x + (fly.b.x - fly.a.x) * e; me.z = fly.a.z + (fly.b.z - fly.a.z) * e;
    let dy = fly.b.yaw - fly.a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    me.yaw = fly.a.yaw + dy * e; me.pitch = fly.a.pitch + (fly.b.pitch - fly.a.pitch) * e;
    if (fly.t >= 1) fly = null;
    return true;
  }
  let f = 0, s = 0;
  if (keys.KeyW || keys.ArrowUp) f += 1; if (keys.KeyS || keys.ArrowDown) f -= 1;
  if (keys.KeyD) s += 1; if (keys.KeyA) s -= 1;
  if (keys.ArrowLeft) me.yaw += dt * 1.8; if (keys.ArrowRight) me.yaw -= dt * 1.8;
  f += joy.y; s += joy.x;
  const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  let tx = (fx * f + rx * s), tz = (fz * f + rz * s);
  if (f || s) goal = null;
  if (goal) {
    const dx = goal.x - me.x, dz = goal.z - me.z, d = Math.hypot(dx, dz);
    if (d < .08) goal = null; else { tx = dx / d * Math.min(1, d * 1.6); tz = dz / d * Math.min(1, d * 1.6); }
  }
  const sp = 1.7, k = 1 - Math.exp(-dt * 9);
  vel.x += (tx * sp - vel.x) * k; vel.z += (tz * sp - vel.z) * k;
  if (Math.abs(vel.x) + Math.abs(vel.z) < .002 && !goal) { vel.x = vel.z = 0; return keys.ArrowLeft || keys.ArrowRight; }
  const px = me.x, pz = me.z;
  [me.x, me.z] = resolve(me.x + vel.x * dt, me.z + vel.z * dt);
  if (goal && Math.hypot(me.x - px, me.z - pz) < sp * dt * .15) { goal.stuck = (goal.stuck || 0) + dt; if (goal.stuck > .35) goal = null; }
  return true;
}
function flyTo(x, z, yaw, pitch = -.04, d = 1.1) { goal = null; fly = { a: { ...me }, b: { x, z, yaw, pitch }, t: 0, d }; dirty = 3; }

// joystick (touch)
const joy = { x: 0, y: 0 };
{
  const el = document.getElementById('joy'), knob = el.firstElementChild;
  let id = null, cx = 0, cy = 0;
  el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; e.stopPropagation(); move(e); });
  const move = e => {
    if (e.pointerId !== id) return;
    let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy), m = 42;
    if (d > m) { dx *= m / d; dy *= m / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`; joy.x = dx / m; joy.y = -dy / m; dirty = 3; hideHint();
  };
  el.addEventListener('pointermove', move);
  const end = e => { if (e.pointerId !== id) return; id = null; joy.x = joy.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

// look by dragging; tap the floor to walk there
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const cvs = renderer.domElement;
let drag = null;
cvs.addEventListener('pointerdown', e => { if (doll) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }; cvs.setPointerCapture(e.pointerId); });
cvs.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const k = isTouch ? .0055 : .0042;
  me.yaw += (e.clientX - drag.x) * k; me.pitch = Math.max(-1.2, Math.min(1.1, me.pitch + (e.clientY - drag.y) * k));
  drag.x = e.clientX; drag.y = e.clientY; dirty = 3; fly = null; hideHint();
});
cvs.addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const moved = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy), quick = performance.now() - drag.t < 400;
  drag = null;
  if (moved < 7 && quick) {
    const lf = pickLeaf(e);
    if (lf) { toggleLeaf(lf); hideHint(); return; }
    const hit = pickFloor(e);
    if (hit && !blocked(hit.x, hit.z, RAD * .8)) { goal = { x: hit.x, z: hit.z }; fly = null; dirty = 3; hideHint(); pulse(hit); }
  }
});
cvs.addEventListener('wheel', e => { if (doll) return; camera.fov = Math.max(40, Math.min(85, camera.fov + e.deltaY * .02)); camera.updateProjectionMatrix(); dirty = 3; }, { passive: true });
function toggleLeaf(lf) { const open = !(lf.ang > .01); for (const L of lf.group ? sliderGroups[lf.group] : [lf]) L.target = open ? L.maxA : 0; dirty = 3; }
function sliderHitsPlayer(L, a) {
  if (doll) return false;
  const x = L.bx + L.dirv[0] * a, z = L.bz + L.dirv[1] * a;
  return me.x > x - RAD && me.x < x + L.ex + RAD && me.z > z - RAD && me.z < z + L.ez + RAD;
}
function pickLeaf(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const vis = clickable.filter(m => { for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; });
  const blockers = [...groups.base.children, ...(groups.stage.visible ? groups.stage.children : [])].filter(m => m.isMesh && m.material !== aoMat && !m.material.transparent);
  const h = ray.intersectObjects([...vis, ...blockers], false)[0];
  if (!h || !h.object.userData.leaf || h.distance > (doll ? 80 : 9)) return null;
  return h.object.userData.leaf;
}
function pickFloor(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const vis = floorMeshes.filter(m => m.parent.visible);
  const blockers = [...groups.base.children, ...(groups.stage.visible ? groups.stage.children : []), ...(groups.ceil.visible ? groups.ceil.children : [])].filter(m => m.isMesh && m.material !== aoMat && !m.material.transparent);
  const h = ray.intersectObjects([...new Set([...vis, ...blockers])], true)[0];
  if (!h || !floorMeshes.includes(h.object) || h.point.y > .1) return null;
  return h.point;
}
// target marker
const marker = new THREE.Mesh(new THREE.RingGeometry(.16, .21, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
scene.add(marker);
let markerT = 0;
function pulse(p) { marker.position.set(p.x, .02, p.z); markerT = 1; }

// ───────────────────────── dollhouse view ─────────────────────────
const orbit = new OrbitControls(camera, cvs);
orbit.enabled = false; orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * .45; orbit.minDistance = 6; orbit.maxDistance = 45;
orbit.target.set(4.75, 0, 9.65);
orbit.addEventListener('change', () => dirty = 3);
let doll = false, savedFov = 72;
function setDoll(on) {
  doll = on; document.body.classList.toggle('doll', on);
  groups.ceil.visible = !on;
  orbit.enabled = on;
  document.getElementById('bDoll').textContent = on ? 'ورود به خانه' : 'نمای از بالا';
  document.getElementById('bDoll').classList.toggle('on', on);
  if (on) { savedFov = camera.fov; camera.fov = 45; camera.position.set(4.75 + 10, 26, 9.65 + 16); orbit.target.set(4.75, 0, 9.65); }
  else { camera.fov = savedFov; }
  camera.updateProjectionMatrix(); renderer.shadowMap.needsUpdate = true; dirty = 3;
}
cvs.addEventListener('click', e => { if (!doll) return; const lf = pickLeaf(e); if (lf) toggleLeaf(lf); });
cvs.addEventListener('dblclick', e => { if (!doll) return; const h = pickFloor(e); if (h && !blocked(h.x, h.z)) { setDoll(false); me.x = h.x; me.z = h.z; dirty = 3; } });

// ───────────────────────── UI ─────────────────────────
const ROOMS = [
  ['نشیمن', X(560), Z(1640), .45],
  ['آشپزخانه', X(560), Z(1300), -2.13, -.1],
  ['مطبخ', X(830), Z(1570), -2.67, -.12],
  ['ورودی', X(595), Z(860), 2.7],
  ['راهرو', X(610), Z(700), 1.57],
  ['خواب مستر', X(720), Z(565), -.75],
  ['خواب ۱', X(400), Z(600), .57],
  ['خواب ۲', X(480), Z(585), -.87],
  ['حمام', X(325), Z(772), 2.8, -.3],
  ['بالکن', X(560), Z(310), 0],
  ['پاگرد و پله', X(680), Z(805), -2.56, -.08],
];
const roomsEl = document.getElementById('rooms');
for (const [name, x, z, yaw, pitch] of ROOMS) {
  const b = document.createElement('button'); b.className = 'chip'; b.textContent = name;
  b.onclick = () => { if (doll) setDoll(false); flyTo(x, z, yaw, pitch ?? -.04); hideHint(); };
  roomsEl.appendChild(b);
}
document.getElementById('bDoll').onclick = () => { if (doll) { setDoll(false); } else setDoll(true); };
document.getElementById('bNight').onclick = e => { night = !night; e.target.textContent = night ? 'روز' : 'شب'; e.target.classList.toggle('on', night); applyLighting(); };
document.getElementById('bFurn').onclick = e => {
  const on = !groups.stage.visible; groups.stage.visible = on;
  e.target.classList.toggle('on', on); e.target.textContent = on ? 'لوازم: روشن' : 'لوازم: خاموش';
  stageSolids.forEach(s => s.off = !on); for (const L of leaves) L.maxA = L.maxA0; computeSwingLimits(); renderer.shadowMap.needsUpdate = true; dirty = 3;
};
let hintOn = true;
function hideHint() { if (!hintOn) return; hintOn = false; document.getElementById('hint').style.opacity = 0; }
setTimeout(hideHint, 9000);

// minimap
const mapC = document.querySelector('#map canvas'), mg = mapC.getContext('2d');
const MS = 20, MO = .3;
function drawMap() {
  mg.clearRect(0, 0, mapC.width, mapC.height);
  mg.fillStyle = 'rgba(255,255,255,.10)'; mg.fillRect((X(211) + MO) * MS, (Z(260) + MO) * MS, (X(921) - X(211)) * MS, (Z(1735) - Z(260)) * MS);
  mg.fillStyle = 'rgba(140,170,120,.35)';
  for (const [a, b, c, d] of BALC) mg.fillRect((X(a) + MO) * MS, (Z(b) + MO) * MS, (X(c) - X(a)) * MS, (Z(d) - Z(b)) * MS);
  for (const s of solids) {
    if (s.tag !== 'wall' && s.tag !== 'win' && s.tag !== 'door') continue;
    mg.fillStyle = s.tag === 'win' ? 'rgba(150,200,230,.9)' : s.tag === 'door' ? 'rgba(210,180,124,.9)' : 'rgba(240,236,230,.95)';
    mg.fillRect((s.x1 + MO) * MS, (s.z1 + MO) * MS, Math.max(1.5, (s.x2 - s.x1) * MS), Math.max(1.5, (s.z2 - s.z1) * MS));
  }
  const x = (me.x + MO) * MS, y = (me.z + MO) * MS;
  mg.fillStyle = 'rgba(210,180,124,.35)'; mg.beginPath(); mg.moveTo(x, y);
  mg.arc(x, y, 34, -Math.PI / 2 - me.yaw - .55, -Math.PI / 2 - me.yaw + .55); mg.fill();
  mg.fillStyle = '#d2b47c'; mg.beginPath(); mg.arc(x, y, 6, 0, 7); mg.fill();
  mg.strokeStyle = '#1a1814'; mg.lineWidth = 2; mg.stroke();
}
mapC.addEventListener('click', e => {
  const r = mapC.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * mapC.width / MS - MO, z = (e.clientY - r.top) / r.height * mapC.height / MS - MO;
  if (x < X(211) || x > X(921) || z < Z(252) || z > Z(1742) || blocked(x, z)) return;
  if (doll) setDoll(false);
  flyTo(x, z, me.yaw, me.pitch, .9);
});

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); dirty = 3; });

// ───────────────────────── downloaded models ─────────────────────────
// models are meshopt-compressed GLBs with KTX2 textures (6 MB for all of them instead of 19 MB)
const GLB = new GLTFLoader().setKTX2Loader(ktx2), modelCache = {};
const meshoptReady = import('./engine/meshopt_decoder.mjs').then(({ MeshoptDecoder: D }) => D.ready.then(() => GLB.setMeshoptDecoder(D)));
function loadModel(id) {
  return modelCache[id] ||= meshoptReady.then(() => new Promise((res, rej) => GLB.load(`assets/models/${id}.glb`, gl => {
    gl.scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material;
      // picture-frame glass: its texture is mostly opaque dark and hides the artwork → a clear, faintly reflective pane
      if (/glass/i.test(m.name) && !m.userData.fixed) { m.userData.fixed = true; m.map = null; m.color.set(0xffffff); m.transparent = true; m.opacity = .1; m.roughness = .05; m.roughnessMap = null; m.depthWrite = false; o.castShadow = false; }
      if (!MATS.includes(m)) { m.userData.env = .7; m.envMapIntensity = .7 * (night ? .08 : .5); MATS.push(m); }
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = maxAniso;
    });
    simplifier().then(async S => {
      gl.scene.traverse(o => { if (o.isMesh && /dirt|pebble/i.test(o.name) && triCount(o.geometry) > 5000) o.geometry = reduced(S, o.geometry, .1, .02); });
      await addLod(gl.scene, 30000, .3, 3.2);
    }).catch(e => console.warn('simplify', id, e)).then(() => res(gl.scene));
  }, undefined, rej)));
}
// scale a model uniformly so it fits w × d (× hgt); back at z = 0 when `back`, otherwise centred; base at y = 0
function fit(model, sl) {
  const c = model.clone(true), b = new THREE.Box3().setFromObject(c), sz = b.getSize(new THREE.Vector3());
  const k = Math.min(sl.w / sz.x, sl.d / sz.z, sl.hgt ? sl.hgt / sz.y : Infinity);
  c.scale.setScalar(k);
  c.position.set(-(b.min.x + sz.x / 2) * k, sl.centerY ? -(b.min.y + sz.y / 2) * k : -b.min.y * k, sl.back ? -b.min.z * k : -(b.min.z + sz.z / 2) * k);
  return { obj: c, top: sz.y * k };
}
// ───────── geometry reduction (meshoptimizer): new index buffer over the same vertices, so it costs no extra vertex memory ─────────
let SIMP = null;
async function simplifier() { if (!SIMP) { const { MeshoptSimplifier: S } = await import('./engine/meshopt_simplifier.mjs'); await S.ready; SIMP = S; } return SIMP; }
function reduced(S, geo, ratio, err) {
  const p = geo.attributes.position, pos = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); }
  const idx = geo.index ? Uint32Array.from(geo.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i);
  const [out] = S.simplify(idx, pos, 3, 3 * Math.floor(ratio * idx.length / 3), err, ['LockBorder']);
  const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setIndex(new THREE.BufferAttribute(out, 1)); g.groups = geo.groups;
  if (!geo.boundingSphere) geo.computeBoundingSphere(); g.boundingSphere = geo.boundingSphere; g.boundingBox = geo.boundingBox;
  return g;
}
const triCount = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
// detailed meshes swap to a light version beyond `far` metres (scanned sofa fabric is ~200k triangles a piece)
async function addLod(root, minTris, ratio, far, nearRatio = 0) {
  const S = await simplifier(), list = [];
  root.traverse(o => { if (o.isMesh && triCount(o.geometry) > minTris) list.push(o); });
  for (const o of list) {
    const full = o.geometry, low = o.clone(); low.geometry = reduced(S, full, ratio, .004);
    if (nearRatio) o.geometry = reduced(S, full, nearRatio, .0008);   // scans carry many triangles on flat areas: halve them below 1 mm of error
    const lod = new THREE.LOD(); lod.name = o.name; lod.position.copy(o.position); lod.quaternion.copy(o.quaternion); lod.scale.copy(o.scale);
    o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); low.position.set(0, 0, 0); low.quaternion.identity(); low.scale.set(1, 1, 1);
    const parent = o.parent; parent.remove(o); lod.addLevel(o, 0, .15); lod.addLevel(low, far, .15); parent.add(lod);
  }
}

// the owner's sofas: their engine builds the scanned geometry from the signed pack, with its own fabric / wood surfaces
const mashCache = {};
function loadMash(id) {
  return mashCache[id] ||= (async () => {
    const [{ loadPack }, { buildScan, SURF }, { slot }, { addLegs }] = await Promise.all([import('./engine/pack.js'), import('./engine/scan.js'), import('./engine/product.js'), import('./engine/legs.js')]);
    const P = await loadPack(id), Mp = P.parts.main, key = s => id + '_' + s;
    const g = buildScan(Mp, Object.fromEntries(Mp.slots.map(s => [s.slot, key(s.slot)])));
    const mats = {};
    if (id === 'modern') {
      mats[key('fabric')] = await SURF.upholstery('#cbc4b7', Mp, 'chenille');
      mats[key('frame')] = await SURF.wood('#4a2e1c', Mp, { grain: 1.1, finish: 'satin' });
    } else {
      addLegs(g, [{ b: [.2311, 0, .3127], d: [-.1785, .9651, -.1915], len: .2 }, { b: [-.2311, 0, .3127], d: [.1785, .9651, -.1915], len: .2 }, { b: [.2436, 0, -.0981], d: [-.1435, .9778, .1525], len: .18 }, { b: [-.2436, 0, -.0981], d: [.1435, .9778, .1525], len: .18 }], { r0: .0148, r1: .027, mat: key('legs') });
      mats[key('fabric')] = await SURF.upholstery('#d9d1c3', Mp, 'boucle');
      mats[key('legs')] = await SURF.wood('#c49a6c', { half: 1 }, { grain: 1.1, finish: 'matte' });
    }
    for (const m of Object.values(mats)) { m.userData.env = .7; m.envMapIntensity = .7 * (night ? .08 : .5); MATS.push(m); }
    g.traverse(o => { if (!o.isMesh) return; for (const k in mats) if (o.material === slot[k]) o.material = mats[k]; o.castShadow = o.receiveShadow = true; });
    await addLod(g, 20000, QUAL === 'low' ? .12 : .18, QUAL === 'low' ? 2.6 : 3.4, QUAL === 'high' ? .6 : .45).catch(e => console.warn('lod', e));
    return g;
  })();
}
function fillSlots() {
  const pending = SLOTS.splice(0);
  for (const sl of pending.filter(q => q.mash)) loadMash(sl.mash).then(src => {
    const c = src.clone(true), b = new THREE.Box3().setFromObject(c);
    c.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -b.min.z);           // back against z = 0, standing on the floor
    sl.g.clear(); sl.g.add(c); renderer.shadowMap.needsUpdate = true; dirty = 3;
  }).catch(e => { console.warn('sofa', sl.mash, e); window.__dl?.failed.push('sofa ' + sl.mash); });
  for (const sl of pending.filter(q => !q.mash)) loadModel(sl.id).then(model => {
    const { obj, top } = fit(model, sl);
    if (sl.at) { obj.position.x += sl.at[0]; obj.position.y += sl.at[1]; obj.position.z += sl.at[2]; }
    else sl.g.clear();
    sl.g.add(obj);
    if (sl.then) { sl.then(top); fillSlots(); }
    renderer.shadowMap.needsUpdate = true; dirty = 3;
  }).catch(() => { window.__dl?.failed.push('model ' + sl.id); if (sl.fallback && !sl.g.children.length) sl.fallback(); dirty = 3; });
}
fillSlots();

// ───────────────────────── baked ambient occlusion (Blender / Cycles, see bake/README) ─────────────────────────
if (!new URLSearchParams(location.search).has('nobake')) new GLTFLoader().load('assets/bake/ao.glb', gl => {
  const geos = {}; gl.scene.traverse(o => { if (o.isMesh) geos[o.name] = o.geometry; });
  const aoT = loader.load(`assets/bake/ao_${TQ.ao}.jpg`, texDone);
  aoT.channel = 1; aoT.flipY = false; aoT.colorSpace = THREE.NoColorSpace;
  const clones = new Map();
  for (const m of bakeMeshes) {
    const geo = geos[m.name]; if (!geo || !geo.attributes.uv1) continue;
    // guard against a stale bake: the baked mesh must cover exactly the same box as the one built now
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); geo.computeBoundingBox();
    const A = m.geometry.boundingBox, B = geo.boundingBox;
    if (A.min.distanceTo(B.min) > .01 || A.max.distanceTo(B.max) > .01) continue;
    m.geometry.dispose(); m.geometry = geo;
    let c = clones.get(m.material);
    if (!c) { c = m.material.clone(); (m.material.userData.clones ||= []).push(c); c.aoMap = aoT; c.aoMapIntensity = .85; c.userData = { env: m.material.userData.env }; c.envMapIntensity = m.material.envMapIntensity; MATS.push(c); clones.set(m.material, c); }
    m.material = c;
  }
  renderer.shadowMap.needsUpdate = true; dirty = 3;
}, undefined, () => {});
// export the static architecture for baking: __tour.exportBake() → GLB ArrayBuffer
async function exportBake() {
  const { GLTFExporter } = await import('../lib/three/addons/exporters/GLTFExporter.js');
  const sc = new THREE.Scene(), dm = new THREE.MeshStandardMaterial();
  for (const m of bakeMeshes) { const mm = new THREE.Mesh(m.geometry, dm); mm.name = m.name; sc.add(mm); }
  return new Promise((res, rej) => new GLTFExporter().parse(sc, res, rej, { binary: true }));
}

// ───────────────────────── quality button ─────────────────────────
{
  const b = document.getElementById('bQual'), names = { low: 'پایین', medium: 'متوسط', high: 'بالا' }, order = ['low', 'medium', 'high'];
  b.textContent = 'کیفیت: ' + names[QUAL];
  b.onclick = () => { location.search = '?q=' + order[(order.indexOf(QUAL) + 1) % 3]; };
}

// ───────────────────────── loop ─────────────────────────
computeSwingLimits();
applyLighting();
let last = performance.now(), lastMap = '';
let perfT = 0, perfN = 0, wasRendering = false;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now;
  if (wasRendering) { perfT += raw; perfN++; if (perfN >= 30) { if (perfT / perfN > .04 && pixelRatio > .76) { pixelRatio = Math.max(.75, pixelRatio - .25); renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight); } perfT = perfN = 0; } }
  wasRendering = false;
  let moving = false;
  if (doll) { orbit.update(); }
  else { moving = step(dt); camera.position.set(me.x, EYE, me.z); camera.rotation.set(me.pitch, me.yaw, 0); }
  { const f = doll ? orbit.target : me; assignLights(f.x, f.z); }
  let swinging = false;
  for (const L of leaves) {
    if (L.ang === L.target) continue;
    const d = L.target - L.ang, stepA = dt * (L.slide ? 1.2 : 2.6);
    const na = Math.abs(d) <= stepA ? L.target : L.ang + Math.sign(d) * stepA;
    if (L.slide ? (d < 0 && sliderHitsPlayer(L, na)) : ((L.room && hitsPlayer(L, na)) || (d > 0 && hitsLeaves(L, na)))) { L.target = L.ang; renderer.shadowMap.needsUpdate = true; continue; }
    L.ang = na;
    if (L.slide) sliderPos(L); else { L.pivot.rotation.y = L.base + L.sign * L.ang; leafSolid(L); }
    swinging = true;
    if (L.ang === L.target) renderer.shadowMap.needsUpdate = true;
  }
  if (swinging) moving = true;
  if (markerT > 0) { markerT = Math.max(0, markerT - dt * 1.4); marker.material.opacity = markerT * .9; marker.scale.setScalar(1 + (1 - markerT) * .6); moving = true; }
  if (!moving && dirty <= 0 && !renderer.shadowMap.needsUpdate) return;
  dirty--;
  renderer.render(scene, camera); wasRendering = true;
  const key = me.x.toFixed(2) + me.z.toFixed(2) + me.yaw.toFixed(2);
  if (key !== lastMap) { lastMap = key; drawMap(); }
}
window.__tour = { me, leaves, camera, orbit, exportBake, QUAL, GPU, renderer, scene, bakeMeshes, set: o => { Object.assign(me, o); dirty = 3; }, go: (i) => { const r = ROOMS[i]; Object.assign(me, { x: r[1], z: r[2], yaw: r[3], pitch: r[4] ?? -.04 }); dirty = 3; } };
requestAnimationFrame(frame);
// ───────────────────────── loading screen ─────────────────────────
// The house stays hidden until every file has downloaded and every model is ready. If anything still fails
// after the retries, it is never shown half-built: the screen offers to try again instead.
{
  const el = document.getElementById('load'), bar = el.querySelector('#prog .track i'), pct = el.querySelector('#prog .row b'), msg = el.querySelector('#prog .row span');
  const DL = window.__dl || { bytes: 0, est: 27, failed: [] }, mgr = THREE.DefaultLoadingManager;
  const fa = (n, d = 0) => n.toLocaleString('fa-IR', { minimumFractionDigits: d, maximumFractionDigits: d });
  let done = false, phase = 'dl', quiet = null, shown = 0;
  const tick = () => {
    if (done) return;
    const mb = DL.bytes / 1048576, est = Math.max(DL.est, mb * 1.02);
    const p = phase === 'dl' ? Math.min(.94, mb / est * .94) : .97;      // last 6 %: preparing models, shaders
    shown = Math.max(shown, p); bar.style.width = (shown * 100).toFixed(1) + '%'; pct.textContent = fa(Math.round(shown * 100)) + '٪';
    msg.textContent = phase === 'dl' ? `در حال دانلود… ${fa(mb, 1)} از حدود ${fa(Math.round(est))} مگابایت` : 'در حال آماده‌سازی مبلمان و نور…';
    setTimeout(tick, 200);
  };
  tick();
  const fail = () => {
    done = true; bar.style.width = shown * 100 + '%'; bar.style.background = '#b0523f';
    msg.innerHTML = 'اینترنت قطع شد و بخشی از فایل‌ها دانلود نشد. <button id="retry" style="all:unset;cursor:pointer;color:var(--gold);text-decoration:underline">تلاش دوباره</button>';
    document.getElementById('retry').onclick = () => location.reload();
    console.warn('failed downloads', DL.failed);
  };
  const reveal = () => {
    if (done) return;
    if (DL.failed.length) return fail();
    done = true;
    bar.style.width = '100%'; pct.textContent = '۱۰۰٪'; msg.textContent = 'خوش آمدید';
    renderer.shadowMap.needsUpdate = true; dirty = 3;
    // compile every shader and upload every texture first, so the first frames do not stutter
    (renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve()).catch(() => {}).then(() => {
      renderer.render(scene, camera);
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 900); }, 250)));
    });
  };
  // repeat until nothing new appears: a finished model can start another (the vase waits for its table)
  const settle = async () => { for (;;) { const all = [...Object.values(modelCache), ...Object.values(mashCache)]; await Promise.allSettled(all); await new Promise(r => setTimeout(r, 300)); if (mgr.isLoading !== true && all.length === Object.keys(modelCache).length + Object.keys(mashCache).length) return; } };
  mgr.onError = url => DL.failed.push(url);
  mgr.onLoad = () => { clearTimeout(quiet); quiet = setTimeout(() => { if (done || mgr.isLoading === true) return; settle().then(() => { phase = 'prep'; setTimeout(() => { if (mgr.isLoading !== true) reveal(); }, 300); }); }, 600); };
  // in-flight state (LoadingManager has no public flag)
  const s0 = mgr.itemStart.bind(mgr), e0 = mgr.itemEnd.bind(mgr); let inflight = 0;
  mgr.itemStart = u => { inflight++; mgr.isLoading = true; s0(u); }; mgr.itemEnd = u => { inflight--; if (inflight <= 0) mgr.isLoading = false; e0(u); };
  setTimeout(() => { if (!done) el.querySelector('small').textContent = 'اینترنت کند است؛ دانلود ادامه دارد…'; }, 45000);
}
// plan overlay (the source drawing lives next to this file: plan.webp)
{ const p = document.getElementById('plan'); document.getElementById('bPlan').onclick = () => p.classList.add('on'); p.onclick = () => p.classList.remove('on'); }
