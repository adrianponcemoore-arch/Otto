// Offline sound design for AFTER HOURS. Small physical-ish models rendered into
// AudioBuffers at startup: impacts exciting modal resonators (floors, doors,
// latches), stick-slip friction (hinges), glottal pulse trains through formant
// filters (the entity's growl), bubble chirps (puddles), crackle (paper, grit).

/** RBJ biquad, per-sample. */
export class Biquad {
  constructor(type, f, q, sr, gainDb = 0) { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q, sr, gainDb); }
  set(type, f, q, sr, gainDb = 0) {
    const w = 2 * Math.PI * Math.max(10, Math.min(f, sr * 0.45)) / sr;
    const cs = Math.cos(w), sn = Math.sin(w), a = sn / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + a; a1 = -2 * cs; a2 = 1 - a; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + a; a1 = -2 * cs; a2 = 1 - a; }
    else if (type === 'bp') { b0 = a; b1 = 0; b2 = -a; a0 = 1 + a; a1 = -2 * cs; a2 = 1 - a; }
    else { const A = Math.pow(10, gainDb / 40); b0 = 1 + a * A; b1 = -2 * cs; b2 = 1 - a * A; a0 = 1 + a / A; a1 = -2 * cs; a2 = 1 - a / A; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

const R = (a, b) => a + Math.random() * (b - a);
const N = () => Math.random() * 2 - 1;

/** Bank of high-Q band-passes = struck object. modes: [[freq, Q, amp]] */
function modal(modes, sr) {
  const fs = modes.map(([f, q, a]) => ({ bq: new Biquad('bp', f, q, sr), g: a * Math.sqrt(q) }));
  return (x) => { let s = 0; for (const m of fs) s += m.bq.run(x) * m.g; return s; };
}

function pinkGen() {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = N();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const o = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    return o * 0.11;
  };
}

/** Scale buffer data to a target loudness (RMS) with a soft knee under `peak`,
 *  or to a target peak when no RMS is given; short fade-out avoids clicks. */
export function finish(d, peak = 0.8, fadeMs = 8, sr = 44100, rms = 0) {
  let m = 0, ss = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > m) m = v; ss += v * v; }
  const cur = Math.sqrt(ss / Math.max(1, d.length));
  const k = rms && cur > 1e-9 ? rms / cur : m > 1e-9 ? peak / m : 0;
  const knee = peak * 0.7, room = peak * 0.3;
  for (let i = 0; i < d.length; i++) {
    let v = d[i] * k;
    const a = Math.abs(v);
    if (rms && a > knee) v = Math.sign(v) * (knee + room * Math.tanh((a - knee) / room));
    d[i] = v;
  }
  const nf = Math.min(d.length, Math.floor(fadeMs * sr / 1000));
  for (let i = 0; i < nf; i++) d[d.length - 1 - i] *= i / nf;
  return d;
}

/** Crossfade the tail into the head so the buffer loops seamlessly. */
function makeLoopable(d, sr, xf = 0.4) {
  const n = Math.floor(xf * sr);
  const out = d.subarray(0, d.length - n);
  for (let i = 0; i < n; i++) {
    const a = i / n;
    out[i] = out[i] * Math.sqrt(a) + d[d.length - n + i] * Math.sqrt(1 - a);
  }
  return out;
}

