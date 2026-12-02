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
5. **Honest content.** Placeholder text is marked as placeholder. The product photos are shown without names or claims.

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
- No bloom, no glow, no gradient soup. The only gradient is the page background behind the canvas.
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
- **Corridor web** (TVs): each material is a cloud, wider along the screen than up. A share of particles
  (`CFG.filamentShare`, 40%) forms filaments to the nearest material of *another* category, and they change
  colour along the way, so materials blend into each other.
- **Material wall** (interactive screen, portal): the product photos become particle clouds that drift,
  warp and cycle (`CFG.td`, as in the client's TouchDesigner project).
- **Sound per category:** its own note in the drone and its own bell (wood short and warm, metal long and
  bright, glass high), in `materials.js`.

## 5. Motion

| What | How it moves | Tuning |
|---|---|---|
| Corridor web, idle | Slow folds like fabric, light turbulence on top, a spring back home | `fold`, `foldSpeed`, `flow`, `homeK` |
| Walking past the TVs | A band where you are pushes the particles your way and carries them along, with a wake behind you | `wind*` |
| Material wall, idle | Blobs drift and warp; the photo changes every 20 s | `td.*` |
| Touch | The material under the hand gathers into its product formation (1.2 s); on release it dissolves (2.5 s) | `td.attack`, `td.release` |
| Camera between views | Eased, never cut | `updateView` |
| Theme / emergency | Eased fades (screens, lights) | `lights.js` |

Speeds are set so that nothing moves faster than a calm walk; the material wall's `response`/`damping` keep
its reaction soft.

## 6. Interaction patterns

- **Walk, don't click.** Desktop: click once to step in, W A S D to walk, the mouse looks around. VR: your
  own body, a pinch on the floor teleports, sticks on controllers.
- **Only the touch wall answers a hand**, and only from within 3 m (reach). From further away you can see it
  but not touch it, as with the real screen.
- **The invitation appears only for whoever stands there** (within 3 m): a hand made of dots, a slowly
  widening ring, one line. It fades as soon as a hand is on the wall.
- **The portal has no interaction**: it is only the particle system, as decided with the client.
- **Feedback:** the formation itself (visual) and the material's bell (sound). Never a popup.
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
| Add identity through shape, density, motion, sound | Add bloom, glow, flashing or decorative UI |
| Put new colours in `LC`/`THEMES`, new tuning in `CFG` | Hard-code colours or numbers in other files |
| Keep text small, in the space where possible | Add explanatory text panels in the demo |
| Mark placeholder content as placeholder | Show exhibitor names, products or claims as real |
| Check both themes and the emergency mode after a visual change | Change the TouchDesigner wall's look independently of the original |
