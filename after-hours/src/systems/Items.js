// Pickups: five keycards (diegetic lanyard you see when looking down), scarce
// flashlight batteries, and notes (paper overlay, Tab to re-read).
import * as THREE from 'three';
import { NOTES } from '../data/notes.js';
import * as CT from '../world/canvasTex.js';
import { place } from '../world/populate.js';
import { createSurface, setProbeVolume } from '../core/Materials.js';

const CARD_NAMES = ['FACILITIES', 'SECURITY', 'MAINTENANCE', 'MANAGEMENT', 'NIGHT STAFF'];

export class Items {
  constructor(game) {
    this.g = game;
    this.keycards = [];   // { n, mesh, item, taken, spot }
    this.batteries = [];
    this.notes = [];
    this.taken = { cards: new Set(), notes: new Set(), batteries: new Set() };
    this._buildLanyard();
  }

  /** groups: { office:[spots], aquatic:[..], garage:[..], food:[..], other:[..] }, plus note / battery spot lists */
  distribute(rng, cardGroups, noteSpots, batterySpots) {
    const g = this.g;
    const inst = (pos) => g.world.zoneAt(pos.clone().add(new THREE.Vector3(0, 0.5, 0)));
    // keycards: one per group
    cardGroups.forEach((list, n) => {
      const spot = rng.pick(list);
      const zi = inst(spot.pos);
      const grp = place(g.ctx, 'keycard', zi, spot.pos.clone(), rng.float(0, 6), { castShadow: false });
      const face = g.props.card(CT.cardTex(n), 0.052, 0.084, zi, { cacheTag: 'kc' + n });
      face.rotation.x = -Math.PI / 2; face.position.y = 0.0016; grp.add(face);
      const rec = { n, mesh: grp, spot, taken: false };
      rec.item = g.interact.add(grp, 'keycard', () => this.takeCard(rec), { maxDist: 1.9 });
      this.keycards.push(rec);
    });
    // notes
    const spots = rng.shuffle(noteSpots.slice());
    NOTES.forEach((note, i) => {
      const preferred = spots.findIndex((s) => note.zone === 'any' || s.zone === note.zone);
      const spot = spots.splice(preferred >= 0 ? preferred : 0, 1)[0];
      if (!spot) return;
      const zi = inst(spot.pos);
      const tex = note.style === 'sticky' ? CT.stickyTex(note.text.split('\n')[0].slice(0, 30), i) : CT.documentTex(i % 8);
      const m = g.props.card(tex, note.style === 'sticky' ? 0.076 : 0.215, note.style === 'sticky' ? 0.076 : 0.279, zi, { cacheTag: 'note' + i });
      m.position.copy(spot.pos).add(new THREE.Vector3(0, 0.004, 0));
      m.rotation.set(-Math.PI / 2, 0, rng.float(0, 6));
      g.scene.add(m);
      const rec = { note, mesh: m, taken: false, spot };
      rec.item = g.interact.add(m, 'read', () => this.takeNote(rec), { maxDist: 1.9 });
      this.notes.push(rec);
    });
    // batteries
    rng.shuffle(batterySpots.slice()).slice(0, 7).forEach((spot) => {
      const zi = inst(spot.pos);
      const grp = place(g.ctx, 'battery', zi, spot.pos.clone(), rng.float(0, 6), { castShadow: false });
      grp.rotation.z = Math.PI / 2; grp.position.y += 0.007;
      const rec = { mesh: grp, taken: false, spot };
      rec.item = g.interact.add(grp, 'batteries', () => this.takeBattery(rec), { maxDist: 1.9 });
      this.batteries.push(rec);
    });
  }

  takeCard(rec) {
    if (rec.taken) return;
    rec.taken = true; rec.mesh.visible = false; rec.item.enabled = false;
    this.taken.cards.add(rec.n);
    this.g.audio && this.g.audio.play('latch', { gain: 0.4, wet: 0.05, rate: 1.6 });
    this.g.ui.toast(`${CARD_NAMES[rec.n]}  ·  ${this.taken.cards.size} / 5`);
    this._updateLanyard();
    this.g.director && this.g.director.onKeycard(this.taken.cards.size);
  }

