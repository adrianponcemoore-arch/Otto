// First-person player: Rapier kinematic character controller + a camera rig that
// moves like a human body carrying a phone: weighted look with inertia, head-bob
// locked to footstep cadence, breathing motion when still, involuntary handheld
// sway, running shake, crouch dips, FOV narrowing when scared.

import * as THREE from 'three';
import { fbm1 } from '../core/rng.js';
import { GROUP_STATIC, GROUP_DYNAMIC, GROUP_DOOR } from '../core/Physics.js';

const EYE_STAND = 1.62, EYE_CROUCH = 0.98;
const WALK = 1.45, RUN = 3.75, CROUCH = 0.72;

export class Player {
  constructor({ physics, camera, input }) {
    this.physics = physics;
    this.camera = camera;
    this.input = input;
    this.yaw = 0; this.pitch = 0;
    this.yawVel = 0; this.pitchVel = 0;
    this.smoothYaw = 0; this.smoothPitch = 0;
    this.vel = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.crouched = false;
    this.crouchAmt = 0;
    this.eye = EYE_STAND;
    this.stepPhase = 0;
    this.lastStepSide = 0;
    this.onStep = null;      // callback({ speed, running, crouched, pos })
    this.onLand = null;
    this.fear = 0;
    this.breathHeld = false;
    this.locked = false;     // hiding / cutscene
    this.lookLocked = false;
    this.lookLimits = null;  // { yawCenter, yawRange, pitchMin, pitchMax } while hiding
    this.time = 0;
    this.baseFov = 72;
    this.fovKick = 0;
    this.shake = 0;
    this.speed = 0;
    this.running = false;
    this.grounded = true;
    this.fallVel = 0;
    this.camOffset = new THREE.Vector3();
    this.rollAmt = 0;
    this.exertion = 0;       // 0..1 builds while running
    this.sluggish = 0;       // fear-driven control sluggishness
    this.forcedLook = null;  // { target: Vector3, strength }
  }

  spawn(pos, yaw = 0) {
    this.pos.copy(pos);
    this.yaw = this.smoothYaw = yaw;
    this.pitch = this.smoothPitch = 0;
    if (!this.char) this.char = this.physics.createCharacter(pos);
    this.char.body.setTranslation({ x: pos.x, y: pos.y + this.char.halfHeight + this.char.radius, z: pos.z }, true);
    this.char.body.setNextKinematicTranslation({ x: pos.x, y: pos.y + this.char.halfHeight + this.char.radius, z: pos.z });
    this.vel.set(0, 0, 0);
  }

