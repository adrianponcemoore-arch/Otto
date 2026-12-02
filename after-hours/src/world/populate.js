// Seeded population of modules with props, storytelling details and grime decals.
import * as THREE from 'three';
import { RNG } from '../core/rng.js';
import { DECAL } from './Decals.js';
import { CT } from './props.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), DOWN = V(0, -1, 0);

/** Place a prop group in world space; optional physics. */
export function place(ctx, type, inst, pos, rotY = 0, { variant = {}, physics = false, tilt = null, sleep = true, castShadow = true } = {}) {
  const g = ctx.props.make(type, inst, variant, { castShadow });
  g.position.copy(pos);
  g.rotation.set(0, rotY, 0);
  if (tilt) { g.rotation.x = tilt[0]; g.rotation.z = tilt[1]; }
  ctx.scene.add(g);
  const def = g.userData.def;
  if (physics && def.shapes && ctx.physics) {
    // physics bodies are centred on the group origin
    const rec = ctx.physics.addDynamic(g, def.shapes, { mass: def.mass || 5, sleeping: sleep, friction: 0.7, noise: def.mass > 8 ? 1.3 : 1 });
    g.userData.body = rec;
    ctx.dynamic.push(g);
  }
  g.userData.type = type;
  g.updateMatrixWorld(true);
  if (!physics && ctx.physics && SOLID[type]) addPropCollider(ctx, g, type, inst);
  return g;
}

// Furniture that should stop you (and the entity's pathing) when it isn't a
// physics object. 'box' = whole prop, 'floor' = only when standing on the floor,
// 'pot' = just the planter pot (you can brush through the leaves).
const SOLID = {
  car: 'box', linkedSeats: 'box', courtTable: 'box', bench: 'box', copier: 'box', startBlock: 'box',
  cooler: 'box', ticketDispenser: 'box', lifeguardChair: 'box', officeChair: 'box', stackChair: 'box',
  plasticChair: 'box', crtFloor: 'box', crt: 'floor', deadPlant: 'pot', planterPlant: 'pot', toilet: 'box',
};
const POT_MATS = new Set(['terracotta', 'soil']);
const _bb = new THREE.Box3(), _gb = new THREE.Box3();

function addPropCollider(ctx, g, type, inst) {
  const mode = SOLID[type];
  const floorY = inst && inst.position ? inst.position.y : 0;
  if (mode === 'floor' && g.position.y - floorY > 0.3) return;
  _bb.makeEmpty();
  const def = g.userData.def;
  for (const [mat, geo] of Object.entries(def.parts || {})) {
    if (!geo || (mode === 'pot' && !POT_MATS.has(mat))) continue;
    if (!geo.boundingBox) geo.computeBoundingBox();
    _bb.union(_gb.copy(geo.boundingBox));
  }
  if (_bb.isEmpty()) return;
  const sx = _bb.max.x - _bb.min.x, sy = _bb.max.y - _bb.min.y, sz = _bb.max.z - _bb.min.z;
  if (Math.max(sx, sz) < 0.15 || sy < 0.15) return;
  // a hair inside the visible shape so you can stand right up against it
  const inset = 0.01;
  const top = Math.min(_bb.max.y, _bb.min.y + 2.2);
  if (mode === 'pot') {
    // pots are round
    const r = Math.max(sx, sz) / 2 - inset;
    ctx.physics.addStaticCylinder([(_bb.min.x + _bb.max.x) / 2, (_bb.min.y + top) / 2, (_bb.min.z + _bb.max.z) / 2], r, (top - _bb.min.y) / 2, g.matrixWorld, 'prop');
    return;
  }
  const min = [_bb.min.x + inset, _bb.min.y, _bb.min.z + inset], max = [_bb.max.x - inset, top, _bb.max.z - inset];
  ctx.physics.addStaticBox(min, max, g.matrixWorld, 'prop');
}

function cardOn(ctx, inst, texture, w, h, pos, normal, rot = 0, opts = {}) {
  const m = ctx.props.card(texture, w, h, inst, opts);
  m.position.copy(pos).addScaledVector(normal, 0.002);
  m.lookAt(pos.clone().add(normal));
  m.rotateZ(rot);
  ctx.scene.add(m);
  return m;
}

