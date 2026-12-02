// Game orchestrator: boot, systems, main loop, checkpoints, endings, QA hooks.
import * as THREE from 'three';
import { PRESETS, defaultPreset, IS_TOUCH } from './core/quality.js';
import { PostFX } from './core/PostFX.js';
import { Assets } from './core/Assets.js';
import { Physics } from './core/Physics.js';
import { Input } from './core/Input.js';
import { World } from './world/World.js';
import { Player } from './player/Player.js';
import { Flashlight } from './player/Flashlight.js';
import { PropFactory } from './world/props.js';
import { Decals } from './world/Decals.js';
import { populateOffice, place } from './world/populate.js';
import { populateBreakroom, populateCorridor, populateSideOffice, populateVestibule, populateWaiting, populateLocker, populatePool, populateStair, populateGarage, populateFood, populateLobby } from './world/populate2.js';
import { Doors } from './world/Doors.js';
import { Level } from './world/Level.js';
import { Interact } from './player/Interact.js';
import { RNG } from './core/rng.js';
import { NavGrid } from './entity/NavGrid.js';
import { Entity, S } from './entity/Entity.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { Hiding } from './systems/Hiding.js';
import { Items } from './systems/Items.js';
import { Fear } from './systems/Fear.js';
import { Director } from './systems/Director.js';
import { Intro } from './systems/Intro.js';
import { Objective } from './ui/Objective.js';
import { UI } from './ui/UI.js';
import { Volumetrics } from './world/Volumetrics.js';
import { createSurface } from './core/Materials.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fixtureTable } from './core/Materials.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SURFACE = { carpet: 'carpet', vct: 'vct', tile: 'tile', concrete: 'concrete', marble: 'marble', linoleum: 'linoleum' };

export class Game {
  constructor(canvas, params) {
    this.canvas = canvas;
    this.params = params;
    this.presetName = params.get('quality') || defaultPreset();
    this.q = { ...PRESETS[this.presetName] };
    this.time = 0;
    this.frame = 0;
    this.running = false;
    this.paused = false;
    this.started = false;
    this.qa = this._qaApi();
    this.audio = new AudioEngine();
  }

  _setStatus(t, frac) {
    const s = document.getElementById('load-status'); if (s) s.textContent = t;
    if (frac !== undefined) { const b = document.getElementById('load-bar'); if (b) b.style.width = `${Math.round(frac * 100)}%`; }
  }

