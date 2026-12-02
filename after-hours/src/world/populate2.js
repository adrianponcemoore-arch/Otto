// Population of the remaining zones (seeded): props, storytelling, grime, gameplay spots.
import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { DECAL } from './Decals.js';
import { place, decorateRoom } from './populate.js';
import * as CT from './canvasTex.js';
import './props2.js';
import { SEG } from './modules/corridor.js';
import { POOL } from './modules/aquatic.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const L2W = (inst, x, y, z) => V(x, y, z).applyMatrix4(inst.matrix);
const N2W = (inst, x, y, z) => V(x, y, z).transformDirection(inst.matrix);

function card(ctx, inst, tex, w, h, pos, normal, opts = {}) {
  const m = ctx.props.card(tex, w, h, inst, opts);
  m.position.copy(pos).addScaledVector(normal, 0.003);
  m.lookAt(pos.clone().add(normal));
  if (opts.rot) m.rotateZ(opts.rot);
  ctx.scene.add(m);
  return m;
}

function exitSigns(ctx, inst) {
  for (const e of inst.anchors.exitSign || []) {
    const g = place(ctx, 'exitSign', inst, e.pos.clone(), e.rotY, { castShadow: false });
    const face = ctx.props.card(CT.exitSignTex(), 0.29, 0.125, inst, { emissive: 160, emissiveColor: [1, 1, 1], cacheTag: 'exit' });
    face.position.set(0, -0.005, 0.0565);
    g.add(face);
  }
}

export function populateBreakroom(ctx, inst, seed) {
  const rng = new RNG(seed).fork(inst.name);
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], dynamic: [] };
  const v = A.vending[0];
  const vf = place(ctx, 'vendingFront', inst, v.pos.clone().add(N2W(inst, 1, 0, 0).multiplyScalar(0.43)), v.rotY);
  // glowing product window
  const glow = ctx.props.card(CT.signTex(' ', '', '#cfe4ff', '#cfe4ff', 64, 64), 0.56, 1.25, inst, { emissive: 55, emissiveColor: [0.85, 0.95, 1.1], cacheTag: 'vendglow' });
  glow.position.set(-0.1, 1.08, 0.002); vf.add(glow);
  const vg = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.25), ctx.world.material('glass_night', inst, 'probe', { transparent: true, opacity: 0.18, cacheTag: 'vendglass' }));
  vg.position.set(-0.1, 1.08, 0.072); vf.add(vg);
  out.vending = { group: vf, glow, lightId: v.lightId };
  const c = A.counter[0];
  place(ctx, 'microwave', inst, c.clone().add(N2W(inst, 1.0, 0, 0)), inst.rotY + rng.float(-0.1, 0.1));
  place(ctx, 'coffeeMaker', inst, c.clone().add(N2W(inst, -1.2, 0, 0)), inst.rotY);
  place(ctx, 'mug', inst, c.clone().add(N2W(inst, -0.8, 0, 0.1)), rng.float(0, 6), { physics: true });
  const t = A.table[0];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + rng.float(-0.3, 0.3);
    place(ctx, 'stackChair', inst, t.clone().setY(0).add(V(Math.sin(a) * 1.0, 0, Math.cos(a) * 0.82)), a + Math.PI, { physics: true });
  }
  place(ctx, 'lunch', inst, t.clone().add(V(0.2, 0, 0)), rng.float(0, 6));
  out.noteSpots.push({ pos: t.clone().add(V(-0.3, 0.003, 0.1)), normal: UP });
  out.batterySpots.push({ pos: c.clone().add(N2W(inst, 0.4, 0.002, 0.05)), normal: UP });
  place(ctx, 'trashCan', inst, L2W(inst, 6.4, 0, 0.4), 0, { physics: true });
  place(ctx, 'clock', inst, L2W(inst, 3.5, 2.2, 5.99), inst.rotY + Math.PI, { castShadow: false }).children.forEach((m) => m.rotateX(Math.PI / 2));
  card(ctx, inst, CT.signTex('PLEASE LABEL', 'YOUR FOOD', '#efe9d8', '#2a2620', 256, 128), 0.24, 0.12, L2W(inst, 4.0, 1.4, 0.74), N2W(inst, 0, 0, 1));
  decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 7, z1: 6, h: 2.7, floorStains: DECAL.COFFEE, traffic: [[6.8, 3.4, 2.0, 3.4]], holes: [], ws: [] });
  return out;
}

