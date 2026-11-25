import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CFG } from './config.js';
import { ROOM } from './room.js';
import { mulberry32 } from './utils.js';

// ─── The two exhibition halls at the corridor's ends (low detail) ───────────
// Traced from the fair's floor plan: Hall South beyond the portal, Hall North beyond the interactive screen,
// both joined to the corridor. Rows of stands, two bars, display walls, green zones, a seminar room, the zebra
// crossing running on through them. Unlike the dark corridor they are bright with daylight from skylights:
// the light is baked into vertex colours (a fixed sun), so it costs one draw call and never leaks into the
// corridor. Stands, colours and products are placeholders: no real exhibitors.
const k = CFG.unitsPerMetre;
// plan pixels → world units: the plan's corridor (x 935..1300) is the 40 m corridor, its crossing runs at y 372
const S = CFG.wallL / (1300 - 935) * k;
const Z = px => (px - 1117.5) * S, X = py => (372 - py) * S;
const rnd = mulberry32(CFG.seed + 11);
const pick = a => a[rnd() * a.length | 0];

// [x0, x1, y0, y1] in plan pixels: blocks of stands (two rows back to back)
const STANDS = [
  // Hall South
  [107, 370, 147, 212], [399, 662, 147, 212], [697, 892, 147, 212], [828, 892, 212, 275], [107, 173, 212, 275],
  [238, 431, 276, 340], [531, 595, 276, 340], [531, 595, 340, 405], [697, 892, 276, 340],
  [238, 431, 405, 469], [531, 595, 405, 469], [697, 892, 405, 469], [828, 892, 469, 532], [107, 173, 469, 534],
  [107, 370, 534, 598], [399, 662, 534, 598], [697, 892, 534, 598],
  // Hall North
  [1391, 1778, 60, 124], [1391, 1520, 181, 245], [1391, 1455, 245, 437], [1391, 1520, 437, 501],
  [1585, 1713, 181, 245], [1650, 1713, 245, 308], [1650, 1713, 373, 437], [1585, 1713, 437, 501], [1391, 1778, 557, 621],
];
const GREEN = [[622, 645, 276, 356], [622, 645, 386, 469], [1810, 1893, 101, 270], [1810, 1893, 435, 603]];
const TABLES = [[115, 317], [165, 317], [140, 337], [190, 300], [115, 430], [165, 430], [140, 410], [190, 445],
  [1517, 300], [1587, 300], [1500, 342], [1604, 342], [1517, 382], [1587, 382]];
const BOOTH = ['#c8553d', '#2f6690', '#3a7d44', '#e0a458', '#6c4f77', '#d9d4c7', '#1f2933', '#b33f62', '#4a90a4', '#8a9a5b'];
const PRODUCT = ['#b98b5e', '#8c8279', '#d6d2c4', '#6e6a64', '#a8553a', '#c9c3b6', '#3d3b38', '#9fb4c7'];

// the halls' footprints (world units): South beyond the portal, North beyond the interactive screen (walk.js)
export const HALLS = [
  { z0: Z(45), z1: -ROOM.front, x0: X(663), x1: X(57), open: 1 },    // South: its corridor side is its +z end
  { z0: ROOM.front, z1: Z(1927), x0: X(663), x1: X(31), open: 0 },   // North: its −z end
];

