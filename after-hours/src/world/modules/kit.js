// Architectural kit: walls with door openings, rubber cove base, drop ceilings
// with T-bar grid / troffers / diffusers / missing tiles, plenum, columns, door
// frames. Real-world dimensions: doors 0.915 x 2.03 m, ceilings 2.7 m,
// 2x4 ft (0.6 x 1.2 m) lay-in tiles, 24 mm T-bar, 100 mm cove base.

import * as THREE from 'three';
import { box, boxMinMax, bevelBox, extrude, matrix } from '../geom.js';
import { RNG } from '../../core/rng.js';

export const DOOR_W = 0.915, DOOR_H = 2.03;
export const FLUOR = [0.958, 1.03, 0.824];      // ~4100K triphosphor fluorescent, slightly green
export const SODIUM = [1.55, 0.86, 0.28];      // high-pressure sodium ~2100K
export const METAL_HALIDE = [0.72, 0.98, 1.32];  // aged metal halide over white tile: pale blue

/**
 * Inward-facing wall run with openings.
 * axis 'x': wall lies along x at z = fixed, room on side (+1 → +z side visible face normal +z).
 * axis 'z': wall lies along z at x = fixed.
 * openings: [{ a, b, top }] along the run (a<b), top = opening head height.
 */
export function wallRun(sb, { axis, fixed, from, to, side, h, mat, openings = [], y0 = 0, thick = 0.12, reveal = true, density, lmGroup }) {
  const ops = [...openings].sort((p, q) => p.a - q.a);
  const segs = [];
  let cur = from;
  for (const o of ops) {
    if (o.a > cur) segs.push([cur, o.a, y0, y0 + h]);
    if (o.top < h) segs.push([o.a, o.b, y0 + o.top, y0 + h]);
    if (o.bottom && o.bottom > 0) segs.push([o.a, o.b, y0, y0 + o.bottom]);
    cur = o.b;
  }
  if (cur < to) segs.push([cur, to, y0, y0 + h]);
  const face = axis === 'x' ? (side > 0 ? 'pz' : 'nz') : (side > 0 ? 'px' : 'nx');
  const opts = { density, lmGroup, collider: null };
  for (const [a, b, ya, yb] of segs) {
    if (b - a < 1e-3 || yb - ya < 1e-3) continue;
    let g;
    if (axis === 'x') g = boxMinMax([a, ya, fixed - (side > 0 ? thick : 0)], [b, yb, fixed + (side > 0 ? 0 : thick)], face);
    else g = boxMinMax([fixed - (side > 0 ? thick : 0), ya, a], [fixed + (side > 0 ? 0 : thick), yb, b], face);
    sb.add(g, mat, null, { ...opts, uv: 'world' });
  }
  // colliders: floor-touching segments (full height) + glazed openings
  for (const [a, b, ya] of segs) {
    if (ya > y0 + 0.01 || b - a < 1e-3) continue;
    if (axis === 'x') sb.collider([a, y0, fixed - thick], [b, y0 + h, fixed + thick]);
    else sb.collider([fixed - thick, y0, a], [fixed + thick, y0 + h, b]);
  }
  for (const o of ops) if (o.bottom || o.solid) {
    if (axis === 'x') sb.collider([o.a, y0, fixed - thick], [o.b, y0 + h, fixed + thick], o.tag);
    else sb.collider([fixed - thick, y0, o.a], [fixed + thick, y0 + h, o.b], o.tag);
  }
  // reveals (jambs + head) for openings, only when this module owns them
  if (reveal) for (const o of ops) {
    if (o.noReveal) continue;
    const t0 = side > 0 ? fixed - thick : fixed, t1 = side > 0 ? fixed : fixed + thick;
    if (axis === 'x') {
      sb.add(boxMinMax([o.a - 0.001, y0, t0], [o.a, y0 + o.top, t1], 'px'), mat, null, { uv: 'world', density });
      sb.add(boxMinMax([o.b, y0, t0], [o.b + 0.001, y0 + o.top, t1], 'nx'), mat, null, { uv: 'world', density });
      if (o.top < h) sb.add(boxMinMax([o.a, y0 + o.top, t0], [o.b, y0 + o.top + 0.001, t1], 'ny'), mat, null, { uv: 'world', density });
    } else {
      sb.add(boxMinMax([t0, y0, o.a - 0.001], [t1, y0 + o.top, o.a], 'pz'), mat, null, { uv: 'world', density });
      sb.add(boxMinMax([t0, y0, o.b], [t1, y0 + o.top, o.b + 0.001], 'nz'), mat, null, { uv: 'world', density });
      if (o.top < h) sb.add(boxMinMax([t0, y0 + o.top, o.a], [t1, y0 + o.top + 0.001, o.b], 'ny'), mat, null, { uv: 'world', density });
    }
  }
}

