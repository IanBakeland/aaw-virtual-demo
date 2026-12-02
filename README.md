# Data Web · A@W arrival

GPU particle prototype (Three.js) for ARCHITECT@WORK.

## Run

ES modules can't load from `file://`, so serve the folder:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. `?n=256` on slower machines (corridor screens, default 368 → ~135k particles); `?wn=` sets the
material wall's particles per wall (default 400 → 160k; VR 128 → 16k).
`ledwall.html`: the same particle system shown on simulated LED walls (the tunnel's and the 7 × 3 m wall) at a pixel
pitch you choose, from far and up close; it shows the material wall's images of the portal and the interactive screen (`js/ledwall.js`).

## VR (Quest 2, WebXR)

The same page runs in the **Quest Browser**: an *ENTER VR* button appears wherever the browser supports VR
(nothing on a normal desktop browser). In the headset your head is the camera and your hands are the hands
(hand tracking: switch it on in the Quest settings; controllers work too, trigger = pinch). Your hands show as
a hand model that follows your fingers (the WebXR generic hand, skin colour `CFG.xrHand`).

- **point + pinch** = press: the hand's pointing ray (the system's own, as in the Quest menus) goes through the same
  `pick()` as the mouse. Only the touch wall answers it: the corridor screens follow you as you walk past, the
  portal is only the particle system.
- **touch** = the interactive screen (a touch wall): walk up to it and put your fingertip on it (`CFG.touchNear`
  stirs, `CFG.touchDepth` or through it touches), or from up to 3 m point at it and reach your arm out
  (fingertip `CFG.pokeReach`, 55 cm, out from your head) or pinch; a ray from further away does nothing there.
- **controllers** show as hands too (pointing along the ray): the **trigger** (or the grip) is the press, also
  for the touch wall within 3 m; the **left stick** walks where you look (`CFG.xrWalkSpeed`, 5 m/s; click it in to run, `CFG.xrRunSpeed` 12 m/s, until you let go; sliding
  along walls), the **right stick** turns smoothly, up to 90°/s (`CFG.xrTurn`).
- **pinch on the floor, let go** = step there (a ring shows where; `CFG.teleportReach`, 8 m). You can also just walk
  in your play area.
- Clicking *ENTER VR* also turns the sound on. Keys (E, T, R, …) still work from a keyboard on the page, not from
  the headset.
- **Performance:** in the Quest Browser (or with `?vr` on a laptop) a lighter profile loads (`CFG.vr`, config.js):
  `n=160` (≈26k particles), no area lights from the screens, 2 ceiling lights, an LED light every 10 m, curtains
  without sheen, MSAA on. Tune with `?n=…` and `CFG.xrScale` (render resolution). Check fps on the device:
  `dataWeb.fps` in the remote console (`chrome://inspect` on a laptop with the Quest on USB).
- **As a Quest app** (`quest-app/`, Meta's Bubblewrap): "Data Web" in the headset's library under *Unknown
  Sources*. It opens https://ianbakeland.com/aaw-virtual-demo/ and goes straight into VR (if the headset refuses,
  the ENTER VR button is there). `sw.js` keeps every file in the headset after the first launch, so it then runs
  offline; online it always loads the latest published version (network first, the cache after 3 s or offline). Build: `quest-app/build.sh`; install:
  `adb install -r quest-app/app-release-signed.apk`. Rebuild only for a new name, icon or version. The signing key
  (`quest-app/android.keystore` + `keystore.env`) is local only: back it up, updates need the same key.
- **Seeing what the wearer sees, on the Mac:** `./quest-mirror.sh` opens a live window of one eye (adb screenrecord
  + ffplay), over Wi-Fi or the cable, and keeps it running (a watchdog: it reconnects, waits while the headset
  sleeps, reopens the window in front). For Wi-Fi, plug the cable in once: it switches the Quest to Wi-Fi debugging
  and remembers its address (again after the Quest restarts or changes network). `./quest-mirror.sh install` puts
  a **Quest Cast** icon on the Desktop: click to start; click again to stop or bring the window forward. Log:
  `~/Library/Logs/quest-mirror.log`. scrcpy 5 can't capture the Quest 2 (its OS rejects scrcpy's screen capture).
- **Getting it into the headset:** WebXR needs `https` or `localhost`. With the Quest on USB (developer mode),
  `adb reverse tcp:8000 tcp:8000` and open `http://localhost:8000` in the Quest Browser.

## Layout

