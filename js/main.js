import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { CFG, THEMES } from './config.js';
import { CATEGORIES, PARTNER } from './materials.js';
import { rand, gauss, clamp, setMsg } from './utils.js';
import { nodes, hands, player } from './state.js';
import { camera, ROOM, SURF, VIEWS, view, orbit, surfacePoint, pick, fitCamera, updateCamera, roomEdges, roomSolids } from './room.js';
import { initWalk, updateWalk, startWalk, requestLock, releaseLock } from './walk.js';
import { createHand } from './hand.js';
import { velShader, posShader, pointsVertex, pointsFragment } from './shaders.js';
import { createReveals } from './reveal.js';
import { swatch, swatchCache } from './swatch.js';
import { track, video, toggleTracking, detectHands } from './tracking.js';
import { sound, toggleSound, updateSound, chime } from './sound.js';

// ─── Renderer + camera ──────────────────────────────────────────────────────
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, stencil: true });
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
// The interior as solid geometry (walking through it), lit softly; fog gives the 90 m its depth
const solids = roomSolids(renderer.capabilities.getMaxAnisotropy());
// soft fill; from below it stands in for the light bounced off the lit floor, which shows the ceiling's panels
scene.add(solids.group, new THREE.HemisphereLight(0xffffff, 0xe8dccb, CFG.ambient));
edges.visible = false;   // the solid room has real edges; the hairlines are for the open views
scene.fog = new THREE.Fog(0x141418, 12, 170);
const hand = createHand();
const walking = () => !!VIEWS[view.i].walk;

// ─── The web: materials as clouds on the walls, links as filaments ──────────
// Along the corridor the categories repeat, a full set every ~CFG.setLength metres, on both halves of
// Wall 1 around the entrance. The far monumental wall carries one full set.
CATEGORIES.forEach(c => { c.col = new THREE.Color(); });   // set per theme in applyTheme
function addCluster(surf, ci, cu, h) {   // all materials of category ci around spot cu on a wall of height h
  const cv = h * (0.5 + (rand() - 0.5) * 0.3);
  for (const [name, desc, image] of CATEGORIES[ci].items) nodes.push({
    name, desc, image, cat: ci, surf, mem: 0, heat: 0, opens: 0,
    pos: surfacePoint(surf, cu + gauss() * 0.45, cv + gauss() * 0.55 * h / ROOM.H),
    sigma: 0.35 + rand() * 0.35,
  });
}
const half = (ROOM.W - ROOM.entW) / 2, nCat = CATEGORIES.length;
const perHalf = Math.max(1, Math.round(half / CFG.unitsPerMetre / CFG.setLength)) * nCat;
for (let s = 0; s < 2 * perHalf; s++)
  addCluster(SURF.wall1, s % nCat, s < perHalf ? half * (s + 0.5) / perHalf : ROOM.W - half + half * (s - perHalf + 0.5) / perHalf, ROOM.H);
