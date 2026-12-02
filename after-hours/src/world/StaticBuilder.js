// Collects the static architecture of one module (room/zone chunk), generates
// unique lightmap UVs (uv1) by projecting triangles into planar charts and
// packing them into an atlas, merges geometry per material, and records the
// bake inputs (triangles, albedo, light emitters) and physics colliders.
// Runs both in the browser and in Node (offline light baker).

import * as THREE from 'three';
import { boxMapUV } from './geom.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _m3 = new THREE.Matrix3();

export class StaticBuilder {
  constructor(moduleId, { density = 10, padding = 2 } = {}) {
    this.id = moduleId;
    this.density = density;
    this.padding = padding;
    this.parts = [];      // { geo (module space, non-indexed), mat, lightmap, density }
    this.colliders = [];  // { type:'box', center:[...], half:[...], quat:[...] } | { type:'trimesh', ... }
    this.lights = [];     // area emitters for the baker
    this.anchors = {};    // named points for gameplay (spawns, hide spots, doors...)
    this.bounds = new THREE.Box3();
    this.nav = [];        // walkable rectangles [x0,z0,x1,z1,y]
    this.blockers = [];   // nav blockers [x0,z0,x1,z1]
    this.extent = null;   // explicit module extent (min,max) overriding geometry bounds
  }

