import * as THREE from 'three';

// Shared, mutable state read and written by several modules (walk, xr, room, web, sound, main).
// Keeping these objects here avoids circular imports and prevents per-frame allocations.
export const nodes = [];                 // one per material spot, populated by sim/web.js layout()

// The visitor's hands: the mouse is hand 0; in VR (xr.js) the left and right hand. Only the touch wall
// answers a hand (main.js: aimHand), so active means: on the touch wall.
export const hands = [0, 1].map(() => ({
  active: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), vel: new THREE.Vector3(),
  pinch: 0, pinchT: 0,       // pressing: eased, wanted (0..1)
  touching: false, poking: false,   // VR: fingertip on the wall, reaching out at it (with a little hysteresis)
}));

// The visitor walking through the space (walk.js moves it, room.js puts the camera there)
export const player = {
  pos: new THREE.Vector3(), yaw: 0, pitch: 0, vel: new THREE.Vector3(),
  vy: 0, air: false,   // jumping: vertical speed, off the ground
  stride: 0,       // distance walked, for the head bob and the hand's sway
  locked: false,   // pointer lock: the mouse looks around, the hand points where you look
};
