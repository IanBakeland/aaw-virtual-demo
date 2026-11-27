import * as THREE from 'three';
import { CFG, THEMES } from './config.js';
import { CATEGORIES, PARTNER } from './materials.js';
import { ROOM, SURF } from './room.js';
import { nodes, hands } from './state.js';
import { swatch } from './swatch.js';
import { clamp } from './utils.js';

// ─── The interactive screen as a touch wall ─────────────────────────────────
// No gestures from afar: it senses whoever stands in front of it (senseDist) and answers only a real touch.
//  · someone sensed: the cloud parts in front of them and a hand made of dots asks them to touch the screen
//  · a touch: material cards (the materials around the hand) and the category filters appear around it
//  · hand off, or walking along the wall: everything stays where it is while someone is sensed
//  · a filter: the cards show that category (several: taken in turn, the first chosen first);
//    a card: information on the material and its stand; tapped, it stands out and its material glows
//  · nobody sensed: they stay touchLinger s, then fade out softly
// Everything is drawn on the wall itself (canvas textures on planes), so it works the same in VR.
// Layout in metres from the anchor (where it was touched), x as the visitor sees it (+ = their right = world -x).
const k = CFG.unitsPerMetre, HW = ROOM.endW / 2, Z = ROOM.zEnd - 0.02 * k;   // 2 cm in front of the wall
const CARD = [0.22, 0.29], CHIP = [0.16, 0.046], CTA = [0.6, 0.68];
const CARD_Y = 0.19, CHIP_Y = -0.1, CARD_DX = 0.25, CHIP_DX = 0.17, PANEL_HW = 0.62;
const CTA_Y = 1.35 * k, CTA_HAND = 0.071 * k;   // the call's height; its hand sits this far above its centre
const FONT = 'ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif';
const hash = i => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };   // fixed jitter (not the seeded stream)
const ink = () => `rgb(${THEMES[CFG.theme].ink})`, paper = () => CFG.theme === 'dark' ? '#18181e' : '#f4efe0';

function plane(group, wm, hm, pw, ph) {
  const cv = Object.assign(document.createElement('canvas'), { width: pw, height: ph });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wm * k, hm * k).rotateY(Math.PI),   // facing into the room
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
  mesh.renderOrder = 3;
  mesh.visible = false;
  group.add(mesh);
  return { g: cv.getContext('2d'), W: pw, H: ph, tex, mesh, w: wm, h: hm, a: 0, key: null };
}

// ─── Drawing ────────────────────────────────────────────────────────────────
const imgs = new Map();
function drawCard(el, n, focus) {
  const { g, W, H } = el, P = 22, c = CATEGORIES[n.cat], url = n.image || swatch(n);
  let im = imgs.get(url);
  if (!im) { im = new Image(); im.src = url; imgs.set(url, im); }
  if (!im.complete) im.addEventListener('load', () => { if (el.key === n) drawCard(el, n, el.focus); }, { once: true });
  g.clearRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 16);
  g.fillStyle = '#ece6d3'; g.fill();   // blanc ivoire
  g.clip();
  if (im.complete && im.naturalWidth) g.drawImage(im, 0, 0, W, 190);
  g.restore();
  if (focus) {
    g.lineWidth = 7; g.strokeStyle = c.colors.light;
    g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 16); g.stroke();
  }
  g.textBaseline = 'alphabetic';
  g.fillStyle = c.colors.light; g.font = `600 15px ${FONT}`;
  g.fillText(c.name.toUpperCase(), P, 222);
  g.fillStyle = '#23232b'; g.font = `600 26px ${FONT}`;
  g.fillText(n.name, P, 256);
  g.fillStyle = '#4d433c'; g.font = `17px ${FONT}`;
  const lines = [];
  let ln = '';
  for (const w of n.desc.split(' ')) {   // wrap, at most 5 lines
    if (g.measureText(ln + w).width > W - 2 * P && ln) { lines.push(ln); ln = ''; }
    ln += w + ' ';
  }
  lines.push(ln);
  lines.slice(0, 5).forEach((l, i) => g.fillText(i === 4 && lines.length > 5 ? l.trim() + '…' : l, P, 286 + i * 23));
  // where to find it: a band in its colour with the stand number, and the partner
  g.fillStyle = c.colors.light;
  g.beginPath(); g.roundRect(4, H - 58, W - 8, 54, [0, 0, 16, 16]); g.fill();
  g.fillStyle = '#ece6d3'; g.font = `600 13px ${FONT}`; g.letterSpacing = '2px';
  g.fillText('STAND', P, H - 25);
  g.font = `600 24px ${FONT}`; g.letterSpacing = '0px';
  g.fillText(n.stand, P + 62, H - 24);
  g.font = `14px ${FONT}`; g.textAlign = 'right';
  g.fillText(PARTNER, W - P, H - 25);
  g.textAlign = 'start';
  el.tex.needsUpdate = true;
}

