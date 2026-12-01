#!/usr/bin/env node
// Screenshot QA: starts a Vite preview/dev server, opens the game headless with
// ?qa, places the camera at predefined viewpoints, lets auto-exposure settle and
// saves PNGs to shots/. Usage: npm run shots -- [viewName ...] [--quality=high] [--w=1280 --h=720]
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Playwright is resolved via require so a globally installed copy works too
const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const quality = opt('quality', 'high');
const W = +opt('w', 1280), H = +opt('h', 720);
const settle = +opt('frames', 30);
const OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });

// name: [x, y(eye), z, yawDeg, pitchDeg, flashlight, extra]
const VIEWS = {
  office_aisle: [3.0, 1.62, 6.1, -90, -2, false],
  office_cubes: [9.0, 1.62, 12.2, 150, -12, false],
  office_corner: [16.8, 1.6, 0.9, -135, -6, false],
  office_dark: [14.5, 1.6, 13.2, 120, -8, true],
  office_ceiling: [8.0, 1.5, 6.1, -60, 32, false],
  office_mgr: [16.0, 1.62, 13.4, -90, -3, false],
  office_desk: [4.4, 1.25, 3.6, 180, -38, true],
  office_ws: [6.5, 1.55, 0.75, -150, -14, false],
  office_cab: [4.0, 1.6, 12.6, 160, -10, false],
  office_crt: [2.6, 1.45, 1.05, 180, -22, false],
  break: [-1.0, 1.62, 13.2, 70, -8, false],
  corridor: [25.2, 1.62, 4.1, -90, -2, false],
  corridor_back: [76, 1.62, 4.1, 90, -2, false],
  waiting: [79.2, 1.62, 1.0, -120, -6, false],
  locker: [84.5, 1.62, 11.2, 150, -8, false],
  pool: [73.5, 1.7, 18.0, -145, -14, false],
  pool_deep: [79.6, 1.0, 34.0, -10, -10, true],
  stair: [201.5, 1.62, 0.8, 180, 10, false],
  stair_down: [202.6, 1.62, 1.0, 160, -40, false],
  garage: [402.0, 1.62, 21.0, -100, -4, false],
  garage_car: [420.0, 1.62, 25.0, -110, -6, false],
  food: [301.5, 1.62, 14.5, -110, 4, false],
  lobby: [501.5, 1.62, 8.5, -130, 2, false],
  vestibule: [201.4, 1.62, 1.0, 0, -5, false],
  entity_aisle: [3.6, 1.62, 6.3, -90, 2, false, [7.6, 0, 6.6]],
  entity_close: [6.6, 1.62, 5.4, -100, 8, true, [8.4, 0, 5.2]],
  entity_corr: [26.0, 1.62, 4.1, -90, 0, false, [40.5, 0, 4.1]],
  office_crt_close: [2.73, 1.3, 2.0, 180, -18, false],
  office_crt_fl: [2.6, 1.45, 1.05, 180, -22, true],
};

const names = args.filter((a) => !a.startsWith('--'));
const list = names.length ? names : Object.keys(VIEWS);

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
await server.listen();
const seed = opt('seed', '1234');
const url = `http://127.0.0.1:5199/?qa&quality=${quality}&seed=${seed}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__ah && window.__ah.ready, null, { timeout: 300000 });
for (const name of list) {
  const v = VIEWS[name];
  if (!v) { console.warn('unknown view', name); continue; }
  const t0 = Date.now();
  await page.evaluate(([x, y, z, yaw, pitch, fl, ent]) => {
    window.__ah.manual(true);
    window.__ah.setCam(x, y, z, yaw * Math.PI / 180, pitch * Math.PI / 180);
    window.__ah.flashlight(fl);
    window.__ah.game.post.resetExposure = true;
    if (ent) window.__ah.entity(ent[0], ent[1], ent[2], 'FROZEN');
    else { window.__ah.game.entity.vanish(); }
  }, v);
  const info = await page.evaluate((n) => window.__ah.frames(n), settle);
  const file = path.join(OUT, `${name}.png`);
  await page.locator('#view').screenshot({ path: file });
  console.log(`${name}: ${file} (${((Date.now() - t0) / 1000).toFixed(1)} s, calls ${info.calls}, tris ${info.triangles})`);
}
if (logs.length) console.log(logs.slice(0, 30).join('\n'));
await browser.close();
await server.close();