/** 100 mm rubber cove base along an inward wall face. */
export function coveBase(sb, { axis, fixed, from, to, side, openings = [], y0 = 0, mat = 'baseboard' }) {
  const ops = [...openings].filter((o) => !o.bottom).sort((p, q) => p.a - q.a);
  let cur = from;
  const runs = [];
  for (const o of ops) { if (o.a > cur) runs.push([cur, o.a - 0.06]); cur = o.b + 0.06; }
  if (cur < to) runs.push([cur, to]);
  // profile: 3 mm thick strip with a small toe
  const prof = [[0, 0], [0.012, 0], [0.012, 0.004], [0.004, 0.01], [0.003, 0.1], [0, 0.101]];
  for (const [a, b] of runs) {
    if (b - a < 0.05) continue;
    const g = extrude(prof, b - a);
    let m;
    if (axis === 'x') m = side > 0 ? matrix([b, y0, fixed], -Math.PI / 2) : matrix([a, y0, fixed], Math.PI / 2);
    else m = side > 0 ? matrix([fixed, y0, a], 0) : matrix([fixed, y0, b], Math.PI);
    sb.add(g, mat, m, { lightmap: false, uv: 'world' });
  }
}

/**
 * Drop ceiling with lay-in tiles, T-bar grid, troffers, diffusers, missing / displaced tiles.
 * Returns fixtures: [{ id, pos, half:[hx,hz], state }]
 */