  /**
   * Add geometry. geo is in local space; matrix places it in module space.
   * opts: lightmap (bool, default true), density (texels/m), uv: 'world'|'local', collider: 'box'|'trimesh'|null
   */
  add(geo, mat, matrix = null, opts = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) {
      g.applyMatrix4(matrix);
      // keep normals normalised even with scale
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i++) { _n.fromBufferAttribute(n, i).normalize(); n.setXYZ(i, _n.x, _n.y, _n.z); }
    }
    if (opts.uv === 'world' || !g.attributes.uv) boxMapUV(g, 1, opts.uvOffset || [0, 0, 0]);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const lightmap = opts.lightmap !== false;
    this.parts.push({ geo: g, mat, lightmap, density: opts.density || this.density, lmGroup: opts.lmGroup || null, lmAxis: opts.lmAxis || null, bakeOnly: !!opts.bakeOnly });
    g.computeBoundingBox();
    if (opts.bakeOnly) return g;
    this.bounds.union(g.boundingBox);
    if (opts.collider === 'box') {
      const bb = g.boundingBox;
      this.colliders.push({ type: 'box', min: bb.min.toArray(), max: bb.max.toArray(), tag: opts.tag });
    } else if (opts.collider === 'trimesh') {
      this.colliders.push({ type: 'trimesh', positions: Array.from(g.attributes.position.array), tag: opts.tag });
    }
    return g;
  }

  /** Axis aligned collider without geometry (invisible ramps, blockers). */
  collider(min, max, tag) { this.colliders.push({ type: 'box', min, max, tag }); }
  /** Oriented box collider (e.g. stair ramps). */
  obb(center, half, quat, tag) { this.colliders.push({ type: 'obb', center, half, quat, tag }); }
  /** Upright cylinder collider. */
  cyl(center, radius, halfHeight, tag) { this.colliders.push({ type: 'cyl', center, r: radius, hh: halfHeight, tag }); }

  /** Rectangular Lambertian emitter (fixture lens etc.). */
  light(l) {
    // l: { id, pos:[x,y,z], normal:[...], u:[...half extent vec], v:[...], flux (lm), color [r,g,b] linear, slot? }
    this.lights.push({ slot: 0, ...l });
    return l;
  }

  anchor(name, value) { (this.anchors[name] = this.anchors[name] || []).push(value); }
  walk(x0, z0, x1, z1, y = 0) { this.nav.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y]); }
  block(x0, z0, x1, z1) { this.blockers.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]); }

  // ---------------------------------------------------------------- lightmap UVs
  _charts(part) {
    const pos = part.geo.attributes.position;
    const triCount = pos.count / 3;
    const dirOf = new Int8Array(triCount);
    for (let t = 0; t < triCount; t++) {
      _a.fromBufferAttribute(pos, t * 3); _b.fromBufferAttribute(pos, t * 3 + 1); _c.fromBufferAttribute(pos, t * 3 + 2);
      _n.subVectors(_b, _a).cross(_c.sub(_a));
      const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
      if (ax >= ay && ax >= az) dirOf[t] = _n.x >= 0 ? 0 : 1;
      else if (ay >= az) dirOf[t] = _n.y >= 0 ? 2 : 3;
      else dirOf[t] = _n.z >= 0 ? 4 : 5;
    }
    // union-find over triangles that share a vertex position within the same direction
    const parent = new Int32Array(triCount).map((_, i) => i);
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const keyMap = new Map();
    const q = (v) => Math.round(v * 2000);
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 3; k++) {
        const i = t * 3 + k;
        const key = `${dirOf[t]}:${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`;
        const o = keyMap.get(key);
        if (o === undefined) keyMap.set(key, t);
        else { const ra = find(o), rb = find(t); if (ra !== rb) parent[ra] = rb; }
      }
    }
    const groups = new Map();
    for (let t = 0; t < triCount; t++) {
      const r = find(t);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(t);
    }
    const charts = [];
    for (const tris of groups.values()) {
      const dir = dirOf[tris[0]];
      const proj = (i) => {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        switch (dir) {
          case 0: return [-z, y]; case 1: return [z, y];
          case 2: return [x, -z]; case 3: return [x, z];
          case 4: return [x, y]; default: return [-x, y];
        }
      };
      let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
      const uvs = [];
      for (const t of tris) for (let k = 0; k < 3; k++) {
        const p = proj(t * 3 + k);
        uvs.push(p);
        if (p[0] < minU) minU = p[0]; if (p[0] > maxU) maxU = p[0];
        if (p[1] < minV) minV = p[1]; if (p[1] > maxV) maxV = p[1];
      }
      const d = part.density;
      const w = Math.max(1, Math.ceil((maxU - minU) * d)), h = Math.max(1, Math.ceil((maxV - minV) * d));
      charts.push({ part, tris, uvs, minU, minV, w, h, d });
    }
    return charts;
  }

  // One planar chart for a set of (nearly coplanar) parts, projected along lmAxis.
  _groupChart(list) {
    const axis = list[0].lmAxis || 'ny';
    const proj = {
      px: (x, y, z) => [-z, y], nx: (x, y, z) => [z, y],
      py: (x, y, z) => [x, -z], ny: (x, y, z) => [x, z],
      pz: (x, y, z) => [x, y], nz: (x, y, z) => [-x, y],
    }[axis];
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const p of list) {
      const P = p.geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const [u, v] = proj(P.getX(i), P.getY(i), P.getZ(i));
        if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
    }
    const d = list[0].density;
    return {
      group: list.map((part) => ({ part })), proj, minU, minV, d,
      w: Math.max(1, Math.ceil((maxU - minU) * d)), h: Math.max(1, Math.ceil((maxV - minV) * d)),
    };
  }

  _pack(charts) {
    const pad = this.padding;
    let area = 0;
    for (const c of charts) area += (c.w + pad * 2) * (c.h + pad * 2);
    let W = 256;
    while (W * W < area * 1.25) W *= 2;
    W = Math.min(W, 4096);
    charts.sort((a, b) => (b.h - a.h) || (b.w - a.w));
    for (let attempt = 0; attempt < 6; attempt++) {
      let x = 0, y = 0, rowH = 0, ok = true;
      for (const c of charts) {
        const cw = c.w + pad * 2, ch = c.h + pad * 2;
        if (cw > W) { ok = false; break; }
        if (x + cw > W) { x = 0; y += rowH; rowH = 0; }
        c.x = x + pad; c.y = y + pad;
        x += cw; rowH = Math.max(rowH, ch);
      }
      const H = y + rowH;
      if (ok) {
        let HH = 64; while (HH < H) HH *= 2;
        if (HH <= 4096) return { W, H: HH };
      }
      W *= 2;
    }
    throw new Error(`Lightmap atlas overflow for module ${this.id}`);
  }

  /**
   * Finalise: computes uv1, merges per material.
   * returns { meshes: Map(matKey → BufferGeometry), atlas:{W,H}, bake:{...}, colliders, lights, anchors, bounds }
   */
  finalize() {
    const lmParts = this.parts.filter((p) => p.lightmap);
    let charts = [];
    const groups = new Map();
    for (const p of lmParts) {
      if (p.lmGroup) { if (!groups.has(p.lmGroup)) groups.set(p.lmGroup, []); groups.get(p.lmGroup).push(p); }
      else charts = charts.concat(this._charts(p));
    }
    for (const list of groups.values()) charts.push(this._groupChart(list));
    const atlas = charts.length ? this._pack(charts) : { W: 1, H: 1 };
    for (const p of this.parts) p.uv1 = new Float32Array((p.geo.attributes.position.count) * 2);
    for (const c of charts) {
      if (c.group) {
        for (const e of c.group) {
          const P = e.part.geo.attributes.position;
          for (let i = 0; i < P.count; i++) {
            const [u, v] = c.proj(P.getX(i), P.getY(i), P.getZ(i));
            e.part.uv1[i * 2] = (c.x + (u - c.minU) * c.d) / atlas.W;
            e.part.uv1[i * 2 + 1] = (c.y + (v - c.minV) * c.d) / atlas.H;
          }
        }
        continue;
      }
      let k = 0;
      for (const t of c.tris) for (let j = 0; j < 3; j++) {
        const [u, v] = c.uvs[k++];
        const i = t * 3 + j;
        c.part.uv1[i * 2] = (c.x + (u - c.minU) * c.d) / atlas.W;
        c.part.uv1[i * 2 + 1] = (c.y + (v - c.minV) * c.d) / atlas.H;
      }
    }
    for (const p of this.parts) p.geo.setAttribute('uv1', new THREE.BufferAttribute(p.uv1, 2));

    // merge per material (lightmapped and non-lightmapped separately)
    const byMat = new Map();
    for (const p of this.parts) {
      if (p.bakeOnly) continue;
      const key = p.mat + (p.lightmap ? '' : '#nolm');
      if (!byMat.has(key)) byMat.set(key, []);
      byMat.get(key).push(p.geo);
    }
    const meshes = new Map();
    for (const [key, list] of byMat) {
      let count = 0;
      for (const g of list) count += g.attributes.position.count;
      const P = new Float32Array(count * 3), N = new Float32Array(count * 3), U = new Float32Array(count * 2), U1 = new Float32Array(count * 2);
      let o = 0;
      for (const g of list) {
        P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3);
        U.set(g.attributes.uv.array, o * 2); U1.set(g.attributes.uv1.array, o * 2);
        o += g.attributes.position.count;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      geo.setAttribute('uv1', new THREE.BufferAttribute(U1, 2));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      meshes.set(key, geo);
    }
    // geometry hash so a stale bake is detected at runtime
    let h = 0;
    for (const p of lmParts) {
      const a = p.geo.attributes.position.array;
      for (let i = 0; i < a.length; i += 7) h = (h * 31 + Math.round(a[i] * 100)) | 0;
      h = (h * 31 + a.length) | 0;
    }
    return {
      id: this.id, meshes, atlas, hash: h >>> 0,
      colliders: this.colliders, lights: this.lights, anchors: this.anchors,
      bounds: this.extent ? new THREE.Box3(new THREE.Vector3(...this.extent[0]), new THREE.Vector3(...this.extent[1])) : this.bounds, nav: this.nav, blockers: this.blockers,
      parts: this.parts,
    };
  }
}