export function populateOffice(ctx, inst, seed) {
  const rng = new RNG(seed).fork('office');
  const A = inst.anchors;
  const out = { chairs: [], monitors: [], hideSpots: [], noteSpots: [], keycardSpots: [], phones: [], drawings: [] };
  const wss = A.workstation || [];
  const coatWs = rng.int(0, wss.length - 1);
  const lunchWs = (coatWs + rng.int(3, 9)) % wss.length;
  const drawingWs = (coatWs + rng.int(10, 15)) % wss.length;
  const deadCrtWs = rng.int(0, wss.length - 1);
  wss.forEach((ws, i) => {
    const r = ws.chairRot;
    // chair: pushed out / turned / one tipped over
    const tipped = rng.chance(0.06);
    const cp = ws.chair.clone().add(V(rng.float(-0.25, 0.25), 0, rng.float(-0.2, 0.25)));
    const chair = place(ctx, 'officeChair', inst, cp, r + rng.float(-0.9, 0.9) + (rng.chance(0.15) ? Math.PI * 0.8 : 0), { physics: true, tilt: tipped ? [Math.PI / 2 * 0.97, 0] : null });
    if (tipped) chair.position.y = 0.25;
    out.chairs.push(chair);
    // CRT on the desk
    if (!(i === deadCrtWs)) {
      const crt = place(ctx, 'crt', inst, ws.monitor.clone().add(V(rng.float(-0.05, 0.05), 0, 0)), ws.monitorRot + rng.float(-0.25, 0.25));
      out.monitors.push(crt);
    }
    // keyboard + phone + papers + mug + bin
    const fwd = V(Math.sin(r), 0, Math.cos(r)); // toward the sitter
    place(ctx, 'keyboard', inst, ws.monitor.clone().addScaledVector(fwd, 0.36).add(V(rng.float(-0.04, 0.04), 0, 0)), ws.monitorRot + rng.float(-0.12, 0.12));
    if (rng.chance(0.7)) out.phones.push(place(ctx, 'phone', inst, ws.corner.clone(), ws.monitorRot + rng.float(-0.4, 0.4)));
    if (rng.chance(0.8)) {
      const pp = ws.side.clone().add(V(rng.float(-0.08, 0.08), 0, rng.float(-0.15, 0.15)));
      place(ctx, 'paperStack', inst, pp, rng.float(0, Math.PI));
      cardOn(ctx, inst, CT.documentTex(rng.int(0, 7)), 0.215, 0.279, pp.clone().add(V(0, 0.038, 0)), UP, rng.float(0, 6));
    }
    // ball mouse + pad, pen cup, binders, overhead bin, photo, pinned papers
    const kbPos = ws.monitor.clone().addScaledVector(fwd, 0.36);
    const rightV = V(Math.cos(r), 0, -Math.sin(r));
    place(ctx, 'mouse', inst, kbPos.clone().addScaledVector(rightV, -0.34), ws.monitorRot + rng.float(-0.3, 0.3), { castShadow: false });
    if (rng.chance(0.55)) place(ctx, 'penCup', inst, ws.corner.clone().addScaledVector(rightV, rng.float(0.15, 0.3)), rng.float(0, 6));
    if (rng.chance(0.4)) place(ctx, 'photoFrame', inst, ws.monitor.clone().addScaledVector(rightV, rng.float(0.32, 0.45)).addScaledVector(fwd, 0.05), ws.monitorRot + rng.float(-0.5, 0.5));
    if (rng.chance(0.5)) place(ctx, 'binders', inst, ws.side.clone().add(V(0, 0, 0)).addScaledVector(fwd, -0.05), ws.monitorRot + (rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2), { variant: { n: rng.int(3, 7) } });
    for (let k = 0; k < rng.int(0, 3); k++) {
      cardOn(ctx, inst, CT.documentTex(rng.int(0, 7)), 0.215, 0.279, ws.panelBack.clone().add(V(rng.float(-0.55, 0.55), rng.float(-0.05, 0.22), 0)), V(Math.sin(ws.panelBackRot), 0, Math.cos(ws.panelBackRot)), rng.float(-0.12, 0.12));
    }
    if (rng.chance(0.5)) place(ctx, 'mug', inst, ws.corner.clone().add(V(rng.float(-0.25, 0.25), 0, rng.float(-0.1, 0.1))), rng.float(0, 6), { physics: true });
    if (rng.chance(0.75)) place(ctx, 'trashCan', inst, ws.hide.clone().add(V(rng.float(-0.4, 0.4), 0, 0)).addScaledVector(fwd, -0.05), rng.float(0, 6), { physics: true });
    if (rng.chance(0.25)) place(ctx, 'deadPlant', inst, ws.side.clone().add(V(0, 0, rng.float(-0.25, 0.25))), rng.float(0, 6), { variant: { s: 0.5 } });
    if (rng.chance(0.3)) {
      const cal = place(ctx, 'calendar', inst, ws.corner.clone().add(V(0.1, 0, 0)), ws.monitorRot + rng.float(-0.3, 0.3));
      const face = ctx.props.card(CT.calendarTex(), 0.15, 0.12, inst, { cacheTag: 'cal' });
      face.position.set(0, 0.066, -0.028); face.rotation.x = -0.4; face.translateZ(0.003);
      cal.add(face);
    }
    // sticky notes on the monitor bezel / panel
    if (rng.chance(0.35)) {
      const texts = ['call facilities re: 4th fl', 'DO NOT stay past 3', 'who keeps moving my chair', 'stairs B → wrong', 'pick up K. from school', 'it was here again'];
      cardOn(ctx, inst, CT.stickyTex(rng.pick(texts), i), 0.076, 0.076, ws.panelBack.clone().add(V(rng.float(-0.3, 0.3), rng.float(-0.15, 0.2), 0)), V(Math.sin(ws.panelBackRot), 0, Math.cos(ws.panelBackRot)), rng.float(-0.2, 0.2));
    }
    // storytelling
    if (i === coatWs) place(ctx, 'coat', inst, chair.position.clone(), chair.rotation.y).position.add(V(0, 0.42, 0).add(V(Math.sin(chair.rotation.y), 0, Math.cos(chair.rotation.y)).multiplyScalar(0.3)));
    if (i === lunchWs) place(ctx, 'lunch', inst, ws.deskCenter.clone().addScaledVector(fwd, 0.15), rng.float(0, 6));
    if (i === drawingWs) {
      const d = cardOn(ctx, inst, CT.drawingTex(), 0.36, 0.27, ws.panelBack.clone().add(V(0, 0.08, 0)), V(Math.sin(ws.panelBackRot), 0, Math.cos(ws.panelBackRot)), 0.03);
      out.drawings.push(d);
    }
    out.hideSpots.push({ type: 'desk', pos: ws.hide.clone(), yaw: ws.hideRot, ws: ws.id });
    out.noteSpots.push({ pos: ws.side.clone().add(V(0, 0.04, 0)), normal: UP });
    out.keycardSpots.push({ pos: ws.corner.clone().add(V(0, 0.005, 0)), normal: UP });
  });
  // dead CRT knocked onto the floor in the aisle (screen cracked & dark)
  {
    const ws = wss[deadCrtWs];
    place(ctx, 'crt', inst, ws.entry.clone().add(V(0.3, 0, 0)), rng.float(0, 6), { tilt: [0, 0.35] });
  }

  // ---- windows with closed blinds (one crooked, half up)
  (A.window || []).forEach((w, i) => {
    const pos = V((w.a + w.b) / 2, (w.y0 + w.y1) / 2, -0.06).applyMatrix4(inst.matrix);
    place(ctx, 'window', inst, pos, inst.rotY, { variant: { w: w.b - w.a, h: w.y1 - w.y0, blindsDown: i === 2 ? 0.55 : 1, crooked: i === 2 ? 1 : 0 } });
  });
  // frosted glass of the manager's office
  for (const f of A.frosted || []) {
    const pos = V((f.a + f.b) / 2, (f.y0 + f.y1) / 2, f.z).applyMatrix4(inst.matrix);
    place(ctx, 'frosted', inst, pos, inst.rotY, { variant: { w: f.b - f.a, h: f.y1 - f.y0 } });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(f.b - f.a, f.y1 - f.y0), ctx.world.material('frosted', inst, 'probe', { side: THREE.DoubleSide, cacheTag: 'frost' }));
    glass.position.copy(pos); glass.rotation.y = inst.rotY;
    ctx.scene.add(glass);
    out.frosted = { pos, glass, w: f.b - f.a, h: f.y1 - f.y0 };
  }
  // ---- wall hardware
  for (const e of A.exitSign || []) {
    const g = place(ctx, 'exitSign', inst, e.pos.clone(), e.rotY, { castShadow: false });
    const face = ctx.props.card(CT.exitSignTex(), 0.29, 0.125, inst, { emissive: 160, emissiveColor: [1, 1, 1], cacheTag: 'exit' });
    face.position.set(0, -0.005, 0.0565);
    g.add(face);
  }
  for (const s of A.switch || []) place(ctx, 'lightSwitch', inst, s.pos.clone(), s.rotY, { castShadow: false });
  for (const s of A.outlet || []) place(ctx, 'outlet', inst, s.pos.clone(), s.rotY, { castShadow: false });
  for (const s of A.thermostat || []) place(ctx, 'thermostat', inst, s.pos.clone(), s.rotY, { castShadow: false });
  for (const s of A.extinguisher || []) {
    const n = V(Math.sin(s.rotY), 0, Math.cos(s.rotY));
    place(ctx, 'extinguisher', inst, s.pos.clone().add(V(0, 0.75, 0)).addScaledVector(n, 0.09), s.rotY);
  }
  for (const s of A.bulletin || []) {
    const g = place(ctx, 'bulletin', inst, s.pos.clone(), s.rotY, { castShadow: false });
    const f = ctx.props.card(CT.bulletinTex(), 1.2, 0.84, inst, { matKey: 'cork', cacheTag: 'bulletin' });
    f.position.set(0, 0, 0.004); g.add(f);
    out.bulletin = g;
  }
  for (const s of A.clock || []) {
    const g = place(ctx, 'clock', inst, s.pos.clone(), s.rotY, { castShadow: false });
    g.children.forEach((c) => c.rotateX(Math.PI / 2));
    const f = ctx.props.card(CT.clockTex(), 0.32, 0.32, inst, { cacheTag: 'clock' });
    f.position.set(0, 0, 0.014); g.add(f);
  }
  for (const s of A.copier || []) place(ctx, 'copier', inst, s.pos.clone(), s.rot);
  for (const s of A.cooler || []) place(ctx, 'cooler', inst, s.pos.clone(), s.rot);
  for (const s of A.meeting || []) {
    place(ctx, 'roundTable', inst, s.pos.clone(), 0, { physics: true });
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + rng.float(-0.3, 0.3);
      place(ctx, 'stackChair', inst, s.pos.clone().add(V(Math.sin(a) * 0.85, 0, Math.cos(a) * 0.85)), a + Math.PI + rng.float(-0.4, 0.4), { physics: true });
    }
  }
  // boxes stacked near the copier
  {
    const base = (A.copier && A.copier[0]) ? A.copier[0].pos.clone().add(V(-1.4, 0, 0.2)) : V(20, 0, 1);
    for (let k = 0; k < 4; k++) place(ctx, 'box', inst, base.clone().add(V((k % 2) * 0.48, 0.16 + Math.floor(k / 2) * 0.33, rng.float(-0.03, 0.03))), rng.float(-0.15, 0.15), { physics: true });
  }
  if (A.mgrDesk) {
    const m = A.mgrDesk[0];
    place(ctx, 'officeChair', inst, m.chair.clone(), Math.PI + rng.float(-0.4, 0.4), { physics: true });
    place(ctx, 'phone', inst, m.top.clone().add(V(0.5, 0, 0)), Math.PI);
    place(ctx, 'paperStack', inst, m.top.clone().add(V(-0.4, 0, 0.1)), 0.3);
    place(ctx, 'deadPlant', inst, V(23.5, 0, 15.2).applyMatrix4(inst.matrix), 0);
    out.keycardSpots.push({ pos: m.top.clone().add(V(0.1, 0.005, 0.05)), normal: UP, mgr: true });
    out.hideSpots.push({ type: 'desk', pos: m.hide.clone(), yaw: 0, ws: 'mgr' });
  }

  // ---- decals
  decorateRoom(ctx, inst, rng, {
    x0: 0, z0: 0, x1: 24, z1: 15.6, h: 2.7,
    floorStains: DECAL.COFFEE, traffic: [[1, 6.1, 23, 6.1], [17, 1, 17, 10.5], [20, 4.1, 23.8, 4.1]],
    holes: inst.sb.holes, ws: wss,
  });
  return out;
}

