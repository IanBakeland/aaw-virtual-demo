# Plan — Data Web → A@W Kortrijk 2027 installation demo

> **Historical planning log (kept as a record of the process).** This was the working plan from 2026-10-29 to
> 2026-11-30: the concept changes, milestones and what was tested when. Much of it is superseded (the mirror
> floor, projection, material DNA, cards). What the demo *is* today is in the [README](../README.md); how to work
> on it is in [AGENTS.md](../AGENTS.md); the December 2026 refactor is in [refactor-2026-12.md](refactor-2026-12.md).

Goal: turn the existing *Data Web · A@W arrival* prototype into one convincing, interactive demo in which
architectural material data becomes a living particle system on **two identical material walls that face each other across a mirror floor**.

> **Concept change (2026-10-29, user decision):** both walls are the same and work the same: each can be used by its own visitor. What happens on one wall echoes directly opposite on the other. The floor is a real mirror (no projection) that doubles both walls. This replaces the earlier Wall 1 → floor → Wall 2 flow and the Wall 2 structure; sections below are updated, superseded parts are marked.

> Architecture is not just made from materials. It emerges from the relationships between materials, space and the people moving through it.

> **Concept change (2026-11-11, branch `feature/portal-led-corridor`):** after the site visit and the teacher's feedback the corridor is 40 m and all black (no projection: black doesn't reflect, visitors cast shadows, too expensive). The web lives on 4 screens (2 pairs, mirrors either side), an LED portal at one end (builds itself out of a material as you walk up, colours the LED dashes near it) and a 7 × 3 m interactive screen at the other (cards). LED dashes in the floor along the zebra crossing carry the materials' colours, and around a chosen material take its colour; the middle (entrance + emergency exit with strip curtain) and both ends stay free; `E` = emergency mode. As on site (photo): black velvet curtains on the walls, a matte concrete floor (no reflection) with a zebra crossing down the whole corridor, a barrel-vault skylight roof (covered for the event: the corridor is dark, tube lights off except in an emergency) with white steel beams, 5 m high. Details in the README. Superseded below: the 84 m projected walls, the mirror floor as a projection surface, the far monumental wall.
>
> **Portal touchable (2026-11-13):** the hand works on the portal's inside as it did on the monumental wall: `pick()` hits the arch (`hitArch` in room.js, inside faces only), pressing gathers the particles (tight swarm), clicking a material opens its card and the portal builds itself out of it. Verified: syntax + ray/arch self-check in Node. Walking up no longer builds it (`archNear` removed): only a material chosen on it or on the interactive screen does, while the card is held + `archEcho` s. Not verified in the browser (extension not connected): visuals, fps, real mouse input.

Working rules for whoever implements this: see [AGENTS.md](../AGENTS.md).

---

## 1. Where we start (current prototype)

| Part | File | What it does today | Keep / change |
|---|---|---|---|
| Scene + main loop | `js/main.js` | Perspective camera at z=10 looking at **one flat cloud** (plane z≈0). Builds `nodes` (one per material) and `links` (2 nearest neighbours). | **Change**: becomes a 3-surface room. |
| GPU sim | `js/shaders.js` (`velShader`, `posShader`) | GPUComputationRenderer, ~200k particles (`?n=` to scale). Rest shape = home texture + slow "fold" noise + curl turbulence. Hands stir & pick up particles (attach/orbit). | **Keep**, extend with roles + per-category behaviour. |
| Rendering | `js/shaders.js` (`pointsVertex/Fragment`) | Round soft points, colour per category, fake light from velocity, fog, memory glow. | **Extend**: per-category sprite shape/size/alpha. |
| Data | `js/materials.js` | 7 categories × 4–6 items as `[name, desc, image]` arrays, `PARTNER = 'Partner TBC'`. | **Restructure** into objects with properties + DNA params. |
| Interaction | `main.js` `updateHands`, `updateCards` | Mouse = hand 0 on plane z=0; hold mouse / pinch opens nearest material card (one card per hand), leader line on overlay canvas. | **Change**: raycast onto surfaces, click-to-select, connect. |
| Memory | `main.js` `updateMemory` | `node.mem` grows while a hand is near; opening adds 0.15; `R` resets. | **Keep**, add connections + visible traces. |
| Hand tracking | `js/tracking.js` | MediaPipe HandLandmarker, lazy-loaded, 2 hands, pinch, mirror. Errors shown in `#msg`. | **Keep**, feed into the same raycast as the mouse. |
| Sound | `js/sound.js` | Web Audio pad + per-hand air/tone + chime, spatial (HRTF). | **Keep**, update `toAudio` for room coords. |
| Swatches | `js/swatch.js` | Generated placeholder image per category. | **Keep**. |
| UI | `index.html`, `css/style.css` | Debug-ish panel with stats + key list always visible, hint text. | **Change**: clean presentation mode, panel only in debug. |
| — | `materials-data.js` (root) | Empty file, not imported anywhere. | Delete. |

