// Minimal Radiance .hdr (RGBE) reader/writer used by the asset pipeline.
// Reads both flat and new-style RLE scanlines; writes flat RGBE.

export function readHDR(buf) {
  let pos = 0;
  const readLine = () => {
    let s = '';
    while (pos < buf.length) {
      const c = buf[pos++];
      if (c === 0x0a) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const first = readLine();
  if (!first.startsWith('#?')) throw new Error('Not a Radiance HDR file');
  let line;
  while ((line = readLine()) !== '') { /* header lines */ }
  const res = readLine();
  const m = res.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/);
  if (!m) throw new Error('Unsupported HDR orientation: ' + res);
  const height = +m[1], width = +m[2];
  const out = new Float32Array(width * height * 3);
  const scan = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    if (width >= 8 && width < 32768 && buf[pos] === 2 && buf[pos + 1] === 2 && !(buf[pos + 2] & 0x80)) {
      const w = (buf[pos + 2] << 8) | buf[pos + 3];
      if (w !== width) throw new Error('HDR scanline width mismatch');
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        while (x < width) {
          let count = buf[pos++];
          if (count > 128) {
            count -= 128;
            const v = buf[pos++];
            for (let i = 0; i < count; i++) scan[(x++) * 4 + ch] = v;
          } else {
            for (let i = 0; i < count; i++) scan[(x++) * 4 + ch] = buf[pos++];
          }
        }
      }
    } else {
      for (let i = 0; i < width * 4; i++) scan[i] = buf[pos++];
    }
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3];
      const f = e ? Math.pow(2, e - 136) : 0;
      const o = (y * width + x) * 3;
      out[o] = scan[x * 4] * f;
      out[o + 1] = scan[x * 4 + 1] * f;
      out[o + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { width, height, data: out };
}

export function downsampleHDR(img, factor) {
  const w = Math.floor(img.width / factor), h = Math.floor(img.height / factor);
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) {
      const o = ((y * factor + j) * img.width + (x * factor + i)) * 3;
      r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2];
    }
    const n = factor * factor, o = (y * w + x) * 3;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return { width: w, height: h, data: out };
}

export function writeHDR(img) {
  const header = `#?RADIANCE\n# AFTER HOURS asset pipeline\nFORMAT=32-bit_rle_rgbe\n\n-Y ${img.height} +X ${img.width}\n`;
  const hb = Buffer.from(header, 'ascii');
  const body = Buffer.alloc(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const r = img.data[i * 3], g = img.data[i * 3 + 1], b = img.data[i * 3 + 2];
    const v = Math.max(r, g, b);
    if (v < 1e-32) { body.writeUInt32LE(0, i * 4); continue; }
    const e = Math.ceil(Math.log2(v) + 1e-9);
    const s = Math.pow(2, -e) * 256;
    body[i * 4] = Math.min(255, Math.floor(r * s));
    body[i * 4 + 1] = Math.min(255, Math.floor(g * s));
    body[i * 4 + 2] = Math.min(255, Math.floor(b * s));
    body[i * 4 + 3] = e + 128;
  }
  return Buffer.concat([hb, body]);
}

export function averageHDR(img) {
  let r = 0, g = 0, b = 0, wsum = 0;
  for (let y = 0; y < img.height; y++) {
    const w = Math.sin(Math.PI * (y + 0.5) / img.height); // solid-angle weighting
    for (let x = 0; x < img.width; x++) {
      const o = (y * img.width + x) * 3;
      r += img.data[o] * w; g += img.data[o + 1] * w; b += img.data[o + 2] * w; wsum += w;
    }
  }
  return [r / wsum, g / wsum, b / wsum];
}
