// ENDLESS CORRIDOR segments (6 m, 2.2 m wide, doors both sides), side offices,
// the fire vestibule (teleport airlock) and the break room (safe room).

import { hquad, boxMinMax, bevelBox, matrix } from '../geom.js';
import { wallRun, coveBase, dropCeiling, doorFrame, DOOR_W, DOOR_H, FLUOR } from './kit.js';

export const SEG = { L: 6, W: 2.2, H: 2.7, DOOR_A: 2.54 };

function segmentGeometry(sb, ox, { west = false, east = false, lights = true, lightIdBase = 0, lmOff = false } = {}) {
  const { L, W, H, DOOR_A } = SEG;
  const z0 = -W / 2, z1 = W / 2;
  const lm = lmOff ? { lightmap: false, bakeOnly: true } : {};
  const add = (g, mat, m = null, o = {}) => sb.add(g, mat, m, { ...lm, ...o });
  add(hquad(ox, z0, ox + L, z1, 0, true), 'vct', null, { density: 12 });
  const door = { a: ox + DOOR_A, b: ox + DOOR_A + DOOR_W, top: DOOR_H };
  const wr = (o) => { if (lmOff) { const s2 = { add: (g, m, mm, oo) => sb.add(g, m, mm, { ...oo, lightmap: false, bakeOnly: true }), collider: () => {} }; wallRun(s2, o); } else wallRun(sb, o); };
  wr({ axis: 'x', fixed: z0, from: ox, to: ox + L, side: 1, h: H, mat: 'wall_corridor', openings: [door], density: 12 });
  wr({ axis: 'x', fixed: z1, from: ox, to: ox + L, side: -1, h: H, mat: 'wall_corridor', openings: [door], density: 12 });
  if (!lmOff) {
    coveBase(sb, { axis: 'x', fixed: z0, from: ox, to: ox + L, side: 1, openings: [door] });
    coveBase(sb, { axis: 'x', fixed: z1, from: ox, to: ox + L, side: -1, openings: [door] });
    doorFrame(sb, { axis: 'x', fixed: z0, a: door.a, b: door.b, side: 1 });
    doorFrame(sb, { axis: 'x', fixed: z1, a: door.a, b: door.b, side: -1 });
    // vinyl crash rail at hip height
    for (const [z, s] of [[z0, 1], [z1, -1]]) {
      for (const [a, b] of [[ox, door.a - 0.08], [door.b + 0.08, ox + L]]) {
        add(bevelBox(b - a, 0.14, 0.022, 0.008, 2), 'plastic_grey', matrix([(a + b) / 2, 0.86, z + s * 0.011]), { lightmap: false });
      }
    }
  }
  if (west) {
    const wd = { a: -DOOR_W / 2, b: DOOR_W / 2, top: DOOR_H };
    wr({ axis: 'z', fixed: ox, from: z0, to: z1, side: 1, h: H, mat: 'wall_corridor', openings: [wd], density: 12 });
    if (!lmOff) { coveBase(sb, { axis: 'z', fixed: ox, from: z0, to: z1, side: 1, openings: [wd] }); doorFrame(sb, { axis: 'z', fixed: ox, a: wd.a, b: wd.b, side: 1 }); }
  }
  if (east) {
    const ed = { a: -DOOR_W / 2, b: DOOR_W / 2, top: DOOR_H };
    wr({ axis: 'z', fixed: ox + L, from: z0, to: z1, side: -1, h: H, mat: 'wall_corridor', openings: [ed], density: 12 });
    if (!lmOff) { coveBase(sb, { axis: 'z', fixed: ox + L, from: z0, to: z1, side: -1, openings: [ed] }); doorFrame(sb, { axis: 'z', fixed: ox + L, a: ed.a, b: ed.b, side: -1 }); }
  }
  const sub = lmOff ? { add: (g, m, mm, oo) => sb.add(g, m, mm, { ...oo, lightmap: false, bakeOnly: true }), light: (l) => sb.light(l), anchor: () => {}, collider: () => {}, block: () => {} } : sb;
  const res = dropCeiling(sub, {
    x0: ox, z0, x1: ox + L, z1, y: H, cellX: 1.2, cellZ: W / 3, seed: 77, missing: 0,
    flux: 3600, color: FLUOR, lightIdStart: lightIdBase,
    fixtureAt: (i, j) => (lights && j === 1 && (i === 1 || i === 3) ? { state: 'on' } : null),
    diffuserAt: () => false,
    holesAt: () => false,
  });
  return res;
}

