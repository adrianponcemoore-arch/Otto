#!/usr/bin/env node
// AFTER HOURS — asset fetcher / processor.
//
//   npm run assets            fetch + process everything that is missing
//   npm run assets -- --force re-process everything
//
// Downloads CC0 PBR texture sets and HDRIs from Poly Haven (https://polyhaven.com,
// CC0), optionally CC0 plastic from ambientCG (https://ambientcg.com, CC0) and
// optionally CC0 recordings from Freesound (needs FREESOUND_API_KEY; every sound's
// licence is verified to be CC0 through the API before it is used).
// Textures are resized to two tiers (1K mobile / 2K desktop), occlusion-roughness-
// metalness is packed into one texture and everything is encoded to KTX2 (Basis
// Universal ETC1S) so the GPU keeps it compressed on iPhone and desktop alike.
// Raw downloads are cached in .asset-cache/ (git-ignored); outputs go to
// public/assets/ together with manifest.json, which the game loads at startup.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { readHDR, writeHDR, downsampleHDR, averageHDR } from './lib/hdr.mjs';
import { ceilingTile, plastic } from './lib/procedural.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.asset-cache');
const OUT = path.join(ROOT, 'public', 'assets');
const FORCE = process.argv.includes('--force');

// ---------------------------------------------------------------- asset list
// key: name used by the game; id: Poly Haven asset id.
const POLYHAVEN_TEXTURES = [
  { key: 'carpet', id: 'dirty_carpet', use: 'Office carpet tiles (60 cm loop pile)' },
  { key: 'paint', id: 'painted_plaster_wall', use: 'Painted drywall / plaster walls' },
  { key: 'concrete_floor', id: 'concrete_floor_worn_001', use: 'Garage + stairwell floors' },
  { key: 'concrete_wall', id: 'concrete_wall_008', use: 'Board-formed concrete: garage walls, pillars' },
  { key: 'cmu', id: 'concrete_wall_004', use: 'Painted block walls: stairwell, service areas' },
  { key: 'pool_tile', id: 'long_white_tiles', use: 'Pool basin and pool hall walls' },
  { key: 'deck_tile', id: 'floor_tiles_08', use: 'Pool deck + locker room floor' },
  { key: 'vct', id: 'terrazzo_tiles', use: 'Vinyl composition tile: corridor, waiting room' },
  { key: 'linoleum', id: 'old_linoleum_flooring_01', use: 'Break room linoleum' },
  { key: 'stone_tile', id: 'floor_tiles_02', use: 'Mall food court floor' },
  { key: 'marble', id: 'marble_01', use: 'Lobby floor' },
  { key: 'shutter', id: 'painted_metal_shutter', use: 'Roll-down shop shutters' },
  { key: 'painted_metal', id: 'blue_metal_plate', use: 'Lockers, fire doors, vending machines (tinted)' },
  { key: 'fabric', id: 'poly_wool_herringbone', use: 'Cubicle panels, chair upholstery' },
  { key: 'wood', id: 'oak_veneer_01', use: 'Door veneer, desk laminate' },
];

const AMBIENTCG_TEXTURES = [
  { key: 'plastic', id: 'Plastic018B', use: 'Moulded plastic (chairs, phones, housings)', fallback: 'plastic' },
];

const PROCEDURAL_ONLY = [
  { key: 'ceiling_tile', gen: 'ceilingTile', use: 'Fissured mineral-fibre ceiling tile surface (modelled 60x120 cm tiles)' },
];

const HDRIS = [
  { key: 'office', id: 'abandoned_factory_canteen_01', use: 'Reflections: office, corridor, waiting room, food court' },
  { key: 'tiled', id: 'abandoned_tiled_room', use: 'Reflections: pool hall, locker room' },
  { key: 'garage', id: 'garage', use: 'Reflections: parking garage' },
  { key: 'concrete', id: 'bank_vault', use: 'Reflections: stairwell, lobby' },
  { key: 'daylight', id: 'abandoned_parking', use: 'Secret ending: daylight lighting + backplate', backplate: true },
];

// Optional Freesound CC0 recordings (used instead of synthesis when present).
// Each id is checked through the API: anything not CC0 is skipped.
const FREESOUND = [
  { key: 'hum_fluorescent', id: 637541, use: 'Fluorescent light hum (kyles, CC0)' },
  { key: 'hum_fluorescent_2', id: 637544, use: 'Fluorescent light hum (kyles, CC0)' },
];

const TIERS = { '1k': 1024, '2k': 2048 };

// ---------------------------------------------------------------- helpers
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