export function dropCeiling(sb, {
  x0, z0, x1, z1, y = 2.7, cellX = 1.2, cellZ = 0.6, seed = 1,
  fixtureAt = () => null, missing = 0.03, diffuserAt = () => false, tileMat = 'ceil_tile', plenumY = 3.75,
  flux = 4200, color = FLUOR, holesAt = null, lightIdStart = 0, skipCell = () => false,
}) {
  const rng = new RNG(seed);
  const nx = Math.round((x1 - x0) / cellX), nz = Math.round((z1 - z0) / cellZ);
  const fixtures = [];
  let lightId = lightIdStart;
  const holes = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const cx = x0 + (i + 0.5) * cellX, cz = z0 + (j + 0.5) * cellZ;
    if (skipCell(cx, cz)) continue;
    const fx = fixtureAt(i, j, cx, cz);
    if (fx) {
      // troffer: flange frame flush with grid + recessed lens
      const hx = cellX / 2 - 0.012, hz = cellZ / 2 - 0.012;
      const fr = 0.035;
      const g1 = boxMinMax([cx - hx, y + 0.003, cz - hz], [cx + hx, y + 0.01, cz - hz + fr], 'ny');
      const g2 = boxMinMax([cx - hx, y + 0.003, cz + hz - fr], [cx + hx, y + 0.01, cz + hz], 'ny');
      const g3 = boxMinMax([cx - hx, y + 0.003, cz - hz + fr], [cx - hx + fr, y + 0.01, cz + hz - fr], 'ny');
      const g4 = boxMinMax([cx + hx - fr, y + 0.003, cz - hz + fr], [cx + hx, y + 0.01, cz + hz - fr], 'ny');
      for (const g of [g1, g2, g3, g4]) sb.add(g, 'fixture_frame', null, { lmGroup: 'ceiling', lmAxis: 'ny' });
      // inner reveal of the lens recess
      sb.add(boxMinMax([cx - hx + fr, y + 0.01, cz - hz + fr], [cx + hx - fr, y + 0.03, cz + hz - fr], 'px nx pz nz'), 'fixture_frame', null, { lightmap: false });
      const state = fx.state || 'on';
      const f = { pos: [cx, y + 0.028, cz], half: [hx - fr, hz - fr], state, along: cellX >= cellZ ? 'x' : 'z' };
      if (state !== 'off') {
        f.localId = lightId++;
        const fl = flux * (state === 'half' ? 0.62 : 1) * (fx.fluxMul || 1);
        sb.light({
          localId: f.localId, pos: [cx, y + 0.026, cz], normal: [0, -1, 0],
          u: [hx - fr, 0, 0], v: [0, 0, hz - fr], flux: fl, color: fx.color || color,
        });
      }
      fixtures.push(f);
      continue;
    }
    if (diffuserAt(i, j, cx, cz)) {
      // square supply diffuser in the cell (louvred, steel)
      const s = Math.min(cellX, cellZ) / 2 - 0.015;
      sb.add(boxMinMax([cx - s, y + 0.004, cz - s], [cx + s, y + 0.006, cz + s], 'ny'), 'fixture_frame', null, { lmGroup: 'ceiling', lmAxis: 'ny' });
      for (let k = 1; k <= 3; k++) {
        const r = s * (1 - k * 0.24);
        sb.add(boxMinMax([cx - r, y - 0.012 * k + 0.004, cz - r], [cx + r, y - 0.012 * k + 0.006, cz + r], 'ny px nx pz nz'), 'fixture_frame', null, { lightmap: false });
      }
      if (cellX > cellZ) {
        // remaining tile half
        const tx0 = cx - cellX / 2 + 0.012, tx1 = cx + cellX / 2 - 0.012;
        sb.add(boxMinMax([tx0, y + 0.004, cz - cellZ / 2 + 0.012], [cx - s, y + 0.005, cz + cellZ / 2 - 0.012], 'ny'), tileMat, null, { lmGroup: 'ceiling', lmAxis: 'ny' });
        sb.add(boxMinMax([cx + s, y + 0.004, cz - cellZ / 2 + 0.012], [tx1, y + 0.005, cz + cellZ / 2 - 0.012], 'ny'), tileMat, null, { lmGroup: 'ceiling', lmAxis: 'ny' });
      }
      continue;
    }
    const isHole = holesAt ? holesAt(i, j, cx, cz) : rng.chance(missing);
    if (isHole) { holes.push({ cx, cz, hx: cellX / 2, hz: cellZ / 2 }); continue; }
    // lay-in tile (bottom face + thin edges)
    const hx = cellX / 2 - 0.012, hz = cellZ / 2 - 0.012;
    const sag = rng.chance(0.08) ? -0.006 : 0; // slightly sagging damp tile
    sb.add(boxMinMax([cx - hx, y + 0.004 + sag, cz - hz], [cx + hx, y + 0.005 + sag, cz + hz], 'ny'), tileMat, null, { lmGroup: 'ceiling', lmAxis: 'ny', uvOffset: [rng.float(0, 3), 0, rng.float(0, 3)] });
  }
  // T-bar flanges (24 mm) + webs
  for (let i = 0; i <= nx; i++) {
    const x = x0 + i * cellX;
    sb.add(boxMinMax([x - 0.012, y - 0.001, z0], [x + 0.012, y + 0.003, z1], 'ny'), 'tbar', null, { lmGroup: 'ceiling', lmAxis: 'ny' });
    sb.add(boxMinMax([x - 0.003, y + 0.003, z0], [x + 0.003, y + 0.04, z1], 'px nx'), 'tbar', null, { lightmap: false });
  }
  for (let j = 0; j <= nz; j++) {
    const z = z0 + j * cellZ;
    for (let i = 0; i < nx; i++) {
      const xa = x0 + i * cellX + 0.012, xb = x0 + (i + 1) * cellX - 0.012;
      sb.add(boxMinMax([xa, y - 0.0008, z - 0.012], [xb, y + 0.003, z + 0.012], 'ny'), 'tbar', null, { lmGroup: 'ceiling', lmAxis: 'ny' });
    }
  }
  // perimeter wall angle
  sb.add(boxMinMax([x0, y - 0.001, z0], [x1, y + 0.02, z0 + 0.022], 'ny pz'), 'tbar', null, { lightmap: false });
  sb.add(boxMinMax([x0, y - 0.001, z1 - 0.022], [x1, y + 0.02, z1], 'ny nz'), 'tbar', null, { lightmap: false });
  sb.add(boxMinMax([x0, y - 0.001, z0], [x0 + 0.022, y + 0.02, z1], 'ny px'), 'tbar', null, { lightmap: false });
  sb.add(boxMinMax([x1 - 0.022, y - 0.001, z0], [x1, y + 0.02, z1], 'ny nx'), 'tbar', null, { lightmap: false });
  // tile tops (seen through holes) - one big dark plane just above the tiles
  sb.add(boxMinMax([x0, y + 0.02, z0], [x1, y + 0.021, z1], 'py'), 'ceil_tile', null, { lmGroup: 'ceiling_top', lmAxis: 'py' });
  if (holes.length) plenum(sb, { x0, z0, x1, z1, y, plenumY, rng, holes });
  return { fixtures, holes, nextLightId: lightId };
}

