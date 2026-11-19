import * as THREE from 'three';
import { CFG } from './config.js';
import { player } from './state.js';
import { plaster, panels, concrete, boxWorldUV } from './surfaces.js';

// ─── The room: a black corridor between a portal and an interactive screen ──
// The architect dresses the corridor all in black: nothing is projected on it. The material web lives on
// screens: one pair facing each other in each half of the corridor (mirrors either side of every screen),
// the LED portal across one open end and the interactive screen across the other, 46 m apart. In the
// middle the entrance (Wall 1) and the emergency exit opposite it (Wall 2, behind a strip curtain) stay
// free, and so do both corridor ends.
// Each flat surface: origin o, in-surface axes u (along) and v (up / across), normal n into the room,
// so a point on it is o + u·a + v·b + n·d. The portal is curved: it has its own point(a, b).
const k = CFG.unitsPerMetre;
export const ROOM = {
  W: CFG.wallL * k, H: CFG.wallH * k, G: CFG.gap * k,   // wall length, wall height, distance between the walls
  halfW: CFG.gap * k / 2, front: CFG.wallL * k / 2,      // x of the walls, z of the open end facing the viewer
  entW: CFG.entranceW * k, entL: CFG.entranceL * k,     // entrance: an opening in the middle of Wall 1 (at z = 0)
  exitW: CFG.exitW * k, doorH: CFG.doorH * k,           // emergency exit: an opening in the middle of Wall 2
  endGap: CFG.endGap * k, endW: CFG.endWallW * k, endH: CFG.endWallH * k,   // the interactive screen's size
  zEnd: (CFG.wallL / 2 + CFG.endGap) * k,               // z of the interactive screen (+) and the portal (−)
  refDist: 1, farDepth: 1,                               // set by fitCamera
};
// The screens: centred in what is left of each half between the free zones
const zIn = (Math.max(CFG.entranceW, CFG.exitW) / 2 + CFG.freeMid) * k, zOut = ROOM.front - CFG.freeEnd * k;
ROOM.screen = { w: CFG.screenW * k, h: CFG.screenH * k, y: CFG.screenY * k };
ROOM.stations = [-1, 1].map(s => {
  const z = s * (zIn + zOut) / 2;
  return { z, a0: z + ROOM.front - ROOM.screen.w / 2, a1: z + ROOM.front + ROOM.screen.w / 2,
    b0: ROOM.screen.y, b1: ROOM.screen.y + ROOM.screen.h };
});
export const stationAt = z => ROOM.stations.reduce((a, b) => Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a);
// The portal: a U-shaped LED arch facing down the corridor. Its LED surface runs up one leg, over the top
// and down the other: a = distance along that profile (0 at the left foot), b = depth (0 at the corridor side)
ROOM.arch = { z: -ROOM.zEnd, R: CFG.archR * k, h: CFG.archLeg * k, D: CFG.archDepth * k, frame: CFG.archFrame * k };
ROOM.arch.L = 2 * ROOM.arch.h + Math.PI * ROOM.arch.R;   // length of the profile
export function archPoint(s, z, out = new THREE.Vector3(), r = ROOM.arch.R) {
  const { R, h } = ROOM.arch;
  if (s < h) return out.set(-r, s, z);
  if (s > h + Math.PI * R) return out.set(r, 2 * h + Math.PI * R - s, z);
  const th = Math.PI - (s - h) / R;
  return out.set(r * Math.cos(th), h + r * Math.sin(th), z);
}

// contains(p): whether a point on the surface's plane is actually on a screen (for picking)
const surface = (o, u, v, n, contains) => ({ o, u, v, n, contains, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, o) });
const back = -ROOM.front, along = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), across = new THREE.Vector3(1, 0, 0);
const onScreen = p => Math.abs(Math.abs(p.z) - ROOM.stations[1].z) <= ROOM.screen.w / 2 && p.y >= ROOM.screen.y && p.y <= ROOM.screen.y + ROOM.screen.h;
export const SURF = {
  wall1: surface(new THREE.Vector3(-ROOM.halfW, 0, back), along, up, new THREE.Vector3(1, 0, 0), onScreen),
  wall2: surface(new THREE.Vector3(ROOM.halfW, 0, back), along, up, new THREE.Vector3(-1, 0, 0), onScreen),
  // the portal: reacts to people walking through it (main.js) and, like the interactive screen, to the hand
  arch: { o: new THREE.Vector3(0, 0, ROOM.arch.z), n: new THREE.Vector3(0, 0, 1),
    point: (a, b, d, out) => archPoint(a, ROOM.arch.z + ROOM.arch.D / 2 - b, out, ROOM.arch.R - d), intersect: hitArch },
  endNear: surface(new THREE.Vector3(-ROOM.endW / 2, 0, ROOM.zEnd), across, up, new THREE.Vector3(0, 0, -1),
    p => Math.abs(p.x) <= ROOM.endW / 2 && p.y <= ROOM.endH),
};

