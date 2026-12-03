import * as THREE from 'three';
import { mulberry32 } from '../utils.js';

// ─── Architectural surfaces: procedural PBR textures, generated once at load ──
// Black plaster/concrete for the walls, panels with seams for the ceiling, polished concrete for the
// floor. No image files: each texture is computed on a canvas and tiles seamlessly. Per surface:
// - detail (normal + roughness, a tile of ~2–3 m): grain, pits, aggregate, seams
// - variation (colour, a tile of ~9–13 m): soft tonal blotches, so the repetition of the detail
//   tile doesn't show. The colour map stays near white; the material colour (theme) makes it black.
// - ambient occlusion (with the detail): pits, pores and seams darker, so the texture also shows in
//   soft, even light and not only where light grazes the surface

// Periodic 2D value noise: wraps lattice lookups with `% cells` and interpolates using Hermite smoothstep
// t²(3 - 2t), so the generated texture tiles seamlessly with no visible border.
function noise(N, cells, rnd) {
  const lat = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const fy = y / N * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < N; x++) {
      const fx = x / N * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
      const c0 = x0 % cells, c1 = (x0 + 1) % cells;
      const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx, b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
      out[y * N + x] = a + (b - a) * sy - 0.5;
    }
  }
  return out;
}
const fbm = (N, rnd, octaves) => {   // octaves: [[cells, amplitude], ...]
  const h = new Float32Array(N * N);
  for (const [cells, amp] of octaves) { const l = noise(N, cells, rnd); for (let i = 0; i < h.length; i++) h[i] += l[i] * amp; }
  return h;
};
// small round marks (pits, aggregate) stamped with wrap-around
function stamp(h, N, rnd, count, rMin, rMax, depth) {
  for (let n = 0; n < count; n++) {
    const cx = rnd() * N, cy = rnd() * N, r = rMin + rnd() * (rMax - rMin), d = depth * (0.5 + rnd());
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const q = 1 - Math.hypot(x - cx, y - cy) / r;
      if (q > 0) h[((y + N) % N) * N + (x + N) % N] += d * q * q;
    }
  }
}

function canvasTexture(N, fill, srgb) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N);
  fill(img.data);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}
// Converts a wrapping height field into a tangent-space normal map via central differences (left-right, down-up),
// then packs unit normals from [-1, 1] into [0, 255] RGB channels.
const normalTexture = (h, N, strength) => canvasTexture(N, d => {
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, l = h[y * N + (x + N - 1) % N], r = h[y * N + (x + 1) % N];
    const u = h[((y + N - 1) % N) * N + x], dn = h[((y + 1) % N) * N + x];
    let nx = (l - r) * strength, ny = (dn - u) * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz);
    d.set([(nx / len * 0.5 + 0.5) * 255, (ny / len * 0.5 + 0.5) * 255, (nz / len * 0.5 + 0.5) * 255, 255], i * 4);
  }
});
// a single-channel map in G (where three.js reads roughness) and R/B (where it's easy to see)
const greyTexture = (v, N, srgb = false) => canvasTexture(N, d => {
  for (let i = 0; i < N * N; i++) { const c = Math.max(0, Math.min(255, v[i] * 255)); d.set([c, c, c, 255], i * 4); }
}, srgb);

const D = 1024, V = 512;   // detail and variation texture sizes

// Walls: matte black plaster / concrete
export function plaster(seed = 11) {
  const rnd = mulberry32(seed);
  const h = fbm(D, rnd, [[4, 0.5], [9, 0.35], [24, 0.22], [64, 0.12], [160, 0.06]]);   // trowel undulation → fine grain
  for (let i = 0; i < h.length; i++) h[i] += (rnd() - 0.5) * 0.09;                    // grain
  stamp(h, D, rnd, 2200, 0.8, 2.6, -0.35);                                             // small pits
  const n = fbm(D, rnd, [[6, 1], [20, 0.5]]), rough = h.map((_, i) => 0.84 + n[i] * 0.12 + (rnd() - 0.5) * 0.04);
  const tone = fbm(V, rnd, [[3, 1], [8, 0.5], [22, 0.25]]).map(v => 0.84 + v * 0.32);
  const ao = h.map(v => Math.min(1, Math.max(0.35, 0.78 + v * 0.45 + (rnd() - 0.5) * 0.12)));
  return { normalMap: normalTexture(h, D, 2.2), roughnessMap: greyTexture(rough, D), map: greyTexture(tone, V, true), aoMap: greyTexture(ao, D) };
}