/** Corridor segment; variant: 'mid' | 'west' | 'east'. Neighbours are baked as context (light + occlusion). */
export function buildCorridor(sb, variant = 'mid') {
  const { L, W, H } = SEG;
  const res = segmentGeometry(sb, 0, { west: variant === 'west', east: variant === 'east', lightIdBase: 0 });
  // context neighbours (geometry only, lights in slots 1 / 2 of the fixture id scheme: ids 2,3 / 4,5)
  if (variant !== 'west') segmentGeometry(sb, -L, { lightIdBase: 2, lmOff: true });
  if (variant !== 'east') segmentGeometry(sb, L, { lightIdBase: 4, lmOff: true });
  sb.fixtures = res.fixtures;
  sb.extent = [[0, 0, -W / 2], [L, H, W / 2]];
  sb.collider([-0.05, -0.3, -W / 2], [L + 0.05, 0, W / 2]);
  sb.walk(0, -W / 2 + 0.3, L, W / 2 - 0.3, 0);
  sb.anchor('door', { id: 'n', axis: 'x', z: -W / 2, a: SEG.DOOR_A, b: SEG.DOOR_A + DOOR_W, hinge: 'a', ws: 1, thick: 0.12, open: [0, 0, -1], mat: 'door_wood', side: 'n' });
  sb.anchor('door', { id: 's', axis: 'x', z: W / 2, a: SEG.DOOR_A, b: SEG.DOOR_A + DOOR_W, hinge: 'b', ws: -1, thick: 0.12, open: [0, 0, 1], mat: 'door_wood', side: 's' });
  if (variant === 'west') sb.anchor('door', { id: 'w', axis: 'z', x: 0, a: -DOOR_W / 2, b: DOOR_W / 2, ws: 1, thick: 0.12, side: 'w', noLeaf: true });
  if (variant === 'east') sb.anchor('door', { id: 'e', axis: 'z', x: L, a: -DOOR_W / 2, b: DOOR_W / 2, hinge: 'b', ws: -1, thick: 0.12, open: [1, 0, 0], mat: 'door_wood', side: 'e' });
  sb.anchor('plate', { pos: [SEG.DOOR_A + DOOR_W + 0.2, 1.55, -W / 2 + 0.005], rotY: 0, side: 'n' });
  sb.anchor('plate', { pos: [SEG.DOOR_A - 0.2, 1.55, W / 2 - 0.005], rotY: Math.PI, side: 's' });
  sb.anchor('wallN', { x0: 0, x1: L, z: -W / 2, n: [0, 0, 1] });
  sb.anchor('wallS', { x0: 0, x1: L, z: W / 2, n: [0, 0, -1] });
  void H;
}