async function fetchRetry(url, opts = {}, tries = 4) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, opts);
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return r;
    } catch (e) {
      err = e;
      await new Promise((res) => setTimeout(res, 800 * 2 ** i));
    }
  }
  throw err;
}

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0 && !FORCE) return dest;
  const r = await fetchRetry(url);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return dest;
}

async function json(url) {
  return (await fetchRetry(url, { headers: { 'User-Agent': 'after-hours-asset-fetcher' } })).json();
}

// Small in-process concurrency limiter
function limiter(n) {
  let active = 0; const q = [];
  const next = () => {
    if (active >= n || !q.length) return;
    active++;
    const { fn, res, rej } = q.shift();
    fn().then(res, rej).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((res, rej) => { q.push({ fn, res, rej }); next(); });
}
const netLimit = limiter(6);

// Pool of KTX2 encode workers
const POOL_SIZE = Math.max(1, Math.min(6, os.cpus().length));
const workers = [];
const pending = new Map();
let jobId = 0;
const jobQueue = [];
function startPool() {
  for (let i = 0; i < POOL_SIZE; i++) {
    const w = new Worker(new URL('./lib/encode-worker.mjs', import.meta.url));
    w.busy = false;
    w.on('message', (m) => {
      const p = pending.get(m.id); pending.delete(m.id);
      w.busy = false;
      m.ok ? p.res(m) : p.rej(new Error(m.error));
      pump();
    });
    workers.push(w);
  }
}
function pump() {
  for (const w of workers) {
    if (w.busy || !jobQueue.length) continue;
    const job = jobQueue.shift();
    w.busy = true;
    w.postMessage(job);
  }
}
function encode(job) {
  if (fs.existsSync(job.output) && !FORCE) return Promise.resolve({ skipped: true });
  return new Promise((res, rej) => {
    const id = ++jobId;
    pending.set(id, { res, rej });
    jobQueue.push({ ...job, id });
    pump();
  });
}

// Minimal ZIP reader (stored + deflate) for ambientCG archives.
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('bad zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
    const data = buf.subarray(lho + 30 + lnlen + lelen, lho + 30 + lnlen + lelen + csize);
    files[name] = method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
    p += 46 + nlen + elen + clen;
  }
  return files;
}

async function linearAverage(file) {
  const { data, info } = await sharp(file).resize(64, 64).raw().toBuffer({ resolveWithObject: true });
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  let r = 0, g = 0, b = 0; const n = info.width * info.height;
  for (let i = 0; i < n; i++) { r += lin(data[i * info.channels]); g += lin(data[i * info.channels + 1]); b += lin(data[i * info.channels + 2]); }
  return [r / n, g / n, b / n].map((v) => +v.toFixed(4));
}

const manifest = { generated: new Date().toISOString(), textures: {}, hdris: {}, audio: {}, sources: [] };
const prevManifestPath = path.join(OUT, 'manifest.json');
if (fs.existsSync(prevManifestPath)) {
  try { Object.assign(manifest.audio, JSON.parse(fs.readFileSync(prevManifestPath, 'utf8')).audio || {}); } catch { /* ignore */ }
}

function texEntry(key, maps, dims, avg, source) {
  const tiers = {};
  for (const t of Object.keys(TIERS)) {
    tiers[t] = {};
    for (const m of maps) tiers[t][m] = `tex/${t}/${key}_${m}.ktx2`;
  }
  manifest.textures[key] = { tiers, size: dims.map((v) => +v.toFixed(3)), avgAlbedo: avg, source };
}

async function encodeTiers(key, srcFiles, rawInfo) {
  const jobs = [];
  for (const [tier, px] of Object.entries(TIERS)) {
    const dir = path.join(OUT, 'tex', tier);
    fs.mkdirSync(dir, { recursive: true });
    for (const [map, preset] of [['albedo', 'albedo'], ['normal', 'normal'], ['orm', 'orm']]) {
      const src = srcFiles[map];
      jobs.push(encode({
        input: src, raw: rawInfo && rawInfo[map], width: px, height: px, preset,
        output: path.join(dir, `${key}_${map}.ktx2`),
      }).then((r) => { if (!r.skipped) console.log(`  encoded ${tier}/${key}_${map}.ktx2 (${(r.bytes / 1024).toFixed(0)} KB)`); }));
    }
  }
  await Promise.all(jobs);
}