export function populateCorridor(ctx, segs, seed) {
  // all mid segments receive IDENTICAL decoration so the stretch is seamless
  const decor = (inst, segIdx) => {
    const rng = new RNG(seed).fork('corridor-decor');
    const A = inst.anchors;
    for (const p of A.plate || []) {
      const g = place(ctx, 'doorPlate', inst, p.pos.clone(), p.rotY, { castShadow: false });
      const num = 400 + (segIdx * 2) + (p._local.side === 'n' ? 1 : 2);
      const tx = CT.signTex(String(segIdx === 4 && p._local.side === 'n' ? 'STAIR B' : num), '', '#111', '#ddd', 256, 96);
      const f = ctx.props.card(tx, 0.15, 0.055, inst, { cacheTag: 'plate' + num });
      f.position.set(0, 0, 0.0065); g.add(f);
    }
    const D = ctx.decals;
    if (D) {
      for (const [z, nz] of [[-1.1, 1], [1.1, -1]]) {
        const n = N2W(inst, 0, 0, nz);
        for (let x = 0.3; x < 6; x += rng.float(1.1, 2.2)) D.add(DECAL.BASE_GRIME, L2W(inst, x, 0.2, z), n, rng.float(1.2, 2.0), 0.42, 0, rng.float(0.5, 0.85));
        for (let k = 0; k < 3; k++) D.add(DECAL.SCUFF, L2W(inst, rng.float(0.3, 5.7), rng.float(0.45, 0.8), z), n, rng.float(0.5, 1.2), 0.2, 0, rng.float(0.6, 0.95));
        if (rng.chance(0.5)) D.add(DECAL.HANDPRINT, L2W(inst, SEG.DOOR_A + (nz > 0 ? 1.05 : -0.15), 1.15, z), n, 0.25, 0.3, 0, 0.7);
      }
      D.add(DECAL.DIRT_TRAIL, L2W(inst, 3, 0.001, 0), UP, 6.2, 1.2, 0, rng.float(0.55, 0.75));
      D.add(DECAL.WATER_RING, L2W(inst, rng.float(0.5, 5.5), 2.696, rng.float(-0.6, 0.6)), V(0, -1, 0), 0.6, 0.5, rng.float(0, 6), 0.8);
    }
  };
  segs.forEach((inst, k) => decor(inst, k));
  // fire extinguisher cabinets on a couple of segments (both identical positions)
  for (const k of [2, 6]) {
    const inst = segs[k];
    place(ctx, 'fireCabinet', inst, L2W(inst, 4.6, 1.3, -1.1), inst.rotY, { castShadow: false });
  }
  return { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [] };
}

export function populateSideOffice(ctx, inst, seed, variant) {
  const rng = new RNG(seed).fork(inst.name);
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], chairs: [] };
  const top = A.deskTop[0];
  place(ctx, 'crt', inst, top.clone().add(N2W(inst, 0.1, 0, 0.12)), inst.rotY + Math.PI + rng.float(-0.2, 0.2));
  place(ctx, 'keyboard', inst, top.clone().add(N2W(inst, 0.1, 0, -0.22)), inst.rotY + Math.PI);
  // "rooms repeat with small differences": chair facing the desk / the door / turned to the wall
  const ch = A.chair[0];
  const facing = [ch.rot, ch.rot + Math.PI, ch.rot + Math.PI / 2][variant % 3];
  out.chairs.push(place(ctx, 'officeChair', inst, ch.pos.clone(), facing, { physics: true }));
  if (variant % 2 === 0) place(ctx, 'coat', inst, ch.pos.clone().add(V(0, 0.42, 0)), facing).position.add(V(Math.sin(facing) * 0.3, 0, Math.cos(facing) * 0.3));
  if (variant === 1) place(ctx, 'deadPlant', inst, L2W(inst, 0.4, 0, 3.8), 0);
  if (variant === 2) place(ctx, 'box', inst, L2W(inst, 0.6, 0.16, 0.6), rng.float(0, 1), { physics: true });
  const cal = place(ctx, 'calendar', inst, top.clone().add(N2W(inst, -0.55, 0, -0.1)), inst.rotY + Math.PI);
  const face = ctx.props.card(CT.calendarTex(), 0.15, 0.12, inst, { cacheTag: 'cal' });
  face.position.set(0, 0.066, -0.028); face.rotation.x = -0.4; face.translateZ(0.003); cal.add(face);
  place(ctx, 'binders', inst, A.shelf[0].clone().add(V(0, 0.0, 0)), inst.rotY - Math.PI / 2, { variant: { n: 6 } });
  out.hideSpots.push({ type: 'desk', pos: A.hide[0].pos.clone(), yaw: A.hide[0].yaw });
  out.keycardSpots.push({ pos: top.clone().add(N2W(inst, 0.5, 0.005, 0.1)), normal: UP });
  out.noteSpots.push({ pos: top.clone().add(N2W(inst, -0.3, 0.004, 0.15)), normal: UP });
  out.batterySpots.push({ pos: top.clone().add(N2W(inst, 0.62, 0.002, -0.2)), normal: UP });
  decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 3.6, z1: 4.2, h: 2.7, floorStains: DECAL.COFFEE, traffic: [], holes: inst.sb.holes, ws: [] });
  return out;
}

