// Fluorescent fixture runtime: lens meshes (instanced, emissive per fixture),
// procedural prismatic lens textures, and the flicker model.
//
// Flicker patterns follow how failing fluorescents actually behave:
//  - dying ballast (most common): mostly lit, punctuated by a quick stutter
//    (3-6 rapid on/off cycles), a buzz-dip (output sags with 120 Hz shimmer),
//    or a full ~0.5 s blackout followed by a restrike stutter
//  - end-of-life tube: slow pulsing/cycling at low output
// Intensities feed the global fixture table that modulates baked lightmaps.

import * as THREE from 'three';
import { fixtureTable } from '../core/Materials.js';
import { RNG } from '../core/rng.js';

let LENS_TEX = null;
export function lensTextures() {
  if (LENS_TEX) return LENS_TEX;
  const make = (tubes, emissive) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const rng = new RNG(emissive ? 41 : 42 + tubes);
    // base diffuser
    g.fillStyle = emissive ? '#000' : '#bfc0bb';
    g.fillRect(0, 0, 512, 256);
    if (emissive) {
      // tube glow bands (lamps run along the long axis)
      const ys = tubes === 3 ? [64, 128, 192] : tubes === 2 ? [64, 192] : [128];
      for (const y of [64, 128, 192]) {
        const on = ys.includes(y);
        const grd = g.createLinearGradient(0, y - 70, 0, y + 70);
        const a = on ? 1 : 0.0;
        grd.addColorStop(0, 'rgba(255,255,255,0)');
        grd.addColorStop(0.5, `rgba(255,255,255,${a})`);
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.fillRect(0, y - 70, 512, 140);
      }
      // overall fill from internal reflector
      g.fillStyle = 'rgba(255,255,255,0.32)';
      g.fillRect(0, 0, 512, 256);
      // lamp ends dimmer (cathode ends), darker edges
      const ex = g.createLinearGradient(0, 0, 512, 0);
      ex.addColorStop(0, 'rgba(0,0,0,0.55)'); ex.addColorStop(0.08, 'rgba(0,0,0,0.05)');
      ex.addColorStop(0.92, 'rgba(0,0,0,0.05)'); ex.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = ex; g.fillRect(0, 0, 512, 256);
      // one blackened lamp end (aging)
      if (rng.chance(0.7)) { g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(rng.chance(0.5) ? 0 : 470, 40, 42, 50); }
    }
    // prismatic pattern: fine pyramid grid
    const img = g.getImageData(0, 0, 512, 256);
    const d = img.data;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
      const px = (x % 6) / 6 - 0.5, py = (y % 6) / 6 - 0.5;
      const k = 1 - (Math.abs(px) + Math.abs(py)) * (emissive ? 0.45 : 0.25);
      const i = (y * 512 + x) * 4;
      d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
    }
    g.putImageData(img, 0, 0);
    // dead insects collected in the lens (dark specks, mostly near edges)
    for (let i = 0; i < 26; i++) {
      const edge = rng.chance(0.75);
      const x = edge ? (rng.chance(0.5) ? rng.float(5, 70) : rng.float(440, 507)) : rng.float(20, 490);
      const y = rng.float(10, 246);
      g.fillStyle = `rgba(10,8,5,${rng.float(0.5, 0.9)})`;
      g.beginPath();
      g.ellipse(x, y, rng.float(1.5, 4), rng.float(1, 2.5), rng.float(0, 3), 0, Math.PI * 2);
      g.fill();
    }
    // dust shadow along one side
    const ds = g.createLinearGradient(0, 0, 0, 256);
    ds.addColorStop(0, 'rgba(60,50,30,0.25)'); ds.addColorStop(0.2, 'rgba(0,0,0,0)');
    g.fillStyle = ds; g.fillRect(0, 0, 512, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  LENS_TEX = { on3: make(3, true), on2: make(2, true), off: make(0, false) };
  return LENS_TEX;
}

export class FlickerModel {
  constructor(seed, kind = 'ballast') {
    this.rng = new RNG(seed);
    this.kind = kind;
    this.t = 0;
    this.next = this.rng.float(1.5, 9);
    this.event = null;
    this.value = 1;
    this.onEvent = null;
  }
  update(dt) {
    this.t += dt;
    const r = this.rng;
    if (!this.event && this.t >= this.next) {
      const roll = r.next();
      if (this.kind === 'pulse') this.event = { type: 'pulse', dur: r.float(2, 5), t: 0 };
      else if (roll < 0.45) this.event = { type: 'stutter', dur: r.float(0.18, 0.45), t: 0, n: r.int(3, 7) };
      else if (roll < 0.8) this.event = { type: 'dip', dur: r.float(0.12, 0.5), t: 0, depth: r.float(0.35, 0.6) };
      else this.event = { type: 'blackout', dur: r.float(0.45, 0.75), t: 0 };
      if (this.onEvent) this.onEvent(this.event.type);
    }
    let v = 1;
    if (this.event) {
      const e = this.event;
      e.t += dt;
      const p = e.t / e.dur;
      if (e.type === 'stutter') {
        const phase = Math.floor(p * e.n * 2);
        v = phase % 2 === 0 ? 0.05 : 1;
      } else if (e.type === 'dip') {
        v = 1 - e.depth * Math.sin(Math.PI * p) * (0.85 + 0.15 * Math.sin(this.t * 754));
      } else if (e.type === 'blackout') {
        if (p < 0.82) v = 0;
        else v = Math.floor(e.t * 40) % 2 ? 1 : 0.1; // restrike stutter
      } else if (e.type === 'pulse') {
        v = 0.35 + 0.35 * Math.sin(this.t * 3.1) + 0.1 * Math.sin(this.t * 17);
      }
      if (p >= 1) { this.event = null; this.next = this.t + (this.kind === 'pulse' ? r.float(0.2, 1) : r.float(2.5, 14)); v = 1; }
    }
    this.value = v;
    return v;
  }
}

/** Global registry of every fixture in the world. */
export class FixtureSystem {
  constructor() {
    this.list = [];
    this.nextId = 1; // 0 reserved
    this.ALWAYS_ON = 1023;
    fixtureTable.set(this.ALWAYS_ON, 1);
    fixtureTable.set(0, 1);
  }
  reserve(n) { const b = this.nextId; this.nextId += n; return b; }
  register(f) { this.list.push(f); return f; }
  nearest(pos, maxDist = 8) {
    let best = null, bd = maxDist * maxDist;
    for (const f of this.list) {
      if (f.state === 'off') continue;
      const d = f.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }
  update(dt) {
    for (const f of this.list) {
      if (f.gid === undefined) continue;
      let v = f.dead ? 0 : 1;
      if (f.flicker && !f.dead) v *= f.flicker.update(dt);
      if (f.override !== undefined) v = f.override;
      v *= f.scriptMul !== undefined ? f.scriptMul : 1;
      if (f.kill > 0) v *= Math.max(0, 1 - f.kill);
      f.value = v;
      fixtureTable.set(f.gid, v);
    }
    fixtureTable.flush();
  }
}
