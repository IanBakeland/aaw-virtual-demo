import { CFG } from './config.js';

// ─── Helpers ────────────────────────────────────────────────────────────────
export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const rand = mulberry32(CFG.seed);
export const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const msgEl = document.getElementById('msg');
export function setMsg(s) { msgEl.textContent = s; }
