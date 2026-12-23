import type { RungId, SurfaceId } from '../../product'
import { BLUR_FS, BRIGHT_FS, FIGURE_FS, FIGURE_VS, FINAL_FS, FULL_VS, GLASS_FS, GLASS_VS, GROUND_FS, RIFT_FS, SLASH_FS } from './glsl'
import { copy, drop, program, target, texture, upload, type GL, type Program, type Target } from './gl'
import { Glass, INSTANCE_FLOATS, MAX_SHARDS, VERTEX_FLOATS, shardMesh } from './glass'
import { approach, clamp, lerp, outQuart, smooth, springStep } from './math'
import { Reel, type ReelData } from './reel'
import type { Move, StageEvents, Still, Tier, View } from './types'
import { paintWord } from './word'
import { WORLDS } from './worlds'

/** Seconds. The house impact frame is 46 ms and is a cut, never a fade. */
export const CUT = {
  /** the breath before the blow */
  wind: 0.12,
  impact: 0.046,
  /** the slit holds this long before it gives */
  hold: 0.075,
  /** the world opening or closing along the cut */
  open: 0.72,
  /** she settles into the pose */
  settle: 0.9,
  /** no two impact frames closer than this, however fast the input */
  calm: 1,
  /** filmed moves, when a visitor asks for a state: seconds to the blow and after it */
  filmWind: 0.44,
  filmTail: 1,
  /** the blow is held for this long before the follow-through */
  filmHold: 0.05,
  /** two pictures of her never swap in one frame */
  swap: 0.09,
  /** leaving for another page of the site, and coming back from it */
  leave: 0.36,
  arrive: 0.7,
} as const

/** Pixels painted per frame, at most. */
const PIXELS: Record<Tier, number> = { high: 2.3e6, mid: 1.25e6, low: 0.7e6 }
/** A machine that holds full speed at `high` gets sharper edges, until it does not. */
const SHARP = 4.6e6

interface Turn {
  to: SurfaceId
  rung: RungId
  at: number
  wind: number
  struck: number
  mode: 0 | 1 | 2 | 3
  /** point and angle of the cut, picture space */
  cut: [number, number, number]
  /** which way the blow travels */
  way: [number, number]
  soft: boolean
  /** seconds from the blow to the rest */
  tail: number
  film: Film | null
}

interface Film {
  key: string
  reel: Reel
  contact: number
  dir: 1 | -1
  /** times real speed, for the opening; 0 = fitted to a visitor's patience */
  rate: number
  /** first and last frame used, in the direction it was shot */
  span: readonly [number, number]
  cut?: readonly [number, number, number]
}

interface Source {
  key: string
  tex: WebGLTexture
  reel: Reel | null
}

interface Loaded {
  still: Still
  image: TexImageSource
  tex: WebGLTexture
}

interface Relief {
  image: TexImageSource
  tex: WebGLTexture
}

interface Kit {
  ground: Program
  glass: Program
  rift: Program
  figure: Program
  slash: Program
  bright: Program
  blur: Program
  final: Program
  empty: WebGLVertexArrayObject
  shards: { vao: WebGLVertexArrayObject; count: number; vertices: number; offset: number }[]
  instances: WebGLBuffer
  words: Map<string, { tex: WebGLTexture; ratio: number }>
}

interface Targets { base: Target; world: Target; old: Target; scene: Target; front: Target; near: [Target, Target]; far: [Target, Target] }

const SHAPES = 3
const PER_SHAPE = Math.ceil(MAX_SHARDS / SHAPES)

/** How each world arrives. Hell opens outward, Heaven and Zero close in, Ultra crosses two blades. */
const ARRIVAL: Record<SurfaceId, { mode: 1 | 2 | 3; angle: number; way: [number, number] }> = {
  zero: { mode: 2, angle: 0, way: [0, -1] },
  heaven: { mode: 2, angle: 0.5, way: [-0.86, 0.5] },
  hell: { mode: 1, angle: -0.62, way: [0.8, -0.58] },
  ultra: { mode: 3, angle: 0.72, way: [0, 1] },
}

export class Stage {
  /** seconds of picture time; it only runs while the stage runs */
  time = 0
  surface: SurfaceId = 'zero'
  /** the world the last cut left behind */
  private before: SurfaceId = 'zero'
  rung: RungId = 'zero'
  tier: Tier
  private gl: GL
  private kit!: Kit
  private to: Targets | null = null
  private w = 1
  private h = 1
  private cssW = 1
  private cssH = 1
  private dpr = 1
  private glass = new Glass()
  private loaded = new Map<SurfaceId, Loaded>()
  private reliefs = new Map<SurfaceId, Relief>()
  private moves = new Map<string, { reel: Reel; move: Move }>()
  private loops = new Map<SurfaceId, Reel>()
  private loopFrom = 0
  private seen: Source | null = null
  private swap: { from: Source; at: number } | null = null
  private held: Source | null = null
  private turn: Turn | null = null
  private queued: { surface: SurfaceId; rung: RungId } | null = null
  private view: Required<View>
  private want: Required<View>
  private cam = { zoom: 1, x: 0.5, y: 0.5 }
  private pace = 4.2
  private word = { text: '', shown: 0 }
  private fall = 0
  private rush = 0
  private aim = { x: 0, y: 0, tx: 0, ty: 0 }
  private lastImpact = -10
  private ringAt = -10
  private raf = 0
  private last = 0
  private slow = { n: 0, sum: 0 }
  private sharp: 'no' | 'yes' | 'never' = 'no'
  private tideAt = 0
  private lost = 0
  private alone = false
  private cues: { at: number; run: () => void }[] = []
  private trace: { from: [number, number]; to: [number, number]; at: number; let: number } | null = null
  private hand: { cut: [number, number, number]; at: number } | null = null
  private way: { out: boolean; at: number; cut: [number, number, number]; ink: readonly number[]; held: boolean; done(): void } | null = null

