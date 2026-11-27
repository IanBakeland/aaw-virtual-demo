# Data Web · A@W arrival

GPU particle prototype (Three.js) for ARCHITECT@WORK.

## Run

ES modules can't load from `file://`, so serve the folder:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. Add `?n=640` (≈410k) for more density or `?n=256` on slower machines (default 448 → ~200k particles).
`ledwall.html`: the same particle system shown on simulated LED walls (the tunnel's and the 7 × 3 m wall) at a pixel
pitch you choose, from far and up close; it films the demo's portal and interactive screen (`js/ledwall.js`).

## VR (Quest 2, WebXR)

The same page runs in the **Quest Browser**: an *ENTER VR* button appears wherever the browser supports VR
(nothing on a normal desktop browser). In the headset your head is the camera and your hands are the hands
(hand tracking: switch it on in the Quest settings; controllers work too, trigger = pinch). Your hands show as
a hand model that follows your fingers (the WebXR generic hand, skin colour `CFG.xrHand`).

- **point + pinch** = press: the hand's pointing ray (the system's own, as in the Quest menus) goes through the same
  `pick()` as the mouse, within arm's reach (`CFG.reach`). Hold the pinch 1 s on a corridor screen to reveal a
  material (the ray brightens as it fills up); pinch on the portal opens the card: a small panel on the LED wall
  on the material's side.
- **touch** = the interactive screen (a touch wall): walk up to it and put your fingertip on it (`CFG.touchNear`
  stirs, `CFG.touchDepth` or through it touches), or from up to 3 m point at it and reach your arm out
  (fingertip `CFG.pokeReach`, 55 cm, out from your head) or pinch; a ray from further away does nothing there.
