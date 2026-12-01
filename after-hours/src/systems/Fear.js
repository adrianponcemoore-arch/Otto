// Hidden fear/sanity. Rises in darkness, near the entity and on anomalies; light
// and safe rooms lower it. High fear: heavier breathing, louder heartbeat,
// peripheral shadow figures that vanish when looked at, whispers, screen
// distortion, slightly sluggish controls, narrowing FOV.
import * as THREE from 'three';
import { createSurface } from '../core/Materials.js';

export class Fear {
  constructor(game) {
    this.g = game;
    this.value = 0;
    this.spikeV = 0;
    this.shadow = this._makeShadow();
    this.shadowT = 0;
    this.shadowCooldown = 20;
    this.whisperCooldown = 30;
  }

  _makeShadow() {
    const g = new THREE.Group();
    const m = createSurface({ colorLinear: [0.004, 0.004, 0.004], roughness: 1 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.07, 1.5, 8), m); body.position.y = 1.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), m); head.position.y = 2.32; head.scale.y = 1.35;
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.03, 0.75, 6), m); legs.position.y = 0.37; legs.scale.x = 2;
    const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.015, 1.25, 6), m); armL.position.set(0.17, 1.4, 0);
    const armR = armL.clone(); armR.position.x = -0.17;
    g.add(body, head, legs, armL, armR);
    g.visible = false;
    g.traverse((o) => { o.castShadow = false; });
    this.g.scene.add(g);
    return g;
  }

  spike(v) { this.spikeV = Math.min(1, this.spikeV + v); }

  update(dt) {
    const g = this.g, p = g.player, e = g.entity;
    let target = 0;
    const lux = g.world.lightLevel(p.pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    const dark = THREE.MathUtils.clamp(1 - lux / 30, 0, 1);
    target += dark * (g.flashlight.on && g.flashlight.level > 0.2 ? 0.12 : 0.3);
    if (e && !e.hidden) {
      const d = e.distToPlayer;
      if (e.observed) target += 0.55 * Math.max(0, 1 - d / 28) + 0.15;
      if (d < 10) target += 0.25 * (1 - d / 10);
      if (e.state === 'CHASE') target = Math.max(target, 0.95);
      if (e.state === 'SEARCH' && p.hiding && d < 8) target = Math.max(target, 0.85);
    }
    target += this.spikeV;
    this.spikeV = Math.max(0, this.spikeV - dt * 0.06);
    if (g.inSafeZone(p.pos)) target *= 0.25;
    target = Math.min(1, target);
    const rate = target > this.value ? 0.9 : 0.12;
    this.value += (target - this.value) * Math.min(1, dt * rate);
    const f = this.value;
    p.fear = f;
    p.sluggish = Math.max(0, f - 0.55) * 1.6;
    g.post.params.fear = Math.max(0, f - 0.35) * 1.4;

    // peripheral shadow figures
    this.shadowCooldown -= dt;
    if (this.shadow.visible) {
      this.shadowT -= dt;
      const to = this.shadow.position.clone().add(new THREE.Vector3(0, 1.6, 0)).sub(g.camera.position).normalize();
      const dir = new THREE.Vector3(); g.camera.getWorldDirection(dir);
      if (to.dot(dir) > Math.cos(THREE.MathUtils.degToRad(22)) || this.shadowT <= 0) { this.shadow.visible = false; this.shadowCooldown = 25 + Math.random() * 40; }
    } else if (f > 0.55 && this.shadowCooldown <= 0 && g.nav && !g.inSafeZone(p.pos)) {
      const dir = new THREE.Vector3(); g.camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
      const side = Math.random() < 0.5 ? 1 : -1;
      const ang = side * THREE.MathUtils.degToRad(g.camera.fov * 0.62 * g.camera.aspect * 0.5 + 6);
      const d = dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
      const pos = p.pos.clone().addScaledVector(d, 7 + Math.random() * 5);
      const c = g.nav.nearest(pos, 1.5);
      if (c) {
        const cp = g.nav.center(c.ix, c.iz, c.y);
        const to = cp.clone().add(new THREE.Vector3(0, 1.6, 0)).sub(g.camera.position);
        if (!g.physics.raycast(g.camera.position, to.clone().normalize(), to.length() - 0.3, p.char.col)) {
          this.shadow.position.copy(cp);
          this.shadow.lookAt(p.pos.x, cp.y, p.pos.z);
          this.shadow.visible = true; this.shadowT = 1.5 + Math.random() * 2;
        } else this.shadowCooldown = 3;
      } else this.shadowCooldown = 3;
    }
    // whispers
    this.whisperCooldown -= dt;
    if (f > 0.7 && this.whisperCooldown <= 0 && g.audio) {
      this.whisperCooldown = 35 + Math.random() * 50;
      const off = new THREE.Vector3((Math.random() - 0.5) * 2, 0.2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(0.6);
      g.audio.play('whisper', { pos: g.camera.position.clone().add(off), gain: 0.25, wet: 0.2, ref: 0.5 });
    }
  }
}
