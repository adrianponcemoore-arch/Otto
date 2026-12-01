// Prop library. Every prop is modelled at real-world scale with bevelled edges and
// enough geometry to hold up close. Geometry is built once per type and cached;
// instances share it and resolve materials per module (probe-lit).

import * as THREE from 'three';
import { bevelBox, box, boxMinMax, cylinder, lathe, tube, matrix, mergeAll, boxMapUV } from './geom.js';
import { RNG } from '../core/rng.js';
import * as CT from './canvasTex.js';

const cache = new Map();
const tx = (g, pos = [0, 0, 0], rotY = 0, rotX = 0, rotZ = 0, scale = [1, 1, 1]) => g.applyMatrix4(matrix(pos, rotY, rotX, rotZ, scale));

/** parts: { matKey: [geometries] } → merged { matKey: geometry } */
function finish(parts) {
  const out = {};
  for (const [k, list] of Object.entries(parts)) out[k] = mergeAll(list);
  return out;
}
function P() { const parts = {}; const add = (mat, g) => { (parts[mat] = parts[mat] || []).push(g); return g; }; return { parts, add }; }

// ------------------------------------------------------------------ builders
const BUILD = {
  officeChair() {
    const { parts, add } = P();
    // star base: 5 tapered legs + casters
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leg = bevelBox(0.3, 0.035, 0.05, 0.012, 1);
      const pos = leg.attributes.position;
      for (let k = 0; k < pos.count; k++) { const x = pos.getX(k); const t = (x + 0.15) / 0.3; pos.setY(k, pos.getY(k) * (1 - t * 0.4) - t * 0.03); pos.setZ(k, pos.getZ(k) * (1 - t * 0.35)); }
      leg.computeVertexNormals();
      add('plastic_black', tx(leg, [Math.cos(a) * 0.15, 0.1, Math.sin(a) * 0.15], -a));
      const wx = Math.cos(a) * 0.31, wz = Math.sin(a) * 0.31;
      add('plastic_black', tx(cylinder(0.024, 0.024, 0.022, 8), [wx, 0.026, wz], -a + Math.PI / 2, 0, Math.PI / 2));
      add('plastic_black', tx(bevelBox(0.03, 0.035, 0.02, 0.006, 1), [wx, 0.055, wz], -a));
    }
    add('plastic_black', tx(cylinder(0.04, 0.05, 0.06, 14), [0, 0.11, 0]));
    add('chrome', tx(cylinder(0.022, 0.022, 0.26, 14), [0, 0.27, 0]));
    add('plastic_black', tx(cylinder(0.034, 0.034, 0.1, 14), [0, 0.2, 0]));
    add('plastic_black', tx(bevelBox(0.22, 0.04, 0.22, 0.01, 1), [0, 0.42, 0]));
    // seat cushion with rounded edges + shell
    add('chair_fabric', tx(bevelBox(0.49, 0.075, 0.47, 0.032, 2), [0, 0.485, 0.01]));
    add('plastic_black', tx(bevelBox(0.47, 0.02, 0.45, 0.01, 1), [0, 0.443, 0.01]));
    // back support bar + backrest
    add('plastic_black', tx(bevelBox(0.06, 0.38, 0.03, 0.01, 1), [0, 0.62, 0.25], 0, -0.12));
    add('chair_fabric', tx(bevelBox(0.45, 0.5, 0.07, 0.03, 2), [0, 0.88, 0.28], 0, -0.12));
    add('plastic_black', tx(bevelBox(0.43, 0.48, 0.02, 0.012, 1), [0, 0.88, 0.32], 0, -0.12));
    // armrests
    for (const s of [-1, 1]) {
      add('plastic_black', tx(bevelBox(0.03, 0.22, 0.05, 0.008, 1), [s * 0.25, 0.56, 0.04]));
      add('plastic_black', tx(bevelBox(0.06, 0.028, 0.25, 0.012, 1), [s * 0.25, 0.68, 0.02]));
    }
    return { parts: finish(parts), shapes: [{ half: [0.25, 0.06, 0.24], offset: [0, 0.48, 0] }, { half: [0.23, 0.25, 0.04], offset: [0, 0.86, 0.28] }, { half: [0.3, 0.06, 0.3], offset: [0, 0.07, 0] }, { half: [0.03, 0.18, 0.03], offset: [0, 0.27, 0] }], mass: 13 };
  },

  stackChair() {
    const { parts, add } = P();
    for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) add('chrome', tx(cylinder(0.011, 0.011, 0.45, 8), [x, 0.225, z]));
    add('chrome', tx(cylinder(0.011, 0.011, 0.4, 8), [-0.2, 0.65, 0.2], 0, -0.1));
    add('chrome', tx(cylinder(0.011, 0.011, 0.4, 8), [0.2, 0.65, 0.2], 0, -0.1));
    add('chair_fabric', tx(bevelBox(0.44, 0.05, 0.43, 0.02, 2), [0, 0.47, 0]));
    add('plastic_black', tx(bevelBox(0.42, 0.24, 0.035, 0.015, 2), [0, 0.76, 0.23], 0, -0.1));
    return { parts: finish(parts), shapes: [{ half: [0.22, 0.03, 0.22], offset: [0, 0.47, 0] }, { half: [0.21, 0.12, 0.02], offset: [0, 0.76, 0.23] }, { half: [0.21, 0.22, 0.21], offset: [0, 0.22, 0] }], mass: 5.5 };
  },

  plasticChair() {
    // moulded waiting-room chair on a steel frame
    const { parts, add } = P();
    const seat = bevelBox(0.46, 0.035, 0.44, 0.015, 2);
    const p = seat.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i), x = p.getX(i); p.setY(i, p.getY(i) + z * z * 0.25 + x * x * 0.08); }
    seat.computeVertexNormals();
    add('plastic_grey', tx(seat, [0, 0.45, 0]));
    const back = bevelBox(0.45, 0.36, 0.03, 0.015, 2);
    const q = back.attributes.position;
    for (let i = 0; i < q.count; i++) { const x = q.getX(i); q.setZ(i, q.getZ(i) + x * x * 0.4); }
    back.computeVertexNormals();
    add('plastic_grey', tx(back, [0, 0.72, 0.24], 0, -0.16));
    for (const s of [-1, 1]) {
      add('steel', tx(cylinder(0.01, 0.01, 0.44, 8), [s * 0.2, 0.22, -0.18]));
      add('steel', tx(cylinder(0.01, 0.01, 0.44, 8), [s * 0.2, 0.22, 0.18]));
      add('steel', tx(cylinder(0.009, 0.009, 0.36, 8), [s * 0.2, 0.435, 0], 0, Math.PI / 2));
      add('steel', tx(cylinder(0.009, 0.009, 0.3, 8), [s * 0.21, 0.6, 0.21], 0, -0.16));
    }
    return { parts: finish(parts), shapes: [{ half: [0.23, 0.03, 0.22], offset: [0, 0.45, 0] }, { half: [0.22, 0.18, 0.02], offset: [0, 0.72, 0.24] }, { half: [0.21, 0.21, 0.19], offset: [0, 0.21, 0] }], mass: 4 };
  },

  crt() {
    const { parts, add } = P();
    add('plastic_beige', tx(bevelBox(0.4, 0.37, 0.06, 0.018, 3), [0, 0.215, 0.0]));
    // tapered rear housing
    const back = box(0.36, 0.32, 0.3);
    const p = back.attributes.position;
    for (let i = 0; i < p.count; i++) { if (p.getZ(i) < 0) { p.setX(i, p.getX(i) * 0.62); p.setY(i, (p.getY(i) + 0.02) * 0.7); } }
    back.computeVertexNormals(); boxMapUV(back);
    add('plastic_beige', tx(back, [0, 0.215, -0.18]));
    add('plastic_beige', tx(bevelBox(0.13, 0.05, 0.13, 0.01, 1), [0, 0.04, -0.12]));
    add('plastic_beige', tx(bevelBox(0.24, 0.018, 0.22, 0.008, 1), [0, 0.01, -0.12]));
    // screen (slightly convex glass) inside the bezel
    const scr = new THREE.PlaneGeometry(0.31, 0.235, 8, 6);
    const sp = scr.attributes.position;
    for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), y = sp.getY(i); sp.setZ(i, 0.012 - (x * x + y * y) * 0.2); }
    scr.computeVertexNormals();
    add('screen', tx(scr.toNonIndexed(), [0, 0.225, 0.028]));
    add('black', tx(box(0.33, 0.255, 0.01, 'pz'), [0, 0.225, 0.026]));
    // vents + LED
    for (let i = 0; i < 9; i++) add('black', tx(box(0.18, 0.002, 0.006, 'py'), [0, 0.3 + 0.001, -0.06 - i * 0.022]));
    add('plastic_black', tx(bevelBox(0.012, 0.006, 0.004, 0.001, 1), [0.15, 0.06, 0.031]));
    return { parts: finish(parts), shapes: [{ half: [0.2, 0.18, 0.22], offset: [0, 0.2, -0.1] }], mass: 14 };
  },

  keyboard() {
    const { parts, add } = P();
    const base = bevelBox(0.46, 0.028, 0.17, 0.008, 2);
    const p = base.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setY(i, p.getY(i) + 0.008);
    base.computeVertexNormals();
    add('plastic_beige', tx(base, [0, 0.014, 0]));
    const keys = [];
    const kb = box(0.0165, 0.009, 0.0165, 'py px nx pz nz');
    for (let r = 0; r < 5; r++) for (let c = 0; c < 15; c++) {
      if (r === 4 && c > 3 && c < 10) continue;
      keys.push(tx(kb.clone(), [-0.205 + c * 0.0195, 0.031 + (2 - r) * 0.0016 + 0.004, -0.055 + r * 0.0195]));
    }
    keys.push(tx(box(0.115, 0.009, 0.0165, 'py px nx pz nz'), [-0.12, 0.033, -0.055 + 4 * 0.0195]));
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) keys.push(tx(kb.clone(), [0.13 + c * 0.0195, 0.035, -0.055 + r * 0.0195]));
    for (const k of keys) add('plastic_beige', k);
    return { parts: finish(parts), shapes: [{ half: [0.23, 0.02, 0.085], offset: [0, 0.02, 0] }], mass: 1.1 };
  },

  phone() {
    const { parts, add } = P();
    const base = bevelBox(0.19, 0.06, 0.21, 0.015, 2);
    const p = base.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0 && p.getY(i) > 0) p.setY(i, p.getY(i) - 0.03);
    base.computeVertexNormals();
    add('plastic_grey', tx(base, [0, 0.03, 0]));
    add('plastic_grey', tx(bevelBox(0.21, 0.035, 0.052, 0.016, 3), [-0.025, 0.075, -0.05]));
    for (const s of [-1, 1]) add('plastic_grey', tx(bevelBox(0.055, 0.03, 0.06, 0.014, 2), [-0.025 + s * 0.08, 0.06, -0.05]));
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) add('plastic_black', tx(box(0.018, 0.006, 0.014, 'py pz nz px nx'), [0.03 + c * 0.024, 0.045 - r * 0.006, 0.02 + r * 0.02], 0, 0.28));
    add('plastic_black', tx(tube([[-0.11, 0.06, -0.05], [-0.13, 0.03, 0.0], [-0.12, 0.01, 0.06], [-0.09, 0.012, 0.09]], 0.004, 5), [0, 0, 0]));
    return { parts: finish(parts), shapes: [{ half: [0.1, 0.04, 0.11], offset: [0, 0.04, 0] }], mass: 1.2 };
  },

  mug() {
    const { parts, add } = P();
    add('plastic_white', lathe([[0.0, 0], [0.036, 0], [0.04, 0.004], [0.041, 0.095], [0.037, 0.095], [0.035, 0.008], [0, 0.008]], 18));
    add('plastic_white', tx(tube([[0.04, 0.075, 0], [0.065, 0.07, 0], [0.068, 0.04, 0], [0.04, 0.025, 0]], 0.006, 6), [0, 0, 0]));
    add('black', tx(new THREE.CircleGeometry(0.035, 16).toNonIndexed(), [0, 0.05, 0], 0, -Math.PI / 2));
    return { parts: finish(parts), shapes: [{ half: [0.04, 0.05, 0.04], offset: [0, 0.048, 0], type: 'cyl' }], mass: 0.35 };
  },

  trashCan() {
    const { parts, add } = P();
    add('plastic_black', lathe([[0, 0.002], [0.125, 0.002], [0.13, 0.01], [0.155, 0.36], [0.16, 0.365], [0.152, 0.365], [0.147, 0.36], [0.122, 0.014], [0, 0.014]], 24));
    // crumpled paper inside
    const rng = new RNG(5);
    for (let i = 0; i < 5; i++) {
      const g = new THREE.IcosahedronGeometry(0.035, 1).toNonIndexed();
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * rng.float(0.7, 1.3), p.getY(k) * rng.float(0.7, 1.3), p.getZ(k) * rng.float(0.7, 1.3));
      g.computeVertexNormals(); boxMapUV(g);
      add('paper', tx(g, [rng.float(-0.06, 0.06), 0.05 + i * 0.03, rng.float(-0.06, 0.06)]));
    }
    return { parts: finish(parts), shapes: [{ half: [0.14, 0.18, 0.14], offset: [0, 0.18, 0], type: 'cyl' }], mass: 1.6 };
  },

  deadPlant({ s = 1 } = {}) {
    const { parts, add } = P();
    add('terracotta', lathe([[0, 0], [0.12 * s, 0], [0.16 * s, 0.3 * s], [0.175 * s, 0.31 * s], [0.175 * s, 0.33 * s], [0.16 * s, 0.33 * s], [0.145 * s, 0.31 * s], [0, 0.31 * s]], 20));
    add('soil', tx(new THREE.CircleGeometry(0.15 * s, 16).toNonIndexed(), [0, 0.3 * s, 0], 0, -Math.PI / 2));
    const rng = new RNG(19 + s * 10);
    for (let i = 0; i < 9; i++) {
      const a = rng.float(0, Math.PI * 2), r0 = rng.float(0, 0.05) * s, h = rng.float(0.35, 0.9) * s, lean = rng.float(0.1, 0.45) * s;
      const pts = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5; const droop = Math.max(0, t - 0.5) * Math.max(0, t - 0.5) * 2.4;
        pts.push([Math.cos(a) * (r0 + lean * t * 0.6 + droop * 0.4 * s), 0.3 * s + h * t - droop * h * 0.7, Math.sin(a) * (r0 + lean * t * 0.6 + droop * 0.4 * s)]);
      }
      add('plant_dead', tube(pts, 0.004, 4));
      for (let l = 0; l < 4; l++) {
        const pt = pts[2 + (l % 3)];
        const leaf = new THREE.PlaneGeometry(0.07, 0.025, 2, 1).toNonIndexed();
        const lp = leaf.attributes.position;
        for (let k = 0; k < lp.count; k++) lp.setZ(k, Math.abs(lp.getX(k)) * 0.4);
        leaf.computeVertexNormals(); boxMapUV(leaf);
        add('plant_dead', tx(leaf, [pt[0], pt[1] - 0.02, pt[2]], rng.float(0, 6), rng.float(-1.2, 1.2), rng.float(-0.5, 0.5)));
      }
    }
    return { parts: finish(parts), shapes: [{ half: [0.16 * s, 0.16 * s, 0.16 * s], offset: [0, 0.16 * s, 0], type: 'cyl' }], mass: 6 * s * s };
  },

  coat() {
    // jacket draped over a chair back, sleeves hanging
    const { parts, add } = P();
    const body = new THREE.PlaneGeometry(0.5, 0.95, 10, 18);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) + 0.475; // 0..0.95 along the cloth
      // fold over the chair back at y ~ 0.45
      let px = x * (1 + 0.04 * Math.sin(y * 20)), py, pz;
      if (y < 0.45) { py = 0.45 - (0.45 - y) * 0.98; pz = 0.035 + Math.sin(y * 13 + x * 7) * 0.012; }
      else { const t = y - 0.45; const a = Math.min(Math.PI, t / 0.05); py = 0.45 + Math.sin(a) * 0.035 - Math.max(0, t - 0.16) * 0.95; pz = 0.035 - (1 - Math.cos(a)) * 0.05 - 0.008 * Math.sin(x * 9); }
      p.setXYZ(i, px, py, pz);
    }
    body.computeVertexNormals();
    const b2 = body.toNonIndexed(); boxMapUV(b2);
    add('coat', b2);
    const b3 = b2.clone(); b3.scale(-1, 1, -1); // back face
    add('coat', b3);
    for (const s of [-1, 1]) add('coat', tube([[s * 0.24, 0.42, 0.0], [s * 0.29, 0.25, -0.02], [s * 0.3, 0.05, -0.05], [s * 0.28, -0.08, -0.04]], 0.045, 8));
    // collar
    add('coat', tx(tube([[-0.16, 0.47, 0.0], [0, 0.5, -0.02], [0.16, 0.47, 0.0]], 0.025, 6), [0, 0, 0]));
    return { parts: finish(parts) };
  },

  lunch() {
    const { parts, add } = P();
    add('foam', tx(bevelBox(0.22, 0.04, 0.2, 0.008, 1), [0, 0.02, 0]));
    add('foam', tx(bevelBox(0.22, 0.03, 0.2, 0.008, 1), [0, 0.1, -0.12], 0, -1.2));
    // half sandwich with a bite
    add('bread', tx(bevelBox(0.1, 0.014, 0.09, 0.006, 1), [0.02, 0.05, 0.01], 0.4));
    add('bread', tx(bevelBox(0.1, 0.014, 0.09, 0.006, 1), [0.02, 0.075, 0.01], 0.4));
    add('plant_dead', tx(bevelBox(0.098, 0.01, 0.085, 0.003, 1), [0.02, 0.062, 0.01], 0.4));
    add('soda_red', tx(cylinder(0.033, 0.033, 0.122, 14), [0.17, 0.035, 0.08], 0.7, 0, Math.PI / 2));
    return { parts: finish(parts) };
  },

  paperStack() {
    const { parts, add } = P();
    const rng = new RNG(3);
    for (let i = 0; i < 14; i++) add('paper', tx(box(0.215, 0.0025, 0.279), [rng.float(-0.006, 0.006), 0.0013 + i * 0.0026, rng.float(-0.006, 0.006)], rng.float(-0.04, 0.04)));
    return { parts: finish(parts), shapes: [{ half: [0.11, 0.02, 0.14], offset: [0, 0.018, 0] }], mass: 1.2 };
  },

  calendar() {
    const { parts, add } = P();
    add('plastic_black', tx(box(0.16, 0.13, 0.002), [0, 0.065, -0.03], 0, -0.4));
    return { parts: finish(parts), face: true };
  },

  crtFloor() { return BUILD.crt(); },

  mouse() {
    const { parts, add } = P();
    add('mousepad', tx(bevelBox(0.23, 0.004, 0.19, 0.002, 1), [0, 0.002, 0]));
    const m = bevelBox(0.062, 0.035, 0.11, 0.016, 3);
    const p = m.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (p.getY(i) > 0) p.setY(i, p.getY(i) - (z + 0.055) * 0.08); }
    m.computeVertexNormals();
    add('plastic_beige', tx(m, [0.02, 0.022, 0.0], 0.15));
    add('black', tx(box(0.002, 0.001, 0.035, 'py'), [0.02, 0.039, -0.035], 0.15));
    add('plastic_beige', tube([[0.02, 0.015, -0.055], [0.0, 0.006, -0.12], [-0.08, 0.004, -0.22], [-0.12, 0.004, -0.33]], 0.0022, 4));
    return { parts: finish(parts) };
  },

  penCup() {
    const { parts, add } = P();
    add('plastic_black', lathe([[0, 0], [0.035, 0], [0.037, 0.1], [0.033, 0.1], [0.031, 0.006], [0, 0.006]], 14));
    const rng = new RNG(8);
    for (let i = 0; i < 6; i++) {
      const g = cylinder(0.004, 0.004, 0.14, 6);
      add(rng.chance(0.5) ? 'binder_blue' : (rng.chance(0.5) ? 'binder_black' : 'binder_red'), tx(g, [rng.float(-0.015, 0.015), 0.08, rng.float(-0.015, 0.015)], 0, rng.float(-0.25, 0.25), rng.float(-0.25, 0.25)));
    }
    return { parts: finish(parts) };
  },

  binders({ n = 5 } = {}) {
    const { parts, add } = P();
    const rng = new RNG(n * 11);
    let x = 0;
    for (let i = 0; i < n; i++) {
      const w = rng.float(0.04, 0.075);
      const mat = rng.pick(['binder_blue', 'binder_black', 'binder_red', 'binder_blue']);
      const lean = i === n - 1 ? 0.35 : rng.float(-0.03, 0.03);
      add(mat, tx(bevelBox(w, 0.3, 0.27, 0.004, 1), [x + w / 2 + (i === n - 1 ? 0.05 : 0), 0.15 - (i === n - 1 ? 0.02 : 0), 0], 0, 0, lean));
      add('paper', tx(box(0.012, 0.08, 0.001, 'px'), [x + w / 2, 0.2, 0.1355], Math.PI / 2));
      x += w + 0.002;
    }
    return { parts: finish(parts) };
  },

  overheadBin({ w = 1.5 } = {}) {
    const { parts, add } = P();
    add('plastic_beige', tx(bevelBox(w, 0.38, 0.36, 0.008, 1), [0, 0.19, 0]));
    add('plastic_beige', tx(bevelBox(w - 0.02, 0.33, 0.012, 0.004, 1), [0, 0.2, 0.185], 0, -0.06));
    add('brushed_steel', tx(bevelBox(0.14, 0.018, 0.02, 0.005, 1), [0, 0.05, 0.2]));
    add('plastic_white', tx(box(w - 0.06, 0.012, 0.012, 'ny'), [0, -0.006, 0.12]));
    return { parts: finish(parts) };
  },

  photoFrame() {
    const { parts, add } = P();
    add('photo_frame', tx(bevelBox(0.13, 0.1, 0.012, 0.003, 1), [0, 0.05, 0], 0, -0.25));
    add('photo_frame', tx(box(0.01, 0.08, 0.06), [0, 0.04, -0.035], 0, 0.5));
    return { parts: finish(parts) };
  },

  extinguisher() {
    const { parts, add } = P();
    add('red_paint', lathe([[0, 0], [0.072, 0], [0.076, 0.01], [0.076, 0.4], [0.06, 0.44], [0.02, 0.46], [0, 0.46]], 18));
    add('plastic_black', tx(bevelBox(0.03, 0.06, 0.03, 0.008, 1), [0, 0.49, 0]));
    add('steel', tx(bevelBox(0.12, 0.012, 0.025, 0.004, 1), [0.03, 0.53, 0], 0, 0, -0.2));
    add('plastic_black', tube([[0.02, 0.5, 0.02], [0.07, 0.45, 0.06], [0.09, 0.25, 0.07], [0.08, 0.15, 0.06]], 0.008, 6));
    add('steel', tx(bevelBox(0.05, 0.12, 0.012, 0.003, 1), [0, 0.32, -0.085]));
    return { parts: finish(parts), shapes: [{ half: [0.076, 0.24, 0.076], offset: [0, 0.24, 0], type: 'cyl' }], mass: 6 };
  },

  outlet() {
    const { parts, add } = P();
    add('plastic_white', tx(bevelBox(0.07, 0.115, 0.007, 0.002, 1), [0, 0, 0.0035]));
    for (const y of [0.024, -0.024]) {
      add('black', tx(box(0.003, 0.012, 0.001, 'pz'), [-0.007, y, 0.0073]));
      add('black', tx(box(0.003, 0.014, 0.001, 'pz'), [0.007, y, 0.0073]));
      add('black', tx(box(0.005, 0.005, 0.001, 'pz'), [0, y - 0.012, 0.0073]));
    }
    return { parts: finish(parts) };
  },

  lightSwitch() {
    const { parts, add } = P();
    add('plastic_white', tx(bevelBox(0.07, 0.115, 0.007, 0.002, 1), [0, 0, 0.0035]));
    add('plastic_white', tx(bevelBox(0.012, 0.024, 0.012, 0.003, 1), [0, 0.004, 0.012], 0, 0.3));
    return { parts: finish(parts) };
  },

  thermostat() {
    const { parts, add } = P();
    add('plastic_beige', tx(bevelBox(0.13, 0.085, 0.03, 0.01, 2), [0, 0, 0.015]));
    add('screen', tx(box(0.05, 0.022, 0.001, 'pz'), [0.02, 0.012, 0.031]));
    return { parts: finish(parts) };
  },

  exitSign() {
    const { parts, add } = P();
    add('exit_housing', tx(bevelBox(0.33, 0.2, 0.055, 0.008, 1), [0, 0, 0.0275]));
    add('exit_housing', tx(bevelBox(0.06, 0.04, 0.03, 0.005, 1), [0, 0.12, 0.015]));
    return { parts: finish(parts), face: true };
  },

  clock() {
    const { parts, add } = P();
    add('plastic_black', lathe([[0.0, 0], [0.17, 0], [0.175, 0.01], [0.175, 0.045], [0.165, 0.05], [0.16, 0.045], [0.16, 0.012], [0, 0.012]], 32));
    return { parts: finish(parts), face: true };
  },

  bulletin() {
    const { parts, add } = P();
    for (const [w, h, x, y] of [[1.22, 0.025, 0, 0.42], [1.22, 0.025, 0, -0.42], [0.025, 0.86, 0.6, 0], [0.025, 0.86, -0.6, 0]]) add('window_frame', tx(bevelBox(w, h, 0.02, 0.004, 1), [x, y, 0.01]));
    return { parts: finish(parts), face: true };
  },

  copier() {
    const { parts, add } = P();
    add('plastic_grey', tx(bevelBox(0.62, 0.78, 0.6, 0.02, 2), [0, 0.41, 0]));
    add('plastic_white', tx(bevelBox(0.62, 0.18, 0.6, 0.02, 2), [0, 0.92, 0]));
    add('plastic_grey', tx(bevelBox(0.58, 0.04, 0.5, 0.01, 1), [0, 1.03, -0.02]));
    add('plastic_black', tx(bevelBox(0.3, 0.05, 0.12, 0.01, 1), [0.1, 1.01, 0.26], 0, 0.3));
    for (let i = 0; i < 3; i++) add('plastic_white', tx(bevelBox(0.56, 0.12, 0.02, 0.008, 1), [0, 0.15 + i * 0.16, 0.3]));
    add('plastic_white', tx(bevelBox(0.3, 0.02, 0.3, 0.005, 1), [0.42, 0.82, 0.0]));
    add('black', tx(cylinder(0.025, 0.025, 0.03, 8), [-0.25, 0.015, -0.25]));
    return { parts: finish(parts), shapes: [{ half: [0.31, 0.52, 0.3], offset: [0, 0.52, 0] }], mass: 80 };
  },

  cooler() {
    const { parts, add } = P();
    add('plastic_white', tx(bevelBox(0.32, 0.95, 0.32, 0.02, 2), [0, 0.475, 0]));
    add('plastic_grey', tx(bevelBox(0.22, 0.25, 0.04, 0.01, 1), [0, 0.8, 0.17]));
    add('red_paint', tx(bevelBox(0.03, 0.04, 0.04, 0.005, 1), [-0.05, 0.85, 0.2]));
    add('plastic_grey', tx(bevelBox(0.03, 0.04, 0.04, 0.005, 1), [0.05, 0.85, 0.2]));
    add('water_blue', lathe([[0, 0.95], [0.04, 0.95], [0.04, 1.0], [0.13, 1.06], [0.135, 1.36], [0.11, 1.42], [0.03, 1.44], [0, 1.44]], 20));
    return { parts: finish(parts), shapes: [{ half: [0.16, 0.48, 0.16], offset: [0, 0.48, 0] }], mass: 30 };
  },

  roundTable() {
    const { parts, add } = P();
    add('desk_top', tx(cylinder(0.6, 0.6, 0.03, 32), [0, 0.725, 0]));
    add('plastic_black', tx(cylinder(0.04, 0.04, 0.68, 12), [0, 0.37, 0]));
    for (let i = 0; i < 4; i++) add('plastic_black', tx(bevelBox(0.6, 0.04, 0.06, 0.01, 1), [0, 0.02, 0], i * Math.PI / 4));
    return { parts: finish(parts), shapes: [{ half: [0.6, 0.015, 0.6], offset: [0, 0.725, 0], type: 'cyl' }, { half: [0.05, 0.36, 0.05], offset: [0, 0.36, 0] }], mass: 25 };
  },

  box() {
    const { parts, add } = P();
    add('cardboard', bevelBox(0.45, 0.32, 0.32, 0.006, 1));
    add('paper', tx(box(0.46, 0.05, 0.001, 'pz'), [0, 0.0, 0.1605]));
    return { parts: finish(parts), shapes: [{ half: [0.225, 0.16, 0.16] }], mass: 4.5, centered: true };
  },

  window({ w = 1.8, h = 1.35, blindsDown = 1, crooked = 0 } = {}) {
    const { parts, add } = P();
    const fw = 0.05;
    add('window_frame', tx(bevelBox(w, fw, 0.08, 0.004, 1), [0, h / 2 - fw / 2, 0]));
    add('window_frame', tx(bevelBox(w, fw, 0.08, 0.004, 1), [0, -h / 2 + fw / 2, 0]));
    add('window_frame', tx(bevelBox(fw, h, 0.08, 0.004, 1), [-w / 2 + fw / 2, 0, 0]));
    add('window_frame', tx(bevelBox(fw, h, 0.08, 0.004, 1), [w / 2 - fw / 2, 0, 0]));
    add('window_frame', tx(bevelBox(0.035, h, 0.06, 0.004, 1), [0, 0, 0]));
    add('glass_night', tx(box(w - 0.06, h - 0.06, 0.004, 'pz'), [0, 0, -0.01]));
    // horizontal mini blinds (25 mm slats), mostly closed
    const rng = new RNG(Math.round(w * 100 + crooked * 7));
    const n = Math.floor((h - 0.1) * blindsDown / 0.022);
    add('blind', tx(bevelBox(w - 0.08, 0.035, 0.04, 0.006, 1), [0, h / 2 - 0.06, 0.09]));
    for (let i = 0; i < n; i++) {
      const y = h / 2 - 0.1 - i * 0.022;
      const slat = new THREE.PlaneGeometry(w - 0.1, 0.025, 6, 1).toNonIndexed();
      const p = slat.attributes.position;
      for (let k = 0; k < p.count; k++) p.setZ(k, -Math.abs(p.getY(k)) * 0.15);
      slat.computeVertexNormals(); boxMapUV(slat);
      const tilt = 1.25 + (crooked && i > n * 0.6 ? rng.float(-0.5, 0.3) : rng.float(-0.04, 0.04));
      const tiltZ = crooked && i > n * 0.5 ? (i - n * 0.5) * 0.004 * crooked : 0;
      // back face: mirror a copy BEFORE placing (tx moves the geometry in place)
      const back = slat.clone(); back.scale(1, 1, -1); back.computeVertexNormals();
      add('blind', tx(slat, [0, y, 0.09], 0, -tilt, tiltZ));
      add('blind', tx(back, [0, y, 0.09], 0, -tilt, tiltZ));
    }
    if (n > 0) {
      add('blind', tx(bevelBox(w - 0.08, 0.012, 0.035, 0.004, 1), [0, h / 2 - 0.1 - n * 0.022, 0.09], 0, 0, crooked * 0.04));
      for (const x of [-w / 4, w / 4]) add('plastic_white', tx(cylinder(0.0012, 0.0012, n * 0.022, 4), [x, h / 2 - 0.1 - n * 0.011, 0.09]));
    }
    return { parts: finish(parts) };
  },

  frosted({ w = 4.8, h = 1.2 } = {}) {
    const { parts, add } = P();
    add('window_frame', tx(bevelBox(w, 0.04, 0.12, 0.004, 1), [0, h / 2, 0]));
    add('window_frame', tx(bevelBox(w, 0.04, 0.12, 0.004, 1), [0, -h / 2, 0]));
    for (let i = 0; i <= 3; i++) add('window_frame', tx(bevelBox(0.04, h, 0.12, 0.004, 1), [-w / 2 + i * w / 3, 0, 0]));
    return { parts: finish(parts), glass: { w, h } };
  },
};

