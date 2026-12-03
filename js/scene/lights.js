import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CFG } from '../config.js';
import { CATEGORIES } from '../materials.js';
import { camera, ROOM } from './room.js';

// ─── Light in the dark corridor ─────────────────────────────────────────────
// During the event the corridor is dark (skylight covered, tube lights off): the TVs, the interactive screen
// and the portal are the main light, each in the colour it shows; light off the floor bounces back up; a low
// fill keeps the black curtains readable. In an emergency the tube lights come on and the screens dim.
// Every light costs every lit pixel, so: area lights only where VR can afford them, and the ceiling lights
// only exist (visible) while they're lit.
const k = CFG.unitsPerMetre;

// A fixed pool of lights moves to where it's needed and fades in and out (free lights move while dark), so
// nothing pops. Hidden while all of it is dark (see update).
function lightPool(renderer, scene, count, range, spot = false) {
  const lights = Array.from({ length: count }, () => {
    const l = spot ? new THREE.SpotLight(0xffffff, 0, range * k, CFG.ceilingCone, 0.85, 2)
      : new THREE.PointLight(0xffffff, 0, range * k, 2);
    l.userData = { key: null, want: 0 };
    l.visible = false;   // dark (see update)
    scene.add(l);
    if (spot) scene.add(l.target);
    return l;
  });
  let warm = false;   // draw one frame lit, dark (precompile)
  return {
    // wanted: [{ key, pos, color, intensity, target? }], most important first
    assign(wanted) {
      const keys = new Set(wanted.map(w => w.key));
      for (const l of lights) if (!keys.has(l.userData.key)) l.userData.want = 0;
      for (const w of wanted) {
        const l = lights.find(l => l.userData.key === w.key) ?? lights.find(l => !l.userData.key);
        if (!l) continue;
        if (l.userData.key !== w.key) {
          l.userData.key = w.key; l.position.copy(w.pos); l.color.copy(w.color);
          if (w.target) l.target.position.copy(w.target);
        }
        l.userData.want = w.intensity;
      }
    },
    update(dt) {
      for (const l of lights) {
        l.intensity += (l.userData.want - l.intensity) * (1 - Math.exp(-dt * 3));
        if (!l.userData.want && l.intensity < 0.01) { l.intensity = 0; l.userData.key = null; }
      }
      // A light at intensity 0 still costs every lit pixel (the ceiling lights are off for the whole event:
      // ~30% of the frame), so the pool is hidden while all of it is dark. All or nothing: the light count
      // then has only two states, so the materials compile once for each and switching back is free.
      const on = warm || lights.some(l => l.intensity > 0);
      warm = false;
      if (on !== lights[0].visible) for (const l of lights) l.visible = on;
    },
    // Prepare the lit variant during loading, so the first time the pool lights up (an emergency) doesn't
    // stall: compile it in the background, then draw one frame with the (dark) pool present, because the
    // GPU driver (ANGLE on Metal) only finishes its pipelines on a real draw. Materials keep both variants.
    precompile() {
      for (const l of lights) l.visible = true;
      renderer.compileAsync(scene, camera).then(() => { warm = true; }, () => {});
      for (const l of lights) l.visible = false;
    },
  };
}

// fixtures: the tube lights' positions (roomSolids) · ledColor: the LED lines' colour (createLeds)
export function createLights(renderer, scene, { fixtures, ledColor }) {
  // soft fill; from below it stands in for the light bounced off the lit floor, which shows the ceiling's panels
  const fill = new THREE.HemisphereLight(0xffffff, 0xe8dccb, CFG.ambient);
  const daylight = new THREE.DirectionalLight(0xf2f5ff, CFG.daylight);   // through the skylight, from above
  daylight.position.set(0.3, 1, 0.15);
  daylight.visible = !CFG.skylightCovered;   // (a dark light still costs every lit pixel)
  scene.add(fill, daylight);

  // The tube lights: a wide, soft cone straight down that reaches both walls at an angle and leaves a pool on
  // the floor. Only those around where you look are lit (further away the fog takes over).
  const ceiling = lightPool(renderer, scene, CFG.ceilingLights, CFG.ceilingRange, true);
  const warm = new THREE.Color(0xffe6c8), focus = new THREE.Vector3();
  let pickIn = 0;

  // Each screen throws the colour it shows across the floor and onto the curtains opposite (an area light the
  // size of the screen); the portal lights its passage; the floor bounces some back up (white as the LED lines),
  // lifting the curtains and the ceiling a little.
  RectAreaLightUniformsLib.init();
  const screenLights = [];
  const screenLight = (x, y, z, w, h, lookZ) => {
    if (!CFG.screenLight) return;   // VR: too heavy per pixel on a headset
    const l = new THREE.RectAreaLight(0xffffff, CFG.screenLight, w, h);
    l.position.set(x, y, z);
    l.lookAt(0, y, lookZ);
    scene.add(l);
    screenLights.push(l);
  };
  for (const st of ROOM.stations)   // the TVs on Wall 2, then the interactive screen
    screenLight(ROOM.halfW - 0.02, ROOM.screen.y + ROOM.screen.h / 2, st.z, ROOM.screen.w, ROOM.screen.h, st.z);
  screenLight(0, ROOM.endH / 2, ROOM.zEnd - 0.02, ROOM.endW, ROOM.endH, 0);
  const portalLight = new THREE.PointLight(0xffffff, CFG.portalLight, CFG.portalRange * k, 2);
  portalLight.position.set(0, ROOM.arch.h * 0.6, ROOM.arch.z);
  const bounce = new THREE.HemisphereLight(0x000000, 0xffffff, CFG.bounce);
  bounce.groundColor.copy(ledColor);
  scene.add(portalLight, bounce);
  const avgCol = new THREE.Color();

  return {
    precompile: () => ceiling.precompile(),
    // calm: emergency mode (0 or 1)
    update(dt, calm) {
      // Re-rank fixtures at ~3 Hz (every 0.3 s) instead of every frame. In Three.js the camera looks down its
      // local -Z axis, so multiplying matrixWorld column 2 by -8 places `focus` 8 world units ahead of the viewer.
      if ((pickIn -= dt) <= 0) {
        pickIn = 0.3;
        focus.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-8).add(camera.position);
        ceiling.assign([...fixtures].sort((a, b) => a.distanceToSquared(focus) - b.distanceToSquared(focus))
          .slice(0, CFG.ceilingLights).map(p => ({ key: p, color: warm,
            intensity: CFG.ceilingIntensity * (calm ? 3 : CFG.houseLights),   // off during the event, bright in an emergency
            pos: p.clone().setY(p.y - 0.05 * k), target: p.clone().setY(0) })));   // straight down
      }
      ceiling.update(dt);
      // the screens show the whole web: their light is its average colour (follows the theme); dimmed in an emergency
      avgCol.setRGB(0, 0, 0);
      for (const c of CATEGORIES) avgCol.add(c.col);
      avgCol.multiplyScalar(1 / CATEGORIES.length);
      const dim = 1 - 0.75 * calm;
      for (const l of screenLights) { l.color.copy(avgCol); l.intensity = CFG.screenLight * dim; }
      portalLight.color.copy(avgCol);
      portalLight.intensity = CFG.portalLight * dim;
      fill.intensity = CFG.ambient * (calm ? 3 : 1);
    },
  };
}
