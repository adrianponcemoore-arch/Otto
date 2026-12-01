// Physical doors: hinged Rapier bodies inside static frames.
//  - tap interact  → shove (fast, loud: noise event + slam)
//  - hold interact → ease open / closed slowly (quiet)
//  - hold + drag   → Amnesia-style direct control with the look input
//  - fire doors self-close; locked doors rattle; vestibule "B" doors never open (portal side)

import * as THREE from 'three';
import { bevelBox, box, cylinder, matrix, mergeAll } from './geom.js';

const LEAF_T = 0.045, LEAF_H = 2.01;
let leafGeoCache = null;

function leafGeometries(w) {
  if (leafGeoCache && leafGeoCache.w === w) return leafGeoCache;
  const slab = bevelBox(w - 0.008, LEAF_H, LEAF_T, 0.004, 1);
  const kick = mergeAll([
    box(w - 0.06, 0.25, 0.0015, 'pz').translate(0, -LEAF_H / 2 + 0.135, LEAF_T / 2 + 0.0008),
    box(w - 0.06, 0.25, 0.0015, 'nz').translate(0, -LEAF_H / 2 + 0.135, -LEAF_T / 2 - 0.0008),
  ]);
  // lever handles on both faces (rose + lever)
  const lever = [];
  for (const s of [1, -1]) {
    lever.push(cylinder(0.026, 0.026, 0.012, 16).rotateX(Math.PI / 2).translate(w / 2 - 0.07, 0.0, s * (LEAF_T / 2 + 0.006)));
    lever.push(cylinder(0.009, 0.009, 0.05, 10).rotateX(Math.PI / 2).translate(w / 2 - 0.07, 0.0, s * (LEAF_T / 2 + 0.035)));
    lever.push(bevelBox(0.12, 0.018, 0.018, 0.007, 2).translate(w / 2 - 0.12, 0.0, s * (LEAF_T / 2 + 0.058)));
  }
  const hinges = [];
  for (const y of [-0.8, 0, 0.8]) hinges.push(cylinder(0.008, 0.008, 0.1, 8).translate(-w / 2 + 0.002, y, LEAF_T / 2 - 0.004));
  leafGeoCache = { w, slab, kick, lever: mergeAll(lever), hinges: mergeAll(hinges) };
  return leafGeoCache;
}

export class Doors {
  constructor({ scene, physics, world }) {
    this.scene = scene; this.physics = physics; this.world = world;
    this.list = [];
    this.grab = null;
    this.onNoise = null;   // (pos, loudness)
    this.onSound = null;   // (type, pos, intensity)
    this.now = 0;          // game time (s)
  }