// ------------------------------------------------------------------ footsteps
const SURF = {
  carpet: { thump: 1.0, thumpF: 90, lp: 900, click: 0.0, clickF: 1500, modes: [[240, 2, 0.5], [520, 2.5, 0.25]], scuff: 0.12, squeak: 0, grit: 0, rustle: 0.22 },
  vct: { thump: 0.7, thumpF: 110, lp: 6000, click: 0.75, clickF: 2400, modes: [[380, 4, 0.45], [1150, 6, 0.3], [2600, 7, 0.22]], scuff: 0.35, squeak: 0.22, grit: 0.12, rustle: 0 },
  tile: { thump: 0.55, thumpF: 130, lp: 9500, click: 1.0, clickF: 3600, modes: [[900, 10, 0.35], [2150, 15, 0.32], [3500, 18, 0.28], [5200, 20, 0.18]], scuff: 0.25, squeak: 0.1, grit: 0.12, rustle: 0 },
  marble: { thump: 0.5, thumpF: 140, lp: 12000, click: 1.15, clickF: 4200, modes: [[1250, 16, 0.35], [2900, 24, 0.32], [4600, 28, 0.28], [6900, 30, 0.14]], scuff: 0.2, squeak: 0.06, grit: 0.05, rustle: 0 },
  concrete: { thump: 0.85, thumpF: 100, lp: 6500, click: 0.6, clickF: 1900, modes: [[300, 3, 0.35], [1400, 4, 0.28]], scuff: 0.55, squeak: 0, grit: 0.9, rustle: 0 },
  linoleum: { thump: 0.7, thumpF: 115, lp: 5000, click: 0.5, clickF: 2100, modes: [[420, 4, 0.45], [1300, 5, 0.28]], scuff: 0.3, squeak: 0.4, grit: 0.05, rustle: 0 },
  water: { thump: 0.5, thumpF: 100, lp: 5000, click: 0.15, clickF: 1500, modes: [[600, 2, 0.2]], scuff: 0, squeak: 0, grit: 0, rustle: 0, water: true },
};

export function footstep(surface) {
  const c = SURF[surface];
  return (d, sr) => {
    const toeT = R(0.045, 0.09), toeA = R(0.5, 0.8), heelA = R(0.85, 1);
    const body = new Biquad('lp', 180, 0.9, sr), lpOut = new Biquad('lp', c.lp, 0.7, sr);
    const clickBp = new Biquad('bp', c.clickF * R(0.9, 1.1), 1.1, sr);
    const res = modal(c.modes.map(([f, q, a]) => [f * R(0.94, 1.06), q, a]), sr);
    const scuffBp = new Biquad('bp', R(2400, 3600), 0.9, sr), gritBp = new Biquad('bp', R(3000, 5000), 1.5, sr);
    const rustleHp = new Biquad('hp', 2800, 0.7, sr);
    const scuffT = toeT + R(-0.01, 0.02), scuffD = R(0.05, 0.11), scuffA = c.scuff * R(0.3, 1);
    const squeak = Math.random() < c.squeak ? { t: toeT + R(0, 0.02), d: R(0.035, 0.07), f0: R(1500, 2000), f1: R(2200, 2900) } : null;
    let sqPh = 0;
    const bubbles = c.water ? Array.from({ length: 4 + Math.floor(Math.random() * 5) }, () => ({ t: R(0.01, 0.17), f: R(450, 1500), s: R(2, 9), tau: R(0.006, 0.026), a: R(0.2, 0.55) })) : [];
    const splashBp = new Biquad('bp', 1300, 0.7, sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, n = N();
      let ex = 0;
      if (t < 0.006) ex += n * Math.exp(-t / 0.0014) * heelA;
      if (t >= toeT && t < toeT + 0.006) ex += n * Math.exp(-(t - toeT) / 0.0011) * toeA;
      const envT = Math.exp(-t / 0.03) * heelA + (t >= toeT ? Math.exp(-(t - toeT) / 0.025) * toeA * 0.6 : 0);
      let s = body.run(ex * 6) * c.thump * 1.4;
      s += Math.sin(2 * Math.PI * c.thumpF * (1 - Math.min(0.35, t * 4)) * t) * Math.exp(-t / 0.04) * 0.12 * c.thump;
      s += clickBp.run(ex) * c.click * 1.6;
      s += res(ex) * 0.55;
      if (t > scuffT && t < scuffT + scuffD) s += scuffBp.run(n) * Math.sin(Math.PI * (t - scuffT) / scuffD) ** 2 * scuffA * 0.35;
      if (c.grit && Math.random() < 0.006 * envT * 30 * c.grit) s += gritBp.run(N() * 3) * 0.25;
      else if (c.grit) gritBp.run(0);
      if (c.rustle) s += rustleHp.run(n) * c.rustle * 0.08 * (t < 0.1 ? Math.sin(Math.PI * t / 0.1) : 0);
      if (squeak && t > squeak.t && t < squeak.t + squeak.d) {
        const p = (t - squeak.t) / squeak.d;
        sqPh += 2 * Math.PI * (squeak.f0 + (squeak.f1 - squeak.f0) * p + 80 * Math.sin(t * 900)) / sr;
        s += Math.sin(sqPh) * Math.sin(Math.PI * p) * 0.07;
      }
      if (c.water) {
        s += splashBp.run(n) * Math.exp(-t / 0.05) * 0.6;
        for (const b of bubbles) if (t > b.t) {
          const u = t - b.t; if (u > b.tau * 6) continue;
          s += Math.sin(2 * Math.PI * b.f * (u + b.s * u * u / 2)) * Math.exp(-u / b.tau) * b.a * 0.4;
        }
      }
      d[i] = lpOut.run(s);
    }
    finish(d, 0.95, 20, sr, c.water ? 0.09 : 0.065);
  };
}