/** Rule-based grime: ceiling stains near holes, mould in corners, scuffs, base grime, traffic dirt. */
export function decorateRoom(ctx, inst, rng, o) {
  const D = ctx.decals; if (!D) return;
  const M = inst.matrix;
  const wp = (x, y, z) => V(x, y, z).applyMatrix4(M);
  const wn = (x, y, z) => V(x, y, z).transformDirection(M);
  const h = o.h;
  // ceiling tile water stains (clustered around holes = old leaks)
  const leaks = (o.holes || []).map((ho) => [ho.cx, ho.cz]);
  for (let i = 0; i < 4; i++) leaks.push([rng.float(o.x0 + 1, o.x1 - 1), rng.float(o.z0 + 1, o.z1 - 1)]);
  for (const [lx, lz] of leaks) {
    const n = rng.int(1, 3);
    for (let k = 0; k < n; k++) D.add(DECAL.WATER_RING, wp(lx + rng.float(-1.2, 1.2), h - 0.004, lz + rng.float(-0.6, 0.6)), wn(0, -1, 0), rng.float(0.35, 0.9), rng.float(0.35, 0.8), rng.float(0, 6), rng.float(0.6, 1));
  }
  // mould in ceiling corners + along the top of walls
  const corners = [[o.x0, o.z0, 1, 1], [o.x1, o.z0, -1, 1], [o.x0, o.z1, 1, -1], [o.x1, o.z1, -1, -1]];
  for (const [cx, cz, sx, sz] of corners) {
    if (rng.chance(0.75)) {
      D.add(DECAL.MOLD, wp(cx + sx * 0.002, h - 0.25, cz + sz * 0.35), wn(sx, 0, 0), 0.8, 0.5, 0, rng.float(0.6, 1));
      D.add(DECAL.MOLD, wp(cx + sx * 0.35, h - 0.25, cz + sz * 0.002), wn(0, 0, sz), 0.8, 0.5, 0, rng.float(0.6, 1));
    }
  }
  // walls: scuffs at hip height, base grime, drips, handprints
  const walls = [
    { a: [o.x0, o.z0], b: [o.x1, o.z0], n: [0, 0, 1] }, { a: [o.x0, o.z1], b: [o.x1, o.z1], n: [0, 0, -1] },
    { a: [o.x0, o.z0], b: [o.x0, o.z1], n: [1, 0, 0] }, { a: [o.x1, o.z0], b: [o.x1, o.z1], n: [-1, 0, 0] },
  ];
  for (const w of walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const nrm = wn(...w.n);
    const at = (t, y) => wp(w.a[0] + (w.b[0] - w.a[0]) * t, y, w.a[1] + (w.b[1] - w.a[1]) * t);
    for (let t = rng.float(0.02, 0.1); t < 1; t += rng.float(1.2, 3.2) / len) D.add(DECAL.BASE_GRIME, at(t, 0.2), nrm, rng.float(1.2, 2.4), 0.45, 0, rng.float(0.5, 0.9));
    for (let k = 0; k < Math.ceil(len / 4); k++) D.add(DECAL.SCUFF, at(rng.float(0.05, 0.95), rng.float(0.45, 1.0)), nrm, rng.float(0.5, 1.4), rng.float(0.15, 0.3), 0, rng.float(0.5, 0.95));
    if (rng.chance(0.5)) D.add(DECAL.DRIPS, at(rng.float(0.1, 0.9), h - 0.5), nrm, rng.float(0.4, 0.9), 0.9, 0, rng.float(0.4, 0.8));
    if (rng.chance(0.35)) D.add(DECAL.WATER_LARGE, at(rng.float(0.1, 0.9), h - 0.35), nrm, rng.float(0.9, 1.6), rng.float(0.6, 1.0), 0, rng.float(0.5, 0.9));
    if (rng.chance(0.3)) D.add(DECAL.PEEL, at(rng.float(0.1, 0.9), rng.float(1.2, 2.2)), nrm, rng.float(0.3, 0.7), rng.float(0.3, 0.6), 0, 0.9);
  }
  // floor: traffic paths and stains
  for (const [x0, z0, x1, z1] of o.traffic || []) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ang = Math.atan2(z1 - z0, x1 - x0);
    for (let t = 0; t < len; t += 1.6) {
      const f = t / len;
      D.add(DECAL.DIRT_TRAIL, wp(x0 + (x1 - x0) * f, 0.001, z0 + (z1 - z0) * f), UP, 2.0, 1.1, -ang, rng.float(0.4, 0.8));
    }
  }
  for (const ws of o.ws || []) {
    if (rng.chance(0.35)) D.add(o.floorStains, ws.chair.clone().add(V(rng.float(-0.4, 0.4), 0.001, rng.float(-0.4, 0.4))), UP, rng.float(0.15, 0.4), rng.float(0.15, 0.4), rng.float(0, 6), rng.float(0.6, 1));
  }
  for (let k = 0; k < 6; k++) D.add(DECAL.GRIME, wp(rng.float(o.x0 + 0.5, o.x1 - 0.5), 0.001, rng.float(o.z0 + 0.5, o.z1 - 0.5)), UP, rng.float(0.6, 1.6), rng.float(0.6, 1.6), rng.float(0, 6), rng.float(0.4, 0.8));
}
