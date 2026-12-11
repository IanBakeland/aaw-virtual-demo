import * as THREE from 'three';
import { CFG } from '../config.js';
import { GROUP_CATEGORY } from '../materials.js';
import { setMsg } from '../utils.js';
import { fetchColours, fetchConcepts, fetchLibrary } from './tw/library.js';
import { createTextTexture, loadCutoutTexture, loadDepthTexture, loadPhotoTexture, THUMB } from './tw/photos.js';
import { createNetwork, MAX_TOUCHES } from './tw/network.js';
import { createTouch } from './tw/touch.js';
import {
  webSim, revealSim, pointsVertex, glowFragment, spriteFragment, quadVertex, foldsFragment, gradeFragment,
  wordsFragment, blurFragment, compositeFragment, densityFragment, screenVertex, screenFragment,
} from './shaders.js';

// ─── The particle wall: TouchWall's particle system ─────────────────────────
// A WebGL port of TouchWall (its engine.js: a port of the designer's TouchDesigner project
// Particle_Web_Final.toe): a web of particles showing the product photos as drifting clouds, innovation
// names gliding through it, and at every touch the material of that spot built from particles out of the
// web (Material Reveal), with flowing bridges between two people's materials. Like TouchDesigner it renders
// its own image (its own camera, wall metres), which the screens then show: the interactive screen, the
// portal's two LED walls and the corridor's four TVs (main.js, web.js). One step per frame:
//   folds      the fold light of the whole wall (glsl_folds)
//   web        target + physics of every particle, then drawn as soft points (geo_particles)
//   grade      the web's colour grade (glsl_grade): the words and materials take their colours from it
//   words      the innovation names (glsl_words), and their halo blur
//   reveal     the materials at the hands (geo_reveal), only while one is on the wall
//   composite  materials over the words over the web (glsl_reveal, glsl_halo), then its bloom
//   density    the blurred particle density, the repulsion of the next frame
// Which material each hand shows, the bridges and the words are TouchWall's own logic (tw/).
const TW = CFG.tw, TAU = Math.PI * 2;

// ─── The library: photos, cut-outs, volume maps, names (photos/, as in TouchWall) ──
// Loaded once, shared by every wall. Until it's in, the walls stay black.
const library = (async () => {
  const lib = await fetchLibrary('photos/');
  const [photos, cuts, depth, concepts, colours] = await Promise.all([
    loadPhotoTexture(lib.photos, { folder: 'photos/', size: CFG.photoRes, contrast: TW.field.photoContrast }),
    loadCutoutTexture(lib.photos, 'photos/', CFG.photoRes),
    loadDepthTexture(lib.photos, 'photos/', CFG.photoRes / 2),
    fetchConcepts('photos/'),
    fetchColours('photos/'),
  ]);
  return {
    ...lib, concepts, colours,
    photoTex: photos.texture, cutTex: cuts.texture, depthTex: depth,
    look: { photos: photos.thumbs, cuts: cuts.thumbs, size: THUMB },
    // name_lib: the short wall names (capitals), for the hidden name inside a material;
    // concept_lib: the same names in lower case, for the floating words
    nameTex: createTextTexture(lib.photos.map(p => (concepts[p.id]?.name ?? p.title).trim().toUpperCase())),
    conceptTex: createTextTexture(concepts.map(c => c.name.trim().toLowerCase())),
  };
})();
library.catch(e => setMsg('Particle wall: the photo library could not load (' + e.message + ')'));

// TouchWall's values with a wall's own on top (CFG.walls[name].tw)
const merged = (over = {}) => Object.fromEntries(Object.entries(TW).map(([k, v]) =>
  [k, typeof v === 'object' ? { ...v, ...over[k] } : v]));

// Exact 32-bit unsigned integer hash matching hashU/rnd in shaders.js (and TouchWall's materials.js)
const hashU = x => {
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return x >>> 0;
};
const rnd = (i, salt, seed) => hashU(Math.imul(i, 0x9E3779B9) ^ hashU(salt + Math.imul(seed, 0x85EBCA6B))) / 4294967295;
const mix = (a, b, t) => a + (b - a) * t, fract = x => x - Math.floor(x);

