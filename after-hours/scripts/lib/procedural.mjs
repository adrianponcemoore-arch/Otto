// Procedural PBR texture generators (pure JS, tileable). Used only as a fallback
// when the ambientCG source (OfficeCeiling / Plastic sets) cannot be downloaded.
// Output: { albedo, normal, orm } as RGBA Uint8 rasters of size N x M.

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Periodic gradient noise (tileable with period px, py lattice cells)
function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const perm = new Uint16Array(512);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return function noise(x, y, px, py) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
    const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    const h = (a, b) => perm[perm[a & 255] + (b & 255)];
    const g = (hh, dx, dy) => gx[hh] * dx + gy[hh] * dy;
    const n00 = g(h(x0, y0), xf, yf), n10 = g(h(x1, y0), xf - 1, yf);
    const n01 = g(h(x0, y1), xf, yf - 1), n11 = g(h(x1, y1), xf - 1, yf - 1);
    const u = fade(xf), v = fade(yf);
    return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
  };
}

function fbm(noise, x, y, px, py, oct, gain = 0.5) {
  let a = 1, s = 0, n = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise(x * f, y * f, px * f, py * f); n += a; a *= gain; f *= 2;
  }
  return s / n;
}

function heightToNormal(h, w, hh, strength) {
  const out = new Uint8Array(w * hh * 4);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const xl = (x - 1 + w) % w, xr = (x + 1) % w, yu = (y - 1 + hh) % hh, yd = (y + 1) % hh;
    const dx = (h[y * w + xr] - h[y * w + xl]) * strength;
    const dy = (h[yd * w + x] - h[yu * w + x]) * strength;
    let nx = -dx, ny = dy, nz = 1; // OpenGL convention (+Y up)
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = (y * w + x) * 4;
    out[o] = Math.round((nx * 0.5 + 0.5) * 255);
    out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out[o + 3] = 255;
  }
  return out;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const toSRGB8 = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));

// Fissured mineral-fibre acoustic ceiling tile surface, 1.2 m x 1.2 m tileable patch.
export function ceilingTile(size, seed = 7) {
  const w = size, h = size;
  const noise = makeNoise(seed);
  const rnd = mulberry32(seed * 31 + 1);
  const height = new Float32Array(w * h);
  // base: soft lumpy fibre surface
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const lump = fbm(noise, u * 48, v * 48, 48, 48, 4, 0.55);
    const fine = fbm(noise, u * 220 + 13, v * 220 + 7, 220, 220, 2, 0.5);
    height[y * w + x] = 0.5 + lump * 0.25 + fine * 0.12;
  }
  // fissures: short random worm-like grooves typical of "fissured" tiles
  const fissures = Math.floor(5200 * (size / 1024) * (size / 1024));
  const sc = size / 1024;
  for (let i = 0; i < fissures; i++) {
    let px = rnd() * w, py = rnd() * h;
    let ang = rnd() * Math.PI * 2;
    const len = (4 + rnd() * 14) * sc;
    const depth = 0.18 + rnd() * 0.32;
    const width = (0.5 + rnd() * 0.9) * sc;
    for (let s = 0; s < len; s += 0.5) {
      ang += (rnd() - 0.5) * 0.7;
      px += Math.cos(ang) * 0.5; py += Math.sin(ang) * 0.5;
      const taper = Math.sin(Math.PI * s / len);
      const r = width * (0.4 + 0.6 * taper);
      const ri = Math.ceil(r + 1);
      for (let oy = -ri; oy <= ri; oy++) for (let ox = -ri; ox <= ri; ox++) {
        const d = Math.hypot(ox, oy);
        if (d > r + 1) continue;
        const xx = ((Math.round(px) + ox) % w + w) % w, yy = ((Math.round(py) + oy) % h + h) % h;
        const k = clamp01(1 - d / (r + 1));
        const idx = yy * w + xx;
        height[idx] = Math.min(height[idx], height[idx] * (1 - depth * k * taper) - 0.0);
      }
    }
  }
  // pinholes
  const holes = Math.floor(9000 * sc * sc);
  for (let i = 0; i < holes; i++) {
    const cx = Math.floor(rnd() * w), cy = Math.floor(rnd() * h);
    const r = (0.6 + rnd() * 0.9) * sc;
    const ri = Math.ceil(r);
    for (let oy = -ri; oy <= ri; oy++) for (let ox = -ri; ox <= ri; ox++) {
      if (Math.hypot(ox, oy) > r) continue;
      const idx = (((cy + oy) % h + h) % h) * w + (((cx + ox) % w + w) % w);
      height[idx] *= 0.55;
    }
  }
  const albedo = new Uint8Array(w * h * 4), orm = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w, v = y / h;
    const hv = clamp01(height[i]);
    const blot = fbm(noise, u * 6 + 100, v * 6 + 50, 6, 6, 4, 0.6); // aged yellowing variation
    const cav = clamp01((hv - 0.15) / 0.6);
    // aged off-white mineral fibre, slightly warm; cavities darker and greyer
    const base = 0.66 + 0.06 * blot;
    const r = base * (0.74 + 0.26 * cav) * 1.0;
    const g = base * (0.74 + 0.26 * cav) * 0.975;
    const b = base * (0.74 + 0.26 * cav) * 0.91;
    albedo[i * 4] = toSRGB8(clamp01(r)); albedo[i * 4 + 1] = toSRGB8(clamp01(g)); albedo[i * 4 + 2] = toSRGB8(clamp01(b)); albedo[i * 4 + 3] = 255;
    orm[i * 4] = Math.round(255 * clamp01(0.45 + 0.55 * cav));
    orm[i * 4 + 1] = Math.round(255 * clamp01(0.92 + 0.08 * (1 - cav)));
    orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 255;
  }
  const normal = heightToNormal(height, w, h, 1.5 * (w / 1024));
  return { width: w, height: h, albedo, normal, orm, dimensions: [1.2, 1.2] };
}

