// OFFICE FLOOR — 24 x 15.6 m open-plan office: six 2x2 cubicle clusters (1.8 m
// workstations, 1.37 m fabric panels), manager's office behind frosted glass,
// north window band with closed blinds, drop ceiling with 2x4 troffers running on
// the night circuit (roughly a third lit, a few dying).

import { hquad, boxMinMax, bevelBox, matrix } from '../geom.js';
import { wallRun, coveBase, dropCeiling, column, doorFrame, DOOR_W, DOOR_H, FLUOR } from './kit.js';
import { RNG } from '../../core/rng.js';

export const OFFICE = { W: 24, D: 15.6, H: 2.7 };

const PANEL_H = 1.37, PANEL_T = 0.065, DESK_H = 0.73;

function panel(sb, x0, z0, x1, z1, h = PANEL_H) {
  // fabric core + aluminium top cap + base raceway; works for runs along x or z
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const t = PANEL_T;
  const mn = alongX ? [Math.min(x0, x1), 0.08, z0 - t / 2] : [x0 - t / 2, 0.08, Math.min(z0, z1)];
  const mx = alongX ? [Math.max(x0, x1), h - 0.03, z0 + t / 2] : [x0 + t / 2, h - 0.03, Math.max(z0, z1)];
  sb.add(boxMinMax(mn, mx, alongX ? 'pz nz' : 'px nx'), 'fabric_panel', null, { uv: 'world', density: 14, collider: 'box' });
  // top cap: rounded trim
  const len = alongX ? mx[0] - mn[0] : mx[2] - mn[2];
  const cap = bevelBox(alongX ? len : t + 0.008, 0.03, alongX ? t + 0.008 : len, 0.01, 1);
  sb.add(cap, 'panel_trim', matrix([(mn[0] + mx[0]) / 2, h - 0.015, (mn[2] + mx[2]) / 2]), { density: 14 });
  // base raceway (dark)
  const base = bevelBox(alongX ? len : t + 0.004, 0.08, alongX ? t + 0.004 : len, 0.004, 1);
  sb.add(base, 'panel_trim', matrix([(mn[0] + mx[0]) / 2, 0.04, (mn[2] + mx[2]) / 2]), { lightmap: false });
  sb.block(mn[0] - 0.02, mn[2] - 0.02, mx[0] + 0.02, mx[2] + 0.02);
  // vertical joint trims between panel modules (~1.2 m panels)
  const n = Math.max(1, Math.round(len / 1.2));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const px = alongX ? mn[0] + (mx[0] - mn[0]) * t : (mn[0] + mx[0]) / 2;
    const pz = alongX ? (mn[2] + mx[2]) / 2 : mn[2] + (mx[2] - mn[2]) * t;
    sb.add(bevelBox(alongX ? 0.022 : t * 0 + PANEL_T + 0.006, h - 0.1, alongX ? PANEL_T + 0.006 : 0.022, 0.004, 1), 'panel_trim', matrix([px, (h - 0.1) / 2 + 0.06, pz]), { lightmap: false });
  }
}

function panelEnd(sb, x, z, h = PANEL_H) {
  // vertical end trim post
  sb.add(bevelBox(PANEL_T + 0.012, h, PANEL_T + 0.012, 0.012, 1), 'panel_trim', matrix([x, h / 2, z]), { density: 14 });
}

function desk(sb, x0, z0, x1, z1) {
  const w = x1 - x0, d = z1 - z0;
  sb.add(bevelBox(w, 0.028, d, 0.005, 1), 'desk_top', matrix([(x0 + x1) / 2, DESK_H - 0.014, (z0 + z1) / 2]), { density: 18, collider: 'box' });
}

function pedestal(sb, x, z, rotY) {
  const w = 0.4, h = 0.68, d = 0.56;
  sb.add(bevelBox(w, h, d, 0.006, 1), 'desk_metal', matrix([x, h / 2 + 0.01, z], rotY), { density: 16, collider: 'box' });
  // drawer reveals and pulls (probe-lit detail)
  const fz = d / 2 + 0.001;
  for (const [y, hh] of [[0.58, 0.12], [0.43, 0.12], [0.18, 0.3]]) {
    sb.add(boxMinMax([-w / 2 + 0.012, y - hh / 2 + 0.004, fz], [w / 2 - 0.012, y - hh / 2 + 0.008, fz + 0.002], 'pz'), 'black', matrix([x, 0.01, z], rotY), { lightmap: false });
    sb.add(bevelBox(0.11, 0.012, 0.018, 0.004, 1), 'brushed_steel', matrix([x, 0.01, z], rotY).multiply(matrix([0, y + hh / 2 - 0.03, fz + 0.012])), { lightmap: false });
  }
}

