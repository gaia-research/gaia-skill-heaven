import { CARD_VS, CRYSTAL_VS, FIGURE_FS, FULL_VS, GLASS_FS, INSERT_FS, RAIN_FS, RAIN_VS, SWEEP_FS, WORLD_FS } from './glsl'
import { program, texture, type GL, type Program } from './gl'
import { FLOATS, VERTEX_FLOATS, shardMesh } from './glass'
import { type Quat, type Vec3 } from './math'
import { project, sees, type Camera, type Place } from './space'
import type { Card } from './take'

/** Most crystals in the room at once. */
export const MAX_PIECES = 480
export const SHAPES = 3

/** Crystals ready to draw: sorted from the furthest to the nearest, with the place in that order where she stands. */
export class Pile {
  readonly raw = new Float32Array(MAX_PIECES * FLOATS)
  count = 0
  private sorted = new Float32Array(MAX_PIECES * FLOATS)
  private order: number[] = []
  private depth = new Float32Array(MAX_PIECES)

  clear(): void {
    this.count = 0
  }

  /** Where the next crystal is written; null when the room is full. */
  next(): number | null {
    return this.count < MAX_PIECES ? this.count++ * FLOATS : null
  }

  /** Sorts for a camera. Returns the crystals in order and how many of them lie behind `middle` metres. */
  sort(c: Camera, middle: number): { data: Float32Array; far: number; all: number } {
    this.order.length = 0
    for (let i = 0; i < this.count; i++) {
      const o = i * FLOATS
      if (this.raw[o + 8]! < 0.001) continue
      const d = sees(c, [this.raw[o]!, this.raw[o + 1]!, this.raw[o + 2]!])[2]
      if (d < -this.raw[o + 8]!) continue
      this.depth[i] = d
      this.order.push(i)
    }
    this.order.sort((a, b) => this.depth[b]! - this.depth[a]!)
    let far = 0
    this.order.forEach((i, n) => {
      this.sorted.set(this.raw.subarray(i * FLOATS, (i + 1) * FLOATS), n * FLOATS)
      if (this.depth[i]! > middle) far = n + 1
    })
    return { data: this.sorted, far, all: this.order.length }
  }
}

export interface Word {
  tex: WebGLTexture
  /** pixels across the picture of the word */
  px: number
  /** middle of its foot, and the way it faces */
  at: Place
  /** half its width and its height, in metres */
  half: number
  high: number
  on: number
}

export interface Sweep {
  at: Vec3
  normal: Vec3
  from: Vec3
  span: number
  head: number
  fade: number
  thick: number
  radius: number
}

export interface Air {
  ground: Vec3
  key: Vec3
  glow: number
  shafts: number
  invert: number
  water: number
  ink: Vec3
  deep: Vec3
  floor: number
}

/** The programs and tables of the room. It owns no time and no state of the page. */
export class Room {
  readonly world: Program
  readonly rain: Program
  readonly crystal: Program
  readonly sweep: Program
  readonly card: Program
  readonly insert: Program
  private shapes: WebGLTexture
  private pieces: WebGLVertexArrayObject
  private buffer: WebGLBuffer
  private vertices: number

  constructor(private gl: GL, private empty: WebGLVertexArrayObject) {
    this.world = program(gl, FULL_VS, WORLD_FS)
    this.rain = program(gl, RAIN_VS, RAIN_FS)
    this.crystal = program(gl, CRYSTAL_VS, GLASS_FS)
    this.sweep = program(gl, FULL_VS, SWEEP_FS)
    this.card = program(gl, CARD_VS, FIGURE_FS)
    this.insert = program(gl, FULL_VS, INSERT_FS)

    const made = Array.from({ length: SHAPES }, (_, i) => shardMesh(11 + i * 17))
    this.vertices = made[0]!.length / VERTEX_FLOATS
    const wide = this.vertices * 3
    const table = new Float32Array(wide * SHAPES * 4)
    made.forEach((m, row) => {
      for (let v = 0; v < this.vertices; v++) {
        const f = m.subarray(v * VERTEX_FLOATS, (v + 1) * VERTEX_FLOATS)
        const o = (row * wide + v * 3) * 4
        table.set([f[0]!, f[1]!, f[2]!, f[9]!, f[3]!, f[4]!, f[5]!, f[10]!, f[6]!, f[7]!, f[8]!, 0], o)
      }
    })
    this.shapes = texture(gl)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, wide, SHAPES, 0, gl.RGBA, gl.FLOAT, table)

