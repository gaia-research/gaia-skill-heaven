import type { SurfaceId } from '../../product'
import { clamp, lerp, mixQuat, smooth, type Quat, type Vec3 } from './math'
import { add, mix3, openLens, rotate, type Camera, type Place } from './space'
import type { Rest } from './types'

/**
 * One continuous shot, filmed once and never cut: her performance, the camera
 * that flies round it, and every moment at which the world changes. All of it
 * is a function of the time in the shot, so it runs at any speed, backwards,
 * and stops on any frame.
 */

export interface TakeFile {
  /** samples a second of everything below */
  hz: number
  /** seconds */
  length: number
  /** drawings of her a second */
  fps: number
  /** position 3, turn 4, vertical field of view in degrees */
  camera: readonly (readonly number[])[]
  hips: readonly (readonly number[])[]
  /** hilt 3, point 3 */
  blades: { R?: readonly (readonly number[] | null)[]; L?: readonly (readonly number[] | null)[] }
  /** per drawing, where she is in the camera's own picture: centre and half size, in tangents */
  window: readonly (readonly number[])[]
  events: readonly { t: number; kind: SurfaceId; planes: readonly (readonly number[])[] }[]
  stations: Partial<Record<SurfaceId, { t: number; stage: Place }>>
}

/** A flat picture standing in the room: its middle, and the half width and half height that lead to its edges. */
export interface Card {
  at: Vec3
  u: Vec3
  v: Vec3
}

export interface Blade {
  hilt: Vec3
  tip: Vec3
}

export class Take {
  readonly length: number
  constructor(readonly file: TakeFile) {
    this.length = file.length
  }

  private at(rows: readonly (readonly number[])[], t: number): [readonly number[], readonly number[], number] {
    const x = clamp(t, 0, this.length) * this.file.hz
    const i = Math.min(rows.length - 1, Math.floor(x))
    return [rows[i]!, rows[Math.min(rows.length - 1, i + 1)]!, x - Math.floor(x)]
  }

  camera(t: number, aspect: number): Camera {
    const [a, b, k] = this.at(this.file.camera, t)
    return {
      p: mix3(a as unknown as Vec3, b as unknown as Vec3, k),
      q: mixQuat([a[3]!, a[4]!, a[5]!, a[6]!], [b[3]!, b[4]!, b[5]!, b[6]!], k),
      ...openLens(lerp(a[7]!, b[7]!, k), aspect),
    }
  }

  hips(t: number): Vec3 {
    const [a, b, k] = this.at(this.file.hips, t)
    return mix3(a as unknown as Vec3, b as unknown as Vec3, k)
  }

  blade(side: 'R' | 'L', t: number): Blade | null {
    const rows = this.file.blades[side]
    if (!rows?.length) return null
    const x = clamp(t, 0, this.length) * this.file.hz
    const a = rows[Math.min(rows.length - 1, Math.floor(x))]
    const b = rows[Math.min(rows.length - 1, Math.floor(x) + 1)] ?? a
    const k = x - Math.floor(x)
    // a sword that is not there yet
    if (!a || !b) return null
    const v = (r: readonly number[], o: number): Vec3 => [r[o]!, r[o + 1]!, r[o + 2]!]
    return { hilt: mix3(v(a, 0), v(b, 0), k), tip: mix3(v(a, 3), v(b, 3), k) }
  }

  /** Which drawing of her is on screen. */
  drawing(t: number): number {
    return clamp(Math.floor(t * this.file.fps + 1e-4), 0, this.file.window.length - 1)
  }

  /**
   * Her drawing as a card in the room. It was made from where the camera stood
   * at that drawing; until the next one it moves with her, so the camera can
   * run at full speed past a figure that is drawn 24 times a second. `shown`
   * names the drawing that is really on screen when a decoder runs late: every
   * drawing has a window of its own, and only its own fits it.
   */
  card(t: number, shown = this.drawing(t)): Card {
    const i = clamp(shown, 0, this.file.window.length - 1)
    const then = i / this.file.fps
    const c = this.camera(then, 1.78)
    const [cx, cy, hx, hy] = this.file.window[i] as unknown as [number, number, number, number]
    const body = this.hips(then)
    const right = rotate(c.q, [1, 0, 0])
    const up = rotate(c.q, [0, 1, 0])
    const ahead = rotate(c.q, [0, 0, -1])
    const far = Math.max(0.1, (body[0] - c.p[0]) * ahead[0] + (body[1] - c.p[1]) * ahead[1] + (body[2] - c.p[2]) * ahead[2])
    const now = this.hips(t)
    let at = add(c.p, ahead, far)
    at = add(at, right, cx * far)
    at = add(at, up, cy * far)
    return {
      at: add(at, [now[0] - body[0], now[1] - body[1], now[2] - body[2]]),
      u: [right[0] * hx * far, right[1] * hx * far, right[2] * hx * far],
      v: [up[0] * hy * far, up[1] * hy * far, up[2] * hy * far],
    }
  }

