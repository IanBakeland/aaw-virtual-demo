// Per-frame hand data for the shaders: which material each hand shows, the bridges between
// people and the floating innovation words.
// Adapted from TouchWall src/wall/network.js (three 0.160 instead of three/webgpu; no phones in the demo,
// so no phone products, `phones` stays []). The rest is the same: the CHOP part of Particle_Web_Final
// between touch_input and the particle shaders:
//   script_reveal   -> materials.js     script_touch_vel -> touch.js (vx, vy)
//   script_connect  -> links.js         script_concepts  -> words.js (-> words GLSL)
//
// Everything reaches the GPU through one small float texture, read with texelFetch(), one column per
// hand / link / word.
//   row 0  slot k = (x, y, strength, photo id or -1)        uReveal
//   row 1  slot k = (age (s), rel (s), tilt x, tilt y)      uRevealAge (+ a phone's tilt: always 0 here)
//   row 2  hand k = (vx, vy, 0, 0) (m/s)                    uTouchV
//   row 3  link k = (x1, y1, x2, y2)                        uLinkA
//   row 4  link k = (strength, 0, 0, 0)                     uLinkB
//   row 5  word k = (x, y, angle, bend)                     uWA (glsl_words)
//   row 6  word k = (alpha, concept id, length (m), own)    uWB

import * as THREE from 'three';
import { createMaterials, matchPid } from './materials.js';
import { createLinks } from './links.js';
import { createWords } from './words.js';

export const MAX_TOUCHES = 8;   // must match MAX_TOUCHES in shaders.js
const WIDTH = MAX_TOUCHES;
const ROWS = 7;
const NO_HAND = { x: 0, y: 0, s: 0, pid: -1, age: 0, rel: 0 };

// library = { photos, groups, concepts }, colours = colors.csv rows (the products' own colours),
// look = { photos, cuts, size }: photo thumbnails, for the colour the web shows where a hand lands,
// hands = material slots (cfg.reveal.hands)
export function createNetwork({ library, colours, look, hands: nHands }) {
	const data = new Float32Array(WIDTH * ROWS * 4);
	const texture = new THREE.DataTexture(data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
	texture.minFilter = THREE.NearestFilter;
	texture.magFilter = THREE.NearestFilter;
	texture.needsUpdate = true;

	const materials = createMaterials(Math.min(nHands, MAX_TOUCHES));
	// One touch is enough: every touch is a "tap" that stays tapHold seconds after the hand
	// left, at the spot where it was. A tap per touch, not per slot: a slot freed by a lifted
	// hand can carry a new touch elsewhere while the old material still stands.
	const taps = new Map(); // tap id -> { x, y, until }
	const slotTap = new Array(MAX_TOUCHES).fill(-1);
	const prevS = new Array(MAX_TOUCHES).fill(0);
	let nextTap = 0;
	const links = createLinks();
	const words = createWords({ concepts: library.concepts, photos: library.photos, groups: library.groups });
	const set = (row, col, values) => data.set(values, (row * WIDTH + col) * 4);
	let active = false;

	const net = {
		texture,
		// whether any material is on the wall (wall.js skips the reveal pass while none is)
		get active() {
			return active;
		},
		// whether any word is visible (wall.js skips the word passes while none is)
		wordsOn: false,
		onNew: null,   // (pid, x, y): a new material began forming (wall.js: the chime)

		// slots = touch slots (touch.js), now = wall clock (s), time = flow time,
		// wall = visible wall {x, y} (m), cfg = { field, reveal, connect, concepts, zones } (config.js)
		update({ dt, now, time, slots, wall, cfg }) {
			// a new hand forms the innovation of a word it touches, else a material in the colour of the web there
			const choose = (x, y, inUse) => {
				const cid = cfg.concepts.on ? words.hitConcept(x, y) : -1;
				const pid = cid >= 0 ? words.bestMaterial(cid, inUse)
					: matchPid(x, y, inUse, { field: cfg.field, wall, time, library, look, colours });
				net.onNew?.(pid, x, y);
				return pid;
			};
			// every tap is a hand; a wake (the corridor's walker, touch.js) is not: it gets no material
			slots.forEach((sl, i) => {
				if (sl.s > 0 && prevS[i] <= 0) slotTap[i] = -1;   // a new touch: a new tap
				const holding = sl.s > 0 && sl.s >= prevS[i];      // fading out = the hand left
				if (holding && !sl.invite) {
					if (!taps.has(slotTap[i])) slotTap[i] = nextTap++;
					// The tap stays where the finger first landed: a swipe only moves the particles
					// (the wake, row 2), it never forms new materials along its way.
					const first = taps.get(slotTap[i]) ?? sl;
					taps.set(slotTap[i], { x: first.x, y: first.y, until: now + cfg.reveal.tapHold });
				}
				prevS[i] = sl.s;
			});
			for (const [id, tap] of taps) if (now > tap.until) taps.delete(id);
			const hands = [...taps].map(([id, t]) => ({ key: `t${id}`, x: t.x, y: t.y, s: 1, pid: -1 }));
			const S = Math.min(cfg.reveal.size, Math.min(wall.x, wall.y) * 0.95);
			const mats = materials(hands, now, dt, { releaseTime: cfg.reveal.release, size: S }, choose);
			const bridges = links(dt, mats, cfg.connect);
			const floating = words.update({ dt, now, time, hands: mats, phones: [], wall, cfg });

			active = mats.some((h) => h.pid >= 0);
			for (let k = 0; k < WIDTH; k++) {
				const h = mats[k] ?? NO_HAND;
				set(0, k, [h.x, h.y, h.s, h.pid]);
				set(1, k, [h.age, h.rel, h.tx ?? 0, h.ty ?? 0]);
				set(2, k, [slots[k].vx, slots[k].vy, 0, 0]); // per touch slot: the wake in the physics
			}
			bridges.forEach((L, k) => {
				set(3, k, L.pos);
				set(4, k, [L.str, 0, 0, 0]);
			});
			net.wordsOn = false;
			floating.forEach((w, k) => {
				set(5, k, [w.x, w.y, w.ang, w.bend]);
				set(6, k, [w.alpha, w.concept, w.len, w.own]);
				if (w.alpha > 0.002) net.wordsOn = true;
			});
			texture.needsUpdate = true;
		},
	};
	return net;
}
