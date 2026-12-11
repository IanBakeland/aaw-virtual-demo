import * as THREE from 'three';
import { CFG, THEMES } from './config.js';
import { CATEGORIES } from './materials.js';
import { clamp, setMsg } from './utils.js';
import { nodes, hands, player } from './state.js';
import { camera, ROOM, SURF, VIEWS, view, orbit, pick, fitCamera, updateCamera, roomEdges, roomSolids, freeZones } from './scene/room.js';
import { initWalk, updateWalk, startWalk, requestLock, releaseLock } from './interaction/walk.js';
import { sound, toggleSound, updateSound, chime, setCalmSound } from './sound.js';
import { createLeds } from './scene/leds.js';
import { createHalls } from './scene/halls.js';
import { createLights } from './scene/lights.js';
import { createXR } from './interaction/xr.js';
import { createWeb } from './sim/web.js';
import { createWall } from './sim/wall.js';
import { createTouchCall } from './interaction/touchwall.js';

// ─── Entry point ────────────────────────────────────────────────────────────
// Builds the scene from the modules, routes input (mouse, keys, VR) to the hands, and runs the frame loop:
//   move (walk / VR) → camera → hands → simulations (the particle walls: TVs, interactive screen, portal) → render → sound, overlay

// ─── Renderer + camera ──────────────────────────────────────────────────────
const canvas = document.getElementById('gl');
// antialiasing only on a headset: MSAA is nearly free on its tiled GPU, and edges shimmer in VR
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: CFG.vr, alpha: true, stencil: true }); }
catch { /* no WebGL at all: reported below */ }
// WebGL 2 is required (float render targets, the material wall's GLSL 3); three would fall back to WebGL 1
// and every material-wall shader would fail, so stop here with a message instead of a broken page
if (!renderer?.capabilities.isWebGL2) {
  setMsg('This demo needs WebGL 2: use a recent Chrome, Edge, Firefox or Safari with hardware acceleration on.');
  throw new Error('WebGL 2 not available');
}
renderer.setPixelRatio(Math.min(CFG.maxPixelRatio, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight, false);
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;   // the frame clears once itself (see frame); the offscreen passes manage their own
// soft roll-off of the room's highlights, detail kept in the dark tones; the particles' shader doesn't
// include tone mapping, so their colours stay exactly as they are
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = CFG.exposure;
const scene = new THREE.Scene();
const edges = roomEdges();
scene.add(edges);
// The interior as solid geometry (walking through it), lit softly; fog gives the corridor its depth
const solids = roomSolids(renderer.capabilities.getMaxAnisotropy());
const leds = createLeds();   // the white LED lines in the floor along the zebra crossing
solids.group.add(createHalls(renderer.capabilities.getMaxAnisotropy()));   // the two exhibition halls at the ends, in daylight
const zones = freeZones();   // the emergency routes, shown on the plan
scene.add(solids.group, leds.group, zones);
const lights = createLights(renderer, scene, { fixtures: solids.fixtures, ledColor: leds.average });
edges.visible = false;   // the solid room has real edges; the hairlines are for the open views
scene.fog = new THREE.Fog(0x141418, 12, 170);
const hall = new THREE.Color();   // the halls beyond the open ends: dark (set per theme in applyTheme)
scene.background = hall;
const walking = () => !!VIEWS[view.i].walk;

// ─── The corridor TVs (web.js): the particle wall as one strip over the four TVs ──
CATEGORIES.forEach(c => { c.col = new THREE.Color(); });   // set per theme in applyTheme (the screens' light)
const web = createWeb(renderer);
scene.add(...web.objects);
// live tuning from the console, e.g. dataWeb.touchWall.cfg.field.bloom = 0.6
window.dataWeb = { CFG, uniforms: web.wall.uniforms, player, leds, scene, renderer, camera, get fps() { return fps; } };

// ─── The particle wall (wall.js) on the interactive screen and the portal ───
// TouchWall's particle system. The interactive screen shows its own wall (7 × 3 m) and is touched; the
// portal's two LED walls show one wall twice its depth long (6 × 2.5 m, as in TouchDesigner), unrolled from
// the left wall's entrance past the far end and back along the right one, so the forms flow round from one
// wall onto the other. Its foil ceiling shows both mirrored (stencil 3), so the tunnel looks twice as high.
// The touch wall mesh is rotated 180° around Y to face into the room, so its local +X points to world -X;
// that's why p.x is negated when mapping back to world space (here) and into wall space (updateWalls).
const touchWall = createWall(renderer, { name: 'touch', w: CFG.endWallW, h: CFG.endWallH,
  onTouch: (cat, p) => chime(cat, new THREE.Vector3(-p.x, p.y + CFG.endWallH / 2, 0).multiplyScalar(CFG.unitsPerMetre).setZ(ROOM.zEnd), 0.6) });
const portalWall = createWall(renderer, { name: 'portal', w: 2 * CFG.portalDepth, h: CFG.portalH });
const wallScreens = [touchWall.screen(0, 1, ROOM.endW, ROOM.endH)];
wallScreens[0].rotation.y = Math.PI;   // facing into the room
wallScreens[0].position.set(0, ROOM.endH / 2, ROOM.zEnd - 0.01 * CFG.unitsPerMetre);
for (const side of [-1, 1]) for (const dim of [1, CFG.foilDim]) {
  const { R, h, D, z } = ROOM.arch, m = portalWall.screen(side < 0 ? 0 : 0.5, 0.5, D, h, dim);
  m.rotation.y = -side * Math.PI / 2;
  m.position.set(side * (R + 0.01 * CFG.unitsPerMetre), h / 2, z);
  if (dim < 1) {   // foil reflection: flip vertically around y = h (ceiling plane) and clip to the foil's stencil (ref 3)
    m.scale.y = -1; m.position.y = 1.5 * h; m.renderOrder = 1;
    Object.assign(m.material, { side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      stencilWrite: true, stencilRef: 3, stencilFunc: THREE.EqualStencilFunc });
  }
  wallScreens.push(m);
}
scene.add(...wallScreens);
wallScreens.push(...web.screens);   // (in the scene through web.objects) dimmed with the others
const touchCall = createTouchCall();   // the call to touch it (touchwall.js), in front of whoever stands there
scene.add(touchCall.group);
Object.assign(window.dataWeb, { touchWall, portalWall });
// The interactive screen, the TVs and the portal are tens of metres apart, so you never see two up close at
// once: step the one you're at (walking: the nearest; a view: the one it shows) every frame (walking: every
// wallStep s, VR every other frame) and the others at ~8 Hz; the views that show all three (overview, plan)
// step each at wallAll. Accumulating wallDt keeps motion speed consistent when a throttled wall does step.
const wallDt = [0, 0, 0];   // time since the touch wall, the TVs, the portal last moved
function updateWalls(dt) {
  const k = CFG.unitsPerMetre, z = player.pos.z, v = VIEWS[view.i];
  const near = walking() ? (z > ROOM.front ? 0 : z < -ROOM.front ? 2 : 1)
    : v.surf === SURF.endNear ? 0 : v.surf === SURF.wall2 ? 1 : v.portal ? 2 : -1;
  // Convert active pressing hands from world units to the touch wall's local metres (centred at y = endWallH/2, X flipped)
  const touching = hands.filter(h => h.active && h.pinchT > 0.5).map(h => ({ x: -h.target.x / k, y: h.target.y / k - CFG.endWallH / 2 }));
  [dt => touchWall.update(dt, touching), dt => web.update(dt, walking()), dt => portalWall.update(dt)].forEach((step, i) => {
    wallDt[i] += dt;
    if (wallDt[i] < (i === near ? (walking() ? CFG.wallStep : 0) : near < 0 ? CFG.wallAll : CFG.wallFar)) return;
    step(wallDt[i]);
    wallDt[i] = 0;
  });
}

// ─── Mouse: acts as hand 0 whenever no real hand is visible ─────────────────
const mouse = { x: 0, y: 0, inside: false, down: false };
const hint = document.getElementById('hint');
canvas.addEventListener('pointermove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; mouse.moved = true;
});
canvas.addEventListener('pointerleave', () => { mouse.inside = false; mouse.down = false; });
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  if (walking() && !player.locked && !player.lockFailed) { requestLock(canvas); return; }   // the first click steps in
  mouse.down = true;
});
initWalk(canvas, walking);
startWalk();
window.addEventListener('pointerup', () => { mouse.down = false; });
// Touchpad: two-finger swipe turns the camera around the current view, pinch zooms (browsers send a
// pinch as a wheel event with ctrlKey). A mouse wheel turns it up/down.
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (walking()) return;   // walking: you turn by looking around
  if (e.ctrlKey) orbit.zoom = clamp(orbit.zoom * Math.exp(e.deltaY * 0.01), 0.3, 2.5);
  else {
    orbit.yaw += e.deltaX * 0.0025;
    orbit.pitch = clamp(orbit.pitch + e.deltaY * 0.002, -1.2, 1.2);
  }
}, { passive: false });
const resetOrbit = () => Object.assign(orbit, { yaw: 0, pitch: 0, zoom: 1 });

