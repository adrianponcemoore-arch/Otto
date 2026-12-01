// Small objective line in the top-left: what you're doing, plus a contextual
// nudge for where you are and what's happening. Fades back after a while.
const $ = (id) => document.getElementById(id);

const HERE = {
  office: 'One is on this floor. Check the desks.',
  sideoffice: 'Check the desk in here.',
  waiting: 'One is down this end: waiting room, lockers or the pool.',
  locker: 'One is down this end: waiting room, lockers or the pool.',
  pool: 'One is down this end: waiting room, lockers or the pool.',
  garage: 'One is somewhere in the garage.',
  food: 'One is somewhere in the food court.',
  lobby: 'One is somewhere in the lobby.',
};

export class Objective {
  constructor(game) {
    this.g = game;
    this.el = $('objective'); this.main = $('obj-main'); this.sub = $('obj-sub');
    this.visible = false; this.t = 0; this.last = ''; this.changedAt = 0;
  }

  show() { this.visible = true; this.el.classList.remove('hidden'); this.update(0, true); }
  hide() { this.visible = false; this.el.classList.add('hidden'); }

  /** Zone name each untaken keycard lies in. */
  _cardZones() {
    const g = this.g;
    if (!this._zones) {
      this._zones = new Map();
      for (const k of g.items.keycards) {
        const z = g.world.zoneAt(k.spot.pos.clone().setY(k.spot.pos.y + 0.5));
        this._zones.set(k, z ? z.zone.name : 'any');
      }
    }
    return g.items.keycards.filter((k) => !k.taken).map((k) => this._zones.get(k));
  }

  compute() {
    const g = this.g, e = g.entity;
    const n = g.items.taken.cards.size;
    const zone = g.zone ? g.zone.name : null;
    const main = n >= 5 ? 'Get to the lobby · floor 1' : `Find the keycards  ${n} / 5`;
    const near = !e.hidden && e.distToPlayer < 12;
    const left = this._cardZones();
    const here = (z) => left.includes(z) || (['waiting', 'locker', 'pool'].includes(z) && left.some((l) => ['waiting', 'locker', 'pool'].includes(l)));
    let sub;
    if (g.hiding.current) sub = 'Stay still. Hold your breath if it comes close. Use again to get out.';
    else if (!e.hidden && e.state === 'CHASE') sub = 'RUN. Break its line of sight, then hide.';
    else if (near) sub = 'It is close. Light off. Hide, or keep very still.';
    else if (g.inSafe) sub = n >= 5 ? 'You\'re safe in here. The lobby is down the stairwell.' : 'You\'re safe in here. Progress saved.';
    else if (n >= 5) sub = zone === 'lobby' ? 'Swipe the cards at the reader by the front doors.' : zone === 'stairwell' ? 'Keep going down until the sign says 1.' : 'Take the stairwell down to floor 1.';
    else if (zone === 'stairwell') sub = 'The floors are out of order. Read the signs, try each door.';
    else if (zone === 'vestibule') sub = 'Fire doors lead between floors.';
    else if (zone === 'corridor') sub = left.includes('sideoffice') ? 'Some office doors along here still open.' : 'The fire door halfway down leads to the stairs.';
    else if (zone === 'lobby' && !here('lobby')) sub = 'The front doors need all five cards. Search the other floors.';
    else if (zone && here(zone)) sub = HERE[zone] || 'There\'s a card somewhere around here.';
    else if (zone === 'office') sub = 'Nothing left here. Head out into the corridor.';
    else if (zone === 'breakroom' || zone === 'breakroom2') sub = 'You\'re safe in here.';
    else sub = 'Nothing left here. The stairwell connects the floors.';
    return { main, sub };
  }

  update(dt, force = false) {
    if (!this.visible) return;
    const g = this.g;
    this.el.classList.toggle('gone', !!(g.dead || g.ending || g.paused || (g.intro && g.intro.active)));
    this.t -= dt;
    if (this.t > 0 && !force) return;
    this.t = 0.4;
    const { main, sub } = this.compute();
    const key = main + '|' + sub;
    if (key !== this.last) {
      const cardsChanged = this.last && this.last.split('|')[0] !== main;
      this.last = key;
      this.main.textContent = main; this.sub.textContent = sub;
      this.changedAt = g.time;
      this.el.classList.remove('dim');
      if (cardsChanged) { this.el.classList.remove('pulse'); void this.el.offsetWidth; this.el.classList.add('pulse'); }
    }
    this.el.classList.toggle('dim', g.time - this.changedAt > 9);
  }
}
