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
js/materials.js   material data + material DNA (behaviour): replace the placeholder content here
js/score.js       the composition for the 90 m ("Material Cycle"): spectrum, counterpoint, shapes, poles, wave
js/room.js        the room: two facing walls + mirror floor, views/camera, screen → wall raycast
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
| mouse hold / pinch | open the nearest material |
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
