// Unified input: keyboard + mouse (pointer lock) on desktop, virtual joystick,
// look-drag and buttons on touch. Game code reads `state` once per frame and
// calls `endFrame()` to clear edge-triggered presses.

import { IS_TOUCH } from './quality.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.sensitivity = 1;
    this.invertY = false;
    this.enabled = false;
    this.touchMode = IS_TOUCH;
    this.state = {
      moveX: 0, moveY: 0, lookX: 0, lookY: 0,
      run: false, crouchToggle: false, flashlight: false,
      interactDown: false, interactPressed: false, interactReleased: false,
      breath: false, notes: false, pause: false, anyKey: false,
    };
    this._touchRun = false;
    this._stick = { id: null, ox: 0, oy: 0, x: 0, y: 0, lastTap: 0 };
    this._look = { id: null, x: 0, y: 0 };
    this.pointerLocked = false;
    this.lockFallback = false;   // pointer lock blocked (e.g. embedded in another site): hold right mouse to look
    this.onLockFallback = null;
    this._bindDesktop();
    if (this.touchMode) this._bindTouch();
  }

  _bindDesktop() {
    const s = this.state;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (e.code === 'Space' && this.enabled) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      s.anyKey = true;
      if (!this.enabled) { if (e.code === 'Escape') s.pause = true; return; }
      switch (e.code) {
        case 'KeyF': s.flashlight = true; break;
        case 'KeyC': case 'ControlLeft': case 'ControlRight': s.crouchToggle = true; break;
        case 'KeyE': s.interactDown = true; s.interactPressed = true; break;
        case 'Tab': s.notes = true; break;
        case 'Escape': case 'KeyP': s.pause = true; break;
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyE' && s.interactDown) { s.interactDown = false; s.interactReleased = true; }
    });
    window.addEventListener('blur', () => { this.keys.clear(); if (s.interactDown) { s.interactDown = false; s.interactReleased = true; } });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.touchMode) return;
      if (e.button === 2) { this._dragLook = true; return; }
      if (!this.pointerLocked && this.enabled && !this.lockFallback) { this.requestLock(); return; }
      if (e.button === 0 && this.enabled) { s.interactDown = true; s.interactPressed = true; }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this._dragLook = false;
      if (e.button === 0 && s.interactDown && !this.keys.has('KeyE')) { s.interactDown = false; s.interactReleased = true; }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockerror', () => this._enableDragLook());
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (!this.pointerLocked && !(this.lockFallback && (this._dragLook || (e.buttons & 2)))) return;
      // clamp absurd spikes some browsers emit on lock
      const dx = Math.max(-300, Math.min(300, e.movementX));
      const dy = Math.max(-300, Math.min(300, e.movementY));
      s.lookX += dx * 0.0022 * this.sensitivity;
      s.lookY += dy * 0.0022 * this.sensitivity * (this.invertY ? -1 : 1);
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked && this.enabled && !this.touchMode) s.pause = true;
    });
  }

  requestLock() {
    // (noLock: headless QA — pointer lock there makes Chromium's memory balloon)
    if (this.touchMode || this.noLock || this.lockFallback) return;
    if (!this.canvas.requestPointerLock) { this._enableDragLook(); return; }
    // inside a page that forbids pointer lock (sandboxed embed) → drag-to-look instead
    try { if (document.featurePolicy && document.featurePolicy.allowsFeature && !document.featurePolicy.allowsFeature('pointer-lock')) { this._enableDragLook(); return; } } catch { /* ignore */ }
    const fail = () => this._enableDragLook();
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(fail); } catch { fail(); } });
    } catch { try { this.canvas.requestPointerLock(); } catch { fail(); } }
  }

  _enableDragLook() {
    if (this.lockFallback || this.touchMode) return;
    this.lockFallback = true;
    if (this.onLockFallback) this.onLockFallback();
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  _bindTouch() {
    const s = this.state;
    const stickZone = document.getElementById('stick-zone');
    const lookZone = document.getElementById('look-zone');
    const base = document.getElementById('stick-base');
    const knob = document.getElementById('stick-knob');
    const R = 52;
    const setKnob = () => {
      const st = this._stick;
      let dx = st.x - st.ox, dy = st.y - st.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      s.moveX = dx / R; s.moveY = -dy / R;
    };
    stickZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      const st = this._stick;
      if (st.id !== null) return;
      st.id = t.identifier; st.ox = t.clientX; st.oy = t.clientY; st.x = t.clientX; st.y = t.clientY;
      const now = performance.now();
      if (now - st.lastTap < 320) { this._touchRun = !this._touchRun; base.classList.toggle('run', this._touchRun); this.haptic(12); }
      st.lastTap = now;
      base.style.left = `${st.ox}px`; base.style.top = `${st.oy}px`;
      base.classList.add('active');
      setKnob();
    }, { passive: false });
    stickZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this._stick.id) { this._stick.x = t.clientX; this._stick.y = t.clientY; setKnob(); }
    }, { passive: false });
    const endStick = (e) => {
      for (const t of e.changedTouches) if (t.identifier === this._stick.id) {
        this._stick.id = null; s.moveX = 0; s.moveY = 0; knob.style.transform = '';
        base.classList.remove('active');
        base.style.left = ''; base.style.top = '';
        if (this._touchRun && performance.now() - this._stick.lastTap > 600) { /* keep run toggled until next double tap */ }
      }
    };
    stickZone.addEventListener('touchend', endStick);
    stickZone.addEventListener('touchcancel', endStick);

    lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      if (this._look.id !== null) return;
      this._look.id = t.identifier; this._look.x = t.clientX; this._look.y = t.clientY;
    }, { passive: false });
    lookZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this._look.id) {
        const dx = t.clientX - this._look.x, dy = t.clientY - this._look.y;
        this._look.x = t.clientX; this._look.y = t.clientY;
        s.lookX += dx * 0.0046 * this.sensitivity;
        s.lookY += dy * 0.0046 * this.sensitivity * (this.invertY ? -1 : 1);
      }
    }, { passive: false });
    const endLook = (e) => { for (const t of e.changedTouches) if (t.identifier === this._look.id) this._look.id = null; };
    lookZone.addEventListener('touchend', endLook);
    lookZone.addEventListener('touchcancel', endLook);

    const btn = (id, down, up) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); down && down(); this.haptic(8); }, { passive: false });
      const end = (e) => { e.preventDefault(); el.classList.remove('on'); up && up(); };
      el.addEventListener('touchend', end, { passive: false });
      el.addEventListener('touchcancel', end, { passive: false });
    };
    btn('tb-interact', () => { s.interactDown = true; s.interactPressed = true; }, () => { if (s.interactDown) { s.interactDown = false; s.interactReleased = true; } });
    btn('tb-breath', () => { this._touchBreath = true; }, () => { this._touchBreath = false; });
    btn('tb-crouch', () => { s.crouchToggle = true; });
    btn('tb-light', () => { s.flashlight = true; });
    btn('tb-notes', () => { s.notes = true; });
    btn('tb-pause', () => { s.pause = true; });
  }

  haptic(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch { /* unsupported (iOS Safari) */ }
  }

  update() {
    const s = this.state;
    if (!this.touchMode || this._stick.id === null) {
      if (!this.touchMode || this.keys.size) {
        let x = 0, y = 0;
        if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
        if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
        if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
        if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
        if (x || y) { const l = Math.hypot(x, y); s.moveX = x / l; s.moveY = y / l; }
        else if (this._stick.id === null) { s.moveX = 0; s.moveY = 0; }
      }
    }
    s.run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this._touchRun;
    s.breath = this.keys.has('Space') || !!this._touchBreath;
    if (!this.enabled) { s.moveX = 0; s.moveY = 0; s.lookX = 0; s.lookY = 0; }
  }

  endFrame() {
    const s = this.state;
    s.lookX = 0; s.lookY = 0;
    s.flashlight = false; s.crouchToggle = false; s.interactPressed = false; s.interactReleased = false;
    s.notes = false; s.pause = false; s.anyKey = false;
  }

  setTouchUI(visible) {
    const el = document.getElementById('touch');
    if (el) el.classList.toggle('hidden', !visible || !this.touchMode);
  }
}
