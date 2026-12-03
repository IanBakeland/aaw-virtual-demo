import * as THREE from 'three';
import { CFG } from '../config.js';
import { player } from '../state.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plaster, panels, concrete, boxWorldUV } from './surfaces.js';

// ─── The room: a black corridor between a portal and an interactive screen ──
// The architect dresses the corridor all in black: nothing is projected on it. The material web lives on
// four 85" TVs on Wall 2 (the exit wall), a pair side by side in each half, each with a mirror opposite it on Wall 1, on the
// LED portal in the hall beyond one end and on the interactive screen in the hall beyond the other. In the
// middle the entrance (Wall 1) and the emergency exit opposite it (Wall 2, behind a strip curtain) stay
// free, and so do both corridor ends.
// Each flat surface: origin o, in-surface axes u (along) and v (up / across), normal n into the room,
// so a point on it is o + u·a + v·b + n·d. The portal has two walls: it has its own ray test (hitArch).
const k = CFG.unitsPerMetre;
export const ROOM = {
  W: CFG.wallL * k, H: CFG.wallH * k, G: CFG.gap * k,   // wall length, wall height, distance between the walls
  halfW: CFG.gap * k / 2, front: CFG.wallL * k / 2,      // x of the walls, z of the open end facing the viewer
  entW: CFG.entranceW * k, entL: CFG.entranceL * k,     // entrance: an opening in the middle of Wall 1 (at z = 0)
  exitW: CFG.exitW * k, doorH: CFG.doorH * k,           // emergency exit: an opening in the middle of Wall 2
  endGap: CFG.endGap * k, endW: CFG.endWallW * k, endH: CFG.endWallH * k,   // the interactive screen's size
  zEnd: (CFG.wallL / 2 + CFG.endGap) * k,               // z of the interactive screen (the portal: ROOM.arch.z)
  refDist: 1, farDepth: 1,                               // set by fitCamera
};
// The screens: a pair of TVs side by side in each half of Wall 2, centred halfway along what is left between
// the free zones (never in front of the emergency exit); mirrored about the middle, so the shaders need two |z| only
const zIn = (Math.max(CFG.entranceW, CFG.exitW) / 2 + CFG.freeMid) * k, zOut = ROOM.front - CFG.freeEnd * k;
ROOM.screen = { w: CFG.screenW * k, h: CFG.screenH * k, y: CFG.screenY * k };
const pair = (CFG.screenW + CFG.screenGap) / 2 * k, zPair = zIn + (zOut - zIn) * 0.5;
ROOM.stations = [[-1, 1], [-1, -1], [1, -1], [1, 1]].map(([s, o]) => {   // half, outer or inner TV of its pair
  const z = s * (zPair + o * pair);
  return { z, a0: z + ROOM.front - ROOM.screen.w / 2, a1: z + ROOM.front + ROOM.screen.w / 2,
    b0: ROOM.screen.y, b1: ROOM.screen.y + ROOM.screen.h };
});
// The portal (ROOM.arch, named after its first shape): a box tunnel in the hall beyond the corridor's far
// end, LED walls left and right. R = half the inside width, h = height, D = depth, z = its centre.
ROOM.arch = { z: -(CFG.wallL / 2 + CFG.portalGap) * k, R: CFG.portalW / 2 * k, h: CFG.portalH * k, D: CFG.portalDepth * k, frame: CFG.portalFrame * k };

// contains(p): whether a point on the surface's plane is actually on a screen (for picking)
const surface = (o, u, v, n, contains) => ({ o, u, v, n, contains, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, o) });
const back = -ROOM.front, along = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), across = new THREE.Vector3(1, 0, 0);
const onScreen = p => ROOM.stations.some(st => Math.abs(p.z - st.z) <= ROOM.screen.w / 2) && p.y >= ROOM.screen.y && p.y <= ROOM.screen.y + ROOM.screen.h;
export const SURF = {
  wall1: surface(new THREE.Vector3(-ROOM.halfW, 0, back), along, up, new THREE.Vector3(1, 0, 0), () => false),   // only mirrors: nothing to touch
  wall2: surface(new THREE.Vector3(ROOM.halfW, 0, back), along, up, new THREE.Vector3(-1, 0, 0), onScreen),
  // the portal's LED walls: no interaction, but a ray stops on them (they're solid)
  arch: { o: new THREE.Vector3(0, 0, ROOM.arch.z), n: new THREE.Vector3(0, 0, 1), intersect: hitArch },
  endNear: surface(new THREE.Vector3(-ROOM.endW / 2, 0, ROOM.zEnd), across, up, new THREE.Vector3(0, 0, -1),
    p => Math.abs(p.x) <= ROOM.endW / 2 && p.y <= ROOM.endH),
};

