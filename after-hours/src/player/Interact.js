// Crosshair interaction: doors (tap / hold / drag), pickups (keycards, batteries,
// notes), phones, hiding spots, the exit reader. Shows a minimal diegetic prompt.

import * as THREE from 'three';

const TAP_S = 0.23;

export class Interact {
  constructor(game) {
    this.g = game;
    this.ray = new THREE.Raycaster();
    this.ray.far = 2.2;
    this.items = [];      // { object, label, onUse(item), enabled }
    this.reticle = document.getElementById('reticle');
    this.prompt = document.getElementById('prompt');
    this.hover = null;
    this.held = null;     // { kind:'door', door, t0, dragged }
  }

  add(object, label, onUse, opts = {}) {
    const it = { object, label, onUse, enabled: true, maxDist: opts.maxDist || 2.0, hold: opts.hold || false };
    object.traverse((o) => { o.userData.interact = it; });
    this.items.push(it);
    return it;
  }
  remove(it) { it.enabled = false; const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1); }

  update(dt) {
    const g = this.g, s = g.input.state, cam = g.camera;
    if (g.player.hiding) { this._show(null, g.player.hiding ? 'leave' : ''); if (s.interactPressed) g.hiding.exit(); return; }
    this.ray.setFromCamera(new THREE.Vector2(0, 0), cam);
    // nearest of: door leaves, interactables
    let best = null;
    const doorHit = g.doors.pick(this.ray, 2.0);
    if (doorHit) best = { kind: 'door', door: doorHit.door, dist: doorHit.dist, point: doorHit.point };
    const objs = this.items.filter((i) => i.enabled).map((i) => i.object);
    const hits = objs.length ? this.ray.intersectObjects(objs, true) : [];
    for (const h of hits) {
      const it = h.object.userData.interact;
      if (it && it.enabled && h.distance <= it.maxDist && (!best || h.distance < best.dist)) { best = { kind: 'item', item: it, dist: h.distance, point: h.point }; break; }
    }
    // occlusion by static geometry (physics ray)
    if (best) {
      const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
      const hit = g.physics.raycast(cam.position, dir, best.dist - 0.05, g.player.char.col);
      if (hit && hit.toi < best.dist - 0.08 && !(best.kind === 'door')) best = null;
    }
    this.hover = best;

    // ---- held door control
    if (this.held && this.held.kind === 'door') {
      const h = this.held;
      const elapsed = this.g.time - h.t0;
      // drag with look input (Amnesia style); otherwise slow push while held past the tap window
      const dragAmt = s.lookX + s.lookY;
      if (Math.abs(s.lookX) > 0.002 || Math.abs(s.lookY) > 0.002) h.dragged = true;
      if (h.dragged) {
        // pushing the view forward/away opens, pulling closes; sideways also works
        const side = h.sideSign;
        g.doors.drive(h.door, (-s.lookY * 18 + s.lookX * 12 * side) * h.door.swing);
        g.player.lookLocked = true;
      } else if (elapsed > TAP_S && !h.slowStarted) {
        h.slowStarted = true;
        g.doors.push(h.door, cam.position, 'slow');
      } else if (h.slowStarted) {
        g.doors.drive(h.door, h.slowDir || 0);
      }
      void dragAmt;
      if (s.interactReleased || !s.interactDown) {
        if (elapsed <= TAP_S && !h.dragged) g.doors.push(h.door, cam.position, 'fast');
        g.player.lookLocked = false;
        this.held = null;
      }
      this._show(null, '');
      return;
    }

    if (best && best.kind === 'door') {
      const d = best.door;
      this._show(true, d.locked || d.fake ? '' : '');
      if (s.interactPressed) {
        const toPlayer = cam.position.clone().sub(d.group.position);
        const n = new THREE.Vector3(0, 0, 1).applyQuaternion(d.group.quaternion);
        this.held = { kind: 'door', door: d, t0: g.time, dragged: false, sideSign: Math.sign(toPlayer.dot(n)) || 1 };
        const ang = g.doors.angle(d);
        this.held.slowDir = (Math.abs(ang) < 0.9 ? 1 : -1) * d.swing * 0.9;
        if (d.locked || d.fake) { g.doors.push(d, cam.position, 'slow'); this.held = null; }
      }
    } else if (best && best.kind === 'item') {
      this._show(true, best.item.label);
      if (s.interactPressed) best.item.onUse(best.item);
    } else this._show(null, '');
  }

  _show(active, label) {
    this.reticle.classList.toggle('active', !!active);
    if (this.prompt.textContent !== (label || '')) this.prompt.textContent = label || '';
  }
}
