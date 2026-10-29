import * as THREE from 'three';
import { CFG } from './config.js';
import { player } from './state.js';
import { plaster, panels, concrete, boxWorldUV } from './surfaces.js';

// ─── The room: a long corridor of two material walls over a mirror floor ────
// The walls are the screens: particles live flat on them, as they would when projected. The floor is a mirror.
// Beyond both open ends stands a monumental wall facing the corridor (the two face each other, 90 m apart).
// Each surface: origin o, in-surface axes u (along) and v (up / across), normal n into the room,
// so a point on it is o + u·a + v·b + n·d.
const k = CFG.unitsPerMetre;
export const ROOM = {
  W: CFG.wallL * k, H: CFG.wallH * k, G: CFG.gap * k,   // wall length, wall height, distance between the walls
  halfW: CFG.gap * k / 2, front: CFG.wallL * k / 2,      // x of the walls, z of the open end facing the viewer
  entW: CFG.entranceW * k, entL: CFG.entranceL * k,     // entrance: an opening in the middle of Wall 1 (at z = 0)
  endGap: CFG.endGap * k, endW: CFG.endWallW * k, endH: CFG.endWallH * k,   // the monumental walls facing both open ends
  zEnd: (CFG.wallL / 2 + CFG.endGap) * k,                                    // z of the monumental walls (±)
  refDist: 1, farDepth: 1,                               // set by fitCamera
};
// contains(p): whether a point on the surface's plane is actually on the screen (for picking)
const surface = (o, u, v, n, contains) => ({ o, u, v, n, contains, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, o) });
const back = -ROOM.front, along = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), across = new THREE.Vector3(1, 0, 0);
const onEnd = p => Math.abs(p.x) <= ROOM.endW / 2 && p.y <= ROOM.endH;
export const SURF = {
  wall1: surface(new THREE.Vector3(-ROOM.halfW, 0, back), along, up, new THREE.Vector3(1, 0, 0),
    p => Math.abs(p.z) <= ROOM.front && Math.abs(p.z) >= ROOM.entW / 2),   // the entrance is an opening
  wall2: surface(new THREE.Vector3(ROOM.halfW, 0, back), along, up, new THREE.Vector3(-1, 0, 0),
    p => Math.abs(p.z) <= ROOM.front),
  endFar: surface(new THREE.Vector3(-ROOM.endW / 2, 0, -ROOM.zEnd), across, up, new THREE.Vector3(0, 0, 1), onEnd),
  endNear: surface(new THREE.Vector3(-ROOM.endW / 2, 0, ROOM.zEnd), across, up, new THREE.Vector3(0, 0, -1), onEnd),
};

export function surfacePoint(s, a, b, d = 0, out = new THREE.Vector3()) {
  return out.copy(s.o).addScaledVector(s.u, a).addScaledVector(s.v, b).addScaledVector(s.n, d);
}

export const camera = new THREE.PerspectiveCamera(CFG.fov, 1, 0.1, 1000);

// Screen point (NDC) → the nearest screen it meets, lifted off it; null when it lands on the (mirror)
// floor, in the entrance opening or out of the open ends past the monumental walls.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
// Surfaces that are solid but carry no projection: they stop the hand from reaching through them
// (the entrance corridor's walls, the ceilings).
const blocker = (n, o, contains) => ({ contains, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, o) });
const inEntrance = p => p.x < -ROOM.halfW && p.x > -ROOM.halfW - ROOM.entL;
const BLOCKERS = [
  ...[-1, 1].map(s => blocker(new THREE.Vector3(0, 0, -s), new THREE.Vector3(0, 0, s * ROOM.entW / 2), p => inEntrance(p) && p.y <= ROOM.H)),
  blocker(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, ROOM.H, 0),
    p => (Math.abs(p.x) <= ROOM.halfW && Math.abs(p.z) <= ROOM.front) || (inEntrance(p) && Math.abs(p.z) <= ROOM.entW / 2)),
];
export function pick(x, y, lift, out) {
  ray.setFromCamera(ndc.set(x, y), camera);
  let best = Infinity, bs = null;
  for (const s of Object.values(SURF)) {
    if (VIEWS[view.i].surf && s !== VIEWS[view.i].surf) continue;   // straight-on view: only that wall
    if (!ray.ray.intersectPlane(s.plane, hit) || hit.y < 0 || !s.contains(hit)) continue;
    const t = hit.distanceTo(ray.ray.origin);
    if (t < best) { best = t; bs = s; out.copy(hit); }
  }
  if (VIEWS[view.i].walk) for (const b of BLOCKERS)
    if (ray.ray.intersectPlane(b.plane, hit) && b.contains(hit) && hit.distanceTo(ray.ray.origin) < best) return null;
  return bs && out.addScaledVector(bs.n, lift);
}