  async boot() {
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x000000, 1);
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color().setRGB(0.01, 0.01, 0.009, THREE.LinearSRGBColorSpace);
    this.scene.fog = new THREE.FogExp2(this.fogColor, 0.03);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 120);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.post = new PostFX(r, this.q);
    this.volumeScene = new THREE.Scene();
    this.post.volumeScene = this.volumeScene;
    this._resize();
    window.addEventListener('resize', () => this._resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._resize(), 300));

    this.input = new Input(this.canvas);
    this.input.noLock = this.params.has('qa') || this.params.has('nolock');
    this.input.onLockFallback = () => { if (this.ui) this.ui.toast('this page blocks mouse lock — hold the RIGHT mouse button and drag to look', 7000); };
    try { this.input.sensitivity = parseFloat(localStorage.getItem('ah.sens') || '1'); } catch { /* ignore */ }

    this._setStatus('loading textures', 0.02);
    this.intro = new Intro(this);
    const introLoad = this.intro.load();
    this.assets = new Assets(r, this.q);
    await this.assets.loadManifest();
    this.physics = new Physics();
    await Promise.all([
      this.assets.loadTextures((f) => this._setStatus('loading textures', 0.05 + f * 0.55)),
      this.physics.init(),
    ]);
    this._setStatus('building the floors', 0.62);
    this.world = new World({ scene: this.scene, assets: this.assets, physics: this.physics, quality: this.q });
    this.player = new Player({ physics: this.physics, camera: this.camera, input: this.input });
    this.flashlight = new Flashlight({ scene: this.scene, camera: this.camera, physics: this.physics, quality: this.q });
    this.interact = new Interact(this);
    await this.buildWorld();
    this._setStatus('mapping the dark', 0.85);
    // let the physics world register every collider (furniture placed during
    // population included) before the walkable map is probed
    this.physics.world.step();
    this._buildNav();
    this._buildGameplay();
    this._groupPropsByRoom();
    const sp = this.spawnPoint();
    this.player.spawn(sp.pos, sp.yaw);
    this.physics.world.step();
    this.saveCheckpoint(this.zoneData.breakroom.spawn || { pos: sp.pos, yaw: sp.yaw });
    this.checkpoint.spawn = { pos: this.level.zones.breakroom.anchors.spawnSafe[0].pos.clone(), yaw: this.level.zones.breakroom.anchors.spawnSafe[0].yaw };
    this._setStatus('tuning the hum', 0.9);
    await new Promise((r) => setTimeout(r, 30));
    if (!this.params.has('noaudio')) { try { this.audio.prepare(); } catch (e) { console.warn('[audio] prepare failed', e); } }
    this._setStatus('warming up', 0.92);
    this.player.update(0.016);
    this._cull(true);
    this.renderer.compile(this.scene, this.camera);
    this.post.render(this.scene, this.camera, 0.016, 0);
    await introLoad;
    this._setStatus('', 1);
    this.ready = true;
    this.qa.ready = true;
    this.running = true;
    this.last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
    if (this.params.has('qa')) this.startGame(true);
    else this._showTapToStart();
  }

  async buildWorld() {
    this.seed = this.params.get('seed') || String(Math.floor(Math.random() * 1e9));
    this.rng = new RNG(this.seed);
    this.props = new PropFactory(this.world);
    this.decals = new Decals(this.renderer, this.scene, this.q.maxDecals);
    this.dynamic = [];
    this.doors = new Doors({ scene: this.scene, physics: this.physics, world: this.world });
    this.ctx = { scene: this.scene, world: this.world, props: this.props, decals: this.decals, physics: this.physics, dynamic: this.dynamic, doors: this.doors };
    this.level = new Level(this);
    await this.level.build(this.rng.fork('level'));
    const Z = this.level.zones, ctx = this.ctx, seed = this.seed;
    this.office = Z.office;
    const zd = this.zoneData = {};
    zd.office = populateOffice(ctx, Z.office, seed);
    zd.breakroom = populateBreakroom(ctx, Z.breakroom, seed);
    zd.breakroom2 = populateBreakroom(ctx, Z.breakroom2, seed + '2');
    zd.corridor = populateCorridor(ctx, this.level.segments, seed);
    this.level.sideOffices.forEach((so, i) => { zd['side' + i] = populateSideOffice(ctx, so.inst, seed, i); });
    for (const v of this.level.vestibules) populateVestibule(ctx, v.inst);
    zd.waiting = populateWaiting(ctx, Z.waiting, seed);
    zd.locker = populateLocker(ctx, Z.locker, seed);
    zd.pool = populatePool(ctx, Z.pool, seed);
    zd.stair = populateStair(ctx, Z.stair, this.level);
    zd.garage = populateGarage(ctx, Z.garage, seed);
    zd.food = populateFood(ctx, Z.food, seed);
    zd.lobby = populateLobby(ctx, Z.lobby, seed);
    this.level.updateStairSigns();
  }

  /** Re-parent loose props / doors into a per-room group so whole rooms can be culled by distance. */
  _groupPropsByRoom() {
    const skip = new Set(this.world.instances.map((i) => i.group));
    const keepRoot = new Set([this.fear && this.fear.shadow, this._sil, this.carTarget, this.flashlight && this.flashlight.target]);
    const loose = this.scene.children.filter((o) => !skip.has(o) && !o.isLight && !o.isCamera && o.name !== 'decals' && o.name !== 'entity' && !keepRoot.has(o));
    for (const inst of this.world.instances) { inst.propGroup = new THREE.Group(); inst.propGroup.name = inst.name + ':props'; this.scene.add(inst.propGroup); }
    for (const o of loose) {
      if (o.isLight || (o.userData && o.userData.keepRoot)) continue;
      const p = new THREE.Vector3(); o.getWorldPosition(p);
      const inst = this.world.zoneAt(p.clone().add(new THREE.Vector3(0, 0.3, 0))) || this.world.zoneAt(p);
      if (inst) inst.propGroup.add(o);
    }
    if (!this.params.has('nobatch')) this._batchStatic();
  }

  /** Static batching: merge every non-interactive, non-physical prop of a room into one mesh per material. */
  _batchStatic() {
    const STATIC = new Set(['keyboard', 'crt', 'mouse', 'penCup', 'binders', 'photoFrame', 'calendar', 'outlet', 'lightSwitch', 'thermostat', 'exitSign', 'clock',
      'extinguisher', 'window', 'frosted', 'toilet', 'sink', 'locker', 'ladder', 'startBlock', 'lifeguardChair', 'bench', 'shutter', 'courtTable', 'linkedSeats',
      'copier', 'cooler', 'doorPlate', 'fireCabinet', 'glazing', 'elevatorFrame', 'microwave', 'coffeeMaker', 'lunch', 'coat', 'stallDoor', 'deadPlant', 'planterPlant', 'paperStack', 'roundTable']);
    const keep = new Set();
    const zd = this.zoneData;
    const mark = (o) => o && keep.add(o);
    (zd.office.phones || []).forEach(mark);
    for (const z of Object.values(zd)) { if (!z) continue; mark(z.tv && z.tv.group); mark(z.vending && z.vending.group); mark(z.reader); (z.entranceDoors || []).forEach(mark); (z.elevators || []).forEach((e) => mark(e.group)); mark(z.car && z.car.group); }
    const tmp = new THREE.Matrix4();
    for (const inst of this.world.instances) {
      const pg = inst.propGroup; if (!pg) continue;
      const byMat = new Map(); const remove = [];
      for (const o of pg.children) {
        if (keep.has(o) || o.userData.body || o.userData.door || o.userData.interact) continue;
        const isCard = o.isMesh && !o.userData.type;
        if (!isCard && !STATIC.has(o.userData.type)) continue;
        let ok = true;
        o.traverse((m) => { if (m.userData.interact || m.isLight || m.isPoints) ok = false; });
        if (!ok) continue;
        o.updateMatrixWorld(true);
        o.traverse((m) => {
          if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh) return;
          let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
          if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
          if (!g.attributes.normal) g.computeVertexNormals();
          g.applyMatrix4(tmp.copy(m.matrixWorld));
          const key = m.material.uuid;
          if (!byMat.has(key)) byMat.set(key, { mat: m.material, geos: [], shadow: m.castShadow });
          byMat.get(key).geos.push(g);
        });
        remove.push(o);
      }
      for (const o of remove) pg.remove(o);
      for (const { mat, geos, shadow } of byMat.values()) {
        const merged = mergeGeometries(geos, false);
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        pg.add(mesh);
      }
    }
  }

  _buildNav() {
    this.nav = new NavGrid(this.physics);
    const rects = [];
    for (const inst of this.world.instances) {
      for (const [x0, z0, x1, z1, y] of inst.fin.nav) {
        const a = V(x0, y, z0).applyMatrix4(inst.matrix), b = V(x1, y, z1).applyMatrix4(inst.matrix);
        rects.push({ min: V(Math.min(a.x, b.x), a.y, Math.min(a.z, b.z)), max: V(Math.max(a.x, b.x), a.y, Math.max(a.z, b.z)), y: a.y });
      }
      // door openings connect neighbouring rooms
      for (const d of inst.anchors.door || []) {
        const L = d._local; const fixed = L.axis === 'x' ? L.z : L.x; const t = L.thick || 0.12;
        const lo = Math.min(fixed - 0.45, fixed - t - 0.45), hi = Math.max(fixed + 0.45, fixed + t + 0.45);
        const p0 = L.axis === 'x' ? V(L.a + 0.15, L.y || 0, lo) : V(lo, L.y || 0, L.a + 0.15);
        const p1 = L.axis === 'x' ? V(L.b - 0.15, L.y || 0, hi) : V(hi, L.y || 0, L.b - 0.15);
        const a = p0.applyMatrix4(inst.matrix), b = p1.applyMatrix4(inst.matrix);
        rects.push({ min: V(Math.min(a.x, b.x), a.y, Math.min(a.z, b.z)), max: V(Math.max(a.x, b.x), a.y, Math.max(a.z, b.z)), y: a.y, door: true });
      }
    }
    this.nav.build(rects);
    // locked doors block the entity
    for (const d of this.doors.list) {
      if (!d.locked && !d.fake) continue;
      const p = d.group.position;
      this.nav.markDoor(d, { min: V(p.x - 0.5, 0, p.z - 0.5), max: V(p.x + 0.5, 0, p.z + 0.5) });
    }
  }

  _buildGameplay() {
    const zd = this.zoneData;
    // hiding spots + items
    const all = (k) => Object.values(zd).flatMap((z) => (z && z[k]) || []);
    this.hiding = new Hiding(this, all('hideSpots'));
    this.items = new Items(this);
    const sideCards = Object.keys(zd).filter((k) => k.startsWith('side')).flatMap((k) => zd[k].keycardSpots);
    const groups = [
      zd.office.keycardSpots.filter((s) => s.mgr).concat(zd.office.keycardSpots.slice(0, 6)),
      [...zd.waiting.keycardSpots, ...zd.locker.keycardSpots, ...zd.pool.keycardSpots],
      zd.garage.keycardSpots,
      zd.food.keycardSpots,
      [...sideCards, ...zd.lobby.keycardSpots],
    ];
    const zoneTag = (pos) => { const z = this.world.zoneAt(pos.clone().add(V(0, 0.5, 0))); return z ? z.zone.name : 'any'; };
    const noteSpots = all('noteSpots').map((s) => ({ ...s, zone: zoneTag(s.pos) }));
    this.items.distribute(this.rng.fork('items'), groups, noteSpots, all('batterySpots'));
    this.entity = new Entity(this);
    this.entity.onCaught = () => this.caught();
    this.fear = new Fear(this);
    this.director = new Director(this);
    this.ui = new UI(this);
    this.objective = new Objective(this);
    this.volume = new Volumetrics(this);
    // fixed set of extra real-time lights (never added/removed → no shader recompiles)
    this.carLight = new THREE.SpotLight(0xffffff, 0, 30, THREE.MathUtils.degToRad(26), 0.5, 2);
    this.carLight.color.setRGB(1.0, 0.9, 0.72, THREE.LinearSRGBColorSpace);
    this.carTarget = new THREE.Object3D(); this.carLight.target = this.carTarget;
    this.scene.add(this.carLight, this.carTarget);
    this._setupCar();
    this._setupLobbyExit();
    this._setupElevators();
    // physics impacts are noise
    this.physics.onImpact(({ pos, force, rec, door }) => {
      if (door) return;
      const loud = Math.min(1, force / (rec.mass * 60 + 1));
      if (loud > 0.15) { this.noise(pos, loud * 0.8); this.audio.play('latch', { pos, gain: loud * 0.6, rate: 0.6 + Math.random() * 0.4, wet: 0.4 }); }
    });
    this.doors.onNoise = (pos, l) => this.noise(pos, l);
    this.doors.onSound = (type, pos, i) => this.audio.door(type, pos, i);
    this.player.onStep = (info) => this._onStep(info);
    this.player.onLand = () => this.noise(this.player.pos, 0.4);
    this.entity.onStep = () => {};
    this.onEntityState = (s) => {
      if (s === S.CHASE) {
        this.fear.spike(0.4);
        this.audio.play('stinger', { gain: 0.35, wet: 0.4, important: true });
        if (!this.entity.hidden) this.audio.play('growl', { pos: this.entity._headPos(), gain: 1.1, rate: 0.9, wet: 0.5, ref: 3, rolloff: 0.8 });
      }
    };
  }

  _setupCar() {
    const car = this.zoneData.garage.car;
    if (!car) return;
    const g = car.group;
    const front = V(2.45, 0.64, 0).applyMatrix4(g.matrixWorld);
    const dir = V(1, -0.08, 0).transformDirection(g.matrixWorld).normalize();
    this.carLight.position.copy(front);
    this.carTarget.position.copy(front).addScaledVector(dir, 6);
    this.carDir = dir; this.carFront = front;
    // headlamp lenses glow
    const inst = this.world.zoneAt(front);
    for (const s of [1, -1]) {
      const lens = this.props.card(this.lensTex || (this.lensTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 32, 32); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })()), 0.3, 0.12, inst, { emissive: 9000, emissiveColor: [1, 0.92, 0.78], cacheTag: 'headlamp' });
      lens.position.set(2.39, 0.64, s * 0.58); lens.rotation.y = Math.PI / 2;
      g.add(lens);
    }
    this.carIdlePos = g.position.clone().add(V(0, 0.5, 0));
  }

  _setupLobbyExit() {
    const lob = this.zoneData.lobby;
    if (!lob.reader) return;
    this.exitUnlocked = false;
    // five status LEDs on the card reader
    this.readerLeds = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), createSurface({ colorLinear: [0.05, 0.0, 0.0], emissiveLinear: [1, 0.05, 0.02], emissiveIntensity: 40 }));
      m.position.set(-0.024 + i * 0.012, 0.045, 0.031);
      lob.reader.add(m); this.readerLeds.push(m);
    }
    this.interact.add(lob.reader, 'swipe cards', () => this._swipe(), { maxDist: 1.6 });
    this.entranceColliders = [];
    this.physics.world.forEachCollider((c) => { if (c.userTag === 'entrance') this.entranceColliders.push(c); });
  }

  _swipe() {
    const n = this.items.taken.cards.size;
    this.readerLeds.forEach((m, i) => { const on = i < n; m.material.emissive.setRGB(on ? 0.05 : 1, on ? 1 : 0.05, 0.02, THREE.LinearSRGBColorSpace); });
    const pos = this.zoneData.lobby.reader.getWorldPosition(V());
    if (n < 5) {
      this.audio.play('tick', { pos, gain: 0.6, rate: 0.5 }); this.audio.play('tick', { pos, gain: 0.6, rate: 0.5, delay: 0.18 });
      this.ui.toast(`${n} / 5`);
      return;
    }
    if (this.exitUnlocked) return;
    this.exitUnlocked = true;
    this.audio.play('ding', { pos, gain: 0.4, rate: 1.5 });
    this.audio.play('latch', { pos, gain: 0.8 });
    for (const c of this.entranceColliders) c.setEnabled(false);
    this.exitOpenT = 0;
    this.noise(pos, 0.9);
  }

  _setupElevators() {
    for (const el of this.zoneData.lobby.elevators) {
      const v = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.3), createSurface({ colorLinear: [0, 0, 0], roughness: 1 }));
      v.position.copy(el.pos).add(V(0.9, 1.15, 0)); v.rotation.y = -Math.PI / 2;
      v.visible = false; this.scene.add(v); el.void = v;
    }
  }

  fearSilhouette() {
    if (!this._sil) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 512;
      const x = c.getContext('2d');
      const grd = x.createRadialGradient(64, 90, 5, 64, 90, 40);
      x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, 128, 512);
      x.fillStyle = '#000';
      x.beginPath(); x.ellipse(64, 80, 22, 34, 0, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.moveTo(30, 130); x.quadraticCurveTo(64, 115, 98, 130); x.lineTo(90, 330); x.lineTo(38, 330); x.closePath(); x.fill();
      x.fillRect(20, 135, 12, 260); x.fillRect(96, 135, 12, 260); x.fillRect(44, 320, 14, 190); x.fillRect(70, 320, 14, 190);
      void grd;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, color: 0x000000, depthWrite: false });
      m.onBeforeCompile = (s) => { s.fragmentShader = 'layout(location = 1) out highp vec4 gInfo;\n' + s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gInfo = vec4(0.5, 0.5, 0.0, 1.0) * 0.0;'); };
      this._sil = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.6), m);
      this._sil.geometry.translate(0, 1.3, 0);
      this._sil.visible = false;
      this.scene.add(this._sil);
    }
    return this._sil;
  }

  spawnPoint() {
    const a = this.office.anchors.spawn[0];
    return { pos: a.pos.clone(), yaw: a.yaw };
  }

  inSafeZone(p) {
    for (const k of ['breakroom', 'breakroom2']) {
      const z = this.level.zones[k]; if (!z) continue;
      const lp = p.clone().applyMatrix4(z.inverse);
      if (lp.x > 0.2 && lp.x < 6.9 && lp.z > 0.1 && lp.z < 5.9 && lp.y > -0.5 && lp.y < 3) return k;
    }
    return null;
  }

  currentSurface() {
    const z = this.world.zoneAt(this.player.pos.clone().add(V(0, 0.5, 0)));
    let s = z && z.zone.floor ? SURFACE[z.zone.floor] || 'concrete' : 'concrete';
    if (z && z.zone.name === 'pool' && this.player.pos.y < -0.5) s = 'tile';
    // puddles: deep end of the drained pool
    const pd = this.zoneData && this.zoneData.pool && this.zoneData.pool.puddle;
    if (pd && Math.abs(this.player.pos.x - pd.pos.x) < pd.w / 2 && Math.abs(this.player.pos.z - pd.pos.z) < pd.d / 2 && Math.abs(this.player.pos.y - pd.pos.y) < 0.4) s = 'water';
    return s;
  }

  _onStep(info) {
    const surf = this.currentSurface();
    const inten = info.running ? 1 : info.crouched ? 0.15 : 0.45;
    this.audio.footstep(surf, info.pos, inten);
    if (info.running || info.crouched) this.audio.play('cloth', { gain: info.running ? 0.22 : 0.13, jitter: 0.1, wet: 0.05 });
    const loud = info.running ? 0.62 : info.crouched ? 0.05 : 0.22;
    this.noise(info.pos, loud * (surf === 'carpet' ? 0.7 : 1));
    this.director && this.director.playerStep(info);
  }

  /** Noise radiates from pos; the entity listens. */
  noise(pos, loud) {
    if (this.entity) this.entity.hear(pos, loud);
    if (this.hiding && this.player.hiding && pos.distanceTo(this.player.pos) < 2) this.hiding.lastNoiseAt = this.time;
  }

  saveCheckpoint(spawn) {
    this.checkpoint = {
      items: this.items ? this.items.snapshot() : null,
      battery: this.flashlight ? this.flashlight.battery : 1,
      phase: this.director ? this.director.phase : 0,
      spawn: spawn || (this.checkpoint && this.checkpoint.spawn),
    };
  }

  caught() {
    if (this.dead) return;
    this.dead = true;
    // hard cut to black, one distorted sound, then the time and the line
    this.post.params.blackout = 1;
    this.ui.fade(true, true);
    this.audio.play('distort', { gain: 1, wet: 0.2, important: true });
    this.audio.stopLoop('phone', 0.01);
    this.input.enabled = false;
    this._caughtT = setTimeout(() => {
      this.ui.card(this.ui.timeString(), 'YOU WERE NOT SUPPOSED TO BE HERE.', '', () => this.restartFromCheckpoint(), 6500);
    }, 1400);
  }

  restartFromCheckpoint() {
    const cp = this.checkpoint;
    clearTimeout(this.ui._ct); clearTimeout(this._caughtT);
    this.ui.hideCard();
    this.entity.reset();
    if (cp.items) this.items.restore(cp.items);
    this.flashlight.battery = Math.max(cp.battery, 0.35);
    this.flashlight.on = false;
    if (this.player.hiding) this.hiding.exit();
    this.player.teleport(cp.spawn.pos.clone());
    this.player.yaw = this.player.smoothYaw = cp.spawn.yaw; this.player.pitch = this.player.smoothPitch = 0;
    this.fear.value = 0.3; this.fear.spikeV = 0;
    for (const f of this.world.fixtures.list) { f.kill = 0; f.override = undefined; }
    this.director.setPhase(this.director.phase);
    if (this.director.phase >= 1) { this.entity.setState(S.STALKING); this.entity.vanish(); this.entity.timer = 25; }
    this.post.resetExposure = true;
    this.post.params.blackout = 0;
    this.ui.fade(false);
    this.dead = false;
    this.input.enabled = true;
    this.input.requestLock();
  }

  // ------------------------------------------------------------------ endings
  _updateExit(dt) {
    if (!this.exitUnlocked || this.ending) return;
    const lob = this.zoneData.lobby;
    this.exitOpenT = Math.min(1, (this.exitOpenT || 0) + dt * 0.5);
    lob.entranceDoors.forEach((d, i) => { d.rotation.y = d.userData.closedRot + (i === 0 ? 1 : -1) * this.exitOpenT * 1.3; });
    const lp = this.player.pos.clone().applyMatrix4(this.level.zones.lobby.inverse);
    if (lp.z > 18.6 && lp.x > 6 && lp.x < 18) this._ending(this.items.allNotes());
  }

  _ending(secret) {
    this.ending = secret ? 'secret' : 'loop';
    this.input.enabled = false;
    this.entity.reset();
    this.director.active = null;
    this.ui.fade(true);
    if (!secret) {
      setTimeout(() => {
        // the doors open onto the same office floor at 3:17 — your coat is on the chair now
        const sp = this.spawnPoint();
        const chairPos = sp.pos.clone().add(V(-0.9, 0, 0.6));
        const ch = place(this.ctx, 'officeChair', this.office, chairPos, sp.yaw + Math.PI * 0.85);
        place(this.ctx, 'coat', this.office, chairPos.clone().add(V(0, 0.42, 0)), ch.rotation.y).position.add(V(Math.sin(ch.rotation.y) * 0.3, 0, Math.cos(ch.rotation.y) * 0.3));
        const lanyard = this.items.lanyard; this.camera.remove(lanyard);
        lanyard.position.copy(chairPos).add(V(0, 0.52, 0)); lanyard.rotation.set(-Math.PI / 2, 0, 0.4); this.scene.add(lanyard);
        this.items.hidden = true;
        for (const f of this.world.fixtures.list) { f.dead = false; f.kill = 0; f.override = undefined; }
        this.player.teleport(sp.pos.clone());
        this.player.yaw = this.player.smoothYaw = sp.yaw + 2.2; this.player.pitch = this.player.smoothPitch = -0.2;
        this.ui.clock = 3 * 3600 + 17 * 60;
        this.post.resetExposure = true;
        this.ui.fade(false);
        this.input.enabled = true;
        setTimeout(() => {
          this.ui.fade(true);
          setTimeout(() => this.ui.card('03:17 AM', 'AFTER HOURS', 'you clocked in. tap to clock in again.', () => location.reload(), 999999), 1600);
          const again = () => { window.removeEventListener('pointerdown', again); location.reload(); };
          setTimeout(() => window.addEventListener('pointerdown', again), 4000);
        }, 16000);
      }, 2000);
    } else {
      setTimeout(async () => {
        // real daylight, birds, a long held shot... then the light flickers
        const plate = await this.assets.loadBackplate('daylight');
        const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), createSurface({ colorLinear: [0, 0, 0], emissiveLinear: [1, 1, 1], emissiveIntensity: 1, side: THREE.BackSide }));
        sky.material.emissiveMap = plate;
        sky.position.set(0, 1000, 0);
        this.scene.add(sky);
        this.daySky = sky;
        this.scene.fog.density = 0;
        this.player.frozen = true;
        this.player.camOverride = V(0, 1001.6, 0);
        this.player.yaw = this.player.smoothYaw = 0.6; this.player.pitch = this.player.smoothPitch = 0.02;
        this.flashlight.on = false;
        this.post.params.minExp = 0.00002;
        this.post.resetExposure = true;
        this.audio.setVolume(this.audio.volume);
        this.audio.loop('birds', 'birds', { gain: 0.6, wet: 0.05 });
        this.audio.zoneOverride = 'outside';
        this.ui.fade(false);
        let t = 0;
        const flick = () => {
          t += 0.05;
          if (t > 15) {
            const v = Math.sin(t * 40) > 0.3 ? 1 : 0.05;
            sky.material.emissiveIntensity = t > 17.2 ? 0 : v;
            if (Math.floor(t * 20) % 7 === 0) this.audio.zap(V(0, 1003, 0));
          }
          if (t > 17.4) {
            this.audio.stopLoop('birds', 0.01);
            this.post.params.blackout = 1;
            setTimeout(() => this.ui.card('03:17 AM', 'AFTER HOURS', 'or is it morning. tap to clock in again.', () => location.reload(), 999999), 1500);
            setTimeout(() => window.addEventListener('pointerdown', () => location.reload()), 4000);
            return;
          }
          setTimeout(flick, 50);
        };
        flick();
      }, 2200);
    }
  }

  // ------------------------------------------------------------------ boot UI
  _showTapToStart() {
    const btn = document.getElementById('tap-start');
    const label = document.getElementById('ci-label');
    document.getElementById('load-progress').classList.add('hidden');
    btn.classList.remove('hidden');
    document.getElementById('ci-sub').classList.remove('hidden');
    // embedded in another page (Google Sites etc.): offer the game in its own tab
    let framed = false; try { framed = window.self !== window.top; } catch { framed = true; }
    if (framed) { const a = document.getElementById('popout'); a.href = location.href; a.classList.remove('hidden'); }
    // every few seconds the label is, for a frame, not what it says
    let glitchT;
    const glitch = () => {
      glitchT = setTimeout(() => {
        const words = ['STAY', 'DON\'T', 'STAY', '03:17'];
        label.textContent = words[Math.floor(Math.random() * words.length)];
        label.classList.add('glitch');
        setTimeout(() => { label.textContent = 'CLOCK IN'; label.classList.remove('glitch'); glitch(); }, 70 + Math.random() * 90);
      }, 4500 + Math.random() * 7000);
    };
    glitch();
    let going = false;
    const start = async (e) => {
      if (going) return;
      if (e && e.type === 'keydown' && !['Enter', 'Space'].includes(e.code)) return;
      going = true;
      clearTimeout(glitchT);
      window.removeEventListener('keydown', start);
      // audio must be unlocked inside the gesture (iOS)
      await this.audio.unlock();
      if (this.intro) this.intro.decode();
      try { this.audio.setVolume(parseFloat(localStorage.getItem('ah.vol') || '0.9')); } catch { /* ignore */ }
      // the time clock stamps your card
      this.audio.play('slam', { gain: 0.35, rate: 1.9, wet: 0.3 });
      this.audio.play('latch', { gain: 0.6, rate: 0.7, wet: 0.2, delay: 0.05 });
      label.textContent = 'CLOCKED IN';
      btn.classList.add('punched');
      setTimeout(() => this.startGame(false), 650);
    };
    btn.addEventListener('click', start);
    window.addEventListener('keydown', start);
  }

  startGame(qa) {
    this.started = true;
    document.getElementById('start').classList.add('fade');
    setTimeout(() => document.getElementById('start').classList.add('hidden'), 2600);
    this.input.enabled = true;
    const intro = !qa && !this.params.has('nointro') && this.intro && this.intro.available;
    this.input.setTouchUI(!intro);
    if (!qa && !IS_TOUCH) this.input.requestLock();
    this.post.resetExposure = true;
    if (intro) this.intro.start((skipped) => this._afterIntro(skipped));
    else {
      // wake on the carpet: start low, rise slowly
      if (!qa) { this.player.eyeOffset = -1.25; this.wakeT = 0; this.player.pitch = this.player.smoothPitch = -0.5; }
      this._afterIntro(false);
    }
  }

  _afterIntro() {
    this.input.setTouchUI(true);
    this.objective.show();
    setTimeout(() => {
      if (this.dead || this.ending) return;
      this.ui.toast(IS_TOUCH ? 'left side: move  ·  right side: look  ·  ✋ use' : this.input.lockFallback ? 'WASD move  ·  hold RIGHT mouse + drag to look  ·  E use  ·  F flashlight' : 'WASD move  ·  E use  ·  F flashlight  ·  SPACE hold breath', 5200);
    }, 4200);
  }

  /** If you're pushing a direction but going nowhere because a chair / bin has
   *  ended up inside your body, move it off you (the controller can't escape
   *  an overlap with a dynamic object on its own). */
  _antiStuck(dt) {
    const p = this.player, s = this.input.state;
    if (!p.char) return;
    const want = Math.hypot(s.moveX, s.moveY) > 0.3 && !p.locked && !p.frozen && !this.paused;
    const lp = this._stuckP || (this._stuckP = p.pos.clone());
    const moved = Math.hypot(p.pos.x - lp.x, p.pos.z - lp.z);
    lp.copy(p.pos);
    this._stuckT = want && moved < dt * 0.15 ? (this._stuckT || 0) + dt : 0;
    if (this._stuckT < 0.35) return;
    this._stuckT = 0;
    const ph = this.physics, R = ph.R, t = p.char.body.translation();
    const hh = p.char.halfHeightNow !== undefined ? p.char.halfHeightNow : p.char.halfHeight;
    const probe = new R.Capsule(hh, p.char.radius + 0.06);
    const bodies = new Map();
    ph.world.intersectionsWithShape(t, { x: 0, y: 0, z: 0, w: 1 }, probe, (c) => {
      const b = c.parent(); const rec = ph.handleMap.get(c.handle);
      if (b && b.isDynamic() && rec && !rec.door && b.mass() < 60) bodies.set(b.handle, b);
      return true;
    }, R.QueryFilterFlags.EXCLUDE_SENSORS, (0xffff << 16) | 0x0004, p.char.col);
    for (const b of bodies.values()) {
      const bt = b.translation();
      let dx = bt.x - t.x, dz = bt.z - t.z; const l = Math.hypot(dx, dz);
      if (l < 1e-3) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); } else { dx /= l; dz /= l; }
      b.setTranslation({ x: t.x + dx * 0.8, y: bt.y + 0.02, z: t.z + dz * 0.8 }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.q.pixelRatioCap) * (this.q.renderScale || 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(Math.floor(w * pr), Math.floor(h * pr));
  }

  setQuality(name) {
    if (!PRESETS[name] || name === this.presetName) return;
    const texChange = PRESETS[name].texTier !== this.q.texTier;
    this.presetName = name;
    Object.assign(this.q, PRESETS[name]);
    try { localStorage.setItem('ah.quality', name); } catch { /* ignore */ }
    this.post.setQuality(this.q);
    this.flashlight.setQuality(this.q);
    for (const m of this.world.matCache.values()) {
      if (m.defines && m.map) { if (this.q.antiTile) m.defines.ANTI_TILE = ''; else delete m.defines.ANTI_TILE; m.needsUpdate = true; }
    }
    this._resize();
    if (texChange) this.ui.toast('texture detail applies after reload');
  }

  /** Only render modules near the player (rooms outside a radius are culled). */
  _cull(force) {
    this._cullT = (this._cullT || 0) - 1;
    if (this._cullT > 0 && !force) return;
    this._cullT = 10;
    const p = this.player.pos;
    const cur = this.world.zoneAt(p.clone().add(new THREE.Vector3(0, 1, 0)));
    const curZone = cur ? cur.zone.name : null;
    for (const inst of this.world.instances) {
      const b = inst.bounds;
      const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x), dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z), dy = Math.max(b.min.y - p.y, 0, p.y - b.max.y - 1);
      const d = Math.hypot(dx, dz, dy);
      const same = inst === cur || (curZone && inst.zone.name === curZone);
      // rooms behind walls are only drawn when close (seen through a doorway); the current zone always
      inst.group.visible = same ? d < 60 : d < 20;
      if (inst.propGroup) inst.propGroup.visible = same ? d < 40 : d < 12;
    }
  }

  _zoneUpdate(dt) {
    const p = this.player.pos;
    const inst = this.world.zoneAt(p.clone().add(V(0, 1, 0)));
    const z = inst ? inst.zone : null;
    this.zone = z;
    // fog density per zone
    const fd = z && z.fog !== undefined ? z.fog : 0.03;
    this.scene.fog.density += (fd - this.scene.fog.density) * Math.min(1, dt * 1.5);
    // checkpoint: entering a break room
    const safe = this.inSafeZone(p);
    if (safe && !this.inSafe) {
      const br = this.level.zones[safe];
      const sp = br.anchors.spawnSafe[0];
      this.saveCheckpoint({ pos: sp.pos.clone(), yaw: sp.yaw });
      if (this.started && this.time > 5) this.ui.toast('…', 1200);
    }
    this.inSafe = !!safe;
    if (safe && this.entity.state === S.CHASE) this.entity.setState(S.SEARCH);
  }

  _ambience(dt) {
    const a = this.audio; if (!a.ready) return;
    const p = this.player.pos;
    const zd = this.zoneData;
    // vending machines hum in the safe rooms
    for (const k of ['breakroom', 'breakroom2']) {
      const v = zd[k].vending; if (!v) continue;
      const pos = v.group.getWorldPosition(V()).add(V(0, 1, 0));
      const d = pos.distanceTo(p);
      if (d < 20 && !a.loops['vend' + k]) a.loop('vend' + k, 'vend', { pos, gain: 0.45, wet: 0.2, ref: 1, rolloff: 1.5 });
      if (a.loops['vend' + k]) a.setLoop('vend' + k, this.vendingOff || d > 20 ? 0 : 0.45, 0.05);
      v.glow.material.emissiveIntensity = this.vendingOff ? 0 : 55;
      fixtureTable.set(this.level.zones[k].idBase + 2, this.vendingOff ? 0 : 1);
    }
    // pool tap drip
    const tap = zd.pool.tap;
    if (tap && tap.pos.distanceTo(p) < 40) {
      this._dripT = (this._dripT || 0) - dt;
      if (this._dripT <= 0) { this._dripT = 1.6 + Math.random() * 0.5; a.play('drip', { pos: tap.pos, gain: 0.9, wet: 1.0, ref: 2, rolloff: 0.6 }); }
    }
    // idling car + headlights
    if (this.carIdlePos) {
      const d = this.carIdlePos.distanceTo(p);
      if (d < 60 && !a.loops.idle) a.loop('idle', 'idle', { pos: this.carIdlePos, gain: 0.6, wet: 0.5, ref: 2, rolloff: 1 });
      if (a.loops.idle) a.setLoop('idle', d < 60 ? 0.6 : 0);
      const on = d < 70;
      this.carLight.intensity = on ? 9000 : 0;
      this.volume.car.set(this.carFront, this.carDir, on ? 0.6 : 0);
    }
    // TV static in the waiting room
    const tv = zd.waiting.tv;
    if (tv) {
      const pos = tv.group.getWorldPosition(V());
      const d = pos.distanceTo(p);
      if (d < 25) {
        this._tvT = (this._tvT || 0) - dt;
        if (this._tvT <= 0) { this._tvT = 0.06; tv.static.update(); }
        tv.light.intensity = (2.2 + Math.random() * 1.6) * (d < 25 ? 1 : 0);
        if (!a.loops.tv) a.loop('tv', 'static', { pos, gain: 0.12, wet: 0.2, lowpass: 5000, ref: 1, rolloff: 1.4 });
      } else { tv.light.intensity = 0; if (a.loops.tv) a.stopLoop('tv'); }
    }
    // muffled music from nowhere in the food court; cuts off when you get close to the speaker
    const sp = zd.food.speaker;
    if (sp) {
      const d = sp.distanceTo(p);
      if (d < 45 && !a.loops.music) a.loop('music', 'music', { pos: sp, gain: 0.2, wet: 0.7, lowpass: 1400, ref: 4, rolloff: 0.8 });
      if (a.loops.music) a.setLoop('music', d < 7 ? 0 : d < 45 ? 0.22 : 0, d < 7 ? 0.02 : 1.0);
    }
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    if (this.qaManual) return;
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = Math.max(this.last, now);
    this.step(dt);
  }

  step(dt) {
    dt = Math.max(0, Math.min(0.1, dt || 0));
    this.time += dt;
    this.frame++;
    const inp = this.input;
    inp.update();
    const s = inp.state;
    const cut = this.intro && this.intro.active;
    if (s.pause && cut) this.intro.skip();
    else if (s.pause && this.started && !this.dead && !this.ending) { if (this.ui.notesOpen) this.ui.closeNotes(); else if (this.ui.paused) this.ui.resume(); else this.ui.pause(); }
    if (s.notes && this.started && !cut && !this.ui.paused && !this.dead) this.ui.toggleNotes();
    if (!this.paused) {
      if (s.flashlight && this.started && !cut && !this.dead) { this.flashlight.toggle(); this.audio.play('switch', { gain: 0.5, wet: 0, jitter: 0.04 }); this.noise(this.player.pos, 0.06); }
      if (this.wakeT !== undefined) {
        this.wakeT += dt;
        this.player.eyeOffset = -1.25 * Math.max(0, 1 - this.wakeT / 3.5) ** 2;
        if (this.wakeT > 3.5) { this.player.eyeOffset = 0; this.wakeT = undefined; }
      }
      if (cut) this.intro.update(dt);
      this.player.update(dt);
      this._antiStuck(dt);
      this.physics.step(dt);
      this.flashlight.update(dt, this.player.speed);
      this.doors.update(dt);
      this.level.update(dt);
      if (!cut) this.interact.update(dt);
      this.hiding.update(dt);
      this.items.update(dt);
      if (!this.dead && !this.ending) {
        this.entity.update(dt);
        if (!cut) this.director.update(dt);
      }
      this.fear.update(dt);
      this.world.update(dt);
      this._zoneUpdate(dt);
      this._updateExit(dt);
      this.volume.update(dt, this.time);
      this._cull(false);
    }
    this.ui.update(dt);
    this.objective.update(dt);
    if (this.audio.ready) {
      const z = this.zone;
      const nf = this.world.fixtures.nearest(this.player.pos, 6);
      const humNear = nf ? (nf.value !== undefined ? nf.value : 1) * Math.max(0.2, 1 - nf.pos.distanceTo(this.player.pos) / 8) : 0.15;
      this._ambience(dt);
      this.audio.update(dt, {
        camera: this.camera, zone: this.audio.zoneOverride ? { reverb: this.audio.zoneOverride } : z, humNear, hum: z && z.hum !== undefined ? z.hum : 1,
        entityDist: this.entity.hidden ? 99 : this.entity.distToPlayer, chase: this.entity.state === S.CHASE && !this.entity.hidden,
        fear: this.fear.value, exertion: this.player.exertion, breathHeld: this.player.breathHeld, paused: this.paused || this.dead || this.ending === 'secret',
      });
    }
    this.post.render(this.scene, this.camera, dt, this.time);
    inp.endFrame();
  }

  _qaApi() {
    const game = this;
    return {
      ready: false,
      THREE,
      setView(x, y, z, yaw, pitch) {
        game.player.teleport(new THREE.Vector3(x, y, z));
        game.player.yaw = game.player.smoothYaw = yaw;
        game.player.pitch = game.player.smoothPitch = pitch || 0;
      },
      setCam(x, y, z, yaw, pitch) {
        game.player.camOverride = new THREE.Vector3(x, y, z);
        game.player.teleport(new THREE.Vector3(x, y - 1.6, z));
        game.player.yaw = game.player.smoothYaw = yaw;
        game.player.pitch = game.player.smoothPitch = pitch || 0;
      },
      flashlight(on) { game.flashlight.on = on; },
      manual(on) { game.qaManual = on; },
      entity(x, y, z, state = 'STALKING') { game.entity.setState(state); game.entity.place(new THREE.Vector3(x, y, z), game.player.pos); game.entity.frozen = state === 'FROZEN'; },
      async frames(n, dt = 1 / 30) {
        game.qaManual = true;
        for (let i = 0; i < n; i++) { game.step(dt); await new Promise((r) => setTimeout(r, 0)); }
        return game.renderer.info.render;
      },
      info() {
        const r = game.renderer; r.info.autoReset = false; r.info.reset();
        r.setRenderTarget(game.post.rtScene); r.render(game.scene, game.camera); r.setRenderTarget(null);
        const out = { calls: r.info.render.calls, tris: r.info.render.triangles, geo: r.info.memory.geometries, tex: r.info.memory.textures, programs: r.info.programs.length };
        r.info.autoReset = true; return out;
      },
      game,
    };
  }
}
