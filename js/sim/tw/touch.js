// Touch input -> smoothed touch slots for the shader.
// Adapted from TouchWall src/wall/touch.js (port of /project1/touch_input: panel_mouse +
// script_touches_callbacks). The demo's own input (mouse, walking, VR fingers: main.js) arrives as a list
// of points in wall metres; the slot matching, Follow Delay smoothing and attack / release fades are
// TouchWall's, unchanged. The LiDAR, the canvas pointers and the invite (the demo has its own call to touch,
// interaction/touchwall.js) are left out; in their place a wake: someone walking past (the corridor TVs,
// web.js) takes a weak slot that only moves the particles (no material, no words), like TouchWall's invite.
//
// Every slot is {x, y, s, r, vx, vy}: position on the wall in meters (0,0 = centre),
// strength 0..1 (fades in on touch, fades out on release), radius in meters and the
// smoothed hand velocity in m/s (script_touch_vel, for the hand wake). s = 0 is unused.

import { MAX_TOUCHES } from './network.js';

// cfg = config touch (radius, attack, release, followLag, matchDist)
export function createTouch(cfg) {
	let touches = [];           // this frame's points on the wall, {x, y} in wall meters
	let wake = null;            // someone walking past, {x, y, s} in wall meters (s < 1)
	let touching = false;       // a real hand on the wall in the last update (not the wake)
	const slots = Array.from({ length: MAX_TOUCHES }, () => ({ x: 0, y: 0, s: 0, r: cfg.radius, vx: 0, vy: 0 }));
	const prev = slots.map(() => ({ x: 0, y: 0 })); // slot positions of the last update
	// where each slot's finger really was in the last update: matching uses this, not the
	// smoothed slot, which trails a fast swipe by more than matchDist (it would become a new touch)
	const seen = slots.map(() => ({ x: 0, y: 0 }));

	// Same matching and fading as onCook() in script_touches_callbacks.
	function update(dt) {
		dt = Math.max(dt, 1e-4);
		const attack = dt / Math.max(cfg.attack, 1e-3);
		const releaseStep = dt / Math.max(cfg.release, 1e-3);
		// per slot: 0 = free, else the strength its touch fades towards (1, or the wake's)
		const held = new Array(MAX_TOUCHES).fill(0);
		const list = [...touches];
		touching = list.length > 0;
		if (wake?.s > 0) list.push({ ...wake, max: wake.s, isInvite: true });

		// match raw touches to slots: the live slot whose finger was nearest, else the weakest slot
		for (const { x, y, max = 1, isInvite = false } of list) {
			let best = -1;
			let bestD = cfg.matchDist;
			slots.forEach((sl, i) => {
				if (held[i] || sl.s <= 0) return;
				const d = Math.hypot(seen[i].x - x, seen[i].y - y);
				if (d < bestD) { best = i; bestD = d; }
			});
			if (best < 0) {
				const free = slots.map((_, i) => i).filter((i) => !held[i]);
				if (!free.length) continue;
				// a new touch takes the weakest slot: an empty one, or else the formation that
				// has faded the most, so a new visitor always gets a response
				best = free.reduce((a, b) => (slots[b].s < slots[a].s ? b : a));
				if (slots[best].s <= 0) { slots[best].x = x; slots[best].y = y; }
			}
			// follow the hand with a soft delay (Follow Delay), never rigidly; exponential
			// smoothing with exp(-dt / lag) behaves the same at 60 and 120 fps
			const k = cfg.followLag <= 0 ? 1 : 1 - Math.exp(-dt / cfg.followLag);
			slots[best].x += (x - slots[best].x) * k;
			slots[best].y += (y - slots[best].y) * k;
			held[best] = max;
			seen[best].x = x;
			seen[best].y = y;
			slots[best].invite = isInvite; // the wake only moves the web: no material, no words
		}

		// fade in up to held[i], fade out down to it (0 when released)
		// velocity: smoothed over ~0.15 s like script_touch_vel
		const kv = Math.min(1, dt / 0.15);
		slots.forEach((sl, i) => {
			sl.s = Math.min(sl.s + attack, Math.max(held[i], sl.s - releaseStep));
			sl.r = cfg.radius;
			sl.vx = sl.s <= 0 ? 0 : sl.vx + ((sl.x - prev[i].x) / dt - sl.vx) * kv;
			sl.vy = sl.s <= 0 ? 0 : sl.vy + ((sl.y - prev[i].y) / dt - sl.vy) * kv;
			prev[i].x = sl.x;
			prev[i].y = sl.y;
		});
		return slots;
	}

	return {
		update,
		slots,
		// list = [{ x, y }] in wall meters: every hand touching right now
		setTouches(list) {
			touches = list;
		},
		// p = { x, y, s } in wall meters with s < 1 (a weak touch), or null
		setWake(p) {
			wake = p;
		},
		get touching() {
			return touching;
		},
	};
}
