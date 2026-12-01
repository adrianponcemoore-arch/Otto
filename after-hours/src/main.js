// AFTER HOURS — entry point.
import * as THREE from 'three';
import { Game } from './Game.js';

const params = new URLSearchParams(location.search);
const game = new Game(document.getElementById('view'), params);
window.__ah = game.qa;
game.boot().catch((e) => {
  console.error(e);
  const st = document.getElementById('load-status');
  if (st) st.textContent = 'failed to start: ' + (e && e.message ? e.message : e);
});
void THREE;
