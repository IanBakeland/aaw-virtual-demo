import * as THREE from 'three';
import { CFG } from '../config.js';
import { PHOTOS } from '../materials.js';
import { wallSim, wallPointsVertex, wallPointsFragment, wallScreenVertex, wallScreenFragment, WALL_TOUCHES } from './shaders.js';
import { setMsg } from '../utils.js';

// ─── The material wall: the TouchDesigner particle system ───────────────────
// A port of AW_materiaalmuur.toe (via its WebGPU version, ThreeToTouchDesigner): a few large clouds of
// particles drift over a black wall, each showing a product photo and slowly cycling through them; a touch
// gathers the material under the hand into a dense product formation. Like TouchDesigner it renders its own
// image (its own camera, wall metres), which the screens then show: the interactive screen and the portal's
// two LED walls (main.js). One step per frame:
//   sim   glsl_field + glsl_sim: target and damped spring, one pass into three float textures (pos, vel, colour)
//   draw  every particle a lit sphere of a fixed pixel size, into a half-float image (render_wall)
//   show  the screens sample that image through the colour grade (glsl_grade)
const td = CFG.td, TAU = Math.PI * 2;

// Pack all 20 photos into a single 2D texture array (one layer per photo) so the particle shader can sample
// any photo in a single draw call. colorSpaceConversion: 'none' keeps raw display bytes as TouchDesigner does
// (colour grading happens later in wallScreenFragment). Start with a 1×1 blank texture until fetch finishes.
const blank = Object.assign(new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), { needsUpdate: true });
const photos = { tex: blank, count: 1 };
const loaded = (async () => {
  const S = 512, data = new Uint8Array(S * S * 4 * PHOTOS.length);
  const g = new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true });
  // all fetched and decoded at once (off the main thread), then copied in one by one
  const bitmaps = await Promise.all(PHOTOS.map(async p => {
    const res = await fetch(p.file);
    if (!res.ok) throw new Error(`${p.file}: ${res.status}`);
    return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
  }));
  for (const [i, bmp] of bitmaps.entries()) {
    g.drawImage(bmp, 0, 0, S, S);   // stretched square, as TouchDesigner does
    data.set(g.getImageData(0, 0, S, S).data, i * S * S * 4);
    bmp.close();
  }
  const tex = new THREE.DataArrayTexture(data, S, S, PHOTOS.length);
  Object.assign(tex, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, needsUpdate: true });
  Object.assign(photos, { tex, count: PHOTOS.length });
})().catch(e => setMsg('Material wall: photos could not load (' + e.message + ')'));

// Exact 32-bit unsigned integer hash matching hashU/rnd in shaders.js (Math.imul + >>> 0 emulate GLSL uint).
// Forms are computed once per frame on the CPU instead of 160k times on the GPU, so the JS hash must match bit-for-bit.
const hashU = x => {
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return x >>> 0;
};
const rnd = (i, salt, seed) => hashU(Math.imul(i, 0x9E3779B9) ^ hashU(salt + Math.imul(seed, 0x85EBCA6B))) / 4294967295;
const smooth = THREE.MathUtils.smoothstep, mix = (a, b, t) => a + (b - a) * t, fract = x => x - Math.floor(x);