```
index.html        markup only
css/style.css     all styles
js/main.js        entry: scene, GPU simulation, material walls placed on their screens, overlay, UI, main loop
js/materials.js   material data: replace the placeholder content here
js/room.js        the room: black corridor, exit, screens + mirrors, portal, interactive screen, views/camera, raycast, free zones
js/walk.js        first-person walking: keys, pointer lock, mouse look, collision
js/xr.js          VR (WebXR): headset camera, hand rays + pinch, fingertips (touch wall), teleport, VR button
js/touchwall.js   the call to touch on the interactive screen: a dotted hand, a widening ring, "put your hand on the screen", in front of whoever stands within 3 m
js/wall.js        the material wall: the TouchDesigner particle system (AW_materiaalmuur.toe) on the interactive screen (touched) and the portal
photos/           its 20 product photos (512 px), listed in PHOTOS in materials.js
quest-mirror.sh   live view of the Quest wearer's eye on this Mac, over USB or Wi-Fi (adb + ffplay)
manifest.webmanifest, sw.js, icons/   the installable app: name + icon, offline cache
quest-app/        builds the Quest app (APK) with Bubblewrap: build.sh, twa-manifest.json
js/hand.js        the visitor's procedural hand (own render pass)
js/surfaces.js    procedural PBR textures: black plaster, ceiling panels, polished concrete
js/leds.js        the white LED lines in the floor along the zebra crossing (broken at the entrance only): real light, reflections
js/halls.js       the two exhibition halls (Kortrijk Xpo halls 4 and 5) at the corridor's ends: traced from the floor plan, built after site and fair photos (dark mood, `hallDim`; stands like open books standing upright (a V in plan), lit inside, black drapes, globe lamps), low detail, baked light; the portal and the interactive screen stand in them
js/surfaces.js    (also) the halls' textures: concrete, wall panels, ceiling panels, carpet, stand panels, relief baked in
js/config.js      tuning values (CFG)
js/shaders.js     GLSL: simulation + particle rendering
js/sound.js       Web Audio ambience (optional)
js/state.js       shared state (view size, nodes, hands)
js/utils.js       seeded random, clamp, status message
```

## Concept: portal, LED corridor, screens (branch `feature/portal-led-corridor`)

The concept after the site visit and the feedback (projection on black doesn't work, people cast shadows,
projectors and cameras along the whole corridor are too expensive):

- **The corridor** is 40 m and all black (the architect dresses it). Nothing is projected on it.
- **Free zones** for the emergency routes: both corridor ends, and the crossing in the middle between the
  entrance (Wall 1) and the **emergency exit** opposite it (Wall 2, behind a strip curtain, green EXIT sign).
  The **Plan** view shows them in green.
- **Screens**: four 85" TVs on Wall 2, the exit wall (a pair side by side in each half, 10 cm apart,
  1.88 × 1.06 m each, centre at about 1.5 m, never in front of the exit), each
  with a **mirror** the same size opposite it on Wall 1 (real reflections of the particles and the LED lines).
  They don't answer a hand: walking past, their particles are carried along with you (`CFG.windK`).
- **LED lines** (`leds.js`): one long white LED strip flush in the floor along each side of the zebra crossing
  (`ledInset`), from the portal to the interactive screen, the one on the entrance side broken there (`ledBreak`, 2.5 m) so the way
  in stays open; the line along the emergency exit runs through. They burn bright (`ledCore`) with a soft pool of light on the
  concrete (`ledPool`, `ledPoolW`), cast real white light along the corridor (point lights every `ledLightEvery`
  m) and show in the mirrors.
- **The portal** (client meeting 02: a box tunnel of Matrix frames across one end, `ROOM.arch`; `portalW` 3 m
  (width not decided yet), `portalH` 2.5 m, `portalDepth` 3 m): LED walls left and right, a reflective foil as
  its ceiling. Both LED walls show the **material wall** (below) as one 6 × 2.5 m wall, as in TouchDesigner, unrolled
  from the left wall's entrance past the far end and back along the right one; the foil shows them mirrored
  (stencil 3, `foilDim`), so the tunnel looks twice as high. At both ends a **mouth**, the way in and out: a matte black front around the
  opening, 0.9 m wider each side and 0.5 m taller (`portalMouth`), with a thin white light line framing the
  opening and crossing the floor under it (`portalLine`). No interaction: only the particle system (its own forms, `portalSeed`;
  nothing done at the interactive screen changes it).
