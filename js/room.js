import * as THREE from 'three';
import { CFG } from './config.js';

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
export function pick(x, y, lift, out) {
  ray.setFromCamera(ndc.set(x, y), camera);
  let best = Infinity, bs = null;
  for (const s of Object.values(SURF)) {
    if (VIEWS[view.i].surf && s !== VIEWS[view.i].surf) continue;   // straight-on view: only that wall
    if (!ray.ray.intersectPlane(s.plane, hit) || hit.y < 0 || !s.contains(hit)) continue;
    const t = hit.distanceTo(ray.ray.origin);
    if (t < best) { best = t; bs = s; out.copy(hit); }
  }
  return bs && out.addScaledVector(bs.n, lift);
}


// Views: the overview, each wall straight on (= what its projector shows) as a visitor facing it sees it,
// and the floor plan from above (corridor left to right, entrance at the bottom)
export const VIEWS = [
  { name: '', surf: null, up: up },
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
  const o = VIEWS[0];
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
const look = new THREE.Matrix4(), sph = new THREE.Spherical(), want = new THREE.Vector3(), wantQ = new THREE.Quaternion();
export function updateCamera(dt) {
  const v = VIEWS[view.i], k = 1 - Math.exp(-dt * 3), clamp = THREE.MathUtils.clamp;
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

// The floor's footprint, invisible, marking where the mirror reflection may be drawn (stencil = 1)
export function floorMask() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.G, ROOM.W).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp }));
  m.renderOrder = 0;
  return m;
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
