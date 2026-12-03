import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { CFG } from '../config.js';
import { CATEGORIES } from '../materials.js';
import { rand, gauss, clamp, setMsg } from '../utils.js';
import { nodes, hands, player } from '../state.js';
import { ROOM, SURF, surfacePoint } from '../scene/room.js';
import { velShader, posShader, pointsVertex, pointsFragment } from './shaders.js';

// ─── The web: the corridor TVs' particle system ─────────────────────────────
// Materials as clouds on the four TVs on Wall 2, filaments bridging neighbouring categories, simulated on the
// GPU (GPUComputationRenderer: a velocity and a position pass, size² particles) and drawn as points, once
// straight and once mirrored into the mirrors on Wall 1. Walking past carries the particles along with you.
// (The interactive screen and the portal show the material wall instead: wall.js.)
// CATEGORIES[i].col must exist (a THREE.Color per category, set per theme by main.js).

// Every TV carries all 7 categories, in its own shuffled order. Each material spot keeps its surface
// coordinates (a along, b up) as well as its position.
function layout() {
  const nCat = CATEGORIES.length;
  const addCluster = (surf, ci, cu, b0, h) => {   // all materials of category ci around spot cu on a screen from b0, h high
    const cv = b0 + h * (0.5 + (rand() - 0.5) * 0.3), sc = Math.min(1, 2 * h / ROOM.H);   // smaller clouds on a small screen (a TV)
    CATEGORIES[ci].items.forEach(() => {
      const a = cu + gauss() * 0.45 * sc, b = cv + gauss() * 0.55 * h / ROOM.H;
      nodes.push({ cat: ci, surf, a, b, pos: surfacePoint(surf, a, b), mem: 0, heat: 0, sigma: (0.35 + rand() * 0.35) * sc });
    });
  };
  // Fisher-Yates shuffle using our seeded rand so each TV shows all 7 categories in a distinct, reproducible order
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const st of ROOM.stations)
    shuffle([...CATEGORIES.keys()]).forEach((ci, i) => addCluster(SURF.wall2, ci, st.a0 + (st.a1 - st.a0) * (i + 0.5) / nCat, st.b0, st.b1 - st.b0));
  // Materials blend into each other: every material leans toward its nearest neighbour of another category
  // on the same wall. A wide filament bridges the two, and particles take on the colour of whichever side
  // they drift to (see pointsVertex).
  nodes.forEach((n, i) => { n.i = i; });
  for (const n of nodes) {
    let bd = Infinity;
    for (const m of nodes) {
      const d = m.surf === n.surf && m.cat !== n.cat ? n.pos.distanceTo(m.pos) : Infinity;
      if (d < bd) { bd = d; n.partner = m; }
    }
  }
  return nodes.map(n => [n.i, n.partner.i]);
}

