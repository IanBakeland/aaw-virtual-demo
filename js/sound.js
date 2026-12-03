import * as THREE from 'three';
import { CFG } from './config.js';
import { clamp } from './utils.js';
import { hands, nodes } from './state.js';
import { CATEGORIES } from './materials.js';

// ─── Sound: calm, spatial ambience that follows the hands ───────────────────
// Everything is generated live with Web Audio, no sound files. The listener is where the camera is, so
// every sound comes from its place in the room: each screen is a station with its own speaker.
// D major pentatonic: each category has its own note, so moving through the web is audible.
const SCALE = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25];
const PAD = [73.42, 110.0, 146.83, 185.0, 220.0, 329.63];   // open D chord for the drone
export const sound = { ctx: null, on: false, calm: false, master: null, bus: null, padFilter: null, pads: [], voices: [] };

const makePanner = ctx => new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1, rolloffFactor: 0.8 });
// Updates a 3D PannerNode's position. Falls back to the legacy setPosition() on older Safari builds
// that lack AudioParam positionX/Y/Z. Smooths changes with setTargetAtTime to prevent audible clicks.
function setPos(p, [x, y, z], t, immediate = false) {
  if (!p.positionX) { p.setPosition(x, y, z); return; }
  for (const [param, v] of [[p.positionX, x], [p.positionY, y], [p.positionZ, z]]) {
    if (immediate) param.value = v; else param.setTargetAtTime(v, t, 0.12);
  }
}
// world position → metres (the listener follows the camera, see updateSound)
const toAudio = v => [v.x / CFG.unitsPerMetre, v.y / CFG.unitsPerMetre, v.z / CFG.unitsPerMetre];

function initSound() {
  const ctx = new AudioContext();
  sound.ctx = ctx;
  // DynamicsCompressor at the output prevents clipping when several chimes and drone voices overlap
  const comp = ctx.createDynamicsCompressor();
  comp.connect(ctx.destination);
  const master = new GainNode(ctx, { gain: 0 });
  master.connect(comp);

  // Procedural 6 s corridor reverb: white noise shaped by a power-3.5 decay curve, fed into a ConvolverNode
  // alongside a dry path so we get a spacious room tail without loading external impulse-response audio files
  const len = ctx.sampleRate * 6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.5);
  }
  const bus = ctx.createGain();
  bus.connect(new GainNode(ctx, { gain: 0.45 })).connect(master);
  bus.connect(new ConvolverNode(ctx, { buffer: ir })).connect(new GainNode(ctx, { gain: 0.7 })).connect(master);
  sound.master = master; sound.bus = bus;

  // drone: breathing voices that slowly drift around the room
  const padFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 650, Q: 0.4 });
  padFilter.connect(bus);
  sound.padFilter = padFilter;
  const filterLfo = new OscillatorNode(ctx, { frequency: 1 / 40 });
  filterLfo.connect(new GainNode(ctx, { gain: 180 })).connect(padFilter.frequency);
  filterLfo.start();
  PAD.forEach((f, i) => {
    const g = new GainNode(ctx, { gain: 0.05 }), pan = makePanner(ctx);
    g.connect(pan).connect(padFilter);
    for (const [type, detune, level] of [['sine', -4, 1], ['triangle', 5, 0.35]]) {
      const o = new OscillatorNode(ctx, { type, frequency: f, detune });
      o.connect(new GainNode(ctx, { gain: level })).connect(g);
      o.start();
    }
    const lfo = new OscillatorNode(ctx, { frequency: 1 / (12 + Math.random() * 16) });
    lfo.connect(new GainNode(ctx, { gain: 0.035 })).connect(g.gain);
    lfo.start();
    sound.pads.push({ pan, angle: Math.random() * Math.PI * 2, speed: (0.03 + Math.random() * 0.05) * (i % 2 ? 1 : -1),
      r: 2 + Math.random() * 2, y: (Math.random() - 0.5) * 1.5 });
  });

  // Soft pink noise (-3 dB/octave) for the swarm's "air", using Paul Kellet's 3-pole filter approximation
  // so it sounds warm and breathy instead of harsh white-noise hiss
  const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), nd = nb.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < nd.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    nd[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
  }
  // one voice per hand: air that swells when you stir, plus a quiet tone for the nearest material
  sound.voices = hands.map(() => {
    const pan = makePanner(ctx);
    pan.connect(bus);
    const noise = new AudioBufferSourceNode(ctx, { buffer: nb, loop: true });
    const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 500, Q: 0.8 });
    const air = new GainNode(ctx, { gain: 0 });
    noise.connect(bp).connect(air).connect(pan);
    noise.start(0, Math.random() * 3);
    const tone = new OscillatorNode(ctx, { type: 'sine', frequency: SCALE[0] });
    const toneGain = new GainNode(ctx, { gain: 0 });
    tone.connect(toneGain).connect(pan);
    tone.start();
    return { pan, bp, air, tone, toneGain };
  });
}