export function surfacePoint(s, a, b, d = 0, out = new THREE.Vector3()) {
  if (s.point) return s.point(a, b, d, out);
  return out.copy(s.o).addScaledVector(s.u, a).addScaledVector(s.v, b).addScaledVector(s.n, d);
}

export const camera = new THREE.PerspectiveCamera(CFG.fov, 1, 0.1, 1000);

// Screen point (NDC) → the nearest screen it meets (or the portal's inside), lifted off it; null when it
// lands anywhere else (the black walls, the floor, the openings).
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
const hitN = new THREE.Vector3(), arcN = new THREE.Vector3(), tp = new THREE.Vector3();
// The ray against the portal's LED surface (its inside: the legs at x = ±R, the half circle over them,
// within its depth), seen from the passage side only. Returns the distance (Infinity: missed), the point
// and the normal into the passage.
function hitArch(r, out, n) {
  const { R, h, z, D } = ROOM.arch, o = r.origin, d = r.direction;
  let best = Infinity;
  const take = (t, nx, ny) => {
    if (t <= 0 || t >= best) return;
    tp.copy(o).addScaledVector(d, t);
    if (Math.abs(tp.z - z) > D / 2 || d.x * nx + d.y * ny >= 0) return;   // outside its depth, or its back
    best = t; out.copy(tp); n.set(nx, ny, 0);
  };
  for (const s of [-1, 1]) if (Math.abs(d.x) > 1e-6) {               // the legs
    const t = (s * R - o.x) / d.x, y = o.y + d.y * t;
    if (y >= 0 && y <= h) take(t, -s, 0);
  }
  const a = d.x * d.x + d.y * d.y, b = o.x * d.x + (o.y - h) * d.y, c = o.x * o.x + (o.y - h) ** 2 - R * R;
  if (a > 1e-9 && b * b - a * c >= 0) for (const sg of [-1, 1]) {      // the half circle
    const t = (-b + sg * Math.sqrt(b * b - a * c)) / a, x = o.x + d.x * t, y = o.y + d.y * t;
    if (y >= h) take(t, -x / R, -(y - h) / R);
  }
  return best;
}
// Surfaces that are solid but carry no screen: they stop the hand from reaching through them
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
  return pickRay(ray.ray, lift, out);
}
// the same for any ray in the world (a hand's pointing ray in VR, xr.js)
export function pickRay(r, lift, out) {
  let best = Infinity, bs = null;
  for (const s of Object.values(SURF)) {
    if (VIEWS[view.i].surf && s !== VIEWS[view.i].surf) continue;   // straight-on view: only that wall
    if (s.intersect) {                                              // the portal: curved
      const t = s.intersect(r, hit, hitN);
      if (t < best) { best = t; bs = s; out.copy(hit); arcN.copy(hitN); }
      continue;
    }
    if (!r.intersectPlane(s.plane, hit) || hit.y < 0 || !s.contains(hit)) continue;
    const t = hit.distanceTo(r.origin);
    if (t < best) { best = t; bs = s; out.copy(hit); }
  }
  if (VIEWS[view.i].walk) for (const b of BLOCKERS)
    if (r.intersectPlane(b.plane, hit) && b.contains(hit) && hit.distanceTo(r.origin) < best) return null;
  return bs && out.addScaledVector(bs.intersect ? arcN : bs.n, lift);
}

