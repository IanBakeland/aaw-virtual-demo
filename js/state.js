import * as THREE from 'three';

// Shared, mutable state read by several modules.
export const nodes = [];                 // one per material, built in main.js

// Two hands: tracked by MediaPipe, or the mouse as a fallback (hand 0)
export const hands = [0, 1].map(() => ({
  active: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), vel: new THREE.Vector3(),
  pinch: 0, pinchT: 0, seen: 0, landmarks: null,
  open: false, node: null, cardX: 0, cardY: 0, anchorX: 0, anchorY: 0,
}));

// The visitor walking through the space (walk.js moves it, room.js puts the camera there)
export const player = {
  pos: new THREE.Vector3(), yaw: 0, pitch: 0, vel: new THREE.Vector3(),
  vy: 0, air: false,   // jumping: vertical speed, off the ground
  stride: 0,       // distance walked, for the head bob and the hand's sway
  locked: false,   // pointer lock: the mouse looks around, the hand points where you look
};
