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
uniform vec4 uArchBuild;           // portal building itself: amount 0..1, category, block length, rows across the depth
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
uniform float uDt;
uniform sampler2D tHome;
uniform vec4 uHand[2];       // xyz = position, w = 0 none · 1 there (stirs; only on the touch wall)
uniform vec4 uWalker;        // the walking visitor: xyz = body position, w = reach of their wind
uniform vec3 uWalkerVel;     // their walking direction × windShift
uniform vec2 uWind;          // the sweep: its push, its half-width along the wall
uniform vec4 uWindK;         // how strongly they carry the cloud along, per surface (0 when standing or not walking)
uniform vec3 uHandVel[2];
uniform float uFold, uFoldScale, uFoldSpeed, uNoiseScale, uNoiseSpeed, uFlow, uHomeK, uDrag, uMaxSpeed;
uniform float uRadius, uStir;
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
  float seed = P.w;

  // where this particle belongs: its place in the cloud
  vec3 home = H.xyz;
  float fold = uFold, flow = uFlow, homeK = uHomeK;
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
  // the visitor walking by sweeps over the cloud: a band as wide as windAlong, right where they are (a little
  // behind), moves along the wall with them and pushes the particles in it their way, so the sweep travels
  // across the screen with them; behind it the particles drift back. Only the distance along the wall counts
  // for the band (the whole height of the wall beside them); away from the wall it fades over windReach.
  vec3 wd = uWalkerVel / max(length(uWalkerVel), 1e-4);
  vec3 dw = p - (uWalker.xyz - wd * uWind.y * 0.4), nw = surfNormal(p, w);
  float across = dot(dw, nw);
  vec3 along = dw - nw * across;
  along.y = 0.0;
  float carry = (w == 0.0 ? uWindK.x : w == 1.0 ? uWindK.y : w == 2.0 ? uWindK.z : uWindK.w)
              * exp(-dot(along, along) / (uWind.y * uWind.y) - across * across / (uWalker.w * uWalker.w));
  vec3 rest = home + uWalkerVel * carry
                   + snoise3(home * uFoldScale + ft) * fold
                   + snoise3(home * uFoldScale * 2.3 + 11.0 + ft * 1.6) * fold * 0.35;
  vec3 f = curl(p * uNoiseScale + vec3(0.0, 0.0, uTime * uNoiseSpeed)) * flow * (1.0 + carry);
  f += (rest - p) * homeK;
  f += wd * carry * uWind.x;

  // hands on the touch wall stir the fluid
  for (int i = 0; i < 2; i++) {
    if (uHand[i].w < 0.5) continue;
    f += uHandVel[i] * (1.0 - smoothstep(0.0, uRadius, length(uHand[i].xyz - p))) * uStir;
  }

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
  if (w == 2.0) base = mix(base, uCatColor[int(uArchBuild.y + 0.5)], smoothstep(0.15, 0.8, uArchBuild.x));   // the portal's material
  // fake volumetric light: particles flowing toward the light are lighter, others sink toward the background
  vec3 dir = V.xyz / (length(V.xyz) + 1e-4);
  float t = clamp(0.35 + 0.6 * rnd + 0.35 * dot(dir, normalize(vec3(-0.4, 0.7, 0.55))), 0.0, 1.0);
  vec3 col = mix(mix(base, uShadow, uShadowMix), base * uBoost, t);
  col = mix(col, uLight, clamp(length(V.xyz) * 0.06, 0.0, 0.3));   // highlights: blanc ivoire
  float rush = smoothstep(2.0, 5.5, length(V.xyz));          // blown along by someone passing: brighter, larger
  col = mix(col, uLight, rush * 0.45);
  col = mix(col, base * 1.25, mem * 0.5);                    // remembered materials glow
  col = mix(col, uLight, glow * 0.4);                        // touched, or glowing in its twin (the portal)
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
