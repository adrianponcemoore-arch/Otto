// Level assembly: places every module on the world grid, connects them with
// physical doors, attaches fire vestibules (portals) and implements the building's
// wrong geometry:
//  - vestibule swap: inside a vestibule with its door shut you are moved (rotated
//    180°) into the identical vestibule elsewhere — stairwell hub + looping doors
//  - the corridor stretches when you walk toward the far end without looking back
//  - the stairwell loops: passing a mid landing shifts you one storey and the
//    floor numbers advance through 4, 4, 7, B2, 4, 1 ...

import * as THREE from 'three';
import { SEG, VEST } from './modules/corridor.js';
import { STAIR } from './modules/stairs_garage.js';

export const STAIR_SEQ = [
  { label: '4', dest: 'corridor' }, { label: '4', dest: null }, { label: '7', dest: 'food' },
  { label: 'B2', dest: 'garage' }, { label: '4', dest: 'corridor' }, { label: '1', dest: 'lobby' },
];
const mod = (n, m) => ((n % m) + m) % m;

const CORR_X0 = 24.12, CORR_Z = 4.1, NSEG = 9;

export class Level {
  constructor(game) {
    this.g = game;
    this.world = game.world;
    this.vestibules = [];   // { inst, zone, doorA, center }
    this.stairV = 0;        // virtual floor index of physical level 0
    this.stretchBudget = 2;
    this.zones = {};
    this.portalCooldown = 0;
    this.segments = [];
    this.onTeleport = [];
  }