/** Small private office (3.6 x 4.2 m) entered from z = 0 at x in [1.3, 2.215]. */
export function buildSideOffice(sb) {
  const W = 3.6, D = 4.2, H = 2.7;
  const door = { a: 1.3, b: 1.3 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'carpet', null, { density: 12 });
  sb.collider([-0.2, -0.3, -0.2], [W + 0.2, 0, D + 0.2]);
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'wall_office', openings: [door], reveal: false });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'wall_office' });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'wall_office' });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'wall_office' });
  coveBase(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, openings: [door] });
  coveBase(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1 });
  coveBase(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1 });
  coveBase(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1 });
  doorFrame(sb, { axis: 'x', fixed: 0, a: door.a, b: door.b, side: 1 });
  // desk against the back wall + credenza + bookshelf
  sb.add(bevelBox(1.5, 0.03, 0.75, 0.006, 1), 'desk_top', matrix([1.8, 0.735, D - 0.45]), { density: 16, collider: 'box' });
  sb.add(bevelBox(0.42, 0.7, 0.7, 0.006, 1), 'desk_metal', matrix([1.25, 0.36, D - 0.45]), { density: 14, collider: 'box' });
  sb.add(bevelBox(0.42, 0.7, 0.7, 0.006, 1), 'desk_metal', matrix([2.35, 0.36, D - 0.45]), { density: 14, collider: 'box' });
  sb.add(bevelBox(0.34, 1.8, 0.9, 0.006, 1), 'cabinet_wood', matrix([W - 0.2, 0.9, 1.6]), { density: 12, collider: 'box' });
  const res = dropCeiling(sb, {
    x0: 0, z0: 0, x1: W, z1: D, y: H, cellX: 1.2, cellZ: 0.6, seed: 31, missing: 0, flux: 3800,
    fixtureAt: (i, j) => (i === 1 && j === 3 ? { state: 'on' } : null),
    holesAt: (i, j) => i === 2 && j === 5,
  });
  sb.fixtures = res.fixtures; sb.holes = res.holes;
  sb.anchor('deskTop', [1.8, 0.75, D - 0.45]);
  sb.anchor('chair', { pos: [1.8, 0, D - 1.2], rot: Math.PI });
  sb.anchor('hide', { pos: [1.8, 0, D - 0.5], yaw: Math.PI });
  sb.anchor('shelf', [W - 0.2, 1.2, 1.6]);
  sb.anchor('door', { id: 'in', axis: 'x', z: 0, a: door.a, b: door.b, noLeaf: true });
  sb.walk(0.3, 0.3, W - 0.3, D - 0.3, 0);
}

/** Fire vestibule / airlock: 1.8 (x) x 2.0 (z), doors on opposite walls (A at z=0, B at z=2.0). */
export const VEST = { W: 1.8, D: 2.0, H: 2.55 };
export function buildVestibule(sb) {
  const { W, D, H } = VEST;
  const dA = { a: (W - DOOR_W) / 2 + 0.004, b: (W + DOOR_W) / 2 - 0.004, top: DOOR_H - 0.004 };
  sb.add(hquad(0, 0, W, D, 0, true), 'concrete_floor', null, { density: 16 });
  sb.add(hquad(0, 0, W, D, H, false), 'cmu', null, { density: 16 });
  sb.collider([-0.2, -0.3, -0.2], [W + 0.2, 0, D + 0.2]);
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'cmu', openings: [dA], density: 16, thick: 0.2 });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'cmu', openings: [dA], density: 16, thick: 0.2 });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'cmu', density: 16 });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'cmu', density: 16 });
  doorFrame(sb, { axis: 'x', fixed: 0, a: dA.a, b: dA.b, side: 1, thick: 0.2 });
  doorFrame(sb, { axis: 'x', fixed: D, a: dA.a, b: dA.b, side: -1, thick: 0.2, both: true });
  // surface-mounted wraparound fluorescent in the centre (rotationally symmetric)
  sb.add(bevelBox(1.22, 0.07, 0.26, 0.02, 2), 'plastic_white', matrix([W / 2, H - 0.035, D / 2]), { lightmap: false });
  sb.fixtures = [{ pos: [W / 2, H - 0.071, D / 2], half: [0.55, 0.1], state: 'on', localId: 0, along: 'x', surface: true }];
  sb.light({ localId: 0, pos: [W / 2, H - 0.072, D / 2], normal: [0, -1, 0], u: [0.55, 0, 0], v: [0, 0, 0.1], flux: 2600, color: FLUOR });
  sb.anchor('door', { id: 'A', axis: 'x', z: 0, a: dA.a, b: dA.b, hinge: 'a', ws: 1, thick: 0.2, open: [0, 0, -1], mat: 'door_frame', fire: true });
  sb.anchor('door', { id: 'B', axis: 'x', z: D, a: dA.a, b: dA.b, hinge: 'b', ws: -1, thick: 0.2, open: [0, 0, 1], mat: 'door_frame', fire: true, fake: true });
  sb.anchor('sign', { pos: [W / 2, 2.3, 0.005], rotY: 0 });
  sb.anchor('sign', { pos: [W / 2, 2.3, D - 0.005], rotY: Math.PI });
  sb.walk(0.25, 0.25, W - 0.25, D - 0.25, 0);
}

