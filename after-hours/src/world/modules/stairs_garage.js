// STAIRWELL (looping switchback shaft) and PARKING GARAGE.

import * as THREE from 'three';
import { hquad, boxMinMax, bevelBox, matrix, cylinder, tube } from '../geom.js';
import { wallRun, doorFrame, DOOR_W, DOOR_H, FLUOR, SODIUM } from './kit.js';

/**
 * Stairwell shaft: interior x 0..2.8, z 0..6.0. Floor landings at z 0..1.5, mid landings at z 4.5..6.
 * Floor-to-floor 3.6 m, 20 risers of 0.18 m, treads 0.3 m. Levels -2..+2 are modelled; gameplay keeps
 * the player between the mid landings around level 0 and shifts them by one storey when they pass one.
 */
export const STAIR = { W: 2.8, D: 6.0, FTF: 3.6, levels: [-2, -1, 0, 1, 2] };
export function buildStairwell(sb) {
  const { W, D, FTF } = STAIR;
  const door = { a: 0.95, b: 0.95 + DOOR_W, top: DOOR_H };
  const rise = 0.18, run = 0.3;
  sb.fixtures = [];
  let lid = 0;
  for (const L of STAIR.levels) {
    const y = L * FTF;
    const dens = Math.abs(L) <= 1 ? 10 : 5;
    // floor landing + mid landing slabs (top + underside + edge)
    sb.add(hquad(0, 0, W, 1.5, y, true), 'stair_paint', null, { density: dens });
    sb.add(hquad(0, 0, W, 1.5, y - 0.2, false), 'cmu', null, { density: dens * 0.6 });
    sb.add(boxMinMax([0, y - 0.2, 1.5], [W, y, 1.501], 'pz'), 'cmu', null, { density: dens });
    sb.add(hquad(0, 4.5, W, D, y + FTF / 2, true), 'stair_paint', null, { density: dens });
    sb.add(hquad(0, 4.5, W, D, y + FTF / 2 - 0.2, false), 'cmu', null, { density: dens * 0.6 });
    sb.add(boxMinMax([0, y + FTF / 2 - 0.2, 4.499], [W, y + FTF / 2, 4.5], 'nz'), 'cmu', null, { density: dens });
    sb.collider([0, y - 0.25, 0], [W, y, 1.5]);
    sb.collider([0, y + FTF / 2 - 0.25, 4.5], [W, y + FTF / 2, D]);
    // flight A (x 0..1.2) going up from z=1.5 to 4.5 ; flight B (x 1.6..2.8) from z=4.5 back to 1.5
    for (const [x0, x1, zStart, dir, yStart] of [[0, 1.2, 1.5, 1, y], [1.6, 2.8, 4.5, -1, y + FTF / 2]]) {
      for (let s = 0; s < 10; s++) {
        const ty = yStart + (s + 1) * rise;
        const za = zStart + dir * s * run, zb = zStart + dir * (s + 1) * run;
        const zmin = Math.min(za, zb), zmax = Math.max(za, zb);
        sb.add(boxMinMax([x0, ty - 0.03, zmin], [x1, ty, zmax], 'py'), 'stair_paint', null, { density: dens });
        // riser
        const rz = dir > 0 ? za : za;
        sb.add(boxMinMax([x0, ty - rise, Math.min(rz, rz + 0.001)], [x1, ty, Math.max(rz, rz + 0.001)], dir > 0 ? 'nz' : 'pz'), 'stair_paint', null, { density: dens });
        // steel nosing strip
        sb.add(bevelBox(x1 - x0, 0.012, 0.04, 0.003, 1), 'brushed_steel', matrix([(x0 + x1) / 2, ty - 0.004, dir > 0 ? za + 0.02 : za - 0.02]), { lightmap: false });
      }
      // sloped soffit under the flight
      const g = new THREE.BufferGeometry();
      const z0 = zStart, z1 = zStart + dir * 3.0, y0 = yStart - 0.15, y1 = yStart + FTF / 2 - 0.15;
      const pts = dir > 0 ? [x0, y0, z0, x1, y0, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z1] : [x0, y0, z0, x0, y1, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x1, y0, z0];
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.computeVertexNormals();
      sb.add(g, 'cmu', null, { uv: 'world', density: dens * 0.6 });
      // walking ramp collider
      const ang = Math.atan2(FTF / 2, 3.0);
      const c = [(x0 + x1) / 2, yStart + FTF / 4 - 0.08, zStart + dir * 1.5];
      sb.obb(c, [0.6, 0.08, 1.5 / Math.cos(ang) + 0.05], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -dir * ang).toArray());
      // stringer / edge along the well
      const ex = x0 === 0 ? 1.2 : 1.6;
      const gs = new THREE.BufferGeometry();
      const sx = ex + (x0 === 0 ? 0.0 : -0.0);
      const ps = [sx, y0 - 0.1, z0, sx, y0 + 0.25, z0, sx, y1 + 0.25, z1, sx, y0 - 0.1, z0, sx, y1 + 0.25, z1, sx, y1 - 0.1, z1];
      gs.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3)); gs.computeVertexNormals();
      sb.add(gs, 'rail_paint', null, { lightmap: false, uv: 'world' });
      const gs2 = gs.clone(); gs2.scale(1, 1, 1); const pp = gs2.attributes.position;
      for (let i = 0; i < pp.count; i += 3) { const ax = pp.getX(i + 1), ay = pp.getY(i + 1), az = pp.getZ(i + 1); pp.setXYZ(i + 1, pp.getX(i + 2), pp.getY(i + 2), pp.getZ(i + 2)); pp.setXYZ(i + 2, ax, ay, az); }
      gs2.computeVertexNormals();
      sb.add(gs2, 'rail_paint', null, { lightmap: false, uv: 'world' });
      // handrail along the well side + balusters
      const hx = x0 === 0 ? 1.25 : 1.55;
      sb.add(tube([[hx, yStart + 0.95, zStart], [hx, yStart + FTF / 2 + 0.95, zStart + dir * 3.0]], 0.022, 8), 'rail_paint', null, { lightmap: false });
      for (let b = 0; b <= 6; b++) {
        const t = b / 6;
        const bz = zStart + dir * 3.0 * t, by = yStart + FTF / 2 * t;
        sb.add(cylinder(0.009, 0.009, 0.95, 6), 'rail_paint', matrix([hx, by + 0.48, bz]), { lightmap: false });
      }
      // wall handrail on brackets
      const wx = x0 === 0 ? 0.07 : W - 0.07;
      sb.add(tube([[wx, yStart + 0.86, zStart], [wx, yStart + FTF / 2 + 0.86, zStart + dir * 3.0]], 0.02, 8), 'rail_paint', null, { lightmap: false });
    }
    // guard rail around the well at the landings
    sb.add(tube([[1.25, y + 0.95, 1.5], [1.4, y + 1.0, 1.42], [1.55, y + 0.95, 1.5]], 0.022, 8), 'rail_paint', null, { lightmap: false });
    sb.add(tube([[1.25, y + FTF / 2 + 0.95, 4.5], [1.4, y + FTF / 2 + 1.0, 4.58], [1.55, y + FTF / 2 + 0.95, 4.5]], 0.022, 8), 'rail_paint', null, { lightmap: false });
    // walls (inner faces) around this storey
    const wy0 = y - 0.2, wh = FTF;
    wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: wh, y0: wy0, mat: 'cmu', openings: [{ ...door, top: door.top + 0.2 }], density: dens, thick: 0.2 });
    wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: wh, y0: wy0, mat: 'cmu', density: dens });
    wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: wh, y0: wy0, mat: 'cmu', density: dens });
    wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: wh, y0: wy0, mat: 'cmu', density: dens });
    // door frame at the landing (identical on every level)
    const df = { add: (g, m, mm, o) => { g.translate(0, y, 0); return sb.add(g, m, mm, o); } };
    doorFrame(df, { axis: 'x', fixed: 0, a: door.a, b: door.b, side: 1, thick: 0.2 });
    // wall-mounted vapour-tight fluorescent at each landing (+ mid landing)
    for (const [fx, fy, fz, nz] of [[1.4, y + 2.45, 0.09, 1], [1.4, y + FTF / 2 + 2.45, D - 0.09, -1]]) {
      sb.add(bevelBox(1.25, 0.12, 0.16, 0.03, 2), 'plastic_white', matrix([fx, fy, fz]), { lightmap: false });
      const st = Math.abs(L) <= 1 ? 'on' : (L === 2 ? 'off' : 'on');
      const f = { pos: [fx, fy - 0.061, fz], half: [0.58, 0.07], state: st, along: 'x', surface: true, level: L };
      if (st !== 'off') {
        f.localId = lid++;
        sb.light({ localId: f.localId, pos: [fx, fy - 0.062, fz], normal: [0, -1, 0], u: [0.56, 0, 0], v: [0, 0, 0.065], flux: 2400, color: FLUOR });
        f.flicker = L === 0 && nz < 0;
      }
      sb.fixtures.push(f);
    }
    sb.anchor('floorSign', { level: L, pos: [door.b + 0.35, y + 1.6, 0.005], rotY: 0 });
    sb.anchor('stairDoor', { level: L, axis: 'x', z: 0, a: door.a, b: door.b, y });
  }
  // shaft top / bottom caps
  sb.add(hquad(0, 0, W, D, 2 * FTF + FTF - 0.2, false), 'cmu', null, { density: 3 });
  sb.add(hquad(0, 0, W, D, -2 * FTF - 0.2, true), 'concrete_floor', null, { density: 3 });
  sb.extent = [[0, -FTF * 2, 0], [W, FTF * 2.5, D]];
  sb.walk(0.2, 0.2, W - 0.2, 1.4, 0);
}