export function populateVestibule(ctx, inst) {
  for (const s of inst.anchors.sign || []) {
    const n = V(Math.sin(s.rotY), 0, Math.cos(s.rotY));
    card(ctx, inst, CT.signTex('STAIR B', 'EXIT', '#7a1515', '#f2ece0', 256, 128), 0.3, 0.15, s.pos.clone(), n);
  }
  if (ctx.decals) {
    const D = ctx.decals;
    D.add(DECAL.BASE_GRIME, L2W(inst, 0.9, 0.2, 0.02), N2W(inst, 0, 0, 1), 1.6, 0.4, 0, 0.8);
    D.add(DECAL.BASE_GRIME, L2W(inst, 0.9, 0.2, 1.98), N2W(inst, 0, 0, -1), 1.6, 0.4, 0, 0.8);
    D.add(DECAL.GRIME, L2W(inst, 0.9, 0.001, 1.0), UP, 1.4, 1.6, 0, 0.6);
  }
}

export function populateWaiting(ctx, inst, seed) {
  const rng = new RNG(seed).fork('waiting');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], chairs: [] };
  // linked seating: group the seat anchors in threes
  const seats = A.seat || [];
  for (let i = 0; i < seats.length; i += 3) {
    const s = seats[i + 1] || seats[i];
    const g = place(ctx, 'linkedSeats', inst, s.pos.clone(), s.rot + Math.PI / 2 + (rng.chance(0.15) ? rng.float(-0.12, 0.12) : 0), { variant: { n: 3 } });
    out.chairs.push(g);
  }
  // TV with live static + flicker
  const tvA = A.tv[0];
  const tv = place(ctx, 'tvCRT', inst, tvA.pos.clone(), tvA.rot);
  const st = CT.staticCanvas();
  const scr = ctx.props.card(st.texture, 0.5, 0.37, inst, { emissive: 45, emissiveColor: [0.92, 0.97, 1.05], cacheTag: 'tvstatic' });
  scr.position.set(0, 0, 0.042); tv.add(scr);
  const tvLight = new THREE.PointLight(0xffffff, 0, 6, 2);
  tvLight.color.setRGB(0.8, 0.9, 1.0, THREE.LinearSRGBColorSpace);
  tvLight.position.set(0, 0, 0.5); tv.add(tvLight);
  out.tv = { group: tv, static: st, light: tvLight };
  // take-a-number + now serving
  const tk = A.ticket[0];
  place(ctx, 'ticketDispenser', inst, tk.pos.clone(), tk.rot);
  const ns = A.nowServing[0];
  const nsg = new THREE.Group();
  const box = ctx.props.card(CT.ticketTex(47), 0.36, 0.18, inst, { emissive: 25, emissiveColor: [1, 1, 1], cacheTag: 'ns47' });
  nsg.add(box);
  nsg.position.copy(ns.pos); nsg.rotation.y = ns.rotY; ctx.scene.add(nsg);
  out.nowServing = { group: nsg, card: box, n: 47 };
  card(ctx, inst, CT.signTex('NOW SERVING', '', '#111', '#ccc', 256, 48), 0.36, 0.06, ns.pos.clone().add(V(0, 0.15, 0)), N2W(inst, -1, 0, 0));
  place(ctx, 'magTable', inst, A.magTable[0].clone(), 0.1, { physics: true });
  place(ctx, 'deadPlant', inst, A.plant[0].clone(), 0, { variant: { s: 1.4 } });
  place(ctx, 'cooler', inst, L2W(inst, 0.4, 0, 9.5), inst.rotY + Math.PI / 2);
  const ck = A.clock[0];
  const cg = place(ctx, 'clock', inst, ck.pos.clone(), ck.rotY, { castShadow: false });
  cg.children.forEach((m) => m.rotateX(Math.PI / 2));
  const cf = ctx.props.card(CT.clockTex(), 0.32, 0.32, inst, { cacheTag: 'clock' }); cf.position.set(0, 0, 0.014); cg.add(cf);
  // reception window glass + desk clutter behind
  const rw = A.receptionWindow[0];
  const gl = new THREE.Mesh(new THREE.PlaneGeometry(rw.b - rw.a, rw.y1 - rw.y0), ctx.world.material('glass_night', inst, 'probe', { side: THREE.DoubleSide, cacheTag: 'rwglass', transparent: true, opacity: 0.35 }));
  gl.position.copy(L2W(inst, rw.x, (rw.y0 + rw.y1) / 2, (rw.a + rw.b) / 2)); gl.rotation.y = inst.rotY + Math.PI / 2; ctx.scene.add(gl);
  const rc = A.reception[0];
  place(ctx, 'crt', inst, rc.desk.clone().add(N2W(inst, 0, 0, -0.6)), inst.rotY - Math.PI / 2);
  place(ctx, 'phone', inst, rc.desk.clone().add(N2W(inst, 0, 0, 0.5)), inst.rotY - Math.PI / 2);
  place(ctx, 'officeChair', inst, rc.chair.clone(), inst.rotY + Math.PI / 2 + rng.float(-0.6, 0.6), { physics: true });
  out.keycardSpots.push({ pos: rc.desk.clone().add(N2W(inst, 0, 0.005, 0.1)), normal: UP });
  out.noteSpots.push({ pos: A.magTable[0].clone().add(V(0.1, 0.45, 0)), normal: UP });
  out.batterySpots.push({ pos: L2W(inst, 11.85, 0.97, 5.0), normal: UP });
  card(ctx, inst, CT.signTex('PLEASE TAKE', 'A NUMBER', '#f0eadc', '#7a1515', 256, 128), 0.3, 0.15, L2W(inst, 0.01, 1.6, 7.2), N2W(inst, 1, 0, 0));
  exitSigns(ctx, inst);
  decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 12, z1: 12, h: 2.7, floorStains: DECAL.GRIME, traffic: [[0.5, 6, 11, 6], [6, 6, 6, 11.5]], holes: inst.sb.holes, ws: [] });
  return out;
}

