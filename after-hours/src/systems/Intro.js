// Opening: you come to on the office carpet. It is standing over you, and it
// tells you the rules. Its voice (public/assets/voice/intro.mp3, rendered by
// scripts/make-voice.py) is positioned at its head, with a growl bed under it
// that follows the speech envelope; the room lights struggle while it talks.
import * as THREE from 'three';
import { S } from '../entity/Entity.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const BASE = import.meta.env.VITE_ASSET_BASE || './assets/';
const VOICE_AT = 3.3;      // voice starts this long after the intro begins (after the inhale)

export class Intro {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.meta = null; this.raw = null; this.buf = null;
    this.subs = document.getElementById('subs');
    this.subLine = document.getElementById('subs-line');
    this.skipBtn = document.getElementById('skip');
    this._onKey = (e) => { if (this.active && ['Escape', 'Enter', 'Space', 'KeyQ'].includes(e.code)) { e.preventDefault(); this.skip(); } };
    this.skipBtn.addEventListener('click', (e) => { e.stopPropagation(); this.skip(); });
    this.skipBtn.addEventListener('touchstart', (e) => { e.stopPropagation(); }, { passive: true });
  }

  /** Fetch the voice during the loading screen (decoding needs the audio context). */
  async load() {
    try {
      const [m, ab] = await Promise.all([
        fetch(BASE + 'voice/intro.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        fetch(BASE + 'voice/intro.mp3').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
      ]);
      this.meta = m; this.raw = ab;
    } catch (e) { console.warn('[intro] voice unavailable', e); }
  }

  decode() {
    if (this._decoding) return this._decoding;
    const ctx = this.g.audio.ctx;
    if (!this.raw || !ctx) return Promise.resolve(null);
    this._decoding = new Promise((res) => {
      const ok = (b) => { this.buf = b; res(b); };
      const bad = (e) => { console.warn('[intro] decode failed', e); res(null); };
      try { const p = ctx.decodeAudioData(this.raw.slice(0), ok, bad); if (p && p.then) p.then(ok, bad); } catch (e) { bad(e); }
    });
    return this._decoding;
  }

  get available() { return !!this.meta && !!this.raw; }

  /** Somewhere in front of the spawn, on walkable floor, in plain view. */
  _spot() {
    const g = this.g, p = g.player;
    const eye = p.pos.clone().add(V(0, 0.45, 0));
    const fwdYaw = p.yaw;
    const tries = [];
    for (const r of [3.0, 2.6, 3.4, 2.2]) for (const a of [0.3, -0.3, 0.55, -0.55, 0, 0.8, -0.8, 1.1, -1.1]) tries.push([r, a]);
    for (const [r, a] of tries) {
      const yaw = fwdYaw + a;
      const c = p.pos.clone().add(V(-Math.sin(yaw) * r, 0, -Math.cos(yaw) * r));
      const cell = g.nav && g.nav.nearest(c, 0.3);
      if (!cell) continue;
      const pos = c.setY(cell.y);
      let clear = true;
      for (const h of [1.0, 1.9, 2.3]) {
        const tgt = pos.clone().add(V(0, h, 0));
        const dir = tgt.clone().sub(eye); const len = dir.length(); dir.normalize();
        if (g.physics.raycast(eye, dir, len - 0.3)) { clear = false; break; }
      }
      // room for its shoulders
      if (clear && g.physics.raycast(pos.clone().add(V(0, 1.5, 0)), V(1, 0, 0), 0.45)) clear = false;
      if (clear && g.physics.raycast(pos.clone().add(V(0, 1.5, 0)), V(-1, 0, 0), 0.45)) clear = false;
      if (clear) return pos;
    }
    return p.pos.clone().add(V(-Math.sin(fwdYaw) * 2.6, 0, -Math.cos(fwdYaw) * 2.6));
  }

  start(onDone) {
    const g = this.g, p = g.player, e = g.entity, a = g.audio;
    this.active = true; this.onDone = onDone; this.t = 0; this.ended = false; this.fired = new Set();
    this.woke = false; this.advance = null; this.dimAll = false; this.noAudio = false; this.voice = null;
    window.addEventListener('keydown', this._onKey);
    // lying on the carpet, looking up
    p.locked = true; p.eyeOffset = -1.22; g.wakeT = undefined;
    p.pitch = p.smoothPitch = 0.35;
    // it is already here
    e.reset();
    const pos = this._spot();
    e.place(pos, p.pos);
    e.setState(S.STALKING);
    e.frozen = true; e.talk = 0;
    this.home = pos.clone();
    this.head = () => e._headPos().add(V(0, -0.15, 0));
    p.forcedLook = { target: this.head(), strength: 1.2 };
    const toEnt = Math.atan2(-(pos.x - p.pos.x), -(pos.z - p.pos.z));
    p.yaw = p.smoothYaw = toEnt;
    p.lookLimits = { yawCenter: toEnt, yawRange: 0.6, pitchMin: -0.2, pitchMax: 0.9 };
    // your flashlight came to rest pointing at it
    g.flashlight.on = true;
    // lights near it, for the stutter while it speaks
    this.fixtures = g.world.fixtures.list.filter((f) => f.gid !== undefined && f.pos.distanceTo(pos) < 12);
    // black, then the room swims up
    g.ui.fade(true, true);
    setTimeout(() => { if (this.active && !this.ended) g.ui.fade(false); }, 900);
    this.subs.classList.remove('hidden');
    this.subLine.textContent = '';
    setTimeout(() => { if (this.active) this.skipBtn.classList.remove('hidden'); }, 1200);
    if (a.ready) a.play('inhale', { pos: this.head(), gain: 1.0, wet: 0.5, ref: 2.5, rolloff: 0.7, delay: 0.5, important: true });
    this.voiceStart = null;
    this.decode();
  }

  _startVoice() {
    const a = this.g.audio, c = a.ctx;
    if (!a.ready || !this.buf) { this.voiceStart = this.t; this.noAudio = true; return; }
    const src = c.createBufferSource(); src.buffer = this.buf;
    const g = c.createGain(); g.gain.value = 1.5;
    src.connect(g);
    const pan = a._panner(this.head(), 3, 0.55);
    g.connect(pan); pan.connect(a.dry);
    // a little of it lands inside your head, so phone speakers keep the words
    const inner = c.createGain(); inner.gain.value = 0.35; g.connect(inner); inner.connect(a.dry);
    const ws = c.createGain(); ws.gain.value = 0.5; pan.connect(ws); ws.connect(a.wet);
    // throat bed under the words, tracking the speech
    const bed = c.createBufferSource(); bed.buffer = a.buffers.growl[0]; bed.loop = true; bed.playbackRate.value = 0.8;
    const bg = c.createGain(); bg.gain.value = 0;
    const bp = a._panner(this.head(), 2.5, 0.6);
    bed.connect(bg); bg.connect(bp); bp.connect(a.dry);
    src.start(); bed.start();
    this.voice = { src, gain: g, bed, bedGain: bg, pan, bp };
    this.voiceStart = this.t;
    this.voiceCtxStart = c.currentTime;
    src.onended = () => { if (this.active && !this.ended) this._end(false); };
  }

  /** Voice time (s) or null — read off the audio clock while it plays, so the
   *  subtitles and staging stay locked to the words even if frames hitch. */
  get vt() {
    if (this.voiceStart === null) return null;
    if (this.voice && this.g.audio.ctx) return this.g.audio.ctx.currentTime - this.voiceCtxStart;
    return this.t - this.voiceStart;
  }

  _env(vt) {
    const m = this.meta; if (!m || vt === null || vt < 0) return 0;
    const i = Math.floor(vt * m.rate);
    return m.envelope[Math.max(0, Math.min(m.envelope.length - 1, i))] || 0;
  }

  _cueAt(vt) {
    const m = this.meta; if (!m || vt === null) return null;
    for (let i = 0; i < m.cues.length; i++) { const c = m.cues[i]; if (vt >= c.start - 0.05 && vt < c.end) return { i, c }; }
    return null;
  }

  _once(key, fn) { if (!this.fired.has(key)) { this.fired.add(key); fn(); } }

  update(dt) {
    if (!this.active) return;
    const g = this.g, p = g.player, e = g.entity, a = g.audio;
    this.t += dt;
    if (this.ended) { this._updateOutro(); return; }
    if (this.voiceStart === null && this.t >= VOICE_AT && (this.buf || this.t > VOICE_AT + 2.5 || !a.ready)) this._startVoice();
    const vt = this.vt;
    const env = this._env(vt);
    e.talk += (env - e.talk) * Math.min(1, dt * 18);
    e.distToPlayer = e.pos.distanceTo(p.pos);
    if (p.forcedLook) p.forcedLook.target.copy(this.head());
    if (this.voice) {
      const h = this.head();
      for (const pn of [this.voice.pan, this.voice.bp]) { if (pn.positionX) { pn.positionX.value = h.x; pn.positionY.value = h.y; pn.positionZ.value = h.z; } else pn.setPosition(h.x, h.y, h.z); }
      this.voice.bedGain.gain.setTargetAtTime(0.12 + env * 0.55, a.ctx.currentTime, 0.04);
    }
    // subtitles, phrase by phrase
    const cue = this._cueAt(vt);
    if (cue) {
      const shown = cue.c.phrases.filter((ph) => vt - cue.c.start >= ph.t - 0.05).map((ph) => ph.text).join(' ');
      if (this.subLine.textContent !== shown) this.subLine.textContent = shown;
      this.subs.classList.add('on');
    } else if (vt !== null) this.subs.classList.remove('on');
    // the lights falter while it talks
    for (const f of this.fixtures) {
      const stut = env > 0.55 && Math.random() < env * 0.25 ? 0.15 : 1;
      const dim = this.dimAll ? 0.12 : 1;
      f.scriptMul = Math.max(0, (1 - env * 0.45) * stut * dim);
    }
    if (env > 0.6 && Math.random() < dt * 2) g.flashlight.flickerOut(0.06);
    // staged beats
    if (cue && this.meta) {
      const ph = (k) => vt - cue.c.start >= (cue.c.phrases[k] ? cue.c.phrases[k].t : 999);
      if (cue.i === 3 && ph(1)) this._once('advance', () => { this.advance = { t: 0, from: e.pos.clone(), to: e.pos.clone().lerp(p.pos, 0.33) }; });
      if (cue.i === 4 && ph(3)) this._once('lightOff', () => { g.flashlight.flickerOut(0.9); setTimeout(() => { g.flashlight.on = false; a.ready && a.play('switch', { gain: 0.35, rate: 0.9 }); }, 700); });
      if (cue.i === 7) this._once('dim', () => { this.dimAll = true; a.ready && a.zap(this.home.clone().add(V(0, 2.6, 0))); });
    }
    if (this.advance) {
      const ad = this.advance; ad.t = Math.min(1, ad.t + dt / 1.6);
      const s = ad.t * ad.t * (3 - 2 * ad.t);
      e.pos.lerpVectors(ad.from, ad.to, s);
      e.heading = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
      if (ad.t >= 1) this.advance = null;
    }
    // no audio at all: run the subtitles on the clock and end after the last line
    if (this.noAudio && this.meta && vt > this.meta.duration) this._end(false);
    if (!this.meta && this.t > 6) this._end(false);
  }

  skip() {
    if (!this.active || this.ended || this.t < 0.8) return;
    this._end(true);
  }

  _end(skipped) {
    const g = this.g, a = g.audio;
    this.ended = true; this._endAt = this.t; this.skipped = skipped;
    this.skipBtn.classList.add('hidden');
    this.subs.classList.remove('on');
    if (this.voice) {
      const t = a.ctx.currentTime;
      this.voice.gain.gain.setTargetAtTime(0, t, skipped ? 0.06 : 0.02);
      this.voice.bedGain.gain.setTargetAtTime(0, t, 0.05);
      const v = this.voice; setTimeout(() => { try { v.src.stop(); v.bed.stop(); } catch { /* ignore */ } }, 600);
      this.voice = null;
    }
    // blackout
    g.ui.fade(true, true);
    if (a.ready) { a.play('boom', { gain: 0.9, wet: 0.4, important: true }); a.play('slam', { gain: 0.25, rate: 0.6, wet: 0.6, delay: 0.05, important: true }); }
    g.entity.talk = 0;
    g.entity.frozen = false;
    g.entity.reset();
    for (const f of this.fixtures) { f.scriptMul = undefined; }
    g.flashlight.on = false;
  }

  _updateOutro() {
    const g = this.g, p = g.player;
    // hold the black for a beat, then wake up properly
    if (!this.woke && this.t - this._endAt > 1.7) {
      this.woke = true;
      p.forcedLook = null; p.lookLimits = null;
      p.pitch = p.smoothPitch = -0.5;
      g.wakeT = 0;
      g.ui.fade(false);
      this.subs.classList.add('hidden');
      window.removeEventListener('keydown', this._onKey);
      this.active = false;
      p.locked = false;
      this.onDone && this.onDone(this.skipped);
    }
  }

}