- **controllers** show as hands too (pointing along the ray): the **trigger** (or the grip) is the press, also
  for the touch wall within 3 m; the **left stick** walks where you look (`CFG.xrWalkSpeed`, 2 m/s, sliding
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
  Sources*. It opens https://ianbakeland.com/data-web-aaw/ and goes straight into VR (if the headset refuses,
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
js/main.js        entry: scene, GPU simulation, cards, overlay, UI, main loop
js/materials.js   material data: replace the placeholder content here
js/room.js        the room: black corridor, exit, screens + mirrors, portal, interactive screen, views/camera, raycast, free zones
js/walk.js        first-person walking: keys, pointer lock, mouse look, collision
js/xr.js          VR (WebXR): headset camera, hand rays + pinch, fingertips (touch wall), teleport, cards on the portal, VR button
js/touchwall.js   the interactive screen as a touch wall: sensing, the call to touch, cards + filters on the wall, linger and fade
quest-mirror.sh   live view of the Quest wearer's eye on this Mac, over USB or Wi-Fi (adb + ffplay)
manifest.webmanifest, sw.js, icons/   the installable app: name + icon, offline cache
quest-app/        builds the Quest app (APK) with Bubblewrap: build.sh, twa-manifest.json
js/hand.js        the visitor's procedural hand (own render pass)
js/surfaces.js    procedural PBR textures: black plaster, ceiling panels, polished concrete
js/reveal.js      material reveal on the corridor screens: slots for several visitors, transition, overlap
js/leds.js        the white LED lines in the floor along the zebra crossing (broken at the entrance only): real light, reflections
js/halls.js       the two exhibition halls (Kortrijk Xpo halls 4 and 5) at the corridor's ends: traced from the floor plan, built after site and fair photos (dark mood, `hallDim`; stands like open books standing upright (a V in plan), lit inside, black drapes, globe lamps), low detail, baked light; the portal and the interactive screen stand in them
js/surfaces.js    (also) the halls' textures: concrete, wall panels, ceiling panels, carpet, stand panels, relief baked in
js/shapes.js      the material shapes (strata, truss, crystal, facade, weave, grain, growth)
js/config.js      tuning values (CFG)
js/shaders.js     GLSL: simulation + particle rendering
js/sound.js       Web Audio ambience (optional)
js/swatch.js      generated placeholder images per material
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
  Holding on a screen for 1 s turns the whole screen into the nearest material (the Option C shapes).
- **LED lines** (`leds.js`): one long white LED strip flush in the floor along each side of the zebra crossing
  (`ledInset`), from the portal to the interactive screen, the one on the entrance side broken there (`ledBreak`, 2.5 m) so the way
  in stays open; the line along the emergency exit runs through. They burn bright (`ledCore`) with a soft pool of light on the
  concrete (`ledPool`, `ledPoolW`), cast real white light along the corridor (point lights every `ledLightEvery`
  m) and show in the mirrors.
- **The portal** (client meeting 02: a box tunnel of Matrix frames across one end, `ROOM.arch`; `portalW` 3 m
  (width not decided yet), `portalH` 2.5 m, `portalDepth` 3 m): LED walls left and right, a reflective foil as
  its ceiling. The particles live on both LED walls; the foil shows them mirrored (stencil 3, `foilDim`), so the
  tunnel looks twice as high. The hand works
  here as on the interactive screen: pressing gathers the particles around it, clicking a material opens its
  card and the particles settle into blocks of that material, like the stones of a wall (block length and rows
  per category: `arch` in `materials.js`), while the card is held and `archEcho` seconds after. A material opened on the interactive screen shows here too. Walking through it, its
  chord sounds overhead. It no longer builds itself just because someone walks up.
- **The interactive screen** (7 × 3 m) across the other end is a **touch wall** (`touchwall.js`, after the
  storyboard): no gestures from afar, you have to stand at it. Whoever is sensed in front of it (`senseDist`
  3 m) gets a call in front of them: the cloud parts calmly around a hand made of dots, "put your hand on the
  screen". A touch (walking: press within `touchReach`, 3 m; VR: your fingertip, or a pinch or trigger from as far) brings up four material cards
  (the materials around your hand) and the seven category filters, on the wall itself. Tap a filter to show that
  category (several: taken in turn); tap a card to choose it: its material glows and the portal builds itself out
  of it ("shown in the portal"). Hand off, or walking along the wall: everything stays put while someone is
  sensed. Nobody left: it stays `touchLinger` (6 s) and fades out softly (`touchFade`). The particles never
  explode: they only make room around the cards and stir under your hand.
- **Sound**: the listener follows the camera, so every station is its own speaker. Each category has its own
  timbre (`bell` in `materials.js`: wood short and warm, metal long and bright, glass high).
- **Emergency mode** (`E`): steady white LED light, brighter ceiling lights, screens dimmed, sound off.
- **Light in the dark corridor**: the screens are the main light. Each throws the colour it shows (or the
  revealed material's) across the floor and onto the curtains opposite (an area light the size of the screen,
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
- Default density is now `?n=448` (≈200k): the particles cover far less area than the old 84 m walls.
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
  centre of the view. So stirring, the 1 s hold-to-reveal, the cards on the monumental walls, the echo,
  memory, glow and sound all work unchanged. While walking, `pick()` also knows the walls without a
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
- **No light from the projection**: the particles don't cast coloured light onto the walls, so touching or
  revealing a material never puts a light on it; the walls are lit by the ceiling lights only.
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
| mouse | walking: look around, the hand points where you look (pointing stirs lightly, nothing gathers) · other views: stir the particles |
| press (hold the mouse button) | the particles near your hand gather and swirl around it (only while pressing) |
| walking past a wall | a slight wind: nearby particles drift along with your movement (`CFG.wind`, `CFG.windReach`) |
| right mouse drag | walking without pointer lock (where the browser doesn't allow it): look around |
| hold 1 s (mouse button) | corridor screen (within reach): the screen turns into the nearest material; stays while held + 15 s |
| interactive screen (touch wall) | walk up to it (a call appears) · press on it within 3 m: cards + filters appear around your hand · tap a filter / a card · in the other views the cursor on it counts as someone in front |
| press / click on the portal's inside | gathers the particles / opens the material's card, the portal builds itself out of it |
| walk through the portal | its chord sounds |
| E | emergency mode: white light, sound off, exits free |
| I | developer stats (fps, particles) + hand reach rings |
| R | reset collective memory |
| N | sound on/off (was S; S now walks) |
| T | dark / light theme (`?theme=light` to start light) |
| V | view: walk → overview → portal → screen half 1 → screen half 2 → interactive screen → plan (free zones in green) |
| touchpad 2 fingers | other views: swipe to turn the camera around the view · pinch: zoom |
| 0 | walking: back to the entrance · other views: reset the camera |
| VR: point + pinch | press / hold 1 s to reveal / open a card, as with the mouse button |
| VR: pinch on the floor, let go | step there |

Camera hand tracking (MediaPipe) and the on-screen controls panel were removed on this branch: the mouse
is the hand (in VR your own hands, see above), the controls are in the hint at the bottom and in this README.

## Known limitations

- VR was tested with a simulated WebXR session in a desktop browser (camera, rays, pinch, reveal, teleport, card,
  leaving VR), not yet on a Quest: fps in the headset, the look of the lighter profile and real hand tracking
  are unmeasured. The material names over a revealed screen and the hold ring (page overlay) don't show in VR.
- Pointer lock only starts on a real click (browsers refuse it otherwise), and Chrome refuses it for about a
  second after Esc; a refused lock falls back to clicks-as-presses briefly, twice refused it stays that way
  (right-drag to look).
- The end zones beyond the corridor's open ends have no ceiling (they open into the exhibition halls) and
  only reach as far as the monumental walls; the halls themselves aren't modelled.
- The floor reflects the particles, not the solid walls or ceiling; there are no cast shadows (the lights
  are soft fills following the projection).
- The procedural textures take a moment to compute at load (part of the start-up).
