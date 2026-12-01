// Cheap LED flashlight: cool-blue hot spot with uneven reflector rings (projected
// gobo), hard shadows, a faint bounce light off whatever the beam hits, lagging
// behind the view for weight. Battery drains; the beam dims, browns out and
// flickers when low.

import * as THREE from 'three';
import { fbm1 } from '../core/rng.js';

function goboTexture() {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  // slightly off-centre LED die image + reflector rings + a dark ring + spill
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N - 0.5, v = (y + 0.5) / N - 0.5;
    const r = Math.hypot(u - 0.012, v + 0.008) * 2; // 0 centre .. 1 edge
    const a = Math.atan2(v, u);
    const hot = Math.exp(-r * r / 0.012) * 1.0;
    const core = Math.exp(-r * r / 0.07) * 0.55;
    const ring1 = Math.exp(-Math.pow((r - 0.36) / 0.035, 2)) * 0.32;
    const dark = 1 - Math.exp(-Math.pow((r - 0.47) / 0.05, 2)) * 0.35;
    const ring2 = Math.exp(-Math.pow((r - 0.62) / 0.06, 2)) * 0.16;
    const spill = 0.12 * Math.max(0, 1 - r) ** 0.8;
    const facet = 1 + 0.07 * Math.sin(a * 6 + r * 9) * Math.min(1, r * 3);
    let val = (hot + core + ring1 + ring2 + spill) * dark * facet;
    val *= r > 0.98 ? 0 : 1 - Math.pow(Math.max(0, r - 0.82) / 0.16, 2);
    // LED: hot spot is bluer, rim spill slightly yellow (phosphor)
    const i = (y * N + x) * 4;
    const R = val * (0.82 + 0.18 * Math.min(1, r * 1.6));
    const G = val * (0.93 + 0.04 * Math.min(1, r * 1.6));
    const B = val * (1.0 - 0.22 * Math.min(1, r * 1.4));
    img.data[i] = Math.min(255, R * 255); img.data[i + 1] = Math.min(255, G * 255); img.data[i + 2] = Math.min(255, B * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Flashlight {
  constructor({ scene, camera, physics, quality }) {
    this.camera = camera;
    this.physics = physics;
    this.on = false;
    this.battery = 1;
    this.baseIntensity = 1100; // candela at the hot spot (cheap ~100 lm LED torch, ~20 deg beam)
    this.light = new THREE.SpotLight(0xffffff, 0, 0, THREE.MathUtils.degToRad(24), 0.55, 2);
    this.light.color.setRGB(0.86, 0.93, 1.0, THREE.LinearSRGBColorSpace);
    this.light.map = goboTexture();
    this.light.castShadow = quality.flashlightShadow;
    this.light.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    this.light.shadow.bias = -0.00025;
    this.light.shadow.normalBias = 0.02;
    this.light.shadow.radius = 2.5;
    this.light.shadow.camera.near = 0.08;
    this.light.shadow.camera.far = 28;
    this.target = new THREE.Object3D();
    this.light.target = this.target;
    scene.add(this.light, this.target);
    // bounce fill
    this.bounce = new THREE.PointLight(0xffffff, 0, 6, 2);
    this.bounce.castShadow = false;
    scene.add(this.bounce);
    this.dir = new THREE.Vector3(0, 0, -1);
    this.pos = new THREE.Vector3();
    this.flick = 1;
    this.flickT = 0;
    this.time = 0;
    this.hitPoint = new THREE.Vector3();
    this.hitDist = 10;
    this.dead = false;
    this.override = null; // scripted multiplier
  }

  setQuality(q) {
    this.light.castShadow = q.flashlightShadow;
    if (this.light.shadow.map) { this.light.shadow.map.dispose(); this.light.shadow.map = null; }
    this.light.shadow.mapSize.set(q.shadowMap, q.shadowMap);
  }

  /** Scripted brown-out: the beam dies for a moment (used when it lands on the entity). */
  flickerOut(d = 0.35) { this.flickT = Math.max(this.flickT, d); this.forceDark = d; }

  toggle() {
    if (this.battery <= 0.005) { this.on = !this.on; this.flickT = 0.25; return this.on; }
    this.on = !this.on;
    return this.on;
  }

  update(dt, playerSpeed = 0) {
    this.time += dt;
    const cam = this.camera;
    // held in the right hand, slightly below the lens
    const off = new THREE.Vector3(0.16, -0.2, -0.12).applyQuaternion(cam.quaternion);
    this.pos.copy(cam.position).add(off);
    const want = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    // aim converges a few metres ahead of the camera (natural parallax)
    want.multiplyScalar(4).add(cam.position).sub(this.pos).normalize();
    // weight: lag + small independent wobble of the hand
    const k = 1 - Math.exp(-dt * 11);
    this.dir.lerp(want, k).normalize();
    const wob = 0.006 + playerSpeed * 0.004;
    const wx = (fbm1(this.time * 1.7, 5) - 0.5) * wob, wy = (fbm1(this.time * 1.5, 9) - 0.5) * wob;
    const d = this.dir.clone();
    d.x += wx; d.y += wy; d.normalize();
    this.light.position.copy(this.pos);
    this.target.position.copy(this.pos).addScaledVector(d, 5);

    // battery + flicker
    if (this.on) this.battery = Math.max(0, this.battery - dt / 560);
    const b = this.battery;
    let level = b > 0.3 ? 1 : 0.35 + (b / 0.3) * 0.65;
    if (b < 0.2 && this.on) {
      if (Math.random() < dt * (0.5 + (0.2 - b) * 10)) this.flickT = Math.random() * 0.4 + 0.05;
    }
    if (this.flickT > 0) {
      this.flickT -= dt;
      level *= this.forceDark > 0 ? (this.flickT > this.forceDark * 0.3 ? 0.02 : Math.random() < 0.5 ? 0.1 : 0.8) : (Math.random() < 0.5 ? 0.1 : 0.7);
      if (this.flickT <= 0) this.forceDark = 0;
    }
    if (b <= 0.002) level = this.flickT > 0 ? 0.12 : 0;
    if (this.override !== null) level *= this.override;
    const I = this.on ? this.baseIntensity * level : 0;
    this.light.intensity = I;
    this.level = this.on ? level : 0;

    // bounce light at the beam hit point
    if (this.on && I > 1) {
      const hit = this.physics.raycast(this.pos, d, 18);
      if (hit) {
        this.hitPoint.copy(hit.point);
        this.hitDist = hit.toi;
        this.bounce.position.copy(hit.point).addScaledVector(hit.normal, 0.35);
        const E = I / Math.max(0.3, hit.toi * hit.toi); // lux at hit
        this.bounce.intensity = E * 0.38 * 0.55; // albedo * fraction scattered toward the room (cd)
        this.bounce.color.setRGB(0.95, 0.95, 0.92, THREE.LinearSRGBColorSpace);
        this.bounce.distance = 7;
      } else { this.bounce.intensity = 0; this.hitDist = 18; }
    } else this.bounce.intensity = 0;
  }
}
