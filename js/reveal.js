import * as THREE from 'three';
import { CFG } from './config.js';
import { CATEGORIES } from './materials.js';
import { ROOM, SURF, surfacePoint } from './room.js';
import { SHAPES } from './shapes.js';
import { rand, clamp } from './utils.js';

// ─── Material reveal: a stretch of a long wall turns into the selected material ───
// Several visitors can do this at once: every reveal gets its own slot. Each particle has at most one
// target (texture tTarget: xyz + slot, -1 = none). Where two reveals overlap, the particles there are
// split between them, so the materials intertwine. When every slot is busy the oldest reveal dissolves
// first and the new one takes its slot right after (within revealOut seconds), so nothing jumps.
export const MAX_REVEALS = 8;   // also sizes the uniform arrays in shaders.js

const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const hashName = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000, 7) / 1000;

export function createReveals(homeData, size) {
  const count = size * size, R = CFG.revealRadius * CFG.unitsPerMetre;
  const targetData = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) targetData[i * 4 + 3] = -1;
  const tex = Object.assign(new THREE.DataTexture(targetData, size, size, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
  const slots = Array.from({ length: MAX_REVEALS }, () => ({ state: 'free', t: 0, morph: 0, centre: new THREE.Vector3() }));
  const queue = [];
  const uniforms = {
    tTarget: { value: tex },
    uReveal: { value: slots.map(() => new THREE.Vector4()) },               // xyz = centre (where it was selected), w = morph 0..1
    uRevealCat: { value: slots.map(() => 0) },                              // its category (colour)
    uRevealDna: { value: slots.map(() => new THREE.Vector3(1, 1, 1)) },     // its material DNA: stiffness, folding, turbulence
    uRevealLook: { value: slots.map(() => new THREE.Vector2(1, 1)) },       // size, opacity
  };
  const p = new THREE.Vector3();

  function start(si, { node, centre }) {
    const slot = slots[si], surf = node.surf, a = centre.z + ROOM.front, cat = node.cat;
    for (let i = 0; i < count; i++) if (targetData[i * 4 + 3] === si) targetData[i * 4 + 3] = -1;
    // the stretch, shaped like on the Option C branch; the scale differs per material, so oak and cork differ
    const s = { cat, a0: a - R, a1: a + R, b0: ROOM.H * 0.04, b1: ROOM.H * 0.96, big: hashName(node.name) > 0.4 };
    const shape = SHAPES[cat];
    shape.prep?.(s);
    for (let i = 0; i < count; i++) {
      const x = homeData[i * 4], z = homeData[i * 4 + 2];
      if (Math.abs(z) > ROOM.front + 1 || (x < 0) !== (surf === SURF.wall1)) continue;   // another wall
      const d = Math.abs(z + ROOM.front - a);
      if (d > R || rand() > smooth((R - d) / (R * 0.4))) continue;                   // ragged edge
      const own = targetData[i * 4 + 3];
      if (own >= 0 && slots[own].state !== 'free' && rand() < 0.5) continue;         // overlap: intertwine
      for (let k = 0; k < 6; k++) {
        const g = shape.gen(s, k ? s.a0 + rand() * (s.a1 - s.a0) : z + ROOM.front);
        if (!g || g[0] < 0 || g[0] > ROOM.W || g[1] < 0 || g[1] > ROOM.H) continue;
        if (surf === SURF.wall1 && Math.abs(g[0] - ROOM.W / 2) < ROOM.entW / 2) continue;   // the entrance
        surfacePoint(surf, g[0], g[1], 0, p);
        targetData.set([p.x, p.y, p.z, si], i * 4);
        break;
      }
    }
    tex.needsUpdate = true;
    Object.assign(slot, { state: 'in', t: 0, morph: 0, node, surf, a });
    slot.centre.copy(centre);
    const dna = CATEGORIES[cat].dna;
    uniforms.uRevealCat.value[si] = cat;
    uniforms.uRevealDna.value[si].set(dna.stiff, dna.fold, dna.flow);
    uniforms.uRevealLook.value[si].set(dna.size, dna.alpha);
  }

  return {
    uniforms,
    // a visitor selected `node` on a long wall, standing at `centre`
    select(node, centre) {
      const a = centre.z + ROOM.front;
      const same = slots.find(s => s.state !== 'free' && s.surf === node.surf && s.node === node && Math.abs(s.a - a) < R);
      if (same) {   // already there: keep it showing (and bring it back if it was dissolving)
        if (same.state === 'hold') same.t = 0;
        else if (same.state === 'out') Object.assign(same, { state: 'in', t: CFG.revealIn * same.morph });
        return;
      }
      const free = slots.findIndex(s => s.state === 'free');
      if (free >= 0) return start(free, { node, centre: centre.clone() });
      queue.push({ node, centre: centre.clone() });
      if (queue.length > 4) queue.shift();
      const leaving = slots.filter(s => s.state === 'out').length;
      if (leaving < queue.length) {   // make room: the oldest still showing dissolves
        const oldest = slots.filter(s => s.state !== 'out').sort((x, y) => (y.state === 'hold') - (x.state === 'hold') || y.t - x.t)[0];
        Object.assign(oldest, { state: 'out', t: 0 });
      }
    },
    update(dt) {
      slots.forEach((s, si) => {
        s.t += dt;
        if (s.state === 'in') { s.morph = smooth(s.t / CFG.revealIn); if (s.t >= CFG.revealIn) Object.assign(s, { state: 'hold', t: 0 }); }
        else if (s.state === 'hold') { s.morph = 1; if (s.t >= CFG.revealHold) Object.assign(s, { state: 'out', t: 0 }); }
        else if (s.state === 'out') {
          s.morph = Math.min(s.morph, 1 - smooth(s.t / CFG.revealOut));
          if (s.t >= CFG.revealOut) { Object.assign(s, { state: 'free', morph: 0 }); if (queue.length) start(si, queue.shift()); }
        }
        uniforms.uReveal.value[si].set(s.centre.x, s.centre.y, s.centre.z, s.morph);
      });
    },
    reset() { queue.length = 0; for (const s of slots) if (s.state !== 'free') Object.assign(s, { state: 'out', t: 0 }); },
    // what is showing now: [{ node, centre, morph }]
    active: () => slots.filter(s => s.morph > 0.01),
    slots,   // for debugging from the console (dataWeb.reveals.slots)
  };
}
