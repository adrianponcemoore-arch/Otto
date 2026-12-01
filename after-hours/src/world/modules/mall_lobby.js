// CLOSED MALL FOOD COURT and the GROUND-FLOOR LOBBY (exit).

import * as THREE from 'three';
import { hquad, boxMinMax, bevelBox, matrix, cylinder, lathe } from '../geom.js';
import { wallRun, coveBase, doorFrame, DOOR_W, DOOR_H, FLUOR } from './kit.js';

const WARM = [1.18, 0.98, 0.72]; // 3000K halogen / LED downlight

function downlight(sb, x, y, z, state, id, flux = 900, color = WARM) {
  sb.add(cylinder(0.1, 0.1, 0.012, 16), 'plastic_white', matrix([x, y - 0.006, z]), { lightmap: false });
  const f = { pos: [x, y - 0.013, z], half: [0.075, 0.075], state, round: true, along: 'x', downlight: true };
  if (state !== 'off') { f.localId = id; sb.light({ localId: id, pos: [x, y - 0.014, z], normal: [0, -1, 0], u: [0.07, 0, 0], v: [0, 0, 0.07], flux, color }); }
  return f;
}

/** Food court 36 x 30 m, 5 m ceiling with skylight wells, storefronts with half-down shutters, a dead fountain. */
export const MALL = { W: 36, D: 30, H: 5.0 };
export function buildFoodcourt(sb) {
  const { W, D, H } = MALL;
  const dWest = { a: 14.0, b: 14.0 + DOOR_W, top: DOOR_H };
  const dSouth = { a: 30.0, b: 30.0 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'stone_tile', null, { density: 4 });
  sb.collider([-0.5, -0.3, -0.5], [W + 0.5, 0, D + 0.5]);
  // ceiling with three skylight wells (dark night sky beyond)
  const wells = [[8, 12, 14, 18], [16, 12, 20, 18], [24, 12, 30, 18]];
  const cz = [0, 12, 18, 30];
  sb.add(hquad(0, 0, W, 12, H, false), 'mall_wall', null, { density: 3 });
  sb.add(hquad(0, 18, W, D, H, false), 'mall_wall', null, { density: 3 });
  sb.add(hquad(0, 12, 8, 18, H, false), 'mall_wall', null, { density: 3 });
  sb.add(hquad(14, 12, 16, 18, H, false), 'mall_wall', null, { density: 3 });
  sb.add(hquad(20, 12, 24, 18, H, false), 'mall_wall', null, { density: 3 });
  sb.add(hquad(30, 12, W, 18, H, false), 'mall_wall', null, { density: 3 });
  for (const [x0, z0, x1, z1] of wells) {
    sb.add(boxMinMax([x0, H, z0], [x1, H + 1.2, z0 + 0.01], 'pz'), 'mall_wall', null, { density: 4 });
    sb.add(boxMinMax([x0, H, z1 - 0.01], [x1, H + 1.2, z1], 'nz'), 'mall_wall', null, { density: 4 });
    sb.add(boxMinMax([x0, H, z0], [x0 + 0.01, H + 1.2, z1], 'px'), 'mall_wall', null, { density: 4 });
    sb.add(boxMinMax([x1 - 0.01, H, z0], [x1, H + 1.2, z1], 'nx'), 'mall_wall', null, { density: 4 });
    sb.anchor('skylight', { x0, z0, x1, z1, y: H + 1.2 });
    for (let x = x0 + 1; x < x1; x += 1) sb.add(boxMinMax([x - 0.03, H + 1.1, z0], [x + 0.03, H + 1.2, z1], 'ny px nx'), 'window_frame', null, { lightmap: false });
  }
  void cz;
  // perimeter walls
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'mall_wall', density: 3, openings: [0, 1, 2, 3, 4].map((k) => ({ a: 2 + k * 6.6, b: 2 + k * 6.6 + 5.4, top: 3.0, noReveal: true })) });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'mall_wall', density: 3, openings: [dSouth] });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'mall_wall', density: 3, openings: [dWest] });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'mall_wall', density: 3, openings: [0, 1, 2].map((k) => ({ a: 4 + k * 8, b: 4 + k * 8 + 6, top: 3.0, noReveal: true })) });
  doorFrame(sb, { axis: 'z', fixed: 0, a: dWest.a, b: dWest.b, side: 1 });
  doorFrame(sb, { axis: 'x', fixed: D, a: dSouth.a, b: dSouth.b, side: -1 });
  coveBase(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, openings: [dSouth] });
  coveBase(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, openings: [dWest] });
  // storefront bays (north: 5, east: 3): shallow kitchens behind shutters
  const bays = [];
  for (let k = 0; k < 5; k++) bays.push({ x0: 2 + k * 6.6, x1: 2 + k * 6.6 + 5.4, z0: -3.2, z1: 0, face: 'n' });
  for (let k = 0; k < 3; k++) bays.push({ x0: W, x1: W + 3.2, z0: 4 + k * 8, z1: 4 + k * 8 + 6, face: 'e' });
  bays.forEach((b, i) => {
    sb.add(hquad(b.x0, b.z0, b.x1, b.z1, 0, true), 'vct', null, { density: 4 });
    sb.add(hquad(b.x0, b.z0, b.x1, b.z1, 3.0, false), 'mall_wall', null, { density: 3 });
    sb.collider([b.x0, -0.3, b.z0], [b.x1, 0, b.z1]);
    if (b.face === 'n') {
      sb.add(boxMinMax([b.x0, 0, b.z0 - 0.01], [b.x1, 3.0, b.z0], 'pz'), 'pool_tile', null, { density: 4 });
      sb.add(boxMinMax([b.x0 - 0.01, 0, b.z0], [b.x0, 3.0, b.z1], 'px'), 'pool_tile', null, { density: 4 });
      sb.add(boxMinMax([b.x1, 0, b.z0], [b.x1 + 0.01, 3.0, b.z1], 'nx'), 'pool_tile', null, { density: 4 });
      sb.add(bevelBox(b.x1 - b.x0 - 0.2, 1.0, 0.6, 0.01, 1), 'counter', matrix([(b.x0 + b.x1) / 2, 0.5, -0.4]), { density: 8, collider: 'box' });
      sb.anchor('shutter', { a: b.x0, b: b.x1, z: 0.0, axis: 'x', down: [0.55, 1.0, 0.35, 1.0, 0.6][i], idx: i });
      sb.anchor('menu', { pos: [(b.x0 + b.x1) / 2, 3.6, 0.02], rotY: 0, w: b.x1 - b.x0, idx: i });
      sb.anchor('counterTop', [(b.x0 + b.x1) / 2, 1.0, -0.4]);
    } else {
      sb.add(boxMinMax([b.x1, 0, b.z0], [b.x1 + 0.01, 3.0, b.z1], 'nx'), 'pool_tile', null, { density: 4 });
      sb.add(boxMinMax([b.x0, 0, b.z0 - 0.01], [b.x1, 3.0, b.z0], 'pz'), 'pool_tile', null, { density: 4 });
      sb.add(boxMinMax([b.x0, 0, b.z1], [b.x1, 3.0, b.z1 + 0.01], 'nz'), 'pool_tile', null, { density: 4 });
      sb.add(bevelBox(0.6, 1.0, b.z1 - b.z0 - 0.2, 0.01, 1), 'counter', matrix([W + 0.4, 0.5, (b.z0 + b.z1) / 2]), { density: 8, collider: 'box' });
      sb.anchor('shutter', { a: b.z0, b: b.z1, x: W, axis: 'z', down: [0.45, 1.0, 0.7][i - 5], idx: i });
      sb.anchor('menu', { pos: [W - 0.02, 3.6, (b.z0 + b.z1) / 2], rotY: -Math.PI / 2, w: b.z1 - b.z0, idx: i });
      sb.anchor('counterTop', [W + 0.4, 1.0, (b.z0 + b.z1) / 2]);
    }
  });
  // dead fountain: round tiled basin, central bowl column
  const fx = 18, fz = 22;
  sb.add(lathe([[2.4, 0], [2.5, 0], [2.5, 0.45], [2.35, 0.48], [2.3, 0.45], [2.3, 0.1]], 48), 'counter', matrix([fx, 0, fz]), { density: 8 });
  sb.add(cylinder(2.3, 2.3, 0.02, 48), 'pool_floor', matrix([fx, 0.1, fz]), { density: 6 });
  sb.add(cylinder(0.25, 0.32, 1.4, 24), 'counter', matrix([fx, 0.8, fz]), { density: 8 });
  sb.add(lathe([[0, 1.45], [0.9, 1.5], [1.0, 1.62], [0.95, 1.65], [0.85, 1.56], [0, 1.52]], 32), 'counter', matrix([fx, 0, fz]), { density: 8 });
  sb.collider([fx - 2.5, 0, fz - 2.5], [fx + 2.5, 0.45, fz + 2.5]);
  sb.anchor('fountain', { pos: [fx, 0, fz] });
  // planters
  for (const [x, z] of [[4, 24], [32, 24], [4, 8], [32, 9]]) {
    sb.add(bevelBox(1.6, 0.6, 1.6, 0.02, 2), 'counter', matrix([x, 0.3, z]), { density: 8, collider: 'box' });
    sb.anchor('planter', [x, 0.6, z]);
  }
  // downlights on a grid; night circuit
  sb.fixtures = [];
  let id = 0;
  for (let x = 3; x < W; x += 5) for (let z = 3; z < D; z += 4.5) {
    if (z > 11.5 && z < 18.5 && wells.some(([a, , b]) => x > a && x < b)) continue;
    const on = ((x + z * 3) % 7) < 2.6;
    const f = downlight(sb, x, H, z, on ? 'on' : 'off', id, 1100);
    if (on) id++;
    sb.fixtures.push(f);
  }
  // shop security lights (cool fluorescent strip inside each kitchen)
  bays.forEach((b, i) => {
    if (i % 2 === 1) return;
    const cx = (b.x0 + b.x1) / 2, czz = (b.z0 + b.z1) / 2;
    const f = { pos: [cx, 2.97, czz], half: b.face === 'n' ? [1.1, 0.08] : [0.08, 1.1], state: 'on', along: b.face === 'n' ? 'x' : 'z', surface: true, localId: id };
    sb.add(bevelBox(b.face === 'n' ? 2.4 : 0.18, 0.06, b.face === 'n' ? 0.18 : 2.4, 0.02, 1), 'plastic_white', matrix([cx, 2.97 + 0.03, czz]), { lightmap: false });
    sb.light({ localId: id++, pos: [cx, 2.968, czz], normal: [0, -1, 0], u: b.face === 'n' ? [1.1, 0, 0] : [0, 0, 0.08], v: b.face === 'n' ? [0, 0, 0.08] : [1.1, 0, 0], flux: 2600, color: FLUOR });
    sb.fixtures.push(f);
  });
  sb.light({ localId: id, pos: [0.12, 2.3, 14.0 + DOOR_W / 2], normal: [1, 0, 0], u: [0, 0, 0.14], v: [0, 0.06, 0], flux: 6, color: [3.2, 0.22, 0.12] });
  sb.anchor('exitSign', { pos: [0.06, 2.3, 14.0 + DOOR_W / 2], rotY: Math.PI / 2, lightId: id });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) sb.anchor('table', { pos: [7 + c * 5.5, 0, 7 + r * 5 + (r === 2 ? 3 : 0)] });
  sb.anchor('speaker', { pos: [18, H - 0.02, 8] });
  sb.anchor('door', { id: 'west', axis: 'z', x: 0, a: dWest.a, b: dWest.b, noLeaf: true });
  sb.anchor('door', { id: 'south', axis: 'x', z: D, a: dSouth.a, b: dSouth.b, hinge: 'a', ws: -1, thick: 0.12, open: [0, 0, 1], mat: 'door_frame' });
  sb.extent = [[0, 0, -3.2], [W + 3.2, H, D]];
  sb.sky = [0.0006, 0.0008, 0.0012];
  sb.walk(0.5, 0.5, W - 0.5, D - 0.5, 0);
}

