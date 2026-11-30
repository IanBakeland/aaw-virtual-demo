# AGENTS.md — working on the Data Web installation demo

Instructions for any coding agent (Claude Code, Codex, …) working in this folder. The task and milestones live in [plan.md](plan.md); read it first and work through it in order.

## What this is

A Three.js/WebGL GPU particle prototype for an architectural installation at ARCHITECT@WORK Kortrijk 2027 (student project). Architectural material data becomes a living particle system on **screens in a black corridor (40 m)**: four 85" TVs on the exit wall (Wall 2), a pair side by side in each half, with a mirror opposite each on Wall 1, an LED **portal** across one end and an **interactive screen** across the other (both showing the material wall, a TouchDesigner port); two long white **LED lines** in the floor along the zebra crossing, the entrance side broken at the entrance; the corridor itself is dark (skylight covered, tube lights off). The middle (entrance + emergency exit) and both ends stay free. Simulated in one 3D scene (see README, branch `feature/portal-led-corridor`). Priority: convincing visuals and reliable interaction over technical complexity.

## Run

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000` (ES modules don't load from `file://`). `?n=256` for slower machines (default `n=448` → ~200k particles).
Live tuning from the console: `dataWeb.uniforms.uFlow.value = 1`, `dataWeb.CFG`.

## Hard constraints