// Views: walking through the space in first person (the default), the overview, the portal as you
// walk up to it, each pair of screens straight on (with its mirrors), the interactive screen, the plan
const span = ROOM.screen.w + 2 * (CFG.mirrorGap + CFG.mirrorW) * k + 2 * k;   // a station with some wall either side
const stationView = (name, surf, st) => ({ name, surf, up, at: [st.z + ROOM.front - span / 2, 0], size: [span, ROOM.H] });
export const VIEWS = [
  { name: '', surf: null, up, walk: true },
  { name: 'Overview', surf: null, up, overview: true },
  { name: 'Portal', surf: null, up, portal: true },
  stationView('Screens · half 1', SURF.wall1, ROOM.stations[0]),
  stationView('Screens · half 2', SURF.wall2, ROOM.stations[1]),
  { name: 'Interactive screen', surf: SURF.endNear, up, at: [0, 0], size: [ROOM.endW, ROOM.endH] },
  { name: 'Plan', surf: null, up: new THREE.Vector3(1, 0, 0), plan: true },
].map(v => ({ ...v, pos: new THREE.Vector3(), target: new THREE.Vector3(), refDist: 1, farDepth: 1 }));
export const view = { i: 0 };
// Touchpad orbit on top of the current view: turn around what it looks at (yaw, pitch) and zoom
export const orbit = { yaw: 0, pitch: 0, zoom: 1 };