/** Flatten a finalized module into baker input arrays. albedoOf(matKey) → [r,g,b] linear. */
export function bakeInput(fin, albedoOf) {
  const lmParts = fin.parts.filter((p) => p.lightmap);
  const allParts = fin.parts;
  let triCount = 0;
  for (const p of allParts) triCount += p.geo.attributes.position.count / 3;
  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const uv1 = new Float32Array(triCount * 6);
  const albedo = new Float32Array(triCount * 3);
  const lit = new Uint8Array(triCount); // 1 = has lightmap texels
  let t = 0;
  for (const p of allParts) {
    const P = p.geo.attributes.position.array, N = p.geo.attributes.normal.array, U = p.geo.attributes.uv1.array;
    const n = P.length / 9;
    positions.set(P, t * 9); normals.set(N, t * 9); uv1.set(U, t * 6);
    const al = albedoOf(p.mat);
    for (let i = 0; i < n; i++) { albedo[(t + i) * 3] = al[0]; albedo[(t + i) * 3 + 1] = al[1]; albedo[(t + i) * 3 + 2] = al[2]; lit[t + i] = p.lightmap ? 1 : 0; }
    t += n;
  }
  void lmParts; void _m3;
  return { positions, normals, uv1, albedo, lit, triCount, atlasW: fin.atlas.W, atlasH: fin.atlas.H, lights: fin.lights, bounds: [fin.bounds.min.toArray(), fin.bounds.max.toArray()], hash: fin.hash };
}
