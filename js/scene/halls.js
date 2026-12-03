import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CFG } from '../config.js';
import { ROOM } from './room.js';
import { mulberry32 } from '../utils.js';
import { hallSurfaces, boxWorldUV } from './surfaces.js';

// ─── The two exhibition halls at the corridor's ends (low detail) ───────────
// Traced from the fair's floor plan: Hall South beyond one end (the portal stands in it, between the green
// zones), Hall North beyond the other (the interactive screen stands in it, against the stands): Kortrijk
// Xpo's halls 4 and 5, built like them (see the shell below). Stands in rows as on the plan, two bars, display
// walls, green zones, a seminar room, the zebra crossing running on. The light is baked into vertex colours and
// the surfaces' relief into their textures (surfaces.js): a draw call per texture, no lights, so none of it
// leaks into the dark corridor. Stands and products are placeholders.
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
const WALL = '#55595c', PILASTER = '#4c5053', FLOOR = '#74726e', CEILING = '#1f2022', BEAM = '#141516';

// the halls' footprints (world units): South beyond the portal's end, North beyond the screen's (walk.js)
export const HALLS = [
  { z0: Z(45), z1: -ROOM.front, x0: X(891), x1: X(284), open: 1 },    // South: its corridor side is its +z end
  { z0: ROOM.front, z1: Z(1927), x0: X(891), x1: X(259), open: 0 },   // North: its −z end
];

// textures and how many metres each covers
const TILE = { concrete: 6, wall: 4.5, roof: 4, carpet: 1.5, panel: 1 };