  constructor(
    readonly canvas: HTMLCanvasElement,
    private events: StageEvents = {},
    tier: Tier = 'high',
  ) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('no webgl2')
    this.gl = gl
    this.tier = tier
    this.view = this.want = full({ x: 0.5, y: 0.5, h: 1.2 })
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
    this.build()
  }

  /* ---------------------------------------------------------- resources */

  private build(): void {
    const { gl } = this
    const full = (fs: string) => program(gl, FULL_VS, fs)
    const empty = gl.createVertexArray()!
    const mesh = gl.createBuffer()!
    const instances = gl.createBuffer()!
    const shapes = Array.from({ length: SHAPES }, (_, i) => shardMesh(11 + i * 17))
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.bufferData(gl.ARRAY_BUFFER, shapes.reduce((n, s) => n + s.byteLength, 0), gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, instances)
    gl.bufferData(gl.ARRAY_BUFFER, MAX_SHARDS * INSTANCE_FLOATS * 4, gl.DYNAMIC_DRAW)
    let at = 0
    const shards = shapes.map((shape, i) => {
      const vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
      gl.bufferSubData(gl.ARRAY_BUFFER, at, shape)
      const step = VERTEX_FLOATS * 4
      ;[[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]].forEach(([l, n, o]) => {
        gl.enableVertexAttribArray(l!)
        gl.vertexAttribPointer(l!, n!, gl.FLOAT, false, step, at + o!)
      })
      gl.bindBuffer(gl.ARRAY_BUFFER, instances)
      const offset = i * PER_SHAPE * INSTANCE_FLOATS * 4
      ;[[4, 3, 0], [5, 4, 12], [6, 3, 28]].forEach(([l, n, o]) => {
        gl.enableVertexAttribArray(l!)
        gl.vertexAttribPointer(l!, n!, gl.FLOAT, false, INSTANCE_FLOATS * 4, offset + o!)
        gl.vertexAttribDivisor(l!, 1)
      })
      at += shape.byteLength
      return { vao, count: Math.min(PER_SHAPE, MAX_SHARDS - i * PER_SHAPE), vertices: shape.length / VERTEX_FLOATS, offset: i * PER_SHAPE }
    })
    gl.bindVertexArray(null)
    this.kit = {
      ground: full(GROUND_FS),
      glass: program(gl, GLASS_VS, GLASS_FS),
      rift: full(RIFT_FS),
      figure: program(gl, FIGURE_VS, FIGURE_FS),
      slash: full(SLASH_FS),
      bright: full(BRIGHT_FS),
      blur: full(BLUR_FS),
      final: full(FINAL_FS),
      empty,
      shards,
      instances,
      words: new Map(),
    }
    for (const l of this.loaded.values()) {
      l.tex = texture(gl, true)
      upload(gl, l.tex, l.image, true)
    }
    for (const r of this.reliefs.values()) {
      r.tex = texture(gl)
      upload(gl, r.tex, r.image)
    }
    for (const m of this.moves.values()) m.reel.forget(gl)
    for (const r of this.loops.values()) r.forget(gl)
    this.fresh()
    this.held = null
    this.used.clear()
  }

  private onLost = (e: Event): void => {
    e.preventDefault()
    this.lost += 1
    this.stop()
    this.to = null
    // one recovery is normal after a phone wakes up; losing it again means it cannot be kept
    if (this.lost > 2) this.events.onLost?.()
  }

  private onRestored = (): void => {
    this.build()
    this.resize(this.cssW, this.cssH, this.dpr)
    this.start()
  }

  dispose(): void {
    this.stop()
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.free()
    for (const l of [...this.loaded.values(), ...this.reliefs.values()]) this.gl.deleteTexture(l.tex)
    for (const m of this.moves.values()) m.reel.rest()
    for (const r of this.loops.values()) r.rest()
    this.loaded.clear()
    this.reliefs.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  private free(): void {
    if (!this.to) return
    const { base, world, old, scene, front, near, far } = this.to
    for (const t of [base, world, old, scene, front, ...near, ...far]) drop(this.gl, t)
    this.to = null
  }

  /** Takes a decoded picture. The stage keeps it so it can rebuild after a lost context. */
  setStill(surface: SurfaceId, still: Still, image: TexImageSource): void {
    const old = this.loaded.get(surface)
    if (old) this.gl.deleteTexture(old.tex)
    const tex = texture(this.gl, true)
    upload(this.gl, tex, image, true)
    this.loaded.set(surface, { still, image, tex })
    // the first picture may arrive after the state was chosen
    if (surface === this.surface && !this.turn) this.look(1)
  }

  /** The shape under a drawing. Without it she is lit and framed exactly as painted. */
  setRelief(surface: SurfaceId, image: TexImageSource): void {
    const old = this.reliefs.get(surface)
    if (old) this.gl.deleteTexture(old.tex)
    const tex = texture(this.gl)
    upload(this.gl, tex, image)
    this.reliefs.set(surface, { image, tex })
  }

  addMove(move: Move, data: ReelData): void {
    this.moves.set(`${move.from}-${move.to}`, { move, reel: new Reel(this.gl, data) })
  }

  addLoop(surface: SurfaceId, data: ReelData): void {
    this.loops.set(surface, new Reel(this.gl, data))
    this.loopFrom = this.time
  }

  /** The filmed move between two states, in whichever direction it was shot. */
  private film(from: SurfaceId, to: SurfaceId, rate = 0): Film | null {
    const there = this.moves.get(`${from}-${to}`)
    const back = this.moves.get(`${to}-${from}`)
    const m = there ?? back
    if (!m || m.reel.dead) return null
    const span = (rate && m.move.opening) || [0, m.reel.frames - 1]
    return { key: `${m.move.from}-${m.move.to}`, reel: m.reel, contact: m.move.contact, dir: there ? 1 : -1, rate, span, cut: m.move.cut }
  }

  /** Seconds to the blow and after it when a filmed move is played at real speed; null when it was not filmed. */
  filmed(from: SurfaceId, to: SurfaceId): { wind: number; tail: number } | null {
    const film = this.film(from, to, 1)
    if (!film) return null
    const { fps } = film.reel.data
    const [lead, rest] = reaches(film)
    return { wind: lead / fps, tail: rest / fps }
  }

  /** true while the ground of another page is held in front of the picture */
  get waiting(): boolean {
    return !!this.way?.held
  }

  has(surface: SurfaceId): boolean {
    return this.loaded.has(surface)
  }

  private wordArt(text: string): { tex: WebGLTexture; ratio: number } {
    const known = this.kit.words.get(text)
    if (known) return known
    // "Skill Heaven" is one mark: the script joins the word on the cover only
    const mark = text.startsWith('Skill ')
    const art = paintWord(mark ? text.slice(6) : text, mark, this.tier === 'low' ? 1024 : 2048)
    const tex = texture(this.gl, true)
    upload(this.gl, tex, art.canvas, true, true)
    const made = { tex, ratio: art.ratio }
    this.kit.words.set(text, made)
    return made
  }

  /* ------------------------------------------------------------ controls */

  resize(cssW: number, cssH: number, dpr = Math.min(2, window.devicePixelRatio || 1)): void {
    this.cssW = Math.max(1, cssW)
    this.cssH = Math.max(1, cssH)
    this.dpr = dpr
    const budget = this.sharp === 'yes' && this.tier === 'high' ? SHARP : PIXELS[this.tier]
    const scale = Math.min(dpr, Math.sqrt(budget / (this.cssW * this.cssH)))
    const w = Math.max(2, Math.round(this.cssW * scale))
    const h = Math.max(2, Math.round(this.cssH * scale))
    if (this.to && w === this.w && h === this.h) return
    this.w = this.canvas.width = w
    this.h = this.canvas.height = h
    this.free()
    const { gl } = this
    const t = (k = 1) => target(gl, Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)))
    this.to = { base: t(), world: t(), old: t(), scene: t(), front: t(), near: [t(4), t(4)], far: [t(10), t(10)] }
    if (this.turn) this.turn.mode = 0
  }

  /**
   * Take her to a state. A request always wins over the one before it: before
   * the blow lands it only changes where the blow goes; after it, the next
   * blow follows as soon as this one has been read. `rate` plays a filmed move
   * at that multiple of real speed.
   */
  go(surface: SurfaceId, rung: RungId, how: 'cut' | 'instant' = 'cut', rate = 0): void {
    if (how === 'instant' || this.alone) {
      this.turn = null
      this.queued = null
      if (surface !== this.surface) this.fresh()
      this.surface = surface
      this.rung = rung
      this.look(1)
      this.glass.go(surface, rung)
      this.glass.settle(this.glassScene())
      this.events.onStrike?.(surface)
      this.events.onRest?.(surface)
      return
    }
    const t = this.turn
    if (t && t.struck < 0) {
      // still winding up: turn the same blow towards the new target
      if (surface === this.surface) {
        this.turn = null
        this.glass.go(surface, rung)
        this.rung = rung
        return
      }
      const film = this.film(this.surface, surface)
      const wind = film ? CUT.filmWind : CUT.wind
      // keep the time already spent winding up, as a share of the new wind-up
      const spent = ((this.time - t.at) / t.wind) * wind
      Object.assign(t, this.aimed(surface, film), { to: surface, rung, film, wind, at: this.time - spent, tail: film ? CUT.filmTail : CUT.settle + 0.3 })
      return
    }
    if (surface === this.surface) {
      this.queued = null
      this.rung = rung
      this.glass.go(surface, rung)
      return
    }
    if (t && this.time - t.struck < 0.2) {
      this.queued = { surface, rung }
      return
    }
    const film = this.film(this.surface, surface, rate)
    const { fps } = film?.reel.data ?? { fps: 24 }
    const [lead, rest] = film ? reaches(film) : [0, 0]
    this.turn = {
      to: surface,
      rung,
      at: this.time,
      struck: -1,
      soft: false,
      film,
      wind: !film ? CUT.wind : film.rate ? lead / fps / film.rate : CUT.filmWind,
      tail: !film ? CUT.settle + 0.3 : film.rate ? rest / fps / film.rate + CUT.filmHold : CUT.filmTail,
      ...this.aimed(surface, film),
    }
  }

  private aimed(to: SurfaceId, film: Film | null): Pick<Turn, 'mode' | 'cut' | 'way'> {
    const a = ARRIVAL[to]
    const box = this.box(this.view)
    if (this.hand && this.time - this.hand.at < 0.5) return { mode: a.mode, cut: this.hand.cut, way: a.way }
    if (film?.cut) {
      const [x, y] = this.point([film.cut[0], film.cut[1]], box)
      return { mode: a.mode, cut: [x, y, film.cut[2]], way: a.way }
    }
    const still = this.loaded.get(to)?.still ?? this.loaded.get(this.surface)?.still
    const f = still ? this.point(still.focus, box) : [0, 0]
    // leaving Hell for the still water closes on the horizon itself
    const y = to === 'zero' && still ? this.point([0.5, still.ground ?? 0.75], box)[1]! : f[1]! * 0.55
    return { mode: a.mode, cut: [f[0]! * 0.55, y, a.angle], way: a.way }
  }

  /** Frames her. `now` skips the travel; `pace` is how fast the camera closes in (4.2 settles in about a second, below 1 is a slow push). */
  frame(view: View, now = false, pace = 4.2): void {
    this.want = full(view)
    this.pace = pace
    if (now) {
      this.view = { ...this.want }
      this.word = { text: this.want.word, shown: this.want.word ? 1 : 0 }
    }
  }

  /** Seconds after the blow at which a point of the viewport (0..1) belongs to the new world. */
  crossing(fx: number, fy: number): number {
    const t = this.turn
    if (!t || t.mode === 0) return 0
    const [x, y, a] = t.cut
    const px = (fx * 2 - 1) * this.aspect - x
    const py = 1 - fy * 2 - y
    const d1 = Math.abs(-px * Math.sin(a) + py * Math.cos(a))
    const d2 = Math.abs(px * Math.sin(a) + py * Math.cos(a))
    const far = reach(t.cut, t.mode, this.aspect)
    const at = (t.mode === 3 ? Math.min(d1, d2) : d1) / far
    const lead = t.soft ? 0 : CUT.impact
    for (let s = 0; s < CUT.hold + CUT.open; s += 0.02) {
      const open = parted(s, t.mode)
      if (t.mode === 2 ? 1 - open <= at : open >= at) return lead + s
    }
    return lead + CUT.hold + CUT.open
  }

  /** A line drawn by the visitor's hand, in fractions of the viewport. It glows until it is let go. */
  draws(x0: number, y0: number, x1: number, y1: number): void {
    const p = (x: number, y: number): [number, number] => [(x * 2 - 1) * this.aspect, 1 - y * 2]
    this.trace = { from: p(x0, y0), to: p(x1, y1), at: this.trace?.at ?? this.time, let: -1 }
  }

  /** The hand lets go. With `strike`, the next change of world opens along this very line. */
  release(strike: boolean): void {
    const t = this.trace
    if (!t) return
    t.let = this.time
    if (!strike) return
    const [x0, y0] = t.from
    const [x1, y1] = t.to
    let a = Math.atan2(y1 - y0, x1 - x0)
    // a cut has no direction: keep it between -90 and 90 degrees
    if (a > Math.PI / 2) a -= Math.PI
    if (a < -Math.PI / 2) a += Math.PI
    this.hand = { cut: [(x0 + x1) / 2, (y0 + y1) / 2, a], at: this.time }
  }

  /** Distance scrolled since the last call, in viewport heights. Scrolling is falling. */
  scroll(by: number): void {
    this.rush = clamp(this.rush + by * 6, -9, 9)
  }

  /** The dark rises with the type: the share of the picture, from the bottom, that text now covers. Not eased, so it stays locked to the scroll. */
  tide(share: number): void {
    this.tideAt = clamp(share)
  }

  pointer(x: number, y: number): void {
    this.aim.tx = clamp(x, -1, 1)
    this.aim.ty = clamp(y, -1, 1)
  }

  /** Runs `run` when the picture reaches `inSeconds` from now. Cues follow picture time, so a hidden tab pauses them too. */
  cue(inSeconds: number, run: () => void): void {
    this.cues.push({ at: this.time + inSeconds, run })
  }

  clearCues(): void {
    this.cues = []
  }

  /**
   * The door between this picture and the plain ground of another page. `leave`
   * parts the picture onto `ink` along a cut through the point that was
   * pressed; `wait` holds that ground until there is something to show; `enter`
   * closes it again. Resolves when the movement is over.
   */
  door(how: 'leave' | 'wait' | 'enter', ink: readonly number[] = this.way?.ink ?? [0, 0, 0], fx = 0.5, fy = 0.5): Promise<void> {
    const cut: [number, number, number] = how === 'enter' && this.way ? this.way.cut : [(fx * 2 - 1) * this.aspect, 1 - fy * 2, -0.14]
    this.way?.done()
    return new Promise((done) => {
      this.way = { out: how !== 'enter', at: how === 'wait' ? this.time - CUT.leave : this.time, cut, ink, held: how === 'wait', done }
      if (how === 'wait') done()
    })
  }

  /** A quiet answer to a small action: one ring on the water, one breath of light. */
  ring(): void {
    this.ringAt = this.time
  }

  /** Reduced motion inside a running stage: change by cut, hold still. */
  hush(on: boolean): void {
    this.alone = on
  }

  start(): void {
    if (this.raf || !this.to) return
    this.last = 0
    const tick = (ms: number) => {
      this.raf = requestAnimationFrame(tick)
      const dt = this.last ? (ms - this.last) / 1000 : 1 / 60
      this.last = ms
      this.advance(Math.min(0.05, dt))
      this.draw()
      this.watch(dt)
    }
    this.raf = requestAnimationFrame(tick)
  }

  stop(): void {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  get running(): boolean {
    return this.raf !== 0
  }

  /** Steps the graphics down when frames keep arriving late. Never tied to the skill line. */
  private watch(dt: number): void {
    if (dt > 0.25 || this.time < 1.2) return
    this.slow.n += 1
    this.slow.sum += dt
    if (this.slow.n < 48) return
    const mean = this.slow.sum / this.slow.n
    this.slow = { n: 0, sum: 0 }
    if (this.sharp === 'yes' && mean > 1 / 52) {
      this.sharp = 'never'
      this.resize(this.cssW, this.cssH, this.dpr)
    } else if (mean > 1 / 38 && this.tier !== 'low') this.setTier(this.tier === 'high' ? 'mid' : 'low')
    else if (this.sharp === 'no' && this.tier === 'high' && mean < 1 / 57 && !this.turn) {
      this.sharp = 'yes'
      this.resize(this.cssW, this.cssH, this.dpr)
    }
  }

  setTier(tier: Tier): void {
    if (tier === this.tier) return
    this.tier = tier
    this.resize(this.cssW, this.cssH, this.dpr)
    this.events.onTier?.(tier)
  }

  /* ------------------------------------------------------------- geometry */

  private get aspect(): number {
    return this.w / this.h
  }

  /** Her stage in picture space: centre and half size, through the camera of the state she is in. */
  private box(v: Required<View>): [number, number, number, number] {
    const { zoom, x, y } = this.cam
    const hh = v.h * zoom
    const hw = hh * 0.75
    return [(v.x * 2 - 1) * this.aspect - (x * 2 - 1) * hw, 1 - v.y * 2 - (1 - y * 2) * hh, hw, hh]
  }

  private lens(surface: SurfaceId): { zoom: number; x: number; y: number } {
    const c = this.loaded.get(surface)?.still.camera
    return c ? { zoom: c.zoom, x: c.at[0], y: c.at[1] } : { zoom: 1, x: 0.5, y: 0.5 }
  }

  /** Moves the camera towards the state's own lens. */
  private look(share: number): void {
    const to = this.lens(this.surface)
    for (const k of ['zoom', 'x', 'y'] as const) this.cam[k] = lerp(this.cam[k], to[k], share)
  }

  /** A point of her stage (0..1, y down) in picture space. */
  private point(p: readonly [number, number], b: readonly [number, number, number, number]): [number, number] {
    return [b[0] + (p[0] * 2 - 1) * b[2], b[1] + (1 - p[1] * 2) * b[3]]
  }

  private glassScene() {
    const l = this.loaded.get(this.surface)
    const f = l ? this.point(l.still.focus, this.box(this.view)) : ([0, 0] as [number, number])
    return { t: this.time, aspect: this.aspect, focus: f }
  }

  /* ---------------------------------------------------------------- time */

  advance(dt: number): void {
    this.time += dt
    const now = this.time
    if (this.cues.length) {
      const due = this.cues.filter((c) => c.at <= now)
      if (due.length) {
        this.cues = this.cues.filter((c) => c.at > now)
        for (const c of due) c.run()
      }
    }
    const e = approach(this.pace, dt)
    const { view: v, want: w } = this
    // the camera holds its breath with her, and moves with the blow
    const held = this.turn && this.turn.struck < 0
    if (!held) for (const k of ['x', 'y', 'h', 'wordX', 'wordBase', 'wordW', 'wordH', 'scrim', 'scrimFade', 'scrimTop', 'shade', 'shadeTo'] as const) v[k] = lerp(v[k], w[k], e)
    if (!held) this.look(e)
    v.word = w.word
    this.aim.x = lerp(this.aim.x, this.aim.tx, approach(3.2, dt))
    this.aim.y = lerp(this.aim.y, this.aim.ty, approach(3.2, dt))
    this.rush *= Math.exp(-3.4 * dt)
    this.fall += (0.11 + this.rush) * dt

    const t = this.turn
    if (t && t.struck < 0 && now - t.at >= t.wind) this.strike(t)
    if (t && t.struck >= 0) {
      if (this.queued && now - t.struck >= 0.2) {
        const q = this.queued
        this.queued = null
        this.turn = null
        this.go(q.surface, q.rung)
      } else if (now - t.struck > t.tail) {
        this.turn = null
        this.loopFrom = now
        this.events.onRest?.(this.surface)
      }
    }

    if (this.way && !this.way.held && now - this.way.at >= (this.way.out ? CUT.leave : CUT.arrive)) {
      this.way.done()
      if (this.way.out) this.way.held = true
      else this.way = null
    }

    // the word changes with the cut, or fades when a scene has none
    const text = v.word
    if (text && text !== this.word.text && !held) {
      this.word = { text, shown: this.word.text ? 0 : this.word.shown }
    }
    this.word.shown = lerp(this.word.shown, text ? 1 : 0, approach(text ? 7 : 5, dt))
    this.glass.step(dt, this.glassScene())
  }

  /** The next picture replaces the last one outright: they belong to different worlds. */
  private fresh(): void {
    this.seen = null
    this.swap = null
  }

  private strike(t: Turn): void {
    const to = this.to
    if (to) copy(this.gl, to.world, to.old)
    t.struck = this.time
    this.before = this.surface
    this.surface = t.to
    this.fresh()
    // a cut lands on its framing; footage is one unbroken take, so there the camera travels
    if (!t.film) {
      for (const k of ['x', 'y', 'h'] as const) this.view[k] = lerp(this.view[k], this.want[k], 0.86)
      this.look(0.94)
    }
    this.rung = t.rung
    this.glass.go(t.to, t.rung)
    if (this.time - this.lastImpact > CUT.calm) this.lastImpact = this.time
    else t.soft = true
    this.ringAt = this.time
    if (this.want.word) this.word = { text: this.want.word, shown: 1 }
    this.events.onStrike?.(t.to)
  }

  /* ------------------------------------------------------------- picture */

  draw(): void {
    const { gl, kit, to } = this
    if (!to || gl.isContextLost()) return
    const W = WORLDS[this.surface]
    const now = this.time
    const A = this.aspect
    const t = this.turn
    const struck = t && t.struck >= 0 ? now - t.struck : -1
    const since = struck - (t?.soft ? 0 : CUT.impact)
    const opening = t && struck >= 0 ? clamp(since / (CUT.hold + CUT.open)) : 1
    const open = t && struck >= 0 ? parted(since, t.mode) : 1
    const v = this.view
    const box = this.box(v)
    const l = this.loaded.get(this.surface)
    const light = l ? this.point(l.still.face, box) : ([box[0], box[1] + 0.3] as [number, number])
    const base = l?.still.ground ? this.point([0.5, l.still.ground], box)[1]! : -2

    /* ground, word, far glass */
    gl.disable(gl.BLEND)
    this.into(to.base)
    const g = kit.ground
    g.use()
    g.f('uAspect', A)
    g.f('uTime', now)
    g.f('uFall', this.fall)
    g.f('uPx', 2 / this.h)
    g.f('uGlow', W.glow)
    g.f('uStreaks', W.streaks * (1 + Math.min(1.4, Math.abs(this.rush) * 0.35)))
    g.f('uShafts', W.shafts)
    g.f('uInvert', W.invert)
    g.f('uWater', W.water)
    g.f('uBase', base)
    g.fv('uGround', 3, W.ground)
    g.fv('uKey', 3, W.key)
    g.fv('uWordInk', 3, W.word)
    g.fv('uWordDeep', 3, W.wordDeep)
    g.f('uWordFloor', W.wordFloor)
    g.f('uLight', light[0], light[1] * 0.75)
    // her hair streams up and away from her face; the dark patch behind it follows, smaller on a narrow screen
    const near = clamp(A * 0.62, 0.2, 0.46)
    g.f('uFace', light[0] + near * 0.22, light[1] + near * 0.13)
    g.f('uHush', near, A > 1 ? 0.86 : 0.7)
    if (this.word.text && this.word.shown > 0.002) {
      const art = this.wordArt(this.word.text)
      const hh = Math.min((v.wordW * A) / art.ratio, v.wordH)
      g.f('uWordOn', this.word.shown)
      g.f('uWordBox', (v.wordX * 2 - 1) * A - this.aim.x * 0.03, 1 - v.wordBase * 2 + hh + this.aim.y * 0.015, hh * art.ratio, hh)
      g.tex('uWord', 0, art.tex)
    } else {
      g.f('uWordOn', 0)
      g.tex('uWord', 0, null)
    }
    this.full()

    copy(gl, to.base, to.world)
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.instances)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.glass.data)
    this.shards(to.world, to.base, light, false)

    /* the cut opens one world through the other */
    gl.disable(gl.BLEND)
    this.into(to.scene)
    const r = kit.rift
    r.use()
    r.i('uMode', t && struck >= 0 && opening < 1 ? t.mode : 0)
    r.f('uAspect', A)
    r.f('uOpen', open)
    r.f('uLit', t?.mode === 2 ? 1 : 1 - smooth(0.35, 1, opening))
    r.f('uReach', t ? reach(t.cut, t.mode, A) : 1)
    r.fv('uCut', 3, t ? t.cut : [0, 0, 0])
    r.fv('uEdge', 3, W.glass[2])
    r.fv('uEdgeOld', 3, WORLDS[this.before].invert === W.invert ? W.glass[2] : W.glass[2].map((c) => 1 - c))
    r.tex('uNew', 0, to.world.tex)
    r.tex('uOld', 1, to.old.tex)
    this.full()

    this.figure(to.scene, struck, box, W.invert)
    if (t && struck >= 0 && struck < 0.5 && !t.film) this.slash(t, struck, W.glass[2])

    /* near glass */
    copy(gl, to.scene, to.front)
    this.shards(to.front, to.scene, light, true)

    /* bloom */
    gl.disable(gl.BLEND)
    this.filter(kit.bright, to.front, to.near[0], 1.2, 1.2)
    this.filter(kit.blur, to.near[0], to.near[1], 1, 0)
    this.filter(kit.blur, to.near[1], to.near[0], 0, 1)
    this.filter(kit.blur, to.near[0], to.far[0], 1.6, 0)
    this.filter(kit.blur, to.far[0], to.far[1], 0, 1.6)
    this.filter(kit.blur, to.far[1], to.far[0], 1.6, 0)

    /* the last pass */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.w, this.h)
    const f = kit.final
    f.use()
    const hit = t && struck >= 0 && !t.soft ? Math.exp(-struck * 9) : 0
    const shake = Math.min(0.0085, 0.0085 * hit)
    f.f('uAspect', A)
    f.f('uTime', now)
    f.f('uRes', this.w, this.h)
    f.f('uBloom', W.bloom)
    f.f('uWater', W.water * (t && struck >= 0 && opening < 1 ? smooth(0.75, 1, opening) : 1))
    f.f('uBase', base)
    f.f('uRing', Math.min(9, now - this.ringAt))
    f.f('uImpact', t && struck >= 0 && !t.soft && struck < CUT.impact ? 1 : 0)
    f.f('uShake', Math.sin(struck * 97) * shake, Math.cos(struck * 83) * shake)
    f.f('uGrain', this.tier === 'low' ? 0 : 0.022)
    f.f('uScrim', Math.max(v.scrim, this.tideAt))
    f.f('uScrimFade', v.scrimFade)
    f.f('uScrimTop', v.scrimTop)
    f.f('uShade', v.shade)
    f.f('uShadeTo', v.shadeTo)
    f.fv('uGround', 3, W.ground)
    f.fv('uPaper', 3, paper(this.surface))
    f.fv('uPaperOld', 3, paper(this.before))
    f.i('uMode', t && struck >= 0 && opening < 1 ? t.mode : 0)
    f.f('uOpen', open)
    f.f('uReach', t ? reach(t.cut, t.mode, A) : 1)
    f.fv('uCut', 3, t ? t.cut : [box[0], base, 0])
    const way = this.way
    if (way) {
      const k = clamp((now - way.at) / (way.out ? CUT.leave : CUT.arrive))
      f.f('uDoor', way.out ? Math.max(0.0001, k * k * (3 - 2 * k)) : Math.max(0.0001, 1 - outQuart(k)))
      f.f('uDoorReach', reach(way.cut, 1, A))
      f.fv('uDoorCut', 3, way.cut)
      f.fv('uDoorInk', 3, way.ink)
    } else f.f('uDoor', 0)
    const line = this.trace
    const drawn = !line ? 0 : line.let < 0 ? 1 : 1 - smooth(0, 0.34, now - line.let)
    if (line && drawn <= 0) this.trace = null
    f.f('uTrace', drawn)
    if (line) f.f('uTraceAt', ...line.from, ...line.to)
    f.f('uTraceDark', W.invert)
    f.f('uSide', W.invert)
    f.fv('uDoorLight', 3, W.invert ? W.glass[2].map((c) => 1 - c) : W.glass[2])
    f.tex('uPic', 0, to.front.tex)
    f.tex('uNear', 1, to.near[0].tex)
    f.tex('uFar', 2, to.far[0].tex)
    this.full()
  }

  /** What she looks like right now: the move, the living rest, or the still. */
  private source(): Source | null {
    const t = this.turn
    const now = this.time
    if (t?.film) {
      const { film } = t
      const tex = film.reel.seek(filmFrame(now - t.at, t, film), film.dir)
      if (tex) return (this.held = { key: film.key, tex, reel: film.reel })
      // a late frame holds the one before it; it never falls back to another pose
      if (this.held?.key === film.key && this.used.has(film.reel)) return this.held
    } else {
      const loop = this.loops.get(this.surface)
      if (loop && !loop.dead) {
        const f = Math.floor((now - this.loopFrom) * loop.data.fps) % loop.frames
        const tex = loop.seek(f, 1, true)
        if (tex) return { key: `rest-${this.surface}`, tex, reel: loop }
      }
    }
    const l = this.loaded.get(this.surface)
    return l ? { key: `still-${this.surface}`, tex: l.tex, reel: null } : null
  }

  /** For whatever is drawn over two worlds at once: the cut, and which side of the inversion lies on each side of it. */
  private between(p: Program, over: boolean): void {
    const t = this.turn
    const now = WORLDS[this.surface].invert
    const since = t && t.struck >= 0 ? this.time - t.struck - (t.soft ? 0 : CUT.impact) : -1
    const both = over && t && t.struck >= 0 && since < CUT.hold + CUT.open ? t.mode : 0
    p.i('uMode', both)
    p.f('uWorlds', now, both ? WORLDS[this.before].invert : now)
    if (!t) return
    p.f('uOpen', parted(since, t.mode))
    p.f('uReach', reach(t.cut, t.mode, this.aspect))
    p.fv('uCut', 3, t.cut)
  }

  /**
   * Asks for the footage of this very moment without painting, and says whether it has arrived. Recorders wait for
   * it, so that no frame of a film is ever a held one; the page itself never waits.
   */
  prepared(): boolean {
    const src = this.source()
    return !src?.reel || src.reel.exact
  }

  private figure(into: Target, struck: number, box: [number, number, number, number], invert: number): void {
    const now = this.time
    const src = this.source()
    if (!src) return
    // two pictures of one pose overlap for a moment; a change of world needs no overlap (see `fresh`)
    if (this.seen && this.seen.key !== src.key) this.swap = { from: this.seen, at: now }
    this.seen = src
    // a reel nobody has looked at for a while gives its decoder and pictures back
    if (src.reel) this.used.set(src.reel, now)
    if (this.swap?.from.reel) this.used.set(this.swap.from.reel, now)
    for (const [reel, at] of this.used) {
      if (now - at < 0.6) continue
      reel.rest()
      this.used.delete(reel)
    }
    const k = this.swap ? clamp((now - this.swap.at) / CUT.swap) : 1
    if (k >= 1) this.swap = null
    if (this.swap) this.paint(into, this.swap.from, 1, struck, box, invert)
    this.paint(into, src, k, struck, box, invert)
  }

  private used = new Map<Reel, number>()

  private paint(into: Target, src: Source, share: number, struck: number, box: [number, number, number, number], invert: number): void {
    const l = this.loaded.get(this.surface)
    if (!l) return
    const { gl, kit, turn: t, time: now } = this
    const A = this.aspect
    let [cx, cy, hw, hh] = box
    let roll = 0
    let size = 1
    let flash = 0
    // footage brings its own weight; a still borrows it from the blow
    const acts = !t?.film
    if (t && struck < 0 && acts) {
      const k = smooth(0, 1, (now - t.at) / t.wind)
      cx -= t.way[0] * 0.035 * k
      cy -= t.way[1] * 0.035 * k
      size = 1 - 0.018 * k
    } else if (t && struck >= 0) {
      const left = acts ? 1 - springStep(struck, 11, 0.62) : 0
      cx += t.way[0] * 0.13 * left
      cy += t.way[1] * 0.13 * left
      size = 1 + 0.1 * left
      roll = -t.way[0] * 0.07 * left
      flash = (acts ? 0.4 : 0.2) * Math.exp(-struck * 16)
    }
    const drift = this.surface === 'zero' ? 0.12 : 1
    cy += Math.sin(now * 0.55) * 0.011 * drift
    cx += this.aim.x * 0.016 + Math.sin(now * 0.31) * 0.004 * drift
    cy -= this.aim.y * 0.008
    roll += Math.sin(now * 0.37) * 0.006 * drift
    hw *= size
    hh *= size
    const rect = src.reel ? { x: 0, y: 0, w: 1, h: 1 } : l.still.rect
    const s = Math.sin(roll)
    const c = Math.cos(roll)
    const ox = (rect.x + rect.w / 2) * 2 - 1
    const oy = 1 - (rect.y + rect.h / 2) * 2
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    const p = kit.figure
    p.use()
    p.f('uAspect', A)
    p.f('uBox', cx + ox * hw * c - oy * hh * s, cy + ox * hw * s + oy * hh * c, rect.w * hw, rect.h * hh)
    p.f('uRoll', roll)
    p.f('uTime', now)
    p.f('uShare', share)
    p.i('uAtlas', src.reel ? 1 : 0)
    p.f('uAtlasSplit', src.reel ? src.reel.data.split : 1)
    p.f('uAtlasMatte', src.reel ? src.reel.data.matte[0] : 1, src.reel ? src.reel.data.matte[1] : 1)
    p.f('uPre', !src.reel && l.still.negative ? 1 : 0)
    p.f('uAlive', 1 + 1.6 * (t && struck >= 0 ? Math.exp(-struck * 3) : 0) + Math.min(1.2, Math.abs(this.rush) * 0.3))
    p.f('uPrism', this.surface === 'zero' ? 0.45 : 1)
    p.f('uFlash', flash)
    p.f('uGold', this.surface === 'ultra' ? 1 : 0)
    this.shape(p, src, l.still, struck, invert)
    p.f('uCalm', (l.still.face[0] - rect.x) / rect.w, (l.still.face[1] - rect.y) / rect.h, 0.05 / rect.h)
    const root = new Float32Array(12)
    const flow = new Float32Array(12)
    l.still.sway.slice(0, 3).forEach((z, i) => {
      root.set([z.root[0], z.root[1], z.reach, z.amp], i * 4)
      const n = Math.hypot(z.dir[0], z.dir[1]) || 1
      flow.set([z.dir[0] / n, z.dir[1] / n, z.waves, z.pace], i * 4)
    })
    p.fv('uRoot', 4, root)
    p.fv('uFlow', 4, flow)
    p.tex('uTex', 0, src.tex)
    gl.bindVertexArray(kit.empty)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** What the relief needs: how far she leans, the lamp that follows the pointer, and the light of the parting worlds. */
  private shape(p: Program, src: Source, still: Still, struck: number, invert: number): void {
    const { turn: t, time: now } = this
    const W = WORLDS[this.surface]
    // a move is drawn frame by frame and carries its own light; a rest is close enough to its still
    const relief = t?.film ? undefined : this.reliefs.get(this.surface)
    p.f('uShape', relief ? 1 : 0)
    p.f('uInvert', invert)
    p.tex('uRelief', 1, relief?.tex ?? null)
    const r = src.reel ? still.rect : { x: 0, y: 0, w: 1, h: 1 }
    p.f('uReliefBox', r.x, r.y, r.w, r.h)
    // without a pointer she still turns a little, and falling pushes her weight about
    const calm = this.surface === 'zero' ? 0.4 : 1
    p.f(
      'uLean',
      this.aim.x * 0.013 + Math.sin(now * 0.43) * 0.0045 * calm,
      this.aim.y * 0.009 + Math.cos(now * 0.31) * 0.003 * calm + clamp(this.rush * 0.004, -0.012, 0.012),
    )
    const A = this.aspect
    const idle = Math.abs(this.aim.x) + Math.abs(this.aim.y) < 0.02
    p.f('uLamp', idle ? Math.sin(now * 0.37) * A * 0.9 : this.aim.x * A, idle ? 0.35 + Math.cos(now * 0.29) * 0.5 : -this.aim.y, 0.3)
    const ink = invert ? W.glass[2].map((c) => 1 - c) : W.glass[2]
    p.fv('uLampInk', 3, ink.map((c) => (c * 0.7 + 0.3) * 0.5))
    p.fv('uEdge', 3, ink)
    this.between(p, true)
    if (!t || struck < 0 || !t.mode) {
      p.f('uBlow', 0)
      return
    }
    const since = struck - (t.soft ? 0 : CUT.impact)
    // two worlds locking together are brightest when they meet; one bursting open, when it bursts
    const shut = CUT.open * 0.82
    p.f('uBlow', t.mode === 2 ? 0.5 + 1.3 * smooth(0.2 * shut, shut, since) * Math.exp(-Math.max(0, since - shut) * 5) : 1.7 * Math.exp(-struck * 2.4))
  }

  private slash(t: Turn, struck: number, edge: readonly number[]): void {
    const { gl, kit } = this
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
    const p = kit.slash
    p.use()
    const a = t.cut[2]
    const R = 1.9
    p.f('uAspect', this.aspect)
    p.fv('uEdge', 3, edge)
    p.f('uThick', 0.34 * (1 - 0.72 * smooth(0.06, 0.5, struck)))
    p.f('uHead', 0.35 + outQuart(struck / 0.1) * 1.2)
    p.f('uFade', 1 - smooth(0.16, 0.5, struck))
    const draw = (ang: number, flip: number) => {
      const nx = -Math.sin(ang) * flip
      const ny = Math.cos(ang) * flip
      const mid = Math.atan2(-ny, -nx)
      p.f('uArc', t.cut[0] + nx * (R - 0.12), t.cut[1] + ny * (R - 0.12), R, 1)
      p.f('uSpan', mid + 0.82 * flip, mid - 0.82 * flip)
      this.full()
    }
    draw(a, 1)
    if (t.mode === 3) draw(-a, 1)
  }

  private shards(into: Target, from: Target, light: readonly number[], front: boolean): void {
    if (this.rung === 'zero' && this.surface === 'zero' && !this.turn) return
    const { gl, kit } = this
    const W = WORLDS[this.surface]
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    const p = kit.glass
    p.use()
    // the far glass belongs to its own world and is cut with it; the near glass hangs in front of both
    this.between(p, front)
    p.f('uAspect', this.aspect)
    p.f('uRes', this.w, this.h)
    p.f('uTime', this.time)
    p.f('uInvert', W.invert)
    p.f('uSpark', 1)
    p.f('uLight', light[0]!, light[1]!)
    p.fv('uGlass', 3, W.glass.flat())
    p.tex('uPic', 0, from.tex)
    // each shape owns a run of instances; the side of her they are on is decided per shard
    const split = this.sides(front)
    kit.shards.forEach((s, i) => {
      const n = split.counts[i]!
      if (!n) return
      gl.bindVertexArray(s.vao)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, s.vertices, n)
    })
    gl.bindVertexArray(null)
  }

  private packed = new Float32Array(MAX_SHARDS * INSTANCE_FLOATS)
  private sides(front: boolean): { counts: number[] } {
    const counts = Array.from({ length: SHAPES }, () => 0)
    const src = this.glass.data
    this.glass.shards.forEach((s, i) => {
      if (s.front !== front || src[i * INSTANCE_FLOATS + 7]! < 0.003) return
      const shape = i % SHAPES
      const slot = shape * PER_SHAPE + counts[shape]!
      if (counts[shape]! >= PER_SHAPE) return
      this.packed.set(src.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS), slot * INSTANCE_FLOATS)
      counts[shape]! += 1
    })
    const { gl } = this
    gl.bindBuffer(gl.ARRAY_BUFFER, this.kit.instances)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.packed)
    return { counts }
  }

  private filter(p: Program, from: Target, to: Target, sx: number, sy: number): void {
    this.into(to)
    p.use()
    p.f('uStep', sx / from.w, sy / from.h)
    p.tex('uTex', 0, from.tex)
    this.full()
  }

  private into(t: Target): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo)
    this.gl.viewport(0, 0, t.w, t.h)
  }

  private full(): void {
    this.gl.bindVertexArray(this.kit.empty)
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
  }
}