  takeBattery(rec) {
    if (rec.taken) return;
    rec.taken = true; rec.mesh.visible = false; rec.item.enabled = false;
    this.taken.batteries.add(this.batteries.indexOf(rec));
    this.g.flashlight.battery = Math.min(1, this.g.flashlight.battery + 0.42);
    this.g.audio && this.g.audio.play('latch', { gain: 0.3, rate: 2.2, wet: 0 });
    this.g.ui.toast('batteries');
  }

  takeNote(rec) {
    if (!rec.taken) {
      rec.taken = true; rec.mesh.visible = false; rec.item.enabled = false;
      this.taken.notes.add(rec.note.id);
      this.g.audio && this.g.audio.play('creak', { gain: 0.06, rate: 3, wet: 0 });
      this.g.director && this.g.director.onNote(this.taken.notes.size, NOTES.length);
    }
    this.g.ui.openNote(rec.note, this.readNotes());
  }

  readNotes() { return NOTES.filter((n) => this.taken.notes.has(n.id)); }
  allNotes() { return this.taken.notes.size >= NOTES.length; }

  snapshot() { return { cards: new Set(this.taken.cards), notes: new Set(this.taken.notes), batteries: new Set(this.taken.batteries) }; }
  restore(snap) {
    for (const r of this.keycards) { const t = snap.cards.has(r.n); r.taken = t; r.mesh.visible = !t; r.item.enabled = !t; }
    for (const r of this.notes) { const t = snap.notes.has(r.note.id); r.taken = t; r.mesh.visible = !t; r.item.enabled = !t; }
    this.batteries.forEach((r, i) => { const t = snap.batteries.has(i); r.taken = t; r.mesh.visible = !t; r.item.enabled = !t; });
    this.taken = { cards: new Set(snap.cards), notes: new Set(snap.notes), batteries: new Set(snap.batteries) };
    this._updateLanyard();
  }

  // ------------------------------------------------------------------ lanyard (diegetic HUD)
  _buildLanyard() {
    const g = this.g;
    this.lanyard = new THREE.Group();
    this.lanyardMat = createSurface({ colorLinear: [0.05, 0.08, 0.2], roughness: 0.9 });
    const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.09, 0.12, 0.06), new THREE.Vector3(-0.05, 0.0, 0.0), new THREE.Vector3(0, -0.06, -0.02), new THREE.Vector3(0.05, 0.0, 0.0), new THREE.Vector3(0.09, 0.12, 0.06),
    ]), 24, 0.006, 6, false), this.lanyardMat);
    this.lanyard.add(cord);
    this.cardMeshes = [];
    for (let n = 0; n < 5; n++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.054, 0.086), createSurface({ tex: { albedo: CT.cardTex(n) }, roughness: 0.45, antiTile: false }));
      m.position.set(-0.01 + n * 0.012, -0.11 - n * 0.004, -0.03 + n * 0.002);
      m.rotation.set(-0.35, 0.1 - n * 0.05, 0.05 * n);
      m.visible = false;
      this.lanyard.add(m);
      this.cardMeshes.push(m);
    }
    this.lanyard.position.set(0.0, -0.5, -0.2);
    this.lanyard.rotation.x = -0.9;
    this.lanyard.traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; });
    g.camera.add(this.lanyard);
  }
  _updateLanyard() { this.cardMeshes.forEach((m, n) => { m.visible = this.taken.cards.has(n); }); }

  update(dt) {
    // keep lanyard lit by the current zone's probes, sway with motion
    const p = this.g.player;
    const inst = this.g.world.zoneAt(p.pos.clone().add(new THREE.Vector3(0, 1, 0)));
    if (inst && inst !== this._probeInst && inst.bake) {
      this._probeInst = inst;
      for (const m of [this.lanyardMat, ...this.cardMeshes.map((c) => c.material)]) { setProbeVolume(m, inst.bake, inst.inverse, inst.idBases); m.userData.ah.uIdSlot.value = inst.idSlot || 256; }
    }
    this.lanyard.rotation.z = Math.sin(p.stepPhase || 0) * 0.04 * Math.min(1, p.speed);
    this.lanyard.visible = !p.hiding && !this.hidden;
    void dt;
  }
}

export { CARD_NAMES };
