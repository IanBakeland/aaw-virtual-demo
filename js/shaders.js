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

// The walls are the screens: particles live flat on them. Which wall follows from where a particle's home
// is: 0 = Wall 1 (x < 0), 1 = Wall 2 (x > 0), 2 = far monumental wall (z < 0), 3 = near one (z > 0).
const WALLS = /* glsl */`
uniform float uTime;
uniform vec3 uO1, uN1, uO2, uN2;   // walls: a point on it, normal into the room
uniform vec3 uBox;                 // half-size of the room, centred above the middle of the floor
uniform float uEntrance;           // half-width of the entrance opening in the middle of Wall 1 (z = 0)
uniform float uPulse, uLoop, uPulseW;   // the circulation wave (see score.js): position on the loop, loop length, width
// how strongly the wave is passing a point at place L (0..1) on the loop; two waves, half a loop apart
float pulseAt(float L){
  float d1 = abs(L - uPulse), d2 = abs(L - fract(uPulse + 0.5));
  float d = min(min(d1, 1.0 - d1), min(d2, 1.0 - d2)) * uLoop / uPulseW;
  return exp(-d * d);
}
uniform vec3 uEnd;                 // monumental walls: z (±), half-width, height
uniform vec4 uEcho[2];             // each hand mirrored onto the opposite wall: xyz = position, w = strength
uniform float uEchoR;              // reach of an echo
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
vec3 wallNormal(float w){ return w == 0.0 ? uN1 : w == 1.0 ? uN2 : vec3(0.0, 0.0, w == 2.0 ? 1.0 : -1.0); }
vec3 onWall(vec3 p, float w){
  if (w > 1.5) { p.z = w == 2.0 ? -uEnd.x : uEnd.x; return p; }
  vec3 n = wallNormal(w);
  return p - n * dot(p - (w == 0.0 ? uO1 : uO2), n);
}
`;

