// ─── GLSL: GPU simulation and particle rendering ───────────────────────────

const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec3 snoise3(vec3 x){ return vec3(snoise(x), snoise(x+vec3(-19.1,33.4,47.2)), snoise(x+vec3(74.2,-124.5,99.4))); }
vec3 curl(vec3 p){
  const float e=0.1; vec3 dx=vec3(e,0.0,0.0), dy=vec3(0.0,e,0.0), dz=vec3(0.0,0.0,e);
  vec3 x0=snoise3(p-dx), x1=snoise3(p+dx), y0=snoise3(p-dy), y1=snoise3(p+dy), z0=snoise3(p-dz), z1=snoise3(p+dz);
  return vec3((y1.z-y0.z)-(z1.y-z0.y), (z1.x-z0.x)-(x1.z-x0.z), (x1.y-x0.y)-(y1.x-y0.x)) / (2.0*e);
}
`;

// Particles live on the screens: the corridor screens on both walls, the portal and the interactive screen.
// Which one follows from where a particle's home is: 0 = Wall 1 (x < 0), 1 = Wall 2 (x > 0), 2 = the
// portal (z < 0, its two LED walls), 3 = the interactive screen (z > 0).
const WALLS = /* glsl */`
uniform float uTime;
uniform vec3 uO1, uN1, uO2, uN2;   // walls: a point on it, normal into the room
uniform vec3 uBox;                 // half-size of the room, centred above the middle of the floor
uniform vec3 uEnd;                 // interactive screen: z, half-width, height
uniform vec4 uScreen;              // corridor screens: |z| of the outer and inner TV's centres (the same either side of the middle), half-width
uniform vec2 uScreenY;             // their bottom, top
uniform vec4 uArch;                // portal: z, half its inside width, its height, half its depth
float wallOf(vec3 home){
  if (abs(home.z) > (uBox.z + uEnd.x) * 0.5) return home.z < 0.0 ? 2.0 : 3.0;
  return home.x < 0.0 ? 0.0 : 1.0;
}
vec3 wallNormal(float w){ return w == 0.0 ? uN1 : w == 1.0 ? uN2 : vec3(0.0, 0.0, -1.0); }
// The portal's LED walls: their normal points into the passage
vec3 archNormal(vec3 p){ return vec3(p.x < 0.0 ? 1.0 : -1.0, 0.0, 0.0); }
vec3 surfNormal(vec3 p, float w){ return w == 2.0 ? archNormal(p) : wallNormal(w); }
vec3 onWall(vec3 p, float w){
  // the portal: onto the nearest of its walls (one drifting up past the ceiling fades out there, see outside)
  if (w == 2.0) return vec3(p.x < 0.0 ? -uArch.y : uArch.y, p.y, p.z);
  if (w == 3.0) { p.z = uEnd.x; return p; }
  vec3 n = wallNormal(w);
  return p - n * dot(p - (w == 0.0 ? uO1 : uO2), n);
}
`;

export const velShader = /* glsl */`
uniform float uDt;
uniform sampler2D tHome;
uniform vec4 uWalker;        // the walking visitor: xyz = body position, w = reach of their wind
uniform vec3 uWalkerVel;     // their walking direction × windShift
uniform vec3 uWind;          // the sweep: its push, its width along the wall, its wake behind the visitor
uniform vec4 uWindK;         // how strongly they carry the cloud along, per surface (0 when standing or not walking)
uniform float uFold, uFoldScale, uFoldSpeed, uNoiseScale, uNoiseSpeed, uFlow, uHomeK, uDrag, uMaxSpeed;
${NOISE}
${WALLS}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv), V = texture2D(textureVelocity, uv), H = texture2D(tHome, uv);
  float w = wallOf(H.xyz);
  vec3 p = P.xyz, v = V.xyz;

  // where this particle belongs: its place in the cloud
  vec3 home = H.xyz;
  float fold = uFold, flow = uFlow, homeK = uHomeK;

  // rest shape: home displaced by slow, coherent noise → folding sheets
  vec3 ft = vec3(uTime * uFoldSpeed, 0.0, uTime * uFoldSpeed * 0.7);
  // the visitor walking by sweeps over the cloud: a band right where they are, short ahead of them (half of
  // windAlong) and trailing far behind (uWind.z), moves along the wall with them and pushes the particles in it
  // their way, so the sweep travels across the screen with them and leaves a wake (also when they pass fast);
  // behind it the particles drift back. Only the distance along the wall counts for the band (the whole height
  // of the wall beside them); away from the wall it fades over windReach.
  vec3 wd = uWalkerVel / max(length(uWalkerVel), 1e-4);
  vec3 dw = p - uWalker.xyz, nw = surfNormal(p, w);
  float across = dot(dw, nw), ahead = dot(dw - nw * across, wd);
  float reach = ahead > 0.0 ? uWind.y * 0.5 : uWind.z;
  float carry = (w == 0.0 ? uWindK.x : w == 1.0 ? uWindK.y : w == 2.0 ? uWindK.z : uWindK.w)
              * exp(-ahead * ahead / (reach * reach) - across * across / (uWalker.w * uWalker.w));
  vec3 rest = home + uWalkerVel * carry
                   + snoise3(home * uFoldScale + ft) * fold
                   + snoise3(home * uFoldScale * 2.3 + 11.0 + ft * 1.6) * fold * 0.35;
  vec3 f = curl(p * uNoiseScale + vec3(0.0, 0.0, uTime * uNoiseSpeed)) * flow * (1.0 + carry);
  f += (rest - p) * homeK;
  f += wd * carry * uWind.x;

  v += f * uDt;
  v *= exp(-uDrag * uDt);
  float sp = length(v);
  if (sp > uMaxSpeed) v *= uMaxSpeed / sp;
  vec3 n = surfNormal(p, w);
  v -= n * dot(v, n);         // move only within the wall
  gl_FragColor = vec4(v, 0.0);
}`;

export const posShader = /* glsl */`
uniform float uDt;
uniform sampler2D tHome;
${WALLS}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv), V = texture2D(textureVelocity, uv);
  gl_FragColor = vec4(onWall(P.xyz + V.xyz * uDt, wallOf(texture2D(tHome, uv).xyz)), P.w);
}`;

// N = number of categories (sizes the colour array)
export const pointsVertex = N => /* glsl */`
uniform sampler2D tPos, tVel, tHome, tNodes;
uniform float uSize, uPR, uRefDist, uNodes;
uniform vec2 uFog;
uniform vec4 uWallAlpha;
uniform vec3 uShadow, uLight;      // theme: what shadows sink into, highlight colour
uniform float uShadowMix, uBoost;
uniform float uCalm;               // emergency: everything calms down and dims, so the exits stand out
uniform float uDim;                // seen in a wall mirror: a little dimmer
uniform float uFoil;               // drawn in the portal's foil ceiling: only the portal's own walls
${WALLS}
uniform vec3 uCatColor[${N}];
attribute vec2 ref;
attribute float rnd;
varying vec3 vColor;
varying float vAlpha;
void main(){
  vec4 P = texture2D(tPos, ref), V = texture2D(tVel, ref), H = texture2D(tHome, ref);
  // own material spot (memory, glow, category, partner) and its partner of a neighbouring category
  vec4 S = texture2D(tNodes, vec2((H.w + 0.5) / uNodes, 0.25)), Q = texture2D(tNodes, vec2((S.a + 0.5) / uNodes, 0.25));
  vec3 A = texture2D(tNodes, vec2((H.w + 0.5) / uNodes, 0.75)).xyz, AB = texture2D(tNodes, vec2((S.a + 0.5) / uNodes, 0.75)).xyz - A;
  float mem = S.r, glow = S.g;
  // materials blend: the further a particle has drifted toward the neighbouring category, the more it takes its colour
  float bl = smoothstep(0.0, 1.0, clamp(dot(P.xyz - A, AB) / max(dot(AB, AB), 1e-4), 0.0, 1.0));
  vec3 base = mix(uCatColor[int(S.b + 0.5)], uCatColor[int(Q.b + 0.5)], bl);
  float w = wallOf(H.xyz);
  // fake volumetric light: particles flowing toward the light are lighter, others sink toward the background
  vec3 dir = V.xyz / (length(V.xyz) + 1e-4);
  float t = clamp(0.35 + 0.6 * rnd + 0.35 * dot(dir, normalize(vec3(-0.4, 0.7, 0.55))), 0.0, 1.0);
  vec3 col = mix(mix(base, uShadow, uShadowMix), base * uBoost, t);
  col = mix(col, uLight, clamp(length(V.xyz) * 0.06, 0.0, 0.3));   // highlights: blanc ivoire
  float rush = smoothstep(2.0, 5.5, length(V.xyz));          // blown along by someone passing: brighter, larger
  col = mix(col, uLight, rush * 0.45);
  col = mix(col, base * 1.25, mem * 0.5);                    // remembered materials glow
  col = mix(col, uLight, glow * 0.4);                        // touched, or chosen on the touch wall
  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uSize * uPR * (0.45 + rnd) * (1.0 + mem * 0.7 + glow * 0.5 + rush * 0.4) * (uRefDist / -mv.z),
                     uSize * uPR * 4.0);                  // close to the camera: grain, not blobs
  float fog = smoothstep(uFog.x, uFog.y, -mv.z);             // far particles fade into the room
  vAlpha = mix(0.85, 0.4, fog) * uDim * (1.0 - 0.75 * uCalm)
         * (w == 0.0 ? uWallAlpha.x : w == 1.0 ? uWallAlpha.y : w == 2.0 ? uWallAlpha.z : uWallAlpha.w);
  // only what lands on a screen is shown: soft cut-off at its edges
  float outside;
  if (w < 1.5) outside = max(min(abs(abs(P.z) - uScreen.x), abs(abs(P.z) - uScreen.y)) - uScreen.z,
                            abs(P.y - (uScreenY.x + uScreenY.y) * 0.5) - (uScreenY.y - uScreenY.x) * 0.5);
  else if (w == 2.0) outside = max(max(-P.y, P.y - uArch.z), abs(P.z - uArch.x) - uArch.w);
  else outside = max(abs(P.x) - uEnd.y, abs(P.y - uEnd.z * 0.5) - uEnd.z * 0.5);
  vAlpha *= 1.0 - smoothstep(0.0, 0.04, outside);   // (a screen has a hard edge)
  // in a wall mirror (uDim < 1) only the corridor screens are reflected: seen at a grazing angle the portal
  // and the interactive screen far away would otherwise pile up into a white blur (the reflection isn't
  // occluded by the curtains). In the portal's foil ceiling only its own LED walls.
  if (uDim < 1.0 && (uFoil > 0.5 ? w != 2.0 : w > 1.5)) vAlpha = 0.0;
  vColor = col;
}`;

export const pointsFragment = /* glsl */`
varying vec3 vColor;
varying float vAlpha;
void main(){
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, smoothstep(0.5, 0.15, d) * vAlpha);
  #include <colorspace_fragment>
}`;

// ─── The material wall (wall.js): the TouchDesigner particle system ─────────
// GLSL port of the WebGPU port (ThreeToTouchDesigner/src/shaders/*.wgsl) of the GLSL in AW_materiaalmuur.toe:
// glsl_field + glsl_sim (one pass, three outputs), glsl_sphere (the sprite), glsl_grade (on the screen).
// Same names, constants, salts and order. The forms come from the CPU (wall.js: makeForm), they're the same
// for every particle. Wall metres, centred on 0, y up, z toward the camera.
//   uWall = (width, height, restart 0/1, -) · uBlob = (forms, share in forms, radius min, max)
//   uShape = (seed, warp, edge dust, web brightness) · uFlow = (time, drift, shimmer, image cycle)
//   uTurb = (turbulence, depth, free share, -) · uVol = (-, depth fade, camera distance, shading)
//   uSim = (dt, response, damping, orbit) · uMisc = (point size px, photos, size of the state textures, -)
//   uTouch[k] = (x, y, strength, radius) · uForm[4k..4k+3] = (c, z, r), (cos, sin, stretch), (pid, pidB, blend, -), (tilt, -, -)
export const WALL_TOUCHES = 4;
export const wallSim = /* glsl */`
precision highp float;
precision highp int;
uniform sampler2D tP, tV, tC;
uniform highp sampler2DArray tPhotos;
uniform vec4 uWall, uBlob, uShape, uFlow, uTurb, uVol, uSim, uMisc;
uniform vec4 uTouch[${WALL_TOUCHES}];
uniform vec4 uForm[32];
layout(location = 0) out vec4 oP;
layout(location = 1) out vec4 oV;
layout(location = 2) out vec4 oC;
${NOISE}
const float TAU = 6.28318530718;
const float SIGMA = 0.42;        // gaussian spread of a form, in units of its radius
const float PHOTO_SPAN = 0.9;    // the photo covers -0.9..0.9 radius around the centre
const float COLOR_TIME = 0.7;    // seconds for a colour change to settle (avg)
float sn(vec3 v){ return 1.1 * snoise(v); }   // NOISE_GAIN: matched to TDSimplexNoise

