import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { player } from '../state.js';

// ─── The visitor's hand ─────────────────────────────────────────────────────
// A simple procedural right hand and sleeve in the lower right of the view. It has its own scene and
// lights and is drawn in a second pass after the room, so it never pokes into a wall. It follows the
// view with a slight lag, sways while walking, turns toward where it aims, and shows what it can do:
// relaxed when nothing is in reach, pointing at a wall it can touch, pressing while held.

// finger curl per joint, [index, middle, ring, pinky, thumb], radians
const POSES = {
  idle:  { curl: [0.25, 0.35, 0.45, 0.55, 0.25], pos: [0.48, -0.42, -0.95], rot: [0.05, 0.3, -0.35] },
  point: { curl: [0.02, 1.35, 1.45, 1.5, 0.75], pos: [0.36, -0.3, -0.98], rot: [0.16, 0.22, -0.2] },
  press: { curl: [0.3, 1.45, 1.5, 1.55, 0.85], pos: [0.33, -0.27, -1.08], rot: [0.22, 0.2, -0.18] },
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

export function createHand() {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x26262e, 1.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.3);
  key.position.set(-1, 2, 1.5);
  scene.add(key);
  const skin = new THREE.MeshStandardMaterial({ roughness: 0.72 });
  const { hand, pose: bend } = handModel(skin, new THREE.MeshStandardMaterial({ color: 0x24242b, roughness: 0.92 }));
  const rig = new THREE.Group();
  rig.add(hand); scene.add(rig);

  const cur = { pos: new THREE.Vector3(...POSES.idle.pos), rot: new THREE.Vector3(...POSES.idle.rot) };
  const tmp = new THREE.Vector3();
  return {
    scene,
    setSkin(color) { skin.color.set(color); },
    // pose: 'idle' | 'point' | 'press'; aim: where it points in the view (NDC, 0,0 = the centre)
    update(dt, camera, pose, aim) {
      const p = POSES[pose], k = 1 - Math.exp(-dt * 12);
      bend(pose, k);
      cur.pos.lerp(tmp.set(...p.pos), k);
      cur.rot.lerp(tmp.set(...p.rot), k);
      // follow the view with a little lag, bob with the steps, lean toward the aim
      rig.position.copy(camera.position);
      rig.quaternion.slerp(camera.quaternion, 1 - Math.exp(-dt * 18));
      const moving = Math.min(1, player.vel.length() / 3), s = player.stride * 2.2;
      const narrow = Math.min(1, camera.aspect * 0.75);   // a portrait screen: closer to the middle, still in view
      hand.position.set(cur.pos.x * narrow + aim.x * 0.12 + Math.cos(s / 2) * 0.012 * moving,
        cur.pos.y + aim.y * 0.08 + Math.abs(Math.sin(s)) * 0.018 * moving, cur.pos.z);
      hand.rotation.set(cur.rot.x + aim.y * 0.35, cur.rot.y - aim.x * 0.45, cur.rot.z);
    },
  };
}
