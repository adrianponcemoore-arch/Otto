// Second prop batch: break room, waiting room, locker room, pool, garage, food court, lobby.
import * as THREE from 'three';
import { bevelBox, box, boxMinMax, cylinder, lathe, tube, matrix, mergeAll, boxMapUV, extrude } from './geom.js';
import { BUILD } from './props.js';
import { RNG } from '../core/rng.js';

const tx = (g, pos = [0, 0, 0], rotY = 0, rotX = 0, rotZ = 0, scale = [1, 1, 1]) => g.applyMatrix4(matrix(pos, rotY, rotX, rotZ, scale));
function P() { const parts = {}; const add = (mat, g) => { (parts[mat] = parts[mat] || []).push(g); return g; }; return { parts, add }; }
function finish(parts) { const out = {}; for (const [k, l] of Object.entries(parts)) out[k] = mergeAll(l); return out; }

Object.assign(BUILD, {
  vendingFront() {
    // shallow front: lit back panel, product rows, glass, coin panel
    const { parts, add } = P();
    add('plastic_black', tx(bevelBox(0.84, 1.8, 0.02, 0.008, 1), [0, 0.9, -0.01]));
    for (let r = 0; r < 6; r++) {
      add('steel', tx(box(0.54, 0.006, 0.07), [-0.1, 0.5 + r * 0.2, 0.035]));
      for (let c = 0; c < 6; c++) {
        const k = (r * 7 + c * 3) % 5;
        const mat = ['red_paint', 'binder_blue', 'yellow_paint', 'plastic_white', 'soda_red'][k];
        add(mat, tx(bevelBox(0.07, 0.1 + (k % 2) * 0.03, 0.035, 0.004, 1), [-0.34 + c * 0.09, 0.56 + r * 0.2 + (k % 2) * 0.015, 0.035]));
      }
    }
    add('plastic_grey', tx(bevelBox(0.18, 1.25, 0.06, 0.006, 1), [0.3, 1.08, 0.03]));
    add('black', tx(box(0.1, 0.05, 0.002, 'pz'), [0.3, 1.45, 0.061]));
    add('plastic_black', tx(bevelBox(0.6, 0.18, 0.08, 0.01, 1), [-0.1, 0.2, 0.04]));
    return { parts: finish(parts) };
  },

  microwave() {
    const { parts, add } = P();
    add('plastic_white', bevelBox(0.48, 0.28, 0.36, 0.01, 1).translate(0, 0.14, 0));
    add('glass_night', tx(box(0.3, 0.2, 0.002, 'pz'), [-0.06, 0.14, 0.181]));
    add('plastic_grey', tx(box(0.1, 0.24, 0.004, 'pz'), [0.17, 0.14, 0.181]));
    return { parts: finish(parts) };
  },

  coffeeMaker() {
    const { parts, add } = P();
    add('plastic_black', bevelBox(0.2, 0.36, 0.26, 0.02, 2).translate(0, 0.18, 0));
    add('glass_night', lathe([[0, 0], [0.07, 0], [0.075, 0.12], [0.05, 0.16], [0, 0.16]], 16).translate(0, 0.02, 0.06));
    return { parts: finish(parts) };
  },

  tvCRT() {
    const { parts, add } = P();
    add('plastic_black', tx(bevelBox(0.62, 0.5, 0.08, 0.02, 2), [0, 0, 0]));
    const back = box(0.54, 0.44, 0.42);
    const p = back.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) { p.setX(i, p.getX(i) * 0.6); p.setY(i, p.getY(i) * 0.65); }
    back.computeVertexNormals(); boxMapUV(back);
    add('plastic_black', tx(back, [0, 0, -0.25]));
    // wall bracket
    add('steel', tx(bevelBox(0.3, 0.04, 0.5, 0.008, 1), [0, -0.3, -0.25]));
    add('steel', tx(bevelBox(0.05, 0.4, 0.05, 0.008, 1), [0, -0.12, -0.48]));
    return { parts: finish(parts), screen: { w: 0.5, h: 0.37, z: 0.042 } };
  },

  ticketDispenser() {
    const { parts, add } = P();
    add('steel', cylinder(0.025, 0.025, 1.0, 10).translate(0, 0.5, 0));
    add('plastic_black', cylinder(0.18, 0.2, 0.03, 20).translate(0, 0.015, 0));
    add('red_paint', lathe([[0, 0], [0.09, 0], [0.11, 0.08], [0.11, 0.22], [0.08, 0.27], [0, 0.28]], 20).translate(0, 1.0, 0));
    add('paper', tx(box(0.04, 0.05, 0.002, 'pz'), [0, 1.12, 0.105]));
    return { parts: finish(parts) };
  },

  linkedSeats({ n = 3 } = {}) {
    // plastic shells on a common steel beam
    const { parts, add } = P();
    const chair = BUILD.plasticChair();
    for (let i = 0; i < n; i++) {
      for (const [mat, geo] of Object.entries(chair.parts)) if (geo && mat !== 'steel') add(mat, geo.clone().translate((i - (n - 1) / 2) * 0.56, 0, 0));
    }
    add('steel', tx(bevelBox(n * 0.56, 0.05, 0.06, 0.01, 1), [0, 0.38, 0]));
    for (const s of [-1, 1]) {
      add('steel', tx(bevelBox(0.05, 0.38, 0.05, 0.01, 1), [s * (n * 0.28 - 0.15), 0.19, 0]));
      add('steel', tx(bevelBox(0.05, 0.03, 0.5, 0.01, 1), [s * (n * 0.28 - 0.15), 0.015, 0]));
    }
    return { parts: finish(parts) };
  },

  magTable() {
    const { parts, add } = P();
    add('wood_panel', bevelBox(0.9, 0.03, 0.55, 0.006, 1).translate(0, 0.42, 0));
    for (const [x, z] of [[-0.4, -0.23], [0.4, -0.23], [-0.4, 0.23], [0.4, 0.23]]) add('steel', cylinder(0.015, 0.015, 0.4, 8).translate(x, 0.2, z));
    const rng = new RNG(12);
    for (let i = 0; i < 6; i++) add(rng.pick(['paper', 'binder_red', 'binder_blue']), tx(box(0.21, 0.004, 0.28), [rng.float(-0.3, 0.3), 0.437 + i * 0.004, rng.float(-0.12, 0.12)], rng.float(0, 3)));
    return { parts: finish(parts), shapes: [{ half: [0.45, 0.2, 0.28], offset: [0, 0.22, 0] }], mass: 12 };
  },

  locker() {
    // single 0.38 m locker door (static), louvres
    const { parts, add } = P();
    add('locker', tx(bevelBox(0.37, 1.7, 0.02, 0.004, 1), [0, 0.85, 0.01]));
    for (let k = 0; k < 5; k++) add('black', tx(box(0.22, 0.012, 0.002, 'pz'), [0, 1.45 + k * 0.035, 0.021]));
    for (let k = 0; k < 5; k++) add('black', tx(box(0.22, 0.012, 0.002, 'pz'), [0, 0.2 + k * 0.035, 0.021]));
    add('brushed_steel', tx(bevelBox(0.03, 0.12, 0.025, 0.006, 1), [0.13, 0.95, 0.03]));
    return { parts: finish(parts) };
  },

  toilet() {
    const { parts, add } = P();
    add('plastic_white', lathe([[0, 0], [0.12, 0], [0.13, 0.3], [0.2, 0.38], [0.19, 0.4], [0, 0.4]], 20).applyMatrix4(matrix([0, 0, 0], 0, 0, 0, [1, 1, 1.35])));
    add('plastic_white', tx(bevelBox(0.42, 0.04, 0.5, 0.02, 2), [0, 0.41, 0.02]));
    add('plastic_white', tx(bevelBox(0.45, 0.38, 0.18, 0.02, 2), [0, 0.6, -0.32]));
    return { parts: finish(parts) };
  },

  sink() {
    const { parts, add } = P();
    add('plastic_white', lathe([[0, -0.1], [0.18, -0.1], [0.2, 0.0], [0.19, 0.0], [0.17, -0.08], [0, -0.09]], 20));
    add('chrome', tube([[0, 0.0, -0.22], [0, 0.18, -0.22], [0, 0.2, -0.12], [0, 0.14, -0.06]], 0.012, 8));
    return { parts: finish(parts) };
  },

  ladder({ depth = 3.0 } = {}) {
    const { parts, add } = P();
    for (const s of [-1, 1]) add('chrome', tube([[s * 0.25, -depth + 0.2, 0.08], [s * 0.25, -0.2, 0.08], [s * 0.25, 0.5, 0.0], [s * 0.25, 0.85, -0.35], [s * 0.25, 0.0, -0.6]], 0.024, 10));
    for (let k = 0; k < Math.floor(depth / 0.3); k++) add('brushed_steel', tx(bevelBox(0.5, 0.02, 0.07, 0.006, 1), [0, -0.3 - k * 0.3, 0.1]));
    return { parts: finish(parts) };
  },

  lifeguardChair() {
    const { parts, add } = P();
    for (const [x, z] of [[-0.4, -0.3], [0.4, -0.3], [-0.4, 0.5], [0.4, 0.5]]) add('plastic_white', tube([[x * 0.7, 1.8, z * 0.5], [x, 0, z]], 0.03, 8));
    add('plastic_white', tx(bevelBox(0.7, 0.05, 0.5, 0.015, 2), [0, 1.8, 0]));
    add('plastic_white', tx(bevelBox(0.7, 0.6, 0.05, 0.015, 2), [0, 2.1, -0.25]));
    for (let k = 0; k < 5; k++) add('plastic_white', tx(bevelBox(0.6, 0.03, 0.12, 0.01, 1), [0, 0.3 + k * 0.32, 0.55 - k * 0.02]));
    return { parts: finish(parts) };
  },

  startBlock() {
    const { parts, add } = P();
    const g = bevelBox(0.5, 0.06, 0.6, 0.02, 2);
    add('plastic_white', tx(g, [0, 0.7, 0], 0, 0.12));
    add('steel', tx(bevelBox(0.08, 0.68, 0.08, 0.01, 1), [-0.18, 0.34, 0.1]));
    add('steel', tx(bevelBox(0.08, 0.68, 0.08, 0.01, 1), [0.18, 0.34, 0.1]));
    return { parts: finish(parts) };
  },

  tap() {
    const { parts, add } = P();
    add('chrome', tx(cylinder(0.035, 0.035, 0.02, 14), [0, 0, 0.01], 0, Math.PI / 2));
    add('chrome', tube([[0, 0, 0.02], [0, 0, 0.12], [0, -0.03, 0.17], [0, -0.07, 0.18]], 0.012, 8));
    add('chrome', tx(bevelBox(0.07, 0.015, 0.015, 0.005, 1), [0, 0.05, 0.06]));
    add('chrome', cylinder(0.008, 0.008, 0.06, 6).translate(0, 0.03, 0.06));
    return { parts: finish(parts) };
  },

  car({ color = 'car_paint' } = {}) {
    // mid-90s four-door sedan, 4.7 x 1.75 x 1.4 m
    const { parts, add } = P();
    const side = [[-2.35, 0.32], [-2.38, 0.55], [-2.2, 0.72], [-1.45, 0.8], [-0.9, 1.33], [0.65, 1.36], [1.25, 0.86], [2.25, 0.78], [2.36, 0.58], [2.32, 0.32]];
    const body = extrude(side.map(([x, y]) => [x, y]), 1.72, 0.03);
    body.translate(0, 0, -0.86);
    // pinch the greenhouse (cabin narrower at the top)
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.85) p.setZ(i, p.getZ(i) * (1 - (y - 0.85) * 0.28)); }
    body.computeVertexNormals(); boxMapUV(body);
    add(color, body);
    // windows (dark glass) as inset panels
    const glassSide = [[-0.88, 0.86], [-0.8, 0.9], [-0.42, 1.28], [0.6, 1.3], [1.12, 0.9], [1.05, 0.86]];
    for (const s of [-1, 1]) {
      const gs = extrude(glassSide, 0.01);
      gs.translate(0, 0, s > 0 ? 0.735 : -0.745);
      add('glass_night', gs);
    }
    add('glass_night', tx(box(1.38, 0.62, 0.01), [-1.16, 1.06, 0], Math.PI / 2, 0, 0.92));
    add('glass_night', tx(box(1.38, 0.55, 0.01), [0.95, 1.1, 0], Math.PI / 2, 0, -0.75));
    // bumpers, grille, lights
    add('plastic_black', tx(bevelBox(0.16, 0.18, 1.76, 0.04, 2), [2.33, 0.4, 0]));
    add('plastic_black', tx(bevelBox(0.16, 0.18, 1.76, 0.04, 2), [-2.36, 0.42, 0]));
    add('plastic_black', tx(box(0.02, 0.12, 0.7), [2.37, 0.62, 0]));
    for (const s of [-1, 1]) {
      add('red_paint', tx(bevelBox(0.03, 0.14, 0.36, 0.01, 1), [-2.37, 0.66, s * 0.6]));
      add('plastic_white', tx(bevelBox(0.03, 0.13, 0.32, 0.01, 1), [2.37, 0.64, s * 0.58]));
      // wheels
      for (const x of [-1.42, 1.38]) {
        add('rubber', tx(cylinder(0.31, 0.31, 0.2, 20), [x, 0.31, s * 0.75], 0, Math.PI / 2));
        add('steel', tx(cylinder(0.18, 0.18, 0.205, 16), [x, 0.31, s * 0.75], 0, Math.PI / 2));
      }
      add('plastic_black', tx(bevelBox(0.12, 0.06, 0.04, 0.01, 1), [0.85, 1.0, s * 0.86]));
    }
    return { parts: finish(parts), lights: { front: [[2.39, 0.64, 0.58], [2.39, 0.64, -0.58]] } };
  },

  cone() {
    const { parts, add } = P();
    add('red_paint', lathe([[0, 0.7], [0.03, 0.7], [0.15, 0.03], [0, 0.03]], 18));
    add('plastic_white', lathe([[0.075, 0.42], [0.105, 0.28], [0.098, 0.27], [0.068, 0.41]], 18));
    add('plastic_black', bevelBox(0.38, 0.03, 0.38, 0.01, 1).translate(0, 0.015, 0));
    return { parts: finish(parts), shapes: [{ half: [0.19, 0.02, 0.19], offset: [0, 0.015, 0] }, { half: [0.1, 0.33, 0.1], offset: [0, 0.36, 0] }], mass: 2.2 };
  },

  courtTable() {
    // square food-court table with four chairs stacked upside down on top
    const { parts, add } = P();
    add('counter_lam', bevelBox(0.9, 0.03, 0.9, 0.006, 1).translate(0, 0.74, 0));
    add('steel', cylinder(0.04, 0.04, 0.72, 10).translate(0, 0.36, 0));
    add('steel', bevelBox(0.55, 0.02, 0.55, 0.01, 1).translate(0, 0.01, 0));
    const ch = BUILD.stackChair();
    for (let i = 0; i < 2; i++) for (const [mat, geo] of Object.entries(ch.parts)) {
      if (!geo) continue;
      const g = geo.clone().applyMatrix4(matrix([i ? 0.2 : -0.2, 1.24 + 0.0, 0], i * Math.PI, Math.PI, 0));
      add(mat, g);
    }
    return { parts: finish(parts), shapes: [{ half: [0.45, 0.015, 0.45], offset: [0, 0.74, 0] }, { half: [0.06, 0.37, 0.06], offset: [0, 0.37, 0] }], mass: 30 };
  },

  shutter({ w = 5.4, down = 0.6, h = 3.0 } = {}) {
    const { parts, add } = P();
    const hh = h * down;
    // corrugated slats
    const n = Math.floor(hh / 0.075);
    for (let k = 0; k < n; k++) add('shutter', tx(bevelBox(w, 0.075, 0.02, 0.008, 1), [0, h - 0.05 - k * 0.075, 0.0]));
    add('steel', tx(bevelBox(w, 0.05, 0.05, 0.01, 1), [0, h - hh - 0.02, 0.0]));
    add('steel', tx(bevelBox(w + 0.2, 0.3, 0.35, 0.01, 1), [0, h + 0.1, 0.1]));
    for (const s of [-1, 1]) add('steel', tx(bevelBox(0.06, h, 0.08, 0.01, 1), [s * (w / 2 + 0.02), h / 2, 0]));
    return { parts: finish(parts) };
  },

  bench() {
    const { parts, add } = P();
    add('wood_panel', bevelBox(1.8, 0.05, 0.42, 0.01, 2).translate(0, 0.45, 0));
    for (const x of [-0.75, 0.75]) add('steel', bevelBox(0.05, 0.43, 0.38, 0.008, 1).translate(x, 0.215, 0));
    return { parts: finish(parts) };
  },

  reader() {
    const { parts, add } = P();
    add('plastic_black', bevelBox(0.09, 0.14, 0.03, 0.008, 2).translate(0, 0, 0.015));
    add('plastic_grey', box(0.06, 0.06, 0.002, 'pz').translate(0, -0.02, 0.031));
    return { parts: finish(parts) };
  },

  elevatorDoor({ w = 1.1 } = {}) {
    const { parts, add } = P();
    add('brushed_steel', tx(bevelBox(w / 2 - 0.004, 2.2, 0.03, 0.003, 1), [-w / 4, 1.1, 0]));
    add('brushed_steel', tx(bevelBox(w / 2 - 0.004, 2.2, 0.03, 0.003, 1), [w / 4, 1.1, 0]));
    return { parts: finish(parts) };
  },

  elevatorFrame({ w = 1.1 } = {}) {
    const { parts, add } = P();
    add('brushed_steel', tx(bevelBox(w + 0.24, 0.12, 0.05, 0.005, 1), [0, 2.26, 0.02]));
    for (const s of [-1, 1]) add('brushed_steel', tx(bevelBox(0.12, 2.32, 0.05, 0.005, 1), [s * (w / 2 + 0.06), 1.16, 0.02]));
    add('brushed_steel', tx(bevelBox(0.09, 0.18, 0.02, 0.005, 1), [w / 2 + 0.3, 1.1, 0.01]));
    add('plastic_black', tx(bevelBox(0.3, 0.08, 0.02, 0.005, 1), [0, 2.45, 0.01]));
    return { parts: finish(parts) };
  },

  glazing({ w = 12, h = 3.6, doors = [] } = {}) {
    const { parts, add } = P();
    add('window_frame', tx(bevelBox(w, 0.08, 0.15, 0.005, 1), [0, h - 0.04, 0]));
    add('window_frame', tx(bevelBox(w, 0.1, 0.15, 0.005, 1), [0, 0.05, 0]));
    add('window_frame', tx(bevelBox(w, 0.06, 0.12, 0.005, 1), [0, 2.25, 0]));
    for (let x = -w / 2; x <= w / 2 + 0.01; x += 2) add('window_frame', tx(bevelBox(0.07, h, 0.15, 0.005, 1), [x, h / 2, 0]));
    for (let x = -w / 2 + 1; x < w / 2; x += 2) {
      if (doors.some((d) => Math.abs(d - x) < 0.6)) continue;
      add('glass_night', tx(box(1.9, 2.15, 0.012), [x, 1.12, 0]));
    }
    for (let x = -w / 2 + 1; x < w / 2; x += 2) add('glass_night', tx(box(1.9, h - 2.36, 0.012), [x, 2.3 + (h - 2.36) / 2, 0]));
    return { parts: finish(parts) };
  },

  glassDoor() {
    const { parts, add } = P();
    add('window_frame', tx(bevelBox(0.95, 2.15, 0.05, 0.005, 1), [0.475, 1.075, 0]));
    add('glass_night', tx(box(0.8, 1.95, 0.01), [0.475, 1.08, 0]));
    add('brushed_steel', tx(bevelBox(0.03, 0.9, 0.03, 0.01, 1), [0.82, 1.05, 0.06]));
    return { parts: finish(parts) };
  },

  planterPlant() { return BUILD.deadPlant({ s: 1.6 }); },

  fireCabinet() {
    const { parts, add } = P();
    add('red_paint', bevelBox(0.6, 0.8, 0.16, 0.01, 1).translate(0, 0, 0.08));
    add('glass_night', box(0.45, 0.6, 0.002, 'pz').translate(0, 0.0, 0.161));
    return { parts: finish(parts) };
  },

  doorPlate() {
    const { parts, add } = P();
    add('plastic_black', bevelBox(0.16, 0.06, 0.006, 0.002, 1).translate(0, 0, 0.003));
    return { parts: finish(parts), face: true };
  },

  stallDoor() {
    const { parts, add } = P();
    add('stall', bevelBox(0.7, 1.5, 0.025, 0.006, 1).translate(0.35, 0, 0));
    add('chrome', bevelBox(0.03, 0.06, 0.03, 0.008, 1).translate(0.62, 0.05, 0.03));
    return { parts: finish(parts) };
  },

  battery() {
    const { parts, add } = P();
    for (const x of [-0.009, 0.009]) {
      add('plastic_black', cylinder(0.007, 0.007, 0.05, 10).translate(x, 0.025, 0));
      add('yellow_paint', cylinder(0.0072, 0.0072, 0.016, 10).translate(x, 0.042, 0));
      add('brushed_steel', cylinder(0.0025, 0.0025, 0.003, 6).translate(x, 0.0515, 0));
    }
    add('paper', box(0.034, 0.03, 0.002, 'pz').translate(0, 0.025, 0.008));
    return { parts: finish(parts) };
  },

  keycard() {
    const { parts, add } = P();
    add('plastic_white', bevelBox(0.054, 0.0012, 0.086, 0.002, 1).translate(0, 0.0006, 0));
    add('binder_blue', tube([[0, 0.002, -0.04], [0.04, 0.002, -0.09], [0.0, 0.002, -0.16], [-0.06, 0.002, -0.12]], 0.004, 4));
    return { parts: finish(parts), face: true };
  },
});

export { BUILD };
