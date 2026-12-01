// Hiding spots (under desks, in lockers, in toilet stalls, crouched behind
// counters) + breath holding. Inside a locker the view is restricted to the slats.
import * as THREE from 'three';
import { GROUP_STATIC, GROUP_DYNAMIC, GROUP_DOOR } from '../core/Physics.js';

const ID_ROT = { x: 0, y: 0, z: 0, w: 1 };

const EYE = { desk: 0.5, locker: 1.56, stall: 1.12, crouch: 0.82 };
const OVERLAY = { desk: 'desk', locker: '', stall: 'stall', crouch: '' };

export class Hiding {
  constructor(game, spots) {
    this.g = game;
    this.spots = spots;
    this.current = null;
    this.breath = 1;          // 1 = full lungs
    this.holding = false;
    this.slats = document.getElementById('slats');
    this.meter = document.getElementById('breath');
    this.bar = document.getElementById('breath-bar');
    this.lastNoiseAt = -100;
    // invisible interaction volumes
    const geo = new THREE.BoxGeometry(0.9, 0.9, 0.9);
    const mat = new THREE.MeshBasicMaterial({ visible: false });
    for (const s of spots) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(s.pos).add(new THREE.Vector3(0, s.type === 'locker' ? 1.0 : 0.45, 0));
      game.scene.add(m);
      s.trigger = m;
      s.item = game.interact.add(m, 'hide', () => this.enter(s), { maxDist: 1.8 });
    }
  }

  spotsNear(pos, r) {
    return this.spots.filter((s) => s.pos.distanceTo(pos) < r).sort((a, b) => a.pos.distanceTo(pos) - b.pos.distanceTo(pos));
  }
  isPlayerIn(spot) { return this.current === spot; }

  discoverChance(entity) {
    const s = this.current; if (!s) return 0;
    let c = { desk: 0.5, locker: 0.35, stall: 0.42, crouch: 0.6 }[s.type] || 0.5;
    if (this.holding) c *= 0.18;
    if (this.g.flashlight.on) c = Math.min(1, c * 2.2 + 0.3);
    if (this.g.time - this.lastNoiseAt < 4) c = Math.min(1, c * 1.8);
    void entity;
    return c;
  }

  enter(s) {
    const p = this.g.player;
    if (this.current) return;
    this.current = s;
    this.entryPos = p.pos.clone();
    p.hiding = s;
    p.locked = true;
    p.setCrouch(s.type === 'desk' || s.type === 'crouch');
    p.camOverride = s.pos.clone().add(new THREE.Vector3(0, EYE[s.type], 0));
    if (s.type === 'locker') p.camOverride.add(new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)).multiplyScalar(-0.08));
    p.yaw = p.smoothYaw = s.yaw;
    p.pitch = p.smoothPitch = s.type === 'desk' ? -0.05 : 0;
    p.lookLimits = { yawCenter: s.yaw, yawRange: s.type === 'locker' ? 0.35 : s.type === 'stall' ? 0.3 : 0.9, pitchMin: -0.35, pitchMax: s.type === 'desk' ? 0.12 : 0.35 };
    if (s.group) s.group.visible = s.type !== 'locker' ? s.group.visible : true;
    const ov = OVERLAY[s.type];
    this.slats.className = ov;
    this.slats.classList.toggle('hidden', s.type === 'crouch');
    if (s.type === 'locker') this.slats.className = '';
    this.g.audio && this.g.audio.play(s.type === 'locker' ? 'latch' : 'creak', { gain: 0.3, wet: 0.1 });
    this.g.noise(s.pos, s.type === 'locker' ? 0.18 : 0.08);
  }

  exit() {
    const s = this.current; if (!s) return;
    const p = this.g.player;
    this.current = null;
    p.hiding = null;
    p.locked = false;
    p.camOverride = null;
    p.lookLimits = null;
    this.slats.classList.add('hidden');
    // step out somewhere a standing body actually fits (chairs and bins move around)
    p.teleport(this._exitPoint(s));
    p.setCrouch(false);
    p.vel && p.vel.set(0, 0, 0);
    if (s.type === 'locker') this.g.audio && this.g.audio.play('latch', { gain: 0.35 });
    this.g.noise(s.pos, s.type === 'locker' ? 0.2 : 0.08);
  }

  /** Colliders a standing player capsule at floor point (x, y, z) would overlap. */
  _blockers(x, y, z) {
    const ph = this.g.physics, R = ph.R;
    if (!this._cap) this._cap = new R.Capsule(0.6, 0.3);
    const out = [];
    ph.world.intersectionsWithShape({ x, y: y + 0.96, z }, ID_ROT, this._cap, (c) => { out.push(c); return true; },
      R.QueryFilterFlags.EXCLUDE_SENSORS, (0xffff << 16) | (GROUP_STATIC | GROUP_DYNAMIC | GROUP_DOOR), this.g.player.char.col);
    return out;
  }

  /** Loose furniture (chairs, bins) that can simply be rolled out of the way. */
  _movable(c) {
    const b = c.parent();
    const rec = this.g.physics.handleMap.get(c.handle);
    return !!(b && b.isDynamic() && rec && !rec.door && b.mass() < 60);
  }

  /** Roll a chair aside to the nearest clear floor that isn't where you're standing up. */
  _rollAside(body, stand, dir) {
    const g = this.g, ph = g.physics, R = ph.R;
    if (!this._ball) this._ball = new R.Ball(0.34);
    const t = body.translation();
    const side = new THREE.Vector3(dir.z, 0, -dir.x);
    const offs = [[0.75, 0.55], [0.75, -0.55], [0.3, 0.8], [0.3, -0.8], [1.05, 0], [1.05, 0.7], [1.05, -0.7], [0.75, 0], [1.4, 0], [0, 0.9], [0, -0.9]];
    for (const [a, o] of offs) {
      const x = stand.x + dir.x * a + side.x * o, z = stand.z + dir.z * a + side.z * o;
      if (Math.hypot(x - stand.x, z - stand.z) < 0.7) continue;
      if (g.nav && !g.nav.nearest({ x, y: stand.y, z }, 0.45)) continue;
      const hit = ph.world.intersectionWithShape({ x, y: t.y + 0.5, z }, ID_ROT, this._ball, R.QueryFilterFlags.EXCLUDE_SENSORS,
        (0xffff << 16) | (GROUP_STATIC | GROUP_DYNAMIC | GROUP_DOOR), undefined, body);
      if (hit) continue;
      body.setTranslation({ x, y: t.y + 0.01, z }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      return true;
    }
    body.setTranslation({ x: t.x + dir.x * 1.1, y: t.y + 0.05, z: t.z + dir.z * 1.1 }, true);
    return false;
  }

  _exitPoint(s) {
    // a spot's yaw is the way you face while hidden, i.e. looking out of it
    const f = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
    const side = new THREE.Vector3(f.z, 0, -f.x);
    const base = s.type === 'desk' ? 0.85 : 0.7;
    const cands = [];
    for (const d of [base, base + 0.3, base + 0.65]) for (const o of [0, 0.45, -0.45, 0.8, -0.8]) {
      cands.push(s.pos.clone().addScaledVector(f, d).addScaledVector(side, o));
    }
    if (this.entryPos) cands.push(this.entryPos.clone());
    const nav = this.g.nav;
    let clearable = null;
    for (const c of cands) {
      // must be walkable floor (on the nav grid)
      const cell = nav && nav.nearest(c, 0.45);
      if (nav && !cell) continue;
      c.setY(cell ? cell.y : s.pos.y);
      const hits = this._blockers(c.x, c.y, c.z);
      if (!hits.length) return c;
      // blocked only by a chair or a bin: remember it, we can roll that aside
      if (!clearable && hits.every((h) => this._movable(h))) clearable = { c, hits };
    }
    if (clearable) {
      const seen = new Set();
      for (const h of clearable.hits) {
        const b = h.parent(); if (seen.has(b.handle)) continue; seen.add(b.handle);
        this._rollAside(b, clearable.c, f);
      }
      this.g.audio && this.g.audio.play('scrape', { gain: 0.3, rate: 1.15, pos: clearable.c.clone().setY(0.4) });
      this.g.noise(clearable.c, 0.12);
      return clearable.c;
    }
    // where the player stood when they ducked in
    return this.entryPos ? this.entryPos.clone() : cands[0];
  }

  update(dt) {
    const s = this.g.input.state;
    const wantHold = s.breath;
    const entityNear = this.g.entity && this.g.entity.distToPlayer < 4;
    if (wantHold && this.breath > 0.02) {
      if (!this.holding) { this.holding = true; this.g.audio && this.g.audio.play('breathIn', { gain: 0.25, wet: 0 }); }
      this.breath = Math.max(0, this.breath - dt / 10);
      if (this.breath <= 0.001) {
        // lungs give out: a loud gasp
        this.holding = false;
        this.g.audio && this.g.audio.play('gasp', { gain: 0.9, wet: 0.1 });
        this.g.noise(this.g.player.pos, 0.6);
        this.lastNoiseAt = this.g.time;
        this.g.fear.spike(0.15);
        this.g.player.shake = 0.01;
      }
    } else {
      if (this.holding) {
        this.holding = false;
        // releasing while it is right there: an audible exhale
        if (entityNear || this.breath < 0.25) {
          this.g.audio && this.g.audio.play('breathOut', { gain: 0.55, wet: 0 });
          this.g.noise(this.g.player.pos, entityNear ? 0.3 : 0.15);
          this.lastNoiseAt = this.g.time;
        }
      }
      this.breath = Math.min(1, this.breath + dt / 6);
    }
    this.g.player.breathHeld = this.holding;
    const show = this.holding || this.breath < 0.98;
    this.meter.classList.toggle('hidden', !show);
    if (show) this.bar.style.strokeDashoffset = String(100.53 * (1 - this.breath));
  }
}
