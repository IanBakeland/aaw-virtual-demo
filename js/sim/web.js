import * as THREE from 'three';
import { CFG } from '../config.js';
import { CATEGORIES } from '../materials.js';
import { rand, gauss, clamp } from '../utils.js';
import { nodes, hands, player } from '../state.js';
import { ROOM, SURF, surfacePoint } from '../scene/room.js';
import { createWall } from './wall.js';

// ─── The corridor TVs ───────────────────────────────────────────────────────
// The four TVs on Wall 2 show the particle wall (wall.js, TouchWall's particle system) as one strip: the four
// screens side by side, 7.5 × 1.06 m, in the order you pass them, so the clouds flow on from one TV to the next.
// The mirrors on Wall 1 show them reflected. Walking past sweeps their particles along: you are a weak touch on
// the strip (TouchWall's hand wake) where you are along the TVs, moving as you move.
// The material spots (state.js nodes: each category's materials around each TV) are kept for the sound and the
// collective memory (materials near a hand are remembered; the drone warms with it).

// Every TV carries all 7 categories, in its own shuffled order. Each material spot keeps its surface
// coordinates (a along, b up) as well as its position.
function layout() {
  const nCat = CATEGORIES.length;
  const addCluster = (surf, ci, cu, b0, h) => {   // all materials of category ci around spot cu on a screen from b0, h high
    const cv = b0 + h * (0.5 + (rand() - 0.5) * 0.3), sc = Math.min(1, 2 * h / ROOM.H);
    CATEGORIES[ci].items.forEach(() => {
      const a = cu + gauss() * 0.45 * sc, b = cv + gauss() * 0.55 * h / ROOM.H;
      nodes.push({ cat: ci, surf, a, b, pos: surfacePoint(surf, a, b), mem: 0, heat: 0 });
    });
  };
  // Fisher-Yates shuffle using our seeded rand so each TV shows all 7 categories in a distinct, reproducible order
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const st of ROOM.stations)
    shuffle([...CATEGORIES.keys()]).forEach((ci, i) => addCluster(SURF.wall2, ci, st.a0 + (st.a1 - st.a0) * (i + 0.5) / nCat, st.b0, st.b1 - st.b0));
}

export function createWeb(renderer) {
  layout();
  const k = CFG.unitsPerMetre, n = ROOM.stations.length, { w: sw, h: sh, y: sy } = ROOM.screen;
  const strip = { x: n * CFG.screenW, y: CFG.screenH };   // the four TVs side by side (m)
  const wall = createWall(renderer, { name: 'corridor', w: strip.x, h: strip.y });

  // the TVs (stations in the order of z) and their reflections in the mirrors on Wall 1: across x = -halfW,
  // clipped to the mirror rectangles by stencil 2 (see roomSolids)
  const tvs = new THREE.Group(), mirrored = new THREE.Group();
  ROOM.stations.forEach((st, i) => {
    for (const [group, dim] of [[tvs, 1], [mirrored, CFG.mirrorDim]]) {
      const m = wall.screen(i / n, 1 / n, sw, sh, dim);
      m.rotation.y = -Math.PI / 2;   // facing into the corridor; its left edge at the lower z
      m.position.set(ROOM.halfW - 0.01 * k, sy + sh / 2, st.z);
      m.userData.tv = true;
      if (group === mirrored) {
        Object.assign(m.material, { side: THREE.DoubleSide, depthTest: false, depthWrite: false,
          stencilWrite: true, stencilRef: 2, stencilFunc: THREE.EqualStencilFunc });
        m.renderOrder = 1;
      }
      group.add(m);
    }
  });
  mirrored.scale.x = -1;
  mirrored.position.x = -2 * ROOM.halfW;

  // ── walking past: where you are along the strip, a weak touch that moves the particles with you ──
  // The nearest TV, your spot across it (held at its edges, so the strip point never jumps between TVs)
  function wake(walking) {
    const p = player.pos, speed = Math.hypot(player.vel.x, player.vel.z) / k;
    if (!walking || speed < CFG.windFrom) return null;
    let i = 0;
    ROOM.stations.forEach((st, j) => { if (Math.abs(p.z - st.z) < Math.abs(p.z - ROOM.stations[i].z)) i = j; });
    const st = ROOM.stations[i], u = clamp((p.z - st.z) / sw + 0.5, 0, 1);
    const along = 1 - THREE.MathUtils.smoothstep(Math.max(0, Math.abs(p.z - st.z) - sw / 2) / k, 0, 1);
    const away = 1 - THREE.MathUtils.smoothstep((ROOM.halfW - p.x) / k, 0, CFG.windReach);
    const s = CFG.windK * THREE.MathUtils.smoothstep(speed, CFG.windFrom, 3 * CFG.windFrom) * along * away;
    // at chest height (1.3 m), on the strip's own y (its centre is the TVs' centre)
    return s > 0.01 ? { x: ((i + u) / n - 0.5) * strip.x, y: clamp(1.3 - (sy + sh / 2) / k, -strip.y / 2, strip.y / 2), s } : null;
  }

  // ── Collective memory: materials near a hand light up and are remembered (R resets) ──
  function updateMemory(dt) {
    for (const nd of nodes) {
      let near = false;
      for (const h of hands) if (h.active && h.pos.distanceTo(nd.pos) < CFG.handRadius * 0.8) near = true;
      nd.heat = clamp(nd.heat + (near ? 2 : -0.7) * dt, 0, 1);
      nd.mem = Math.min(1, nd.mem + nd.heat * CFG.memoryRate * dt);
    }
  }

  return {
    objects: [tvs, mirrored],
    screens: [...tvs.children, ...mirrored.children],
    wall,
    // one step: memory, the walker's wake, the particle wall (call with renderer.xr off: its own camera)
    update(dt, walking) {
      updateMemory(dt);
      wall.update(dt, [], wake(walking));
    },
  };
}
