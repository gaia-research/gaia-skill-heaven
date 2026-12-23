/**
 * Shaders of the stage. Everything is painted un-inverted; the alpha channel of
 * the picture carries "is this pixel part of the inverted world", and only the
 * last pass acts on it. That is what lets a white Hell open through a black
 * Heaven along one cut.
 *
 * Picture space: y from -1 (bottom) to 1 (top), x from -aspect to aspect.
 */

/** `ss` is smoothstep with its two edges in either order; the built-in one leaves that undefined. */
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
float ss(float a, float b, float x){ x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); }
`

const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
`

/** Signed distance to the edge of the new world: below zero the new one shows. Shared, so type and picture agree. */
const PARTING = `
uniform int uMode; uniform vec3 uCut; uniform float uOpen, uReach;
float parting(vec2 p){
  vec2 q = p - uCut.xy;
  float d = abs(dot(q, vec2(-sin(uCut.z), cos(uCut.z))));
  if (uMode == 1) return d - uOpen * uReach;
  if (uMode == 2) return (1. - uOpen) * uReach - d;
  if (uMode == 3) return min(d, abs(dot(q, vec2(sin(uCut.z), cos(uCut.z))))) - uOpen * uReach;
  return -1.;
}
`

export const FULL_VS = `${HEAD}
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }
`

/** Ground, her light, the word standing in it, and the streaks of the fall. */
export const GROUND_FS = `${HEAD}${NOISE}
in vec2 vUv; out vec4 o;
uniform float uAspect, uTime, uFall, uPx, uGlow, uStreaks, uShafts, uInvert, uWater, uBase;
uniform float uWordOn, uWordFloor;
uniform vec3 uGround, uKey, uWordInk, uWordDeep;
uniform vec2 uLight, uFace, uHush;
uniform vec4 uWordBox;
uniform sampler2D uWord;
void main(){
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
  vec2 d = p - uLight;
  float r = length(d * vec2(1., .82));
  vec3 c = uGround;
  c += uKey * uGlow * (.5 * exp(-r * r * 1.8) + .2 * exp(-r * 1.3));
  float col = noise(vec2(p.x * 1.7 + 4., uTime * .06)) * noise(vec2(p.x * 4.6 - 2., uTime * .08 + 9.));
  c += uKey * uShafts * col * col * 1.9 * (.3 + .7 * vUv.y) * exp(-abs(d.x) * .5);

  // still water behind her: a dark mirror with one breath of light where it meets the air
  float far = uBase + .34;
  float sea = uWater * ss(far + .004, far - .004, p.y);
  c = mix(c, c * .62 + uKey * .05 * exp(-abs(p.x - uLight.x) * .9), sea);
  c += uKey * uWater * .3 * exp(-abs(p.y - far) * 260.) * exp(-abs(p.x - uLight.x) * 1.1);

  // the word stands in the dark and is lit by her
  vec2 w = (p - uWordBox.xy) / (max(uWordBox.zw, vec2(1e-4)) * 2.) + .5;
  float letters = texture(uWord, vec2(w.x, 1. - w.y)).r;
  if (uWordOn > .001) {
    if (w.x > 0. && w.x < 1. && w.y > 0. && w.y < 1.) {
      float a = letters * uWordOn;
      float lit = exp(-r * r * .62) * (1. - uHush.y * exp(-pow(length((p - uFace.xy) * vec2(1., 1.12)) / uHush.x, 2.6))) * (.88 + .12 * noise(vec2(p.x * 3. + uTime * .1, p.y * 2.)));
      vec3 ink = mix(uWordDeep, uWordInk, ss(.0, .85, lit));
      c = mix(c, ink * (uWordFloor + (1. - uWordFloor) * min(1., lit * 1.5)), a);
    }
  }

  // the fall: light rushing up past the lens, fanned from a point far below
  vec2 vp = vec2(uLight.x * .35, -3.1);
  vec2 fan = p - vp; float deep = length(fan), turn = fan.x / max(fan.y, .2) * 3.1;
  for (int i = 0; i < 3; i++) {
    float f = float(i), dens = 7. + f * 9.;
    float x = turn * dens + f * 7.7, id = floor(x), h = hash(vec2(id, f * 17.3 + 1.));
    float y = deep * .42 - uFall * (.4 + h * .8 + f * .3) - h * 31.7;
    float cell = floor(y), on = step(.7, hash(vec2(id + .5, cell + f * 3.1)));
    float fy = fract(y) - .25, len = .05 + .42 * h * h;
    float t = clamp(fy / len, 0., 1.), seg = step(0., fy) * step(fy, len) * t * t * (1. - ss(.92, 1., t));
    float px = uPx * dens * 3.1 / max(fan.y, .2);
    float w = px * mix(2.4, .9, f * .5);
    float line = ss(w, w * .15, abs(fract(x) - .5));
    c += mix(uKey, vec3(1.), .35 + .3 * t) * line * seg * on * uStreaks * (.75 - .2 * f);
  }
  o = vec4(c, uInvert);
}
`