  /** The world the shot is in at a moment, and the blow that opened it. */
  world(t: number, first: SurfaceId = 'zero'): { surface: SurfaceId; before: SurfaceId; event: TakeFile['events'][number] | null } {
    let surface = first
    let before = first
    let event: TakeFile['events'][number] | null = null
    for (const e of this.file.events) {
      if (e.t > t + 1e-6) break
      before = surface
      surface = e.kind
      event = e
    }
    return { surface, before, event }
  }
}

/* ---------------------------------------------------------------- editing */

/** A piece of the shot, or of the eyes of one state laid over it while the world stands still. */
export interface Clip {
  of: 'take' | SurfaceId
  from: number
  to: number
  /** times real speed */
  rate?: number
}

export interface Edit {
  clips: readonly Clip[]
  length: number
}

export function edit(...clips: readonly Clip[]): Edit {
  return { clips, length: clips.reduce((n, c) => n + (c.to - c.from) / (c.rate ?? 1), 0) }
}

/** What an edit shows `t` seconds in: the clip, the time inside it, and the time of the shot underneath. */
export function playhead(e: Edit, t: number): { of: Clip['of']; at: number; take: number; done: boolean } {
  let left = Math.max(0, t)
  // under a close-up that comes first the shot already stands where it will begin: no blow before it is ever struck
  let take = e.clips.find((c) => c.of === 'take')?.from ?? 0
  for (const [i, c] of e.clips.entries()) {
    const rate = c.rate ?? 1
    const long = (c.to - c.from) / rate
    const last = i === e.clips.length - 1
    if (left < long || last) {
      const at = Math.min(c.to, c.from + left * rate)
      return { of: c.of, at, take: c.of === 'take' ? at : take, done: last && left >= long }
    }
    if (c.of === 'take') take = c.to
    left -= long
  }
  return { of: 'take', at: 0, take: 0, done: true }
}

/** Seconds into an edit at which a moment of the shot arrives; -1 when it is not part of it. */
export function reaches(e: Edit, moment: number): number {
  let before = 0
  for (const c of e.clips) {
    const rate = c.rate ?? 1
    if (c.of === 'take' && moment >= c.from && moment <= c.to) return before + (moment - c.from) / rate
    before += (c.to - c.from) / rate
  }
  return -1
}

/* --------------------------------------------------------------- the rests */

/**
 * The picture of a living rest that is due after `t` seconds. She does not blink every time the loop comes round, and not
 * by the clock: each blink is thrown for anew, the same way on every machine.
 */
export function restFrame(t: number, fps: number, frames: number, blinks: Rest['blinks'] = []): number {
  const n = Math.floor(Math.max(0, t) * fps)
  const round = Math.floor(n / frames)
  const at = n % frames
  for (const [i, [from, to, long]] of blinks.entries()) {
    if (at < from || at >= from + long) continue
    const dice = Math.sin((round * 2 + i + 1) * 78.233) * 43758.5453
    return dice - Math.floor(dice) < 0.55 ? to + at - from : at
  }
  return at
}

/* -------------------------------------------------------------- the glass */

/** Floats per piece and moment: position 3, turn 4, length, width. */
export const PIECE = 9

export interface GlassHead {
  hz: number
  steps: number
  pieces: readonly { shape: number; seed: number; group: string; tint: number }[]
  /** metres that a full-scale position and size stand for */
  scale: readonly [number, number]
  /** when a group changes from black glass to clear, in seconds */
  turns?: Record<string, readonly [number, number]>
  /** flat panes, for wings: a piece whose shape is 3 or more is pane number shape - 3 */
  panes?: readonly Pane[]
}

/** One flat pane of glass: its corners in order, y from the root (-1) to the tip (1), and the faint line inside it. */
export interface Pane {
  outline: readonly (readonly [number, number])[]
  crack?: readonly [readonly [number, number], readonly [number, number]] | null
}

const MAGIC = 0x31534c47 // "GLS1"
const PACKED = 0x315a4c47 // "GLZ1"
const STRIDE = 9 // sixteen-bit numbers

