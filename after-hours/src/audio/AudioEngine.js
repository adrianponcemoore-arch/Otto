// AFTER HOURS audio. Everything is synthesised at startup (no files needed;
// optional CC0 recordings listed in the manifest are layered in when present).
//  - HRTF PannerNodes for every positional source
//  - per-zone convolution reverb (procedural impulse responses, crossfaded)
//  - fluorescent hum: 120 Hz magnetic-ballast hum + harmonics + HF buzz, wobbling,
//    following the nearest fixtures and dropping out when the entity is near
//  - surface footsteps (carpet / vct / tile / concrete / marble / puddle)
//  - breathing + heartbeat driven by fear and exertion
//  - entity: too-heavy steps, wet clicking, scraping; sub-bass drone + string
//    cluster swell for chases; distant events; phone, TV static, vending hum,
//    idling engine, dripping tap, muffled mall music

import * as THREE from 'three';

const SR_HINT = 44100;

function rnd(a = -1, b = 1) { return a + Math.random() * (b - a); }

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.buffers = {};
    this.loops = {};
    this.volume = 0.9;
    this.zoneReverb = 'office';
    this.humLevel = 1;
    this.humDuck = 1;
    this.fear = 0;
    this.exertion = 0;
    this.lastBreath = 0;
  }

  /** Must be called from a user gesture (iOS). */
  async unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const c = this.ctx;
    // iOS: play a silent buffer inside the gesture
    const sil = c.createBuffer(1, 1, c.sampleRate); const s = c.createBufferSource(); s.buffer = sil; s.connect(c.destination); s.start(0);
    if (c.state !== 'running') await c.resume();
    this.sr = c.sampleRate;
    this.master = c.createGain(); this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master.connect(comp); comp.connect(c.destination);
    this.dry = c.createGain(); this.dry.connect(this.master);
    // two convolvers for crossfading zone reverbs
    this.revA = c.createConvolver(); this.revB = c.createConvolver();
    this.revGainA = c.createGain(); this.revGainB = c.createGain();
    this.revA.connect(this.revGainA); this.revB.connect(this.revGainB);
    this.revGainA.connect(this.master); this.revGainB.connect(this.master);
    this.wet = c.createGain(); this.wet.gain.value = 1;
    this.wet.connect(this.revA); this.wet.connect(this.revB);
    this.revUseA = true;
    this.irs = {};
    for (const [k, p] of Object.entries(REVERBS)) this.irs[k] = this._impulse(p);
    this.revA.buffer = this.irs.office; this.revGainA.gain.value = REVERBS.office.mix; this.revGainB.gain.value = 0;
    this._synthAll();
    this._startBeds();
    this.ready = true;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  // ------------------------------------------------------------------ synthesis helpers
  _buf(seconds, fn, ch = 1) {
    const n = Math.max(1, Math.floor(seconds * this.sr));
    const b = this.ctx.createBuffer(ch, n, this.sr);
    for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); fn(d, this.sr, c); }
    return b;
  }

  _impulse({ rt60, size, bright, early }) {
    // exponential-decay stereo noise with frequency-dependent damping + early reflections
    const len = rt60 * 1.1;
    return this._buf(len, (d, sr, ch) => {
      let lp = 0;
      const k = Math.exp(-2 * Math.PI * (800 + bright * 7000) / sr);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const env = Math.exp(-6.9 * t / rt60);
        const n = Math.random() * 2 - 1;
        lp = lp * k + n * (1 - k);
        const damp = Math.min(1, t / (rt60 * 0.5));
        d[i] = (n * (1 - damp) + lp * damp) * env * (t < 0.004 ? t / 0.004 : 1);
      }
      for (let e = 0; e < early; e++) {
        const t = 0.006 + Math.random() * size * 0.012;
        const i = Math.floor(t * sr);
        if (i < d.length) d[i] += (Math.random() < 0.5 ? -1 : 1) * 0.6 * Math.exp(-t * 8) * (ch ? 0.9 : 1);
      }
    }, 2);
  }

  _synthAll() {
    const B = this.buffers;
    const mk = (name, n, fn) => { B[name] = []; for (let i = 0; i < n; i++) B[name].push(fn(i)); };
    // ---- footsteps: heel + toe transients through surface-specific filtering
    const step = (surface, i) => this._buf(0.32, (d, sr) => {
      const seed = Math.random();
      let lp = 0, lp2 = 0, bp1 = 0, bp2 = 0;
      const cfg = {
        carpet: { thump: 0.9, click: 0.0, grit: 0.15, lpf: 900, decay: 0.05 },
        vct: { thump: 0.6, click: 0.55, grit: 0.25, lpf: 4500, decay: 0.05 },
        tile: { thump: 0.5, click: 0.9, grit: 0.2, lpf: 7000, decay: 0.07 },
        marble: { thump: 0.45, click: 1.0, grit: 0.1, lpf: 8000, decay: 0.08 },
        concrete: { thump: 0.7, click: 0.45, grit: 0.7, lpf: 5000, decay: 0.06 },
        linoleum: { thump: 0.6, click: 0.5, grit: 0.2, lpf: 4000, decay: 0.05 },
        water: { thump: 0.5, click: 0.2, grit: 0.0, lpf: 3000, decay: 0.12, splash: 1 },
      }[surface];
      const heel = 0.0, toe = 0.07 + seed * 0.04;
      const kLP = Math.exp(-2 * Math.PI * cfg.lpf / sr), kThump = Math.exp(-2 * Math.PI * 180 / sr);
      for (let j = 0; j < d.length; j++) {
        const t = j / sr;
        const n = Math.random() * 2 - 1;
        let e = 0;
        for (const [t0, a] of [[heel, 1], [toe, 0.6]]) { if (t >= t0) e += a * Math.exp(-(t - t0) / cfg.decay); }
        lp = lp * kLP + n * (1 - kLP);
        lp2 = lp2 * kThump + n * (1 - kThump);
        const click = (n - lp) * cfg.click * Math.exp(-(t - heel) / 0.012) * (t >= heel ? 1 : 0);
        const grit = n * cfg.grit * e * 0.5 * (0.5 + 0.5 * Math.sin(t * 3000 * (1 + seed)));
        let s = lp2 * cfg.thump * e * 6 + lp * e * 0.6 + click * 0.8 + grit * 0.4;
        if (cfg.splash) { bp1 += (n - bp1) * 0.3; bp2 += (bp1 - bp2) * 0.3; s += bp2 * Math.exp(-t / 0.09) * Math.sin(t * (900 + 600 * Math.sin(t * 40))) * 2.2; }
        d[j] = s * 0.55;
      }
    });
    for (const s of ['carpet', 'vct', 'tile', 'marble', 'concrete', 'linoleum', 'water']) mk('step_' + s, 6, (i) => step(s, i));
    // ---- entity: heavy, slightly wrong steps (two-part impact, creak)
    mk('estep', 4, () => this._buf(0.7, (d, sr) => {
      let lp = 0; const k = Math.exp(-2 * Math.PI * 140 / sr);
      const delay = 0.05 + Math.random() * 0.04;
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const n = Math.random() * 2 - 1;
        lp = lp * k + n * (1 - k);
        const e = Math.exp(-t / 0.09) + 0.7 * (t > delay ? Math.exp(-(t - delay) / 0.12) : 0);
        const creak = t > 0.12 && t < 0.5 ? Math.sin(2 * Math.PI * (310 + 40 * Math.sin(t * 23)) * t) * 0.05 * Math.sin(Math.PI * (t - 0.12) / 0.38) * (n * 0.5 + 0.5) : 0;
        d[j] = lp * e * 9 + Math.sin(2 * Math.PI * 48 * t) * Math.exp(-t / 0.15) * 0.5 + creak;
      }
    }));
    // ---- wet clicking: rapid resonant clicks (tongue / joints)
    mk('click', 4, () => this._buf(0.9, (d, sr) => {
      const clicks = []; let t0 = 0;
      const n = 5 + Math.floor(Math.random() * 9);
      for (let i = 0; i < n; i++) { t0 += 0.025 + Math.random() * 0.07; clicks.push([t0, 1800 + Math.random() * 1600, 0.4 + Math.random() * 0.6]); }
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; let s = 0;
        for (const [c0, f, a] of clicks) if (t >= c0 && t < c0 + 0.02) { const tt = t - c0; s += Math.sin(2 * Math.PI * f * tt) * Math.exp(-tt / 0.0025) * a + (Math.random() - 0.5) * Math.exp(-tt / 0.001) * a * 0.6; }
        d[j] = s * 0.6;
      }
    }));
    mk('scrape', 2, () => this._buf(2.4, (d, sr) => {
      let b1 = 0, b2 = 0;
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const n = Math.random() * 2 - 1;
        const f = 0.06 + 0.04 * Math.sin(t * 7) + 0.03 * Math.sin(t * 31);
        b1 += (n - b1) * f; b2 += (b1 - b2) * f;
        const env = Math.sin(Math.PI * Math.min(1, t / 2.4)) * (0.6 + 0.4 * Math.sin(t * 13));
        d[j] = b2 * env * 3 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 23 * t));
      }
    }));
    // ---- doors
    B.creak = [this._buf(1.4, (d, sr) => {
      let ph = 0;
      for (let j = 0; j < d.length; j++) {
        const t = j / sr;
        const f = 220 + 160 * Math.sin(t * 2.2) + 60 * Math.sin(t * 9.7);
        ph += 2 * Math.PI * f / sr;
        const stick = (Math.sin(ph) > 0.2 ? 1 : -0.3) * (0.4 + 0.6 * Math.abs(Math.sin(t * 37)));
        const env = Math.sin(Math.PI * t / 1.4);
        d[j] = (stick * 0.06 + (Math.random() - 0.5) * 0.02) * env;
      }
    })];
    B.slam = [this._buf(1.2, (d, sr) => {
      let lp = 0; const k = Math.exp(-2 * Math.PI * 400 / sr);
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const n = Math.random() * 2 - 1; lp = lp * k + n * (1 - k);
        d[j] = (lp * 8 * Math.exp(-t / 0.08) + Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t / 0.2) * 0.8 + n * Math.exp(-t / 0.01) * 0.6 + Math.sin(2 * Math.PI * 1800 * t) * Math.exp(-t / 0.05) * 0.08);
      }
    })];
    B.latch = [this._buf(0.25, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; d[j] = (Math.random() - 0.5) * Math.exp(-t / 0.006) * 0.8 + Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t / 0.02) * 0.2 + (t > 0.06 ? (Math.random() - 0.5) * Math.exp(-(t - 0.06) / 0.004) * 0.5 : 0); } })];
    B.rattle = [this._buf(0.6, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; const c = Math.floor(t * 22); const tt = t - c / 22; d[j] = ((Math.random() - 0.5) * Math.exp(-tt / 0.004) * 0.9 + Math.sin(2 * Math.PI * 1300 * tt) * Math.exp(-tt / 0.01) * 0.2) * (t < 0.5 ? 1 : 0); } })];
    // ---- breathing (inhale / exhale) at three intensities
    const breath = (inhale, intensity) => this._buf(inhale ? 1.0 + 0.6 * (1 - intensity) : 1.2 + 0.6 * (1 - intensity), (d, sr) => {
      let b1 = 0, b2 = 0, b3 = 0;
      const dur = d.length / sr;
      const fc = inhale ? 0.12 : 0.08;
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const n = Math.random() * 2 - 1;
        b1 += (n - b1) * fc; b2 += (b1 - b2) * fc * 1.6; b3 += (n - b3) * 0.5;
        const p = t / dur;
        const env = inhale ? Math.sin(Math.PI * Math.min(1, p * 1.05)) ** 1.5 : Math.sin(Math.PI * p) ** 0.8 * (1 - p * 0.4);
        const voiced = intensity > 0.6 && !inhale ? Math.sin(2 * Math.PI * (115 + 8 * Math.sin(t * 9)) * t) * 0.03 * env : 0;
        d[j] = ((b2 * 1.6 + (b3 - b1) * 0.35 * intensity) * env * (0.25 + intensity * 0.75) + voiced) * 0.7;
      }
    });
    B.breathIn = [breath(true, 0.2), breath(true, 0.55), breath(true, 1)];
    B.breathOut = [breath(false, 0.2), breath(false, 0.55), breath(false, 1)];
    B.gasp = [this._buf(0.9, (d, sr) => { let b1 = 0; for (let j = 0; j < d.length; j++) { const t = j / sr; const n = Math.random() * 2 - 1; b1 += (n - b1) * 0.25; const env = t < 0.08 ? t / 0.08 : Math.exp(-(t - 0.08) / 0.25); d[j] = (b1 * 1.2 + Math.sin(2 * Math.PI * (180 + 120 * Math.exp(-t * 6)) * t) * 0.15) * env; } })];
    B.heart = [this._buf(0.6, (d, sr) => {
      for (let j = 0; j < d.length; j++) {
        const t = j / sr;
        const beat = (t0, a) => (t >= t0 ? Math.sin(2 * Math.PI * (55 - (t - t0) * 40) * (t - t0)) * Math.exp(-(t - t0) / 0.07) * a : 0);
        d[j] = (beat(0, 1) + beat(0.17, 0.65)) * 0.9;
      }
    })];
    // ---- environment
    B.drip = [0, 1, 2, 3].map(() => this._buf(0.25, (d, sr) => {
      const f0 = 900 + Math.random() * 900;
      for (let j = 0; j < d.length; j++) { const t = j / sr; const f = f0 * (1 + t * 9); d[j] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.035) * 0.6 + (Math.random() - 0.5) * Math.exp(-t / 0.002) * 0.3; }
    }));
    B.zap = [this._buf(0.5, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; d[j] = ((Math.random() - 0.5) * (Math.sin(2 * Math.PI * 120 * t) > 0 ? 1 : 0.2) * Math.exp(-t / 0.15) * 0.7 + Math.sin(2 * Math.PI * 120 * t) * Math.exp(-t / 0.3) * 0.3); } })];
    B.tick = [this._buf(0.05, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; d[j] = (Math.random() - 0.5) * Math.exp(-t / 0.003); } })];
    B.ding = [this._buf(2.5, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; const a = Math.sin(2 * Math.PI * 1047 * t) * Math.exp(-t / 0.7) + Math.sin(2 * Math.PI * 1047 * 2.76 * t) * Math.exp(-t / 0.2) * 0.3; const b = t > 0.45 ? Math.sin(2 * Math.PI * 830 * (t - 0.45)) * Math.exp(-(t - 0.45) / 0.8) + Math.sin(2 * Math.PI * 830 * 2.76 * (t - 0.45)) * Math.exp(-(t - 0.45) / 0.2) * 0.3 : 0; d[j] = (a + b) * 0.3; } })];
    B.cart = [this._buf(5, (d, sr) => { let lp = 0; const k = Math.exp(-2 * Math.PI * 120 / sr); for (let j = 0; j < d.length; j++) { const t = j / sr; const n = Math.random() * 2 - 1; lp = lp * k + n * (1 - k); const sq = Math.sin(2 * Math.PI * (1400 + 300 * Math.sin(t * 5)) * t) * (Math.sin(t * 11) > 0.7 ? 0.04 : 0); const env = Math.sin(Math.PI * t / 5); d[j] = (lp * 4 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 6 * t)) + sq) * env; } })];
    B.whisper = [0, 1, 2].map(() => this._buf(1.6, (d, sr) => {
      // formant-filtered noise syllables (unintelligible)
      const syl = [[0.1, 0.45, 600, 1800], [0.55, 0.9, 400, 2400], [1.0, 1.45, 700, 1200]];
      let s1 = 0, s2 = 0, s3 = 0, s4 = 0;
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const n = Math.random() * 2 - 1; let out = 0;
        for (const [a, b, f1, f2] of syl) if (t > a && t < b) {
          const p = (t - a) / (b - a); const env = Math.sin(Math.PI * p);
          const w1 = 2 * Math.PI * f1 / sr, w2 = 2 * Math.PI * f2 / sr;
          s1 += w1 * s2; s2 -= w1 * s1 + 0.05 * s2 - n * 0.05;
          s3 += w2 * s4; s4 -= w2 * s3 + 0.08 * s4 - n * 0.05;
          out = (s1 * 0.6 + s3 * 0.5 + n * 0.08) * env;
        }
        d[j] = out * 0.9;
      }
    }));
    B.stinger = [this._buf(3.5, (d, sr) => {
      // dissonant orchestral hit: detuned cluster + noise burst + sub drop
      const fs = [110, 116.5, 155.6, 164.8, 233.1, 246.9, 329.6];
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; let s = 0;
        for (const f of fs) s += Math.sin(2 * Math.PI * f * t + Math.sin(t * 5) * 2) * (1 / fs.length);
        const env = Math.exp(-t / 1.2) * Math.min(1, t / 0.01);
        d[j] = s * env * 0.9 + (Math.random() - 0.5) * Math.exp(-t / 0.12) * 0.8 + Math.sin(2 * Math.PI * (60 - t * 12) * t) * Math.exp(-t / 0.8) * 0.8;
      }
    })];
    B.distort = [this._buf(2.2, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; const f = 90 * Math.exp(-t * 0.8); const s = Math.sin(2 * Math.PI * f * t * (1 + 0.2 * Math.sin(t * 50))); d[j] = Math.tanh(s * 6 + (Math.random() - 0.5) * 3) * Math.exp(-t / 1.1) * 0.6; } })];
    // ---- loops
    B.static = this._buf(2, (d) => { for (let j = 0; j < d.length; j++) d[j] = (Math.random() - 0.5) * 0.5; });
    B.ring = this._buf(6, (d, sr) => { for (let j = 0; j < d.length; j++) { const t = j / sr; const on = (t % 6) < 2 ? 1 : 0; const trill = Math.sin(2 * Math.PI * 20 * t) > 0 ? 1 : 0; d[j] = on * (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 0.18 * (0.6 + 0.4 * trill); } });
    B.vend = this._buf(4, (d, sr) => { let lp = 0; for (let j = 0; j < d.length; j++) { const t = j / sr; const n = Math.random() * 2 - 1; lp += (n - lp) * 0.02; d[j] = Math.sin(2 * Math.PI * 60 * t) * 0.25 + Math.sin(2 * Math.PI * 120 * t) * 0.1 + lp * 0.4 + Math.sin(2 * Math.PI * 180 * t) * 0.04; } });
    B.idle = this._buf(4, (d, sr) => { let lp = 0; for (let j = 0; j < d.length; j++) { const t = j / sr; const n = Math.random() * 2 - 1; lp += (n - lp) * 0.05; const fire = Math.pow(Math.max(0, Math.sin(2 * Math.PI * 26 * t)), 6); d[j] = fire * (0.6 + lp * 0.4) * 0.6 + Math.sin(2 * Math.PI * 52 * t) * 0.15 + lp * 0.15; } });
    B.music = this._buf(16, (d, sr) => {
      // soft elevator-muzak chord loop: electric piano tones through a gentle low-pass
      const chords = [[261.6, 329.6, 392, 493.9], [220, 277.2, 329.6, 415.3], [174.6, 220, 261.6, 329.6], [196, 246.9, 293.7, 370]];
      const mel = [659.3, 587.3, 523.3, 493.9, 523.3, 587.3, 659.3, 783.9];
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; const bar = Math.floor(t / 4) % 4; const bt = t % 4;
        let s = 0;
        for (const f of chords[bar]) s += Math.sin(2 * Math.PI * f * t) * Math.exp(-bt / 2.2) * 0.12 * (1 + 0.3 * Math.sin(2 * Math.PI * 5 * t));
        const ni = Math.floor(t / 2) % mel.length; const nt = t % 2;
        s += Math.sin(2 * Math.PI * mel[ni] * t) * Math.exp(-nt / 0.6) * 0.1;
        d[j] = s;
      }
    });
    B.birds = this._buf(10, (d, sr) => {
      const calls = []; for (let i = 0; i < 26; i++) calls.push([Math.random() * 9.5, 2500 + Math.random() * 2500, 0.04 + Math.random() * 0.1, Math.random()]);
      for (let j = 0; j < d.length; j++) {
        const t = j / sr; let s = (Math.random() - 0.5) * 0.01;
        for (const [c0, f, len, a] of calls) if (t > c0 && t < c0 + len * 4) { const tt = (t - c0) % len; const k = Math.floor((t - c0) / len); s += Math.sin(2 * Math.PI * (f + 900 * Math.sin(tt / len * Math.PI)) * tt) * Math.sin(Math.PI * tt / len) * 0.12 * a * (k % 2 ? 0.6 : 1); }
        d[j] = s;
      }
    });
  }

  // ------------------------------------------------------------------ playback
  _panner(pos, ref = 1.5, rolloff = 1.2) {
    const c = this.ctx;
    const p = c.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 200;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, pos.y, pos.z);
    return p;
  }

  /** One-shot. opts: { pos, gain, rate, wet, ref, rolloff, delay } */
  play(name, opts = {}) {
    if (!this.ready) return null;
    const list = this.buffers[name];
    if (!list) return null;
    const buf = Array.isArray(list) ? list[Math.floor(Math.random() * list.length)] : list;
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = (opts.rate || 1) * (opts.jitter ? 1 + rnd(-opts.jitter, opts.jitter) : 1);
    const g = c.createGain(); g.gain.value = opts.gain !== undefined ? opts.gain : 1;
    src.connect(g);
    let out = g;
    if (opts.pos) { const p = this._panner(opts.pos, opts.ref, opts.rolloff); g.connect(p); out = p; }
    out.connect(this.dry);
    const ws = c.createGain(); ws.gain.value = opts.wet !== undefined ? opts.wet : 0.35; out.connect(ws); ws.connect(this.wet);
    if (opts.lowpass) { /* reserved */ }
    src.start(c.currentTime + (opts.delay || 0));
    return { src, gain: g };
  }

  loop(key, name, opts = {}) {
    if (!this.ready || this.loops[key]) return this.loops[key];
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.buffers[name]; src.loop = true;
    src.playbackRate.value = opts.rate || 1;
    const g = c.createGain(); g.gain.value = 0;
    let filt = null;
    src.connect(g);
    let out = g;
    if (opts.lowpass) { filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = opts.lowpass; g.connect(filt); out = filt; }
    let pan = null;
    if (opts.pos) { pan = this._panner(opts.pos, opts.ref || 1.2, opts.rolloff || 1.4); out.connect(pan); out = pan; }
    out.connect(this.dry);
    const ws = c.createGain(); ws.gain.value = opts.wet !== undefined ? opts.wet : 0.3; out.connect(ws); ws.connect(this.wet);
    src.start();
    const L = { src, gain: g, pan, filt, target: opts.gain !== undefined ? opts.gain : 1 };
    g.gain.setTargetAtTime(L.target, c.currentTime, 0.3);
    this.loops[key] = L;
    return L;
  }
  setLoop(key, gain, tc = 0.2) { const L = this.loops[key]; if (L) L.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, tc); }
  stopLoop(key, fade = 0.3) {
    const L = this.loops[key]; if (!L) return;
    L.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade);
    setTimeout(() => { try { L.src.stop(); } catch { /* ignore */ } }, fade * 5000);
    delete this.loops[key];
  }
  movePan(key, pos) { const L = this.loops[key]; if (L && L.pan) { if (L.pan.positionX) { L.pan.positionX.value = pos.x; L.pan.positionY.value = pos.y; L.pan.positionZ.value = pos.z; } else L.pan.setPosition(pos.x, pos.y, pos.z); } }

  // ------------------------------------------------------------------ live beds
  _startBeds() {
    const c = this.ctx;
    // fluorescent hum: harmonic stack around 120 Hz + HF buzz; slowly wobbling
    this.humGain = c.createGain(); this.humGain.gain.value = 0;
    const humLP = c.createBiquadFilter(); humLP.type = 'lowpass'; humLP.frequency.value = 3500;
    this.humGain.connect(humLP); humLP.connect(this.dry);
    const hw = c.createGain(); hw.gain.value = 0.25; humLP.connect(hw); hw.connect(this.wet);
    const real = new Float32Array(16), imag = new Float32Array(16);
    const amps = [0, 1, 0.55, 0.42, 0.18, 0.22, 0.08, 0.1, 0.05, 0.06, 0.03, 0.04, 0.02, 0.02, 0.01, 0.01];
    for (let i = 1; i < 16; i++) imag[i] = amps[i];
    const wave = c.createPeriodicWave(real, imag);
    this.humOsc = c.createOscillator(); this.humOsc.setPeriodicWave(wave); this.humOsc.frequency.value = 120;
    const og = c.createGain(); og.gain.value = 0.05; this.humOsc.connect(og); og.connect(this.humGain);
    const wob = c.createOscillator(); wob.frequency.value = 0.13; const wg = c.createGain(); wg.gain.value = 0.35; wob.connect(wg); wg.connect(this.humOsc.frequency);
    // HF ballast buzz (bandpassed noise gated at 120 Hz)
    const nb = this._buf(2, (d) => { for (let j = 0; j < d.length; j++) d[j] = Math.random() * 2 - 1; });
    const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 6200; bp.Q.value = 2.5;
    this.buzzGain = c.createGain(); this.buzzGain.gain.value = 0.004;
    ns.connect(bp); bp.connect(this.buzzGain); this.buzzGain.connect(this.humGain);
    this.humOsc.start(); wob.start(); ns.start();
    // room tone (very low noise floor)
    const rt = c.createBufferSource(); rt.buffer = this._buf(4, (d) => { let lp = 0; for (let j = 0; j < d.length; j++) { lp += (Math.random() * 2 - 1 - lp) * 0.01; d[j] = lp; } }); rt.loop = true;
    this.roomGain = c.createGain(); this.roomGain.gain.value = 0.18; rt.connect(this.roomGain); this.roomGain.connect(this.dry); rt.start();
    // chase drone: sub-bass + detuned saw string cluster through a slow low-pass swell
    this.droneGain = c.createGain(); this.droneGain.gain.value = 0;
    const dlp = c.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 400; this.droneLP = dlp;
    this.droneGain.connect(this.master);
    dlp.connect(this.droneGain);
    for (const f of [36.7, 37.1, 55]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = c.createGain(); g.gain.value = 0.35; o.connect(g); g.connect(this.droneGain); o.start(); }
    this.stringsGain = c.createGain(); this.stringsGain.gain.value = 0;
    const slp = c.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 900;
    this.stringsGain.connect(slp); slp.connect(this.master); const sw = c.createGain(); sw.gain.value = 0.6; slp.connect(sw); sw.connect(this.wet);
    for (const f of [146.8, 155.6, 207.7, 220, 311.1, 329.6]) {
      for (const det of [-6, 5]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det + rnd(-3, 3); const g = c.createGain(); g.gain.value = 0.025; o.connect(g); g.connect(this.stringsGain); o.start(); }
    }
    for (const [k, v] of Object.entries({})) void k, v;
  }

  // ------------------------------------------------------------------ per-frame
  update(dt, { camera, zone, humNear, entityDist, chase, fear, exertion, breathHeld, hum = 1, paused = false }) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    // listener
    const L = c.listener;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (L.positionX) {
      L.positionX.setTargetAtTime(camera.position.x, t, 0.015); L.positionY.setTargetAtTime(camera.position.y, t, 0.015); L.positionZ.setTargetAtTime(camera.position.z, t, 0.015);
      L.forwardX.setTargetAtTime(f.x, t, 0.015); L.forwardY.setTargetAtTime(f.y, t, 0.015); L.forwardZ.setTargetAtTime(f.z, t, 0.015);
      L.upX.setTargetAtTime(u.x, t, 0.015); L.upY.setTargetAtTime(u.y, t, 0.015); L.upZ.setTargetAtTime(u.z, t, 0.015);
    } else { L.setPosition(camera.position.x, camera.position.y, camera.position.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    // reverb by zone
    const rv = (zone && zone.reverb) || 'office';
    if (rv !== this.zoneReverb && this.irs[rv]) {
      this.zoneReverb = rv;
      const useA = !this.revUseA;
      const conv = useA ? this.revA : this.revB;
      conv.buffer = this.irs[rv];
      (useA ? this.revGainA : this.revGainB).gain.setTargetAtTime(REVERBS[rv].mix, t, 0.4);
      (useA ? this.revGainB : this.revGainA).gain.setTargetAtTime(0, t, 0.4);
      this.revUseA = useA;
    }
    // hum: strength by zone & nearest fixtures; cuts out when the entity is near (silence = danger)
    const duck = entityDist < 9 ? Math.max(0, (entityDist - 3) / 6) : 1;
    this.humDuck += (duck - this.humDuck) * Math.min(1, dt * (duck < this.humDuck ? 6 : 0.5));
    const humTarget = paused ? 0 : 0.5 * hum * humNear * this.humDuck;
    this.humGain.gain.setTargetAtTime(humTarget, t, 0.05);
    this.buzzGain.gain.setTargetAtTime(0.004 + 0.012 * (1 - humNear), t, 0.1);
    // chase drone / strings
    const d = paused ? 0 : chase ? 0.9 : Math.max(0, 0.45 - entityDist / 30) * (entityDist < 14 ? 1 : 0);
    this.droneGain.gain.setTargetAtTime(d * 0.5, t, chase ? 0.25 : 1.5);
    this.droneLP.frequency.setTargetAtTime(120 + d * 500, t, 0.5);
    this.stringsGain.gain.setTargetAtTime(paused ? 0 : (chase ? 0.75 : Math.max(0, fear - 0.6) * 0.8), t, chase ? 0.4 : 2.5);
    this.roomGain.gain.setTargetAtTime(paused ? 0 : 0.14 + 0.08 * (1 - this.humDuck), t, 0.5);
    // heartbeat
    this.fear = fear; this.exertion = exertion;
    const bpm = 62 + fear * 90 + exertion * 40;
    this.heartT = (this.heartT || 0) - dt;
    if (!paused && this.heartT <= 0 && (fear > 0.25 || exertion > 0.5)) {
      this.heartT = 60 / bpm;
      this.play('heart', { gain: Math.min(1, (fear - 0.2) * 1.2 + exertion * 0.4) * 0.9, wet: 0 });
    }
    // breathing
    this.breathT = (this.breathT || 0) - dt;
    const rate = 0.22 + fear * 0.5 + exertion * 0.55;
    if (!paused && !breathHeld && this.breathT <= 0) {
      const inten = Math.min(2, Math.floor((fear + exertion) * 1.8));
      const vol = 0.05 + fear * 0.35 + exertion * 0.4;
      this.breathPhase = !this.breathPhase;
      this.play(this.breathPhase ? 'breathIn' : 'breathOut', { gain: vol, wet: 0.05, rate: 0.95 + fear * 0.1 });
      this.lastBreath = performance.now();
      this.breathT = (1 / rate) * 0.5 * (this.breathPhase ? 0.9 : 1.1);
    }
  }

  // convenience hooks used by gameplay
  footstep(surface, pos, intensity) { this.play('step_' + surface, { pos: pos.clone().setY(pos.y + 0.05), gain: 0.22 + intensity * 0.55, jitter: 0.08, wet: 0.3, ref: 2, rolloff: 1 }); }
  entityStep(pos, intensity = 0.7) { this.play('estep', { pos, gain: 0.7 + intensity * 0.9, jitter: 0.05, wet: 0.45, ref: 3, rolloff: 0.9 }); }
  entityClick(pos, intensity = 0.5) { this.play('click', { pos, gain: 0.3 + intensity * 0.8, wet: 0.4, ref: 1.5, rolloff: 1.2 }); }
  zap(pos) { this.play('zap', { pos, gain: 0.5, wet: 0.3 }); }
  door(type, pos, intensity) {
    const map = { locked: 'rattle', doorFast: 'slam', doorSlam: 'slam', doorCreak: 'creak', doorLatch: 'latch' };
    const name = map[type]; if (!name) return;
    this.play(name, { pos, gain: (type === 'doorFast' ? 0.5 : 0.9) * intensity + 0.15, jitter: 0.06, wet: 0.45, ref: 2.5 });
  }
}

// Reverb presets (RT60 seconds, room size, brightness, early reflections, wet mix)
export const REVERBS = {
  office: { rt60: 0.45, size: 0.6, bright: 0.25, early: 6, mix: 0.25 },
  small: { rt60: 0.35, size: 0.3, bright: 0.4, early: 8, mix: 0.3 },
  corridor: { rt60: 1.1, size: 0.8, bright: 0.5, early: 10, mix: 0.45 },
  room: { rt60: 0.7, size: 0.6, bright: 0.45, early: 8, mix: 0.35 },
  tile: { rt60: 1.6, size: 0.6, bright: 0.85, early: 14, mix: 0.6 },
  pool: { rt60: 4.2, size: 1.0, bright: 0.85, early: 16, mix: 0.9 },
  stair: { rt60: 3.0, size: 0.8, bright: 0.7, early: 14, mix: 0.75 },
  garage: { rt60: 2.6, size: 1.0, bright: 0.35, early: 10, mix: 0.7 },
  hall: { rt60: 2.2, size: 1.0, bright: 0.55, early: 10, mix: 0.6 },
  outside: { rt60: 0.25, size: 0.2, bright: 0.6, early: 1, mix: 0.08 },
};

export const SR = SR_HINT;
