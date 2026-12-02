// Navigation grid for the entity: 0.4 m cells over every module's walkable
// rectangles (plus door openings), validated against the physics world with a
// capsule overlap so furniture, walls and pillars block. A* with octile
// heuristic + line-of-sight string pulling. Connected components = areas.

import * as THREE from 'three';
import { GROUP_STATIC } from '../core/Physics.js';

const CELL = 0.4;
const TINY_AREA = 12;   // cells (≈2 m²)

class Heap {
  constructor() { this.a = []; }
  push(n, f) { this.a.push([f, n]); let i = this.a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.a[p][0] <= this.a[i][0]) break; [this.a[p], this.a[i]] = [this.a[i], this.a[p]]; i = p; } }
  pop() { const top = this.a[0]; const last = this.a.pop(); if (this.a.length) { this.a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < this.a.length && this.a[l][0] < this.a[m][0]) m = l; if (r < this.a.length && this.a[r][0] < this.a[m][0]) m = r; if (m === i) break; [this.a[m], this.a[i]] = [this.a[i], this.a[m]]; i = m; } } return top[1]; }
  get size() { return this.a.length; }
}

export class NavGrid {
  constructor(physics) {
    this.physics = physics;
    this.cells = new Map();   // key → { x, z, y, area, blocked }
    this.blockedDoors = new Map(); // key → door
  }
  key(ix, iz) { return ix * 100000 + iz; }
  toCell(v) { return [Math.floor(v.x / CELL), Math.floor(v.z / CELL)]; }
  center(ix, iz, y = 0) { return new THREE.Vector3((ix + 0.5) * CELL, y, (iz + 0.5) * CELL); }

