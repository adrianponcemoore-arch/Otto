#!/usr/bin/env node
// Automated playtest: drives the real game headless through its systems and
// reports failures (page errors, broken transitions). Usage: node scripts/playtest.mjs
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
const rss = () => { try { return execSync("ps -eo rss,comm | grep -i chrom | awk '{s+=$1} END {print int(s/1024)}'").toString().trim(); } catch { return '?'; } };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5197, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:5197/?qa&quality=low&seed=42', { timeout: 120000 });
await page.waitForFunction(() => window.__ah && window.__ah.ready, null, { timeout: 300000 });
const results = [];
const check = (name, ok, info = '') => { const line = `${ok ? 'PASS' : 'FAIL'}  ${name}  ${info}  [${rss()} MB]`; results.push(line); console.log(line); };
const ev = (fn, arg) => page.evaluate(fn, arg);
const frames = (n) => ev((k) => window.__ah.frames(k, 1 / 30), n);

// 1. walking
await ev(() => { window.__ah.manual(true); });
const p0 = await ev(() => window.__ah.game.player.pos.toArray());
await page.keyboard.down('KeyW'); await frames(60); await page.keyboard.up('KeyW');
const p1 = await ev(() => window.__ah.game.player.pos.toArray());
check('walk forward moves the player', Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 1.0, JSON.stringify([p0.map((v) => v.toFixed(2)), p1.map((v) => v.toFixed(2))]));

// 2. door tap opens fast
const door = await ev(() => {
  const g = window.__ah.game; const d = g.level.doors.officeEast;
  const p = d.group.position;
  g.player.teleport(new (p.constructor)(p.x - 1.1, 0, p.z));
  g.player.yaw = g.player.smoothYaw = -Math.PI / 2; g.player.pitch = g.player.smoothPitch = -0.1;
  return g.doors.angle(d);
});
await frames(3);
await page.keyboard.down('KeyE'); await frames(2); await page.keyboard.up('KeyE'); await frames(30);
const doorAfter = await ev(() => window.__ah.game.doors.angle(window.__ah.game.level.doors.officeEast));
check('door opens on tap', Math.abs(doorAfter) > 0.5, `angle ${door.toFixed(2)} → ${doorAfter.toFixed(2)}`);

// 3. nav grid + path
const nav = await ev(() => {
  const g = window.__ah.game;
  const a = g.nav.findPath(g.level.zones.office.anchors.spawn[0].pos, g.zoneData.waiting.keycardSpots[0].pos);
  return { cells: g.nav.cells.size, areas: g.nav.areaCount, path: a ? a.length : 0 };
});
check('nav grid builds and paths office → waiting room', nav.path > 2, JSON.stringify(nav));

// 4. keycards
const cards = await ev(() => { const g = window.__ah.game; g.items.keycards.slice(0, 3).forEach((k) => g.items.takeCard(k)); return { n: g.items.taken.cards.size, phase: g.director.phase, ent: g.entity.state }; });
check('keycards collected advance the phase', cards.n === 3 && cards.phase === 2, JSON.stringify(cards));

// 5. entity runs its state machine for a while
const states = new Set();
for (let i = 0; i < 12; i++) { await frames(40); states.add(await ev(() => window.__ah.game.entity.state)); }
check('entity AI ticks without errors', true, [...states].join(','));

// 6. hunting toward noise
const hunt = await ev(() => {
  const g = window.__ah.game; const e = g.entity;
  g.player.teleport(g.level.zones.office.anchors.spawn[0].pos.clone());
  e.setState('HUNTING'); e.vanish();
  g.noise(g.player.pos.clone(), 0.9);
  return e.state;
});
await frames(60);
const hunt2 = await ev(() => { const e = window.__ah.game.entity; return { state: e.state, hidden: e.hidden, d: e.distToPlayer.toFixed(1), path: e.path ? e.path.length : 0 }; });
check('hunting entity spawns and paths', !hunt2.hidden && hunt2.path > 0 || hunt2.state !== 'HUNTING', JSON.stringify({ hunt, hunt2 }));

// 7. caught → card → restart at checkpoint
await ev(() => { const g = window.__ah.game; g.caught(); });
await page.waitForTimeout(3500);
const cardShown = await ev(() => !document.getElementById('card').classList.contains('hidden') && document.getElementById('card-text').textContent);
await ev(() => window.__ah.game.restartFromCheckpoint());
await frames(5);
const after = await ev(() => { const g = window.__ah.game; return { dead: g.dead, safe: !!g.inSafeZone(g.player.pos), cards: g.items.taken.cards.size }; });
check('caught shows the card and restarts in the break room', cardShown === 'YOU WERE NOT SUPPOSED TO BE HERE.' && !after.dead && after.safe, JSON.stringify({ cardShown, after }));

// 8. vestibule portal: corridor → stairwell
const vest = await ev(() => {
  const g = window.__ah.game; const v = g.level.vByZone.corridor;
  g.player.teleport(v.center.clone());
  return g.player.pos.toArray();
});
await frames(10);
const vestAfter = await ev(() => { const g = window.__ah.game; return { pos: g.player.pos.toArray().map((x) => x.toFixed(1)), stairV: g.level.stairV, paused: g.paused, uiPaused: g.ui.paused, dead: g.dead }; });
check('vestibule swaps into the stairwell', parseFloat(vestAfter.pos[0]) > 195, JSON.stringify({ vest, vestAfter }));

// 9. stair loop: descend past the mid landing
const loop = await ev(() => { const g = window.__ah.game; const z = g.level.zones.stair; g.player.teleport(z.position.clone().add(new (z.position.constructor)(2.2, -2.15, 3.0))); return g.level.stairV; });
await frames(4);
const loop2 = await ev(() => { const g = window.__ah.game; return { v: g.level.stairV, y: g.player.pos.y.toFixed(2), labels: g.level.signs.map((s) => s.level) }; });
check('stairwell loops a storey and advances the floor index', loop2.v === loop + 1, JSON.stringify({ loop, loop2 }));

// 10. lobby exit with 5 cards → ending
const exit = await ev(() => {
  const g = window.__ah.game; g.items.keycards.forEach((k) => g.items.takeCard(k));
  g._swipe();
  return { unlocked: g.exitUnlocked, colliders: g.entranceColliders.length };
});
await ev(() => { const g = window.__ah.game; const z = g.level.zones.lobby; g.player.teleport(new (z.position.constructor)(12, 0, 17.2).applyMatrix4(z.matrix)); });
await page.keyboard.down('KeyS'); await frames(10); await page.keyboard.up('KeyS');
await ev(() => { const g = window.__ah.game; const z = g.level.zones.lobby; g.player.teleport(new (z.position.constructor)(12, 0, 19.0).applyMatrix4(z.matrix)); });
await frames(20);
const ending = await ev(() => window.__ah.game.ending || null);
check('five cards unlock the lobby doors and trigger an ending', exit.unlocked && exit.colliders > 0 && !!ending, JSON.stringify({ exit, ending }));

const perf = await ev(() => window.__ah.info());
console.log(results.join('\n'));
console.log('render', JSON.stringify(perf));
if (errors.length) { console.log('\nERRORS:\n' + errors.slice(0, 12).join('\n---\n')); }
await browser.close(); await server.close();
process.exit(errors.length || results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