/** Clothing rustle layered under running / crouch steps. */
export function cloth() {
  return (d, sr) => {
    const bp = new Biquad('bp', R(1800, 3200), 0.6, sr), hp = new Biquad('hp', 900, 0.7, sr);
    const dur = d.length / sr;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, p = t / dur;
      const env = Math.sin(Math.PI * p) ** 1.5 * (0.6 + 0.4 * Math.sin(t * R(40, 70)));
      d[i] = (bp.run(N()) * 0.8 + hp.run(N()) * 0.2) * env * (Math.random() < 0.02 ? 2 : 1);
    }
    finish(d, 0.5, 10, sr, 0.035);
  };
}

// ------------------------------------------------------------------ entity
export function entityStep() {
  return (d, sr) => {
    const t2 = R(0.06, 0.11);
    const lp = new Biquad('lp', 110, 1.1, sr), lp2 = new Biquad('lp', 160, 1, sr);
    const slap = new Biquad('bp', R(550, 850), 1.4, sr), sticky = new Biquad('bp', 1900, 2, sr);
    const crack = Math.random() < 0.55 ? Array.from({ length: 2 + Math.floor(Math.random() * 2) }, (_, k) => R(0.15, 0.3) + k * R(0.012, 0.03)) : [];
    const crackRes = modal([[2500, 9, 0.6], [4100, 12, 0.4]], sr);
    const creakF = R(170, 260);
    let ph = 0, cph = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, n = N();
      let s = lp.run(n * (t < 0.01 ? 8 : 0)) * 3 * Math.exp(-t / 0.18);
      ph += 2 * Math.PI * (44 - 12 * Math.min(1, t / 0.2)) / sr;
      s += Math.sin(ph) * Math.exp(-t / 0.2) * 0.55;
      if (t > t2) {
        const u = t - t2;
        s += lp2.run(u < 0.008 ? n * 5 : 0) * 2 * Math.exp(-u / 0.12);
        s += slap.run(n) * Math.exp(-u / 0.022) * 0.9;
      } else lp2.run(0);
      if (t > 0.24 && t < 0.3) s += sticky.run(Math.random() < 0.15 ? N() : 0) * 0.5;
      let cx = 0; for (const c0 of crack) if (t >= c0 && t < c0 + 0.002) cx += N() * 2;
      s += crackRes(cx) * 0.5;
      if (t > 0.2 && t < 0.65) {
        cph += creakF * (1 + 0.1 * Math.sin(t * 17)) / sr;
        if (cph >= 1) { cph -= 1; s += Math.sin(Math.PI * (t - 0.2) / 0.45) * 0.06 * R(0.5, 1); }
      }
      d[i] = Math.tanh(s * 1.2);
    }
    finish(d, 1.0, 30, sr, 0.2);
  };
}