Stack stays: plain ES modules, `three@0.160.0` via importmap/CDN, no build step, `python3 -m http.server`.

---

## 2. Target composition

One 3D room in real proportions: **two walls facing each other, 4 m apart, a mirror floor between them**. The walls are the screens: particles lie flat on them, as they would when projected.

```
   Wall 1 (x = −2 m)          mirror floor 4 × 84 m        Wall 2 (x = +2 m)
   all 33 materials     ◀── echo, directly opposite ──▶   the same 33 materials
   (visitor A)              reflects both walls           (visitor B)
                 ▲ viewer stands in the open end, looks down the room
```

- **Twin walls:** every material sits at the same spot on both walls (`node.twin`). Each wall is fully usable on its own (stir, grab, open a card).
- **Echo:** a hand on one wall is mirrored to the same spot on the other wall (`uEcho`, a beat behind). There it only pushes (rings of light + a softer stir), never grabs, so the other visitor keeps control. The touched material also glows in its twin (`CFG.echo`, `CFG.echoRipple`).
- **Mirror floor:** in the installation a physical mirror (foil/panels), nothing projected on it. In the demo: the particles drawn upside down and dimmer (`CFG.reflection`), only inside the floor's footprint (stencil mask). The mouse ignores the floor.
- **Layout after the A@W floor plan** (2026-10-29): the long corridor with projections on both long walls, the entrance joining it from one side in the middle (T-shape), and both ends open with a **monumental wall** across each end: max 7 × 3 m (`endWallW`, `endWallH`), the two 90 m apart, facing each other, `endGap` 3 m from the corridor ends → corridor `wallL` 84 m. The monumental walls carry the same projection (one full set of the 7 categories each, twins of each other) and echo each other across the 90 m. `V` includes a **Plan** view from above to compare with the floor plan.
- **Entrance** (2026-10-29): a side corridor joins the middle of Wall 1 at right angles (`entranceW` 2.5 m, `entranceL` 6 m). Its walls are plain (outline only, nothing projected); Wall 1 becomes two screens around the opening (3 categories left, 4 right; twins on Wall 2 at the same spots, so Wall 2 is free opposite the entrance). Particles are hidden in the opening and the mouse ignores it.
- **Repeating materials** along the corridor: a full set of the 7 categories every ~`setLength` 12 m, each set in its own seeded shuffled order and slightly off the regular spacing (`spotJitter`) so no pattern shows (3 sets per half of Wall 1 around the entrance; twins on Wall 2) → 462 material spots in total. Per-spot state (memory, glow, category) lives in a small texture (`tNodes`), so the count can grow.
- Size in `CFG` (metres): `gap` 4 (narrowed from 5, 2026-10-29), `wallL` 84 (90 m between the monumental walls), `wallH` 3.5; `unitsPerMetre` 2 converts to world units (the particle tuning is in world units).
- Particles are constrained to their wall in the simulation (`onWall` in shaders.js; the wall follows from the side of the room their home is on): velocity along the wall only, position snapped onto it. Anything outside a wall fades out at the edge, like a projection boundary.
- Surfaces themselves: hairline outlines of the two walls and the floor's open ends. The particles define the space.
- Camera (overview): standing at the near open end, between the corridor and the near monumental wall, looking down the 84 m corridor (vanishing point), fov 55°. Touchpad orbit/zoom turns around a point 15 m ahead (`0` resets).
- Views (`V`, `VIEWS` in room.js): overview → Wall 1 → Wall 2 → End wall (far) → End wall (near) → Plan, each wall straight on (= what its projector shows). Camera glides between them; the other wall fades out and the mouse only hits the viewed wall. Small view label bottom left.
- Background & colours: **Les Couleurs Le Corbusier** palette (`LC`, taken from data-web-prototype222, 2026-10-29), one colour per category per theme. Two themes (`THEMES` in config.js, `T` toggles, `?theme=light`): dark = noir d'ivoire `#2c2c34 → #141418` (default; projection: dark = no light), light = blanc ivoire `#f4efe0 → #ddd5c0`. Particle shading per theme: shadows sink toward the background (`shadowMix`), lit side `boost`, highlights blanc ivoire. Output in sRGB (`colorspace_fragment`). No glow/bloom.

