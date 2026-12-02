// Runtime world: instantiates baked modules (static architecture + lightmaps),
// resolves materials per module instance, renders fixture lenses, registers
// colliders and exposes module anchors in world space for props / gameplay.

import * as THREE from 'three';
import { StaticBuilder } from './StaticBuilder.js';
import { MODULES } from './modules/index.js';
import { MATS } from './materialDefs.js';
import { createSurface } from '../core/Materials.js';
import { FixtureSystem, FlickerModel, lensTextures } from './Fixtures.js';
import { FLUOR } from './modules/kit.js';

let UID = 0;

export class World {
  constructor({ scene, assets, physics, quality }) {
    this.scene = scene;
    this.assets = assets;
    this.physics = physics;
    this.q = quality;
    this.instances = [];
    this.matCache = new Map();
    this.fixtures = new FixtureSystem();
    this.envs = {};
  }

  /** Resolve a material key for a module instance. mode: 'lm' | 'probe' */
  material(key, inst, mode = 'probe', extra = {}) {
    const cacheKey = `${key}|${mode}|${inst ? inst.uid : 'none'}|${extra.cacheTag || Object.keys(extra).sort().join(',')}`;
    if (this.matCache.has(cacheKey)) return this.matCache.get(cacheKey);
    const def = MATS[key] || { color: [0.5, 0.5, 0.5] };
    const tex = def.tex ? this.assets.textures[def.tex] : null;
    const bake = inst && inst.bake;
    const env = inst ? inst.env : null;
    const opts = {
      tex: tex || undefined,
      colorLinear: def.color,
      roughness: def.roughness !== undefined ? def.roughness : 0.8,
      metalness: def.metalness || 0,
      desat: def.desat || 0,
      macro: def.macro,
      dust: def.dust || 0,
      puddle: def.puddle || 0,
      wet: def.wet || 0,
      reflect: def.reflect || 0,
      normalScale: def.normalScale !== undefined ? def.normalScale : 1,
      sheen: def.sheen,
      antiTile: this.q.antiTile && (def.antiTile !== false),
      envMap: env ? env.texture : null,
      envMapIntensity: env ? env.intensity * (def.envScale !== undefined ? def.envScale : 1) : 0,
      side: def.side,
      ...extra,
    };
    if (bake && mode === 'lm') {
      opts.lightmap = bake;
      opts.idBases = inst.idBases;
      opts.idSlot = inst.idSlot;
    } else if (bake && this.q.probeLighting) {
      opts.probes = bake;
      opts.probeInv = inst.inverse;
      opts.idBases = inst.idBases;
      opts.idSlot = inst.idSlot;
    }
    const m = createSurface(opts);
    m.userData.key = key;
    this.matCache.set(cacheKey, m);
    return m;
  }

