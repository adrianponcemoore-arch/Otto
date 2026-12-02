// Top-down scan: geometry between knee and chest height that has no static collider under it.
// Usage: node scripts/collision-scan.mjs   (lists walk-through spots per room, biggest first)
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:5199/?qa&quality=low&seed=1234&noaudio&nobatch' + (process.env.EXTRA || ''), { timeout: 120000 });
await page.waitForFunction(() => window.__ah && window.__ah.ready, null, { timeout: 300000 });
const res = await page.evaluate(() => {
  const g = window.__ah.game, T = window.__ah.THREE, ph = g.physics, R = ph.R, r = g.renderer;
  const PX = 0.05, out = [];
  const mat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide });
  g.entity.vanish();
  const hidden = [];
  g.camera.traverse((o) => { if (o !== g.camera && o.visible) { o.visible = false; hidden.push(o); } });
  g.scene.traverse((o) => { if (o.userData && o.userData.body && o.visible) { o.visible = false; hidden.push(o); } });
  const probe = new R.Cuboid(0.02, 0.45, 0.02);
  const seen = new Set();
  for (const inst of g.world.instances) {
    const key = inst.zone.name + (inst.zone.name === 'corridor' ? inst.zone.seg : '');
    if (seen.has(key) && inst.zone.name !== 'sideoffice') continue; seen.add(key);
    const b = inst.bounds; const fy = inst.position.y;
    const W = Math.ceil((b.max.x - b.min.x) / PX), H = Math.ceil((b.max.z - b.min.z) / PX);
    if (W * H > 4e6 || W < 2 || H < 2) continue;
    const rt = new T.WebGLRenderTarget(W, H);
    const cam = new T.OrthographicCamera(b.min.x, b.max.x, -b.min.z, -b.max.z, 0, 1.2);
    // looking straight down from chest height; far plane at knee height
    cam.position.set(0, fy + 1.5, 0); cam.up.set(0, 0, -1); cam.lookAt(0, fy, 0); cam.updateMatrixWorld();
    cam.left = b.min.x; cam.right = b.max.x; cam.top = -b.min.z; cam.bottom = -b.max.z; cam.updateProjectionMatrix();
    for (const k of g.world.instances) { k.group.visible = k === inst; if (k.propGroup) k.propGroup.visible = k === inst; }
    const prevOv = g.scene.overrideMaterial, prevFog = g.scene.fog;
    g.scene.overrideMaterial = mat; g.scene.fog = null;
    r.setRenderTarget(rt); r.setClearColor(0x000000, 1); r.clear(); r.render(g.scene, cam); r.setRenderTarget(null);
    g.scene.overrideMaterial = prevOv; g.scene.fog = prevFog;
    const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, px); rt.dispose();
    // uncovered occupied pixels
    const bad = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (px[(j * W + i) * 4] < 128) continue;
      // pixel -> world (orthographic, camera up = -z)
      const x = b.min.x + (i + 0.5) * PX, z = b.max.z - (j + 0.5) * PX;
      const hit = ph.world.intersectionWithShape({ x, y: fy + 0.9, z }, { x: 0, y: 0, z: 0, w: 1 }, probe, R.QueryFilterFlags.EXCLUDE_SENSORS | R.QueryFilterFlags.EXCLUDE_DYNAMIC, (0xffff << 16) | 1);
      if (!hit) bad[j * W + i] = 1;
    }
    // blobs
    const lab = new Int32Array(W * H).fill(-1);
    for (let s0 = 0; s0 < W * H; s0++) {
      if (!bad[s0] || lab[s0] >= 0) continue;
      const st = [s0]; lab[s0] = s0; let n = 0, i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1;
      while (st.length) { const q = st.pop(); n++; const i = q % W, j = (q / W) | 0; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue; const nq = nj * W + ni; if (bad[nq] && lab[nq] < 0) { lab[nq] = s0; st.push(nq); } } }
      const area = n * PX * PX;
      if (area < 0.02) continue;
      const wx0 = b.min.x + i0 * PX, wx1 = b.min.x + (i1 + 1) * PX, wz1 = b.max.z - j0 * PX, wz0 = b.max.z - (j1 + 1) * PX;
      // what is there? nearest prop / mesh name at blob centre
      const cx = (wx0 + wx1) / 2, cz = (wz0 + wz1) / 2;
      let what = '';
      const ray = new T.Raycaster(new T.Vector3(cx, fy + 1.5, cz), new T.Vector3(0, -1, 0), 0, 1.2);
      const hits = ray.intersectObject(inst.group, true).concat(inst.propGroup ? ray.intersectObject(inst.propGroup, true) : []).sort((a, b) => a.distance - b.distance);
      if (hits[0]) { let o = hits[0].object; while (o && !(o.userData && o.userData.type) && o.parent) o = o.parent; what = (o && o.userData && o.userData.type) || ('static:' + (hits[0].object.userData.matKey || hits[0].object.name || hits[0].object.material.name || '?')) ; what += ' @y' + (fy + 1.5 - hits[0].distance - fy).toFixed(2); }
      out.push({ zone: key, area: +area.toFixed(2), box: [wx0, wz0, wx1, wz1].map((v) => +v.toFixed(2)), what });
    }
  }
  for (const k of g.world.instances) { k.group.visible = true; if (k.propGroup) k.propGroup.visible = true; }
  for (const o of hidden) o.visible = true;
  return out.sort((a, b) => b.area - a.area);
});
for (const o of res) console.log(o.zone.padEnd(12), String(o.area).padStart(6), 'm2', JSON.stringify(o.box), o.what);
await browser.close(); await server.close();