export function populateLocker(ctx, inst, seed) {
  const rng = new RNG(seed).fork('locker');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], lockers: [], stalls: [] };
  for (const l of A.locker || []) {
    const g = place(ctx, 'locker', inst, l.pos.clone(), l.rot);
    const open = rng.chance(0.15);
    if (open) { g.rotation.y += -1.2; g.position.add(N2W(inst, 0.12, 0, -0.16)); }
    out.lockers.push({ group: g, open });
    if (l._local.idx % 4 === 1 && !open) out.hideSpots.push({ type: 'locker', pos: L2W(inst, 0.25, 0, l._local.pos[2]), yaw: inst.rotY - Math.PI / 2, group: g });
  }
  for (const s of A.stall || []) out.hideSpots.push({ type: 'stall', pos: s.pos.clone(), yaw: inst.rotY - Math.PI / 2 });
  for (const t of A.toilet || []) place(ctx, 'toilet', inst, t.pos.clone(), t.rot);
  for (const s of A.stall || []) {
    const d = s._local.door;
    const g = place(ctx, 'stallDoor', inst, L2W(inst, d.x, 1.05, d.z0), inst.rotY + Math.PI / 2 + (rng.chance(0.5) ? -0.9 : -0.1), { castShadow: true });
    out.stalls.push(g);
  }
  for (const s of A.sink || []) place(ctx, 'sink', inst, s.pos.clone(), inst.rotY);
  const m = A.mirror[0];
  const mir = new THREE.Mesh(new THREE.PlaneGeometry(m._local.w, m._local.h), ctx.world.material('mirror', inst, 'probe', { cacheTag: 'mirror' }));
  mir.position.copy(m.pos).add(N2W(inst, 0, 0, 0.004)); mir.rotation.y = inst.rotY; ctx.scene.add(mir);
  out.batterySpots.push({ pos: L2W(inst, 2.4, 0.475, 2.0), normal: UP });
  out.noteSpots.push({ pos: L2W(inst, 2.0, 0.475, 4.0), normal: UP });
  out.keycardSpots.push({ pos: L2W(inst, 0.25, 1.06, 1.2), normal: UP, inLocker: true });
  decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 12, z1: 6, h: 2.7, floorStains: DECAL.GRIME, traffic: [[6, 0.3, 6, 5.7]], holes: inst.sb.holes, ws: [] });
  if (ctx.decals) for (let k = 0; k < 8; k++) ctx.decals.add(DECAL.MOLD, L2W(inst, rng.float(0.5, 11.5), rng.float(0.2, 2.5), 5.99), N2W(inst, 0, 0, -1), rng.float(0.4, 1.0), rng.float(0.3, 0.7), 0, 0.8);
  return out;
}

