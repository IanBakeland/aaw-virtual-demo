# DESIGN.md: the Data Web's design language

How the demo looks, moves and responds, so that changes stay consistent with it. The values live in code:
colours in `js/materials.js` (`LC`, per category) and `js/config.js` (`THEMES`), UI styles in `css/style.css`.
This file explains them; it doesn't duplicate every number.

## 1. Principles

1. **The particles are the interface.** The space is dark and quiet; light and meaning come from the screens.
   Surfaces stay near-invisible: black curtains, matte concrete.
2. **Calm, not spectacle.** It is a corridor people walk through on the way to something else. Motion is slow
   (folding fabric, drifting dust), and nothing flashes, pops or demands attention.
3. **Reaction you cause yourself.** Walking past sweeps the particles along with you. Touching the wall
   gathers a material under your hand. The feedback is physical, not a UI widget.
4. **It must look good idle.** With nobody there, it is still a living image.
5. **Honest content.** Placeholder text is marked as placeholder. The particle wall's library (photos, product names) is shown as in TouchWall, never with claims.

## 2. Colour

**Palette:** *Les Couleurs Le Corbusier* (`LC` in `materials.js`). The hex values are estimated from photos
and are to be replaced by the official values. Each of the 7 material categories has one colour per theme:

| Category | Dark theme | Light theme |
|---|---|---|
| Stone & Ceramics | ombre naturelle claire `#a39c94` | ombre naturelle 31 `#4a463f` |
| Wood | orange vif `#c4391c` | orange vif |
| Metal | bleu céruléen 31 `#1f6a8e` | bleu outremer foncé `#1c2556` |
| Glass & Light | blanc ivoire `#ece6d3` | bleu céruléen 31 |
| Textile & Acoustics | rouge vermillon 31 `#a8172a` | rouge vermillon 31 |
| Bio-based | vert olive vif `#8f8f1a` | vert olive vif |
| Surfaces & Tech | bleu outremer 59 `#1f3fbf` | bleu outremer 59 |

**Themes** (`THEMES` in `config.js`; **T** toggles):

| | Dark (default): *noir d'ivoire* | Light: *blanc ivoire* |
|---|---|---|
| Background | `#141418` → `#2c2c34` | `#ddd5c0` → `#f4efe0` |
| Text | `#ece6d3` · secondary `#9b968a` | `#23232b` · secondary `#7a6f67` |
| Error message (`#msg`) | `#e8936b` (5.8:1) | `#a0461c` (5.4:1) |

The dark theme follows A@W's black-and-white identity and matches the real corridor (black curtains).

**Rules**
- One colour per category per theme. Categories are also told apart by shape, density and motion (§4), never
  by colour alone.
- Particles are *not* tone-mapped: their colours stay exactly as chosen. The room (walls, floor, halls) is
  tone-mapped (ACES) so its highlights roll off softly.
- No gradient soup; the only gradient is the page background behind the canvas. Bloom and glow only inside the
  particle wall, as TouchWall has them (its own image), never on the room or the UI.
- The screens light the room in their own average colour (`lights.js`), so the corridor takes on the colour of what it shows.

## 3. Typography and UI

There is almost no UI on purpose.

| Element | Where | Style |
|---|---|---|
| View label | bottom left | 11 px, uppercase, letter-spacing .12em, secondary colour |
| Hint | bottom centre | 13 px, letter-spacing .03em, secondary colour, fades over 1.5 s; one line, gone once you walk |
| Message (`#msg`) | top left | 12 px, max 360 px wide, `role="alert"`; only for problems (no WebGL 2, code can't load, audio blocked) |
| Stats panel | top left, behind **I** | 11 px monospace, translucent panel; developer-only |
| Touch call | on the interactive screen itself | "PUT YOUR HAND ON THE SCREEN": 600 weight, uppercase, ivory `#ece6d3` on the black screen |

**Font:** the system UI font (`ui-sans-serif, -apple-system, "Helvetica Neue", Arial`). There are no web
fonts, so nothing has to load.

**Rules**
- Labels are small and purposeful. There are no explanatory paragraphs, emoji or decorative UI in the demo.
- Presentation mode is the default. Stats and the hand reach rings only appear behind **I**.
- Text that belongs in the space (the touch call) is drawn *in* the space, on the wall, so it works the same in VR.

## 4. Particles: identity per category

A category is recognisable even in greyscale:
- **Particle wall** (TVs, interactive screen, portal): TouchWall's particle system. The product photos become
  particle clouds that drift, warp and cycle; product names glide through; a touched material is built from
  particles in relief, its name hidden in it (`CFG.tw`, as in TouchWall). The TVs show it as one strip with
  smaller forms; the portal with TouchWall's portal values (`CFG.walls`).
- **Sound per category:** its own note in the drone and its own bell (wood short and warm, metal long and
  bright, glass high), in `materials.js`.

## 5. Motion

| What | How it moves | Tuning |
|---|---|---|
| Particle wall, idle | Blobs drift and warp; each changes photo every 12 s; names glide through | `tw.field`, `tw.concepts` |
| Walking past the TVs | You are a weak touch on them: the particles part around you and follow | `wind*` |
| Touch | The material under the hand is built from particles (2 s); two hands' materials get a bridge; on release it dissolves (4.5 s) | `tw.reveal`, `tw.connect`, `tw.touch` |
| Camera between views | Eased, never cut | `updateView` |
| Theme / emergency | Eased fades (screens, lights) | `lights.js` |

Speeds are set so that nothing moves faster than a calm walk; the particle wall's `response`/`damping` keep
its reaction soft.

## 6. Interaction patterns

- **Walk, don't click.** Desktop: click once to step in, W A S D to walk, the mouse looks around. VR: your
  own body, a pinch on the floor teleports, sticks on controllers.
- **Only the touch wall answers a hand**, and only from within 3 m (reach). From further away you can see it
  but not touch it, as with the real screen.
- **The invitation appears only for whoever stands there** (within 3 m): a hand made of dots, a slowly
  widening ring, one line. It fades as soon as a hand is on the wall.
- **The portal has no interaction**: it is only the particle system, as decided with the client.
- **Feedback:** the material built at the hand (visual) and the material's bell (sound). Never a popup.
- **Emergency (E):** white light, screens dimmed, sound off, label "exits free". The installation steps aside.

## 7. Accessibility

- Nothing depends on sound: sound is off until **N** and every interaction is visual.
- Nothing depends on colour alone (§4).
- Keyboard only: walking, every view (**V**), theme, sound and emergency work without a mouse. Pressing the
  touch wall needs a pointer or a hand.
- Problems are announced in `#msg` (`role="alert"`). The canvas has an `aria-label`. The message contrast is
  ≥ 4.5:1 in both themes.
- Motion is slow and continuous: no flashing (photosensitivity), no sudden camera moves.
- Not covered: a screen reader can't experience the 3D scene; there is no reduced-motion setting yet.

## 8. Do and don't

| Do | Don't |
|---|---|
| Add identity through shape, density, motion, sound | Add bloom or glow outside the particle wall, flashing or decorative UI |
| Put new colours in `LC`/`THEMES`, new tuning in `CFG` | Hard-code colours or numbers in other files |
| Keep text small, in the space where possible | Add explanatory text panels in the demo |
| Mark placeholder content as placeholder | Invent exhibitors, products or claims |
| Check both themes and the emergency mode after a visual change | Change the particle wall's look independently of TouchWall |
