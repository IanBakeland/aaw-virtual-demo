import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CFG, THEMES } from './config.js';
import { CATEGORIES, PARTNER } from './materials.js';
import { rand, gauss, clamp, setMsg } from './utils.js';
import { nodes, hands, player } from './state.js';
import { camera, ROOM, SURF, VIEWS, view, orbit, surfacePoint, pick, fitCamera, updateCamera, roomEdges, roomSolids,
  freeZones, stationAt } from './room.js';
import { initWalk, updateWalk, startWalk, requestLock, releaseLock } from './walk.js';
import { createHand } from './hand.js';
import { velShader, posShader, pointsVertex, pointsFragment } from './shaders.js';
import { createReveals } from './reveal.js';
import { swatch, swatchCache } from './swatch.js';
import { sound, toggleSound, updateSound, chime, setCalmSound } from './sound.js';
import { createLeds } from './leds.js';
import { createHalls } from './halls.js';
import { createXR } from './xr.js';
import { createTouchWall } from './touchwall.js';

// ─── Renderer + camera ──────────────────────────────────────────────────────
const canvas = document.getElementById('gl');
// antialiasing only on a headset: MSAA is nearly free on its tiled GPU, and edges shimmer in VR
const renderer = new THREE.WebGLRenderer({ canvas, antialias: CFG.vr, alpha: true, stencil: true });
renderer.setPixelRatio(Math.min(CFG.maxPixelRatio, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight, false);
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;   // two passes per frame: the room, then the visitor's hand (see frame)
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
// soft fill; from below it stands in for the light bounced off the lit floor, which shows the ceiling's panels
const fill = new THREE.HemisphereLight(0xffffff, 0xe8dccb, CFG.ambient);
const daylight = new THREE.DirectionalLight(0xf2f5ff, CFG.skylightCovered ? 0 : CFG.daylight);   // through the skylight, from above
daylight.position.set(0.3, 1, 0.15);
scene.add(solids.group, leds.group, zones, fill, daylight);
edges.visible = false;   // the solid room has real edges; the hairlines are for the open views
scene.fog = new THREE.Fog(0x141418, 12, 170);
const hall = new THREE.Color();   // the halls beyond the open ends: dark (set per theme in applyTheme)
scene.background = hall;
const hand = createHand();
const walking = () => !!VIEWS[view.i].walk;

// ─── The web: materials as clouds on the screens, links as filaments ────────
// Every corridor screen carries all 7 categories, in its own shuffled order; the interactive screen
// carries one full set. Each material spot keeps its surface coordinates (a along, b up) as well as its
// position, so the portal's two walls work the same way as the flat screens.
CATEGORIES.forEach(c => { c.col = new THREE.Color(); });   // set per theme in applyTheme
function addCluster(surf, ci, cu, b0, h) {   // all materials of category ci around spot cu on a screen from b0, h high
  const cv = b0 + h * (0.5 + (rand() - 0.5) * 0.3), sc = Math.min(1, 2 * h / ROOM.H);   // smaller clouds on a small screen (a TV)
  for (const [name, desc, image] of CATEGORIES[ci].items) {
    const a = cu + gauss() * 0.45 * sc, b = cv + gauss() * 0.55 * h / ROOM.H;
    nodes.push({ name, desc, image, cat: ci, surf, a, b, pos: surfacePoint(surf, a, b), mem: 0, heat: 0, opens: 0,
      sigma: (0.35 + rand() * 0.35) * sc });
  }
}
const nCat = CATEGORIES.length;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
for (const st of ROOM.stations)
  shuffle([...CATEGORIES.keys()]).forEach((ci, i) => addCluster(SURF.wall2, ci, st.a0 + (st.a1 - st.a0) * (i + 0.5) / nCat, st.b0, st.b1 - st.b0));
for (let ci = 0; ci < nCat; ci++) addCluster(SURF.endNear, ci, ROOM.endW * (ci + 0.5) / nCat, 0, ROOM.endH);
// Twins: the portal carries the materials of the interactive screen, spread along its walls: what is opened
// there glows in the portal, at the other end. (A corridor screen's material is its own twin: the mirror opposite shows it.)
const TWIN = new Map([[SURF.endNear, SURF.arch]]);
for (const n of nodes.slice()) {
  const surf = TWIN.get(n.surf), toArch = surf === SURF.arch;
  if (!surf) { n.twin = n; continue; }
  const a = toArch ? n.a / ROOM.endW * ROOM.arch.L : n.a, b = toArch ? n.b / ROOM.endH * ROOM.arch.D : n.b;
  n.twin = { ...n, surf, a, b, pos: surfacePoint(surf, a, b), twin: n };
  nodes.push(n.twin);
}
// Materials blend into each other: every material leans toward its nearest neighbour of another
// category on the same wall. A wide filament bridges the two, and particles take on the colour of
// whichever side they drift to (see pointsVertex).
nodes.forEach((n, i) => { n.i = i; });
for (const n of nodes) {
  let bd = Infinity;
  for (const m of nodes) {
    const d = m.surf === n.surf && m.cat !== n.cat ? n.pos.distanceTo(m.pos) : Infinity;
    if (d < bd) { bd = d; n.partner = m; }
  }
}
const links = nodes.map(n => [n.i, n.partner.i]);

// ─── GPU simulation ─────────────────────────────────────────────────────────
const SIZE = CFG.size, COUNT = SIZE * SIZE;
const gpu = new GPUComputationRenderer(SIZE, SIZE, renderer);
const pos0 = gpu.createTexture(), vel0 = gpu.createTexture();
const homeData = new Float32Array(COUNT * 4), off = new THREE.Vector3();
for (let i = 0; i < COUNT; i++) {
  let mi;
  if (rand() > CFG.filamentShare) {
    mi = rand() * nodes.length | 0;
    const n = nodes[mi];
    // cloud spread over its screen: wider along it than up
    surfacePoint(n.surf, n.a + gauss() * n.sigma * 1.8, n.b + gauss() * n.sigma, 0, off);
  } else {
    const [a, b] = links[rand() * links.length | 0], t = rand(), na = nodes[a], nb = nodes[b];
    mi = t < 0.5 ? a : b;
    surfacePoint(na.surf, na.a + (nb.a - na.a) * t + gauss() * 0.35, na.b + (nb.b - na.b) * t + gauss() * 0.35, 0, off);
  }
  homeData.set([off.x, off.y, off.z, mi], i * 4);
  pos0.image.data.set([off.x, off.y, off.z, rand()], i * 4);   // w = per-particle seed
  vel0.image.data.set([0, 0, 0, 0], i * 4);                    // w = attachment to a hand
}
const homeTex = Object.assign(new THREE.DataTexture(homeData, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
const reveals = createReveals(homeData, SIZE);   // a stretch of a long wall turning into the selected material
// the interactive screen as a touch wall (touchwall.js): cards and filters around a real touch
const touch = createTouchWall({
  onOpen: (n, p) => chime(n.cat, p, 0.6),
  onFilter: (cat, p) => chime(cat, p, 0.4),
  onPick: n => {   // a card chosen: remembered, and the portal builds itself out of it
    n.opens++;
    n.mem = Math.min(1, n.mem + 0.15);
    chime(n.cat, n.pos);
    portal.show(n.cat);
  },
});
scene.add(touch.group);
const wallUniforms = {   // shared by the simulation and the renderer
  uTime: { value: 0 }, ...reveals.uniforms,
  uO1: { value: SURF.wall1.o }, uN1: { value: SURF.wall1.n }, uO2: { value: SURF.wall2.o }, uN2: { value: SURF.wall2.n },
  uBox: { value: new THREE.Vector3(ROOM.halfW, ROOM.H / 2, ROOM.front) },   // half-size of the room, centred above the floor
  uEnd: { value: new THREE.Vector3(ROOM.zEnd, ROOM.endW / 2, ROOM.endH) },   // interactive screen: z, half-width, height
  uScreen: { value: new THREE.Vector4(Math.abs(ROOM.stations[0].z), Math.abs(ROOM.stations[1].z), ROOM.screen.w / 2, 0) },   // outer, inner TV
  uScreenY: { value: new THREE.Vector2(ROOM.screen.y, ROOM.screen.y + ROOM.screen.h) },
  uArch: { value: new THREE.Vector4(ROOM.arch.z, ROOM.arch.R, ROOM.arch.h, ROOM.arch.D / 2) },
  uArchBuild: { value: new THREE.Vector4(0, 0, 1, 1) },   // set by updatePortal
  uEcho: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uEchoR: { value: CFG.handRadius * 2 },
};

const velVar = gpu.addVariable('textureVelocity', velShader, vel0);
const posVar = gpu.addVariable('texturePosition', posShader, pos0);
gpu.setVariableDependencies(velVar, [posVar, velVar]);
gpu.setVariableDependencies(posVar, [posVar, velVar]);
const vu = velVar.material.uniforms;
Object.assign(vu, wallUniforms, {
  uDt: { value: 0.016 }, tHome: { value: homeTex },
  uHand: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  uWalker: { value: new THREE.Vector4(0, 0, 0, CFG.windReach * CFG.unitsPerMetre) }, uWalkerVel: { value: new THREE.Vector3() }, uWindK: { value: new THREE.Vector4() },
  uEchoVel: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uEchoK: { value: CFG.echoRipple },
  uHandVel: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uPinch: { value: [0, 0] },
  uFold: { value: CFG.fold }, uFoldScale: { value: CFG.foldScale }, uFoldSpeed: { value: CFG.foldSpeed },
  uNoiseScale: { value: CFG.noiseScale }, uNoiseSpeed: { value: CFG.noiseSpeed }, uFlow: { value: CFG.flow },
  uHomeK: { value: CFG.homeK }, uDrag: { value: CFG.drag }, uMaxSpeed: { value: CFG.maxSpeed },
  uRadius: { value: CFG.handRadius }, uGrab: { value: CFG.grab }, uRelease: { value: CFG.release },
  uFollowK: { value: CFG.followK }, uStir: { value: CFG.stir },
  uOrbitOpen: { value: CFG.orbitOpen }, uOrbitPinch: { value: CFG.orbitPinch },
  ...touch.uniforms,
});
Object.assign(posVar.material.uniforms, wallUniforms, { uDt: vu.uDt, tHome: vu.tHome });
window.dataWeb = { CFG, uniforms: vu, reveals, player, leds, scene, get portal() { return portal; }, get fps() { return fps; }, renderer, camera };   // live tuning from the console, e.g. dataWeb.uniforms.uFlow.value = 1
const gpuErr = gpu.init();
if (gpuErr) setMsg('GPU simulation failed: ' + gpuErr);

// ─── Particle rendering ─────────────────────────────────────────────────────
const geo = new THREE.BufferGeometry();
const refs = new Float32Array(COUNT * 2), rnds = new Float32Array(COUNT);
for (let i = 0; i < COUNT; i++) {
  refs[i * 2] = (i % SIZE + 0.5) / SIZE;
  refs[i * 2 + 1] = (Math.floor(i / SIZE) + 0.5) / SIZE;
  rnds[i] = rand();
}
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
geo.setAttribute('ref', new THREE.BufferAttribute(refs, 2));
geo.setAttribute('rnd', new THREE.BufferAttribute(rnds, 1));

const pointsParams = {
  transparent: true, depthWrite: false, depthTest: false,
  vertexShader: pointsVertex(CATEGORIES.length), fragmentShader: pointsFragment,
};
// Per material spot (many, so a texture instead of uniform arrays), two rows:
// row 0 = memory, glow, category, partner · row 1 = position
const nodeData = new Float32Array(nodes.length * 8);
nodes.forEach((n, i) => {
  nodeData.set([0, 0, n.cat, n.partner.i], i * 4);
  nodeData.set([n.pos.x, n.pos.y, n.pos.z, 0], (nodes.length + i) * 4);
});
const nodeTex = Object.assign(new THREE.DataTexture(nodeData, nodes.length, 2, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
// depth-tested against the solid room (the walls sit just behind the particles, see roomSolids), so the
// entrance walls and the corridor's ends hide what is behind them
const pointsMat = new THREE.ShaderMaterial({ ...pointsParams, depthTest: true, uniforms: {
  ...wallUniforms,
  tPos: { value: null }, tVel: { value: null }, tHome: { value: homeTex },
  uSize: { value: CFG.pointSize }, uPR: { value: renderer.getPixelRatio() },
  uCatColor: { value: CATEGORIES.map(c => c.col) },
  tNodes: { value: nodeTex }, uNodes: { value: nodes.length },
  uRefDist: { value: 1 }, uFog: { value: new THREE.Vector2() },
  uWallAlpha: { value: new THREE.Vector4(1, 1, 1, 1) },   // Wall 1, Wall 2, portal, interactive screen: faded out when viewing another straight on
  uDim: { value: 1 }, uFoil: { value: 0 }, uCalm: { value: 0 },
  uShadow: { value: new THREE.Color() }, uLight: { value: new THREE.Color() },   // set per theme in applyTheme
  uShadowMix: { value: 0.3 }, uBoost: { value: 1.15 },
} });
const points = new THREE.Points(geo, pointsMat);
points.frustumCulled = false;
points.renderOrder = 2;
scene.add(points);

// ─── Mirrors ────────────────────────────────────────────────────────────────
// The floor is plain matte concrete: no reflection. The mirrors on Wall 1, opposite the screens: the
// particles mirrored across Wall 1, drawn where its mirrors are (stencil 2). The portal's foil ceiling: its
// LED walls mirrored across the ceiling, drawn on the foil (stencil 3), so the tunnel looks twice as high.
for (const [ref, axis, at, dim, foil] of [[2, 'x', -2 * ROOM.halfW, CFG.mirrorDim, 0], [3, 'y', 2 * ROOM.arch.h, CFG.foilDim, 1]]) {
  const m = new THREE.Points(geo, new THREE.ShaderMaterial({ ...pointsParams,
    uniforms: { ...pointsMat.uniforms, uDim: { value: dim }, uFoil: { value: foil } },
    stencilWrite: true, stencilRef: ref, stencilFunc: THREE.EqualStencilFunc }));
  m.scale[axis] = -1; m.position[axis] = at;
  m.frustumCulled = false;
  m.renderOrder = 1;
  scene.add(m);
}

// ─── Light ──────────────────────────────────────────────────────────────────
// A fixed pool of point lights moves to where it's needed and fades in and out (free lights move while
// dark), so the materials never recompile and nothing pops.
function lightPool(count, range, spot = false) {
  const lights = Array.from({ length: count }, () => {
    const l = spot ? new THREE.SpotLight(0xffffff, 0, range * CFG.unitsPerMetre, CFG.ceilingCone, 0.85, 2)
      : new THREE.PointLight(0xffffff, 0, range * CFG.unitsPerMetre, 2);
    l.userData = { key: null, want: 0 };
    scene.add(l);
    if (spot) scene.add(l.target);
    return l;
  });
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
    },
  };
}
// The recessed ceiling lights: a wide, soft cone straight down that reaches both walls at an angle (showing
// the plaster) and leaves a pool on the floor, without burning the ceiling around the fixture.
// Only those around where you look are lit (further away the fog takes over).
const ceilingLight = lightPool(CFG.ceilingLights, CFG.ceilingRange, true);
const warm = new THREE.Color(0xffe6c8), focus = new THREE.Vector3();
let lightPick = 0;
function updateLight(dt) {
  if ((lightPick -= dt) <= 0) {
    lightPick = 0.3;
    focus.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-8).add(camera.position);   // a little ahead of you
    ceilingLight.assign([...solids.fixtures].sort((a, b) => a.distanceToSquared(focus) - b.distanceToSquared(focus))
      .slice(0, CFG.ceilingLights).map(p => ({ key: p, color: warm, intensity: CFG.ceilingIntensity * (calm ? 3 : CFG.houseLights),   // off during the event, bright in an emergency
        pos: p.clone().setY(p.y - 0.05 * CFG.unitsPerMetre),
        target: p.clone().setY(0) })));   // straight down
  }
  ceilingLight.update(dt);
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
// In the headset you always walk; point sizes follow its pixel ratio (three sets 1 while presenting)
const setPR = () => { pointsMat.uniforms.uPR.value = renderer.getPixelRatio(); };
const xr = createXR(renderer, scene, {
  onEnter: () => { if (!sound.on) toggleSound(); },   // the button's click: sound needs one
  onStart: () => { setView(0); setPR(); hint.style.opacity = 0; },
  onEnd: () => { camera.fov = CFG.fov; setPR(); resize(); },   // (the headset left its own field of view on the camera)
});

const tmpTarget = new THREE.Vector3(), tmpTip = new THREE.Vector3(), tmpPrev = new THREE.Vector3(), tmpVel = new THREE.Vector3(), aim = new THREE.Vector2();
const echoes = hands.map(() => ({ pos: new THREE.Vector3(), w: 0 }));
// at: the point on a screen the hand is on (null: none) · down: pressing
// Only the touch wall answers a hand: the corridor screens follow whoever walks past (uWindK), the portal is
// only the particle system (it builds itself out of a card chosen on the touch wall)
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
        const ok = at && (!atEnd(at) || dist < CFG.touchReach * k);
        // reaching out at the touch wall is a touch; let go only 5 cm further back, so it doesn't flicker
        h.poking = !!(t && ok && atEnd(at)) && Math.hypot(t.x - camera.position.x, t.z - camera.position.z) > (CFG.pokeReach - (h.poking ? 0.05 : 0)) * k;
        aimHand(h, ok && at, down || h.poking);
      }
    });
  } else {
    aim.set(player.locked ? 0 : mouse.x / innerWidth * 2 - 1, player.locked ? 0 : 1 - mouse.y / innerHeight * 2);
    const ok = (player.locked || mouse.inside) && pick(aim.x, aim.y, CFG.hoverLift, tmpTarget)
      && (!walking() || camera.position.distanceTo(tmpTarget) < (atEnd(tmpTarget) ? CFG.touchReach : CFG.reach) * k);
    aimHand(hands[0], ok && tmpTarget, mouse.down);
  }

  hands.forEach((h, i) => {
    tmpPrev.copy(h.pos);
    h.pos.lerp(h.target, 1 - Math.pow(1 - CFG.handSmooth, dt * 60));
    h.pinch += (h.pinchT - h.pinch) * Math.min(1, dt * 10);
    tmpVel.subVectors(h.pos, tmpPrev).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 12);
    h.vel.lerp(tmpVel, 0.3);
    // pressing gathers (on the touch wall it only stirs: the cards appear there, calmly)
    vu.uHand.value[i].set(h.pos.x, h.pos.y, h.pos.z, !h.active ? 0 : h.pinch > 0.5 && !atEnd(h.pos) ? 2 : 1);
    if (h.active) vu.uHandVel.value[i].copy(h.vel); else vu.uHandVel.value[i].set(0, 0, 0);
    vu.uPinch.value[i] = longWallAt(h.pos) ? 0 : h.pinch;   // on the long walls pressing means "hold to reveal": no tight swarm
    // its echo: the same spot on the screen opposite (across the corridor), following a beat behind.
    // The interactive screen's echo is the portal (updatePortal), not a hand.
    const e = echoes[i], atScreen = h.active && !!longWallAt(h.pos);
    tmpTarget.set(-h.pos.x, h.pos.y, h.pos.z);
    if (e.w < 0.01 || e.pos.distanceTo(tmpTarget) > 10) e.pos.copy(tmpTarget); else e.pos.lerp(tmpTarget, 1 - Math.exp(-dt * 3));
    e.w += ((atScreen ? clamp(0.3 + h.vel.length() * 0.15, 0, 1) : 0) - e.w) * Math.min(1, dt * 2);
    vu.uEcho.value[i].set(e.pos.x, e.pos.y, e.pos.z, e.w);
    vu.uEchoVel.value[i].set(-h.vel.x, h.vel.y, h.vel.z).multiplyScalar(e.w);
  });
}