export function populatePool(ctx, inst, seed) {
  const rng = new RNG(seed).fork('pool');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [] };
  for (const l of A.ladder || []) place(ctx, 'ladder', inst, l.pos.clone().add(N2W(inst, 0, 0, 0)), l.rot, { variant: { depth: 3.0 } });
  for (const b of A.block || []) place(ctx, 'startBlock', inst, b.pos.clone(), b.rot);
  const lg = A.lifeguard[0];
  place(ctx, 'lifeguardChair', inst, lg.pos.clone(), lg.rot);
  for (const b of A.bench || []) place(ctx, 'bench', inst, b.pos.clone(), b.rot);
  const tp = A.tap[0];
  out.tap = { group: place(ctx, 'tap', inst, tp.pos.clone(), tp.rotY, { castShadow: false }), pos: tp.pos.clone().add(N2W(inst, -0.18, -0.07, 0)) };
  for (const d of A.depthMark || []) card(ctx, inst, CT.depthTex(d._local.text), 0.6, 0.22, d.pos.clone(), UP, { rot: inst.rotY + Math.PI / 2 });
  for (const w of A.highWindow || []) {
    const L = w._local;
    const pos = L.axis === 'x' ? L2W(inst, (L.a + L.b) / 2, (L.y0 + L.y1) / 2, L.z - 0.06) : L2W(inst, L.x + 0.06, (L.y0 + L.y1) / 2, (L.a + L.b) / 2);
    const rot = inst.rotY + (L.axis === 'x' ? Math.PI : Math.PI / 2);
    place(ctx, 'window', inst, pos, rot, { variant: { w: L.b - L.a, h: L.y1 - L.y0, blindsDown: 0 } });
  }
  exitSigns(ctx, inst);
  // debris in the drained basin: leaves, a deflated ball, dark standing water at the deep end
  const { bx0, bx1, bz0, bz1, deep } = POOL;
  if (ctx.decals) {
    const D = ctx.decals;
    for (let k = 0; k < 30; k++) {
      const z = rng.float(bz0 + 0.5, bz1 - 0.5);
      const depth = z < bz0 + 4 ? 1.2 : 1.2 + (deep - 1.2) * Math.min(1, (z - bz0 - 4) / 12);
      D.add(rng.chance(0.5) ? DECAL.GRIME : DECAL.WATER_LARGE, L2W(inst, rng.float(bx0 + 0.4, bx1 - 0.4), -depth + 0.006, z), UP, rng.float(0.8, 2.4), rng.float(0.8, 2.4), rng.float(0, 6), rng.float(0.5, 0.9));
    }
    for (let k = 0; k < 14; k++) D.add(DECAL.RUST, L2W(inst, rng.chance(0.5) ? bx0 + 0.003 : bx1 - 0.003, -rng.float(0.6, 1.0), rng.float(bz0 + 1, bz1 - 1)), N2W(inst, k % 2 ? -1 : 1, 0, 0), rng.float(0.3, 0.6), rng.float(0.8, 1.4), 0, 0.85);
    D.add(DECAL.OIL, L2W(inst, (bx0 + bx1) / 2, -deep + 0.006, bz1 - 1.6), UP, 6, 2.6, 0, 0.75);
    decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 24, z1: 24, h: 6.5, floorStains: DECAL.GRIME, traffic: [[12, 0.5, 12, 3.5]], holes: [], ws: [] });
  }
  out.puddle = { pos: L2W(inst, (bx0 + bx1) / 2, -deep + 0.01, bz1 - 1.6), w: 6, d: 2.6 };
  out.keycardSpots.push({ pos: L2W(inst, (bx0 + bx1) / 2 + 1.5, -deep + 0.01, bz1 - 3.5), normal: UP, deepEnd: true });
  out.keycardSpots.push({ pos: lg.pos.clone().add(V(0, 1.83, 0)), normal: UP });
  out.batterySpots.push({ pos: L2W(inst, 2.0, 0.475, 12.2), normal: UP });
  out.noteSpots.push({ pos: L2W(inst, 2.0, 0.475, 16.1), normal: UP });
  out.hideSpots.push({ type: 'crouch', pos: L2W(inst, bx0 + 0.6, -1.2, bz0 + 0.6), yaw: 0 });
  return out;
}