function drawChip(el, ci, on) {
  const { g, W, H } = el, c = CATEGORIES[ci];
  g.clearRect(0, 0, W, H);
  g.beginPath(); g.roundRect(3, 3, W - 6, H - 6, (H - 6) / 2);
  g.globalAlpha = on ? 1 : 0.8; g.fillStyle = on ? ink() : paper(); g.fill();
  if (!on) { g.globalAlpha = 0.6; g.lineWidth = 2; g.strokeStyle = ink(); g.stroke(); }
  g.globalAlpha = 1;
  // the category's own colour, as it shows on this background
  g.fillStyle = c.colors[(CFG.theme === 'dark') !== on ? 'dark' : 'light'];
  g.beginPath(); g.arc(25, H / 2, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = on ? paper() : ink(); g.textBaseline = 'middle';
  let size = 19;
  do g.font = `600 ${size}px ${FONT}`; while (g.measureText(c.name).width > W - 54 && --size > 12);
  g.fillText(c.name, 41, H / 2 + 1);
  el.tex.needsUpdate = true;
}

// the call: a hand made of dots (like the particles), and one line under it
function drawCta(el) {
  const { g, W, H } = el, sh = document.createElement('canvas');
  sh.width = W; sh.height = H;
  const s = sh.getContext('2d');
  s.fillStyle = '#fff';
  const rr = (x, y, w, h) => { s.beginPath(); s.roundRect(x, y, w, h, w / 2); s.fill(); };
  rr(178, 196, 156, 150);                                                       // palm
  [[180, 96], [220, 72], [260, 82], [300, 114]].forEach(([x, top]) => rr(x, top, 34, 236 - top));   // fingers
  s.save(); s.translate(186, 304); s.rotate(-0.75); rr(-17, -112, 34, 124); s.restore();           // thumb
  const shape = s.getImageData(0, 0, W, H).data;
  g.clearRect(0, 0, W, H);
  g.fillStyle = ink();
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
  g.letterSpacing = '0px'; g.textAlign = 'start';
  el.tex.needsUpdate = true;
}

// a ring of dots that slowly widens around the hand, inviting the touch
function drawRing(el) {
  const { g, W } = el;
  g.clearRect(0, 0, W, W);
  g.fillStyle = ink();
  for (let i = 0; i < 40; i++) {
    const t = i / 40 * Math.PI * 2;
    g.beginPath(); g.arc(W / 2 + Math.cos(t) * 112, W / 2 + Math.sin(t) * 112, 2.6, 0, Math.PI * 2); g.fill();
  }
  el.tex.needsUpdate = true;
}

// ─── The wall ───────────────────────────────────────────────────────────────
// onOpen(n, p): cards appear (n: the nearest material) · onPick(n): a card tapped · onFilter(cat, p): a filter tapped
export function createTouchWall({ onOpen, onPick, onFilter }) {
  const group = new THREE.Group();
  const wallNodes = nodes.filter(n => n.surf === SURF.endNear);
  const nc = CFG.touchCards;
  const cards = Array.from({ length: nc }, (_, i) => Object.assign(plane(group, ...CARD, 384, 506),
    { lx: (i - (nc - 1) / 2) * CARD_DX, ly: CARD_Y + (hash(i + 1) - 0.5) * 0.03, delay: 0.1 + i * 0.08, focus: false }));
  const chips = CATEGORIES.map((c, ci) => Object.assign(plane(group, ...CHIP, 224, 64),
    { lx: (ci - (CATEGORIES.length - 1) / 2) * CHIP_DX, ly: CHIP_Y, delay: 0.4 + ci * 0.05, ci, on: null }));
  const cta = plane(group, ...CTA, 512, 582), ring = plane(group, 0.55, 0.55, 256, 256);
  drawCta(cta); drawRing(ring);

  const S = { live: false, open: 0, t0: 0, seen: -Infinity, focus: null, filters: new Set(),
    anchor: new THREE.Vector2(), goal: new THREE.Vector2(), ctaX: 0, ctaA: 0 };
  const uniforms = { uClear: { value: new THREE.Vector4() }, uClearR: { value: new THREE.Vector2(1, 1) } };
  const clearTo = new THREE.Vector4(), clearRTo = new THREE.Vector2();
  const was = hands.map(() => false);

  // the materials for the cards: nearest the anchor; with filters, those categories in turn
  function choose() {
    const d = n => Math.hypot(n.pos.x - S.anchor.x, (n.pos.y - S.anchor.y) * 0.6);
    const near = [...wallNodes].sort((a, b) => d(a) - d(b));
    if (!S.filters.size) return near.slice(0, nc);
    const per = [...S.filters].map(ci => near.filter(n => n.cat === ci)), out = [];
    for (let r = 0; out.length < nc && per.some(l => l[r]); r++)
      for (const l of per) if (l[r] && out.length < nc) out.push(l[r]);
    return out;
  }

  function touchAt(p, time) {
    if (S.live && S.open > 0.5) {
      const lx = (S.anchor.x - p.x) / k, ly = (p.y - S.anchor.y) / k;
      const hit = el => el.key != null && el.a > 0.5 && Math.abs(lx - el.lx) < el.w / 2 + 0.01 && Math.abs(ly - el.ly) < el.h / 2 + 0.01;
      const chip = chips.find(hit), card = cards.find(hit);
      if (chip) {
        if (!S.filters.delete(chip.ci)) S.filters.add(chip.ci);
        S.focus = null;
        onFilter(chip.ci, p);
        return;
      }
      if (card) {
        S.focus = S.focus === card.key ? null : card.key;
        if (S.focus) onPick(S.focus);
        return;
      }
      if (Math.abs(lx) < PANEL_HW && Math.abs(ly - 0.05) < 0.42) return;   // between them: nothing
    }
    // somewhere else on the wall: open here, or, already open, glide over to the hand (filters kept)
    S.goal.set(clamp(p.x, -HW + PANEL_HW * k, HW - PANEL_HW * k), clamp(p.y, 0.6 * k, ROOM.endH - 0.36 * k));
    if (!S.live || S.open < 0.05) {
      S.anchor.copy(S.goal);
      S.t0 = time;
      for (const el of [...cards, ...chips]) el.a = 0;   // build up again, one after the other
    }
    S.live = true;
    onOpen(choose()[0], p);
  }

  // content: key (null = hidden), redrawn while invisible; vis: its turn to show
  function step(el, key, draw, dt, vis) {
    if (el.key !== key) {
      el.a = Math.max(0, el.a - dt / 0.25);
      if (el.a === 0) { el.key = key; if (key != null) draw(); }
    } else el.a += ((key != null && vis ? 1 : 0) - el.a) * (1 - Math.exp(-dt * 6));
  }
  function show(el, op) { el.mesh.material.opacity = op; el.mesh.visible = op > 0.004; }

  return {
    group, uniforms,
    // person: whoever is sensed in front of the wall (world position, null: nobody)
    update(dt, time, person) {
      if (person) S.seen = time;
      let touching = false;
      hands.forEach((h, i) => {
        const on = h.active && h.pinchT > 0.5 && h.target.z > ROOM.front + 0.5;   // pressing on this wall
        if (on && !was[i]) touchAt(h.target, time);
        was[i] = on;
        touching ||= on;
      });
      if (touching) S.seen = time;
      if (S.live && time - S.seen > CFG.touchLinger) S.live = false;   // nobody for a while: let go
      S.open = S.live ? S.open + (1 - S.open) * (1 - Math.exp(-dt * 5)) : Math.max(0, S.open - dt / CFG.touchFade);
      if (!S.live && S.open === 0) { S.filters.clear(); S.focus = null; }
      S.anchor.lerp(S.goal, 1 - Math.exp(-dt * 3));

      // cards and filters
      const list = S.open > 0 ? choose() : [], t = time - S.t0;
      cards.forEach((el, i) => {
        step(el, list[i] ?? null, () => { el.focus = S.focus === el.key; drawCard(el, el.key, el.focus); }, dt, t > el.delay);
        if (el.key && el.focus !== (S.focus === el.key)) { el.focus = !el.focus; drawCard(el, el.key, el.focus); }
        const lift = (1 - el.a) * 0.02;   // rising into place
        el.mesh.position.set(S.anchor.x - el.lx * k, S.anchor.y + (el.ly - lift) * k, Z);
        el.mesh.scale.setScalar(el.mesh.scale.x + ((el.focus ? 1.06 : 1) - el.mesh.scale.x) * Math.min(1, dt * 8));
        show(el, el.a * S.open);
      });
      chips.forEach(el => {
        step(el, el.ci, () => {}, dt, t > el.delay);
        const on = S.filters.has(el.ci);
        if (el.on !== on) { el.on = on; drawChip(el, el.ci, on); }
        el.mesh.position.set(S.anchor.x - el.lx * k, S.anchor.y + (el.ly - (1 - el.a) * 0.015) * k, Z);
        show(el, el.a * S.open);
      });

      // the call to touch: in front of whoever is sensed, while nothing is open
      const want = person && !touching && S.open < 0.3 ? 1 : 0;
      S.ctaA += (want - S.ctaA) * (1 - Math.exp(-dt * (want ? 1.5 : 4)));
      if (person) S.ctaX += (clamp(person.x, -HW + 0.4 * k, HW - 0.4 * k) - S.ctaX) * (S.ctaA < 0.02 ? 1 : 1 - Math.exp(-dt * 2));
      cta.mesh.position.set(S.ctaX, CTA_Y, Z);
      show(cta, S.ctaA * (0.82 + 0.18 * Math.sin(time * 1.7)));   // breathing
      const ph = time / 2.8 % 1;
      ring.mesh.position.set(S.ctaX, CTA_Y + CTA_HAND, Z + 0.002 * k);
      ring.mesh.scale.setScalar(0.75 + 0.55 * ph);
      show(ring, S.ctaA * 0.4 * Math.sin(Math.PI * ph));

      // the cloud makes room: around the cards and filters, or around the call
      if (S.open > 0.01) { clearTo.set(S.anchor.x, S.anchor.y + 0.05 * k, S.open, 0); clearRTo.set(0.7 * k, 0.42 * k); }
      else { clearTo.set(S.ctaX, CTA_Y - 0.02 * k, S.ctaA, 0); clearRTo.set(0.42 * k, 0.5 * k); }   // the hand and the line under it
      const f = 1 - Math.exp(-dt * 3);
      uniforms.uClear.value.lerp(clearTo, f);
      uniforms.uClearR.value.lerp(clearRTo, f);
    },
    // how much a material glows: the chosen card's fully, the filtered categories' softly
    glow(n) {
      if (n.surf !== SURF.endNear || S.open < 0.01) return 0;
      return S.open * (S.focus === n ? 1 : S.filters.has(n.cat) ? 0.45 : 0);
    },
    retheme() { drawCta(cta); drawRing(ring); chips.forEach(el => { el.on = null; }); cards.forEach(el => { el.key = null; }); },
    reset() { S.live = false; S.filters.clear(); S.focus = null; },
  };
}
