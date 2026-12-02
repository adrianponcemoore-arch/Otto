// WAITING ROOM, LOCKER ROOM and the DRAINED INDOOR POOL.

import * as THREE from 'three';
import { hquad, boxMinMax, bevelBox, matrix, cylinder } from '../geom.js';
import { wallRun, coveBase, dropCeiling, doorFrame, DOOR_W, DOOR_H, FLUOR, METAL_HALIDE } from './kit.js';

/** Waiting room 12 x 12 m with a reception office (x 12..15.2) behind a sliding glass window. */
export function buildWaiting(sb) {
  const W = 12, D = 12, H = 2.7;
  const dW = { a: 5.5425, b: 5.5425 + DOOR_W, top: DOOR_H };
  const dS = { a: 5.5, b: 5.5 + DOOR_W, top: DOOR_H };
  const win = { a: 4.4, b: 7.6, top: 2.05, bottom: 0.95 };
  sb.add(hquad(0, 0, W, D, 0, true), 'vct', null, { density: 9 });
  sb.add(hquad(W, 3.0, W + 3.2, 9.0, 0, true), 'carpet', null, { density: 9 });
  sb.collider([-0.3, -0.3, -0.3], [W + 3.5, 0, D + 0.3]);
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'wall_wait' });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'wall_wait', openings: [dS] });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'wall_wait', openings: [dW], reveal: false });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'wall_wait', openings: [win], thick: 0.15 });
  coveBase(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1 });
  coveBase(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, openings: [dS] });
  coveBase(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, openings: [dW] });
  coveBase(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1 });
  doorFrame(sb, { axis: 'z', fixed: 0, a: dW.a, b: dW.b, side: 1 });
  doorFrame(sb, { axis: 'x', fixed: D, a: dS.a, b: dS.b, side: -1 });
  // reception office behind the window (dark, one fixture off)
  const rx0 = W, rx1 = W + 3.2, rz0 = 3.0, rz1 = 9.0;
  wallRun(sb, { axis: 'z', fixed: rx0 + 0.15, from: rz0, to: rz1, side: 1, h: H, mat: 'wall_office', openings: [{ ...win, noReveal: true }], reveal: false });
  wallRun(sb, { axis: 'z', fixed: rx1, from: rz0, to: rz1, side: -1, h: H, mat: 'wall_office' });
  wallRun(sb, { axis: 'x', fixed: rz0, from: rx0, to: rx1, side: 1, h: H, mat: 'wall_office' });
  wallRun(sb, { axis: 'x', fixed: rz1, from: rx0, to: rx1, side: -1, h: H, mat: 'wall_office' });
  sb.add(bevelBox(3.0, 0.035, 0.7, 0.006, 1), 'counter_lam', matrix([rx0 + 0.55, 0.95, 6.0], Math.PI / 2), { density: 16 });
  sb.add(bevelBox(0.6, 0.93, 3.0, 0.006, 1), 'cabinet_wood', matrix([rx0 + 0.5, 0.465, 6.0]), { density: 12, collider: 'box' });
  sb.add(bevelBox(3.4, 0.04, 0.32, 0.006, 1), 'counter_lam', matrix([W - 0.12, 0.95, 6.0], Math.PI / 2), { density: 16, collider: 'box' });
  dropCeiling(sb, { x0: rx0, z0: rz0, x1: rx1, z1: rz1, y: H, cellX: 3.2 / 3, cellZ: 0.6, seed: 13, missing: 0, fixtureAt: (i, j) => (i === 1 && j === 4 ? { state: 'off' } : null), lightIdStart: 20 });
  sb.anchor('receptionWindow', { a: win.a, b: win.b, y0: win.bottom, y1: win.top, x: W - 0.07 });
  sb.anchor('reception', { desk: [rx0 + 0.55, 0.97, 6.0], chair: [rx0 + 1.3, 0, 6.0] });
  const res = dropCeiling(sb, {
    x0: 0, z0: 0, x1: W, z1: D, y: H, cellX: 1.2, cellZ: 0.6, seed: 23, missing: 0, flux: 4000,
    fixtureAt: (i, j) => {
      if (i % 2 !== 1 || j % 4 !== 2) return null;
      const k = `${i},${j}`;
      if (['1,2', '5,2', '9,10', '3,10', '7,18', '1,14', '9,14', '5,6'].includes(k)) return { state: 'on', flicker: k === '9,10' };
      return { state: 'off' };
    },
    diffuserAt: (i, j) => i % 4 === 3 && j % 8 === 6,
    holesAt: (i, j) => ['6,15', '2,5'].includes(`${i},${j}`),
  });
  sb.fixtures = res.fixtures; sb.holes = res.holes;
  // chair rows (linked seating) face the reception window (east)
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) sb.anchor('seat', { pos: [3.0 + r * 1.55, 0, 3.2 + c * 0.56 + (c >= 3 ? 1.2 : 0)], rot: -Math.PI / 2 });
  sb.anchor('tv', { pos: [W - 0.32, 2.05, 0.4], rot: -Math.PI * 0.75 });
  sb.anchor('ticket', { pos: [1.2, 0, 7.2], rot: Math.PI / 2 });
  sb.anchor('nowServing', { pos: [W - 0.01, 2.3, 3.3], rotY: -Math.PI / 2 });
  sb.anchor('magTable', [1.6, 0, 2.0]);
  sb.anchor('plant', [0.6, 0, 11.3]);
  sb.anchor('clock', { pos: [6, 2.2, 0.01], rotY: 0 });
  sb.anchor('door', { id: 'west', axis: 'z', x: 0, a: dW.a, b: dW.b, noLeaf: true });
  sb.anchor('door', { id: 'south', axis: 'x', z: D, a: dS.a, b: dS.b, hinge: 'a', ws: -1, thick: 0.12, open: [0, 0, 1], mat: 'door_wood' });
  sb.extent = [[0, 0, 0], [W + 3.2, H, D]];
  sb.walk(0.3, 0.3, W - 0.3, D - 0.3, 0);
}

