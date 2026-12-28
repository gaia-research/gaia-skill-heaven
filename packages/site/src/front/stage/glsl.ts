/**
 * Shaders of the stage. Everything is painted un-inverted; the alpha channel of
 * the picture carries "is this pixel part of the inverted world", and only the
 * last pass acts on it. That is what lets a white Hell open through a black
 * Heaven along one cut.
 *
 * Picture space: y from -1 (bottom) to 1 (top), x from -aspect to aspect.
 */

/** `ss` is smoothstep with its two edges in either order; the built-in one leaves that undefined. */
export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
float ss(float a, float b, float x){ x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); }
`

export const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
`

/** One camera for everything that stands in the room (see space.ts): where it is, how it is turned, and its lens. */
const ROOM = `
uniform vec3 uEye, uLens; uniform vec4 uTurn; uniform float uAspect;
vec3 turn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 sees(vec3 p){ vec3 v = turn(vec4(-uTurn.xyz, uTurn.w), p - uEye); return vec3(v.xy, -v.z); }
vec4 clip(vec3 v){ return vec4((v.xy * uLens.x + uLens.yz * v.z) / vec2(uAspect, 1.), v.z * 1.0015 - .12, v.z); }
vec3 ray(vec2 p){ return turn(uTurn, normalize(vec3((p - uLens.yz) / uLens.x, -1.))); }
`