// ─── Collective memory: materials near a hand light up and are remembered ───
// A touched material also glows in its twin (the screen opposite; the portal for the interactive screen).
// A material revealed on a corridor screen beckons from the interactive screen, where its information
// is, and from the portal.
const ENDS = new Set([SURF.arch, SURF.endNear]);
const atEnd = p => p.z > ROOM.front + 0.5;   // on the interactive screen (the touch wall)
function updateMemory(dt) {
  const beacon = new Map();
  for (const r of reveals.active()) beacon.set(r.node.name, Math.max(beacon.get(r.node.name) ?? 0, r.morph));
  const pulse = 0.7 + 0.3 * Math.sin(performance.now() / 300);
  for (const n of nodes) {
    let near = false;
    for (const h of hands) if (h.active && h.pos.distanceTo(n.pos) < CFG.handRadius * 0.8) near = true;
    n.heat = clamp(n.heat + (near ? 2 : -0.7) * dt, 0, 1);
    n.mem = Math.min(1, n.mem + n.heat * CFG.memoryRate * dt);
  }
  nodes.forEach((n, i) => {
    nodeData[i * 4] = n.mem;
    nodeData[i * 4 + 1] = Math.max(n.heat, n.twin.heat * CFG.echo, touch.glow(n), ENDS.has(n.surf) ? (beacon.get(n.name) ?? 0) * pulse : 0);
  });
  nodeTex.needsUpdate = true;
}