/**
 * Opens a track as scripts pack it: number by number instead of piece by piece,
 * each as the change since the step before, low bytes apart from high ones,
 * then deflated. Tracks that were never packed pass through.
 */
export async function openTrack(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const view = new DataView(bytes)
  if (view.byteLength < 8 || view.getUint32(0, true) !== PACKED) return bytes
  const size = view.getUint32(4, true)
  const head = new Uint8Array(bytes, 8, size)
  const { steps, pieces } = JSON.parse(new TextDecoder().decode(head)) as GlassHead
  const stream = new Blob([new Uint8Array(bytes, 8 + size) as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const raw = new Uint8Array(await new Response(stream).arrayBuffer())
  const n = steps * pieces.length * STRIDE
  if (raw.length !== n * 2) throw new Error('glass track is cut short')
  const out = new Uint8Array(8 + size + n * 2)
  out.set(new Uint8Array(bytes, 0, 8 + size))
  const all = new DataView(out.buffer)
  all.setUint32(0, MAGIC, true)
  let i = 0
  for (let c = 0; c < STRIDE; c++) {
    for (let p = 0; p < pieces.length; p++) {
      let v = 0
      for (let s = 0; s < steps; s++, i++) {
        v = (v + (raw[i]! | (raw[n + i]! << 8))) << 16 >> 16
        all.setInt16(8 + size + ((p * steps + s) * STRIDE + c) * 2, v, true)
      }
    }
  }
  return out.buffer
}

/** Every crystal of a shot, or of a rest that runs in a circle, at any moment. */
export class GlassTrack {
  readonly head: GlassHead
  private data: Int16Array

  constructor(bytes: ArrayBuffer) {
    const view = new DataView(bytes)
    if (view.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new Error('not a glass track')
    const size = view.getUint32(4, true)
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, size))) as GlassHead
    const from = 8 + size
    const want = this.head.pieces.length * this.head.steps * STRIDE * 2
    if (bytes.byteLength < from + want) throw new Error('glass track is cut short')
    // the header may end on an odd byte
    this.data = new Int16Array(bytes.slice(from, from + want))
  }

  get count(): number {
    return this.head.pieces.length
  }

  get length(): number {
    return this.head.steps / this.head.hz
  }

  /** Writes piece `i` at `t` into `out`. `round` runs the last step into the first. */
  read(i: number, t: number, out: Float32Array, o = 0, round = false): void {
    const { hz, steps, scale } = this.head
    let x = t * hz
    if (round) x = ((x % steps) + steps) % steps
    else x = clamp(x, 0, steps - 1)
    const a = Math.floor(x)
    const b = round ? (a + 1) % steps : Math.min(steps - 1, a + 1)
    const k = x - a
    const { data } = this
    const p = (i * steps + a) * STRIDE
    const q = (i * steps + b) * STRIDE
    const la = data[p + 7]!
    const lb = data[q + 7]!
    // a piece that comes into being has no place before that: take the one end that exists
    const from = la === 0 ? q : p
    const to = lb === 0 ? p : q
    const pos = scale[0] / 32767
    for (let c = 0; c < 3; c++) out[o + c] = lerp(data[from + c]!, data[to + c]!, k) * pos
    const s = data[from + 3]! * data[to + 3]! + data[from + 4]! * data[to + 4]! + data[from + 5]! * data[to + 5]! + data[from + 6]! * data[to + 6]! < 0 ? -1 : 1
    let n = 0
    for (let c = 3; c < 7; c++) {
      const v = lerp(data[from + c]!, data[to + c]! * s, k)
      out[o + c] = v
      n += v * v
    }
    n = Math.sqrt(n) || 1
    for (let c = 3; c < 7; c++) out[o + c]! /= n
    const size = scale[1] / 32767
    out[o + 7] = lerp(la, lb, k) * size
    out[o + 8] = lerp(data[p + 8]!, data[q + 8]!, k) * size
  }

  /** 1 black glass, 0 clear, for the group of piece `i` at `t`; -1 for the one crystal that is the summoned skill and shines by itself. */
  tint(i: number, t: number): number {
    const { tint, group } = this.head.pieces[i]!
    if (group === 'one') return -1
    const turn = this.head.turns?.[group] ?? this.head.turns?.[group.replace(/\d+$/, '')]
    return turn ? tint * (1 - smooth(turn[0], turn[1], t)) : tint
  }
}

export type { Quat }
