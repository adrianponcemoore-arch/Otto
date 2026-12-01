// worker_threads worker: resizes an image with sharp and encodes it to KTX2 (Basis Universal).
import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const decoder = async (b) => {
  const r = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(r.data), width: r.info.width, height: r.info.height };
};

const PRESETS = {
  // sRGB colour data
  albedo: { isUASTC: false, qualityLevel: 200, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, generateMipmap: true },
  // linear packed occlusion / roughness / metalness
  orm: { isUASTC: false, qualityLevel: 180, compressionLevel: 2, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, generateMipmap: true },
  // tangent-space normal map (OpenGL convention)
  normal: { isUASTC: false, qualityLevel: 255, compressionLevel: 2, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, generateMipmap: true },
};

parentPort.on('message', async (job) => {
  try {
    let img = sharp(job.input, job.raw ? { raw: job.raw } : undefined);
    if (job.width && job.height) img = img.resize(job.width, job.height, { kernel: 'lanczos3', fit: 'fill' });
    const png = await img.png().toBuffer();
    const out = await encodeToKTX2(new Uint8Array(png), { ...PRESETS[job.preset], enableDebug: false, imageDecoder: decoder });
    fs.writeFileSync(job.output, out);
    parentPort.postMessage({ id: job.id, ok: true, bytes: out.length });
  } catch (e) {
    parentPort.postMessage({ id: job.id, ok: false, error: String(e && e.stack || e) });
  }
});
