import { CFG } from './config.js';
import { CATEGORIES } from './materials.js';
import { ROOM, SURF } from './room.js';
import { rand, gauss, clamp } from './utils.js';

// ─── The score: one composition for the whole 90 m ("Material Cycle") ──────
// The corridor is one continuous spectrum from the far monumental wall to the near one,
// mineral → engineered → grown, with Surfaces & Tech at the centre, facing the entrance, where every
// material assembles into architecture. Both walls follow the spectrum in counterpoint: where one is
// monumental the other is fine-grained or holds its breath (a void), so the eye keeps crossing the
// corridor. Each material has its own shape (a generator below); at every border the next material
// runs into the previous one.

const STONE = 0, WOOD = 1, METAL = 2, GLASS = 3, TEXTILE = 4, BIO = 5, TECH = 6;   // index in CATEGORIES
const hash = (i, j, s = 0) => { const x = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return x - Math.floor(x); };

// ─── Generators: a material's shape on a wall ───────────────────────────────
// gen(s, a) → [a, b] or [a, b, colourCategory] in wall coordinates (a along, b up), or null to retry.
// s is the section (a0..a1 along, b0..b1 up, big = monumental scale). a can lie just outside the
// section: that is the neighbouring material running in.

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

// ─── The spectrum along the corridor ────────────────────────────────────────
// scale: M = monumental (full height, dense) · F = fine (a narrower band, finer structure) · V = void
const SCALE = { M: [0.04, 0.96, true, 1.5], F: [0.3, 0.72, false, 0.6], V: [0.36, 0.64, false, 0.12] };
function section(cat, a0, a1, gen, scale, h) {
  const [lo, hi, big, dens] = SCALE[scale];
  const s = { cat, a0, a1, gen, big, b0: lo * h, b1: hi * h, weight: (a1 - a0) * dens };
  gen.prep?.(s);
  return s;
}
// category, from / to (metres from the far end, scaled to CFG.wallL), shape, scale on Wall 1, on Wall 2
const SPECTRUM = [
  [STONE, 0, 12, strata, 'M', 'F'],
  [METAL, 12, 22, truss, 'F', 'M'],
  [GLASS, 22, 32, crystal, 'V', 'M'],
  [TECH, 32, 52, modules, 'M', 'M'],    // the centre, facing the entrance: both walls monumental
  [TEXTILE, 52, 62, weave, 'F', 'M'],
  [WOOD, 62, 74, fibres, 'M', 'V'],
  [BIO, 74, 84, growth, 'F', 'F'],
];
const toUnits = CFG.unitsPerMetre * CFG.wallL / 84;
const WALLS = [SURF.wall1, SURF.wall2].map((surf, w) => {
  const secs = SPECTRUM.map(([cat, m0, m1, gen, ...sc]) => section(cat, m0 * toUnits, m1 * toUnits, gen, sc[w], ROOM.H));
  secs.forEach((s, i) => { s.prev = secs[i - 1]; s.next = secs[i + 1]; });
  secs[0].compress = true;   // strata squeezed toward the pole of Mass
  return { surf, secs, weight: secs.reduce((t, s) => t + s.weight, 0) };
});
// The monumental walls: each carries the full set, side by side, as one cloud per category made of its
// materials, with bridges to the nearest material of a neighbouring category whose colour runs from one
// to the other. Both walls are the same (twins 90 m apart, echoing each other).
const END_CLOUDS = CATEGORIES.flatMap((c, cat) => {
  const cu = ROOM.endW * (cat + 0.5) / CATEGORIES.length, cv = ROOM.endH * (0.5 + (rand() - 0.5) * 0.3);
  return c.items.map(item => ({ item, cat, a: cu + gauss() * 0.45, b: cv + gauss() * 0.55 * ROOM.endH / ROOM.H, sigma: 0.35 + rand() * 0.35 }));
});
for (const n of END_CLOUDS) {
  let bd = Infinity;
  for (const m of END_CLOUDS) {
    const d = m.cat !== n.cat ? Math.hypot(m.a - n.a, m.b - n.b) : Infinity;
    if (d < bd) { bd = d; n.partner = m; }
  }
}
const CLOUD_DNA = { stiff: 1, fold: 1, flow: 1, size: 1, alpha: 1 };   // the original, freely folding behaviour