// Views: walking through the space in first person (the default), the overview, each wall straight on
// (= what its projector shows) as a visitor facing it sees it, and the floor plan from above
export const VIEWS = [
  { name: '', surf: null, up: up, walk: true },
  { name: 'Overview', surf: null, up: up, overview: true },
  { name: 'Wall 1', surf: SURF.wall1, up: up, size: [ROOM.W, ROOM.H] },
  { name: 'Wall 2', surf: SURF.wall2, up: up, size: [ROOM.W, ROOM.H] },
  { name: 'End wall (far)', surf: SURF.endFar, up: up, size: [ROOM.endW, ROOM.endH] },
  { name: 'End wall (near)', surf: SURF.endNear, up: up, size: [ROOM.endW, ROOM.endH] },
  { name: 'Plan', surf: null, up: new THREE.Vector3(1, 0, 0), plan: true },
].map(v => ({ ...v, pos: new THREE.Vector3(), target: new THREE.Vector3(), refDist: 1, farDepth: 1 }));
export const view = { i: 0 };
// Touchpad orbit on top of the current view: turn around what it looks at (yaw, pitch) and zoom
export const orbit = { yaw: 0, pitch: 0, zoom: 1 };

export function fitCamera(aspect) {
  const ty = Math.tan(THREE.MathUtils.degToRad(CFG.fov / 2)) / CFG.fitMargin, tx = ty * aspect;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  // Overview: standing at the near open end, between the corridor and the monumental wall, looking down
  // the corridor (in a corridor this long the far end is a vanishing point). It turns around a point a
  // little way ahead, so the touchpad orbit feels like looking around.
  const w = VIEWS.find(v => v.walk);
  w.refDist = ROOM.G * 1.4;                              // up close the walls still read as surfaces
  w.farDepth = ROOM.W;
  const o = VIEWS.find(v => v.overview);
  o.pos.set(0, ROOM.H * 0.6, ROOM.front + ROOM.endGap * 0.5);
  o.target.set(0, ROOM.H * 0.45, ROOM.front - ROOM.G * 3);
  o.refDist = ROOM.G;                                    // particles at the corridor's width away keep their size
  o.farDepth = o.pos.z + ROOM.zEnd;
  const p = VIEWS.find(v => v.plan), zEnd = ROOM.zEnd, xMin = -ROOM.halfW - ROOM.entL;
  p.target.set((xMin + ROOM.halfW) / 2, 0, 0);
  p.refDist = p.farDepth = Math.max(zEnd / tx, (ROOM.halfW - xMin) / 2 / ty) + ROOM.H;   // the wall tops are closer, so further up
  p.pos.copy(p.target).setY(p.refDist);
  for (const v of VIEWS.filter(v => v.surf)) {
    const [w, h] = v.size, d = Math.max(w / 2 / tx, h / 2 / ty);
    surfacePoint(v.surf, w / 2, h / 2, 0, v.target);
    v.pos.copy(v.target).addScaledVector(v.surf.n, d);
    v.refDist = v.farDepth = d;
  }
}

