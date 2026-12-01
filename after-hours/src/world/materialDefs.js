// Material definitions shared by the runtime and the offline baker.
// `color` multiplies the photographed albedo so surfaces land on real-world
// reflectances (LRV): aged off-white paint ~0.55, ceiling tile ~0.72,
// commercial carpet ~0.10, concrete ~0.25 ...  Untextured defs use color as albedo.

const lin = (r, g, b) => [r, g, b];

export const MATS = {
  // ---------------------------------------------------------------- office
  carpet:        { tex: 'carpet', color: lin(3.4, 3.3, 3.3), desat: 0.55, roughness: 1, macro: [0.24, 0.15, 0.22, 0.7], sheen: [0.18, 0.18, 0.18], normalScale: 1.2 },
  ceil_tile:     { tex: 'ceiling_tile', color: lin(1.55, 1.5, 1.42), roughness: 1, macro: [0.08, 0.05, 0.4, 0.3], antiTile: true },
  tbar:          { color: lin(0.62, 0.61, 0.58), roughness: 0.42, metalness: 0.0 },
  wall_office:   { tex: 'paint', color: lin(1.55, 1.42, 1.18), desat: 0.55, roughness: 0.92, macro: [0.1, 0.12, 0.4, 0.35] },
  wall_corridor: { tex: 'paint', color: lin(1.30, 1.38, 1.22), desat: 0.7, roughness: 0.85, macro: [0.1, 0.12, 0.35, 0.45] },
  wall_break:    { tex: 'paint', color: lin(1.55, 1.38, 1.05), desat: 0.5, roughness: 0.8, macro: [0.1, 0.12, 0.4, 0.4] },
  wall_wait:     { tex: 'paint', color: lin(1.10, 1.28, 1.30), desat: 0.75, roughness: 0.85, macro: [0.1, 0.12, 0.4, 0.4] },
  baseboard:     { color: lin(0.035, 0.032, 0.03), roughness: 0.55 },
  fabric_panel:  { tex: 'fabric', color: lin(0.86, 0.94, 1.12), desat: 0.65, roughness: 1, sheen: [0.15, 0.15, 0.17], macro: [0.3, 0.05, 1.3, 0.9], normalScale: 1.4 },
  panel_trim:    { tex: 'plastic', color: lin(0.4, 0.39, 0.36), roughness: 0.8, dust: 0.8 },
  desk_top:      { tex: 'plastic', color: lin(0.46, 0.44, 0.4), roughness: 0.62, dust: 0.08, reflect: 0.08, macro: [0.12, 0.35, 2.5, 0.25] },
  desk_metal:    { tex: 'painted_metal', color: lin(5.4, 5.0, 4.4), desat: 1, roughness: 0.9, metalness: 0.0 },
  fixture_frame: { color: lin(0.68, 0.67, 0.64), roughness: 0.38 },
  lens_off:      { color: lin(0.55, 0.56, 0.55), roughness: 0.25 },
  door_wood:     { tex: 'wood', color: lin(1.15, 1.05, 0.9), roughness: 0.9, reflect: 0.05 },
  door_frame:    { tex: 'painted_metal', color: lin(5.0, 4.7, 4.2), desat: 1, roughness: 0.75 },
  steel:         { color: lin(0.55, 0.55, 0.55), roughness: 0.35, metalness: 1 },
  brushed_steel: { tex: 'plastic', color: lin(0.95, 0.95, 0.95), roughness: 0.55, metalness: 1 },
  chrome:        { color: lin(0.8, 0.8, 0.8), roughness: 0.12, metalness: 1 },
  window_frame:  { color: lin(0.30, 0.31, 0.32), roughness: 0.45, metalness: 1 },
  sill:          { tex: 'plastic', color: lin(0.7, 0.68, 0.62), roughness: 0.8, dust: 0.8 },
  column:        { tex: 'paint', color: lin(1.5, 1.4, 1.2), desat: 0.6, roughness: 0.9, macro: [0.12, 0.1, 0.5, 0.5] },
  plenum:        { tex: 'concrete_wall', color: lin(0.35, 0.35, 0.35), roughness: 0.95 },
  duct:          { tex: 'plastic', color: lin(1.0, 1.0, 1.02), roughness: 0.45, metalness: 1 },
  black:         { color: lin(0.01, 0.01, 0.01), roughness: 0.9 },
  cabinet:       { tex: 'plastic', color: lin(0.66, 0.6, 0.48), roughness: 0.6, dust: 0.7, macro: [0.15, 0.25, 1.5, 0.6] },
  // ---------------------------------------------------------------- props
  plastic_beige: { tex: 'plastic', color: lin(0.62, 0.53, 0.38), roughness: 0.72, dust: 0.35, macro: [0.2, 0.25, 4.0, 0.9] },
  plastic_black: { tex: 'plastic', color: lin(0.07, 0.07, 0.075), roughness: 0.55 },
  plastic_grey:  { tex: 'plastic', color: lin(0.42, 0.42, 0.43), roughness: 0.65 },
  plastic_white: { tex: 'plastic', color: lin(1.2, 1.18, 1.12), roughness: 0.55 },
  screen:        { color: lin(0.03, 0.036, 0.034), roughness: 0.06, reflect: 0.6, envScale: 9, envSpecOcc: 0.3 },
  paper:         { color: lin(0.74, 0.73, 0.68), roughness: 0.95 },
  chair_fabric:  { tex: 'fabric', color: lin(0.36, 0.37, 0.48), desat: 0.4, roughness: 1, sheen: [0.08, 0.08, 0.09], normalScale: 0.55, macro: [0.2, 0.1, 2.0, 0.6] },
  coat:          { tex: 'fabric', color: lin(0.55, 0.42, 0.3), desat: 0.5, roughness: 1, sheen: [0.3, 0.3, 0.3], normalScale: 2 },
  terracotta:    { tex: 'concrete_floor', color: lin(3.6, 1.7, 1.05), desat: 0.7, roughness: 0.95, macro: [0.2, 0.1, 4.0, 0.8] },
  plant_dead:    { color: lin(0.16, 0.11, 0.06), roughness: 0.9 },
  soil:          { tex: 'concrete_floor', color: lin(0.6, 0.45, 0.35), roughness: 1 },
  red_paint:     { tex: 'plastic', color: lin(0.9, 0.06, 0.04), roughness: 0.45 },
  cork:          { tex: 'carpet', color: lin(9.5, 7.2, 5.5), desat: 0.6, roughness: 1 },
  foam:          { color: lin(0.82, 0.82, 0.78), roughness: 0.9 },
  bread:         { color: lin(0.62, 0.45, 0.24), roughness: 0.95 },
  soda_red:      { color: lin(0.55, 0.03, 0.03), roughness: 0.25, metalness: 0.8 },
  glass_night:   { color: lin(0.01, 0.011, 0.012), roughness: 0.04, reflect: 0.7, envScale: 2.5 },
  blind:         { tex: 'plastic', color: lin(1.0, 0.98, 0.9), roughness: 0.5, dust: 0.7 },
  exit_housing:  { tex: 'plastic', color: lin(1.1, 1.08, 1.0), roughness: 0.45 },
  cardboard:     { tex: 'paint', color: lin(1.05, 0.72, 0.42), desat: 0.4, roughness: 0.95 },
  frosted:       { color: lin(0.62, 0.64, 0.64), roughness: 0.55, reflect: 0.1 },
  water_blue:    { color: lin(0.2, 0.35, 0.5), roughness: 0.1, reflect: 0.3 },
  mousepad:      { tex: 'fabric', color: lin(0.12, 0.12, 0.16), desat: 0.5, roughness: 1 },
  binder_blue:   { tex: 'plastic', color: lin(0.08, 0.14, 0.3), roughness: 0.5 },
  binder_black:  { tex: 'plastic', color: lin(0.05, 0.05, 0.05), roughness: 0.5 },
  binder_red:    { tex: 'plastic', color: lin(0.35, 0.05, 0.04), roughness: 0.5 },
  photo_frame:   { color: lin(0.05, 0.04, 0.03), roughness: 0.4 },
  car_paint:     { tex: 'plastic', color: lin(0.22, 0.05, 0.05), roughness: 0.3, metalness: 0.35, reflect: 0.35, envScale: 2, dust: 0.4 },
  car_paint2:    { tex: 'plastic', color: lin(0.1, 0.12, 0.13), roughness: 0.32, metalness: 0.35, reflect: 0.3, envScale: 2, dust: 0.7 },
  car_paint3:    { tex: 'plastic', color: lin(0.5, 0.48, 0.42), roughness: 0.35, metalness: 0.3, reflect: 0.3, envScale: 2, dust: 0.8 },
  mirror:        { color: lin(0.6, 0.6, 0.6), roughness: 0.08, metalness: 1, reflect: 0.6, envScale: 1.5 },
  // ---------------------------------------------------------------- other zones
  vct:           { tex: 'vct', color: lin(2.0, 2.0, 2.0), desat: 0.65, roughness: 0.6, reflect: 0.22, macro: [0.12, 0.35, 0.3, 0.5] },
  linoleum:      { tex: 'linoleum', color: lin(0.78, 0.74, 0.7), desat: 0.55, roughness: 0.55, reflect: 0.2, macro: [0.2, 0.35, 0.35, 0.9] },
  pool_tile:     { tex: 'pool_tile', color: lin(1.1, 1.12, 1.12), desat: 0.4, roughness: 0.32, reflect: 0.4, macro: [0.1, 0.25, 0.4, 0.75] },
  pool_floor:    { tex: 'pool_tile', color: lin(1.0, 1.05, 1.08), desat: 0.35, roughness: 0.4, reflect: 0.25, puddle: 0.7, macro: [0.18, 0.3, 0.25, 1.0] },
  deck_tile:     { tex: 'deck_tile', color: lin(2.6, 2.65, 2.7), desat: 0.85, roughness: 0.45, reflect: 0.3, puddle: 0.45, macro: [0.15, 0.3, 0.3, 0.8] },
  concrete_floor:{ tex: 'concrete_floor', color: lin(2.7, 2.65, 2.55), roughness: 0.9, macro: [0.25, 0.3, 0.12, 0.9], puddle: 0.25, normalScale: 1.2 },
  concrete_wall: { tex: 'concrete_wall', color: lin(1.15, 1.18, 1.22), desat: 0.4, roughness: 0.95, macro: [0.18, 0.1, 0.25, 0.8] },
  cmu:           { tex: 'cmu', color: lin(2.7, 2.85, 2.6), desat: 0.6, roughness: 0.85, macro: [0.12, 0.1, 0.3, 0.6] },
  stair_paint:   { tex: 'concrete_floor', color: lin(2.2, 2.3, 2.25), desat: 0.5, roughness: 0.75, reflect: 0.05, macro: [0.15, 0.25, 0.4, 0.8] },
  rail_paint:    { tex: 'painted_metal', color: lin(10.0, 5.2, 0.6), desat: 1, roughness: 0.55 },
  stone_tile:    { tex: 'stone_tile', color: lin(1.25, 1.22, 1.2), desat: 0.25, roughness: 0.38, reflect: 0.35, macro: [0.1, 0.3, 0.2, 0.5] },
  marble:        { tex: 'marble', color: lin(1.2, 1.18, 1.15), desat: 0.3, roughness: 0.18, reflect: 0.55, macro: [0.08, 0.25, 0.2, 0.3] },
  shutter:       { tex: 'shutter', color: lin(1.5, 1.5, 1.5), desat: 0.4, roughness: 0.55, metalness: 0.6 },
  locker:        { tex: 'painted_metal', color: lin(2.2, 2.6, 3.0), desat: 0.6, roughness: 0.6 },
  stall:         { tex: 'plastic', color: lin(0.58, 0.55, 0.5), roughness: 0.5, reflect: 0.1 },
  mall_wall:     { tex: 'paint', color: lin(1.5, 1.44, 1.34), desat: 0.7, roughness: 0.8, macro: [0.1, 0.12, 0.4, 0.3] },
  lobby_wall:    { tex: 'paint', color: lin(1.30, 1.22, 1.10), desat: 0.6, roughness: 0.7, macro: [0.1, 0.12, 0.4, 0.3] },
  counter:       { tex: 'stone_tile', color: lin(0.9, 0.88, 0.85), desat: 0.5, roughness: 0.3, reflect: 0.3 },
  wood_panel:    { tex: 'wood', color: lin(0.85, 0.72, 0.58), roughness: 0.6, reflect: 0.08 },
  garage_paint:  { tex: 'concrete_wall', color: lin(1.6, 1.6, 1.5), desat: 0.8, roughness: 0.9, macro: [0.2, 0.1, 0.2, 0.9] },
  yellow_paint:  { tex: 'painted_metal', color: lin(11.0, 7.5, 0.8), desat: 1, roughness: 0.7 },
  rubber:        { color: lin(0.03, 0.03, 0.03), roughness: 0.9 },
  vending_body:  { tex: 'painted_metal', color: lin(6.5, 1.1, 0.9), desat: 1, roughness: 0.45 },
  fridge:        { tex: 'plastic', color: lin(1.15, 1.13, 1.08), roughness: 0.4, reflect: 0.08 },
  counter_lam:   { tex: 'plastic', color: lin(0.62, 0.58, 0.5), roughness: 0.55, reflect: 0.12, dust: 0.3 },
  cabinet_wood:  { tex: 'wood', color: lin(0.9, 0.82, 0.7), roughness: 0.7 },
};

/** Linear average albedo used for light bounce in the baker. */
export function bakeAlbedo(key, manifest) {
  const d = MATS[key];
  if (!d) return [0.5, 0.5, 0.5];
  if (d.metalness && d.metalness > 0.5) return d.color.map((c) => c * 0.15); // metals barely bounce diffuse
  if (!d.tex) return d.color.slice();
  const t = manifest.textures[d.tex];
  const avg = t ? t.avgAlbedo : [0.4, 0.4, 0.4];
  const l = 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2];
  const ds = d.desat || 0;
  return avg.map((a, i) => Math.min(0.92, (a * (1 - ds) + l * ds) * d.color[i]));
}