/** Parking garage level B2: 48 x 40 m, 2.5 m slab, beams every 8 m, sodium lighting. */
export const GARAGE = { W: 48, D: 40, H: 2.5 };
export function buildGarage(sb) {
  const { W, D, H } = GARAGE;
  const dWest = { a: 19.0, b: 19.0 + DOOR_W, top: DOOR_H };
  sb.add(hquad(0, 0, W, D, 0, true), 'concrete_floor', null, { density: 4 });
  sb.collider([-0.5, -0.3, -0.5], [W + 0.5, 0, D + 0.5]);
  sb.add(hquad(0, 0, W, D, H, false), 'garage_paint', null, { density: 3 });
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'concrete_wall', density: 4, openings: [{ a: 34, b: 40, top: H, solid: false, noReveal: true }] });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'concrete_wall', density: 4 });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'concrete_wall', openings: [dWest], density: 4 });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'concrete_wall', density: 4 });
  doorFrame(sb, { axis: 'z', fixed: 0, a: dWest.a, b: dWest.b, side: 1 });
  // the down ramp continuing into darkness beyond the north opening
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute([34, 0, 0, 40, 0, 0, 40, -2.2, -14, 34, 0, 0, 40, -2.2, -14, 34, -2.2, -14], 3));
  rg.computeVertexNormals();
  sb.add(rg, 'concrete_floor', null, { uv: 'world', density: 2 });
  sb.add(boxMinMax([33.8, -2.2, -14], [34, H, 0], 'nx'), 'concrete_wall', null, { density: 2 });
  sb.add(boxMinMax([40, -2.2, -14], [40.2, H, 0], 'px'), 'concrete_wall', null, { density: 2 });
  sb.add(hquad(34, -14, 40, 0, H, false), 'garage_paint', null, { density: 2 });
  sb.obb([37, -1.15, -7], [3, 0.1, 7.1], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.atan2(2.2, 14)).toArray());
  sb.collider([33.6, -3, -14.5], [34, H, 0]); sb.collider([40, -3, -14.5], [40.4, H, 0]);
  sb.collider([34, -3, -14.5], [40, H, -14]);
  // beams + pillars
  for (let x = 8; x < W; x += 8) {
    sb.add(boxMinMax([x - 0.25, H - 0.45, 0], [x + 0.25, H, D], 'px nx ny'), 'garage_paint', null, { density: 4 });
    for (let z = 8; z < D; z += 8) {
      sb.add(bevelBox(0.6, H, 0.6, 0.01, 1), 'concrete_wall', matrix([x, H / 2, z]), { density: 6, collider: 'box' });
      // hazard band on the pillar base
      sb.add(bevelBox(0.61, 0.9, 0.61, 0.01, 1), 'yellow_paint', matrix([x, 0.45, z]), { density: 8 });
      sb.anchor('pillar', { pos: [x, 0, z] });
      sb.block(x - 0.35, z - 0.35, x + 0.35, z + 0.35);
    }
  }
  // parking stall lines (two rows per aisle)
  for (const zr of [[0.3, 5.3], [34.7, 39.7], [14.7, 19.7], [20.3, 25.3]]) {
    for (let x = 1.0; x < W - 1; x += 2.6) sb.add(boxMinMax([x - 0.05, 0.002, zr[0]], [x + 0.05, 0.003, zr[1]], 'py'), 'plastic_white', null, { lightmap: false });
  }
  for (const z of [10, 30]) for (let x = 2; x < W - 2; x += 3) sb.add(boxMinMax([x, 0.002, z - 0.06], [x + 1.6, 0.003, z + 0.06], 'py'), 'yellow_paint', null, { lightmap: false });
  // sodium fixtures between beams (enclosed HPS pendants)
  sb.fixtures = [];
  let id = 0;
  const dead = new Set(['12,12', '28,28', '44,20', '4,36', '36,4']);
  for (let x = 4; x < W; x += 8) for (let z = 4; z < D; z += 8) {
    const y = H - 0.08;
    sb.add(bevelBox(0.38, 0.1, 0.38, 0.02, 2), 'plastic_grey', matrix([x, y + 0.03, z]), { lightmap: false });
    const k = `${x},${z}`;
    const st = dead.has(k) ? 'off' : 'on';
    const f = { pos: [x, y - 0.025, z], half: [0.15, 0.15], state: st, along: 'x', sodium: true, flicker: k === '20,20' };
    if (st === 'on') { f.localId = id++; sb.light({ localId: f.localId, pos: [x, y - 0.03, z], normal: [0, -1, 0], u: [0.15, 0, 0], v: [0, 0, 0.15], flux: 9000, color: SODIUM }); }
    sb.fixtures.push(f);
  }
  sb.light({ localId: id, pos: [0.12, 2.3, 19.0 + DOOR_W / 2], normal: [1, 0, 0], u: [0, 0, 0.14], v: [0, 0.06, 0], flux: 6, color: [3.2, 0.22, 0.12] });
  sb.anchor('exitSign', { pos: [0.06, 2.3, 19.0 + DOOR_W / 2], rotY: Math.PI / 2, lightId: id });
  sb.anchor('car', { pos: [27.3, 0, 22.8], rot: Math.PI, headlights: true });
  sb.anchor('carParked', { pos: [9.1, 0, 37.2], rot: 0 });
  sb.anchor('carParked', { pos: [40.8, 0, 2.8], rot: Math.PI });
  sb.anchor('door', { id: 'west', axis: 'z', x: 0, a: dWest.a, b: dWest.b, noLeaf: true });
  sb.anchor('cone', [36.5, 0, 1.4]); sb.anchor('cone', [37.8, 0, 0.9]); sb.anchor('cone', [39.0, 0, 1.5]);
  sb.extent = [[0, -2.2, -14], [W, H, D]];
  sb.walk(0.5, 0.5, W - 0.5, D - 0.5, 0);
}
