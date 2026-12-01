// Module registry: every static architecture chunk the light baker processes.
// Builders are pure (no DOM / textures) so they run in Node and the browser.
import { buildOffice } from './office.js';
import { buildCorridor, buildSideOffice, buildVestibule, buildBreakroom } from './corridor.js';
import { buildWaiting, buildLocker, buildPool } from './aquatic.js';
import { buildStairwell, buildGarage } from './stairs_garage.js';
import { buildFoodcourt, buildLobby } from './mall_lobby.js';

export const MODULES = {
  office: { build: buildOffice, density: 10, probeYMax: 2.55 },
  breakroom: { build: buildBreakroom, density: 12, probeYMax: 2.55 },
  corridor_mid: { build: (sb) => buildCorridor(sb, 'mid'), density: 12, probeYMax: 2.55, idSlot: 2 },
  corridor_west: { build: (sb) => buildCorridor(sb, 'west'), density: 12, probeYMax: 2.55, idSlot: 2 },
  corridor_east: { build: (sb) => buildCorridor(sb, 'east'), density: 12, probeYMax: 2.55, idSlot: 2 },
  side_office: { build: buildSideOffice, density: 12, probeYMax: 2.55 },
  vestibule: { build: buildVestibule, density: 16, probeYMax: 2.4, probeSpacing: 0.6 },
  waiting: { build: buildWaiting, density: 9, probeYMax: 2.55 },
  locker: { build: buildLocker, density: 12, probeYMax: 2.55 },
  pool: { build: buildPool, density: 6, probeYMin: -2.8, probeYMax: 5.5, probeSpacing: 1.5 },
  stairwell: { build: buildStairwell, density: 10, probeYMin: -3.5, probeYMax: 5.2, probeSpacing: 0.7 },
  garage: { build: buildGarage, density: 4, probeYMax: 2.3, probeSpacing: 2.0 },
  foodcourt: { build: buildFoodcourt, density: 4, probeYMax: 4.6, probeSpacing: 1.8 },
  lobby: { build: buildLobby, density: 5, probeYMax: 4.2, probeSpacing: 1.5 },
};
