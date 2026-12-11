// ─── GLSL: the particle wall (wall.js) ─────────────────────────────────────
// A line-by-line GLSL port of TouchWall's WGSL (TouchWall/src/wall/shaders/*.wgsl), itself a port of the
// designer's TouchDesigner project Particle_Web_Final.toe. Same names, constants and hash salts, same order;
// the forms of the web come from the CPU (wall.js makeForm(), the same for every particle).
// Wall metres, centred on 0, y up, z toward the camera.
//
// Differences from the WGSL, all because the demo has no phones and runs on WebGL:
//   - no filter zones (phones): the zone loops are left out (TouchWall with no phone gives the same image)
//   - filaments (Streamamount 0 in TouchDesigner) and the touch formation (only with the Material Reveal
//     off, it is always on here) are left out, so a touch only makes room in the web, as in TouchWall
//   - compute buffers become ping-pong float textures (pos, vel, colour), one fragment per particle
//   - WebGL render targets have v = 0 at the BOTTOM (WebGPU: top), so the v flips of the WGSL for
//     render targets (wallTex, densityAt, screenUV) are gone; data textures keep theirs
//   - Bloom and the name halo blur run as separable gaussian passes at half resolution

export const MAX_TOUCHES = 8;   // touch slots (tw/network.js)

// 3D simplex noise (noise.wgsl): Ashima Arts / Stefan Gustavson, gain matched to TDSimplexNoise
const NOISE = /* glsl */`
const float NOISE_GAIN = 1.1;
vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x){ return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v){
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0))
         + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), vec4(0.0));
  m = m * m;
  return NOISE_GAIN * 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

// Physics shared by both particle systems (sim.wgsl): a slow, soft, damped spring toward this frame's
// target, plus fluid flow (curl noise), repulsion (last frame's density) and the hand wake. Colours and
// sizes ease toward their target. Each system passes its own amounts (sim, phys).
const SIM = /* glsl */`
precision highp float;
precision highp int;
uniform sampler2D tP, tV, tC;        // last frame: (position, size), (velocity, blobW), colour
uniform highp sampler2D tHands;      // per-frame hand data (tw/network.js), read with texelFetch
uniform sampler2D tDensity;          // last frame's blurred particle density (v up)
uniform vec4 uSim, uPhys, uView;     // (dt, response, damping, orbit) · (flow, repulsion, wake, time) · (cam x, cam y, wall w, wall h)
uniform vec4 uTouch[${MAX_TOUCHES}];  // (x, y, strength, radius)
uniform float uN;                    // width of the state textures
layout(location = 0) out vec4 oP;
layout(location = 1) out vec4 oV;
layout(location = 2) out vec4 oC;
${NOISE}
const int MAX_TOUCHES = ${MAX_TOUCHES};
const float COLOR_TIME = 0.7;    // seconds for a colour change to settle (avg)
const float TAU = 6.28318530718;