for (let ci = 0; ci < nCat; ci++) addCluster(SURF.endFar, ci, ROOM.endW * (ci + 0.5) / nCat, ROOM.endH);
// Wall 2 and the near monumental wall carry the same materials at the same spots: every material has
// a twin directly opposite (across the corridor, or 90 m away at the other end)
const TWIN = new Map([[SURF.wall1, SURF.wall2], [SURF.endFar, SURF.endNear]]);
for (const n of nodes.slice()) {
  const surf = TWIN.get(n.surf);
  n.twin = { ...n, surf, pos: n.pos.clone().sub(n.surf.o).add(surf.o), twin: n };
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
    // cloud spread over its wall: wider along it than up
    off.copy(n.surf.u).multiplyScalar(gauss() * n.sigma * 1.8).addScaledVector(n.surf.v, gauss() * n.sigma).add(n.pos);
  } else {
    const [a, b] = links[rand() * links.length | 0], t = rand();
    mi = t < 0.5 ? a : b;
    off.lerpVectors(nodes[a].pos, nodes[b].pos, t).set(off.x + gauss() * 0.35, off.y + gauss() * 0.35, off.z + gauss() * 0.35);
  }
  homeData.set([off.x, off.y, off.z, mi], i * 4);
  pos0.image.data.set([off.x, off.y, off.z, rand()], i * 4);   // w = per-particle seed
  vel0.image.data.set([0, 0, 0, 0], i * 4);                    // w = attachment to a hand
}
const homeTex = Object.assign(new THREE.DataTexture(homeData, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
const reveals = createReveals(homeData, SIZE);   // a stretch of a long wall turning into the selected material
const wallUniforms = {   // shared by the simulation and the renderer
  uTime: { value: 0 }, ...reveals.uniforms,
  uO1: { value: SURF.wall1.o }, uN1: { value: SURF.wall1.n }, uO2: { value: SURF.wall2.o }, uN2: { value: SURF.wall2.n },
  uBox: { value: new THREE.Vector3(ROOM.halfW, ROOM.H / 2, ROOM.front) },   // half-size of the room, centred above the floor
  uEntrance: { value: ROOM.entW / 2 },   // half-width of the opening in the middle of Wall 1
  uEnd: { value: new THREE.Vector3(ROOM.zEnd, ROOM.endW / 2, ROOM.endH) },   // monumental walls: z (±), half-width, height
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
  uWalker: { value: new THREE.Vector4(0, 0, 0, CFG.windReach * CFG.unitsPerMetre) }, uWalkerVel: { value: new THREE.Vector3() },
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
});
Object.assign(posVar.material.uniforms, wallUniforms, { uDt: vu.uDt, tHome: vu.tHome });
window.dataWeb = { CFG, uniforms: vu, reveals };   // live tuning from the console, e.g. dataWeb.uniforms.uFlow.value = 1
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
  uWallAlpha: { value: new THREE.Vector4(1, 1, 1, 1) },   // Wall 1, Wall 2, far, near end wall: faded out when viewing another straight on
  uReflect: { value: 1 },
  tFloorRough: { value: solids.floorRoughness }, uFloorTile: { value: CFG.floorTile * CFG.unitsPerMetre },   // polished concrete: where it's smooth
  uShadow: { value: new THREE.Color() }, uLight: { value: new THREE.Color() },   // set per theme in applyTheme
  uShadowMix: { value: 0.3 }, uBoost: { value: 1.15 },
} });
const points = new THREE.Points(geo, pointsMat);
points.frustumCulled = false;
points.renderOrder = 2;
scene.add(points);

// ─── Mirror floor ───────────────────────────────────────────────────────────
// In the installation the floor is a real mirror: nothing is projected on it, it doubles both walls.
// Here: the same particles drawn upside down and dimmer, only where the floor is (stencil mask).
const mirror = new THREE.Points(geo, new THREE.ShaderMaterial({ ...pointsParams,
  uniforms: { ...pointsMat.uniforms, uReflect: { value: CFG.reflection } },
  blending: THREE.AdditiveBlending,   // a reflection adds light to the dark floor
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc,
}));
mirror.scale.y = -1;
mirror.frustumCulled = false;
mirror.renderOrder = 1;
scene.add(solids.floor, mirror);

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
// The particles light the room: soft coloured lights follow the material clouds nearest to the visitor
// (an active reveal first), just off the wall, so their light grazes the plaster, reaches the ceiling and
// leaves highlights on the polished floor that move as you walk.
const glow = lightPool(CFG.glowLights, CFG.glowRange);
// The recessed ceiling lights, gallery wall-washers: a wide, soft cone down along the nearest wall, so the
// light grazes the plaster and leaves a pool on the floor without burning the ceiling around the fixture.
// Only those around where you look are lit (further away the fog takes over).
const ceilingLight = lightPool(CFG.ceilingLights, CFG.ceilingRange, true);
const warm = new THREE.Color(0xffe6c8), focus = new THREE.Vector3(), lightAt = new THREE.Vector3();
let lightPick = 0;
function updateLight(dt) {
  if ((lightPick -= dt) <= 0) {
    lightPick = 0.3;
    const near = [...reveals.active().map(r => r.node),
      ...nodes.map(n => [n, n.pos.distanceToSquared(camera.position)]).filter(([, d]) => d < 1600).sort((a, b) => a[1] - b[1]).map(([n]) => n)];
    const chosen = [];
    for (const n of near) {
      if (chosen.length === CFG.glowLights) break;
      if (!chosen.includes(n) && chosen.every(c => c.pos.distanceTo(n.pos) > 3)) chosen.push(n);
    }
    glow.assign(chosen.map(n => {
      const revealed = reveals.active().find(r => r.node === n);
      return { key: n, color: CATEGORIES[n.cat].col,
        pos: lightAt.copy(n.pos).addScaledVector(n.surf.n, 0.6).setY(clamp(n.pos.y, 1.2, ROOM.H - 0.6)).clone(),
        intensity: CFG.glowIntensity * (1 + n.heat + (revealed ? revealed.morph * 1.5 : 0)) };
    }));
    focus.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-8).add(camera.position);   // a little ahead of you
    ceilingLight.assign([...solids.fixtures].sort((a, b) => a.distanceToSquared(focus) - b.distanceToSquared(focus))
      .slice(0, CFG.ceilingLights).map(p => ({ key: p, color: warm, intensity: CFG.ceilingIntensity,
        pos: p.clone().setY(p.y - 0.05 * CFG.unitsPerMetre),
        // aimed down and a little toward the wall it's next to (the entrance ones straight down)
        target: p.clone().setY(0).setX(Math.abs(p.x) < ROOM.halfW ? p.x * 1.18 : p.x) })));
  }
  glow.update(dt);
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