export const GLASS_VS = `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aCorner;
layout(location=3) in vec2 aInfo;
layout(location=4) in vec3 iPos;
layout(location=5) in vec4 iTurn;
layout(location=6) in vec3 iInfo;
uniform float uAspect;
out vec3 vN, vCorner, vAt; out vec2 vRim, vFlat; flat out vec3 vInfo;
vec3 turn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  vec3 p = turn(iTurn, aPos * iInfo.x) + iPos;
  float k = 1. / (1. - p.z * .32);
  vN = turn(iTurn, aNormal); vCorner = aCorner; vRim = vec2(aInfo.y, aPos.y); vAt = vec3(p.xy * k, p.z); vFlat = p.xy * k;
  vInfo = vec3(aInfo.x, iInfo.y, iInfo.z);
  gl_Position = vec4(p.xy * k / vec2(uAspect, 1.), 0., iInfo.x < .002 ? -1. : 1.);
}
`

/** Cut crystal: every facet is one flat decision between shadow, colour and white-hot. */
export const GLASS_FS = `${HEAD}${PARTING}
in vec2 vFlat; uniform vec2 uWorlds;
in vec3 vN, vCorner, vAt; in vec2 vRim; flat in vec3 vInfo; out vec4 o;
uniform sampler2D uPic; uniform vec2 uRes, uLight; uniform vec3 uGlass[5]; uniform float uTime, uInvert, uSpark;
void main(){
  vec3 n = normalize(vN); if (n.z < 0.) n = -n;
  vec2 at = gl_FragCoord.xy / uRes;
  vec2 bend = n.xy * vec2(uRes.y / uRes.x, 1.) * .085;
  vec4 seen = texture(uPic, at + bend);
  vec3 through = vec3(texture(uPic, at + bend * .86).r, seen.g, texture(uPic, at + bend * 1.16).b);
  if (abs(seen.a - uInvert) > .5) through = 1. - through;
  vec3 l = normalize(vec3(uLight - vAt.xy, .55));
  float e = dot(n, l) * .5 + .5;
  float t = e * .72 + (vInfo.x - .5) * .74 + .16 + .1 * vRim.y + .05 * sin(uTime * .7 + vInfo.x * 40. + vInfo.y * 9.);
  float fw = fwidth(t) + .03;
  vec3 c = mix(through * .72 + uGlass[0], through * .4 + uGlass[1] * .72, ss(.38 - fw, .38 + fw, t));
  c = mix(c, through * .22 + uGlass[2] * .86, ss(.6 - fw, .6 + fw, t));
  c = mix(c, uGlass[3], ss(.75 - fw, .75 + fw, t) * .92);
  c = mix(c, uGlass[4] * 1.15, ss(.87 - fw, .87 + fw, t));
  c *= .84 + .3 * vRim.y * n.y + .12 * n.x;
  // the cut edges catch the light
  vec3 b = vCorner / max(fwidth(vCorner), 1e-4);
  float edge = 1. - ss(.4, 1.5, min(b.x, min(b.y, b.z)));
  c += mix(uGlass[2], uGlass[4], .6) * edge * (.16 + .42 * e) * uSpark;
  float soft = vInfo.z;
  float a = mix(ss(0., fwidth(vRim.x) * 1.4 + .001, vRim.x), ss(0., .9, vRim.x) * .62, soft);
  c = min(c, 1.);
  float behind = parting(vFlat) < 0. ? uWorlds.x : uWorlds.y;
  if (abs(behind - uInvert) > .5) c = 1. - c;
  o = vec4(c * a, a);
}
`

/**
 * One world opening through another. Mode 1 opens outward from the cut (Hell),
 * mode 2 closes in on it (Heaven, Zero), mode 3 is two crossed cuts (Ultra).
 */
