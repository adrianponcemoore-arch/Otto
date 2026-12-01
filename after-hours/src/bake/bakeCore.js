// Light-baking core (Node). Ray traces area emitters against the static module
// geometry with three-mesh-bvh.
//
//   raster   : lightmap texels → world position / normal / triangle
//   direct   : stratified area-light sampling with shadow rays (lux, per light)
//   bounce   : cosine-weighted hemisphere gathering of diffuse radiance (x2)
//   probes   : L1 irradiance (a + b·n) volume for dynamic objects
//
// Every texel keeps a sparse list of the K strongest lights that reached it
// (directly or through bounces) so the runtime can dim individual fixtures.

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export const K = 4;          // sparse light slots per texel
export const NONE = -1;

export function buildBVH(positions) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const bvh = new MeshBVH(geo, { maxLeafSize: 8, strategy: 0 /* CENTER */ });
  return { bvh, index: geo.index.array };
}

// ------------------------------------------------------------------ rasterisation
export function rasterize(inp) {
  const { positions, normals, uv1, lit, triCount, atlasW: W, atlasH: H } = inp;
  const n = W * H;
  const texPos = new Float32Array(n * 3), texNor = new Float32Array(n * 3);
  const texTri = new Int32Array(n).fill(-1);
  const cover = new Float32Array(n).fill(-1); // best (interior) barycentric margin
  for (let t = 0; t < triCount; t++) {
    if (!lit[t]) continue;
    const u0 = uv1[t * 6] * W, v0 = uv1[t * 6 + 1] * H;
    const u1 = uv1[t * 6 + 2] * W, v1 = uv1[t * 6 + 3] * H;
    const u2 = uv1[t * 6 + 4] * W, v2 = uv1[t * 6 + 5] * H;
    const area = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(u0, u1, u2) - 1)), maxX = Math.min(W - 1, Math.ceil(Math.max(u0, u1, u2) + 1));
    const minY = Math.max(0, Math.floor(Math.min(v0, v1, v2) - 1)), maxY = Math.min(H - 1, Math.ceil(Math.max(v0, v1, v2) + 1));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      let b0 = ((u1 - px) * (v2 - py) - (u2 - px) * (v1 - py)) / area;
      let b1 = ((u2 - px) * (v0 - py) - (u0 - px) * (v2 - py)) / area;
      let b2 = 1 - b0 - b1;
      // margin in texels (negative outside): conservative coverage up to ~0.9 texel
      const e0 = b0 * Math.abs(area) / Math.hypot(u2 - u1, v2 - v1);
      const e1 = b1 * Math.abs(area) / Math.hypot(u0 - u2, v0 - v2);
      const e2 = b2 * Math.abs(area) / Math.hypot(u1 - u0, v1 - v0);
      const margin = Math.min(e0, e1, e2);
      if (margin < -0.9) continue;
      const idx = y * W + x;
      if (margin <= cover[idx]) continue;
      cover[idx] = margin;
      // clamp barycentrics into the triangle for edge texels
      b0 = Math.max(0, b0); b1 = Math.max(0, b1); b2 = Math.max(0, b2);
      const s = b0 + b1 + b2; b0 /= s; b1 /= s; b2 /= s;
      const o = t * 9;
      for (let c = 0; c < 3; c++) {
        texPos[idx * 3 + c] = positions[o + c] * b0 + positions[o + 3 + c] * b1 + positions[o + 6 + c] * b2;
        texNor[idx * 3 + c] = normals[o + c] * b0 + normals[o + 3 + c] * b1 + normals[o + 6 + c] * b2;
      }
      const nl = Math.hypot(texNor[idx * 3], texNor[idx * 3 + 1], texNor[idx * 3 + 2]) || 1;
      texNor[idx * 3] /= nl; texNor[idx * 3 + 1] /= nl; texNor[idx * 3 + 2] /= nl;
      texTri[idx] = t;
    }
  }
  return { texPos, texNor, texTri };
}

