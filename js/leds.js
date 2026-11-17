import * as THREE from 'three';
import { CFG } from './config.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOM } from './room.js';
import { CATEGORIES } from './materials.js';

// ─── LED dashes in the floor along the zebra crossing ───────────────────────
// Short addressable LED strips, flush in the floor in a dashed line along both sides of the zebra crossing,
// from the portal to the interactive screen (each dash casts a soft pool of light on the concrete).
// Idle they carry the colours of the materials, the same palette as the particles: every dash keeps changing
// colour smoothly, its neighbours a little behind, so the colours run down the corridor, the left line half a colour ahead of the right, so colours cross over
// from one side to the other. Where a material is chosen (a corridor screen, the portal, the interactive
// screen) only the dashes around it take its colour, smoothly, for as long as it shows. They show in the
// wall mirrors and cast real light (point lights in the colour of the dashes there).
const MAX_ZONES = 10;   // 8 reveals + the portal + the interactive screen
const N = CATEGORIES.length;

const vertexShader = /* glsl */`
varying vec3 vPos;
varying vec2 vUv;
void main(){
  vPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragmentShader = /* glsl */`
uniform float uTime, uCalm, uGain, uHalo, uGlow, uHue, uCycle, uSide, uZoneR;
uniform vec3 uPalette[${N}];
uniform vec4 uZone[${MAX_ZONES}];     // x = centre (z), y = strength 0..1
uniform vec3 uZoneCol[${MAX_ZONES}];
uniform float uMirror;                // drawn in a wall mirror: x is mirrored, so the side flips back
varying vec3 vPos;
varying vec2 vUv;
// where in the palette a dash is now: each dash keeps cycling through the colours (uCycle per second), its
// neighbours a little behind or ahead (uHue), with a slow swell so the colours run, linger and run again
float phase(float z, float side){
  float x = z / uHue;
  return x - uTime * uCycle + 0.6 * sin(uTime * 0.35 + x * 1.3) + side * uSide;
}
// the materials' colours as one smooth loop: t in colours, blended between neighbours
vec3 palette(float t){
  t = mod(t, ${N}.0);
  float i = floor(t), f = smoothstep(0.0, 1.0, t - i);
  vec3 a = uPalette[0], b = uPalette[0];
  for (int k = 0; k < ${N}; k++) {
    if (float(k) == i) a = uPalette[k];
    if (float(k) == mod(i + 1.0, ${N}.0)) b = uPalette[k];
  }
  return mix(a, b, f);
}
void main(){
  float side = sign(vPos.x) * uMirror;
  vec3 col = palette(phase(vPos.z, side)) * uGlow;
  for (int i = 0; i < ${MAX_ZONES}; i++) {   // chosen materials: only the dashes around them, faded at the edges
    if (uZone[i].y <= 0.0) continue;
    float k = uZone[i].y * (1.0 - smoothstep(uZoneR * 0.45, uZoneR, abs(vPos.z - uZone[i].x)));
    col = mix(col, uZoneCol[i] * uGlow * 1.5, k);
  }
  col = mix(col, vec3(1.0), uCalm);   // emergency: steady white light
  float a = 1.0;
  if (uHalo > 0.0) {   // the pool of light on the floor around a dash: soft across, fading past its ends
    vec2 d = (vUv - 0.5) * 2.0;
    a = uHalo * exp(-d.x * d.x * 5.0) * smoothstep(1.0, 0.3, abs(d.y));
  }
  gl_FragColor = vec4(col * uGain * a, 1.0);
  #include <colorspace_fragment>
}`;

export function createLeds() {
  const k = CFG.unitsPerMetre, w = ROOM.halfW;
  const uniforms = {
    uTime: { value: 0 }, uCalm: { value: 0 }, uGlow: { value: CFG.ledGlow },
    uHue: { value: CFG.ledHue * k }, uCycle: { value: CFG.ledCycle }, uSide: { value: CFG.ledSideShift },
    uZoneR: { value: CFG.ledZone * k }, uMirror: { value: 1 },
    uPalette: { value: Array.from({ length: N }, () => new THREE.Color()) },   // set per theme (setTheme)
    uZone: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Vector4()) },
    uZoneCol: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Color()) },
  };
  const material = (gain, extra = {}, halo = 0, mirror = 1) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, ...extra,
    uniforms: { ...uniforms, uGain: { value: gain }, uHalo: { value: halo }, uMirror: { value: mirror } } });

  // the dashes, in step with the zebra stripes (same start, one per stripe when dash + gap = 2 stripes)
  const dashes = [], halos = [], centres = [], len = CFG.ledDash * k, x = (CFG.zebraWidth / 2 + CFG.ledInset) * k;
  for (let z = ROOM.arch.z + ROOM.arch.D / 2 + CFG.zebraStripe * k; z + len <= ROOM.zEnd - CFG.zebraStripe * k; z += (CFG.ledDash + CFG.ledGap) * k)
    for (const s of [-1, 1]) {
      dashes.push(new THREE.BoxGeometry(0.05 * k, 0.008 * k, len).translate(s * x, 0.004 * k, z + len / 2));
      halos.push(new THREE.PlaneGeometry(CFG.ledPoolW * k, len + 0.8 * k).rotateX(-Math.PI / 2).translate(s * x, 0.006 * k, z + len / 2));
      centres.push(z + len / 2);
    }
  const group = new THREE.Group(), lines = new THREE.Group();
  lines.add(new THREE.Mesh(mergeGeometries(dashes), material(CFG.ledCore)));
  const glow = new THREE.Mesh(mergeGeometries(halos), material(CFG.ledPool, { transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending }, 1));
  glow.renderOrder = 1;
  group.add(lines, glow);
  // Reflections: the same dashes mirrored in the wall mirrors (stencil 2 = mirrors on Wall 1, 3 = on Wall 2,
  // see roomSolids), drawn only there
  for (const [ref, px] of [[2, -2 * w], [3, 2 * w]]) {
    const m = material(CFG.mirrorDim * CFG.ledCore, { stencilWrite: true, stencilRef: ref, stencilFunc: THREE.EqualStencilFunc,
      depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }, 0, -1);
    const copy = new THREE.Group();
    copy.scale.x = -1; copy.position.x = px;
    for (const l of lines.children) { const c = new THREE.Mesh(l.geometry, m); c.renderOrder = 1; copy.add(c); }
    group.add(copy);
  }

  // Real light: point lights over the zebra crossing every ledLightEvery metres, the whole length of the
  // corridor, each in the colour the dashes have there right now (the same as the shader, both sides mixed)
  const white = new THREE.Color(1, 1, 1), a = new THREE.Color(), b = new THREE.Color();
  const sm = t => t * t * (3 - 2 * t);
  function palette(t, out) {
    t = ((t % N) + N) % N;
    const i = Math.floor(t);
    return out.copy(uniforms.uPalette.value[i]).lerp(uniforms.uPalette.value[(i + 1) % N], sm(t - i));
  }
  function colorAt(z, out) {
    const u = uniforms, x = z / u.uHue.value, tm = u.uTime.value;
    const t = x - tm * u.uCycle.value + 0.6 * Math.sin(tm * 0.35 + x * 1.3);   // phase() in the shader
    out.copy(palette(t - u.uSide.value, a)).add(palette(t + u.uSide.value, b)).multiplyScalar(0.5 * u.uGlow.value);
    u.uZone.value.forEach((Z, i) => {
      if (Z.y <= 0) return;
      const d = Math.abs(z - Z.x), r = u.uZoneR.value, f = d <= r * 0.45 ? 1 : d >= r ? 0 : 1 - sm((d - r * 0.45) / (r * 0.55));
      out.lerp(b.copy(u.uZoneCol.value[i]).multiplyScalar(u.uGlow.value * 1.5), Z.y * f);
    });
    return out.lerp(white, u.uCalm.value);
  }
  const lights = [], average = new THREE.Color();
  for (let z = centres[0]; z <= centres.at(-1); z += CFG.ledLightEvery * k) {
    const l = new THREE.PointLight(0xffffff, CFG.ledLight, CFG.ledLightRange * k, 2);
    l.position.set(0, 0.8 * k, z);   // high enough to spread evenly over the crossing, no hot spot
    group.add(l);
    lights.push(l);
  }

  return {
    group,
    average,   // the dashes' mean colour right now (main.js: the light bouncing off the floor)
    // zones: [{ z (world units), color, strength 0..1 }], at most MAX_ZONES: the dashes around each take its colour
    update(time, calm, zones) {
      uniforms.uTime.value = time;
      uniforms.uCalm.value += (calm - uniforms.uCalm.value) * 0.08;
      uniforms.uZone.value.forEach((Z, i) => {
        const z = zones[i];
        Z.set(z?.z ?? 0, z?.strength ?? 0, 0, 0);
        if (z) uniforms.uZoneCol.value[i].copy(z.color);
      });
      average.setRGB(0, 0, 0);
      for (const l of lights) average.add(colorAt(l.position.z, l.color));
      average.multiplyScalar(1 / lights.length);
    },
    // the palette: the materials' colours in the current theme
    setTheme() { CATEGORIES.forEach((c, i) => uniforms.uPalette.value[i].copy(c.col)); },
  };
}