/** Frames before and after the blow, in the direction it is played. */
function reaches(film: Pick<Film, 'contact' | 'dir' | 'span'>): [number, number] {
  const [a, b] = film.span
  return film.dir > 0 ? [film.contact - a, b - film.contact] : [b - film.contact, film.contact - a]
}

/**
 * Which frame of a filmed move is on screen `k` seconds after it was asked for.
 * It gathers speed into the blow, holds it, and eases out into the rest. Run
 * backwards, the same frames are travelled the other way.
 */
export function filmFrame(
  k: number,
  t: { wind: number; tail: number },
  film: { contact: number; dir: 1 | -1; rate: number; span: readonly [number, number] },
): number {
  const [lead, rest] = reaches(film)
  let p: number
  if (k < t.wind) p = lead * ((film.rate ? k / t.wind : Math.pow(k / t.wind, 1.35)) - 1)
  else {
    const u = clamp((k - t.wind - CUT.filmHold) / Math.max(0.01, t.tail - CUT.filmHold))
    p = rest * (film.rate ? u : 1 - Math.pow(1 - u, 1.7))
  }
  return clamp(film.contact + film.dir * p, film.span[0], film.span[1])
}

/** The ground of a world as it reaches the screen, after Hell's inversion. */
export function paper(surface: SurfaceId): readonly number[] {
  const { ground, invert } = WORLDS[surface]
  return invert ? ground.map((c) => 1 - c) : ground
}