// Ceiling: dark panels, 4 across × 2 along per tile, fine seams between them, each panel a little different
export function panels(seed = 23) {
  const rnd = mulberry32(seed), cols = 4, rows = 2, seam = 3;
  const h = fbm(D, rnd, [[12, 0.12], [48, 0.06]]), rough = new Float32Array(D * D), tone = new Float32Array(D * D), ao = new Float32Array(D * D);
  const panelTone = Array.from({ length: cols * rows }, () => [(rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.12]);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    const i = y * D + x, px = x % (D / cols), py = y % (D / rows);
    const e = Math.min(px, D / cols - px, py, D / rows - py);   // distance to the nearest seam
    const [t, r] = panelTone[Math.floor(y / (D / rows)) * cols + Math.floor(x / (D / cols))];
    h[i] += e < seam ? -1.2 + e * 0.25 : 0;                     // the seam: a groove
    h[i] += (rnd() - 0.5) * 0.04;
    rough[i] = 0.68 + r + (e < seam ? 0.2 : 0);
    tone[i] = 0.9 + t * 1.6 + (e < seam ? -0.35 : 0) + h[i] * 0.05;
    ao[i] = e < seam ? 0.4 + e * 0.12 : Math.min(1, 0.9 + h[i] * 0.3 + Math.min(1, e / 40) * 0.1);
  }
  return { normalMap: normalTexture(h, D, 2.6), roughnessMap: greyTexture(rough, D), map: greyTexture(tone, D, true), aoMap: greyTexture(ao, D) };
}

// Floor: plain matte concrete: aggregate, pores, worn patches, a few faint hairline cracks (not reflective)
export function concrete(seed = 37) {
  const rnd = mulberry32(seed);
  const h = fbm(D, rnd, [[8, 0.2], [30, 0.1], [90, 0.05]]);
  for (let i = 0; i < h.length; i++) h[i] += (rnd() - 0.5) * 0.04;
  stamp(h, D, rnd, 7000, 0.8, 3.5, 0.12);    // aggregate
  stamp(h, D, rnd, 900, 0.6, 1.8, -0.25);    // pores
  for (let c = 0; c < 5; c++) {              // hairline cracks: short wandering lines
    let x = rnd() * D, y = rnd() * D, a = rnd() * 6.28;
    for (let s = 0; s < 260; s++) {
      a += (rnd() - 0.5) * 0.5; x += Math.cos(a); y += Math.sin(a);
      h[((Math.floor(y) % D + D) % D) * D + (Math.floor(x) % D + D) % D] -= 0.5;
    }
  }
  const wear = fbm(D, rnd, [[3, 1], [7, 0.6], [18, 0.3]]);
  const rough = h.map((v, i) => 0.78 + wear[i] * 0.15 + Math.max(0, -v) * 0.3);   // matte, rougher still in pores and worn spots
  const tone = fbm(V, rnd, [[2, 1], [6, 0.6], [15, 0.3]]).map(v => 0.85 + v * 0.3);
  const ao = h.map(v => Math.min(1, Math.max(0.4, 0.86 + v * 0.5)));
  return { normalMap: normalTexture(h, D, 1.4), roughnessMap: greyTexture(rough, D), map: greyTexture(tone, V, true), aoMap: greyTexture(ao, D) };
}

