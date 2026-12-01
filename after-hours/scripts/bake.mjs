#!/usr/bin/env node
// AFTER HOURS — offline light baker.
//
//   npm run bake                 bake every module
//   npm run bake -- office pool  bake selected modules
//   npm run bake -- --fast       quick low-sample preview bake
//
// Builds each module's static architecture with the same code the game uses,
// ray traces its area emitters (fluorescent troffers, sodium fixtures, exit signs,
// vending machine fronts...) with two diffuse bounces, and writes
//   public/assets/bake/<module>.lm.png   log-encoded irradiance (lux), RGB8
//   public/assets/bake/<module>.id.png   top-2 contributing fixtures + fractions
//   public/assets/bake/<module>.probes.bin  L1 irradiance volume for dynamic objects
//   public/assets/bake/<module>.json     metadata (atlas, encoding, probe grid, hash)

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { StaticBuilder, bakeInput } from '../src/world/StaticBuilder.js';
import { bakeAlbedo } from '../src/world/materialDefs.js';
import { MODULES } from '../src/world/modules/index.js';
import { rasterize, K, NONE } from '../src/bake/bakeCore.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'assets', 'bake');
fs.mkdirSync(OUT, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'manifest.json'), 'utf8'));
const args = process.argv.slice(2);
const FAST = args.includes('--fast');
const only = args.filter((a) => !a.startsWith('--'));
const NW = Math.max(1, os.cpus().length);
const ENC_EPS = 2.0, ENC_MAX = 8000;
const ENC_LOG = Math.log2(1 + ENC_MAX / ENC_EPS);

function shared(Type, n) { return new Type(new SharedArrayBuffer(Type.BYTES_PER_ELEMENT * Math.max(1, n))); }
function sparse(n) {
  const s = { ids: shared(Int16Array, n * K), rgb: shared(Float32Array, n * K * 3), res: shared(Float32Array, n * 3) };
  s.ids.fill(NONE);
  return s;
}

async function runPool(workers, jobs) {
  let next = 0, done = 0;
  return new Promise((resolve) => {
    const feed = (w) => {
      if (next >= jobs.length) return;
      w.postMessage(jobs[next++]);
    };
    for (const w of workers) {
      w.removeAllListeners('message');
      w.on('message', () => {
        done++;
        if (done % Math.max(1, Math.floor(jobs.length / 10)) === 0) process.stdout.write('.');
        if (done === jobs.length) resolve(); else feed(w);
      });
      feed(w);
    }
    if (!jobs.length) resolve();
  });
}

function ranges(n, chunk) { const r = []; for (let i = 0; i < n; i += chunk) r.push([i, Math.min(n, i + chunk)]); return r; }