Shared helpers in `js/room.js`: `SURF` (wall1, wall2 with origin, axes, normal), `surfacePoint(surface, a, b)`, `pick(ndcX, ndcY, lift)` (screen → wall, null on the floor), `floorMask()`. Everything (particle homes, mouse, hands, sound) uses these.

---

## Branch `feature/first-person-exploration` (2026-10-29)

Walk through the space in first person, with everything else unchanged. **Walk** is a new default view (`room.js`); `walk.js` handles W A S D, pointer lock (Esc releases), mouse look and collision (union of walkable areas: corridor, entrance corridor, end zones up to the monumental walls; 35 cm body radius; per-axis so you slide along walls). Eye height 1.65 m, walk 2.5 m/s, run 5 m/s, Space jumps ≈0.5 m (gravity 9.8 m/s², from the ground only; tested: 2.51 / 5.01 m/s, 0.47 m, 0.63 s in the air). The room is solid now (`roomSolids()`: walls behind the projection with polygon offset, ceilings over both corridors, plain floors outside the mirror; Lambert + hemisphere light + fog), shown when inside (walk, overview); the other views keep their open look. The mouse remains hand 0 through `pick()` (aimed at the view's centre when locked; reach 3.2 m; entrance walls and ceilings block it), so all interactions are the existing ones. `hand.js`: procedural hand in its own pass (idle / point with the material's name / press). Keys moved: sound S→N, debug D→I.
- Tested in the browser: walking (1.5 m/s, eye 1.65 m), all collision limits (Wall 2, entrance walls, entrance end, monumental wall, around a corridor end), sliding along a wall, hand pointing + label in reach, out of reach at 4.7 m, hold-to-reveal and a monumental-wall card in first person, echo, all views (solid only inside), 1280×720 and 420×800, 72–80 fps walking. Not tested: real pointer lock (needs a real click; simulated clicks are refused, so the fallback path was what ran), real hand tracking.

### Realism pass (same branch, 2026-10-29)

Walls, ceiling and floor became physical materials while staying black: procedural PBR textures (`surfaces.js`; matte plaster walls, panelled ceiling with seams and beams, polished concrete floor), `MeshStandardMaterial` with world-scale UVs; 8 coloured point lights following the nearest material clouds (the projection lights the room); floor reflections of the particles made soft, additive, roughness-dependent and energy-conserving. Tested in first person: grain visible where light grazes the wall, panels and seams on the ceiling, soft reflections and moving highlights on the floor, walking and reveal intact, 61–67 fps walking. Not done: cast shadows, reflections of the walls/ceiling.

Tweak: the wind is stronger and wider (`CFG.wind` 1.1, reach 3 m) and a reveal stays 15 s after letting go (`revealHold`). Interaction tweak: particles only gather around the hand while pressing (uHand.w = 2), pointing only stirs; walking past a wall blows a slight wind along your movement (uWalker/uWalkerVel in velShader, `CFG.wind` 0.35, reach 2.2 m).

Removed on request: hand tracking (`tracking.js`, MediaPipe, camera preview, keys C/M, the still-hand hold) and the controls panel (buttons, key list, H); developer stats only behind `I`; one hand (the mouse).

Visibility pass (same day): walls were still nearly pure black (≈2.5 % reflectance, texture only in normals, light only near particles, no tone mapping). Now dark charcoal colours with stronger variation, AO maps, recessed ceiling lights as wall-washers (6 lit around the view), a warm bounce fill for the ceiling, ACES tone mapping on the room only, 6 particle lights; render resolution capped at 1.5× for performance. Tested in first person: plaster grain and pits visible up close and along the corridor, scallops on the walls, panels/seams/beams/fixtures on the ceiling, floor pools and soft reflections; 55–62 fps walking. Later: the ceiling lights moved from two staggered rows along the walls to one row down the middle, aimed straight down (52 fps in the pane at 1280×720). The 6 coloured particle lights were removed on request (they read as extra lights on the wall when clicking a material).