// ------------------------------------------------------------------ sparse accumulation helpers
// ids: Int16Array(n*K), rgb: Float32Array(n*K*3), res: Float32Array(n*3)
export function sparseAdd(ids, rgb, res, texel, id, r, g, b) {
  const base = texel * K;
  let minSlot = -1, minVal = Infinity;
  for (let k = 0; k < K; k++) {
    const sid = ids[base + k];
    if (sid === id) { const o = (base + k) * 3; rgb[o] += r; rgb[o + 1] += g; rgb[o + 2] += b; return; }
    if (sid === NONE) { ids[base + k] = id; const o = (base + k) * 3; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b; return; }
    const o = (base + k) * 3; const v = rgb[o] + rgb[o + 1] + rgb[o + 2];
    if (v < minVal) { minVal = v; minSlot = k; }
  }
  const nv = r + g + b;
  if (nv > minVal) {
    // evict weakest slot into residual
    const o = (base + minSlot) * 3;
    res[texel * 3] += rgb[o]; res[texel * 3 + 1] += rgb[o + 1]; res[texel * 3 + 2] += rgb[o + 2];
    ids[base + minSlot] = id; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b;
  } else {
    res[texel * 3] += r; res[texel * 3 + 1] += g; res[texel * 3 + 2] += b;
  }
}

function hashRand(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000003) / 1000003; };
}

const _ray = new THREE.Ray();
const _o = new THREE.Vector3(), _d = new THREE.Vector3();

function visible(bvh, ox, oy, oz, dx, dy, dz, far) {
  _ray.origin.set(ox, oy, oz); _ray.direction.set(dx, dy, dz);
  const hit = bvh.raycastFirst(_ray, THREE.DoubleSide, 0.0, far);
  return !hit;
}

// Irradiance at point p/normal n from rectangular light l (lux), with shadow rays.
function lightIrradiance(bvh, l, px, py, pz, nx, ny, nz, rnd, minSamples = 1) {
  const cx = l.pos[0], cy = l.pos[1], cz = l.pos[2];
  const dx0 = cx - px, dy0 = cy - py, dz0 = cz - pz;
  const d2c = dx0 * dx0 + dy0 * dy0 + dz0 * dz0;
  const A = 4 * Math.hypot(...l.u) * Math.hypot(...l.v);
  const L = l.flux / (Math.PI * A); // luminance of a Lambertian emitter
  // cheap culls
  const facingSurf = (dx0 * nx + dy0 * ny + dz0 * nz);
  const ext = Math.hypot(...l.u) + Math.hypot(...l.v);
  if (facingSurf < -ext) return 0;
  const facingLight = -(dx0 * l.normal[0] + dy0 * l.normal[1] + dz0 * l.normal[2]);
  if (facingLight < -ext) return 0;
  const maxE = l.flux / (Math.PI * Math.max(0.05, d2c));
  if (maxE < 0.15) return 0;
  const d = Math.sqrt(d2c);
  let S = d < 2.5 ? 16 : d < 6 ? 9 : 4;
  S = Math.max(S, minSamples);
  const sq = Math.round(Math.sqrt(S));
  let E = 0;
  const offx = px + nx * 0.012, offy = py + ny * 0.012, offz = pz + nz * 0.012;
  for (let i = 0; i < sq; i++) for (let j = 0; j < sq; j++) {
    const a = ((i + rnd()) / sq) * 2 - 1, b = ((j + rnd()) / sq) * 2 - 1;
    const qx = cx + l.u[0] * a + l.v[0] * b - l.normal[0] * 0.004;
    const qy = cy + l.u[1] * a + l.v[1] * b - l.normal[1] * 0.004;
    const qz = cz + l.u[2] * a + l.v[2] * b - l.normal[2] * 0.004;
    let wx = qx - offx, wy = qy - offy, wz = qz - offz;
    const dist2 = wx * wx + wy * wy + wz * wz;
    const dist = Math.sqrt(dist2);
    wx /= dist; wy /= dist; wz /= dist;
    const cosX = wx * nx + wy * ny + wz * nz;
    const cosL = -(wx * l.normal[0] + wy * l.normal[1] + wz * l.normal[2]);
    if (cosX <= 0 || cosL <= 0) continue;
    if (!visible(bvh, offx, offy, offz, wx, wy, wz, dist - 0.02)) continue;
    E += L * (A / (sq * sq)) * cosX * cosL / Math.max(dist2, 0.0025);
  }
  return E;
}