const tmpTarget = new THREE.Vector3(), tmpPrev = new THREE.Vector3(), tmpVel = new THREE.Vector3(), aim = new THREE.Vector2();
const echoes = hands.map(() => ({ pos: new THREE.Vector3(), w: 0 }));
function updateHands(dt, now) {
  detectHands(now);
  if (!track.found) {
    // the mouse is the hand: with the pointer locked it points where you look (the centre of the view),
    // otherwise where the cursor is. Walking, it only reaches walls within arm's length (CFG.reach).
    const h = hands[0];
    aim.set(player.locked ? 0 : mouse.x / innerWidth * 2 - 1, player.locked ? 0 : 1 - mouse.y / innerHeight * 2);
    if ((player.locked || mouse.inside) && pick(aim.x, aim.y, CFG.hoverLift, tmpTarget)
        && (!walking() || camera.position.distanceTo(tmpTarget) < CFG.reach * CFG.unitsPerMetre)) {
      if (!h.active) { h.pos.copy(tmpTarget); h.vel.set(0, 0, 0); }
      h.active = true; h.seen = 0; h.target.copy(tmpTarget); h.pinchT = mouse.down ? 1 : 0;
    } else if (h.seen === 0) h.active = false;
  }

  hands.forEach((h, i) => {
    tmpPrev.copy(h.pos);
    h.pos.lerp(h.target, 1 - Math.pow(1 - CFG.handSmooth, dt * 60));
    h.pinch += (h.pinchT - h.pinch) * Math.min(1, dt * 10);
    tmpVel.subVectors(h.pos, tmpPrev).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 12);
    h.vel.lerp(tmpVel, 0.3);
    vu.uHand.value[i].set(h.pos.x, h.pos.y, h.pos.z, !h.active ? 0 : h.pinch > 0.5 ? 2 : 1);   // pressing gathers
    if (h.active) vu.uHandVel.value[i].copy(h.vel); else vu.uHandVel.value[i].set(0, 0, 0);
    vu.uPinch.value[i] = longWallAt(h.pos) ? 0 : h.pinch;   // on the long walls pressing means "hold to reveal": no tight swarm
    // its echo: the same spot on the opposite screen (Wall 1 ↔ Wall 2 across the corridor, far ↔ near
    // monumental wall across 90 m), following a beat behind
    const e = echoes[i], atEnd = Math.abs(h.pos.z) > ROOM.front + ROOM.endGap / 2;
    const fx = atEnd ? 1 : -1, fz = atEnd ? -1 : 1;
    tmpTarget.set(h.pos.x * fx, h.pos.y, h.pos.z * fz);
    if (e.w < 0.01 || e.pos.distanceTo(tmpTarget) > 10) e.pos.copy(tmpTarget); else e.pos.lerp(tmpTarget, 1 - Math.exp(-dt * 3));
    e.w += ((h.active ? clamp(0.3 + h.vel.length() * 0.15, 0, 1) : 0) - e.w) * Math.min(1, dt * 2);
    vu.uEcho.value[i].set(e.pos.x, e.pos.y, e.pos.z, e.w);
    vu.uEchoVel.value[i].set(h.vel.x * fx, h.vel.y, h.vel.z * fz).multiplyScalar(e.w);
  });
}

