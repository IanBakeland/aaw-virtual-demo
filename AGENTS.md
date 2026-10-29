# AGENTS.md — working on the Data Web installation demo

Instructions for any coding agent (Claude Code, Codex, …) working in this folder. The task and milestones live in [plan.md](plan.md); read it first and work through it in order.

## What this is

A Three.js/WebGL GPU particle prototype for an architectural installation at ARCHITECT@WORK Kortrijk 2027 (student project). Architectural material data becomes a living particle system on **two identical material walls facing each other (5 m apart) across a mirror floor**; touching one wall echoes directly opposite on the other. Simulated in one 3D scene. Priority: convincing visuals and reliable interaction over technical complexity.

## Run

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000` (ES modules don't load from `file://`). `?n=256` for slower machines (default `n=448` → ~200k particles).
Live tuning from the console: `dataWeb.uniforms.uFlow.value = 1`, `dataWeb.CFG`.

## Hard constraints

- **Stack is fixed**: plain ES modules, `three@0.160.0` via the importmap in `index.html`, `GPUComputationRenderer`, MediaPipe tasks-vision (lazy-loaded), Web Audio. No npm, no bundler, no framework, no backend, no WebGPU, no other engine.
- **Never** replace the GPU simulation with DOM elements, CSS animations or CPU per-particle loops.
- **Mouse must always work** without camera or sound. Camera denied / MediaPipe failing / audio blocked → short message in `#msg`, everything else keeps running.
- **Don't remove existing features** (hand tracking, mirror, debug preview, sound, collective memory, two-hand cards) unless they're replaced by something that does the same job. Understand first.
- **Data honesty**: only placeholder content, clearly marked as placeholder. Never invent real exhibitors, products, partnerships, certifications or sustainability claims. Only show fields that exist in the data.
- **No physical-world claims**: the floor is a physical mirror (simulated as a reflection); nothing is projected on it and nothing is sensed there.
- Out of scope: projector calibration, foot tracking, LiDAR, multi-PC setups.

## File map

```
index.html        markup only (importmap, canvases, panel)
css/style.css     all styles
js/main.js        entry: renderer, scene, GPU sim setup, interaction, cards, overlay, UI, main loop
js/room.js        room: walls (wall1/wall2), surfacePoint, pick (screen→wall, blockers when walking), views + camera, mirror floor, solid interior, edges
js/walk.js        first-person walking: keys, pointer lock, mouse look, collision areas
js/hand.js        procedural first-person hand, own scene, drawn in a second pass
js/surfaces.js    procedural PBR textures (plaster, ceiling panels, polished concrete) + world-space box UVs
js/materials.js   ALL material content + per-category DNA params — the only place data lives
js/reveal.js      material reveal on the long walls (slots, targets, queue, overlap)
js/shapes.js      material shape generators (one per category)
js/config.js      CFG: every tuning value (counts, forces, radii, budgets)
js/shaders.js     all GLSL: velShader, posShader, points vertex/fragment (+ lines)
js/tracking.js    MediaPipe hand tracking (optional)
js/sound.js       Web Audio ambience (optional)
js/swatch.js      generated placeholder images per material
js/state.js       shared mutable state (view, nodes, hands)
js/utils.js       seeded rand/gauss, clamp, setMsg
```

## Conventions (match the existing code)

- Compact, readable JS; section headers as `// ─── Name ───────…`; short comments that explain *why*.
- Tuning numbers go in `CFG` (`config.js`), not inline. Material text/params go in `materials.js`, never in other files.
- GLSL lives in `shaders.js` as template strings with `/* glsl */`. Per-material uniform array sizes are injected via template (`pointsVertex(N)`); keep uniform arrays small (7 categories, ~33 materials).
- Deterministic layout: use `rand`/`gauss` from `utils.js` (seeded), not `Math.random`, for anything spatial.
- Shared state goes through `state.js`; avoid new globals beyond `window.dataWeb` (debug handle).
- Prefer extending existing functions (`updateHands`, `updateCards`, `updateMemory`, `drawOverlay`) over parallel systems. New file only when a concern is clearly separate (e.g. `room.js`).
- Per-particle data: positions/velocities in GPU textures; static per-particle info in `DataTexture`s (`tHome`, planned `tMeta`). Read them in both sim and render shaders.
- Anything with `localStorage`: wrap in try/catch, must work without it.

## Visual direction

- **Colours:** Les Couleurs Le Corbusier (`LC` in materials.js), one colour per category per theme. Themes in `THEMES` (config.js): dark = noir d'ivoire (default), light = blanc ivoire; `T` toggles. No bloom/glow.
- Identity per category through **shape, density, motion, connections and sprite**, not just colour (see plan §4).
- The three surfaces must read as one continuous space; surfaces themselves near-invisible, particles define them.
- Must look good idle. No emoji, no decorative UI, no heavy glow/bloom or gradient soup, no long explanatory text. Labels small and purposeful.
- Presentation mode by default; stats/debug only behind `D`.

## Performance rules

- Measure before and after any visual change: fps from the debug panel (`D`) at default and `?n=256`. Write the numbers in your summary.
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

Never claim a feature works without having done this. If something could not be tested (e.g. real hand tracking without a camera), say so explicitly.

## Controls (keep in sync with README)

| Input | Action |
|---|---|
| click | walking: step in (pointer lock) · Esc releases |
| W A S D / arrows, Shift, Space | walk, run, jump (walking past moves nearby particles like a slight wind) |
| pressing (button / pinch) | gathers particles around the hand; pointing alone only stirs |
| mouse move | walking: look (hand points at the view's centre) · other views: disturb particles |
| hold 1 s (mouse / pinch / hand still) | long wall: reveal the nearest material in a stretch; stays while held + 15 s |
| click / pinch | monumental wall: open its card |
| Esc / click empty | close card |
| Tab / arrows, Enter | cycle / select materials by keyboard |
| C | hand tracking on/off |
| I | debug panel, camera preview, hand rings |
| M | mirror camera |
| R | reset memory, connections, selection |
| N | sound on/off |
| T | dark / light theme |
| V | view: walk, overview, Wall 1, Wall 2, both monumental walls straight on, plan from above |
| touchpad 2 fingers | swipe: turn camera · pinch: zoom |
| 0 | walking: back to the entrance · other views: reset camera |
| H | hide panel |

## Definition of done (per milestone)

- Feature works in the browser per the checklist above, console clean, fps noted.
- `CFG` / `materials.js` hold any new tunables/data.
- `README.md` controls and file map updated if they changed.
- Milestone box ticked in `plan.md`, with a one-line note of anything left or unverified.