export const RIFT_FS = `${HEAD}${PARTING}
in vec2 vUv; out vec4 o;
uniform sampler2D uNew, uOld; uniform float uAspect, uLit; uniform vec3 uEdge, uEdgeOld;
vec4 at(sampler2D s, vec2 p){ return texture(s, p / vec2(uAspect, 1.) * .5 + .5); }
void main(){
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
  if (uMode == 0) { o = at(uNew, p); return; }
  vec2 q = p - uCut.xy, n = vec2(-sin(uCut.z), cos(uCut.z));
  float d = dot(q, n), s = d < 0. ? -1. : 1., e = parting(p); vec4 c;
  float g = uMode == 2 ? (1. - uOpen) * uReach : uOpen * uReach, lip = ss(.09, 0., abs(e));
  if (uMode == 1) {
    if (e < 0.) c = at(uNew, p);
    else { c = at(uOld, p - n * s * (g - lip * .045)); c.rgb *= 1. - .35 * lip; }
  } else if (uMode == 2) {
    c = e < 0. ? at(uNew, p - n * s * (g - lip * .045)) : at(uOld, p);
  } else {
    vec2 m = vec2(sin(uCut.z), cos(uCut.z)); float s2 = dot(q, m) < 0. ? -1. : 1.;
    if (e < 0.) c = at(uNew, p);
    else { c = at(uOld, p - (n * s + m * s2) * (g - lip * .045) * .75); c.rgb *= 1. - .35 * lip; }
  }
  vec3 k = abs(vec3(e - .0035, e, e + .0035));
  c.rgb += (exp(-k * 300.) * 1.1 + (e < 0. ? uEdge : uEdgeOld) * exp(-abs(e) * 26.) * .5) * uLit;
  o = c;
}
`

export const FIGURE_VS = `${HEAD}
uniform vec4 uBox; uniform float uRoll, uAspect; out vec2 vUv, vAt;
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = vec2(q.x, 1. - q.y);
  vec2 p = (q * 2. - 1.) * uBox.zw;
  float s = sin(uRoll), c = cos(uRoll);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + uBox.xy;
  vAt = p;
  gl_Position = vec4(p / vec2(uAspect, 1.), 0., 1.);
}
`

/**
 * Lucy. A still breathes: hair, collar and hem stream away from their roots and
 * light travels through her facets. Its relief lets her lean with the pointer
 * and lets the light of the parting worlds pass over her body, in the two flat
 * steps of a painted cel. Footage arrives as colour above its matte.
 */