export const velShader = /* glsl */`
uniform float uDt, uEchoK;
uniform sampler2D tHome, tParam;
uniform vec4 uHand[2];       // xyz = position, w = active
uniform vec3 uHandVel[2];
uniform float uPinch[2];
uniform vec3 uEchoVel[2];
uniform float uFold, uFoldScale, uFoldSpeed, uNoiseScale, uNoiseSpeed, uFlow, uHomeK, uDrag, uMaxSpeed;
uniform float uRadius, uGrab, uRelease, uFollowK, uStir, uOrbitOpen, uOrbitPinch;
${NOISE}
${WALLS}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv), V = texture2D(textureVelocity, uv), H = texture2D(tHome, uv);
  vec3 p = P.xyz, v = V.xyz;
  float seed = P.w, attach = V.w;
  // its material's DNA (stiffness, folding, turbulence) and its place on the loop: the circulation
  // wave loosens whatever it passes, which then settles back into shape
  vec4 M = texture2D(tParam, uv);
  float wave = pulseAt(M.w);
  float fold = uFold * M.y * (1.0 + 1.5 * wave), flow = uFlow * M.z * (1.0 + 2.0 * wave), homeK = uHomeK * M.x;

  // rest shape: the material's structure displaced by slow, coherent noise → folding
  vec3 ft = vec3(uTime * uFoldSpeed, 0.0, uTime * uFoldSpeed * 0.7);
  vec3 rest = H.xyz + snoise3(H.xyz * uFoldScale + ft) * fold
                    + snoise3(H.xyz * uFoldScale * 2.3 + 11.0 + ft * 1.6) * fold * 0.35;
  vec3 f = curl(p * uNoiseScale + vec3(0.0, 0.0, uTime * uNoiseSpeed)) * flow;
  f += (rest - p) * homeK * (1.0 - attach);

  // hands stir the fluid and pick up particles
  float inf = 0.0, best = 1e9; vec3 hand = vec3(0.0); float pinch = 0.0;
  for (int i = 0; i < 2; i++) {
    if (uHand[i].w < 0.5) continue;
    float d = length(uHand[i].xyz - p);
    float k = 1.0 - smoothstep(0.0, uRadius, d);
    f += uHandVel[i] * k * uStir;
    inf = max(inf, k);
    if (d < best) { best = d; hand = uHand[i].xyz; pinch = uPinch[i]; }
  }
  attach = clamp(attach + (inf * uGrab - uRelease) * uDt, 0.0, 1.0);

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
  vec3 n = wallNormal(wallOf(H.xyz));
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
uniform float uSize, uPR, uRefDist, uReflect, uNodes;
uniform vec2 uFog;
uniform vec4 uWallAlpha;
uniform vec3 uShadow, uLight;      // theme: what shadows sink into, highlight colour
uniform float uShadowMix, uBoost;
${WALLS}
uniform vec3 uCatColor[${N}];
attribute vec2 ref;
attribute float rnd;
attribute vec3 aMat;    // colour category, neighbour category it runs into, mix
attribute vec3 aLook;   // size, opacity (material DNA), place on the circulation loop
varying vec3 vColor;
varying float vAlpha;
void main(){
  vec4 P = texture2D(tPos, ref), V = texture2D(tVel, ref), H = texture2D(tHome, ref);
  vec4 S = texture2D(tNodes, vec2((H.w + 0.5) / uNodes, 0.5));   // its material spot: memory, glow
  float mem = S.r, glow = S.g, wave = pulseAt(aLook.z);
  // its material's colour, tinted toward the neighbouring material it runs into
  vec3 base = mix(uCatColor[int(aMat.x + 0.5)], uCatColor[int(aMat.y + 0.5)], aMat.z);
  // fake volumetric light: particles flowing toward the light are lighter, others sink toward the background
  vec3 dir = V.xyz / (length(V.xyz) + 1e-4);
  float t = clamp(0.35 + 0.6 * rnd + 0.35 * dot(dir, normalize(vec3(-0.4, 0.7, 0.55))), 0.0, 1.0);
  vec3 col = mix(mix(base, uShadow, uShadowMix), base * uBoost, t);
  col = mix(col, uLight, clamp(length(V.xyz) * 0.06, 0.0, 0.3) + V.w * 0.1);   // highlights: blanc ivoire
  col = mix(col, base * 1.25, mem * 0.5);                    // remembered materials glow
  col = mix(col, uLight, glow * 0.25);                       // touched, or echoing the other wall
  float ring = clamp(echoRings(P.xyz), 0.0, 1.0);            // the echo made visible: crests light up
  col = mix(col, uLight, ring * 0.55);
  col = mix(col, uLight, wave * 0.3);                        // the circulation wave passing
  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uSize * uPR * aLook.x * (0.45 + rnd) * (1.0 + mem * 0.7 + glow * 0.3 + ring * 0.5 + wave * 0.4) * (uRefDist / -mv.z),
                     uSize * uPR * 4.0);                  // close to the camera: grain, not blobs
  float fog = smoothstep(uFog.x, uFog.y, -mv.z);             // far particles fade into the room
  float w = wallOf(H.xyz);
  vAlpha = mix(0.85, 0.4, fog) * aLook.y * (w == 0.0 ? uWallAlpha.x : w == 1.0 ? uWallAlpha.y : w == 2.0 ? uWallAlpha.z : uWallAlpha.w);
  // only what lands inside a wall is projected: soft cut-off at the edges
  float outside;
  if (w < 1.5) { vec3 q = abs(P.xyz - vec3(0.0, uBox.y, 0.0)) - uBox; outside = max(max(q.x, q.y), q.z); }
  else outside = max(abs(P.x) - uEnd.y, abs(P.y - uEnd.z * 0.5) - uEnd.z * 0.5);
  vAlpha *= 1.0 - smoothstep(0.0, 0.15, outside);
  if (w == 0.0) vAlpha *= smoothstep(uEntrance, uEntrance + 0.15, abs(P.z));   // nothing to project on in the opening
  // reflection in the mirror floor (same particles drawn upside down, see main.js): dimmer, fading with height
  if (uReflect < 1.0) vAlpha *= uReflect * (1.0 - 0.5 * smoothstep(0.0, uBox.y * 2.0, P.y));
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
