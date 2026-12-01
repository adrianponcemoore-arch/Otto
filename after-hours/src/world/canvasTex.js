// Canvas-drawn printed / handwritten textures: documents, desk calendar stuck on
// one date, the child's crayon drawing, sticky notes, exit sign legend, stopped
// clock face, keycard face, take-a-number display, signage.

import * as THREE from 'three';
import { RNG } from '../core/rng.js';

const cache = new Map();
function tex(key, w, h, draw, srgb = true) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(key, t);
  return t;
}

function paperBase(g, w, h, rng, tint = [232, 228, 214]) {
  g.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
  g.fillRect(0, 0, w, h);
  // fibres + yellowing blotches
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(150,120,60,${rng.float(0.01, 0.05)})`;
    g.beginPath(); g.ellipse(rng.float(0, w), rng.float(0, h), rng.float(10, w / 3), rng.float(10, h / 3), rng.float(0, 3), 0, Math.PI * 2); g.fill();
  }
}

export function documentTex(variant = 0) {
  return tex('doc' + variant, 256, 330, (g, w, h) => {
    const rng = new RNG(900 + variant);
    paperBase(g, w, h, rng);
    g.fillStyle = 'rgba(30,30,35,0.85)';
    g.fillRect(22, 24, rng.float(70, 140), 9);
    let y = 52;
    while (y < h - 30) {
      if (rng.chance(0.12)) { y += 12; continue; }
      const len = rng.chance(0.2) ? rng.float(60, 150) : rng.float(170, 212);
      g.fillStyle = `rgba(40,40,45,${rng.float(0.45, 0.7)})`;
      for (let x = 22; x < 22 + len;) { const ww = rng.float(6, 26); g.fillRect(x, y, ww, 3.2); x += ww + rng.float(3, 5); }
      y += 8.5;
    }
    if (variant % 3 === 0) { // coffee ring
      g.strokeStyle = 'rgba(110,70,30,0.35)'; g.lineWidth = 3;
      g.beginPath(); g.arc(rng.float(60, 200), rng.float(60, 280), 30, 0, Math.PI * 2); g.stroke();
    }
  });
}

export function calendarTex() {
  return tex('calendar', 256, 200, (g, w, h) => {
    const rng = new RNG(31);
    paperBase(g, w, h, rng, [238, 236, 228]);
    g.fillStyle = '#7b1d1d'; g.fillRect(0, 0, w, 46);
    g.fillStyle = '#f2ece0'; g.font = 'bold 26px Helvetica, Arial, sans-serif'; g.textAlign = 'center';
    g.fillText('NOVEMBER', w / 2, 33);
    g.fillStyle = '#222'; g.font = 'bold 110px Helvetica, Arial, sans-serif';
    g.fillText('14', w / 2, 158);
    g.font = '18px Helvetica, Arial, sans-serif'; g.fillStyle = '#555';
    g.fillText('FRIDAY', w / 2, 186);
  });
}

export function drawingTex() {
  // a child's crayon drawing of the tall figure, taped to a cubicle panel
  return tex('drawing', 512, 384, (g, w, h) => {
    const rng = new RNG(77);
    paperBase(g, w, h, rng, [240, 238, 230]);
    const crayon = (pts, color, width) => {
      g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
      for (let pass = 0; pass < 3; pass++) {
        g.globalAlpha = 0.55;
        g.beginPath();
        pts.forEach(([x, y], i) => { const jx = x + rng.float(-2, 2), jy = y + rng.float(-2, 2); i ? g.lineTo(jx, jy) : g.moveTo(jx, jy); });
        g.stroke();
      }
      g.globalAlpha = 1;
    };
    // sun
    crayon([[440, 40], [470, 60], [460, 95], [425, 100], [410, 70], [440, 40]], '#e8b81c', 6);
    // ground
    crayon([[10, 330], [500, 325]], '#3f8a2f', 8);
    // desks / building box
    crayon([[30, 330], [30, 150], [210, 150], [210, 330]], '#6b6b6b', 5);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) crayon([[50 + c * 52, 175 + r * 50], [80 + c * 52, 175 + r * 50], [80 + c * 52, 200 + r * 50], [50 + c * 52, 200 + r * 50], [50 + c * 52, 175 + r * 50]], '#2a63b5', 4);
    // daddy (small stick figure) waving
    crayon([[270, 260], [270, 300]], '#1e3c8c', 5); crayon([[255, 330], [270, 300], [285, 330]], '#1e3c8c', 5);
    crayon([[250, 270], [270, 275], [292, 255]], '#1e3c8c', 5);
    g.strokeStyle = '#1e3c8c'; g.lineWidth = 4; g.beginPath(); g.arc(270, 248, 12, 0, Math.PI * 2); g.stroke();
    // the tall one: black, too tall, long arms, no face
    crayon([[380, 330], [385, 120]], '#111', 9);
    crayon([[372, 330], [383, 220], [396, 330]], '#111', 7);
    crayon([[384, 140], [340, 220], [328, 300]], '#111', 6);
    crayon([[386, 140], [430, 215], [440, 300]], '#111', 6);
    g.fillStyle = '#111'; g.beginPath(); g.ellipse(386, 100, 15, 24, 0, 0, Math.PI * 2); g.fill();
    // scribbled fill on the head (pressed hard)
    for (let i = 0; i < 30; i++) crayon([[374 + rng.float(0, 24), 80 + rng.float(0, 40)], [374 + rng.float(0, 24), 80 + rng.float(0, 40)]], '#000', 3);
    g.fillStyle = '#c0392b'; g.font = 'bold 30px "Comic Sans MS", "Marker Felt", cursive';
    g.save(); g.translate(40, 60); g.rotate(-0.05); g.fillText('DADDYS WORK', 0, 0); g.restore();
    g.fillStyle = '#333'; g.font = '22px "Comic Sans MS", "Marker Felt", cursive';
    g.fillText('the tall man', 330, 362);
    // crease + tape
    g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2 + 6, h); g.stroke();
  });
}

export function stickyTex(text, variant = 0) {
  return tex('sticky' + text + variant, 160, 160, (g, w, h) => {
    const rng = new RNG(500 + variant);
    g.fillStyle = ['#e9dc6b', '#f0d860', '#eadb7f', '#f2a6b3'][variant % 4];
    g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, 'rgba(0,0,0,0.0)'); grd.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(25,30,80,0.85)';
    g.font = '19px "Marker Felt", "Bradley Hand", "Segoe Print", cursive';
    const words = text.split(' ');
    let line = '', y = 34;
    for (const wd of words) {
      if ((line + wd).length > 12) { g.fillText(line, 12 + rng.float(-2, 2), y); line = ''; y += 24; }
      line += wd + ' ';
    }
    g.fillText(line, 12, y);
  });
}

export function exitSignTex() {
  return tex('exit', 256, 110, (g, w, h) => {
    g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff2a12';
    g.font = 'bold 76px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('EXIT', w / 2, h / 2 + 4);
  });
}

export function clockTex() {
  return tex('clock', 256, 256, (g, w, h) => {
    g.fillStyle = '#ece8dc'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#222'; g.lineCap = 'butt';
    for (let i = 0; i < 60; i++) {
      const a = i / 60 * Math.PI * 2, r0 = i % 5 ? 112 : 100;
      g.lineWidth = i % 5 ? 2 : 6;
      g.beginPath(); g.moveTo(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0); g.lineTo(128 + Math.sin(a) * 118, 128 - Math.cos(a) * 118); g.stroke();
    }
    g.fillStyle = '#222'; g.font = 'bold 26px Helvetica, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2; g.fillText(String(i), 128 + Math.sin(a) * 80, 128 - Math.cos(a) * 80); }
    // stopped at 3:17
    const hand = (a, len, wd) => { g.lineWidth = wd; g.lineCap = 'round'; g.beginPath(); g.moveTo(128 - Math.sin(a) * 14, 128 + Math.cos(a) * 14); g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len); g.stroke(); };
    hand((3 + 17 / 60) / 12 * Math.PI * 2, 58, 8);
    hand(17 / 60 * Math.PI * 2, 92, 5);
    g.strokeStyle = '#a01010'; hand(42 / 60 * Math.PI * 2, 100, 2);
    g.fillStyle = '#222'; g.beginPath(); g.arc(128, 128, 7, 0, Math.PI * 2); g.fill();
  });
}

export function cardTex(n) {
  return tex('card' + n, 256, 160, (g, w, h) => {
    const rng = new RNG(40 + n);
    g.fillStyle = '#f1f0ea'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#23345e'; g.fillRect(0, 0, w, 40);
    g.fillStyle = '#e8e6df'; g.font = 'bold 20px Helvetica, Arial'; g.fillText('MERIDIAN PROPERTY GRP', 12, 27);
    g.fillStyle = '#999'; g.fillRect(14, 54, 64, 80);
    g.fillStyle = '#222'; g.font = 'bold 16px Helvetica, Arial';
    g.fillText(['FACILITIES', 'SECURITY', 'MAINTENANCE', 'MANAGEMENT', 'NIGHT STAFF'][n % 5], 92, 72);
    g.font = '13px Helvetica, Arial'; g.fillText(`ACCESS LEVEL ${n + 1}`, 92, 94);
    g.fillText(`ID ${rng.int(10000, 99999)}`, 92, 114);
    g.fillStyle = '#c8a640'; g.fillRect(200, 110, 38, 30);
  });
}

export function signTex(text, sub = '', bg = '#1d2a36', fg = '#e9e6dc', w = 512, h = 160) {
  return tex('sign' + text + sub + bg, w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${Math.round(h * 0.42)}px Helvetica, Arial, sans-serif`;
    g.fillText(text, w / 2, sub ? h * 0.4 : h / 2);
    if (sub) { g.font = `${Math.round(h * 0.18)}px Helvetica, Arial, sans-serif`; g.fillText(sub, w / 2, h * 0.78); }
  });
}