// Triplanar / box-projection UVs in real-world metres: picks the two world axes perpendicular to each face's
// dominant normal, so textures keep the same physical scale across different box sizes and align across corners.
export function boxWorldUV(geo, unitsPerMetre) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const [u, v] = ax > 0.5 ? [p.getZ(i), p.getY(i)] : ay > 0.5 ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, u / unitsPerMetre, v / unitsPerMetre);
  }
  uv.needsUpdate = true;
  return geo;
}

// ─── The exhibition halls' surfaces (halls.js) ──────────────────────────────
// The halls are unlit (their daylight is baked into vertex colours), so each texture is a single colour map
// with its relief already shaded in: grey around 0.9, multiplied with the vertex colour. 512 px, tiling.
// tile: metres per repeat (set as map.repeat by the caller).
const H = 512;
const greyMap = v => greyTexture(v, H, true);
export function hallSurfaces(seed = 61) {
  const rnd = mulberry32(seed);
  // concrete floor (6 m): tonal clouds, aggregate, pores, worn patches, a few hairline cracks
  const tone = fbm(H, rnd, [[2, 1], [5, 0.6], [14, 0.3], [60, 0.12]]);
  const c = tone.map(v => 0.9 + v * 0.16 + (rnd() - 0.5) * 0.05);
  stamp(c, H, rnd, 2600, 0.5, 1.4, 0.05); stamp(c, H, rnd, 1400, 0.5, 1.2, -0.12);
  for (let k = 0; k < 6; k++) {
    let x = rnd() * H, y = rnd() * H, a = rnd() * 6.28;
    for (let s = 0; s < 160; s++) { a += (rnd() - 0.5) * 0.6; x += Math.cos(a); y += Math.sin(a); c[((y | 0) % H + H) % H * H + ((x | 0) % H + H) % H] -= 0.09; }
  }
  // the halls' wall panels (4.5 m): large grey panels, a dark joint around each, each panel a shade different
  const wall = new Float32Array(H * H), half = H / 2, wtone = Array.from({ length: 4 }, () => (rnd() - 0.5) * 0.07);
  const smear = fbm(H, rnd, [[3, 1], [10, 0.4]]);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) {
    const e = Math.min(x % half, half - x % half, y % half, half - y % half);
    wall[y * H + x] = 0.93 + wtone[(y >= half) * 2 + (x >= half)] + smear[y * H + x] * 0.05 - (e < 2 ? 0.35 : e < 4 ? 0.08 : 0) + (rnd() - 0.5) * 0.015;
  }
  // roof underside (4 m): insulated sandwich panels 1 m wide, fine ribs, joints, each panel a little different
  const roof = new Float32Array(H * H), pw = H / 4, ptone = Array.from({ length: 4 }, () => (rnd() - 0.5) * 0.06);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) {
    const e = Math.min(y % pw, pw - y % pw);
    roof[y * H + x] = 0.95 + ptone[(y / pw) | 0] - (e < 2 ? 0.22 : 0) - ((y % 26) < 2 ? 0.04 : 0) + (rnd() - 0.5) * 0.02;
  }
  // needle-felt carpet (1.5 m): fine fibre speckle over soft clouds
  const fel = fbm(H, rnd, [[4, 1], [16, 0.4]]);
  const carpet = fel.map(v => 0.88 + v * 0.08 + (rnd() - 0.5) * 0.16);
  // a stand's wall panels (1 m): white panels between aluminium posts
  const panel = new Float32Array(H * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++)
    panel[y * H + x] = (x < 6 ? 0.72 + (x === 2 ? 0.2 : 0) : 0.97) + (rnd() - 0.5) * 0.015;
  for (const a of [c, wall, roof, carpet, panel]) for (let i = 0; i < a.length; i++) a[i] = Math.min(1, a[i]);
  return { concrete: greyMap(c), wall: greyMap(wall), roof: greyMap(roof), carpet: greyMap(carpet), panel: greyMap(panel) };
}