export const FIGURE_FS = `${HEAD}${NOISE}${PARTING}
in vec2 vUv, vAt; out vec4 o;
uniform sampler2D uRelief; uniform vec2 uWorlds; uniform float uShape, uInvert, uBlow; uniform vec4 uReliefBox; uniform vec2 uLean; uniform vec3 uLamp, uLampInk, uEdge, uCalm;
uniform sampler2D uTex; uniform int uAtlas; uniform float uPre, uTime, uAlive, uPrism, uFlash, uAtlasSplit, uShare, uGold; uniform vec2 uAtlasMatte;
uniform vec4 uRoot[3]; uniform vec4 uFlow[3];
vec4 still(vec2 uv){
  vec4 c = texture(uTex, uv);
  if (uPre > .5) c.rgb = vec3(c.a) - c.rgb;
  return c;
}
vec4 film(vec2 uv){
  vec3 c = max(vec3(0.), texture(uTex, vec2(uv.x, uv.y * uAtlasSplit)).rgb - .014) * 1.0142;
  float a = texture(uTex, vec2(uv.x * uAtlasMatte.x, uAtlasSplit + uv.y * uAtlasMatte.y)).r;
  return vec4(min(c, vec3(max(a, max(c.r, max(c.g, c.b))))), max(a, max(c.r, max(c.g, c.b)) * .9));
}
vec3 relief(vec2 uv){ return texture(uRelief, (uv - uReliefBox.xy) / uReliefBox.zw).rgb; }
float cel(vec3 n, vec3 l){ float e = dot(n, normalize(l)); return ss(.5, .57, e) * .5 + ss(.8, .85, e) * .5; }
/** Light added in the world the visitor sees, whichever side of the inversion she is painted on. */
vec4 light(vec4 c, vec2 uv){
  vec2 m = relief(uv).rg * 2. - 1.;
  vec3 n = vec3(m, sqrt(max(.02, 1. - dot(m, m))));
  vec3 u = c.a > 0. ? c.rgb / c.a : c.rgb;
  if (uInvert > .5) u = 1. - u;
  vec3 add = vec3(0.);
  vec2 to = uLamp.xy - vAt;
  add += uLampInk * cel(n, vec3(to, uLamp.z)) / (1. + 1.4 * dot(to, to));
  if (uBlow > .003 && uMode > 0) {
    vec2 q = vAt - uCut.xy, k = vec2(-sin(uCut.z), cos(uCut.z));
    float d = dot(q, k), s = d < 0. ? -1. : 1., g = (uMode == 2 ? 1. - uOpen : uOpen) * uReach;
    float side = abs(d) < g ? s : -s;
    add += mix(uEdge, vec3(1.), .3) * cel(n, vec3(k * side, .28)) * exp(-abs(abs(d) - g) * 1.5) * uBlow;
  }
  // her skin keeps its own rose; cloth, hair and steel take the colour of the light
  float skin = ss(.0, .07, u.r - u.g) * ss(.45, .75, u.r) * ss(-.12, .02, u.r - u.b);
  // what is already white-hot has no room for more light
  float full = ss(.62, .98, dot(u, vec3(.3, .59, .11)));
  u += add * (.16 + .84 * u) * ss(.55, .95, c.a) * (1. - .72 * skin) * (1. - .7 * full);
  u = min(u, 1.);
  if (uInvert > .5) u = 1. - u;
  return vec4(u * c.a, c.a);
}
void main(){
  vec2 uv = vUv;
  if (uShape > .5) {
    // near parts travel further than far ones; a second look finds the surface now in front
    float z = relief(uv).b;
    z = mix(z, relief(uv - uLean * (z - .5)).b, .65);
    uv -= uLean * (z - .5);
  }
  if (uAtlas == 1) { o = film(uv); if (uShape > .5) o = light(o, uv); }
  else {
    vec2 off = vec2(0.);
    for (int i = 0; i < 3; i++) {
      vec2 d = (uv - uRoot[i].xy) * vec2(.75, 1.);
      float r = length(d), reach = uRoot[i].z;
      vec2 f = uFlow[i].xy;
      float w = ss(reach * .3, reach, r) * ss(-.1, .55, dot(d / max(r, 1e-4), f)) * uRoot[i].w;
      float ph = r * uFlow[i].z - uTime * uFlow[i].w + float(i) * 2.1;
      off += (vec2(-f.y, f.x) * sin(ph) + f * .35 * sin(ph * .7 + 1.3)) * w;
      off += vec2(-f.y, f.x) * (noise(uv * 9. + uTime * .5) - .5) * w * .7;
    }
    vec4 c = still(uv - off * uAlive);
    // painted glow is light, not paint: it may add to what is behind her, never grey it
    float bright = max(c.r, max(c.g, c.b));
    c.a = mix(min(c.a, bright * 1.06), c.a, ss(.72, .97, c.a));
    vec3 u = c.a > 0. ? c.rgb / c.a : c.rgb;
    float l = dot(u, vec3(.3, .59, .11));
    float sat = max(u.r, max(u.g, u.b)) - min(u.r, min(u.g, u.b));
    vec3 hue = (.5 + .5 * cos(6.2831 * (vec3(0., .33, .67) + l * 1.1 + noise(uv * vec2(13., 10.)) * .5 + uTime * .07))) * vec3(1., .86, 1.);
    // her face, her eyes and the one tear are left exactly as they were painted
    float prism = uPrism * ss(uCalm.z, uCalm.z * 1.5, length((uv - uCalm.xy) * vec2(.75, 1.)));
    // the tear is the only red she owns: gold light may not brown it
    float tear = ss(.18, .34, u.r - u.g) * ss(.18, .34, u.r - u.b) * (1. - ss(.35, .6, u.g)) * (1. - ss(uCalm.z * 1.7, uCalm.z * 2.4, length((uv - uCalm.xy) * vec2(.75, 1.))));
    u = mix(u, vec3(min(1., u.r * 1.5 + .12), u.g * .35, u.b * .4), tear);
    float glass = ss(.16, .5, sat) * prism;
    u = mix(u, u * (.8 + .55 * hue), glass * .34);
    float sweep = pow(.5 + .5 * sin(dot(uv, vec2(5.5, 8.5)) - uTime * .85 + l * 5.), 10.);
    // light travels through hair and glass, never across her skin
    float cool = ss(.1, .36, u.b - u.r) + uGold * ss(.14, .4, u.r - u.b);
    u += hue * sweep * ss(.36, .85, l) * min(1., cool) * prism * .4;
    o = vec4(u * c.a, c.a);
    if (uShape > .5) o = light(o, uv);
  }
  o.rgb += uFlash * o.a;
  o *= uShare;
  // While two worlds are open at once she may stand in front of the other side of the inversion. There she is
  // laid down as her own complement, so half-transparent light stays light instead of turning grey.
  float behind = parting(vAt) < 0. ? uWorlds.x : uWorlds.y;
  if (abs(behind - uInvert) > .5) o.rgb = vec3(o.a) - o.rgb;
}
`