  teleport(pos, yawDelta = 0) {
    this.pos.copy(pos);
    const y = pos.y + (this.crouched ? 0.35 : this.char.halfHeight) + this.char.radius;
    this.char.body.setTranslation({ x: pos.x, y, z: pos.z }, true);
    this.char.body.setNextKinematicTranslation({ x: pos.x, y, z: pos.z });
    this.yaw += yawDelta; this.smoothYaw += yawDelta;
    this.vel.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawDelta);
  }

  get forward() { return new THREE.Vector3(-Math.sin(this.smoothYaw), 0, -Math.cos(this.smoothYaw)); }

  setCrouch(on) {
    if (on === this.crouched) return;
    if (!on) {
      // headroom check before standing up
      const t = this.char.body.translation();
      const hit = this.physics.raycast({ x: t.x, y: t.y + 0.2, z: t.z }, { x: 0, y: 1, z: 0 }, 1.05, this.char.col, GROUP_STATIC | GROUP_DYNAMIC | GROUP_DOOR);
      if (hit) return;
    }
    this.crouched = on;
    const hh = on ? 0.3 : 0.62;
    this.char.col.setHalfHeight(hh);
    const t = this.char.body.translation();
    const dy = on ? -(0.62 - 0.3) : (0.62 - 0.3);
    this.char.body.setTranslation({ x: t.x, y: t.y + dy, z: t.z }, true);
    this.char.halfHeightNow = hh;
  }

  update(dt) {
    this.time += dt;
    const s = this.input.state;
    // ---- look with weight (inertia) and fear sluggishness
    const sens = 1 - this.sluggish * 0.35;
    if (!this.lookLocked) {
      this.yaw -= s.lookX * sens;
      this.pitch -= s.lookY * sens;
    }
    if (this.forcedLook) {
      const d = this.forcedLook.target.clone().sub(this.camera.position);
      const ty = Math.atan2(-d.x, -d.z), tp = Math.atan2(d.y, Math.hypot(d.x, d.z));
      let dy = ty - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * Math.min(1, dt * this.forcedLook.strength);
      this.pitch += (tp - this.pitch) * Math.min(1, dt * this.forcedLook.strength);
    }
    if (this.lookLimits) {
      const L = this.lookLimits;
      let d = this.yaw - L.yawCenter; d = Math.atan2(Math.sin(d), Math.cos(d));
      d = Math.max(-L.yawRange, Math.min(L.yawRange, d));
      this.yaw = L.yawCenter + d;
      this.pitch = Math.max(L.pitchMin, Math.min(L.pitchMax, this.pitch));
    }
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));
    const lookK = 1 - Math.exp(-dt * (22 - this.sluggish * 12));
    let dyaw = this.yaw - this.smoothYaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const prevSmoothYaw = this.smoothYaw;
    this.smoothYaw += dyaw * lookK;
    this.smoothPitch += (this.pitch - this.smoothPitch) * lookK;
    const turnRate = (this.smoothYaw - prevSmoothYaw) / Math.max(dt, 1e-4);

    // ---- movement
    let wantX = 0, wantZ = 0;
    if (!this.locked) { wantX = s.moveX; wantZ = s.moveY; }
    const mag = Math.min(1, Math.hypot(wantX, wantZ));
    this.running = s.run && mag > 0.3 && !this.crouched && wantZ > -0.2;
    const maxSpeed = (this.crouched ? CROUCH : this.running ? RUN : WALK) * (1 - this.sluggish * 0.12);
    const fwd = new THREE.Vector3(-Math.sin(this.smoothYaw), 0, -Math.cos(this.smoothYaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const target = new THREE.Vector3().addScaledVector(fwd, wantZ).addScaledVector(right, wantX);
    if (target.lengthSq() > 1) target.normalize();
    target.multiplyScalar(maxSpeed);
    const accel = (target.lengthSq() > this.vel.lengthSq() ? 7.5 : 10) * (1 - this.sluggish * 0.35);
    const k = 1 - Math.exp(-dt * accel);
    this.vel.x += (target.x - this.vel.x) * k;
    this.vel.z += (target.z - this.vel.z) * k;

    // crouch toggle
    if (s.crouchToggle && !this.locked) this.setCrouch(!this.crouched);

    // gravity + character controller
    this.fallVel = this.grounded ? -0.5 : Math.max(-20, this.fallVel - 9.81 * dt);
    const desired = { x: this.vel.x * dt, y: this.fallVel * dt, z: this.vel.z * dt };
    const gn = this.groundN;
    if (this.grounded && gn && gn.y > 0.55 && gn.y < 0.995) {
      // on stairs / ramps: walk along the surface at your normal pace (the
      // controller would otherwise shave off the uphill part of every step)…
      const d = Math.hypot(desired.x, desired.z);
      let px = desired.x, py = 0, pz = desired.z;
      if (d > 1e-6) {
        const dot = px * gn.x + pz * gn.z;
        px -= dot * gn.x; py = -dot * gn.y; pz -= dot * gn.z;
        const l = Math.hypot(px, py, pz) || 1;
        px *= d / l; py *= d / l; pz *= d / l;
      }
      // …and stick to it along its normal: a straight-down push slides you
      // back downhill and pins you on the bottom step when walking slowly
      const stick = 0.5 * dt;
      desired.x = px - gn.x * stick; desired.y = py - gn.y * stick; desired.z = pz - gn.z * stick;
      this._intent = { x: px, z: pz };
    } else this._intent = { x: desired.x, z: desired.z };
    if (this.char && !this.frozen) {
      const { ctrl, col, body } = this.char;
      ctrl.computeColliderMovement(col, desired, this.physics.R.QueryFilterFlags.EXCLUDE_SENSORS, undefined);
      const mv = ctrl.computedMovement();
      // remember the slope we're standing on for next frame
      this.groundN = null;
      for (let i = 0, n = ctrl.numComputedCollisions(); i < n; i++) {
        const c = ctrl.computedCollision(i); const nn = c && c.normal1;
        if (nn && nn.y > 0.55 && (!this.groundN || nn.y > this.groundN.y)) this.groundN = { x: nn.x, y: nn.y, z: nn.z };
      }
      const wasGrounded = this.grounded;
      this.grounded = ctrl.computedGrounded();
      if (!wasGrounded && this.grounded && this.fallVel < -3 && this.onLand) this.onLand(-this.fallVel);
      const t = body.translation();
      const nt = { x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z };
      body.setNextKinematicTranslation(nt);
      // walking into a wall kills speed (no bobbing against it) and sliding along
      // one keeps the sliding part — but only what the walls actually took away
      // from the planned step counts, so climbing doesn't compound into a crawl
      if (dt > 1e-3) {
        const dh = Math.hypot(this._intent.x, this._intent.z), mh = Math.hypot(mv.x, mv.z);
        const sp = Math.hypot(this.vel.x, this.vel.z) * (dh > 1e-6 ? Math.min(1, mh / dh) : 1);
        const tx = mh > 1e-6 ? mv.x / mh * sp : 0, tz = mh > 1e-6 ? mv.z / mh * sp : 0;
        this.vel.x = tx * 0.98 + this.vel.x * 0.02; this.vel.z = tz * 0.98 + this.vel.z * 0.02;
      }
      const hh = this.char.halfHeightNow !== undefined ? this.char.halfHeightNow : this.char.halfHeight;
      this.pos.set(nt.x, nt.y - hh - this.char.radius, nt.z);
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.exertion = Math.max(0, Math.min(1, this.exertion + (this.running ? dt / 9 : -dt / 14)));

    // ---- head-bob locked to stride
    const stride = this.crouched ? 0.55 : this.running ? 1.45 : 0.78; // metres per step
    const prevPhase = this.stepPhase;
    if (this.speed > 0.15 && this.grounded) this.stepPhase += (this.speed / stride) * Math.PI * dt;
    else this.stepPhase += (Math.round(this.stepPhase / Math.PI) * Math.PI - this.stepPhase) * Math.min(1, dt * 6);
    if (Math.floor(prevPhase / Math.PI) !== Math.floor(this.stepPhase / Math.PI) && this.speed > 0.15 && this.onStep) {
      this.lastStepSide = 1 - this.lastStepSide;
      this.onStep({ speed: this.speed, running: this.running, crouched: this.crouched, pos: this.pos.clone(), side: this.lastStepSide });
    }
    const bobAmp = (this.crouched ? 0.012 : this.running ? 0.055 : 0.028) * Math.min(1, this.speed / 1.2);
    const bobY = -Math.abs(Math.sin(this.stepPhase)) * bobAmp + bobAmp * 0.5;
    const bobX = Math.cos(this.stepPhase) * bobAmp * 0.55;

    // ---- crouch height transition
    this.crouchAmt += ((this.crouched ? 1 : 0) - this.crouchAmt) * Math.min(1, dt * 7);
    const eye = THREE.MathUtils.lerp(EYE_STAND, EYE_CROUCH, this.crouchAmt) + (this.eyeOffset || 0);

    // ---- breathing + handheld sway
    const breathRate = 0.22 + this.exertion * 0.35 + this.fear * 0.25;
    this.breathPhase = (this.breathPhase || 0) + dt * breathRate * Math.PI * 2;
    const breathAmp = this.breathHeld ? 0.0006 : (0.0035 + this.exertion * 0.006 + this.fear * 0.003);
    const breathY = Math.sin(this.breathPhase) * breathAmp * (this.speed < 0.3 ? 1 : 0.4);
    const t = this.time;
    const swayAmt = 0.0045 + this.fear * 0.006 + this.exertion * 0.004 + (this.breathHeld ? 0.002 : 0);
    const swayYaw = (fbm1(t * 0.35, 11) - 0.5) * swayAmt * 2.2;
    const swayPitch = (fbm1(t * 0.31, 23) - 0.5) * swayAmt * 1.8 + breathY * 1.2;
    const swayRoll = (fbm1(t * 0.27, 37) - 0.5) * swayAmt * 1.6;
    // running / impact shake
    const shakeAmt = (this.running ? 0.006 * Math.min(1, this.speed / RUN) : 0) + this.shake;
    const shY = (fbm1(t * 9.0, 51) - 0.5) * shakeAmt, shX = (fbm1(t * 8.3, 61) - 0.5) * shakeAmt;
    this.shake = Math.max(0, this.shake - dt * 0.6);
    // roll into turns and strafes
    const rollTarget = THREE.MathUtils.clamp(-turnRate * 0.012 + -(this.vel.dot(right)) * 0.006, -0.05, 0.05);
    this.rollAmt += (rollTarget - this.rollAmt) * Math.min(1, dt * 4);

    const cam = this.camera;
    const camPos = new THREE.Vector3(this.pos.x, this.pos.y + eye + bobY + breathY, this.pos.z);
    camPos.addScaledVector(right, bobX + shX);
    camPos.y += shY;
    if (this.camOverride) camPos.copy(this.camOverride);
    cam.position.copy(camPos);
    cam.rotation.set(0, 0, 0);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.smoothYaw + swayYaw;
    cam.rotation.x = this.smoothPitch + swayPitch + Math.cos(this.stepPhase * 2) * bobAmp * 0.12;
    cam.rotation.z = this.rollAmt + swayRoll + Math.sin(this.stepPhase) * bobAmp * 0.18;

    // ---- FOV: narrows with fear, widens slightly when sprinting
    const fov = this.baseFov - this.fear * 7 + (this.running ? 2.5 : 0) + this.fovKick;
    this.fovKick *= Math.exp(-dt * 3);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 2.5); cam.updateProjectionMatrix(); }
  }
}
