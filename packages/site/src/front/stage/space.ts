import { clamp, lerp, mixQuat, mulQuat, normalize, type Quat, type Vec3 } from './math'

/**
 * The room. Metres, y up, still water at y = 0. Everything that is not a flat
 * picture of her lives here and is seen through one camera.
 *
 * Picture space is the stage's own: y from -1 to 1, x from -aspect to aspect.
 * A lens is a scale and a shift in that space, so any framing of the page,
 * however far off the middle, is a true perspective of the same room.
 */

export interface Lens {
  /** picture units per unit of tangent: 1 / tan(half the vertical field of view) */
  s: number
  /** where the camera's axis meets the picture */
  x: number
  y: number
}

export interface Camera extends Lens {
  p: Vec3
  q: Quat
}

/** Where her shared 3:4 stage stands: its floor point under her and its turn about the vertical, in radians. */
export type Place = readonly [number, number, number, number]

/** The camera every key drawing of her was made through. */
export const STAGE = {
  distance: 3.704,
  half: Math.tan(Math.PI / 12),
  /** height of the camera, and of the middle of her stage */
  eye: { zero: 0.7145, heaven: 1.15, hell: 1.15, ultra: 1.15 },
} as const

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const [x, y, z, w] = q
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]
}
export const undo = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export const about = (yaw: number): Quat => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]
export const nod = (pitch: number): Quat => [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)]

/** A point as the camera sees it: right, up, and how far in front. */
export function sees(c: Camera, p: Vec3): Vec3 {
  const v = rotate(undo(c.q), [p[0] - c.p[0], p[1] - c.p[1], p[2] - c.p[2]])
  return [v[0], v[1], -v[2]]
}

/** A point in picture space, with its depth in metres. Behind the camera the depth is not positive. */
export function project(c: Camera, p: Vec3): Vec3 {
  const [x, y, d] = sees(c, p)
  const k = c.s / Math.max(d, 1e-3)
  return [c.x + x * k, c.y + y * k, d]
}

/** From the shared stage to where it stands in the room. */
export function onto(at: Place, p: Vec3): Vec3 {
  return add([at[0], at[1], at[2]], rotate(about(at[3]), p))
}

/**
 * The camera of a rest, laid over a framing of the page: `box` is the centre
 * and half size of her stage in picture space. `sway` walks it round her
 * (radians left, radians up, share closer), and she stays where she is.
 */
export function restCamera(box: readonly [number, number, number, number], eye: number, at: Place = [0, 0, 0, 0], sway: Vec3 = [0, 0, 0]): Camera {
  const turn = mulQuat(about(at[3] + sway[0]), nod(-sway[1]))
  const back = STAGE.distance * (1 - sway[2])
  const middle = onto(at, [0, eye, 0])
  // closer, but no larger: only what stands in front of or behind her answers
  return { p: add(middle, rotate(turn, [0, 0, back])), q: turn, s: (box[3] / STAGE.half) * (1 - sway[2]), x: box[0], y: box[1] }
}

/** Straight between two cameras: for handing one framing over to the next. */
export function mixCamera(a: Camera, b: Camera, t: number): Camera {
  if (t <= 0) return a
  if (t >= 1) return b
  return { p: mix3(a.p, b.p, t), q: mixQuat(a.q, b.q, t), s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), t)), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }
}

/**
 * A film camera's lens on this screen. A narrow screen opens it up, so that
 * what the shot is about stays in the picture; the perspective does not change.
 */
export function openLens(fovY: number, aspect: number): Lens {
  const wide = clamp(1.28 / Math.max(aspect, 0.3), 1, 1.72)
  return { s: 1 / (Math.tan((fovY * Math.PI) / 360) * wide), x: 0, y: aspect < 1 ? 0.16 : 0 }
}

/** The line in which a plane through the room meets the eye: a point of the picture and an angle. */
export function lineOf(c: Camera, normal: Vec3, through: Vec3): [number, number, number] {
  const n = rotate(undo(c.q), normalize(normal))
  const [px, py] = project(c, through)
  // the vanishing line of the plane is n.x X + n.y Y = n.z in tangent units, so its direction is square to (n.x, n.y)
  const flat = Math.hypot(n[0], n[1])
  if (flat < 1e-3) return [px, py, 0]
  let a = Math.atan2(n[0], n[1]) * -1
  if (a > Math.PI / 2) a -= Math.PI
  if (a < -Math.PI / 2) a += Math.PI
  return [px, py, a]
}