/** The arc her blade leaves in the air. Added over her, under the near glass. */
export const SLASH_FS = `${HEAD}
in vec2 vUv; out vec4 o;
uniform float uAspect, uHead, uFade, uThick; uniform vec4 uArc; uniform vec2 uSpan; uniform vec3 uEdge;
void main(){
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
  vec2 q = (p - uArc.xy); q = vec2(q.x, q.y * uArc.w);
  float a = atan(q.y, q.x); float span = uSpan.y - uSpan.x;
  float t = mod((a - uSpan.x) * sign(span) + 6.28318 * 2., 6.28318) / abs(span);
  float on = step(t, uHead) * ss(uHead - .75, uHead - .02, t);
  float body = sin(3.14159 * clamp(t, 0., 1.));
  float th = uThick * body + 1e-4;
  float r = length(q) - uArc.z;
  vec3 k = vec3(r + th * .1, r, r - th * .1);
  vec3 f = max(vec3(0.), 1. - abs(k + th * .5) / th);
  vec3 c = f * f * (3. - 2. * f) * on;
  float core = ss(.55, 1., 1. - abs(r + th * .2) / (th * .45)) * on;
  c = c * mix(uEdge, vec3(1.), .35) * .85 + vec3(core);
  o = vec4(c * uFade, 0.);
}
`

export const BRIGHT_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main(){
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) c += texture(uTex, vUv + uStep * (vec2(i & 1, i >> 1) * 2. - 1.)).rgb;
  c *= .25; float l = max(c.r, max(c.g, c.b));
  o = vec4(c * ss(.6, 1., l), 1.);
}
`

export const BLUR_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main(){
  vec3 c = texture(uTex, vUv).rgb * .227;
  c += (texture(uTex, vUv + uStep * 1.385).rgb + texture(uTex, vUv - uStep * 1.385).rgb) * .316;
  c += (texture(uTex, vUv + uStep * 3.231).rgb + texture(uTex, vUv - uStep * 3.231).rgb) * .0703;
  o = vec4(c, 1.);
}
`