## Branch `material-reveal` (2026-10-29)

Everything as on `main`, plus: **holding on a long wall turns that stretch into the nearest material** (the Option C shapes and material DNA, `js/shapes.js`). Hold for `revealDwell` 1 s (mouse button, pinch, or a tracked hand held still; a ring around the hand fills up), and about 6 m of wall around the hand becomes e.g. *Cork*: wood grain with knots and growth rings, its name small at the top. It stays while held and `revealHold` 5 s after letting go, then dissolves; holding it again brings it back.
- **Transition:** a gentle swirl around the hand that loosens the cloud, lights it a little and lets it settle into the material (and the reverse when dissolving), `revealIn`/`revealOut` 2.2 s. On the long walls pressing doesn't pull particles into a tight swarm (that pinch effect stays for the monumental walls), so a short click shows nothing.
- **Information lives on the monumental walls:** a long-wall selection opens no card; instead the material beckons (pulsing glow) on both monumental walls, where selecting it opens its card.
- **Several visitors** (`js/reveal.js`): up to 8 reveals at once, one slot each. Each particle has at most one target (texture `tTarget`). Overlapping reveals split the particles between them (the materials intertwine: e.g. a brass truss running through cork grain) and tint toward each other. When all slots are busy the oldest dissolves first and the newest waits ≤ 2.2 s; with more than four waiting the oldest requests are dropped. Re-selecting the same material in the same place extends it.
- **Tested in the browser:** hold timing (0.45 s click: nothing · 1.4 s: starts · held 7 s: stays · 5 s after release: dissolves), single reveal (cork), two overlapping (cork + brushed brass), 12 selections in 1.5 s (no errors, ~7 ms per selection), beacon on the far monumental wall. fps 71 with 8 reveals vs 77 without; short dip during a burst of selections. Not tested: real simultaneous hands (no camera).

## 3. Particles

Two kinds, on all four walls (half per side, via the twin nodes): **formations** (cloud around a material, spread wider along the wall than up so neighbours overlap) and **bridges** (`CFG.filamentShare` 40%, wide filaments from each material to its *partner*: the nearest material of another category on the same wall). Stirred by visitors and echoes, they spring back.

**Blending (2026-10-29):** a particle's colour is mixed between its own category and its partner's by where it currently is along the line between the two (`pointsVertex`, node texture row 1 = positions). Bridges show a gradient, overlapping clouds mix, and stirring particles toward a neighbour changes their colour live.

**Density:** default `?n=640` ≈ 410k particles (68–77 fps measured in the browser pane on this Mac with the mirror on); `?n=448` ≈ 200k for slower machines. Point size is capped near the camera (grain, not blobs).

*Superseded 2026-10-29:* travellers (Wall 1 → floor → Wall 2), the Wall 2 structure frame and its build cycle, and the `tMeta` texture were removed with the concept change.

All counts come from `CFG`; total stays at `CFG.size²` (default 448² ≈ 200k, `?n=256` fallback). Measure fps before raising anything.

---

## 4. Material DNA (per category)

Defined as data in `materials.js` (`dna: {...}`), uploaded as uniform arrays (`uDNA[7]` vec4s) + used on the CPU when generating rest shapes. Identity comes from **shape + motion + density + sprite**, not just colour.

| Category | Rest shape (CPU, Wall 1) | Motion (velShader) | Sprite (fragment) | Connections |
|---|---|---|---|---|
| Stone & Ceramics | Dense, positions snapped to a jittered crystal lattice, 1–2 fracture planes (gaps) | Stiff spring, very low turbulence, slow settle | Small hard squares/facets | Few, short |
| Wood | Elongated along a fibre direction (anisotropic gaussian, curved grain lines) | Advection along the fibre tangent, gentle flow | Stretched along velocity | Parallel fibre lines |
| Metal | Sharp planar shards / straight bars | Directional drift on axes, snappy return, low noise | Tiny bright crisp points, high contrast | Strong, straight, long |
| Glass & Light | Sparse, thin shell / planes | Slow drift, long trails | Low alpha, larger, ring/lens shape | Delicate, faint |
| Textile & Acoustics | Woven warp/weft grid on a curved sheet | Sine-wave travelling through the weave | Soft round | Woven grid lines |
| Bio-based | Branching (random L-system / space colonisation, generated once) | Growth: alpha/size by branch depth vs `uTime`, breathing | Soft, irregular size | Along branches |
| Surfaces & Tech | Modular tiles, rectangular modules | Quantised / stepped motion, precise | Squares | Network grid, orthogonal |