// AudioContext is created lazily on the first user gesture (N key or VR button) so browsers don't block autoplay
export async function toggleSound() {
  if (!sound.ctx) initSound();
  const ctx = sound.ctx, t = ctx.currentTime;
  sound.on = !sound.on;
  sound.master.gain.cancelScheduledValues(t);   // abort any in-progress fade before starting the new one
  if (sound.on) { await ctx.resume(); setVolume(1.2); }
  else sound.master.gain.setTargetAtTime(0, t, 0.4);
}
const setVolume = (ease = 0.4) => sound.master.gain.setTargetAtTime(sound.calm ? 0 : CFG.volume, sound.ctx.currentTime, ease);
// emergency: the sound stops (and comes back after, if it was on)
export function setCalmSound(calm) {
  sound.calm = calm;
  if (sound.on) setVolume();
}

const fwd = new THREE.Vector3();
export function updateSound(camera) {
  if (!sound.on) return;
  const t = sound.ctx.currentTime, L = sound.ctx.listener, [lx, ly, lz] = toAudio(camera.position);
  camera.getWorldDirection(fwd);
  if (L.positionX) {
    for (const [param, v] of [[L.positionX, lx], [L.positionY, ly], [L.positionZ, lz], [L.forwardX, fwd.x],
      [L.forwardY, fwd.y], [L.forwardZ, fwd.z], [L.upX, 0], [L.upY, 1], [L.upZ, 0]]) param.setTargetAtTime(v, t, 0.05);
  } else { L.setPosition(lx, ly, lz); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
  for (const p of sound.pads) {   // the drone drifts around wherever you are
    p.angle += p.speed / 60;
    setPos(p.pan, [lx + Math.cos(p.angle) * p.r, ly + p.y, lz + Math.sin(p.angle) * p.r], t);
  }
  // the more the web remembers, the warmer and more open the drone
  const avgMem = nodes.reduce((a, n) => a + n.mem, 0) / nodes.length;
  sound.padFilter.frequency.setTargetAtTime(600 + avgMem * 900, t, 2);
  hands.forEach((h, i) => {
    const v = sound.voices[i], speed = h.vel.length();
    if (h.active) setPos(v.pan, toAudio(h.pos), t);
    v.air.gain.setTargetAtTime(h.active ? 0.02 + Math.min(0.25, speed * 0.04) : 0, t, 0.25);
    v.bp.frequency.setTargetAtTime(350 + Math.min(2600, speed * 260), t, 0.2);
    let best = nodes[0], bd = Infinity;
    for (const n of nodes) {
      const d = h.pos.distanceTo(n.pos);
      if (d < bd) { bd = d; best = n; }
    }
    v.tone.frequency.setTargetAtTime(SCALE[best.cat], t, 0.6);
    v.toneGain.gain.setTargetAtTime(h.active ? 0.01 + 0.025 * (1 - clamp(bd / 2, 0, 1)) + 0.015 * h.pinch : 0, t, 0.4);
  });
}

// The material's own sound from the speaker where it is (a station, the interactive screen, the portal):
// its category's note with that category's partials and decay (materials.js): wood short and warm,
// metal long and bright, glass high
export function chime(cat, pos, gain = 1) {
  if (!sound.on || sound.calm) return;
  const ctx = sound.ctx, t = ctx.currentTime, f = SCALE[cat] * 2, { partials, decay } = CATEGORIES[cat].bell;
  const pan = makePanner(ctx);
  setPos(pan, toAudio(pos), t, true);
  pan.connect(sound.bus);
  partials.forEach(([m, a], k) => {
    const o = new OscillatorNode(ctx, { frequency: f * m }), g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(a * gain, t + 0.02);
    // Exponential ramps cannot target 0 in Web Audio (throws RangeError), so decay to 0.0001;
    // higher partials decay faster (1 - k * 0.15) just like real struck wood, stone, or metal
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay * (1 - k * 0.15));
    o.connect(g).connect(pan);
    o.start(t); o.stop(t + decay + 0.5);
  });
}
