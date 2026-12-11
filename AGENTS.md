# AGENTS.md: working on the Data Web installation demo

Instructions for any coding agent (Claude Code, Codex, …) or developer working in this folder. What the demo
is and how it is built: [README.md](README.md). How it should look and behave: [DESIGN.md](DESIGN.md).
[docs/plan.md](docs/plan.md) is the historical planning log, for context only, not a task list.

## What this is

A Three.js/WebGL GPU particle prototype for an architectural installation at ARCHITECT@WORK Kortrijk 2027
(student project). Architectural material data becomes a living particle system on **screens in a black
corridor (40 m)**:
- four 85" TVs on the exit wall (Wall 2), a pair side by side in each half, with a mirror opposite each on Wall 1;
- an LED **portal** in the hall beyond one end, and an **interactive screen** (touch wall) in the hall beyond the
  other. Both show the *particle wall*, TouchWall's particle system (as do the TVs);
- two long white **LED lines** in the floor along the zebra crossing, broken at the entrance.

The corridor itself is dark (skylight covered, tube lights off). The middle (entrance + emergency exit) and
both ends stay free. It is all one 3D scene; you walk through it on a laptop or in VR.

**Priority:** convincing visuals and reliable interaction over technical complexity.

## Run and check

```sh
npm start                          # then open http://localhost:8000 (ES modules don't load from file://)
npm run check                      # static: modules parse, imports resolve, material data complete (seconds)
npm run smoke                      # real Chrome, real input: walk, touch, keys, views, resize, failure paths
```

`?wn=256` for slower machines (default 512 → 262k on the interactive screen; the TVs, the portal and the
materials scale with it); `?vr` to try the VR profile on a laptop.
Live tuning from the console: `dataWeb.uniforms.uFlow.value = 1`, `dataWeb.CFG`, `dataWeb.fps`.

## Hard constraints

- **The stack is fixed:** plain ES modules, `three@0.160.0` via the importmap in `index.html` (and
  `ledwall.html`, which must stay identical), float multiple render targets, Web Audio, and WebXR through three's
  own `renderer.xr`. No npm dependencies (`package.json` holds scripts only), no bundler, no framework, no backend,
  no WebGPU, no other engine. `tools/` may use Node's standard library only.
- **Never** replace the GPU simulation with DOM elements, CSS animations or CPU per-particle loops.
- **The mouse must always work without sound.** If audio is blocked or a GPU feature is missing, show a short
  message in `#msg` (`setMsg`) and keep everything else running.
- **Don't remove existing features** (sound, collective memory, the particle wall, emergency mode, VR) unless
  they're replaced by something that does the same job. Understand first.
  - Removed on request: the on-screen hand on desktop (VR hands stay), hand tracking by webcam, the controls panel, the corridor-screen reveal, the portal
    card, the portal building, the echo, the touch wall's cards and filters.
  - Collective memory currently never fills (see README, known issues): keep it, don't delete it as dead code.
- **The particle wall** (`js/sim/wall.js` + its GLSL in `shaders.js`, its logic in `js/sim/tw/`) is a WebGL port
  of `/Users/ian/Desktop/TouchWall` (itself a port of the TouchDesigner project `Particle_Web_Final.toe`), on
  the interactive screen, the portal and the four TVs. Keep its shader maths, names, salts and `CFG.tw` defaults
  the same as there, port changes there the same way, and never edit TouchWall itself from here.
  (It replaced the earlier `AW_materiaalmuur.toe` port and the corridor web, on request.)
- **Data honesty:** placeholder content only, clearly marked as placeholder.
  - Exception: the particle wall's library (`photos/`, from TouchWall: product photos and product names).
    Show it as TouchWall does, never exhibitor claims about it.
  - Never invent real exhibitors, products, partnerships, certifications or sustainability claims. Only show
    fields that exist in the data.
- **No physical-world claims:** the floor is plain matte concrete (no reflection) and the walls are hung with
  black curtains. Nothing is projected on them and nothing is sensed there.
- **Never commit** `quest-app/android.keystore`, `quest-app/keystore.env` (signing secrets, gitignored) or
  `.claude/` local settings.
- **Out of scope:** projector calibration, foot tracking, LiDAR, multi-PC setups.