- **The interactive screen** (7 × 3 m) across the other end is a **touch wall** showing the **material wall**
  (`wall.js`): the particle system of the TouchDesigner project `AW_materiaalmuur.toe`, ported line by line (via
  its WebGPU version `ThreeToTouchDesigner`) to GLSL. A few large clouds drift over a black wall, each showing a
  product photo (`photos/`, `PHOTOS` in `materials.js`) and slowly cycling through them; dust at their edges, a
  faint web over the wall, folds lit from the top left. Touch it (walking: press within `touchReach`, 3 m; VR: your
  fingertip, or a pinch or trigger from as far) and the material under your hand gathers into a dense product
  formation, with a loose cloud around it (whoever stands within `senseDist`, 3 m, first sees a calm call in front of
  them: a hand made of dots on a soft dark patch, "put your hand on the screen", `touchwall.js`; it fades while touching); let go and it dissolves back into the flow (TouchDesigner's `touch_input`:
  `attack`, `release`, `followLag`). Its chime is the photo's group. All TouchDesigner parameters, with their names,
  are in `CFG.td`. Like TouchDesigner it renders its own image (its own camera, 1280 px wide, `wallRes`), which the
  screens show through its colour grade. Walking (and in VR) only the wall you're near moves every frame (in VR
  every other frame, `wallStep`), the other one now and then.
- **Sound**: the listener follows the camera, so every station is its own speaker. Each category has its own
  timbre (`bell` in `materials.js`: wood short and warm, metal long and bright, glass high).
- **Emergency mode** (`E`): steady white LED light, brighter ceiling lights, screens dimmed, sound off.
- **Light in the dark corridor**: the screens are the main light. Each throws the colour it shows across the floor and onto the curtains opposite (an area light the size of the screen,
  `screenLight`), so does the interactive screen, and the portal lights its passage in its material's colour
  (`portalLight`). Light on the floor bounces back up (`bounce`, white as the LED lines), lifting the
  curtains and the ceiling. The mirrors are unlit: they show only their reflection (of the corridor screens).
- **The room as on site** (photo, 2026-11): black velvet curtains in folds on both walls (`curtainFold`,
  `curtainDepth`), screens and mirrors in front of them; a plain matte concrete floor (no reflection) with
  saw-cut joints every `jointEvery` m and a **zebra crossing** down the middle of the whole corridor, from the
  portal to the interactive screen (`zebraWidth` 2 m wide); the roof: a barrel-vault skylight (`skylightW`,
  `skylightRise`) between flat side ceilings, arched ribs, white steel beams, two rows of tube lights,
  sprinkler pipes and a yellow gas pipe. **During the event the corridor is dark**: the skylight is covered
  (`skylightCovered`; uncovered it lets in `daylight`) and the tube lights are off (`houseLights`), so the
  light comes from the screens, the portal and the LED lines (fill `ambient` 0.22). In an emergency the tube
  lights come on. Wall height estimated from the
  photo: 5 m (`wallH`).