// Glide toward the current view, turned by the orbit (dt = Infinity jumps straight there).
// The camera stays between the walls and above the mirror, so picking a wall keeps working.
// Walking: the camera is the visitor's eyes; it glides there when switching views, then follows directly.
const look = new THREE.Matrix4(), sph = new THREE.Spherical(), want = new THREE.Vector3(), wantQ = new THREE.Quaternion();
const eyes = new THREE.Euler(0, 0, 0, 'YXZ');
let arrived = false, lastView = -1;
export function updateCamera(dt) {
  const v = VIEWS[view.i], clamp = THREE.MathUtils.clamp;
  if (view.i !== lastView) { arrived = false; lastView = view.i; }
  let k = 1 - Math.exp(-dt * 3);
  if (v.walk) {
    const bob = Math.sin(player.stride * 2.2) * 0.035 * Math.min(1, player.vel.length());
    want.copy(player.pos).y += bob;
    wantQ.setFromEuler(eyes.set(player.pitch, player.yaw, 0));
    if (arrived) k = 1;
    else if (camera.position.distanceTo(want) < 0.05 && camera.quaternion.angleTo(wantQ) < 0.01) arrived = true;
    camera.position.lerp(want, k);
    camera.quaternion.slerp(wantQ, k);
    camera.updateMatrixWorld();
    ROOM.refDist += (v.refDist - ROOM.refDist) * k;
    ROOM.farDepth += (v.farDepth - ROOM.farDepth) * k;
    return;
  }
  sph.setFromVector3(want.subVectors(v.pos, v.target));
  sph.theta += orbit.yaw;
  if (orbit.pitch) sph.phi = clamp(sph.phi - orbit.pitch, 0.15, Math.PI - 0.15);   // (the plan looks straight down)
  sph.radius *= orbit.zoom;
  want.setFromSpherical(sph).add(v.target);
  const lim = Math.max(ROOM.halfW - 0.3, Math.abs(v.pos.x));   // a narrow screen may need a wall view from further back
  want.x = clamp(want.x, -lim, lim);
  want.y = Math.max(want.y, 0.3);
  wantQ.setFromRotationMatrix(look.lookAt(want, v.target, v.up));
  camera.position.lerp(want, k);
  camera.quaternion.slerp(wantQ, k);
  camera.updateMatrixWorld();
  ROOM.refDist += (v.refDist - ROOM.refDist) * k;
  ROOM.farDepth += (v.farDepth * orbit.zoom - ROOM.farDepth) * k;
}