// ─── Selecting: pinch (or hold the mouse) near a material ───────────────────
// On a corridor screen the whole screen turns into that material (reveal.js); its information is on the interactive screen, where selecting opens its card
// (and the portal, at the other end, builds itself out of it); the portal works the same way. One card per hand, so two people can read side by side.
const cards = hands.map(() => {
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = '<img alt=""><div class="body"><div class="cat"></div><h2></h2><p></p>' +
    '<div class="meta"><span class="partner"></span><span class="opens"></span></div></div>';
  document.body.appendChild(el);
  return el;
});

function openCard(i, n) {
  const el = cards[i], c = CATEGORIES[n.cat];
  el.querySelector('img').src = n.image || swatch(n);
  el.querySelector('.cat').textContent = c.name;
  el.querySelector('.cat').style.color = c.color;
  el.querySelector('h2').textContent = n.name;
  el.querySelector('p').textContent = n.desc;
  el.querySelector('.partner').textContent = PARTNER;
  el.querySelector('.opens').textContent = `opened ${n.opens}×`;
  if (!xr.on) el.classList.add('show');
  else xr.card(i, { image: n.image || swatch(n), cat: c.name, color: c.color, name: n.name, desc: n.desc,
    partner: PARTNER, opens: `opened ${n.opens}×` });
}

