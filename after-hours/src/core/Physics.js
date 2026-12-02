// Rapier physics: static architecture colliders, the player's kinematic character
// controller, hinged doors and loose dynamic props with real masses / friction.
// Contact-force events are turned into noise (knocked-over objects are loud).

import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export const GROUP_STATIC = 0x0001, GROUP_PLAYER = 0x0002, GROUP_DYNAMIC = 0x0004, GROUP_DOOR = 0x0008, GROUP_ENTITY = 0x0010;
const groups = (member, filter) => (member << 16) | filter;

export class Physics {
  async init() {
    await RAPIER.init();
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.events = new RAPIER.EventQueue(true);
    this.bodies = [];      // { body, mesh, offset, onImpact }
    this.handleMap = new Map();
    this.acc = 0;
    this.impactListeners = [];
  }

  addStaticBox(min, max, matrix = null, tag = null) {
    const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
    if (hx <= 0.001 || hy <= 0.001 || hz <= 0.001) return null;
    const c = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const q = new THREE.Quaternion();
    if (matrix) {
      c.applyMatrix4(matrix);
      q.setFromRotationMatrix(matrix);
    }
    const desc = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(c.x, c.y, c.z).setRotation(q)
      .setCollisionGroups(groups(GROUP_STATIC, 0xffff)).setFriction(0.8);
    const col = this.world.createCollider(desc);
    if (tag) col.userTag = tag;
    return col;
  }

  /** Upright cylinder (round fountains, planter pots): you stop at the curve, not an invisible square corner. */
  addStaticCylinder(center, radius, halfHeight, matrix = null, tag = null) {
    if (radius <= 0.01 || halfHeight <= 0.005) return null;
    const c = new THREE.Vector3(...center), q = new THREE.Quaternion();
    if (matrix) { c.applyMatrix4(matrix); q.setFromRotationMatrix(matrix); }
    const desc = this.R.ColliderDesc.cylinder(halfHeight, radius).setTranslation(c.x, c.y, c.z).setRotation(q)
      .setCollisionGroups(groups(GROUP_STATIC, 0xffff)).setFriction(0.8);
    const col = this.world.createCollider(desc);
    if (tag) col.userTag = tag;
    return col;
  }

  addStaticOBB(center, half, quat, matrix = null) {
    const c = new THREE.Vector3(...center), q = new THREE.Quaternion(...quat);
    if (matrix) { c.applyMatrix4(matrix); q.premultiply(new THREE.Quaternion().setFromRotationMatrix(matrix)); }
    const desc = this.R.ColliderDesc.cuboid(...half).setTranslation(c.x, c.y, c.z).setRotation(q)
      .setCollisionGroups(groups(GROUP_STATIC, 0xffff)).setFriction(0.8);
    return this.world.createCollider(desc);
  }

  addStaticTrimesh(positions, matrix = null) {
    const p = new Float32Array(positions);
    if (matrix) {
      const v = new THREE.Vector3();
      for (let i = 0; i < p.length; i += 3) { v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(matrix); p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z; }
    }
    const idx = new Uint32Array(p.length / 3).map((_, i) => i);
    return this.world.createCollider(this.R.ColliderDesc.trimesh(p, idx).setCollisionGroups(groups(GROUP_STATIC, 0xffff)));
  }