export class PropFactory {
  constructor(world) {
    this.world = world;
  }

  get(type, variant = {}) {
    const key = type + JSON.stringify(variant);
    if (!cache.has(key)) cache.set(key, BUILD[type](variant));
    return cache.get(key);
  }

  /** Create a THREE.Group for a prop, materials resolved for module instance `inst`. */
  make(type, inst, variant = {}, opts = {}) {
    const def = this.get(type, variant);
    const g = new THREE.Group();
    g.name = type;
    for (const [mat, geo] of Object.entries(def.parts)) {
      if (!geo) continue;
      const m = new THREE.Mesh(geo, this.world.material(mat, inst, 'probe'));
      m.castShadow = opts.castShadow !== false; m.receiveShadow = true;
      g.add(m);
    }
    g.userData.def = def;
    return g;
  }

  /** Flat textured card (documents, drawing, sticky notes, calendar face...). */
  card(texture, w, h, inst, { emissive = 0, emissiveColor = [1, 1, 1], roughness = 0.9, matKey = 'paper', alphaTest = 0, double = false } = {}) {
    const geo = new THREE.PlaneGeometry(w, h);
    const extra = { tex: { albedo: texture }, cacheTag: 'card' + texture.uuid + emissive, roughness, antiTile: false, macro: [0, 0, 0.3, 0] };
    if (emissive) { extra.emissiveLinear = emissiveColor; extra.emissiveIntensity = emissive; }
    if (double) extra.side = THREE.DoubleSide;
    const mat = this.world.material(matKey, inst, 'probe', extra);
    if (emissive) { mat.emissiveMap = texture; mat.map = null; mat.color.setRGB(0.02, 0.02, 0.02); }
    if (alphaTest) { mat.alphaTest = alphaTest; mat.transparent = false; }
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = false; m.receiveShadow = true;
    return m;
  }
}

export { CT, BUILD };