/** Builds a 2x2 cubicle cluster at (cx, cz) (NW corner), 3.6 x 3.6 m. */
function cluster(sb, cx, cz, idx, rng) {
  const S = 3.6, h = S / 2;
  const x0 = cx, x1 = cx + S, z0 = cz, z1 = cz + S, xm = cx + h, zm = cz + h;
  const open = 0.95; // entry width
  // outer side panels (west/east), full depth
  panel(sb, x0, z0, x0, z1); panel(sb, x1, z0, x1, z1);
  // spines
  panel(sb, x0, zm, x1, zm); panel(sb, xm, z0 + 0.0, xm, z1);
  // entry sides: north pair opens to z0, south pair opens to z1 (each has a short panel by the spine)
  panel(sb, xm - (h - open), z0, xm, z0); panel(sb, xm, z0, xm + (h - open), z0);
  panel(sb, xm - (h - open), z1, xm, z1); panel(sb, xm, z1, xm + (h - open), z1);
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [xm, z0], [xm, z1], [x0, zm], [x1, zm], [xm, zm], [xm - (h - open), z0], [xm + (h - open), z0], [xm - (h - open), z1], [xm + (h - open), z1]]) panelEnd(sb, px, pz);
  // four workstations
  const quads = [
    { x: x0, z: z0, sx: 1, sz: 1, entry: 'n' }, { x: x1, z: z0, sx: -1, sz: 1, entry: 'n' },
    { x: x0, z: z1, sx: 1, sz: -1, entry: 's' }, { x: x1, z: z1, sx: -1, sz: -1, entry: 's' },
  ];
  quads.forEach((q, k) => {
    const t = PANEL_T / 2 + 0.005;
    // L desk: along the spine (back) + along the outer side panel
    const bx0 = q.x + q.sx * t, bx1 = q.x + q.sx * (h - t);
    const backZ = zm - q.sz * t;               // spine side
    const bz0 = backZ - q.sz * 0.68, bz1 = backZ;
    desk(sb, Math.min(bx0, bx1), Math.min(bz0, bz1), Math.max(bx0, bx1), Math.max(bz0, bz1));
    const sx0 = q.x + q.sx * t, sx1 = q.x + q.sx * (t + 0.6);
    const sz0 = q.z + q.sz * (t + 0.55), sz1 = bz0;
    desk(sb, Math.min(sx0, sx1), Math.min(sz0, sz1), Math.max(sx0, sx1), Math.max(sz0, sz1));
    // pedestal under the return
    pedestal(sb, q.x + q.sx * (t + 0.24), (sz0 + sz1) / 2 + q.sz * 0.05, q.sx > 0 ? Math.PI / 2 : -Math.PI / 2);
    // gameplay anchors: chair spot, monitor spot, under-desk hide spot
    const chairX = q.x + q.sx * (h * 0.58), chairZ = backZ - q.sz * 1.05;
    const id = `ws${idx}_${k}`;
    sb.anchor('workstation', {
      id, chair: [chairX, 0, chairZ], chairRot: q.sz > 0 ? Math.PI : 0,
      monitor: [q.x + q.sx * (h * 0.52), DESK_H, backZ - q.sz * 0.32], monitorRot: q.sz > 0 ? Math.PI : 0,
      corner: [q.x + q.sx * 0.42, DESK_H, backZ - q.sz * 0.36],
      side: [q.x + q.sx * 0.36, DESK_H, (sz0 + sz1) / 2],
      deskCenter: [(bx0 + bx1) / 2, DESK_H, (bz0 + bz1) / 2],
      hide: [q.x + q.sx * (h * 0.55), 0, backZ - q.sz * 0.32], hideRot: q.sz > 0 ? 0 : Math.PI,
      panelInner: [q.x + q.sx * 0.04, 1.1, (z0 + z1) / 2 + (q.sz > 0 ? -0.5 : 0.5)],
      panelBack: [q.x + q.sx * (h * 0.5), 1.05, zm - q.sz * 0.04], panelBackRot: q.sz > 0 ? Math.PI : 0,
      entry: [q.x + q.sx * (h - open / 2), 0, q.entry === 'n' ? z0 - 0.4 : z1 + 0.4],
    });
  });
  void rng;
}