/** Plenum above the drop ceiling: concrete deck, perimeter, ducts, pipes, cables. Only near holes. */
export function plenum(sb, { x0, z0, x1, z1, y, plenumY, rng, holes }) {
  sb.add(boxMinMax([x0, plenumY, z0], [x1, plenumY + 0.01, z1], 'ny'), 'plenum', null, { density: 4 });
  // perimeter walls of the plenum
  const h = plenumY - y;
  sb.add(boxMinMax([x0, y, z0 - 0.01], [x1, plenumY, z0], 'pz'), 'plenum', null, { density: 4 });
  sb.add(boxMinMax([x0, y, z1], [x1, plenumY, z1 + 0.01], 'nz'), 'plenum', null, { density: 4 });
  sb.add(boxMinMax([x0 - 0.01, y, z0], [x0, plenumY, z1], 'px'), 'plenum', null, { density: 4 });
  sb.add(boxMinMax([x1, y, z0], [x1 + 0.01, plenumY, z1], 'nx'), 'plenum', null, { density: 4 });
  void h;
  // main supply duct running along x
  const dz = z0 + (z1 - z0) * 0.42;
  sb.add(boxMinMax([x0 + 0.5, plenumY - 0.5, dz - 0.35], [x1 - 0.5, plenumY - 0.1, dz + 0.35], 'ny pz nz px nx'), 'duct', null, { density: 5 });
  // branch ducts / flex runs near holes
  for (const ho of holes) {
    if (rng.chance(0.6)) {
      const r = 0.09;
      sb.add(boxMinMax([ho.cx - 1.4, plenumY - 0.75, ho.cz - r], [ho.cx + 1.4, plenumY - 0.55, ho.cz + r], 'ny pz nz'), 'duct', null, { density: 6 });
    }
    // sprinkler pipe
    sb.add(boxMinMax([x0 + 0.3, plenumY - 0.3, ho.cz + 0.25], [x1 - 0.3, plenumY - 0.25, ho.cz + 0.3], 'ny pz nz'), 'rail_paint', null, { density: 6 });
  }
  // conduits along the deck
  for (let k = 0; k < 3; k++) {
    const z = z0 + (z1 - z0) * (0.2 + 0.3 * k);
    sb.add(boxMinMax([x0 + 0.2, plenumY - 0.06, z], [x1 - 0.2, plenumY - 0.03, z + 0.03], 'ny pz nz'), 'steel', null, { lightmap: false });
  }
}