  async build(rng) {
    const W = this.world;
    const Z = this.zones;
    const zone = (name, extra) => ({ name, ...extra });
    Z.office = await W.addModule('office', { position: [0, 0, 0], zone: zone('office', { env: 'office', floor: 'carpet', reverb: 'office', fog: 0.028, hum: 1 }) });
    Z.breakroom = await W.addModule('breakroom', { position: [-7.12, 0, 9.6], zone: zone('breakroom', { env: 'office', floor: 'linoleum', reverb: 'small', fog: 0.02, safe: true, hum: 0.7, vending: true }), name: 'breakroom' });
    // corridor
    for (let k = 0; k < NSEG; k++) {
      const v = k === 0 ? 'corridor_west' : k === NSEG - 1 ? 'corridor_east' : 'corridor_mid';
      const inst = await W.addModule(v, {
        position: [CORR_X0 + k * SEG.L, 0, CORR_Z], name: `seg${k}`, idSlot: 2,
        zone: zone('corridor', { env: 'office', floor: 'vct', reverb: 'corridor', fog: 0.045, hum: 1, seg: k }),
        idBases: (base) => [base, k > 0 ? base - 2 : W.fixtures.ALWAYS_ON, k < NSEG - 1 ? base + 2 : W.fixtures.ALWAYS_ON],
      });
      this.segments.push(inst);
    }
    Z.waiting = await W.addModule('waiting', { position: [CORR_X0 + NSEG * SEG.L + 0.12, 0, -1.9], zone: zone('waiting', { env: 'office', floor: 'vct', reverb: 'room', fog: 0.03, hum: 1 }) });
    Z.locker = await W.addModule('locker', { position: [Z.waiting.position.x, 0, 10.22], zone: zone('locker', { env: 'tiled', floor: 'tile', reverb: 'tile', fog: 0.03, hum: 0.8 }) });
    Z.pool = await W.addModule('pool', { position: [Z.waiting.position.x + 5.5 - 11.5, 0, 16.34], zone: zone('pool', { env: 'tiled', floor: 'tile', reverb: 'pool', fog: 0.035, hum: 0.5, envBoost: 1.4 }) });
    Z.stair = await W.addModule('stairwell', { position: [200, 0, 0], zone: zone('stairwell', { env: 'concrete', floor: 'concrete', reverb: 'stair', fog: 0.03, hum: 0.6 }) });
    Z.garage = await W.addModule('garage', { position: [400, 0, 0], zone: zone('garage', { env: 'garage', floor: 'concrete', reverb: 'garage', fog: 0.05, hum: 0.25 }) });
    Z.food = await W.addModule('foodcourt', { position: [300, 0, 0], zone: zone('food', { env: 'office', floor: 'tile', reverb: 'hall', fog: 0.04, hum: 0.3 }) });
    Z.breakroom2 = await W.addModule('breakroom', { position: [327.0, 0, 37.12], rotY: Math.PI / 2, zone: zone('breakroom2', { env: 'office', floor: 'linoleum', reverb: 'small', fog: 0.02, safe: true, hum: 0.7, vending: true }), name: 'breakroom2' });
    Z.lobby = await W.addModule('lobby', { position: [500, 0, 0], zone: zone('lobby', { env: 'concrete', floor: 'marble', reverb: 'hall', fog: 0.03, hum: 0.2 }) });

    // side offices behind some corridor doors; others locked; two pairs of looping closets
    this.corridorDoors = [];
    const sideOffices = [];
    const plan = [];
    for (let k = 0; k < NSEG; k++) for (const side of ['n', 's']) plan.push({ k, side });
    const stairDoor = { k: 4, side: 'n' };
    const pool = rng.shuffle(plan.filter((p) => !(p.k === stairDoor.k && p.side === stairDoor.side)));
    const roomSlots = pool.slice(0, 4);
    const loopSlots = pool.slice(4, 8);
    for (const p of roomSlots) {
      const seg = this.segments[p.k];
      const x0 = seg.position.x;
      const inst = p.side === 's'
        ? await W.addModule('side_office', { position: [x0 + SEG.DOOR_A - 1.3, 0, CORR_Z + SEG.W / 2 + 0.12], rotY: 0, name: `side${p.k}${p.side}`, zone: zone('sideoffice', { env: 'office', floor: 'carpet', reverb: 'small', fog: 0.02, hum: 0.8 }) })
        : await W.addModule('side_office', { position: [x0 + SEG.DOOR_A + 0.915 + 1.3, 0, CORR_Z - SEG.W / 2 - 0.12], rotY: Math.PI, name: `side${p.k}${p.side}`, zone: zone('sideoffice', { env: 'office', floor: 'carpet', reverb: 'small', fog: 0.02, hum: 0.8 }) });
      sideOffices.push({ inst, ...p });
    }
    this.sideOffices = sideOffices;

    // vestibules
    const vCorr = await this.attachVestibule(this.segments[stairDoor.k], this.doorAnchor(this.segments[stairDoor.k], stairDoor.side), 'corridor');
    const vFood = await this.attachVestibule(Z.food, this.doorAnchor(Z.food, 'west'), 'food');
    const vGar = await this.attachVestibule(Z.garage, this.doorAnchor(Z.garage, 'west'), 'garage');
    const vLob = await this.attachVestibule(Z.lobby, this.doorAnchor(Z.lobby, 'west'), 'lobby');
    const stairA = Z.stair.anchors.stairDoor.find((a) => a.level === 0);
    const vStair = await this.attachVestibule(Z.stair, { ...stairA, _local: { ...stairA._local, axis: 'x', z: 0, a: stairA._local.a, b: stairA._local.b, ws: 1, thick: 0.2 } }, 'stair');
    this.vByZone = { corridor: vCorr, food: vFood, garage: vGar, lobby: vLob, stair: vStair };
    // looping closets in the corridor (pairs)
    this.loopClosets = [];
    for (let i = 0; i < loopSlots.length; i += 2) {
      const a = loopSlots[i], b = loopSlots[i + 1];
      const va = await this.attachVestibule(this.segments[a.k], this.doorAnchor(this.segments[a.k], a.side), 'loop');
      const vb = await this.attachVestibule(this.segments[b.k], this.doorAnchor(this.segments[b.k], b.side), 'loop');
      va.pair = vb; vb.pair = va;
      this.loopClosets.push(va, vb);
    }
    // doors
    const D = this.g.doors;
    const leafFor = (inst, id, opts = {}) => {
      const a = (inst.anchors.door || []).find((x) => x._local.id === id);
      if (!a || a._local.noLeaf) return null;
      return D.create(inst, a, opts);
    };
    this.doors = {};
    this.doors.officeEast = leafFor(Z.office, 'office_east');
    this.doors.officeWest = leafFor(Z.office, 'office_west');
    this.doors.mgr = leafFor(Z.office, 'mgr');
    this.doors.waitingSouth = leafFor(Z.waiting, 'south');
    this.doors.lockerSouth = leafFor(Z.locker, 'south');
    this.doors.foodSouth = leafFor(Z.food, 'south');
    this.doors.corrEast = leafFor(this.segments[NSEG - 1], 'e');
    const vestSlots = new Set([`${stairDoor.k}${stairDoor.side}`, ...loopSlots.map((p) => `${p.k}${p.side}`)]);
    const roomSet = new Set(roomSlots.map((p) => `${p.k}${p.side}`));
    for (let k = 0; k < NSEG; k++) for (const side of ['n', 's']) {
      if (vestSlots.has(`${k}${side}`)) continue;
      const d = leafFor(this.segments[k], side, { locked: !roomSet.has(`${k}${side}`) });
      if (d) { d.seg = k; this.corridorDoors.push(d); }
    }
    for (const v of this.vestibules) {
      v.doorA = leafFor(v.inst, 'A', { fire: true });
      v.doorB = leafFor(v.inst, 'B', { fire: true, fake: true });
    }
    this.updateStairSigns();
  }