// ---------------------------------------------------------------- Poly Haven textures
async function polyhavenTexture(t) {
  const files = await netLimit(() => json(`https://api.polyhaven.com/files/${t.id}`));
  const info = await netLimit(() => json(`https://api.polyhaven.com/info/${t.id}`));
  const dir = path.join(CACHE, 'polyhaven', t.id);
  const pick = (k) => files[k]['2k'].jpg.url;
  const [diff, nor, arm] = await Promise.all([
    netLimit(() => download(pick('Diffuse'), path.join(dir, 'diff_2k.jpg'))),
    netLimit(() => download(pick('nor_gl'), path.join(dir, 'nor_gl_2k.jpg'))),
    netLimit(() => download(pick('arm'), path.join(dir, 'arm_2k.jpg'))),
  ]);
  const dims = (info.dimensions || [2000, 2000]).map((v) => v / 1000);
  const avg = await linearAverage(diff);
  await encodeTiers(t.key, { albedo: diff, normal: nor, orm: arm });
  texEntry(t.key, ['albedo', 'normal', 'orm'], dims, avg, {
    site: 'Poly Haven', id: t.id, url: `https://polyhaven.com/a/${t.id}`, license: 'CC0 1.0',
    authors: Object.keys(info.authors || {}), use: t.use,
  });
  console.log(`✓ ${t.key} ← polyhaven:${t.id}`);
}

// ---------------------------------------------------------------- procedural textures
async function proceduralTexture(key, gen, use, note) {
  const dir = path.join(CACHE, 'procedural', key);
  fs.mkdirSync(dir, { recursive: true });
  const size = 2048;
  const marker = path.join(dir, 'albedo.png');
  let dims;
  if (!fs.existsSync(marker) || FORCE) {
    const g = gen === 'ceilingTile' ? ceilingTile(size) : plastic(size);
    dims = g.dimensions;
    for (const m of ['albedo', 'normal', 'orm']) {
      await sharp(Buffer.from(g[m].buffer), { raw: { width: g.width, height: g.height, channels: 4 } }).png().toFile(path.join(dir, `${m}.png`));
    }
    fs.writeFileSync(path.join(dir, 'dims.json'), JSON.stringify(dims));
  } else {
    dims = JSON.parse(fs.readFileSync(path.join(dir, 'dims.json'), 'utf8'));
  }
  const files = { albedo: path.join(dir, 'albedo.png'), normal: path.join(dir, 'normal.png'), orm: path.join(dir, 'orm.png') };
  await encodeTiers(key, files);
  texEntry(key, ['albedo', 'normal', 'orm'], dims, await linearAverage(files.albedo), {
    site: 'Procedural (generated by scripts/lib/procedural.mjs)', id: gen, license: 'CC0 1.0 (original work)', use, note,
  });
  console.log(`✓ ${key} ← procedural:${gen}`);
}

// ---------------------------------------------------------------- ambientCG textures
async function ambientcgTexture(t) {
  const dir = path.join(CACHE, 'ambientcg', t.id);
  try {
    const zipPath = await netLimit(() => download(`https://ambientcg.com/get?file=${t.id}_2K-JPG.zip`, path.join(dir, `${t.id}_2K-JPG.zip`)));
    const files = unzip(fs.readFileSync(zipPath));
    const find = (suffix) => Object.keys(files).find((n) => n.toLowerCase().includes(suffix.toLowerCase()));
    const color = find('_Color'), normal = find('_NormalGL'), rough = find('_Roughness');
    if (!color || !normal || !rough) throw new Error('archive missing maps');
    const ao = find('_AmbientOcclusion'), metal = find('_Metalness');
    fs.writeFileSync(path.join(dir, 'albedo.jpg'), files[color]);
    fs.writeFileSync(path.join(dir, 'normal.jpg'), files[normal]);
    // pack ORM
    const size = 2048;
    const grey = async (buf, def) => buf
      ? (await sharp(buf).resize(size, size).greyscale().raw().toBuffer())
      : Buffer.alloc(size * size, def);
    const [o, r, m] = await Promise.all([grey(ao && files[ao], 255), grey(files[rough], 128), grey(metal && files[metal], 0)]);
    const ormRaw = Buffer.alloc(size * size * 4);
    for (let i = 0; i < size * size; i++) { ormRaw[i * 4] = o[i]; ormRaw[i * 4 + 1] = r[i]; ormRaw[i * 4 + 2] = m[i]; ormRaw[i * 4 + 3] = 255; }
    await sharp(ormRaw, { raw: { width: size, height: size, channels: 4 } }).png().toFile(path.join(dir, 'orm.png'));
    const srcs = { albedo: path.join(dir, 'albedo.jpg'), normal: path.join(dir, 'normal.jpg'), orm: path.join(dir, 'orm.png') };
    await encodeTiers(t.key, srcs);
    texEntry(t.key, ['albedo', 'normal', 'orm'], [0.5, 0.5], await linearAverage(srcs.albedo), {
      site: 'ambientCG', id: t.id, url: `https://ambientcg.com/view?id=${t.id}`, license: 'CC0 1.0', use: t.use,
    });
    console.log(`✓ ${t.key} ← ambientcg:${t.id}`);
  } catch (e) {
    console.warn(`! ambientCG ${t.id} unavailable (${e.message.split('\n')[0]}) → procedural fallback`);
    await proceduralTexture(t.key, t.fallback, t.use, `ambientCG ${t.id} could not be downloaded when the assets were built; procedural substitute used. Re-run "npm run assets -- --force" with access to ambientcg.com to use the photographed set.`);
  }
}