uint hashU(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
// Random 0..1 per (element, salt) without seed (glsl_sim)
float simRnd(uint i, uint salt){ return float(hashU((i * 0x9E3779B9u) ^ hashU(salt))) / 4294967295.0; }
// texture coordinate of a wall position (m) in a render target (v up in WebGL: no flip)
vec2 wallTex(vec2 p){ return (p - uView.xy) / uView.zw + 0.5; }
float densityAt(vec2 uv){ return textureLod(tDensity, uv, 0.0).r; }
float sstep(float e0, float e1, float x){ float s = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return s * s * (3.0 - 2.0 * s); }

// One physics step toward this frame's target, written to the outputs (springStep in sim.wgsl).
// blobW 2 = restarts on a path, 3 = followed exactly. (No filter events without phones: E = 0.)
void springStep(uint id, vec4 prevP, vec4 prevV, vec4 prevC, vec3 tgt, vec4 targetCol, float targetSz, float blobW,
                vec4 sim, vec4 phys){
  vec3 p = prevP.xyz;
  vec3 v = prevV.xyz;
  // explicit Euler steps: a long frame would overshoot the spring, so never step more than 1/30 s
  float dt = clamp(sim.x, 0.0, 1.0 / 30.0);
  // natural frequency (rad/s): slow, and every particle a bit different
  float w = mix(0.8, 2.0, simRnd(id, 1u)) * sim.y;
  float zeta = sim.z;
  vec3 acc = (tgt - p) * (w * w) - v * (2.0 * zeta * w);
  // faint orbit: a soft sideways drift around each hand
  if (sim.w > 0.0) for (int k = 0; k < MAX_TOUCHES; k++) {
    vec4 T = uTouch[k];
    if (T.z <= 0.001) continue;
    vec2 d = p.xy - T.xy;
    float dist = max(length(d), 0.03);
    float s = T.z * T.z * (3.0 - 2.0 * T.z);
    float fall = exp(-(dist * dist) / (1.8 * T.w * 1.8 * T.w)) * s;
    float dir = k % 2 == 0 ? 1.0 : -1.0;
    acc.xy += vec2(-d.y, d.x) / dist * fall * sim.w * 0.04 * (0.5 + simRnd(id, 2u)) * dir;
  }
  // fluid flow: curl of a slowly evolving noise field, scaled with the spring (w * w) so neighbours shift together
  if (phys.x > 0.0) {
    float tt = phys.w * 0.05;
    vec2 q = p.xy * 0.7;
    float e = 0.05;
    float n0 = snoise(vec3(q, tt));
    float ny = snoise(vec3(q + vec2(0.0, e), tt));
    float nx = snoise(vec3(q + vec2(e, 0.0), tt));
    vec2 curl = vec2(ny - n0, -(nx - n0)) / e;
    acc.xy += curl * phys.x * 0.12 * (w * w);
  }
  // particle-to-particle pressure from the density of the last frame
  if (phys.y > 0.0) {
    vec2 duv = wallTex(p.xy);
    vec2 px = 1.0 / vec2(textureSize(tDensity, 0));
    float dx = densityAt(duv + vec2(px.x * 2.0, 0.0)) - densityAt(duv - vec2(px.x * 2.0, 0.0));
    float dy = densityAt(duv + vec2(0.0, px.y * 2.0)) - densityAt(duv - vec2(0.0, px.y * 2.0));
    acc.xy -= vec2(dx, dy) * phys.y * 1.5 * (w * w);
  }
  // hand wake: a moving hand drags particles along, with turbulence
  if (phys.z > 0.0) for (int k = 0; k < MAX_TOUCHES; k++) {
    vec4 T = uTouch[k];
    if (T.z <= 0.001) continue;
    vec2 hv = texelFetch(tHands, ivec2(k, 2), 0).xy;
    float sp = length(hv);
    if (sp < 0.02) continue;
    vec2 d = p.xy - T.xy;
    float fall = exp(-dot(d, d) / (2.0 * 0.45 * 0.45)) * T.z;
    vec2 tw = vec2(snoise(vec3(p.xy * 3.0, phys.w * 0.6)), snoise(vec3(p.xy * 3.0 + 7.0, phys.w * 0.6)));
    acc.xy += (hv * 2.5 + tw * sp * 3.0) * fall * phys.z;
    // a fast hand also pushes particles aside (they keep that momentum)
    acc.xy += normalize(d + 1e-4) * smoothstep(0.4, 1.5, sp) * fall * phys.z * 2.0;
    acc.z += tw.x * sp * fall * phys.z;
  }
  v += acc * dt;
  p += v * dt;
  // after a reset or a big jump (seed change) snap instead of flying across
  if (length(tgt - p) > 2.5) { p = tgt; v = vec3(0.0); }
  // particles that restart at the far end of their path jump there instead of visibly flying back
  bool onPath = blobW > 1.5 && prevV.w > 1.5;
  if (onPath && length(tgt - p) > 0.45) { p = tgt; v = vec3(0.0); }
  // settled particles (blobW 3) follow their target exactly
  if (blobW > 2.5) { p = tgt; v = vec3(0.0); }
  // colours, alpha and size ease toward their target: small changes follow almost at once so textures stay
  // sharp; big jumps (new photo, a hand) dissolve slowly
  float diff = length(targetCol - prevC);
  float ct = mix(0.06, COLOR_TIME * mix(0.7, 1.3, simRnd(id, 3u)), smoothstep(0.06, 0.35, diff));
  float kc = 1.0 - exp(-dt / ct);
  oP = vec4(p, mix(prevP.w, targetSz, kc));
  oV = vec4(v, blobW);
  oC = mix(prevC, targetCol, vec4(kc));
}
`;

// ─── The web (particles.wgsl: glsl_field + glsl_sim of geo_particles) ──────
//   uWall = (wall w, wall h, restart 0/1, -) · uBlob = (forms, share in forms, radius min, max)
//   uShape = (seed, warp, edge dust, web brightness) · uFlow = (time, drift, shimmer, image cycle)
//   uTurb = (turbulence, depth range, free share, -) · uVol = (-, depth fade, camera distance, shading)
//   uMisc = (point size px, edge fray, reveal on 0/1, photo background) · uForm[4k..4k+3] = form k (wall.js)
export const webSim = /* glsl */`
${SIM}
uniform highp sampler2DArray tPhotos, tCut;   // photos (top row first), cut-outs (premultiplied, v up)
uniform sampler2D tFolds;                     // fold light (r) and height (g), v up
uniform vec4 uWall, uBlob, uShape, uFlow, uTurb, uVol, uMisc;
uniform vec4 uForm[32];
const float SIGMA = 0.42;        // gaussian spread of a form, in units of its radius
const float PHOTO_SPAN = 0.9;    // the photo covers -0.9..0.9 radius around the centre
const int MAX_FORMS = 8;
const int MAX_LINKS = 4;         // must match MAX_LINKS in tw/links.js
uint SEED;
// Random 0..1 per (element, salt); changes with the Seed parameter (glsl_field)
float rnd(uint i, uint salt){ return float(hashU((i * 0x9E3779B9u) ^ hashU(salt + SEED * 0x85EBCA6Bu))) / 4294967295.0; }
vec2 gauss2(uint i, uint salt){
  float r = sqrt(-2.0 * log(max(rnd(i, salt), 1e-6)));
  float a = rnd(i, salt + 1u) * TAU;
  return r * vec2(cos(a), sin(a));
}
vec2 mirrorUV(vec2 uv){ return 1.0 - abs(1.0 - mod(uv, 2.0)); }

struct Form { vec2 c; float z; float r; vec2 cs; vec2 st; float pid; float pidB; float blendB; vec2 tilt; };
Form form(int k){
  vec4 a = uForm[k * 4], b = uForm[k * 4 + 1], c = uForm[k * 4 + 2], d = uForm[k * 4 + 3];
  return Form(a.xy, a.z, a.w, b.xy, b.zw, c.x, c.y, c.z, d.xy);
}
vec2 rotF(Form f, vec2 v){ return vec2(f.cs.x * v.x - f.cs.y * v.y, f.cs.y * v.x + f.cs.x * v.y); }
// position p (m) in the form's local frame, 1.0 = one radius
vec2 toLocal(Form f, vec2 p){
  vec2 d = p - f.c;
  return vec2(f.cs.x * d.x + f.cs.y * d.y, -f.cs.y * d.x + f.cs.x * d.y) / (f.st * f.r);
}
// Organic morph: a slowly drifting noise field (plus a little grain) decides which areas already show the
// next photo, so a new image grows in as flowing regions (formPid; no filter zones here)
float formPid(Form f, uint id, uint salt, float wipe){
  float w = mix(wipe, rnd(id, salt), 0.12);
  return w < f.blendB ? f.pidB : f.pid;
}
// photo pixel: TouchDesigner textures have v = 0 at the bottom, the photos are stored top row first
vec4 photo(vec2 uv, float pid){ return textureLod(tPhotos, vec3(uv.x, 1.0 - uv.y, floor(pid + 0.5)), 0.0); }
// 1 on the product, bg on its background (the cut-out knows where the product is; not in TouchDesigner)
float productMask(vec2 uv, float pid, float bg){ return mix(bg, 1.0, textureLod(tCut, vec3(uv, floor(pid + 0.5)), 0.0).a); }
// near-white and colourless (studio background)
bool isBlank(vec3 c){
  float mx = max(c.r, max(c.g, c.b));
  return mx >= 0.86 && mx - min(c.r, min(c.g, c.b)) <= 0.09;
}
// Photo colour for the web: past a white studio background toward the photo's centre, else dimmer
vec3 photoCol(vec2 uvIn, float pid, float bg){
  vec2 uv = uvIn;
  vec3 c = photo(uv, pid).rgb;
  for (int k = 0; k < 2; k++) {
    if (!isBlank(c)) break;
    uv = 0.5 + (uv - 0.5) * 0.5;
    c = photo(uv, pid).rgb;
  }
  return (isBlank(c) ? c * 0.45 : c) * productMask(uv, pid, bg);
}
// one shared, slowly evolving domain warp for the whole wall
vec2 warpField(vec2 p, float t){
  float s = float(SEED % 1000u) * 0.37 + t * 0.035;
  vec2 q = p * 0.55;
  vec2 d = vec2(snoise(vec3(q, s)), snoise(vec3(q + 17.3, s)));
  q *= 2.3;
  d += 0.5 * vec2(snoise(vec3(q, s * 1.6 + 5.0)), snoise(vec3(q + 9.1, s * 1.6 + 5.0)));
  return d;
}
// layered 3D turbulence: a broad layer shared by neighbours plus a finer per-particle one
vec3 turbulence(vec2 p, uint id, float t){
  float s = t * 0.07;
  vec3 broad = vec3(snoise(vec3(p * 0.8 + 3.1, s)), snoise(vec3(p * 0.8 + 11.7, s)), snoise(vec3(p * 0.6 + 23.5, s * 0.8)));
  float ph = rnd(id, 14u) * 100.0;
  vec3 fine = vec3(snoise(vec3(ph, 0.0, t * 0.18)), snoise(vec3(ph, 7.0, t * 0.18)), snoise(vec3(ph, 13.0, t * 0.15)));
  return broad + 0.5 * fine;
}

void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy);
  uint id = uint(ij.y) * uint(uN) + uint(ij.x);
  vec4 prevP = texelFetch(tP, ij, 0), prevV = texelFetch(tV, ij, 0), prevC = texelFetch(tC, ij, 0);
  bool revealOn = uMisc.z > 0.5;
  SEED = uint(uShape.x * 7919.0);

  // ── glsl_field: where does this particle want to be, in which colour? ──
  float t = uFlow.x;
  int nF = clamp(int(uBlob.x), 1, MAX_FORMS);
  vec2 halfW = uWall.xy * 0.5;
  float warpAmt = uShape.y, dust = uShape.z, depth = uTurb.y, uPoint = uMisc.x;
  vec2 p0;          // position before warp: decides weights and photo coords
  float z0;         // depth before turbulence
  float alpha, core, edge = 0.0;
  int own = -1;
  if (rnd(id, 1u) < uBlob.y) {
    // --- point inside one of the forms ---
    own = int(min(uint(rnd(id, 2u) * float(nF)), uint(nF - 1)));
    Form f = form(own);
    // an irregular cloud, not an ellipse: every form is a loose cluster of 3 to 5 lobes
    uint fo = uint(own) * 11u;
    uint nl = 3u + uint(rnd(fo, 30u) * 3.0);
    uint li = min(uint(pow(rnd(id, 31u), 1.3) * float(nl)), nl - 1u);
    float ls = mix(0.45, 1.0, rnd(fo + li, 34u));
    vec2 lo = (vec2(rnd(fo + li, 32u), rnd(fo + li, 33u)) - 0.5) * vec2(2.2, 1.3) * (li > 0u ? 1.0 : 0.0)
            + 0.25 * vec2(sin(t * 0.05 + float(li) * 2.1 + float(own)), cos(t * 0.04 + float(li) * 1.3));
    vec2 lgl = gauss2(id, 3u) * SIGMA * ls;
    vec2 lg = lgl + lo * SIGMA;
    float g = length(lgl) / (SIGMA * ls);               // distance in sigmas from its own lobe
    // swirl: points circle their form, inner ones a bit faster
    float sw = t * (0.05 + 0.04 * rnd(id, 9u)) / (0.6 + 0.4 * g);
    float cs = cos(sw), sn = sin(sw);
    lg = mat2(cs, sn, -sn, cs) * lg;
    p0 = f.c + rotF(f, lg * f.st * f.r);
    // forms have volume: a lens, thickest at the core, and each form slowly tilts
    float lens = sqrt(max(1.0 - g * g / 9.0, 0.0));
    z0 = f.z + (rnd(id, 15u) * 2.0 - 1.0) * depth * (0.18 * lens + 0.25 * smoothstep(1.0, 2.5, g));
    z0 += dot(p0 - f.c, f.tilt);
    core = exp(-0.5 * g * g);
    alpha = mix(0.22, 1.0, sstep(2.3, 0.7, g));
    edge = max(g - 1.2, 0.0) * dust;
    // naturally uneven density, like a cloud of dust
    float patchN = snoise(vec3(p0 * 0.9 + vec2(float(own) * 5.3), t * 0.02)) + 0.5 * snoise(vec3(p0 * 2.3, t * 0.03 + 7.0));
    alpha *= mix(0.2, 1.0, smoothstep(-0.6, 0.5, patchN));
  } else {
    // --- faint web over the whole wall: ambient currents in seven bands ---
    uint band = uint(rnd(id, 6u) * 7.0);
    float cang = (rnd(band, 40u) - 0.5) * 1.1 + (rnd(band, 41u) < 0.5 ? 0.0 : 3.14159);
    float cspd = mix(0.05, 0.14, rnd(band, 42u));
    vec2 u = vec2(rnd(id, 5u), rnd(id, 6u)) + vec2(cos(cang), sin(cang)) * t * cspd / uWall.xy;
    p0 = (fract(u) * 2.0 - 1.0) * halfW;
    p0.y += 0.12 * sin(p0.x * 1.3 + t * 0.2 + float(band));
    z0 = (rnd(id, 15u) - 0.5) * depth * 1.4;
    core = 0.0;
    alpha = uShape.w;
  }

  // per-particle morph noise
  float wipe = 0.5 + 0.5 * snoise(vec3(p0 * 0.9, t * 0.02 + 3.7));

  // Which form's photo colours this point: mostly the strongest form here (picked per particle), softly mixed
  // with the second strongest so colours flow across overlaps
  float d2[MAX_FORMS];
  float d2min = 1e9;
  for (int k = 0; k < nF; k++) {
    vec2 l = toLocal(form(k), p0);
    d2[k] = dot(l, l) / (SIGMA * SIGMA);
    d2min = min(d2min, d2[k]);
  }
  float wts[MAX_FORMS];
  float wsum = 0.0;
  for (int k = 0; k < nF; k++) {
    float w = exp(-0.5 * (d2[k] - d2min));
    if (k == own) w *= 1.5;
    wts[k] = w;
    wsum += w;
  }
  float pick = rnd(id, 7u) * wsum;
  int chosen = nF - 1;
  for (int k = 0; k < nF; k++) {
    pick -= wts[k];
    if (pick <= 0.0) { chosen = k; break; }
  }
  int alt = chosen;
  float wAlt = 0.0;
  for (int k = 0; k < nF; k++) if (k != chosen && wts[k] > wAlt) { wAlt = wts[k]; alt = k; }
  Form fc = form(chosen);
  vec2 uv = mirrorUV(0.5 + toLocal(fc, p0) / (2.0 * PHOTO_SPAN));
  vec3 col = photoCol(uv, formPid(fc, id, 30u, wipe), uMisc.w);
  if (alt != chosen) {
    Form fa = form(alt);
    vec2 uvA = mirrorUV(0.5 + toLocal(fa, p0) / (2.0 * PHOTO_SPAN));
    vec3 colA = photoCol(uvA, formPid(fa, id, 31u, wipe), uMisc.w);
    col = mix(col, colA, 0.15 * wAlt / (wts[chosen] + wAlt));   // light touch: mixing photos greys them
  }

  // organic warp, plus dust that streams outward and swirls at the edges
  vec2 wv = warpField(p0, t);
  vec2 pos = p0 + wv * warpAmt * 0.45;
  if (own >= 0 && edge > 0.0) {
    Form f = form(own);
    vec2 outDir = normalize(p0 - f.c + 1e-5);
    float flowOut = fract(rnd(id, 8u) + t * 0.03 * (0.5 + rnd(id, 10u)));
    pos += (outDir * flowOut + wv * 0.6) * edge * f.r * 0.35;
    alpha *= 1.0 - 0.6 * flowOut;         // fade as it drifts away
  }
  // shimmer: every particle trembles a little around its place
  float sp = 0.8 + 1.6 * rnd(id, 11u);
  float sph = rnd(id, 12u) * TAU;
  pos += uFlow.z * 0.006 * vec2(sin(t * sp + sph), cos(t * sp * 1.3 + sph));
  // 3D turbulence, stronger for some particles than others
  float ti = mix(0.35, 1.65, rnd(id, 13u)) * uTurb.x;
  vec3 tv = turbulence(p0, id, t) * ti;
  vec3 pos3 = vec3(pos + tv.xy * 0.075, z0 + tv.z * depth * 0.7);
  float swz = 0.08 * ti * sin(t * (0.06 + 0.05 * rnd(id, 16u)) + rnd(id, 17u) * TAU);
  pos3.x += swz * 0.12;
  pos3.z += swz * depth;
  // varied sizes: many small, some large particles
  float size = uPoint * mix(0.75, 1.15, core) * mix(0.5, 1.7, pow(rnd(id, 78u), 2.2));

  // --- touch: with the Material Reveal on, the material is built from its own particles (revealSim); the
  // rest of the web makes a little room and calms behind it, never a dark hole ---
  for (int k = 0; k < MAX_TOUCHES; k++) {
    vec4 T = uTouch[k];
    float s = T.z;
    if (s <= 0.001) continue;
    float R = T.w;
    float se = s * s * (3.0 - 2.0 * s);
    vec2 dvec = pos3.xy - T.xy;
    float dl = length(dvec);
    float fall = exp(-(dl * dl) / (1.6 * R * 1.6 * R)) * se;
    pos3.xy += normalize(dvec + 1e-5) * fall * R * 0.06;
    alpha *= 1.0 - (revealOn ? 0.3 : 0.45) * fall;
  }

  // --- people connecting: a loose, flowing bridge of web particles between two held materials ---
  float t2 = t;
  float linkGlow = 0.0;
  for (int k = 0; k < MAX_LINKS; k++) {
    float ls = texelFetch(tHands, ivec2(k, 4), 0).x;
    if (ls <= 0.001) continue;
    vec4 L4 = texelFetch(tHands, ivec2(k, 3), 0);
    vec2 a = L4.xy;
    vec2 ab = L4.zw - a;
    float L = length(ab) + 1e-4;
    vec2 dir = ab / L;
    vec2 nrm = vec2(-dir.y, dir.x);
    float u = clamp(dot(pos3.xy - a, dir) / L, 0.0, 1.0);
    float arc = sin(u * 3.14159);
    float bend = (0.12 + 0.08 * sin(t2 * 0.17 + float(k) * 1.9)) * min(L, 3.0);
    float wav = snoise(vec3(u * 2.6, float(k) * 3.1, t2 * 0.12)) * 0.3;
    vec2 c = a + ab * u + nrm * arc * (bend + wav);
    float d = length(pos3.xy - c);
    float reach = 0.9;
    if (d < reach * 1.6) {
      uint ku = uint(k);
      float grow = smoothstep(0.0, 1.0, ls) * smoothstep(0.0, 0.35, min(u, 1.0 - u) + 0.15 * ls);
      float pull = sstep(reach * 1.6, 0.0, d);
      bool joins = rnd(id, 600u + ku) < 0.8 * grow;
      // strands of varying thickness, slowly braiding
      float th = 0.03 + 0.1 * abs(snoise(vec3(u * 5.0, t2 * 0.25, float(k) * 2.0)));
      vec2 bt = c + nrm * (rnd(id, 610u + ku) - 0.5) * 2.0 * th + dir * 0.04 * sin(t2 * 0.6 + rnd(id, 611u + ku) * 6.28);
      if (joins) {
        pos3 = vec3(mix(pos3.xy, bt, min(1.0, pull * 1.6) * grow), mix(pos3.z, 0.0, pull * grow));
        alpha = mix(alpha, 1.0, pull * grow);
      }
      linkGlow = max(linkGlow, pull * grow * (joins ? 1.0 : 0.35));
    }
  }

  // the first MAX_TOUCHES points are invisible probes in TouchDesigner
  if (id < uint(MAX_TOUCHES)) alpha = 0.0;

  pos3.xy = clamp(pos3.xy, -halfW * 1.05, halfW * 1.05);
  // surface light and shadow on the folds (Shading)
  vec4 fs = textureLod(tFolds, clamp(pos / uWall.xy + 0.5, 0.0, 1.0), 0.0);
  float shadeAmt = uVol.w;   // (formE, streamE, prodE: phones, filaments, reveal off only; 0 here)
  // crests may brighten a little, never enough to bleach the photo colours
  col *= mix(1.0, min(fs.r, 1.12), shadeAmt);
  // the bridge lights up the particles it uses
  col = mix(col, min(col * 1.8 + 0.3, vec3(1.0)), linkGlow * 0.9);
  pos3.z += (fs.g - 0.45) * depth * 0.25;   // folds stand out in depth
  // keep every particle on its own spot in the image while it moves in depth, so photos stay sharp
  float camD = max(uVol.z, 1.0);
  pos3.xy *= (camD - pos3.z) / camD;
  // depth cues: nearer particles slightly bigger, farther ones smaller and fainter
  size *= clamp(1.0 + pos3.z * 0.35, 0.7, 1.3);
  alpha *= clamp(1.0 + min(pos3.z, 0.0) * uVol.y, 0.25, 1.0);

  vec4 targetCol = vec4(col, alpha);
  float blobW = core;
  if (uWall.z > 0.5) {   // (re)start: every particle starts on its target
    oP = vec4(pos3, size); oV = vec4(0.0, 0.0, 0.0, blobW); oC = targetCol;
    return;
  }
  springStep(id, prevP, prevV, prevC, pos3, targetCol, size, blobW, uSim, uPhys);
}`;

// ─── Material Reveal (reveal.wgsl: glsl_field of geo_reveal + glsl_sim) ────
// At every hand the material of that spot is sucked together out of the web; the cut-out photo is the mould.
// Particles are split over the hands: id % hands (uRev.z) = hand slot.
//   uRev = (shape size (m), lift above hand (0..1 of size), hands, time)
//   uLook = (point size (px), relief depth (m), trembling (m), camera distance)
//   uFormT = (formation time (s), travel time (s), reach (m), max phone tilt (rad))
//   uOrg = (organic movement, density variation, hidden name amount, hidden name rhythm (s))
//   uVolR = (volume shading, volume depth (m), -, -) · uRelTime = release time (s)
export const revealSim = /* glsl */`
${SIM}
uniform highp sampler2DArray tCut, tNames, tDepth;   // cut-outs (premultiplied), names (.r), volume maps; all v up
uniform sampler2D tWall;                             // the graded wall of this frame (v up)
uniform vec4 uRev, uLook, uFormT, uOrg, uVolR;
uniform float uRelTime;
uniform vec2 uNameSize;                              // size of a name layer (px)
const uint STREAMS = 4u;        // stream directions per hand
const uint TRIES = 8u;          // attempts to land a particle inside the silhouette
// Random 0..1 per (element, salt): geo_reveal has its own salt constant, so its numbers differ from the web's
float rRnd(uint i, uint salt){ return float(hashU((i * 0x9E3779B9u) ^ hashU(salt * 0x85EBCA6Bu + 0x1234567u))) / 4294967295.0; }
vec2 rGauss2(uint i, uint salt){
  float r = sqrt(-2.0 * log(max(rRnd(i, salt), 1e-6)));
  float a = rRnd(i, salt + 1u) * TAU;
  return r * vec2(cos(a), sin(a));
}
// p turned around the vertical axis by a.x and around the horizontal axis by a.y; +z points at the viewer
vec3 tilted(vec3 p, vec2 a){
  vec3 q = vec3(p.x * cos(a.x) + p.z * sin(a.x), p.y, p.z * cos(a.x) - p.x * sin(a.x));
  return vec3(q.x, q.y * cos(a.y) - q.z * sin(a.y), q.z * cos(a.y) + q.y * sin(a.y));
}
vec4 cutAt(vec2 uv, float layer){ return textureLod(tCut, vec3(uv, floor(layer + 0.5)), 0.0); }
float textAt(vec2 uv, float layer){ return textureLod(tNames, vec3(uv, floor(layer + 0.5)), 0.0).r; }