async function bakeModule(id) {
  const t0 = Date.now();
  const def = MODULES[id];
  const sb = new StaticBuilder(id, { density: def.density || 10 });
  def.build(sb);
  const fin = sb.finalize();
  const inp = bakeInput(fin, (key) => bakeAlbedo(key, manifest));
  const W = inp.atlasW, H = inp.atlasH, N = W * H;
  console.log(`\n[${id}] tris ${inp.triCount}, atlas ${W}x${H}, lights ${inp.lights.length}`);
  const tex = rasterize(inp);
  let valid = 0; for (let i = 0; i < N; i++) if (tex.texTri[i] >= 0) valid++;
  console.log(`  texels ${valid}`);

  // shared buffers
  const S = (arr, Type) => { const s = shared(Type, arr.length); s.set(arr); return s; };
  const sh = {
    positions: S(inp.positions, Float32Array), normals: S(inp.normals, Float32Array), uv1: S(inp.uv1, Float32Array),
    albedo: S(inp.albedo, Float32Array), lit: S(inp.lit, Uint8Array),
    texPos: S(tex.texPos, Float32Array), texNor: S(tex.texNor, Float32Array), texTri: S(tex.texTri, Int32Array),
  };
  const bufs = { dir: sparse(N), ind1: sparse(N), ind2: sparse(N) };
  const inside = shared(Uint8Array, N);

  // probe grid
  const yMax = def.probeYMax || Math.min(fin.bounds.max.y - 0.1, 2.8);
  const sp = def.probeSpacing || 1.0;
  const bmin = fin.bounds.min, bmax = fin.bounds.max;
  const nx = Math.max(2, Math.round((bmax.x - bmin.x) / sp) + 1), nz = Math.max(2, Math.round((bmax.z - bmin.z) / sp) + 1);
  const y0 = (def.probeYMin !== undefined ? def.probeYMin : bmin.y + 0.3);
  const ny = Math.max(2, Math.round((yMax - y0) / 0.8) + 1);
  const spacing = [(bmax.x - bmin.x) / (nx - 1), (yMax - y0) / (ny - 1), (bmax.z - bmin.z) / (nz - 1)];
  const origin = [bmin.x, y0, bmin.z];
  const NP = nx * ny * nz;
  const probes = shared(Float32Array, NP * 3);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    probes[i * 3] = origin[0] + x * spacing[0]; probes[i * 3 + 1] = origin[1] + y * spacing[1]; probes[i * 3 + 2] = origin[2] + z * spacing[2];
  }
  const probeOut = { sh: shared(Float32Array, NP * 12), ids: shared(Int16Array, NP * 2), w: shared(Float32Array, NP * 2), valid: shared(Uint8Array, NP) };

  const workerData = {
    ...Object.fromEntries(Object.entries(sh).map(([k, v]) => [k, v.buffer])),
    triCount: inp.triCount, atlasW: W, atlasH: H, lights: inp.lights,
    sparse: Object.fromEntries(Object.entries(bufs).map(([k, v]) => [k, { ids: v.ids.buffer, rgb: v.rgb.buffer, res: v.res.buffer }])),
    inside: inside.buffer, probes: probes.buffer,
    probeOut: { sh: probeOut.sh.buffer, ids: probeOut.ids.buffer, w: probeOut.w.buffer, valid: probeOut.valid.buffer },
  };
  const workers = [];
  for (let i = 0; i < NW; i++) workers.push(new Worker(new URL('./lib/bake-worker.mjs', import.meta.url), { workerData }));

  const chunks = ranges(N, 4096);
  process.stdout.write('  direct ');
  await runPool(workers, chunks.map(([from, to]) => ({ pass: 'direct', from, to })));
  const sky = def.sky || sb.sky || [0, 0, 0];
  process.stdout.write('\n  bounce1 ');
  await runPool(workers, chunks.map(([from, to]) => ({ pass: 'bounce', sources: ['dir'], out: 'ind1', from, to, rays: FAST ? 16 : 64, sky })));
  process.stdout.write('\n  bounce2 ');
  await runPool(workers, chunks.map(([from, to]) => ({ pass: 'bounce', sources: ['ind1'], out: 'ind2', from, to, rays: FAST ? 9 : 25, sky: [0, 0, 0] })));

  // ---- denoise indirect (edge-aware, atlas space), merge into ind1
  const ind = bufs.ind1, i2 = bufs.ind2;
  const totInd = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < K; k++) {
      const id2 = i2.ids[i * K + k]; if (id2 === NONE) continue;
      // merge ind2 slot into ind1 (same id or residual)
      let placed = false;
      for (let j = 0; j < K; j++) {
        const id1 = ind.ids[i * K + j];
        if (id1 === id2) { for (let c = 0; c < 3; c++) ind.rgb[(i * K + j) * 3 + c] += i2.rgb[(i * K + k) * 3 + c]; placed = true; break; }
        if (id1 === NONE) { ind.ids[i * K + j] = id2; for (let c = 0; c < 3; c++) ind.rgb[(i * K + j) * 3 + c] = i2.rgb[(i * K + k) * 3 + c]; placed = true; break; }
      }
      if (!placed) for (let c = 0; c < 3; c++) ind.res[i * 3 + c] += i2.rgb[(i * K + k) * 3 + c];
    }
    for (let c = 0; c < 3; c++) ind.res[i * 3 + c] += i2.res[i * 3 + c];
    for (let c = 0; c < 3; c++) {
      let s = ind.res[i * 3 + c];
      for (let k = 0; k < K; k++) s += ind.rgb[(i * K + k) * 3 + c];
      totInd[i * 3 + c] = s;
    }
  }
  const R = 3;
  const filt = new Float32Array(N * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (tex.texTri[i] < 0) continue;
    const px = tex.texPos[i * 3], py = tex.texPos[i * 3 + 1], pz = tex.texPos[i * 3 + 2];
    const nx0 = tex.texNor[i * 3], ny0 = tex.texNor[i * 3 + 1], nz0 = tex.texNor[i * 3 + 2];
    let wr = 0, ar = 0, ag = 0, ab = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx;
      if (tex.texTri[j] < 0 || inside[j]) continue;
      const dn = nx0 * tex.texNor[j * 3] + ny0 * tex.texNor[j * 3 + 1] + nz0 * tex.texNor[j * 3 + 2];
      if (dn < 0.8) continue;
      const ddx = tex.texPos[j * 3] - px, ddy = tex.texPos[j * 3 + 1] - py, ddz = tex.texPos[j * 3 + 2] - pz;
      const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d2 > 0.16) continue;
      const w = Math.exp(-(dx * dx + dy * dy) / (2 * 2.2 * 2.2));
      wr += w; ar += totInd[j * 3] * w; ag += totInd[j * 3 + 1] * w; ab += totInd[j * 3 + 2] * w;
    }
    if (wr > 0) { filt[i * 3] = ar / wr; filt[i * 3 + 1] = ag / wr; filt[i * 3 + 2] = ab / wr; }
    else { filt[i * 3] = totInd[i * 3]; filt[i * 3 + 1] = totInd[i * 3 + 1]; filt[i * 3 + 2] = totInd[i * 3 + 2]; }
  }
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) {
    const o = totInd[i * 3 + c], f = filt[i * 3 + c];
    const s = o > 1e-6 ? f / o : 0;
    for (let k = 0; k < K; k++) ind.rgb[(i * K + k) * 3 + c] *= s;
    ind.res[i * 3 + c] = o > 1e-6 ? ind.res[i * 3 + c] * s : f;
  }

  // ---- probes
  process.stdout.write('\n  probes ');
  await runPool(workers, ranges(NP, 16).map(([from, to]) => ({ pass: 'probe', sources: ['dir', 'ind1'], from, to, rays: FAST ? 64 : 192 })));
  for (const w of workers) w.terminate();

  // ---- combine, encode
  const E = new Float32Array(N * 3);
  const ids = new Uint8Array(N * 3).fill(0);
  const validMask = new Uint8Array(N);
  let sumL = 0, cntL = 0;
  for (let i = 0; i < N; i++) {
    if (tex.texTri[i] < 0) continue;
    validMask[i] = 1;
    const per = new Map();
    let tr = 0, tg = 0, tb = 0;
    for (const b of [bufs.dir, ind]) {
      for (let k = 0; k < K; k++) {
        const id = b.ids[i * K + k]; if (id === NONE) continue;
        const o = (i * K + k) * 3;
        per.set(id, (per.get(id) || 0) + b.rgb[o] * 0.2126 + b.rgb[o + 1] * 0.7152 + b.rgb[o + 2] * 0.0722);
        tr += b.rgb[o]; tg += b.rgb[o + 1]; tb += b.rgb[o + 2];
      }
      tr += b.res[i * 3]; tg += b.res[i * 3 + 1]; tb += b.res[i * 3 + 2];
    }
    E[i * 3] = tr; E[i * 3 + 1] = tg; E[i * 3 + 2] = tb;
    const tl = tr * 0.2126 + tg * 0.7152 + tb * 0.0722;
    sumL += tl; cntL++;
    const top = [...per.entries()].sort((a, b) => b[1] - a[1]);
    const f1 = top[0] && tl > 0 ? Math.min(15, Math.round(top[0][1] / tl * 15)) : 0;
    const f2 = top[1] && tl > 0 ? Math.min(15 - f1, Math.round(top[1][1] / tl * 15)) : 0;
    ids[i * 3] = top[0] && f1 > 0 ? top[0][0] : 255;
    ids[i * 3 + 1] = top[1] && f2 > 0 ? top[1][0] : 255;
    ids[i * 3 + 2] = (f1 << 4) | f2;
  }
  // dilate into padding
  for (let iter = 0; iter < 4; iter++) {
    const add = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (validMask[i]) continue;
      let r = 0, g = 0, b = 0, n = 0, src = -1;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx; if (!validMask[j]) continue;
        r += E[j * 3]; g += E[j * 3 + 1]; b += E[j * 3 + 2]; n++; if (src < 0) src = j;
      }
      if (n) add.push([i, r / n, g / n, b / n, src]);
    }
    for (const [i, r, g, b, src] of add) { E[i * 3] = r; E[i * 3 + 1] = g; E[i * 3 + 2] = b; ids[i * 3] = ids[src * 3]; ids[i * 3 + 1] = ids[src * 3 + 1]; ids[i * 3 + 2] = ids[src * 3 + 2]; validMask[i] = 1; }
  }
  const lm = Buffer.alloc(N * 3);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < N * 3; i++) {
    const c = Math.log2(1 + Math.max(0, E[i]) / ENC_EPS) / ENC_LOG;
    lm[i] = Math.max(0, Math.min(255, Math.floor(c * 255 + rnd())));
  }
  await sharp(lm, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${id}.lm.png`));
  await sharp(Buffer.from(ids), { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${id}.id.png`));

  // probes: fill invalid from neighbours
  const pv = probeOut.valid;
  for (let iter = 0; iter < 6; iter++) {
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = x + nx * (y + ny * z); if (pv[i]) continue;
      const acc = new Float32Array(12); let n = 0, src = -1;
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const xx = x + dx, yy = y + dy, zz = z + dz;
        if (xx < 0 || yy < 0 || zz < 0 || xx >= nx || yy >= ny || zz >= nz) continue;
        const j = xx + nx * (yy + ny * zz); if (pv[j] !== 1) continue;
        for (let c = 0; c < 12; c++) acc[c] += probeOut.sh[j * 12 + c]; n++; if (src < 0) src = j;
      }
      if (n) { for (let c = 0; c < 12; c++) probeOut.sh[i * 12 + c] = acc[c] / n; probeOut.ids[i * 2] = probeOut.ids[src * 2]; probeOut.ids[i * 2 + 1] = probeOut.ids[src * 2 + 1]; probeOut.w[i * 2] = probeOut.w[src * 2]; probeOut.w[i * 2 + 1] = probeOut.w[src * 2 + 1]; pv[i] = 2; }
    }
    for (let i = 0; i < NP; i++) if (pv[i] === 2) pv[i] = 1;
  }
  // binary: Float32 sh[NP*12] then Uint8 id texel [NP*4] (id1,id2,packed,255)
  const shBuf = Buffer.from(new Float32Array(probeOut.sh).buffer);
  const idBuf = Buffer.alloc(NP * 4);
  for (let i = 0; i < NP; i++) {
    const a = probeOut.ids[i * 2], b = probeOut.ids[i * 2 + 1];
    const f1 = Math.min(15, Math.round(probeOut.w[i * 2] * 15)), f2 = Math.min(15 - f1, Math.round(probeOut.w[i * 2 + 1] * 15));
    idBuf[i * 4] = a >= 0 && f1 > 0 ? a : 255; idBuf[i * 4 + 1] = b >= 0 && f2 > 0 ? b : 255; idBuf[i * 4 + 2] = (f1 << 4) | f2; idBuf[i * 4 + 3] = 255;
  }
  fs.writeFileSync(path.join(OUT, `${id}.probes.bin`), Buffer.concat([shBuf, idBuf]));
  const meta = {
    id, hash: fin.hash, width: W, height: H, eps: ENC_EPS, max: ENC_MAX, logRange: ENC_LOG,
    avgIrradiance: cntL ? sumL / cntL : 50,
    lights: inp.lights.map((l) => ({ localId: l.localId, pos: l.pos, flux: l.flux })),
    probes: { origin, spacing, dims: [nx, ny, nz] },
    quality: FAST ? 'fast' : 'final', baked: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(meta));
  console.log(`\n  done ${((Date.now() - t0) / 1000).toFixed(1)} s · avg ${meta.avgIrradiance.toFixed(1)} lux`);
}

const ids = only.length ? only : Object.keys(MODULES);
for (const id of ids) {
  if (!MODULES[id]) { console.warn(`unknown module ${id}`); continue; }
  await bakeModule(id);
}
