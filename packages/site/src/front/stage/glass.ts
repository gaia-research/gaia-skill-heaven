import type { RungId, SurfaceId } from '../../product'
import {
  approach, axisAngle, clamp, cross, lerp, mixQuat, mulQuat, normalize, seeded, smooth, sub,
  type Quat, type Vec3,
} from './math'
import { unfolded } from './crown'
import { STAGE, about, onto, rotate, type Camera, type Place } from './space'
import type { GlassTrack } from './take'

/**
 * The glass. Canon: Lucy's wings are separate floating shards, never a solid
 * wing. Here the shards also draw the reading: the further along the line, the
 * more glass is in the air and the wider it travels. The picture never carries
 * a number, because a rung never does.
 */

/** Most shards of a rest alive at once, on any rung. */
export const MAX_SHARDS = 180

/** How much glass each rung puts in the air. */
export const SHARDS_AT: Record<RungId, number> = {
  zero: 0, low: 13, med: 22, high: 34, xhigh: 47, max: 60, ultra: 34,
}

/* ------------------------------------------------------------------ shape */

/** Floats per vertex: position 3, normal 3, corner 3, facet 1, rim 1. */
export const VERTEX_FLOATS = 11

/** One cut crystal: a long kite with a bevelled face on both sides. Flat normals, one random value per facet. */
export function shardMesh(seed: number): Float32Array {
  const rnd = seeded(seed)
  const j = (k: number) => (rnd() - 0.5) * k
  const w = 0.24 + rnd() * 0.1
  const waist = 0.05 + rnd() * 0.22
  const outline: Vec3[] = [
    [0, 1, 0],
    [w * 0.58 + j(0.03), 0.52 + j(0.1), 0],
    [w, waist, 0],
    [w * 0.6 + j(0.04), -0.42 + j(0.12), 0],
    [0, -1, 0],
    [-w * 0.52 + j(0.04), -0.5 + j(0.12), 0],
    [-w * (0.86 + rnd() * 0.2), waist + j(0.16), 0],
    [-w * 0.5 + j(0.03), 0.56 + j(0.1), 0],
  ]
  const out: number[] = []
  const face = (a: Vec3, b: Vec3, c: Vec3, rims: Vec3) => {
    const n = normalize(cross(sub(b, a), sub(c, a)))
    const r = rnd()
    ;[a, b, c].forEach((p, i) => {
      out.push(...p, ...n, i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, r, rims[i]!)
    })
  }
  for (const side of [1, -1]) {
    const depth = 0.13 + rnd() * 0.05
    const table = outline.map(
      (p): Vec3 => [p[0] * (0.42 + j(0.16)), p[1] * (0.6 + j(0.14)), side * (depth + j(0.05))],
    )
    const heart: Vec3 = [j(0.06), waist + j(0.24), side * (depth + 0.03)]
    outline.forEach((a, i) => {
      const k = (i + 1) % outline.length
      const b = outline[k]!
      const ta = table[i]!
      const tb = table[k]!
      if (side > 0) {
        face(a, ta, b, [0, 1, 0])
        face(b, ta, tb, [0, 1, 1])
        face(heart, tb, ta, [1, 1, 1])
      } else {
        face(a, b, ta, [0, 0, 1])
        face(b, tb, ta, [0, 1, 1])
        face(heart, ta, tb, [1, 1, 1])
      }
    })
  }
  return new Float32Array(out)
}

/* ------------------------------------------------------------------ motion */

/** Floats per crystal: position 3, shape 1, turn 4, length, width, seed, tint. */
export const FLOATS = 12

interface Shard {
  angle: number
  phase: number
  size: number
  axis: Vec3
  spin: number
  row: number
  seed: number
  /** in front of her, or behind */
  front: boolean
  /** a large one right at the lens, out of focus */
  lens: boolean
}

interface Pose {
  p: Vec3
  q: Quat
  /** length and width */
  s: number
  w: number
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5))

export function makeShards(count = MAX_SHARDS, seed = 7): Shard[] {
  const rnd = seeded(seed)
  return Array.from({ length: count }, (_, i) => {
    const lens = i === 5 || i === 11 || i === 27
    return {
      angle: i * GOLDEN,
      phase: rnd(),
      size: 0.09 + Math.pow(rnd(), 2.2) * 0.2,
      axis: normalize([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]),
      spin: 0.25 + rnd() * 0.7,
      row: i % 3,
      seed: rnd(),
      front: lens || i % 4 === 1,
      lens,
    }
  })
}