void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy);
  uint id = uint(ij.y) * uint(uN) + uint(ij.x);
  vec4 prevP = texelFetch(tP, ij, 0), prevV = texelFetch(tV, ij, 0), prevC = texelFetch(tC, ij, 0);
  uint hand = id % max(uint(uRev.z), 1u);
  vec4 R = texelFetch(tHands, ivec2(int(hand), 0), 0);
  vec4 ages = texelFetch(tHands, ivec2(int(hand), 1), 0);
  float age = ages.x;
  float rel = ages.y;
  float t = uRev.w;
  vec2 halfW = uView.zw * 0.5;

  // where this hand's shape sits: large, above the hand, fully on the wall
  float S = min(uRev.x, min(uView.z, uView.w) * 0.95);
  vec2 c = clamp(R.xy + vec2(0.0, uRev.y * S), -halfW + S * 0.5, halfW - S * 0.5);

  // --- start: a spot in the web, in one of a few streams toward the shape ---
  uint hk = hand * 7919u + uint(max(R.w, 0.0)) * 31u;
  uint st = min(uint(rRnd(id, 50u) * float(STREAMS)), STREAMS - 1u);
  float streamA = rRnd(hk, 60u + st) * TAU;
  float a0 = streamA + (rRnd(id, 51u) + rRnd(id, 52u) - 1.0) * 0.7;
  float d0 = S * 0.55 + uFormT.z * pow(rRnd(id, 53u), 0.8);
  vec2 start2 = clamp(c + d0 * vec2(cos(a0), sin(a0)) * vec2(1.0, 0.6), -halfW * 0.98, halfW * 0.98);
  vec3 start = vec3(start2, (rRnd(id, 54u) - 0.5) * 0.3);

  vec3 tgt;
  vec4 targetCol;
  float targetSz;
  float blobW = 1.0;
  if (R.w < 0.0) {
    // unused particles wait invisibly at their spot in the web
    tgt = start;
    targetCol = vec4(textureLod(tWall, wallTex(start2), 0.0).rgb, 0.0);
    targetSz = 0.0;
  } else {
    float layer = R.w;
    // --- end: a random pixel inside the silhouette (alpha mask) ---
    vec2 uv = vec2(rRnd(id, 1u), rRnd(id, 2u));
    vec4 m = cutAt(uv, layer);
    for (uint k = 1u; k < TRIES && m.a < 0.5; k++) {
      uv = vec2(rRnd(id, 3u + k * 2u), rRnd(id, 4u + k * 2u));
      m = cutAt(uv, layer);
    }
    bool inside = m.a >= 0.5;
    vec3 matCol = m.rgb / max(m.a, 1e-3);          // un-premultiply: true colours
    float lum = dot(matCol, vec3(0.299, 0.587, 0.114));
    // volume: R depth, G shade lit from the top-left, B how flat the photo is
    vec3 dm = textureLod(tDepth, vec3(uv, floor(layer + 0.5)), 0.0).rgb;
    float volS = uVolR.x * mix(0.3, 1.0, dm.b);
    matCol *= mix(1.0, 0.8, dm.b * min(uVolR.x, 1.0));   // flat whites a little lower, so the shading survives the bloom
    matCol = max(matCol * (1.0 + (dm.g * 2.0 - 1.0) * 1.5 * volS), vec3(0.0));
    vec3 home = vec3(c + (uv - 0.5) * S, (lum - 0.5) * uLook.y * (1.0 - 0.6 * dm.b) + (dm.r - 0.3) * uVolR.y);
    // a phone's product turns with the phone (no phones here: the tilt is 0)
    home = vec3(c, 0.0) + tilted(home - vec3(c, 0.0), ages.zw * uFormT.w);

    // ===== organic life of the formed material =====
    // how deep inside the silhouette this spot is: 0 = outline, 1 = core
    float aNear = 1.0;
    float aFar = 1.0;
    for (int k = 0; k < 6; k++) {
      float a = float(k) * 1.0472 + rRnd(id, 26u);
      vec2 o = vec2(cos(a), sin(a));
      aNear = min(aNear, cutAt(clamp(uv + o * 0.035, 0.0, 1.0), layer).a);
      aFar = min(aFar, cutAt(clamp(uv + o * 0.10, 0.0, 1.0), layer).a);
    }
    float core = smoothstep(0.3, 0.9, aNear) * mix(0.35, 1.0, smoothstep(0.3, 0.9, aFar));
    float freedom = 1.0 - core;                     // the edges move most, the core least
    uint mk = uint(layer) * 131u + hand * 17u;      // every material its own character
    float tt = t * 0.09;
    // several slow flows moving through the material (two layers of noise)
    vec2 q = uv * 1.6 + vec2(rRnd(mk, 1u), rRnd(mk, 2u)) * 10.0;
    vec2 flow = vec2(snoise(vec3(q, tt)), snoise(vec3(q + 5.2, tt)))
              + 0.45 * vec2(snoise(vec3(q * 2.7 + 1.3, tt * 1.7)), snoise(vec3(q * 2.7 + 8.1, tt * 1.7)));
    // one or two sides stretch out and pull back, each in its own direction
    float la = rRnd(mk, 3u) * TAU + 0.6 * sin(t * 0.05 + rRnd(mk, 4u) * TAU);
    vec2 lobe1 = vec2(cos(la), sin(la));
    float on1 = smoothstep(0.0, 0.45, dot(uv - 0.5, lobe1)) * (0.5 + 0.5 * sin(t * 0.13 + rRnd(mk, 5u) * TAU));
    float la2 = la + 2.3 + rRnd(mk, 6u);
    vec2 lobe2 = vec2(cos(la2), sin(la2));
    float on2 = smoothstep(0.1, 0.5, dot(uv - 0.5, lobe2)) * (0.5 + 0.5 * sin(t * 0.09 + rRnd(mk, 7u) * TAU + 1.7));
    // waves and folds travelling across the surface
    vec2 wd = vec2(cos(la + 1.2), sin(la + 1.2));
    float wave = sin(dot(uv, wd) * 9.0 - t * 0.7) * (0.6 + 0.4 * flow.y);
    float give = 0.3 + 0.7 * freedom;
    vec3 o = vec3(0.0);
    o.xy += flow * S * (0.015 + 0.09 * freedom);
    o.xy += (lobe1 * 0.08 * on1 + lobe2 * 0.05 * on2) * S * give;   // gentle: the product keeps its outline
    o.xy += vec2(-wd.y, wd.x) * wave * S * 0.012 * (0.4 + freedom);
    o.z += (wave * 0.04 + flow.x * 0.05) * (0.5 + freedom);
    // uneven density: in thin zones part of the particles turn into loose dust
    float dens = 0.5 + 0.5 * snoise(vec3(uv * 2.4 + rRnd(mk, 8u) * 9.0, t * 0.04));
    float keep = mix(1.0, smoothstep(0.15, 0.65, dens), freedom * 0.85 * uOrg.y);
    float looseFade = 1.0;
    float looseSize = 1.0;
    if (rRnd(id, 80u) > keep) {
      // loose dust drifts out along the local flow and is pulled back again
      float lp = fract(rRnd(id, 81u) + t * mix(0.04, 0.11, rRnd(id, 82u)));
      float outV = sin(lp * 3.14159);
      vec2 dirO = normalize(flow + (uv - 0.5) * 1.5 + 1e-4);
      o += vec3(dirO * S * mix(0.08, 0.35, rRnd(id, 83u)) * outV, (rRnd(id, 84u) - 0.5) * 0.3 * outV);
      looseFade = 1.0 - 0.55 * outV;
      looseSize = 0.8;
    }
    // small clusters separate for a while and come back
    vec2 cell = floor(uv * 9.0);
    float cr = rRnd(uint(cell.x * 31.0 + cell.y * 7.0) + mk, 90u);
    if (cr < 0.07 * uOrg.y && freedom > 0.3) {
      float cp = 0.5 + 0.5 * sin(t * 0.15 + cr * 80.0);
      o.xy += normalize((cell + 0.5) / 9.0 - 0.5 + 1e-3) * S * 0.12 * smoothstep(0.4, 1.0, cp);
    }
    home += o * uOrg.x;

    // ===== hidden name: now and then part of the material gathers into its own name =====
    bool inName = false;
    if (rRnd(id, 95u) < uOrg.z) {
      float ph = 0.5 + 0.5 * sin(t * 6.2832 / max(uOrg.w, 1.0) + float(hand) * 2.3 + rRnd(mk, 96u) * 6.0);
      float gather = smoothstep(0.55, 0.85, ph);
      if (gather > 0.0) {
        vec2 nuv = vec2(0.0);
        bool on = false;
        for (uint k = 0u; k < 40u; k++) {
          vec2 cand = vec2(rRnd(id, 100u + k * 2u), rRnd(id, 101u + k * 2u));
          if (textAt(cand, layer) > 0.5) { nuv = cand; on = true; break; }
        }
        if (on) {
          // measure the name, fit it across the inner part of the material
          float x0 = 1.0;
          float x1 = 0.0;
          for (int k = 0; k < 24; k++) {
            float x = (float(k) + 0.5) / 24.0;
            if (textAt(vec2(x, 0.45), layer) > 0.3) { x0 = min(x0, x); x1 = max(x1, x); }
          }
          float nw = clamp(x1 - x0 + 0.05, 0.1, 1.0);
          vec2 ts = uNameSize;
          float len = min(S * 0.8, S * 0.11 * nw * ts.x / ts.y);
          float hh = len / (nw * ts.x / ts.y);
          vec2 lp = c + vec2((nuv.x - 0.5) / nw * len, (nuv.y - 0.5) * hh - S * 0.05);
          // the letters take the material's own colour at that spot, a bit lighter
          vec4 lm = cutAt(clamp((lp - c) / S + 0.5, 0.0, 1.0), layer);
          if (lm.a > 0.1) matCol = mix(matCol, lm.rgb / lm.a, gather) * mix(1.0, 1.25, gather);
          home = mix(home, vec3(lp, 0.05), gather);
          inside = true;
          inName = true;
        }
      }
    }

    // --- emission: out of the hand, along curved streams, into the spot ---
    float region = 0.5 + 0.5 * snoise(vec3(uv * 2.2 + rRnd(mk, 9u) * 7.0, 0.5));
    float delay = mix(region, pow(rRnd(id, 20u), 1.4), 0.45) * uFormT.x;
    float dur = uFormT.y * mix(0.7, 1.3, rRnd(id, 21u));
    bool streamer = rRnd(id, 23u) < 0.07;          // keeps flowing out of the hand
    float u;
    if (streamer) u = age > delay ? fract((age - delay) / max(dur, 0.05)) : 0.0;
    else u = clamp((age - delay) / max(dur, 0.05), 0.0, 1.0);
    float ue = 1.0 - pow(1.0 - u, 2.2);             // a burst of speed, then a calm arrival
    uint sk = hand * 13u + uint(layer) * 7u;
    float sA = rRnd(sk, 60u + st) * TAU;            // this stream's launch direction
    vec2 sDir = vec2(cos(sA), sin(sA));
    vec2 src = R.xy + rGauss2(id, 55u) * 0.02;
    float Ld = length(home.xy - src) + 0.4;
    vec2 inDir = normalize(home.xy - c + vec2(1e-4));
    vec2 p1 = src + sDir * Ld * mix(0.45, 0.75, rRnd(id, 22u));
    vec2 p2 = home.xy + inDir * S * mix(0.25, 0.5, rRnd(id, 25u)) + vec2(-inDir.y, inDir.x) * S * 0.2 * (rRnd(sk, 70u + st) - 0.5);
    float v1 = 1.0 - ue;
    vec2 b = v1 * v1 * v1 * src + 3.0 * v1 * v1 * ue * p1 + 3.0 * v1 * ue * ue * p2 + ue * ue * ue * home.xy;
    // streams split into smaller streams and join again
    vec2 tg = normalize(p1 - src + (p2 - p1) * ue + vec2(1e-4));
    vec2 nb = vec2(-tg.y, tg.x);
    float sub = float(id % 3u) - 1.0;
    b += nb * sub * 0.12 * sin(3.14159 * ue) * (0.6 + 0.4 * rRnd(sk, 80u + st));
    // living turbulence along the way, gone on arrival
    b += nb * 0.05 * snoise(vec3(ue * 4.0, float(st) * 2.3 + float(hand), t * 0.35)) * (1.0 - ue);
    tgt = vec3(b, mix(0.08 * (rRnd(id, 54u) - 0.5), home.z, ue));

    // --- letting go: the edges detach first, particles drift away along the flow and melt back into the web ---
    float relU = clamp(rel / max(uRelTime, 0.1), 0.0, 1.0);
    float od = mix(0.0, 0.5, core) + rRnd(id, 24u) * 0.15;
    float ou = smoothstep(od, od + 0.4, relU);
    float oue = ou * ou * (3.0 - 2.0 * ou);
    vec2 driftDir = normalize(flow + (uv - 0.5) * 1.2 + vec2(1e-4));
    vec3 drift = vec3(driftDir * mix(0.3, 1.2, rRnd(id, 26u)) * oue
                    + vec2(snoise(vec3(home.xy * 1.2, t * 0.2 + 5.0)), snoise(vec3(home.xy * 1.2 + 4.0, t * 0.2))) * 0.25 * oue,
                      (rRnd(id, 27u) - 0.5) * 0.4 * oue);
    tgt = mix(tgt, home + drift, smoothstep(0.0, 0.1, ou));
    // back in the web: take its colour at the spot it drifts to
    vec3 webCol2 = textureLod(tWall, wallTex(home.xy + drift.xy), 0.0).rgb;

    // --- always alive: trembling around the spot once arrived ---
    float ph = rRnd(id, 30u) * TAU;
    vec3 n = vec3(snoise(vec3(uv * 6.0, t * 0.35 + ph)), snoise(vec3(uv * 6.0 + 9.1, t * 0.35 - ph)), snoise(vec3(uv * 6.0 - 4.7, t * 0.25)));
    float arrived = smoothstep(0.85, 1.0, u) * (1.0 - ou);
    tgt += n * uLook.z * (1.0 + 0.6 * rRnd(id, 31u)) * mix(0.4, 1.0, arrived);
    // keep the image registered on the wall while particles move in depth
    float camD = max(uLook.w, 1.0);
    tgt.xy = (tgt.xy - uView.xy) * (camD - tgt.z) / camD + uView.xy;

    // --- look: the colour of its spot on the way, the material on arrival, the web's again once released ---
    float colMix = smoothstep(0.35, 1.0, ue);
    vec3 col = mix(matCol * 1.3, matCol * 1.12, colMix);   // 1.12: the sprite darkens a little
    col = mix(col, webCol2, smoothstep(0.3, 1.0, ou));
    col *= mix(0.92, 1.08, rRnd(id, 41u));
    float alpha = smoothstep(0.0, 0.06, u) * mix(0.7, 1.0, colMix) * (1.0 - smoothstep(0.6, 1.0, ou)) * looseFade;
    if (!inside) alpha = 0.0;
    float size = uLook.x * mix(0.8, 1.3, pow(rRnd(id, 40u), 1.5)) * mix(0.7, 1.0, colMix) * looseSize;
    targetCol = vec4(col, alpha);
    targetSz = inside && u > 0.0 ? size : 0.0;
    // settled: a second after arriving, a particle locks onto its spot (blobW 3) so the photo stays sharp
    bool settled = !streamer && (age - delay - dur) > 1.0 && ou <= 0.0 && looseFade > 0.999 && !inName;
    blobW = streamer ? 2.0 : (settled ? 3.0 : 1.0);   // streamers restart at the hand: the sim snaps them
  }
  springStep(id, prevP, prevV, prevC, tgt, targetCol, targetSz, blobW, uSim, uPhys);
}`;

// ─── Drawing the particles: a sprite of a fixed pixel size each ────────────
// (pointsprite_points, sizeaffectedbyfov off: the sizes are pixels of a 1280 px wide render)
export const pointsVertex = /* glsl */`
uniform sampler2D tP, tC;
uniform float uN, uPx;
varying vec4 vC;
void main(){
  ivec2 ij = ivec2(gl_VertexID % int(uN), gl_VertexID / int(uN));
  vec4 P = texelFetch(tP, ij, 0);
  vC = texelFetch(tC, ij, 0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(P.xyz, 1.0);
  gl_PointSize = P.w * uPx;
  if (vC.a <= 0.002 || P.w <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // invisible: off screen
}`;
// The web's sprite (glow.wgsl, glsl_sphere of geo_particles): a soft, luminous point with a faint halo
export const glowFragment = /* glsl */`
varying vec4 vC;
void main(){
  vec2 p = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
  float r2 = dot(p, p);
  float core = exp(-r2 * 4.5);
  float halo = exp(-r2 * 1.4) * 0.3;
  float a = clamp(core + halo, 0.0, 1.0) * (1.0 - smoothstep(0.8, 1.0, sqrt(r2)));
  vec3 n = vec3(p, sqrt(max(1.0 - r2, 0.0)));
  float light = 0.85 + 0.3 * max(dot(n, normalize(vec3(-0.45, 0.55, 0.70))), 0.0);
  gl_FragColor = vec4(vec3(light) * vC.rgb, a * vC.a);
}`;
// The material particles' sprite (sprite.wgsl): a small, crisp lit sphere, so materials stay sharp
export const spriteFragment = /* glsl */`
varying vec4 vC;
void main(){
  vec2 p = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
  float r = length(p);
  float a = 1.0 - smoothstep(0.86, 1.0, r);           // crisp anti-aliased round edge
  vec3 n = vec3(p, sqrt(max(1.0 - r * r, 0.0)));      // sphere normal
  vec3 L = normalize(vec3(-0.45, 0.55, 0.70));        // light from top-left front
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.25;
  gl_FragColor = vec4(vec3(0.5 + 0.75 * diff + spec) * vC.rgb, a * vC.a);
}`;

// ─── The image chain (compositor.js): full-screen passes ───────────────────
export const quadVertex = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// The fold texture (folds.wgsl, glsl_folds): meandering ridged folds like ruffled fabric, once per frame.
// fold = (wall w, wall h, time, -). Out: r = light term, g = fold height (0 = crease, 1 = crest)
export const foldsFragment = /* glsl */`
uniform vec4 uFold;
varying vec2 vUv;
${NOISE}
float foldHeight(vec2 q, float t){
  float r1 = 1.0 - abs(snoise(vec3(q * 1.5, t * 0.035 + 5.0)));
  float r2 = 1.0 - abs(snoise(vec3(q * 3.4 + 3.3, t * 0.05)));
  return 0.65 * r1 * r1 + 0.35 * r2 * r2;
}
void main(){
  float t = uFold.z;
  vec2 p = (vUv - 0.5) * uFold.xy;      // wall position (m)
  vec2 w = 0.35 * vec2(snoise(vec3(p * 0.5, t * 0.025 + 11.0)), snoise(vec3(p * 0.5 + 4.1, t * 0.025 + 11.0)));
  vec2 q = p + w;
  float E = 0.018;
  float h = foldHeight(q, t);
  float hx = foldHeight(q + vec2(E, 0.0), t);
  float hy = foldHeight(q + vec2(0.0, E), t);
  vec3 n = normalize(vec3(-(hx - h) / E * 1.1, -(hy - h) / E * 1.1, 1.0));
  vec3 L = normalize(vec3(-0.5, 0.6, 0.62));
  float lam = max(dot(n, L), 0.0);
  float cavity = mix(0.18, 1.0, smoothstep(0.05, 0.7, h));
  gl_FragColor = vec4((0.12 + 1.25 * lam) * cavity, h, 0.0, 1.0);
}`;

// Colour grade (grade.wgsl, glsl_grade): vibrance lifts muted materials most, a gentle S-curve, warmth, exposure.
// g = (vibrance, contrast, warmth, exposure)
export const gradeFragment = /* glsl */`
uniform sampler2D tScene;
uniform vec4 uGrade;
varying vec2 vUv;
void main(){
  vec3 c = texture(tScene, vUv).rgb;
  c *= 1.0 + uGrade.w;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float boost = uGrade.x * (1.0 - smoothstep(0.0, 0.6, sat));
  c = mix(vec3(lum), c, 1.0 + boost + 0.25 * uGrade.x);
  c *= vec3(1.0 + uGrade.z, 1.0, 1.0 - uGrade.z);
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uGrade.y);
  gl_FragColor = vec4(c, 1.0);
}`;

// Innovation names as clean text, gliding through the web (words.wgsl, glsl_words). tw/words.js decides where
// every word is; this only draws them: the word's slice of the concept names, rotated and bent along its path.
//   uWords = (text height (m), opacity of drifting words, opacity of a material's own name, web tint)
// Output: premultiplied colour, transparent background.
export const MAX_WORDS = 6;   // word slots (tw/words.js MAX_WORDS)
export const wordsFragment = /* glsl */`
uniform highp sampler2DArray tConcepts;   // one slice per concept id, text coverage in .r, v up
uniform sampler2D tGrade;
uniform highp sampler2D tHands;
uniform vec4 uView, uWords;
uniform vec2 uConceptSize;
varying vec2 vUv;
void main(){
  vec3 web = texture(tGrade, vUv).rgb;
  vec2 p = uView.xy + (vUv - 0.5) * uView.zw;
  vec2 ts = uConceptSize;
  float asp = ts.x / ts.y;
  float h = uWords.x;
  float wl = max(dot(web, vec3(0.299, 0.587, 0.114)), 1e-3);
  vec3 tint = clamp(web / wl * 0.85, 0.0, 1.2);   // the hue of the web here, at text brightness
  vec4 acc = vec4(0.0);
  for (int i = 0; i < ${MAX_WORDS}; i++) {
    vec4 A = texelFetch(tHands, ivec2(i, 5), 0);
    vec4 B = texelFetch(tHands, ivec2(i, 6), 0);
    if (B.x <= 0.002) continue;
    vec2 d = p - A.xy;
    float c = cos(A.z), s = sin(A.z);
    vec2 l = vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
    l.y -= A.w * l.x * l.x;                     // the line follows its path
    vec2 tuv = vec2(0.5 + l.x / (h * asp), 0.5 + l.y / h);
    if (any(lessThan(tuv, vec2(0.0))) || any(greaterThan(tuv, vec2(1.0)))) continue;
    // slightly soft letters (4 taps): they sit in the web instead of on top of it
    vec2 px = vec2(0.6) / ts;
    float layer = floor(B.y + 0.5);
    float a = 0.25 * (textureLod(tConcepts, vec3(tuv + vec2(px.x, px.y), layer), 0.0).r
                    + textureLod(tConcepts, vec3(tuv + vec2(-px.x, px.y), layer), 0.0).r
                    + textureLod(tConcepts, vec3(tuv + vec2(px.x, -px.y), layer), 0.0).r
                    + textureLod(tConcepts, vec3(tuv + vec2(-px.x, -px.y), layer), 0.0).r);
    bool own = B.w > 0.5;
    float al = a * B.x * (own ? uWords.z : uWords.y);
    vec3 col = mix(vec3(0.95, 0.94, 0.92), tint, uWords.w * (own ? 0.5 : 1.0));
    acc = vec4(col * al + acc.rgb * (1.0 - al), al + acc.a * (1.0 - al));
  }
  gl_FragColor = acc;
}`;

// Separable gaussian blur (three's GaussianBlurNode in TouchWall: bloom_blur and blur_halo), one direction
// per pass; uDir = one texel step, uSigma in texels of this target
export const blurFragment = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uDir;
uniform float uSigma;
varying vec2 vUv;
void main(){
  vec4 acc = texture(tSrc, vUv);
  float wsum = 1.0;
  int r = int(ceil(uSigma * 2.5));
  for (int i = 1; i <= 24; i++) {
    if (i > r) break;
    float w = exp(-float(i * i) / (2.0 * uSigma * uSigma));
    acc += (texture(tSrc, vUv + uDir * float(i)) + texture(tSrc, vUv - uDir * float(i))) * w;
    wsum += 2.0 * w;
  }
  gl_FragColor = acc / wsum;
}`;

// The web and the material particles (composite.wgsl: glsl_reveal + glsl_halo): the wall behind each
// material's silhouette darkens a little (soft and grainy), the material particles go on top, over the
// words; then the name halo: the image darkens softly behind the words, the words laid on top again.
//   uRevC = (shape size (m), lift (0..1 of size), -, time) · uTiming = (formation, travel, release time (s), -)
//   uLookC = (backing darkness, reveal on 0/1, name halo, -)
export const compositeFragment = /* glsl */`
uniform sampler2D tGrade, tReveal, tWords, tWordsBlur;
uniform highp sampler2DArray tCut;
uniform highp sampler2D tHands;
uniform vec4 uView, uRevC, uTiming, uLookC;
uniform vec2 uSize;   // this image in pixels
varying vec2 vUv;
float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// blurred colour / alpha of the material around q (radius r in 0..1 units)
vec4 blurCut(vec2 q, float layer, float r){
  float l = floor(layer + 0.5);
  vec4 acc = textureLod(tCut, vec3(q, l), 0.0);
  for (int i = 0; i < 10; i++) {
    float a = float(i) * 0.6283185 + 0.3;
    vec2 o = vec2(cos(a), sin(a)) * r * (i % 2 == 0 ? 1.0 : 0.55);
    acc += textureLod(tCut, vec3(clamp(q + o, 0.0, 1.0), l), 0.0);
  }
  return acc / 11.0;
}
void main(){
  vec3 col = texture(tGrade, vUv).rgb;
  vec4 rv = texture(tReveal, vUv);
  vec4 wd = texture(tWords, vUv);
  float wb = texture(tWordsBlur, vUv).a;
  if (uLookC.y > 0.5) {
    vec2 halfW = uView.zw * 0.5;
    vec2 p = (vUv - 0.5) * uView.zw + uView.xy;   // wall position (m), z = 0
    // pixels of a 1280 px wide render, as in TouchDesigner (the grain size depends on it)
    vec2 px = vUv * vec2(1280.0, 1280.0 * uSize.y / uSize.x);
    float t = uRevC.w;
    for (int k = 0; k < 8; k++) {
      vec4 R = texelFetch(tHands, ivec2(k, 0), 0);
      if (R.w < 0.0) continue;
      // follows the particles: grows while they arrive, shrinks while they flow back out
      vec2 ar = texelFetch(tHands, ivec2(k, 1), 0).xy;
      float formed = smoothstep(0.15, 1.0, ar.x / max(uTiming.x + uTiming.y, 0.1));
      float left = ar.y > 0.0 ? 1.0 - smoothstep(0.0, 0.8, ar.y / max(uTiming.z, 0.1)) : 1.0;
      float appear = formed * left;
      if (appear <= 0.001) continue;
      float S = min(uRevC.x, min(uView.z, uView.w) * 0.95);
      vec2 c = clamp(R.xy + vec2(0.0, uRevC.y * S), -halfW + S * 0.5, halfW - S * 0.5);
      vec2 q = (p - c) / S + 0.5;
      if (any(lessThan(q, vec2(-0.08))) || any(greaterThan(q, vec2(1.08)))) continue;
      vec4 wide = blurCut(clamp(q, 0.0, 1.0), R.w, 0.05);
      // darken the wall behind the silhouette so the material reads clearly
      float grain = 0.75 + 0.25 * hash12(floor(px / 3.0) + floor(t * 4.0));
      col *= 1.0 - smoothstep(0.15, 0.75, wide.a) * uLookC.x * appear * grain;
    }
  }
  // the material particles over the words (premultiplied), on top of the wall
  vec4 top = rv + wd * (1.0 - rv.a);
  col = col * (1.0 - top.a) + top.rgb;
  // glsl_halo: darken behind dense word coverage, lay the words on top again
  float m = smoothstep(0.08, 0.24, wb);
  col *= 1.0 - uLookC.z * m;
  col = mix(col, wd.rgb + col * (1.0 - wd.a), m);
  gl_FragColor = vec4(col, 1.0);
}`;

// Particle density of the whole wall, small and blurred (density.wgsl: density_src + density_blur, 192 x 80):
// the "pressure" for the repulsion, read one frame later. Out: density in .r
export const densityFragment = /* glsl */`
uniform sampler2D tWall, tReveal, tWords;
varying vec2 vUv;
void main(){
  vec2 cell = 1.0 / vec2(192.0, 80.0);
  float sum = 0.0;
  float wsum = 0.0;
  for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) {
    vec2 o = vec2(float(x), float(y));
    float w = exp(-dot(o, o) / (2.0 * 1.33 * 1.33));   // filter size 4 ~ 3 sigma
    vec2 q = vUv + o * cell;
    vec4 rv = textureLod(tReveal, q, 0.0);
    float r = textureLod(tWall, q, 0.0).r + rv.r + textureLod(tWords, q, 0.0).r * (1.0 - rv.a);
    sum += r * w;
    wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, 0.0, 0.0, 1.0);
}`;

// ─── A screen showing part of the image (wall.js screen()) ─────────────────
// The finished image plus its bloom (bloom_add), raw display values as TouchDesigner shows them.
export const screenVertex = /* glsl */`
uniform vec4 uRect;   // the part of the image on this screen: u0, v0, du, dv
varying vec2 vUv;
void main(){
  vUv = uRect.xy + uv * uRect.zw;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const screenFragment = /* glsl */`
uniform sampler2D tImage, tBloom;
uniform float uBloom, uDim;
varying vec2 vUv;
void main(){
  vec3 c = texture(tImage, vUv).rgb + texture(tBloom, vUv).rgb * uBloom;
  gl_FragColor = vec4(c * uDim, 1.0);
}`;
