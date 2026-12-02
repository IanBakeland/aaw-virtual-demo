# Refactor and optimisation, December 2026

A record of the audit, what changed and how it was measured. Base: commit `752ed05` on `feature/expo-halls`.

## Audit: what was found

| # | Finding | Impact | Action |
|---|---|---|---|
| 1 | The ceiling light pool (6 spot lights) was kept in the scene at intensity 0 for the whole event | three.js shades every lit pixel for every light, lit or not: ~30% of the frame | **Fixed**: hidden while dark, precompiled for the emergency |
| 2 | The material wall's 20 photos were fetched and decoded one after another | Slow first load on a real network | **Fixed**: in parallel |
| 3 | `main.js` (≈600 lines) built the corridor particle system, owned every light, and ran input, UI and the loop | Hard to read and to change one part safely | **Split** into `sim/web.js`, `scene/lights.js` and the entry point |
| 4 | Dead code from removed features (cards, arch interaction, node names, unused exports) | Misleading for whoever reads it next | **Removed** |
| 5 | Corridor shaders still handled four surfaces, though particles now live only on Wall 2 | Wasted GPU branches, harder to read | **Simplified** to the one surface |
| 6 | The touch wall's chime used the photo *group* index as the category | Wrong bell for some photos | **Fixed**: photos map to their category by name |
| 7 | No WebGL 2 or the CDN unreachable → blank page | Confusing at a fair | **Fixed**: a message in `#msg` |
| 8 | 14 modules flat in `js/` | Structure doesn't show the architecture | **Grouped**: `sim/`, `scene/`, `interaction/`, `experiments/` |
| 9 | README was a change log of superseded features; AGENTS.md had wrong defaults and controls | New readers get a wrong picture | **Rewritten**; plan.md kept as a historical log |
| 10 | No automated checks | Refactors could break the page unnoticed | **Added** `tools/check.mjs`, `tools/smoke.mjs` |
| 11 | Collective memory no longer fills: hands only act on the touch wall, the material spots live on the TVs | A concept feature is silent | **Kept and documented** (needs a design decision) |
| 12 | Procedural textures take ≈0.5 s of the main thread at load | Slower start | Not changed: one-time cost, simple code |
| 13 | three.js from a CDN | First load needs internet | Documented; vendoring suggested |

**Dependencies:** a single runtime dependency, three.js 0.160.0, pinned in the importmap. It is not the
latest release, but upgrading would risk the WebXR and `GPUComputationRenderer` behaviour that has been tested
on the Quest, for no feature the demo needs. Kept. There is no npm, so there's no dependency tree to audit.

## How performance was measured

- **Machine:** Apple M4 (MacBook), Chromium (headless, ANGLE on Metal), 1280×720, pixel ratio 1.
- **Uncapped:** `--disable-gpu-vsync --disable-frame-rate-limit`, so the differences show above 60 Hz.
- **Method:** frames counted with `requestAnimationFrame` over 2 s windows per view (the demo's own smoothed fps
  readout proved too noisy). Before (`752ed05`) and after were served side by side on two ports and measured
  alternately, two rounds each, with a fresh browser profile per run.
- **Variance:** the same build differs by up to ±10% between runs, so only differences beyond that are claimed.

## Results

Uncapped fps per view, two runs each (before → after):

| View | Default (368² ≈ 135k) | `?n=256` (66k) |
|---|---|---|
| Walk (start) | 102–121 → **155–162** | 105–107 → **156–159** |
| Overview | 73–84 → **106** | 76–77 → **108–110** |
| Portal | 194–230 → 197–204 | 207–216 → 217–225 |
| Screens, half 1 / half 2 | 225–241 → 221–236 | 253–272 → 252–263 |
| Interactive screen | 235–264 → 230–235 | 255–267 → 258–266 |
| Plan | 159–164 → 156–159 | 208–217 → 213–220 |

At a normal 60 Hz display every view holds 60 fps, before and after. The gain is headroom: about 45% in the
views that see the corridor, which matters most in VR and on weaker laptops. The views that look away from the
corridor didn't change, as expected. The particle count barely matters on this GPU: the frame cost is in lit
pixels × lights, not in particles.

Other measurements:

| What | Before | After |
|---|---|---|
| First emergency press (**E**) | 1.8 s freeze (shader recompile + Metal pipeline build) after hiding the lights | **28 ms** (precompiled + one warm frame), same as before the change |
| Material wall photos, cold load with 80 ms network latency | 4.0 s | **1.6 s** |
| Idle for 4 minutes (default) | | 0 NaN, 0 particles outside the corridor, 60 fps, console clean |

Where the remaining time goes (overview, measured by switching parts off): the LED lines' point lights and the
screens' area lights cost the most (without them 161 and 154 fps). Both are visible light in the design, so they
stay; `CFG.ledLightEvery` and `CFG.screenLight` are the knobs, and the VR profile already lowers them.

## What was not tested

- **VR on the Quest 2** after these changes. The changes don't touch `xr.js`, but fps in the headset was not
  measured.
- **Real pointer lock** (mouse-look). Headless Chrome refuses it; the click-to-press fallback was tested, and
  mouse-look was not.
- **Sound by ear.** Only checked for errors and for the correct bell (oscillator frequencies spied in the browser).
- **Other browsers** (Safari, Firefox) and other GPUs.