export function bulletinTex() {
  return tex('bulletin', 512, 340, (g, w, h) => {
    const rng = new RNG(88);
    g.fillStyle = '#9a7a52'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${rng.chance(0.5) ? 60 : 180},${rng.chance(0.5) ? 40 : 140},20,0.25)`; g.fillRect(rng.float(0, w), rng.float(0, h), 2, 2); }
    const notes = [['FIRE EVACUATION', '#f2efe6'], ['FLOOR 4 MAP', '#e8f0f2'], ['PLEASE CLEAN UP', '#f7f3d0'], ['MISSING: K. ORTIZ', '#f2efe6'], ['NIGHT SHIFT ROTA', '#efe9da']];
    notes.forEach(([t, c], i) => {
      const x = 20 + (i % 3) * 165 + rng.float(-8, 8), y = 18 + Math.floor(i / 3) * 160 + rng.float(-6, 6);
      g.save(); g.translate(x + 70, y + 70); g.rotate(rng.float(-0.06, 0.06));
      g.fillStyle = c; g.fillRect(-70, -70, 140, 140 + (i === 3 ? 30 : 0));
      g.fillStyle = '#222'; g.font = 'bold 13px Helvetica, Arial'; g.textAlign = 'center'; g.fillText(t, 0, -48);
      if (i === 3) { g.fillStyle = '#777'; g.fillRect(-35, -38, 70, 80); g.fillStyle = '#333'; g.font = '11px Helvetica'; g.fillText('LAST SEEN 03:17', 0, 66); }
      else for (let l = 0; l < 7; l++) { g.fillStyle = 'rgba(40,40,40,0.5)'; g.fillRect(-55, -30 + l * 12, rng.float(60, 110), 3); }
      g.fillStyle = '#c0392b'; g.beginPath(); g.arc(0, -64, 5, 0, Math.PI * 2); g.fill();
      g.restore();
    });
  });
}

export function ticketTex(num) {
  return tex('ticket' + num, 256, 128, (g, w, h) => {
    g.fillStyle = '#080808'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff3b1f'; g.font = 'bold 96px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(num).padStart(2, '0'), w / 2, h / 2 + 6);
  });
}

export function menuTex(idx) {
  return tex('menu' + idx, 512, 160, (g, w, h) => {
    const rng = new RNG(300 + idx);
    const names = [['PIZZA ROMA', '#7a1f17'], ['WOK EXPRESS', '#1e4d2b'], ['BURGER TOWN', '#8a5a14'], ['SUB STOP', '#20406a'], ['TACO VIDA', '#6b2a5e'], ['HOT PRETZEL', '#6a3a12'], ['GOLDEN DRAGON', '#5a1414'], ['FRESH JUICE', '#2f5f2f']];
    const [n, c] = names[idx % names.length];
    g.fillStyle = c; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e9e2cf'; g.font = 'bold 54px Helvetica, Arial'; g.textAlign = 'center'; g.fillText(n, w / 2, 70);
    g.font = '18px Helvetica, Arial';
    for (let i = 0; i < 3; i++) g.fillText(['COMBO #' + rng.int(1, 9), '$' + rng.int(2, 6) + '.' + rng.int(10, 99), 'OPEN 10 - 9'][i], 90 + i * 165, 125);
  });
}
export function nowServingTex(n) { return ticketTex(n); }
export function depthTex(text) {
  return tex('depth' + text, 256, 96, (g, w, h) => {
    g.fillStyle = '#e8e8e2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a2c5a'; g.font = 'bold 54px Helvetica, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3);
  });
}
export function floorSignCanvas() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const set = (label) => {
    const g = c.getContext('2d');
    g.fillStyle = '#d8d2c0'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#1b2a3a'; g.fillRect(8, 8, 240, 240);
    g.fillStyle = '#e8e2d0'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 26px Helvetica, Arial'; g.fillText('FLOOR', 128, 46);
    g.font = `bold ${label.length > 1 ? 120 : 150}px Helvetica, Arial`; g.fillText(label, 128, 150);
    g.font = '18px Helvetica, Arial'; g.fillText('STAIR B', 128, 228);
    t.needsUpdate = true;
  };
  return { texture: t, set };
}
export function staticCanvas() {
  const c = document.createElement('canvas'); c.width = 160; c.height = 120;
  const g = c.getContext('2d');
  const img = g.createImageData(160, 120);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  let roll = 0;
  const update = () => {
    roll = (roll + 3) % 120;
    for (let y = 0; y < 120; y++) {
      const band = Math.abs(y - roll) < 6 ? 0.65 : 1;
      for (let x = 0; x < 160; x++) {
        const v = (Math.random() * 255 * band) | 0;
        const i = (y * 160 + x) * 4;
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v * 1.05; img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    t.needsUpdate = true;
  };
  update();
  return { texture: t, update };
}
export function directoryTex() {
  return tex('directory', 384, 512, (g, w, h) => {
    g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d9d4c4'; g.font = 'bold 26px Helvetica, Arial'; g.textAlign = 'center'; g.fillText('MERIDIAN PLAZA', w / 2, 46);
    g.font = '17px Helvetica, Arial'; g.textAlign = 'left';
    const rows = [['B2', 'PARKING'], ['1', 'LOBBY / SECURITY'], ['2', 'MERIDIAN PROPERTY GRP'], ['3', 'DATACORE SYSTEMS'], ['4', 'CLAIMS PROCESSING'], ['4', 'CLAIMS PROCESSING'], ['5', '—'], ['6', '—'], ['7', 'FOOD COURT'], ['8', '—'], ['9', '—']];
    rows.forEach(([f, n], i) => { g.fillStyle = '#d9d4c4'; g.fillText(f, 30, 100 + i * 36); g.fillText(n, 80, 100 + i * 36); });
    g.fillStyle = '#7a756a'; g.font = 'italic 14px Helvetica, Arial'; g.fillText('floors subject to change', 30, 500);
  });
}