/** Signed distance to the edge of the new world: below zero the new one shows. Shared, so type and picture agree. */
export const PARTING = `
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
uniform float uAspect, uTime, uFall, uPx, uGlow, uStreaks, uShafts, uInvert, uWater, uBase, uWash;
uniform float uWordOn, uWordFloor;
uniform vec4 uSlit;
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

  if (uSlit.w > .002) {
    // a door stands ajar in the dark: a blade of light as tall as the room, its breath on the air, and the path it lays on the water
    float across = abs(p.x - uSlit.x), foot = far, up = ss(foot - .003, foot + .003, p.y), top = ss(uSlit.z + .004, uSlit.z - .004, p.y);
    float blade = ss(uSlit.y + .005, uSlit.y - .003, across) * up * top;
    float tall = up * ss(uSlit.z + .5, uSlit.z - .5, p.y);
    float air = (.34 * exp(-max(0., across - uSlit.y) * 7.) + .15 * exp(-across * 1.7)) * tall * (.82 + .18 * noise(vec2(p.x * 3., p.y * 2. - uTime * .12)));
    float deepness = max(0., foot - p.y), wide = uSlit.y + .012 + deepness * .34;
    float path = ss(wide * 1.5, wide * .35, across) * exp(-deepness * 1.5) * (1. - up) * (.5 + .22 * noise(vec2(p.x * 7., p.y * 34. + uTime * .5)));
    c += (mix(uKey, mix(vec3(.86, .97, 1.), vec3(.95), uWash), .45) * air + mix(uKey, vec3(1.), .5) * path) * uSlit.w;
    c = mix(c, mix(vec3(.93, .99, 1.), vec3(.97), uWash), blade * uSlit.w);
  }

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

/**
 * Two kinds of glass. The panes of her wings are the approved drawing: a hairline round almost nothing. The crystals
 * are clear too. It shows what lies behind it, bent; its edges are hairlines and only a few pieces own a facet with a
 * colour of the prism. It shines when light is sent through it (uShine: how much, and where the front stands), and at
 * no other time. Black glass (vTint) is the crowd's.
 */
export const GLASS_FS = `${HEAD}${PARTING}
in vec2 vFlat; in float vHigh, vFar; flat in float vHer; uniform vec2 uWorlds; uniform float uMirror, uFog, uSea;
in vec3 vN, vCorner, vAt; in vec2 vRim; flat in vec3 vInfo; in float vTint; flat in float vPane; out vec4 o;
uniform sampler2D uPic; uniform vec2 uRes, uLight, uShine; uniform vec3 uGlass[5]; uniform float uTime, uInvert, uWash;
vec3 prism(float x){ return .5 + .5 * cos(6.2831 * (vec3(0., .33, .67) + x)); }
void main(){
  vec3 n = normalize(vN); if (n.z < 0.) n = -n;
  vec2 at = gl_FragCoord.xy / uRes;
  vec2 bend = n.xy * vec2(uRes.y / uRes.x, 1.) * .085;
  vec4 seen = texture(uPic, at + bend);
  // clear glass: the light splits by a hair, not into a rainbow along every edge behind it
  vec3 through = vec3(texture(uPic, at + bend * .98).r, seen.g, texture(uPic, at + bend * 1.02).b);
  if (abs(seen.a - uInvert) > .5) through = 1. - through;
  vec3 l = normalize(vec3(uLight - vAt.xy, .55));
  float e = dot(n, l) * .5 + .5, graze = 1. - n.z, own = vInfo.y, facet = vInfo.x;
  vec3 b = vCorner / max(fwidth(vCorner), 1e-4);
  float edge = 1. - ss(.4, 1.5, min(b.x, min(b.y, b.z))), outline = 1. - ss(0., 2.4, vRim.x / max(fwidth(vRim.x), 1e-4));
  vec3 pale = mix(vec3(1.), uGlass[3], .45);

  // clear: a little dimmer inside, a little brighter where a facet turns away
  vec3 c = through * (.88 + .1 * e) + pale * (.018 + .055 * graze * graze + .03 * ss(.62, .8, e + (facet - .5) * .5));
  c += pale * (edge * (.035 + .09 * graze) + outline * .16);
  // the accent: one facet or two, on one piece in five
  float has = step(.8, fract(own * 7.31 + .11)) * step(.62, fract(facet * 5.7 + own * 3.));
  vec3 hue = mix(prism(facet * 1.7 + own * 2.3 + dot(n.xy, vec2(.35, .5)) + uTime * .02), uGlass[2], .3);
  c = mix(c, c * .55 + hue * .5, has * .62);
  // light passing through: it catches facet by facet, and splits at the cut
  float front = dot(vFlat, vec2(.86, .5)) - uShine.y + (own - .5) * .5;
  float pass = uShine.x * exp(-front * front * 5.5);
  float catches = ss(.5, .86, e + (facet - .5) * .7);
  c += pass * (mix(pale, hue, .35) * catches * .75 + (edge * .5 + outline * .55) * mix(pale, hue, .25));

  if (vPane > .5) {
    // a feather of the wing, as in the drawing: clear glass that takes a little light away, each its own share, so that
    // one lies visibly over the next. Nothing behind it is bent. The edge that meets the light is drawn with weight, the
    // one below it only scratched
    float along = vCorner.z, wear = .5 + .5 * sin(along * 23. + own * 40.) * sin(along * 7.3 + own * 11.);
    float px = max(fwidth(vRim.x), 1e-4), unit = max(1., uRes.y / 900.);
    vec2 away = -vec2(dFdx(vRim.x), dFdy(vRim.x)); float lead = ss(-.1, .75, dot(away / max(length(away), 1e-6), vec2(-.17, .985)));
    float weight = mix(.55, 1.7, lead) * unit, thin = 1. - ss(weight, weight + 1.1, vRim.x / px);
    float inner = (1. - ss(.4, 1.4, abs(vCorner.x) / max(fwidth(vCorner.x), 1e-4))) * step(abs(vCorner.x), 3.);
    c = texture(uPic, at).rgb; if (abs(seen.a - uInvert) > .5) c = 1. - c;
    float lum = dot(c, vec3(.3, .59, .11)), shade = mix(.64, .97, fract(own * 5.31 + .2)) + .06 * ss(-.9, .9, along);
    // over the letters it darkens, over the dark it glows: either way each feather is a tone of its own
    c *= mix(vec3(1.), min(vec3(1.), shade * vec3(.93, .97, 1.06)), ss(.08, .5, lum));
    float body = (.03 + .055 * fract(own * 9.7) + .04 * ss(.9, -.9, along)) * (1. - .8 * ss(.1, .5, lum)) + .03 * graze;
    c = mix(c, mix(pale, uGlass[2], .22), body);
    c = mix(c, pale, min(1., thin * mix(mix(.4, .82, lead), 1., wear * .6 + .2 * lead) + inner * .2 * wear));
    c += pass * (body * 3.2 * catches * mix(pale, hue, .4) + thin * .5 * mix(pale, hue, .3));
  }
  if (vTint > .003) {
    // black glass: almost nothing comes through, and the edge turned to her light burns. It is black in every
    // world, so on Hell's paper, which is painted turned over, its colours are turned over first
    float lit = ss(.74, .98, e + (facet - .5) * .3);
    vec3 cool = uInvert > .5 ? 1. - uGlass[1] : uGlass[1], hot = mix(uInvert > .5 ? 1. - uGlass[2] : uGlass[2], vec3(1.), .62);
    vec3 dark = (uInvert > .5 ? 1. - through : through) * mix(.2, .05, uInvert) + cool * (.03 + .1 * ss(.35, .85, e)) + hot * lit * lit * .4;
    dark += hot * max(edge * .28, outline) * (.06 + .8 * ss(.5, .95, e)) * (1. - vInfo.z);
    if (uInvert > .5) dark = 1. - dark;
    c = mix(c, dark, vTint);
  }
  if (vTint < -.5) {
    // the one crystal everything ends on: lit from within, and the prism turns slowly inside it
    vec3 inner = mix(pale, prism(facet * .5 + own + uTime * .05), .22);
    c = through * .3 + inner * (.42 + .5 * ss(.35, .85, e + (facet - .5) * .6)) + pale * (edge * .4 + outline * .5);
  }
  // far things stand in the light that lies between them and the lens
  c = mix(c, texture(uPic, at).rgb, uFog * (1. - exp(-max(vFar - 4., 0.) * .055)));
  float soft = vInfo.z;
  float a = mix(ss(0., fwidth(vRim.x) * 1.4 + .001, vRim.x), ss(0., .9, vRim.x) * .62, soft);
  // seen from its edge a piece is thinner than the picture is fine: it fades instead of breaking into dots
  float slim = fwidth(vRim.x); a *= vPane > .5 ? ss(.62, .26, slim) : ss(1.15, .6, slim);
  // what comes right at the lens passes through it. Black glass clears all the way to her: a dive through it must neither hide her nor blink
  if (uFog > .5) { float black = clamp(vTint, 0., 1.); a *= pow(ss(.4, mix(1.55, max(1.55, vHer * .96), black), vFar), 1. + 3. * black); }
  // it stands in the water: nothing of it is seen below the surface but its picture
  if (uSea > .5) a *= ss(-.004, .004, vHigh);
  if (uMirror > .5) a *= .5 * exp(-vHigh * .22);
  c = min(c, 1.);
  // glass that is still flying off as Zero arrives takes no colour with it
  if (uWash > .5) c = vec3(dot(c, vec3(.2126, .7152, .0722)));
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
uniform vec4 uBox; uniform float uRoll, uAspect, uPad; out vec2 vUv, vAt;
void main(){
  // uPad: room round the picture for what swings or drifts out of it, as a share of its half size
  vec2 q = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (1. + uPad);
  vUv = vec2(.5 + .5 * q.x, .5 - .5 * q.y);
  vec2 p = q * uBox.zw;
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
uniform sampler2D uTex; uniform int uAtlas; uniform float uPre, uTime, uAlive, uPrism, uFlash, uAtlasSplit, uShare, uGold, uWash; uniform vec2 uAtlasMatte;
uniform vec4 uRoot[3]; uniform vec4 uFlow[3];
uniform sampler2D uMap, uLids; uniform vec4 uMove, uLidBox; uniform vec2 uLid;
// her arms: which pixels they are, where they turn, by how much now and a moment ago, and the star in her open eye
uniform sampler2D uLimbs; uniform int uArms; uniform vec2 uJoint[6]; uniform vec3 uBend[2], uWas[2]; uniform vec4 uStar;
vec4 still(vec2 uv){
  vec4 c = texture(uTex, uv);
  if (uPre > .5) c.rgb = vec3(c.a) - c.rgb;
  return c;
}
vec2 spun(vec2 p, vec2 c, float a){ float s = sin(a), k = cos(a); p -= c; return vec2(p.x * k - p.y * s, p.x * s + p.y * k) + c; }
/** How much of each joint's turn a point of the arm has taken: none at the seam of the shoulder, all of it past the joint. */
vec3 given(vec2 q, vec2 S, vec2 E, vec2 W, vec2 u, vec2 f){ return vec3(ss(.04, .62, dot(q - S, u) / dot(u, u)), ss(-.3, .34, dot(q - E, f) / dot(f, f)), ss(-.2, .14, dot(q - W, f) / dot(f, f))); }
/** Where in the painting the arm that now covers \`uv\` comes from. Bones turn and never stretch; cloth gives between them. */
vec2 bone(vec2 uv, int i, vec3 bend){
  float side = i == 0 ? 1. : -1.; vec2 asp = vec2(uMove.w > 0. ? 1. / uMove.w : 1., 1.), p = uv * asp, q = p;
  vec2 S = uJoint[i * 3] * asp, E = uJoint[i * 3 + 1] * asp, W = uJoint[i * 3 + 2] * asp, u = E - S, f = W - E;
  // at rest they turn by a hair, so a point is as good as where it came from; a swing is found in four steps
  bool rest = abs(bend.x) + abs(bend.y) + abs(bend.z) < .05; vec3 w = rest ? given(p, S, E, W, u, f) : vec3(1.); int n = rest ? 1 : 4;
  for (int k = 0; k < n; k++) {
    q = spun(p, S, bend.x * w.x * side); q = spun(q, E, bend.y * w.y * side); q = spun(q, W, bend.z * w.z * side);
    w = given(q, S, E, W, u, f);
  }
  return q / asp;
}
/** Her body without its arms, then her left arm, then her right one. Not turned, this is the painting, pixel for pixel. */
vec4 posed(vec2 uv, vec2 off){
  vec2 b = uv - off; float m = texture(uLimbs, b).r; vec4 c = still(b) * (1. - m);
  for (int i = 1; i >= 0; i--) {
    // no arm reaches here: too far from the shoulder it hangs from
    vec2 to = (uv - uJoint[i * 3]) * vec2(uMove.w > 0. ? 1. / uMove.w : 1., 1.); if (dot(to, to) > .42 || uv.y < uJoint[i * 3].y - .06) continue;
    vec4 arm = vec4(0.); float blur = length(uBend[i] - uWas[i]); int n = blur > .02 ? 9 : 1;
    for (int j = 0; j < n; j++) {
      vec2 q = bone(uv, i, mix(uBend[i], uWas[i], n > 1 ? (float(j) + hash(vAt * 713. + float(i))) / 9. : 0.));
      if ((q.x - .5) * (i == 0 ? -1. : 1.) > 0.) arm += still(q) * texture(uLimbs, q).r;
    }
    arm /= float(n);
    c = arm + c * min(1., (1. - arm.a) / max(c.a, 1e-4));
  }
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
    if (uMove.x > 0.) {
      // the painting's own map: which way each lock and each hem swings, how far, and how far along the wave it is
      vec3 m = texture(uMap, uv).rgb; float ph = m.b * uMove.y * 6.2831 - uTime * uMove.z;
      off = (m.rg - .50196) * 2. * uMove.x * vec2(uMove.w, 1.) * (sin(ph) * .7 + sin(ph * 1.73 + 1.1 - uTime * .41) * .38);
    } else for (int i = 0; i < 3; i++) {
      vec2 d = (uv - uRoot[i].xy) * vec2(.75, 1.);
      float r = length(d), reach = uRoot[i].z;
      vec2 f = uFlow[i].xy;
      float w = ss(reach * .3, reach, r) * ss(-.1, .55, dot(d / max(r, 1e-4), f)) * uRoot[i].w;
      float ph = r * uFlow[i].z - uTime * uFlow[i].w + float(i) * 2.1;
      off += (vec2(-f.y, f.x) * sin(ph) + f * .35 * sin(ph * .7 + 1.3)) * w;
      off += vec2(-f.y, f.x) * (noise(uv * 9. + uTime * .5) - .5) * w * .7;
    }
    vec4 c = uArms == 1 ? posed(uv, off * uAlive) : still(uv - off * uAlive);
    vec2 eye = (uv - uLidBox.xy) / max(uLidBox.zw, vec2(1e-5));
    if (uLid.x > -.5 && eye.x > 0. && eye.x < 1. && eye.y > 0. && eye.y < 1.) {
      vec4 l = texture(uLids, vec2((eye.x + uLid.x) / uLid.y, eye.y)); c.rgb = c.rgb * (1. - l.a) + l.rgb * c.a;
    }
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
    // (red has next to no green in it, the amber of her iris has half as much; and it runs from her left eye only)
    float tear = ss(.18, .34, u.r - u.g) * ss(.18, .34, u.r - u.b) * (1. - ss(.26, .42, u.g / max(u.r, .01))) * ss(0., .012, uv.x - uCalm.x) * (1. - ss(uCalm.z * 1.7, uCalm.z * 2.4, length((uv - uCalm.xy) * vec2(.75, 1.))));
    u = mix(u, vec3(min(1., u.r * 1.5 + .12), u.g * .35, u.b * .4), tear);
    float glass = ss(.16, .5, sat) * prism;
    u = mix(u, u * (.8 + .55 * hue), glass * .34);
    float sweep = pow(.5 + .5 * sin(dot(uv, vec2(5.5, 8.5)) - uTime * .85 + l * 5.), 10.);
    // light travels through hair and glass, never across her skin
    float cool = ss(.1, .36, u.b - u.r) + uGold * ss(.14, .4, u.r - u.b);
    u += hue * sweep * ss(.36, .85, l) * min(1., cool) * prism * .4;
    o = vec4(u * c.a, c.a);
    if (uShape > .5) o = light(o, uv);
    if (uStar.w > .003) {
      // the diamond inside her iris: four points, longer up and down, white at the heart and gold at the tips
      vec2 q = abs((uv - uStar.xy) * vec2(uMove.w > 0. ? 1. / uMove.w : 1., 1.)) / uStar.z;
      float gem = pow(pow(q.x * 1.7, .62) + pow(q.y, .62), 1.613), ray = exp(-min(q.x * 9., q.y * 9.)) * exp(-max(q.x, q.y) * .62);
      o.rgb += (vec3(1., .97, .88) * ss(1.05, .55, gem) * min(1., uStar.w) + vec3(1., .78, .34) * ray * max(0., uStar.w - .45) * .8) * o.a;
      o.rgb = min(o.rgb, vec3(o.a));
    }
  }
  // Zero's wash, after every light that falls on her: grayscale(1) brightness(1.55) contrast(1.06), as CSS does it
  if (uWash > .5 && o.a > 0.) {
    float g = min(1., dot(o.rgb / o.a, vec3(.2126, .7152, .0722)) * 1.55);
    o.rgb = vec3(clamp((g - .5) * 1.06 + .5, 0., 1.)) * o.a;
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
uniform sampler2D uPic, uNear, uFar; uniform vec2 uWipe; uniform float uVeil;
uniform float uAspect, uTime, uBloom, uWash, uWater, uBase, uImpact, uGrain, uRing, uScrim, uScrimRest, uScrimOpen, uScrimEnd, uLift, uScrimFade, uScrimTop, uShade, uShadeTo; uniform vec2 uShake, uRes; uniform vec3 uGround, uPaper, uPaperOld;
uniform float uDoor, uDoorReach; uniform vec3 uDoorCut, uDoorInk, uDoorLight;
uniform float uTrace, uTraceDark, uSide; uniform vec4 uTraceAt, uFaceAt;
void main(){
  // lifted, the picture hangs lower by that share: on a phone it comes up behind the last line of a text and follows it
  vec2 uv = vUv + uShake + vec2(0., uLift);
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
    vec3 deep = uGround * mix(.75, 1., uWash);
    c = vec4(mix(texture(uPic, uv).rgb, deep + mirror.rgb * keep * mix(1., .35, uWash) + mix(vec3(.02, .05, .06), vec3(.045), uWash) * max(0., wave), uWater), mirror.a);
  } else c = texture(uPic, uv);
  vec3 b = texture(uNear, uv).rgb * .62 + texture(uFar, uv).rgb * .75;
  // glow is measured on the side of the inversion this world is painted on; across the cut it would light her twice
  b *= uBloom * (1. - .8 * ss(.3, .7, abs(c.a - uSide)));
  // glow fills what is dark, and the darkest things in her face are her eyes: they stay as deep as they are painted
  vec2 brow = ((uv * 2. - 1.) * vec2(uAspect, 1.) - uFaceAt.xy) / max(uFaceAt.z, 1e-4);
  b *= 1. - .94 * uFaceAt.w * exp(-pow(dot(brow, brow), 2.));
  vec3 room = max(vec3(0.), 1. - c.rgb); c.rgb += b * room * room;

  vec2 v = vUv * 2. - 1.;
  // a washed world is printed flat: the corners stay its charcoal
  c.rgb *= 1. - .3 * (1. - uWash) * ss(.55, 1.5, length(v * vec2(.85, .9)));
  if (uImpact > .5) {
    // one drawn frame: ink, paper and the line of the cut
    float l = dot(c.rgb, vec3(.3, .59, .11));
    vec2 q = (vUv * 2. - 1.) * vec2(uAspect, 1.) - uCut.xy;
    float ang = atan(q.y, q.x), rad = length(q);
    float rays = step(.58, noise(vec2(ang * 34., 3.))) * ss(.42, 1.1, rad + .25 * noise(vec2(ang * 12., 8.)));
    float ink = max(ss(.27, .31, l), rays);
    c.rgb = vec3(ink) * mix(vec3(.94, .97, 1.), vec3(.96), uWash);
    c.a = 1. - c.a;
  }
  if (uWipe.x > .5) {
    // the front of light behind which the last drawing of a shot turns into the painting it ends in
    float wipe = dot((vUv * 2. - 1.) * vec2(uAspect, 1.), vec2(.86, .5)) - uWipe.y;
    vec3 k = abs(vec3(wipe - .006, wipe, wipe + .006));
    // its colour is meant as it is seen: on Hell's paper it goes in turned over
    vec3 tone = mix(uDoorLight, 1. - uDoorLight, ss(.4, .6, c.a));
    vec3 beam = exp(-k * 90.) * .9 + tone * (exp(-abs(wipe) * 9.) * .34 + exp(max(-wipe, 0.) * -3.2) * step(wipe, 0.) * .16);
    c.rgb += beam;
  }
  c.rgb = mix(c.rgb, 1. - c.rgb, clamp(c.a, 0., 1.));

  if (uImpact < .5) {
    // type stands on the ground of whichever world is behind it, after the inversion
    vec3 paper = parting((vUv * 2. - 1.) * vec2(uAspect, 1.)) < 0. ? uPaper : uPaperOld;
    float fade = max(uScrimFade, .002), low = 1. - ss(uScrim, uScrim + fade, vUv.y);
    // when the text has covered her the ground opens again below it, down to the strip the page always stands on
    low *= mix(1., 1. - ss(uScrimRest, uScrimRest + fade, vUv.y), uScrimOpen);
    low = max(low, max(ss(1. - fade, 1., uv.y) * ss(0., .05, uLift), ss(uScrimEnd - fade, uScrimEnd, vUv.y) * step(.001, uScrimEnd)));
    c.rgb = mix(c.rgb, paper, low * step(.001, uScrim + uScrimFade));
    float high = ss(1. - max(uScrimTop, .001), 1., vUv.y);
    c.rgb = mix(c.rgb, paper, high * .55 * step(.001, uScrimTop));
    // the side the type stands on: letters and glass sink into the ground
    float side = uShade < 0. ? 1. - vUv.x : vUv.x;
    float shade = uShade == 0. ? 0. : ss(uShadeTo, uShadeTo + .24, side) * abs(uShade);
    if (abs(uShade) > 1.5) shade = max(ss(uShadeTo, uShadeTo + .2, vUv.x), ss(uShadeTo, uShadeTo + .2, 1. - vUv.x)) * (abs(uShade) - 1.);
    c.rgb = mix(c.rgb, paper, shade);
  }
  // out of the light behind her eye: brightest where the star was
  if (uVeil > .003) c.rgb = mix(c.rgb, vec3(1., .975, .89), min(1., uVeil * (1.25 - .35 * length(vUv - .5))));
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

/* -------------------------------------------------------------- the room */

/**
 * The room the shot is filmed in: black still water, air that holds her light,
 * and letters the size of buildings. Everything is hit by one ray per pixel,
 * so the camera may stand and look anywhere above the water.
 */
export const WORLD_FS = `${HEAD}${NOISE}${ROOM}
in vec2 vUv; out vec4 o;
uniform float uTime, uGlow, uShafts, uInvert, uWater, uPx;
uniform vec3 uGround, uKey, uBody, uWordInk, uWordDeep; uniform float uWordFloor;
uniform sampler2D uWordA, uWordB; uniform vec4 uWordAt[2], uWordSize[2];
uniform sampler2D uCard; uniform vec3 uCardAt, uCardU, uCardV; uniform float uCardOn, uCardSplit; uniform vec2 uCardMatte;
uniform vec4 uRings[3];
vec3 letters(vec3 from, vec3 d, vec3 c){
  for (int i = 0; i < 2; i++) {
    float on = uWordSize[i].w; if (on < .004) continue;
    vec3 n = vec3(sin(uWordAt[i].w), 0., cos(uWordAt[i].w)), side = vec3(n.z, 0., -n.x);
    float facing = -dot(d, n), t = dot(uWordAt[i].xyz - from, n) / min(dot(d, n), -1e-4);
    if (facing < .02 || t < 0.) continue;
    vec3 q = from + d * t; vec3 r = q - uWordAt[i].xyz;
    float x = dot(r, side), y = r.y;
    vec2 uv = vec2(x / uWordSize[i].x * .5 + .5, 1. - y / uWordSize[i].y);
    if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) continue;
    float lod = log2(max(1., t * uPx / uLens.x * uWordSize[i].z / facing));
    float a = (i == 0 ? textureLod(uWordA, uv, lod) : textureLod(uWordB, uv, lod)).r * on * ss(.02, .3, facing);
    // they rise out of her light into the dark
    vec3 b = q - uBody; float lit = exp(-dot(b, b) * .016), up = clamp(y / uWordSize[i].y, 0., 1.);
    lit *= mix(1.25, .42, ss(.1, 1., up)) * (.86 + .22 * noise(vec2(x * 1.7, y * .6 + uTime * .05)));
    vec3 ink = mix(uWordDeep, uWordInk, ss(.12, .7, lit));
    c = mix(c, ink * (uWordFloor + (1. - uWordFloor) * min(1., lit * 1.45)), a);
  }
  return c;
}
/** The light in the air round her, gathered along a ray until it meets something. */
vec3 haze(vec3 from, vec3 d, float end){
  vec3 b = uBody - from; float along = clamp(dot(b, d), 0., end); vec3 off = b - d * along; float h = dot(off, off);
  return uKey * uGlow * (.5 * exp(-h * .95) + .2 * exp(-sqrt(h) * 1.5));
}
vec3 air(vec3 from, vec3 d){
  vec3 c = uGround; float low = exp(-abs(d.y) * 5.5);
  // columns of light standing far out on the water, all the way round
  vec2 round = normalize(d.xz + 1e-5);
  float wide = noise(round * 2.3 + vec2(4., uTime * .04)), thin = noise(round * 11. + vec2(uTime * .05, 9.)), fine = noise(round * 39. + 5.);
  float col = wide * wide * (thin * thin * 1.5 + .5 * fine * thin);
  c += uKey * uShafts * col * mix(.35, 1.6, low) * ss(.9, .0, abs(d.y));
  // the far edge of the water keeps a breath of light
  c += uKey * (.11 * low * low * low + .24 * exp(-abs(d.y) * 60.)) * (.3 + .7 * wide);
  return letters(from, d, c);
}
vec4 card(vec3 from, vec3 d){
  if (uCardOn < .5) return vec4(0.);
  vec3 n = cross(uCardU, uCardV); float t = dot(uCardAt - from, n) / dot(d, n);
  if (t < 0.) return vec4(0.);
  vec3 q = from + d * t - uCardAt;
  vec2 uv = vec2(dot(q, uCardU) / dot(uCardU, uCardU), -dot(q, uCardV) / dot(uCardV, uCardV)) * .5 + .5;
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec4(0.);
  vec3 c = textureLod(uCard, vec2(uv.x, uv.y * uCardSplit), 0.).rgb;
  float a = textureLod(uCard, vec2(uv.x * uCardMatte.x, uCardSplit + uv.y * uCardMatte.y), 0.).r;
  return vec4(c, a);
}
void main(){
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
  vec3 d = ray(p), c = air(uEye, d); float t = 1e3;
  if (uWater > .001 && d.y < 0.) {
    t = uEye.y / max(-d.y, 1e-4); vec3 at = uEye + d * t;
    // still, but alive: long slow swells and the rings of every blow
    vec2 w = at.xz; float calm = exp(-t * .06);
    vec2 slope = vec2(noise(w * vec2(.8, 2.6) + uTime * .21) - .5, noise(w * vec2(1.1, 3.1) - uTime * .17 + 7.) - .5) * .05 * calm;
    slope += (vec2(noise(w * 6.3 + uTime * .5), noise(w * 6.1 - uTime * .43 + 3.)) - .5) * .02 * calm;
    float crest = 0.;
    for (int i = 0; i < 3; i++) {
      vec2 r = w - uRings[i].xy; float l = length(r), age = uRings[i].z;
      float wave = sin(l * 9. - age * 26.) * exp(-abs(l - age * 3.) * 2.1) * exp(-age * 1.1) * uRings[i].w;
      slope += r / max(l, .05) * wave * .13; crest += max(0., wave);
    }
    vec3 n = normalize(vec3(slope.x, 1., slope.y)), r = reflect(d, n); r.y = abs(r.y) + .001;
    float glance = pow(1. - clamp(-d.y, 0., 1.), 3.);
    vec3 m = air(at, r) + haze(at, r, 1e3) * .8; vec4 her = card(at, r);
    m = mix(m, her.rgb, her.a);
    vec3 deep = uGround * .7 + m * mix(.3, .92, glance) + uKey * crest * .6 * calm;
    // glitter where the swell turns towards her light
    vec3 to = normalize(uBody - at); float g = max(dot(r, to), 0.);
    float spark = ss(.72, .9, noise(w * vec2(9., 21.) + vec2(uTime * .6, -uTime * .35))) * pow(g, 24.) * calm;
    deep += mix(uKey, vec3(1.), .5) * spark * .9;
    c = mix(c, mix(deep, c, 1. - exp(-t * .022)), uWater);
  }
  c += haze(uEye, d, t);
  o = vec4(c, uInvert);
}
`

/** Light hanging in the air. Each streak is as long as the lens moved past it, so speed draws itself. */
export const RAIN_VS = `${HEAD}${ROOM}
uniform vec3 uEyeWas; uniform vec4 uTurnWas; uniform float uFall, uPx, uAmount, uRise; out vec3 vIt;
vec3 rnd(float n){ return fract(sin(vec3(n * 12.9898, n * 78.233 + 4., n * 37.719 + 9.)) * 43758.5453); }
void main(){
  float id = float(gl_InstanceID); vec3 h = rnd(id + 1.), box = vec3(13., 8., 13.);
  float speed = uRise * (.35 + h.x * h.x * 1.5);
  vec3 p = h * box; p.y += uFall * (.35 + h.x * h.x * 1.5);
  p = mod(p - uEye + box * .5, box) - box * .5 + uEye;
  vec3 now = sees(p), v = turn(vec4(-uTurnWas.xyz, uTurnWas.w), p - vec3(0., speed, 0.) - uEyeWas), was = vec3(v.xy, -v.z);
  was.z = max(was.z, .12);
  vec2 a = now.xy * uLens.x / max(now.z, .12), b = was.xy * uLens.x / was.z, along = b - a; float l = length(along);
  along = l > 1e-4 ? along / l : vec2(0., 1.);
  float wide = uPx * mix(1.1, 3.2, exp(-now.z * .5)), k = float(gl_VertexID >> 1), s = float(gl_VertexID & 1) * 2. - 1.;
  l = min(max(l, wide * 2.), 1.1);
  vec2 q = a + along * l * k + vec2(-along.y, along.x) * s * wide + uLens.yz;
  vec3 rel = abs(p - uEye) / box; float edge = max(rel.x, max(rel.y, rel.z));
  float show = step(h.z, uAmount) * step(.16, now.z) * step(0., p.y) * (1. - ss(.36, .5, edge)) * exp(-now.z * .12);
  vIt = vec3(k, s, show * (.35 + .65 * h.y) * min(1., .3 + wide * 9. / (l + .02)));
  gl_Position = show < .004 ? vec4(2., 2., 2., 1.) : vec4(q / vec2(uAspect, 1.), 0., 1.);
}
`
export const RAIN_FS = `${HEAD}
in vec3 vIt; out vec4 o; uniform vec3 uKey;
void main(){ float a = (1. - vIt.x) * (1. - abs(vIt.y)) * vIt.z; o = vec4(mix(uKey, vec3(1.), .55) * a, 0.); }
`

/**
 * A crystal in the room. Its facets are cut as on the page (GLASS_FS). All shapes lie in one table, so every
 * piece of glass can be drawn in one go, the furthest first.
 */
export const CRYSTAL_VS = `${HEAD}${ROOM}
layout(location=0) in vec4 iPlace;
layout(location=1) in vec4 iTurn;
layout(location=2) in vec4 iInfo;
uniform highp sampler2D uShapes; uniform float uFocus, uMirror; out float vHigh, vFar; flat out float vHer;
out vec3 vN, vCorner, vAt; out vec2 vRim, vFlat; flat out vec3 vInfo; out float vTint; flat out float vPane;
void main(){
  int row = int(iPlace.w + .5), at = gl_VertexID * 3;
  vec4 a = texelFetch(uShapes, ivec2(at, row), 0), b = texelFetch(uShapes, ivec2(at + 1, row), 0), c = texelFetch(uShapes, ivec2(at + 2, row), 0);
  vec3 size = vec3(iInfo.y, iInfo.x, iInfo.y), side = vec3(1., mix(1., -1., uMirror), 1.);
  // in the water it stands on its head
  vec3 w = turn(iTurn, a.xyz * size) + iPlace.xyz; vHigh = w.y;
  vec3 v = sees(w * side);
  vN = turn(vec4(-uTurn.xyz, uTurn.w), side * turn(iTurn, normalize(b.xyz / max(size, vec3(1e-4)))));
  vCorner = c.xyz; vPane = c.w; vRim = vec2(b.w, a.y); vTint = iInfo.w;
  vFlat = v.xy * uLens.x / max(v.z, .02) + uLens.yz; vAt = vec3(vFlat, 0.);
  // what passes close to the lens is out of its focus
  float mid = sees(iPlace.xyz).z; vFar = v.z; vHer = uFocus;
  vInfo = vec3(a.w, iInfo.z, clamp((uFocus / max(mid, .05) - 2.1) * .45, 0., 1.));
  gl_Position = iInfo.x < .001 ? vec4(2., 2., 2., 1.) : clip(v);
}
`

/** The path of a blow: light lying in the plane the blade went through. It is seen from wherever the camera is. */
export const SWEEP_FS = `${HEAD}${ROOM}${PARTING}
in vec2 vUv; out vec4 o;
uniform vec3 uAt, uN, uFrom, uEdge; uniform float uSpan, uHead, uFade, uThick, uRadius, uPx, uDeep, uSide; uniform vec2 uWorlds; uniform float uInvert;
void main(){
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.); vec3 d = ray(p);
  float k = dot(d, uN), t = dot(uAt - uEye, uN) / (abs(k) < 1e-4 ? 1e-4 : k);
  if (t < .05) { o = vec4(0.); return; }
  vec3 q = uEye + d * t - uAt;
  float depth = -turn(vec4(-uTurn.xyz, uTurn.w), q + uAt - uEye).z;
  if ((depth - uDeep) * uSide < 0.) { o = vec4(0.); return; }
  float x = dot(q, uFrom), y = dot(q, cross(uN, uFrom)), r = length(q);
  float a = mod(atan(y, x) * sign(uSpan) + 6.28318, 6.28318) / abs(uSpan);
  float on = step(a, min(uHead, 1.)) * ss(uHead - .9, uHead - .05, a);
  // an arc seen from its own level still has the width of a line
  float px = t * uPx / uLens.x / max(abs(k), .03), th = max(uThick * sin(3.14159 * clamp(a, 0., 1.)) + .004, px * 1.6);
  float e = r - uRadius; vec3 s = vec3(e + th * .12, e, e - th * .12);
  vec3 f = max(vec3(0.), 1. - abs(s + th * .5) / th);
  vec3 c = f * f * (3. - 2. * f) * on;
  float core = ss(.5, 1., 1. - abs(e + th * .18) / (th * .5)) * on;
  c = c * mix(uEdge, vec3(1.), .35) * .85 + vec3(core);
  o = vec4(c * uFade, 0.);
}
`

/** Her drawing as a card in the room. */
export const CARD_VS = `${HEAD}${ROOM}
uniform vec3 uCardAt, uCardU, uCardV; out vec2 vUv, vAt;
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = vec2(q.x, 1. - q.y); q = q * 2. - 1.;
  vec3 v = sees(uCardAt + uCardU * q.x + uCardV * q.y);
  vAt = v.xy * uLens.x / max(v.z, .02) + uLens.yz;
  gl_Position = clip(v);
}
`

/** What is left of a shot, ahead of the front of light that wipes it away. */
export const WIPE_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform float uAspect, uFront;
void main(){ if (dot((vUv * 2. - 1.) * vec2(uAspect, 1.), vec2(.86, .5)) < uFront) discard; o = texture(uTex, vUv); }
`

/** A close-up laid over everything, filling the picture. */
export const INSERT_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec4 uFit; uniform vec2 uStep; uniform float uShare, uInvert, uWhite, uSplit;
vec3 at(vec2 p){ return texture(uTex, vec2(p.x, (1. - p.y) * uSplit)).rgb; }
void main(){
  vec2 uv = (vUv - .5) * uFit.xy + uFit.zw;
  // past its own edge the painting runs on as colour alone: skin and hair out of focus, sinking into shade
  float past = max(-uv.y, uv.y - 1.), near = ss(.1, 0., min(uv.y, 1. - uv.y)); vec3 c = at(clamp(uv, 0., 1.));
  if (near > 0.) {
    float r = mix(2., 150., ss(0., .5, near)) + 260. * clamp(past, 0., .5), y = uv.y < .5 ? .1 : .9; vec3 s = vec3(0.);
    for (int i = 0; i < 28; i++) {
      float a = float(i) * 2.399963, d = sqrt((float(i) + .5) / 28.) * r;
      s += at(clamp(vec2(uv.x, mix(uv.y, y, ss(.3, 1., near))) + vec2(cos(a), sin(a) * .55) * d * uStep, vec2(0.), vec2(1.)));
    }
    c = mix(c, s / 28. * mix(1., .62, ss(0., .55, past)), near);
  }
  c = mix(c, vec3(1., .97, .86), uWhite);
  if (uInvert > .5) c = 1. - c;
  o = vec4(c, uInvert) * vec4(uShare, uShare, uShare, 1.);
}
`