export function surfacePoint(s, a, b, d = 0, out = new THREE.Vector3()) {
  return out.copy(s.o).addScaledVector(s.u, a).addScaledVector(s.v, b).addScaledVector(s.n, d);
}

export const camera = new THREE.PerspectiveCamera(CFG.fov, 1, CFG.near * k, 1000);

// Screen point (NDC) → the nearest screen it meets (or the portal's LED walls), lifted off it; null when it
// lands anywhere else (the black walls, the floor, the openings).
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
const hitN = new THREE.Vector3(), arcN = new THREE.Vector3(), tp = new THREE.Vector3();
// The ray against the portal's LED walls (x = ±R, up to its ceiling, within its depth), seen from the
// passage side only. Returns the distance (Infinity: missed), the point and the normal into the passage.
function hitArch(r, out, n) {
  const { R, h, z, D } = ROOM.arch, o = r.origin, d = r.direction;
  let best = Infinity;
  const take = (t, nx, ny) => {
    if (t <= 0 || t >= best) return;
    tp.copy(o).addScaledVector(d, t);
    if (Math.abs(tp.z - z) > D / 2 || d.x * nx + d.y * ny >= 0) return;   // outside its depth, or its back
    best = t; out.copy(tp); n.set(nx, ny, 0);
  };
  for (const s of [-1, 1]) if (Math.abs(d.x) > 1e-6) {
    const t = (s * R - o.x) / d.x, y = o.y + d.y * t;
    if (y >= 0 && y <= h) take(t, -s, 0);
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
// Analytical ray-plane picking instead of Three.js mesh raycasting: fast, exact, and unaffected by
// merged geometry or wavy curtain folds. BLOCKERS stop rays from reaching through entrance walls or ceilings.
export function pick(x, y, lift, out) {
  ray.setFromCamera(ndc.set(x, y), camera);
  return pickRay(ray.ray, lift, out);
}
// Intersects any world-space ray (mouse camera ray or VR hand ray) against interactive screens, returning
// the nearest hit lifted off the surface by `lift`, or null if blocked or missed.
export function pickRay(r, lift, out) {
  let best = Infinity, bs = null;
  for (const s of Object.values(SURF)) {
    if (VIEWS[view.i].surf && s !== VIEWS[view.i].surf) continue;   // straight-on view: only that wall
    if (s.intersect) {                                              // the portal: two walls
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
// walk up to it, each half's two screens straight on, the interactive screen, the plan
const halfView = (name, [s0, s1 = s0]) => ({ name, surf: SURF.wall2, up,   // the screen(s) with half a metre around
  at: [s0.a0 - k / 2, ROOM.screen.y - k / 2], size: [s1.a1 - s0.a0 + k, ROOM.screen.h + k] });
export const VIEWS = [
  { name: '', surf: null, up, walk: true },
  { name: 'Overview', surf: null, up, overview: true },
  { name: 'Portal', surf: null, up, portal: true },
  halfView('Screen · half 1', ROOM.stations.slice(0, 2)),
  halfView('Screen · half 2', ROOM.stations.slice(2)),
  { name: 'Interactive screen', surf: SURF.endNear, up, at: [0, 0], size: [ROOM.endW, ROOM.endH] },
  { name: 'Plan', surf: null, up: new THREE.Vector3(1, 0, 0), plan: true },
].map(v => ({ ...v, pos: new THREE.Vector3(), target: new THREE.Vector3(), refDist: 1, farDepth: 1 }));
export const view = { i: 0 };
// Touchpad orbit on top of the current view: turn around what it looks at (yaw, pitch) and zoom
export const orbit = { yaw: 0, pitch: 0, zoom: 1 };

// Computes camera positions and reference distances for every view based on the current viewport aspect.
// tx and ty are the half-frame tangents (scaled by fitMargin), so d = max(w/2/tx, h/2/ty) frames any w×h screen cleanly.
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
  o.pos.set(0, ROOM.H * 0.6, ROOM.front + 1.5 * k);
  o.target.set(0, ROOM.H * 0.45, ROOM.front - ROOM.G * 3);
  o.refDist = ROOM.G;                                    // particles at the corridor's width away keep their size
  o.farDepth = o.pos.z - ROOM.arch.z;
  const a = VIEWS.find(v => v.portal), top = ROOM.arch.h;   // from the corridor's end, at eye height
  a.pos.set(0, CFG.eyeHeight * k, ROOM.arch.z + ROOM.arch.D / 2 + 8 * k);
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
// The camera stays between the walls and above the floor, so picking a wall keeps working.
// Walking: uses YXZ Euler order (yaw around world Y first, then local pitch) to avoid unwanted roll;
// glides to eye position when switching views, then locks onto player.pos while smoothing mouse look.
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
    let kq = k;   // mouse moves come in uneven bursts per frame: the eyes ease after them instead of jumping
    if (arrived) { k = 1; kq = 1 - Math.exp(-dt * CFG.lookSmooth); }
    else if (camera.position.distanceTo(want) < 0.05 && camera.quaternion.angleTo(wantQ) < 0.01) arrived = true;
    camera.position.lerp(want, k);
    camera.quaternion.slerp(wantQ, kq);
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
// keeps its real size. The mirrors mark where their reflections may be drawn: stencil 2 (on Wall 1; main.js
// and leds.js draw them there).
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
  // polygonOffset nudges coplanar layers (walls, frames, screens, floor paint) slightly in depth to prevent z-fighting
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
    mouth: new THREE.MeshStandardMaterial({ color: 0x101013, roughness: 0.8, metalness: 0.1 }),   // the portal's fronts: matte black
    light: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(CFG.ledGlow * CFG.ledCore), toneMapped: false }),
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

  // The screens: 4 TVs on Wall 2, each with a mirror the same size opposite it on Wall 1, so walking between
  // them you have the screen beside you and its reflection across. (The mirror is unlit: what it shows is its
  // reflection, drawn into it by main.js and leds.js, not a glare of the lights in the room.)
  const mirrorMat = new THREE.MeshBasicMaterial({ color: 0x08080a,
    ...behind(0.5, 1), stencilWrite: true, stencilRef: 2, stencilZPass: THREE.ReplaceStencilOp });
  const { w: sw, h: sh, y: sy } = ROOM.screen;
  for (const st of ROOM.stations) for (const side of [-1, 1]) {
    panel(side, st.z, sy - 0.05 * k, sw + 0.1 * k, sh + 0.1 * k, mats.frame);
    panel(side, st.z, sy, sw, sh, side > 0 ? mats.screen : mirrorMat);
  }

  // The portal: a box tunnel of Matrix frames (two walls and a roof), the walls lined with LED panels on
  // the inside (black when off), a reflective foil stretched under the roof. The particles live just inside
  // the LED walls (shaders.js); the foil shows them mirrored (stencil 3: main.js draws them there).
  const { R, h: ph, D, frame, z: az } = ROOM.arch, ri = R + 0.04, ro = ri + frame, z0 = az - D / 2, z1 = az + D / 2;
  for (const s of [-1, 1]) {
    box(s > 0 ? ri : -ro, s > 0 ? ro : -ri, 0, ph + frame, z0, z1, mats.portal);   // a wall
    panel(s, az, 0, D, ph, mats.screen).position.x = s * (R + 0.02);                // its LED panels
  }
  box(-ro, ro, ph, ph + frame, z0, z1, mats.portal);                                // the roof
  const foil = new THREE.Mesh(new THREE.PlaneGeometry(2 * ri, D).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({
    color: 0x0c0c0f, ...behind(0.5, 1), stencilWrite: true, stencilRef: 3, stencilZPass: THREE.ReplaceStencilOp }));
  foil.position.set(0, ph - 0.01, az);
  group.add(foil);
  // Its mouths, the way in and the way out: at both ends a matte black front around the opening, wider and
  // taller than the tunnel (it hides the frames), and a thin white light line framing the opening and
  // crossing the floor under it, white as the LED lines in the corridor's floor
  const [mw, mh, mt] = CFG.portalMouth.map(v => v * k), lw = CFG.portalLine * k, xo = ro + mw, yo = ph + frame + mh;
  for (const [za, zb, face] of [[z0 - mt, z0, z0 - mt], [z1, z1 + mt, z1 + mt]]) {
    const out = Math.sign(face - az), f0 = Math.min(face, face + out * 0.004 * k), f1 = Math.max(face, face + out * 0.004 * k);
    for (const s of [-1, 1]) {
      box(s > 0 ? ri : -xo, s > 0 ? xo : -ri, 0, yo, za, zb, mats.mouth);                   // beside the opening
      box(s > 0 ? ri : -ri - lw, s > 0 ? ri + lw : -ri, 0, ph + lw, f0, f1, mats.light);    // its side lines
    }
    box(-ri, ri, ph, yo, za, zb, mats.mouth);                                                 // above it
    box(-ri - lw, ri + lw, ph, ph + lw, f0, f1, mats.light);                                  // its top line
    box(-ri, ri, 0, 0.004 * k, Math.min(face, face - out * lw), Math.max(face, face - out * lw), mats.light);   // across the floor
  }

  // The roof: flat side ceilings either side of a translucent barrel vault down the middle (daylight, or
  // covered for the event, CFG.skylightCovered), its
  // arched ribs every 1.5 m, white steel beams along its edges and across the corridor every beamEvery metres
  // Barrel-vault geometry: given chord width `sky` and arch height `rise`, the intersecting-chords theorem
  // gives circle radius r = (w²/4 + rise²) / (2·rise) and half-angle al = asin(w / 2r).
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
  // one draw call per material instead of one per box: the plain solid pieces merged (a headset draws each
  // twice, once per eye); what draws specially (mirrors, foil, curtain, instances) stays as it is
  const byMat = new Map();
  for (const m of group.children)
    if (m.isMesh && !m.isInstancedMesh && !m.renderOrder && !m.material.transparent && !m.material.stencilWrite)
      byMat.set(m.material, [...(byMat.get(m.material) ?? []), m]);
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue;
    const merged = mergeGeometries(list.map(m => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); }));
    if (!merged) continue;   // pieces with different attributes stay apart
    for (const m of list) group.remove(m);
    group.add(new THREE.Mesh(merged, mat));
  }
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
    for (const st of ROOM.stations) wallRect(s, st.a0, st.a1, st.b0, st.b1);   // screens (Wall 2), mirrors (Wall 1)
  }
  for (const z of [back, ROOM.front]) pts.push(-ROOM.halfW, 0, z, ROOM.halfW, 0, z);
  const x0 = -ROOM.halfW, x1 = x0 - ROOM.entL, ez = ROOM.entW / 2;
  for (const z of [-ez, ez]) rect([[x0, 0, z], [x1, 0, z], [x1, ROOM.H, z], [x0, ROOM.H, z]]);
  pts.push(x1, 0, -ez, x1, 0, ez);
  const xz = ROOM.exitW / 2, xe = ROOM.halfW + 2.8 * k;
  rect([[ROOM.halfW, 0, -xz], [xe, 0, -xz], [xe, 0, xz], [ROOM.halfW, 0, xz]]);
  const hw = ROOM.endW / 2;
  rect([[-hw, 0, ROOM.zEnd], [hw, 0, ROOM.zEnd], [hw, ROOM.endH, ROOM.zEnd], [-hw, ROOM.endH, ROOM.zEnd]]);
  const { D, z: az, R, h } = ROOM.arch;
  for (const z of [az - D / 2, az + D / 2]) pts.push(-R, 0, z, -R, h, z, -R, h, z, R, h, z, R, h, z, R, 0, z);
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