  async addModule(type, { position = [0, 0, 0], rotY = 0, zone = {}, idBases = null, idSlot = 256, name } = {}) {
    const def = MODULES[type];
    if (!def) throw new Error('Unknown module ' + type);
    const sb = new StaticBuilder(type, { density: def.density || 10 });
    def.build(sb);
    const fin = sb.finalize();
    const inst = {
      uid: ++UID, type, name: name || type, fin, zone: { ...(def.zone || {}), ...zone },
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1)),
      group: new THREE.Group(), fixtures: [], rotY, position: new THREE.Vector3(...position),
    };
    inst.inverse = inst.matrix.clone().invert();
    inst.group.matrixAutoUpdate = false;
    inst.group.matrix.copy(inst.matrix);
    inst.group.name = inst.name;
    inst.bake = await this.assets.loadBake(type, fin.hash);
    // global fixture ids
    const nLights = fin.lights.length;
    const base = this.fixtures.reserve(Math.max(1, nLights));
    inst.idBase = base;
    inst.idBases = idBases ? idBases(base) : [base, this.fixtures.ALWAYS_ON, this.fixtures.ALWAYS_ON];
    inst.idSlot = idSlot;
    // environment (HDRI reflections scaled to the module's light level)
    const envKey = inst.zone.env || 'office';
    const env = await this.assets.loadHDR(envKey);
    if (env) {
      const avgIrr = inst.bake ? inst.bake.avgIrradiance : 40;
      const zoneLum = avgIrr * 0.45 / Math.PI;
      const hdrLum = 0.2126 * env.average[0] + 0.7152 * env.average[1] + 0.0722 * env.average[2];
      inst.env = { texture: env.texture, intensity: (zoneLum / Math.max(1e-4, hdrLum)) * (inst.zone.envBoost || 1) };
    }

    // static meshes
    for (const [key, geo] of fin.meshes) {
      const noLm = key.endsWith('#nolm');
      const matKey = noLm ? key.slice(0, -5) : key;
      const mat = this.material(matKey, inst, noLm ? 'probe' : 'lm');
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !['carpet', 'ceil_tile', 'plenum'].includes(matKey);
      mesh.receiveShadow = true;
      mesh.name = `${inst.name}:${key}`;
      mesh.matrixAutoUpdate = false;
      inst.group.add(mesh);
    }
    // physics colliders
    if (this.physics) {
      for (const c of fin.colliders) {
        if (c.type === 'box') this.physics.addStaticBox(c.min, c.max, inst.matrix, c.tag);
        else if (c.type === 'obb') this.physics.addStaticOBB(c.center, c.half, c.quat, inst.matrix);
        else if (c.type === 'trimesh') this.physics.addStaticTrimesh(c.positions, inst.matrix);
        else if (c.type === 'cyl') this.physics.addStaticCylinder(c.center, c.r, c.hh, inst.matrix, c.tag);
      }
    }
    // fixture lenses + registry
    this._buildFixtures(inst, sb);
    inst.anchors = this._worldAnchors(fin.anchors, inst.matrix, rotY);
    inst.bounds = fin.bounds.clone().applyMatrix4(inst.matrix);
    inst.sb = sb;
    this.scene.add(inst.group);
    this.instances.push(inst);
    return inst;
  }

  _worldAnchors(anchors, m, rotY) {
    const out = {};
    const tp = (p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m);
    const conv = (v) => {
      if (Array.isArray(v) && v.length === 3 && typeof v[0] === 'number') return tp(v);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const o = {};
        for (const [k, val] of Object.entries(v)) {
          if (Array.isArray(val) && val.length === 3 && typeof val[0] === 'number') o[k] = tp(val);
          else if (/rot|yaw/i.test(k) && typeof val === 'number') o[k] = val + rotY;
          else o[k] = val;
        }
        o._local = v;
        return o;
      }
      return v;
    };
    for (const [k, list] of Object.entries(anchors)) out[k] = list.map(conv);
    return out;
  }

  _buildFixtures(inst, sb) {
    const list = sb.fixtures || [];
    const lt = lensTextures();
    const groups = { on3: [], on2: [], off: [] };
    for (const f of list) {
      const wp = new THREE.Vector3(...f.pos).applyMatrix4(inst.matrix);
      const rec = {
        inst, local: f.localId, gid: f.localId !== undefined ? inst.idBase + f.localId : undefined,
        pos: wp, state: f.state, half: f.half, key: f.key,
        flicker: f.flicker ? new FlickerModel(inst.uid * 1000 + (f.localId || 0), 'ballast') : null,
        value: 1, kill: 0,
      };
      this.fixtures.register(rec);
      inst.fixtures.push(rec);
      const g = f.state === 'off' ? 'off' : f.state === 'half' ? 'on2' : 'on3';
      groups[g].push({ f, rec });
    }
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(Math.PI / 2); // face down
    for (const [g, items] of Object.entries(groups)) {
      if (!items.length) continue;
      let mat;
      if (g === 'off') {
        mat = this.material('lens_off', inst, 'probe', { tex: { albedo: lt.off }, cacheTag: 'lensoff' });
      } else {
        // emissive luminance of a Lambertian lens: L = flux / (pi * A)
        const A = 4 * items[0].f.half[0] * items[0].f.half[1];
        const L = (4300 * (g === 'on2' ? 0.62 : 1)) / (Math.PI * A);
        mat = createSurface({ colorLinear: [0.02, 0.02, 0.02], roughness: 0.3, emissiveLinear: FLUOR, emissiveIntensity: L * 1.15, fixtureEmit: true });
        mat.emissiveMap = lt[g];
      }
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      const ids = new Float32Array(items.length);
      const m4 = new THREE.Matrix4();
      items.forEach(({ f, rec }, i) => {
        const sx = f.half[0] * 2, sz = f.half[1] * 2;
        const rot = f.along === 'z' ? Math.PI / 2 : 0;
        m4.compose(new THREE.Vector3(...f.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(f.along === 'z' ? sz : sx, 1, f.along === 'z' ? sx : sz));
        mesh.setMatrixAt(i, m4);
        ids[i] = rec.gid !== undefined ? rec.gid : 0;
      });
      geo.setAttribute('aFixtureId', new THREE.InstancedBufferAttribute(ids, 1));
      mesh.geometry = geo.clone();
      mesh.geometry.setAttribute('aFixtureId', new THREE.InstancedBufferAttribute(ids, 1));
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.name = `${inst.name}:lens_${g}`;
      inst.group.add(mesh);
    }
  }

  zoneAt(pos) {
    for (const inst of this.instances) {
      const b = inst.bounds;
      if (pos.x >= b.min.x - 0.05 && pos.x <= b.max.x + 0.05 && pos.z >= b.min.z - 0.05 && pos.z <= b.max.z + 0.05 && pos.y >= b.min.y - 1 && pos.y <= b.max.y + 0.5) return inst;
    }
    return null;
  }

  /** Approximate illuminance (lux) at a world position from the probe volume (with fixture modulation). */
  lightLevel(pos) {
    const inst = this.zoneAt(pos);
    if (!inst || !inst.bake) return 0;
    const lp = pos.clone().applyMatrix4(inst.inverse);
    const E = inst.bake.sampleIrradiance(lp.x, lp.y, lp.z);
    const [i1, i2, f1, f2] = inst.bake.probeIdsAt(lp.x, lp.y, lp.z);
    const val = (id) => {
      if (id >= 255) return 1;
      const f = inst.fixtures.find((r) => r.local === id);
      return f ? f.value : 1;
    };
    return E * (1 - f1 * (1 - val(i1)) - f2 * (1 - val(i2)));
  }

  update(dt) { this.fixtures.update(dt); }
}
