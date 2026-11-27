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
vec3 hash3(float n){ return fract(sin(vec3(n*127.1, n*311.7, n*74.7))*43758.5453); }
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
uniform vec4 uArchBuild;           // portal building itself: amount 0..1, category, block length, rows across the depth
uniform vec4 uEcho[2];             // each hand mirrored onto the opposite wall: xyz = position, w = strength
uniform float uEchoR;              // reach of an echo
// material reveals (reveal.js, up to 8 at once): per particle a target in tTarget (xyz + slot, -1 = none)
uniform sampler2D tTarget;
uniform vec4 uReveal[8];           // xyz = where it was selected, w = morph 0..1 (0 = cloud, 1 = material)
// rings spreading from the echo spots (0..1 per ring crest)
float echoRings(vec3 p){
  float e = 0.0;
  for (int i = 0; i < 2; i++) {
    float r = length(p - uEcho[i].xyz);
    e += uEcho[i].w * (1.0 - smoothstep(0.0, uEchoR, r)) * sin(r * 4.0 - uTime * 6.0);
  }
  return e;
}
float wallOf(vec3 home){
  if (abs(home.z) > (uBox.z + uEnd.x) * 0.5) return home.z < 0.0 ? 2.0 : 3.0;
  return home.x < 0.0 ? 0.0 : 1.0;
}
vec3 wallNormal(float w){ return w == 0.0 ? uN1 : w == 1.0 ? uN2 : vec3(0.0, 0.0, -1.0); }
// The portal's LED surface: up the left wall, (past the foil ceiling) down the right one. s = distance
// along that profile from the left foot; its normal points into the passage.
float archS(vec3 p){ return p.x < 0.0 ? p.y : 2.0 * uArch.z - p.y; }
vec3 archPoint(float s, float z){ return s < uArch.z ? vec3(-uArch.y, s, z) : vec3(uArch.y, 2.0 * uArch.z - s, z); }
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
uniform float uDt, uEchoK;
uniform sampler2D tHome;
uniform vec4 uHand[2];       // xyz = position, w = 0 none · 1 there (stirs) · 2 pressing (also gathers particles)
uniform vec4 uWalker;        // the walking visitor: xyz = body position, w = reach of their wind
uniform vec3 uWalkerVel;     // their walking velocity
uniform vec4 uWindK;         // how strongly they carry the particles along, per surface (0 when standing or not walking)
uniform vec3 uHandVel[2];
uniform float uPinch[2];
uniform vec3 uEchoVel[2];
uniform float uFold, uFoldScale, uFoldSpeed, uNoiseScale, uNoiseSpeed, uFlow, uHomeK, uDrag, uMaxSpeed;
uniform float uRadius, uGrab, uRelease, uFollowK, uStir, uOrbitOpen, uOrbitPinch;
uniform vec3 uRevealDna[8];   // material DNA of each reveal: stiffness, folding, turbulence
uniform vec4 uClear;          // the touch wall making room (touchwall.js): xy = centre, z = amount
uniform vec2 uClearR;         // its half-width, half-height
${NOISE}
${WALLS}
// The portal built: the home snapped into blocks along its walls, row after row across its depth, every
// other row half a block on (a bond), with joints between the blocks
vec3 archBlock(vec3 q){
  float L = uArchBuild.z, D = uArch.w * 2.0, rh = D / uArchBuild.w;
  float zz = clamp(uArch.x + uArch.w - q.z, 0.0, D - 1e-3), r = floor(zz / rh), sh = mod(r, 2.0) * 0.5 * L;
  float s = archS(q) + sh;
  s = (floor(s / L) + 0.5 + (fract(s / L) - 0.5) * 0.8) * L - sh;
  zz = (r + 0.5 + (fract(zz / rh) - 0.5) * 0.75) * rh;
  return archPoint(s, uArch.x + uArch.w - zz);
}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv), V = texture2D(textureVelocity, uv), H = texture2D(tHome, uv);
  float w = wallOf(H.xyz);
  vec3 p = P.xyz, v = V.xyz;
  float seed = P.w, attach = V.w;

  // where this particle belongs: its place in the cloud, or, while a reveal holds it, the material's shape
  vec3 home = H.xyz;
  float fold = uFold, flow = uFlow, homeK = uHomeK;
  vec4 T = texture2D(tTarget, uv);
  if (T.w > -0.5) {
    int si = int(T.w + 0.5);
    vec4 R = uReveal[si];
    if (R.w > 0.0) {
      vec3 dna = uRevealDna[si];
      float burst = sin(3.14159 * R.w);   // peaks halfway through the transition, in and out
      home = mix(H.xyz, T.xyz, R.w);
      // the transition: a gentle swirl around the visitor's hand, loosening, then settling into the material
      vec3 n = wallNormal(wallOf(H.xyz)), d = home - R.xyz;
      d -= n * dot(d, n);
      float ang = burst * (0.6 + 0.6 * fract(seed * 17.3)) / (1.0 + length(d) * 0.3);
      home = R.xyz + (d * cos(ang) + cross(n, d) * sin(ang)) * (1.0 + burst * 0.3)
                   + snoise3(home * 0.7 + uTime * 0.4) * burst * 0.35;
      homeK *= mix(1.0, dna.x, R.w) * (1.0 + burst * 0.5);
      fold *= mix(1.0, dna.y, R.w);
      flow *= mix(1.0, dna.z, R.w) * (1.0 + burst * 0.5);
    }
  }
  // the portal building itself: the cloud settles into blocks of the material, stiffer and calmer
  if (w == 2.0 && uArchBuild.x > 0.0) {
    float b = uArchBuild.x;
    home = mix(home, archBlock(H.xyz), b);
    homeK *= 1.0 + 1.5 * b; fold *= 1.0 - 0.85 * b; flow *= 1.0 - 0.6 * b;
  }
  // the touch wall makes room: around its cards and filters (or its call to touch it) the cloud parts into
  // a calm opening, the particles from inside settling softly along its rim
  if (w == 3.0 && uClear.z > 0.0) {
    vec2 q = (home.xy - uClear.xy) / uClearR;
    float L = length(q);
    if (L < 1.0) home.xy = uClear.xy + q / max(L, 1e-3) * mix(L, 1.0 + 0.2 * fract(seed * 7.13), uClear.z) * uClearR;
  }

  // rest shape: home displaced by slow, coherent noise → folding sheets
  vec3 ft = vec3(uTime * uFoldSpeed, 0.0, uTime * uFoldSpeed * 0.7);
  vec3 rest = home + snoise3(home * uFoldScale + ft) * fold
                   + snoise3(home * uFoldScale * 2.3 + 11.0 + ft * 1.6) * fold * 0.35;
  vec3 f = curl(p * uNoiseScale + vec3(0.0, 0.0, uTime * uNoiseSpeed)) * flow;
  f += (rest - p) * homeK * (1.0 - attach);

  // hands stir the fluid; only a pressing hand (button held / pinch) picks particles up
  float inf = 0.0, best = 1e9; vec3 hand = vec3(0.0); float pinch = 0.0;
  for (int i = 0; i < 2; i++) {
    if (uHand[i].w < 0.5) continue;
    float d = length(uHand[i].xyz - p);
    float k = 1.0 - smoothstep(0.0, uRadius, d);
    f += uHandVel[i] * k * uStir;
    if (uHand[i].w < 1.5) continue;
    inf = max(inf, k);
    if (d < best) { best = d; hand = uHand[i].xyz; pinch = uPinch[i]; }
  }
  attach = clamp(attach + (inf * uGrab - uRelease) * uDt, 0.0, 1.0);

  // the visitor walking by carries the particles along: they take on the visitor's velocity (never more),
  // fading with distance (vertical distance counts half, so it reaches the whole height of the wall beside them)
  vec3 dw = p - uWalker.xyz;
  dw.y *= 0.5;
  float wk = w == 0.0 ? uWindK.x : w == 1.0 ? uWindK.y : w == 2.0 ? uWindK.z : uWindK.w;
  f += (uWalkerVel - v) * wk * exp(-dot(dw, dw) / (uWalker.w * uWalker.w));

  // echoes: what happens on one wall ripples out at the same spot on the opposite wall. They only
  // push, never grab, so whoever stands at the other wall keeps full control of it.
  for (int i = 0; i < 2; i++) {
    if (uEcho[i].w < 0.01) continue;
    vec3 d = p - uEcho[i].xyz;
    float r = length(d), k = (1.0 - smoothstep(0.0, uEchoR, r)) * uEcho[i].w;
    f += d / (r + 1e-3) * sin(r * 4.0 - uTime * 6.0) * k * uEchoK;   // rings spreading from the spot
    f += uEchoVel[i] * k * uStir * 0.5;                               // and a softer copy of the stir
  }

  // attached particles swirl around the nearest hand (two hands close together = merged swarm)
  if (best < 1e8 && attach > 0.0) {
    vec3 r = hash3(seed * 1000.0) * 2.0 - 1.0;
    float ang = uTime * (0.5 + fract(seed * 13.7) * 1.3) * (fract(seed * 7.3) > 0.5 ? 1.0 : -1.0);
    float c = cos(ang), s = sin(ang);
    r.xy = mat2(c, -s, s, c) * r.xy;
    float rad = mix(uOrbitOpen, uOrbitPinch, pinch) * (0.3 + 0.7 * fract(seed * 31.1));
    f += (hand + normalize(r + 1e-4) * rad - p) * uFollowK * attach;
  }

  v += f * uDt;
  v *= exp(-uDrag * (1.0 + attach) * uDt);
  float sp = length(v);
  if (sp > uMaxSpeed) v *= uMaxSpeed / sp;
  vec3 n = surfNormal(p, w);
  v -= n * dot(v, n);         // move only within the wall
  gl_FragColor = vec4(v, attach);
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
uniform float uRevealCat[8];       // category of each reveal
uniform vec2 uRevealLook[8];       // its material's particle size and opacity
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
  if (w == 2.0) base = mix(base, uCatColor[int(uArchBuild.y + 0.5)], smoothstep(0.15, 0.8, uArchBuild.x));   // the portal's material
  // a reveal holding this particle: it takes the material's colour, size and opacity, and flashes mid-transition
  vec4 T = texture2D(tTarget, ref);
  float rm = 0.0, burst = 0.0; vec2 look = vec2(1.0);
  if (T.w > -0.5) {
    int si = int(T.w + 0.5);
    rm = uReveal[si].w; burst = sin(3.14159 * rm);
    base = mix(base, uCatColor[int(uRevealCat[si] + 0.5)], smoothstep(0.25, 0.75, rm));
    look = mix(vec2(1.0), uRevealLook[si], rm);
    // where another reveal overlaps, the two materials tint toward each other
    for (int j = 0; j < 8; j++) {
      if (j == si || uReveal[j].w <= 0.0) continue;
      float near = 1.0 - smoothstep(4.0, 6.5, length(P.xyz - uReveal[j].xyz));
      base = mix(base, uCatColor[int(uRevealCat[j] + 0.5)], 0.35 * near * uReveal[j].w * rm);
    }
  }
  // fake volumetric light: particles flowing toward the light are lighter, others sink toward the background
  vec3 dir = V.xyz / (length(V.xyz) + 1e-4);
  float t = clamp(0.35 + 0.6 * rnd + 0.35 * dot(dir, normalize(vec3(-0.4, 0.7, 0.55))), 0.0, 1.0);
  vec3 col = mix(mix(base, uShadow, uShadowMix), base * uBoost, t);
  col = mix(col, uLight, clamp(length(V.xyz) * 0.06, 0.0, 0.3) + V.w * 0.1);   // highlights: blanc ivoire
  col = mix(col, base * 1.25, mem * 0.5);                    // remembered materials glow
  col = mix(col, uLight, glow * 0.4);                        // touched, echoing the other wall, or beckoning (a reveal)
  float ring = clamp(echoRings(P.xyz), 0.0, 1.0);            // the echo made visible: crests light up
  col = mix(col, uLight, ring * 0.55);
  col = mix(col, uLight, burst * 0.2);                       // the reveal's swirl lights up a little
  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uSize * uPR * look.x * (0.45 + rnd) * (1.0 + mem * 0.7 + glow * 0.5 + ring * 0.5 + burst * 0.25) * (uRefDist / -mv.z),
                     uSize * uPR * 4.0);                  // close to the camera: grain, not blobs
  float fog = smoothstep(uFog.x, uFog.y, -mv.z);             // far particles fade into the room
  vAlpha = mix(0.85, 0.4, fog) * look.y * uDim * (1.0 - 0.75 * uCalm)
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