/** Painted structural column with steel corner guards. */
export function column(sb, { x, z, w = 0.6, d = 0.6, h = 2.7, mat = 'column' }) {
  sb.add(bevelBox(w, h, d, 0.004, 1), mat, matrix([x, h / 2, z]), { collider: 'box', uv: 'world' });
  // corner guards (1.2 m)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const g = boxMinMax([0, 0, 0], [0.05, 1.2, 0.002], 'pz');
    const g2 = boxMinMax([0, 0, 0], [0.002, 1.2, 0.05], 'px');
    const px = x + sx * w / 2, pz = z + sz * d / 2;
    sb.add(g, 'brushed_steel', matrix([px - (sx > 0 ? 0.05 : 0) - (sx > 0 ? -0.002 : 0) * 0, 0.1, pz + (sz > 0 ? 0 : -0.002)]), { lightmap: false });
    sb.add(g2, 'brushed_steel', matrix([px + (sx > 0 ? 0 : -0.002), 0.1, pz - (sz > 0 ? 0.05 : 0)]), { lightmap: false });
  }
  sb.block(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
}

/**
 * Hollow-metal door frame (static) around an opening in a wall along `axis`.
 * Includes casings on the side(s) requested and the jamb/stop.
 */
export function doorFrame(sb, { axis, fixed, a, b, top = DOOR_H, side, thick = 0.12, both = false, mat = 'door_frame' }) {
  const face = 0.05, depth = 0.012;
  const sides = both ? [1, -1] : [side];
  for (const s of sides) {
    const wf = s > 0 ? fixed : fixed - thick; // face plane on that side
    const off = s > 0 ? 0 : -depth;
    const pieces = [
      [[a - face, 0, wf + off], [a, top + face, wf + off + depth]],
      [[b, 0, wf + off], [b + face, top + face, wf + off + depth]],
      [[a - face, top, wf + off], [b + face, top + face, wf + off + depth]],
    ];
    if (s < 0) { for (const p of pieces) { p[0][2] = fixed - thick - depth; p[1][2] = fixed - thick; } }
    else { for (const p of pieces) { p[0][2] = fixed; p[1][2] = fixed + depth; } }
    for (const [mn, mx] of pieces) {
      let g;
      if (axis === 'x') g = boxMinMax(mn, mx, 'px nx py ny pz nz');
      else g = boxMinMax([mn[2], mn[1], mn[0]], [mx[2], mx[1], mx[0]], 'px nx py ny pz nz');
      sb.add(g, mat, null, { lightmap: false });
    }
  }
  // jamb faces inside the opening + stop
  const t0 = side > 0 ? fixed - thick : fixed, t1 = side > 0 ? fixed : fixed + thick;
  const jamb = (mn, mx, f) => sb.add(axis === 'x' ? boxMinMax(mn, mx, f) : boxMinMax([mn[2], mn[1], mn[0]], [mx[2], mx[1], mx[0]], f.replace(/x/g, 'q').replace(/z/g, 'x').replace(/q/g, 'z')), mat, null, { lightmap: false });
  jamb([a, 0, t0], [a + 0.004, top, t1], 'px');
  jamb([b - 0.004, 0, t0], [b, top, t1], 'nx');
  jamb([a, top - 0.004, t0], [b, top, t1], 'ny');
  // door stop (16 mm) in the middle of the jamb
  const sm = (t0 + t1) / 2;
  jamb([a, 0, sm - 0.008], [a + 0.016, top, sm + 0.008], 'px pz nz');
  jamb([b - 0.016, 0, sm - 0.008], [b, top, sm + 0.008], 'nx pz nz');
  jamb([a, top - 0.016, sm - 0.008], [b, top, sm + 0.008], 'ny pz nz');
}

export { THREE };