export function populateStair(ctx, inst, level) {
  const A = inst.anchors;
  level.signs = [];
  for (const s of A.floorSign || []) {
    const c = CT.floorSignCanvas();
    const m = ctx.props.card(c.texture, 0.32, 0.32, inst, { cacheTag: 'floorsign' + s._local.level });
    m.position.copy(s.pos).add(V(0, 0, 0.004).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(UP, s.rotY)));
    m.rotation.y = s.rotY;
    ctx.scene.add(m);
    level.signs.push({ level: s._local.level, set: c.set, mesh: m });
  }
  // fake (always closed) doors on the other storeys
  for (const d of A.stairDoor || []) {
    if (d._local.level === 0) continue;
    const a = { ...d, _local: { ...d._local, id: 'L' + d._local.level, ws: 1, thick: 0.2, hinge: 'a', open: [0, 0, -1], fire: true, y: d._local.y } };
    ctx.doors.create(inst, a, { fake: true, fire: true });
  }
  if (ctx.decals) {
    const rng = new RNG(5);
    for (const L of [-2, -1, 0, 1, 2]) {
      for (let k = 0; k < 3; k++) ctx.decals.add(DECAL.DRIPS, L2W(inst, rng.float(0.2, 2.6), L * 3.6 + 2.6, 5.99), N2W(inst, 0, 0, -1), 0.6, 1.0, 0, 0.7);
      ctx.decals.add(DECAL.BASE_GRIME, L2W(inst, 1.4, L * 3.6 + 0.2, 0.01), N2W(inst, 0, 0, 1), 2.6, 0.4, 0, 0.8);
      ctx.decals.add(DECAL.GRIME, L2W(inst, 1.4, L * 3.6 + 0.002, 0.75), UP, 2.6, 1.4, 0, 0.7);
    }
  }
  return { hideSpots: [], noteSpots: [{ pos: L2W(inst, 2.2, 1.8 + 0.002, 5.4), normal: UP }], keycardSpots: [], batterySpots: [{ pos: L2W(inst, 0.4, 0.002, 0.6), normal: UP }] };
}

