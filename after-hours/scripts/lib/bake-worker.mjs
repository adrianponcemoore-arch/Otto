// worker_threads worker for the light baker: builds its own BVH over the shared
// triangle arrays and processes texel / probe ranges on request.
import { parentPort, workerData } from 'node:worker_threads';
import { buildBVH, directPass, bouncePass, probePass, K } from '../../src/bake/bakeCore.js';

const d = workerData;
const inp = {
  positions: new Float32Array(d.positions), normals: new Float32Array(d.normals), uv1: new Float32Array(d.uv1),
  albedo: new Float32Array(d.albedo), lit: new Uint8Array(d.lit), triCount: d.triCount, atlasW: d.atlasW, atlasH: d.atlasH,
  lights: d.lights,
};
const tex = { texPos: new Float32Array(d.texPos), texNor: new Float32Array(d.texNor), texTri: new Int32Array(d.texTri) };
const { bvh, index } = buildBVH(inp.positions);
const ctx = { bvh, index, inp, tex };
const sp = (s) => ({ ids: new Int16Array(s.ids), rgb: new Float32Array(s.rgb), res: new Float32Array(s.res) });
const bufs = {};
for (const [k, v] of Object.entries(d.sparse)) bufs[k] = sp(v);
const inside = new Uint8Array(d.inside);
const probes = d.probes ? new Float32Array(d.probes) : null;
const probeOut = d.probeOut ? { sh: new Float32Array(d.probeOut.sh), ids: new Int16Array(d.probeOut.ids), w: new Float32Array(d.probeOut.w), valid: new Uint8Array(d.probeOut.valid) } : null;
void K;

parentPort.on('message', (m) => {
  if (m.pass === 'direct') directPass({ ...ctx, dir: bufs.dir }, m.from, m.to);
  else if (m.pass === 'bounce') bouncePass(ctx, m.sources.map((s) => bufs[s]), bufs[m.out], m.from, m.to, m.rays, m.sky, inside);
  else if (m.pass === 'probe') probePass(ctx, m.sources.map((s) => bufs[s]), probes, m.from, m.to, m.rays, probeOut);
  parentPort.postMessage({ done: true, from: m.from });
});
