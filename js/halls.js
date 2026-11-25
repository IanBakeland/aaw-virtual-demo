import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CFG } from './config.js';
import { ROOM } from './room.js';
import { mulberry32 } from './utils.js';
import { hallSurfaces, boxWorldUV } from './surfaces.js';

// ─── The two exhibition halls at the corridor's ends (low detail) ───────────
// Traced from the fair's floor plan: Hall South beyond one end (the portal stands in it, between the green
// zones), Hall North beyond the other (the interactive screen stands in it, against the stands). Both are
// warehouses: steel portal frames under a pitched roof with daylight strips, ribbed metal cladding on a
// concrete plinth, a concrete floor, high-bay lamps. Stands in rows as on the plan, two bars, display walls,
// green zones, a seminar room, the zebra crossing running on. The daylight is baked into vertex colours (a fixed
// sun), and the surfaces' relief into their textures (surfaces.js): a draw call per texture, no lights, so none
// of it leaks into the dark corridor. Stands and products are placeholders.
const k = CFG.unitsPerMetre;
// plan pixels → world units: the plan's corridor (x 935..1300) is the 40 m corridor, its crossing runs at y 600
const S = CFG.wallL / (1300 - 935) * k;
const Z = px => (px - 1117.5) * S, X = py => (600 - py) * S;
const rnd = mulberry32(CFG.seed + 11);
const pick = a => a[rnd() * a.length | 0];
const STAND = 32.6;   // a stand on the plan: about 3.6 m square

// blocks of stands [x0, x1, y0, y1] (plan pixels), two rows back to back, each stand facing its aisle
const STANDS = [
  // Hall South
  [107, 370, 375, 438], [399, 662, 375, 438], [697, 892, 375, 438],   // top row
  [107, 173, 438, 502], [828, 892, 438, 502],                         // down the corners
  [238, 431, 503, 567], [531, 595, 503, 567], [531, 595, 567, 630], [697, 892, 503, 567],
  [238, 431, 633, 697], [531, 595, 633, 697], [697, 892, 633, 697],
  [107, 173, 697, 761], [828, 892, 697, 761],
  [107, 370, 761, 825], [399, 662, 761, 825], [697, 892, 761, 825],   // bottom row
  // Hall North
  [1391, 1778, 290, 352],
  [1391, 1520, 408, 470], [1391, 1455, 470, 665], [1391, 1520, 665, 728],
  [1585, 1713, 408, 470], [1650, 1713, 470, 535], [1650, 1713, 600, 665], [1585, 1713, 665, 728],
  [1391, 1778, 785, 849],
];
const GREEN = [[622, 645, 503, 583], [622, 645, 613, 697], [1810, 1893, 329, 498], [1810, 1893, 663, 831]];
const BAR_TABLES = [[115, 545], [165, 545], [140, 565], [190, 528], [115, 658], [165, 658], [140, 638], [190, 672],
  [1517, 533], [1552, 518], [1587, 533], [1502, 568], [1602, 568], [1517, 605], [1552, 620], [1587, 605]];
// along the aisles: benches [x0, x1, y] and small tables with chairs [x, y]
const BENCHES = [[281, 323, 470], [391, 433, 470], [521, 563, 470], [677, 719, 470],
  [281, 323, 728], [391, 433, 728], [521, 563, 728], [677, 719, 728], [1435, 1477, 383], [1628, 1670, 383], [1435, 1477, 752], [1628, 1670, 752]];
const LOUNGE = [262, 359, 473, 500, 612, 641, 766, 796].flatMap(x => [[x, 470], [x, 728]])
  .concat([[1501, 383], [1603, 383], [1501, 752], [1603, 752]]);
const BOOTH = ['#c8553d', '#2f6690', '#3a7d44', '#e0a458', '#6c4f77', '#d9d4c7', '#1f2933', '#b33f62', '#4a90a4', '#8a9a5b'];
const PRODUCT = ['#b98b5e', '#8c8279', '#d6d2c4', '#6e6a64', '#a8553a', '#c9c3b6', '#3d3b38', '#9fb4c7'];
const STEEL = '#59636b', CLAD = '#aab3b8', PLINTH = '#9c9991', FLOOR = '#bcb9b1', ROOF = '#c8cdd0';