## Architecture in one paragraph

`js/main.js` builds the scene from factory modules, routes input to the hands and runs `frame()`:
move (walk/VR) → lights → camera → hands → touch call → simulations (`web.update`, `updateWalls`, with
`renderer.xr` off) → render → sound → hint/overlay → stats. Each module exports a
`createX(...)` that returns an object with `update()`. Shared mutable state (`player`, `hands`, `nodes`) lives
in `state.js`, every tuning number in `CFG` (`config.js`), and all material content in `materials.js`.
`window.dataWeb` is the only global: it's the debug handle, used by `ledwall.js` and the tests, so keep its
fields (`CFG, uniforms, player, leds, scene, renderer, camera, fps, touchWall, portalWall`).

## File map

```
index.html            markup only: importmap, canvases, #msg, view label, hint
ledwall.html          experiment page (LED pixel pitch), not part of the demo; imports main.js
css/style.css         all styles
js/main.js            entry: renderer, scene assembly, material walls on their screens, input → hands, keys,
                      views, emergency, theme, overlay, frame loop
js/config.js          CFG (every tuning value, VR profile) + THEMES
js/materials.js       ALL material content: LC palette, categories (colour, bell), placeholder items, PHOTOS
js/state.js           shared state: player, hands, nodes
js/utils.js           seeded rand/gauss, mulberry32, clamp, setMsg
js/sound.js           Web Audio ambience and bells (optional, N)
js/sim/web.js         corridor TVs: the particle wall over the four TVs, mirror copies, walker's wake, memory
js/sim/wall.js        the particle wall (TouchWall port): web + material sims (MRT), words, composite, bloom
js/sim/tw/            TouchWall's JS logic, copied: library/csv, photos (textures), materials, links, words,
                      touch (slots), network (which material per hand, hand-data texture)
js/sim/shaders.js     all GLSL (/* glsl */ template strings; TouchWall's WGSL translated)
js/scene/room.js      corridor geometry, screens, mirrors, portal, surfacePoint, pick/pickRay, VIEWS + camera, free zones
js/scene/surfaces.js  procedural PBR textures + world-space box UVs
js/scene/halls.js     the two exhibition halls (floor plan, light baked into vertex colours)
js/scene/leds.js      the LED lines in the floor: real light, mirror reflections
js/scene/lights.js    fill, daylight, ceiling light pool (hidden while dark), screen area lights, portal, bounce
js/interaction/walk.js       first-person walking: keys, pointer lock, mouse look, collision
js/interaction/xr.js         VR (WebXR, Quest Browser): headset camera, hand rays + pinch, fingertips, controllers, teleport
js/interaction/hand.js       procedural hand for the VR controllers (xr.js)
js/interaction/touchwall.js  the call to touch on the interactive screen, for whoever stands within 3 m
js/experiments/ledwall.js    script of ledwall.html
photos/               TouchWall's library: photos, cutout/, depth/, photos/groups/concepts/colors.csv
manifest.webmanifest, sw.js, icons/   installable app, offline cache (https only)
quest-app/            Quest app (APK) via Meta's Bubblewrap; keystore stays local
quest-mirror.sh       the Quest wearer's view on the Mac (adb + ffplay); keep it at the root (a Desktop shortcut points here)
package.json          npm scripts only: start, check, smoke (no dependencies)
tools/serve.mjs       dev server (localhost only, no cache, never serves quest-app/ or dotfiles)
tools/check.mjs       static checks · tools/smoke.mjs  browser smoke test
docs/                 plan.md (historical log), refactor-2026-12.md (audit + measurements)
```

## Conventions (match the existing code)

- Compact, readable JS. Section headers look like `// ─── Name ───────…`. Short comments explain *why*.
- Tuning numbers go in `CFG` (`config.js`), not inline. Material text and parameters go in `materials.js`,
  never in other files. Colours go in `LC`/`THEMES`.
- GLSL lives in `js/sim/shaders.js` as template strings marked `/* glsl */`. Per-material array sizes are
  injected via the template (`pointsVertex(N)`). Keep uniform arrays small (7 categories); per-spot data goes
  in a `DataTexture` (`tNodes`).