// ─── Collective memory: materials near a hand light up and are remembered ───
// A touched material also glows in its twin on the opposite wall. A material revealed on a long wall
// beckons from the monumental walls, where its information is.
const ENDS = new Set([SURF.endFar, SURF.endNear]);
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
    nodeData[i * 4 + 1] = Math.max(n.heat, n.twin.heat * CFG.echo, ENDS.has(n.surf) ? (beacon.get(n.name) ?? 0) * pulse : 0);
  });
  nodeTex.needsUpdate = true;
}

// ─── Selecting: pinch (or hold the mouse) near a material ───────────────────
// On a long wall the stretch around the hand turns into that material (reveal.js); its information is on
// the monumental walls, where selecting opens its card. One card per hand, so two people (or two hands)
// can read side by side.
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
  el.classList.add('show');
  chime(n);
}

// which long wall a hand is at (null: a monumental wall, or nowhere)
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

// the material on a monumental wall within pickDist of p, if any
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

    // Long walls: holding (mouse button, pinch, or a tracked hand held still) for revealDwell seconds
    // turns the stretch into the nearest material; it stays while held and revealHold seconds after.
    const wall = h.active && longWallAt(h.pos);
    const holding = wall && (want || (h.seen > 0 && h.vel.length() < CFG.stillSpeed));
    h.holdT = holding ? (h.holdT ?? 0) + dt : 0;
    if (!holding) { h.revealNode = null; h.revealAt = null; }
    else if (h.holdT >= CFG.revealDwell) {
      if (!h.revealNode) {
        h.revealNode = nearestOnWall(wall, h.pos);
        h.revealAt = h.pos.clone();
        h.revealNode.opens++;
        h.revealNode.mem = Math.min(1, h.revealNode.mem + 0.15);   // selecting counts extra for the collective memory
        chime(h.revealNode);
      }
      reveals.select(h.revealNode, h.revealAt);   // (again every frame: keeps it showing while held)
    }

    // what the hand is on: the material's name, shown next to it (walking)
    h.label = !h.active ? '' : wall ? nearestOnWall(wall, h.pos).name : nearestEnd(h.pos)?.name ?? '';

    // Monumental walls: pinch / click near a material opens its card
    if (want && !h.open && !wall) {
      const best = nearestEnd(h.pos);
      if (best) {
        h.open = true; h.node = best;
        best.opens++;
        best.mem = Math.min(1, best.mem + 0.15);
        const [hx, hy] = toScreen(h.pos);
        h.cardX = hx; h.cardY = hy;
        openCard(i, best);
      }
    } else if (!want && h.open) {
      h.open = false; h.node = null;
      el.classList.remove('show');
    }
    if (!h.open || !h.node) return;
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
  hand.setSkin(th.room.skin);
  swatchCache.clear();
  hands.forEach((h, i) => { if (h.open && h.node) openCard(i, h.node); });
}

// ─── Overlay: labels, hand rings, camera preview ────────────────────────────
const overlay = document.getElementById('overlay'), octx = overlay.getContext('2d');
const preview = document.getElementById('preview'), pctx = preview.getContext('2d');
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
    const [x, y, ahead] = toScreen(tmpScreen.set(r.centre.x, ROOM.H * 0.97, r.centre.z));
    if (!ahead) continue;
    octx.fillStyle = `rgba(${THEMES[CFG.theme].ink},${0.75 * r.morph})`;
    octx.fillText(r.node.name.toUpperCase(), x, y);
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

  preview.style.display = debug && track.on ? 'block' : 'none';
  if (debug && track.on) {
    pctx.save();
    if (CFG.mirror) { pctx.translate(240, 0); pctx.scale(-1, 1); }
    pctx.drawImage(video, 0, 0, 240, 180);
    pctx.fillStyle = '#ff7a3d';
    for (const h of hands) if (h.landmarks) for (const p of h.landmarks) pctx.fillRect(p.x * 240 - 2, p.y * 180 - 2, 4, 4);
    pctx.restore();
  }
}

