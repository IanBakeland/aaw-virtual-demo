import * as THREE from 'three';
import { CFG } from '../config.js';
import { ROOM } from '../scene/room.js';
import { HALLS } from '../scene/halls.js';
import { player } from '../state.js';
import { clamp } from '../utils.js';

// ─── Walking: first-person movement through the space ──────────────────────
// W A S D (or the arrow keys) walk, Shift runs, Space jumps. Once the pointer is locked (click) the mouse looks
// around and the hand points where you look; Esc gives the cursor back. Where pointer lock isn't
// available, dragging with the right mouse button looks around instead.
// Collision: you can stand anywhere in the corridor, the entrance corridor, the zone up to the interactive
// screen, and at the other end walk up to the portal, through it and a little into the hall beyond, never
// closer than bodyRadius to a wall. (The emergency exit is free but not part of the visit.)
const k = CFG.unitsPerMetre, r = CFG.bodyRadius * k;
const { halfW: w, front: f, entW, entL, zEnd, endW, arch } = ROOM;
const az0 = arch.z - arch.D / 2, az1 = arch.z + arch.D / 2;   // the portal's back (hall side) and front
// 2D floorplan collision: walkable iff inside at least one AREA rectangle and outside all SOLID obstacles.
// Adjacent zones overlap slightly (0.01) so floating-point rounding never snags the player on a seam.
const AREAS = [   // [x0, x1, z0, z1], world units
  [-w + r, w - r, -f, f],                                // the corridor, open at both ends
  [-w - entL + r, -w + r, -entW / 2 + r, entW / 2 - r],  // the entrance corridor, through the opening in Wall 1
  [-endW / 2 + r, endW / 2 - r, f - 0.01, zEnd - r],     // near end, up to the interactive screen
  [-endW / 2 + r, endW / 2 - r, az1 + r, -f + 0.01],     // far end, up to the portal
  [-arch.R + r, arch.R - r, az0 - r - 0.01, az1 + r + 0.01],   // through the portal
  ...HALLS.map(h => [h.x0 + r, h.x1 - r, h.z0 + r, h.z1 - r]),   // the exhibition halls (through the stands: low detail)
];
// Solid things standing in those areas, kept bodyRadius away: the portal's two walls and its mouths, the interactive
// screen's wall (both stand in the halls). Through the portal you still walk, between its walls.
const ri = arch.R + 0.04 * k, ro = ri + arch.frame, wallT = 0.3;   // (wallT: the screen's wall, as in roomSolids)
const [mw, , mt] = CFG.portalMouth.map(v => v * k);
const SOLIDS = [
  [-ro - r, -ri + r, az0 - r, az1 + r], [ri - r, ro + r, az0 - r, az1 + r],   // the portal's walls
  ...[[az0 - mt, az0], [az1, az1 + mt]].flatMap(([a, b]) => [[-ro - mw - r, -ri + r, a - r, b + r], [ri - r, ro + mw + r, a - r, b + r]]),   // its mouths
  [-endW / 2 - r, endW / 2 + r, zEnd - r, zEnd + wallT + r],                  // the interactive screen's wall
];
const inside = (x, z) => ([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
export const walkable = (x, z) => AREAS.some(inside(x, z)) && !SOLIDS.some(inside(x, z));

// Start at the outer end of the entrance, looking in toward Wall 2: the way a visitor arrives
export function startWalk() {
  player.pos.set(-w - entL + 1.5 * k, CFG.eyeHeight * k, 0);
  player.yaw = -Math.PI / 2; player.pitch = 0;
  player.vel.set(0, 0, 0); player.vy = 0; player.air = false;
}

const keys = new Set();
function look(dx, dy) {
  player.yaw -= dx * CFG.lookSpeed;
  player.pitch = clamp(player.pitch - dy * CFG.lookSpeed, -1.3, 1.3);
}
// walking(): whether the walk view is on
export function initWalk(canvas, walking) {
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey) return;
    keys.add(e.code);
    if (e.code === 'Space' && walking() && !player.air) {   // jump from ground: v = sqrt(2gh) reaches exact jumpHeight
      player.vy = Math.sqrt(2 * CFG.gravity * CFG.jumpHeight) * k;
      player.air = true;
      e.preventDefault();
    }
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  document.addEventListener('pointerlockchange', () => { player.locked = document.pointerLockElement === canvas; });
  document.addEventListener('pointerlockerror', lockFailed);
  canvas.addEventListener('mousemove', e => { if (walking() && (player.locked || e.buttons & 2)) look(e.movementX, e.movementY); });
  canvas.addEventListener('contextmenu', e => { if (walking()) e.preventDefault(); });
}
// Pointer-lock workaround: Chrome rejects requestPointerLock() for ~1.3 s right after pressing Esc,
// so the first failure temporarily falls back to right-drag look + direct clicks for 3 s; a second failure
// means the browser/iframe blocks pointer lock permanently, so the fallback stays active.
let fails = 0;
function lockFailed() {
  player.lockFailed = true;
  if (++fails < 2) setTimeout(() => { player.lockFailed = false; }, 3000);
}
export function requestLock(canvas) {
  try { canvas.requestPointerLock()?.catch?.(lockFailed); }
  catch { lockFailed(); }
}
export const releaseLock = () => { if (player.locked) document.exitPointerLock(); };

const want = new THREE.Vector3();
export function updateWalk(dt) {
  const on = (...codes) => codes.some(c => keys.has(c)) ? 1 : 0;
  const fwd = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), side = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft');
  const speed = (on('ShiftLeft', 'ShiftRight') ? CFG.runSpeed : CFG.walkSpeed) * k;
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  want.set(-sy * fwd + cy * side, 0, -cy * fwd - sy * side);   // forward = (-sin, -cos), right = (cos, -sin)
  if (want.lengthSq() > 1) want.normalize();
  player.vel.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * 10));   // ease in and out of a step
  // one axis at a time, so a wall stops that direction only and you slide along it
  const nx = player.pos.x + player.vel.x * dt, nz = player.pos.z + player.vel.z * dt;
  if (walkable(nx, player.pos.z)) player.pos.x = nx; else player.vel.x = 0;
  if (walkable(player.pos.x, nz)) player.pos.z = nz; else player.vel.z = 0;
  // jumping: rise, fall back under gravity, land at eye height
  const eye = CFG.eyeHeight * k;
  if (player.air) {
    player.vy -= CFG.gravity * k * dt;
    player.pos.y += player.vy * dt;
    if (player.pos.y <= eye) { player.pos.y = eye; player.vy = 0; player.air = false; }
  } else player.stride += player.vel.length() * dt;   // (no head bob in the air)
}
