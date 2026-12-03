import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import '../main.js';   // the demo itself: its particle simulation runs underneath this page
import { CFG } from '../config.js';
import { ROOM } from '../scene/room.js';

// ─── LED-wall test (ledwall.html) ───────────────────────────────────────────
// Our own particle system on simulated LED walls, to judge a pitch from far and up close. Every frame the
// demo's material wall (wall.js) is taken off its two images, the portal's (both halves) and the interactive
// screen's, graded as on its screens (into render targets), and those go onto LED walls in a scene of their own:
// each LED shows the image at its centre, a round dot, black between. The playable demo is untouched; this page
// only borrows its renderer and its walls.
const k = CFG.unitsPerMetre, { renderer, touchWall, portalWall } = window.dataWeb;
// the demo's own camera, out of the way: its plan view (no solids, cheapest; both walls move every frame there)
for (let i = 0; i < 12 && document.getElementById('viewLabel').textContent !== 'Plan'; i++)
  dispatchEvent(new KeyboardEvent('keydown', { key: 'v' }));

// ─── The images: each wall's part as its screen shows it (graded), at the LED wall's own resolution ──
const flat = new THREE.Camera();
const shot = (wall, u0, du, w, h, ppm) => ({ rt: new THREE.WebGLRenderTarget(Math.round(w / k * ppm), Math.round(h / k * ppm)),
  scene: new THREE.Scene().add(wall.screen(u0, du, 2, 2)) });
const { R, h: ph, D } = ROOM.arch;
const shots = {
  wall: shot(touchWall, 0, 1, ROOM.endW, ROOM.endH, 300),
  portalL: shot(portalWall, 0, 0.5, D, ph, 340),
  portalR: shot(portalWall, 0.5, 0.5, D, ph, 340),
};
function filmAll() {
  for (const s of Object.values(shots)) { renderer.setRenderTarget(s.rt); renderer.render(s.scene, flat); }
  renderer.setRenderTarget(null);
}

// ─── The LED walls ──
const ledMaterial = map => new THREE.ShaderMaterial({
  uniforms: { map: { value: map }, res: { value: new THREE.Vector2(1, 1) }, led: { value: 1 }, split: { value: 0 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D map; uniform vec2 res; uniform float led, split;
    varying vec2 vUv;
    vec3 tex(vec2 uv){ return pow(texture2D(map, uv).rgb, vec3(2.2)); }   // the wall's raw (display) values, made linear
    void main(){
      vec3 soft = tex(vUv), col = soft;
      if (led > 0.5 && !(split > 0.5 && vUv.x < 0.5)) {
        vec2 g = vUv * res, f = fract(g) - 0.5;
        vec3 c = tex((floor(g) + 0.5) / res) * 2.2;   // sample once per LED cell centre, boosted to offset black gaps
        // fwidth(g) measures how many LEDs span one screen pixel: used to anti-alias each circular dot up close,
        // and to blend smoothly into the area-weighted average (π·r² fill factor) at distance to prevent moiré
        float px = max(fwidth(g.x), fwidth(g.y)), r = 0.32;
        float dotM = 1.0 - smoothstep(r - px * 0.75, r + px * 0.75, length(f));
        vec3 off = vec3(0.006), black = vec3(0.0015);                 // an unlit LED, the panel between them
        col = mix(black, off + c, dotM);
        col = mix(col, mix(black, off + soft * 2.2, 3.14159 * r * r), smoothstep(0.35, 1.1, px));
      }
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
});
const viz = new THREE.Scene();
viz.background = new THREE.Color('#0b0b0e');
viz.fog = new THREE.Fog('#0b0b0e', 16, 45);
const black = new THREE.MeshBasicMaterial({ color: '#141417' });
const box = (w, h, d, x, y, z, mat = black) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); viz.add(b); };
// the tunnel: 3 m deep, 2.5 m high, 3 m wide (metres here), its walls lined with LEDs on the inside
const TW = D / k, TH = ph / k, HALF = R / k;
const tunnel = [[-1, shots.portalL], [1, shots.portalR]].map(([s, shot]) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(TW, TH), ledMaterial(shot.rt.texture));
  m.rotation.y = -s * Math.PI / 2; m.position.set(s * HALF, TH / 2, 0); viz.add(m);   // (turned as a mesh: distTo reads its plane)
  box(0.12, TH + 0.12, TW + 0.12, s * (HALF + 0.07), (TH + 0.12) / 2, 0);
  return m;
});
box(2 * HALF + 0.26, 0.12, TW + 0.12, 0, TH + 0.06, 0, new THREE.MeshBasicMaterial({ color: '#1d1d22' }));
// the 7 × 3 m wall, off to the right, facing the visitor
const WW = ROOM.endW / k, WH = ROOM.endH / k, WALL = new THREE.Vector3(9, WH / 2, -2);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(WW, WH), ledMaterial(shots.wall.rt.texture));
wall.position.copy(WALL); viz.add(wall);
box(WW + 0.12, WH + 0.12, 0.12, WALL.x, WH / 2 + 0.06, WALL.z - 0.07);
viz.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#16161a' }))));
const grid = new THREE.GridHelper(80, 40, '#22222a', '#1b1b21'); grid.position.y = 0.001; viz.add(grid);
const person = (x, z) => {   // 1.75 m, for scale
  const skin = new THREE.MeshBasicMaterial({ color: '#3a3a44' });
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.05, 4, 12), skin); b.position.set(x, 0.725, z); viz.add(b);
  const hd = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skin); hd.position.set(x, 1.62, z); viz.add(hd);
};
person(-1.05, 2.2); person(7.2, -1.3);
const screens = [...tunnel, wall];