/** Break room (safe room): 7 x 6 m, linoleum, vending machine, fridge, counter, table. Door at x = 7, z in [3.0, 3.915]. */
export function buildBreakroom(sb) {
  const W = 7, D = 6, H = 2.7;
  const door = { a: 3.0, b: 3.0 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'linoleum', null, { density: 12 });
  sb.collider([-0.3, -0.3, -0.3], [W + 0.3, 0, D + 0.3]);
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'wall_break' });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'wall_break' });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'wall_break' });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'wall_break', openings: [door], reveal: false });
  for (const [axis, fixed, from, to, side, ops] of [['x', 0, 0, W, 1, []], ['x', D, 0, W, -1, []], ['z', 0, 0, D, 1, []], ['z', W, 0, D, -1, [door]]]) coveBase(sb, { axis, fixed, from, to, side, openings: ops });
  doorFrame(sb, { axis: 'z', fixed: W, a: door.a, b: door.b, side: -1 });
  // kitchenette counter along the north wall: base cabinets, laminate top, sink, upper cabinets
  sb.add(bevelBox(3.0, 0.86, 0.6, 0.006, 1), 'cabinet_wood', matrix([2.0, 0.43, 0.3]), { density: 14, collider: 'box' });
  sb.add(bevelBox(3.04, 0.035, 0.64, 0.006, 1), 'counter_lam', matrix([2.0, 0.88, 0.32]), { density: 16 });
  sb.add(bevelBox(3.0, 0.7, 0.34, 0.006, 1), 'cabinet_wood', matrix([2.0, 1.85, 0.17]), { density: 14 });
  sb.add(boxMinMax([1.2, 0.72, 0.12], [1.7, 0.9, 0.5], 'py'), 'brushed_steel', null, { lightmap: false });
  for (let k = 0; k < 5; k++) sb.add(boxMinMax([0.55 + k * 0.6 - 0.005, 0.1, 0.6], [0.55 + k * 0.6 + 0.005, 0.8, 0.602], 'pz'), 'black', null, { lightmap: false });
  // table
  sb.add(bevelBox(1.4, 0.03, 0.9, 0.006, 1), 'counter_lam', matrix([3.5, 0.74, 3.6]), { density: 16, collider: 'box' });
  sb.add(bevelBox(0.08, 0.72, 0.08, 0.01, 1), 'steel', matrix([3.5, 0.36, 3.6]), { lightmap: false });
  // vending machine (static, glowing front = area emitter) against the west wall
  sb.add(bevelBox(0.85, 1.83, 0.86, 0.01, 1), 'vending_body', matrix([0.45, 0.915, 2.0], Math.PI / 2), { density: 14, collider: 'box' });
  sb.light({ localId: 2, pos: [0.885, 1.15, 1.9], normal: [1, 0, 0], u: [0, 0, 0.28], v: [0, 0.55, 0], flux: 380, color: [0.85, 0.95, 1.1] });
  sb.anchor('vending', { pos: [0.45, 0, 2.0], rotY: Math.PI / 2, lightId: 2 });
  // fridge
  sb.add(bevelBox(0.72, 1.7, 0.7, 0.02, 2), 'fridge', matrix([4.0, 0.85, 0.38]), { density: 14, collider: 'box' });
  sb.anchor('fridge', { pos: [4.0, 0, 0.38] });
  const res = dropCeiling(sb, {
    x0: 0, z0: 0, x1: W, z1: D, y: H, cellX: W / 6, cellZ: 0.6, seed: 91, missing: 0, flux: 4000,
    fixtureAt: (i, j) => ((i === 1 && j === 3) || (i === 4 && j === 6) ? { state: 'on', flicker: false } : null),
  });
  sb.fixtures = res.fixtures;
  sb.anchor('table', [3.5, 0.755, 3.6]);
  sb.anchor('counter', [2.6, 0.9, 0.32]);
  sb.anchor('door', { id: 'east', axis: 'z', x: W, a: door.a, b: door.b, noLeaf: true });
  sb.anchor('safe', { min: [0, 0, 0], max: [W, H, D] });
  sb.anchor('spawnSafe', { pos: [5.6, 0, 3.4], yaw: Math.PI / 2 });
  sb.walk(0.3, 0.3, W - 0.3, D - 0.3, 0);
}