// Form k of n at time t (makeForm in particles.wgsl: the same for every particle, so done once here): spread
// along the wall so together they cover it and overlap, each drifting on its own slow path and cycling its
// photos. Packed as the shader reads it: (c, z, r), (cos, sin, stretch), (pid, pidB, blend, -), (tilt, -, -).
function makeForm(k, n, nPhotos, t, wall, f, seed, out) {
  const slot = (k + 0.5) / n - 0.5, jx = (rnd(k, 12, seed) - 0.5) * 0.5 / n;
  const fx = mix(0.07, 0.15, rnd(k, 20, seed)), fy = mix(0.07, 0.15, rnd(k, 21, seed));
  const px = rnd(k, 22, seed) * TAU, py = rnd(k, 23, seed) * TAU;
  const cx = (slot + jx) * wall.x + f.drift * Math.sin(t * fx + px);
  const cy = (rnd(k, 13, seed) - 0.5) * wall.y * 0.7 + f.drift * 0.6 * Math.sin(t * fy + py);
  const z = f.depth * (0.5 * (rnd(k, 26, seed) - 0.5) + 0.25 * Math.sin(t * 0.09 + py));
  const r = mix(f.blobSizeMin, f.blobSizeMax, rnd(k, 11, seed));
  const a = rnd(k, 14, seed) * TAU + t * (rnd(k, 24, seed) - 0.5) * 0.08;
  const breathe = 1 + 0.08 * Math.sin(t * 0.21 + px * 1.7);
  // photo cycle: distinct photos per form (step 7 per form); every form moves on 3 photos per cycle, each at
  // its own moment, crossfading in the last 45% of its cycle
  const offs = hashU(seed + 3) % nPhotos, cyc = t / Math.max(f.imageCycle, 1) + rnd(k, 25, seed);
  const step = Math.floor(cyc), base = k * 7 + offs;
  out[k * 4].set(cx, cy, z, r);
  out[k * 4 + 1].set(Math.cos(a), Math.sin(a), mix(1, 1.6, rnd(k, 15, seed)) * breathe, mix(0.65, 1, rnd(k, 16, seed)) * breathe);
  out[k * 4 + 2].set((base + step * 3) % nPhotos, (base + (step + 1) * 3) % nPhotos, THREE.MathUtils.smoothstep(fract(cyc), 0.55, 1), 0);
  out[k * 4 + 3].set(0.22 * Math.sin(t * 0.05 + rnd(k, 27, seed) * TAU), 0.22 * Math.sin(t * 0.04 + rnd(k, 28, seed) * TAU), 0, 0);
}

// A point cloud's state: ping-pong MRT, three float textures (position + size, velocity + blobW, colour) updated
// in one fragment pass; NearestFilter for exact per-particle texelFetch reads
function cloud(N, simShader, uniforms, sprite, pointPx) {
  const state = [0, 1].map(() => new THREE.WebGLMultipleRenderTargets(N, N, 3,
    { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
  const sim = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tP: { value: null }, tV: { value: null },
    tC: { value: null }, uN: { value: N }, ...uniforms }, vertexShader: quadVertex, fragmentShader: simShader });
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * N * 3), 3));
  const pu = { tP: { value: null }, tC: { value: null }, uN: { value: N }, uPx: { value: pointPx } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: pu, vertexShader: pointsVertex,
    fragmentShader: sprite, transparent: true, depthTest: false, depthWrite: false }));
  points.frustumCulled = false;   // the positions live in a texture
  let cur = 0;
  return {
    sim, scene: new THREE.Scene().add(points),
    // one step: read last frame's state, write this frame's (run(material, target) draws a full-screen pass)
    step(run) {
      [sim.uniforms.tP.value, sim.uniforms.tV.value, sim.uniforms.tC.value] = state[cur].texture;
      cur ^= 1;
      run(sim, state[cur]);
      pu.tP.value = state[cur].texture[0];
      pu.tC.value = state[cur].texture[2];
    },
  };
}