- Default density is now `?n=368` (≈135k) on the corridor screens only (the interactive screen and the portal
  show the material wall).
  Measured: 120 fps (the display's cap) at 200k and at 410k, walking past the mirrors.

## First-person exploration (branch `feature/first-person-exploration`)

You start at the outer end of the entrance corridor, at eye height (1.65 m), looking in toward Wall 2.
Click once to step in: the pointer locks, the mouse looks around and your hand points where you look.
Everything works as before; the room around it is now solid (walls, ceilings over the corridors, floors)
and your hand only reaches walls within arm's length (`CFG.reach`, 3.2 m).

How it fits in:
- **Walk** is a new view (`VIEWS` in `room.js`), the default; **V** still cycles through the overview, the
  walls straight on and the plan. Those keep their old open look; the solid interior shows when you're
  inside it (walking, overview).
- `walk.js` moves the visitor (`player` in `state.js`): W A S D, pointer lock, collision. You can stand in
  the corridor, the entrance corridor and the zones between the corridor's open ends and the monumental
  walls, never closer than 35 cm to a wall; against a wall you slide along it.
- The mouse is still hand 0 and goes through the same `pick()`; with the pointer locked it aims at the
  centre of the view. Only the touch wall answers it (`aimHand`); the corridor screens follow the walker
  instead, the portal has no interaction. While walking, `pick()` also knows the walls without a
  projection (entrance walls, ceilings), so the hand can't reach through them.
- `hand.js` is a procedural hand (no 3D files): its own scene and lights, drawn in a second pass so it never
  pokes into a wall. Relaxed when nothing is in reach, pointing (with the material's name next to the
  reticle) when a wall is, pressing while held.
- `roomSolids()` in `room.js`: plain boxes, the space is rectilinear. The walls sit just behind the particles
  (polygon offset) and the particles are depth-tested against them. No Blender: it wouldn't add anything here.

### Materials and light

- **Surfaces** (`surfaces.js`): procedural PBR textures computed on canvases at load (no image files, so no
  asset sources to credit). Walls: matte black plaster/concrete (trowel undulation, grain, pits;
  roughness ≈0.85–0.95). Ceiling: dark panels, 4 across the corridor, with seams as grooves in the normal
  map and slight differences per panel, plus shallow beams every 6 m. Floor: dark polished concrete
  (aggregate, pores, faint hairline cracks, polish wear; roughness ≈0.3–0.55). All `MeshStandardMaterial`
  with colour, roughness and normal maps; UVs in metres; the fine detail and the colour variation repeat at
  different lengths so no tile shows. Tile sizes in `CFG.wallTile` / `CFG.floorTile`.
- **Ceiling lights**: small recessed fixtures in one row down the middle of the ceiling, every 3 m between
  the beams. Each has a wide, soft cone straight down that reaches both walls at an angle (showing the
  plaster) and leaves pools on the floor without burning the ceiling. The 6 around where
  you look are lit (`CFG.ceilingLights`), fading in and out as you walk; further away the fog takes over.
- **No light from the projection**: the particles don't cast coloured light onto the walls, so touching a material
  never puts a light on it; the walls are lit by the ceiling lights only.
- **Fill**: a hemisphere light (`CFG.ambient`); from below it stands in for light bounced off the floor, which
  keeps the ceiling's panels and seams readable. Ambient occlusion maps (pits, pores, seams) give the texture
  depth in that soft light.
- **Tone mapping** (ACES, `CFG.exposure`) on the room's materials only: highlights roll off softly, the dark
  tones keep their detail; the particles' shader has no tone mapping, so their colours are unchanged.
- **Why the walls first looked flat black**: an almost pure black colour (≈2.5 % reflectance), texture only in
  the normal map, light only near the particle clouds, and no tone mapping. Now: dark charcoal (`#3a3a40`, still
  reads black), stronger colour variation, AO, wall-washers and tone mapping.
- **Floor reflections** (superseded on `feature/portal-led-corridor`: the floor is matte): the particles drawn mirrored, additively, only on the corridor floor (stencil).
  Where the reflection lands on the floor is computed per particle; it is clearer on smooth spots, softer and
  dimmer on rough ones and the higher the particle is (a bigger point carrying the same light). Strength in
  `CFG.reflection`. A real-time approximation: the floor reflects the particles, not the walls or ceiling.
- Cost: the lit room is fill-heavy, so the render resolution is capped at 1.5× on high-DPI screens
  (`CFG.maxPixelRatio`; at 2× it was ≈47 fps walking). Now 55–62 fps walking at 410k particles.

## Controls

| Input | Action |
|-----|--------|
| click | walking: step in (locks the pointer) · Esc gives the cursor back |
| W A S D / arrows | walk (2.5 m/s) · Shift runs (5 m/s) |
| Space | jump (≈50 cm) |
| mouse | walking: look around, the hand points where you look · only the touch wall answers the hand |
| walking past a wall | the particles on the corridor screens are carried along with you (left to right when you pass left to right): a sweep goes with you: a band about 1 m wide, where you are, moves along the screens with you and takes the particles in it your way, lighting up; behind you they drift back (`CFG.windK`, `CFG.windAlong`, `CFG.windPush`, `CFG.windShift`, `CFG.windReach`); any step counts, standing still nothing |
| right mouse drag | walking without pointer lock (where the browser doesn't allow it): look around |
| interactive screen (touch wall) | walk up to it (within 3 m a call appears) · press and hold on it within 3 m: the material under your hand gathers into a product formation; let go and it dissolves (in the other views: the cursor on it) |
| portal | no interaction: only the particle system |
| E | emergency mode: white light, sound off, exits free |
| I | developer stats (fps, particles) + hand reach rings |
| R | reset collective memory |
| N | sound on/off (was S; S now walks) |
| T | dark / light theme (`?theme=light` to start light) |
| V | view: walk → overview → portal → screen half 1 → screen half 2 → interactive screen → plan (free zones in green) |
| touchpad 2 fingers | other views: swipe to turn the camera around the view · pinch: zoom |
| 0 | walking: back to the entrance · other views: reset the camera |
| VR: point + pinch | press, as with the mouse button (only on the touch wall) |
| VR: pinch on the floor, let go | step there |

Camera hand tracking (MediaPipe) and the on-screen controls panel were removed on this branch: the mouse
is the hand (in VR your own hands, see above), the controls are in the hint at the bottom and in this README.

## Known limitations

- VR was tested with a simulated WebXR session in a desktop browser (camera, rays, pinch, teleport,
  leaving VR), not yet on a Quest: fps in the headset, the look of the lighter profile and real hand tracking
  are unmeasured.
- Pointer lock only starts on a real click (browsers refuse it otherwise), and Chrome refuses it for about a
  second after Esc; a refused lock falls back to clicks-as-presses briefly, twice refused it stays that way
  (right-drag to look).
- The end zones beyond the corridor's open ends have no ceiling (they open into the exhibition halls) and
  only reach as far as the monumental walls; the halls themselves aren't modelled.
- The floor reflects the particles, not the solid walls or ceiling; there are no cast shadows (the lights
  are soft fills following the projection).
- The procedural textures take a moment to compute at load (part of the start-up).