// which corridor wall a hand is at (null: the interactive screen, or nowhere)
const longWallAt = p => Math.abs(p.z) > ROOM.front + 0.5 ? null : p.x < 0 ? SURF.wall1 : SURF.wall2;
// the material nearest along that wall, whatever the height
function nearestOnWall(surf, p) {
  let best = null, bd = Infinity;
  for (const n of nodes) {
    const d = n.surf === surf ? Math.hypot(n.pos.z - p.z, (n.pos.y - p.y) * 0.3) : Infinity;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

// the material on the interactive screen or the portal within pickDist of p, if any
function nearestEnd(p) {
  let best = null, bd = CFG.pickDist;
  for (const n of nodes) {
    const d = ENDS.has(n.surf) ? p.distanceTo(n.pos) : Infinity;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

function updateCards(dt) {
  hands.forEach((h, i) => {
    const el = cards[i];
    // hysteresis so a half-open pinch doesn't flicker the card
    const want = h.active && (h.open ? h.pinch > 0.35 : h.pinch > 0.65);

    // Long walls: holding the mouse button for revealDwell seconds
    // turns the stretch into the nearest material; it stays while held and revealHold seconds after.
    const wall = h.active && longWallAt(h.pos);
    const holding = wall && want;
    h.holdT = holding ? (h.holdT ?? 0) + dt : 0;
    if (!holding) { h.revealNode = null; h.revealAt = null; }
    else if (h.holdT >= CFG.revealDwell) {
      if (!h.revealNode) {
        h.revealNode = nearestOnWall(wall, h.pos);
        h.revealAt = h.pos.clone();
        h.revealNode.opens++;
        h.revealNode.mem = Math.min(1, h.revealNode.mem + 0.15);   // selecting counts extra for the collective memory
        chime(h.revealNode.cat, tmpSound.set(h.pos.x, ROOM.screen.y + ROOM.screen.h, stationAt(h.pos.z).z));   // the station's speaker
      }
      reveals.select(h.revealNode, h.revealAt);   // (again every frame: keeps it showing while held)
    }

    // what the hand is on: the material's name, shown next to it (walking; the touch wall has its cards)
    h.label = !h.active || atEnd(h.pos) ? '' : wall ? nearestOnWall(wall, h.pos).name : nearestEnd(h.pos)?.name ?? '';

    // The portal: pinch / click near a material opens its card (the interactive screen: touchwall.js)
    if (want && !h.open && !wall && !atEnd(h.pos)) {
      const best = nearestEnd(h.pos);
      if (best) {
        h.open = true; h.node = best;
        best.opens++;
        best.mem = Math.min(1, best.mem + 0.15);
        const [hx, hy] = toScreen(h.pos);
        h.cardX = hx; h.cardY = hy;
        openCard(i, best);
        chime(best.cat, best.pos);
        portal.show(best.cat);                                    // the portal builds itself out of it (at the other end, or right here)
      }
    } else if (!want && h.open) {
      h.open = false; h.node = null;
      el.classList.remove('show');
      xr.card(i, null);
    }
    if (!h.open || !h.node) return;
    portal.echoUntil = time + CFG.archEcho;   // the portal stays built while the card is held, and archEcho s after
    if (xr.on) { xr.placeCard(i, h.node); return; }
    // the card floats next to the hand, flipping sides near the right edge
    const [hx, hy] = toScreen(h.pos), w = 280, ht = el.offsetHeight;
    const right = hx + 40 + w < innerWidth - 16;
    const x = right ? hx + 40 : hx - 40 - w;
    const y = clamp(hy - ht / 2, 16, innerHeight - ht - 16);
    h.cardX += (x - h.cardX) * 0.25; h.cardY += (y - h.cardY) * 0.25;
    el.style.transform = `translate(${h.cardX}px, ${h.cardY}px)`;
    h.anchorX = right ? h.cardX : h.cardX + w;
    h.anchorY = h.cardY + 85;
  });
}

// ─── The portal: an LED tunnel that builds itself out of a material ──────────
// Idle, the material web drifts over it (the twins of the interactive screen's materials). A material chosen
// on it (grabbed by the hand, updateCards) or on the interactive screen makes the particles settle into blocks
// of that material, like the stones of a wall (materials.js: arch = block length, rows); walking through it, its chord sounds overhead.
const tmpSound = new THREE.Vector3();
const portal = {
  build: 0, cat: 0, echoUntil: -1, side: 1,
  show(cat) { this.cat = cat; this.echoUntil = time + CFG.archEcho; },
  update(dt) {
    const { arch } = ROOM, k = CFG.unitsPerMetre, p = player.pos;
    const want = time < this.echoUntil ? 1 : 0;   // only a chosen material builds it (here or on the interactive screen)
    this.build += (want - this.build) * (1 - Math.exp(-dt * (want ? 0.9 : 0.5)));
    const side = Math.sign(p.z - arch.z) || 1;   // walking through it, either way
    if (walking() && side !== this.side && Math.abs(p.x) < arch.R) chime(this.cat, tmpSound.set(0, arch.h, arch.z), 1.6);
    this.side = side;
    const [len, rows] = CATEGORIES[this.cat].arch;
    vu.uArchBuild.value.set(this.build, this.cat, len * k, rows);
  },
};

// ─── Light from the screens and the portal, and off the floor ───────────────
// In the dark corridor the screens are the main light: each throws the colour it shows across the floor and
// onto the curtains opposite (an area light the size of the screen; a revealed material takes over its
// colour), and so does the interactive screen; the portal lights its passage in its material's colour. Some
// of the light on the floor bounces back up (a hemisphere light from below, white as the LED lines),
// lifting the curtains and the ceiling a little.
RectAreaLightUniformsLib.init();
const screenLights = [], avgCol = new THREE.Color();
function screenLight(x, y, z, w, h, lookZ, wall, station = null) {
  if (!CFG.screenLight) return;   // VR: too heavy per pixel on a headset
  const l = new THREE.RectAreaLight(0xffffff, CFG.screenLight, w, h);
  l.position.set(x, y, z);
  l.lookAt(0, y, lookZ);
  l.userData = { wall, station };
  scene.add(l);
  screenLights.push(l);
}
for (const st of ROOM.stations) for (const [side, wall] of [[1, SURF.wall2]])
  screenLight(side * (ROOM.halfW - 0.02), ROOM.screen.y + ROOM.screen.h / 2, st.z, ROOM.screen.w, ROOM.screen.h, st.z, wall, st);
screenLight(0, ROOM.endH / 2, ROOM.zEnd - 0.02, ROOM.endW, ROOM.endH, 0, SURF.endNear);
const portalLight = new THREE.PointLight(0xffffff, CFG.portalLight, CFG.portalRange * CFG.unitsPerMetre, 2);
portalLight.position.set(0, ROOM.arch.h * 0.6, ROOM.arch.z);
const bounce = new THREE.HemisphereLight(0x000000, 0xffffff, CFG.bounce);
scene.add(portalLight, bounce);
function updateScreenLight() {
  avgCol.setRGB(0, 0, 0);
  for (const c of CATEGORIES) avgCol.add(c.col);
  avgCol.multiplyScalar(1 / CATEGORIES.length);   // a screen showing the whole web
  const dim = 1 - 0.75 * calm;
  for (const l of screenLights) {
    l.color.copy(avgCol);
    for (const r of reveals.active())
      if (l.userData.station && r.node.surf === l.userData.wall && stationAt(r.centre.z) === l.userData.station)
        l.color.lerp(CATEGORIES[r.node.cat].col, r.morph);
    l.intensity = CFG.screenLight * dim;
  }
  portalLight.color.copy(avgCol).lerp(CATEGORIES[portal.cat].col, portal.build);
  portalLight.intensity = CFG.portalLight * dim;
  bounce.groundColor.copy(leds.average);
}

// ─── Emergency: calm white light, sound off, exits lit (E) ──────────────────
let calm = 0;
function setCalm(on) {
  calm = on ? 1 : 0;
  setCalmSound(on);
  pointsMat.uniforms.uCalm.value = calm;
  fill.intensity = CFG.ambient * (on ? 3 : 1);
  solids.setLit(on || CFG.houseLights > 0);
  document.getElementById('viewLabel').textContent = on ? 'Emergency · calm light · sound off · exits free' : VIEWS[view.i].name;
}

// ─── Themes: dark (noir d'ivoire) or light (blanc ivoire) ────────────────────
function applyTheme(name) {
  const th = THEMES[name], u = pointsMat.uniforms;
  CFG.theme = name;
  document.body.dataset.theme = name;
  for (const c of CATEGORIES) { c.color = c.colors[name]; c.col.set(c.color); }
  u.uShadow.value.set(th.shadow);
  u.uLight.value.set(th.light);
  u.uShadowMix.value = th.shadowMix;
  u.uBoost.value = th.boost;
  edges.material.color.setStyle(`rgb(${th.ink})`);
  solids.setTheme(th.room);
  scene.fog.color.set(th.room.fog);
  hall.set(th.room.fog).multiplyScalar(name === 'dark' ? 0.35 : 1);
  hand.setSkin(th.room.skin);
  swatchCache.clear();
  touch.retheme();
  hands.forEach((h, i) => { if (h.open && h.node) openCard(i, h.node); });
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
  octx.textBaseline = 'alphabetic';
  if (walking() && player.locked) {   // where you look (and point)
    octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},.7)`;
    octx.beginPath(); octx.arc(innerWidth / 2, innerHeight / 2, 2, 0, Math.PI * 2); octx.fill();
  }
  // leader line from an opened material to its card
  // a revealed material's name, small, at the top of its stretch
  octx.font = '600 11px ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif';
  octx.textAlign = 'center';
  for (const r of reveals.active()) {
    const [x, y, ahead] = toScreen(tmpScreen.set(r.centre.x, ROOM.screen.y + ROOM.screen.h * 1.06, stationAt(r.centre.z).z));
    if (!ahead) continue;
    octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},${0.75 * r.morph})`;
    octx.fillText(r.node.name.toUpperCase(), x, y);
  }
  if (portal.build > 0.05) {   // the portal's material, small, above it
    const [x, y, ahead] = toScreen(tmpScreen.set(0, ROOM.arch.h + ROOM.arch.frame + 0.3 * CFG.unitsPerMetre, ROOM.arch.z));
    if (ahead) {
      octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},${0.75 * portal.build})`;
      octx.fillText(CATEGORIES[portal.cat].name.toUpperCase(), x, y);
    }
  }
  octx.textAlign = 'start';
  for (const h of hands) {
    if (!h.open || !h.node) continue;
    const [x, y] = toScreen(h.node.pos);
    octx.strokeStyle = `rgba(${THEMES[CFG.theme].ink},.45)`;
    octx.lineWidth = 1;
    octx.beginPath(); octx.moveTo(x, y); octx.lineTo(h.anchorX, h.anchorY); octx.stroke();
    octx.fillStyle = CATEGORIES[h.node.cat].color;
    octx.beginPath(); octx.arc(x, y, 4, 0, Math.PI * 2); octx.fill();
  }
  for (const h of hands) {
    if (!h.active) continue;
    const [x, y] = toScreen(h.pos);
    if (h.holdT > 0) {   // holding on a long wall: the ring fills up until the material appears
      octx.strokeStyle = `rgba(${THEMES[CFG.theme].ink},.8)`;
      octx.lineWidth = 2;
      octx.beginPath();
      octx.arc(x, y, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, h.holdT / CFG.revealDwell));
      octx.stroke();
    }
    const [xr] = toScreen(tmpRight.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(CFG.handRadius).add(h.pos));
    octx.strokeStyle = `rgba(${THEMES[CFG.theme].ink},${debug ? 0.5 : 0.25})`;
    octx.lineWidth = 1;
    octx.beginPath();
    octx.arc(x, y, (debug ? Math.abs(xr - x) : 10 + (1 - h.pinch) * 8), 0, Math.PI * 2);
    octx.stroke();
    if (walking() && h.label) {   // within reach: the material it would touch
      octx.font = '600 11px ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif';
      octx.textAlign = 'center';
      octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},.75)`;
      octx.fillText(h.label.toUpperCase(), x, y + 36);
      octx.textAlign = 'start';
    }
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
    `particles    ${(COUNT / 1000).toFixed(0)}k · ${nodes.length} materials\n` +
    `pointer      ${player.locked ? 'locked' : 'free'}\n` +
    `remembered   ${remembered} materials\n` +
    `portal       ${CATEGORIES[portal.cat].name} · ${(portal.build * 100).toFixed(0)}%\n` +
    `sound        ${sound.on ? 'on' : 'off'}${calm ? ' · emergency' : ''}`;
}
window.addEventListener('keydown', e => {
  switch (e.key.toLowerCase()) {
    case 'i': debug = !debug; panel.classList.toggle('hidden', !debug); break;   // developer stats + hand reach rings
    case 'r': nodes.forEach(n => { n.mem = 0; }); reveals.reset(); touch.reset(); break;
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
const wallAlpha = new THREE.Vector4();
function updateView(dt) {
  if (!xr.on) updateCamera(dt);
  else { ROOM.refDist = VIEWS[0].refDist; ROOM.farDepth = VIEWS[0].farDepth; }   // the headset moves the camera (walk view)
  const u = pointsMat.uniforms;
  u.uRefDist.value = ROOM.refDist;
  u.uFog.value.set(ROOM.refDist, ROOM.farDepth + 3);   // the far end of the room a little dimmer
  const s = VIEWS[view.i].surf;
  wallAlpha.set(...['wall1', 'wall2', 'arch', 'endNear'].map(k => !s || SURF[k] === s ? 1 : 0));
  u.uWallAlpha.value.lerp(wallAlpha, 1 - Math.exp(-dt * 4));
}

function resize() {
  if (xr.on) return;   // the headset sets its own size
  fitCamera(innerWidth / innerHeight);
  updateView(Infinity);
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
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now; time += dt;
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  if (xr.on) xr.update(dt); else if (walking()) updateWalk(dt);
  // the walking visitor carries the particles along (body at chest height); standing still, not at all
  vu.uWalker.value.set(player.pos.x, 1.3 * CFG.unitsPerMetre, player.pos.z, vu.uWalker.value.w);
  vu.uWalkerVel.value.copy(player.vel);
  vu.uWindK.value.fromArray(CFG.windK).multiplyScalar(walking() ? clamp(player.vel.length() / (0.5 * CFG.unitsPerMetre), 0, 1) : 0);
  updateLight(dt);
  updateView(dt);
  updateHands(dt);
  touch.update(dt, time, sensed());
  portal.update(dt);
  reveals.update(dt);
  updateScreenLight();
  updateMemory(dt);
  vu.uTime.value = time; vu.uDt.value = dt;
  renderer.xr.enabled = false;   // the simulation's passes use their own camera, not the headset's
  gpu.compute();
  renderer.xr.enabled = true;
  pointsMat.uniforms.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
  pointsMat.uniforms.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
  renderer.clear();
  renderer.render(scene, camera);
  if (walking() && !xr.on) {   // the hand: its own pass on top, so it never pokes into a wall (VR: your own)
    const h = hands[0], pose = !h.active ? 'idle' : h.pinch > 0.5 ? 'press' : 'point';
    hand.update(dt, camera, pose, aim);
    renderer.clearDepth();
    renderer.render(hand.scene, camera);
  }
  updateCards(dt);
  updateSound(camera);
  if (!xr.on) { updateHint(); drawOverlay(); }   // the page's overlay doesn't show in the headset
  updateStats(now);
}
applyTheme(CFG.theme);
renderer.setAnimationLoop(frame);   // the page's frames, or the headset's while in VR
// Offline (sw.js): only on the published https site, so local development never serves stale files
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