uint SEED;
uint hashU(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float rnd(uint i, uint salt){ return float(hashU((i * 0x9E3779B9u) ^ hashU(salt + SEED * 0x85EBCA6Bu))) / 4294967295.0; }
float simRnd(uint i, uint salt){ return float(hashU((i * 0x9E3779B9u) ^ hashU(salt))) / 4294967295.0; }
vec2 gauss2(uint i, uint salt){
  float r = sqrt(-2.0 * log(max(rnd(i, salt), 1e-6))), a = rnd(i, salt + 1u) * TAU;
  return r * vec2(cos(a), sin(a));
}
vec2 mirrorUV(vec2 uv){ return 1.0 - abs(1.0 - mod(uv, 2.0)); }
float sstep(float e0, float e1, float x){ float s = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return s * s * (3.0 - 2.0 * s); }
// TouchDesigner textures have v = 0 at the bottom, ours at the top
vec3 photo(vec2 uv, float pid){ return textureLod(tPhotos, vec3(uv.x, 1.0 - uv.y, floor(pid + 0.5)), 0.0).rgb; }

struct Form { vec2 c; float z; float r; mat2 rot; vec2 st; float pid; float pidB; float blendB; vec2 tilt; };
Form form(int k){
  vec4 a = uForm[k * 4], b = uForm[k * 4 + 1], c = uForm[k * 4 + 2], d = uForm[k * 4 + 3];
  return Form(a.xy, a.z, a.w, mat2(b.x, b.y, -b.y, b.x), b.zw, c.x, c.y, c.z, d.xy);
}
float formPid(Form f, uint id, uint salt){ return rnd(id, salt) < f.blendB ? f.pidB : f.pid; }
vec2 toLocal(Form f, vec2 p){ return (transpose(f.rot) * (p - f.c)) / (f.st * f.r); }
float formW(int k, vec2 p, float d2min, int own){   // how strongly form k holds point p
  vec2 l = toLocal(form(k), p);
  return exp(-0.5 * (dot(l, l) / (SIGMA * SIGMA) - d2min)) * (k == own ? 1.5 : 1.0);
}

vec2 warpField(vec2 p, float t){
  float s = float(SEED % 1000u) * 0.37 + t * 0.035;
  vec2 q = p * 0.55;
  vec2 d = vec2(sn(vec3(q, s)), sn(vec3(q + 17.3, s)));
  q *= 2.3;
  d += 0.5 * vec2(sn(vec3(q, s * 1.6 + 5.0)), sn(vec3(q + 9.1, s * 1.6 + 5.0)));
  return d;
}
vec3 turbulence(vec2 p, uint id, float t){
  float s = t * 0.07;
  vec3 broad = vec3(sn(vec3(p * 0.8 + 3.1, s)), sn(vec3(p * 0.8 + 11.7, s)), sn(vec3(p * 0.6 + 23.5, s * 0.8)));
  float ph = rnd(id, 14u) * 100.0;
  vec3 fine = vec3(sn(vec3(ph, 0.0, t * 0.18)), sn(vec3(ph, 7.0, t * 0.18)), sn(vec3(ph, 13.0, t * 0.15)));
  return broad + 0.5 * fine;
}
// the formation of touch T for the material with photo pid: 2-4 merged lobes a little off the hand, an
// irregular slowly evolving outline; loose > 0: a looser cloud around it. Returns p (xyz), fringe in w; uv out
vec4 formationPoint(uint id, uint ku, vec4 T, float pid, float t, float loose, out vec2 tuv){
  float R = T.w;
  uint key = uint(pid) * 31u + ku * 977u + 7u;
  uint nL = 2u + hashU(key + SEED) % 3u;
  float oa = rnd(key, 60u) * TAU + 0.9 * sin(t * 0.08 + rnd(key, 61u) * TAU);
  vec2 shapeOff = R * 0.3 * vec2(cos(oa), sin(oa));
  uint j = min(uint(rnd(id, 70u + ku) * float(nL)), nL - 1u);
  uint lk = key * 8u + j;
  float la = rnd(lk, 62u) * TAU + 0.6 * sin(t * 0.07 + rnd(lk, 63u) * TAU);
  float ld = j == 0u ? 0.0 : R * mix(0.45, 0.85, rnd(lk, 64u)) * (1.0 + 0.15 * sin(t * 0.06 + rnd(lk, 69u) * TAU));
  vec2 lc = shapeOff + ld * vec2(cos(la), sin(la));
  float lr = R * mix(0.55, 0.9, rnd(lk, 65u)) * (j == 0u ? 1.15 : 1.0) * (1.0 + 0.14 * sin(t * 0.11 + rnd(lk, 66u) * TAU));
  vec2 st = vec2(mix(0.8, 1.35, rnd(lk, 67u)), 1.0);
  float lo = rnd(lk, 68u) * TAU;
  float a = rnd(id, 72u + ku) * TAU, rr = sqrt(rnd(id, 74u + ku)), fringe = 0.0;
  if (loose > 0.0) { fringe = 0.6; rr = mix(1.0, 1.9, rnd(id, 75u + ku)); }
  else if (rnd(id, 76u + ku) < 0.06) { fringe = rnd(id, 77u + ku); rr = 1.0 + fringe * 0.5; }
  vec2 q = mat2(cos(lo), sin(lo), -sin(lo), cos(lo)) * (vec2(cos(a), sin(a)) * rr * st * lr);
  vec2 local = lc + q;
  float ns = float(key % 977u) * 0.13;
  vec2 nq = local / R * 1.4;
  local += R * 0.32 * vec2(sn(vec3(nq, ns + t * 0.11)), sn(vec3(nq + 7.7, ns + t * 0.11)));
  tuv = mirrorUV(0.5 + (local - shapeOff) / (2.0 * R * 1.5));
  return vec4(T.xy + local, 0.0, fringe);
}
float foldHeight(vec2 q, float t){
  float r1 = 1.0 - abs(sn(vec3(q * 1.5, t * 0.035 + 5.0))), r2 = 1.0 - abs(sn(vec3(q * 3.4 + 3.3, t * 0.05)));
  return 0.65 * r1 * r1 + 0.35 * r2 * r2;
}
vec2 surfShade(vec2 p, float t, float amount){
  vec2 w = 0.35 * vec2(sn(vec3(p * 0.5, t * 0.025 + 11.0)), sn(vec3(p * 0.5 + 4.1, t * 0.025 + 11.0)));
  vec2 q = p + w;
  const float E = 0.018;
  float h = foldHeight(q, t), hx = foldHeight(q + vec2(E, 0.0), t), hy = foldHeight(q + vec2(0.0, E), t);
  vec3 n = normalize(vec3(-(hx - h) / E * 1.1, -(hy - h) / E * 1.1, 1.0));
  float lam = max(dot(n, normalize(vec3(-0.5, 0.6, 0.62))), 0.0);
  float cavity = mix(0.18, 1.0, smoothstep(0.05, 0.7, h));
  return vec2(mix(1.0, min((0.12 + 1.25 * lam) * cavity, 1.12), amount), h);
}

void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy);
  uint id = uint(ij.y) * uint(uMisc.z) + uint(ij.x);
  vec4 prevP = texelFetch(tP, ij, 0), prevV = texelFetch(tV, ij, 0), prevC = texelFetch(tC, ij, 0);
  SEED = uint(uShape.x * 7919.0);

  // ── glsl_field: where does this particle want to be, in which colour? ──
  float t = uFlow.x, depth = uTurb.y, uPoint = uMisc.x;
  int nF = int(uBlob.x);
  vec2 halfW = uWall.xy * 0.5;
  vec2 p0; float z0, alpha, core, edge = 0.0;
  int own = -1;
  if (rnd(id, 1u) < uBlob.y) {
    // a point inside one of the forms
    own = min(int(rnd(id, 2u) * float(nF)), nF - 1);
    Form f = form(own);
    vec2 lg = gauss2(id, 3u) * SIGMA;
    float g = length(lg) / SIGMA;
    float sw = t * (0.05 + 0.04 * rnd(id, 9u)) / (0.6 + 0.4 * g);   // swirl: inner points a bit faster
    lg = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * lg;
    p0 = f.c + f.rot * (lg * f.st * f.r);
    float lens = sqrt(max(1.0 - g * g / 9.0, 0.0));                  // volume: a lens, thickest at the core
    z0 = f.z + (rnd(id, 15u) * 2.0 - 1.0) * depth * (0.18 * lens + 0.25 * smoothstep(1.0, 2.5, g));
    z0 += dot(p0 - f.c, f.tilt);
    core = exp(-0.5 * g * g);
    alpha = mix(0.22, 1.0, sstep(2.3, 0.7, g));
    edge = max(g - 1.2, 0.0) * uShape.z;
  } else {
    // the faint web over the whole wall, drifting very slowly
    vec2 u = vec2(rnd(id, 5u), rnd(id, 6u)) + t * 0.004 * vec2(1.0, 0.4);
    p0 = (fract(u) * 2.0 - 1.0) * halfW;
    z0 = (rnd(id, 15u) - 0.5) * depth * 1.4;
    core = 0.0;
    alpha = uShape.w;
  }
  // which form's photo colours this point: mostly the strongest here, softly mixed with the second
  // (weights recomputed per loop instead of kept in arrays: local arrays are slow on a headset's GPU)
  float d2min = 1e9, wsum = 0.0;
  for (int k = 0; k < 8; k++) {
    if (k >= nF) break;
    vec2 l = toLocal(form(k), p0);
    d2min = min(d2min, dot(l, l) / (SIGMA * SIGMA));
  }
  for (int k = 0; k < 8; k++) {
    if (k >= nF) break;
    wsum += formW(k, p0, d2min, own);
  }
  float pick = rnd(id, 7u) * wsum;
  int chosen = nF - 1;
  for (int k = 0; k < 8; k++) {
    if (k >= nF) break;
    pick -= formW(k, p0, d2min, own);
    if (pick <= 0.0) { chosen = k; break; }
  }
  int alt = chosen; float wAlt = 0.0;
  for (int k = 0; k < 8; k++) {
    if (k >= nF) break;
    float wk = formW(k, p0, d2min, own);
    if (k != chosen && wk > wAlt) { wAlt = wk; alt = k; }
  }
  Form fc = form(chosen);
  vec3 col = photo(mirrorUV(0.5 + toLocal(fc, p0) / (2.0 * PHOTO_SPAN)), formPid(fc, id, 30u));
  if (alt != chosen) {
    Form fa = form(alt);
    vec3 colA = photo(mirrorUV(0.5 + toLocal(fa, p0) / (2.0 * PHOTO_SPAN)), formPid(fa, id, 31u));
    col = mix(col, colA, 0.15 * wAlt / (formW(chosen, p0, d2min, own) + wAlt));   // light touch: mixing photos greys them
  }
  // organic warp, plus dust that streams outward and swirls at the edges
  vec2 wv = warpField(p0, t);
  vec2 pos = p0 + wv * uShape.y * 0.45;
  if (own >= 0 && edge > 0.0) {
    Form f = form(own);
    vec2 outDir = normalize(p0 - f.c + 1e-5);
    float stream = fract(rnd(id, 8u) + t * 0.03 * (0.5 + rnd(id, 10u)));
    pos += (outDir * stream + wv * 0.6) * edge * f.r * 0.35;
    alpha *= 1.0 - 0.6 * stream;
  }
  // shimmer
  float sp = 0.8 + 1.6 * rnd(id, 11u), sph = rnd(id, 12u) * TAU;
  pos += uFlow.z * 0.006 * vec2(sin(t * sp + sph), cos(t * sp * 1.3 + sph));
  // 3D turbulence: mostly in depth, so photos stay readable, plus a slow swirl through depth
  float ti = mix(0.35, 1.65, rnd(id, 13u)) * uTurb.x;
  vec3 tv = turbulence(p0, id, t) * ti;
  vec3 pos3 = vec3(pos + tv.xy * 0.05, z0 + tv.z * depth * 0.7);
  float swz = 0.08 * ti * sin(t * (0.06 + 0.05 * rnd(id, 16u)) + rnd(id, 17u) * TAU);
  pos3.x += swz * 0.12;
  pos3.z += swz * depth;
  float size = uPoint * mix(0.75, 1.15, core);
  vec2 shadeP = pos;
  float formE = 0.0;

  // touch: around every hand the material of the strongest form there assembles itself
  for (int k = 0; k < ${WALL_TOUCHES}; k++) {
    vec4 T = uTouch[k];
    float s = T.z;
    if (s <= 0.001) continue;
    float R = T.w;
    uint ku = uint(k);
    float se = s * s * (3.0 - 2.0 * s);
    int fk = 0; float best = 1e9;
    for (int j = 0; j < 8; j++) {
      if (j >= nF) break;
      vec2 l = toLocal(form(j), T.xy);
      if (dot(l, l) < best) { best = dot(l, l); fk = j; }
    }
    float tpid = formPid(form(fk), id, 32u + ku);
    vec2 dvec = pos3.xy - T.xy;
    float dl = length(dvec);
    float join = 0.02 + 0.75 * exp(-(dl * dl) / (2.2 * R * 2.2 * R));   // nearby particles join, no boundary
    if (rnd(id, 50u + ku) < join) {
      float delay = rnd(id, 40u + ku) * 0.5;
      float e = smoothstep(delay, delay + 0.5, se);
      float freeChance = clamp(uTurb.z + 0.15 * sin(t * 0.13 + rnd(id, 45u + ku) * TAU), 0.0, 1.0);
      vec4 fp; vec2 tuv; vec3 tp; float targetAlpha, targetSize;
      if (rnd(id, 46u + ku) < freeChance) {
        // a free particle, drifting loosely in a cloud around the shape
        fp = formationPoint(id, ku, T, tpid, t, 1.0, tuv);
        vec2 fl = vec2(sn(vec3(fp.xy * 1.3, t * 0.06 + 2.0)), sn(vec3(fp.xy * 1.3 + 5.0, t * 0.06 + 2.0)));
        tp = fp.xyz + vec3(fl * 0.12 * R, 0.0) + tv * vec3(0.04, 0.04, depth * 0.35);
        targetAlpha = 0.6;
        targetSize = uPoint * 0.8;
      } else {
        // the product: a flat, dense organic shape, so the photo reads clearly
        fp = formationPoint(id, ku, T, tpid, t, 0.0, tuv);
        tp = fp.xyz;
        targetAlpha = mix(1.0, 0.35, fp.w);
        targetSize = uPoint * mix(0.85, 0.7, fp.w);
        formE = max(formE, e * (1.0 - fp.w));
      }
      pos3 = mix(pos3, tp, e);
      shadeP = mix(shadeP, tp.xy, e);
      col = mix(col, photo(tuv, tpid), e * (1.0 - 0.6 * fp.w));
      alpha = mix(alpha, targetAlpha, e);
      size = mix(size, targetSize, e);
    } else {
      // the rest of the web makes a little room and dims behind the formation
      float fall = exp(-(dl * dl) / (1.6 * R * 1.6 * R)) * se;
      pos3.xy += normalize(dvec + 1e-5) * fall * R * 0.06;
      alpha *= 1.0 - 0.45 * fall;
    }
  }
  if (id < uint(${WALL_TOUCHES})) alpha = 0.0;   // TouchDesigner's invisible probes

  pos3.xy = clamp(pos3.xy, -halfW * 1.05, halfW * 1.05);
  vec2 shade = surfShade(shadeP, t, uVol.w * (1.0 - 0.45 * formE));   // light and shadow on the folds
  col *= shade.x;
  pos3.z += (shade.y - 0.45) * depth * 0.25;
  col *= mix(1.0, 1.18, formE);
  float camD = max(uVol.z, 1.0);
  pos3.xy *= (camD - pos3.z) / camD;     // keep each particle on its spot in the image while it moves in depth
  size *= clamp(1.0 + pos3.z * 0.35, 0.7, 1.3);
  alpha *= clamp(1.0 + min(pos3.z, 0.0) * uVol.y, 0.25, 1.0);
  vec4 targetCol = vec4(col, alpha);

  // ── glsl_sim: a slow, soft, damped spring toward the target ──
  if (uWall.z > 0.5) { oP = vec4(pos3, size); oV = vec4(0.0); oC = targetCol; return; }
  vec3 p = prevP.xyz, v = prevV.xyz;
  float dt = clamp(uSim.x, 0.0, 1.0 / 30.0);
  float w = mix(0.8, 2.0, simRnd(id, 1u)) * uSim.y;
  vec3 acc = (pos3 - p) * (w * w) - v * (2.0 * uSim.z * w);
  if (uSim.w > 0.0) for (int k = 0; k < ${WALL_TOUCHES}; k++) {   // faint orbit around each hand
    vec4 T = uTouch[k];
    if (T.z <= 0.001) continue;
    vec2 d = p.xy - T.xy;
    float dist = max(length(d), 0.03), s = T.z * T.z * (3.0 - 2.0 * T.z);
    float fall = exp(-(dist * dist) / (1.8 * T.w * 1.8 * T.w)) * s;
    acc.xy += vec2(-d.y, d.x) / dist * fall * uSim.w * 0.04 * (0.5 + simRnd(id, 2u)) * (k % 2 == 0 ? 1.0 : -1.0);
  }
  v += acc * dt;
  p += v * dt;
  if (length(pos3 - p) > 2.5) { p = pos3; v = vec3(0.0); }   // after a big jump: snap, don't fly across
  // colours ease toward their target: small changes almost at once, big jumps (a new photo, a hand) slowly
  float ct = mix(0.06, COLOR_TIME * mix(0.7, 1.3, simRnd(id, 3u)), smoothstep(0.06, 0.35, length(targetCol - prevC)));
  float kc = 1.0 - exp(-dt / ct);
  oP = vec4(p, mix(prevP.w, size, kc));
  oV = vec4(v, 0.0);
  oC = mix(prevC, targetCol, kc);
}`;

// each particle: a tiny lit sphere (glsl_sphere × pointsprite_points), a fixed size in pixels
export const wallPointsVertex = /* glsl */`
uniform sampler2D tP, tC;
uniform float uN, uPx;
varying vec4 vC;
void main(){
  ivec2 ij = ivec2(gl_VertexID % int(uN), gl_VertexID / int(uN));
  vec4 P = texelFetch(tP, ij, 0);
  vC = texelFetch(tC, ij, 0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(P.xyz, 1.0);
  gl_PointSize = P.w * uPx;
}`;
export const wallPointsFragment = /* glsl */`
varying vec4 vC;
void main(){
  vec2 p = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
  float r = length(p);
  vec3 n = vec3(p, sqrt(max(1.0 - r * r, 0.0)));
  vec3 L = normalize(vec3(-0.45, 0.55, 0.70));   // light from the top-left front
  float c = 0.5 + 0.75 * max(dot(n, L), 0.0) + pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.25;
  gl_FragColor = vec4(vec3(c) * vC.rgb, (1.0 - smoothstep(0.86, 1.0, r)) * vC.a);
}`;

// the screen showing it, with the colour grade (glsl_grade): raw values, as TouchDesigner sends them out
export const wallScreenVertex = /* glsl */`
uniform vec4 uRect;   // the part of the image on this screen: u0, v0, du, dv
varying vec2 vUv;
void main(){
  vUv = uRect.xy + uv * uRect.zw;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const wallScreenFragment = /* glsl */`
uniform sampler2D tWall;
uniform vec4 uGrade;   // vibrance, contrast, warmth, exposure
uniform float uDim;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tWall, vUv).rgb * (1.0 + uGrade.w);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(lum), c, 1.0 + uGrade.x * (1.0 - smoothstep(0.0, 0.6, sat)) + 0.25 * uGrade.x);
  c *= vec3(1.0 + uGrade.z, 1.0, 1.0 - uGrade.z);
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uGrade.y);
  gl_FragColor = vec4(c * uDim, 1.0);
}`;