// Moulded plastic (orange-peel texture + handling scratches), neutral light grey; tinted in-engine.
export function plastic(size, seed = 11) {
  const w = size, h = size;
  const noise = makeNoise(seed);
  const rnd = mulberry32(seed * 17 + 3);
  const height = new Float32Array(w * h);
  const scratch = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    height[y * w + x] = fbm(noise, u * 90, v * 90, 90, 90, 3, 0.5) * 0.5 + 0.5;
  }
  const n = Math.floor(700 * (size / 1024) ** 2);
  for (let i = 0; i < n; i++) {
    let px = rnd() * w, py = rnd() * h;
    const ang = rnd() * Math.PI * 2;
    const len = (10 + rnd() * 120) * (size / 1024);
    const str = 0.2 + rnd() * 0.8;
    for (let s = 0; s < len; s += 0.7) {
      const xx = ((Math.round(px + Math.cos(ang) * s) % w) + w) % w;
      const yy = ((Math.round(py + Math.sin(ang) * s) % h) + h) % h;
      scratch[yy * w + xx] = Math.max(scratch[yy * w + xx], str);
    }
  }
  const albedo = new Uint8Array(w * h * 4), orm = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / w, v = y / h;
    const grime = clamp01(fbm(noise, u * 5 + 30, v * 5 + 9, 5, 5, 5, 0.6) * 0.8 + 0.5);
    const a = 0.62 * (0.92 + 0.08 * grime) + scratch[i] * 0.05;
    albedo[i * 4] = toSRGB8(a); albedo[i * 4 + 1] = toSRGB8(a); albedo[i * 4 + 2] = toSRGB8(a * 0.98); albedo[i * 4 + 3] = 255;
    orm[i * 4] = 255;
    orm[i * 4 + 1] = Math.round(255 * clamp01(0.38 + 0.25 * grime + 0.25 * scratch[i]));
    orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 255;
    height[i] -= scratch[i] * 0.15;
  }
  const normal = heightToNormal(height, w, h, 0.6 * (w / 1024));
  return { width: w, height: h, albedo, normal, orm, dimensions: [0.5, 0.5] };
}