/** Low glottal growl: jittery vocal-fry pulse train through morphing formants. */
export function growl(dur = 2) {
  return (d, sr) => {
    const f1 = new Biquad('bp', 400, 5, sr), f2 = new Biquad('bp', 950, 6, sr), f3 = new Biquad('bp', 2300, 7, sr);
    const asp = new Biquad('bp', 1100, 1.2, sr), smooth = new Biquad('lp', 900, 0.7, sr), out = new Biquad('lp', 4200, 0.7, sr);
    const base = R(36, 48), ph0 = R(0, 6);
    let next = 0, k = 0;
    const v0 = [R(320, 420), R(780, 900)], v1 = [R(500, 650), R(1050, 1300)];
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, p = t / (d.length / sr);
      const env = Math.min(1, t / 0.25) * Math.min(1, (d.length / sr - t) / 0.45) * (0.75 + 0.25 * Math.sin(t * 4.1 + ph0));
      let pulse = 0;
      if (t >= next) {
        const f0 = base + 9 * Math.sin(2 * Math.PI * 0.7 * t + ph0);
        next = t + (1 / f0) * R(0.86, 1.14);
        pulse = (k++ % 2 ? 0.55 : 1) * R(0.6, 1);
      }
      if (i % 64 === 0) {
        const m = 0.5 + 0.5 * Math.sin(Math.PI * p * 1.5 + ph0);
        f1.set('bp', v0[0] + (v1[0] - v0[0]) * m, 5, sr); f2.set('bp', v0[1] + (v1[1] - v0[1]) * m, 6, sr);
      }
      const src = smooth.run(pulse * 30);
      let s = f1.run(src) * 2.2 + f2.run(src) * 1.4 + f3.run(src) * 0.5 + src * 0.15;
      s += asp.run(N()) * 0.35 * env;
      d[i] = out.run(Math.tanh(s * env * 2.4));
    }
    finish(d, 0.85, 40, sr, 0.14);
    void dur;
  };
}

/** Huge, wet inhale (before it speaks). */
export function inhale() {
  return (d, sr) => {
    const bp = new Biquad('bp', 400, 2, sr), throat = new Biquad('bp', 200, 3, sr), fry = new Biquad('bp', 600, 3, sr);
    const dur = d.length / sr;
    let next = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, p = t / dur;
      if (i % 64 === 0) { bp.set('bp', 380 + 1000 * p, 2, sr); throat.set('bp', 170 + 180 * p, 3, sr); }
      const env = Math.pow(Math.min(1, p / 0.85), 1.6) * (p > 0.9 ? Math.max(0, 1 - (p - 0.9) / 0.1) : 1);
      let pulse = 0; if (t >= next) { next = t + 1 / R(26, 34); pulse = R(0.3, 1); }
      const n = N();
      d[i] = (bp.run(n) * 1.0 + throat.run(n) * 0.8 + fry.run(pulse * 4) * 0.35 * env) * env;
    }
    finish(d, 0.7, 30, sr);
  };
}

/** Sub drop + rumble (blackouts). */
export function boom() {
  return (d, sr) => {
    const lp = new Biquad('lp', 90, 0.8, sr), hit = new Biquad('lp', 500, 0.7, sr);
    let ph = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      ph += 2 * Math.PI * (28 + 27 * Math.exp(-t * 1.6)) / sr;
      d[i] = Math.sin(ph) * Math.exp(-t / 1.3) * 0.9 + lp.run(N()) * 3 * Math.exp(-t / 1.6) + hit.run(t < 0.02 ? N() * 2 : 0) * Math.exp(-t / 0.05);
    }
    finish(d, 0.9, 60, sr);
  };
}

// ------------------------------------------------------------------ doors
/** Hinge stick-slip: irregular pulse train exciting wood-panel modes. */
export function creak() {
  return (d, sr) => {
    const res = modal([[R(480, 560), 6, 0.6], [R(1050, 1250), 8, 0.4], [R(2100, 2500), 10, 0.25], [R(3500, 3900), 12, 0.12]], sr);
    const body = new Biquad('lp', 400, 1, sr), squealBp = new Biquad('bp', R(1600, 2100), 8, sr);
    const base = R(65, 120), dur = d.length / sr, ph0 = R(0, 6);
    const sq = Math.random() < 0.6 ? { a: R(0.2, 0.6) * dur, b: 0 } : null; if (sq) sq.b = sq.a + R(0.15, 0.35);
    let ph = 0, sph = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, p = t / dur;
      const env = Math.min(1, t / 0.12) * Math.min(1, (dur - t) / 0.2) * (0.55 + 0.45 * Math.sin(t * 5.3 + ph0) * Math.sin(t * 1.7));
      const f = base * (1 + 0.4 * Math.sin(2 * Math.PI * 0.55 * t + ph0) + 0.15 * Math.sin(2 * Math.PI * 2.3 * t)) * R(0.92, 1.08);
      ph += f / sr;
      let ex = 0;
      if (ph >= 1) { ph -= 1; ex = Math.max(0, env) * R(0.5, 1); }
      let s = res(ex) * 0.6 + body.run(ex * 3) * 0.4;
      if (sq && t > sq.a && t < sq.b) {
        sph += 2 * Math.PI * (R(700, 760) + 120 * Math.sin(t * 13)) / sr;
        s += squealBp.run(Math.sin(sph) > 0.3 ? 1 : -0.4) * Math.sin(Math.PI * (t - sq.a) / (sq.b - sq.a)) * 0.25;
      }
      d[i] = s + N() * 0.002 * env;
      void p;
    }
    finish(d, 0.5, 40, sr, 0.04);
  };
}