export function populateGarage(ctx, inst, seed) {
  const rng = new RNG(seed).fork('garage');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [] };
  const c = A.car[0];
  const car = place(ctx, 'car', inst, c.pos.clone(), c.rot, { variant: { color: 'car_paint' } });
  out.car = { group: car, lights: car.userData.def.lights };
  for (const p of A.carParked || []) place(ctx, 'car', inst, p.pos.clone(), p.rot, { variant: { color: rng.chance(0.5) ? 'car_paint2' : 'car_paint3' } });
  for (const p of A.cone || []) place(ctx, 'cone', inst, p.clone(), rng.float(0, 6), { physics: true });
  // pillar bay numbers
  let n = 1;
  for (const p of A.pillar || []) {
    const tx = CT.signTex(`B2-${String(n++).padStart(2, '0')}`, '', '#c9b13a', '#111', 256, 96);
    for (const [dx, dz, ry] of [[0.302, 0, Math.PI / 2], [-0.302, 0, -Math.PI / 2]]) {
      const m = ctx.props.card(tx, 0.5, 0.19, inst, { cacheTag: 'pil' + n + dx });
      m.position.copy(p.pos).add(V(dx, 1.6, dz)); m.rotation.y = ry; ctx.scene.add(m);
    }
  }
  exitSigns(ctx, inst);
  if (ctx.decals) {
    const D = ctx.decals;
    for (let k = 0; k < 40; k++) D.add(DECAL.OIL, L2W(inst, rng.float(1, 47), 0.003, rng.chance(0.5) ? rng.float(1, 5) : rng.float(15, 25)), UP, rng.float(0.5, 1.6), rng.float(0.5, 1.6), rng.float(0, 6), rng.float(0.5, 0.95));
    for (let k = 0; k < 20; k++) D.add(DECAL.WATER_LARGE, L2W(inst, rng.float(1, 47), 2.497, rng.float(1, 39)), V(0, -1, 0), rng.float(1, 3), rng.float(1, 3), rng.float(0, 6), 0.7);
    for (let k = 0; k < 16; k++) D.add(DECAL.RUST, L2W(inst, rng.float(1, 47), 1.9, 39.99), N2W(inst, 0, 0, -1), 0.5, 1.2, 0, 0.8);
    D.add(DECAL.DIRT_TRAIL, L2W(inst, 24, 0.002, 10), UP, 46, 3, 0, 0.6);
    D.add(DECAL.DIRT_TRAIL, L2W(inst, 24, 0.002, 30), UP, 46, 3, 0, 0.6);
  }
  out.keycardSpots.push({ pos: c.pos.clone().add(V(0, 1.37, 0)), normal: UP, car: true });
  out.keycardSpots.push({ pos: L2W(inst, 40.5, 0.003, 36.5), normal: UP });
  out.batterySpots.push({ pos: L2W(inst, 8.3, 0.003, 8.3), normal: UP });
  out.noteSpots.push({ pos: L2W(inst, 2.0, 0.003, 21.5), normal: UP });
  out.hideSpots.push({ type: 'crouch', pos: L2W(inst, 9.1, 0, 35.4), yaw: Math.PI });
  return out;
}

export function populateFood(ctx, inst, seed) {
  const rng = new RNG(seed).fork('food');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], chairs: [] };
  for (const t of A.table || []) {
    const g = place(ctx, 'courtTable', inst, t.pos.clone(), rng.float(-0.2, 0.2), { physics: false });
    out.chairs.push(g);
  }
  // a few chairs left down on the floor (changeable when unobserved)
  for (let k = 0; k < 4; k++) out.chairs.push(place(ctx, 'stackChair', inst, L2W(inst, rng.float(5, 28), 0, rng.float(5, 27)), rng.float(0, 6), { physics: true }));
  for (const s of A.shutter || []) {
    const L = s._local;
    const w = L.b - L.a;
    const pos = L.axis === 'x' ? L2W(inst, (L.a + L.b) / 2, 0, L.z + 0.06) : L2W(inst, L.x - 0.06, 0, (L.a + L.b) / 2);
    place(ctx, 'shutter', inst, pos, inst.rotY + (L.axis === 'x' ? 0 : Math.PI / 2), { variant: { w, down: L.down, h: 3.0 } });
  }
  for (const m of A.menu || []) {
    const n = V(Math.sin(m.rotY), 0, Math.cos(m.rotY));
    card(ctx, inst, CT.menuTex(m._local.idx), Math.min(4.5, m._local.w - 0.6), 0.9, m.pos.clone(), n);
  }
  for (const p of A.planter || []) place(ctx, 'planterPlant', inst, p.clone(), rng.float(0, 6));
  for (let k = 0; k < 4; k++) place(ctx, 'trashCan', inst, L2W(inst, rng.float(4, 32), 0, rng.float(4, 28)), 0, { physics: true });
  exitSigns(ctx, inst);
  if (ctx.decals) {
    const D = ctx.decals;
    decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 36, z1: 30, h: 5, floorStains: DECAL.COFFEE, traffic: [[1, 14.5, 35, 14.5], [18, 2, 18, 28]], holes: [], ws: (A.table || []).map((t) => ({ chair: t.pos })) });
    for (let k = 0; k < 10; k++) D.add(DECAL.GRIME, L2W(inst, rng.float(1, 35), 0.002, rng.float(1, 29)), UP, rng.float(1, 3), rng.float(1, 3), rng.float(0, 6), 0.6);
    D.add(DECAL.WATER_LARGE, L2W(inst, 18, 0.12, 22), UP, 4, 4, 0, 0.8);
  }
  const counters = A.counterTop || [];
  out.keycardSpots.push({ pos: counters[rng.int(0, counters.length - 1)].clone().add(V(0, 0.005, 0)), normal: UP });
  // in the dry basin, close enough to the rim to reach over it
  out.keycardSpots.push({ pos: L2W(inst, 18.5, 0.13, 23.85), normal: UP, fountain: true });
  out.batterySpots.push({ pos: counters[0].clone().add(V(0.6, 0.002, 0)), normal: UP });
  out.noteSpots.push({ pos: L2W(inst, 7, 0.76, 7), normal: UP });
  out.speaker = L2W(inst, 18, 4.9, 8);
  out.hideSpots.push({ type: 'crouch', pos: counters[2] ? counters[2].clone().setY(0).add(N2W(inst, 0, 0, -0.9)) : L2W(inst, 10, 0, -1), yaw: 0 });
  return out;
}