// Form k of n at time t (makeForm in the shaders: the same for every particle, so done once here): spread along
// the wall so together they cover it and overlap, each drifting on its own slow path and cycling its photos.
// Packed as the shader reads it: 4 vec4 per form.
function makeForm(k, n, t, wall, seed, out) {
  const slot = (k + 0.5) / n - 0.5, jx = (rnd(k, 12, seed) - 0.5) * 0.5 / n;
  const fx = mix(0.07, 0.15, rnd(k, 20, seed)), fy = mix(0.07, 0.15, rnd(k, 21, seed));
  const px = rnd(k, 22, seed) * TAU, py = rnd(k, 23, seed) * TAU;
  const cx = (slot + jx) * wall.x + td.drift * Math.sin(t * fx + px);
  const cy = (rnd(k, 13, seed) - 0.5) * wall.y * 0.45 + td.drift * 0.6 * Math.sin(t * fy + py);
  const z = td.depth * (0.5 * (rnd(k, 26, seed) - 0.5) + 0.25 * Math.sin(t * 0.09 + py));
  const r = mix(td.blobSizeMin, td.blobSizeMax, rnd(k, 11, seed));
  const a = rnd(k, 14, seed) * TAU + t * (rnd(k, 24, seed) - 0.5) * 0.08;
  const breathe = 1 + 0.08 * Math.sin(t * 0.21 + px * 1.7);
  // photo cycle: every form moves on 3 photos per cycle, each at its own moment, crossfading in its last 45%
  const np = photos.count, offs = hashU(seed + 3) % np, cyc = t / Math.max(td.imageCycle, 1) + rnd(k, 25, seed);
  const step = Math.floor(cyc), base = k * 7 + offs;
  out[k * 4].set(cx, cy, z, r);
  out[k * 4 + 1].set(Math.cos(a), Math.sin(a), mix(1, 1.6, rnd(k, 15, seed)) * breathe, mix(0.65, 1, rnd(k, 16, seed)) * breathe);
  out[k * 4 + 2].set((base + step * 3) % np, (base + (step + 1) * 3) % np, smooth(fract(cyc), 0.55, 1), 0);
  out[k * 4 + 3].set(0.22 * Math.sin(t * 0.05 + rnd(k, 27, seed) * TAU), 0.22 * Math.sin(t * 0.04 + rnd(k, 28, seed) * TAU), 0, 0);
}