function latchClick(sr, f = 1) {
  return { a: modal([[3100 * f, 12, 0.5], [5300 * f, 16, 0.3], [1700 * f, 6, 0.4]], sr), b: modal([[2600 * f, 10, 0.6], [4400 * f, 14, 0.4], [900 * f, 3, 0.5]], sr), ting: new Biquad('bp', 4100 * f, 60, sr) };
}

export function latch() {
  return (d, sr) => {
    const L = latchClick(sr, R(0.92, 1.08));
    const t2 = R(0.045, 0.075);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const e1 = t < 0.0015 ? N() : 0, e2 = t >= t2 && t < t2 + 0.002 ? N() * 1.6 : 0;
      d[i] = L.a(e1) * 0.6 + L.b(e2) * 0.8 + L.ting.run(e2) * 2;
    }
    finish(d, 0.8, 15, sr, 0.04);
  };
}

export function slam() {
  return (d, sr) => {
    const wood = modal([[R(80, 90), 40, 1.0], [R(135, 150), 45, 0.8], [R(225, 245), 40, 0.6], [R(395, 425), 35, 0.45], [R(660, 720), 30, 0.3], [R(1120, 1240), 25, 0.2]], sr);
    const hp = new Biquad('hp', 200, 0.7, sr), L = latchClick(sr, R(0.9, 1.1)), rat = new Biquad('bp', 1600, 6, sr);
    const rattles = Array.from({ length: 3 + Math.floor(Math.random() * 3) }, (_, k) => 0.05 + k * R(0.025, 0.045));
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, n = N();
      const ex = t < 0.004 ? n * Math.exp(-t / 0.0015) : 0;
      let s = hp.run(ex) * 1.2 + wood(ex) * 0.5;
      const le = t >= 0.012 && t < 0.014 ? N() * 1.5 : 0;
      s += L.b(le) * 0.5;
      let re = 0; for (let k = 0; k < rattles.length; k++) if (t >= rattles[k] && t < rattles[k] + 0.0015) re += N() * (1 - k / rattles.length);
      s += rat.run(re) * 1.5;
      s += Math.sin(2 * Math.PI * 47 * t) * Math.exp(-t / 0.22) * 0.5;
      d[i] = Math.tanh(s * 1.4);
    }
    finish(d, 1.0, 60, sr, 0.19);
  };
}

export function rattle() {
  return (d, sr) => {
    const evs = []; let t0 = 0.01;
    for (let b = 0; b < 2; b++) { for (let k = 0; k < 4 + Math.floor(Math.random() * 3); k++) { evs.push([t0, R(0.6, 1)]); t0 += R(0.04, 0.08); } t0 += R(0.08, 0.15); }
    const L = latchClick(sr, R(0.85, 1.0)), thump = new Biquad('lp', 220, 1, sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      let e = 0; for (const [a, g] of evs) if (t >= a && t < a + 0.0015) e += N() * g;
      d[i] = L.a(e) * 0.5 + L.b(e * 0.6) * 0.4 + thump.run(e * 4) * 0.8;
    }
    finish(d, 0.8, 20, sr, 0.06);
  };
}