// ─── The circulation ────────────────────────────────────────────────────────
// One loop through the whole space: far wall → Wall 1 → near wall → Wall 2 → back. A slow wave travels
// it at walking pace (see the shaders); L = where a point lies on that loop, 0..1.
export const LOOP = 2 * ROOM.endW + 2 * ROOM.W;
function loopL(surf, a) {
  const arc = surf === SURF.endFar ? ROOM.endW - a : surf === SURF.wall1 ? ROOM.endW + a
    : surf === SURF.endNear ? ROOM.endW + ROOM.W + a : LOOP - a;
  return arc / LOOP;
}

// ─── Sampling ───────────────────────────────────────────────────────────────
const T = 2.5 * CFG.unitsPerMetre;   // width of the zone where neighbouring materials run into each other
const lerpDna = (x, y, w) => Object.fromEntries(Object.keys(x).map(key => [key, x[key] + (y[key] - x[key]) * w]));
function particle(surf, p, cat, cat2, w) {
  return { surf, a: p[0], b: p[1], catA: p[2] ?? cat, catB: cat2, mix: w * 0.7,
    dna: lerpDna(CATEGORIES[cat].dna, CATEGORIES[cat2].dna, w), L: loopL(surf, p[0]) };
}
function sampleWall({ surf, secs, weight }) {
  for (;;) {
    let r = rand() * weight;
    const s = secs.find(x => (r -= x.weight) < 0) ?? secs.at(-1);
    const a = s.a0 + rand() * (s.a1 - s.a0);
    if (surf === SURF.wall1 && Math.abs(a - ROOM.W / 2) < ROOM.entW / 2) continue;   // the entrance opening
    let other = s, w = 0;
    if (s.prev && a - s.a0 < T) { other = s.prev; w = 0.5 * (1 - (a - s.a0) / T); }
    else if (s.next && s.a1 - a < T) { other = s.next; w = 0.5 * (1 - (s.a1 - a) / T); }
    const swap = rand() < w, use = swap ? other : s, p = use.gen.gen(use, a);
    if (!p || p[1] < 0 || p[1] > ROOM.H) continue;
    return particle(surf, p, use.cat, (swap ? s : other).cat, w);
  }
}
function sampleEnd(surf) {
  for (;;) {
    const n = END_CLOUDS[rand() * END_CLOUDS.length | 0];
    let a, b, mix = 0;
    if (rand() > 0.4) { a = n.a + gauss() * n.sigma * 1.8; b = n.b + gauss() * n.sigma; }   // the material's cloud
    else {                                                                                 // a bridge to its partner
      mix = rand();
      a = n.a + (n.partner.a - n.a) * mix + gauss() * 0.35;
      b = n.b + (n.partner.b - n.b) * mix + gauss() * 0.35;
    }
    if (a < 0 || a > ROOM.endW || b < 0 || b > ROOM.endH) continue;
    return { surf, a, b, catA: n.cat, catB: n.partner.cat, mix, dna: CLOUD_DNA, L: loopL(surf, a) };
  }
}
// One particle of the composition: { surf, a, b, catA, catB, mix, dna, L }
export function sampleParticle() {
  const r = rand();
  if (r < CFG.endShare) return sampleEnd(SURF.endFar);
  if (r < 2 * CFG.endShare) return sampleEnd(SURF.endNear);
  return sampleWall(rand() * (WALLS[0].weight + WALLS[1].weight) < WALLS[0].weight ? WALLS[0] : WALLS[1]);
}

// Where each material can be opened (a card): once, inside its own stretch of the spectrum, alternating
// between the walls, and on both monumental walls in its category's cloud.
export function materialSpots() {
  const spots = [];
  for (const [cat, m0, m1] of SPECTRUM) {
    CATEGORIES[cat].items.forEach((item, j, items) => {
      const surf = j % 2 ? SURF.wall2 : SURF.wall1;
      let a = (m0 + (m1 - m0) * (j + 0.5) / items.length) * toUnits;
      if (surf === SURF.wall1 && Math.abs(a - ROOM.W / 2) < ROOM.entW) a += ROOM.entW * 1.5;   // not in the entrance
      spots.push({ item, cat, surf, a, b: ROOM.H * (0.4 + rand() * 0.25) });
    });
  }
  for (const surf of [SURF.endFar, SURF.endNear]) for (const { item, cat, a, b } of END_CLOUDS) spots.push({ item, cat, surf, a, b });
  return spots;
}