Rest shapes are generated once on the CPU (same seeded `rand`), so cost is load-time only.

---

## 5. Connections & lines

One `THREE.LineSegments` layer whose vertices store **particle refs** (uv into the position texture) instead of positions; its vertex shader samples `tPos` like the points do. This draws lines between moving particles at a fixed cost.

- Precomputed pairs: nearby particles within a formation (category-dependent count) and along filaments, on both walls.
- Fade a segment by its current length (pass the other end's ref as a second attribute) so stretched lines vanish when disturbed instead of streaking.
- Budget: ≤ ~30k segments total (`CFG.lineBudget`); measure.
- Visitor-made connections (§6C): a reserved pool of segment/particle slots re-targeted at runtime (uniform array `uConn[MAX_CONN]` of material-index pairs).

---

## 6. Interaction

Mouse and hand both produce a screen point → `raycastSurfaces` → a world point on the hit surface → `hands[i].pos`. One code path for both.

**A. Explore** — hover near a formation: existing stir + slight attraction/brightening. Click (mouse) or pinch (hand): select nearest material within `pickDist` → card opens next to it with leader line, formation pulses (`uSelected`), and its twin on the opposite wall pulses with it. Close: `Esc`, click empty space, or click the card's close control → system eases back.

Card content: category, name, short description, properties list, optional sustainability note, exhibitor (shows "Placeholder data" when not real), image/swatch. Smaller, integrated typography; no dashboard.

**B. Disturb** — keep the existing velocity-based stir; tune so formations bend and scatter visibly and re-form in ~3–5 s; the echo opposite stays clearly weaker than the touch itself. Attach/orbit behaviour stays for pinch.

**C. Connect** — selecting material B while A is (or was within ~6 s) selected creates connection A↔B: a filament forms between both formations on that wall, and the same connection echoes (fainter) between the twins on the opposite wall. Keyboard: `Tab`/arrows to cycle materials, `Enter` to select, so it also works without a mouse.

**D. Collective memory** — keep `node.mem`; add `connections[]` with a strength that slowly decays to a visible floor. Explored formations keep a subtle trace (slightly denser/brighter, a few persistent lines). `R` (and a small reset control) clears memory, connections, selection → initial state. Optional `localStorage` persistence across reloads (wrapped in try/catch).

**E. Hand tracking** — unchanged behaviour, opt-in via button/`C`. Denied camera / no WebGL model / offline → short message, mouse keeps working. Pinch = select.

---

## 7. Presentation mode

- Default: no panel, no stats, no key list. Small low-contrast controls in a corner: sound, hand tracking, reset. Short initial hint that fades after first movement (keep current behaviour, reword).
- `D` = debug: existing panel with stats (fps, particles, hands, memory), camera preview, hand rings.
- Startup: particles fade/condense in over ~2 s instead of popping.
- Idle: the system must look good with nobody interacting (formations keep folding; the mirror floor doubles everything).
- No emoji, no heavy glows/gradients, legible labels, subtle category labels on Wall 1 only near formations (or on hover).

---

## 8. Milestones (in priority order)

Each milestone ends with: page loads, console clean, fps noted, screenshot checked.

**P1 — Core visual**
- [x] **M0 Baseline** — serve, open, record fps at default and `?n=256`, note console errors. Delete empty `materials-data.js`.
  - Done 2026-10-29: console clean, 120 fps at default (201k) and `?n=256` (66k), but that is the display's vsync cap, so it doesn't measure headroom. Check on the demo laptop. One blank first load seen once in the WebKit pane (sim ran, nothing drawn); not reproduced in later loads.
- [x] **M1 Room** — `js/room.js` (surfaces, mapping, raycast), new camera framing + resize fit, faint surface edges. Existing cloud re-homed onto Wall 1. Dark ground + particle shading retune.
  - Done 2026-10-29 (revised same day: corner room → facing walls 5 m apart, particles flat on the surfaces, corridor camera; see §2), mouse + hands + sound go through `pick()` / room coords (raycast pulled forward from M5 because the old z=0 mapping broke). Tested: 1280×720, 420×800, hold-to-open card, release closes, camera-denied message + mouse keeps working. Not tested: real hand tracking (no camera), sound by ear. Known: Wall 1 formations still merge into one band; M3 gives each category its own shape.
- [x] ~~**M2 Roles & flow**~~ *(superseded 2026-10-29 by the twin walls + echo + mirror floor; see §2)* — `tMeta` texture, traveller paths Wall 1 → floor → Wall 2, structure targets + `uBuild` on Wall 2, idle cycle.
- [x] **M2b Twin walls, echo, mirror floor** — same materials on both walls, echo directly opposite (rings + glow, push only), mirror floor (stencil-masked reflection), views overview / Wall 1 / Wall 2, mouse ignores the floor.
  - Done 2026-10-29: tested at 1280×720: both walls render, stirring Wall 1 lights the opposite spot on Wall 2, a card opens from Wall 2, reflection only inside the floor, Wall 2 straight-on view. Not tested: two simultaneous users (needs two tracked hands), fps difference from drawing the reflection (vsync cap hides it).
  - (old M2 notes) Done 2026-10-29: roles in `tMeta.w` (role + phase), arrival spot in `tMeta.xyz`; path GLSL shared by sim + renderer (`PATH` in shaders.js). Streams are bundled per material via `uRoute` (foot on Wall 1 below the material, landing on Wall 2 per category in reverse order so the streams cross and weave mid-floor, bow alternating), then fan up into the frame. Floor ripples run in the floor plane. Wall 2 frame (columns, roof, beams, bracing) builds bottom-up on a 70 s idle cycle (`CFG.buildPeriod`). Tested at 1280×720: flow, ripples, build + loosen phases, 120 fps (vsync cap) at 201k. Not done: floor disturbance still subtle (tune in M5); startup has travellers flying in from wherever they start (startup fade is M7); not tested >2 min for drift.
- [ ] **M3 Material DNA** — data restructure in `materials.js`, CPU rest shapes per category, per-category motion in `velShader`, sprite shapes in fragment shader.
- [ ] **M4 Lines** — particle-ref `LineSegments` for formations and filaments on both walls.

**P2 — Interaction**
- [ ] **M5 Explore & disturb** — raycast mouse/hands, click select, card redesign + properties, formation reaction, return to rest, keyboard cycling.
- [ ] **M6 Connect & memory** — connection pairs (echoed on the opposite wall), traces, reset.

**P3 — Optional**
- [ ] **M7 Presentation polish** — clean mode, startup fade, controls, labels; hand tracking via raycast; sound `toAudio` → room coords, per-surface panning.
- [ ] **M8 Extras (only if time)** — a slow idle echo between the walls, smoother state transitions, `localStorage` memory.

**Finish**
- [x] **VR (2026-11-19)** — `js/xr.js`: Quest Browser via WebXR, head = camera, hand rays + pinch through `pickRay()`, pinch on the floor = teleport, card as a 3D panel, lighter `CFG.vr` profile (`?vr`). Verified with a simulated XR session in the browser and on a Quest 2 (runs, both hands tracked). 2026-11-19: 4 screens moved to the exit wall (mirrors opposite on Wall 1), VR cards on the screen / portal leg, `quest-mirror.sh`.
- [x] **Portal → box tunnel (2026-11-25)** — the U-shaped arch replaced by the client's new portal: a box of Matrix frames, 3 × 2.5 × 3 m (width assumed), LED walls left and right with the same particle system, reflective foil ceiling (the LED walls mirrored on it, stencil 3). Verified in the browser: portal view, click opens a card and builds the portal, foil reflection from inside, walkable through it, console clean, 66 fps default / 107 fps `?n=256`. Not verified: on the Quest (foil reflection in VR), real pointer-lock walking through it.
- [x] **Exhibition halls (2026-11-25, branch `feature/expo-halls`)** — `js/halls.js`: Hall South (beyond the portal) and Hall North (beyond the interactive screen) traced from the fair's floor plan: rows of placeholder stands, two bars, display walls, green zones, seminar room, the zebra crossing running on; bright daylight baked into vertex colours (one draw call, no light in the corridor), walkable. Same day: both halls warehouses (steel portal frames, pitched roof with daylight strips, ribbed cladding, high-bay lamps), stands retraced from the plan, portal moved between the green zones in Hall South (`portalGap` 28.3 m) and the interactive screen against the stands in Hall North (`endGap` 9.4 m). Verified in the browser: console clean, 61 fps default. Not verified: Quest; you walk through the stands (no collision).
- [x] **Touch wall (2026-11-27)** — `js/touchwall.js`, after the storyboard: the interactive screen senses who stands in front (2.5 m) and shows a calm call (the cloud parts around a dotted hand); only a real touch (walking: press within 1 m; VR: fingertip) brings up 4 material cards + 7 category filters on the wall; filters / cards tappable (a card builds the portal); stays while someone is sensed, lingers 6 s, fades. No gestures from afar on it. Verified in the browser (walk view, straight-on view, light theme, narrow window, console clean). Not verified: on the Quest (fingertip touch).
- [ ] **M9 Test + docs** — full checklist (§9), `README.md` update (run, controls, data replacement, limitations, next steps).

Out of scope: projector calibration/mapping, real foot tracking, LiDAR/depth cameras, multi-PC setup, WebGPU, backends.

---

## 9. Test checklist (must actually be run)

1. `python3 -m http.server 8000` → page loads at `http://localhost:8000`.
2. Console: no errors/warnings from our code.
3. Simulation runs (particles move, no NaN blow-ups after 5 min idle).
4. All 7 categories visually distinct (screenshot each formation close-up).
5. Mouse hover disturbs; click opens card; `Esc`/click-away closes; system returns to rest.
6. Stirring one wall visibly echoes directly opposite on the other wall, while that wall stays usable on its own; the mirror floor shows both walls.
7. Connecting two materials creates a filament (echoed opposite); memory traces persist; `R` resets to initial state.
8. Camera denied (deny the prompt, or stub `getUserMedia` to reject) → message shown, mouse still works.
9. Sound on/off works; demo works with sound never enabled.
10. Performance: fps at default and `?n=256`; reduce counts/lines if < ~50 fps on the demo laptop.
11. Window resize (narrow, wide, small) keeps the room framed and the card on-screen.
12. Keyboard-only: cycle, select, close, reset.

---

## 10. Deliverables

- Updated runnable project (same folder, no build step).
- `README.md`: how to run, controls table, **where to replace placeholder data** (`js/materials.js`), known limitations, next steps for projection hardware & tracking (projector mapping per surface, depth camera / LiDAR / overhead camera for floor, multi-output rendering).
- Test notes: what was tested, fps numbers, anything not verified.
- [x] **Corridor screens follow passers-by, portal without interaction (2026-11-27)** — only the touch wall answers a hand (`aimHand` gate); walking past carries the particles along at your velocity, strongly on the corridor screens (`CFG.windK`), not on the portal. The now unused reveal (reveal.js, shapes.js, material DNA), portal card, echo and hand gathering were removed afterwards. Verified in the browser (walk past, press on a TV and the portal: nothing; touch wall still opens). Not verified: on the Quest.
- [x] **Touch wall cards: info + stand, portal untouched (2026-11-27)** — cards show category, name, description, stand number (placeholder `standOf`) and partner; tapping highlights the card and its material, it no longer builds the portal. The portal build (shader blocks, `arch` per category, `archEcho`), its twin glow and its walk-through chord were removed. Verified in the browser. Not verified: on the Quest.
- [x] **Material wall from TouchDesigner on the touch wall and the portal (2026-11-30)** — `js/wall.js` + GLSL in `shaders.js`: a line-by-line port of `AW_materiaalmuur.toe` (via its WebGPU version) to WebGL: forms with product photos (`photos/`), dust, web, folds, touch formations; own image per wall (1280 px), graded on its screens; the portal shows one 6 × 2.5 m wall unrolled over its two LED walls, mirrored in the foil. The old particles on both and the card system (cards, filters, call to touch, `touchwall.js`, `swatch.js`, stand numbers) are gone. Checked against the WebGPU version at the same time and seed: same forms, photos and positions. GPU time on this Mac: 6 ms per wall at 160k, 1.4–1.9 ms at the VR count. Not verified: fps on the Quest.
- [x] **Call to touch back (2026-11-30)** — `touchwall.js` again, only the call: within 3 m (`senseDist`) a dotted hand, a widening ring and "put your hand on the screen" appear in front of you, on a soft dark patch so it reads on the material wall; it fades while a hand is on the wall. Verified in the browser.
