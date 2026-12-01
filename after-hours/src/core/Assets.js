// Asset loading: manifest, KTX2 PBR texture sets (tiered 1K/2K), HDR environments
// (PMREM-filtered), and baked lighting (lightmaps, fixture-id maps, probe volumes).

import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

// asset locations can be overridden at build time (the hosted play/ build reuses ../public/)
const BASE = import.meta.env.VITE_ASSET_BASE || './assets/';
const BASIS = import.meta.env.VITE_BASIS_PATH || './basis/';

export class Assets {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.q = quality;
    this.textures = {};
    this.hdr = {};
    this.env = {};
    this.bakes = {};
    this.manifest = null;
    this.ktx2 = new KTX2Loader().setTranscoderPath(BASIS).detectSupport(renderer);
    this.hdrLoader = new HDRLoader();
    this.texLoader = new THREE.TextureLoader();
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  async loadManifest() {
    const r = await fetch(BASE + 'manifest.json');
    if (!r.ok) throw new Error('Missing assets/manifest.json — run "npm run assets"');
    this.manifest = await r.json();
    return this.manifest;
  }

  _ktx(url) {
    return new Promise((res, rej) => this.ktx2.load(BASE + url, res, undefined, rej));
  }

  /** Load every texture set at the current tier. onProgress(fraction). */
  async loadTextures(onProgress) {
    const tier = this.q.texTier;
    const entries = Object.entries(this.manifest.textures);
    let done = 0;
    const total = entries.length * 3;
    const aniso = Math.min(this.q.anisotropy || 4, this.renderer.capabilities.getMaxAnisotropy());
    await Promise.all(entries.map(async ([key, t]) => {
      const set = { size: t.size, avgAlbedo: t.avgAlbedo };
      await Promise.all(['albedo', 'normal', 'orm'].map(async (m) => {
        const tex = await this._ktx(t.tiers[tier][m]);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = aniso;
        tex.repeat.set(1 / t.size[0], 1 / t.size[1]);
        if (m === 'albedo') tex.colorSpace = THREE.SRGBColorSpace;
        else tex.colorSpace = THREE.NoColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        set[m] = tex;
        done++; onProgress && onProgress(done / total);
      }));
      this.textures[key] = set;
    }));
  }

  async loadHDR(key) {
    if (this.env[key]) return this.env[key];
    const h = this.manifest.hdris[key];
    if (!h) return null;
    const tex = await new Promise((res, rej) => this.hdrLoader.load(BASE + h.file, res, undefined, rej));
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const env = this.pmrem.fromEquirectangular(tex).texture;
    this.hdr[key] = tex;
    this.env[key] = { texture: env, average: h.average, raw: tex };
    return this.env[key];
  }

  async loadBackplate(key) {
    const h = this.manifest.hdris[key];
    if (!h || !h.backplate) return null;
    const tex = await this.texLoader.loadAsync(BASE + h.backplate);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  }

  /** Baked lighting for a module; returns null if missing or stale (hash mismatch). */
  async loadBake(id, expectedHash) {
    if (this.bakes[id] !== undefined) return this.bakes[id];
    try {
      const meta = await (await fetch(`${BASE}bake/${id}.json`)).json();
      if (expectedHash !== undefined && meta.hash !== expectedHash) {
        console.warn(`[bake] ${id}: geometry changed since bake (run "npm run bake -- ${id}")`);
      }
      const [lmTex, idTex, probesBuf] = await Promise.all([
        this.texLoader.loadAsync(`${BASE}bake/${id}.lm.png`),
        this.texLoader.loadAsync(`${BASE}bake/${id}.id.png`),
        fetch(`${BASE}bake/${id}.probes.bin`).then((r) => r.arrayBuffer()),
      ]);
      lmTex.colorSpace = THREE.NoColorSpace; lmTex.flipY = false; lmTex.generateMipmaps = false;
      lmTex.minFilter = THREE.LinearFilter; lmTex.magFilter = THREE.LinearFilter; lmTex.needsUpdate = true;
      idTex.colorSpace = THREE.NoColorSpace; idTex.flipY = false; idTex.generateMipmaps = false;
      idTex.minFilter = THREE.NearestFilter; idTex.magFilter = THREE.NearestFilter; idTex.needsUpdate = true;
      const [nx, ny, nz] = meta.probes.dims;
      const NP = nx * ny * nz;
      const sh = new Float32Array(probesBuf, 0, NP * 12);
      const ids = new Uint8Array(probesBuf, NP * 12 * 4, NP * 4);
      const mk = (offs) => {
        const data = new Uint16Array(NP * 4);
        for (let i = 0; i < NP; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(Math.max(-60000, Math.min(60000, sh[i * 12 + offs + c])));
        const t = new THREE.Data3DTexture(data, nx, ny, nz);
        t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
        t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
        t.needsUpdate = true;
        return t;
      };
      const idT = new THREE.Data3DTexture(new Uint8Array(ids), nx, ny, nz);
      idT.format = THREE.RGBAFormat; idT.type = THREE.UnsignedByteType;
      idT.minFilter = THREE.NearestFilter; idT.magFilter = THREE.NearestFilter; idT.needsUpdate = true;
      const bake = {
        id, meta, lmTex, idTex, width: meta.width, height: meta.height, eps: meta.eps, logRange: meta.logRange,
        avgIrradiance: meta.avgIrradiance,
        probeTex: [mk(0), mk(4), mk(8), idT],
        probeOrigin: meta.probes.origin, probeSpacing: meta.probes.spacing, probeDims: meta.probes.dims,
        stale: expectedHash !== undefined && meta.hash !== expectedHash,
        // CPU probe sampling (for fear/darkness estimates & AI light checks)
        sampleIrradiance: (lx, ly, lz) => {
          const o = meta.probes.origin, s = meta.probes.spacing;
          const fx = Math.max(0, Math.min(nx - 1, (lx - o[0]) / s[0]));
          const fy = Math.max(0, Math.min(ny - 1, (ly - o[1]) / s[1]));
          const fz = Math.max(0, Math.min(nz - 1, (lz - o[2]) / s[2]));
          const i = Math.round(fx) + nx * (Math.round(fy) + ny * Math.round(fz));
          const a = sh.subarray(i * 12, i * 12 + 12);
          return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
        },
        probeIdsAt: (lx, ly, lz) => {
          const o = meta.probes.origin, s = meta.probes.spacing;
          const ix = Math.max(0, Math.min(nx - 1, Math.round((lx - o[0]) / s[0])));
          const iy = Math.max(0, Math.min(ny - 1, Math.round((ly - o[1]) / s[1])));
          const iz = Math.max(0, Math.min(nz - 1, Math.round((lz - o[2]) / s[2])));
          const i = ix + nx * (iy + ny * iz);
          return [ids[i * 4], ids[i * 4 + 1], (ids[i * 4 + 2] >> 4) / 15, (ids[i * 4 + 2] & 15) / 15];
        },
      };
      this.bakes[id] = bake;
      return bake;
    } catch (e) {
      console.warn(`[bake] ${id} unavailable`, e);
      this.bakes[id] = null;
      return null;
    }
  }
}
