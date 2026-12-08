import * as THREE from 'three';
import { RoomEnvironment } from './lib/three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, mergeVertices } from './lib/three/addons/utils/BufferGeometryUtils.js';
import { OrbitControls } from './lib/three/addons/controls/OrbitControls.js';

// ───────────────────────── plan scale ─────────────────────────
// All plan coordinates below are pixels measured on the 1500×1815 plan image.
// Outer walls: x 227→1322 (12.60 m), y 315→1342 (11.80 m)  →  86.95 px per metre.
const S = 86.95, OX = 227, OZ = 315;
const X = p => (p - OX) / S, Z = p => (p - OZ) / S;
const H = 3.0;          // ceiling height
const DOOR_H = 2.15;
const PARAPET = H + 0.45;
const isTouch = matchMedia('(pointer:coarse)').matches;
if (isTouch) document.body.classList.add('touch');

// ───────────────────────── renderer ─────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
const maxAniso = renderer.capabilities.getMaxAnisotropy();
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
function matP(p, env = 0.7) { const m = new THREE.MeshPhysicalMaterial(p); m.envMapIntensity = env; m.userData.env = env; MATS.push(m); return m; }
function mat(p, env = 0.7) { const m = new THREE.MeshStandardMaterial(p); m.envMapIntensity = env; m.userData.env = env; MATS.push(m); return m; }
const loader = new THREE.TextureLoader();
function tx(file, metres, srgb = true) {
  const t = loader.load('tex/' + file, () => { dirty = 3; renderer.shadowMap.needsUpdate = true; });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso; t.repeat.set(1 / metres, 1 / metres); return t;
}
const T = {
  rug: canvasTex(1024, rugDraw, 0),
};
const NS = v => new THREE.Vector2(v, v);
const M = {
  wall: mat({ color: 0xf3f0ea, roughness: .9, normalMap: tx('painted_plaster_wall_nor_gl_1k.jpg', 2.2, false), normalScale: NS(.25) }, .65),
  wallExt: mat({ color: 0xe8e0d3, roughness: .95, normalMap: tx('painted_plaster_wall_nor_gl_1k.jpg', 2.5, false), normalScale: NS(.6) }, .5),
  ceil: mat({ color: 0xf8f6f2, roughness: .95 }, .6),
  skirt: mat({ color: 0xeae5dd, roughness: .45 }, .6),
  marble: mat({ map: tx('marble_01_diff_2k.jpg', 1.6), roughnessMap: tx('marble_01_rough_1k.jpg', 1.6, false), roughness: .55, normalMap: tx('marble_01_nor_gl_1k.jpg', 1.6, false), normalScale: NS(.3) }, .9),
  marbleDark: mat({ map: tx('marble_01_diff_2k.jpg', 1.3), color: 0x5a5650, roughness: .18 }, .9),
  quartz: matP({ map: canvasTex(1024, (g, s) => {
    g.fillStyle = '#f0eee9'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 26000; i++) { const c = R(); g.fillStyle = c < .5 ? `rgba(160,152,140,${R() * .35})` : c < .8 ? `rgba(255,255,255,${R() * .5})` : `rgba(110,104,96,${R() * .3})`; const r = .6 + R() * 1.6; g.fillRect(R() * s, R() * s, r, r); }
    for (let i = 0; i < 6; i++) { let x = R() * s, y = R() * s, a = R() * 6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 60; k++) { a += (R() - .5) * .3; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); } g.strokeStyle = 'rgba(150,142,132,.12)'; g.lineWidth = 1 + R() * 2; g.stroke(); }
  }, 0.9), roughness: .22, clearcoat: .6, clearcoatRoughness: .08 }, .9),
  oak: mat({ map: tx('herringbone_parquet_diff_2k.jpg', 1.8), roughnessMap: tx('herringbone_parquet_rough_1k.jpg', 1.8, false), roughness: .85, normalMap: tx('herringbone_parquet_nor_gl_1k.jpg', 1.8, false), normalScale: NS(.6) }, .7),
  walnut: matP({ map: tx('dark_wood_diff_1k.jpg', 1.2), color: 0xb9b3aa, normalMap: tx('dark_wood_nor_gl_1k.jpg', 1.2, false), normalScale: NS(.25), roughness: .55, clearcoat: .35, clearcoatRoughness: .3 }, .7),
  walnutV: matP({ map: (() => { const t = tx('dark_wood_diff_1k.jpg', 1.2); t.rotation = Math.PI / 2; return t; })(), color: 0xb9b3aa,
    normalMap: (() => { const t = tx('dark_wood_nor_gl_1k.jpg', 1.2, false); t.rotation = Math.PI / 2; return t; })(), normalScale: NS(.25), roughness: .55, clearcoat: .35, clearcoatRoughness: .3 }, .7),
  veneer: mat({ map: tx('oak_veneer_01_diff_1k.jpg', 1.0), roughness: .55 }, .7),
  tile: mat({ map: canvasTex(1024, tileDraw('#cfccc7', 'rgba(110,106,100,.5)', 2, .02), 1.2), roughness: .2 }, .9),
  wallTile: mat({ map: canvasTex(1024, tileDraw('#efede9', 'rgba(150,145,138,.45)', 2, .015), 1.2), roughness: .12 }, .9),
  darkTile: mat({ map: tx('marble_01_diff_2k.jpg', .8), color: 0x5e5a55, roughness: .3 }, .9),
  pave: mat({ map: tx('patterned_paving_diff_1k.jpg', 2.6), normalMap: tx('patterned_paving_nor_gl_1k.jpg', 2.6, false), roughness: .9 }, .5),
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
  doorEntry: mat({ map: tx('dark_wood_diff_1k.jpg', 1.0), color: 0xb9b3aa, roughness: .4 }, .7),
  fabric: mat({ color: 0xe4ddd1, roughness: 1, normalMap: tx('hessian_230_nor_gl_1k.jpg', .35, false), normalScale: NS(.8) }, .5),
  linen: mat({ color: 0xf3f0ea, roughness: .95, normalMap: tx('cotton_jersey_nor_gl_1k.jpg', .3, false), normalScale: NS(.5) }, .5),
  beige: mat({ color: 0xc9b9a0, roughness: 1, normalMap: tx('hessian_230_nor_gl_1k.jpg', .35, false), normalScale: NS(.8) }, .5),
  sage: mat({ color: 0x8c9884, roughness: 1, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .3, false) }, .5),
  navy: mat({ color: 0x34405a, roughness: 1, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .3, false) }, .5),
  velvet: mat({ color: 0x8a7a6a, roughness: .75, normalMap: tx('bi_stretch_nor_gl_1k.jpg', .4, false), normalScale: NS(.5) }, .5),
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
  const key = gn + m.uuid + (o.cast === false ? 0 : 1) + (o.floor ? 'f' : '');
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
function flush() {
  for (const b of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(b.geos, false), b.m);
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
  const pts = leafPts(L, a);
  for (const K of leaves) {
    if (K === L || K.ang < .05 || K.y0 > L.y0 + L.h || K.y0 + K.h < L.y0) continue;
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

// ═════════════════════════ THE PLAN ═════════════════════════
// Floors: marble everywhere inside, wood in bedrooms, tile in wet rooms (thin overlays)
box('base', M.marble, X(245), -.06, Z(332), X(1304), 0, Z(1325), { floor: true });
const floorOver = (m, a, b, c, d) => pbox('base', m, a, b, c, d, -.02, .003, { floor: true });
floorOver(M.oak, 571, 462, 957, 721);           // bedroom 1
floorOver(M.oak, 966, 332, 1304, 603);          // bedroom 2
floorOver(M.oak, 1008, 851, 1304, 1325);        // master suite + vestibule + dressing
floorOver(M.tile, 1088, 655, 1304, 799);        // bath
floorOver(M.darkTile, 1185, 655, 1304, 730);    // shower tray
floorOver(M.tile, 857, 851, 999, 998);          // laundry
floorOver(M.tile, 857, 1007, 999, 1177);        // toilet

// Exterior walls (north, west, east, south stubs)
extWall(227, 315, 1322, 332);
extWall(227, 332, 245, 1325);
extWall(1304, 332, 1322, 1325);
for (const [a, c] of [[227, 279], [520, 573], [813, 857], [947, 1039], [1279, 1322]]) extWall(a, 1325, c, 1342);
// South façade glazing (living ×2, master bedroom)
win(279, 1325, 520, 1342, 0, 2.7, true);
win(573, 1325, 813, 1342, 0, 2.7, true);
win(1039, 1325, 1279, 1342, 0, 2.7, true);
// Entrance door
door(857, 1325, 947, 1342, 'start', -1, { ext: true, h: 2.4, mat: M.doorEntry, thick: .06 });

// Light well surround
wall(562, 332, 571, 384);
win(562, 384, 571, 453, .9, 2.6);         // kitchen → light well
win(571, 453, 700, 462, .9, 2.6);         // bedroom 1 → light well
wall(700, 453, 870, 462);                 // solid pier behind bed 1
win(870, 453, 957, 462, .9, 2.6);
win(957, 332, 966, 453, .9, 2.6);         // bedroom 2 → light well
// Bedroom 1
wall(562, 453, 571, 730);
wall(562, 721, 966, 730);
wall(957, 453, 966, 644);
wall(957, 706, 966, 730);
door(957, 644, 966, 706, 'end', -1);
// Bedroom 2
wall(1035, 603, 1088, 612);
door(966, 603, 1035, 612, 'start', -1);
// Bath block
wall(1078, 603, 1088, 657);
door(1078, 657, 1088, 717, 'start', 1);
wall(1078, 717, 1088, 851);
wall(1088, 646, 1304, 655);
wall(1088, 799, 1304, 808);
wall(1078, 921, 1304, 930);
// Laundry / WC / lobby block
wall(848, 843, 857, 1186);
wall(848, 843, 862, 851);
door(862, 843, 933, 851, 'start', 1);
wall(933, 843, 1008, 851);
door(1008, 843, 1078, 851, 'end', 1);     // master suite vestibule
wall(857, 998, 999, 1007);
wall(999, 851, 1008, 1325);
door(857, 1177, 928, 1186, 'start', -1);
wall(928, 1177, 999, 1186);

// ───────── ceilings ─────────
const CT = .25;
const slab = (a, b, c, d) => pbox('ceil', M.ceil, a, b, c, d, H, H + CT);
slab(245, 332, 571, 453); slab(957, 332, 1304, 453); slab(245, 453, 1304, 730); slab(848, 730, 1304, 1325);
// living ceiling with a circular coffer (plan: Ø 2×195 px)
const LC = { x: X(547), z: Z(1028), r: 195 / S, r2: 155 / S };
{
  const sh = new THREE.Shape();
  sh.moveTo(X(245), Z(730)); sh.lineTo(X(848), Z(730)); sh.lineTo(X(848), Z(1325)); sh.lineTo(X(245), Z(1325)); sh.lineTo(X(245), Z(730));
  const hole = new THREE.Path(); hole.absarc(LC.x, LC.z, LC.r, 0, Math.PI * 2, true); sh.holes.push(hole);
  const g = new THREE.ShapeGeometry(sh, 64); g.rotateX(Math.PI / 2); g.translate(0, H, 0);
  add('ceil', M.ceil, g);
  const top = new THREE.BoxGeometry(X(848) - X(245), .05, Z(1325) - Z(730)); top.translate((X(245) + X(848)) / 2, H + .45, (Z(730) + Z(1325)) / 2);
  add('ceil', M.wallExt, top);
  const cyl = new THREE.CylinderGeometry(LC.r, LC.r, .22, 96, 1, true); cyl.translate(LC.x, H + .11, LC.z);
  const recess = new THREE.Mesh(cyl, mat({ color: 0xf7f5f1, roughness: .95, side: THREE.BackSide }, .6));
  recess.receiveShadow = true; groups.ceil.add(recess);
  const disc = new THREE.CircleGeometry(LC.r, 96); disc.rotateX(Math.PI / 2); disc.translate(LC.x, H + .22, LC.z);
  add('ceil', M.ceil, disc);
  // hidden LED cove + gilded ring + eight-point star (the motif drawn on the plan)
  const led = new THREE.TorusGeometry(LC.r - .03, .018, 8, 128); led.rotateX(Math.PI / 2); led.translate(LC.x, H + .03, LC.z);
  add('ceil', G.led, led, { cast: false });
  const ring = new THREE.TorusGeometry(LC.r2, .012, 8, 128); ring.rotateX(Math.PI / 2); ring.translate(LC.x, H + .2, LC.z);
  add('ceil', M.brass, ring, { cast: false });
  const starP = (r, rot) => { for (const o of [0, Math.PI / 4]) for (let k = 0; k < 4; k++) { const a1 = rot + o + k * Math.PI / 2, a2 = a1 + Math.PI / 2; seg('ceil', M.ceil, LC.x + Math.cos(a1) * r, LC.z + Math.sin(a1) * r, LC.x + Math.cos(a2) * r, LC.z + Math.sin(a2) * r, H + .2, .05, .035); } };
  starP(1.3, Math.PI / 4); starP(.85, Math.PI / 8); starP(.45, Math.PI / 4);
  // perimeter soffit (dashed rectangle on the plan) with LED line on its inner edge
  const sY = 2.8;
  pbox('ceil', M.ceil, 245, 730, 848, 765, sY, H); pbox('ceil', M.ceil, 245, 1290, 848, 1325, sY, H);
  pbox('ceil', M.ceil, 245, 765, 280, 1290, sY, H); pbox('ceil', M.ceil, 815, 765, 848, 1290, sY, H);
  const e = .012;
  box('ceil', G.led, X(280), sY - e, Z(765) - .01, X(815), sY, Z(765) + .01, { cast: false });
  box('ceil', G.led, X(280), sY - e, Z(1290) - .01, X(815), sY, Z(1290) + .01, { cast: false });
  box('ceil', G.led, X(280) - .01, sY - e, Z(765), X(280) + .01, sY, Z(1290), { cast: false });
  box('ceil', G.led, X(815) - .01, sY - e, Z(765), X(815) + .01, sY, Z(1290), { cast: false });
}
// recessed downlights
const downlights = [
  [330, 450], [480, 450], [330, 600], [480, 600],                     // kitchen
  [680, 520], [840, 520], [680, 660], [840, 660],                     // bedroom 1
  [1060, 420], [1220, 420], [1060, 540], [1220, 540],                 // bedroom 2
  [1010, 660], [1010, 780], [900, 790],                               // corridor
  [1130, 700], [1240, 690], [1240, 760],                              // bath
  [928, 925], [928, 1090], [905, 1255],                               // laundry, wc, lobby
  [1196, 865], [1080, 890], [1100, 1010], [1240, 1010], [1100, 1240], [1240, 1240], // master
  [330, 800], [760, 800], [330, 1255], [760, 1255],                   // living soffit corners
];
for (const [px, pz] of downlights) {
  const g = new THREE.CylinderGeometry(.045, .045, .01, 20); g.translate(X(px), (px < 848 && pz > 730 ? 2.8 : H) - .004, Z(pz));
  add('ceil', G.down, g, { cast: false });
  const r = new THREE.TorusGeometry(.05, .008, 6, 20); r.rotateX(Math.PI / 2); r.translate(X(px), (px < 848 && pz > 730 ? 2.8 : H) - .006, Z(pz));
  add('ceil', M.steel, r, { cast: false });
}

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
function stool(px, pz, gn = cur()) {
  const x = X(px), z = Z(pz);
  put(gn, M.leather, new THREE.CylinderGeometry(.19, .17, .07, 28), x, .66, z);
  put(gn, M.black, new THREE.CylinderGeometry(.025, .025, .6, 12), x, .33, z);
  put(gn, M.black, new THREE.CylinderGeometry(.2, .22, .025, 28), x, .012, z);
  const ring = new THREE.TorusGeometry(.15, .01, 8, 28); ring.rotateX(Math.PI / 2); put(gn, M.black, ring, x, .25, z);
  solidM(x - .2, z - .2, x + .2, z + .2);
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

// ───────── kitchen ─────────
cabinetRun(245, 332, 562, 384, 's');
cabinetRun(245, 384, 297, 680, 'e');
// upper cabinets (leave the hood bay open)
const uh1 = 1.5, uh2 = 2.38;
upper(X(245), Z(332), X(562), Z(332) + .36, 's', uh1, uh2);
upper(X(245), Z(384), X(245) + .36, Z(418), 'e', uh1, uh2, .4);
upper(X(245), Z(487), X(245) + .36, Z(680), 'e', uh1, uh2);
box('base', M.wall, X(245), uh2, Z(332), X(562), H, Z(332) + .36);
box('base', M.wall, X(245), uh2, Z(384), X(245) + .36, H, Z(680));
// splashback in dark marble
box('base', M.marbleDark, X(245), .91, Z(332), X(562), uh1, Z(332) + .012);
box('base', M.marbleDark, X(245), .91, Z(384) - .36, X(245) + .012, uh1, Z(680));
// cooktop + hood
pbox('base', M.blackGlass, 250, 428, 293, 478, .91, .918, { cast: false });
for (const [px, pz] of [[262, 440], [282, 440], [262, 466], [282, 466]]) { const t = new THREE.TorusGeometry(.07, .005, 6, 24); t.rotateX(Math.PI / 2); put('base', M.steel, t, X(px), .92, Z(pz)); }
pbox('base', M.steel, 245, 418, 296, 487, 1.62, 1.72);
pbox('base', M.steel, 245, 430, 270, 475, 1.72, H);
// sink
pbox('base', M.steel, 252, 548, 290, 605, .905, .912, { cast: false });
pbox('base', M.black, 256, 553, 286, 600, .906, .914, { cast: false });
{
  const fx = X(250), fz = Z(576);
  put('base', M.steel, new THREE.CylinderGeometry(.015, .018, .32, 16), fx, 1.07, fz);
  const arc = new THREE.TorusGeometry(.11, .013, 10, 24, Math.PI); arc.rotateY(Math.PI / 2 * 0); put('base', M.steel, arc, fx + .0, 1.23, fz, 0);
}
// breakfast bar (peninsula) + stools both sides
cabinetRun(245, 684, 474, 726, 's', { h: .9, solid: true, top: 0 });
pbox('base', M.quartz, 245, 672, 478, 738, .9, .95);
staging = true; for (const px of [335, 387, 438]) { stool(px, 655); stool(px, 756); } staging = false;
// pendant lights over the bar
for (const px of [320, 400, 470]) {
  const x = X(px), z = Z(705);
  put('base', M.black, new THREE.CylinderGeometry(.003, .003, H - 1.95, 4), x, (H + 1.95) / 2, z, 0, { cast: false });
  put('base', M.brass, new THREE.SphereGeometry(.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), x, 1.82, z, 0, { cast: false });
  put('base', G.lamp, new THREE.CircleGeometry(.12, 24).rotateX(Math.PI / 2), x, 1.818, z, 0, { cast: false });
}

// ───────── bedrooms ─────────
const P1 = { frame: M.fabric, head: M.fabric, duvet: M.linen, throw: M.sage };
const P2 = { frame: M.beige, head: M.beige, duvet: M.linen, throw: M.navy };
const P3 = { frame: M.velvet, head: M.velvet, duvet: M.linen, throw: M.beige };
staging = true; bed(708, 462, 860, 628, 'n', P1); staging = false;
wardrobe(576, 462, 614, 721, 'e');
staging = true; bed(1065, 334, 1215, 498, 'n', P2);
nightstand(1022, 334, 1058, 370); nightstand(1222, 334, 1258, 370); staging = false;
wardrobe(1088, 603, 1304, 646, 'n');
staging = true; bed(1133, 1055, 1300, 1205, 'e', P3);
nightstand(1258, 1008, 1300, 1046); nightstand(1258, 1214, 1300, 1252); staging = false;
wardrobe(1088, 808, 1304, 851, 's');                       // dressing room
box('base', M.mirror, X(1078) + .07, .3, Z(930) + .4, X(1078) + .08, 2.1, Z(930) + 1.1); // mirror in vestibule
// master bedroom: bench at foot of bed + accent panel behind headboard
staging = true; pbox('stage', M.velvet, 1090, 1095, 1122, 1165, .0, .45); solidP(1090, 1095, 1122, 1165); staging = false;
box('base', M.walnut, X(1304) - .03, 0, Z(1000), X(1304), H, Z(1262));

// ───────── bath (dressing / shower / jacuzzi) ─────────
box('base', M.wallTile, X(1088), 0, Z(655), X(1304), 2.4, Z(655) + .01, { cast: false });
box('base', M.wallTile, X(1304) - .01, 0, Z(655), X(1304), 2.4, Z(799), { cast: false });
box('base', M.wallTile, X(1185), 0, Z(799) - .01, X(1304), 2.4, Z(799), { cast: false });
cabinetRun(1090, 760, 1180, 797, 'n', { h: .82, door: .45, m: M.walnut });
box('base', M.ceramic, X(1135) - .22, .86, Z(778) - .17, X(1135) + .22, .9, Z(778) + .14);
box('base', M.mirror, X(1095), 1.1, Z(799) - .012, X(1175), 2.05, Z(799) - .002);
put('base', M.steel, new THREE.CylinderGeometry(.012, .012, .2, 12), X(1135), .98, Z(778) + .12);
// shower
put('base', M.steel, new THREE.CylinderGeometry(.012, .012, 1.1, 10), X(1245), 1.65, Z(655) + .02);
put('base', M.steel, new THREE.BoxGeometry(.012, .012, .3), X(1245), 2.2, Z(655) + .16);
put('base', M.steel, new THREE.CylinderGeometry(.13, .13, .012, 32), X(1245), 2.19, Z(655) + .3);
// glass screen between shower/jacuzzi and the dressing area
box('base', M.glass, X(1183) - .006, 0, Z(700), X(1183) + .006, 2.1, Z(799), { cast: false });
box('base', M.frame, X(1183) - .012, 2.08, Z(700), X(1183) + .012, 2.11, Z(799));
solidM(X(1181), Z(700), X(1185), Z(799));
// jacuzzi
pbox('base', M.ceramic, 1188, 732, 1300, 797, 0, .55);
pbox('base', M.water, 1196, 740, 1292, 789, .3, .5, { cast: false });
solidP(1188, 732, 1300, 797);

// ───────── laundry ─────────
pbox('base', M.cab, 945, 852, 998, 856, 0, 2.2);
for (const y of [.02, .55, 1.05, 1.55, 2.05]) pbox('base', M.oak, 945, 852, 998, 945, y, y + .025);
pbox('base', M.oak, 945, 852, 949, 945, 0, 2.2); pbox('base', M.oak, 994, 852, 998, 945, 0, 2.2);
for (let i = 0; i < 6; i++) { const y = [.6, 1.1, 1.6][i % 3], pz = 865 + (i % 2) * 38; pbox('stage', [M.linen, M.beige, M.pot][i % 3], 955, pz, 990, pz + 30, y, y + .2 + R() * .1); }
solidP(945, 852, 998, 945);
staging = true;
pbox('stage', M.ceramic, 947, 947, 995, 995, 0, .85);
{ const dg = new THREE.CylinderGeometry(.17, .17, .02, 32); dg.rotateZ(Math.PI / 2); put('stage', M.blackGlass, dg, X(947), .45, Z(971)); }
solidP(947, 947, 995, 995);
staging = false;

// ───────── WC ─────────
box('base', M.wallTile, X(857), 0, Z(1007), X(999), 1.3, Z(1007) + .01, { cast: false });
// western toilet
pbox('base', M.ceramic, 877, 1010, 913, 1022, .4, .82);
{ const bg = new THREE.CylinderGeometry(.19, .16, .4, 28); bg.scale(1, 1, 1.3); put('base', M.ceramic, bg, X(895), .2, Z(1050)); }
solidP(877, 1010, 913, 1075);
// squat toilet (floor-mounted pan)
{ const sg = new THREE.CylinderGeometry(.18, .18, .012, 28); sg.scale(1, 1, 1.6); put('base', M.ceramic, sg, X(962), .009, Z(1055), 0, { cast: false });
  const hg = new THREE.CylinderGeometry(.09, .09, .014, 24); hg.scale(1, 1, 2); put('base', M.black, hg, X(962), .01, Z(1060), 0, { cast: false }); }
pbox('base', M.ceramic, 948, 1010, 978, 1020, 1.2, 1.5);
// wall-hung basin + mirror
pbox('base', M.ceramic, 962, 1122, 999, 1168, .78, .88); solidP(962, 1122, 999, 1168);
box('base', M.mirror, X(999) - .012, 1.05, Z(1124), X(999) - .002, 1.85, Z(1166));

// ───────── lobby ─────────
wardrobe(958, 1186, 999, 1325, 'w', 2.2, 'base', 'shelves');
pbox('stage', M.beige, 870, 1290, 940, 1318, .0, .012, { cast: false });   // door mat

// ───────── living room staging (toggle) ─────────
staging = true;
{
  const gn = 'stage';
  const cx = LC.x, cz = LC.z;
  // TV wall: dark marble panel, floating walnut console, TV
  box('base', M.marbleDark, X(245), 0, cz - 1.5, X(245) + .03, 2.8, cz + 1.5);
  box(gn, M.walnut, X(245) + .03, .16, cz - 1.25, X(245) + .48, .48, cz + 1.25);
  box(gn, M.black, X(245) + .05, 1.0, cz - .82, X(245) + .1, 1.93, cz + .82);
  solidM(X(245), cz - 1.25, X(245) + .48, cz + 1.25);
  aoRect(X(245), cz - 1.25, X(245) + .48, cz + 1.25, .15, .007, gn);
  // round rug under the ceiling coffer
  const rg = new THREE.CircleGeometry(1.95, 96); rg.rotateX(-Math.PI / 2); rg.translate(cx, .008, cz);
  add(gn, M.rug, rg, { cast: false });
  // L-shaped sofa facing the TV (soft upholstered pieces)
  const sofaG = new THREE.Group(); groups.stage.add(sofaG);
  const SB = (m, x0, y0, z0, x3, y3, z3, r = .05) => softMesh(sofaG, m, x0, y0, z0, x3, y3, z3, r);
  const sx = cx + 1.35, za = cz - 1.45, zb = cz + 1.3;
  SB(M.fabric, sx, .08, za, sx + .98, .4, zb, .04);                         // base
  SB(M.fabric, sx + .74, .08, za, sx + .98, .86, zb + .9, .06);              // back (runs into the return)
  SB(M.fabric, sx - .02, .08, za, sx + .98, .64, za + .2, .06);              // arm
  for (let i = 0; i < 3; i++) {                                              // seat + back cushions
    const z0 = za + .2 + i * (zb - za - .2) / 3, z1 = za + .2 + (i + 1) * (zb - za - .2) / 3;
    SB(M.fabric, sx - .03, .38, z0 + .006, sx + .76, .53, z1 - .006, .06);
    const bc = SB(M.fabric, sx + .52, .5, z0 + .01, sx + .76, .98, z1 - .01, .08); bc.rotation.z = -.12;
  }
  SB(M.fabric, sx - 1.05, .08, zb, sx + .98, .4, zb + .9, .04);              // chaise return
  SB(M.fabric, sx - 1.05, .38, zb + .01, sx + .5, .53, zb + .9, .06);
  SB(M.fabric, sx - 1.05, .08, zb + .7, sx + .74, .86, zb + .9, .06);
  for (const [z, m, r] of [[za + .45, M.navy, .2], [za + 1.1, M.beige, -.1], [zb - .3, M.navy, .15], [zb + .45, M.sage, 0]]) {
    const pl = SB(m, -.07, -.22, -.22, .07, .22, .22, .06); pl.position.set(sx + .6, .74, z); pl.rotation.set(r, 0, -.25);
  }
  solidM(sx, za, sx + .98, zb); solidM(sx - 1.05, zb, sx + .98, zb + .9);
  aoRect(sx, za, sx + .98, zb, .25, .007, gn); aoRect(sx - 1.05, zb, sx + .98, zb + .9, .25, .007, gn);
  // round coffee table (marble top, brass drum base)
  put(gn, M.brass, new THREE.CylinderGeometry(.32, .32, .34, 48), cx + .2, .17, cz);
  put(gn, M.quartz, new THREE.CylinderGeometry(.6, .6, .04, 64), cx + .2, .36, cz, 0, { uv: true });
  solidM(cx + .2 - .6, cz - .6, cx + .2 + .6, cz + .6);
  // pair of leather lounge chairs turned toward the table
  for (const s of [-1, 1]) {
    const ax = cx - 1.15, az = cz + s * 1.35, g = new THREE.Group();
    const B = (m, x0, y0, z0, x3, y3, z3, r) => softMesh(g, m, x0, y0, z0, x3, y3, z3, r);
    B(M.leather, -.4, .2, -.38, .4, .44, .38, .06);
    const back = B(M.leather, -.4, .4, .2, .4, .9, .4, .07); back.rotation.x = -.15;
    B(M.leather, -.42, .2, -.38, -.31, .62, .4, .05); B(M.leather, .31, .2, -.38, .42, .62, .4, .05);
    for (const [lx, lz] of [[-.34, -.32], [.34, -.32], [-.34, .34], [.34, .34]]) { const lg = new THREE.Mesh(new THREE.CylinderGeometry(.015, .012, .2, 10), M.black); lg.position.set(lx, .1, lz); lg.castShadow = true; g.add(lg); }
    g.position.set(ax, 0, az); g.rotation.y = Math.atan2(-(cx + .2 - ax), -(cz - az));
    groups.stage.add(g); solidM(ax - .45, az - .45, ax + .45, az + .45);
  }
  // ring chandelier in the coffer
  const ch = new THREE.TorusGeometry(.6, .025, 10, 96); ch.rotateX(Math.PI / 2); ch.translate(cx, 2.42, cz); add('ceil', G.lamp, ch, { cast: false });
  const ch2 = new THREE.TorusGeometry(.6, .03, 10, 96); ch2.rotateX(Math.PI / 2); ch2.translate(cx, 2.45, cz); add('ceil', M.brass, ch2, { cast: false });
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; put('ceil', M.black, new THREE.CylinderGeometry(.002, .002, .78, 4), cx + Math.cos(a) * .6, 2.84, cz + Math.sin(a) * .6, 0, { cast: false }); }
  // plants by the glazing
  plant(X(268), Z(1295), 1.05, gn);
  plant(X(790), Z(1295), .9, gn);
  plant(X(1020), Z(1290), .85, gn);
}

staging = false;

// ───────── apartment context: 6th floor of a mid-rise block, city all around ─────────
let mountains = null;
const FLOOR = 3.2, BELOW = 5 * FLOOR, ABOVE = 3 * FLOOR, GROUND = -BELOW;
function facadeDraw(base, frameCol) {
  return (g, s) => {           // one bay: 3.0 m wide × 3.2 m tall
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
function facadeMat(base, frameCol) {
  const t = canvasTex(512, facadeDraw(base, frameCol), 0); t.repeat.set(1 / 3, 1 / FLOOR);
  return mat({ map: t, roughness: .85 }, .5);
}
const FAC = [facadeMat('#d8cbb6', '#3a3a3a'), facadeMat('#c9c3b8', '#2b2b2b'), facadeMat('#e2dccf', '#6d5b48'), facadeMat('#b8aa94', '#2e2e2e'), facadeMat('#d3d0ca', '#444')];
const OWN = FAC[0];
// own building below and above this unit (the part above is hidden in the overhead view)
for (const [a, b, c, d] of [[227, 315, 562, 1342], [966, 315, 1322, 1342], [562, 462, 966, 1342], [562, 315, 966, 332]]) {
  pbox('ext', OWN, a, b, c, d, GROUND, -.07, { cast: false });
  pbox('ceil', OWN, a, b, c, d, H + .25, H + .25 + ABOVE, { cast: false });
}
box('ext', M.marbleDark, X(227) - .05, -.3, Z(315) - .05, X(1322) + .05, -.07, Z(1342) + .05, { cast: false });   // slab edge
// light well: a shaft through the building, gravel far below, open to the sky
pbox('ext', M.pebble, 562, 332, 966, 462, GROUND - .1, GROUND);
// railings outside the full-height glazing
for (const [a, c] of [[279, 520], [573, 813], [1039, 1279]]) {
  pbox('base', M.steel, a, 1349, c, 1353, 1.0, 1.03);
  pbox('base', M.glass, a, 1350, c, 1352, .02, 1.0, { cast: false });
}
// building landing outside the entrance: lift doors, stone floor
{
  const lx1 = X(813), lx2 = X(1039), lz1 = Z(1342), lz2 = lz1 + 2.3;
  box('base', M.marble, lx1, -.06, lz1, lx2, 0, lz2, { floor: true });
  box('base', M.wall, lx1 - .12, 0, lz1, lx1, H, lz2 + .12); box('base', M.wall, lx2, 0, lz1, lx2 + .12, H, lz2 + .12);
  box('base', M.wall, lx1, 0, lz2, lx2, H, lz2 + .12);
  box('ceil', M.ceil, lx1 - .12, H, lz1, lx2 + .12, H + .25, lz2 + .12);
  solidM(lx1 - .12, lz1, lx1, lz2 + .12, 'wall'); solidM(lx2, lz1, lx2 + .12, lz2 + .12, 'wall'); solidM(lx1, lz2, lx2, lz2 + .12, 'wall');
  aoRect(lx1, lz2, lx2, lz2 + .12, .3);
  const ex = (lx1 + lx2) / 2 + .35;
  box('base', M.marbleDark, ex - .65, 0, lz2 - .02, ex + .65, 2.32, lz2 - .005);
  box('base', M.steel, ex - .55, 0, lz2 - .035, ex + .55, 2.2, lz2 - .02);
  box('base', M.black, ex - .002, 0, lz2 - .04, ex + .002, 2.2, lz2 - .035, { cast: false });
  box('base', M.black, ex + .74, 1.1, lz2 - .03, ex + .8, 1.22, lz2 - .02, { cast: false });
  box('ceil', G.down, (lx1 + lx2) / 2 - .2, H - .01, lz1 + 1.0, (lx1 + lx2) / 2 + .2, H, lz1 + 1.3, { cast: false });
}
// neighbourhood: mid-rise blocks, street, distant mountains
box('ext', mat({ color: 0x5b5e62, roughness: .95 }, .3), -400, GROUND - .2, -400, 400, GROUND, 400, { cast: false });
const NB = [];
for (let i = 0; i < 70; i++) {
  const a = R() * Math.PI * 2, d = 38 + R() * 150, cx = 6.3 + Math.cos(a) * d, cz = 5.9 + Math.sin(a) * d;
  if (cz > 12 && Math.abs(cx - 6.3) < 35 && d < 55) continue;             // keep the south view open (street)
  const w = 12 + R() * 16, dd = 12 + R() * 14, floors = 4 + ((R() * 9) | 0);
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
  m.position.set(6.3, GROUND + 55, 5.9); groups.ext.add(m); mountains = m;
}

flush();
// contact-shadow strips
for (const gn of ['base', 'stage']) if (aoGeos[gn].length) { const m = new THREE.Mesh(mergeGeometries(aoGeos[gn]), aoMat); m.renderOrder = 1; groups[gn].add(m); }
if (aoCeil.length) { const m = new THREE.Mesh(mergeGeometries(aoCeil), aoMat); m.renderOrder = 1; groups.ceil.add(m); }

// ───────────────────────── lights ─────────────────────────
const hemi = new THREE.HemisphereLight(0xdde7f2, 0x9a8a76, .55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 4.2);
const HC = new THREE.Vector3(6.3, 0, 5.9);
sun.position.copy(HC).add(new THREE.Vector3(-5, 11, 9));
sun.target.position.copy(HC); scene.add(sun, sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 2048 : 4096, isTouch ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
sun.shadow.bias = -.0004; sun.shadow.normalBias = .025; sun.shadow.radius = 3;
const roomLights = [];
for (const [px, pz, k, y] of [
  [400, 520, 1, 2.6], [764, 592, .8, 2.6], [1135, 468, .8, 2.6], [1156, 1128, 1, 2.6],
  [440, 1028, .9, 2.5], [700, 1028, .9, 2.5], [1000, 740, .7, 2.6], [1196, 727, .6, 2.5], [905, 1255, .5, 2.5], [928, 1000, .5, 2.5],
]) {
  const l = new THREE.PointLight(0xffd8a8, 0, 6.5, 1.6); l.position.set(X(px), y, Z(pz)); l.userData.k = k; scene.add(l); roomLights.push(l);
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

let night = false;
function applyLighting() {
  scene.background = night ? SKY.night : SKY.day;
  scene.fog = new THREE.Fog(night ? 0x0b0e16 : 0xcfd8e0, 90, 650);
  if (mountains) mountains.material.opacity = night ? .25 : 1;
  sun.intensity = night ? 0 : 5.5;
  hemi.intensity = night ? .04 : .22;
  for (const m of MATS) m.envMapIntensity = m.userData.env * (night ? .08 : .5);
  for (const m of EMIS) m.emissiveIntensity = m.userData.k * (night ? 2.2 : .9);
  for (const l of roomLights) l.intensity = l.userData.k * (night ? 9 : 2.6);
  renderer.toneMappingExposure = night ? 1.05 : 1.0;
  renderer.shadowMap.needsUpdate = true; dirty = 3;
}

// ───────────────────────── walking ─────────────────────────
const EYE = 1.6, RAD = .27;
const me = { x: X(300), z: Z(1240), yaw: -0.75, pitch: -0.04 };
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
    if (lf) { lf.target = lf.ang > .01 ? 0 : lf.maxA; dirty = 3; hideHint(); return; }
    const hit = pickFloor(e);
    if (hit && !blocked(hit.x, hit.z, RAD * .8)) { goal = { x: hit.x, z: hit.z }; fly = null; dirty = 3; hideHint(); pulse(hit); }
  }
});
cvs.addEventListener('wheel', e => { if (doll) return; camera.fov = Math.max(40, Math.min(85, camera.fov + e.deltaY * .02)); camera.updateProjectionMatrix(); dirty = 3; }, { passive: true });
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
orbit.enabled = false; orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * .45; orbit.minDistance = 6; orbit.maxDistance = 30;
orbit.target.set(6.3, 0, 5.9);
orbit.addEventListener('change', () => dirty = 3);
let doll = false, savedFov = 72;
function setDoll(on) {
  doll = on; document.body.classList.toggle('doll', on);
  groups.ceil.visible = !on;
  orbit.enabled = on;
  document.getElementById('bDoll').textContent = on ? 'ورود به خانه' : 'نمای از بالا';
  document.getElementById('bDoll').classList.toggle('on', on);
  if (on) { savedFov = camera.fov; camera.fov = 45; camera.position.set(6.3 - 6, 17, 5.9 + 14); orbit.target.set(6.3, 0, 5.9); }
  else { camera.fov = savedFov; }
  camera.updateProjectionMatrix(); renderer.shadowMap.needsUpdate = true; dirty = 3;
}
cvs.addEventListener('click', e => { if (!doll) return; const lf = pickLeaf(e); if (lf) { lf.target = lf.ang > .01 ? 0 : lf.maxA; dirty = 3; } });
cvs.addEventListener('dblclick', e => { if (!doll) return; const h = pickFloor(e); if (h && !blocked(h.x, h.z)) { setDoll(false); me.x = h.x; me.z = h.z; dirty = 3; } });

// ───────────────────────── UI ─────────────────────────
const ROOMS = [
  ['نشیمن', X(300), Z(1240), -.75],
  ['آشپزخانه', X(560), Z(900), .38, -.1],
  ['خواب ۱', X(905), Z(690), .95],
  ['خواب ۲', X(1000), Z(570), -.95],
  ['راهرو', X(905), Z(780), -1.57],
  ['رختکن و حمام', X(1120), Z(690), -1.57, -.15],
  ['اتاق والدین', X(1045), Z(1290), -.85],
  ['ورودی', X(905), Z(1290), 0],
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
const MS = 340 / 13.2, MO = .3;
function drawMap() {
  mg.clearRect(0, 0, mapC.width, mapC.height);
  mg.fillStyle = 'rgba(255,255,255,.10)'; mg.fillRect((X(245) + MO) * MS, (Z(332) + MO) * MS, (X(1304) - X(245)) * MS, (Z(1325) - Z(332)) * MS);
  mg.fillStyle = 'rgba(140,170,120,.35)'; mg.fillRect((X(571) + MO) * MS, (Z(332) + MO) * MS, (X(957) - X(571)) * MS, (Z(453) - Z(332)) * MS);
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
  if (x < X(245) || x > X(1304) || z < Z(332) || z > Z(1325) || blocked(x, z)) return;
  if (doll) setDoll(false);
  flyTo(x, z, me.yaw, me.pitch, .9);
});

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); dirty = 3; });