/** Locker room 12 x 6 m: lockers, benches, three toilet stalls, sinks + mirror. */
export function buildLocker(sb) {
  const W = 12, D = 6, H = 2.7;
  const dN = { a: 5.5, b: 5.5 + DOOR_W, top: DOOR_H };
  const dS = { a: 5.5, b: 5.5 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'deck_tile', null, { density: 12 });
  sb.collider([-0.3, -0.3, -0.3], [W + 0.3, 0, D + 0.3]);
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'pool_tile', openings: [dN], reveal: false });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'pool_tile', openings: [dS] });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'pool_tile' });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'pool_tile' });
  doorFrame(sb, { axis: 'x', fixed: 0, a: dN.a, b: dN.b, side: 1 });
  doorFrame(sb, { axis: 'x', fixed: D, a: dS.a, b: dS.b, side: -1 });
  // lockers along the west wall (static body; doors are props)
  sb.add(bevelBox(0.5, 1.85, 4.8, 0.006, 1), 'locker', matrix([0.25, 0.925 + 0.1, 3.0]), { density: 12, collider: 'box' });
  sb.add(boxMinMax([0.0, 0, 0.6], [0.5, 0.1, 5.4], 'px'), 'black', null, { lightmap: false });
  for (let k = 0; k < 12; k++) sb.anchor('locker', { pos: [0.5, 0.1, 0.8 + k * 0.4], rot: Math.PI / 2, idx: k });
  // benches
  for (const z of [2.0, 4.0]) {
    sb.add(bevelBox(2.4, 0.04, 0.32, 0.01, 2), 'wood_panel', matrix([2.4, 0.45, z]), { density: 14, collider: 'box' });
    for (const x of [1.4, 3.4]) sb.add(bevelBox(0.05, 0.43, 0.25, 0.006, 1), 'steel', matrix([x, 0.215, z]), { lightmap: false });
  }
  // toilet stalls along the east wall (partitions 1.8 m tall, raised 0.3 m)
  const sx0 = W - 1.6;
  for (let k = 0; k <= 3; k++) {
    const z = 1.2 + k * 0.95;
    sb.add(bevelBox(1.55, 1.5, 0.025, 0.006, 1), 'stall', matrix([sx0 + 0.8, 1.05, z]), { density: 12, collider: 'box' });
    sb.add(bevelBox(0.04, 2.0, 0.04, 0.006, 1), 'steel', matrix([sx0, 1.0, z]), { lightmap: false });
  }
  for (let k = 0; k < 3; k++) {
    const z = 1.2 + k * 0.95 + 0.475;
    sb.anchor('stall', { pos: [sx0 + 0.85, 0, z], door: { x: sx0, z0: z - 0.36, z1: z + 0.36 }, idx: k });
    sb.anchor('toilet', { pos: [W - 0.3, 0, z], rot: -Math.PI / 2 });
  }
  // sinks + mirror on the north wall, east part
  sb.add(bevelBox(2.4, 0.06, 0.55, 0.01, 2), 'counter', matrix([9.4, 0.85, 0.28]), { density: 16, collider: 'box' });
  sb.anchor('mirror', { pos: [9.4, 1.55, 0.01], w: 2.3, h: 0.9 });
  for (const x of [8.7, 10.1]) sb.anchor('sink', { pos: [x, 0.88, 0.28] });
  const res = dropCeiling(sb, {
    x0: 0, z0: 0, x1: W, z1: D, y: H, cellX: 1.2, cellZ: 0.6, seed: 61, missing: 0, flux: 3900, color: [0.92, 1.0, 1.02],
    fixtureAt: (i, j) => ([1, 4, 8].includes(i) && (j === 2 || j === 7) ? (i === 4 && j === 7 ? { state: 'off' } : { state: i === 4 ? 'half' : 'on', flicker: i === 8 && j === 2 }) : null),
    holesAt: (i, j) => i === 2 && j === 7,
  });
  sb.fixtures = res.fixtures; sb.holes = res.holes;
  sb.anchor('door', { id: 'north', axis: 'x', z: 0, a: dN.a, b: dN.b, noLeaf: true });
  sb.anchor('door', { id: 'south', axis: 'x', z: D, a: dS.a, b: dS.b, hinge: 'b', ws: -1, thick: 0.12, open: [0, 0, 1], mat: 'door_frame' });
  sb.extent = [[0, 0, 0], [W, H, D]];
  sb.walk(0.6, 0.3, W - 1.7, D - 0.3, 0);
}