export function populateLobby(ctx, inst, seed) {
  const rng = new RNG(seed).fork('lobby');
  const A = inst.anchors;
  const out = { hideSpots: [], noteSpots: [], keycardSpots: [], batterySpots: [], elevators: [] };
  const e = A.entrance[0];
  const L = e._local;
  place(ctx, 'glazing', inst, L2W(inst, (L.a + L.b) / 2, 0, L.z + 0.06), inst.rotY, { variant: { w: L.b - L.a, h: L.top, doors: L.doors.map((d) => d - (L.a + L.b) / 2) } });
  out.entranceDoors = L.doors.map((dx, i) => {
    const g = place(ctx, 'glassDoor', inst, L2W(inst, i === 0 ? dx - 0.95 : dx + 0.95, 0, L.z + 0.06), inst.rotY + (i === 0 ? 0 : Math.PI));
    g.userData.closedRot = g.rotation.y;
    return g;
  });
  const rd = A.reader[0];
  const reader = place(ctx, 'reader', inst, rd.pos.clone(), rd.rotY, { castShadow: false });
  out.reader = reader;
  for (const ev of A.elevator || []) {
    const El = ev._local;
    const pos = L2W(inst, El.x - 0.03, 0, (El.z0 + El.z1) / 2);
    place(ctx, 'elevatorFrame', inst, pos.clone().add(N2W(inst, -0.03, 0, 0)), inst.rotY - Math.PI / 2, { variant: { w: El.z1 - El.z0 } });
    const doors = place(ctx, 'elevatorDoor', inst, pos, inst.rotY - Math.PI / 2, { variant: { w: El.z1 - El.z0 } });
    out.elevators.push({ group: doors, idx: El.idx, pos });
  }
  const r = A.reception[0];
  place(ctx, 'crt', inst, r.top.clone().add(N2W(inst, -1.0, 0, -0.1)), inst.rotY + Math.PI);
  place(ctx, 'phone', inst, r.top.clone().add(N2W(inst, 0.8, 0, 0)), inst.rotY + Math.PI);
  place(ctx, 'officeChair', inst, r.behind.clone(), inst.rotY + rng.float(-0.8, 0.8), { physics: true });
  for (const p of A.planter || []) place(ctx, 'planterPlant', inst, p.clone(), rng.float(0, 6));
  for (const [x, z] of [[6, 11], [18, 11]]) place(ctx, 'bench', inst, L2W(inst, x, 0, z), inst.rotY);
  const dir = A.directory[0];
  card(ctx, inst, CT.directoryTex(), 0.6, 0.8, dir.pos.clone(), N2W(inst, 1, 0, 0));
  exitSigns(ctx, inst);
  decorateRoom(ctx, inst, rng, { x0: 0, z0: 0, x1: 24, z1: 18, h: 4.5, floorStains: DECAL.GRIME, traffic: [[0.5, 8.5, 12, 15], [12, 15, 12, 17.5]], holes: [], ws: [] });
  out.keycardSpots.push({ pos: r.top.clone().add(V(0.2, 0.005, 0.1)), normal: UP });
  out.batterySpots.push({ pos: r.top.clone().add(V(-0.4, 0.002, 0.1)), normal: UP });
  out.noteSpots.push({ pos: L2W(inst, 6, 0.477, 11), normal: UP });
  out.hideSpots.push({ type: 'desk', pos: r.behind.clone().add(N2W(inst, 0, 0, 0.5)), yaw: inst.rotY });
  return out;
}
