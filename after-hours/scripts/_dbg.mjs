import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: 5196, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 300 } });
await page.goto('http://127.0.0.1:5196/?qa&quality=low&seed=42', { timeout: 120000 });
await page.waitForFunction(() => window.__ah && window.__ah.ready, null, { timeout: 300000 });
const r = await page.evaluate(async () => {
  window.__ah.manual(true); window.__ah.setCam(3.0, 1.62, 6.1, -Math.PI / 2, 0); await window.__ah.frames(5);
  const g = window.__ah.game; const cam = g.camera;
  const fr = new (cam.projectionMatrix.constructor === Object ? Object : window.__ah.game.camera.constructor)();
  const stats = {}; let n = 0;
  g.scene.traverseVisible((m) => {
    if (!m.isMesh) return;
    let top = m; while (top.parent && top.parent !== g.scene && !/props|^office$|seg|vest|side|break/.test(top.parent.name)) top = top.parent;
    const key = (top.parent ? top.parent.name : '') + '>' + (top.userData.type || top.name || 'mesh');
    const tris = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1);
    stats[key] = stats[key] || [0, 0]; stats[key][0]++; stats[key][1] += tris; n++;
  });
  return Object.entries(stats).sort((a, b) => b[1][0] - a[1][0]).slice(0, 25).map(([k, v]) => `${v[0]} meshes ${Math.round(v[1] / 1000)}k  ${k}`).join('\n') + '\ntotal ' + n;
});
console.log(r);
await browser.close(); await server.close();