  doorAnchor(inst, id) { return (inst.anchors.door || []).find((a) => a._local.id === id); }

  /** Attach a fire vestibule outside a zone door. The vestibule's A wall overlaps the zone wall. */
  async attachVestibule(zoneInst, door, kind) {
    const L = door._local;
    const thickZone = L.thick || 0.12;
    void thickZone;
    // zone-local inner face point P and inward normal n
    const ws = L.ws || 1;
    const fixed = L.axis === 'x' ? L.z : L.x;
    const t = (L.a + L.b) / 2;
    const Pl = L.axis === 'x' ? new THREE.Vector3(t, L.y || 0, fixed) : new THREE.Vector3(fixed, L.y || 0, t);
    const nl = L.axis === 'x' ? new THREE.Vector3(0, 0, ws) : new THREE.Vector3(ws, 0, 0);
    const P = Pl.clone().applyMatrix4(zoneInst.matrix);
    const n = nl.clone().transformDirection(zoneInst.matrix);
    // rotation that maps vestibule local +z to -n
    const out = n.clone().negate();
    const rot = Math.atan2(out.x, out.z);
    const R = new THREE.Matrix4().makeRotationY(rot);
    const inner = P.clone().addScaledVector(n, -VEST_WALL);
    const off = new THREE.Vector3(VEST.W / 2, 0, 0).applyMatrix4(R);
    const origin = inner.clone().sub(off);
    const inst = await this.world.addModule('vestibule', { position: [origin.x, origin.y, origin.z], rotY: rot, name: `vest_${kind}_${this.vestibules.length}`, zone: { name: 'vestibule', env: 'concrete', floor: 'concrete', reverb: 'small', fog: 0.01, hum: 1.2, kind } });
    const v = { inst, kind, zone: zoneInst, center: new THREE.Vector3(VEST.W / 2, 0, VEST.D / 2).applyMatrix4(inst.matrix) };
    this.vestibules.push(v);
    return v;
  }

  insideVestibule(v, p) {
    const lp = p.clone().applyMatrix4(v.inst.inverse);
    return lp.x > 0.15 && lp.x < VEST.W - 0.15 && lp.z > 0.35 && lp.z < VEST.D - 0.35 && lp.y > -0.5 && lp.y < 2;
  }

  /** Teleport transform from vestibule a to b (180° about the vestibule centre). */
  swap(a, b) {
    const player = this.g.player;
    const p = player.pos.clone();
    const lp = p.applyMatrix4(a.inst.inverse);
    const lp2 = new THREE.Vector3(VEST.W - lp.x, lp.y, VEST.D - lp.z);
    const wp = lp2.applyMatrix4(b.inst.matrix);
    const dyaw = (b.inst.rotY - a.inst.rotY) + Math.PI;
    player.teleport(wp, dyaw);
    for (const fn of this.onTeleport) fn({ from: a, to: b, dyaw });
  }