  /** rects: [{ min: Vector3, max: Vector3, y }] in world space. */
  build(rects) {
    const R = this.physics.R;
    const shape = new R.Capsule(0.5, 0.2);
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    const groups = (0xffff << 16) | GROUP_STATIC;
    for (const r of rects) {
      const [x0, z0] = this.toCell(r.min), [x1, z1] = this.toCell(r.max);
      for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        if (this.cells.has(k)) continue;
        const c = this.center(ix, iz, r.y);
        if (c.x < r.min.x || c.x > r.max.x || c.z < r.min.z || c.z > r.max.z) continue;
        const hit = this.physics.world.intersectionWithShape({ x: c.x, y: r.y + 0.78, z: c.z }, rot, shape, undefined, groups);
        if (hit) continue;
        this.cells.set(k, { ix, iz, y: r.y, area: -1 });
      }
    }
    // connected components
    let area = 0;
    for (const c of this.cells.values()) {
      if (c.area >= 0) continue;
      const stack = [c]; c.area = area;
      while (stack.length) {
        const n = stack.pop();
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const m = this.cells.get(this.key(n.ix + dx, n.iz + dz));
          if (m && m.area < 0 && Math.abs(m.y - n.y) < 0.5) { m.area = area; stack.push(m); }
        }
      }
      area++;
    }
    this.areaCount = area;
    // little walkable pockets boxed in by furniture (between desk legs, behind
    // a pedestal) are useless for pathing — keep them out of spawns and targets
    this.areaSize = new Map();
    for (const c of this.cells.values()) this.areaSize.set(c.area, (this.areaSize.get(c.area) || 0) + 1);
    for (const c of this.cells.values()) c.tiny = this.areaSize.get(c.area) < TINY_AREA;
  }

  cellAt(v) { const [ix, iz] = this.toCell(v); return this.cells.get(this.key(ix, iz)); }

  nearest(v, maxR = 3, allowTiny = false) {
    const [ix, iz] = this.toCell(v);
    let best = null, bd = Infinity;
    const R = Math.ceil(maxR / CELL);
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      const c = this.cells.get(this.key(ix + dx, iz + dz));
      if (!c || this._blocked(c) || (c.tiny && !allowTiny)) continue;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  areaOf(v) { const c = this.nearest(v, 1.5); return c ? c.area : -1; }

  _blocked(c) {
    const d = this.blockedDoors.get(this.key(c.ix, c.iz));
    return !!(d && d.locked);
  }

  markDoor(door, rect) {
    const [x0, z0] = this.toCell(rect.min), [x1, z1] = this.toCell(rect.max);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) this.blockedDoors.set(this.key(ix, iz), door);
  }

  findPath(from, to, maxIter = 9000) {
    const s = this.nearest(from), t = this.nearest(to);
    if (!s || !t || s.area !== t.area) return null;
    const open = new Heap();
    const g = new Map(), came = new Map();
    const sk = this.key(s.ix, s.iz), tk = this.key(t.ix, t.iz);
    g.set(sk, 0); open.push(s, 0);
    const h = (c) => { const dx = Math.abs(c.ix - t.ix), dz = Math.abs(c.iz - t.iz); return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz); };
    let it = 0, found = false;
    const closed = new Set();
    while (open.size && it++ < maxIter) {
      const c = open.pop();
      const ck = this.key(c.ix, c.iz);
      if (ck === tk) { found = true; break; }
      if (closed.has(ck)) continue;
      closed.add(ck);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue;
        const n = this.cells.get(this.key(c.ix + dx, c.iz + dz));
        if (!n || this._blocked(n)) continue;
        if (dx && dz && (!this.cells.get(this.key(c.ix + dx, c.iz)) || !this.cells.get(this.key(c.ix, c.iz + dz)))) continue;
        const nk = this.key(n.ix, n.iz);
        const ng = g.get(ck) + (dx && dz ? Math.SQRT2 : 1);
        if (ng < (g.has(nk) ? g.get(nk) : Infinity)) { g.set(nk, ng); came.set(nk, c); open.push(n, ng + h(n)); }
      }
    }
    if (!found) return null;
    const cells = [];
    let k = tk, c = t;
    while (c) { cells.push(c); const p = came.get(k); if (!p) break; c = p; k = this.key(p.ix, p.iz); }
    cells.reverse();
    // string pulling
    const pts = [this.center(cells[0].ix, cells[0].iz, cells[0].y)];
    let anchor = 0;
    for (let i = 2; i < cells.length; i++) {
      if (!this._los(cells[anchor], cells[i])) { anchor = i - 1; pts.push(this.center(cells[anchor].ix, cells[anchor].iz, cells[anchor].y)); }
    }
    pts.push(to.clone().setY(t.y));
    return pts;
  }

  _los(a, b) {
    let x0 = a.ix, z0 = a.iz; const x1 = b.ix, z1 = b.iz;
    const dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0), sx = x0 < x1 ? 1 : -1, sz = z0 < z1 ? 1 : -1;
    let err = dx - dz;
    for (let i = 0; i < 400; i++) {
      const c = this.cells.get(this.key(x0, z0));
      if (!c || this._blocked(c)) return false;
      if (x0 === x1 && z0 === z1) return true;
      const e2 = 2 * err;
      if (e2 > -dz) { err -= dz; x0 += sx; }
      if (e2 < dx) { err += dx; z0 += sz; }
    }
    return false;
  }

  /** Random walkable point in the same area as v at distance [rmin, rmax]. */
  randomNear(v, rmin, rmax, rng, filter) {
    const area = this.areaOf(v);
    for (let i = 0; i < 60; i++) {
      const a = rng.float(0, Math.PI * 2), r = rng.float(rmin, rmax);
      const p = new THREE.Vector3(v.x + Math.cos(a) * r, v.y, v.z + Math.sin(a) * r);
      const c = this.cellAt(p);
      if (c && !c.tiny && c.area === area && !this._blocked(c) && (!filter || filter(this.center(c.ix, c.iz, c.y)))) return this.center(c.ix, c.iz, c.y);
    }
    return null;
  }
}
