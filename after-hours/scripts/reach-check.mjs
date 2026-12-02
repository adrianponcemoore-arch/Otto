// Checks every keycard / note / battery spot can be reached (eyes within pickup range from open floor)
// and every hiding spot has floor nearby. Usage: node scripts/reach-check.mjs [seed]
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:5199/?qa&quality=low&seed=' + (process.argv[2] || '1234') + '&noaudio', { timeout: 120000 });
await page.waitForFunction(() => window.__ah && window.__ah.ready, null, { timeout: 300000 });
const r = await page.evaluate(() => {
  const g = window.__ah.game, nav = g.nav, zd = g.zoneData;
  const areaSize = new Map(); for (const c of nav.cells.values()) areaSize.set(c.area, (areaSize.get(c.area) || 0) + 1);
  const bad = []; let n = 0;
  const test = (kind, zone, pos) => {
    n++;
    if (kind === 'hideSpots') { const c = nav.nearest(pos, 1.6); if (!c) bad.push(`${kind}@${zone} ${pos.toArray().map((v) => v.toFixed(2)).join(',')} no floor nearby`); return; }
    // can a standing player's eyes get within pickup reach (1.9 m) of it?
    let best = 99;
    for (const c of nav.cells.values()) {
      if (c.tiny) continue;
      const cx = (c.ix + 0.5) * 0.4, cz = (c.iz + 0.5) * 0.4;
      if (Math.abs(cx - pos.x) > 2.2 || Math.abs(cz - pos.z) > 2.2) continue;
      const d = Math.hypot(cx - pos.x, c.y + 1.62 - pos.y, cz - pos.z);
      if (d < best) best = d;
    }
    if (best > 1.85) bad.push(`${kind}@${zone} ${pos.toArray().map((v) => v.toFixed(2)).join(',')} closest eye ${best.toFixed(2)} m`);
  };
  for (const [z, d] of Object.entries(zd)) {
    for (const k of ['keycardSpots', 'noteSpots', 'batterySpots', 'hideSpots']) for (const s of d[k] || []) test(k, z, s.pos);
  }
  return { cells: nav.cells.size, areas: nav.areaCount, sizes: [...areaSize.values()].sort((a, b) => b - a), checked: n, bad };
});
console.log(JSON.stringify({ cells: r.cells, areas: r.areas, sizes: r.sizes, checked: r.checked }));
for (const b of r.bad) console.log('  UNREACHABLE?', b);
await browser.close(); await server.close();