export function createHalls() {
  const H = CFG.hallH * k, m = k, parts = [];
  const sun = new THREE.Vector3(0.35, 1, 0.5).normalize(), c = new THREE.Color(), n = new THREE.Vector3();
  // baked daylight: faces toward the sun brighter, the rest lit by the bright hall around them
  const add = (geo, col, lit = true) => {
    geo = geo.index ? geo.toNonIndexed() : geo;
    geo.deleteAttribute('uv');
    const nr = geo.attributes.normal, cols = new Float32Array(nr.count * 3);
    for (let i = 0; i < nr.count; i++) {
      const f = lit ? 0.64 + 0.36 * Math.max(0, n.fromBufferAttribute(nr, i).dot(sun)) : 1;
      c.set(col).multiplyScalar(f).toArray(cols, i * 3);
    }
    parts.push(geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)));
  };
  const box = (x0, x1, y0, y1, z0, z1, col, lit) =>
    add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), col, lit);
  const cyl = (x, z, r, y0, y1, col, seg = 12) =>
    add(new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z), col);
  const ring = (x, z, r, y1, col, a0 = 0, a1 = 2 * Math.PI, seg = 24, t = 0.12 * m) => {   // a wall around a circle
    for (let i = 0; i < seg; i++) {
      const a = a0 + (a1 - a0) * (i + 0.5) / seg, len = 2 * r * Math.sin((a1 - a0) / seg / 2) + 0.02 * m;
      const g = new THREE.BoxGeometry(t, y1, len).rotateY(-a).translate(x + r * Math.cos(a), y1 / 2, z + r * Math.sin(a));
      add(g, col);
    }
  };

  // ── the halls: floor, walls (open toward the corridor), roof with skylights, trusses, sun on the floor
  const T = 0.3 * m, w = ROOM.halfW, sky = 3 * m, every = 12 * m;
  for (const h of HALLS) {
    const { x0, x1, z0, z1 } = h, zc = h.open ? z1 : z0;
    box(x0, x1, -0.3 * m, -0.04 * m, z0, z1, '#cfccc5');                                    // floor (just under the corridor's)
    box(x0 - T, x0, 0, H, z0, z1, '#e9e6df'); box(x1, x1 + T, 0, H, z0, z1, '#e9e6df');       // long walls
    const zf = h.open ? z0 : z1;
    box(x0, x1, 0, H, zf - (h.open ? T : 0), zf + (h.open ? 0 : T), '#e9e6df');              // far end
    const zo = [zc - (h.open ? 0 : T), zc + (h.open ? T : 0)];                               // the end at the corridor:
    box(x0, -w, 0, H, ...zo, '#e9e6df'); box(w, x1, 0, H, ...zo, '#e9e6df');                  // an opening the
    box(-w, w, ROOM.H, H, ...zo, '#e9e6df');                                                  // corridor's size
    box(x0 - T, x1 + T, H, H + T, z0, z1, '#bdb9b1');                                         // roof
    for (let z = z0 + every / 2; z < z1; z += every) {
      box(x0, x1, H - 0.06 * m, H, z - sky / 2, z + sky / 2, '#f6f8fa', false);              // skylight, open sky
      box(x0, x1, H - 0.9 * m, H - 0.06 * m, z + sky / 2 + 0.4 * m, z + sky / 2 + 0.7 * m, '#d9d7d2');   // truss
      // the sun through it on the floor, shifted as the sun stands
      const dz = -H * sun.z / sun.y, dx = -H * sun.x / sun.y;
      for (let x = x0 + 4 * m; x < x1 - 4 * m; x += 9 * m)
        box(x + dx, x + dx + 5 * m, -0.04 * m, -0.02 * m, z - sky / 2 + dz, z + sky / 2 + dz, '#efece4', false);
    }
  }

  // ── stands: blocks of two rows back to back, each row split into stands of about 3 m
  for (const [px0, px1, py0, py1] of STANDS) {
    const za = Z(px0), zb = Z(px1), xa = X(py1), xb = X(py0), alongZ = zb - za >= xb - xa;
    // local (u along the row, v across from the back wall, y up) → world
    const [u0, u1, v0, v1] = alongZ ? [za, zb, xa, xb] : [xa, xb, za, zb], vm = (v0 + v1) / 2;
    const B = (a0, a1, b0, b1, y0, y1, col) => alongZ ? box(b0, b1, y0, y1, a0, a1, col) : box(a0, a1, y0, y1, b0, b1, col);
    B(u0, u1, vm - 0.05 * m, vm + 0.05 * m, 0, 2.5 * m, '#f2f0eb');                          // the shared back wall
    const count = Math.max(1, Math.round((u1 - u0) / (3 * m))), su = (u1 - u0) / count;
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const a0 = u0 + i * su, a1 = a0 + su, d = (side > 0 ? v1 : v0) - vm, col = pick(BOOTH);
      const V = (f0, f1) => side > 0 ? [vm + d * f0, vm + d * f1] : [vm + d * f1, vm + d * f0];   // fraction of the depth
      B(a0, a1, ...V(0, 1), 0, 0.03 * m, c.set(col).lerp(c.clone().set('#8a877f'), 0.55).getStyle());   // carpet
      B(a0, a0 + 0.06 * m, ...V(0, 0.75), 0, 2.5 * m, '#f2f0eb');                              // side wall
      if (i === count - 1) B(a1 - 0.06 * m, a1, ...V(0, 0.75), 0, 2.5 * m, '#f2f0eb');
      B(a0, a1, ...V(0.02, 0.1), 2.2 * m, 2.6 * m, col);                                       // name band (no names)
      B(a0 + 0.3 * m, a0 + 1.3 * m, ...V(0.72, 0.9), 0, 1.05 * m, rnd() < 0.5 ? '#f7f6f2' : col);   // counter
      for (let p = 0, np = 1 + (rnd() * 3 | 0); p < np; p++) {                                 // material samples on show
        const a = a0 + 0.4 * m + rnd() * Math.max(0, su - 1.4 * m), tall = 0.8 + rnd() * 1.2;
        B(a, a + 0.5 * m + rnd() * 0.5 * m, ...V(0.12, 0.2), 0.3 * m, (0.3 + tall) * m, pick(PRODUCT));
      }
    }
  }

  // ── display walls (prints), green zones with planters, tables, bars, the seminar room, exhibits, flowers
  for (const py of [85, 633]) {
    const x = X(py);
    box(x - 0.1 * m, x + 0.1 * m, 0, 3 * m, Z(170), Z(658), '#f2f0eb');
    for (let z = Z(170) + 1 * m; z < Z(658) - 2 * m; z += 2.6 * m)
      box(x - 0.14 * m, x + 0.14 * m, 0.9 * m, 2.5 * m, z, z + 1.8 * m, pick(PRODUCT));
  }
  for (const [px0, px1, py0, py1] of GREEN) {
    const za = Z(px0), zb = Z(px1), xa = X(py1), xb = X(py0);
    box(xa, xb, 0, 0.45 * m, za, zb, '#5f8f46');
    for (let i = 0, nP = Math.max(2, (zb - za) * (xb - xa) / (6 * m * m) | 0); i < nP; i++) {
      const x = xa + (0.15 + 0.7 * rnd()) * (xb - xa), z = za + (0.15 + 0.7 * rnd()) * (zb - za), r = (0.5 + rnd() * 0.6) * m;
      cyl(x, z, 0.05 * m, 0.45 * m, 0.45 * m + r, '#6d5a43', 5);
      add(new THREE.IcosahedronGeometry(r, 0).translate(x, 0.45 * m + r * 1.6, z), pick(['#4e7d3a', '#6a9a4c', '#3f6b31']));
    }
  }
  for (const [px, py] of TABLES) {
    const x = X(py), z = Z(px);
    cyl(x, z, 0.06 * m, 0, 1.05 * m, '#3d3b38', 6); cyl(x, z, 0.4 * m, 1.02 * m, 1.07 * m, '#f7f6f2');
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + rnd(); cyl(x + 0.75 * m * Math.cos(a), z + 0.75 * m * Math.sin(a), 0.2 * m, 0, 0.75 * m, '#2b2a28', 8); }
  }
  // Bars: South's a half circle against its far wall, North's a round one in the middle of the hall
  ring(X(375), Z(78), 2.6 * m, 1.1 * m, '#2b2a28', 0, Math.PI, 12, 0.6 * m);
  box(X(375) - 3 * m, X(375) + 3 * m, 0, 2.4 * m, Z(48), Z(58), '#8c6d4f');
  ring(X(340), Z(1552), 3 * m, 1.1 * m, '#2b2a28', 0, 2 * Math.PI, 20, 0.6 * m);
  cyl(X(340), Z(1552), 1.2 * m, 0, 2.2 * m, '#8c6d4f', 16);
  // the seminar room: a round enclosure, its door toward the corridor
  ring(X(348), Z(1848), 70 * S, 3.5 * m, '#f2f0eb', -Math.PI / 2 + 0.3, 1.5 * Math.PI - 0.3, 28, 0.15 * m);
  cyl(X(348), Z(1848), 70 * S - 0.2 * m, 0, 0.05 * m, '#5a4f6e', 28);
  for (const [px0, px1, py0, py1] of [[1317, 1367, 270, 340], [1317, 1367, 412, 480]]) {   // exhibits
    box(X(py1), X(py0), 0, 3 * m, Z(px0), Z(px1), '#f2f0eb');
    box(X(py1) - 0.02 * m, X(py0) + 0.02 * m, 2.4 * m, 2.8 * m, Z(px0) - 0.02 * m, Z(px1) + 0.02 * m, '#2f6690');
  }
  for (const [px, py] of [[88, 295], [88, 440], [476, 308], [476, 440], [201, 375]]) {     // flower installations
    cyl(X(py), Z(px), 0.08 * m, 0, 1.8 * m, '#3f6b31', 5);
    add(new THREE.IcosahedronGeometry(0.9 * m, 0).translate(X(py), 2.4 * m, Z(px)), '#d14d9a');
  }
  for (const [px, py] of [[1487, 276], [1617, 276], [1487, 405], [1617, 405]])            // plinths with a piece on show
    add(new THREE.BoxGeometry(1.4 * m, 1 * m, 1.4 * m).rotateY(Math.PI / 4).translate(X(py), 0.5 * m, Z(px)), '#d14d9a');
  // the zebra crossing running on through the halls, as on the plan
  const sw = CFG.zebraStripe * m, zw = CFG.zebraWidth * m;
  for (const [a, b] of [[Z(245), Z(505)], [Z(697), ROOM.arch.z - ROOM.arch.D / 2 - sw], [ROOM.zEnd + sw, Z(1385)], [Z(1655), Z(1770)]])
    for (let z = a; z + sw <= b; z += 2 * sw) box(-zw / 2, zw / 2, -0.04 * m, -0.015 * m, z, z + sw, '#f4f2ec', false);

  const mesh = new THREE.Mesh(mergeGeometries(parts),
    new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }));
  return mesh;
}
