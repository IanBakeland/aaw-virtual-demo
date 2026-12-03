import * as THREE from 'three';
import { CFG } from '../config.js';
import { camera, pickRay } from '../scene/room.js';
import { walkable } from './walk.js';
import { player } from '../state.js';
import { handModel } from './hand.js';

// ─── VR (WebXR, e.g. Quest 2 in the Quest Browser) ──────────────────────────
// Your head is the camera, your hands are the hands: each hand's pointing ray (the system's own, the same
// as in the Quest menus) goes through the same pick() as the mouse, and a pinch is a press. Pinch while
// pointing at the floor and let go to step there (the corridor is longer than any play area).
// With controllers they show as hands too: the trigger (or grip) is the press, the left stick walks and the
// right one turns smoothly.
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
    const x = { ray, hand, beam, down: false, sel: false, sq: false, was: false, step: false, source: null, run: false };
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
        .then(s => renderer.xr.setSession(s)).catch(() => { });
    }
  }).catch(() => { });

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
      // the controllers: the left stick walks where you look (sliding along walls); clicking it in runs
      // (xrRunSpeed) until you let the stick go; the right one turns around your head, smoothly (xrTurn);
      // each controller's hand presses while you press
      for (const x of inputs) {
        const s = x.source, gp = s?.gamepad;
        x.glove.hand.visible = !!s && !s.hand;
        if (!x.glove.hand.visible) continue;
        x.glove.pose(x.down ? 'press' : 'point', 1 - Math.exp(-dt * 12));
        const ax = gp?.axes[2] ?? 0, ay = gp?.axes[3] ?? 0, p = camera.position;
        if (s.handedness === 'left') {
          if (gp?.buttons[3]?.pressed) x.run = true;   // the stick clicked in (xr-standard: button 3)
          if (Math.hypot(ax, ay) < 0.15) { x.run = false; continue; }   // dead zone: let go, back to walking
          right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
          back.setFromMatrixColumn(camera.matrixWorld, 2).setY(0).normalize();
          step.copy(right).multiplyScalar(ax).addScaledVector(back, ay).clampLength(0, 1).multiplyScalar((x.run ? CFG.xrRunSpeed : CFG.xrWalkSpeed) * k * dt);
          const sx = walkable(p.x + step.x, p.z) ? step.x : 0;   // one axis at a time: slide along a wall
          rig.position.x += sx;
          if (walkable(p.x + sx, p.z + step.z)) rig.position.z += step.z;
        } else {
          if (Math.abs(ax) < 0.15) continue;   // dead zone
          // Quadratic curve (-ax * |ax|) gives fine control near centre and full speed at the edge.
          // Pivot the rig around the player's actual head position `p` (not rig origin) so you turn in place.
          const a = -ax * Math.abs(ax) * CFG.xrTurn * Math.PI / 180 * dt;
          rig.position.sub(p).applyAxisAngle(up, a).add(p);
          rig.rotation.y += a;
        }
      }
      // the hand model loads on first sight of a hand: give it the skin colour (a touch self-lit, the corridor is dark)
      for (const x of inputs) if (x.model && !x.skinned) {
        const m = x.model.getObjectByProperty('type', 'SkinnedMesh');
        if (m) { m.material = skin; x.skinned = true; }
      }
      // Scale only the translation components (matrix indices 12, 13, 14) of the head and both stereo eye cameras
      // from WebXR metres to world units (`k`). Scaling the full camera matrix would distort fog, lights, and point sizes.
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
        // Latch teleport intent only when a pinch begins on the floor, so releasing a pinch that started
        // on a screen or in mid-air never teleports you by accident.
        if (x.down && !x.was) x.step = onFloor;
        if (x.step && x.down && onFloor) { show = true; spot.position.copy(floor).setY(0.01 * k); }
        if (x.step && !x.down && x.was && onFloor) {   // shift rig by the horizontal delta from head to floor spot
          d.subVectors(floor, camera.position).setY(0);
          rig.position.add(d); player.pos.add(d);
        }
        x.was = x.down;
        // the beam: as far as what it points at; brighter while pressing
        x.beam.scale.z = len / k;
        x.beam.material.opacity = x.down ? 0.7 : 0.22;
      });
      spot.visible = show;
      return aims;
    },
    // per hand: where its index fingertip is (world units), null when not tracked (or a controller: it touches
    // with the trigger, see main.js). The touch wall (the material wall, wall.js) is touched with this, not pointed at.
    tips() {
      return inputs.map((x, i) => {
        const j = x.hand.joints?.['index-finger-tip'];
        return j?.visible ? tipPos[i].setFromMatrixPosition(j.matrixWorld) : null;
      });
    },
  };
}
