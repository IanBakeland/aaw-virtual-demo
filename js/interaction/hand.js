import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ─── The visitor's hand ─────────────────────────────────────────────────────
// A simple procedural right hand, VR only: the controllers are shown as this hand (xr.js). The desktop
// view has no hand on screen (removed on request): the mouse/view centre is the pointer.

// finger curl per joint, [index, middle, ring, pinky, thumb], radians
const POSES = {
  idle:  { curl: [0.25, 0.35, 0.45, 0.55, 0.25] },
  point: { curl: [0.02, 1.35, 1.45, 1.5, 0.75] },
  press: { curl: [0.3, 1.45, 1.5, 1.55, 0.85] },
};
const FINGERS = [   // knuckle x, length of the three segments, radius
  [-0.33, [0.42, 0.28, 0.22], 0.105], [-0.11, [0.47, 0.31, 0.24], 0.11],
  [0.11, [0.44, 0.29, 0.22], 0.105], [0.32, [0.34, 0.23, 0.19], 0.095],
];

// The hand itself (a right hand, about 14 cm across: scale it to taste): modelled pointing along -z, back of
// the hand up, thumb on the left. sleeve: its material, or none (VR: the controllers' hands, xr.js). pose(name, k) eases toward a pose.
export function handModel(skin, sleeve = null) {
  const hand = new THREE.Group();
  hand.scale.setScalar(0.15);
  hand.add(new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.32, 1.0, 3, 0.13), skin));
  const capsule = (len, rad) => new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 4, 8).rotateX(Math.PI / 2).translate(0, 0, -len / 2), skin);
  const joints = [];   // per finger: its three joint groups
  // Build a nested joint chain per finger: each segment group sits at the tip of the previous one (-lens[i-1]),
  // so rotating every joint around X curls the whole finger naturally without inverse kinematics.
  function finger(x, y, z, lens, rad, yaw = 0) {
    const chain = [];
    let parent = new THREE.Group();
    parent.position.set(x, y, z); parent.rotation.y = yaw;
    hand.add(parent);
    lens.forEach((len, i) => {
      const j = i ? new THREE.Group() : parent;
      if (i) { j.position.z = -lens[i - 1]; parent.add(j); }
      j.add(capsule(len, rad * (1 - i * 0.08)));
      chain.push(j); parent = j;
    });
    joints.push(chain);
  }
  for (const [x, lens, rad] of FINGERS) finger(x, 0.02, -0.48, lens, rad);
  finger(-0.46, -0.06, -0.05, [0.32, 0.26], 0.12, 0.75);   // thumb
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.36, 0.5, 16).rotateX(Math.PI / 2), skin);
  wrist.position.z = 0.65;
  hand.add(wrist);
  if (sleeve) {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 3.2, 16).rotateX(Math.PI / 2), sleeve);
    cuff.position.z = 2.45;
    hand.add(cuff);
  }
  const curl = [...POSES.idle.curl];
  return {
    hand,
    pose(name, k) {
      POSES[name].curl.forEach((c, i) => { curl[i] += (c - curl[i]) * k; });
      // Base knuckle (n === 0) bends 80% as much as the outer two joints for a more natural curl
      joints.forEach((chain, i) => chain.forEach((j, n) => { j.rotation.x = -curl[i] * (n ? 1 : 0.8); }));
    },
  };
}