export function buildOffice(sb) {
  const { W, D, H } = OFFICE;
  const rng = new RNG('office-static');
  // ---- floor (carpet tiles) + deck collider
  sb.add(hquad(0, 0, W, D, 0, true), 'carpet', null, { density: 9 });
  sb.collider([-1, -0.3, -1], [W + 1, 0, D + 1]);
  sb.walk(0.3, 0.3, W - 0.3, D - 0.3, 0);

  // ---- perimeter walls
  const winOps = [3.0, 8.4, 13.8, 19.2].map((x) => ({ a: x, b: x + 1.8, top: 2.25, bottom: 0.9 }));
  const eastDoor = { a: 4.1 - DOOR_W / 2, b: 4.1 + DOOR_W / 2, top: DOOR_H };
  const westDoor = { a: 12.6, b: 12.6 + DOOR_W, top: DOOR_H };
  wallRun(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1, h: H, mat: 'wall_office', openings: winOps, thick: 0.2 });
  wallRun(sb, { axis: 'x', fixed: D, from: 0, to: W, side: -1, h: H, mat: 'wall_office' });
  wallRun(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, h: H, mat: 'wall_office', openings: [westDoor] });
  wallRun(sb, { axis: 'z', fixed: W, from: 0, to: D, side: -1, h: H, mat: 'wall_office', openings: [eastDoor] });
  coveBase(sb, { axis: 'x', fixed: 0, from: 0, to: W, side: 1 });
  coveBase(sb, { axis: 'x', fixed: D, from: 0, to: 18, side: -1 });
  coveBase(sb, { axis: 'z', fixed: 0, from: 0, to: D, side: 1, openings: [westDoor] });
  coveBase(sb, { axis: 'z', fixed: W, from: 0, to: 10.8, side: -1, openings: [eastDoor] });
  doorFrame(sb, { axis: 'z', fixed: W, a: eastDoor.a, b: eastDoor.b, side: -1 });
  doorFrame(sb, { axis: 'z', fixed: 0, a: westDoor.a, b: westDoor.b, side: 1 });
  sb.anchor('door', { id: 'office_east', axis: 'z', x: W, a: eastDoor.a, b: eastDoor.b, hinge: 'a', ws: -1, thick: 0.12, open: [-1, 0, 0], mat: 'door_wood' });
  sb.anchor('door', { id: 'office_west', axis: 'z', x: 0, a: westDoor.a, b: westDoor.b, hinge: 'b', ws: 1, thick: 0.12, open: [-1, 0, 0], mat: 'door_wood' });

  // windows: deep sill, aluminium frames, glass + closed blinds are added as detail props at runtime
  for (const o of winOps) {
    sb.add(bevelBox(o.b - o.a + 0.1, 0.025, 0.3, 0.006, 1), 'sill', matrix([(o.a + o.b) / 2, o.bottom - 0.012, 0.05]), { density: 16 });
    sb.anchor('window', { a: o.a, b: o.b, y0: o.bottom, y1: o.top, z: -0.1, facing: 1 });
  }

  // ---- manager's office (SE corner) partitions
  const mx = 18, mz = 10.8;
  const mgrDoor = { a: 12.9, b: 12.9 + DOOR_W, top: DOOR_H };
  const frosted = { a: 18.6, b: 23.4, top: 2.15, bottom: 0.95 };
  // north partition (two faces)
  wallRun(sb, { axis: 'x', fixed: mz, from: mx, to: W, side: -1, h: H, mat: 'wall_office', openings: [frosted], thick: 0.1 });
  wallRun(sb, { axis: 'x', fixed: mz + 0.1, from: mx + 0.1, to: W, side: 1, h: H, mat: 'wall_office', openings: [{ ...frosted, noReveal: true }], thick: 0.1, reveal: false });
  // west partition
  wallRun(sb, { axis: 'z', fixed: mx, from: mz, to: D, side: -1, h: H, mat: 'wall_office', openings: [mgrDoor], thick: 0.1 });
  wallRun(sb, { axis: 'z', fixed: mx + 0.1, from: mz + 0.1, to: D, side: 1, h: H, mat: 'wall_office', openings: [{ ...mgrDoor, noReveal: true }], thick: 0.1, reveal: false });
  coveBase(sb, { axis: 'x', fixed: mz, from: mx, to: W, side: -1 });
  coveBase(sb, { axis: 'z', fixed: mx, from: mz, to: D, side: -1, openings: [mgrDoor] });
  coveBase(sb, { axis: 'x', fixed: mz + 0.1, from: mx + 0.1, to: W, side: 1 });
  coveBase(sb, { axis: 'z', fixed: mx + 0.1, from: mz + 0.1, to: D, side: 1, openings: [mgrDoor] });
  coveBase(sb, { axis: 'x', fixed: D, from: mx + 0.1, to: W, side: -1 });
  coveBase(sb, { axis: 'z', fixed: W, from: mz + 0.1, to: D, side: -1 });
  doorFrame(sb, { axis: 'z', fixed: mx, a: mgrDoor.a, b: mgrDoor.b, side: -1, thick: 0.1, both: true });
  sb.anchor('door', { id: 'mgr', axis: 'z', x: mx, a: mgrDoor.a, b: mgrDoor.b, hinge: 'a', ws: -1, thick: 0.1, open: [1, 0, 0], mat: 'door_wood', glass: true });
  sb.anchor('frosted', { a: frosted.a, b: frosted.b, y0: frosted.bottom, y1: frosted.top, z: mz + 0.05 });
  sb.anchor('room', { id: 'mgr', min: [mx + 0.1, 0, mz + 0.1], max: [W, H, D] });
  // manager desk (static): wood, modesty panel
  sb.add(bevelBox(1.7, 0.035, 0.8, 0.008, 2), 'wood_panel', matrix([21.4, 0.74, 13.9]), { density: 18, collider: 'box' });
  sb.add(bevelBox(1.66, 0.62, 0.03, 0.004, 1), 'wood_panel', matrix([21.4, 0.4, 13.52]), { density: 14, collider: 'box' });
  sb.add(bevelBox(0.03, 0.72, 0.76, 0.004, 1), 'wood_panel', matrix([20.57, 0.36, 13.9]), { density: 14 });
  sb.add(bevelBox(0.45, 0.72, 0.76, 0.006, 1), 'wood_panel', matrix([22.0, 0.36, 13.9]), { density: 14 });
  sb.anchor('mgrDesk', { top: [21.2, 0.76, 13.95], chair: [21.4, 0, 14.6], hide: [21.0, 0, 13.85] });
  // bookshelf against east wall
  sb.add(bevelBox(0.35, 1.9, 1.2, 0.006, 1), 'cabinet_wood', matrix([23.8, 0.95, 12.2]), { density: 12, collider: 'box' });

  // ---- columns
  column(sb, { x: 6.3, z: 6.1, w: 0.5, d: 0.5 });
  column(sb, { x: 11.7, z: 6.1, w: 0.5, d: 0.5 });

  // ---- cubicle clusters
  let n = 0;
  for (const cz of [1.5, 6.9]) for (const cx of [1.8, 7.2, 12.6]) cluster(sb, cx, cz, n++, rng);

  // lateral file cabinets along the south wall
  for (let i = 0; i < 6; i++) {
    const x = 1.6 + i * 1.0;
    sb.add(bevelBox(0.92, 1.32, 0.5, 0.006, 1), 'cabinet', matrix([x, 0.66, D - 0.27]), { density: 12, collider: 'box' });
    const fz = D - 0.52;
    for (let k = 0; k < 3; k++) {
      const y0 = 0.06 + k * 0.42;
      // drawer reveal (shadow gap) + recessed pull + label holder
      sb.add(boxMinMax([x - 0.45, y0 + 0.4, fz - 0.002], [x + 0.45, y0 + 0.408, fz], 'nz'), 'black', null, { lightmap: false });
      sb.add(bevelBox(0.22, 0.03, 0.02, 0.006, 1), 'brushed_steel', matrix([x, y0 + 0.3, fz - 0.008]), { lightmap: false });
      sb.add(boxMinMax([x - 0.05, y0 + 0.335, fz - 0.003], [x + 0.05, y0 + 0.365, fz], 'nz'), 'paper', null, { lightmap: false });
    }
  }
  sb.anchor('cabinetTop', [1.6, 1.32, D - 0.27]); sb.anchor('cabinetTop', [3.6, 1.32, D - 0.27]); sb.anchor('cabinetTop', [5.6, 1.32, D - 0.27]);
  // copier alcove + meeting area anchors
  sb.anchor('copier', { pos: [22.8, 0, 1.0], rot: Math.PI });
  sb.anchor('meeting', { pos: [20.4, 0, 6.6] });
  sb.anchor('cooler', { pos: [23.6, 0, 8.6], rot: -Math.PI / 2 });
  sb.anchor('spawn', { pos: [4.3, 0, 6.1], yaw: -Math.PI / 2 });

  // ---- drop ceiling + troffers on the night circuit
  const lit = new Set(['2,1', '6,1', '10,1', '14,1', '18,1', '0,5', '4,5', '8,9', '12,5', '16,5', '18,9', '2,13', '6,9', '10,13', '14,9', '16,13', '4,17', '8,17', '12,17', '2,21', '6,21', '10,21', '14,21', '18,17', '20,21', '16,25', '4,25', '20,13']);
  const flicker = new Set(['8,9', '14,21', '16,25']);
  const half = new Set(['10,13', '2,21']);
  const res = dropCeiling(sb, {
    x0: 0, z0: 0, x1: W, z1: D, y: H, cellX: 1.2, cellZ: 0.6, seed: 4117, missing: 0,
    flux: 4300, color: FLUOR,
    fixtureAt: (i, j) => {
      if (i % 2 !== 0 || j % 4 !== 1) return null;
      const k = `${i},${j}`;
      if (!lit.has(k)) return { state: 'off' };
      return { state: half.has(k) ? 'half' : 'on', flicker: flicker.has(k) };
    },
    diffuserAt: (i, j) => i % 4 === 1 && j % 8 === 5,
    holesAt: (i, j) => ['5,11', '13,3', '16,19', '9,24', '1,7', '19,15'].includes(`${i},${j}`),
  });
  // remember flicker flags on the fixtures
  for (const f of res.fixtures) {
    const i = Math.round((f.pos[0] - 0.6) / 1.2), j = Math.round((f.pos[2] - 0.3) / 0.6);
    f.flicker = flicker.has(`${i},${j}`);
    f.key = `${i},${j}`;
  }
  sb.fixtures = res.fixtures;
  sb.holes = res.holes;

  // ---- exit sign above the east door (battery-backed, red LED letters)
  sb.light({ localId: res.nextLightId, pos: [W - 0.12, 2.38, 4.1], normal: [-1, 0, 0], u: [0, 0, 0.14], v: [0, 0.06, 0], flux: 6, color: [3.2, 0.22, 0.12] });
  sb.anchor('exitSign', { pos: [W - 0.06, 2.38, 4.1], rotY: -Math.PI / 2, lightId: res.nextLightId });
  sb.anchor('exitSign', { pos: [0.06, 2.38, 12.6 + DOOR_W / 2], rotY: Math.PI / 2, lightId: null });

  // wall details (outlets, switches, thermostat, extinguisher cabinet, phone jacks)
  sb.anchor('switch', { pos: [W - 0.01, 1.2, 4.1 + 0.62], rotY: -Math.PI / 2 });
  sb.anchor('switch', { pos: [0.01, 1.2, 12.6 - 0.18], rotY: Math.PI / 2 });
  sb.anchor('thermostat', { pos: [0.01, 1.5, 9.4], rotY: Math.PI / 2 });
  sb.anchor('extinguisher', { pos: [0.01, 0, 4.5], rotY: Math.PI / 2 });
  for (const x of [2.5, 7, 12, 17, 21.5]) sb.anchor('outlet', { pos: [x, 0.38, 0.01], rotY: 0 });
  for (const z of [2, 6, 10]) sb.anchor('outlet', { pos: [W - 0.01, 0.38, z], rotY: -Math.PI / 2 });
  for (const z of [3, 8]) sb.anchor('outlet', { pos: [0.01, 0.38, z], rotY: Math.PI / 2 });
  sb.anchor('bulletin', { pos: [0.01, 1.5, 6.8], rotY: Math.PI / 2 });
  sb.anchor('clock', { pos: [12, 2.25, D - 0.01], rotY: Math.PI });
  void FLUOR;
}
