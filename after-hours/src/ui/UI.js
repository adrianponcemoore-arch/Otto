// Minimal UI: pause / settings, notes overlay + list, toasts, low-battery icon,
// death and ending cards, VHS overlay clock, fades.
export class UI {
  constructor(game) {
    this.g = game;
    this.$ = (id) => document.getElementById(id);
    this.clock = 3 * 3600 + 17 * 60 + 42; // 03:17:42
    this.paused = false;
    this.notesOpen = false;
    this._bind();
  }

  _bind() {
    const g = this.g, $ = this.$;
    const sel = $('opt-quality'); sel.value = g.presetName;
    sel.addEventListener('change', () => g.setQuality(sel.value));
    const sens = $('opt-sens'); sens.value = g.input.sensitivity;
    sens.addEventListener('input', () => { g.input.sensitivity = parseFloat(sens.value); try { localStorage.setItem('ah.sens', sens.value); } catch { /* ignore */ } });
    const vol = $('opt-vol');
    try { vol.value = localStorage.getItem('ah.vol') || '0.9'; } catch { /* ignore */ }
    vol.addEventListener('input', () => { g.audio.setVolume(parseFloat(vol.value)); try { localStorage.setItem('ah.vol', vol.value); } catch { /* ignore */ } });
    const vhs = $('opt-vhs');
    try { vhs.checked = localStorage.getItem('ah.vhs') === '1'; } catch { /* ignore */ }
    vhs.addEventListener('change', () => this.setVHS(vhs.checked));
    const inv = $('opt-invert');
    inv.addEventListener('change', () => { g.input.invertY = inv.checked; });
    $('btn-resume').addEventListener('click', () => this.resume());
    $('btn-restart').addEventListener('click', () => { this.resume(); g.restartFromCheckpoint(); });
    $('notes').addEventListener('click', (e) => { if (e.target.id === 'notes' || e.target.id === 'notes-hint') this.closeNotes(); });
    $('seed-label').textContent = `seed ${g.seed}`;
    this.setVHS(vhs.checked);
  }

  setVHS(on) {
    this.vhs = on;
    this.$('vhs').classList.toggle('hidden', !on);
    this.g.post.params.vhs = on ? 1 : 0;
    try { localStorage.setItem('ah.vhs', on ? '1' : '0'); } catch { /* ignore */ }
  }

  pause() {
    if (this.paused || this.g.ending) return;
    this.paused = true; this.g.paused = true;
    this.$('pause').classList.remove('hidden');
    this.g.input.exitLock();
    this.g.input.setTouchUI(false);
  }
  resume() {
    this.paused = false; this.g.paused = false;
    this.$('pause').classList.add('hidden');
    this.g.input.setTouchUI(true);
    this.g.input.requestLock();
  }

  openNote(note, list) {
    this.notesOpen = true; this.g.paused = true;
    const paper = this.$('paper');
    paper.className = note.style === 'sticky' ? 'sticky' : note.style === 'journal' ? 'journal' : note.style === 'log' ? 'log' : '';
    this.$('paper-body').innerHTML = '';
    const h = document.createElement('h3'); h.textContent = note.title; this.$('paper-body').appendChild(h);
    const body = document.createElement('div'); body.textContent = note.text; this.$('paper-body').appendChild(body);
    const nl = this.$('notes-list'); nl.innerHTML = '';
    for (const n of list) {
      const b = document.createElement('button'); b.textContent = n.title; if (n.id === note.id) b.className = 'cur';
      b.addEventListener('click', (e) => { e.stopPropagation(); this.openNote(n, list); });
      nl.appendChild(b);
    }
    this.$('notes-hint').textContent = `${list.length} / 15  ·  TAB / tap outside to close`;
    this.$('notes').classList.remove('hidden');
    this.g.input.exitLock();
    this.g.input.setTouchUI(false);
  }
  closeNotes() {
    if (!this.notesOpen) return;
    this.notesOpen = false; this.g.paused = false;
    this.$('notes').classList.add('hidden');
    this.g.input.setTouchUI(true);
    this.g.input.requestLock();
  }
  toggleNotes() {
    if (this.notesOpen) return this.closeNotes();
    const list = this.g.items.readNotes();
    if (!list.length) { this.toast('no notes'); return; }
    this.openNote(list[list.length - 1], list);
  }

  toast(text, ms = 2600) {
    const t = this.$('toast');
    t.textContent = text; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), ms);
  }

  timeString(sec = this.clock, withSec = true) {
    const s = Math.floor(sec) % 86400; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
    const hh = ((h + 11) % 12) + 1;
    return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}${withSec ? ':' + String(ss).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
  }

  card(time, text, sub, onDone, hold = 6500) {
    const c = this.$('card');
    this.$('card-time').textContent = time; this.$('card-text').textContent = text; this.$('card-sub').textContent = sub || '';
    // restart CSS animations
    for (const id of ['card-time', 'card-text', 'card-sub']) { const el = this.$(id); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
    c.classList.remove('hidden');
    clearTimeout(this._ct);
    this._ct = setTimeout(() => { if (onDone) onDone(); }, hold);
  }
  hideCard() { this.$('card').classList.add('hidden'); }
  fade(on, instant = false) { const f = this.$('fade'); f.classList.toggle('instant', instant); f.classList.toggle('on', on); }

  update(dt) {
    if (!this.g.paused) this.clock += dt;
    const fl = this.g.flashlight;
    const bat = this.$('battery');
    const low = fl.battery < 0.25;
    bat.classList.toggle('hidden', !low);
    if (low) { bat.querySelector('.fill').style.width = `${Math.max(4, fl.battery / 0.25 * 100)}%`; bat.classList.toggle('blink', fl.battery < 0.08); }
    if (this.vhs) {
      this._vt = (this._vt || 0) - dt;
      if (this._vt <= 0) { this._vt = 0.25; this.$('vhs-time').textContent = this.timeString(); }
    }
  }
}