export function createWeb(renderer) {
  const links = layout();

  // ── GPU simulation: each texel of a SIZE×SIZE float texture stores one particle's state ──
  // GPUComputationRenderer ping-pongs two render targets per variable so the shader can read the previous
  // frame while writing the next. tHome holds each particle's static rest position (xyz) and material index (w).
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
  }
  const homeTex = Object.assign(new THREE.DataTexture(homeData, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
  const wallUniforms = {   // shared by the simulation and the renderer (WALL in shaders.js)
    uTime: { value: 0 },
    uO2: { value: SURF.wall2.o }, uN2: { value: SURF.wall2.n },
    uScreen: { value: new THREE.Vector4(Math.abs(ROOM.stations[0].z), Math.abs(ROOM.stations[1].z), ROOM.screen.w / 2, 0) },   // outer, inner TV
    uScreenY: { value: new THREE.Vector2(ROOM.screen.y, ROOM.screen.y + ROOM.screen.h) },
  };
  const k = CFG.unitsPerMetre;
  const velVar = gpu.addVariable('textureVelocity', velShader, vel0);
  const posVar = gpu.addVariable('texturePosition', posShader, pos0);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  const vu = velVar.material.uniforms;
  Object.assign(vu, wallUniforms, {
    uDt: { value: 0.016 }, tHome: { value: homeTex },
    uWalker: { value: new THREE.Vector4(0, 0, 0, CFG.windReach * k) }, uWalkerVel: { value: new THREE.Vector3() },
    uWindK: { value: 0 }, uWind: { value: new THREE.Vector3(CFG.windPush, CFG.windAlong * k, CFG.windWake * k) },
    uFold: { value: CFG.fold }, uFoldScale: { value: CFG.foldScale }, uFoldSpeed: { value: CFG.foldSpeed },
    uNoiseScale: { value: CFG.noiseScale }, uNoiseSpeed: { value: CFG.noiseSpeed }, uFlow: { value: CFG.flow },
    uHomeK: { value: CFG.homeK }, uDrag: { value: CFG.drag }, uMaxSpeed: { value: CFG.maxSpeed },
  });
  Object.assign(posVar.material.uniforms, wallUniforms, { uDt: vu.uDt, tHome: vu.tHome });
  const gpuErr = gpu.init();
  if (gpuErr) setMsg('GPU simulation failed: ' + gpuErr);

  // ── Rendering: one point per particle, reading its position from the simulation's texture ──
  const geo = new THREE.BufferGeometry();
  const refs = new Float32Array(COUNT * 2), rnds = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    // +0.5 lands on the exact centre of each texel so NearestFilter never aliases to a neighbouring particle
    refs[i * 2] = (i % SIZE + 0.5) / SIZE;
    refs[i * 2 + 1] = (Math.floor(i / SIZE) + 0.5) / SIZE;
    rnds[i] = rand();
  }
  // Dummy zeroed position buffer: Three.js requires a 'position' attribute to determine vertex count,
  // while the real world position is sampled from tPos in pointsVertex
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
  const material = new THREE.ShaderMaterial({ ...pointsParams, depthTest: true, uniforms: {
    ...wallUniforms,
    tPos: { value: null }, tVel: { value: null }, tHome: { value: homeTex },
    uSize: { value: CFG.pointSize }, uPR: { value: renderer.getPixelRatio() },
    uCatColor: { value: CATEGORIES.map(c => c.col) },
    tNodes: { value: nodeTex }, uNodes: { value: nodes.length },
    uRefDist: { value: 1 }, uFog: { value: new THREE.Vector2() },
    uAlpha: { value: 1 },   // faded out when another screen is viewed straight on
    uDim: { value: 1 }, uCalm: { value: 0 },
    uShadow: { value: new THREE.Color() }, uLight: { value: new THREE.Color() },   // set per theme (main.js)
    uShadowMix: { value: 0.3 }, uBoost: { value: 1.15 },
  } });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;   // dummy position buffer is all zeros, so bounding-sphere culling would wrongly hide it
  points.renderOrder = 2;
  // The mirrors on Wall 1, opposite the TVs: reflect Wall 2 across x = -halfW (x' = -x - 2*halfW),
  // clipped strictly to the mirror rectangles via stencil 2 (see roomSolids). (Floor is matte concrete: no reflection.)
  const mirrored = new THREE.Points(geo, new THREE.ShaderMaterial({ ...pointsParams,
    uniforms: { ...material.uniforms, uDim: { value: CFG.mirrorDim } },
    stencilWrite: true, stencilRef: 2, stencilFunc: THREE.EqualStencilFunc }));
  mirrored.scale.x = -1; mirrored.position.x = -2 * ROOM.halfW;
  mirrored.frustumCulled = false;
  mirrored.renderOrder = 1;

  // ── Collective memory: materials near a hand light up and are remembered (R resets) ──
  function updateMemory(dt) {
    let changed = false;
    nodes.forEach((n, i) => {
      let near = false;
      for (const h of hands) if (h.active && h.pos.distanceTo(n.pos) < CFG.handRadius * 0.8) near = true;
      n.heat = clamp(n.heat + (near ? 2 : -0.7) * dt, 0, 1);
      n.mem = Math.min(1, n.mem + n.heat * CFG.memoryRate * dt);
      changed ||= nodeData[i * 4] !== n.mem || nodeData[i * 4 + 1] !== n.heat;
      nodeData[i * 4] = n.mem;
      nodeData[i * 4 + 1] = n.heat;
    });
    if (changed) nodeTex.needsUpdate = true;   // (a texture upload per frame otherwise)
  }

  return {
    objects: [points, mirrored],
    material,          // the points' uniforms: theme, emergency, view (main.js)
    uniforms: vu,      // the simulation's: live tuning from the console (dataWeb.uniforms)
    gpu,
    count: COUNT,
    // one step: the walker's wind, memory, the simulation (call with renderer.xr off: its own camera)
    update(dt, time, walking) {
      // Walk-by wind: place the visitor's body at chest height (1.3 m) and use horizontal speed only (ignoring
      // jumps/head-bob). Normalising velocity to windShift * k and gating with smoothstep gives a consistent,
      // readable sweep even during slow VR steps, while staying zero when standing still.
      vu.uWalker.value.set(player.pos.x, 1.3 * k, player.pos.z, vu.uWalker.value.w);
      const speed = Math.hypot(player.vel.x, player.vel.z);
      vu.uWalkerVel.value.copy(player.vel).setY(0).setLength(CFG.windShift * k);
      vu.uWindK.value = walking ? CFG.windK * THREE.MathUtils.smoothstep(speed, CFG.windFrom * k, 3 * CFG.windFrom * k) : 0;
      updateMemory(dt);
      vu.uTime.value = time; vu.uDt.value = dt;
      gpu.compute();
      material.uniforms.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
      material.uniforms.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
    },
  };
}
