import * as THREE from 'three';
import { CFG } from '../config.js';
import { ROOM } from '../scene/room.js';
import { clamp } from '../utils.js';

// ─── The call to touch, on the interactive screen ───────────────────────────
// Whoever is sensed in front of it (within senseDist) gets a calm call in front of them: a hand made of dots
// (like the particles), a ring of dots slowly widening around it, and one line, "put your hand on the screen".
// It fades while a hand is on the wall (the material wall's formation takes over), and when nobody is there.
// Drawn on the wall itself (canvas textures on planes), so it works the same in VR. Ivory on the black screen.
const k = CFG.unitsPerMetre, HW = ROOM.endW / 2, Z = ROOM.zEnd - 0.02 * k;   // 2 cm in front of the wall
const CTA_Y = 1.35 * k, CTA_HAND = 0.071 * k;   // the call's height; its hand sits this far above its centre
const INK = '#ece6d3', FONT = 'ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif';
const hash = i => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };   // fixed jitter

function plane(wm, hm, pw, ph) {
  const cv = Object.assign(document.createElement('canvas'), { width: pw, height: ph });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wm * k, hm * k).rotateY(Math.PI),   // facing into the room
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
  mesh.renderOrder = 3;
  mesh.visible = false;
  return { g: cv.getContext('2d'), W: pw, H: ph, tex, mesh };
}

// Draws the hand silhouette on an offscreen canvas, then samples its alpha channel on a jittered 10 px grid
// to produce a stippled dot-hand that blends visually with the particle wall.
function drawCta({ g, W, H, tex }) {
  const sh = Object.assign(document.createElement('canvas'), { width: W, height: H }), s = sh.getContext('2d');
  s.fillStyle = '#fff';
  const rr = (x, y, w, h) => { s.beginPath(); s.roundRect(x, y, w, h, w / 2); s.fill(); };
  rr(178, 196, 156, 150);                                                       // palm
  [[180, 96], [220, 72], [260, 82], [300, 114]].forEach(([x, top]) => rr(x, top, 34, 236 - top));   // fingers
  s.save(); s.translate(186, 304); s.rotate(-0.75); rr(-17, -112, 34, 124); s.restore();           // thumb
  const shape = s.getImageData(0, 0, W, H).data;
  g.fillStyle = INK;
  for (let y = 40, i = 0; y < 400; y += 10) for (let x = 120; x < 400; x += 10, i++) {
    const px = x + (hash(i) - 0.5) * 5, py = y + (hash(i + 0.5) - 0.5) * 5;
    if (shape[((py | 0) * W + (px | 0)) * 4 + 3] < 128) continue;
    g.globalAlpha = 0.55 + 0.45 * hash(i + 0.25);
    g.beginPath(); g.arc(px, py, 2.4, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  g.font = `600 21px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.letterSpacing = '3px';
  g.fillText('PUT YOUR HAND ON THE SCREEN', W / 2, 522);
  tex.needsUpdate = true;
}

// a soft dark patch behind it, so it reads on the bright cloud (as the cloud used to part for it)
function drawShade({ g, W, H, tex }) {
  const r = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
  r.addColorStop(0, 'rgba(0,0,0,0.85)'); r.addColorStop(0.55, 'rgba(0,0,0,0.7)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, W, H);
  tex.needsUpdate = true;
}

// a ring of dots that slowly widens around the hand, inviting the touch
function drawRing({ g, W, tex }) {
  g.fillStyle = INK;
  for (let i = 0; i < 40; i++) {
    const t = i / 40 * Math.PI * 2;
    g.beginPath(); g.arc(W / 2 + Math.cos(t) * 112, W / 2 + Math.sin(t) * 112, 2.6, 0, Math.PI * 2); g.fill();
  }
  tex.needsUpdate = true;
}

export function createTouchCall() {
  const shade = plane(1.1, 1.1, 128, 128), cta = plane(0.6, 0.68, 512, 582), ring = plane(0.55, 0.55, 256, 256);
  drawShade(shade); drawCta(cta); drawRing(ring);
  const show = (el, op) => { el.mesh.material.opacity = op; el.mesh.visible = op > 0.004; };
  let a = 0, x = 0;
  return {
    group: new THREE.Group().add(shade.mesh, cta.mesh, ring.mesh),
    // person: whoever is sensed in front of the wall (world position, null: nobody) · touched: a hand on it (0..1)
    update(dt, time, person, touched) {
      const want = person && touched < 0.05 ? 1 : 0;
      a += (want - a) * (1 - Math.exp(-dt * (want ? 1.5 : 4)));
      if (person) x += (clamp(person.x, -HW + 0.4 * k, HW - 0.4 * k) - x) * (a < 0.02 ? 1 : 1 - Math.exp(-dt * 2));
      // Three stacked planes with 2 mm Z offsets (shade behind ring behind dots) prevent z-fighting in stereo VR
      shade.mesh.position.set(x, CTA_Y + 0.02 * k, Z + 0.004 * k);
      show(shade, a);
      cta.mesh.position.set(x, CTA_Y, Z);
      show(cta, a * (0.82 + 0.18 * Math.sin(time * 1.7)));   // breathing
      const ph = time / 2.8 % 1;
      ring.mesh.position.set(x, CTA_Y + CTA_HAND, Z + 0.002 * k);
      ring.mesh.scale.setScalar(0.75 + 0.55 * ph);
      show(ring, a * 0.4 * Math.sin(Math.PI * ph));
    },
  };
}