// ───────────────────────── loop ─────────────────────────
computeSwingLimits();
applyLighting();
let last = performance.now(), lastMap = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  let moving = false;
  if (doll) { orbit.update(); }
  else { moving = step(dt); camera.position.set(me.x, EYE, me.z); camera.rotation.set(me.pitch, me.yaw, 0); }
  let swinging = false;
  for (const L of leaves) {
    if (L.ang === L.target) continue;
    const d = L.target - L.ang, stepA = dt * 2.6;
    const na = Math.abs(d) <= stepA ? L.target : L.ang + Math.sign(d) * stepA;
    if ((L.room && hitsPlayer(L, na)) || (d > 0 && hitsLeaves(L, na))) { L.target = L.ang; renderer.shadowMap.needsUpdate = true; continue; }
    L.ang = na;
    L.pivot.rotation.y = L.base + L.sign * L.ang; leafSolid(L); swinging = true;
    if (L.ang === L.target) renderer.shadowMap.needsUpdate = true;
  }
  if (swinging) moving = true;
  if (markerT > 0) { markerT = Math.max(0, markerT - dt * 1.4); marker.material.opacity = markerT * .9; marker.scale.setScalar(1 + (1 - markerT) * .6); moving = true; }
  if (!moving && dirty <= 0 && !renderer.shadowMap.needsUpdate) return;
  dirty--;
  renderer.render(scene, camera);
  const key = me.x.toFixed(2) + me.z.toFixed(2) + me.yaw.toFixed(2);
  if (key !== lastMap) { lastMap = key; drawMap(); }
}
window.__tour = { me, leaves, set: o => { Object.assign(me, o); dirty = 3; }, go: (i) => { const r = ROOMS[i]; Object.assign(me, { x: r[1], z: r[2], yaw: r[3], pitch: r[4] ?? -.04 }); dirty = 3; } };
requestAnimationFrame(frame);
document.getElementById('load').style.opacity = 0;
setTimeout(() => document.getElementById('load').remove(), 600);