// name: which wall (CFG.walls) · w, h: the wall in metres · onTouch(category, wall point): a new material began
// forming at a touch (for its chime)
export function createWall(renderer, { name, w, h, onTouch }) {
  const spec = CFG.walls[name], cfg = merged(spec.tw), f = cfg.field;
  const wall = { x: w, y: h }, seed = Math.round(f.seed * 7919) >>> 0;
  const N = Math.max(8, Math.round(CFG.wallSize * spec.web)), NR = Math.round(CFG.wallSize * spec.reveal);
  const W = spec.res, H = Math.round(W * h / w);
  // Fewer particles than TouchWall: each a little larger, so the wall reads as full (same cover per m²)
  const gain = (ref, n, area) => THREE.MathUtils.clamp(Math.sqrt(ref * area / n), 1, 2.5);
  const S = Math.min(cfg.reveal.size, Math.min(w, h) * 0.95);
  const px = W / 1280;   // point sizes are pixels of a 1280 px wide render

  // ── render targets: the image chain (compositor.js) ──
  const rt = (rw, rh, linear = true) => new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, depthBuffer: false,
    minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter, magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter });
  const wallRT = rt(W, H), gradeRT = rt(W, H), revealRT = rt(W, H), wordsRT = rt(W, H), composedRT = rt(W, H);
  const W2 = Math.round(W / 2), H2 = Math.round(H / 2);
  const bloomA = rt(W2, H2), bloomB = rt(W2, H2), haloA = rt(W2, H2), haloB = rt(W2, H2);
  const densityRT = rt(192, 80), foldsRT = rt(768, 320);

  // ── shared uniforms ──
  const touches = Array.from({ length: MAX_TOUCHES }, () => new THREE.Vector4());
  const handsU = { value: null }, view = { value: new THREE.Vector4(0, 0, w, h) };
  const v4 = () => ({ value: new THREE.Vector4() });
  const common = { tHands: handsU, tDensity: { value: densityRT.texture }, uView: view, uTouch: { value: touches } };
  const photosU = { value: null }, cutU = { value: null };
  const forms = Array.from({ length: 32 }, () => new THREE.Vector4());

  // ── the web (particles.js) and the materials (reveal.js) ──
  const wu = { ...common, tPhotos: photosU, tCut: cutU, tFolds: { value: foldsRT.texture }, uForm: { value: forms },
    uWall: v4(), uBlob: v4(), uShape: v4(), uFlow: v4(), uTurb: v4(), uVol: v4(), uSim: v4(), uPhys: v4(), uMisc: v4() };
  const web = cloud(N, webSim, wu, glowFragment, px * gain(400000 / (6 * 2.5), N * N, w * h));
  const ru = { ...common, tCut: cutU, tNames: { value: null }, tDepth: { value: null }, tWall: { value: gradeRT.texture },
    uRev: v4(), uLook: v4(), uFormT: v4(), uOrg: v4(), uVolR: v4(), uSim: v4(), uPhys: v4(),
    uRelTime: { value: 0 }, uNameSize: { value: new THREE.Vector2(1024, 64) } };
  const reveal = NR && cloud(NR, revealSim, ru, spriteFragment, px * gain(480000 / 4 / (1.7 * 1.7), NR * NR / cfg.reveal.hands, S * S));

  // ── full-screen passes ──
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene().add(quad), flat = new THREE.Camera();
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: quadVertex, fragmentShader,
    depthTest: false, depthWrite: false });
  const run = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(quadScene, flat); };
  const folds = pass(foldsFragment, { uFold: v4() });
  const grade = pass(gradeFragment, { tScene: { value: wallRT.texture }, uGrade: v4() });
  const words = pass(wordsFragment, { tConcepts: { value: null }, tGrade: { value: gradeRT.texture }, tHands: handsU, uView: view,
    uWords: v4(), uConceptSize: { value: new THREE.Vector2(1024, 64) } });
  const blur = pass(blurFragment, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() }, uSigma: { value: 1 } });
  const blurInto = (src, a, b, sigma) => {   // TouchDesigner blur size (px at 1280 wide) → this half-res target
    blur.uniforms.uSigma.value = Math.max(1, Math.round((sigma - 3) / 2)) * W2 / 1280;
    blur.uniforms.tSrc.value = src.texture; blur.uniforms.uDir.value.set(1 / W2, 0); run(blur, a);
    blur.uniforms.tSrc.value = a.texture; blur.uniforms.uDir.value.set(0, 1 / H2); run(blur, b);
  };
  const composite = pass(compositeFragment, { tGrade: { value: gradeRT.texture }, tReveal: { value: revealRT.texture },
    tWords: { value: wordsRT.texture }, tWordsBlur: { value: haloB.texture }, tCut: cutU, tHands: handsU, uView: view,
    uRevC: v4(), uTiming: v4(), uLookC: v4(), uSize: { value: new THREE.Vector2(W, H) } });
  const density = pass(densityFragment, { tWall: { value: wallRT.texture }, tReveal: { value: revealRT.texture },
    tWords: { value: wordsRT.texture } });
  const clear = target => { renderer.setRenderTarget(target); renderer.clear(); };

  // ── the wall camera (camera.js, cam_wall): horizontal fov 40°, placed so the wall width fills the view ──
  const halfFov = THREE.MathUtils.degToRad(TW.fov / 2), dist = w / 2 / Math.tan(halfFov);
  const cam = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) * h / w)), w / h, 0.05, 100);
  const euler = new THREE.Euler(0, 0, 0, 'ZYX');

  // ── input and the network (touch.js, network.js), once the library is in ──
  const touch = createTouch(cfg.touch);
  let net = null, lib = null, restart = true, time = 0, now = 0, revealIdle = Infinity, wordsWere = true;
  library.then(L => {
    lib = L;
    photosU.value = L.photoTex; cutU.value = L.cutTex;
    ru.tNames.value = L.nameTex; ru.tDepth.value = L.depthTex; words.uniforms.tConcepts.value = L.conceptTex;
    net = createNetwork({ library: L, colours: L.colours, look: L.look, hands: cfg.reveal.hands });
    handsU.value = net.texture;
    // a new material: the chime of its group's category (materials.js GROUP_CATEGORY)
    net.onNew = (pid, x, y) => onTouch?.(GROUP_CATEGORY[L.photos[pid]?.group] ?? 0, { x, y });
  }).catch(() => {});   // (reported above)

  return {
    // a screen showing part of the image (u0, du: its share across), w × h world units; dim < 1: seen in a mirror
    screen(u0, du, sw, sh, dim = 1) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.ShaderMaterial({
        uniforms: { tImage: { value: composedRT.texture }, tBloom: { value: bloomB.texture }, uBloom: { value: f.bloom },
          uRect: { value: new THREE.Vector4(u0, 0, du, 1) }, uDim: { value: dim } },
        vertexShader: screenVertex, fragmentShader: screenFragment }));
      m.userData.dim = dim;   // its own brightness (emergency mode dims from there, main.js)
      return m;
    },
    // raw: the hands touching it now, in wall metres ({x, y}, centre 0, y up) · wake: someone walking past
    // ({x, y, s}, s < 1, or null): it only moves the particles (web.js)
    update(dt, raw = [], wake = null) {
      if (!net) return;
      dt = Math.min(dt, 0.1);
      now += dt;
      time = (time + dt * f.flowSpeed) % 10000;
      const n = Math.min(f.blobs, 8);
      for (let k = 0; k < n; k++) makeForm(k, n, lib.photos.length, time, wall, f, seed, forms);
      touch.setTouches(raw);
      touch.setWake(wake);
      const slots = touch.update(dt);
      net.update({ dt, now, time, slots, wall, cfg });
      slots.forEach((t, k) => touches[k].set(t.x, t.y, t.s, t.r));

      const prev = renderer.getRenderTarget(), clearColor = renderer.getClearColor(new THREE.Color()), clearAlpha = renderer.getClearAlpha();
      renderer.setClearColor(0x000000, 0);
      // the camera's slow parallax sway around the wall's centre (cam_wall rx / ry; 0 in TouchWall)
      euler.set(THREE.MathUtils.degToRad(f.cameraSway * 0.5 * Math.sin(time * 0.037 + 1.3)), THREE.MathUtils.degToRad(f.cameraSway * Math.sin(time * 0.05)), 0);
      cam.quaternion.setFromEuler(euler);
      cam.position.set(0, 0, dist).applyEuler(euler);

      // the web, then its grade: the other layers take their colours from it
      folds.uniforms.uFold.value.set(w, h, time, 0);
      run(folds, foldsRT);
      wu.uWall.value.set(w, h, restart ? 1 : 0, 0);
      wu.uBlob.value.set(n, f.blobFraction, f.blobSizeMin, f.blobSizeMax);
      wu.uShape.value.set(f.seed, f.warp, f.edgeDust, f.webAlpha);
      wu.uFlow.value.set(time, f.drift, f.shimmer, f.imageCycle);
      wu.uTurb.value.set(f.turbulence, f.depth, f.freeFraction, 0);
      wu.uVol.value.set(0, f.depthFog, dist, f.shading);
      wu.uSim.value.set(dt, f.response, f.damping, f.orbit);
      wu.uPhys.value.set(cfg.physics.flow, cfg.physics.repulsion, cfg.physics.wake, time);
      wu.uMisc.value.set(f.pointSize, f.edgeFray, cfg.reveal.on ? 1 : 0, f.photoBackground);
      web.step(run);
      clear(wallRT);
      renderer.render(web.scene, cam);
      grade.uniforms.uGrade.value.set(f.vibrance, f.contrast, f.warmth, f.exposure);
      run(grade, gradeRT);

      // the innovation words and their halo (skipped while none shows)
      if (net.wordsOn) {
        const c = cfg.concepts;
        words.uniforms.uWords.value.set(c.textHeight, c.opacity, c.ownOpacity, c.tint);
        run(words, wordsRT);
        blurInto(wordsRT, haloA, haloB, 1280 * 0.012);   // blur_halo: max(4, width * 0.012)
      } else if (wordsWere) { clear(wordsRT); clear(haloB); }
      wordsWere = net.wordsOn;

      // the materials, while one is on the wall (and a little after, until its particles have faded)
      revealIdle = net.active ? 0 : revealIdle + dt;
      if (reveal && revealIdle < 2) {
        const r = cfg.reveal;
        ru.uRev.value.set(r.size, r.lift, r.hands, time);
        ru.uLook.value.set(r.pointSize, r.relief, r.tremble, dist);
        ru.uFormT.value.set(r.formTime, r.travel, r.reach, r.tilt * Math.PI / 180);
        ru.uOrg.value.set(r.organic, r.density, r.hidden, r.hiddenRhythm);
        ru.uRelTime.value = r.release;
        ru.uVolR.value.set(r.volume, r.volumeDepth, 0, 0);
        ru.uSim.value.set(dt, f.response, f.damping, f.orbit);
        ru.uPhys.value.set(cfg.physics.flow * 0.2, 0, cfg.physics.wake * 0.6, time);   // calmer flow, no repulsion, 60% wake
        reveal.step(run);
        clear(revealRT);
        renderer.render(reveal.scene, cam);
      } else if (revealIdle - dt < 2) clear(revealRT);

      // materials over words over the web, the bloom, and this frame's density for the next
      composite.uniforms.uRevC.value.set(cfg.reveal.size, cfg.reveal.lift, 0, time);
      composite.uniforms.uTiming.value.set(cfg.reveal.formTime, cfg.reveal.travel, cfg.reveal.release, 0);
      composite.uniforms.uLookC.value.set(cfg.reveal.backing, cfg.reveal.on ? 1 : 0, cfg.concepts.halo, 0);
      run(composite, composedRT);
      blurInto(composedRT, bloomA, bloomB, 22);   // bloom_blur
      run(density, densityRT);

      renderer.setRenderTarget(prev);
      renderer.setClearColor(clearColor, clearAlpha);
      restart = false;
    },
    get touched() { return Math.max(0, ...touch.slots.filter(s => !s.invite).map(s => s.s)); },   // how strongly a hand is on it (0..1)
    get count() { return N * N + (NR ? NR * NR : 0); },
    uniforms: wu,      // the web's simulation uniforms (live tuning: dataWeb)
    cfg,               // its TouchWall values (live tuning)
    loaded: library,   // resolves when the library is in (used to measure load time)
  };
}