// ─── UI ─────────────────────────────────────────────────────────────────────
const statsEl = document.getElementById('stats'), panel = document.getElementById('panel');
document.getElementById('soundBtn').addEventListener('click', toggleSound);
document.getElementById('camBtn').addEventListener('click', toggleTracking);
let fps = 60, lastStats = 0;
function updateStats(now) {
  if (now - lastStats < 300 || panel.classList.contains('hidden')) return;
  lastStats = now;
  const remembered = nodes.filter(n => n.mem > 0.05).length;
  statsEl.textContent =
    `fps          ${fps.toFixed(0)}\n` +
    `particles    ${(COUNT / 1000).toFixed(0)}k · ${nodes.length} materials\n` +
    `hands        ${track.on ? track.found + ' tracked' : 'camera off'}${!track.found && mouse.inside ? ' · mouse' : ''}\n` +
    `remembered   ${remembered} materials\n` +
    `sound        ${sound.on ? 'on' : 'off'}`;
}
window.addEventListener('keydown', e => {
  switch (e.key.toLowerCase()) {
    case 'c': toggleTracking(); break;
    case 'i': debug = !debug; break;   // (D walks)
    case 'm': CFG.mirror = !CFG.mirror; break;
    case 'h': panel.classList.toggle('hidden'); break;
    case 'r': nodes.forEach(n => { n.mem = 0; }); reveals.reset(); break;
    case 'n': toggleSound(); break;    // (S walks)
    case 't': applyTheme(CFG.theme === 'dark' ? 'light' : 'dark'); break;
    case '0': if (walking()) startWalk(); else resetOrbit(); break;
    case 'v':   // walk → overview → each wall straight on → plan
      view.i = (view.i + 1) % VIEWS.length;
      resetOrbit();
      if (!walking()) releaseLock();
      // the solid interior shows from inside (walking, overview); the straight-on wall views and the
      // plan look from outside it (a 84 m wall needs distance), so they keep the open look
      solids.group.visible = !!(VIEWS[view.i].walk || VIEWS[view.i].overview);
      edges.visible = !solids.group.visible;
      document.getElementById('viewLabel').textContent = VIEWS[view.i].name;
      break;
  }
});
const wallAlpha = new THREE.Vector4();
function updateView(dt) {
  updateCamera(dt);
  const u = pointsMat.uniforms;
  u.uRefDist.value = ROOM.refDist;
  u.uFog.value.set(ROOM.refDist, ROOM.farDepth + 3);   // the far end of the room a little dimmer
  const s = VIEWS[view.i].surf;
  wallAlpha.set(...['wall1', 'wall2', 'endFar', 'endNear'].map(k => !s || SURF[k] === s ? 1 : 0));
  u.uWallAlpha.value.lerp(wallAlpha, 1 - Math.exp(-dt * 4));
}

function resize() {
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
    ? (player.lockFailed ? 'W A S D to walk · drag with the right mouse button to look · hold on a wall to change it'
      : 'Click to step in · W A S D to walk · mouse to look · hold on a wall to change it · Esc to let go')
    : walking() || mouse.moved ? '' : 'Move your mouse through the cloud · hold on a long wall to change it';
  if (text !== hintText) { hintText = text; hint.textContent = text; }
  hint.style.opacity = text ? 1 : 0;
}

// ─── Main loop ──────────────────────────────────────────────────────────────
let last = performance.now(), time = 0;
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now; time += dt;
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  if (walking()) updateWalk(dt);
  // the walking visitor's wind (body at chest height)
  vu.uWalker.value.set(player.pos.x, 1.3 * CFG.unitsPerMetre, player.pos.z, vu.uWalker.value.w);
  vu.uWalkerVel.value.copy(player.vel).multiplyScalar(walking() ? CFG.wind : 0);
  updateLight(dt);
  updateView(dt);
  updateHands(dt, now);
  reveals.update(dt);
  updateMemory(dt);
  vu.uTime.value = time; vu.uDt.value = dt;
  gpu.compute();
  pointsMat.uniforms.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
  pointsMat.uniforms.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
  renderer.clear();
  renderer.render(scene, camera);
  if (walking()) {   // the hand: its own pass on top, so it never pokes into a wall
    const h = hands[0], pose = !h.active ? 'idle' : h.pinch > 0.5 ? 'press' : 'point';
    hand.update(dt, camera, pose, aim);
    renderer.clearDepth();
    renderer.render(hand.scene, camera);
  }
  updateHint();
  updateCards(dt);
  updateSound();
  drawOverlay();
  updateStats(now);
  requestAnimationFrame(frame);
}
applyTheme(CFG.theme);
requestAnimationFrame(frame);