// The interior as solid geometry, so walking through it feels enclosed: walls behind the projection
// surfaces, the entrance corridor, the monumental walls, ceilings over the corridors (the end zones open
// into the exhibition halls), shallow beams under the corridor ceiling, and floors. Simple boxes (the
// space is rectilinear) with physically based materials from surfaces.js: matte black plaster on the
// walls, dark panels on the ceiling, polished concrete on the floor. UVs are in metres, so every texture
// keeps its real size. The corridor floor is separate: it also marks where the particles' reflection may
// be drawn (stencil = 1), after the walls, so the reflection never shows through them.
export function roomSolids(anisotropy = 8) {
  const t = 0.3, k = CFG.unitsPerMetre;
  // one tile per so many metres: the detail (normal, roughness) and the colour variation differ, so the
  // repetition of either doesn't show
  const tex = (set, detail, variation, offset = [0, 0]) => {
    for (const [key, m] of [['normalMap', detail], ['roughnessMap', detail], ['aoMap', detail], ['map', variation]]) {
      set[key].repeat.setScalar(1 / m); set[key].offset.set(...offset); set[key].anisotropy = anisotropy;
    }
    return set;
  };
  const mats = {
    wall: new THREE.MeshStandardMaterial({ ...tex(plaster(), CFG.wallTile, CFG.wallTile * 3.9), metalness: 0,
      normalScale: new THREE.Vector2(1, 1), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }),   // just behind the particles
    ceiling: new THREE.MeshStandardMaterial({ ...tex(panels(), CFG.gap, CFG.gap, [0.5, 0]), metalness: 0 }),   // 4 panels across the corridor, seams at the walls
    floor: new THREE.MeshStandardMaterial({ ...tex(concrete(), CFG.floorTile, CFG.floorTile * 3.8), metalness: 0,
      normalScale: new THREE.Vector2(0.6, 0.6), aoMapIntensity: 0.8 }),
  };
  const group = new THREE.Group();
  const box = (x0, x1, y0, y1, z0, z1, mat, into = group) => {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const m = new THREE.Mesh(boxWorldUV(geo, k), mat);
    into?.add(m);
    return m;
  };
  const { halfW: w, H, front: f, entW, entL, zEnd, endW, endH } = ROOM, e = entW / 2;
  box(-w - t, -w, 0, H, -f, -e, mats.wall); box(-w - t, -w, 0, H, e, f, mats.wall);   // Wall 1, around the entrance
  box(w, w + t, 0, H, -f, f, mats.wall);                                             // Wall 2
  for (const s of [-1, 1]) {
    box(-w - entL, -w, 0, H, s > 0 ? e : -e - t, s > 0 ? e + t : -e, mats.wall);    // entrance corridor walls
    box(-endW / 2, endW / 2, 0, endH, s > 0 ? zEnd : -zEnd - t, s > 0 ? zEnd + t : -zEnd, mats.wall);   // monumental walls
    box(-endW / 2 - 2, endW / 2 + 2, -t, 0, s > 0 ? f : -zEnd - 1, s > 0 ? zEnd + 1 : -f, mats.floor);   // end zones' floor
  }
  box(-w - t, w + t, H, H + t, -f, f, mats.ceiling);                                 // corridor ceiling
  for (let z = -f + CFG.beamEvery * k / 2; z < f; z += CFG.beamEvery * k)            // its beams
    box(-w, w, H - 0.18 * k, H, z - 0.12 * k, z + 0.12 * k, mats.ceiling);
  box(-w - entL, -w, H, H + t, -e - t, e + t, mats.ceiling);                         // entrance ceiling
  // Recessed ceiling lights, gallery-style: two staggered rows close to the walls, every lightEvery metres
  // between the beams, so their light grazes down the plaster; two more in the entrance corridor. The
  // fixtures are small and dim; the light itself comes from a pool of lights near the visitor (main.js).
  const fixtures = [], inset = 0.45 * k;
  for (let i = 0, z = -f + CFG.lightEvery * k / 2; z < f; i++, z += CFG.lightEvery * k)
    fixtures.push(new THREE.Vector3(i % 2 ? w - inset : -w + inset, H, z));
  for (const x of [-w - entL / 3, -w - entL * 2 / 3]) fixtures.push(new THREE.Vector3(x, H, 0));
  const fixtureMat = new THREE.MeshBasicMaterial();
  const lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07 * k, 20).rotateX(Math.PI / 2), fixtureMat, fixtures.length);
  fixtures.forEach((p, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y - 0.01, p.z)));
  group.add(lamps);
  box(-w - entL, -w, -t, 0, -e, e, mats.floor);                                      // entrance floor
  const floorMat = Object.assign(mats.floor.clone(), { stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });
  const floor = box(-w, w, -t, 0, -f, f, floorMat, null);   // the corridor floor (added to the scene by main.js)
  floor.renderOrder = 0.5;
  return { group, floor, floorRoughness: mats.floor.roughnessMap, fixtures,
    setTheme(room) {
      fixtureMat.color.set(room.fixture);
      mats.wall.color.set(room.wall); mats.ceiling.color.set(room.ceiling);
      mats.floor.color.set(room.floor); floorMat.color.set(room.floor);
    } };
}

// Hairline outlines: the two walls (Wall 1 in two parts around the entrance opening), the floor's open
// ends, the entrance corridor and the walls facing both ends; those last walls are plain (nothing projected)
export function roomEdges() {
  const pts = [], rect = c => c.forEach((p, i) => pts.push(...p, ...c[(i + 1) % c.length]));
  const wallRect = (s, a0, a1) => rect([[a0, 0], [a1, 0], [a1, ROOM.H], [a0, ROOM.H]].map(([a, b]) => surfacePoint(s, a, b).toArray()));
  const e0 = (ROOM.W - ROOM.entW) / 2;
  wallRect(SURF.wall1, 0, e0);
  wallRect(SURF.wall1, ROOM.W - e0, ROOM.W);
  wallRect(SURF.wall2, 0, ROOM.W);
  for (const z of [back, ROOM.front]) pts.push(-ROOM.halfW, 0, z, ROOM.halfW, 0, z);
  const x0 = -ROOM.halfW, x1 = x0 - ROOM.entL, ez = ROOM.entW / 2;
  for (const z of [-ez, ez]) rect([[x0, 0, z], [x1, 0, z], [x1, ROOM.H, z], [x0, ROOM.H, z]]);
  pts.push(x1, 0, -ez, x1, 0, ez);
  const hw = ROOM.endW / 2;
  for (const z of [-ROOM.zEnd, ROOM.zEnd]) rect([[-hw, 0, z], [hw, 0, z], [hw, ROOM.endH, z], [-hw, ROOM.endH, z]]);
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe8d5c4, transparent: true, opacity: 0.16 }));
}
