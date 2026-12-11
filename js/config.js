// ─── Tuning ─────────────────────────────────────────────────────────────────
const params = new URLSearchParams(location.search);
// a standalone headset (Quest Browser, or ?vr to try it on a laptop): fewer particles and lights (VR ? … below)
const VR = params.has('vr') || /OculusBrowser/.test(navigator.userAgent);
export const CFG = {
  vr: VR,
  seed: 7,
  // room: the black corridor (see room.js), in metres
  gap: 4,               // distance between the walls
  wallL: 40, wallH: 5,  // corridor length and height (height estimated from the site photo): the portal and the interactive screen stand in the halls beyond its ends (portalGap, endGap)
  entranceW: 2.5, entranceL: 6,   // side corridor joining the middle of Wall 1: width, length (plain walls)
  exitW: 2, doorH: 2.4, // emergency exit opposite the entrance (in Wall 2), behind a strip curtain: always free
  freeEnd: 3, freeMid: 1.5,   // kept free for the emergency routes: at both corridor ends, and around the entrance and exit
  // as on site: black velvet curtains on the walls, a skylight down the middle of the roof, matte concrete
  curtainFold: 0.32, curtainDepth: 0.12,    // width and depth of a fold
  skylightW: 1.8, skylightRise: 0.6,        // the barrel-vault skylight: width, how high it arches
  skylightCovered: true,                    // blacked out for the event: the corridor itself is dark
  daylight: 1.1,                            // daylight falling through it when it isn't covered
  houseLights: 0,                           // the tube lights during the event (share of ceilingIntensity): off; on in an emergency
  jointEvery: 6,                            // metres between the saw-cut joints across the floor
  zebraStripe: 0.5, zebraWidth: 2,          // the zebra crossing down the whole corridor: stripe width (= gap), width across
  // the screens in the corridor: four 85" TVs on Wall 2 (the exit wall), a pair side by side in each half, a mirror the same size opposite each
  screenW: 1.88, screenH: 1.06, screenY: 0.95,   // width, height (85" 16:9), bottom edge above the floor (centre at about 1.5 m)
  screenGap: 0.1,                                // between the two TVs of a pair: their frames touch
  mirrorDim: 0.85,                          // how bright the screens look in the mirrors
  foilDim: 0.6,                             // how bright the portal's LED walls look in its foil ceiling (foil reflects less than glass)
  // the portal at one end (client meeting 02): a box tunnel of Matrix frames, LED walls left and right, a
  // reflective foil as its ceiling. No interaction: only the particle system.
  portalW: 3, portalH: 2.5, portalDepth: 3, portalFrame: 0.12,   // inside width (not decided yet: 3 m assumed), height, depth, frame
  portalMouth: [0.9, 0.5, 0.2],   // its way in and out at both ends: a front reaching this far beside and above the tunnel, this thick (m)
  portalLine: 0.035,              // the white light line framing each opening and crossing the floor under it (m)
  // white LED lines in the floor along both sides of the zebra crossing (leds.js)
  ledInset: 0.3,              // metres between the zebra crossing's edge and the lines
  ledBreak: 2.5,              // metres: the gap in the line on the entrance side (its width), so the way in stays open
  ledGlow: 0.5,         // brightness of the white
  ledCore: 1.2,         // brightness of a line itself
  ledPool: 0.35, ledPoolW: 1.2,   // the pool of light on the floor around each line: strength, width (m)
  ledLightEvery: VR ? 20 : 2.5, ledLight: VR ? 2.2 : 0.8, ledLightRange: VR ? 12 : 4,   // real light from the lines along the whole corridor: every so many m, intensity, range (m)
  // light thrown into the corridor by the screens and the portal, and bounced back off the floor
  screenLight: VR ? 0 : 4,   // each screen: an area light the size of the screen, in the colour it shows (0: none, VR)
  portalLight: 5, portalRange: 6,   // the portal: a light inside the tunnel (range in m)
  bounce: 0.9,          // light bouncing off the lit floor: lifts the curtains and the ceiling a little
  hallLight: '#fff0d6',   // the halls' light: a warm white (multiplies every lit surface there)
  hallH: 12,           // the exhibition halls at both ends (halls.js): height to the ceiling
  hallDim: 0.45,       // how dark the halls are (share of full light): a dark fair, but not as dark as the corridor;
                       // lamps, globes and the stands' lit interiors stay bright
  // as on the fair's floor plan: the interactive screen (7 × 3 m) against the stands in Hall North, the portal between
  // the green zones in Hall South; distance beyond the corridor's end (m)
  endGap: 9.4, portalGap: 28.3, endWallW: 7, endWallH: 3,
  unitsPerMetre: 2,     // world units per metre (particle tuning below is in world units)
  fov: 55,              // vertical field of view (degrees)
  near: 0.125,          // metres: the camera's near plane (larger = more precise depth far off, the halls; < bodyRadius)
  fitMargin: 1.06,      // breathing room around the room when fitting the camera
  hoverLift: 0.3,       // mouse/hand sits this far off the surface it points at
  // walking through the space in first person (walk.js), in metres unless noted
  eyeHeight: 1.65,
  walkSpeed: 2.5, runSpeed: 15,  // m/s (Shift = run: fast, to cross the halls)
  jumpHeight: 0.5, gravity: 9.8, // Space jumps: metres up, m/s²
  bodyRadius: 0.35,     // how close you can get to a wall
  reach: 3.2,           // how far your hand reaches: further away the walls can be seen, not touched
  lookSpeed: 0.0022,    // radians per pixel of mouse movement
  lookSmooth: 18,       // how fast the eyes catch up with the mouse (per second): higher = snappier, lower = smoother
  // VR (xr.js): the headset's render resolution (1 = the browser's default; lower = faster, blurrier),
  // how far a pinch on the floor can take you (m)
  xrScale: 1, teleportReach: 8,
  xrWalkSpeed: 5, xrRunSpeed: 12, xrTurn: 90,   // VR controllers: left stick walks, clicked in runs (m/s); right stick turns smoothly (degrees per second, full push)
  xrHand: '#f1d3bf', xrHandGlow: 0.18,   // your hand in VR: skin colour, how much it lights itself in the dark corridor
  // walking past the TVs sweeps their particles along with you: you are a weak touch on them (TouchWall's hand
  // wake) at the spot along the TVs where you are, as strong as windK, fading over windReach metres away from the
  // wall. Below windFrom m/s you stand (no wake)
  windK: 0.6, windReach: 3, windFrom: 0.1,
  // the room's surfaces and light (surfaces.js, room.js)
  wallTile: 2.4, floorTile: 3.1,   // metres per texture tile (detail); the colour variation repeats ~4× wider
  beamEvery: 6,         // metres between the beams under the corridor ceiling
  ambient: VR ? 0.4 : 0.22,        // soft fill light: low, the corridor is dark (the screens, the portal and the LED lines light it); ×3 in an emergency
  lightEvery: 3,        // metres between the recessed ceiling lights (one row down the middle)
  ceilingLights: VR ? 2 : 6, ceilingIntensity: 60, ceilingRange: 8,   // the lit ones: those around where you look (range in metres)
  ceilingCone: 1.05,    // half-angle of their soft cone (radians)
  maxPixelRatio: 1.5,   // render resolution cap on high-DPI screens: the lit room is fill-heavy (2× ≈ 15% slower)
  exposure: 1.25,       // tone mapping (ACES) of the room's materials; the particles keep their own colours
  // hands (only on the touch wall)
  handRadius: 1.3,      // world units: the ring drawn around a hand (I)
  handSmooth: 0.45,
  // the interactive screen is a touch wall: it reacts only to a real touch (metres)
  senseDist: 3,         // someone this close in front of it is sensed: the call to touch it appears in front of them
  touchReach: 3,        // walking: your hand reaches the wall from this far (eye to the spot touched); further away it's only seen
  // the particle wall (wall.js): TouchWall's particle system (a port of the designer's TouchDesigner project
  // Particle_Web_Final.toe) on the interactive screen (touched), the portal's LED walls and the four corridor TVs
  // (only the particles). Its own units: metres. Particles per wall = size² (TouchWall: 400 000 web + 480 000
  // material); ?wn= sets the interactive screen's web, the others scale with it (?wn=256 for slower machines)
  wallSize: +params.get('wn') || (VR ? 128 : 512),
  walls: {   // per wall: web and material particles (share of wallSize), image width (px), its own TouchWall values
    touch: { web: 1, reveal: 0.875, res: VR ? 768 : 1280 },
    portal: { web: 0.875, reveal: 0, res: VR ? 768 : 1280,   // TouchWall's portal values (its config.portal)
      tw: { field: { seed: 11 }, reveal: { size: 0.8, hands: 6 }, concepts: { textHeight: 0.14 } } },
    corridor: { web: 0.75, reveal: 0, res: VR ? 1024 : 2560,  // the four TVs side by side, 7.5 × 1.06 m: smaller forms and words
      tw: { field: { seed: 7, blobs: 8, blobSizeMin: 0.6, blobSizeMax: 0.85, drift: 0.3 }, reveal: { size: 0.8 },
        concepts: { textHeight: 0.12 } } },
  },
  photoRes: VR ? 256 : 512,      // the library's photos and cut-outs (px; TouchWall 512), its volume maps half that
  wallStep: VR ? 1 / 50 : 0,     // walking, the wall you're near moves at most every so many s (VR: every other frame)
  wallFar: 0.12,                 // the walls you're not at: every so many s (~8 Hz)
  wallAll: 1 / 30,               // overview and plan (all three in view): each every so many s
  // TouchWall's config (src/shared/config.js), same names, same values. The TouchDesigner name is in its comments.
  tw: {
    field: { wallSizeX: 6.0, wallSizeY: 2.5, seed: 4, blobs: 6, blobFraction: 0.88, blobSizeMin: 1.2, blobSizeMax: 1.7,
      warp: 0.7, edgeDust: 0.8, webAlpha: 0.26, pointSize: 3.8, flowSpeed: 1.0, drift: 0.45, shimmer: 0.3, turbulence: 0.8,
      depth: 0.15, depthFog: 0.1, shading: 0.7, cameraSway: 0.0, imageCycle: 12, response: 1.0, damping: 0.65, orbit: 0.0,
      freeFraction: 0.4, filaments: 40, streamAmount: 0, streamSpeed: 0.35, filamentGlow: 0.4, edgeFray: 0.7,
      vibrance: 0.8, contrast: 0.25, warmth: 0.04, exposure: 0.1, bloom: 0.35, photoBackground: 0.35, photoContrast: 1 },
    physics: { flow: 0.25, repulsion: 0.3, wake: 1.0 },
    reveal: { on: true, size: 1.7, hands: 4, lift: 0.3, relief: 0.06, tremble: 0.002, pointSize: 1.9, formTime: 2,
      travel: 1, reach: 2.2, release: 4.5, tapHold: 7, tilt: 20, organic: 0.1, density: 0.05, hidden: 0.06,
      hiddenRhythm: 16, backing: 0.6, volume: 0.9, volumeDepth: 0.25 },
    connect: { on: true, grow: 3.5, fade: 3, distance: 7 },
    concepts: { on: true, textHeight: 0.24, speed: 0.15, opacity: 0.55, ownOpacity: 0.85, tint: 0.45, ambientGap: 9, halo: 0.3 },
    touch: { radius: 0.45, attack: 1.2, release: 2.5, followLag: 0.25, matchDist: 0.8 },
    fov: 40,   // cam_wall: horizontal, degrees
  },
  touchNear: 0.3, touchDepth: 0.04,   // VR: a fingertip this close to the wall stirs it, this close (or through it) touches
  pokeReach: 0.55,      // VR hand tracking: pointing at the touch wall (within touchReach) and reaching your fingertip this far out from your head touches it
  // collective memory
  memoryRate: 0.05,
  // sound
  volume: 0.6,
  theme: params.get('theme') || 'dark',   // 'dark' or 'light' (?theme=light), T toggles
};

// Themes: dark (noir d'ivoire) or light (blanc ivoire), after A@W's black & white identity.
// ink: lines on the overlay (r,g,b)
export const THEMES = {
  // room: the interior's surfaces (walls carry the projection, the corridor floor is the mirror) and fog
  dark:  { ink: '236,230,211',
           room: { wall: '#3a3a40', ceiling: '#d6d3cb', floor: '#7f7e79', fixture: '#ffffff', fog: '#141418' } },
  light: { ink: '35,35,43',
           room: { wall: '#ebe5d2', ceiling: '#e3dfd6', floor: '#9c9a94', fixture: '#ffffff', fog: '#e4ddc9' } },
};