// ─── VR ─────────────────────────────────────────────────────────────────────
// In the headset you always walk
const xr = createXR(renderer, scene, {
  onEnter: () => { if (!sound.on) toggleSound(); },   // the button's click: sound needs one
  onStart: () => { setView(0); hint.style.opacity = 0; },
  onEnd: () => { camera.fov = CFG.fov; resize(); },   // (the headset left its own field of view on the camera)
});

const tmpTarget = new THREE.Vector3(), tmpTip = new THREE.Vector3(), tmpPrev = new THREE.Vector3(), tmpVel = new THREE.Vector3(), aim = new THREE.Vector2();
// at: the point on a screen the hand is on (null: none) · down: pressing
// Only the touch wall answers a hand: the corridor screens follow whoever walks past (uWindK), the portal is
// only the particle system
function aimHand(h, at, down) {
  if (!at || !atEnd(at)) { h.active = false; return; }
  if (!h.active) { h.pos.copy(at); h.vel.set(0, 0, 0); }
  h.active = true; h.target.copy(at); h.pinchT = down ? 1 : 0;
}
function updateHands(dt) {
  // in VR your own hands (xr.js). Otherwise the mouse is the hand: with the pointer locked it points where
  // you look (the centre of the view), otherwise where the cursor is. Walking, it only reaches walls within
  // arm's length (CFG.reach).
  // The touch wall answers only a real touch: walking, your hand must reach it (touchReach); in VR it's your
  // fingertip at the wall (touchNear stirs, touchDepth or through it touches), or a controller (or pinching
  // hand) within touchReach pressing its trigger, or a hand pointing at it within touchReach and reaching
  // out (fingertip pokeReach from the head: a touch in the air); never a ray from afar.
  const k = CFG.unitsPerMetre;
  if (xr.on) {
    const tips = xr.tips();
    xr.aim().forEach(([at, down, dist], i) => {
      const t = tips[i];
      const h = hands[i];
      if (t && t.z > ROOM.zEnd - CFG.touchNear * k && t.z < ROOM.zEnd + 0.3 * k && Math.abs(t.x) <= ROOM.endW / 2 && t.y <= ROOM.endH) {
        // touching from touchDepth, let go only 3 cm further out: a trembling fingertip doesn't tap twice
        h.touching = ROOM.zEnd - t.z < (CFG.touchDepth + (h.touching ? 0.03 : 0)) * k;
        aimHand(h, tmpTip.set(t.x, t.y, ROOM.zEnd - CFG.hoverLift), h.touching);
      } else {
        h.touching = false;
        const ok = at && dist < CFG.touchReach * k;
        // reaching out at the touch wall is a touch; let go only 5 cm further back, so it doesn't flicker
        h.poking = !!(t && ok && atEnd(at)) && Math.hypot(t.x - camera.position.x, t.z - camera.position.z) > (CFG.pokeReach - (h.poking ? 0.05 : 0)) * k;
        aimHand(h, ok && at, down || h.poking);
      }
    });
  } else {
    aim.set(player.locked ? 0 : mouse.x / innerWidth * 2 - 1, player.locked ? 0 : 1 - mouse.y / innerHeight * 2);
    const ok = (player.locked || mouse.inside) && pick(aim.x, aim.y, CFG.hoverLift, tmpTarget)
      && (!walking() || camera.position.distanceTo(tmpTarget) < CFG.touchReach * k);
    aimHand(hands[0], ok && tmpTarget, mouse.down);
  }

  hands.forEach((h, i) => {
    tmpPrev.copy(h.pos);
    // Frame-rate independent exponential smoothing (normalised to a 60 fps baseline)
    h.pos.lerp(h.target, 1 - Math.pow(1 - CFG.handSmooth, dt * 60));
    h.pinch += (h.pinchT - h.pinch) * Math.min(1, dt * 10);
    // Clamp velocity so sudden cursor jumps or tracking glitches don't spike audio or particle forces
    tmpVel.subVectors(h.pos, tmpPrev).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 12);
    h.vel.lerp(tmpVel, 0.3);
  });
}