// ------------------------------------------------------------------ body
export function heart() {
  return (d, sr) => {
    const lp = new Biquad('lp', 160, 0.8, sr), n1 = new Biquad('lp', 110, 0.9, sr);
    const t2 = R(0.16, 0.2);
    let p1 = 0, p2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      p1 += 2 * Math.PI * (38 + 30 * Math.exp(-t / 0.03)) / sr;
      let s = Math.sin(p1) * Math.min(1, t / 0.006) * Math.exp(-t / 0.085);
      s += n1.run(t < 0.02 ? N() * 3 : 0) * Math.exp(-t / 0.06);
      if (t > t2) { const u = t - t2; p2 += 2 * Math.PI * (45 + 35 * Math.exp(-u / 0.025)) / sr; s += Math.sin(p2) * Math.min(1, u / 0.005) * Math.exp(-u / 0.06) * 0.65; }
      d[i] = lp.run(s);
    }
    finish(d, 0.9, 30, sr, 0.17);
  };
}

// ------------------------------------------------------------------ small objects
export function card() {
  return (d, sr) => {
    const m = modal([[2300, 5, 0.5], [3900, 7, 0.4], [6200, 6, 0.25]], sr), hp = new Biquad('hp', 2500, 0.7, sr);
    const t2 = R(0.05, 0.08);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const e = (t < 0.0012 ? N() : 0) + (t >= t2 && t < t2 + 0.0012 ? N() * 0.7 : 0);
      d[i] = m(e) + hp.run(N()) * 0.04 * (t < 0.15 ? Math.sin(Math.PI * t / 0.15) : 0);
    }
    finish(d, 0.6, 15, sr, 0.035);
  };
}

export function paper() {
  return (d, sr) => {
    const b1 = new Biquad('bp', 2500, 1.5, sr), b2 = new Biquad('bp', 5200, 2, sr), sl = new Biquad('bp', 3000, 0.7, sr);
    const dur = d.length / sr;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, p = t / dur;
      const env = Math.sin(Math.PI * p) ** 0.7;
      const rate = 300 * env * (0.5 + 0.5 * Math.sin(t * 23));
      const e = Math.random() < rate / sr ? N() * R(0.3, 1) * 6 : 0;
      d[i] = b1.run(e) + b2.run(e) * 0.7 + sl.run(N()) * 0.12 * env;
    }
    finish(d, 0.55, 20, sr, 0.03);
  };
}

export function switchClick() {
  return (d, sr) => {
    const a = modal([[3200, 6, 0.6], [1100, 3, 0.5]], sr), b = modal([[4300, 7, 0.5], [1500, 3, 0.3]], sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      d[i] = a(t < 0.001 ? N() : 0) + b(t >= 0.07 && t < 0.071 ? N() * 0.6 : 0);
    }
    finish(d, 0.6, 10, sr, 0.04);
  };
}

/** Arcing ballast: crackle gated at the mains frequency, buzz, re-strike. */
export function zap() {
  return (d, sr) => {
    const hp = new Biquad('hp', 1200, 0.7, sr), buzz = new Biquad('bp', 240, 3, sr);
    const restrike = R(0.25, 0.4);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const gate = Math.sin(2 * Math.PI * 60 * t) > 0.2 ? 1 : 0.15;
      const env = Math.exp(-t / 0.12) + (t > restrike ? Math.exp(-(t - restrike) / 0.05) * 0.6 : 0);
      const cr = Math.random() < 0.08 ? N() * 3 : 0;
      d[i] = (hp.run(cr) * gate + Math.tanh(buzz.run(N()) * 6) * 0.4 + Math.sin(2 * Math.PI * 120 * t) * 0.25) * env;
    }
    finish(d, 0.8, 20, sr, 0.09);
  };
}

/** Air-handler room tone: pink rumble + motor tone, slowly breathing; seamless loop. */
export function hvac(sr, seconds = 8) {
  const n = Math.floor((seconds + 0.4) * sr);
  const d = new Float32Array(n);
  const pk = pinkGen(), lp = new Biquad('lp', 380, 0.7, sr), motor = new Biquad('bp', 58, 6, sr), duct = new Biquad('bp', 230, 2, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const breathe = 0.8 + 0.2 * Math.sin(2 * Math.PI * t / 4);
    const p = pk();
    d[i] = lp.run(p) * 1.2 * breathe + motor.run(N()) * 0.5 + duct.run(p) * 0.25 * breathe + Math.sin(2 * Math.PI * 59.75 * t) * 0.012 + Math.sin(2 * Math.PI * 119.5 * t) * 0.005;
  }
  const out = makeLoopable(d, sr, 0.4);
  finish(out, 0.5, 0, sr);
  return out;
}