// w, h: the wall in metres · seed · onTouch(photo, wall point): a new touch began on the material showing photo
export function createWall(renderer, { w, h, seed, onTouch }) {
  const N = CFG.wallSize, wall = { x: w, y: h }, iseed = Math.round(seed * 7919) >>> 0;
  // ── state: ping-pong MRT (3 float textures updated in one fragment pass: position+size, velocity, colour) ──
  // cur ^= 1 flips read/write buffers each frame; NearestFilter ensures exact per-particle texelFetch reads.
  const state = [0, 1].map(() => new THREE.WebGLMultipleRenderTargets(N, N, 3,
    { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
  const forms = Array.from({ length: 32 }, () => new THREE.Vector4());
  const touches = Array.from({ length: WALL_TOUCHES }, () => new THREE.Vector4(0, 0, 0, td.radius));
  const v4 = () => ({ value: new THREE.Vector4() });
  const su = {
    tP: { value: null }, tV: { value: null }, tC: { value: null }, tPhotos: { value: photos.tex },
    uWall: v4(), uBlob: v4(), uShape: v4(), uFlow: v4(), uTurb: v4(), uVol: v4(), uSim: v4(), uMisc: v4(),
    uTouch: { value: touches }, uForm: { value: forms },
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: su, fragmentShader: wallSim,
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }' }));
  quad.frustumCulled = false;
  const simScene = new THREE.Scene().add(quad), simCam = new THREE.Camera();

  // ── its image: the particles seen by the wall camera (cam_wall: horizontal fov 40°, fitting the width) ──
  const W = CFG.wallRes, H = Math.round(W * h / w);
  const image = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * N * 3), 3));
  const pu = { tP: { value: null }, tC: { value: null }, uN: { value: N }, uPx: { value: W / 1280 * CFG.wallPointGain } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: pu, vertexShader: wallPointsVertex,
    fragmentShader: wallPointsFragment, transparent: true, depthTest: false, depthWrite: false }));
  points.frustumCulled = false;
  const imgScene = new THREE.Scene().add(points);
  // TouchDesigner's cam_wall specifies horizontal FOV (40°), whereas Three.js PerspectiveCamera takes vertical FOV.
  // Convert horizontal → vertical FOV and place the camera at `dist` so the wall width fills the frame edge-to-edge.
  const halfFov = THREE.MathUtils.degToRad(td.fov / 2), dist = w / 2 / Math.tan(halfFov);
  const cam = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) * h / w)), w / h, 0.05, 100);
  const euler = new THREE.Euler(0, 0, 0, 'ZYX');

  // ── touch (touch_input): map live hands onto fixed shader slots with smooth lag and attack/release ──
  // Reuses the nearest active slot within matchDist so moving hands keep the same formation; otherwise steals
  // the weakest fading slot. Slot layout: vec4(x, y, strength 0..1, radius).
  function updateTouch(raw, dt) {
    const held = touches.map(() => false);
    for (const p of raw) {   // nearest live slot, else the weakest
      let best = -1, bd = td.matchDist;
      touches.forEach((s, i) => { const d = Math.hypot(s.x - p.x, s.y - p.y); if (!held[i] && s.z > 0 && d < bd) { best = i; bd = d; } });
      if (best < 0) {
        best = touches.reduce((b, s, i) => held[i] ? b : b < 0 || s.z < touches[b].z ? i : b, -1);
        if (best < 0) continue;
        if (touches[best].z <= 0) {
          touches[best].set(p.x, p.y, 0, td.radius);
          onTouch?.(photoAt(p), p);
        }
      }
      const kf = 1 - Math.exp(-dt / td.followLag);
      touches[best].x += (p.x - touches[best].x) * kf;
      touches[best].y += (p.y - touches[best].y) * kf;
      held[best] = true;
    }
    touches.forEach((s, i) => { s.z = held[i] ? Math.min(1, s.z + dt / td.attack) : Math.max(0, s.z - dt / td.release); });
  }
  // Find which form's photo dominates at touch point p (same inverse-ellipse distance as toLocal in wallSim)
  // so the chime plays the category sound matching the visual material the visitor touched.
  function photoAt(p) {
    let best = 0, bd = Infinity;
    for (let k = 0; k < td.blobs; k++) {
      const [c, o] = [forms[k * 4], forms[k * 4 + 1]], dx = p.x - c.x, dy = p.y - c.y;
      const lx = (o.x * dx + o.y * dy) / (o.z * c.w), ly = (-o.y * dx + o.x * dy) / (o.w * c.w);
      if (lx * lx + ly * ly < bd) { bd = lx * lx + ly * ly; best = forms[k * 4 + 2].x; }
    }
    return PHOTOS[best] ?? PHOTOS[0];
  }

  let cur = 0, time = 0, restart = true;
  return {
    // a screen showing part of the image (u0, du: its share across), w × h world units; dim < 1: seen in a mirror
    screen(u0, du, sw, sh, dim = 1) {
      return new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.ShaderMaterial({
        uniforms: { tWall: { value: image.texture }, uRect: { value: new THREE.Vector4(u0, 0, du, 1) },
          uGrade: { value: new THREE.Vector4(td.vibrance, td.contrast, td.warmth, td.exposure) }, uDim: { value: dim } },
        vertexShader: wallScreenVertex, fragmentShader: wallScreenFragment }));
    },
    // raw: the hands touching it now, in wall metres ({x, y}, centre 0, y up)
    update(dt, raw = []) {
      time = (time + dt * td.flowSpeed) % 10000;
      const n = Math.min(td.blobs, 8);
      for (let k = 0; k < n; k++) makeForm(k, n, time, wall, iseed, forms);
      updateTouch(raw, dt);
      su.uWall.value.set(w, h, restart ? 1 : 0, 0);
      su.uBlob.value.set(n, td.blobFraction, td.blobSizeMin, td.blobSizeMax);
      su.uShape.value.set(seed, td.warp, td.edgeDust, td.webAlpha);
      su.uFlow.value.set(time, td.drift, td.shimmer, td.imageCycle);
      su.uTurb.value.set(td.turbulence, td.depth, td.freeFraction, 0);
      su.uVol.value.set(0, td.depthFog, dist, td.shading);
      su.uSim.value.set(dt, td.response, td.damping, td.orbit);
      su.uMisc.value.set(td.pointSize, photos.count, N, 0);
      su.tPhotos.value = photos.tex;
      [su.tP.value, su.tV.value, su.tC.value] = state[cur].texture;
      const prev = renderer.getRenderTarget();
      cur ^= 1;
      renderer.setRenderTarget(state[cur]);
      renderer.render(simScene, simCam);
      restart = false;
      // the camera's slow parallax sway around the wall's centre (cam_wall rx / ry)
      euler.set(THREE.MathUtils.degToRad(td.cameraSway * 0.5 * Math.sin(time * 0.037 + 1.3)),
        THREE.MathUtils.degToRad(td.cameraSway * Math.sin(time * 0.05)), 0);
      cam.quaternion.setFromEuler(euler);
      cam.position.set(0, 0, dist).applyEuler(euler);
      pu.tP.value = state[cur].texture[0];
      pu.tC.value = state[cur].texture[2];
      renderer.setRenderTarget(image);
      renderer.clear();
      renderer.render(imgScene, cam);
      renderer.setRenderTarget(prev);
    },
    get touched() { return Math.max(...touches.map(s => s.z)); },   // how strongly a hand is on it (0..1)
    loaded,   // resolves when the photos are in (used to measure load time)
  };
}
