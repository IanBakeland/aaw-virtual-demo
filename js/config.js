// ─── Tuning ─────────────────────────────────────────────────────────────────
const params = new URLSearchParams(location.search);
// a standalone headset (Quest Browser, or ?vr to try it on a laptop): fewer particles and lights (VR ? … below)
const VR = params.has('vr') || /OculusBrowser/.test(navigator.userAgent);
export const CFG = {
  vr: VR,
  size: +params.get('n') || (VR ? 160 : 448),   // particles = size² ≈ 200k (?n=640 ≈ 410k, ?n=256 for slower machines; VR ≈ 26k)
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
  // reflective foil as its ceiling. Grab a material on it and it builds itself out of that material.
  portalW: 3, portalH: 2.5, portalDepth: 3, portalFrame: 0.12,   // inside width (not decided yet: 3 m assumed), height, depth, frame
  archEcho: 8,          // seconds it shows a material chosen on it or on the interactive screen (at the other end)
  // white LED lines in the floor along both sides of the zebra crossing (leds.js)
  ledInset: 0.3,              // metres between the zebra crossing's edge and the lines
  ledBreak: 2.5,              // metres: the gap in the line on the entrance side (its width), so the way in stays open
  ledGlow: 0.5,         // brightness of the white
  ledCore: 1.2,         // brightness of a line itself
  ledPool: 0.35, ledPoolW: 1.2,   // the pool of light on the floor around each line: strength, width (m)
  ledLightEvery: VR ? 10 : 2.5, ledLight: VR ? 1.4 : 0.8, ledLightRange: VR ? 7 : 4,   // real light from the lines along the whole corridor: every so many m, intensity, range (m)
  // light thrown into the corridor by the screens and the portal, and bounced back off the floor
  screenLight: VR ? 0 : 4,   // each screen: an area light the size of the screen, in the colour it shows (0: none, VR)
  portalLight: 5, portalRange: 6,   // the portal: a light inside the tunnel (range in m)
  bounce: 0.9,          // light bouncing off the lit floor: lifts the curtains and the ceiling a little
  // material reveal on the corridor screens (reveal.js)
  revealRadius: 3,      // metres: two selections closer than this on a screen are the same one
  revealDwell: 1,       // seconds of holding before the screen changes
  revealIn: 2.2, revealHold: 15, revealOut: 2.2,   // seconds: transition in, showing after letting go, transition out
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
  xrWalkSpeed: 2, xrTurn: 90,   // VR controllers: left stick walks (m/s), right stick turns smoothly (degrees per second, full push)
  xrHand: '#f1d3bf', xrHandGlow: 0.18,   // your hand in VR: skin colour, how much it lights itself in the dark corridor
  // walking past carries the particles along with you (how fast they take on your velocity, per surface:
  // Wall 1, the corridor screens on Wall 2, portal, interactive screen) within windReach metres
  windK: [4, 4, 0, 1], windReach: 3,
  // the room's surfaces and light (surfaces.js, room.js)
  wallTile: 2.4, floorTile: 3.1,   // metres per texture tile (detail); the colour variation repeats ~4× wider
  beamEvery: 6,         // metres between the beams under the corridor ceiling
  ambient: VR ? 0.4 : 0.22,        // soft fill light: low, the corridor is dark (the screens, the portal and the LED lines light it); ×3 in an emergency
  lightEvery: 3,        // metres between the recessed ceiling lights (one row down the middle)
  ceilingLights: VR ? 2 : 6, ceilingIntensity: 60, ceilingRange: 8,   // the lit ones: those around where you look (range in metres)
  ceilingCone: 1.05,    // half-angle of their soft cone (radians)
  maxPixelRatio: 1.5,   // render resolution cap on high-DPI screens: the lit room is fill-heavy (2× ≈ 15% slower)
  exposure: 1.25,       // tone mapping (ACES) of the room's materials; the particles keep their own colours
  pointSize: 2.3,
  // fluid: the web slowly folds like fabric (fold), with turbulence on top (flow)
  fold: 1.1,            // how far the web folds away from its rest shape
  foldScale: 0.33,      // size of the folds (smaller = bigger folds)
  foldSpeed: 0.07,
  noiseScale: 0.35,     // size of the turbulence swirls
  noiseSpeed: 0.05,
  flow: 0.4,            // strength of the turbulence
  homeK: 3,           // pull back to the (folded) place in the web
  drag: 2.2,
  maxSpeed: 7,
  filamentShare: 0.4,   // share of particles on the bridges between neighbouring categories
  // the two screens of a pair react to each other, and so do the interactive screen and the portal
  echo: 0.6,            // how strongly a touched material glows in its twin (opposite screen, or the portal)
  echoRipple: 3,        // strength of the rings spreading opposite a hand
  // hands
  handRadius: 1.3,      // world units: particles this close are picked up
  grab: 2.6,            // how fast particles attach per second
  release: 0.26,        // how fast they let go (≈ 4 s of following)
  followK: 7,
  stir: 2.0,            // hand motion pushes the fluid
  orbitOpen: 1.2, orbitPinch: 0.28,
  handSmooth: 0.45,
  pickDist: 1.6,        // world units: how close a pinch must be to a material to open it
  // the interactive screen is a touch wall: it senses who stands in front of it and reacts only to a real touch (metres, seconds)
  senseDist: 3,         // someone this close in front of it is sensed: the call to touch it appears in front of them
  touchReach: 3,        // walking: your hand reaches the wall from this far (eye to the spot touched); further away it's only seen
  touchNear: 0.3, touchDepth: 0.04,   // VR: a fingertip this close to the wall stirs it, this close (or through it) touches
  pokeReach: 0.55,      // VR hand tracking: pointing at the touch wall (within touchReach) and reaching your fingertip this far out from your head touches it
  touchLinger: 6, touchFade: 1.6,     // nobody sensed any more: the cards and filters stay this long, then fade out over this
  touchCards: 4,        // material cards shown around the hand
  // collective memory
  memoryRate: 0.05,
  // sound
  volume: 0.6,
  theme: params.get('theme') || 'dark',   // 'dark' or 'light' (?theme=light), T toggles
};

// Themes: dark (noir d'ivoire) or light (blanc ivoire), after A@W's black & white identity.
// shadow: what particles fade into · light: highlight colour · ink: lines on the overlay (r,g,b)
// shadowMix: how far shadows sink into the background · boost: brightness of the lit side
export const THEMES = {
  // room: the interior's surfaces (walls carry the projection, the corridor floor is the mirror) and fog
  dark:  { shadow: '#18181e', light: '#f7f2e4', ink: '236,230,211', shadowMix: 0.2, boost: 1.3,
           room: { wall: '#3a3a40', ceiling: '#d6d3cb', floor: '#7f7e79', fixture: '#ffffff', fog: '#141418', skin: '#b8a796' } },
  light: { shadow: '#23232b', light: '#f7f2e4', ink: '35,35,43', shadowMix: 0.35, boost: 1.0,
           room: { wall: '#ebe5d2', ceiling: '#e3dfd6', floor: '#9c9a94', fixture: '#ffffff', fog: '#e4ddc9', skin: '#c9a88e' } },
};
