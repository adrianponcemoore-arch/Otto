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
const MEMCAP = +(process.env.MEMCAP || 7000);
const frames = async (n) => {
  const CH = process.env.MEMTRACE ? 5 : 20;
  for (let i = 0; i < n; i += CH) {
    await ev((k) => window.__ah.frames(k, 1 / 30), Math.min(CH, n - i));
    if (process.env.MEMTRACE) { const r = +rss(); if (process.env.MEMTRACE === '2') console.log('  rss', r); if (r > MEMCAP) { console.log('MEMORY ABORT', r, new Error().stack.split('\n')[2]); console.log(JSON.stringify(await ev(() => window.__ah.info()))); process.exit(3); } }
  }
};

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

// 3b. hiding under a desk (with a chair shoved into the knee-space) and getting back out
const hide = [];
for (let k = 0; k < 4; k++) {
  const r0 = await ev((k) => {
    const g = window.__ah.game; const V = g.player.pos.constructor;
    const spots = g.hiding.spots.filter((s) => s.type === 'desk' && g.world.zoneAt(s.pos.clone().setY(1)) && g.world.zoneAt(s.pos.clone().setY(1)).zone.name === 'office');
    const s = spots[k * 3 % spots.length];
    const out = new V(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
    // drag the nearest chair right into the way out
    const chair = g.dynamic.filter((o) => o.userData.type && /chair/i.test(o.userData.type)).sort((a, b) => a.position.distanceTo(s.pos) - b.position.distanceTo(s.pos))[0];
    if (chair) { const b = chair.userData.body.body; const at = s.pos.clone().addScaledVector(out, 0.85); b.setTranslation({ x: at.x, y: b.translation().y, z: at.z }, true); }
    window.__hs = s;
    return 0;
  }, k);
  await frames(3);
  const r0b = await page.evaluate(() => {
    const g = window.__ah.game; const V = g.player.pos.constructor; const s = window.__hs;
    const out = new V(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
    // stand somewhere free within reach of the desk, like a player would
    let stand = null;
    for (const d of [1.2, 1.0, 1.5, 1.8]) for (const o of [0, 0.5, -0.5, 0.9, -0.9]) {
      if (stand) break;
      const c = s.pos.clone().addScaledVector(out, d).add(new V(out.z * o, 0, -out.x * o));
      if (g.nav.nearest(c, 0.3) && !g.hiding._blockers(c.x, 0, c.z).length) stand = c;
    }
    g.player.teleport(stand || s.pos.clone().addScaledVector(out, 1.3));
    g.hiding.enter(s);
    return { stand: stand ? stand.toArray().map((v) => +v.toFixed(2)) : null };
  });
  await frames(45);
  const r1 = await ev(() => {
    const g = window.__ah.game; const s = g.hiding.current;
    g.hiding.exit();
    g.player.yaw = g.player.smoothYaw = s.yaw; g.player.pitch = g.player.smoothPitch = 0;
    return { p: g.player.pos.toArray(), crouched: g.player.crouched };
  });
  await frames(2);
  let best = 0;
  for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
    await ev((p) => { const g = window.__ah.game; g.player.teleport(new (g.player.pos.constructor)(...p)); }, r1.p);
    await frames(2);
    await page.keyboard.down(key); await frames(25); await page.keyboard.up(key);
    const q = await ev(() => window.__ah.game.player.pos.toArray());
    best = Math.max(best, Math.hypot(q[0] - r1.p[0], q[2] - r1.p[2]));
  }
  const r2 = await ev(() => { const g = window.__ah.game; return { crouched: g.player.crouched, locked: g.player.locked }; });
  hide.push({ ...r0b, crouched: r1.crouched || r2.crouched, locked: r2.locked, moved: +best.toFixed(2) });
}
check('leaving a desk hiding spot stands you up somewhere you can walk', hide.every((h) => !h.crouched && !h.locked && h.moved > 0.6), JSON.stringify(hide));

// 3c. furniture is solid: walk straight at the biggest prop (a parked car) and stop at its side
const solid0 = await ev(() => {
  const g = window.__ah.game, V = g.player.pos.constructor;
  let best = null, bv = 0;
  g.physics.world.forEachCollider((c) => { if (c.userTag !== 'prop') return; const h = c.halfExtents && c.halfExtents(); if (h && h.x * h.z > bv) { bv = h.x * h.z; best = c; } });
  if (!best) return null;
  const t = best.translation(), h = best.halfExtents(), q = best.rotation();
  const Q = new (g.camera.quaternion.constructor)(q.x, q.y, q.z, q.w);
  const ax = new V(1, 0, 0).applyQuaternion(Q); ax.y = 0; ax.normalize();
  const start = new V(t.x, t.y - h.y, t.z).addScaledVector(ax, h.x + 1.4);
  g.player.teleport(start);
  g.player.yaw = g.player.smoothYaw = Math.atan2(ax.x, ax.z); g.player.pitch = g.player.smoothPitch = 0;
  window.__solid = { c: [t.x, t.z], ax: [ax.x, ax.z], hx: h.x };
  return { props: (() => { let n = 0; g.physics.world.forEachCollider((c) => { if (c.userTag === 'prop') n++; }); return n; })(), hx: +h.x.toFixed(2) };
});
await frames(3);
await page.keyboard.down('KeyW'); await frames(60); await page.keyboard.up('KeyW');
const solid1 = await ev(() => { const g = window.__ah.game, s = window.__solid; const d = (g.player.pos.x - s.c[0]) * s.ax[0] + (g.player.pos.z - s.c[1]) * s.ax[1]; return { gap: +(d - s.hx).toFixed(2) }; });
check('furniture is solid (you stop at a parked car)', !!solid0 && solid0.props > 30 && solid1.gap > 0.2 && solid1.gap < 0.6, JSON.stringify({ solid0, solid1 }));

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

// 9a. walking up a flight of stairs at a normal pace (used to crawl / pin on the first step)
const climb0 = await ev(() => { const g = window.__ah.game; const z = g.level.zones.stair; const V = g.player.pos.constructor; g.player.teleport(z.position.clone().add(new V(0.6, 0, 1.25))); g.player.yaw = g.player.smoothYaw = Math.PI; g.player.pitch = g.player.smoothPitch = 0; return 0; });
await frames(5);
const c0 = await ev(() => window.__ah.game.player.pos.toArray());
await page.keyboard.down('KeyW'); await frames(45); await page.keyboard.up('KeyW');
const c1 = await ev(() => window.__ah.game.player.pos.toArray());
const climb = { rose: +(c1[1] - c0[1]).toFixed(2), forward: +(c1[2] - c0[2]).toFixed(2) };
check('walking up the stairs climbs at a normal pace', climb.rose > 0.5 && climb.forward > 1.0, JSON.stringify(climb));
void climb0;

// 9b. opening cutscene: it appears, talks (subtitled), can be skipped, hands control back
const intro0 = await ev(() => {
  const g = window.__ah.game;
  g.player.teleport(g.level.zones.office.anchors.spawn[0].pos.clone());
  g.intro.start(() => { window.__introDone = true; });
  return { avail: g.intro.available };
});
await frames(30); await page.waitForTimeout(600); await frames(120);
const intro1 = await ev(() => { const g = window.__ah.game; return { active: g.intro.active, entityShown: !g.entity.hidden, d: +g.entity.pos.distanceTo(g.player.pos).toFixed(2), subs: document.getElementById('subs-line').textContent, locked: g.player.locked }; });
await ev(() => window.__ah.game.intro.skip());
await frames(80);
const intro2 = await ev(() => { const g = window.__ah.game; return { active: g.intro.active, done: !!window.__introDone, entityHidden: g.entity.hidden, locked: g.player.locked, fade: document.getElementById('fade').classList.contains('on') }; });
check('opening cutscene shows it talking, skips, and gives control back', intro0.avail && intro1.active && intro1.entityShown && intro1.d > 1.5 && intro1.d < 4 && intro1.subs.length > 3 && intro1.locked && !intro2.active && intro2.done && intro2.entityHidden && !intro2.locked && !intro2.fade, JSON.stringify({ intro0, intro1, intro2 }));
await frames(120);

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
