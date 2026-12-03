import { CFG } from './config.js';

// ─── Helpers ────────────────────────────────────────────────────────────────
// Deterministic 32-bit PRNG (Mulberry32). We use a seeded generator instead of Math.random()
// so spatial layouts (clouds, filaments, procedural textures) stay identical across reloads and tests.
export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const rand = mulberry32(CFG.seed);
// Box-Muller transform: turns two uniform [0, 1) samples into a standard normal (bell-curve) value.
// +1e-9 avoids Math.log(0) = -Infinity if rand() ever returns 0.
export const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const msgEl = document.getElementById('msg');
export function setMsg(s) { msgEl.textContent = s; }