const atEnd = p => p.z > ROOM.front + 0.5;   // on the interactive screen (the touch wall)

// ─── Emergency: calm white light, sound off, exits lit (E) ──────────────────
let calm = 0;
function setCalm(on) {
  calm = on ? 1 : 0;
  setCalmSound(on);
  solids.setLit(on || CFG.houseLights > 0);
  document.getElementById('viewLabel').textContent = on ? 'Emergency · calm light · sound off · exits free' : VIEWS[view.i].name;
}

// ─── Themes: dark (noir d'ivoire) or light (blanc ivoire) ────────────────────
function applyTheme(name) {
  const th = THEMES[name];
  CFG.theme = name;
  document.body.dataset.theme = name;
  for (const c of CATEGORIES) { c.color = c.colors[name]; c.col.set(c.color); }
  edges.material.color.setStyle(`rgb(${th.ink})`);
  solids.setTheme(th.room);
  scene.fog.color.set(th.room.fog);
  hall.set(th.room.fog).multiplyScalar(name === 'dark' ? 0.35 : 1);
}

// ─── Overlay: labels, hand rings ────────────────────────────────────────────
const overlay = document.getElementById('overlay'), octx = overlay.getContext('2d');
let debug = false;
const tmpScreen = new THREE.Vector3(), tmpRight = new THREE.Vector3();
function toScreen(v) {
  const p = tmpScreen.copy(v).project(camera);
  return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight, p.z < 1];   // [x, y, in front of the camera]
}
function drawOverlay() {
  octx.clearRect(0, 0, innerWidth, innerHeight);
  if (walking() && player.locked) {   // where you look (and point)
    octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},.7)`;
    octx.beginPath(); octx.arc(innerWidth / 2, innerHeight / 2, 2, 0, Math.PI * 2); octx.fill();
  }
  for (const h of hands) {
    if (!h.active) continue;
    const [x, y] = toScreen(h.pos);
    // Project a point one handRadius to the camera's right (matrixWorld column 0) to get its radius in screen pixels
    const [xr] = toScreen(tmpRight.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(CFG.handRadius).add(h.pos));
    octx.strokeStyle = `rgba(${THEMES[CFG.theme].ink},${debug ? 0.5 : 0.25})`;
    octx.lineWidth = 1;
    octx.beginPath();
    octx.arc(x, y, (debug ? Math.abs(xr - x) : 10 + (1 - h.pinch) * 8), 0, Math.PI * 2);
    octx.stroke();
  }
}

// ─── UI ─────────────────────────────────────────────────────────────────────
const statsEl = document.getElementById('stats'), panel = document.getElementById('panel');
let fps = 60, lastStats = 0;
function updateStats(now) {
  if (now - lastStats < 300 || panel.classList.contains('hidden')) return;
  lastStats = now;
  const remembered = nodes.filter(n => n.mem > 0.05).length;
  statsEl.textContent =
    `fps          ${fps.toFixed(0)}\n` +
    `particles    ${((touchWall.count + portalWall.count + web.wall.count) / 1000).toFixed(0)}k · ${nodes.length} materials\n` +
    `pointer      ${player.locked ? 'locked' : 'free'}\n` +
    `remembered   ${remembered} materials\n` +
    `sound        ${sound.on ? 'on' : 'off'}${calm ? ' · emergency' : ''}`;
}
window.addEventListener('keydown', e => {
  switch (e.key.toLowerCase()) {
    case 'i': debug = !debug; panel.classList.toggle('hidden', !debug); break;   // developer stats + hand reach rings
    case 'r': nodes.forEach(n => { n.mem = 0; }); break;
    case 'n': toggleSound(); break;    // (S walks)
    case 'e': setCalm(!calm); break;   // emergency
    case 't': applyTheme(CFG.theme === 'dark' ? 'light' : 'dark'); break;
    case '0': if (walking()) startWalk(); else resetOrbit(); break;
    case 'v': if (!xr.on) setView((view.i + 1) % VIEWS.length); break;   // walk → overview → portal → each pair of screens, the interactive screen straight on → plan
  }
});
function setView(i) {
  view.i = i;
  resetOrbit();
  if (!walking()) releaseLock();
  // the solid interior shows from inside (walking, overview, portal); the straight-on views and the
  // plan look from outside it, so they keep the open look
  solids.group.visible = leds.group.visible = !!(VIEWS[view.i].walk || VIEWS[view.i].overview || VIEWS[view.i].portal);
  scene.background = solids.group.visible ? hall : null;   // inside: the halls beyond the open ends; outside: the page
  edges.visible = !solids.group.visible;
  zones.visible = !!VIEWS[view.i].plan;
  if (!calm) document.getElementById('viewLabel').textContent = VIEWS[view.i].name;
}
let tvAlpha = 1;
function updateView(dt) {
  if (!xr.on) updateCamera(dt);
  else { ROOM.refDist = VIEWS[0].refDist; ROOM.farDepth = VIEWS[0].farDepth; }   // the headset moves the camera (walk view)
  const s = VIEWS[view.i].surf, want = !s || s === SURF.wall2 ? 1 : 0;   // the TVs, unless another screen is viewed straight on
  tvAlpha += (want - tvAlpha) * (1 - Math.exp(-dt * 4));
  // every screen at its own brightness (a mirror, the foil: dimmer), dimmed in an emergency
  for (const m of wallScreens) m.material.uniforms.uDim.value = m.userData.dim * (1 - 0.75 * calm) * (m.userData.tv ? tvAlpha : 1);
}

function resize() {
  if (xr.on) return;   // the headset sets its own size
  fitCamera(innerWidth / innerHeight);
  updateView(Infinity);   // snap camera immediately to the new aspect ratio instead of gliding
  renderer.setSize(innerWidth, innerHeight, false);
  const dpr = Math.min(CFG.maxPixelRatio, devicePixelRatio);
  overlay.width = innerWidth * dpr; overlay.height = innerHeight * dpr;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// The hint at the bottom: how to step in while walking without the pointer locked
let hintText = '';
function updateHint() {
  const text = walking() && !player.locked
    ? (player.lockFailed ? 'W A S D to walk · drag with the right mouse button to look · touch the big screen up close'
      : 'Click to step in · W A S D to walk past the screens · touch the big screen up close · Esc to let go')
    : walking() || mouse.moved ? '' : 'Press V to walk · touch the big screen';
  if (text !== hintText) { hintText = text; hint.textContent = text; }
  hint.style.opacity = text ? 1 : 0;
}

// ─── Main loop ──────────────────────────────────────────────────────────────
// whoever the touch wall senses in front of it: you, walking (or in VR); in the other views the cursor on it
function sensed() {
  const p = player.pos, k = CFG.unitsPerMetre;
  if (walking()) return p.z < ROOM.zEnd && p.z > ROOM.zEnd - CFG.senseDist * k && Math.abs(p.x) < ROOM.endW / 2 + 0.5 * k ? p : null;
  return hands[0].active && atEnd(hands[0].target) ? hands[0].target : null;
}
let last = performance.now(), time = 0;
function frame() {
  const now = performance.now();   // (not the loop's own time: a headset's clock may start elsewhere)
  // Cap dt at 1/30 s so tab-switches or frame hiccups can't cause huge jumps or unstable springs
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now; time += dt;
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  if (xr.on) xr.update(dt); else if (walking()) updateWalk(dt);
  lights.update(dt, calm);
  updateView(dt);
  updateHands(dt);
  touchCall.update(dt, time, sensed(), touchWall.touched);
  // Temporarily disable XR so Three.js doesn't override our offscreen simulation passes with the stereo headset camera
  renderer.xr.enabled = false;
  updateWalls(dt);
  renderer.xr.enabled = true;
  renderer.clear();
  renderer.render(scene, camera);
  updateSound(camera);
  if (!xr.on) { updateHint(); drawOverlay(); }   // the page's overlay doesn't show in the headset
  updateStats(now);
}
applyTheme(CFG.theme);
lights.precompile();
renderer.setAnimationLoop(frame);   // the page's frames, or the headset's while in VR
// Offline (sw.js): only on the published https site, so local development never serves stale files
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