// ------------------------------------------------------------------ direct pass
export function directPass(ctx, from, to) {
  const { bvh, inp, tex, dir } = ctx;
  const rnd = hashRand(from * 7919 + 13);
  for (let i = from; i < to; i++) {
    if (tex.texTri[i] < 0) continue;
    const px = tex.texPos[i * 3], py = tex.texPos[i * 3 + 1], pz = tex.texPos[i * 3 + 2];
    const nx = tex.texNor[i * 3], ny = tex.texNor[i * 3 + 1], nz = tex.texNor[i * 3 + 2];
    for (let li = 0; li < inp.lights.length; li++) {
      const l = inp.lights[li];
      const E = lightIrradiance(bvh, l, px, py, pz, nx, ny, nz, rnd);
      if (E > 0) sparseAdd(dir.ids, dir.rgb, dir.res, i, l.localId, E * l.color[0], E * l.color[1], E * l.color[2]);
    }
  }
}

// barycentric uv1 lookup of the hit point → texel index
function hitTexel(inp, tri, hx, hy, hz) {
  const P = inp.positions, o = tri * 9;
  const ax = P[o], ay = P[o + 1], az = P[o + 2];
  const v0x = P[o + 3] - ax, v0y = P[o + 4] - ay, v0z = P[o + 5] - az;
  const v1x = P[o + 6] - ax, v1y = P[o + 7] - ay, v1z = P[o + 8] - az;
  const v2x = hx - ax, v2y = hy - ay, v2z = hz - az;
  const d00 = v0x * v0x + v0y * v0y + v0z * v0z, d01 = v0x * v1x + v0y * v1y + v0z * v1z, d11 = v1x * v1x + v1y * v1y + v1z * v1z;
  const d20 = v2x * v0x + v2y * v0y + v2z * v0z, d21 = v2x * v1x + v2y * v1y + v2z * v1z;
  const den = d00 * d11 - d01 * d01 || 1e-12;
  const b1 = (d11 * d20 - d01 * d21) / den, b2 = (d00 * d21 - d01 * d20) / den, b0 = 1 - b1 - b2;
  const U = inp.uv1, uo = tri * 6;
  const u = U[uo] * b0 + U[uo + 2] * b1 + U[uo + 4] * b2;
  const v = U[uo + 1] * b0 + U[uo + 3] * b1 + U[uo + 5] * b2;
  const x = Math.min(inp.atlasW - 1, Math.max(0, Math.floor(u * inp.atlasW)));
  const y = Math.min(inp.atlasH - 1, Math.max(0, Math.floor(v * inp.atlasH)));
  return y * inp.atlasW + x;
}

