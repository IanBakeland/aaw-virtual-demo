# Data Web · A@W arrival

GPU particle prototype (Three.js) for ARCHITECT@WORK.

## Run

ES modules can't load from `file://`, so serve the folder:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. Add `?n=448` (≈200k) or `?n=256` on slower machines (default 640 → ~410k particles).

## Layout

```
index.html        markup only
css/style.css     all styles
js/main.js        entry: scene, GPU simulation, cards, overlay, UI, main loop
js/materials.js   material data: replace the placeholder content here
js/room.js        the room: walls, mirror floor, solid interior, views/camera, screen → wall raycast
js/walk.js        first-person walking: keys, pointer lock, mouse look, collision
js/hand.js        the visitor's procedural hand (own render pass)
js/surfaces.js    procedural PBR textures: black plaster, ceiling panels, polished concrete
js/reveal.js      material reveal on the long walls: slots for several visitors, transition, overlap
js/shapes.js      the material shapes (strata, truss, crystal, facade, weave, grain, growth)
js/config.js      tuning values (CFG)
js/shaders.js     GLSL: simulation + particle rendering
js/sound.js       Web Audio ambience (optional)
js/swatch.js      generated placeholder images per material
js/state.js       shared state (view size, nodes, hands)
js/utils.js       seeded random, clamp, status message
```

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
- **Ceiling lights**: small recessed fixtures in two staggered rows along the walls, every 3 m between the
  beams. They work as gallery wall-washers: a wide, soft cone aimed down along the wall, so the light grazes
  the plaster (soft scallops) and leaves pools on the floor without burning the ceiling. The 6 around where
  you look are lit (`CFG.ceilingLights`), fading in and out as you walk; further away the fog takes over.
- **Light from the projection**: 6 soft coloured point lights (`CFG.glowLights`) follow the material clouds
  nearest to you, just off the wall, always at the same soft intensity (touching or revealing a material doesn't
  light it up): their colour spills onto plaster, ceiling and floor.
- **Fill**: a hemisphere light (`CFG.ambient`); from below it stands in for light bounced off the floor, which
  keeps the ceiling's panels and seams readable. Ambient occlusion maps (pits, pores, seams) give the texture
  depth in that soft light.
- **Tone mapping** (ACES, `CFG.exposure`) on the room's materials only: highlights roll off softly, the dark
  tones keep their detail; the particles' shader has no tone mapping, so their colours are unchanged.
- **Why the walls first looked flat black**: an almost pure black colour (≈2.5 % reflectance), texture only in
  the normal map, light only near the particle clouds, and no tone mapping. Now: dark charcoal (`#3a3a40`, still
  reads black), stronger colour variation, AO, wall-washers and tone mapping.
- **Floor reflections**: the particles drawn mirrored, additively, only on the corridor floor (stencil).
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
| hold 1 s (mouse button) | long wall (within reach): that stretch turns into the nearest material (≈6 m); stays while held + 15 s |
| click on a monumental wall | open the material's card |
| I | developer stats (fps, particles) + hand reach rings |
| R | reset collective memory |
| N | sound on/off (was S; S now walks) |
| T | dark / light theme (`?theme=light` to start light) |
| V | view: walk → overview → Wall 1 → Wall 2 → far / near monumental wall (each straight on) → plan |
| touchpad 2 fingers | other views: swipe to turn the camera around the view · pinch: zoom |
| 0 | walking: back to the entrance · other views: reset the camera |

Hand tracking (MediaPipe camera input) and the on-screen controls panel were removed on this branch: the mouse
is the hand, the controls are in the hint at the bottom and in this README.

## Known limitations

- Pointer lock only starts on a real click (browsers refuse it otherwise), and Chrome refuses it for about a
  second after Esc; a refused lock falls back to clicks-as-presses briefly, twice refused it stays that way
  (right-drag to look).
- The end zones beyond the corridor's open ends have no ceiling (they open into the exhibition halls) and
  only reach as far as the monumental walls; the halls themselves aren't modelled.
- The floor reflects the particles, not the solid walls or ceiling; there are no cast shadows (the lights
  are soft fills following the projection).
- The procedural textures take a moment to compute at load (part of the start-up).