// ---------------------------------------------------------------- HDRIs
async function hdri(h) {
  const files = await netLimit(() => json(`https://api.polyhaven.com/files/${h.id}`));
  const info = await netLimit(() => json(`https://api.polyhaven.com/info/${h.id}`));
  const src = await netLimit(() => download(files.hdri['1k'].hdr.url, path.join(CACHE, 'hdri', `${h.id}_1k.hdr`)));
  const outDir = path.join(OUT, 'hdri');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${h.key}.hdr`);
  const img = readHDR(fs.readFileSync(src));
  const small = downsampleHDR(img, 2);
  if (!fs.existsSync(outFile) || FORCE) fs.writeFileSync(outFile, writeHDR(small));
  const entry = {
    file: `hdri/${h.key}.hdr`, width: small.width, height: small.height,
    average: averageHDR(small).map((v) => +v.toFixed(5)),
    source: { site: 'Poly Haven', id: h.id, url: `https://polyhaven.com/a/${h.id}`, license: 'CC0 1.0', authors: Object.keys(info.authors || {}), use: h.use },
  };
  if (h.backplate) {
    const tm = await netLimit(() => download(files.tonemapped.url, path.join(CACHE, 'hdri', `${h.id}_tonemapped.jpg`)));
    const bp = path.join(outDir, `${h.key}_backplate.jpg`);
    if (!fs.existsSync(bp) || FORCE) await sharp(tm).resize(4096, 2048).jpeg({ quality: 84, mozjpeg: true }).toFile(bp);
    entry.backplate = `hdri/${h.key}_backplate.jpg`;
  }
  manifest.hdris[h.key] = entry;
  console.log(`✓ hdri ${h.key} ← polyhaven:${h.id}`);
}

// ---------------------------------------------------------------- Freesound (optional)
async function freesound() {
  const key = process.env.FREESOUND_API_KEY;
  if (!key) {
    console.log('· FREESOUND_API_KEY not set — skipping optional recordings (the game synthesises all audio).');
    return;
  }
  const outDir = path.join(OUT, 'audio');
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of FREESOUND) {
    try {
      const meta = await json(`https://freesound.org/apiv2/sounds/${s.id}/?fields=id,name,username,license,previews,url&token=${key}`);
      if (!/publicdomain\/zero|Creative Commons 0/i.test(meta.license)) {
        console.warn(`! freesound ${s.id} is not CC0 (${meta.license}) — skipped`);
        continue;
      }
      const file = path.join(outDir, `${s.key}.mp3`);
      await download(meta.previews['preview-hq-mp3'], file);
      manifest.audio[s.key] = {
        file: `audio/${s.key}.mp3`,
        source: { site: 'Freesound', id: s.id, name: meta.name, author: meta.username, url: meta.url, license: 'CC0 1.0', use: s.use },
      };
      console.log(`✓ audio ${s.key} ← freesound:${s.id}`);
    } catch (e) {
      console.warn(`! freesound ${s.id} failed: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------- main
const t0 = Date.now();
startPool();
try {
  await Promise.all([
    ...POLYHAVEN_TEXTURES.map(polyhavenTexture),
    ...AMBIENTCG_TEXTURES.map(ambientcgTexture),
    ...PROCEDURAL_ONLY.map((p) => proceduralTexture(p.key, p.gen, p.use)),
    ...HDRIS.map(hdri),
    freesound(),
  ]);
  manifest.sources = [
    ...Object.entries(manifest.textures).map(([k, v]) => ({ asset: `texture:${k}`, ...v.source })),
    ...Object.entries(manifest.hdris).map(([k, v]) => ({ asset: `hdri:${k}`, ...v.source })),
    ...Object.entries(manifest.audio).map(([k, v]) => ({ asset: `audio:${k}`, ...v.source })),
  ];
  fs.writeFileSync(prevManifestPath, JSON.stringify(manifest, null, 1));
  console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)} s → public/assets/manifest.json`);
} finally {
  for (const w of workers) w.terminate();
}