/** The furthest any corner of the picture lies from the cut, so the opening ends exactly at the edge. */
export function reach(cut: readonly number[], mode: number, aspect: number): number {
  const [x, y, a] = cut as [number, number, number]
  let far = 0
  for (const cx of [-aspect, aspect]) {
    for (const cy of [-1, 1]) {
      const d1 = Math.abs(-(cx - x) * Math.sin(a) + (cy - y) * Math.cos(a))
      const d2 = Math.abs((cx - x) * Math.sin(a) + (cy - y) * Math.cos(a))
      far = Math.max(far, mode === 3 ? Math.min(d1, d2) : d1)
    }
  }
  if (mode === 3) far = Math.max(far, aspect * Math.abs(Math.sin(a)), Math.cos(a))
  return far + 0.02
}

/**
 * How far one world has parted from the other, `since` seconds after the
 * impact. A slit holds and then gives way (1, 3); two panes gather speed and
 * lock together (2).
 */
export function parted(since: number, mode = 1): number {
  if (since <= 0) return mode === 2 ? 0 : 0.004
  if (mode === 2) {
    const k = clamp(since / (CUT.open * 0.82))
    return Math.pow(k, 1.35)
  }
  if (since < CUT.hold) return 0.004 + 0.02 * (since / CUT.hold)
  return lerp(0.024, 1, 1 - Math.pow(1 - clamp((since - CUT.hold) / CUT.open), 3))
}

function full(v: View): Required<View> {
  return { word: '', wordX: 0.5, wordBase: 0.6, wordW: 1, wordH: 1, scrim: 0, scrimFade: 0, scrimTop: 0, shade: 0, shadeTo: 0.5, ...v }
}
