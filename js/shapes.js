import { CATEGORIES } from './materials.js';
import { rand, gauss, clamp } from './utils.js';

// ─── Material shapes (from the Option C "Material Cycle" branch) ────────────
// What a stretch of wall turns into when a visitor selects a material there. One generator per category:
// gen(s, a) → [a, b] (or [a, b, colourCategory]) in wall coordinates (a along, b up), or null to retry.
// s is the stretch: a0..a1 along, b0..b1 up, big = monumental scale; prep(s) builds its structure once.

const TECH = 6;   // index of Surfaces & Tech in CATEGORIES
const hash = (i, j, s = 0) => { const x = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return x - Math.floor(x); };

// Stone & Ceramics: strata, compressed toward the pole of Mass, broken and shifted by faults
const strata = {
  prep(s) {
    s.layers = [];
    for (let b = s.b0; b < s.b1;) {
      const t = s.big ? 0.2 + rand() * 0.55 : 0.07 + rand() * 0.18;
      s.layers.push([b + t / 2, t]);
      b += t + (s.big ? 0.05 + rand() * 0.2 : 0.04 + rand() * 0.08);
    }
    s.faults = Array.from({ length: 2 + (rand() * 3 | 0) }, () => [s.a0 + rand() * (s.a1 - s.a0), (rand() - 0.5) * (s.big ? 0.7 : 0.25)]);
  },
  gen(s, a) {
    const [c, t] = s.layers[rand() * s.layers.length | 0];
    const squeeze = s.compress ? 0.35 + 0.65 * clamp((a - s.a0) / (s.a1 - s.a0), 0, 1) : 1;
    let b = c + (rand() - 0.5) * t * squeeze;
    for (const [fa, d] of s.faults) {
      if (Math.abs(a - fa) < 0.05) return null;   // the crack itself stays open
      if (a > fa) b += d;
    }
    return [a, b];
  },
};

// Metal: tension. A truss of diagonals, chords and posts
const truss = {
  gen(s, a) {
    const P = s.big ? 2.6 : 1.1, h = s.b1 - s.b0, x = (a - s.a0) / P, i = Math.floor(x), f = x - i, r = rand();
    let b;
    if (r < 0.45) b = s.b0 + h * (i % 2 ? f : 1 - f);
    else if (r < 0.7) b = s.b1;
    else if (r < 0.9) b = s.b0;
    else { a = s.a0 + Math.round(x) * P; b = s.b0 + rand() * h; }
    return [a + gauss() * 0.02, b + gauss() * 0.02];
  },
};

// Glass & Light: a crystal lattice with about half its facets missing; see-through (material DNA)
const crystal = {
  gen(s, a) {
    const e = s.big ? 1.8 : 0.9, rh = e * 0.866;
    const b = s.b0 + rand() * (s.b1 - s.b0), row = Math.floor((b - s.b0) / rh), sh = row % 2 ? e / 2 : 0;
    const col = Math.floor((a - s.a0 - sh) / e), edge = rand() * 3 | 0;
    if (hash(row, col, edge + s.a0) > 0.5) return null;
    const x0 = s.a0 + sh + col * e, y0 = s.b0 + row * rh, t = rand();
    const [p, q] = [[[x0, y0], [x0 + e, y0]], [[x0, y0], [x0 + e / 2, y0 + rh]], [[x0 + e, y0], [x0 + e / 2, y0 + rh]]][edge];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  },
};

// Surfaces & Tech, the centre: a modular facade where every material takes its place, panel by panel
const modules = {
  gen(s, a) {
    const m = s.big ? 1.4 : 0.7, b = s.b0 + rand() * (s.b1 - s.b0);
    const ci = Math.floor((a - s.a0) / m), ri = Math.floor((b - s.b0) / m);
    const cell = m / (1 + (hash(ci, ri, 3) * 3 | 0));   // modules split into 1, 2 or 3
    const x = s.a0 + ci * m + Math.floor((a - s.a0 - ci * m) / cell) * cell;
    const y = s.b0 + ri * m + Math.floor((b - s.b0 - ri * m) / cell) * cell;
    let px, py;
    if (rand() < 0.6) {   // the panel's outline
      const t = rand() * 4, side = t | 0, f = t - side;
      [px, py] = [[x + f * cell, y], [x + cell, y + f * cell], [x + f * cell, y + cell], [x, y + f * cell]][side];
    } else { px = x + (0.15 + rand() * 0.7) * cell; py = y + (0.15 + rand() * 0.7) * cell; }
    const hx = Math.round(x * 7), hy = Math.round(y * 7);
    return [px, py, hash(hx, hy, 9) < 0.4 ? TECH : Math.floor(hash(hx, hy, 11) * CATEGORIES.length)];
  },
};