- Deterministic layout: use `rand`/`gauss` from `utils.js` (seeded) for anything spatial, never `Math.random`.
- Shared state goes through `state.js`. Avoid new globals beyond `window.dataWeb`.
- Prefer extending what exists (`updateHands`, `web.update`, `lights.update`, `updateWalls`, `drawOverlay`)
  over parallel systems. Add a new file only for a clearly separate concern, in the folder it belongs to:
  `sim/`, `scene/`, `interaction/`.
- Anything with `localStorage` must be wrapped in try/catch and work without it.

## Visual direction (details: DESIGN.md)

- **Colours:** Les Couleurs Le Corbusier (`LC`), one colour per category per theme. Dark (noir d'ivoire) is
  the default and **T** toggles. Bloom and glow only as TouchWall has them (the particle wall).
- Give each category its identity through shape, density, motion, connections and sound, not colour alone.
- Surfaces stay near-invisible: the particles define the space.
- It must look good idle. No emoji, no decorative UI, no gradient soup, no long explanatory text. Labels are
  small and purposeful.
- Presentation mode is the default. Stats and debug only appear behind **I**.

## Performance rules

- Measure before and after any visual change: fps per view at default and at `?wn=256`. Write the numbers in
  your summary. The stats panel (**I**) is smoothed and noisy: count frames over a few seconds instead (see
  `docs/refactor-2026-12.md`).
- Target ≥ 50 fps on a laptop at default. The frame cost is lit pixels × lights, not particle count: every
  light in the scene costs every lit pixel *even at intensity 0*, so hide lights that are dark
  (`visible = false`) and budget them (`ledLightEvery`, `screenLight`, `ceilingLights`). After that come
  `CFG.maxPixelRatio`, then `CFG.size`, before cutting features.
- Changing the number of visible lights recompiles every lit material. If a light set switches at runtime,
  precompile it (see `lightPool.precompile` in `lights.js`).
- No post-processing passes unless measured and clearly worth it.
- Keep the `dt` clamping in the main loop. Check for NaN/explosions after several minutes idle.

## How to verify (required before saying something works)

1. `npm run check`: must pass.
2. `npm run smoke` (with `npm start` running): must pass. It covers loading, walking, the touch wall
   (walking and straight on), keys, views, resize and the failure paths.
3. In the browser on `http://localhost:8000`, look at what you changed: a screenshot of the default
   composition, then the feature with real mouse and keys, in both themes if visual, and the console.
4. Fps per view (see above), and after a few minutes idle.
5. VR changes: a simulated XR session at least; say so if not tried on a Quest.

Never claim a feature works without having done this. If something couldn't be tested (real pointer lock
needs a real click; VR fps needs the headset), say so explicitly.

## Controls (keep in sync with README)

| Input | Action |
|---|---|
| click | walking: step in (pointer lock) · Esc releases |
| W A S D / arrows, Shift, Space | walk, run, jump (walking past the TVs sweeps their particles along) |
| mouse move | walking: look (you point at the view's centre) · right-drag where pointer lock is refused |
| press within 3 m | interactive screen (touch wall): the material under the hand is built from particles (two hands: a bridge between them); let go: it dissolves · nothing from afar |
| portal | no interaction, only the particle system |
| V | view: walk, overview, portal, screen half 1, screen half 2, interactive screen, plan (free zones) |
| touchpad 2 fingers / wheel | other views: swipe turns the camera, pinch zooms |
| 0 | walking: back to the entrance · other views: reset camera |
| E | emergency mode: white light, screens dimmed, sound off |
| N | sound on/off |
| T | dark / light theme |
| I | stats panel + hand reach rings |
| R | reset collective memory |
| VR: point + pinch | press (only on the touch wall) · pinch on the floor and let go: step there |
| VR: fingertip on the interactive screen, or point + reach out within 3 m | touch: the material gathers under it |
| VR controllers | shown as hands · trigger (or grip) = press, also on the touch wall within 3 m · left stick walks (click in: run) · right stick turns smoothly |

## Definition of done

- The feature works in the browser per the checklist above, the console is clean, fps is noted.
- `CFG` / `materials.js` hold any new tunables and data.
- README (controls, structure) and this file are updated if they changed.
- Small, conventional commits (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`), each one verified.