export function fitCamera(aspect) {
  const ty = Math.tan(THREE.MathUtils.degToRad(CFG.fov / 2)) / CFG.fitMargin, tx = ty * aspect;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  // Overview: standing at the open end in front of the interactive screen, looking down the corridor to
  // the portal. It turns around a point a little way ahead, so the touchpad orbit feels like looking around.
  const w = VIEWS.find(v => v.walk);
  w.refDist = ROOM.G * 1.4;                              // up close the walls still read as surfaces
  w.farDepth = ROOM.W;
  const o = VIEWS.find(v => v.overview);
  o.pos.set(0, ROOM.H * 0.6, ROOM.front + ROOM.endGap * 0.5);
  o.target.set(0, ROOM.H * 0.45, ROOM.front - ROOM.G * 3);
  o.refDist = ROOM.G;                                    // particles at the corridor's width away keep their size
  o.farDepth = o.pos.z + ROOM.zEnd;
  const a = VIEWS.find(v => v.portal), top = ROOM.arch.h + ROOM.arch.R;   // from the corridor's end, at eye height
  a.pos.set(0, CFG.eyeHeight * k, -ROOM.front + 3 * k);
  a.target.set(0, top * 0.55, ROOM.arch.z);
  a.refDist = a.pos.distanceTo(a.target); a.farDepth = a.refDist + ROOM.arch.D * 4;
  const p = VIEWS.find(v => v.plan), zEnd = ROOM.zEnd, xMin = -ROOM.halfW - ROOM.entL;
  p.target.set((xMin + ROOM.halfW) / 2, 0, 0);
  p.refDist = p.farDepth = Math.max(zEnd / tx, (ROOM.halfW - xMin) / 2 / ty) + ROOM.H;   // the wall tops are closer, so further up
  p.pos.copy(p.target).setY(p.refDist);
  for (const v of VIEWS.filter(v => v.surf)) {
    const [w, h] = v.size, d = Math.max(w / 2 / tx, h / 2 / ty);
    surfacePoint(v.surf, v.at[0] + w / 2, v.at[1] + h / 2, 0, v.target);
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

// The interior as solid geometry, so walking through it feels enclosed: the black walls (with the
// entrance and the emergency exit), the entrance corridor, the exit behind its strip curtain, the screens
// and their mirrors, the interactive screen, the portal, ceilings over the corridors (the end zones open
// into the exhibition halls), shallow beams under the corridor ceiling, and floors. Simple boxes (the
// space is rectilinear) with physically based materials from surfaces.js: matte black plaster on the
// walls, dark panels on the ceiling, polished concrete on the floor. UVs are in metres, so every texture
// keeps its real size. The mirrors mark where their reflections may be drawn: stencil 2 on Wall 1, 3 on
// Wall 2 (main.js draws them there).
// As on site (photo, 2026-11): the corridor's white industrial walls are hung with black velvet curtains,
// the floor is plain matte concrete with saw-cut joints and a zebra crossing down its whole length, and the roof is
// a translucent barrel-vault skylight between flat side ceilings, with white steel beams and tube lights.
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
  const behind = (factor, units) => ({ polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: units });
  const mats = {
    wall: new THREE.MeshStandardMaterial({ ...tex(plaster(), CFG.wallTile, CFG.wallTile * 3.9), metalness: 0,
      normalScale: new THREE.Vector2(1, 1), ...behind(1, 2) }),   // just behind the particles
    ceiling: new THREE.MeshStandardMaterial({ ...tex(panels(), CFG.gap, CFG.gap, [0.5, 0]), metalness: 0 }),   // 4 panels across the corridor, seams at the walls
    floor: new THREE.MeshStandardMaterial({ ...tex(concrete(), CFG.floorTile, CFG.floorTile * 3.8), metalness: 0,
      normalScale: new THREE.Vector2(0.6, 0.6), aoMapIntensity: 0.8 }),
    // a screen when it shows black: glossy, a shade darker than the wall; its thin aluminium frame
    screen: new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.28, ...behind(0.5, 1), side: THREE.DoubleSide }),
    frame: new THREE.MeshStandardMaterial({ color: 0x2c2d31, roughness: 0.45, metalness: 0.6, ...behind(0.75, 1.5) }),
    portal: new THREE.MeshStandardMaterial({ color: 0x3d4140, roughness: 0.55, metalness: 0.3, ...behind(0.5, 1) }),
    curtain: new THREE.MeshStandardMaterial({ color: 0x0e0e11, roughness: 0.3, transparent: true, opacity: 0.9 }),
    // black theatre velvet: matte, with a soft sheen on the folds
    drape: CFG.vr ? new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.92 })   // headset: no sheen (it covers every wall)
      : new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.92, sheen: 1, sheenRoughness: 0.5, sheenColor: 0x4a4a52 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xe4e2dc, roughness: 0.5, metalness: 0.2 }),   // white painted steel
    // daylight through the vault, or the black cloth over it when it is covered for the event
    skylight: new THREE.MeshBasicMaterial({ color: CFG.skylightCovered ? 0x141416 : 0xeef2f4, side: THREE.DoubleSide }),
    paint: new THREE.MeshStandardMaterial({ color: 0xe9e6dd, roughness: 0.8, ...behind(-1, -1) }), // floor markings
    joint: new THREE.MeshBasicMaterial({ color: 0x4a4945, ...behind(-1, -1) }),                  // saw cuts in the concrete
  };
  const group = new THREE.Group();
  const box = (x0, x1, y0, y1, z0, z1, mat, into = group) => {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const m = new THREE.Mesh(boxWorldUV(geo, k), mat);
    into?.add(m);
    return m;
  };
  // a flat panel on a wall (side −1 = Wall 1, 1 = Wall 2), facing into the corridor
  const panel = (side, z, y0, w, h, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateY(-side * Math.PI / 2), mat);
    m.position.set(side * ROOM.halfW, y0 + h / 2, z);
    group.add(m);
    return m;
  };
  const { halfW: w, H, front: f, entW, entL, exitW, doorH, zEnd, endW, endH } = ROOM, e = entW / 2, x = exitW / 2;
  // The black curtains: hung in vertical folds from the ceiling to the floor along both walls, just behind
  // the screens and mirrors (which stand in front of them)
  const curtain = (side, z0, z1, y0, y1) => {
    const fold = CFG.curtainFold * k, depth = CFG.curtainDepth * k, zc = (z0 + z1) / 2;
    const geo = new THREE.PlaneGeometry(z1 - z0, y1 - y0, Math.ceil((z1 - z0) / fold * 8), 1).rotateY(-side * Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i) + zc;   // folds of slightly uneven depth, as fabric hangs
      p.setX(i, side * (w + 0.03 * k + depth * (0.5 + 0.5 * Math.cos(z / fold * 2 * Math.PI)) * (0.8 + 0.2 * Math.sin(z * 0.37))));
    }
    geo.translate(0, (y0 + y1) / 2, zc).computeVertexNormals();
    group.add(new THREE.Mesh(geo, mats.drape));
  };
  curtain(-1, -f, -e, 0, H); curtain(-1, e, f, 0, H);                                 // Wall 1, around the entrance
  curtain(1, -f, -x, 0, H); curtain(1, x, f, 0, H); curtain(1, -x, x, doorH, H);      // Wall 2, around and above the exit
  for (const s of [-1, 1]) box(-w - entL, -w, 0, H, s > 0 ? e : -e - t, s > 0 ? e + t : -e, mats.wall);   // entrance corridor walls
  box(-endW / 2, endW / 2, 0, endH, zEnd, zEnd + t, mats.wall);                       // the interactive screen's wall
  box(-endW / 2 - 2, endW / 2 + 2, -t, 0, f, zEnd + 1, mats.floor);                   // its end zone's floor
  box(-endW / 2 - 2, endW / 2 + 2, -t, 0, ROOM.arch.z - ROOM.arch.D / 2 - 6 * k, -f, mats.floor);   // the portal's, into the hall
  // The emergency exit: a short dark passage behind a curtain of black strips you can walk straight through
  const deep = 2.5 * k;
  box(w + t, w + t + deep, -t, 0, -x, x, mats.floor);
  box(w + t + deep, w + t + deep + t, 0, doorH, -x, x, mats.wall);
  for (const s of [-1, 1]) box(w + t, w + t + deep, 0, doorH, s > 0 ? x : -x - t, s > 0 ? x + t : -x, mats.wall);
  box(w + t, w + t + deep, doorH, doorH + t, -x, x, mats.ceiling);
  const strips = Math.round(CFG.exitW / 0.1), stripCurtain = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.006 * k, doorH - 0.02 * k, exitW / strips * 0.96), mats.curtain, strips);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
  for (let i = 0; i < strips; i++) {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(i * 12.9898) * 0.12);   // hanging slightly unevenly
    stripCurtain.setMatrixAt(i, mtx.compose(at.set(w + t / 2, doorH / 2, -x + (i + 0.5) * exitW / strips), q, one));
  }
  group.add(stripCurtain);
  // the green exit sign above it (lit: it must stay visible whatever the installation does)
  const cv = Object.assign(document.createElement('canvas'), { width: 256, height: 96 }), g = cv.getContext('2d');
  g.fillStyle = '#0f8a3c'; g.fillRect(0, 0, 256, 96);
  g.fillStyle = '#fff'; g.font = '700 54px ui-sans-serif, Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('EXIT  →', 128, 50);
  const signTex = new THREE.CanvasTexture(cv);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.5 * k, 0.19 * k).rotateY(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
  sign.position.set(w - 0.02 * k, doorH + 0.25 * k, 0);
  group.add(sign);

  // The screens: per station a pair facing each other, each with a mirror either side, all at the
  // screen's height. Seen at an angle the mirrors show the screen opposite, so 4 screens read as many more.
  // (unlit: what a mirror shows is its reflection, drawn into it by main.js and leds.js, not a glare of the
  // lights in the room)
  const mirrorMats = [2, 3].map(ref => new THREE.MeshBasicMaterial({ color: 0x08080a,
    ...behind(0.5, 1), stencilWrite: true, stencilRef: ref, stencilZPass: THREE.ReplaceStencilOp }));
  const { w: sw, h: sh, y: sy } = ROOM.screen, mw = CFG.mirrorW * k, mg = CFG.mirrorGap * k;
  for (const st of ROOM.stations) for (const side of [-1, 1]) {
    panel(side, st.z, sy - 0.05 * k, sw + 0.1 * k, sh + 0.1 * k, mats.frame);
    panel(side, st.z, sy, sw, sh, mats.screen);
    for (const s of [-1, 1]) panel(side, st.z + s * (sw / 2 + mg + mw / 2), sy, mw, sh, mirrorMats[side < 0 ? 0 : 1]);
  }

  // The portal: an aluminium U-shaped frame lined with LED panels on the inside (black when off). The
  // particles live just inside the LED surface (shaders.js).
  const { R, h: legH, D, frame, z: az } = ROOM.arch, ri = R + 0.04, ro = R + frame;
  const shape = new THREE.Shape().moveTo(-ro, 0).lineTo(-ro, legH).absarc(0, legH, ro, Math.PI, 0, true).lineTo(ro, 0)
    .lineTo(ri, 0).lineTo(ri, legH).absarc(0, legH, ri, 0, Math.PI, false).lineTo(-ri, 0).closePath();
  group.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 48 })
    .translate(0, 0, az - D / 2), mats.portal));
  const segs = 96, ledPos = [], ledIdx = [], pt = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) for (const b of [0, D]) ledPos.push(...archPoint(ROOM.arch.L * i / segs, az + D / 2 - b, pt, R + 0.02).toArray());
  for (let i = 0; i < segs; i++) ledIdx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  const ledGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ledPos, 3)).setIndex(ledIdx);
  ledGeo.computeVertexNormals();
  group.add(new THREE.Mesh(ledGeo, mats.screen));

  // The roof: flat side ceilings either side of a translucent barrel vault down the middle (daylight, or
  // covered for the event, CFG.skylightCovered), its
  // arched ribs every 1.5 m, white steel beams along its edges and across the corridor every beamEvery metres
  const sky = CFG.skylightW * k, rise = CFG.skylightRise * k;
  const r = (sky * sky / 4 + rise * rise) / (2 * rise), al = Math.asin(sky / 2 / r), cy = H - r * Math.cos(al);
  box(-w - t, -sky / 2, H, H + t, -f, f, mats.ceiling); box(sky / 2, w + t, H, H + t, -f, f, mats.ceiling);
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2 * f, 40, 1, true, Math.PI - al, 2 * al)
    .rotateX(Math.PI / 2).translate(0, cy, 0), mats.skylight));
  const ribs = [];
  for (let z = -f + 0.75 * k; z < f; z += 1.5 * k) ribs.push(z);
  const rib = new THREE.InstancedMesh(new THREE.TorusGeometry(r, 0.025 * k, 5, 32, 2 * al).rotateZ(Math.PI / 2 - al), mats.steel, ribs.length);
  ribs.forEach((z, i) => rib.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, cy, z)));
  group.add(rib);
  for (const s of [-1, 1]) box(s * sky / 2 - 0.08 * k, s * sky / 2 + 0.08 * k, H - 0.3 * k, H, -f, f, mats.steel);
  for (let z = -f + CFG.beamEvery * k / 2; z < f; z += CFG.beamEvery * k)
    box(-w, w, H - 0.32 * k, H - 0.02 * k, z - 0.07 * k, z + 0.07 * k, mats.steel);
  // pipes along the top of the walls: sprinkler lines both sides, a yellow gas line on Wall 1's side (as on site)
  const pipe = (px, py, rad, mat) => group.add(new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 2 * f, 10).rotateX(Math.PI / 2)
    .translate(px, py, 0), mat));
  for (const s of [-1, 1]) pipe(s * (w - 0.35 * k), H - 0.18 * k, 0.04 * k, mats.steel);
  pipe(-(w - 0.55 * k), H - 0.12 * k, 0.03 * k, new THREE.MeshStandardMaterial({ color: 0xd8b21c, roughness: 0.5 }));
  box(-w - entL, -w, H, H + t, -e - t, e + t, mats.ceiling);                         // entrance ceiling
  // Tube lights: two rows along the side ceilings, every lightEvery metres; two more in the entrance
  // corridor. Off during the event (the corridor is dark, CFG.houseLights), on in an emergency. When on, the
  // tubes glow and the light itself comes from a pool of lights near the visitor (main.js).
  const fixtures = [], rowX = (sky / 2 + w) / 2;
  for (const s of [-1, 1]) for (let z = -f + CFG.lightEvery * k / 2; z < f; z += CFG.lightEvery * k) fixtures.push(new THREE.Vector3(s * rowX, H, z));
  for (const x of [-w - entL / 3, -w - entL * 2 / 3]) fixtures.push(new THREE.Vector3(x, H, 0));
  const fixtureMat = new THREE.MeshBasicMaterial();
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1 * k, 0.05 * k, 1.5 * k), fixtureMat, fixtures.length);
  fixtures.forEach((p, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y - 0.08 * k, p.z)));
  group.add(lamps);
  box(-w - entL, -w, -t, 0, -e, e, mats.floor);                                      // entrance floor
  box(-w, w, -t, 0, -f, f, mats.floor);                                               // the corridor floor
  // Saw-cut joints across the concrete, and a zebra crossing down the middle of the whole corridor, from
  // the portal to the interactive screen, narrower than the corridor
  for (let z = -f + CFG.jointEvery * k; z < f; z += CFG.jointEvery * k) box(-w, w, 0, 0.003 * k, z - 0.006 * k, z + 0.006 * k, mats.joint);
  const sw0 = CFG.zebraStripe * k, stripes = [];
  for (let z = ROOM.arch.z + ROOM.arch.D / 2 + sw0; z + sw0 <= zEnd - sw0; z += 2 * sw0) stripes.push(z + sw0 / 2);
  const zebra = new THREE.InstancedMesh(new THREE.BoxGeometry(CFG.zebraWidth * k, 0.004 * k, sw0).translate(0, 0.002 * k, 0), mats.paint, stripes.length);
  stripes.forEach((z, i) => zebra.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z)));
  group.add(zebra);
  let fixture = '#ffffff', lit = CFG.houseLights > 0;
  return { group, fixtures,
    setTheme(room) {
      fixture = room.fixture; fixtureMat.color.set(lit ? fixture : '#2e2e31');
      mats.wall.color.set(room.wall); mats.ceiling.color.set(room.ceiling); mats.floor.color.set(room.floor);
    },
    setLit(on) { lit = on; fixtureMat.color.set(on ? fixture : '#2e2e31'); } };
}