/** Drained indoor pool hall 24 x 24 x 6.5 m; basin 10 x 18 m, 1.2 m → 3.0 m deep. */
export const POOL = { W: 24, D: 24, H: 6.5, bx0: 7, bx1: 17, bz0: 4, bz1: 22, shallow: 1.2, deep: 3.0 };
export function buildPool(sb) {
  const { W, D, H, bx0, bx1, bz0, bz1, shallow, deep } = POOL;
  const dN = { a: 11.5, b: 11.5 + DOOR_W, top: DOOR_H };
  const depthAt = (z) => -(shallow + (deep - shallow) * Math.max(0, Math.min(1, (z - bz0 - 4) / (bz1 - bz0 - 6))));
  // deck around the basin
  const deck = [[0, 0, W, bz0], [0, bz1, W, D], [0, bz0, bx0, bz1], [bx1, bz0, W, bz1]];
  for (const [x0, z0, x1, z1] of deck) { sb.add(hquad(x0, z0, x1, z1, 0, true), 'deck_tile', null, { density: 6 }); sb.collider([x0, -0.3, z0], [x1, 0, z1]); }
  // coping (bullnose) around the rim
  for (const [x0, z0, x1, z1] of [[bx0 - 0.3, bz0 - 0.3, bx1 + 0.3, bz0], [bx0 - 0.3, bz1, bx1 + 0.3, bz1 + 0.3], [bx0 - 0.3, bz0, bx0, bz1], [bx1, bz0, bx1 + 0.3, bz1]]) {
    sb.add(bevelBox(x1 - x0, 0.06, z1 - z0, 0.025, 2), 'counter', matrix([(x0 + x1) / 2, 0.0, (z0 + z1) / 2]), { density: 10 });
  }
  // basin floor: shallow flat, transition slope, deep flat (sampled strips)
  const N = 16;
  for (let k = 0; k < N; k++) {
    const za = bz0 + (bz1 - bz0) * k / N, zb = bz0 + (bz1 - bz0) * (k + 1) / N;
    const ya = depthAt(za), yb = depthAt(zb);
    const g = new THREE.BufferGeometry();
    const p = [bx0, ya, za, bx0, yb, zb, bx1, yb, zb, bx0, ya, za, bx1, yb, zb, bx1, ya, za];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    sb.add(g, 'pool_floor', null, { uv: 'world', density: 5, lmGroup: 'basinFloor', lmAxis: 'py' });
    const c = new THREE.Vector3(bx0 + 5, (ya + yb) / 2, (za + zb) / 2);
    const ang = Math.atan2(ya - yb, zb - za);
    sb.obb([c.x, c.y - 0.15, c.z], [5, 0.15, (zb - za) / 2 / Math.cos(ang) + 0.01], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang).toArray());
  }
  // basin walls (inner faces), height follows the floor
  for (let k = 0; k < N; k++) {
    const za = bz0 + (bz1 - bz0) * k / N, zb = bz0 + (bz1 - bz0) * (k + 1) / N;
    const ya = depthAt(za), yb = depthAt(zb);
    for (const [x, nx] of [[bx0, 1], [bx1, -1]]) {
      const g = new THREE.BufferGeometry();
      const p = nx > 0 ? [x, ya, za, x, 0, za, x, 0, zb, x, ya, za, x, 0, zb, x, yb, zb] : [x, ya, za, x, yb, zb, x, 0, zb, x, ya, za, x, 0, zb, x, 0, za];
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.computeVertexNormals();
      sb.add(g, 'pool_tile', null, { uv: 'world', density: 6, lmGroup: nx > 0 ? 'basinW' : 'basinE', lmAxis: nx > 0 ? 'px' : 'nx' });
    }
  }
  sb.add(boxMinMax([bx0, -shallow, bz0 - 0.01], [bx1, 0, bz0], 'pz'), 'pool_tile', null, { density: 6 });
  sb.add(boxMinMax([bx0, -deep, bz1], [bx1, 0, bz1 + 0.01], 'nz'), 'pool_tile', null, { density: 6 });
  sb.collider([bx0 - 0.5, -deep - 0.3, bz0 - 0.5], [bx0, 0, bz1 + 0.5]);
  sb.collider([bx1, -deep - 0.3, bz0 - 0.5], [bx1 + 0.5, 0, bz1 + 0.5]);
  sb.collider([bx0, -deep - 0.3, bz0 - 0.5], [bx1, 0, bz0]);
  sb.collider([bx0, -deep - 0.3, bz1], [bx1, 0, bz1 + 0.5]);
  // entry steps at the shallow end (west corner)
  for (let s = 0; s < 4; s++) {
    const y = -shallow + (s + 1) * (shallow / 5);
    sb.add(bevelBox(1.6, 0.04, 0.32, 0.01, 1), 'counter', matrix([bx0 + 0.8, y, bz0 + 0.3 + (3 - s) * 0.32]), { density: 10 });
    sb.add(boxMinMax([bx0, -shallow, bz0 + 0.14 + (3 - s) * 0.32], [bx0 + 1.6, y, bz0 + 0.46 + (3 - s) * 0.32], 'pz'), 'pool_tile', null, { density: 8 });
  }
  sb.obb([bx0 + 0.8, -shallow / 2 - 0.1, bz0 + 0.75], [0.8, 0.12, 0.95], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.atan2(shallow, 1.3)).toArray());
  // lane lines (dark tile stripes) on the basin floor
  for (let l = 1; l <= 4; l++) {
    const x = bx0 + l * 2;
    for (let k = 1; k < N - 1; k++) {
      const za = bz0 + (bz1 - bz0) * k / N, zb = bz0 + (bz1 - bz0) * (k + 1) / N;
      const g = new THREE.BufferGeometry();
      const ya = depthAt(za) + 0.004, yb = depthAt(zb) + 0.004;
      g.setAttribute('position', new THREE.Float32BufferAttribute([x - 0.12, ya, za, x - 0.12, yb, zb, x + 0.12, yb, zb, x - 0.12, ya, za, x + 0.12, yb, zb, x + 0.12, ya, za], 3));
      g.computeVertexNormals();
      sb.add(g, 'binder_black', null, { lightmap: false, uv: 'world' });
    }
  }
  // gutter / scum line just under the coping
  sb.add(boxMinMax([bx0 + 0.001, -0.35, bz0], [bx0 + 0.04, -0.25, bz1], 'px py'), 'pool_tile', null, { lightmap: false });
  sb.add(boxMinMax([bx1 - 0.04, -0.35, bz0], [bx1 - 0.001, -0.25, bz1], 'nx py'), 'pool_tile', null, { lightmap: false });
  // hall walls: tile to 2.4 m then painted block; clerestory windows
  const winOps = [3, 9, 15].map((x) => ({ a: x, b: x + 4, top: 5.8, bottom: 4.2 }));
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'pool_tile', openings: [dN], reveal: false, density: 5 });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'pool_tile', openings: winOps, density: 5 });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'pool_tile', openings: winOps, density: 5 });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'pool_tile', density: 5 });
  doorFrame(sb, { axis: 'x', fixed: 0, a: dN.a, b: dN.b, side: 1 });
  for (const o of winOps) { sb.anchor('highWindow', { axis: 'x', a: o.a, b: o.b, y0: o.bottom, y1: o.top, z: D }); sb.anchor('highWindow', { axis: 'z', a: o.a, b: o.b, y0: o.bottom, y1: o.top, x: 0 }); }
  // ceiling: exposed deck with steel joists
  sb.add(hquad(0, 0, W, D, H, false), 'plenum', null, { density: 3 });
  for (let x = 2; x < W; x += 3) sb.add(boxMinMax([x - 0.06, H - 0.6, 0], [x + 0.06, H, D], 'px nx ny'), 'tbar', null, { density: 3 });
  // metal-halide high bays (pale blue-white)
  const bays = [[6, 6, 'on'], [12, 6, 'off'], [18, 6, 'on'], [6, 13, 'off'], [12, 13, 'flicker'], [18, 13, 'off'], [6, 20, 'on'], [12, 20, 'off'], [18, 20, 'off']];
  sb.fixtures = [];
  let id = 0;
  for (const [x, z, st] of bays) {
    const y = H - 1.0;
    sb.add(cylinder(0.25, 0.32, 0.38, 16, true), 'brushed_steel', matrix([x, y + 0.19, z]), { lightmap: false });
    sb.add(cylinder(0.012, 0.012, 0.6, 6), 'steel', matrix([x, y + 0.7, z]), { lightmap: false });
    const f = { pos: [x, y - 0.005, z], half: [0.22, 0.22], state: st === 'off' ? 'off' : 'on', round: true, flicker: st === 'flicker', along: 'x' };
    if (st !== 'off') {
      f.localId = id++;
      sb.light({ localId: f.localId, pos: [x, y - 0.01, z], normal: [0, -1, 0], u: [0.2, 0, 0], v: [0, 0, 0.2], flux: 19000, color: METAL_HALIDE });
    }
    sb.fixtures.push(f);
  }
  // emergency exit sign above the door
  sb.light({ localId: id, pos: [12, 2.38, 0.12], normal: [0, 0, 1], u: [0.14, 0, 0], v: [0, 0.06, 0], flux: 6, color: [3.2, 0.22, 0.12] });
  sb.anchor('exitSign', { pos: [11.95, 2.38, 0.06], rotY: 0, lightId: id });
  sb.anchor('ladder', { pos: [bx1, 0, bz1 - 2.5], rot: -Math.PI / 2, depth: deep });
  sb.anchor('ladder', { pos: [bx0, 0, bz1 - 6.0], rot: Math.PI / 2, depth: deep });
  sb.anchor('tap', { pos: [W - 0.01, 0.95, 12], rotY: -Math.PI / 2 });
  sb.anchor('lifeguard', { pos: [bx1 + 1.4, 0, 12], rot: -Math.PI / 2 });
  for (let l = 0; l < 4; l++) sb.anchor('block', { pos: [bx0 + 1.5 + l * 2.3, 0, bz1 + 0.5], rot: Math.PI });
  sb.anchor('depthMark', { pos: [bx1 + 0.6, 0.002, bz0 + 2], text: '1.2 m' });
  sb.anchor('depthMark', { pos: [bx1 + 0.6, 0.002, bz1 - 2], text: '3.0 m' });
  sb.anchor('depthMark', { pos: [bx0 - 0.6, 0.002, bz1 - 2], text: 'NO DIVING' });
  sb.anchor('bench', { pos: [2.0, 0, 12], rot: Math.PI / 2 });
  sb.anchor('bench', { pos: [2.0, 0, 16], rot: Math.PI / 2 });
  sb.anchor('door', { id: 'north', axis: 'x', z: 0, a: dN.a, b: dN.b, noLeaf: true });
  sb.anchor('basin', { x0: bx0, x1: bx1, z0: bz0, z1: bz1 });
  sb.extent = [[0, -deep, 0], [W, H, D]];
  sb.walk(0.4, 0.4, W - 0.4, bz0 - 0.4, 0); sb.walk(0.4, bz1 + 0.4, W - 0.4, D - 0.4, 0);
  sb.walk(0.4, bz0, bx0 - 0.4, bz1, 0); sb.walk(bx1 + 0.4, bz0, W - 0.4, bz1, 0);
  void FLUOR; void coveBase;
}
