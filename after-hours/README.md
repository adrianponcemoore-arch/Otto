# AFTER HOURS

First-person psychological horror (Three.js + Vite + Rapier). Desktop (WASD/mouse, pointer lock) and iPhone Safari (touch).

## Run
```sh
cd after-hours
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/
```
Processed assets and baked lighting are committed, so `npm install && npm run dev` is enough.

## Tooling
- `npm run assets` — downloads CC0 textures/HDRIs (Poly Haven), encodes KTX2 (1K mobile / 2K desktop). Optional ambientCG plastic; optional Freesound CC0 audio with `FREESOUND_API_KEY` (licence verified via API).
- `npm run bake` — offline ray-traced lightmaps + irradiance probes for every module (`--fast` for previews).
- `npm run shots` — Playwright screenshot QA; `node scripts/playtest.mjs` — automated systems playtest.
- `node scripts/collision-scan.mjs` — finds solid-looking geometry you could walk through; `node scripts/reach-check.mjs` — checks every pickup / hiding spot is reachable.
- `scripts/make-voice.py` — re-renders the entity's opening monologue (`public/assets/voice/intro.mp3` + subtitle/envelope JSON) with Kokoro TTS + ffmpeg/rubberband (setup steps in the script header).

## Controls
WASD move · mouse look · Shift run · C/Ctrl crouch · F flashlight · E interact (tap = fast/loud, hold = slow/quiet, hold + drag = move door) · Space hold breath · Tab notes · Esc pause.
Touch: left stick (double-tap = run), drag right side to look, buttons for interact / breath / crouch / light.
Opening cutscene: Skip button, or Esc / Enter / Space. `?nointro` skips it entirely. The top-left line always says what to do next.

## Asset sources & licences
All third-party assets are CC0 1.0; the full per-asset list (site, id, URL, authors, use) is in `public/assets/manifest.json` → `sources`.
- Textures: Poly Haven — dirty_carpet, painted_plaster_wall, concrete_floor_worn_001, concrete_wall_008, concrete_wall_004, long_white_tiles, floor_tiles_08, terrazzo_tiles, old_linoleum_flooring_01, floor_tiles_02, marble_01, painted_metal_shutter, blue_metal_plate, poly_wool_herringbone, oak_veneer_01.
- HDRIs: Poly Haven — abandoned_factory_canteen_01, abandoned_tiled_room, garage, bank_vault, abandoned_parking (+ tonemapped backplate).
- Procedural (original, CC0): ceiling-tile surface; plastic (ambientCG Plastic018B was unreachable when assets were built).
- Audio: synthesised at runtime (`src/audio/synth.js`: modal-resonator footsteps per surface, stick-slip hinge creaks, door slams/latches, entity steps and growls, heartbeat, HVAC room tone). Freesound was unreachable from the build environment.
- Entity voice: generated with Kokoro-82M (Apache-2.0, voice `bm_george`) via kokoro-onnx, then pitched down and layered with ffmpeg; the rendered file is original to this project.

## Status / known issues
Working: all 9 zones with baked lighting, camera-simulation post stack, physics doors (tap / hold / drag), portals, looping stairwell, stretching corridor, entity AI + IK rig, fear, director scares, hiding + breath, keycards / notes / batteries, checkpoints, both endings. Opening cutscene with subtitles, objective hint, `node scripts/playtest.mjs` runs 14 system checks (incl. getting out from under a desk with a chair in the way, solid furniture, climbing stairs, and the cutscene).

Performance: rooms are culled by zone and distance, static props are batched per room by material, and keycaps / chair parts are simplified. Office (heaviest view) ≈ 430 draw calls on Low.

Not yet verified: frame rate on a physical iPhone (only tested in headless Chromium with software rendering).
