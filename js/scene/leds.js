import * as THREE from 'three';
import { CFG } from '../config.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOM } from './room.js';

// ─── LED lines in the floor along the zebra crossing ────────────────────────
// One long white LED strip, flush in the floor, along each side of the zebra crossing from the portal to the
// interactive screen, with a soft pool of light on the concrete. The line on the entrance side (Wall 1) is
// broken there, so the way in stays open; the one along the emergency exit runs through. They show in the
// wall mirrors and cast real light.
const vertexShader = /* glsl */`
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragmentShader = /* glsl */`
uniform float uGain, uHalo;
varying vec2 vUv;
void main(){
  float d = (vUv.x - 0.5) * 2.0;   // the pool of light around a line: soft across it
  gl_FragColor = vec4(vec3(uGain * (uHalo > 0.0 ? uHalo * exp(-d * d * 5.0) : 1.0)), 1.0);
  #include <colorspace_fragment>
}`;

export function createLeds() {
  const k = CFG.unitsPerMetre, w = ROOM.halfW;
  const material = (gain, extra = {}, halo = 0) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, ...extra,
    uniforms: { uGain: { value: gain * CFG.ledGlow }, uHalo: { value: halo } } });

  // the entrance side (x < 0) in two pieces either side of the gap, the exit side in one
  const x = (CFG.zebraWidth / 2 + CFG.ledInset) * k, gap = CFG.ledBreak / 2 * k;
  const z0 = ROOM.arch.z + ROOM.arch.D / 2 + CFG.zebraStripe * k, z1 = ROOM.zEnd - CFG.zebraStripe * k;
  const strips = [], halos = [];
  for (const [s, a, b] of [[-1, z0, -gap], [-1, gap, z1], [1, z0, z1]]) {
    strips.push(new THREE.BoxGeometry(0.05 * k, 0.008 * k, b - a).translate(s * x, 0.004 * k, (a + b) / 2));
    halos.push(new THREE.PlaneGeometry(CFG.ledPoolW * k, b - a).rotateX(-Math.PI / 2).translate(s * x, 0.006 * k, (a + b) / 2));
  }
  const group = new THREE.Group(), lines = new THREE.Mesh(mergeGeometries(strips), material(CFG.ledCore));
  const glow = new THREE.Mesh(mergeGeometries(halos), material(CFG.ledPool, { transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending }, 1));
  glow.renderOrder = 1;
  group.add(lines, glow);
  // Reflections: mirror the LED lines across Wall 1 (x = -w) and clip strictly to the mirror rectangles via
  // stencil 2 (see roomSolids). depthTest is off because the mirrored geometry sits behind Wall 1's plane.
  const mirrored = new THREE.Mesh(lines.geometry, material(CFG.mirrorDim * CFG.ledCore, { stencilWrite: true, stencilRef: 2,
    stencilFunc: THREE.EqualStencilFunc, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide }));
  mirrored.scale.x = -1; mirrored.position.x = -2 * w; mirrored.renderOrder = 1;
  group.add(mirrored);

  // Real light: white point lights over the zebra crossing every ledLightEvery metres, in the corridor only:
  // the halls carry their own baked daylight, and every light costs each lit pixel (15 more there: ~3× slower)
  for (let z = Math.max(z0, -ROOM.front); z <= Math.min(z1, ROOM.front); z += CFG.ledLightEvery * k) {
    const l = new THREE.PointLight(0xffffff, CFG.ledLight, CFG.ledLightRange * k, 2);
    l.position.set(0, 0.8 * k, z);   // high enough to spread evenly over the crossing, no hot spot
    group.add(l);
  }
  // their colour (main.js: the light bouncing off the floor)
  return { group, average: new THREE.Color(1, 1, 1).multiplyScalar(CFG.ledGlow) };
}
