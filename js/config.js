// ─── Tuning ─────────────────────────────────────────────────────────────────
const params = new URLSearchParams(location.search);
export const CFG = {
  size: +params.get('n') || 640,   // particles = size² ≈ 410k (?n=448 ≈ 200k, ?n=256 for slower machines)
  seed: 7,
  // room: two walls facing each other across the floor (see room.js), in metres
  gap: 5,               // distance between the walls
  wallL: 84, wallH: 3.5, // corridor wall length and height: the end walls stand 90 m apart (84 + 2 × endGap)
  entranceW: 2.5, entranceL: 6,   // side corridor joining the middle of Wall 1: width, length (plain walls)
  // material reveal on the long walls (reveal.js)
  revealRadius: 3,      // metres either side of the hand
  revealDwell: 1,       // seconds of holding before the wall changes
  revealIn: 2.2, revealHold: 15, revealOut: 2.2,   // seconds: transition in, showing after letting go, transition out
  stillSpeed: 0.6,      // a tracked hand slower than this (world units/s) counts as holding
  setLength: 12,       // metres of corridor per full set of the 7 categories (they repeat along it)
  endGap: 3, endWallW: 7, endWallH: 3,   // the two monumental walls across the open ends (max 7 × 3 m): distance from the end, size
  unitsPerMetre: 2,     // world units per metre (particle tuning below is in world units)
  fov: 55,              // vertical field of view (degrees)
  fitMargin: 1.06,      // breathing room around the room when fitting the camera
  hoverLift: 0.3,       // mouse/hand sits this far off the surface it points at
  // walking through the space in first person (walk.js), in metres unless noted
  eyeHeight: 1.65,
  walkSpeed: 2.5, runSpeed: 5,   // m/s (Shift = run)
  jumpHeight: 0.5, gravity: 9.8, // Space jumps: metres up, m/s²
  bodyRadius: 0.35,     // how close you can get to a wall
  reach: 3.2,           // how far your hand reaches: further away the walls can be seen, not touched
  lookSpeed: 0.0022,    // radians per pixel of mouse movement
  wind: 1.1, windReach: 3,      // walking past moves the particles like a breeze: strength, reach (metres)
  // the room's surfaces and light (surfaces.js, room.js)
  wallTile: 2.4, floorTile: 3.1,   // metres per texture tile (detail); the colour variation repeats ~4× wider
  beamEvery: 6,         // metres between the beams under the corridor ceiling
  ambient: 0.8,         // soft fill light (dark materials keep it dark); the ceiling lights and particles do the rest
  lightEvery: 3,        // metres between the recessed ceiling lights (two staggered rows along the walls)
  ceilingLights: 6, ceilingIntensity: 60, ceilingRange: 8,   // the lit ones: those around where you look (range in metres)
  ceilingCone: 1.05,    // half-angle of their soft cone (radians)
  maxPixelRatio: 1.5,   // render resolution cap on high-DPI screens: the lit room is fill-heavy (2× ≈ 15% slower)
  exposure: 1.25,       // tone mapping (ACES) of the room's materials; the particles keep their own colours
  glowLights: 6, glowIntensity: 5, glowRange: 5,   // lights following the nearest material clouds (range in metres)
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
  // the two walls react to each other
  echo: 0.6,            // how strongly a touched material glows in its twin on the opposite wall
  echoRipple: 3,        // strength of the rings spreading opposite a hand
  reflection: 0.35,     // strength of the particles' reflection in the polished concrete floor (additive, soft)
  // hands
  handRadius: 1.3,      // world units: particles this close are picked up
  grab: 2.6,            // how fast particles attach per second
  release: 0.26,        // how fast they let go (≈ 4 s of following)
  followK: 7,
  stir: 2.0,            // hand motion pushes the fluid
  orbitOpen: 1.2, orbitPinch: 0.28,
  handReach: 1.25,      // camera edge → slightly beyond the screen edge
  handSmooth: 0.45,
  pickDist: 1.6,        // world units: how close a pinch must be to a material to open it
  // collective memory
  memoryRate: 0.05,
  // sound
  volume: 0.6,
  mirror: true,
  theme: params.get('theme') || 'dark',   // 'dark' or 'light' (?theme=light), T toggles
};

// Themes: dark (noir d'ivoire) or light (blanc ivoire), after A@W's black & white identity.
// shadow: what particles fade into · light: highlight colour · ink: lines on the overlay (r,g,b)
// shadowMix: how far shadows sink into the background · boost: brightness of the lit side
export const THEMES = {
  // room: the interior's surfaces (walls carry the projection, the corridor floor is the mirror) and fog
  dark:  { shadow: '#18181e', light: '#f7f2e4', ink: '236,230,211', shadowMix: 0.2, boost: 1.3,
           room: { wall: '#3a3a40', ceiling: '#3d3d43', floor: '#323238', fixture: '#8a8478', fog: '#141418', skin: '#b8a796' } },
  light: { shadow: '#23232b', light: '#f7f2e4', ink: '35,35,43', shadowMix: 0.35, boost: 1.0,
           room: { wall: '#ebe5d2', ceiling: '#ddd6c2', floor: '#d9d2be', fixture: '#fff8ea', fog: '#e4ddc9', skin: '#c9a88e' } },
};
