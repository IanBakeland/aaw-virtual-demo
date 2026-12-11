# Data Web · A@W virtual demo

A walkable 3D prototype of an installation for **ARCHITECT@WORK Kortrijk 2027**: architectural material data
becomes a living particle system in a dark 40 m corridor between two exhibition halls. It runs in the browser
on a laptop and in a Meta Quest headset (VR). Student project (DEVINE); all material content is placeholder.

Live: https://ianbakeland.com/aaw-virtual-demo/ · as a Quest app: see [VR](#vr-meta-quest)

---

## 1. Project overview

**What it is.** A digital twin of the installation, used to design it and to present it before it is built.
You walk through the corridor in first person (or in VR), past the screens, up to an interactive wall, and
see how the particles react to you.

**The experience it addresses.** A@W visitors pass through a long, plain service corridor between two halls.
The concept turns that corridor into an arrival: *architecture emerges from the relationships between
materials, space and the people moving through it*. The materials on show at the fair become particles that
drift, blend into each other and respond to visitors.

**What is in the space** (all in real proportions):

| Element | What it does |
|---|---|
| **Corridor** (40 × 4 m, 5 m high) | Dark: black velvet curtains, matte concrete floor with a zebra crossing, covered skylight. Entrance and emergency exit in the middle; both ends and the middle stay free (emergency routes). |
| **Four 85" TVs** on the exit wall, two pairs | The *particle wall* as one strip over the four TVs: product photos as drifting particle clouds, product names floating through. Walking past sweeps the particles along with you. |
| **Four mirrors** opposite the TVs | Reflect the TVs and the LED lines. |
| **White LED lines** in the floor | Along the zebra crossing; broken at the entrance so the way in stays open. They cast real light. |
| **Interactive screen** (7 × 3 m), in the hall beyond one end | The *particle wall*: TouchWall's particle system (a port of the designer's TouchDesigner project `Particle_Web_Final.toe`), product photos as particle clouds with product names drifting through. Touch it within 3 m and the material under your hand is built from particles, in relief, with its name hidden in it; two hands' materials are linked by flowing bridges; let go and it dissolves. A calm "put your hand on the screen" invitation appears in front of whoever stands within 3 m. |
| **LED portal** (3 × 2.5 × 3 m tunnel), in the hall beyond the other end | The same particle wall (TouchWall's portal values), flowing around both LED walls, mirrored in its foil ceiling. No interaction: only the particle system. |
| **Two exhibition halls** | Low-detail context (stands, bars, seminar room) traced from the fair's floor plan, so the installation is seen in place. |
| **Sound** (optional) | A generated, spatial ambience; each material category has its own note and bell. |
| **Emergency mode** | Tube lights on, screens dimmed, sound off: shows the installation can step aside. |

## 2. Technology stack

| Technology | What it does here | Why |
|---|---|---|
| **JavaScript (ES modules)**, HTML, CSS | All code; no build step | Runs directly in any modern browser and in the Quest Browser; nothing to install or compile. |
| **[three.js](https://threejs.org) 0.160** (from a CDN via an importmap) | 3D scene, materials, lights, WebXR | The standard WebGL library: mature, well documented, has WebXR and GPU-compute helpers built in. |
| **Multiple render targets** (WebGL 2) | Simulates the particles on the GPU: one pass writes position, velocity and colour | ~900 000 particles over three walls at 60+ fps: impossible on the CPU in JavaScript. |
| **WebGL 2 + GLSL** | All shaders (`js/sim/shaders.js`) | Float render targets, multiple render targets and texture arrays for the particle wall. |
| **WebXR** (through `renderer.xr`) | VR in the Quest Browser: head tracking, hand tracking, controllers | Same code as desktop: no separate app or engine. |
| **Web Audio API** | Generated spatial sound (no audio files) | Optional ambience, positioned in 3D (HRTF). |
| **Service worker + web manifest** | Installable, works offline once loaded (https only) | The Quest app keeps running without Wi-Fi at the fair. |
| **Bubblewrap** (Meta's fork) | Wraps the site as an Android app (APK) for the Quest | Launches straight into VR from the headset's library. |
| **Node.js 22 + npm scripts** (development only) | `npm start` (local server, `tools/serve.mjs`), `npm run check`, `npm run smoke` | ES modules don't load from `file://`; Node's standard library covers the server and the checks, so `package.json` has no dependencies and there is nothing to `npm install`. |
| **adb + ffplay** (optional) | `quest-mirror.sh`: see the Quest wearer's view on the Mac | For demos and user tests. |

**Hardware:** a laptop or desktop with a GPU (developed on an Apple M4), a **Meta Quest 2** for VR (hand
tracking or controllers). The TVs, LED walls and mirrors exist only in the simulation.

**External services:** jsDelivr CDN (three.js), the WebXR hand models from three.js's CDN (VR only),
GitHub Pages (hosting). No backend, no accounts, no tracking.

## 3. Architecture overview

One page, one scene, one frame loop. Two independent GPU particle systems feed the screens:

```
                       index.html ─ importmap (three.js) ─ js/main.js  (entry: scene, input, UI, loop)
                                                               │
        ┌───────────────────────────┬──────────────────────────┼─────────────────────────┬─────────────────────┐
   js/scene/                   js/sim/                    js/interaction/            js/sound.js         shared
   room · surfaces · halls     web.js   (corridor TVs)     walk.js  (keys, mouse)     ambience, bells     config.js  (all tuning)
   leds · lights               wall.js  (particle wall)   xr.js    (VR, hands)                            materials.js (all data)
   = the 3D space              shaders.js (all GLSL)       hand.js · touchwall.js                         state.js (hands, player)
```

**Every frame** (`frame()` in `main.js`):

1. **Move**: keys (`walk.js`) or the headset (`xr.js`) move the visitor (`state.player`).
2. **Look**: the camera follows the visitor or glides to the selected view (`room.js`).
3. **Aim**: the mouse, or each VR hand, is cast as a ray through `pick()`. Only the interactive screen answers a hand (`state.hands`).
4. **Simulate** (on the GPU):
   - **Particle walls** (`wall.js`, three of them: interactive screen, TVs, portal): TouchWall's chain on WebGL. Per wall the web's particles (one pass writes position, velocity and colour, multiple render targets) are drawn into the wall's own image, colour graded; the product names, the materials at the hands (only while touched), bloom and the particle density for the next frame's repulsion follow. The screens show that image. Which material a hand shows, the bridges and the words: TouchWall's own logic (`sim/tw/`).
   - The wall you're at steps every frame, the others at ~8 Hz (`CFG.wallFar`).
5. **Render**: the room, the particles, the mirrors and the portal foil (stencil masks).
6. **Sound and overlay**: the listener follows the camera; the hint and the hand rings are drawn on a 2D canvas.

**How the parts communicate:** modules export small factory functions (`createWeb`, `createWall`,
`createLights`, …) that return an object with an `update()` method. Shared mutable state (the visitor, the
hands, the material spots) lives in `state.js`. All tuning numbers live in `config.js` (`CFG`), and all
material content lives in `materials.js`. Nothing else holds data.

## 4. Project structure

```
index.html            the demo page: canvases, message line, hint (markup only)
ledwall.html          experiment: the demo's particles on simulated LED walls at a chosen pixel pitch (Dutch UI)
css/style.css         all styles of the demo page
js/
  main.js             entry: builds the scene, input → hands, keys, views, overlay, frame loop
  config.js           CFG: every tuning value (sizes, counts, forces, lights, VR profile) + THEMES
  materials.js        ALL content: categories, colours (Le Corbusier), bells, placeholder materials, group → bell
  state.js            shared state: the visitor (player), the hands, the material spots (nodes)
  utils.js            seeded random, clamp, setMsg (the on-page message)
  sound.js            Web Audio ambience and the material bells
  sim/
    web.js            the corridor TVs: the particle wall over the four TVs, mirror copies, walker's wake, memory
    wall.js           the particle wall: TouchWall's particle system on WebGL (own sims + image chain)
    shaders.js        all GLSL (WGSL of TouchWall translated)
    tw/               TouchWall's own JS logic: library, materials, links, words, touch slots, hand data
  scene/
    room.js           the corridor: geometry, screens, mirrors, portal, ray picking, camera views
    surfaces.js       procedural textures (plaster, ceiling panels, concrete, hall surfaces)
    halls.js          the two exhibition halls (from the floor plan, light baked in)
    leds.js           the LED lines in the floor
    lights.js         all lights: fill, screens, portal, tube lights (emergency)
  interaction/
    walk.js           first-person walking: keys, pointer lock, mouse look, collision
    xr.js             VR: headset camera, hand rays + pinch, fingertips, controllers, teleport
    hand.js           the procedural hand on the VR controllers (no hand on screen on desktop)
    touchwall.js      the "put your hand on the screen" invitation on the interactive screen
  experiments/
    ledwall.js        script of ledwall.html
photos/               TouchWall's product library: photos, cut-outs, volume maps, names (CSV)
icons/, manifest.webmanifest, sw.js   installable app: icon, name, offline cache
quest-app/            builds the Quest app (Bubblewrap): build.sh, twa-manifest.json
quest-mirror.sh       live view of the Quest wearer's eye on the Mac
package.json          npm scripts only (start, check, smoke); no dependencies
tools/serve.mjs       local dev server (npm start)
tools/check.mjs       static check: modules parse, imports resolve, material data complete
tools/smoke.mjs       browser smoke test with real input (Chrome)
docs/                 plan.md (historical planning log), refactor-2026-12.md (audit + measurements)
```

**Where new code belongs:** a new tuning value → `config.js`; new or real material content → `materials.js`;
something in the 3D space → `js/scene/`; a new particle behaviour → `js/sim/` (GLSL in `shaders.js`); a new way
for the visitor to act → `js/interaction/`. See [AGENTS.md](AGENTS.md) for the rules.

## 5. Installation

**Prerequisites**
- A modern browser with **WebGL 2** and hardware acceleration (Chrome, Edge, Firefox or Safari).
- **Node.js 22+** (with npm) to serve the folder and run the checks.
- An internet connection on first load (three.js comes from a CDN).
- Optional: **Chrome/Chromium** for `npm run smoke`; **adb** + **ffmpeg** for the Quest tools; **Bubblewrap** to rebuild the Quest app.

**Dependencies:** none to install. three.js 0.160.0 is loaded by the browser from jsDelivr (pinned in the
importmap in `index.html` and `ledwall.html`). `package.json` only holds scripts: no dependencies, no
`npm install`, no `node_modules`.

```sh
git clone https://github.com/IanBakeland/aaw-virtual-demo.git
cd aaw-virtual-demo
```

**Environment configuration:** none. Optional URL parameters:

| Parameter | Effect |
|---|---|
| `?wn=256` | particle wall size: the interactive screen's web = wn² (default 512 → 262k; the TVs, the portal and the materials scale with it); 256 for slower machines |
| `?vr` | the lighter VR profile on a laptop (fewer particles and lights) |
| `?theme=light` | start in the light theme (blanc ivoire) |

## 6. Running the project

```sh
npm start
```

Open **http://localhost:8000**. Click once to step in, then walk. (`npm start -- 8080` for another port.)
The server answers only this Mac, never sends the Quest app's signing files, and turns caching off so a
reload always shows the latest code.

### Controls

| Input | Action |
|---|---|
| click | step in (locks the pointer: the mouse looks around) · Esc gives the cursor back |
| W A S D / arrows | walk (2.5 m/s) · **Shift** runs (15 m/s) · **Space** jumps |
| mouse | look around; you point where you look |
| press and hold on the interactive screen (within 3 m) | the material under your hand is built from particles (two hands: a bridge between them); let go: it dissolves |
| walk past the TVs | their particles are swept along with you |
| right-drag | look around where pointer lock isn't available |
| **V** | next view: walk → overview → portal → TVs half 1 → TVs half 2 → interactive screen → plan (free zones in green) |
| two-finger swipe / pinch, wheel | other views: turn around / zoom |
| **0** | walking: back to the entrance · other views: reset the camera |
| **E** | emergency mode (white light, screens dimmed, sound off) |
| **N** | sound on/off |
| **T** | dark / light theme |
| **I** | developer stats (fps, particles) and hand reach rings |
| **R** | reset the collective memory |

### VR (Meta Quest)

The same page runs in the **Quest Browser**; an *ENTER VR* button appears only where VR is supported.

- Your head is the camera; **hand tracking** or **controllers** (shown as hands).
- **Touch** the interactive screen with your fingertip, or from up to 3 m point at it and reach out, or pinch / pull the trigger.
- **Pinch on the floor and let go** to step there (up to 8 m). Controllers: **left stick** walks (click in to run), **right stick** turns.
- A lighter profile loads automatically in the Quest Browser (`CFG.vr`: ≈17k corridor particles, no area lights, fewer LED lights).
- **Testing on the Quest over USB:** `adb reverse tcp:8000 tcp:8000`, then open `http://localhost:8000` in the Quest Browser (WebXR needs https or localhost).
- **The wearer's view on the Mac:** `./quest-mirror.sh` (Wi-Fi or USB; `./quest-mirror.sh install` puts a *Quest Cast* icon on the Desktop).

## 7. Build and deployment

There is **no build step**: the repository *is* the website.

- **Deploy:** GitHub Pages serves the `main` branch from the repository root at
  https://ianbakeland.com/aaw-virtual-demo/. Merging (or pushing) to `main` publishes it.
- **Offline / app cache:** on https, `sw.js` caches every file after the first visit (network first, cache
  after 3 s or offline), so the Quest app also runs without internet.
- **Quest app (APK):** `quest-app/build.sh` (needs Bubblewrap and the signing key, which is local only:
  `quest-app/android.keystore` + `keystore.env`, never committed). Install: `adb install -r quest-app/app-release-signed.apk`;
  it appears in the headset's library under *Unknown Sources*. Rebuild only for a new name, icon or version
  (bump `appVersionCode` in `twa-manifest.json`); code changes reach the app through the website.

## 8. Technical decisions

| Decision | Why | Alternatives considered |
|---|---|---|
| **Browser + three.js**, no engine | One codebase for laptop, VR headset and the web link that clients and teachers open; instant iteration (save, reload). | Unity/Unreal: heavier, a build per platform, no link to share. TouchDesigner: the client's tool for the final wall, but not walkable or VR-ready; its particle wall (via TouchWall) is *ported* here instead. |
| **No bundler, no npm dependencies** | Nothing to install or break; the repo is the site. npm only runs the scripts. | Vite: faster cold load from a single bundle, but adds tooling for little gain at this size. |
| **GPU simulation** (own MRT pass per wall) | Hundreds of thousands of particles at 60 fps; CPU per-particle loops in JS top out around 10–20k. | WebGPU compute: cleaner, but not available in the Quest Browser when this was started. |
| **Port, don't re-invent, TouchWall** | The particle wall must look the same in the demo as in TouchWall; same maths, names, salts and defaults (`CFG.tw`), WGSL translated to GLSL, its JS logic copied (`sim/tw/`). | Approximating it: would drift from what will be built. WebGPU: not in the fixed stack. |
| **Everything procedural** (textures, sound, hand, halls) | No asset licensing, small download, everything tunable in `CFG`. | Scanned textures / 3D models: heavier and need credits. |
| **Screens, not projection** | After the site visit: a black corridor doesn't reflect projection, visitors cast shadows, projectors along 40 m are too expensive. | Projection on the walls and a mirror floor (earlier concepts, see `docs/plan.md`). |
| **WebXR in the browser for VR** | The same scene in a Quest 2 for user tests, no app store; Bubblewrap wraps it as an app when needed. | A native Quest app: far more work for the same scene. |
| **Lights only exist while lit** | Every light costs every lit pixel in three.js; the dark tube lights alone cost ~30% of the frame. | Keeping them at intensity 0 (simpler, slower). |

**Limitations and challenges**
- Performance is fill-bound (lit pixels × lights), so the corridor's lights are budgeted (`CFG.screenLight`,
  `ledLightEvery`; fewer in VR) and the render resolution is capped at 1.5× (`CFG.maxPixelRatio`).
- The three particle walls are tens of metres apart; the ones you're not at update only ~8 times a second (`CFG.wallFar`).
- three.js 0.160 still falls back to WebGL 1 on old devices; the demo now stops there with a message instead.

## 9. Testing

```sh
npm run check                              # static: modules parse, imports resolve, material data complete
npm start                                  # in another terminal, then (needs Chrome or Chromium):
npm run smoke                              # real browser, real input; npm run smoke -- --show to watch
```

**What is tested**
- `check.mjs`: syntax of every module, every import (file + exported name), the importmap, files referenced by
  the pages, and the material data (categories with colours and bells; every photo, cut-out, volume map and name of the library on disk, every group with a bell).
- `smoke.mjs`: the page loads with a clean console. Walking moves you. Pressing on the interactive screen
  gathers the material and releasing dissolves it, both walking and in the straight-on view. Every key and
  view runs, narrow and wide windows render, and the two failure paths (no WebGL 2, three.js unreachable)
  show a message.
- By hand in the browser (AGENTS.md checklist): visuals, fps per view, emergency mode, themes, sound.

**Measured** (Apple M4, Chromium, 1280×720, vsync off, December 2026; details in `docs/refactor-2026-12.md`):
walking ≈ 155–160 fps, overview ≈ 106–110, portal ≈ 200, TVs and interactive screen ≈ 220–235, plan ≈ 155
(`?n=256`: about the same; the cost is in lit pixels, not particles). At 60 Hz every view holds 60 fps.
With TouchWall's particle system (same setup, December 2026): walking ≈ 146, overview ≈ 108, portal ≈ 168,
TVs ≈ 161–165, interactive screen ≈ 165 (≈ 127 while touched); `?wn=256`: 159 / 123 / 256 / 217–222 / 283.
Four minutes idle: no NaN, no runaway particles.

**Known limitations of the tests**
- No automated VR test: VR was tested by hand on a Quest 2 (runs, hand tracking works) and with a simulated
  WebXR session; fps in the headset since the particle wall was added is **not measured**.
- Headless Chrome refuses pointer lock, so the smoke test covers the click-to-press fallback, not mouse-look.
- Sound is checked for errors, not by ear, in the automated tests.

## 10. Development notes

**Implementation details worth knowing**
- **Units:** `CFG` is in metres; the world is in `CFG.unitsPerMetre` (2) units per metre. The particle tuning is
  in world units.
- **Determinism:** layouts use the seeded `rand`/`gauss` (`utils.js`), so the same seed gives the same picture;
  only sound uses `Math.random`.
- **Stencil masks:** 2 = the mirrors on Wall 1, 3 = the portal's foil ceiling; reflections are the same
  particles drawn mirrored, only inside those masks.
- **Two passes per frame:** the room, then the visitor's hand (cleared depth), so the hand never clips into a wall.
- **Console handle:** `window.dataWeb` (e.g. `dataWeb.uniforms.uFlow.value = 1`, `dataWeb.CFG`, `dataWeb.fps`).

**Known issues**
- **Collective memory doesn't fill up any more.** Material spots remember being near a hand (brighter, warmer
  drone), but since only the interactive screen answers a hand and the material spots live on the TVs, no hand
  is ever near them. The code is kept (it's a core idea of the concept); it needs a new trigger, e.g. walking
  past or touching the wall's matching material.
- The halls have no collision with their stands (you walk through them).
- The portal's width (3 m) and the LED pitches are assumptions until the client decides.
- First load needs internet (three.js from the CDN); after one visit over https the service worker covers it.
- The procedural textures take ≈0.5 s of the main thread at load.

**Future improvements**
- Reconnect collective memory to an interaction that exists (see above).
- Measure fps on the Quest 2 with the particle wall; lower `CFG.wallSize` in the VR profile if needed.
- Vendor three.js locally (same importmap, local path) so a laptop at the fair never depends on the CDN.
- Real material data from A@W in `materials.js` (the only file to change).

## 11. Additional documentation

- [AGENTS.md](AGENTS.md): instructions for AI coding agents (and developers): architecture, rules, verification
- [DESIGN.md](DESIGN.md): the visual and interaction design language
- [docs/plan.md](docs/plan.md): the historical planning log (concept changes, milestones, what was tested when)
- [docs/refactor-2026-12.md](docs/refactor-2026-12.md): the December 2026 audit, refactor and measurements

**Data honesty:** the corridor's material names and descriptions (`materials.js`) are placeholders. The particle
wall's library (photos and product names) comes from TouchWall (the client's project); it is shown as there,
never with exhibitor claims.
