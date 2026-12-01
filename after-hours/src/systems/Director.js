// AnomalyDirector: paces dread like a horror version of an AI director.
// Inputs: time since the last event, fear, progress (keycards), where the player is.
//  phase 0 (first ~5 min, no cards): no threat, only wrongness and long silences
//  phase 1 (1-2 cards): the entity is only seen at a distance; anomalies begin
//  phase 2 (3-4 cards): hunting and chases; the layout shifts more
//  phase 3 (5 cards): lights failing, the corridor stretches, final chase to the lobby
import * as THREE from 'three';
import { S } from '../entity/Entity.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Director {
  constructor(game) {
    this.g = game;
    this.rng = game.rng.fork('director');
    this.t = 0;
    this.lastEvent = -40;
    this.lastScare = -999;
    this.jumpScares = 0;
    this.phase = 0;
    this.cards = 0;
    this.huntCycle = 0;
    this.falseSecurityDone = false;
    this.scripted = this.rng.shuffle(['corridorLights', 'phone', 'frosted', 'elevator', 'echo']);
    this.scriptDone = new Set();
    this.active = null;    // running scripted scare
    this.echo = null;
    this.sightings = 0;
  }

  // ------------------------------------------------------------------ hooks
  onKeycard(n) {
    this.cards = n;
    this.g.fear.spike(0.1);
    if (n >= 1 && this.phase < 1) this.setPhase(1);
    if (n >= 3 && this.phase < 2) this.setPhase(2);
    if (n >= 5) this.setPhase(3);
    this.g.level.setStretch(n >= 5 ? 8 : n >= 3 ? 4 : 2);
  }
  onNote(n, total) { if (n === total) this.g.ui.toast('you know everything now', 3500); }
  onSighting() { this.sightings++; this.lastEvent = this.t; this.g.fear.spike(0.25); }

  setPhase(p) {
    this.phase = p;
    const e = this.g.entity;
    e.aggro = p;
    if (p === 1) { e.setState(S.STALKING); e.timer = 8; }
    if (p === 2) { e.setState(S.STALKING); e.timer = 4; this.huntCycle = 50; }
    if (p === 3) { e.setState(S.HUNTING); this.failLights = 0; }
  }

  // ------------------------------------------------------------------ helpers
  playerZone() { const z = this.g.world.zoneAt(this.g.player.pos.clone().add(V(0, 1, 0))); return z ? z.zone.name : null; }
  inView(pos, margin = 1) {
    const cam = this.g.camera;
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const sph = new THREE.Sphere(pos, margin);
    if (!fr.intersectsSphere(sph)) return false;
    const to = pos.clone().sub(cam.position); const d = to.length();
    return !this.g.physics.raycast(cam.position, to.normalize(), d - margin, this.g.player.char.col);
  }
  farPointInZone(minD = 14) {
    const p = this.g.player.pos;
    return this.g.nav ? this.g.nav.randomNear(p, minD, minD + 14, this.rng) : null;
  }

  // ------------------------------------------------------------------ main
  update(dt) {
    const g = this.g;
    this.t += dt;
    const p = g.player, e = g.entity;
    const safe = g.inSafeZone(p.pos);
    if (this.phase === 0 && this.t > 300) this.setPhase(1); // ~5 minutes of wrongness only
    // ---- entity cycles in phase 2: hunts come and go
    if (this.phase === 2) {
      this.huntCycle -= dt;
      if (this.huntCycle <= 0) {
        if (e.state === S.STALKING || e.state === S.DORMANT) { e.setState(S.HUNTING); this.huntCycle = this.rng.float(70, 110); }
        else if (e.state === S.HUNTING) { e.setState(S.STALKING); e.vanish(); e.timer = 20; this.huntCycle = this.rng.float(40, 70); }
        else this.huntCycle = 10;
      }
    }
    // ---- phase 3: lights failing across the building
    if (this.phase === 3) {
      this.failLights = (this.failLights || 0) + dt;
      if (this.failLights > 4) {
        this.failLights = 0;
        const lit = g.world.fixtures.list.filter((f) => f.gid !== undefined && !f.dead && f.state !== 'off');
        const f = this.rng.pick(lit);
        if (f && !this.inView(f.pos, 0.5) && f.pos.distanceTo(p.pos) > 6) { f.dead = true; }
      }
      if (e.state === S.DORMANT || e.state === S.STALKING) e.setState(S.HUNTING);
    }
    // ---- running scripted scare
    if (this.active) { this.active.update(dt); if (this.active.done) { this.active = null; this.lastEvent = this.t; this.lastScare = this.t; } return; }
    this._echoUpdate(dt);
    if (safe) { this._falseSecurity(); return; }
    const since = this.t - this.lastEvent;
    // quiet stretches are required; the gap shrinks as the night goes on
    const minGap = [45, 32, 24, 18][this.phase];
    if (since < minGap) return;
    const fear = g.fear.value;
    // events are likelier the longer it has been quiet, and less likely when already scared
    const chance = dt * (0.04 + since / 900) * (1.2 - fear);
    if (this.rng.next() > chance) return;
    // pick: scripted scare (if context fits) > jump scare > anomaly > distant sound
    if (this.phase >= 1 && this._tryScripted()) return;
    if (this.phase >= 1 && this.jumpScares < 3 && this.t - this.lastScare > 150 && fear > 0.3 && this.sightings >= 1 && this.rng.chance(0.35) && this._jumpScare()) return;
    if (this.rng.chance(0.55) && this._anomaly()) { this.lastEvent = this.t; return; }
    this._distantSound();
    this.lastEvent = this.t;
  }

  // ------------------------------------------------------------------ anomalies (things change when unobserved)
  _anomaly() {
    const g = this.g, p = g.player;
    const kinds = this.rng.shuffle(['chairs', 'door', 'light', 'object', 'stall']);
    for (const k of kinds) {
      if (k === 'chairs') {
        const chairs = g.dynamic.filter((o) => o.userData.type && /Chair/.test(o.userData.type) && o.position.distanceTo(p.pos) > 4 && o.position.distanceTo(p.pos) < 18 && !this.inView(o.position.clone().add(V(0, 0.6, 0)), 0.6));
        if (chairs.length < 2) continue;
        // every chair in range turns to face the player
        for (const c of chairs.slice(0, 8)) {
          const yaw = Math.atan2(p.pos.x - c.position.x, p.pos.z - c.position.z) + Math.PI;
          const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw);
          if (c.userData.body) { c.userData.body.body.setRotation(q, true); c.userData.body.forceSync = true; }
          c.quaternion.copy(q);
        }
        return true;
      }
      if (k === 'door') {
        const ds = g.doors.list.filter((d) => !d.locked && !d.fake && g.doors.isClosed(d) && d.group.position.distanceTo(p.pos) > 5 && d.group.position.distanceTo(p.pos) < 20 && !this.inView(d.group.position, 1.2));
        const d = this.rng.pick(ds); if (!d) continue;
        g.doors.setAngle(d, d.swing * this.rng.float(0.6, 1.4));
        return true;
      }
      if (k === 'light') {
        const fs = g.world.fixtures.list.filter((f) => f.gid !== undefined && !f.dead && f.pos.distanceTo(p.pos) > 5 && f.pos.distanceTo(p.pos) < 18 && !this.inView(f.pos, 0.6));
        const f = this.rng.pick(fs); if (!f) continue;
        f.dead = true;
        if (this.rng.chance(0.4)) setTimeout(() => { f.dead = false; }, this.rng.float(20000, 60000));
        return true;
      }
      if (k === 'object') {
        const objs = g.dynamic.filter((o) => ['mug', 'trashCan', 'box', 'cone'].includes(o.userData.type) && o.position.distanceTo(p.pos) > 4 && o.position.distanceTo(p.pos) < 15 && !this.inView(o.position, 0.4));
        const o = this.rng.pick(objs); if (!o || !o.userData.body) continue;
        const b = o.userData.body.body;
        b.wakeUp(); b.applyImpulse({ x: this.rng.float(-1, 1) * o.userData.body.mass * 2, y: o.userData.body.mass * 1.5, z: this.rng.float(-1, 1) * o.userData.body.mass * 2 }, true);
        return true;
      }
    }
    return false;
  }

  _distantSound() {
    const g = this.g, a = g.audio; if (!a) return;
    const pos = this.farPointInZone(14) || g.player.pos.clone().add(V(this.rng.float(-20, 20), 0, this.rng.float(-20, 20)));
    const zone = this.playerZone();
    const options = ['slam', 'steps', 'cart', 'ding', 'scrape'];
    if (this.phase >= 1) options.push('whisper');
    const k = this.rng.pick(options);
    if (k === 'slam') a.play('slam', { pos: pos.clone().add(V(0, 1, 0)), gain: 0.7, wet: 0.9, ref: 3 });
    if (k === 'steps') for (let i = 0; i < 6; i++) a.play('estep', { pos, gain: 0.35, wet: 0.9, delay: i * 0.72, ref: 3 });
    if (k === 'cart') a.play('cart', { pos, gain: 0.5, wet: 0.8, ref: 3 });
    if (k === 'ding') a.play('ding', { pos, gain: 0.35, wet: 0.9, ref: 3 });
    if (k === 'scrape') a.play('scrape', { pos, gain: 0.5, wet: 0.9, ref: 3 });
    if (k === 'whisper') a.play('whisper', { pos: g.camera.position.clone().add(V(this.rng.float(-1, 1), 0, this.rng.float(-1, 1))), gain: 0.18, wet: 0.3, ref: 0.5 });
    void zone;
  }

  // ------------------------------------------------------------------ scripted scares
  _tryScripted() {
    for (const name of this.scripted) {
      if (this.scriptDone.has(name)) continue;
      const s = this['_s_' + name]();
      if (s) { this.scriptDone.add(name); this.active = s; this.g.fear.spike(0.15); return true; }
    }
    return false;
  }

  _s_corridorLights() {
    const g = this.g, p = g.player;
    if (this.playerZone() !== 'corridor') return null;
    const fwd = p.forward;
    const lookingEast = fwd.x > 0.6, lookingWest = fwd.x < -0.6;
    if (!lookingEast && !lookingWest) return null;
    // fixtures in the corridor ahead, far to near
    const ahead = g.world.fixtures.list.filter((f) => f.gid !== undefined && f.inst.zone.name === 'corridor' && (lookingEast ? f.pos.x > p.pos.x + 2 : f.pos.x < p.pos.x - 2))
      .sort((a, b) => b.pos.distanceTo(p.pos) - a.pos.distanceTo(p.pos));
    if (ahead.length < 4) return null;
    const behind = g.world.fixtures.list.filter((f) => f.gid !== undefined && f.inst.zone.name === 'corridor' && f.pos.distanceTo(p.pos) < 3);
    const seq = [...ahead, ...behind];
    let t = 0, i = 0;
    const s = {
      done: false,
      update: (dt) => {
        t += dt;
        if (i < seq.length && t > 0.7 + i * 0.55) {
          const f = seq[i++]; f.override = 0; g.audio && g.audio.zap(f.pos); g.audio && g.audio.play('tick', { pos: f.pos, gain: 0.6 });
        }
        if (i >= seq.length && t > 0.7 + seq.length * 0.55 + 3.5) {
          for (const f of seq) f.override = undefined;
          g.audio && g.audio.play('zap', { pos: g.camera.position.clone().add(V(0, 1.2, 0)), gain: 0.5 });
          s.done = true;
        }
      },
    };
    return s;
  }

  _s_phone() {
    const g = this.g, p = g.player;
    if (this.playerZone() !== 'office') return null;
    const phones = (g.zoneData.office.phones || []).filter((ph) => ph.position.distanceTo(p.pos) > 5 && ph.position.distanceTo(p.pos) < 16);
    const ph = this.rng.pick(phones); if (!ph) return null;
    const pos = ph.position.clone().add(V(0, 0.08, 0));
    g.audio && g.audio.loop('phone', 'ring', { pos, gain: 0.55, wet: 0.35, ref: 1.5 });
    let t = 0, answered = false;
    const it = g.interact.add(ph, 'answer', () => {
      if (answered) return; answered = true;
      g.audio.stopLoop('phone', 0.02);
      g.audio.play('latch', { pos, gain: 0.5 });
      // on the line: your own breathing, a beat behind
      for (let k = 0; k < 6; k++) g.audio.play(k % 2 ? 'breathOut' : 'breathIn', { pos: g.camera.position.clone().add(V(0.12, -0.05, 0)), gain: 0.5, delay: 0.6 + k * 1.25, wet: 0.02, rate: 0.96 });
      g.fear.spike(0.35);
      setTimeout(() => { g.audio.play('tick', { pos, gain: 0.5 }); }, 8200);
    }, { maxDist: 1.8 });
    const s = { done: false, update: (dt) => { t += dt; if ((t > 40 && !answered) || (answered && t > 12)) { g.audio && g.audio.stopLoop('phone', 0.05); g.interact.remove(it); s.done = true; } else if (answered && t < 0.1) t = 0.1; } };
    return s;
  }

  _s_frosted() {
    const g = this.g, p = g.player;
    const fr = g.zoneData.office.frosted;
    if (!fr || this.playerZone() !== 'office') return null;
    if (p.pos.distanceTo(fr.pos) > 10 || p.pos.distanceTo(fr.pos) < 3) return null;
    if (!g.level.doors.mgr || !g.doors.isClosed(g.level.doors.mgr)) return null;
    // a dark figure standing right behind the glass; gone when the door opens
    const sil = g.fearSilhouette();
    sil.position.copy(fr.pos).add(V(0, -1.55, 0.55));
    sil.rotation.y = Math.PI;
    sil.visible = true;
    let t = 0;
    const s = { done: false, update: (dt) => {
      t += dt;
      const open = !g.doors.isClosed(g.level.doors.mgr);
      if (open || t > 25) { sil.visible = false; s.done = true; if (open) g.fear.spike(0.2); }
      if (this.inView(fr.pos, 0.5) && !s.seen) { s.seen = true; g.fear.spike(0.3); g.audio && g.audio.play('click', { pos: sil.position.clone().add(V(0, 2, 0)), gain: 0.5 }); }
    } };
    return s;
  }

  _s_elevator() {
    const g = this.g, p = g.player;
    if (this.playerZone() !== 'lobby') return null;
    const els = g.zoneData.lobby.elevators;
    const el = els.find((e) => e.pos.distanceTo(p.pos) > 4 && e.pos.distanceTo(p.pos) < 14);
    if (!el) return null;
    g.audio && g.audio.play('ding', { pos: el.pos.clone().add(V(0, 2.3, 0)), gain: 0.7, wet: 0.6 });
    let t = 0;
    const doors = el.group;
    const s = { done: false, update: (dt) => {
      t += dt;
      const open = t < 1.2 ? 0 : t < 3 ? (t - 1.2) / 1.8 : t < 9 ? 1 : t < 10.8 ? 1 - (t - 9) / 1.8 : 0;
      const e = open * 0.56;
      doors.children.forEach((m, i) => { m.position.x = 0; m.position.set((i % 2 ? 1 : -1) * e * 0.48, 0, 0); });
      if (t > 1.5 && !s.voidOn) { s.voidOn = true; el.void && (el.void.visible = true); }
      if (t > 11) { s.done = true; el.void && (el.void.visible = false); }
    } };
    return s;
  }

  _s_echo() {
    const z = this.playerZone();
    if (z !== 'corridor' && z !== 'stairwell' && z !== 'garage') return null;
    this.echo = { t: 0, lastStep: 0, active: true, stoppedAt: null };
    const s = { done: false, update: (dt) => { this._echoUpdate(dt); if (!this.echo || this.echo.t > 18) { this.echo = null; s.done = true; } } };
    return s;
  }
  playerStep(info) {
    // footsteps matching yours from behind, a fraction late
    if (!this.echo) return;
    const g = this.g;
    const behind = info.pos.clone().addScaledVector(g.player.forward, -6).add(V(0, 0.1, 0));
    g.audio && g.audio.play('step_' + g.currentSurface(), { pos: behind, gain: 0.55, delay: 0.28, wet: 0.6 });
    this.echo.lastStep = this.echo.t;
    this.echo.extraDone = false;
  }
  _echoUpdate(dt) {
    if (!this.echo) return;
    this.echo.t += dt;
    const g = this.g;
    if (!this.echo.extraDone && this.echo.t - this.echo.lastStep > 0.75 && this.echo.lastStep > 0) {
      this.echo.extraDone = true;
      const behind = g.player.pos.clone().addScaledVector(g.player.forward, -5);
      g.audio && g.audio.play('step_' + g.currentSurface(), { pos: behind, gain: 0.6, wet: 0.6 });
      g.fear.spike(0.25);
      this.echo.t = 99;
    }
  }

  // ------------------------------------------------------------------ jump scares (max 3, earned)
  _jumpScare() {
    const g = this.g, e = g.entity, p = g.player;
    if (e.state === S.CHASE || e.state === S.SEARCH || p.hiding) return false;
    // it is right behind you when you turn around
    const back = p.pos.clone().addScaledVector(p.forward, -2.0);
    const c = g.nav.nearest(back, 0.8);
    if (!c) return false;
    const pos = g.nav.center(c.ix, c.iz, c.y);
    if (this.inView(pos.clone().add(V(0, 1.6, 0)), 0.3)) return false;
    const prev = e.state;
    e.setState(S.STALKING);
    e.place(pos, p.pos);
    e.wasSeen = false; e.unseenFor = -999;
    this.jumpScares++;
    this.lastScare = this.t;
    let t = 0, fired = false;
    const g2 = g;
    this.active = { done: false, update: (dt) => {
      t += dt;
      if (!fired && e.observed) {
        fired = true;
        g2.audio && g2.audio.play('stinger', { gain: 1.0, wet: 0.3 });
        g2.fear.spike(0.6);
        g2.player.shake = 0.03;
        g2.post.params.hit = 1;
        g2.flashlight.flickerOut(0.5);
        setTimeout(() => {
          g2.post.params.hit = 0;
          if (this.phase >= 2) { e.setState(S.CHASE); e.lastSeen = g2.player.pos.clone(); e.lastSeenTime = e.time; }
          else { e.vanish(); e.setState(prev === S.DORMANT ? S.DORMANT : S.STALKING); e.timer = 40; }
        }, 380);
      }
      if (fired && t > 1) this.active.done = true;
      if (!fired && t > 25) { e.vanish(); e.setState(prev); this.jumpScares--; this.active.done = true; }
    } };
    return true;
  }

  // ------------------------------------------------------------------ false security
  _falseSecurity() {
    const g = this.g;
    if (this.falseSecurityDone || this.phase < 2) return;
    this.safeTime = (this.safeTime || 0) + 1 / 60;
    if (this.safeTime < 6) return;
    this.falseSecurityDone = true;
    const inst = g.world.zoneAt(g.player.pos.clone().add(V(0, 1, 0)));
    if (!inst) return;
    const fx = inst.fixtures.filter((f) => f.gid !== undefined);
    g.audio && g.audio.play('zap', { pos: g.camera.position.clone().add(V(0, 1.3, 0)), gain: 0.7 });
    g.vendingOff = true;
    for (const f of fx) f.override = 0;
    g.fear.spike(0.45);
    setTimeout(() => { for (const f of fx) f.override = undefined; g.vendingOff = false; g.audio && g.audio.play('zap', { pos: g.camera.position.clone().add(V(0, 1.3, 0)), gain: 0.4 }); }, 7000);
  }
}