/** Lobby 24 x 18 m, 4.5 m ceiling, marble, reception desk, elevator bank, glazed entrance (the exit). */
export const LOBBY = { W: 24, D: 18, H: 4.5 };
export function buildLobby(sb) {
  const { W, D, H } = LOBBY;
  const dWest = { a: 8.0, b: 8.0 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'marble', null, { density: 5 });
  sb.collider([-0.5, -0.3, -0.5], [W + 0.5, 0, D + 0.5]);
  sb.add(hquad(0, 0, W, D, H, false), 'mall_wall', null, { density: 3 });
  // entrance glazing on the south wall (storefront): opening 7..17, frames + doors are props
  const glaze = { a: 6, b: 18, top: 3.6, noReveal: true, solid: true, tag: 'entrance' };
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'wood_panel', density: 4 });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'lobby_wall', density: 4, openings: [glaze] });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'lobby_wall', density: 4, openings: [dWest] });
  const elev = [3, 7, 11].map((z) => ({ a: z, b: z + 1.1, top: 2.2, noReveal: true }));
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'wood_panel', density: 4, openings: elev });
  doorFrame(sb, { axis: 'z', fixed: 0, a: dWest.a, b: dWest.b, side: 1 });
  coveBase(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, openings: [dWest] });
  // elevator cabs (dark shafts behind the doors)
  elev.forEach((e, i) => {
    sb.add(hquad(W, e.a - 0.3, W + 1.8, e.b + 0.3, 0, true), 'vct', null, { density: 6 });
    sb.add(boxMinMax([W + 1.8, 0, e.a - 0.3], [W + 1.81, 2.4, e.b + 0.3], 'nx'), 'brushed_steel', null, { lightmap: false });
    sb.add(boxMinMax([W, 0, e.a - 0.3], [W + 1.8, 2.4, e.a - 0.29], 'pz'), 'brushed_steel', null, { lightmap: false });
    sb.add(boxMinMax([W, 0, e.b + 0.29], [W + 1.8, 2.4, e.b + 0.3], 'nz'), 'brushed_steel', null, { lightmap: false });
    sb.add(hquad(W, e.a - 0.3, W + 1.8, e.b + 0.3, 2.4, false), 'plastic_white', null, { lightmap: false });
    sb.anchor('elevator', { z0: e.a, z1: e.b, x: W, idx: i });
    sb.collider([W, 0, e.a], [W + 0.2, 2.4, e.b]);
  });
  // reception desk (wood + stone top)
  sb.add(bevelBox(5.0, 1.1, 0.9, 0.01, 2), 'wood_panel', matrix([12, 0.55, 5.0]), { density: 8, collider: 'box' });
  sb.add(bevelBox(5.1, 0.05, 1.0, 0.01, 2), 'counter', matrix([12, 1.12, 5.0]), { density: 10 });
  sb.anchor('reception', { top: [12, 1.15, 5.0], behind: [12, 0, 4.0] });
  // big planters + benches
  for (const [x, z] of [[3, 14], [21, 14]]) { sb.add(bevelBox(1.2, 0.7, 1.2, 0.02, 2), 'counter', matrix([x, 0.35, z]), { density: 8, collider: 'box' }); sb.anchor('planter', [x, 0.7, z]); }
  // lighting: warm downlights + 2 fluorescent wall washers; half dark
  sb.fixtures = [];
  let id = 0;
  for (let i = 0, x = 3; x < W; x += 4, i++) for (let j = 0, z = 3; z < D; z += 4, j++) {
    const on = (i + j) % 2 === 0 || (z === 15 && (x === 11 || x === 15));
    const f = downlight(sb, x, H, z, on ? 'on' : 'off', id, 1300);
    if (on) id++;
    sb.fixtures.push(f);
  }
  sb.light({ localId: id, pos: [0.12, 2.3, 8.0 + DOOR_W / 2], normal: [1, 0, 0], u: [0, 0, 0.14], v: [0, 0.06, 0], flux: 6, color: [3.2, 0.22, 0.12] });
  sb.anchor('exitSign', { pos: [0.06, 2.3, 8.0 + DOOR_W / 2], rotY: Math.PI / 2, lightId: id });
  sb.anchor('entrance', { a: glaze.a, b: glaze.b, z: D, top: glaze.top, doors: [11.0, 13.0] });
  sb.anchor('reader', { pos: [10.6, 1.25, D - 0.02], rotY: Math.PI });
  sb.anchor('door', { id: 'west', axis: 'z', x: 0, a: dWest.a, b: dWest.b, noLeaf: true });
  sb.anchor('directory', { pos: [0.02, 1.6, 13.5], rotY: Math.PI / 2 });
  sb.extent = [[0, 0, 0], [W, H, D]];
  sb.sky = [0.0004, 0.0005, 0.0007];
  sb.walk(0.5, 0.5, W - 0.5, D - 0.5, 0);
  void FLUOR; void THREE;
}