- **Stack is fixed**: plain ES modules, `three@0.160.0` via the importmap in `index.html`, `GPUComputationRenderer`, Web Audio, WebXR through three's own `renderer.xr`. No npm, no bundler, no framework, no backend, no WebGPU, no other engine.
- **Never** replace the GPU simulation with DOM elements, CSS animations or CPU per-particle loops.
- **Mouse must always work** without sound. Audio blocked or a GPU feature missing → short message in `#msg`, everything else keeps running.
- **Don't remove existing features** (sound, collective memory, the material wall) unless they're replaced by something that does the same job. Understand first. (Hand tracking, the controls panel, the corridor-screen reveal, the portal card, the portal building itself, the echo, and the touch wall's cards and filters were removed on request.)
- **The material wall** (`wall.js`) is a port of the TouchDesigner project `AW_materiaalmuur.toe` (via its WebGPU version in `../ArchitectAtWork/ThreeToTouchDesigner`): keep its shader maths, names, salts and `CFG.td` defaults the same as there; port changes there the same way.
- **Data honesty**: only placeholder content, clearly marked as placeholder. (Exception: the material wall's product photos, from the client's TouchDesigner project: show only the photos, never the exhibitor names or claims about them.) Never invent real exhibitors, products, partnerships, certifications or sustainability claims. Only show fields that exist in the data.
- **No physical-world claims**: the floor is plain matte concrete (no reflection), the walls are hung with black curtains; nothing is projected on them and nothing is sensed there.
- Out of scope: projector calibration, foot tracking, LiDAR, multi-PC setups.

## File map

```
index.html        markup only (importmap, canvases, stats panel, hint)
css/style.css     all styles
js/main.js        entry: renderer, scene, GPU sim setup, interaction, material walls on their screens, overlay, UI, main loop
js/room.js        room: curtained walls, screens + mirrors, portal, skylight roof, zebra crossings, surfacePoint, pick, views + camera, edges, free zones
js/walk.js        first-person walking: keys, pointer lock, mouse look, collision areas
js/xr.js          VR (WebXR, Quest Browser): headset camera, hand rays + pinch, fingertips, teleport
js/wall.js        the material wall (TouchDesigner port): its own sim (one MRT pass), its image, touch slots; on the interactive screen + portal
photos/           the material wall's product photos (512 px)
js/touchwall.js   the call to touch on the interactive screen, in front of whoever stands within 3 m
quest-mirror.sh   live view of the Quest wearer's eye on the Mac, over USB or Wi-Fi (adb + ffplay)
manifest.webmanifest, sw.js, icons/   the installable Quest app: name + icon, offline cache (https only)
quest-app/        Quest app (APK) via Meta's Bubblewrap: build.sh, twa-manifest.json; keystore stays local
js/hand.js        procedural first-person hand, own scene, drawn in a second pass
js/surfaces.js    procedural PBR textures (plaster, ceiling panels, polished concrete) + world-space box UVs
js/materials.js   ALL material content + per-category params (colour, portal blocks, sound) — the only place data lives
js/leds.js        white LED lines in the floor along the zebra crossing (broken at the entrance): real light, mirror reflections
js/halls.js       the two exhibition halls at the ends: stands, bars, seminar room, daylight baked into vertex colours
js/ledwall.js     ledwall.html: the demo's particles filmed onto simulated LED walls at a chosen pixel pitch (not part of the playable demo)
js/config.js      CFG: every tuning value (counts, forces, radii, budgets)
js/shaders.js     all GLSL: velShader, posShader, points vertex/fragment (+ lines)
js/sound.js       Web Audio ambience (optional)
js/state.js       shared mutable state (view, nodes, hands)
js/utils.js       seeded rand/gauss, clamp, setMsg
```

## Conventions (match the existing code)

- Compact, readable JS; section headers as `// ─── Name ───────…`; short comments that explain *why*.
- Tuning numbers go in `CFG` (`config.js`), not inline. Material text/params go in `materials.js`, never in other files.
- GLSL lives in `shaders.js` as template strings with `/* glsl */`. Per-material uniform array sizes are injected via template (`pointsVertex(N)`); keep uniform arrays small (7 categories, ~33 materials).
- Deterministic layout: use `rand`/`gauss` from `utils.js` (seeded), not `Math.random`, for anything spatial.
- Shared state goes through `state.js`; avoid new globals beyond `window.dataWeb` (debug handle).
- Prefer extending existing functions (`updateHands`, `updateMemory`, `drawOverlay`, `updateWalls`) over parallel systems. New file only when a concern is clearly separate (e.g. `room.js`).
- Per-particle data: positions/velocities in GPU textures; static per-particle info in `DataTexture`s (`tHome`, planned `tMeta`). Read them in both sim and render shaders.
- Anything with `localStorage`: wrap in try/catch, must work without it.

## Visual direction

- **Colours:** Les Couleurs Le Corbusier (`LC` in materials.js), one colour per category per theme. Themes in `THEMES` (config.js): dark = noir d'ivoire (default), light = blanc ivoire; `T` toggles. No bloom/glow.
- Identity per category through **shape, density, motion, connections and sprite**, not just colour (see plan §4).
- The three surfaces must read as one continuous space; surfaces themselves near-invisible, particles define them.
- Must look good idle. No emoji, no decorative UI, no heavy glow/bloom or gradient soup, no long explanatory text. Labels small and purposeful.
- Presentation mode by default; stats/debug only behind `D`.

## Performance rules

- Measure before and after any visual change: fps from the stats panel (`I`) at default and `?n=256`. Write the numbers in your summary.
- Target ≥ 50 fps on a laptop at default. If lower: reduce `CFG.size`, line budget or sprite size before cutting features.
- No post-processing passes (bloom etc.) unless measured and clearly worth it. Lines via one `LineSegments` reading `tPos`, budget in `CFG`.
- Keep `dt` clamping in the main loop; check for NaN/explosions after several minutes idle.

## How to verify (required before saying something works)

Use the built-in browser on `http://localhost:8000`:

1. Page loads; read console messages — no errors.
2. Screenshot the default composition; check all three surfaces and the flow.
3. Exercise the feature you touched with real mouse input (move, click, keys).
4. Camera-denied path: deny the prompt, or stub `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied','NotAllowedError'))` then press `C` — message appears, mouse still works.
5. Resize the window (narrow + wide).
6. Note fps.

Never claim a feature works without having done this. If something could not be tested (e.g. real pointer lock without a real click), say so explicitly.

## Controls (keep in sync with README)

| Input | Action |
|---|---|
| click | walking: step in (pointer lock) · Esc releases |
| W A S D / arrows, Shift, Space | walk, run, jump (walking past the corridor screens carries their particles along with you, strongly) |
| mouse move | walking: look (hand points at the view's centre) · only the touch wall answers the hand |
| press within 3 m | interactive screen (touch wall): the material under the hand gathers into a product formation; let go: it dissolves · nothing from afar |
| portal | no interaction, only the particle system |
| E | emergency mode: white light, sound off |
| Tab / arrows, Enter | cycle / select materials by keyboard |
| I | stats panel + hand reach rings |
| R | reset memory, connections, selection |
| N | sound on/off |
| T | dark / light theme |
| V | view: walk, overview, portal, screen half 1, screen half 2, interactive screen, plan (free zones) |
| touchpad 2 fingers | swipe: turn camera · pinch: zoom |
| 0 | walking: back to the entrance · other views: reset camera |
| VR: point + pinch | press (only on the touch wall) · pinch on the floor and let go: step there |
| VR: fingertip on the interactive screen, or point + reach out within 3 m | touch: the material gathers under it |
| VR controllers | shown as hands · trigger (or grip) = press, also on the touch wall within 3 m · left stick walks (click in: run) · right stick turns smoothly |

## Definition of done (per milestone)

- Feature works in the browser per the checklist above, console clean, fps noted.
- `CFG` / `materials.js` hold any new tunables/data.
- `README.md` controls and file map updated if they changed.
- Milestone box ticked in `plan.md`, with a one-line note of anything left or unverified.