export function createHalls(anisotropy = 8) {
  const H = CFG.hallH * k, m = k;
  const parts = { plain: [], concrete: [], wall: [], roof: [], carpet: [], panel: [] };
  let grp = 'plain';   // the texture what's added now gets
  const as = (g, f) => { grp = g; f(); grp = 'plain'; };
  const c = new THREE.Color(), n = new THREE.Vector3(), extras = [];
  const warm = new THREE.Color(CFG.hallLight);   // the colour of the hall lights: a warm white
  // baked light from the lights hanging above: tops bright, sides darker the higher they are, undersides dark
  const add = (geo, col, lit = true) => {
    geo = geo.index ? geo.toNonIndexed() : geo;
    if (grp === 'plain') geo.deleteAttribute('uv'); else boxWorldUV(geo, k);   // UVs in metres
    const nr = geo.attributes.normal, pos = geo.attributes.position, cols = new Float32Array(nr.count * 3);
    for (let i = 0; i < nr.count; i++) {
      const ny = n.fromBufferAttribute(nr, i).y, up = Math.min(1, pos.getY(i) / H);
      const f = !lit ? 1 : (ny > 0.5 ? 0.98 : ny < -0.5 ? 0.45 : 0.86 - 0.3 * up) * CFG.hallDim;   // dark mood; lights, stand interiors stay bright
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
  // a pool of light on the floor around (x, z): brightest in the middle, fading into the floor at radius r
  let pools = 0;
  const pool = (x, z, r) => {   // (neighbours at heights 5 mm apart, so where two overlap they don't flicker)
    const geo = new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2).translate(x, (-0.03 + 0.005 * (pools++ % 3)) * m, z).toNonIndexed();
    boxWorldUV(geo, k);
    const p = geo.attributes.position, cols = new Float32Array(p.count * 3), rim = new THREE.Color(FLOOR).multiplyScalar(0.98 * CFG.hallDim).multiply(warm);
    for (let i = 0; i < p.count; i++) {
      const q = Math.min(1, Math.hypot(p.getX(i) - x, p.getZ(i) - z) / r);
      c.set(FLOOR).multiply(warm).lerp(rim, q).toArray(cols, i * 3);
    }
    parts.concrete.push(geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)));
  };
  const table = (x, z, standing) => {   // a round table with stools or chairs around it
    const ht = (standing ? 1.05 : 0.74) * m;
    cyl(x, z, 0.05 * m, 0, ht, '#3d3b38', 6); cyl(x, z, (standing ? 0.4 : 0.45) * m, ht - 0.04 * m, ht, '#f7f6f2');
    for (let i = 0, nc = standing ? 3 : 4; i < nc; i++) {
      const a = i * 2 * Math.PI / nc + rnd() * 0.5, r = 0.75 * m;
      cyl(x + r * Math.cos(a), z + r * Math.sin(a), 0.2 * m, 0, (standing ? 0.75 : 0.45) * m, '#2b2a28', 8);
    }
  };

  // ── the halls, as Kortrijk Xpo's halls 4 and 5 are (site photo): a flat dark ceiling on a grid of beams with
  // light bars with spots hanging under it, grey panelled walls between pilasters with white units on
  // them, a big hall number, a concrete floor. Lit from above: floors and tops bright, walls darker upward.
  const T = 0.3 * m, w = ROOM.halfW, bay = 6 * m, F = -0.05 * m;   // F: top of the halls' floor
  HALLS.forEach((h, hi) => {
    const { x0, x1, z0, z1 } = h, xc = (x0 + x1) / 2;
    // the floor, 5 cm under the corridor's, and what lies on it in layers 1 cm apart, never in the same plane
    // (far off, depth is only about a centimetre precise: shared planes would flicker)
    as('concrete', () => box(x0, x1, -0.3 * m, F, z0, z1, FLOOR));
    for (let z = z0 + bay; z < z1; z += bay) box(x0, x1, F, F + 0.01 * m, z - 0.02 * m, z + 0.02 * m, '#8f8c85', false);   // saw cuts
    for (let x = x0 + bay; x < x1; x += bay) box(x - 0.02 * m, x + 0.02 * m, F, F + 0.015 * m, z0, z1, '#8f8c85', false);
    // walls: grey panels; the end at the corridor has an opening its size
    const far = h.open ? [z0 - T, z0] : [z1, z1 + T], near = h.open ? [z1 - T, z1] : [z0, z0 + T];   // both on the hall's side
    as('wall', () => {
      box(x0 - T, x0, 0, H, z0, z1, WALL); box(x1, x1 + T, 0, H, z0, z1, WALL);
      const end = [[x0 - T, 0], [x1 + T, 0], [x1 + T, H], [x0 - T, H]];
      prism(end, ...far, WALL);
      prism(end, ...near, WALL, true, [[-w, 0.01], [w, 0.01], [w, ROOM.H], [-w, ROOM.H]]);
    });
    // pilasters every 10 m along the walls, a white unit (heater, speaker) high between each pair
    const P = 10 * m, pd = 0.45 * m, pw = 0.8 * m;
    for (const [xw, s] of [[x0, 1], [x1, -1]]) for (let z = z0 + P / 2; z < z1; z += P) {
      box(xw, xw + s * pd, 0, H, z - pw / 2, z + pw / 2, PILASTER);
      box(xw, xw + s * 0.35 * m, 6.2 * m, 6.9 * m, z + P / 2 - 0.35 * m, z + P / 2 + 0.35 * m, '#e8e8e4');
    }
    for (const zw of [far[h.open ? 1 : 0]]) for (let x = x0 + P / 2; x < x1; x += P) {
      const dz = h.open ? 1 : -1;
      box(x - pw / 2, x + pw / 2, 0, H, zw, zw + dz * pd, PILASTER);
      box(x + P / 2 - 0.35 * m, x + P / 2 + 0.35 * m, 6.2 * m, 6.9 * m, zw, zw + dz * 0.35 * m, '#e8e8e4');
    }
    // a big grey service door in the far wall
    const dz = h.open ? 1 : -1, door = far[h.open ? 1 : 0];
    box(xc - 4 * m, xc + 4 * m, 0, 6 * m, door, door + dz * 0.06 * m, '#4b4f52');
    for (let y = 0.3 * m; y < 6 * m; y += 0.3 * m) box(xc - 4 * m, xc + 4 * m, y, y + 0.03 * m, door, door + dz * 0.09 * m, '#5d6266');
    // the ceiling: dark, on a grid of beams; the light hangs under it: a light bar every bay with spots on it
    // (the only lights, as on site)
    as('roof', () => box(x0 - T, x1 + T, H, H + T, z0 - T, z1 + T, CEILING, false));
    for (let z = z0 + bay; z < z1; z += bay) box(x0, x1, H - 0.5 * m, H, z - 0.12 * m, z + 0.12 * m, BEAM, false);
    for (let x = x0 + bay; x < x1; x += bay) box(x - 0.12 * m, x + 0.12 * m, H - 0.55 * m, H, z0, z1, BEAM, false);
    for (let z = z0 + bay / 2; z < z1; z += bay) {
      const y = H - 2.2 * m;
      box(x0 + 3 * m, x1 - 3 * m, y, y + 0.1 * m, z - 0.05 * m, z + 0.05 * m, '#26282b', false);   // the bar
      for (let x = x0 + 6 * m; x < x1 - 3 * m; x += 6 * m)
        box(x - 0.01 * m, x + 0.01 * m, y + 0.1 * m, H - 0.5 * m, z - 0.01 * m, z + 0.01 * m, '#26282b', false);   // its wires
      for (let x = x0 + 4.5 * m; x < x1 - 3 * m; x += 4.5 * m)
        box(x - 0.2 * m, x + 0.2 * m, y - 0.07 * m, y, z - 0.2 * m, z + 0.2 * m, '#ffffff', false);    // a spot
    }
    // the hall's number, large and white on the wall to the left as you come in
    const num = numberPlane(String(4 + hi), 4.5 * m), at = h.open ? z1 - 20 * m : z0 + 20 * m;
    num.position.set(h.open ? x0 + 0.06 * m : x1 - 0.06 * m, H - 2.6 * m, z0 + P * Math.round((at - z0) / P));   // between two pilasters, above the units
    num.rotation.y = h.open ? Math.PI / 2 : -Math.PI / 2;
    extras.push(num);
  });

  // ── stands: blocks of two rows back to back, a stand as on the plan (about 3.6 m). As at the fair (photo): a
  // tall black drape down the middle of each block, and against it on both sides a row of stands each like a
  // book standing on its end, half open: two upright walls ("pages") meeting at a spine against the drape,
  // spread in a V toward the aisle; black outside, bright inside in the stand's colour, a black frame along
  // their tops and across the front, so from above each stand is a triangle
  for (const [px0, px1, py0, py1] of STANDS) {
    const za = Z(px0), zb = Z(px1), xa = X(py1), xb = X(py0), alongZ = px1 - px0 >= py1 - py0;
    // local (u along the row, v across from the back wall, y up) → world
    const [u0, u1, v0, v1] = alongZ ? [za, zb, xa, xb] : [xa, xb, za, zb], vm = (v0 + v1) / 2;
    const B = (a0, a1, b0, b1, y0, y1, col, lit) => alongZ ? box(b0, b1, y0, y1, a0, a1, col, lit) : box(a0, a1, y0, y1, b0, b1, col, lit);
    const W = (u, v) => alongZ ? [v, u] : [u, v];   // (u, v) → world [x, z]
    // an upright wall from (ua, va) to (ub, vb) in plan, t thick, from y0 to y1
    const upright = (ua, va, ub, vb, y0, y1, t, col, lit) => {
      const [xa, za] = W(ua, va), [xb, zb] = W(ub, vb), dx = xb - xa, dz = zb - za;
      add(new THREE.BoxGeometry(Math.hypot(dx, dz), y1 - y0, t).rotateY(Math.atan2(-dz, dx))
        .translate((xa + xb) / 2, (y0 + y1) / 2, (za + zb) / 2), col, lit);
    };
    B(u0, u1, vm - 0.08 * m, vm + 0.08 * m, 0, 4.6 * m, '#141416');                           // the drape
    B(u0, u1, vm - 0.2 * m, vm + 0.2 * m, 4.6 * m, 4.95 * m, '#1c1d1f');                      // the truss it hangs from
    const count = Math.max(1, Math.round(Math.max(px1 - px0, py1 - py0) / STAND)), su = (u1 - u0) / count;
    const ht = 3 * m, t = 0.06 * m;
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const a0 = u0 + i * su, a1 = a0 + su, am = (a0 + a1) / 2, d = (side > 0 ? v1 : v0) - vm, col = pick(BOOTH);
      const V = (f0, f1) => side > 0 ? [vm + d * f0, vm + d * f1] : [vm + d * f1, vm + d * f0];   // fraction of the depth
      const vs = vm + d * 0.08, vf = vm + d * 0.92;                                              // spine, front
      const spine = [am, vs], corners = [[a0 + 0.12 * m, vf], [a1 - 0.12 * m, vf]];
      // its floor: the triangle between the pages, lit
      const tri = [spine, ...corners].map(([u, v]) => W(u, v)), shape = new THREE.Shape(tri.map(([x, z]) => new THREE.Vector2(x, -z)));
      as('carpet', () => add(new THREE.ExtrudeGeometry(shape, { depth: 0.03 * m, bevelEnabled: false }).rotateX(-Math.PI / 2), '#cfccc6', false));
      const inside = c.set(col).lerp(new THREE.Color('#ffffff'), 0.2).getStyle();
      for (const [cu, cv] of corners) {
        // Build each stand "page": black exterior panel + bright coloured interior panel offset 4.5 cm inward.
        // Flip the 2D perpendicular (nu, nv) if it points outward so the coloured face always sits inside the V.
        const du = cu - am, dv = cv - vs, l = Math.hypot(du, dv);
        let nu = -dv / l, nv = du / l;
        if (nu * (am - cu) + nv * ((vs + vf) / 2 - (vs + cv) / 2) < 0) { nu = -nu; nv = -nv; }
        const o = 0.045 * m;
        upright(am, vs, cu, cv, 0, ht, t, '#17181a');
        upright(am + nu * o, vs + nv * o, cu + nu * o, cv + nv * o, 0.03 * m, ht - 0.05 * m, 0.02 * m, inside, false);
        upright(am, vs, cu, cv, ht, ht + 0.1 * m, 0.1 * m, '#0d0d0e');                         // frame along its top
        upright(cu - 0.05 * m, cv, cu + 0.05 * m, cv, 0, ht + 0.1 * m, 0.1 * m, '#0d0d0e');    // and its front edge
      }
      upright(...corners[0], ...corners[1], ht, ht + 0.1 * m, 0.1 * m, '#0d0d0e');            // the frame across the front
      B(am - 0.5 * m, am + 0.5 * m, ...V(0.6, 0.75), 0.03 * m, 1.05 * m, '#f7f6f2', false);  // counter
      for (let p = 0, np = 1 + (rnd() * 2 | 0); p < np; p++) {                                // material samples on show
        const a = am - 0.5 * m + rnd() * 0.6 * m, tall = 0.6 + rnd() * 0.8;
        B(a, a + 0.3 * m + rnd() * 0.2 * m, ...V(0.3, 0.38), 0.3 * m, (0.3 + tall) * m, pick(PRODUCT), false);
      }
    }
    // a globe lamp on the floor at each end of the block, in a pool of its light
    for (const ue of [u0 - 1.2 * m, u1 + 1.2 * m]) for (const ve of [v0 + 0.8 * m, v1 - 0.8 * m]) {
      const [x, z] = alongZ ? [ve, ue] : [ue, ve];
      pool(x, z, 1.8 * m);
      add(new THREE.SphereGeometry(0.32 * m, 10, 6).translate(x, 0.32 * m, z), '#fbf6ea', false);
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
    for (let z = a; z + sw <= b; z += 2 * sw) box(-zw / 2, zw / 2, -0.05 * m, -0.015 * m, z, z + sw, '#f4f2ec');   // (lit: dim like the floor)

  // Merge all geometry sharing the same texture into ~6 draw calls total; fog and toneMapping are off because
  // hall lighting is already baked into vertex colours and shouldn't be darkened by corridor fog.
  const tex = hallSurfaces(), group = new THREE.Group();
  for (const [g, list] of Object.entries(parts)) {
    const map = tex[g] ?? null;
    if (map) { map.repeat.setScalar(1 / TILE[g]); map.anisotropy = anisotropy; }
    group.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ vertexColors: true, map,
      color: new THREE.Color().setScalar(map ? 1.08 : 1), fog: false, toneMapped: false })));
  }
  group.add(...extras);
  return group;
}

// a big white number on a transparent plane, size metres high (world units)
function numberPlane(text, size) {
  const cv = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.font = '700 220px ui-sans-serif, Helvetica, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 138);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
}