  /** Player capsule + kinematic character controller. */
  createCharacter(pos, radius = 0.28, halfHeight = 0.62) {
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + halfHeight + radius, pos.z));
    const col = this.world.createCollider(
      this.R.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(groups(GROUP_PLAYER, GROUP_STATIC | GROUP_DYNAMIC | GROUP_DOOR)),
      body,
    );
    const ctrl = this.world.createCharacterController(0.02);
    ctrl.setUp({ x: 0, y: 1, z: 0 });
    ctrl.setMaxSlopeClimbAngle(50 * Math.PI / 180);
    ctrl.setMinSlopeSlideAngle(60 * Math.PI / 180);
    ctrl.enableAutostep(0.22, 0.12, false);
    ctrl.enableSnapToGround(0.3);
    ctrl.setApplyImpulsesToDynamicBodies(true);
    ctrl.setCharacterMass(75);
    return { body, col, ctrl, radius, halfHeight };
  }

  /** Dynamic body from compound cuboids [{half:[..], offset:[..]}]; mesh is synced each frame. */
  addDynamic(mesh, shapes, { mass = 5, friction = 0.6, restitution = 0.05, linearDamping = 0.05, angularDamping = 0.3, ccd = false, sleeping = true, onImpact = null, noise = 1 } = {}) {
    const p = mesh.position, q = mesh.quaternion;
    const desc = this.R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q)
      .setLinearDamping(linearDamping).setAngularDamping(angularDamping).setCcdEnabled(ccd);
    if (sleeping) desc.setSleeping(true);
    const body = this.world.createRigidBody(desc);
    let vol = 0;
    for (const s of shapes) vol += s.half[0] * s.half[1] * s.half[2] * 8;
    for (const s of shapes) {
      const v = s.half[0] * s.half[1] * s.half[2] * 8;
      const cd = (s.type === 'cyl' ? this.R.ColliderDesc.cylinder(s.half[1], s.half[0]) : this.R.ColliderDesc.cuboid(...s.half))
        .setTranslation(...(s.offset || [0, 0, 0]))
        .setMass(mass * v / vol).setFriction(friction).setRestitution(restitution)
        .setCollisionGroups(groups(GROUP_DYNAMIC, 0xffff))
        .setActiveEvents(this.R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(mass * 18);
      const col = this.world.createCollider(cd, body);
      this.handleMap.set(col.handle, { body, mesh, noise });
    }
    const rec = { body, mesh, onImpact, mass, noise };
    this.bodies.push(rec);
    return rec;
  }

  /** Hinged door: dynamic slab + revolute joint to a fixed anchor. */
  addDoor(mesh, { hingePos, half, mass = 28, axisSign = 1, minAngle, maxAngle, closer = 0 }) {
    const p = mesh.position, q = mesh.quaternion;
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q)
      .setAngularDamping(1.1).setLinearDamping(0.2).setCanSleep(true));
    const col = this.world.createCollider(this.R.ColliderDesc.cuboid(...half).setMass(mass).setFriction(0.4)
      .setCollisionGroups(groups(GROUP_DOOR, GROUP_PLAYER | GROUP_DYNAMIC | GROUP_ENTITY))
      .setActiveEvents(this.R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(400), body);
    // anchor shares the leaf's rotation so joint limits are relative to the closed pose
    const anchorBody = this.world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(hingePos.x, hingePos.y, hingePos.z).setRotation(q));
    const local = new THREE.Vector3().subVectors(hingePos, p).applyQuaternion(q.clone().invert());
    const params = this.R.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: local.x, y: local.y, z: local.z }, { x: 0, y: 1, z: 0 });
    void q;
    const joint = this.world.createImpulseJoint(params, anchorBody, body, true);
    joint.setLimits(minAngle, maxAngle);
    joint.configureMotorModel(this.R.MotorModel.ForceBased);
    this.handleMap.set(col.handle, { body, mesh, noise: 1.5, door: true });
    const rec = { body, mesh, joint, anchorBody, door: true, closer, axisSign };
    this.bodies.push(rec);
    return rec;
  }

  remove(rec) {
    const i = this.bodies.indexOf(rec);
    if (i >= 0) this.bodies.splice(i, 1);
    if (rec.joint) this.world.removeImpulseJoint(rec.joint, true);
    if (rec.anchorBody) this.world.removeRigidBody(rec.anchorBody);
    this.world.removeRigidBody(rec.body);
  }

  onImpact(fn) { this.impactListeners.push(fn); }

  step(dt) {
    this.acc = Math.max(0, this.acc + Math.max(0, Math.min(dt, 0.1)));
    let steps = 0;
    while (this.acc >= this.world.timestep && steps < 3) {
      this.world.step(this.events);
      this.acc -= this.world.timestep;
      steps++;
    }
    if (steps === 0) return;
    this.events.drainContactForceEvents((ev) => {
      const a = this.handleMap.get(ev.collider1()), b = this.handleMap.get(ev.collider2());
      const rec = a || b;
      if (!rec) return;
      const f = ev.totalForceMagnitude();
      const t = rec.body.translation();
      for (const fn of this.impactListeners) fn({ pos: new THREE.Vector3(t.x, t.y, t.z), force: f, rec, door: !!rec.door });
    });
    for (const r of this.bodies) {
      if (r.body.isSleeping() && !r.forceSync) continue;
      const t = r.body.translation(), q = r.body.rotation();
      r.mesh.position.set(t.x, t.y, t.z);
      r.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      r.forceSync = false;
    }
  }

  /** Ray cast against everything except the player; returns { point, normal, collider, toi } or null. */
  raycast(origin, dir, maxDist, excludeCollider = null, filterGroups = 0xffff & ~GROUP_PLAYER) {
    const ray = new this.R.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, groups(0xffff, filterGroups), excludeCollider || undefined);
    if (!hit) return null;
    const toi = hit.timeOfImpact !== undefined ? hit.timeOfImpact : hit.toi;
    return {
      toi, collider: hit.collider,
      point: new THREE.Vector3(origin.x + dir.x * toi, origin.y + dir.y * toi, origin.z + dir.z * toi),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    };
  }
}
