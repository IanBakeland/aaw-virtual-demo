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
js/room.js        the room: two facing walls + mirror floor, views/camera, screen → wall raycast
js/reveal.js      material reveal on the long walls: slots for several visitors, transition, overlap
js/shapes.js      the material shapes (strata, truss, crystal, facade, weave, grain, growth)
js/config.js      tuning values (CFG)
js/shaders.js     GLSL: simulation + particle rendering
js/tracking.js    MediaPipe hand tracking (optional, loaded on first use)
js/sound.js       Web Audio ambience (optional)
js/swatch.js      generated placeholder images per material
js/state.js       shared state (view size, nodes, hands)
js/utils.js       seeded random, clamp, status message
```

## Controls

| Key | Action |
|-----|--------|
| mouse move | stir the particles |
| hold 1 s (mouse / pinch / tracked hand held still) | long wall: that stretch turns into the nearest material (≈6 m); stays while held + 5 s |
| click / pinch on a monumental wall | open the material's card |
| C | hand tracking on/off |
| D | debug: camera preview + rings |
| M | mirror camera |
| R | reset collective memory |
| S | sound on/off |
| T | dark / light theme (`?theme=light` to start light) |
| V | view: overview → Wall 1 → Wall 2 → far / near monumental wall (each straight on) → plan (from above) |
| touchpad 2 fingers | swipe: turn the camera around the view · pinch: zoom |
| 0 | reset the camera to the current view |
| H | hide the panel |