  /**
   * Create a door leaf for an anchor in a module instance.
   * a: anchor (module-local values in a._local), opts: { locked, fake, fire, mat, open }
   */
  create(inst, a, opts = {}) {
    const L = a._local || a;
    const w = L.b - L.a;
    const geos = leafGeometries(w);
    const fire = opts.fire !== undefined ? opts.fire : !!L.fire;
    const matKey = opts.mat || L.mat || 'door_wood';
    const g = new THREE.Group();
    const mk = (geo, key) => { const m = new THREE.Mesh(geo, this.world.material(key, inst, 'probe')); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    mk(geos.slab, fire ? 'door_frame' : matKey);
    // all brushed-steel hardware in one mesh (kick plate, levers, hinges, closer arm, push bar)
    const steel = [geos.kick, geos.lever, geos.hinges];
    if (fire) {
      mk(bevelBox(0.28, 0.06, 0.07, 0.01, 1).translate(-w / 2 + 0.3, LEAF_H / 2 - 0.12, LEAF_T / 2 + 0.04), 'plastic_grey');
      steel.push(bevelBox(w - 0.2, 0.05, 0.06, 0.02, 2).translate(0, 0.0, -LEAF_T / 2 - 0.04));
    }
    mk(mergeAll(steel), 'brushed_steel');
    if (opts.glass || L.glass) {
      mk(box(0.12, 0.7, LEAF_T + 0.002).translate(w * 0.18, 0.3, 0), 'frosted');
    }
    // geometry in module space: the leaf sits in the middle of the wall body (fixed - ws*thick/2)
    const thick = L.thick || 0.12;
    const ws = L.ws || 1;
    const hingeAtA = (L.hinge || 'a') === 'a';
    const fixed = L.axis === 'x' ? L.z : L.x;
    const mid = fixed - ws * thick / 2;
    const y0 = (L.y || 0);
    const P = (t) => (L.axis === 'x' ? new THREE.Vector3(t, 0, mid) : new THREE.Vector3(mid, 0, t));
    const center = P((L.a + L.b) / 2); center.y = LEAF_H / 2 + 0.008 + y0;
    const hingeLocal = P(hingeAtA ? L.a + 0.004 : L.b - 0.004); hingeLocal.y = center.y;
    // leaf local +x must point from hinge along the leaf
    const along = L.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const u = along.clone().multiplyScalar(hingeAtA ? 1 : -1);
    const yawLocal = Math.atan2(-u.z, u.x);
    g.position.copy(center).applyMatrix4(inst.matrix);
    g.rotation.y = inst.rotY + yawLocal;
    g.updateMatrixWorld();
    const hingeWorld = hingeLocal.clone().applyMatrix4(inst.matrix);
    this.scene.add(g);
    // swing sign: +angle moves the tip toward t = (u.z, 0, -u.x); choose the sign that opens toward `open`
    const op = L.open || [0, 0, 1];
    const tdot = u.z * op[0] - u.x * op[2];
    const swing = tdot >= 0 ? 1 : -1;
    const rec = this.physics.addDoor(g, {
      hingePos: hingeWorld, half: [(w - 0.01) / 2, LEAF_H / 2, LEAF_T / 2], mass: fire ? 45 : 26,
      minAngle: swing > 0 ? 0 : -1.85, maxAngle: swing > 0 ? 1.85 : 0,
    });
    const door = {
      id: `${inst.name}:${L.id}`, inst, anchor: a, group: g, rec, w, hingeWorld,
      closedQuat: g.quaternion.clone(), swing,
      locked: !!opts.locked, fake: !!opts.fake || !!L.fake, fire, link: opts.link || null,
      target: null, rattle: 0, lastAngle: 0, slamCooldown: 0, onOpen: null,
    };
    if (door.locked || door.fake) rec.joint.setLimits(-0.002, 0.002);
    g.userData.door = door;
    g.traverse((m) => { m.userData.door = door; });
    this.list.push(door);
    if (opts.open) this.setAngle(door, opts.open);
    return door;
  }

  angle(door) {
    const q = door.group.quaternion.clone();
    const rel = door.closedQuat.clone().invert().multiply(q);
    const e = new THREE.Euler().setFromQuaternion(rel, 'YXZ');
    return e.y;
  }

  isClosed(door) { return Math.abs(this.angle(door)) < 0.05; }

  setAngle(door, ang) {
    // teleport the leaf to an angle about its hinge
    const q = door.closedQuat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang));
    const off = door.group.position.clone().sub(door.hingeWorld).applyQuaternion(door.group.quaternion.clone().invert());
    const p = door.hingeWorld.clone().add(off.applyQuaternion(q));
    door.rec.body.setTranslation(p, true);
    door.rec.body.setRotation(q, true);
    door.rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    door.rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    door.group.position.copy(p); door.group.quaternion.copy(q);
    door.rec.forceSync = true;
  }

  lock(door, on) {
    door.locked = on;
    if (on) door.rec.joint.setLimits(-0.002, 0.002);
    else { const s = this.limitsFor(door); door.rec.joint.setLimits(s[0], s[1]); }
  }
  limitsFor(door) { return door.swing > 0 ? [0, 1.85] : [-1.85, 0]; }

  /** Spin the leaf about its hinge (sets the matching linear velocity of the centre of mass). */
  spin(door, av) {
    const b = door.rec.body;
    const c = b.translation();
    const rx = c.x - door.hingeWorld.x, rz = c.z - door.hingeWorld.z;
    b.setAngvel({ x: 0, y: av, z: 0 }, true);
    b.setLinvel({ x: av * rz, y: 0, z: -av * rx }, true);
  }

  /** Push the leaf away from `from` with an impulse (tap) or motor velocity (slow). */
  push(door, from, mode) {
    if (door.locked || door.fake) {
      door.rattle = 0.35;
      this.onSound && this.onSound('locked', door.group.position.clone(), 1);
      this.onNoise && this.onNoise(door.group.position.clone(), 0.25);
      return false;
    }
    const ang = this.angle(door);
    const sw = this.limitsFor(door)[1] > 0 ? 1 : -1;
    // decide direction: if mostly open, close it; else open
    const opening = Math.abs(ang) < 0.9;
    const dir = opening ? sw : -sw;
    const body = door.rec.body;
    body.wakeUp();
    if (mode === 'fast') {
      this.spin(door, dir * 5.5);
      door.fastUntil = this.now + 0.9;
      this.onSound && this.onSound(opening ? 'doorFast' : 'doorSlam', door.group.position.clone(), 1);
      this.onNoise && this.onNoise(door.group.position.clone(), opening ? 0.8 : 1.0);
    } else {
      door.target = { vel: dir * 0.9, until: this.now + 0.25 };
      this.onSound && this.onSound('doorCreak', door.group.position.clone(), 0.5);
      this.onNoise && this.onNoise(door.group.position.clone(), 0.12);
    }
    if (opening && door.onOpen) door.onOpen(door);
    return true;
  }

  /** Continuous control while holding: velocity along the drag. */
  drive(door, vel) {
    if (door.locked || door.fake) return;
    door.target = { vel, until: this.now + 0.12 };
    door.rec.body.wakeUp();
  }

  update(dt) {
    this.now += dt;
    const now = this.now;
    for (const d of this.list) {
      if (d.rattle > 0) {
        d.rattle -= dt;
        const off = Math.sin(d.rattle * 90) * 0.004 * (d.rattle / 0.35);
        d.group.children[1].position.y = off;
      }
      if (d.locked || d.fake) continue;
      const body = d.rec.body;
      const ang = this.angle(d);
      if (d.target && now < d.target.until) {
        this.spin(d, d.target.vel);
      } else if (d.target) {
        d.target = null;
        this.spin(d, 0);
      } else if (d.fire && !body.isSleeping()) {
        // door closer: spring back toward closed
        if (Math.abs(ang) > 0.02 && !(d.fastUntil && now < d.fastUntil)) {
          const av = body.angvel();
          const want = -ang * 1.6;
          this.spin(d, av.y + (want - av.y) * Math.min(1, dt * 4));
        }
      }
      // slam detection: closing fast into the frame
      const rate = (ang - d.lastAngle) / Math.max(dt, 1e-4);
      if (Math.abs(ang) < 0.03 && Math.abs(d.lastAngle) > 0.03 && Math.abs(rate) > 2.2 && d.slamCooldown <= 0) {
        d.slamCooldown = 0.5;
        this.onSound && this.onSound('doorSlam', d.group.position.clone(), Math.min(1, Math.abs(rate) / 5));
        this.onNoise && this.onNoise(d.group.position.clone(), Math.min(1, Math.abs(rate) / 4));
      } else if (Math.abs(ang) < 0.03 && Math.abs(d.lastAngle) > 0.03 && d.slamCooldown <= 0) {
        d.slamCooldown = 0.5;
        this.onSound && this.onSound('doorLatch', d.group.position.clone(), 0.4);
      }
      d.slamCooldown -= dt;
      d.lastAngle = ang;
    }
  }

  /** Door whose leaf is hit by a ray (THREE.Raycaster over door groups). */
  pick(raycaster, maxDist = 2.0) {
    const hits = raycaster.intersectObjects(this.list.map((d) => d.group), true);
    for (const h of hits) if (h.distance <= maxDist && h.object.userData.door) return { door: h.object.userData.door, point: h.point, dist: h.distance };
    return null;
  }
}
