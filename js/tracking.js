import * as THREE from 'three';
import { CFG } from './config.js';
import { clamp, setMsg } from './utils.js';
import { hands } from './state.js';
import { pick } from './room.js';

// ─── Hand tracking (MediaPipe, optional; loaded on first use) ───────────────
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const camBtn = document.getElementById('camBtn');
export const video = document.getElementById('video');
export const track = { on: false, starting: false, stream: null, landmarker: null, lastVT: -1, found: 0 };

export async function toggleTracking() {
  if (track.starting) return;
  if (track.on) {
    track.stream.getTracks().forEach(t => t.stop());
    track.on = false; camBtn.textContent = 'Start hand tracking';
    hands.forEach(h => { h.active = false; h.landmarks = null; });
    return;
  }
  track.starting = true;
  setMsg('Starting camera and loading the hand model…');
  try {
    const [stream, landmarker] = await Promise.all([
      navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }),
      track.landmarker || (async () => {
        const vision = await import(`${MP}/vision_bundle.mjs`);
        const fileset = await vision.FilesetResolver.forVisionTasks(`${MP}/wasm`);
        return vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' },
          runningMode: 'VIDEO', numHands: 2,
        });
      })(),
    ]);
    track.landmarker = landmarker; track.stream = stream;
    video.srcObject = stream;
    await video.play();
    track.on = true; camBtn.textContent = 'Stop hand tracking';
    setMsg('Hold a hand up to the camera.');
    setTimeout(() => setMsg(''), 4000);
  } catch (err) {
    setMsg(`Hand tracking unavailable (${err.name || 'error'}: ${err.message}). ` +
      'Open the page via a local server and allow the camera.');
  }
  track.starting = false;
}

// landmark 0 = wrist, 4 = thumb tip, 8 = index tip, 5/9/13/17 = knuckles
function handFromLandmarks(lm) {
  const palm = [0, 5, 9, 13, 17].reduce((a, i) => ({ x: a.x + lm[i].x / 5, y: a.y + lm[i].y / 5 }), { x: 0, y: 0 });
  const dist = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const size = dist(0, 9);
  const nx = CFG.mirror ? 1 - palm.x : palm.x;
  return {
    // camera image → screen → where it lands in the room; closer to the camera = further off the wall
    pos: pick((nx - 0.5) * 2 * CFG.handReach, (0.5 - palm.y) * 2 * CFG.handReach,
      CFG.hoverLift + clamp((size - 0.17) * 14, -2, 2) * 0.4, new THREE.Vector3()),
    pinch: 1 - clamp((dist(4, 8) / size - 0.25) / 0.55, 0, 1),
  };
}

// run the model on each new camera frame and assign detections to hand slots
export function detectHands(now) {
  if (track.on && video.readyState >= 2 && video.currentTime !== track.lastVT) {
    track.lastVT = video.currentTime;
    const res = track.landmarker.detectForVideo(video, now);
    const detected = (res.landmarks || []).map(lm => ({ ...handFromLandmarks(lm), lm })).filter(d => d.pos);
    // match detections to hand slots by distance so swarms don't jump between hands
    const used = [false, false];
    for (const d of detected) {
      let bi = -1, bd = Infinity;
      hands.forEach((h, i) => {
        if (used[i]) return;
        const dd = h.active ? h.target.distanceTo(d.pos) : 1e3 + i;
        if (dd < bd) { bd = dd; bi = i; }
      });
      used[bi] = true;
      const h = hands[bi];
      if (!h.active) { h.pos.copy(d.pos); h.vel.set(0, 0, 0); }
      h.active = true; h.target.copy(d.pos); h.pinchT = d.pinch; h.seen = now; h.landmarks = d.lm;
    }
  }
  track.found = hands.filter(h => h.active && now - h.seen < 300).length;
  for (const h of hands) if (h.active && now - h.seen > 300 && h.seen > 0) { h.active = false; h.landmarks = null; }
}