  updateStairSigns() {
    const Z = this.zones;
    if (!Z.stair || !this.signs) return;
    for (const s of this.signs) {
      const idx = this.stairV - s.level;
      s.set(STAIR_SEQ[mod(idx, STAIR_SEQ.length)].label);
    }
  }

  update(dt) {
    const player = this.g.player;
    const p = player.pos;
    this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    // ---- vestibule swaps
    if (this.portalCooldown <= 0) {
      for (const v of this.vestibules) {
        if (!this.insideVestibule(v, p)) continue;
        if (!v.doorA || !this.g.doors.isClosed(v.doorA)) continue;
        let dest = null;
        if (v.kind === 'loop') dest = v.pair;
        else if (v.kind === 'stair') {
          const d = STAIR_SEQ[mod(this.stairV, STAIR_SEQ.length)].dest;
          dest = d ? this.vByZone[d] : null;
        } else {
          dest = this.vByZone.stair;
          // land on a storey whose number matches where we came from
          let best = this.stairV, bd = 1e9;
          for (let k = this.stairV - 6; k <= this.stairV + 6; k++) {
            if (STAIR_SEQ[mod(k, STAIR_SEQ.length)].dest === v.kind && Math.abs(k - this.stairV) < bd) { bd = Math.abs(k - this.stairV); best = k; }
          }
          this.stairV = best;
          this.updateStairSigns();
        }
        if (!dest || dest === v) continue;
        if (dest.doorA) this.g.doors.setAngle(dest.doorA, 0);
        this.swap(v, dest);
        this.portalCooldown = 1.0;
        this.lastSwap = { from: v, to: dest, t: this.g.time };
        break;
      }
    }
    // ---- stairwell loop
    const Z = this.zones;
    const inStair = Z.stair && p.x > 199 && p.x < 203.5 && p.z > -0.1 && p.z < 6.2;
    if (inStair) {
      const ly = p.y - Z.stair.position.y;
      if (ly > STAIR.FTF / 2 + 0.25) { player.teleport(p.clone().add(new THREE.Vector3(0, -STAIR.FTF, 0)), 0); this.stairV -= 1; this.updateStairSigns(); this._stairShift(-1); }
      else if (ly < -STAIR.FTF / 2 - 0.25) { player.teleport(p.clone().add(new THREE.Vector3(0, STAIR.FTF, 0)), 0); this.stairV += 1; this.updateStairSigns(); this._stairShift(1); }
    }
    // ---- corridor stretch: walking east, not looking back, crossing a segment seam
    const segW = SEG.L;
    if (p.z > CORR_Z - 1.1 && p.z < CORR_Z + 1.1 && p.x > CORR_X0 && p.x < CORR_X0 + NSEG * segW) {
      const k = Math.floor((p.x - CORR_X0) / segW);
      const fx = (p.x - CORR_X0) / segW - k;
      const fwd = player.forward;
      const lookingEast = fwd.x > 0.55;
      if (this._prevSeg !== undefined && k > this._prevSeg && k >= 3 && k <= NSEG - 3 && lookingEast && fx < 0.2 && this.stretchBudget > 0 && this._doorsClosedAround(k)) {
        player.teleport(p.clone().add(new THREE.Vector3(-segW, 0, 0)), 0);
        this.stretchBudget -= 1;
        this._prevSeg = k - 1;
        for (const fn of this.onTeleport) fn({ stretch: true });
        return;
      }
      this._prevSeg = k;
    } else this._prevSeg = undefined;
  }

  _stairShift(dir) { for (const fn of this.onTeleport) fn({ stair: dir }); }

  _doorsClosedAround(k) {
    for (const d of this.corridorDoors) if (Math.abs(d.seg - k) <= 3 && !this.g.doors.isClosed(d)) return false;
    for (const v of this.vestibules) if (v.zone && v.zone.zone && v.zone.zone.seg !== undefined && Math.abs(v.zone.zone.seg - k) <= 3 && v.doorA && !this.g.doors.isClosed(v.doorA)) return false;
    return true;
  }

  /** Called when progress changes: the corridor stretches more aggressively later. */
  setStretch(n) { this.stretchBudget = Math.max(this.stretchBudget, n); }
}

const VEST_WALL = 0.2;
export { CORR_X0, CORR_Z, NSEG };