/** Points the long side of a shard along `angle` (0 = right, counter-clockwise). */
const along = (angle: number): Quat => axisAngle([0, 0, 1], angle - Math.PI / 2)

export interface GlassScene {
  /** seconds */
  t: number
  /** the camera of the rest, before it is walked about */
  camera: Camera
  /** half-width of the picture when its half-height is 1 */
  aspect: number
  /** what the glass gathers around, in picture units */
  focus: readonly [number, number]
  /** seconds since this world arrived */
  since?: number
}

interface Flat { p: readonly [number, number, number]; q: Quat; s: number }

/** From a place in the picture, with a depth, to the room behind it. */
function stood(f: Flat, c: Camera): Pose {
  const d = STAGE.distance * (1 - f.p[2] * 0.32)
  const k = d / c.s
  const v = rotate(c.q, [(f.p[0] - c.x) * k, (f.p[1] - c.y) * k, -d])
  return { p: [c.p[0] + v[0], c.p[1] + v[1], c.p[2] + v[2]], q: mulQuat(c.q, f.q), s: f.s * k, w: f.s * k }
}

/** Where a shard belongs in each world, for a pack that brings no glass of its own. */
export function poseIn(surface: SurfaceId, s: Shard, i: number, { t, aspect, focus, since = 1e3 }: GlassScene): Flat {
  const wide = Math.min(1.35, Math.max(0.62, aspect * 0.92))
  if (s.lens && surface !== 'zero') {
    const side = s.phase > 0.5 ? 1 : -1
    const y = Math.sin(t * 0.11 + s.phase * 9) * 0.3 + (s.row - 1) * 0.72
    return {
      p: [side * aspect * (0.92 + 0.12 * s.seed), y, 0.9],
      q: mulQuat(along(side * 0.5 + 1.4 + Math.sin(t * 0.13 + s.phase * 6) * 0.2), axisAngle([0, 1, 0], t * 0.12 + s.phase * 6)),
      s: 0.42 + s.seed * 0.2,
    }
  }
  switch (surface) {
    case 'zero':
      // the air is empty: what was there sinks below the water line
      return { p: [Math.cos(s.angle) * wide, -1.7, 0], q: along(-Math.PI / 2), s: 0 }
    case 'heaven': {
      // Order. Every shard keeps its lane and points at the one thing being summoned.
      const lane = Math.round((s.angle / (Math.PI * 2)) * 14) / 14
      const a = lane * Math.PI * 2 + 0.22
      const f = (s.phase + t * 0.03) % 1
      const r = lerp(1.75, 0.5, Math.pow(f, 0.85))
      return {
        p: [focus[0] + Math.cos(a) * r * wide, focus[1] + Math.sin(a) * r, s.front ? 0.32 : -0.35],
        q: mulQuat(along(a + Math.PI), axisAngle([0, 1, 0], 0.55 + 0.35 * Math.sin(t * 0.4 + s.phase * 7))),
        s: s.size * (0.7 + 0.5 * s.seed) * Math.pow(Math.sin(Math.PI * clamp(f, 0.001, 0.999)), 0.55),
      }
    }
    case 'hell': {
      // Everything at once. It bursts from the cut, opens outward and never comes back.
      const f = (s.phase * 0.5 + 0.24 * (1 - Math.exp(-2.4 * since)) + since * (0.05 + 0.045 * s.seed)) % 1
      const r = lerp(0.18, 2.3, Math.pow(f, 1.2))
      const a = s.angle + 0.14 * Math.sin(t * 0.2 + s.seed * 20)
      return {
        p: [focus[0] * 0.6 + Math.cos(a) * r * wide, focus[1] * 0.6 + Math.sin(a) * r, (s.front ? 0.5 : -0.3) * f],
        q: mulQuat(axisAngle(s.axis, t * s.spin * 1.6 + s.phase * 6), along(a)),
        // the near ones only show once they are clear of her
        s: s.size * (0.75 + 0.95 * f) * (s.front ? smooth(0.3, 0.5, f) : smooth(0, 0.12, f)),
      }
    }
    case 'ultra': {
      // The crown: two fans held perfectly still by a slow breath.
      const side = i % 2 ? 1 : -1
      const u = ((i >> 1) * 0.381966 + 0.13 * s.seed) % 1
      const a = Math.PI / 2 - side * lerp(0.5, 1.72, u) - side * 0.03 * Math.sin(t * 0.5 + u * 5)
      // her own wings are painted; these carry them out to the edges of the picture
      const r = 0.94 + s.row * 0.34 + 0.03 * Math.sin(t * 0.7 + s.row)
      return {
        p: [focus[0] + Math.cos(a) * r * wide * 1.05, focus[1] + Math.sin(a) * r + 0.04, s.front ? 0.2 : -0.35],
        q: mulQuat(along(a), axisAngle([0, 1, 0], 0.4 * Math.sin(t * 0.33 + s.phase * 6))),
        s: s.size * (0.95 - 0.1 * s.row),
      }
    }
  }
}