// the halls' footprints (world units): South beyond the portal's end, North beyond the screen's (walk.js)
export const HALLS = [
  { z0: Z(45), z1: -ROOM.front, x0: X(891), x1: X(284), open: 1 },    // South: its corridor side is its +z end
  { z0: ROOM.front, z1: Z(1927), x0: X(891), x1: X(259), open: 0 },   // North: its −z end
];

// textures and how many metres each covers
const TILE = { concrete: 6, metal: 2, roof: 4, carpet: 1.5, panel: 1 };

export function createHalls(anisotropy = 8) {
  const H = CFG.hallH * k, RISE = CFG.hallRise * k, m = k;
  const parts = { plain: [], concrete: [], metal: [], roof: [], carpet: [], panel: [] };
  let grp = 'plain';   // the texture what's added now gets
  const as = (g, f) => { grp = g; f(); grp = 'plain'; };
  const sun = new THREE.Vector3(0.35, 1, 0.5).normalize(), c = new THREE.Color(), n = new THREE.Vector3();
  const warm = new THREE.Color(CFG.hallLight);   // the colour of the daylight: a warm white
  // baked daylight: faces toward the sun brighter, the rest lit by the bright hall around them
  const add = (geo, col, lit = true) => {
    geo = geo.index ? geo.toNonIndexed() : geo;
    if (grp === 'plain') geo.deleteAttribute('uv'); else boxWorldUV(geo, k);   // UVs in metres
    const nr = geo.attributes.normal, cols = new Float32Array(nr.count * 3);
    for (let i = 0; i < nr.count; i++) {
      const f = lit ? 0.64 + 0.36 * Math.max(0, n.fromBufferAttribute(nr, i).dot(sun)) : 1;
      c.set(col).multiplyScalar(f);
      if (lit) c.multiply(warm);
      c.toArray(cols, i * 3);
    }
    parts[grp].push(geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)));
  };
  const box = (x0, x1, y0, y1, z0, z1, col, lit) =>   // (either order per axis)
    add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), col, lit);
  const cyl = (x, z, r, y0, y1, col, seg = 12) =>
    add(new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z), col);
  const ring = (x, z, r, y1, col, a0 = 0, a1 = 2 * Math.PI, seg = 24, t = 0.12 * m) => {   // a wall around a circle
    for (let i = 0; i < seg; i++) {
      const a = a0 + (a1 - a0) * (i + 0.5) / seg, len = 2 * r * Math.sin((a1 - a0) / seg / 2) + 0.02 * m;
      const y = y1 + (i % 2) * 0.01 * m;   // overlapping neighbours: tops 1 cm apart, never in one plane
      add(new THREE.BoxGeometry(t, y, len).rotateY(-a).translate(x + r * Math.cos(a), y / 2, z + r * Math.sin(a)), col);
    }
  };
  // a profile in the x-y plane (points [x, y]), extruded along z from z0 to z1; holes as more point lists
  const prism = (pts, z0, z1, col, lit, ...holes) => {
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    add(new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0), col, lit);
  };
  const table = (x, z, standing) => {   // a round table with stools or chairs around it
    const ht = (standing ? 1.05 : 0.74) * m;
    cyl(x, z, 0.05 * m, 0, ht, '#3d3b38', 6); cyl(x, z, (standing ? 0.4 : 0.45) * m, ht - 0.04 * m, ht, '#f7f6f2');
    for (let i = 0, nc = standing ? 3 : 4; i < nc; i++) {
      const a = i * 2 * Math.PI / nc + rnd() * 0.5, r = 0.75 * m;
      cyl(x + r * Math.cos(a), z + r * Math.sin(a), 0.2 * m, 0, (standing ? 0.75 : 0.45) * m, '#2b2a28', 8);
    }
  };

  // ── the warehouses: concrete floor with joints, cladding on a plinth, pitched roof on steel portal frames
  const T = 0.3 * m, w = ROOM.halfW, bay = 6 * m, F = -0.05 * m;   // F: top of the halls' floor
  for (const h of HALLS) {
    const { x0, x1, z0, z1 } = h, xc = (x0 + x1) / 2, L = z1 - z0;
    const yRoof = x => H + RISE * (1 - Math.abs(x - xc) / (xc - x0));   // underside of the roof at x
    // the floor, 5 cm under the corridor's, and what lies on it in layers 1 cm apart, never in the same plane
    // (far off, depth is only about a centimetre precise: shared planes would flicker)
    as('concrete', () => box(x0, x1, -0.3 * m, F, z0, z1, FLOOR));
    for (let z = z0 + bay; z < z1; z += bay) box(x0, x1, F, F + 0.01 * m, z - 0.02 * m, z + 0.02 * m, '#8f8c85', false);   // saw cuts
    for (let x = x0 + bay; x < x1; x += bay) box(x - 0.02 * m, x + 0.02 * m, F, F + 0.015 * m, z0, z1, '#8f8c85', false);
    // long walls: ribbed metal cladding (its ribs in the texture) over a concrete plinth
    for (const [xa, xb, s] of [[x0 - T, x0, 1], [x1, x1 + T, -1]]) {
      as('metal', () => box(xa, xb, 0, H, z0, z1, CLAD));
      as('concrete', () => box(s > 0 ? xb : xa - 0.15 * m, s > 0 ? xb + 0.15 * m : xa, 0, 1.2 * m, z0, z1, PLINTH));
    }
    // gable ends; the one at the corridor has an opening its size
    const gable = [[x0 - T, 0], [x1 + T, 0], [x1 + T, H], [xc, H + RISE], [x0 - T, H]];
    const far = h.open ? [z0 - T, z0] : [z1, z1 + T], near = h.open ? [z1 - T, z1] : [z0, z0 + T];   // both on the hall's side
    as('metal', () => {
      prism(gable, ...far, CLAD);
      prism(gable, ...near, CLAD, true, [[-w, 0.01], [w, 0.01], [w, ROOM.H], [-w, ROOM.H]]);
    });
    const dz = h.open ? 1 : -1, door = far[h.open ? 1 : 0];                                    // a roller door at the far end
    box(xc - 3 * m, xc + 3 * m, 0, 5 * m, door, door + dz * 0.05 * m, '#7d868c');
    for (let y = 0.25 * m; y < 5 * m; y += 0.25 * m) box(xc - 3 * m, xc + 3 * m, y, y + 0.03 * m, door, door + dz * 0.08 * m, '#9aa2a7');
    // the roof: insulated panels on a pitch, two daylight strips down its length on each side
    const th = 0.3 * m;
    as('roof', () => prism([[x0 - T, H], [xc, H + RISE], [x1 + T, H], [x1 + T, H + th], [xc, H + RISE + th], [x0 - T, H + th]], z0 - T, z1 + T, ROOF));
    const dx = -sun.x / sun.y, dzs = -sun.z / sun.y;                                           // where the sun through them lands
    for (const [fa, fb] of [[0.3, 0.42], [0.58, 0.7]]) {
      const xa = x0 + (x1 - x0) * fa, xb = x0 + (x1 - x0) * fb;
      prism([[xa, yRoof(xa) - 0.02 * m], [xb, yRoof(xb) - 0.02 * m], [xb, yRoof(xb) - 0.08 * m], [xa, yRoof(xa) - 0.08 * m]],
        z0 + 1 * m, z1 - 1 * m, '#fff5e4', false);
      const y = (yRoof(xa) + yRoof(xb)) / 2;
      for (let z = z0 + 1 * m; z < z1 - bay; z += bay)                                          // broken by the frames' shadows
        box(xa + dx * y, xb + dx * y, F, F + 0.025 * m, z + dzs * y + 0.5 * m, z + bay + dzs * y - 0.5 * m, '#f2e4cc', false);
    }
    // steel portal frames every bay: columns, rafters along the pitch, a tie with posts; high-bay lamps
    const half = xc - x0, ang = Math.atan2(RISE, half), raf = Math.hypot(half, RISE);
    for (let z = z0 + bay; z < z1 - 0.5 * m; z += bay) {
      for (const x of [x0 + 0.2 * m, x1 - 0.2 * m]) box(x - 0.2 * m, x + 0.2 * m, 0, H, z - 0.15 * m, z + 0.15 * m, STEEL);
      for (const s of [-1, 1])
        add(new THREE.BoxGeometry(raf, 0.6 * m, 0.25 * m).rotateZ(-s * ang).translate(xc + s * half / 2, H + RISE / 2 - 0.35 * m, z), STEEL);
      box(x0, x1, H - 0.15 * m, H, z - 0.08 * m, z + 0.08 * m, STEEL);
      for (let x = x0 + half / 4; x < x1; x += half / 4)
        if (yRoof(x) - H > 0.5 * m) box(x - 0.06 * m, x + 0.06 * m, H, yRoof(x) - 0.4 * m, z - 0.06 * m, z + 0.06 * m, STEEL);
      if ((z - z0) / bay % 2 < 1) for (let x = x0 + 9 * m; x < x1 - 4 * m; x += 12 * m) {
        box(x - 0.02 * m, x + 0.02 * m, H - 2 * m, H, z + bay / 2 - 0.02 * m, z + bay / 2 + 0.02 * m, '#2b2a28');
        cyl(x, z + bay / 2, 0.35 * m, H - 2.3 * m, H - 2 * m, '#4a4f53', 10);
        cyl(x, z + bay / 2, 0.3 * m, H - 2.32 * m, H - 2.3 * m, '#fff1d6', 10);
      }
    }
  }

  // ── stands: blocks of two rows back to back, a stand as on the plan (about 3.6 m)
  for (const [px0, px1, py0, py1] of STANDS) {
    const za = Z(px0), zb = Z(px1), xa = X(py1), xb = X(py0), alongZ = px1 - px0 >= py1 - py0;
    // local (u along the row, v across from the back wall) → world
    const [u0, u1, v0, v1] = alongZ ? [za, zb, xa, xb] : [xa, xb, za, zb], vm = (v0 + v1) / 2;
    const B = (a0, a1, b0, b1, y0, y1, col) => alongZ ? box(b0, b1, y0, y1, a0, a1, col) : box(a0, a1, y0, y1, b0, b1, col);
    as('panel', () => B(u0, u1, vm - 0.05 * m, vm + 0.05 * m, 0, 2.5 * m, '#f2f0eb'));      // the shared back wall
    const count = Math.max(1, Math.round(Math.max(px1 - px0, py1 - py0) / STAND)), su = (u1 - u0) / count;
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const a0 = u0 + i * su, a1 = a0 + su, d = (side > 0 ? v1 : v0) - vm, col = pick(BOOTH);
      const V = (f0, f1) => side > 0 ? [vm + d * f0, vm + d * f1] : [vm + d * f1, vm + d * f0];   // fraction of the depth
      const rug = c.set(col).lerp(new THREE.Color('#8a877f'), 0.55).getStyle();
      as('carpet', () => B(a0, a1, ...V(0, 1), 0, 0.03 * m, rug));                         // carpet
      as('panel', () => {                                                                      // side walls
        B(a0, a0 + 0.06 * m, ...V(0, 0.75), 0, 2.5 * m, '#f2f0eb');
        if (i === count - 1) B(a1 - 0.06 * m, a1, ...V(0, 0.75), 0, 2.5 * m, '#f2f0eb');
      });
      B(a0, a1, ...V(0.02, 0.1), 2.2 * m, 2.6 * m, col);                                       // name band (no names)
      B(a0 + 0.3 * m, a0 + 1.3 * m, ...V(0.72, 0.9), 0, 1.05 * m, rnd() < 0.5 ? '#f7f6f2' : col);   // counter
      for (let p = 0, np = 1 + (rnd() * 3 | 0); p < np; p++) {                                 // material samples on show
        const a = a0 + 0.4 * m + rnd() * Math.max(0, su - 1.4 * m), tall = 0.8 + rnd() * 1.2;
        B(a, a + 0.5 * m + rnd() * 0.5 * m, ...V(0.12, 0.2), 0.3 * m, (0.3 + tall) * m, pick(PRODUCT));
      }
    }
  }

  // ── display walls (prints), green zones with planters, bars, tables, benches, the seminar room, exhibits
  for (const py of [316, 860]) {
    const x = X(py);
    as('panel', () => box(x - 0.1 * m, x + 0.1 * m, 0, 3 * m, Z(170), Z(658), '#f2f0eb'));
    for (let z = Z(170) + 1 * m; z < Z(658) - 2 * m; z += 2.6 * m)
      box(x - 0.14 * m, x + 0.14 * m, 0.9 * m, 2.5 * m, z, z + 1.8 * m, pick(PRODUCT));
  }
  for (const [px0, px1, py0, py1] of GREEN) {
    const za = Z(px0), zb = Z(px1), xa = X(py1), xb = X(py0);
    as('carpet', () => box(xa, xb, 0, 0.45 * m, za, zb, '#5f8f46'));   // artificial grass
    for (let i = 0, nP = Math.max(2, (zb - za) * (xb - xa) / (6 * m * m) | 0); i < nP; i++) {
      const x = xa + (0.15 + 0.7 * rnd()) * (xb - xa), z = za + (0.15 + 0.7 * rnd()) * (zb - za), r = (0.5 + rnd() * 0.6) * m;
      cyl(x, z, 0.05 * m, 0.45 * m, 0.45 * m + r, '#6d5a43', 5);
      add(new THREE.IcosahedronGeometry(r, 0).translate(x, 0.45 * m + r * 1.6, z), pick(['#4e7d3a', '#6a9a4c', '#3f6b31']));
    }
  }
  // Bars: South's a half circle against its far wall, North's a round one in the middle of the hall
  ring(X(600), Z(72), 2.6 * m, 1.1 * m, '#2b2a28', 0, Math.PI, 12, 0.6 * m);
  box(X(600) - 3 * m, X(600) + 3 * m, 0, 2.4 * m, Z(48), Z(58), '#8c6d4f');
  ring(X(568), Z(1552), 3 * m, 1.1 * m, '#2b2a28', 0, 2 * Math.PI, 20, 0.6 * m);
  cyl(X(568), Z(1552), 1.2 * m, 0, 2.2 * m, '#8c6d4f', 16);
  for (const [px, py] of BAR_TABLES) table(X(py), Z(px), true);
  for (const [px, py] of LOUNGE) table(X(py), Z(px), false);
  for (const [px0, px1, py] of BENCHES) box(X(py) - 0.25 * m, X(py) + 0.25 * m, 0, 0.45 * m, Z(px0), Z(px1), '#6e6a64');
  // the seminar room: a round enclosure, its door toward the corridor
  as('panel', () => ring(X(576), Z(1848), 70 * S, 3.5 * m, '#f2f0eb', -Math.PI / 2 + 0.3, 1.5 * Math.PI - 0.3, 28, 0.15 * m));
  cyl(X(576), Z(1848), 70 * S - 0.2 * m, 0, 0.05 * m, '#5a4f6e', 28);
  for (const [px0, px1, py0, py1] of [[1317, 1367, 497, 568], [1317, 1367, 640, 708]]) {   // exhibits
    as('panel', () => box(X(py1), X(py0), 0, 3 * m, Z(px0), Z(px1), '#f2f0eb'));
    box(X(py1) - 0.02 * m, X(py0) + 0.02 * m, 2.4 * m, 2.8 * m, Z(px0) - 0.02 * m, Z(px1) + 0.02 * m, '#2f6690');
  }
  for (const [px, py] of [[88, 522], [88, 672], [476, 535], [476, 668]]) {                 // flower installations
    cyl(X(py), Z(px), 0.08 * m, 0, 1.8 * m, '#3f6b31', 5);
    add(new THREE.IcosahedronGeometry(0.9 * m, 0).translate(X(py), 2.4 * m, Z(px)), '#d14d9a');
  }
  cyl(X(600), Z(201), 18 * S, 0, 0.9 * m, '#d14d9a', 20);                                   // a round display by the bar
  for (const [px, py] of [[1487, 504], [1617, 504], [1487, 632], [1617, 632]])            // plinths with a piece on show
    add(new THREE.BoxGeometry(1.4 * m, 1 * m, 1.4 * m).rotateY(Math.PI / 4).translate(X(py), 0.5 * m, Z(px)), '#d14d9a');
  // the zebra crossing running on through the halls, as on the plan (the corridor's own runs from the portal
  // to the interactive screen)
  const sw = CFG.zebraStripe * m, zw = CFG.zebraWidth * m;
  for (const [a, b] of [[Z(245), Z(505)], [Z(1655), Z(1770)]])
    for (let z = a; z + sw <= b; z += 2 * sw) box(-zw / 2, zw / 2, -0.05 * m, -0.015 * m, z, z + sw, '#f4f2ec', false);

  // one mesh per texture; the textures average about 0.9, so lift the colour a little to keep the brightness
  const tex = hallSurfaces(), group = new THREE.Group();
  for (const [g, list] of Object.entries(parts)) {
    const map = tex[g] ?? null;
    if (map) { map.repeat.setScalar(1 / TILE[g]); map.anisotropy = anisotropy; }
    group.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ vertexColors: true, map,
      color: new THREE.Color().setScalar(map ? 1.08 : 1), fog: false, toneMapped: false })));
  }
  return group;
}
