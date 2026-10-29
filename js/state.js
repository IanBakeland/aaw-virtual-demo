import * as THREE from 'three';

// Shared, mutable state read by several modules.
export const nodes = [];                 // one per material, built in main.js

// Two hands: tracked by MediaPipe, or the mouse as a fallback (hand 0)
export const hands = [0, 1].map(() => ({
  active: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), vel: new THREE.Vector3(),
  pinch: 0, pinchT: 0, seen: 0, landmarks: null,
  open: false, node: null, cardX: 0, cardY: 0, anchorX: 0, anchorY: 0,
}));