function triNormal(inp, tri) {
  const P = inp.positions, o = tri * 9;
  const ax = P[o + 3] - P[o], ay = P[o + 4] - P[o + 1], az = P[o + 5] - P[o + 2];
  const bx = P[o + 6] - P[o], by = P[o + 7] - P[o + 1], bz = P[o + 8] - P[o + 2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// ------------------------------------------------------------------ bounce pass
// sources: array of {ids, rgb, res} whose sum is the irradiance arriving at each texel
export function bouncePass(ctx, sources, out, from, to, rays, sky = [0, 0, 0], insideFlags = null) {
  const { bvh, index, inp, tex } = ctx;
  const rnd = hashRand(from * 104729 + rays);
  const sq = Math.max(1, Math.round(Math.sqrt(rays)));
  const n = sq * sq;
  for (let i = from; i < to; i++) {
    if (tex.texTri[i] < 0) continue;
    const px = tex.texPos[i * 3], py = tex.texPos[i * 3 + 1], pz = tex.texPos[i * 3 + 2];
    const nx = tex.texNor[i * 3], ny = tex.texNor[i * 3 + 1], nz = tex.texNor[i * 3 + 2];
    // tangent frame
    let tx, ty, tz;
    if (Math.abs(nx) < 0.9) { tx = 0; ty = nz; tz = -ny; } else { tx = -nz; ty = 0; tz = nx; }
    let tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    let back = 0;
    const scale = 1 / n; // E = pi * mean(L) ; L = albedo * E_hit / pi  => E = mean(albedo * E_hit)
    for (let a = 0; a < sq; a++) for (let b = 0; b < sq; b++) {
      const r1 = (a + rnd()) / sq, r2 = (b + rnd()) / sq;
      const r = Math.sqrt(r1), phi = 2 * Math.PI * r2;
      const lx = r * Math.cos(phi), ly = r * Math.sin(phi), lz = Math.sqrt(Math.max(0, 1 - r1));
      const dx = tx * lx + bx * ly + nx * lz, dy = ty * lx + by * ly + ny * lz, dz = tz * lx + bz * ly + nz * lz;
      _ray.origin.set(px + nx * 0.01, py + ny * 0.01, pz + nz * 0.01);
      _ray.direction.set(dx, dy, dz);
      const hit = bvh.raycastFirst(_ray, THREE.DoubleSide, 0.0, 60);
      if (!hit) {
        if (sky[0] || sky[1] || sky[2]) { out.res[i * 3] += Math.PI * sky[0] * scale; out.res[i * 3 + 1] += Math.PI * sky[1] * scale; out.res[i * 3 + 2] += Math.PI * sky[2] * scale; }
        continue;
      }
      const tri = Math.floor(index[hit.faceIndex * 3] / 3);
      const tn = triNormal(inp, tri);
      if (tn[0] * dx + tn[1] * dy + tn[2] * dz > 0) { back++; continue; }
      if (!inp.lit[tri]) continue;
      const ht = hitTexel(inp, tri, hit.point.x, hit.point.y, hit.point.z);
      const ar = inp.albedo[tri * 3], ag = inp.albedo[tri * 3 + 1], ab = inp.albedo[tri * 3 + 2];
      for (const s of sources) {
        const base = ht * K;
        for (let k = 0; k < K; k++) {
          const id = s.ids[base + k];
          if (id === NONE) continue;
          const o = (base + k) * 3;
          const er = s.rgb[o] * ar * scale, eg = s.rgb[o + 1] * ag * scale, eb = s.rgb[o + 2] * ab * scale;
          if (er + eg + eb > 1e-5) sparseAdd(out.ids, out.rgb, out.res, i, id, er, eg, eb);
        }
        out.res[i * 3] += s.res[ht * 3] * ar * scale;
        out.res[i * 3 + 1] += s.res[ht * 3 + 1] * ag * scale;
        out.res[i * 3 + 2] += s.res[ht * 3 + 2] * ab * scale;
      }
    }
    if (insideFlags && back > n * 0.45) insideFlags[i] = 1;
  }
}

// ------------------------------------------------------------------ probes
// output per probe: 12 floats (a rgb, bx rgb, by rgb, bz rgb) + K ids + K weights; plus valid flag
export function probePass(ctx, finals, probes, from, to, rays, out) {
  const { bvh, index, inp } = ctx;
  const rnd = hashRand(from * 15485863 + 7);
  const Y0 = 0.282095, Y1 = 0.488603;
  for (let p = from; p < to; p++) {
    const px = probes[p * 3], py = probes[p * 3 + 1], pz = probes[p * 3 + 2];
    const sh = new Float64Array(12); // L00 rgb, L1-1(y) rgb, L10(z) rgb, L11(x) rgb
    const lightW = new Map();
    let back = 0;
    const dOmega = 4 * Math.PI / rays;
    const rot = rnd() * Math.PI * 2;
    for (let r = 0; r < rays; r++) {
      // fibonacci sphere
      const y = 1 - (2 * (r + 0.5)) / rays;
      const rad = Math.sqrt(1 - y * y);
      const th = r * 2.399963229728653 + rot;
      const dx = Math.cos(th) * rad, dz = Math.sin(th) * rad, dy = y;
      _ray.origin.set(px, py, pz); _ray.direction.set(dx, dy, dz);
      const hit = bvh.raycastFirst(_ray, THREE.DoubleSide, 0.0, 60);
      if (!hit) continue;
      const tri = Math.floor(index[hit.faceIndex * 3] / 3);
      const tn = triNormal(inp, tri);
      if (tn[0] * dx + tn[1] * dy + tn[2] * dz > 0) { back++; continue; }
      if (!inp.lit[tri]) continue;
      const ht = hitTexel(inp, tri, hit.point.x, hit.point.y, hit.point.z);
      const ar = inp.albedo[tri * 3] / Math.PI, ag = inp.albedo[tri * 3 + 1] / Math.PI, ab = inp.albedo[tri * 3 + 2] / Math.PI;
      let Lr = 0, Lg = 0, Lb = 0;
      for (const s of finals) {
        for (let k = 0; k < K; k++) {
          const id = s.ids[ht * K + k]; if (id === NONE) continue;
          const o = (ht * K + k) * 3;
          const cr = s.rgb[o] * ar, cg = s.rgb[o + 1] * ag, cb = s.rgb[o + 2] * ab;
          Lr += cr; Lg += cg; Lb += cb;
          lightW.set(id, (lightW.get(id) || 0) + (cr + cg + cb) * dOmega);
        }
        Lr += s.res[ht * 3] * ar; Lg += s.res[ht * 3 + 1] * ag; Lb += s.res[ht * 3 + 2] * ab;
        lightW.set(NONE, (lightW.get(NONE) || 0) + (s.res[ht * 3] * ar + s.res[ht * 3 + 1] * ag + s.res[ht * 3 + 2] * ab) * dOmega);
      }
      const w0 = Y0 * dOmega, wy = Y1 * dy * dOmega, wz = Y1 * dz * dOmega, wx = Y1 * dx * dOmega;
      sh[0] += Lr * w0; sh[1] += Lg * w0; sh[2] += Lb * w0;
      sh[3] += Lr * wy; sh[4] += Lg * wy; sh[5] += Lb * wy;
      sh[6] += Lr * wz; sh[7] += Lg * wz; sh[8] += Lb * wz;
      sh[9] += Lr * wx; sh[10] += Lg * wx; sh[11] += Lb * wx;
    }
    // direct light from emitters (next event estimation)
    for (const l of inp.lights) {
      const A = 4 * Math.hypot(...l.u) * Math.hypot(...l.v);
      const L = l.flux / (Math.PI * A);
      const S = 16;
      for (let s = 0; s < S; s++) {
        const a = rnd() * 2 - 1, b = rnd() * 2 - 1;
        const qx = l.pos[0] + l.u[0] * a + l.v[0] * b - l.normal[0] * 0.004;
        const qy = l.pos[1] + l.u[1] * a + l.v[1] * b - l.normal[1] * 0.004;
        const qz = l.pos[2] + l.u[2] * a + l.v[2] * b - l.normal[2] * 0.004;
        let wx = qx - px, wy = qy - py, wz = qz - pz;
        const d2 = wx * wx + wy * wy + wz * wz; const d = Math.sqrt(d2);
        wx /= d; wy /= d; wz /= d;
        const cosL = -(wx * l.normal[0] + wy * l.normal[1] + wz * l.normal[2]);
        if (cosL <= 0) continue;
        if (L * A * cosL / d2 < 0.02) continue;
        if (!visible(bvh, px, py, pz, wx, wy, wz, d - 0.02)) continue;
        const dOm = (A / S) * cosL / Math.max(d2, 0.09);
        const Lr = L * l.color[0], Lg = L * l.color[1], Lb = L * l.color[2];
        const w0 = Y0 * dOm, wyy = Y1 * wy * dOm, wzz = Y1 * wz * dOm, wxx = Y1 * wx * dOm;
        sh[0] += Lr * w0; sh[1] += Lg * w0; sh[2] += Lb * w0;
        sh[3] += Lr * wyy; sh[4] += Lg * wyy; sh[5] += Lb * wyy;
        sh[6] += Lr * wzz; sh[7] += Lg * wzz; sh[8] += Lb * wzz;
        sh[9] += Lr * wxx; sh[10] += Lg * wxx; sh[11] += Lb * wxx;
        lightW.set(l.localId, (lightW.get(l.localId) || 0) + (Lr + Lg + Lb) * dOm);
      }
    }
    const o = p * 12;
    const A0 = Math.PI * Y0, A1 = (2 * Math.PI / 3) * Y1;
    for (let c = 0; c < 3; c++) {
      out.sh[o + c] = A0 * sh[c];          // a
      out.sh[o + 3 + c] = A1 * sh[9 + c];  // bx
      out.sh[o + 6 + c] = A1 * sh[3 + c];  // by
      out.sh[o + 9 + c] = A1 * sh[6 + c];  // bz
    }
    let total = 0; for (const v of lightW.values()) total += v;
    const sorted = [...lightW.entries()].filter(([id]) => id !== NONE).sort((a, b) => b[1] - a[1]).slice(0, 2);
    for (let k = 0; k < 2; k++) {
      out.ids[p * 2 + k] = sorted[k] ? sorted[k][0] : NONE;
      out.w[p * 2 + k] = sorted[k] && total > 0 ? sorted[k][1] / total : 0;
    }
    out.valid[p] = back > rays * 0.3 ? 0 : 1;
  }
}
