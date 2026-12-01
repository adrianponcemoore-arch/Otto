// The entity: AI state machine + procedural animation.
import * as THREE from 'three';
import { EntityRig, solveTwoBone, LEN } from './EntityRig.js';
import { createSurface, setProbeVolume } from '../core/Materials.js';
import { RNG, fbm1 } from '../core/rng.js';

export const S = { DORMANT: 'DORMANT', STALKING: 'STALKING', HUNTING: 'HUNTING', CHASE: 'CHASE', SEARCH: 'SEARCH' };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Entity {
  constructor(game) {
    this.g = game;
    this.rng = new RNG(game.seed).fork('entity');
    this.mat = createSurface({ colorLinear: [0.014, 0.013, 0.013], roughness: 0.7, sheen: [0.6, 0.6, 0.6], probes: null });
    this.mat.userData.ah.uMacro.value.set(0, 0, 0.3, 0);
    this.rig = new EntityRig(this.mat);
    this.group = this.rig.group;
    this.group.visible = false;
    game.scene.add(this.group);
    this.state = S.DORMANT;
    this.pos = V(0, -100, 0);
    this.heading = 0;
    this.vel = V();
    this.path = null; this.pathIdx = 0; this.repath = 0;
    this.timer = 0; this.stateTime = 0;
    this.aggro = 0;
    this.lastNoise = null; this.lastNoiseLoud = 0; this.lastNoiseTime = -100;
    this.lastSeen = null; this.lastSeenTime = -100;
    this.seenFor = 0; this.unseenFor = 0; this.wasSeen = false;
    this.flashHit = 0;
    this.searchSpots = []; this.checkTimer = 0;
    this.speed = 0;
    this.crouch = 0; this.hunch = 0.15; this.reach = 0;
    this.headTilt = 0; this.twitch = 0; this.twitchT = 2;
    this.feet = { L: { pos: V(), from: V(), to: V(), t: 1, planted: true }, R: { pos: V(), from: V(), to: V(), t: 1, planted: true } };
    this.nextFoot = 'L';
    this.armPhase = 0;
    this.time = 0;
    this.clickT = 3;
    this.killed = new Set();
    this.onStep = null; this.onCaught = null;
    this.frozen = false;
    this.observed = false;
    this.distToPlayer = 99;
    this.hidden = true;
  }

  // ------------------------------------------------------------------ placement
  place(p, faceTarget) {
    this.pos.copy(p);
    if (faceTarget) this.heading = Math.atan2(faceTarget.x - p.x, faceTarget.z - p.z);
    const fwd = V(Math.sin(this.heading), 0, Math.cos(this.heading)), right = V(fwd.z, 0, -fwd.x);
    for (const [k, s] of [['L', 1], ['R', -1]]) {
      const f = this.feet[k];
      f.pos.copy(p).addScaledVector(right, s * LEN.hipW * 1.2);
      f.from.copy(f.pos); f.to.copy(f.pos); f.t = 1; f.planted = true;
    }
    this.group.visible = true; this.hidden = false;
    this.vel.set(0, 0, 0);
    this._updateProbe(true);
  }
  vanish() {
    this.group.visible = false; this.hidden = true;
    this.pos.set(0, -100, 0);
    this.path = null;
    this._restoreLights(true);
  }

  setState(s) {
    if (this.state === s) return;
    this.prevState = this.state;
    this.state = s; this.stateTime = 0; this.path = null; this.timer = 0;
    if (this.g.onEntityState) this.g.onEntityState(s, this.prevState);
  }

  // ------------------------------------------------------------------ perception
  hear(pos, loud) {
    if (this.state === S.DORMANT || this.hidden && this.aggro < 2) return;
    const d = pos.distanceTo(this.pos);
    let reach = 4 + loud * 22;
    const dir = pos.clone().sub(this.pos).normalize();
    const hit = this.g.physics.raycast(this.pos.clone().add(V(0, 1.4, 0)), dir, Math.min(d, 25));
    if (hit && hit.toi < d - 0.5) reach *= 0.55; // walls muffle
    if (d < reach || this.hidden) {
      this.lastNoise = pos.clone(); this.lastNoiseLoud = loud; this.lastNoiseTime = this.time;
      if (this.state === S.STALKING && this.aggro >= 2 && loud > 0.35) this.setState(S.HUNTING);
    }
  }

  _headPos() { return this.pos.clone().add(V(0, 2.35 - this.crouch * 0.6, 0)); }

  _canSeePlayer() {
    const p = this.g.player;
    if (p.hiding) return false;
    const eye = this._headPos();
    const target = this.g.camera.position.clone();
    const to = target.clone().sub(eye);
    const d = to.length();
    const fwd = V(Math.sin(this.heading), 0, Math.cos(this.heading));
    const ang = fwd.dot(to.clone().setY(0).normalize());
    // light: flashlight on, or standing in a lit area
    const fl = this.g.flashlight;
    const lux = this.g.world.lightLevel(p.pos.clone().add(V(0, 1, 0)));
    let range = 3.2 + Math.min(10, lux / 8);
    if (fl.on && fl.level > 0.1) range = Math.max(range, 20);
    if (p.crouched) range *= 0.7;
    if (d > range) return false;
    if (ang < 0.25 && d > 2.2) return false; // ~150° cone, peripheral when very close
    const hit = this.g.physics.raycast(eye, to.normalize(), d - 0.3);
    return !hit;
  }

  _isObserved() {
    const cam = this.g.camera;
    if (this.hidden) return false;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const h of [2.3, 1.6, 0.9]) {
      const pt = this.pos.clone().add(V(0, h - this.crouch * 0.5, 0));
      if (!frustum.containsPoint(pt)) continue;
      const to = pt.clone().sub(cam.position); const d = to.length();
      const hit = this.g.physics.raycast(cam.position, to.normalize(), d - 0.2, this.g.player.char.col);
      if (!hit) return true;
    }
    return false;
  }

  _flashlightOnMe() {
    const fl = this.g.flashlight;
    if (!fl.on || fl.level < 0.2 || this.hidden) return false;
    const pt = this.pos.clone().add(V(0, 1.6, 0));
    const to = pt.clone().sub(fl.pos); const d = to.length();
    if (d > 16) return false;
    const cos = to.normalize().dot(fl.dir);
    if (cos < Math.cos(THREE.MathUtils.degToRad(20))) return false;
    return !this.g.physics.raycast(fl.pos, to, d - 0.3, this.g.player.char.col);
  }

  // ------------------------------------------------------------------ helpers
  _pathTo(target) {
    const nav = this.g.nav;
    if (!nav) return false;
    const p = nav.findPath(this.pos, target);
    if (!p || p.length < 2) { this.path = null; return false; }
    this.path = p; this.pathIdx = 1;
    return true;
  }

  _spawnUnobserved(rmin, rmax, needLOS = false) {
    const nav = this.g.nav; if (!nav) return false;
    const pp = this.g.player.pos;
    for (let i = 0; i < 30; i++) {
      const p = nav.randomNear(pp, rmin, rmax, this.rng);
      if (!p) continue;
      if (this.g.inSafeZone(p)) continue;
      // must be out of view at placement time
      const cam = this.g.camera;
      const to = p.clone().add(V(0, 1.6, 0)).sub(cam.position);
      const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
      const inView = to.clone().normalize().dot(dir) > Math.cos(THREE.MathUtils.degToRad(cam.fov * 0.75));
      const blocked = !!this.g.physics.raycast(cam.position, to.clone().normalize(), to.length() - 0.3, this.g.player.char.col);
      if (inView && !blocked) continue;
      if (needLOS && blocked) continue;
      this.place(p, pp);
      return true;
    }
    return false;
  }

  _followPath(dt, speed) {
    if (!this.path) { this.vel.multiplyScalar(0.9); return true; }
    const tgt = this.path[this.pathIdx];
    const to = tgt.clone().sub(this.pos).setY(0);
    const d = to.length();
    if (d < 0.35) { this.pathIdx++; if (this.pathIdx >= this.path.length) { this.path = null; return true; } return false; }
    to.normalize();
    // turn toward path with limited rate
    const want = Math.atan2(to.x, to.z);
    let dh = want - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += THREE.MathUtils.clamp(dh, -dt * 3.2, dt * 3.2);
    const align = Math.max(0.2, Math.cos(dh));
    this.vel.lerp(to.multiplyScalar(speed * align), 1 - Math.exp(-dt * 4));
    // shove closed doors along the way
    for (const door of this.g.doors.list) {
      if (door.locked || door.fake) continue;
      if (door.group.position.distanceTo(this.pos.clone().setY(door.group.position.y)) < 1.3 && this.g.doors.isClosed(door)) {
        if (!door._entityPush || this.time - door._entityPush > 1.2) { door._entityPush = this.time; this.g.doors.push(door, this.pos, this.state === S.CHASE ? 'fast' : 'slow'); }
      }
    }
    this.pos.addScaledVector(this.vel, dt);
    const c = this.g.nav.nearest(this.pos, 0.6);
    if (c) this.pos.y += (c.y - this.pos.y) * Math.min(1, dt * 8);
    return false;
  }

  _restoreLights(all = false) {
    for (const f of this.killed) {
      if (all || f.pos.distanceTo(this.pos) > 7) { f.kill = Math.max(0, f.kill - 0.02); if (f.kill <= 0) this.killed.delete(f); }
    }
  }

  _killLights(dt) {
    for (const f of this.g.world.fixtures.list) {
      if (f.gid === undefined) continue;
      const d = f.pos.distanceTo(this.pos);
      if (d < 4.5) {
        f.kill = Math.min(1, (f.kill || 0) + dt * (0.8 + Math.random() * 2) * (Math.random() < 0.3 ? -1 : 1) + dt * 1.2);
        if (f.kill > 0.95 && !f._buzzed) { f._buzzed = true; this.g.audio && this.g.audio.zap(f.pos); }
        this.killed.add(f);
      }
    }
    for (const f of this.killed) if (f.pos.distanceTo(this.pos) > 7) { f.kill = Math.max(0, f.kill - dt * 0.25); if (f.kill <= 0) { this.killed.delete(f); f._buzzed = false; } }
  }

  _updateProbe(force) {
    const inst = this.g.world.zoneAt(this.pos.clone().add(V(0, 1, 0)));
    if (!inst || !inst.bake) return;
    if (inst !== this._probeInst || force) { this._probeInst = inst; setProbeVolume(this.mat, inst.bake, inst.inverse, inst.idBases); this.mat.userData.ah.uIdSlot.value = inst.idSlot || 256; }
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    this.time += dt;
    this.stateTime += dt;
    const g = this.g, p = g.player;
    if (this.frozen) { this._animate(dt); return; }
    const playerPos = p.pos;
    this.distToPlayer = this.hidden ? 99 : this.pos.distanceTo(playerPos);
    this.observed = this._isObserved();
    const sees = !this.hidden && this._canSeePlayer();
    if (sees) { this.lastSeen = playerPos.clone(); this.lastSeenTime = this.time; }
    if (this.observed) { this.seenFor += dt; this.unseenFor = 0; this.wasSeen = true; } else { this.unseenFor += dt; this.seenFor = 0; }
    const lit = this._flashlightOnMe();
    this.flashHit = lit ? this.flashHit + dt : Math.max(0, this.flashHit - dt * 2);
    const safe = g.inSafeZone(playerPos);
    let speed = 0;

    switch (this.state) {
      case S.DORMANT:
        if (!this.hidden) this.vanish();
        break;

      case S.STALKING: {
        if (this.hidden) {
          this.timer -= dt;
          if (this.timer <= 0) {
            const ok = this._spawnUnobserved(this.aggro >= 1 ? 9 : 13, this.aggro >= 1 ? 17 : 22, true);
            this.wasSeen = false;
            this.timer = ok ? 0 : 3;
            this.appearT = this.time;
          }
          break;
        }
        // face the player, perfectly still
        const want = Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
        if (!this.observed) this.heading = want;
        if (this.flashHit > 0.5) {
          // the light finds it: the torch browns out and it is gone
          g.flashlight.flickerOut(0.35);
          setTimeout(() => this.vanish(), 120);
          this.timer = this.rng.float(25, 50);
          g.director && g.director.onSighting('flash');
          break;
        }
        if (this.wasSeen && this.unseenFor > 0.25) { this.vanish(); this.timer = this.rng.float(30, 70) / (1 + this.aggro * 0.4); g.director && g.director.onSighting('seen'); break; }
        // never seen yet: creep closer while unobserved
        if (!this.wasSeen && this.unseenFor > 7 && this.distToPlayer > 6) {
          const closer = playerPos.clone().lerp(this.pos, 0.62);
          const c = g.nav.nearest(closer, 2);
          if (c && !g.inSafeZone(c ? g.nav.center(c.ix, c.iz, c.y) : closer)) { this.place(g.nav.center(c.ix, c.iz, c.y), playerPos); this.unseenFor = 0; g.audio && g.audio.entityStep(this.pos, 0.6); }
        }
        if (this.distToPlayer < 4.5 && !this.observed) { this.vanish(); this.timer = this.rng.float(20, 40); }
        if (this.aggro >= 2 && sees && this.distToPlayer < 12 && !safe) this.setState(S.CHASE);
        break;
      }

      case S.HUNTING: {
        if (this.hidden) {
          if (!this._spawnUnobserved(14, 24, false)) break;
        }
        if (sees && !safe) { this.setState(S.CHASE); break; }
        this.repath -= dt;
        if (this.repath <= 0 || !this.path) {
          this.repath = 2.5;
          let target = this.lastNoise && this.time - this.lastNoiseTime < 25 ? this.lastNoise : null;
          if (!target) target = g.nav.randomNear(playerPos, 2, 9, this.rng) || playerPos;
          if (safe) target = g.nav.randomNear(this.pos, 3, 10, this.rng) || this.pos;
          this._pathTo(target);
        }
        speed = 1.15 + this.aggro * 0.12;
        const arrived = this._followPath(dt, speed);
        if (arrived && this.lastNoise && this.pos.distanceTo(this.lastNoise) < 1.5) { this.lastNoise = null; this.setState(S.SEARCH); }
        if (this.distToPlayer < 1.0 && !p.hiding) this._catch();
        this._killLights(dt * 0.35);
        break;
      }

      case S.CHASE: {
        if (safe) { this.setState(S.SEARCH); break; }
        this.repath -= dt;
        if (this.repath <= 0) { this.repath = 0.35; this._pathTo(sees ? playerPos : (this.lastSeen || playerPos)); }
        speed = 3.4 + this.aggro * 0.15;
        this._followPath(dt, speed);
        this._killLights(dt);
        if (this.distToPlayer < 1.05 && !p.hiding) this._catch();
        if (this.time - this.lastSeenTime > 3.5) this.setState(S.SEARCH);
        break;
      }

      case S.SEARCH: {
        if (sees && !safe) { this.setState(S.CHASE); break; }
        if (this.stateTime < dt * 1.5) {
          const center = this.lastSeen || this.lastNoise || playerPos;
          this.searchSpots = g.hiding.spotsNear(center, 9).slice(0, 3);
          this._pathTo(center);
          this.checkTimer = 0;
        }
        speed = 1.3;
        const arrived = this._followPath(dt, speed);
        if (arrived) {
          this.checkTimer += dt;
          this.crouch = Math.min(0.55, this.crouch + dt * 0.8);
          if (this.checkTimer > 0.6 && this.currentSpot) {
            if (g.hiding.isPlayerIn(this.currentSpot) && g.hiding.discoverChance(this) > this.rng.next()) { this._catch(); break; }
          }
          if (this.checkTimer > 2.6) {
            this.checkTimer = 0;
            this.crouch = 0;
            this.currentSpot = this.searchSpots.shift();
            if (this.currentSpot) this._pathTo(this.currentSpot.pos);
            else this.setState(this.aggro >= 2 ? S.HUNTING : S.STALKING);
          }
        }
        if (this.stateTime > 35) this.setState(this.aggro >= 3 ? S.HUNTING : S.DORMANT);
        this._killLights(dt * 0.3);
        break;
      }
    }
    if (this.state !== S.CHASE && this.state !== S.HUNTING && this.state !== S.SEARCH) this._restoreLights();
    this.speed = this.vel.length();
    if (this.state === S.STALKING || this.state === S.DORMANT) { this.vel.set(0, 0, 0); this.speed = 0; }
    // wet clicking when close / stalking
    this.clickT -= dt;
    if (!this.hidden && this.clickT <= 0) {
      this.clickT = this.rng.float(1.5, 5);
      if (this.distToPlayer < 14) g.audio && g.audio.entityClick(this._headPos(), 1 - this.distToPlayer / 16);
    }
    // a low growl now and then while it hunts or searches nearby
    this.growlT = (this.growlT === undefined ? 8 : this.growlT) - dt;
    if (!this.hidden && this.growlT <= 0 && (this.state === S.HUNTING || this.state === S.SEARCH) && this.distToPlayer < 16) {
      this.growlT = this.rng.float(9, 22);
      g.audio && g.audio.play('growl', { pos: this._headPos(), gain: 0.5 + (1 - this.distToPlayer / 16) * 0.6, rate: this.rng.float(0.85, 1.05), wet: 0.55, ref: 2.5, rolloff: 0.9 });
    }
    if (!this.hidden) { this._updateProbe(false); this._animate(dt); }
  }

  _catch() {
    if (this.caught) return;
    this.caught = true;
    this.onCaught && this.onCaught();
  }

  reset() { this.caught = false; this.vanish(); this.setState(S.DORMANT); this.lastNoise = null; this.lastSeen = null; }

  // ------------------------------------------------------------------ animation
  _animate(dt) {
    const t = this.time;
    const fwd = V(Math.sin(this.heading), 0, Math.cos(this.heading));
    const right = V(fwd.z, 0, -fwd.x);
    const moving = this.speed > 0.1;
    const chase = this.state === S.CHASE;
    // posture targets
    const hunchT = chase ? 0.55 : moving ? 0.32 : this.state === S.STALKING ? 0.06 : 0.2;
    this.hunch += (hunchT - this.hunch) * Math.min(1, dt * 2);
    this.reach += ((chase ? 1 : 0) - this.reach) * Math.min(1, dt * 2.5);
    // duck under low door heads / ceilings
    const headroom = this.g.physics.raycast(this.pos.clone().add(V(0, 1.6, 0)), V(0, 1, 0), 1.2);
    const needDuck = headroom ? THREE.MathUtils.clamp((2.62 - (1.6 + headroom.toi)) / 0.7, 0, 1) : 0;
    if (this.state !== S.SEARCH) this.crouch += (needDuck * 0.75 - this.crouch) * Math.min(1, dt * 4);
    // twitch / unnatural head tilt
    this.twitchT -= dt;
    if (this.twitchT <= 0) { this.twitchT = this.rng.float(0.6, 4); this.twitch = this.rng.float(-1, 1); }
    const tiltT = this.state === S.STALKING ? 0.55 + 0.15 * Math.sin(t * 0.3) : 0.1;
    this.headTilt += (tiltT * (this.twitch > 0 ? 1 : -1) - this.headTilt) * Math.min(1, dt * (Math.abs(this.twitch) > 0.8 ? 18 : 1.5));

    // ---- feet (world space, planted)
    const stride = chase ? 1.75 : 0.95;
    const stepTime = chase ? 0.24 : 0.62;
    const lift = chase ? 0.22 : 0.12;
    for (const k of ['L', 'R']) {
      const f = this.feet[k];
      if (!f.planted) {
        f.t += dt / stepTime;
        const e = Math.min(1, f.t);
        const s = e * e * (3 - 2 * e);
        f.pos.lerpVectors(f.from, f.to, s);
        f.pos.y = THREE.MathUtils.lerp(f.from.y, f.to.y, s) + Math.sin(Math.PI * e) * lift;
        if (e >= 1) { f.planted = true; f.pos.copy(f.to); this.g.audio && this.g.audio.entityStep(f.pos, chase ? 1 : 0.65); this.onStep && this.onStep(f.pos, chase); }
      }
    }
    const other = (k) => (k === 'L' ? 'R' : 'L');
    const k = this.nextFoot;
    const f = this.feet[k];
    const s = k === 'L' ? 1 : -1;
    const ideal = this.pos.clone().addScaledVector(right, s * LEN.hipW * 1.15).addScaledVector(this.vel, stepTime * 0.55);
    ideal.y = this.pos.y;
    if (f.planted && this.feet[other(k)].planted && (f.pos.distanceTo(ideal) > stride * 0.5 || (!moving && f.pos.distanceTo(ideal) > 0.25))) {
      f.planted = false; f.t = 0; f.from.copy(f.pos); f.to.copy(ideal).addScaledVector(this.vel.clone().normalize(), moving ? stride * 0.25 : 0);
      this.nextFoot = other(k);
    }

    // ---- body in group-local space
    this.group.position.copy(this.pos);
    this.group.rotation.set(0, this.heading, 0);
    this.group.updateMatrixWorld(true);
    const inv = this.group.matrixWorld.clone().invert();
    const J = {};
    const legLen = LEN.thigh + LEN.shin;
    const bothFeetSpread = this.feet.L.pos.distanceTo(this.feet.R.pos);
    const hipsY = legLen * 0.97 + 0.05 - this.crouch * 0.55 - Math.max(0, bothFeetSpread - 0.35) * 0.22 + Math.sin(t * 1.3) * 0.004;
    J.hips = V(0, hipsY, 0);
    const sway = moving ? Math.sin((this.feet.L.planted ? 1 : -1) * 0.5) * 0.02 : 0;
    J.hips.x += sway;
    // spine chain with hunch distributed + breathing-less stillness
    const talk = this.talk || 0;
    const lean = this.hunch + this.crouch * 0.4 + talk * 0.12;
    const segs = [['spine1', LEN.pelvis, 0.15], ['spine2', LEN.spine1, 0.3], ['chest', LEN.spine2, 0.35], ['neck', LEN.chest, 0.4]];
    let cur = J.hips.clone(), ang = 0;
    for (const [name, len, w] of segs) {
      ang += lean * w;
      cur = cur.clone().add(V(0, Math.cos(ang) * len, Math.sin(ang) * len));
      J[name] = cur;
    }
    // neck + head aim at the player (local), with the unnatural tilt
    const look = this.g.camera.position.clone().applyMatrix4(inv);
    const neckDir = look.clone().sub(J.neck).normalize();
    neckDir.y = THREE.MathUtils.clamp(neckDir.y, -0.6, 0.6);
    if (neckDir.z < 0.2) { neckDir.z = 0.2; }
    neckDir.normalize();
    const tiltV = V(this.headTilt * 0.35 + Math.sin(t * 31) * talk * 0.06, Math.sin(t * 23) * talk * 0.04, 0);
    J.head = J.neck.clone().add(V(0, 1, 0).lerp(neckDir, 0.35).add(tiltV).normalize().multiplyScalar(LEN.neck));
    J.headTip = J.head.clone().add(V(0, 1, 0).lerp(neckDir, 0.55).add(tiltV.clone().multiplyScalar(1.6)).normalize().multiplyScalar(LEN.head));
    // arms
    this.armPhase += dt * (moving ? this.speed / stride * Math.PI : 0.4);
    for (const [kk, sd] of [['L', 1], ['R', -1]]) {
      const sh = J.neck.clone().add(V(sd * 0.03, -0.05, 0));
      J['clav' + kk] = sh;
      const up = sh.clone().add(V(sd * LEN.clav, -0.06, -0.02));
      J['upper' + kk] = up;
      const swing = (moving ? Math.sin(this.armPhase + (kk === 'L' ? 0 : Math.PI)) * (chase ? 0.75 : 0.35) : 0) + fbm1(t * 0.4, kk === 'L' ? 3 : 7) * 0.08 - 0.04;
      // hanging arm, swinging fore/aft; reaching forward in a chase
      const dirUpper = V(sd * 0.05, -1, swing * 0.9 + 0.05).normalize().lerp(V(sd * 0.1, -0.35, 1), this.reach * 0.7).normalize();
      const elbow = up.clone().addScaledVector(dirUpper, LEN.upper);
      const bend = 0.18 + this.reach * 0.45 + Math.max(0, swing) * 0.3;
      const dirFore = dirUpper.clone().add(V(-sd * 0.05, bend * 0.5, bend)).normalize();
      const wrist = elbow.clone().addScaledVector(dirFore, LEN.fore);
      J['fore' + kk] = elbow; J['hand' + kk] = wrist;
      const fingerDir = dirFore.clone().add(V(0, -0.2, 0.15 * Math.sin(t * 0.7 + sd))).normalize();
      J['finger' + kk] = wrist.clone().addScaledVector(fingerDir, LEN.hand);
      J['fingerTip' + kk] = J['finger' + kk].clone().addScaledVector(fingerDir.clone().add(V(0, -0.15, 0.25)).normalize(), LEN.finger);
    }
    // legs with two-bone IK to the planted feet
    for (const [kk, sd] of [['L', 1], ['R', -1]]) {
      J['hip' + kk] = J.hips.clone();
      const thighStart = J.hips.clone().add(V(sd * LEN.hipW, -0.02, 0));
      J['thigh' + kk] = thighStart;
      const footLocal = this.feet[kk].pos.clone().applyMatrix4(inv).add(V(0, 0.06, -0.05));
      const { mid, end } = solveTwoBone(thighStart, footLocal, LEN.thigh, LEN.shin, V(sd * 0.15, 0.2, 1));
      J['shin' + kk] = mid; J['foot' + kk] = end;
      J['toe' + kk] = end.clone().add(V(0, -0.04, LEN.foot));
    }
    this.rig.pose(J, V(0, 0, 1));
    this.joints = J;
  }
}