// ─── Camera and views ──
const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 120);
const controls = new OrbitControls(camera, document.getElementById('orbit'));
controls.enableDamping = true; controls.maxDistance = 35; controls.minDistance = 0.2; controls.maxPolarAngle = Math.PI * 0.53;
const VIEWS = {
  tFar: [[0.4, 1.7, 13.5], [0, 1.25, 0]], tMid: [[0.3, 1.65, 5.5], [0.6, 1.25, 0]], tNear: [[0.5, 1.65, 0.4], [1.5, 1.35, -0.3]],
  wFar: [[9, 1.65, 6], [9, 1.5, -2]], wMid: [[9.3, 1.65, 0], [9, 1.4, -2]], wTouch: [[9.3, 1.6, -1.6], [9.2, 1.5, -2]],
};
let anim = null;
function goTo(name, instant) {
  const [p, a] = VIEWS[name], to = { pos: new THREE.Vector3(...p), at: new THREE.Vector3(...a) };
  if (instant) { camera.position.copy(to.pos); controls.target.copy(to.at); controls.update(); return; }
  anim = { from: { pos: camera.position.clone(), at: controls.target.clone() }, to, k: 0 };
}

// ─── Controls ──
const $ = id => document.getElementById(id);
const fmt = (n, d = 0) => n.toLocaleString('nl-BE', { minimumFractionDigits: d, maximumFractionDigits: d });
const pitch = { t: 10, w: 3.9 };
const setPitch = (which, p) => {
  pitch[which] = p;
  const [w, h, meshes, out, fact] = which === 't' ? [TW, TH, tunnel, 'outT', 'factT'] : [WW, WH, [wall], 'outW', 'factW'];
  $(which === 't' ? 'pitchT' : 'pitchW').value = p;
  $(out).textContent = 'P' + fmt(p, p % 1 ? 1 : 0);
  const nx = Math.round(w * 1000 / p), ny = Math.round(h * 1000 / p);
  for (const m of meshes) m.material.uniforms.res.value.set(nx, ny);
  $(fact).textContent = `P${fmt(p, p % 1 ? 1 : 0)} · ${fmt(nx)} × ${fmt(ny)} LED's`;
};
for (const p of [2.6, 3.9, 6, 10, 16, 20]) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: 'P' + fmt(p, p % 1 ? 1 : 0) + ' beide' });
  b.onclick = () => { setPitch('t', p); setPitch('w', p); };
  $('presets').append(b);
}
$('pitchT').oninput = e => setPitch('t', +e.target.value);
$('pitchW').oninput = e => setPitch('w', +e.target.value);
$('toggle').onclick = e => {
  const ui = $('ui'), open = ui.hidden; ui.hidden = !open;
  e.target.textContent = open ? 'Verberg paneel' : 'Toon paneel'; e.target.setAttribute('aria-expanded', String(open));
};
let mode = 'led';
$('modes').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  mode = b.dataset.mode;
  for (const x of $('modes').children) x.setAttribute('aria-pressed', String(x === b));
  for (const m of screens) { m.material.uniforms.led.value = mode === 'source' ? 0 : 1; m.material.uniforms.split.value = mode === 'compare' ? 1 : 0; }
};
$('views').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  for (const x of $('views').children) x.setAttribute('aria-pressed', String(x === b));
  goTo(b.dataset.view);
};
controls.addEventListener('start', () => { anim = null; for (const x of $('views').children) x.setAttribute('aria-pressed', 'false'); });

// Exact 3D distance from the camera to the nearest point on an LED wall's rectangle (in its local space),
// so the viewing-distance verdict (standard ~1 m per mm of pixel pitch) stays accurate even off to the side.
const tmp = new THREE.Vector3();
const distTo = m => {
  const p = m.worldToLocal(tmp.copy(camera.position)), g = m.geometry.parameters;
  return Math.hypot(Math.max(0, Math.abs(p.x) - g.width / 2), Math.max(0, Math.abs(p.y) - g.height / 2), p.z);
};
let lastV = '';
function readout() {
  const dt = Math.min(...tunnel.map(distTo)), dw = distTo(wall), isT = dt < dw, d = isT ? dt : dw, p = isT ? pitch.t : pitch.w;
  $('dist').textContent = `${isT ? 'tunnel' : 'muur'} · ${fmt(d, 1)} m`;
  const seen = d < p;
  const v = mode === 'source' ? 'Origineel: de beelden zonder LED-raster.'
    : seen ? 'Van hier zie je de losse LED’s: het beeld oogt als een raster van puntjes.'
    : 'Van hier smelten de LED’s samen: het beeld oogt vloeiend.';
  if (v !== lastV) { lastV = v; $('verdict').textContent = v; $('vdot').style.background = mode === 'source' ? 'var(--muted)' : seen ? 'var(--warn)' : 'var(--ok)'; }
}

function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
setPitch('t', 10); setPitch('w', 3.9); goTo('tNear', true); resize();

// after the demo's own frame (its simulation step): film, then draw our scene over its picture
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (anim) {
    anim.k = Math.min(1, anim.k + dt / 1.2);
    const e = anim.k * anim.k * (3 - 2 * anim.k);
    camera.position.lerpVectors(anim.from.pos, anim.to.pos, e); controls.target.lerpVectors(anim.from.at, anim.to.at, e);
    if (anim.k >= 1) anim = null;
  }
  controls.update();
  filmAll();
  renderer.setClearColor(0x0b0b0e, 1); renderer.clear(); renderer.render(viz, camera); renderer.setClearColor(0x000000, 0);
  readout();
}
requestAnimationFrame(frame);
