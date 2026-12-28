import { clamp, lerp, outQuart, smooth, springStep } from './math'
import type { Limb } from './types'

/**
 * Ultra's entrance, and how she lives once she is there. All of it is a function of the seconds since the blow, so it
 * can be interrupted, repeated and drawn at any moment, and a test can read it.
 *
 * She arrives close to the lens with both blades crossed in front of her. She flings them apart, and that is the cut the
 * old world opens along. The steel lights from the guard to the point, the smoke leaves it, the camera is thrown back,
 * and behind her the glass unfolds, coverts first. Then the storm sinks to a slow burn.
 */
export const CROWN = {
  /** the arms leave the crossing as the slit gives way (CUT.impact + CUT.hold) */
  fling: 0.13,
  /** her left arm follows her right one, the elbow the shoulder, the wrist the elbow */
  after: { left: 0.035, elbow: 0.03, wrist: 0.06 },
  /** how far each joint is turned in the crossing, in radians: shoulder, elbow, wrist. The blades then lie at 45 degrees, like the cut */
  crossed: [0.28, 0.7, 0.085],
  /** the light runs down the steel */
  lit: [0.12, 0.6],
  /** the camera: how much closer it begins, and when it is back */
  near: 0.34,
  back: [0.14, 1.25],
  /** the glass: the first pane opens, and how much later the furthest one does */
  opens: 0.36,
  ripple: 0.34,
  /** the storm has sunk to a slow burn */
  calm: 3.2,
} as const

/** Seconds between two swells of the smoke at rest; they fall together with the light that passes through the glass (Stage.shine). */
export const SWELL = 11

export interface Arms {
  /** shoulder, elbow, wrist; positive closes the arm in front of her */
  right: readonly [number, number, number]
  left: readonly [number, number, number]
}

/** How far the crossing is still closed, 1 to 0, for one joint; it swings a little past open and comes back. */
const closed = (s: number, omega: number, zeta: number) => (s <= 0 ? 1 : 1 - springStep(s, omega, zeta))

/** `s` seconds after the blow, `now` the time of the picture, `wind` 0..1 while the next blow is drawn. */
export function arms(s: number, now: number, wind = 0): Arms {
  const { fling, after, crossed } = CROWN
  const one = (late: number, side: number): [number, number, number] => {
    const t = s - fling - late
    // a slow breath, never the same in both hands
    const sway = (k: number) => Math.sin(now * 0.55 + side * 1.9 - k * 0.7) * [0.007, 0.005, 0.009][k]!
    // before the next blow she draws the blades in, a hand's width
    const pull = [0.06, 0.03, 0.05].map((v) => v * smooth(0, 1, wind))
    return [
      crossed[0] * closed(t, 15, 0.62) + sway(0) + pull[0]!,
      crossed[1] * closed(t - after.elbow, 14, 0.56) + sway(1) + pull[1]!,
      crossed[2] * closed(t - after.wrist, 13, 0.46) + sway(2) + pull[2]!,
    ]
  }
  return { right: one(0, 0), left: one(after.left, 1) }
}

type Point = readonly [number, number]

/** Where a point of an arm is once its joints are turned. Lengths never change: the arm is three straight bones. `shape` is the picture's width over its height. */
export function carried(p: Point, limb: Limb, [a, b, c]: readonly [number, number, number], side: 1 | -1, shape: number): Point {
  const about = ([x, y]: Point, [u, v]: Point, angle: number): Point => {
    const [s, k] = [Math.sin(-side * angle), Math.cos(angle)]
    const [dx, dy] = [(x - u) * shape, y - v]
    return [u + (dx * k - dy * s) / shape, v + dx * s + dy * k]
  }
  return about(about(about(p, limb.wrist, c), limb.elbow, b), limb.shoulder, a)
}

/** The point at which her blades cross as she arrives, in shares of the picture: the old world is cut open there. */
export function crossing(right: Limb, left: Limb, shape: number): Point {
  const { crossed } = CROWN
  const [a, b] = [carried(right.guard, right, crossed, 1, shape), carried(right.point, right, crossed, 1, shape)]
  const [c, d] = [carried(left.guard, left, crossed, -1, shape), carried(left.point, left, crossed, -1, shape)]
  const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / (det || 1)
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** How much closer the camera stands than at rest (1 = at rest), and how far the picture is tilted, in radians. */
export function dolly(s: number): { zoom: number; tilt: number } {
  const [from, to] = CROWN.back
  const k = 1 - outQuart((s - from) / (to - from))
  return { zoom: 1 + CROWN.near * k, tilt: -0.045 * k }
}

export interface Burn {
  /** 0 the first painted smoke (Ember Veil), 1 the second (Solar Bloom), 2 the third (Golden Tempest), and everything between */
  level: number
  /** how far down the blades the steel is alight: 0 none, 1 to the points */
  front: number
  /** brightness, 1 at rest */
  power: number
  /** the light that stands round her own body */
  halo: number
}

/** The smoke. `pass` seconds since light last went through the glass: every so often it takes the smoke with it. */
export function burn(s: number, now: number, pass: number, wind = 0): Burn {
  const front = smooth(CROWN.lit[0], CROWN.lit[1], s) * (1 - 0.55 * smooth(0, 1, wind))
  const storm = smooth(0.25, 0.75, s) * (1 - smooth(1.2, CROWN.calm, s))
  const rest = 0.72 + 0.34 * Math.sin(now * 0.37) + 0.14 * Math.sin(now * 0.83 + 1.4)
  const swell = smooth(7, 8.4, pass) * (1 - smooth(9, SWELL, pass)) * smooth(CROWN.calm, CROWN.calm + 1, s)
  const level = clamp(lerp(lerp(0, rest, smooth(0.3, 1.6, s)), 2, Math.max(storm, 0.9 * swell)), 0, 2)
  return {
    level,
    front,
    power: 1 + 0.45 * smooth(0.2, 0.42, s) * (1 - smooth(0.5, 1.6, s)) + 0.16 * swell,
    halo: smooth(0.28, 0.9, s) * (0.8 + 0.12 * Math.sin(now * 0.61) + 0.35 * storm + 0.2 * swell),
  }
}

/** How far a pane of her wings has opened, 0 folded to 1 as it hangs; `far` 0 at her back, 1 at the furthest tip. */
export const unfolded = (s: number, far: number): number => springStep(s - CROWN.opens - CROWN.ripple * far, 9.5, 0.6)

/** The star in her open eye: it answers the light on the blades, then keeps a small glint. */
export const glint = (s: number, now: number): number =>
  0.55 * smooth(0.1, 0.3, s) + 0.1 * Math.sin(now * 0.9) * smooth(1, 2, s) + 1.1 * smooth(0.12, 0.24, s) * (1 - smooth(0.34, 1.1, s))
