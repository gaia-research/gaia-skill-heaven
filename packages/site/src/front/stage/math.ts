/** Small pure helpers shared by the stage. No DOM, no GL: everything here runs in a test. */

export type Vec3 = readonly [number, number, number]
export type Quat = readonly [number, number, number, number]

export const clamp = (x: number, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const ramp = (a: number, b: number, x: number) => clamp((x - a) / (b - a))
export const smooth = (a: number, b: number, x: number) => {
  const t = ramp(a, b, x)
  return t * t * (3 - 2 * t)
}
export const outExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)))
export const outQuart = (t: number) => 1 - Math.pow(1 - clamp(t), 4)
export const inQuad = (t: number) => clamp(t) * clamp(t)

/** Frame-rate independent approach: the share of the distance covered in `dt` seconds at `rate` per second. */
export const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** Step response of a damped spring, 0 at t=0 and settling on 1. `zeta` below 1 overshoots. */
export function springStep(t: number, omega: number, zeta: number): number {
  if (t <= 0) return 0
  if (zeta >= 1) return 1 - Math.exp(-omega * t) * (1 + omega * t)
  const d = omega * Math.sqrt(1 - zeta * zeta)
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(d * t) + ((zeta * omega) / d) * Math.sin(d * t))
}

/** Deterministic random numbers, so a frame can be reproduced exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

export function axisAngle(axis: Vec3, angle: number): Quat {
  const [x, y, z] = normalize(axis)
  const s = Math.sin(angle / 2)
  return [x * s, y * s, z * s, Math.cos(angle / 2)]
}
export function mulQuat(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}
/** Normalised lerp along the short way round. Close enough to a slerp for glass. */
export function mixQuat(a: Quat, b: Quat, t: number): Quat {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  const q = [lerp(a[0], b[0] * s, t), lerp(a[1], b[1] * s, t), lerp(a[2], b[2] * s, t), lerp(a[3], b[3] * s, t)]
  const l = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1
  return [q[0]! / l, q[1]! / l, q[2]! / l, q[3]! / l]
}

/**
 * On a wide screen only the type that stands under her takes its ground along when it leaves. `rest` is where the ground
 * ends while nothing moves, `share` where the type begins, `gone` how far it has risen, in screens.
 */
export const risen = (rest: number, share: number, gone: number) => (gone > 0 ? lerp(rest, Math.max(rest, share), smooth(0, 0.1, gone)) : 0)

/** A text of more than this share of the screen covers her; past a shorter one she moves. */
const LONG = 0.72

/**
 * On a phone the dark rises with the type. `share` and `free` are the places, from the bottom of the picture, at which
 * the text on the screen begins and at which it has ended; `under`: she is already below it. A long text covers her, and
 * once its first line has left she comes back behind the last one (`open`), the picture hung lower by `low`, so that her
 * face is first. A short one she falls past, as soon as there is hardly any room left above it. No screen is half empty.
 * From `end` upwards the dark stays with the text, wherever the picture is on its way.
 */
export function ground(share: number, free: number, under = false): { open: number; low: number; end: number; under: boolean } {
  const tall = share - free
  const above = { open: 0, low: 0, end: 0, under: false }
  if (free <= 0) return above
  const below = (open: number) => (open > 0 ? { open, low: 1 - clamp(free), end: clamp(free), under: true } : above)
  if (tall >= LONG) return below(smooth(0.94, 1.05, share))
  // a little later on the way down than on the way back, so that she never hesitates between two places
  return below(free > clamp(0.86 - tall, 0.18, 0.48) - (under ? 0.05 : 0) ? 1 : 0)
}
