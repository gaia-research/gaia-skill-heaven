import { FIGURE_VS, HEAD, NOISE, PARTING } from './glsl'

/**
 * The smoke that rises from her blades. The three approved paintings of it (A Ember Veil, B Solar Bloom, C Golden
 * Tempest) lie one above the other in one picture; `uLevel` runs through them, and the change starts at the steel and
 * eats its way outwards, so one never fades into the next. Every painted wisp is carried away from the blade it belongs
 * to and replaced behind itself, on two clocks, so it streams without ever jumping back. It follows the sword a moment
 * late, as smoke does.
 *
 * It is light, not hair and not glass: no outline, no strand, nothing above her hips where the wings stand.
 */
export const AURA_FS = `${HEAD}${NOISE}${PARTING}
in vec2 vUv, vAt; out vec4 o;
uniform sampler2D uSmoke, uFig; uniform float uTime, uShape, uTop, uLevel, uFront, uPower, uHalo, uNear, uPeriod;
uniform vec2 uJoint[6], uBlade[4]; uniform vec3 uBend[2]; uniform vec3 uDeep, uGold, uWhite;
vec2 spun(vec2 p, vec2 c, float a){ float s = sin(a), k = cos(a); p -= c; return vec2(p.x * k - p.y * s, p.x * s + p.y * k) + c; }
vec3 painted(vec2 uv, float n, float lod){
  float y = (uv.y - uTop) / (1. - uTop);
  if (y < 0. || y > .998 || uv.x < 0. || uv.x > 1.) return vec3(0.);
  return textureLod(uSmoke, vec2(uv.x, (y + n) / 3.), lod).rgb;
}
/** the painting at a strength between two of them; \`k\` 0..1 has already been bent by where on the blade this is */
vec3 smoke(vec2 uv, float k, float lod){
  float n = min(floor(uLevel), 1.);
  return mix(painted(uv, n, lod), painted(uv, n + 1., lod), k);
}
float fbm(vec2 p){ return noise(p) * .55 + noise(p * 2.03 + 7.1) * .28 + noise(p * 4.1 + 3.7) * .17; }
void main(){
  vec2 asp = vec2(uShape, 1.), p = vUv * asp;
  float shown = parting(vAt); o = vec4(0.); if (uMode != 0 && shown > 0.) return;
  // nobody sees what lies behind her: her own body, away from the arms that may have moved, hides it
  if (uNear < .5 && vUv.x > .42 && vUv.x < .58 && vUv.y > .28 && vUv.y < .9 && textureLod(uFig, vUv, 2.5).a > .985) return;
  vec3 c = vec3(0.); float body = 0.;
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1. : 1.;
    // back to where the painting has it: the whole arm as one piece, first the shoulder, then the elbow, then the wrist
    vec2 q = spun(p, uJoint[i * 3] * asp, -uBend[i].x * side);
    q = spun(q, uJoint[i * 3 + 1] * asp, -uBend[i].y * side); q = spun(q, uJoint[i * 3 + 2] * asp, -uBend[i].z * side);
    vec2 uv = q / asp; float mine = ss(.5 - side * .02, .5 + side * .02, uv.x); if (mine <= 0. || uv.y < uTop - .02 || uv.y > 1.02) continue;
    vec2 g = uBlade[i * 2] * asp, along = uBlade[i * 2 + 1] * asp - g; float l = length(along); along /= l;
    vec2 off = q - g; float a = dot(off, along) / l, d = dot(off, vec2(-along.y, along.x)); float ad = abs(d); if (uNear > .5 && (ad > .15 || a < -.12 || a > 1.12)) continue;
    // no smoke here, and none on its way here
    vec3 any = smoke(uv, .5, 4.6); if (ad > .14 && max(any.r, any.g) < .004) continue;
    // the light runs down the steel, and what is far from it is lit later
    float lit = ss(uFront * 1.5 + .02, uFront * 1.5 - .26, max(a, -.2) + ad * 1.1) * step(.001, uFront);
    if (lit <= 0.) continue;
    // away from the steel, and up; it curls as it goes
    vec2 away = vec2(-along.y, along.x) * sign(d) * ss(0., .05, ad);
    vec2 curl = vec2(noise(q * 7. + vec2(0., uTime * .22)) - .5, noise(q * 7. + vec2(9., -uTime * .19)) - .5);
    vec2 flow = away * .55 + vec2(0., -.8) + curl * 1.5;
    float r = noise(q * 3.1) * .35, f0 = fract(uTime / uPeriod + r), f1 = fract(f0 + .5), w = abs(f0 * 2. - 1.);
    float reach = .042 * (.45 + .55 * uPower);
    vec2 u0 = uv - flow * (f0 - .5) * reach / asp + curl * .012, u1 = uv - flow * (f1 - .5) * reach / asp + curl.yx * .012;
    // one painting eats its way into the next, from the steel outwards
    float k = fract(min(uLevel, 1.9999)); k = ss(-.28, .28, k * 1.56 - .28 - (ad * 1.5 + (fbm(q * 9.) - .5) * .5) * .9);
    vec3 s = mix(smoke(u0, k, 0.), smoke(u1, k, 0.), w);
    float light = max(s.r, max(s.g, s.b));
    // far behind it the same smoke once more, larger and out of focus: that is its depth
    vec3 deep = smoke(uv + vec2(side * .012, .012) + curl * .03, k, 3.4);
    if (uNear < .5) {
      float vein = light < .02 ? 0. : 1. - abs(2. * fbm(q * vec2(15., 11.) + flow * 1.2 - vec2(0., -uTime * .32)) - 1.);
      c += (s * (.62 + .5 * vein * vein) * .92 + deep * uDeep * .5) * lit * mine;
      body += (light * .8 + max(deep.r, deep.g) * .5) * lit * mine;
    } else {
      // the few wisps that pass in front of the steel
      float front = light < .02 ? 0. : ss(.52, .82, fbm(q * vec2(5., 4.) + vec2(4., uTime * .24)));
      c += s * front * .4 * lit * mine; body += light * front * .3 * lit * mine;
    }
    // what the steel itself gives off: a sheet of heat along the edge, brightest where it is just being lit
    float on = ad > .09 ? 0. : ss(-.02, .05, a) * ss(1.04, .9, a), lick = on <= 0. ? 0. : fbm(vec2(a * 7. + d * 6. - uTime * .7, ad * 26. - uTime * 1.5));
    float sheet = exp(-ad * mix(90., 52., lick)) * ss(.4, .85, lick) * on;
    float edge = exp(-pow((a - uFront * 1.5 + .12) * 9., 2.)) * step(uFront, .999) * exp(-ad * 46.) * on;
    c += ((uGold * sheet * (uNear > .5 ? .16 : .42)) + uWhite * edge * 1.3) * lit * mine * (.55 + .45 * uPower);
    // embers go up from it, each with its own life
    float near = max(deep.r, 0.) * 3.2 + (ad > .35 ? 0. : exp(-ad * 12.)) * ss(-.02, .05, a) * ss(1.04, .9, a) * .6;
    if (uNear < .5 && near > .02) for (int j = 0; j < 2; j++) {
      float fj = float(j), many = 17. + fj * 12.; vec2 e = q * many + vec2(sin(uTime * .5 + q.y * 9.) * .35, uTime * (.62 + .3 * fj) + fj * 5.3), id = floor(e);
      float h = hash(id + float(i) * 13. + fj * 31.); if (h < .8) continue;
      vec2 at = fract(e) - .5 - (vec2(hash(id + 3.), hash(id + 5.)) - .5) * .6;
      float glow = .5 + .5 * sin(uTime * (2. + 3. * h) + h * 40.);
      c += mix(uGold, uWhite, .5) * exp(-dot(at, at) * 190.) * glow * min(1., near) * lit * mine;
    }
  }
  if (uNear < .5 && uHalo > .003) {
    // the light round her own body: her outline, breathed upwards. It stays low round her head, where the glass begins
    vec2 rise = vec2((noise(vec2(p.x * 9., p.y * 6. + uTime * .5)) - .5) * .03, .010 + .022 * noise(vec2(p.x * 13. + 4., p.y * 7. + uTime * .8)));
    float h = 0.; if (textureLod(uFig, vUv + rise, 6.).a > .012) for (int i = 0; i < 6; i++) { float t = float(i) * 1.0472 + .4; h += textureLod(uFig, vUv + rise + vec2(cos(t) / uShape, sin(t)) * .012, 4.2).a; }
    float ring = h < .1 ? 0. : ss(.02, .75, h / 6.) * (.62 + .5 * fbm(p * vec2(11., 7.) + vec2(0., uTime * .55)));
    float low = mix(.16, 1., ss(.24, .5, vUv.y));
    c += mix(uDeep, uGold, .55) * ring * ring * .85 * uHalo * low;
  }
  c *= uPower;
  // bright light takes away what is behind it, thin light lies over it
  o = vec4(c, clamp(body * .8, 0., .72));
}
`
export const AURA_VS = FIGURE_VS