// Textile & Acoustics: the grid loosens into a weave. At every crossing either the weft (horizontal) or
// the warp (vertical) lies on top, alternating like a basket weave
const weave = {
  gen(s, a) {
    const sp = s.big ? 0.5 : 0.26, b = s.b0 + rand() * (s.b1 - s.b0);
    const i = Math.floor(a / sp), j = Math.floor((b - s.b0) / sp), f = a / sp - i;
    if ((i + j) % 2 === 0) return [a, s.b0 + (j + 0.5 + Math.sin(f * Math.PI) * 0.16) * sp + gauss() * sp * 0.09];   // weft over
    return [(i + 0.5) * sp + gauss() * sp * 0.09, b];                                                                  // warp over
  },
};

// Wood: the threads straighten into long grain that bends around knots, with growth rings
const fibres = {
  prep(s) {
    const n = Math.max(1, Math.round((s.a1 - s.a0) / (s.big ? 3.5 : 2.2)));
    s.knots = Array.from({ length: n }, () => [s.a0 + rand() * (s.a1 - s.a0),
      s.b0 + (0.2 + rand() * 0.6) * (s.b1 - s.b0), (s.big ? 0.45 : 0.22) * (0.7 + rand() * 0.6)]);
  },
  gen(s, a) {
    if (rand() < 0.16) {
      const [ka, kb, R] = s.knots[rand() * s.knots.length | 0], r = R * (0.35 + 0.3 * (rand() * 3 | 0)), th = rand() * 6.283;
      return [ka + Math.cos(th) * r * 1.7, kb + Math.sin(th) * r];
    }
    const sp = s.big ? 0.14 : 0.09, base = s.b0 + (Math.floor(rand() * (s.b1 - s.b0) / sp) + 0.5) * sp;   // separate grain lines
    let b = base + 0.12 * Math.sin(a * 0.35 + base * 2.7) + gauss() * 0.012;
    for (const [ka, kb, R] of s.knots) {
      const dx = (a - ka) / (R * 2.2), dy = (base - kb) / (R * 1.6);
      b += Math.sign(base - kb) * R * 1.2 * Math.exp(-dx * dx - dy * dy * 0.5);
    }
    return [a, b];
  },
};

// Bio-based: the grain branches and grows; monumental, it rises from the floor into a canopy,
// fine, it spreads like mycelium in every direction
const growth = {
  prep(s) {
    s.segs = []; s.total = 0;
    const grow = (x, y, ang, len, th, depth) => {
      const x2 = x + Math.sin(ang) * len, y2 = y + Math.cos(ang) * len;
      if (y2 > s.b1 || y2 < s.b0) return;
      s.segs.push([x, y, x2, y2, th, s.total += len * th]);
      if (depth >= (s.big ? 7 : 5)) return;
      const n = rand() < 0.75 ? 2 : 1;
      for (let i = 0; i < n; i++)
        grow(x2, y2, ang + (rand() - 0.5) * 0.9 + (n === 2 ? (i ? 0.4 : -0.4) : 0), len * (0.68 + rand() * 0.15), th * 0.72, depth + 1);
    };
    const roots = Math.max(2, Math.round((s.a1 - s.a0) / (s.big ? 2.4 : 0.8)));
    for (let i = 0; i < roots; i++) {
      const x = s.a0 + (i + 0.3 + rand() * 0.4) * (s.a1 - s.a0) / roots;
      if (s.big) grow(x, s.b0, (rand() - 0.5) * 0.4, (s.b1 - s.b0) * 0.22, 0.12, 0);
      else grow(x, s.b0 + rand() * (s.b1 - s.b0), rand() * 6.283, 0.9, 0.05, 1);
    }
  },
  gen(s, a) {
    for (let tries = 0; tries < 24; tries++) {
      const r = rand() * s.total;
      let lo = 0, hi = s.segs.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (s.segs[m][5] < r) lo = m + 1; else hi = m; }
      const [x, y, x2, y2, th] = s.segs[lo], t = rand(), px = x + (x2 - x) * t, py = y + (y2 - y) * t;
      if ((a < s.a0 || a > s.a1) && Math.abs(px - a) > 1.5) continue;   // running into a neighbour: stay near a
      return [px + gauss() * th, py + gauss() * th * 0.5];
    }
    return null;
  },
};

// generator per category, in CATEGORIES order
export const SHAPES = [strata, fibres, truss, crystal, weave, growth, modules];
if (SHAPES.length !== CATEGORIES.length) throw new Error('shapes.js: one shape per category');