/** Water, bloom, impact, inversion, grain. The only pass that knows about Hell. */
export const FINAL_FS = `${HEAD}${NOISE}${PARTING}
in vec2 vUv; out vec4 o;
uniform sampler2D uPic, uNear, uFar;
uniform float uAspect, uTime, uBloom, uWater, uBase, uImpact, uGrain, uRing, uScrim, uScrimFade, uScrimTop, uShade, uShadeTo; uniform vec2 uShake, uRes; uniform vec3 uGround, uPaper, uPaperOld;
uniform float uDoor, uDoorReach; uniform vec3 uDoorCut, uDoorInk, uDoorLight;
uniform float uTrace, uTraceDark, uSide; uniform vec4 uTraceAt;
void main(){
  vec2 uv = vUv + uShake;
  float base = uBase * .5 + .5, below = base - uv.y;
  vec4 c;
  if (uWater > .001 && below > 0.) {
    float z = 1. / (below * 3.2 + .12);
    float wob = (noise(vec2(uv.x * 9. * z, z * 7. - uTime * .35)) - .5) * .016 * ss(0., .1, below);
    float ring = length(vec2((uv.x - (uCut.x / uAspect * .5 + .5)) * uAspect * 2., below * 6.5));
    float wave = sin(ring * 26. - uRing * 9.) * exp(-abs(ring - uRing * .36) * 7.) * exp(-uRing * .55);
    vec2 m = vec2(uv.x + wob * .5 + wave * .006, 2. * base - uv.y + wob + wave * .012);
    vec4 mirror = texture(uPic, m);
    float keep = exp(-below * 4.4) * .7;
    vec3 deep = uGround * .75;
    c = vec4(mix(texture(uPic, uv).rgb, deep + mirror.rgb * keep + vec3(.02, .05, .06) * max(0., wave), uWater), mirror.a);
  } else c = texture(uPic, uv);
  vec3 b = texture(uNear, uv).rgb * .62 + texture(uFar, uv).rgb * .75;
  // glow is measured on the side of the inversion this world is painted on; across the cut it would light her twice
  b *= uBloom * (1. - .8 * ss(.3, .7, abs(c.a - uSide)));
  vec3 room = max(vec3(0.), 1. - c.rgb); c.rgb += b * room * room;

  vec2 v = vUv * 2. - 1.;
  c.rgb *= 1. - .3 * ss(.55, 1.5, length(v * vec2(.85, .9)));
  if (uImpact > .5) {
    // one drawn frame: ink, paper and the line of the cut
    float l = dot(c.rgb, vec3(.3, .59, .11));
    vec2 q = (vUv * 2. - 1.) * vec2(uAspect, 1.) - uCut.xy;
    float ang = atan(q.y, q.x), rad = length(q);
    float rays = step(.58, noise(vec2(ang * 34., 3.))) * ss(.42, 1.1, rad + .25 * noise(vec2(ang * 12., 8.)));
    float ink = max(ss(.27, .31, l), rays);
    c.rgb = vec3(ink) * vec3(.94, .97, 1.);
    c.a = 1. - c.a;
  }
  c.rgb = mix(c.rgb, 1. - c.rgb, clamp(c.a, 0., 1.));

  if (uImpact < .5) {
    // type stands on the ground of whichever world is behind it, after the inversion
    vec3 paper = parting((vUv * 2. - 1.) * vec2(uAspect, 1.)) < 0. ? uPaper : uPaperOld;
    float low = 1. - ss(uScrim, uScrim + max(uScrimFade, .002), vUv.y);
    c.rgb = mix(c.rgb, paper, low * step(.001, uScrim + uScrimFade));
    float high = ss(1. - max(uScrimTop, .001), 1., vUv.y);
    c.rgb = mix(c.rgb, paper, high * .55 * step(.001, uScrimTop));
    // the side the type stands on: letters and glass sink into the ground
    float side = uShade < 0. ? 1. - vUv.x : vUv.x;
    float shade = uShade == 0. ? 0. : ss(uShadeTo, uShadeTo + .24, side) * abs(uShade);
    if (abs(uShade) > 1.5) shade = max(ss(uShadeTo, uShadeTo + .2, vUv.x), ss(uShadeTo, uShadeTo + .2, 1. - vUv.x)) * (abs(uShade) - 1.);
    c.rgb = mix(c.rgb, paper, shade);
  }
  c.rgb += (hash(vUv * uRes + fract(uTime) * 61.) - .5) * uGrain;
  if (uTrace > .003) {
    // the line a visitor is drawing across her: thin where it began, white-hot at the hand
    vec2 q = (vUv * 2. - 1.) * vec2(uAspect, 1.), w = uTraceAt.zw - uTraceAt.xy;
    float t = clamp(dot(q - uTraceAt.xy, w) / max(dot(w, w), 1e-5), 0., 1.);
    float d = length(q - uTraceAt.xy - w * t), wide = mix(.001, .0105, t * t);
    float core = ss(wide, wide * .25, d) * uTrace, halo = exp(-d * mix(90., 26., t)) * t * uTrace;
    if (uTraceDark > .5) c.rgb = mix(c.rgb, vec3(.05, .055, .07), core) - (1. - uDoorLight) * halo * .5;
    else c.rgb += core + uDoorLight * halo * .8;
  }
  if (uDoor > 0.) {
    // the way out of the picture: it parts onto the plain ground of the next page
    vec2 q = (vUv * 2. - 1.) * vec2(uAspect, 1.) - uDoorCut.xy;
    float d = abs(dot(q, vec2(-sin(uDoorCut.z), cos(uDoorCut.z)))) - uDoor * uDoorReach;
    c.rgb = mix(uDoorInk, c.rgb, ss(-.002, .002, d));
    vec3 k = abs(vec3(d - .0035, d, d + .0035));
    c.rgb += (exp(-k * 260.) + uDoorLight * exp(-abs(d) * 22.) * .6) * ss(1., .7, uDoor);
  }
  o = vec4(c.rgb, 1.);
}
`