// Hairline outlines for the open views (plan, straight on): the walls around their openings, the screens
// and mirrors, the floor's open ends, the entrance corridor, the exit, the interactive screen, the portal
export function roomEdges() {
  const pts = [], rect = c => c.forEach((p, i) => pts.push(...p, ...c[(i + 1) % c.length]));
  const wallRect = (s, a0, a1, b0 = 0, b1 = ROOM.H) => rect([[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([a, b]) => surfacePoint(s, a, b).toArray()));
  for (const [s, open] of [[SURF.wall1, ROOM.entW], [SURF.wall2, ROOM.exitW]]) {
    const e0 = (ROOM.W - open) / 2;
    wallRect(s, 0, e0); wallRect(s, ROOM.W - e0, ROOM.W);
    for (const st of ROOM.stations) {
      wallRect(s, st.a0, st.a1, st.b0, st.b1);
      const mw = CFG.mirrorW * k, mg = CFG.mirrorGap * k;
      wallRect(s, st.a0 - mg - mw, st.a0 - mg, st.b0, st.b1); wallRect(s, st.a1 + mg, st.a1 + mg + mw, st.b0, st.b1);
    }
  }
  for (const z of [back, ROOM.front]) pts.push(-ROOM.halfW, 0, z, ROOM.halfW, 0, z);
  const x0 = -ROOM.halfW, x1 = x0 - ROOM.entL, ez = ROOM.entW / 2;
  for (const z of [-ez, ez]) rect([[x0, 0, z], [x1, 0, z], [x1, ROOM.H, z], [x0, ROOM.H, z]]);
  pts.push(x1, 0, -ez, x1, 0, ez);
  const xz = ROOM.exitW / 2, xe = ROOM.halfW + 2.8 * k;
  rect([[ROOM.halfW, 0, -xz], [xe, 0, -xz], [xe, 0, xz], [ROOM.halfW, 0, xz]]);
  const hw = ROOM.endW / 2;
  rect([[-hw, 0, ROOM.zEnd], [hw, 0, ROOM.zEnd], [hw, ROOM.endH, ROOM.zEnd], [-hw, ROOM.endH, ROOM.zEnd]]);
  const { D, z: az, L } = ROOM.arch, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const z of [az - D / 2, az + D / 2]) for (let i = 0; i < 48; i++)
    pts.push(...archPoint(L * i / 48, z, a).toArray(), ...archPoint(L * (i + 1) / 48, z, b).toArray());
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe8d5c4, transparent: true, opacity: 0.16 }));
}

// The zones that must stay free for the emergency routes, shown on the plan: both corridor ends, and the
// crossing in the middle between the entrance and the emergency exit
export function freeZones() {
  const group = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0x2bd172, transparent: true, opacity: 0.45, depthWrite: false });
  const zone = (x0, x1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), mat);
    m.position.set((x0 + x1) / 2, 0.05, (z0 + z1) / 2);
    group.add(m);
  };
  const { halfW: w, front: f, entL, exitW } = ROOM, mid = zIn;
  zone(-w, w, -f, -zOut); zone(-w, w, zOut, f);              // both corridor ends
  zone(-w, w, -mid, mid);                                    // the crossing between entrance and exit
  zone(-w - entL, -w, -ROOM.entW / 2, ROOM.entW / 2);        // the entrance corridor
  zone(w, w + 2.8 * k, -exitW / 2, exitW / 2);              // the emergency exit
  group.visible = false;
  return group;
}