/** Where Ultra's wings are joined to her back, in metres above the water. */
const BACK = 1.52

/** A pane of a wing on its way: folded down along her spine at 0, as it hangs at 1, a little further while it swings. */
function folded(want: Pose, open: number): Pose {
  if (open <= 0) return { ...want, s: 0, w: 0 }
  const side = want.p[0] < 0 ? -1 : 1
  const turn = axisAngle([0, 0, 1], -side * 1.9 * (1 - open))
  const near = 0.25 + 0.75 * Math.min(1.04, open)
  const [x, y, z] = rotate(turn, [want.p[0] * near, (want.p[1] - BACK) * near, want.p[2]])
  const grown = smooth(0, 0.35, open)
  return { p: [x, y + BACK, z], q: mulQuat(turn, want.q), s: want.s * near * grown, w: want.w * near * grown }
}

/** How much of a world's own glass each rung shows. */
const SHARE_AT: Record<RungId, number> = { zero: 0, low: 0.62, med: 1, high: 0.6, xhigh: 0.8, max: 1, ultra: 1 }

/**
 * Moves every shard from wherever it is to where the current world wants it.
 * A change of world can arrive at any time: the present pose is always the
 * starting point, so nothing jumps when a visitor changes their mind mid-air.
 */
export class Glass {
  readonly shards: Shard[]
  readonly data: Float32Array
  private now: Pose[]
  private from: Pose[]
  private live: number[]
  private surface: SurfaceId = 'zero'
  private rung: RungId = 'zero'
  private since = 1e3
  private started = 0
  private tracks = new Map<SurfaceId, GlassTrack>()
  private one = new Float32Array(9)

  constructor(count = MAX_SHARDS) {
    this.shards = makeShards(count)
    this.data = new Float32Array(count * FLOATS)
    this.now = this.shards.map(() => ({ p: [0, -1, 0], q: [0, 0, 0, 1], s: 0, w: 0 }))
    this.from = this.now.map((p) => ({ ...p }))
    this.live = this.shards.map(() => 0)
  }

  get count(): number {
    return this.shards.length
  }

  /** The glass that was made for a world, as a loop. */
  bring(surface: SurfaceId, track: GlassTrack): void {
    this.tracks.set(surface, track)
  }

  go(surface: SurfaceId, rung: RungId): void {
    this.rung = rung
    if (surface === this.surface) return
    this.surface = surface
    this.since = 0
    this.started = -1
    this.from = this.now.map((p) => ({ ...p }))
  }

  /** Jump straight to the settled picture. */
  settle(scene: GlassScene): void {
    this.since = 1e3
    this.started = scene.t
    this.live = this.shards.map((_, i) => this.wanted(i))
    this.step(0, scene)
  }

  private wanted(i: number): number {
    const track = this.tracks.get(this.surface)
    if (!track) return i < SHARDS_AT[this.rung] || (this.shards[i]!.lens && this.surface !== 'zero') ? 1 : 0
    if (i >= track.count) return 0
    // her wings are always whole; the glass around them follows the line
    return ['wing', 'one'].includes(track.head.pieces[i]!.group) || i < track.count * SHARE_AT[this.rung] ? 1 : 0
  }

