import * as THREE from 'three';
import { CFG } from './config.js';
import { camera, pickRay, ROOM, SURF, surfacePoint } from './room.js';
import { walkable } from './walk.js';
import { hands, player } from './state.js';
import { handModel } from './hand.js';

// ─── VR (WebXR, e.g. Quest 2 in the Quest Browser) ──────────────────────────
// Your head is the camera, your hands are the hands: each hand's pointing ray (the system's own, the same
// as in the Quest menus) goes through the same pick() as the mouse, and a pinch is a press. Pinch while
// pointing at the floor and let go to step there (the corridor is longer than any play area).
// With controllers they show as hands too: the trigger (or grip) is the press, the left stick walks and the
// right one turns in steps.
// The headset reports metres; the world is in CFG.unitsPerMetre. The eyes' positions are scaled instead of
// the camera (a scaled camera would put lights, fog and point sizes in the wrong units), the hands sit in a
// rig scaled by k (they're only meshes and rays).
const k = CFG.unitsPerMetre;

export function createXR(renderer, scene, { onStart, onEnd, onEnter }) {
  renderer.xr.enabled = true;
  renderer.xr.cameraAutoUpdate = false;   // placed by update(), once per frame
  renderer.xr.setFramebufferScaleFactor(CFG.xrScale);
  const rig = new THREE.Group();          // where the play area's floor origin stands in the corridor
  rig.scale.setScalar(k);
  scene.add(rig);

  const skin = new THREE.MeshStandardMaterial({ color: CFG.xrHand, roughness: 0.65, emissive: CFG.xrHand, emissiveIntensity: CFG.xrHandGlow });
  const line = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
  const inputs = [0, 1].map(i => {
    const ray = renderer.xr.getController(i), hand = renderer.xr.getHand(i);
    const beam = new THREE.Line(line, new THREE.LineBasicMaterial({ color: 0xece6d3, transparent: true, depthWrite: false }));
    ray.add(beam);
    rig.add(ray, hand);
    const x = { ray, hand, beam, down: false, sel: false, sq: false, was: false, step: false, source: null, turned: false };
    // pinch, or on a controller the trigger or the grip
    const press = () => { x.down = x.sel || x.sq; };
    ray.addEventListener('selectstart', () => { x.sel = true; press(); });
    ray.addEventListener('selectend', () => { x.sel = false; press(); });
    ray.addEventListener('squeezestart', () => { x.sq = true; press(); });
    ray.addEventListener('squeezeend', () => { x.sq = false; press(); });
    // a controller shows as a hand (life size), pointing along its ray with the fingertip at the ray's start
    x.glove = handModel(skin);
    x.glove.hand.scale.multiplyScalar(0.6);
    x.glove.hand.position.set(0, -0.02, 0.12);
    x.glove.hand.visible = false;
    ray.add(x.glove.hand);
    ray.addEventListener('connected', e => {
      x.source = e.data;
      x.glove.hand.scale.x = Math.abs(x.glove.hand.scale.x) * (e.data.handedness === 'left' ? -1 : 1);   // a left hand: mirrored
    });
    ray.addEventListener('disconnected', () => { x.source = null; });
    return x;
  });
  // where a pinch on the floor will take you
  const spot = new THREE.Mesh(new THREE.RingGeometry(0.22 * k, 0.28 * k, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xece6d3, transparent: true, opacity: 0.7, depthWrite: false }));
  spot.visible = false;
  scene.add(spot);

  // The card of an opened material: a small panel on the screen itself, beside the material (the page's
  // cards don't show in VR). On the portal it goes on the LED wall on the material's side.
  const CW = 0.6 * k, CH = 0.75 * k;   // its size (world units)
  const cards = [0, 1].map(() => {
    const cv = Object.assign(document.createElement('canvas'), { width: 512, height: 640 });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, toneMapped: false }));
    m.visible = false; m.renderOrder = 3;
    scene.add(m);
    return { cv, tex, m, fresh: true };
  });

  // The button: only where VR exists (a desktop browser gets nothing). Its click also starts the sound,
  // which needs a click on the page.
  navigator.xr?.isSessionSupported('immersive-vr').then(async ok => {
    if (!ok) return;
    const [{ VRButton }, { XRHandModelFactory }] = await Promise.all([
      import('three/addons/webxr/VRButton.js'), import('three/addons/webxr/XRHandModelFactory.js')]);
    const models = new XRHandModelFactory();
    // your own hand: a skinned hand model (the WebXR generic hand, from the CDN) that follows your joints
    for (const x of inputs) x.hand.add(x.model = models.createHandModel(x.hand, 'mesh'));
    const b = VRButton.createButton(renderer);
    b.addEventListener('click', () => { if (!renderer.xr.isPresenting) onEnter(); });
    document.body.appendChild(b);
    // Opened as the Quest app (manifest.webmanifest, display standalone): straight into VR. Tapping the app's
    // icon counts as the click a session needs; if it's refused anyway, the button is there.
    if (matchMedia('(display-mode: standalone)').matches || new URLSearchParams(location.search).has('app')) {
      onEnter();
      navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] })
        .then(s => renderer.xr.setSession(s)).catch(() => {});
    }
  }).catch(() => {});

  renderer.xr.addEventListener('sessionstart', () => {
    rig.position.set(player.pos.x, 0, player.pos.z);   // step in where you were, looking the same way
    rig.rotation.y = player.yaw;
    onStart();
  });
  renderer.xr.addEventListener('sessionend', () => {
    // back on the page: walk on from where you stood, looking where you looked, at eye height
    player.yaw = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y;
    player.pitch = 0; player.pos.y = CFG.eyeHeight * k; player.vel.set(0, 0, 0);
    spot.visible = false;
    cards.forEach(c => { c.m.visible = false; });
    onEnd();
  });

  const rigM = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), prev = new THREE.Vector3();
  const r = new THREE.Ray(), hit = new THREE.Vector3(), floor = new THREE.Vector3(), d = new THREE.Vector3();
  const aims = inputs.map(() => [null, false, Infinity]);
  const right = new THREE.Vector3(), back = new THREE.Vector3(), step = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const tipPos = inputs.map(() => new THREE.Vector3());
  return {
    get on() { return renderer.xr.isPresenting; },
    // the head this frame → the camera (both eyes), and the visitor's position (the wind, the portal)
    update(dt) {
      // the controllers: the left stick walks where you look (sliding along walls), the right one turns
      // around your head in xrTurn steps; each controller's hand presses while you press
      for (const x of inputs) {
        const s = x.source, gp = s?.gamepad;
        x.glove.hand.visible = !!s && !s.hand;
        if (!x.glove.hand.visible) continue;
        x.glove.pose(x.down ? 'press' : 'point', 1 - Math.exp(-dt * 12));
        const ax = gp?.axes[2] ?? 0, ay = gp?.axes[3] ?? 0, p = camera.position;
        if (s.handedness === 'left') {
          if (Math.hypot(ax, ay) < 0.15) continue;   // dead zone
          right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
          back.setFromMatrixColumn(camera.matrixWorld, 2).setY(0).normalize();
          step.copy(right).multiplyScalar(ax).addScaledVector(back, ay).clampLength(0, 1).multiplyScalar(CFG.xrWalkSpeed * k * dt);
          const sx = walkable(p.x + step.x, p.z) ? step.x : 0;   // one axis at a time: slide along a wall
          rig.position.x += sx;
          if (walkable(p.x + sx, p.z + step.z)) rig.position.z += step.z;
        } else {
          const t = Math.abs(ax) > 0.6 ? Math.sign(ax) : 0;
          if (t && !x.turned) {
            const a = -t * CFG.xrTurn * Math.PI / 180;
            rig.position.sub(p).applyAxisAngle(up, a).add(p);
            rig.rotation.y += a;
          }
          x.turned = t !== 0;
        }
      }
      // the hand model loads on first sight of a hand: give it the skin colour (a touch self-lit, the corridor is dark)
      for (const x of inputs) if (x.model && !x.skinned) {
        const m = x.model.getObjectByProperty('type', 'SkinnedMesh');
        if (m) { m.material = skin; x.skinned = true; }
      }
      rig.updateMatrixWorld(true);
      rigM.compose(rig.position, rig.quaternion, one);
      const cam = renderer.xr.getCamera();
      for (const c of [cam, ...cam.cameras]) {
        const e = c.matrix.elements;
        e[12] *= k; e[13] *= k; e[14] *= k;
        c.matrix.premultiply(rigM);
      }
      renderer.xr.updateCamera(camera);
      prev.copy(player.pos);
      player.pos.copy(camera.position);
      player.vel.subVectors(player.pos, prev).divideScalar(Math.max(dt, 1e-3)).clampLength(0, CFG.runSpeed * k);
    },
    // per hand: [the point on a screen it's on (null: none), pressing]
    aim() {
      let show = false;
      inputs.forEach((x, i) => {
        const a = aims[i];
        a[0] = null; a[1] = x.down; a[2] = Infinity;
        let len = 0.4 * k, onFloor = false;
        if (x.ray.visible) {
          r.origin.setFromMatrixPosition(x.ray.matrixWorld);
          r.direction.set(0, 0, -1).transformDirection(x.ray.matrixWorld);
          if (pickRay(r, CFG.hoverLift, hit) && r.origin.distanceTo(hit) < CFG.reach * k) {
            a[0] = hit.clone(); a[2] = len = r.origin.distanceTo(hit);
          } else if (r.direction.y < -0.05) {   // the floor
            const t = -r.origin.y / r.direction.y;
            floor.copy(r.origin).addScaledVector(r.direction, t);
            if (t < CFG.teleportReach * k && walkable(floor.x, floor.z)) { onFloor = true; len = t; }
          }
        }
        if (x.down && !x.was) x.step = onFloor;   // a pinch that starts on the floor is a step
        if (x.step && x.down && onFloor) { show = true; spot.position.copy(floor).setY(0.01 * k); }
        if (x.step && !x.down && x.was && onFloor) {   // let go: there
          d.subVectors(floor, camera.position).setY(0);
          rig.position.add(d); player.pos.add(d);
        }
        x.was = x.down;
        // the beam: as far as what it points at; brighter while pressing, filling up while holding to reveal
        x.beam.scale.z = len / k;
        x.beam.material.opacity = x.down ? 0.45 + 0.55 * Math.min(1, (hands[i].holdT ?? 0) / CFG.revealDwell) : 0.22;
      });
      spot.visible = show;
      return aims;
    },
    // per hand: where its index fingertip is (world units), null when not tracked (or a controller: it touches
    // with the trigger, see main.js). The touch wall (touchwall.js) is touched with this, not pointed at.
    tips() {
      return inputs.map((x, i) => {
        const j = x.hand.joints?.['index-finger-tip'];
        return j?.visible ? tipPos[i].setFromMatrixPosition(j.matrixWorld) : null;
      });
    },
    // c: null hides it; otherwise { image, cat, color, name, desc, partner, opens }
    card(i, c) {
      const { cv, tex, m } = cards[i];
      m.visible = !!c;
      if (!c) return;
      cards[i].fresh = true;
      const g = cv.getContext('2d'), W = cv.width, H = cv.height, P = 28;
      const draw = img => {
        g.clearRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,.92)';
        g.beginPath(); g.roundRect(0, 0, W, H, 20); g.fill();
        g.save(); g.beginPath(); g.roundRect(0, 0, W, 300, [20, 20, 0, 0]); g.clip();
        if (img) g.drawImage(img, 0, 0, W, 300);
        g.restore();
        g.fillStyle = c.color; g.font = '600 18px ui-sans-serif, Helvetica, Arial, sans-serif';
        g.fillText(c.cat.toUpperCase(), P, 340);
        g.fillStyle = '#23232b'; g.font = '600 32px ui-sans-serif, Helvetica, Arial, sans-serif';
        g.fillText(c.name, P, 382);
        g.fillStyle = '#4d433c'; g.font = '22px ui-sans-serif, Helvetica, Arial, sans-serif';
        let y = 422, ln = '';
        for (const w of c.desc.split(' ')) {   // wrap
          if (g.measureText(ln + w).width > W - 2 * P && ln) { g.fillText(ln, P, y); y += 30; ln = ''; }
          ln += w + ' ';
        }
        g.fillText(ln, P, y);
        g.fillStyle = '#8a7f77'; g.font = '19px ui-sans-serif, Helvetica, Arial, sans-serif';
        g.fillText(c.partner, P, H - P);
        g.textAlign = 'right'; g.fillText(c.opens, W - P, H - P); g.textAlign = 'start';
        tex.needsUpdate = true;
      };
      draw(null);
      const img = new Image();
      img.onload = () => draw(img);
      img.src = c.image;
    },
    // put a just-opened card on the surface of its material n (it stays there while open)
    placeCard(i, n) {
      const c = cards[i], m = c.m, clamp = THREE.MathUtils.clamp;
      if (!c.fresh) return;
      c.fresh = false;
      if (n.surf === SURF.arch) {   // the wall on the material's side, at chest height, within the portal's depth
        const { R, h, z, D } = ROOM.arch, s = Math.sign(n.pos.x) || 1;
        m.position.set(s * (R - 0.03 * k), clamp(1.4 * k, CH / 2, h - CH / 2), clamp(n.pos.z, z - D / 2 + CW / 2, z + D / 2 - CW / 2));
        m.lookAt(0, m.position.y, m.position.z);
        return;
      }
      // a flat screen: beside the material, on the side with room, kept on the screen
      const sf = n.surf, W = sf === SURF.endNear ? ROOM.endW : Infinity, Hs = sf === SURF.endNear ? ROOM.endH : ROOM.screen.y + ROOM.screen.h;
      const side = n.a + 0.15 * k + CW <= W ? 1 : -1;
      const a = clamp(n.a + side * (0.15 * k + CW / 2), CW / 2, W - CW / 2), b = clamp(n.b, CH / 2, Hs - CH / 2);
      surfacePoint(sf, a, b, 0.03 * k, m.position);
      m.lookAt(hit.copy(m.position).add(sf.n));
    },
  };
}