    this.pieces = gl.createVertexArray()!
    this.buffer = gl.createBuffer()!
    gl.bindVertexArray(this.pieces)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, MAX_PIECES * FLOATS * 4, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
  }

  eye(p: Program, c: Camera, aspect: number): void {
    p.f('uAspect', aspect)
    p.fv('uEye', 3, c.p)
    p.fv('uTurn', 4, c.q)
    p.f('uLens', c.s, c.x, c.y)
  }

  /** Air, letters and water. */
  paint(c: Camera, aspect: number, px: number, time: number, air: Air, body: Vec3, words: readonly Word[], rings: readonly (readonly number[])[], her: { card: Card; tex: WebGLTexture; split: number; matte: readonly [number, number] } | null): void {
    const p = this.world
    p.use()
    this.eye(p, c, aspect)
    p.f('uTime', time)
    p.f('uPx', px)
    p.f('uGlow', air.glow)
    p.f('uShafts', air.shafts)
    p.f('uInvert', air.invert)
    p.f('uWater', air.water)
    p.fv('uGround', 3, air.ground)
    p.fv('uKey', 3, air.key)
    p.fv('uBody', 3, body)
    p.fv('uWordInk', 3, air.ink)
    p.fv('uWordDeep', 3, air.deep)
    p.f('uWordFloor', air.floor)
    const at = new Float32Array(8)
    const size = new Float32Array(8)
    for (let i = 0; i < 2; i++) {
      const w = words[i]
      p.tex(i ? 'uWordB' : 'uWordA', i, w?.tex ?? null)
      if (!w) continue
      at.set(w.at, i * 4)
      // the third number turns metres into pixels of the word's own picture
      size.set([w.half, w.high, w.px / (2 * w.half), w.on], i * 4)
    }
    p.fv('uWordAt', 4, at)
    p.fv('uWordSize', 4, size)
    const r = new Float32Array(12)
    rings.slice(0, 3).forEach((x, i) => r.set(x, i * 4))
    p.fv('uRings', 4, r)
    p.f('uCardOn', her ? 1 : 0)
    p.tex('uCard', 2, her?.tex ?? null)
    if (her) {
      this.stand(p, her.card)
      p.f('uCardSplit', her.split)
      p.f('uCardMatte', her.matte[0], her.matte[1])
    }
    this.full()
  }

  stand(p: Program, c: Card): void {
    p.fv('uCardAt', 3, c.at)
    p.fv('uCardU', 3, c.u)
    p.fv('uCardV', 3, c.v)
  }

  /** Streaks of light in the air, added. `was` is where the camera stood when the shutter opened. */
  streaks(c: Camera, was: { p: Vec3; q: Quat }, aspect: number, px: number, fall: number, rise: number, amount: number, key: Vec3, n: number): void {
    const p = this.rain
    p.use()
    this.eye(p, c, aspect)
    p.fv('uEyeWas', 3, was.p)
    p.fv('uTurnWas', 4, was.q)
    p.f('uFall', fall)
    p.f('uRise', rise)
    p.f('uPx', px)
    p.f('uAmount', amount)
    p.fv('uKey', 3, key)
    this.gl.bindVertexArray(this.empty)
    this.gl.drawArraysInstanced(this.gl.TRIANGLE_STRIP, 0, 4, n)
  }

  /** Hands a sorted pile over once; `draw` then takes runs of it. */
  hand(data: Float32Array, n: number): void {
    const { gl } = this
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * FLOATS)
  }

  /** Draws crystals `from` to `to` of the pile handed over last. The program is already set up. */
  draw(from: number, to: number): void {
    if (to <= from) return
    const { gl } = this
    gl.bindVertexArray(this.pieces)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, from * FLOATS * 4 + i * 16)
    this.crystal.tex('uShapes', 3, this.shapes)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vertices, to - from)
    gl.bindVertexArray(null)
  }

  full(): void {
    this.gl.bindVertexArray(this.empty)
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
  }
}

/** Where a word of the page stands in the room, so that at the end of a shot it lies exactly under the word of the rest. */
export function wordPlace(c: Camera, box: readonly [number, number, number, number], behind: number, yaw: number): { at: Place; half: number; high: number } {
  const [bx, by, bw, bh] = box
  const d = behind
  const k = d / c.s
  // the camera of a rest is level, so its own axes are the room's, turned by `yaw`
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const ahead: Vec3 = [-Math.sin(yaw), 0, -Math.cos(yaw)]
  const x = (bx - c.x) * k
  const y = c.p[1] + (by - bh - c.y) * k
  return { at: [c.p[0] + ahead[0] * d + right[0] * x, y, c.p[2] + ahead[2] * d + right[2] * x, yaw], half: bw * k, high: 2 * bh * k }
}

export { project }