  step(dt: number, scene: GlassScene): void {
    this.since += dt
    if (this.started < 0) this.started = scene.t
    const ease = approach(5, dt)
    const track = this.tracks.get(this.surface)
    const settled = this.since > 2
    this.shards.forEach((s, i) => {
      const live = (this.live[i] = lerp(this.live[i]!, this.wanted(i), ease))
      let want: Pose
      let shape = i % 3
      let seed = s.seed
      let tint = 0
      if (track) {
        const here = i < track.count
        if (here) {
          track.read(i, scene.t - this.started, this.one, 0, true)
          const piece = track.head.pieces[i]!
          shape = piece.shape
          seed = piece.seed
          tint = track.tint(i, 1e3)
        }
        const o = this.one
        want = here ? { p: [o[0]!, o[1]!, o[2]!], q: [o[3]!, o[4]!, o[5]!, o[6]!], s: o[7]!, w: o[8]! } : { ...this.now[i]!, s: 0, w: 0 }
        if (here && !settled && this.surface === 'ultra' && track.head.pieces[i]!.group === 'wing') {
          // the crown is not brought from another world: it unfolds behind her
          Object.assign(this.now[i]!, folded(want, unfolded(this.since, Math.min(1, Math.hypot(want.p[0], want.p[1] - BACK) / 2.2))))
          this.write(i, this.now[i]!, shape, seed, tint)
          return
        }
      } else want = stood(poseIn(this.surface, s, i, { ...scene, since: this.since }), scene.camera)
      const pose = this.now[i]!
      if (settled) {
        pose.p = want.p
        pose.q = want.q
        pose.s = want.s * live
        pose.w = want.w * live
      } else {
        const from = this.from[i]!
        // nearest to the cut moves first
        const wait = 0.05 + 0.16 * Math.min(1, Math.hypot(from.p[0], from.p[1] - 1.15) / 1.4)
        const pace = this.surface === 'hell' ? 2.1 : this.surface === 'ultra' ? 1.7 : 1.15
        const k = clamp((this.since - wait) * pace)
        const b = 1 - Math.pow(1 - k, 4)
        pose.p = [lerp(from.p[0], want.p[0], b), lerp(from.p[1], want.p[1], b), lerp(from.p[2], want.p[2], b)]
        pose.q = b >= 1 ? want.q : mixQuat(from.q, want.q, b)
        pose.s = lerp(from.s, want.s * live, b)
        pose.w = lerp(from.w, want.w * live, b)
      }
      this.write(i, pose, shape, seed, tint)
    })
  }

  private write(i: number, pose: Pose, shape: number, seed: number, tint: number): void {
    const at = i * FLOATS
    this.data.set(pose.p, at)
    this.data[at + 3] = shape
    this.data.set(pose.q, at + 4)
    this.data[at + 8] = pose.s
    this.data[at + 9] = pose.w
    this.data[at + 10] = seed
    this.data[at + 11] = tint
  }
}

/** Glass that stands in the water all round her, so that a flying camera has something to fly past. */
export const PILLARS: Float32Array = (() => {
  const rnd = seeded(23)
  const out: number[] = []
  for (let i = 0; i < 46; i++) {
    const a = i * GOLDEN + rnd() * 0.5
    const far = 7.5 + rnd() * 15
    const x = Math.sin(a) * far
    const z = Math.cos(a) * far
    const tall = 0.7 + Math.pow(rnd(), 1.6) * 3.6 * (0.5 + far / 18)
    // the letters stand on this side
    if (z < -3 && Math.abs(x) < 6.5) continue
    const q = mulQuat(about(rnd() * 6), mulQuat(axisAngle([1, 0, 0], (rnd() - 0.5) * 0.34), axisAngle([0, 0, 1], (rnd() - 0.5) * 0.34)))
    out.push(x, tall * 0.55, z, i % 3, ...q, tall, tall * (0.34 + rnd() * 0.3), rnd(), 0.94)
  }
  return new Float32Array(out)
})()

/** Every crystal of a shot at `t`, standing where the shot was filmed. Returns how many were written. */
export function fillShot(track: GlassTrack, t: number, out: Float32Array, one = new Float32Array(9)): number {
  const n = Math.min(track.count, Math.floor(out.length / FLOATS))
  for (let i = 0; i < n; i++) {
    track.read(i, t, one)
    const { shape, seed } = track.head.pieces[i]!
    const at = i * FLOATS
    out.set([one[0]!, one[1]!, one[2]!, shape, one[3]!, one[4]!, one[5]!, one[6]!, one[7]!, one[8]!, seed, track.tint(i, t)], at)
  }
  return n
}

/** The same crystal, standing somewhere else in the room. */
export function moved(at: Place, p: Pose): Pose {
  return { ...p, p: onto(at, p.p), q: mulQuat(about(at[3]), p.q) }
}
