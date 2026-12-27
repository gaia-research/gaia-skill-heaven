import type { RungId, SurfaceId } from '../../product'
import { BLUR_FS, BRIGHT_FS, FIGURE_FS, FIGURE_VS, FINAL_FS, FULL_VS, GROUND_FS, RIFT_FS, SLASH_FS } from './glsl'
import { AURA_FS, AURA_VS } from './aura'
import { SWELL, arms, burn, crossing, dolly, glint, type Arms } from './crown'
import { copy, drop, program, target, texture, upload, type GL, type Program, type Target } from './gl'
import { FLOATS, Glass, PILLARS, fillShot } from './glass'
import { approach, clamp, cross, ground, lerp, normalize, outQuart, smooth, springStep, sub, type Quat, type Vec3 } from './math'
import { Reel, type ReelData } from './reel'
import { MAX_PIECES, Pile, Room, wordPlace, type Air, type Sweep, type Word } from './room'
import { STAGE, add, dot, lineOf, mixCamera, onto, project, restCamera, rotate, sees, type Camera, type Place } from './space'
import { edit, playhead, reaches, restFrame, type Card, type Edit, type GlassTrack, type Pane, type Take } from './take'
import type { Move, Rest, StageEvents, Still, Tier, View } from './types'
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
  /** two panes locking together over her: they are already on their way in when the inked frame ends */
  shut: 0.38,
  /** she settles into the pose */
  settle: 0.9,
  /** no two impact frames closer than this, however fast the input */
  calm: 1,
  /** a blow is read for this long before the next one winds up */
  read: 0.36,
  /** nor two changes between a dark world and Hell's white: three flashes a second are the limit for everybody's safety */
  apart: 0.6,
  /** filmed moves, when a visitor asks for a state: seconds to the blow and after it */
  filmWind: 0.44,
  filmTail: 1,
  /** the blow is held for this long before the follow-through */
  filmHold: 0.05,
  /** two pictures of her never swap in one frame */
  swap: 0.09,
  /** the front of light with which a shot turns into the painting it ends in */
  wipe: 0.46,
  /** the light behind the star of her eye takes this long to clear */
  veil: 0.3,
  /** leaving for another page of the site, and coming back from it */
  leave: 0.36,
  arrive: 0.7,
} as const

/** The arc her blade leaves in the air, in seconds from the end of the inked frame: across the picture, and gone. */
export const STREAK = { across: 0.07, gone: 0.34 } as const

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
  /** the blow opens onto the long take */
  shoots?: boolean
  /** the blow is one of a shot: its line follows the camera, and the shot decides what comes next */
  plane?: { normal: Vec3; through: Vec3 }
}

/** A piece of the long take, running. */
interface Shot {
  edit: Edit
  /** seconds into the edit */
  t: number
  to: SurfaceId
  rung: RungId
  /** the world it starts in */
  first: SurfaceId
  /** times the speed it was cut for */
  pace?: number
  /** seconds it has waited for her drawings */
  waited: number
  cues: { at: number; run: () => void }[]
}

/** The long take and everything that was filmed for it. */
interface Footage {
  take: Take
  her: Reel | null
  glass: GlassTrack | null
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

interface Portrait extends Relief {
  w: number
  h: number
  x: number
}

interface Kit {
  ground: Program
  room: Room
  rift: Program
  figure: Program
  aura: Program
  slash: Program
  bright: Program
  blur: Program
  final: Program
  empty: WebGLVertexArrayObject
  words: Map<string, { tex: WebGLTexture; ratio: number }>
}

interface Targets { base: Target; world: Target; old: Target; scene: Target; front: Target; near: [Target, Target]; far: [Target, Target] }

/** How each world arrives. Hell opens outward, Heaven and Zero close in, Ultra crosses two blades. */
const ARRIVAL: Record<SurfaceId, { mode: 1 | 2 | 3; angle: number; way: [number, number] }> = {
  zero: { mode: 2, angle: 0, way: [0, -1] },
  heaven: { mode: 2, angle: 0.5, way: [-0.86, 0.5] },
  hell: { mode: 1, angle: -0.62, way: [0.8, -0.58] },
  ultra: { mode: 3, angle: 0.785, way: [0, 1] },
}

/** A blink, picture by picture at 24 a second: down in two, up more slowly. Steps of the painted strip. */
const WINK = [1, 3, 3, 2, 1, 0]

/** A reel's length in seconds. */
const long = (r: Reel): number => r.frames / r.data.fps
/** The gold eye's, up to the moment its light fills the picture: the shot goes on in that light. */
const lit = (r: Reel): number => (r.frames - 6) / r.data.fps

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
  private pile = new Pile()
  private footage: Footage | null = null
  private panes: readonly Pane[] = []
  private eyes: Partial<Record<SurfaceId, Reel>> = {}
  private eyeX: Partial<Record<SurfaceId, number>> = {}
  private eyesAt: { from: number; to: number } | null = null
  private portraits = new Map<SurfaceId, Portrait>()
  /** how each painting moves by itself, and her painted lids */
  private flows = new Map<SurfaceId, Relief>()
  private lidArt = new Map<SurfaceId, Relief>()
  /** the light that rises from what she holds, and which part of a painting her arms are */
  private auras = new Map<SurfaceId, Relief>()
  private limbs = new Map<SurfaceId, Relief>()
  /** since when she is in this world: a cut sets it, and whoever asks for no movement finds her long at rest */
  private arrivedAt = -1e3
  private winkAt = 3
  /** her eyes are the picture of a scene: in which state, since when, and when they began to close the last time */
  private gaze: { of: SurfaceId; at: number; blink: number } | null = null
  private shot: Shot | null = null
  /** the last picture of a shot, fading over the rest that takes its place */
  private ghostAt = -10
  /** the light we flew into, still clearing */
  private veilAt = -10
  private rings: { x: number; z: number; at: number; weight: number }[] = []
  private sweeps: { at: number; from: Vec3; normal: Vec3; middle: Vec3; span: number; radius: number; thick: number }[] = []
  private eyeWas: { p: Vec3; q: Quat } | null = null
  private loaded = new Map<SurfaceId, Loaded>()
  private reliefs = new Map<SurfaceId, Relief>()
  private moves = new Map<string, { reel: Reel; move: Move }>()
  private loops = new Map<SurfaceId, Reel>()
  private lids: Partial<Record<SurfaceId, Pick<Rest, 'frames' | 'blinks'>>> = {}
  private loopFrom = 0
  private seen: Source | null = null
  private swap: { from: Source; at: number } | null = null
  private held: Source | null = null
  private turn: Turn | null = null
  private queued: { surface: SurfaceId; rung: RungId; how: 'cut' | 'shot' } | null = null
  private view: Required<View>
  private want: Required<View>
  private cam = { zoom: 1, x: 0.5, y: 0.5 }
  private pace = 4.2
  private word = { text: '', shown: 0 }
  private fall = 0
  private rush = 0
  private aim = { x: 0, y: 0, tx: 0, ty: 0 }
  private lastImpact = -10
  /** the last time the whole picture changed between dark and light */
  private flippedAt = -10
  private ringAt = -10
  private shineAt = -10
  private raf = 0
  private last = 0
  private slow = { n: 0, sum: 0 }
  /** the quality it started with, how long it has run at full speed since it was lowered, and whether it may try again */
  private best: Tier
  private easy = 0
  private mayClimb = true
  /** Behind an opaque screen one picture now and then is enough: it warms the programs up, and says nothing about the machine. */
  quiet = false
  private drawnAt = 0
  private sharp: 'no' | 'yes' | 'never' = 'no'
  private tideAt = 0
  /** on a phone: how far she has come back behind the last line of a text, how low the picture hangs to follow it, and what is left of an earlier place */
  private back = { open: 0, low: 0, end: 0, under: false, slip: 0, scene: 0 }
  /** the door of light, pushed a little further by a hand on its way to it */
  private gap = { now: 0, want: 0 }
  private lost = 0
  private giveUp = 0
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
    this.tier = this.best = tier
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
    this.kit = {
      ground: full(GROUND_FS),
      room: new Room(gl, empty),
      rift: full(RIFT_FS),
      figure: program(gl, FIGURE_VS, FIGURE_FS),
      aura: program(gl, AURA_VS, AURA_FS),
      slash: full(SLASH_FS),
      bright: full(BRIGHT_FS),
      blur: full(BLUR_FS),
      final: full(FINAL_FS),
      empty,
      words: new Map(),
    }
    if (this.panes.length) this.kit.room.cut(this.panes)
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
    this.footage?.her?.forget(gl)
    for (const e of Object.values(this.eyes)) e.forget(gl)
    for (const p of [...this.portraits.values(), ...this.flows.values(), ...this.lidArt.values(), ...this.limbs.values()]) {
      p.tex = texture(gl)
      upload(gl, p.tex, p.image)
    }
    for (const a of this.auras.values()) {
      a.tex = texture(gl, true)
      upload(gl, a.tex, a.image, true)
    }
    this.fresh()
    this.held = null
    this.used.clear()
  }

  private onLost = (e: Event): void => {
    e.preventDefault()
    this.lost += 1
    this.stop()
    this.to = null
    // the browser paints a lost canvas white: the page's own ground is a better thing to read type on
    this.canvas.style.visibility = 'hidden'
    // one recovery is normal after a phone wakes up; losing it again, or not getting it back, means it cannot be kept
    if (this.lost > 2) this.events.onLost?.()
    else this.waitForContext()
  }

  private waitForContext(): void {
    window.clearTimeout(this.giveUp)
    this.giveUp = window.setTimeout(() => (document.hidden ? this.waitForContext() : this.events.onLost?.()), 3000)
  }

  private onRestored = (): void => {
    window.clearTimeout(this.giveUp)
    this.canvas.style.visibility = ''
    this.build()
    this.resize(this.cssW, this.cssH, this.dpr)
    this.start()
    this.pose()
  }

  dispose(): void {
    this.stop()
    window.clearTimeout(this.giveUp)
    this.near(false)
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.free()
    for (const l of [...this.loaded.values(), ...this.reliefs.values(), ...this.portraits.values(), ...this.flows.values(), ...this.lidArt.values(), ...this.limbs.values(), ...this.auras.values()]) this.gl.deleteTexture(l.tex)
    for (const m of this.moves.values()) m.reel.rest()
    for (const r of this.loops.values()) r.rest()
    this.footage?.her?.rest()
    for (const e of Object.values(this.eyes)) e.rest()
    this.loaded.clear()
    this.reliefs.clear()
    this.portraits.clear()
    this.flows.clear()
    this.lidArt.clear()
    this.limbs.clear()
    this.auras.clear()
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

  /** How a painting moves by itself. */
  setFlow(surface: SurfaceId, image: TexImageSource): void {
    this.keep(this.flows, surface, image)
  }

  /** Her painted lids, for a blink now and then. */
  setLids(surface: SurfaceId, image: TexImageSource): void {
    this.keep(this.lidArt, surface, image)
  }

  /** Which part of a painting is an arm and what it holds. Without it she stands as she was painted. */
  setLimbs(surface: SurfaceId, image: TexImageSource): void {
    this.keep(this.limbs, surface, image)
  }

  /** The painted light that rises from her blades. */
  setAura(surface: SurfaceId, image: TexImageSource): void {
    this.keep(this.auras, surface, image, true)
  }

  private keep(where: Map<SurfaceId, Relief>, surface: SurfaceId, image: TexImageSource, mip = false): void {
    const old = where.get(surface)
    if (old) this.gl.deleteTexture(old.tex)
    const tex = texture(this.gl, mip)
    upload(this.gl, tex, image, mip)
    where.set(surface, { image, tex })
  }

  addMove(move: Move, data: ReelData): void {
    this.moves.set(`${move.from}-${move.to}`, { move, reel: new Reel(this.gl, data) })
  }

  addLoop(surface: SurfaceId, data: ReelData, rest: Pick<Rest, 'frames' | 'blinks'> = {}): void {
    this.loops.set(surface, new Reel(this.gl, data))
    this.lids[surface] = rest
    this.loopFrom = this.time
  }

  /** The long take, with her drawings and its glass. */
  setTake(take: Take, her: ReelData | null, glass: GlassTrack | null): void {
    this.footage?.her?.rest()
    this.footage = { take, her: her && new Reel(this.gl, her), glass }
    this.shape(glass)
  }

  /** The panes of her wings are shapes that come with the glass; every track of a pack brings the same ones. */
  private shape(track: GlassTrack | null): void {
    if (!track?.head.panes?.length || this.panes.length) return
    this.panes = track.head.panes
    this.kit.room.cut(this.panes)
  }

  /** Her eyes, close, for one state. `at` says where the long shot stops for them, `x` what a narrow screen has to show. */
  setEye(surface: SurfaceId, data: ReelData, at: { from: number; to: number }, x = 0.5): void {
    this.eyesAt = { from: at.from, to: at.to }
    this.eyeX[surface] = x
    this.eyes[surface]?.rest()
    this.eyes[surface] = new Reel(this.gl, data)
  }

  /** The same eyes as one painting, for whoever gets no footage of them. */
  setPortrait(surface: SurfaceId, image: HTMLImageElement, x = 0.5): void {
    const old = this.portraits.get(surface)
    if (old) this.gl.deleteTexture(old.tex)
    const tex = texture(this.gl)
    upload(this.gl, tex, image)
    this.portraits.set(surface, { image, tex, w: image.naturalWidth, h: image.naturalHeight, x })
  }

  private eye(surface: SurfaceId): Reel | null {
    const e = this.eyes[surface]
    return e && !e.dead ? e : null
  }

  /** The glass that belongs to a rest, as a loop. */
  setGlass(surface: SurfaceId, track: GlassTrack): void {
    this.glass.bring(surface, track)
    this.shape(track)
    if (surface === this.surface && !this.turn && !this.shot) this.glass.settle(this.glassScene())
  }

  get canShoot(): boolean {
    return !!this.footage
  }

  /** The take from its first drawing to her last rest, with her eyes inside it where there are any; null without footage. */
  wholeTake(): Edit | null {
    const file = this.footage?.take.file
    const end = file?.stations.heaven
    if (!file || !end || !this.footage?.her) return null
    const tear = this.eye('hell')
    const gold = this.eye('ultra')
    const at = this.eyesAt
    if (!at || !gold) return edit({ of: 'take', from: 0, to: end.t })
    // the tear falls from the closed eye, and the other one opens
    return edit(
      { of: 'take', from: 0, to: at.from },
      ...(tear ? [{ of: 'hell', from: 0, to: long(tear) } as const] : []),
      { of: 'ultra', from: tear ? 0.17 : 0, to: lit(gold) },
      { of: 'take', from: at.to, to: end.t },
    )
  }

  /** Seconds into an edit at which the blow of a state lands; past its end when it is not in it. */
  blowAt(e: Edit, kind: SurfaceId): number {
    const blow = this.footage?.take.file.events.find((x) => x.kind === kind)
    const at = blow ? reaches(e, blow.t) : -1
    return at < 0 ? e.length : at
  }

  /** A visitor who asks for a state first meets her eyes in it, for the time of a breath; then the blow. */
  private prelude(to: SurfaceId): Edit | null {
    const file = this.footage?.take.file
    const blow = file?.events.find((e) => e.kind === to)
    const rest = file?.stations[to]
    const eye = this.eye(to)
    if (!eye || !blow || !rest) return null
    const end = to === 'ultra' ? lit(eye) : long(eye)
    return edit({ of: to, from: Math.min(0.25, end / 4), to: end, rate: 1.6 }, { of: 'take', from: blow.t - 0.26, to: rest.t })
  }

  /** How long the shot takes from the blow that opens `to` until she is at rest in it; null when it was not filmed. */
  private arrival(to: SurfaceId): Edit | null {
    const file = this.footage?.take.file
    const blow = file?.events.find((e) => e.kind === to)
    const rest = file?.stations[to]
    if (!blow || !rest) return null
    const from = blow.t + 1e-3
    // a visitor who asked for a state is not made to wait for all of it
    const rate = Math.max(1, (rest.t - from) / 1.5)
    return { clips: [{ of: 'take', from, to: rest.t, rate }], length: (rest.t - from) / rate }
  }

  /** Runs a piece of the long take. It ends in the rest of `to`; asking for another state interrupts it at any frame. */
  play(edit: Edit, to: SurfaceId, rung: RungId, first: SurfaceId = this.surface): void {
    if (!this.footage || this.alone) return this.go(to, rung, 'instant')
    this.turn = null
    this.queued = null
    this.fresh()
    this.surface = first
    this.before = first
    this.eyeWas = null
    this.sweeps = []
    this.shot = { edit, t: 0, to, rung, first, waited: 0, cues: [] }
  }

  /** Runs `run` when the shot reaches a moment. It follows the shot, which may wait for its footage, not the clock. */
  during(at: number, run: () => void): void {
    this.shot?.cues.push({ at, run })
  }

  /** Ends a shot early without losing it: straight to its last blow, or, past that, quickly to its rest. */
  hurry(): void {
    const { shot } = this
    const last = shot && this.footage?.take.file.events.find((e) => e.kind === shot.to)
    if (!shot || !last || (this.turn && this.turn.struck < 0)) return
    if (this.at() < last.t) {
      this.turn = { to: shot.to, rung: shot.rung, at: this.time, wind: CUT.wind, struck: -1, soft: false, film: null, shoots: true, tail: CUT.settle + 0.3, ...this.aimed(shot.to, null) }
    } else shot.pace = 2
  }

  /** Tells the page when a close-up fills the picture, and when it no longer does. */
  private near(on: boolean): void {
    if (this.isNear === on) return
    this.isNear = on
    this.events.onNear?.(on)
  }
  private isNear = false

  get shooting(): boolean {
    return !!this.shot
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
    const [lead, rest] = around(film)
    return { wind: lead / fps, tail: rest / fps }
  }

  /** true while the ground of another page is held in front of the picture */
  get waiting(): boolean {
    return !!this.way?.held
  }

  has(surface: SurfaceId): boolean {
    return this.loaded.has(surface)
  }

  /** The faces have arrived: words painted before that are painted again. */
  reword(): void {
    for (const w of this.kit.words.values()) this.gl.deleteTexture(w.tex)
    this.kit.words.clear()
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
    if (this.gl.isContextLost()) return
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
    // a canvas loses its picture with its size: painted again at once, or a window being dragged would flicker
    if (this.raf) this.draw()
  }

  /**
   * Take her to a state. A request always wins over the one before it: before
   * the blow lands it only changes where the blow goes; after it, the next
   * blow follows as soon as this one has been read. `rate` plays a filmed move
   * at that multiple of real speed. A `shot` opens onto the part of the long
   * take that was filmed for the state, where there is one.
   */
  go(surface: SurfaceId, rung: RungId, how: 'cut' | 'shot' | 'instant' = 'cut', rate = 0): void {
    if (how === 'instant' || this.alone) {
      this.near(false)
      this.turn = null
      this.shot = null
      this.queued = null
      if (surface !== this.surface) this.fresh()
      this.surface = surface
      this.arrivedAt = -1e3
      this.rung = rung
      this.look(1)
      this.glass.go(surface, rung)
      this.glass.settle(this.glassScene())
      this.events.onStrike?.(surface)
      this.events.onRest?.(surface)
      return
    }
    if (this.shot) {
      if (surface === this.shot.to && (how === 'shot' || this.landing() > 0)) {
        this.shot.rung = rung
        if (this.turn && this.turn.struck < 0) this.turn = null
        // a scene further down does not wait for the rest of it
        if (how !== 'shot') this.land()
        return
      }
      // a new wish in the middle of a shot, or a scene that needs its own picture: it slows for a breath, and is cut right there
      this.turn = { to: surface, rung, at: this.turn && this.turn.struck < 0 ? this.turn.at : this.time, wind: CUT.wind, struck: -1, soft: false, film: null, shoots: how === 'shot', tail: CUT.settle + 0.3, ...this.aimed(surface, null) }
      return
    }
    const shoots = how === 'shot' && !!this.arrival(surface)
    const before = shoots && surface !== this.surface ? this.prelude(surface) : null
    if (before) return this.play(before, surface, rung)
    const t = this.turn
    if (t && t.struck < 0) {
      // still winding up: turn the same blow towards the new target
      if (surface === this.surface) {
        this.turn = null
        this.glass.go(surface, rung)
        this.rung = rung
        return
      }
      const film = shoots ? null : this.film(this.surface, surface)
      const wind = film ? CUT.filmWind : CUT.wind
      // keep the time already spent winding up, as a share of the new wind-up
      const spent = ((this.time - t.at) / t.wind) * wind
      Object.assign(t, this.aimed(surface, film), { to: surface, rung, film, shoots, wind, at: this.time - spent, tail: film ? CUT.filmTail : CUT.settle + 0.3 })
      return
    }
    if (surface === this.surface) {
      this.queued = null
      this.rung = rung
      this.glass.go(surface, rung)
      return
    }
    if (t && this.time - t.struck < CUT.read) {
      this.queued = { surface, rung, how }
      return
    }
    const film = shoots ? null : this.film(this.surface, surface, rate)
    const { fps } = film?.reel.data ?? { fps: 24 }
    const [lead, rest] = film ? around(film) : [0, 0]
    this.turn = {
      to: surface,
      rung,
      at: this.time,
      struck: -1,
      soft: false,
      film,
      shoots,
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
    // two blades that are really crossed open the world exactly where they cross
    if (still?.limbs && this.limbs.has(to) && !film) {
      const { limbs, rect, face } = still
      const [u, v] = crossing(limbs.right, limbs.left, (rect.w * 0.75) / rect.h)
      const kept = this.cam
      this.cam = this.lens(to)
      const [x, y] = this.point([rect.x + u * rect.w, rect.y + v * rect.h], this.closer(this.box(this.want), face, dolly(0).zoom))
      this.cam = kept
      return { mode: a.mode, cut: [x, y, a.angle], way: a.way }
    }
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

  /**
   * Where the text on a phone begins and ends (see `ground` in math.ts). Not eased, so it stays locked to the scroll.
   * Only a change of scene, which measures from another text, and falling past a short one let the picture glide from
   * where it was.
   */
  tide(share: number, free = 0, scene = 0): void {
    const { back } = this
    const was = back.low + back.slip
    this.tideAt = clamp(share)
    const { under } = back
    Object.assign(back, ground(share, free, under && scene === back.scene))
    // where her eyes are the picture they keep to the middle of whatever room the text leaves, above it and then below
    if (this.want.eyes) back.low = (back.under ? 1 - clamp(free) + 0.84 : 0.08 + 1 - clamp(share, 0.34)) / 2 - this.want.y
    if (scene !== back.scene || (back.under !== under && (back.open % 1 === 0 || this.want.eyes))) back.slip = was - back.low
    back.scene = scene
  }

  /** Somebody reaches for the door: it opens a little further. */
  ajar(on: boolean): void {
    this.gap.want = on ? 1 : 0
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
    if (this.shot) this.shot.cues = []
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

  /** Less motion: nothing runs and nothing glides. Every change is one finished picture (`pose`). */
  hush(on: boolean): void {
    this.alone = on
    if (on) this.stop()
  }

  /** Draws the picture as it comes to rest, once. Does nothing while the stage runs by itself. */
  pose(): void {
    if (!this.alone || !this.to) return
    this.view = { ...this.want }
    this.word = { text: this.want.word, shown: this.want.word ? 1 : 0 }
    this.back.slip = 0
    this.look(1)
    this.glass.settle(this.glassScene())
    this.gaze = this.want.eyes && this.portraits.has(this.surface) ? { of: this.surface, at: -9, blink: Infinity } : null
    this.draw()
  }

  start(): void {
    if (this.raf || !this.to || this.alone) return
    this.last = 0
    const tick = (ms: number) => {
      this.raf = requestAnimationFrame(tick)
      const dt = this.last ? (ms - this.last) / 1000 : 1 / 60
      this.last = ms
      if (this.quiet && ms - this.drawnAt < 240) return
      this.drawnAt = ms
      if (!this.quiet) this.watch(dt)
      this.advance(Math.min(0.05, dt))
      this.draw()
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
    // a tab that was asleep says nothing about the machine
    if (dt > 1 || this.time < 0.6) return
    this.slow.n += 1
    this.slow.sum += dt
    if (this.slow.n < 48 && this.slow.sum < 1.1) return
    const mean = this.slow.sum / this.slow.n
    this.slow = { n: 0, sum: 0 }
    this.easy = mean < 1 / 57 ? this.easy + 1 : 0
    if (this.easy > 9 && this.mayClimb && this.tier !== this.best) {
      // a slow start is not a slow machine: after some eight seconds at full speed it gets one more try
      this.mayClimb = false
      this.setTier(this.tier === 'low' ? 'mid' : 'high')
    } else if (this.sharp === 'yes' && mean > 1 / 52) {
      this.sharp = 'never'
      this.resize(this.cssW, this.cssH, this.dpr)
    } else if (mean > 1 / 38 && this.tier !== 'low') this.setTier(this.tier === 'high' && mean < 1 / 20 ? 'mid' : 'low')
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
    const { cam } = this
    const face = this.loaded.get(this.surface)?.still.face ?? [cam.x, cam.y]
    // close to her face the lens of the state no longer matters
    const hh = v.h * lerp(cam.zoom, 1, v.face)
    const hw = hh * 0.75
    const x = lerp(cam.x, face[0], v.face)
    const y = lerp(cam.y, face[1], v.face)
    const box: [number, number, number, number] = [(v.x * 2 - 1) * this.aspect - (x * 2 - 1) * hw, 1 - v.y * 2 - (1 - y * 2) * hh, hw, hh]
    const near = v === this.view ? this.entrance().zoom : 1
    return near === 1 ? box : this.closer(box, face, near)
  }

  /** She arrives close to the lens: it looks at her waist, so that her face and both blades are in the picture. */
  private closer(box: readonly [number, number, number, number], face: readonly number[], near: number): [number, number, number, number] {
    const [ax, ay] = this.point([face[0]!, face[1]! + 0.2], box)
    const k = (near - 1) / near
    const [tx, ty] = [ax * (1 - 0.35 * k), lerp(ay, 0.06, k)]
    return [tx + (box[0] - ax) * near, ty + (box[1] - ay) * near, box[2] * near, box[3] * near]
  }

  /** The camera of an entrance: only a painting whose arms can move has one. */
  private entrance(): { zoom: number; tilt: number } {
    return this.limbs.has(this.surface) && !this.shot ? dolly(this.time - this.arrivedAt) : { zoom: 1, tilt: 0 }
  }

  /** How far the next blow is drawn, 0 to 1. */
  private winding(): number {
    const t = this.turn
    return t && t.struck < 0 ? clamp((this.time - t.at) / t.wind) : 0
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
    return { t: this.time, aspect: this.aspect, focus: f, camera: this.restCamera(false) }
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
    if (!held) for (const k of ['x', 'y', 'h', 'wordX', 'wordBase', 'wordW', 'wordH', 'scrim', 'scrimFade', 'scrimTop', 'shade', 'shadeTo', 'face', 'ajar'] as const) v[k] = lerp(v[k], w[k], e)
    if (w.ajar > 0) v.slit = w.slit
    this.gap.now = lerp(this.gap.now, this.gap.want, approach(6, dt))
    this.back.slip *= Math.exp(-7 * dt)
    if (!held) this.look(e)
    v.word = w.word
    this.aim.x = lerp(this.aim.x, this.aim.tx, approach(3.2, dt))
    this.aim.y = lerp(this.aim.y, this.aim.ty, approach(3.2, dt))
    this.rush *= Math.exp(-3.4 * dt)
    this.fall += (0.11 + this.rush) * dt
    this.roll(dt)
    this.attend()

    const t = this.turn
    if (t && t.struck < 0 && now - t.at >= t.wind) {
      if (this.mayFlip(t.to)) this.strike(t)
      else t.at = now - t.wind + 1e-3
    }
    if (t && t.struck >= 0 && !this.shot) {
      if (this.queued && now - t.struck >= CUT.read) {
        const q = this.queued
        this.queued = null
        this.turn = null
        this.go(q.surface, q.rung, q.how)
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
    if (!this.shot) this.glass.step(dt, this.glassScene())
  }

  /** A scene may ask for her eyes. The camera goes close, one front of light passes, and they are the picture; a blow or another scene ends it. */
  private attend(): void {
    const { surface, gaze } = this
    const calm = !this.shot && !(this.turn && this.turn.struck >= 0)
    const eye = this.eye(surface)
    const wanted = this.want.eyes && calm && (!!eye || this.portraits.has(surface))
    if (gaze && (!wanted || gaze.of !== surface)) {
      if (calm && gaze.of === surface && this.to) {
        copy(this.gl, this.to.front, this.to.old)
        this.ghostAt = this.time
        this.view = { ...this.want }
        this.look(1)
        this.glass.settle(this.glassScene())
        this.word = { text: this.want.word, shown: this.want.word ? 1 : 0 }
      }
      this.fresh()
      this.gaze = null
    } else if (wanted && !gaze) {
      if (eye && !eye.seek(0)) return
      if (this.view.face < 0.86 || !this.to) return
      copy(this.gl, this.to.front, this.to.old)
      this.ghostAt = this.time
      // they are shut while the light passes
      this.gaze = { of: surface, at: this.time, blink: this.time + 0.34 - 5 / (eye?.data.fps ?? 24) }
    }
  }

  /** The drawing of her eyes for this moment: open and still, and a blink now and then. */
  private lid(eye: Reel): WebGLTexture | null {
    const g = this.gaze!
    const { fps } = eye.data
    const open = eye.frames - 4
    if (this.time - g.at < 0.34) return eye.seek(0)
    const k = (this.time - g.blink) * fps
    // the close-up is cut from shut to open: she shuts them by running back over its first drawings
    if (k < 0) return eye.seek(open, 1, k > -12 ? 6 : undefined)
    if (k < 3) return eye.seek(6 - 2 * k, -1)
    if (k < 5) return eye.seek(0)
    if (k - 3 >= open) g.blink = this.time + 2.2 + 3.6 * Math.abs(Math.sin(this.time * 91.7))
    return eye.seek(Math.min(open, k - 3), 1)
  }

  /** Whether the picture may change to this world now, however fast somebody asks. A blow that has to wait holds its wind-up. */
  private mayFlip(to: SurfaceId): boolean {
    return WORLDS[to].invert === WORLDS[this.surface].invert || this.time - this.flippedAt >= CUT.apart
  }

  private flips(to: SurfaceId): void {
    if (WORLDS[to].invert !== WORLDS[this.surface].invert) this.flippedAt = this.time
  }

  /* ------------------------------------------------------------- the shot */

  /** Moves the shot on, and strikes every blow it passes. */
  private roll(dt: number): void {
    const { shot, footage } = this
    if (!shot || !footage) return
    const waiting = this.turn && this.turn.struck < 0
    const was = playhead(shot.edit, shot.t)
    // it does not fly on without her: for a moment it waits for a drawing that is late
    const { her, take } = footage
    if (her?.dead) return this.without()
    const lost = was.of === 'take' && her && !her.dead && (her.showing < 0 || Math.abs(her.showing - take.drawing(was.take)) > 9)
    if (lost && shot.waited < 2.5) {
      shot.waited += dt
      her.seek(take.drawing(was.take), 1)
      return
    }
    if (!lost) shot.waited = Math.max(0, shot.waited - dt * 0.5)
    shot.t += dt * (waiting ? 0.3 : (shot.pace ?? 1))
    const is = playhead(shot.edit, shot.t)
    if (shot.cues.length) {
      const due = shot.cues.filter((c) => c.at <= shot.t)
      shot.cues = shot.cues.filter((c) => c.at > shot.t)
      for (const c of due) c.run()
    }
    if (waiting) return
    // her eyes are decoded before they are needed, and the light in the gold one lies over the shot that goes on
    const next = playhead(shot.edit, shot.t + 0.5).of
    if (next !== 'take' && next !== is.of) this.eyes[next]?.warm()
    if (is.of !== was.of) this.near(is.of !== 'take')
    else if (is.of !== 'take') this.near(true)
    if (was.of === 'ultra' && is.of === 'take') {
      this.veilAt = this.time
      // that light is the flash of the blow that follows: an inked frame on top of it would be one too many
      this.lastImpact = this.time
    }
    // the blow lands on the very drawing that shows it (Take.drawing rounds the same way)
    const hair = 1e-4 / take.file.fps
    for (const e of take.file.events) if (e.t > was.take + hair && e.t <= is.take + hair) this.blow(e.kind, e.planes, e.t)
    if (this.turn && this.time - this.turn.struck > CUT.hold + CUT.open + CUT.impact) this.turn = null
    if (is.done) this.land()
  }

  /** Her drawings cannot be played here after all. The shot is over at once, and the page goes on with the paintings. */
  private without(): void {
    const { shot } = this
    this.footage?.her?.rest()
    this.footage = null
    this.shot = null
    if (!shot) return
    for (const c of shot.cues) c.run()
    this.go(shot.to, shot.rung, 'instant')
  }

  private blow(kind: SurfaceId, planes: readonly (readonly number[])[], at: number): void {
    const { footage, to, shot } = this
    if (!footage || !shot) return
    if (to) copy(this.gl, to.world, to.old)
    this.ghostAt = -10
    this.flips(kind)
    this.before = this.surface
    this.surface = kind
    this.fresh()
    const hips = footage.take.hips(at)
    const [nx, ny, nz, d] = planes[0] as unknown as [number, number, number, number]
    const normal = normalize([nx, ny, nz])
    // the plane may be written as n.x = d or n.x + d = 0: she always stands next to it
    const off = [d - dot(normal, hips), -d - dot(normal, hips)].sort((a, b) => Math.abs(a) - Math.abs(b))[0]!
    const through = add(hips, normal, off)
    const soft = this.time - this.lastImpact <= CUT.calm
    if (!soft) this.lastImpact = this.time
    this.turn = {
      to: kind, rung: shot.rung, at: this.time, wind: 0, struck: this.time, mode: ARRIVAL[kind].mode, cut: [0, 0, 0], way: ARRIVAL[kind].way,
      soft, tail: 1e3, film: null, plane: { normal, through },
    }
    this.ringAt = this.time
    this.shineAt = this.time
    this.ripple(hips[0], hips[2], 1)
    this.trails(kind, planes, at)
    this.events.onStrike?.(kind)
  }

  private ripple(x: number, z: number, weight: number): void {
    this.rings = [{ x, z, at: this.time, weight }, ...this.rings].slice(0, 3)
  }

  /** The light her blades leave: read off the path of each point through the plane of its cut. */
  private trails(kind: SurfaceId, planes: readonly (readonly number[])[], at: number): void {
    const { take } = this.footage!
    planes.forEach((p, i) => {
      const normal = normalize([p[0]!, p[1]!, p[2]!])
      const middle = take.hips(at)
      const flat = (v: Vec3): Vec3 => add(v, normal, -dot(v, normal))
      let turned = 0
      let far = 1.2
      let from: Vec3 | null = null
      let last: Vec3 | null = null
      for (let t = at - 0.2; t <= at + 0.24; t += 1 / 120) {
        const b = take.blade(i ? 'L' : 'R', t)
        if (!b) break
        const arm = flat(sub(b.tip, middle))
        const r = Math.hypot(...arm)
        if (r < 0.3) continue
        const v = normalize(arm)
        far = Math.max(far, r)
        if (last) turned += Math.atan2(dot(cross(last, v), normal), dot(last, v))
        from ??= v
        last = v
      }
      const side = Math.abs(normal[1]) < 0.9 ? ([0, 1, 0] as Vec3) : ([0, 0, 1] as Vec3)
      from ??= normalize(cross(normal, side))
      if (Math.abs(turned) < 1.2) turned = kind === 'hell' ? -Math.PI * 2 : -3.4
      const long = clamp(Math.abs(turned) * 1.12, 2.4, Math.PI * 2 - 0.02) * Math.sign(turned)
      const level = kind === 'hell' ? this.turn!.plane!.through : add(middle, [0, 1, 0], 0.25)
      this.sweeps.push({ at: this.time, from, normal, middle: level, span: long, radius: far * (kind === 'hell' ? 1.5 : 1.35), thick: kind === 'hell' ? 0.3 : 0.42 })
    })
  }

  /** The end of a shot: the painted rest takes over from the last drawing, in the same place. */
  private land(): void {
    const s = this.shot!
    this.near(false)
    if (this.to) copy(this.gl, this.to.front, this.to.old)
    this.ghostAt = this.time
    this.shot = null
    this.turn = null
    this.arrivedAt = -1e3
    this.sweeps = []
    this.fresh()
    if (this.surface !== s.to) this.before = this.surface
    this.surface = s.to
    this.rung = s.rung
    this.view = { ...this.want }
    this.look(1)
    this.loopFrom = this.time
    this.glass.go(s.to, s.rung)
    this.glass.settle(this.glassScene())
    this.word = { text: this.want.word, shown: this.want.word ? 1 : 0 }
    this.events.onRest?.(s.to)
  }

  /** How far the end of the shot has begun to become the page's own framing: 0 not at all, 1 there. */
  private landing(): number {
    const end = this.shot && this.footage?.take.file.stations[this.shot.to]
    return end ? smooth(end.t - 1.05, end.t, this.at()) : 0
  }

  /** Where the camera is right now, wherever the picture comes from. */
  private camera(): Camera {
    const { shot, footage } = this
    if (!shot || !footage) return this.restCamera(true)
    const { take } = footage
    const at = playhead(shot.edit, shot.t).take
    const c = take.camera(at, this.aspect)
    // the last stretch hands the lens over to the framing of the page
    const k = this.landing()
    if (k <= 0) return c
    const r = this.restCamera(false, shot.to)
    return { ...mixCamera(c, { ...c, s: r.s, x: r.x, y: r.y }, k) }
  }

  /** Her stage and the camera in front of it. `alive` lets the pointer and the time walk it about. */
  private restCamera(alive: boolean, surface = this.surface): Camera {
    const kept = this.cam
    if (surface !== this.surface || !alive) this.cam = this.lens(surface)
    const box = this.box(alive ? this.view : this.want)
    this.cam = kept
    const now = this.time
    const calm = surface === 'zero' ? 0.35 : 1
    // it moves against the lean of her relief, so near glass and near folds travel together
    const sway: Vec3 = alive
      ? [-this.aim.x * 0.085 - Math.sin(now * 0.43) * 0.03 * calm, this.aim.y * 0.05 + Math.cos(now * 0.31) * 0.016 * calm + clamp(this.rush * 0.02, -0.06, 0.06), Math.sin(now * 0.23) * 0.02 * calm]
      : [0, 0, 0]
    return restCamera(box, STAGE.eye[surface], [0, 0, 0, 0], sway)
  }

  /** The next picture replaces the last one outright: they belong to different worlds. */
  private fresh(): void {
    this.seen = null
    this.swap = null
  }

  private strike(t: Turn): void {
    const to = this.to
    if (to) copy(this.gl, this.gaze ? to.front : to.world, to.old)
    this.gaze = null
    t.struck = this.time
    this.arrivedAt = this.time
    this.flips(t.to)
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
    this.ghostAt = -10
    if (this.time - this.lastImpact > CUT.calm) this.lastImpact = this.time
    else t.soft = true
    this.ringAt = this.time
    this.shineAt = this.time
    if (this.want.word) this.word = { text: this.want.word, shown: 1 }
    this.events.onStrike?.(t.to)
    this.near(false)
    this.shot = null
    // the blow a visitor asked for opens onto the take that was filmed for it
    const arrival = this.arrival(t.to)
    if (arrival && t.shoots) this.lead(arrival, t)
  }

  /** From the blow straight into the long take, up to the rest of the state. */
  private lead(edit: Edit, t: Turn): void {
    const { take } = this.footage!
    const blow = take.file.events.find((e) => e.kind === t.to)!
    this.shot = { edit, t: 0, to: t.to, rung: t.rung, first: t.to, waited: 0, cues: [] }
    this.eyeWas = null
    this.sweeps = []
    const hips = take.hips(blow.t)
    const [nx, ny, nz] = blow.planes[0] as unknown as Vec3
    if (!this.hand || this.time - this.hand.at >= 0.9) t.plane = { normal: normalize([nx, ny, nz]), through: hips }
    else t.plane = undefined
    t.tail = 1e3
    this.ripple(hips[0], hips[2], 1)
    this.trails(t.to, blow.planes, blow.t)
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
    const since = t ? this.since(t) : -1
    const opening = t && struck >= 0 ? clamp(since / (CUT.hold + CUT.open)) : 1
    const open = t && struck >= 0 ? parted(since, t.mode) : 1
    const v = this.view
    const box = this.box(v)
    const l = this.loaded.get(this.surface)
    let light = l ? this.point(l.still.face, box) : ([box[0], box[1] + 0.3] as [number, number])
    const base = l?.still.ground ? this.point([0.5, l.still.ground], box)[1]! : -2

    const eye = this.camera()
    if (this.shot) {
      const h = project(eye, add(this.footage!.take.hips(this.at()), [0, 1, 0], 0.4))
      light = [h[0], h[1]]
    }
    if (t?.plane && struck >= 0) t.cut = lineOf(eye, t.plane.normal, t.plane.through)
    const held = this.gaze
    if (this.shot) this.roomScene(eye, struck, opening, open)
    else if (!held) this.flatScene(eye, light, base, box, struck, opening, open)

    /* near glass, or the close-up that covers it all */
    const head = this.shot && playhead(this.shot.edit, this.shot.t)
    const close = head && head.of !== 'take' ? head.of : null
    const eyes = close && this.eyes[close]
    if (held) this.behold(held.of)
    else if (eyes) {
      const { fps } = eyes.data
      const f = head!.at * fps
      this.used.set(eyes, now)
      this.closeUp(eyes.seek(f, 1), eyes.data, this.eyeX[close] ?? 0.5, close === 'ultra' ? smooth(eyes.frames - 11.5, eyes.frames - 6, f) : 0)
    } else {
      copy(gl, to.scene, to.front)
      this.shards(to.front, to.scene, eye, light, true)
    }

    /* her last drawing is wiped away by one front of light, and behind it stands the painting: she is never there twice */
    const wiped = clamp((now - this.ghostAt) / CUT.wipe)
    const front = lerp(-1, 1, wiped * wiped * (3 - 2 * wiped)) * (A * 0.86 + 0.62)
    if (wiped < 1) {
      gl.disable(gl.BLEND)
      this.into(to.front)
      const p = kit.room.wipe
      p.use()
      p.f('uAspect', A)
      p.f('uFront', front)
      p.tex('uTex', 0, to.old.tex)
      this.full()
    }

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
    f.f('uWash', W.wash)
    const brow = l ? this.point(l.still.face, box) : [0, 0]
    f.f('uFaceAt', brow[0]!, brow[1]!, 0.13 * box[3], !l || held ? 0 : this.shot ? this.landing() : 1)
    f.f('uWater', this.shot ? 0 : W.water * (t && struck >= 0 && opening < 1 ? smooth(0.75, 1, opening) : 1))
    f.f('uBase', base)
    f.f('uRing', Math.min(9, now - this.ringAt))
    f.f('uImpact', t && struck >= 0 && !t.soft && struck < CUT.impact ? 1 : 0)
    f.f('uShake', Math.sin(struck * 97) * shake, Math.cos(struck * 83) * shake)
    f.f('uGrain', this.tier === 'low' ? 0 : 0.022)
    // a shot fills the whole picture; the ground for the type comes back as it lands
    const type = this.shot ? this.landing() : 1
    f.f('uScrim', Math.max(v.scrim, this.tideAt) * type)
    // once she is below the text the ground keeps to the strip the page stands on
    f.f('uScrimRest', lerp(v.scrim, Math.min(v.scrim, 0.12), this.back.open) * type)
    f.f('uScrimOpen', this.back.open)
    f.f('uScrimEnd', this.back.end * type)
    f.f('uLift', (this.back.low + this.back.slip) * type)
    f.f('uScrimFade', v.scrimFade * type)
    f.f('uScrimTop', v.scrimTop * type)
    f.f('uShade', Math.abs(v.shade) > 1.5 ? 1 + (v.shade - 1) * type : v.shade * type)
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
    f.f('uWipe', wiped < 1 ? 1 : 0, front)
    f.f('uVeil', Math.pow(1 - clamp((now - this.veilAt) / CUT.veil), 1.6))
    f.tex('uPic', 0, to.front.tex)
    f.tex('uNear', 1, to.near[0].tex)
    f.tex('uFar', 2, to.far[0].tex)
    this.full()
  }

  /* ----------------------------------------------------------- two scenes */

  private at(): number {
    return this.shot ? playhead(this.shot.edit, this.shot.t).take : 0
  }

  /** A rest: the ground is a flat picture behind her, the glass hangs in the room. */
  private flatScene(eye: Camera, light: readonly [number, number], base: number, box: [number, number, number, number], struck: number, opening: number, open: number): void {
    const { gl, kit, turn: t, time: now } = this
    const to = this.to!
    const W = WORLDS[this.surface]
    const A = this.aspect
    const v = this.view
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
    g.f('uWash', W.wash)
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
    g.f('uSlit', (v.slit * 2 - 1) * A, 0.011 + 0.05 * this.gap.now, A > 1 ? 0.8 : 0.74, v.ajar)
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
    this.heap(this.glass.data, this.glass.count, eye, STAGE.distance)
    this.shards(to.world, to.base, eye, light, false)
    // the smoke stands between the glass and her, in her world alone: it parts with it
    const at = this.stance(box, struck)
    this.smoke(to.world, at, box, false)

    this.parting(struck, opening, open)
    this.figure(to.scene, struck, box, W.invert)
    if (this.tier !== 'low') this.smoke(to.scene, at, box, true)
    // the streak of her blade begins where the inked frame ends: nobody could see it inside.
    // It is as bright as that frame, so it comes no more often: a hurried blow goes without both.
    const drawn = struck - CUT.impact
    if (t && struck >= 0 && !t.soft && drawn >= 0 && drawn < STREAK.gone && !t.film) this.slash(t, drawn, W.glass[2])
  }

  /** The cut opens one world through the other. */
  private parting(struck: number, opening: number, open: number): void {
    const { gl, kit, turn: t } = this
    const to = this.to!
    const W = WORLDS[this.surface]
    const A = this.aspect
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
  }

  /** The shot: one camera in one room, with her drawing standing in it as a card. */
  private roomScene(eye: Camera, struck: number, opening: number, open: number): void {
    const { gl, kit, turn: t, time: now } = this
    const { room } = kit
    const to = this.to!
    const { take, her, glass } = this.footage!
    const W = WORLDS[this.surface]
    const A = this.aspect
    const at = this.at()
    const hips = take.hips(at)
    const body = add(hips, [0, 1, 0], 0.45)
    const middle = sees(eye, hips)[2]
    const px = 2 / this.h

    /* air, letters, water */
    gl.disable(gl.BLEND)
    this.into(to.base)
    const drawing = her && !her.dead ? her.seek(take.drawing(at), 1) : null
    if (her && drawing) this.used.set(her, now)
    const card = take.card(at, her && drawing ? her.showing : undefined)
    const air: Air = { ground: W.ground, key: W.key, glow: W.glow * (this.surface === 'ultra' ? 0.55 : 0.8), shafts: W.shafts, invert: W.invert, water: 1, ink: W.word, deep: W.wordDeep, floor: W.wordFloor }
    const rings = this.rings.map((r) => [r.x, r.z, now - r.at, r.weight])
    // the one inked frame shows her and the line of the cut, and nothing else
    const inked = !!t && struck >= 0 && struck < CUT.impact && !t.soft
    room.paint(eye, A, px, now, inked ? { ...air, glow: 0, shafts: 0, water: 0 } : air, body, inked ? [] : this.words(), rings, drawing && her ? { card, tex: drawing, split: her.data.split, matte: her.data.matte } : null)

    /* light hanging in the air, then the glass behind her */
    copy(gl, to.base, to.world)
    this.into(to.world)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
    const many = this.tier === 'high' ? 420 : this.tier === 'mid' ? 260 : 140
    room.streaks(eye, this.eyeWas ?? eye, A, px, this.fall * 2.2, 0.02 + W.streaks * 0.05, this.surface === 'zero' ? 0.5 : 0.85, W.key, many)
    // the pillars never move, so they are written once and the pieces of the shot after them
    this.pile.raw.set(PILLARS)
    const n = PILLARS.length / FLOATS + (glass ? fillShot(glass, at, this.pile.raw.subarray(PILLARS.length)) : 0)
    this.pile.count = n
    this.heap(null, inked ? 0 : n, eye, middle)
    this.shards(to.world, to.base, eye, light2(eye, body), false, true)
    this.shards(to.world, to.base, eye, light2(eye, body), false)

    // the one inked frame is hers alone: the old world is already gone from it
    this.parting(struck, inked ? 1 : opening, open)

    /* her, between the two halves of every arc of light */
    this.arcs(to.scene, eye, middle, 1)
    // a drawing that is late may still belong to the world before the blow: it keeps the colours it was made in
    const own = her && drawing ? WORLDS[take.world((her.showing + 0.01) / take.file.fps, this.shot!.first).surface].invert : 0
    if (drawing && her) this.stand(to.scene, eye, card, drawing, her, own, struck)
    this.arcs(to.scene, eye, middle, -1)
    this.eyeWas = { p: eye.p, q: eye.q }
  }

  /** Her eyes over the whole picture. The gold one ends in light, and that light is still there when the shot goes on. */
  private closeUp(tex: WebGLTexture | null, { w, h, split }: { w: number; h: number; split: number }, x: number, white = 0, rest?: Required<View>): void {
    const { gl, kit } = this
    const to = this.to!
    if (!tex) return rest ? undefined : copy(gl, to.scene, to.front)
    const shape = w / (h * split) / this.aspect
    gl.disable(gl.BLEND)
    this.into(to.front)
    const p = kit.room.insert
    p.use()
    if (rest) {
      // as the picture of a scene: both of them from edge to edge, or one on a tall screen, on the line the scene gives them
      const now = this.time
      const across = (this.aspect > 1 ? 0.976 : 0.47) - 0.008 * Math.sin(now * 0.34)
      const tall = across * shape
      const cx = clamp((this.aspect > 1 ? 0.5 : x) + this.aim.x * 0.006, across / 2, 1 - across / 2)
      p.f('uFit', across, tall, cx, 0.485 - (0.5 - rest.y) * tall - this.aim.y * 0.004)
    } else {
      // it fills any screen. A tall one keeps the whole iris in the picture; above and below, the painting runs on out of focus
      const across = Math.max(Math.min(1, 1 / shape), Math.min(1, 0.47))
      p.f('uFit', across, Math.min(across * shape, shape > 1 ? 9 : 1), clamp(x, across / 2, 1 - across / 2), shape > 1 ? 0.5 - 0.03 * Math.min(1, shape - 1) : 0.5)
    }
    p.f('uStep', 1 / w, 1 / (h * split))
    p.f('uSplit', split)
    p.f('uShare', 1)
    p.f('uInvert', 0)
    p.f('uWhite', white)
    p.tex('uTex', 0, tex)
    this.full()
  }

  /** Her eyes as the picture of a scene. */
  private behold(surface: SurfaceId): void {
    this.idle()
    const eye = this.eye(surface)
    const still = this.portraits.get(surface)
    if (eye) {
      this.used.set(eye, this.time)
      this.closeUp(this.lid(eye), eye.data, this.eyeX[surface] ?? 0.5, 0, this.view)
    } else if (still) this.closeUp(still.tex, { w: still.w, h: still.h, split: 1 }, still.x, 0, this.view)
  }

  /** Her drawing, standing in the room. */
  private stand(into: Target, eye: Camera, card: Card, tex: WebGLTexture, her: Reel, invert: number, struck: number): void {
    const { gl, kit } = this
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    const p = kit.room.card
    p.use()
    kit.room.eye(p, eye, this.aspect)
    kit.room.stand(p, card)
    p.f('uTime', this.time)
    p.f('uShare', 1)
    p.f('uWash', WORLDS[this.surface].wash)
    p.i('uAtlas', 1)
    p.f('uAtlasSplit', her.data.split)
    p.f('uAtlasMatte', her.data.matte[0], her.data.matte[1])
    p.f('uPre', 0)
    p.f('uShape', 0)
    p.f('uInvert', invert)
    p.f('uFlash', struck >= 0 ? 0.22 * Math.exp(-struck * 16) : 0)
    p.tex('uRelief', 1, null)
    this.between(p, true)
    p.tex('uTex', 0, tex)
    gl.bindVertexArray(kit.empty)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** The half of every arc that lies behind her (1) or in front of her (-1). */
  private arcs(into: Target, eye: Camera, middle: number, side: 1 | -1): void {
    const now = this.time
    this.sweeps = this.sweeps.filter((s) => now - s.at < 0.75)
    if (!this.sweeps.length) return
    const { gl, kit } = this
    const p = kit.room.sweep
    const W = WORLDS[this.surface]
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
    p.use()
    kit.room.eye(p, eye, this.aspect)
    p.fv('uEdge', 3, W.glass[2])
    p.f('uPx', 2 / this.h)
    p.f('uDeep', middle)
    p.f('uSide', side)
    for (const s of this.sweeps) {
      const age = now - s.at
      const w: Sweep = { at: s.middle, normal: s.normal, from: s.from, span: s.span, head: 0.3 + outQuart(age / 0.13) * 1.25, fade: 1 - smooth(0.2, 0.75, age), thick: s.thick * (1 - 0.8 * smooth(0.05, 0.6, age)), radius: s.radius * (1 + 0.22 * smooth(0, 0.7, age)) }
      p.fv('uAt', 3, w.at)
      p.fv('uN', 3, w.normal)
      p.fv('uFrom', 3, w.from)
      p.f('uSpan', w.span)
      p.f('uHead', w.head)
      p.f('uFade', w.fade)
      p.f('uThick', w.thick)
      p.f('uRadius', w.radius)
      this.full()
    }
  }

  /** The word of the world the shot is in. At the end it stands exactly where the page will write it. */
  private words(): Word[] {
    const { take } = this.footage!
    const surface = this.surface
    const text = `Skill ${surface.toUpperCase()}`
    const art = this.wordArt(text)
    const rest = take.file.stations[surface]
    const v = this.want
    const A = this.aspect
    const hh = Math.min((v.wordW * A) / art.ratio, v.wordH)
    const box: [number, number, number, number] = [(v.wordX * 2 - 1) * A, 1 - v.wordBase * 2 + hh, hh * art.ratio, hh]
    let place: { at: Place; half: number; high: number }
    if (rest) {
      const r = this.restCamera(false, surface)
      const c: Camera = { ...r, p: onto(rest.stage, [0, STAGE.eye[surface], STAGE.distance]), q: [0, Math.sin(rest.stage[3] / 2), 0, Math.cos(rest.stage[3] / 2)] }
      place = wordPlace(c, box, STAGE.distance + 5.2, rest.stage[3])
    } else {
      // where nothing was painted, the letters stand in the water, across from where the shot first settles
      const c = take.camera(1.1, A)
      const ahead = rotate(c.q, [0, 0, -1])
      const yaw = Math.atan2(-ahead[0], -ahead[2])
      const hips = take.hips(1.1)
      const high = 3.1
      place = { at: [hips[0] - Math.sin(yaw) * 6, 0, hips[2] - Math.cos(yaw) * 6, yaw], half: (high * art.ratio) / 2, high }
    }
    return [{ tex: art.tex, px: this.tier === 'low' ? 1024 : 2048, ...place, on: 1 }]
  }

  /** Sorts the glass once for both sides of her. */
  private heap(data: Float32Array | null, n: number, eye: Camera, middle: number): void {
    this.pile.count = Math.min(n, MAX_PIECES)
    if (data) this.pile.raw.set(data.subarray(0, this.pile.count * FLOATS))
    this.run = this.pile.sort(eye, middle)
    this.kit.room.hand(this.run.data, this.run.all)
  }

  private run: { data: Float32Array; far: number; all: number } = { data: new Float32Array(0), far: 0, all: 0 }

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
        const { frames = loop.frames, blinks } = this.lids[this.surface] ?? {}
        const at = (s: number) => restFrame(s - this.loopFrom, loop.data.fps, Math.min(frames, loop.frames), blinks)
        const key = `rest-${this.surface}`
        // a blink, and the end of the loop, lead somewhere else in the file: that is asked for a moment before it is due
        const tex = loop.seek(at(now), 1, at(now + 0.25))
        if (tex) return (this.held = { key, tex, reel: loop })
        // a late picture holds the one before it; the still would be a step back in her breath
        if (this.held?.key === key && this.used.has(loop)) return this.held
      }
    }
    const l = this.loaded.get(this.surface)
    return l ? { key: `still-${this.surface}`, tex: l.tex, reel: null } : null
  }

  /** Seconds the parting of the worlds has been going on. In a flying shot it goes faster, because the camera is already on. */
  private since(t: Turn): number {
    return t.struck < 0 ? -1 : (this.time - t.struck - (t.soft ? 0 : CUT.impact)) * (this.shot ? 1.55 : 1)
  }

  /** For whatever is drawn over two worlds at once: the cut, and which side of the inversion lies on each side of it. */
  private between(p: Program, over: boolean): void {
    const t = this.turn
    const now = WORLDS[this.surface].invert
    const since = t ? this.since(t) : -1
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
    if (this.shot && this.footage) {
      const head = playhead(this.shot.edit, this.shot.t)
      const reel = head.of === 'take' ? this.footage.her : this.eyes[head.of]
      if (!reel || reel.dead) return true
      reel.seek(head.of === 'take' ? this.footage.take.drawing(head.take) : head.at * reel.data.fps, 1)
      return reel.exact
    }
    const eye = this.gaze && this.eyes[this.gaze.of]
    if (eye && !eye.dead) {
      this.lid(eye)
      return eye.exact
    }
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
    if (src.reel) this.used.set(src.reel, now)
    if (this.swap?.from.reel) this.used.set(this.swap.from.reel, now)
    this.idle()
    const k = this.swap ? clamp((now - this.swap.at) / CUT.swap) : 1
    if (k >= 1) this.swap = null
    if (this.swap) this.paint(into, this.swap.from, 1, struck, box, invert)
    this.paint(into, src, k, struck, box, invert)
  }

  /** Which of her painted lids lies over her eyes in this moment; below zero while they are open. */
  private wink(): number {
    if (!this.lidArt.has(this.surface)) return -1
    const k = Math.floor((this.time - this.winkAt) * 24)
    if (k < 0) return -1
    if (k < WINK.length) return WINK[k]!
    this.winkAt = this.time + 2.4 + 4.2 * Math.abs(Math.sin(this.time * 57.3))
    return -1
  }

  private used = new Map<Reel, number>()

  /** A reel nobody has looked at for a while gives its decoder and pictures back. */
  private idle(): void {
    for (const [reel, at] of this.used) {
      if (this.time - at < 0.6) continue
      reel.rest()
      this.used.delete(reel)
    }
  }

  /** Where the picture of her stands in this moment: the weight of the blow, her breath and the pointer. */
  private stance(box: readonly [number, number, number, number], struck: number): { cx: number; cy: number; hw: number; hh: number; roll: number; flash: number } {
    const { turn: t, time: now } = this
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
      // one who arrives by herself needs no push
      const left = acts && !this.limbs.has(this.surface) ? 1 - springStep(struck, 11, 0.62) : 0
      cx += t.way[0] * 0.13 * left
      cy += t.way[1] * 0.13 * left
      size = 1 + 0.1 * left
      roll = -t.way[0] * 0.07 * left
      flash = (this.limbs.has(this.surface) ? 0.1 : acts ? 0.4 : 0.2) * Math.exp(-struck * 16)
    }
    const drift = this.surface === 'zero' ? 0.12 : 1
    cy += Math.sin(now * 0.55) * 0.011 * drift
    cx += this.aim.x * 0.016 + Math.sin(now * 0.31) * 0.004 * drift
    cy -= this.aim.y * 0.008
    roll += Math.sin(now * 0.37) * 0.006 * drift + this.entrance().tilt
    return { cx, cy, hw: hw * size, hh: hh * size, roll, flash }
  }

  /** Her arms as they are held now, for a painting that has them apart. */
  private holds(late = 0): Arms {
    return arms(this.time - this.arrivedAt - late, this.time - late, this.winding())
  }

  private limbUniforms(p: Program, still: Still): void {
    const { right, left } = still.limbs!
    p.fv('uJoint', 2, [...right.shoulder, ...right.elbow, ...right.wrist, ...left.shoulder, ...left.elbow, ...left.wrist])
  }

  /** The smoke of her blades, behind her or, thinner, in front of the steel. */
  private smoke(into: Target, at: ReturnType<Stage['stance']>, box: readonly [number, number, number, number], near: boolean): void {
    const l = this.loaded.get(this.surface)
    const art = this.auras.get(this.surface)
    const own = l?.still.aura
    if (!l || !art || !own || !l.still.limbs) return
    const { gl, kit, time: now } = this
    const { rect, limbs: { right, left } } = l.still
    const since = now - this.arrivedAt
    const b = burn(since, now, (now - this.shineAt) % SWELL, this.winding())
    if (b.front <= 0 && b.halo <= 0) return
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    const p = kit.aura
    p.use()
    this.place(p, at, rect)
    p.f('uPad', 0.34)
    p.f('uShape', (rect.w * box[2]) / (rect.h * box[3]))
    p.f('uTime', now)
    p.f('uTop', own.top)
    p.f('uLevel', b.level)
    p.f('uFront', b.front)
    p.f('uPower', b.power)
    p.f('uHalo', b.halo)
    p.f('uNear', near ? 1 : 0)
    p.f('uFine', this.tier === 'high' ? 1 : 0)
    p.f('uPeriod', 3.4)
    this.limbUniforms(p, l.still)
    p.fv('uBlade', 2, [...right.guard, ...right.point, ...left.guard, ...left.point])
    // smoke hangs back behind the sword it comes from
    const behind = this.holds(near ? 0.02 : 0.07)
    p.fv('uBend', 3, [...behind.right, ...behind.left])
    const g = WORLDS[this.surface].glass
    p.fv('uDeep', 3, [0.62, 0.34, 0.07])
    p.fv('uGold', 3, g[2])
    p.fv('uWhite', 3, g[4])
    this.between(p, near)
    if (!near) p.i('uMode', 0)
    p.tex('uSmoke', 0, art.tex)
    p.tex('uFig', 1, l.tex)
    gl.bindVertexArray(kit.empty)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** Puts the corners of a picture where she stands. */
  private place(p: Program, { cx, cy, hw, hh, roll }: ReturnType<Stage['stance']>, rect: Still['rect']): void {
    const s = Math.sin(roll)
    const c = Math.cos(roll)
    const ox = (rect.x + rect.w / 2) * 2 - 1
    const oy = 1 - (rect.y + rect.h / 2) * 2
    p.f('uAspect', this.aspect)
    p.f('uBox', cx + ox * hw * c - oy * hh * s, cy + ox * hw * s + oy * hh * c, rect.w * hw, rect.h * hh)
    p.f('uRoll', roll)
  }

  private paint(into: Target, src: Source, share: number, struck: number, box: [number, number, number, number], invert: number): void {
    const l = this.loaded.get(this.surface)
    if (!l) return
    const { gl, kit, turn: t, time: now } = this
    const { cx, cy, hw, hh, roll, flash } = this.stance(box, struck)
    const rect = src.reel ? { x: 0, y: 0, w: 1, h: 1 } : l.still.rect
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    const p = kit.figure
    p.use()
    this.place(p, { cx, cy, hw, hh, roll, flash }, rect)
    p.f('uTime', now)
    p.f('uShare', share)
    const cut = src.reel ? undefined : this.limbs.get(this.surface)
    const jointed = !!cut && !!l.still.limbs
    p.f('uPad', jointed ? 0.3 : 0)
    p.i('uArms', jointed ? 1 : 0)
    p.tex('uLimbs', 4, cut?.tex ?? null)
    if (jointed) {
      const is = this.holds()
      const was = this.holds(1 / 40)
      this.limbUniforms(p, l.still)
      p.fv('uBend', 3, [...is.right, ...is.left])
      p.fv('uWas', 3, [...was.right, ...was.left])
    }
    p.i('uAtlas', src.reel ? 1 : 0)
    p.f('uAtlasSplit', src.reel ? src.reel.data.split : 1)
    p.f('uAtlasMatte', src.reel ? src.reel.data.matte[0] : 1, src.reel ? src.reel.data.matte[1] : 1)
    p.f('uPre', !src.reel && l.still.negative ? 1 : 0)
    p.f('uAlive', 1 + 1.6 * (t && struck >= 0 ? Math.exp(-struck * 3) : 0) + Math.min(1.2, Math.abs(this.rush) * 0.3))
    // a washed picture takes no prism: its shimmer would only clip what the wash has already lifted
    p.f('uPrism', WORLDS[this.surface].wash ? 0 : 1)
    p.f('uFlash', flash)
    p.f('uGold', this.surface === 'ultra' ? 1 : 0)
    p.f('uWash', WORLDS[this.surface].wash)
    this.modelled(p, src, l.still, struck, invert)
    p.f('uCalm', (l.still.face[0] - rect.x) / rect.w, (l.still.face[1] - rect.y) / rect.h, 0.05 / rect.h)
    const root = new Float32Array(12)
    const flow = new Float32Array(12)
    l.still.sway.slice(0, 3).forEach((z, i) => {
      root.set([z.root[0], z.root[1], z.reach, z.amp], i * 4)
      const n = Math.hypot(z.dir[0], z.dir[1]) || 1
      flow.set([z.dir[0] / n, z.dir[1] / n, z.waves, z.pace], i * 4)
    })
    const { flow: moves, lids } = l.still
    const map = !src.reel && moves ? this.flows.get(this.surface) : undefined
    p.f('uMove', map ? moves!.amp : 0, moves?.waves ?? 0, moves?.pace ?? 0, (rect.h * hh) / Math.max(1e-6, rect.w * hw))
    p.tex('uMap', 2, map?.tex ?? null)
    const step = !src.reel && lids ? this.wink() : -1
    const { star } = l.still
    p.f('uStar', star?.[0] ?? 0, star?.[1] ?? 0, star?.[2] ?? 1, star && !src.reel && step <= 0 ? glint(now - this.arrivedAt, now) : 0)
    p.f('uLid', step, lids?.frames ?? 1)
    p.f('uLidBox', ...(lids?.box ?? ([0, 0, 1, 1] as const)))
    p.tex('uLids', 3, step < 0 ? null : (this.lidArt.get(this.surface)?.tex ?? null))
    p.fv('uRoot', 4, root)
    p.fv('uFlow', 4, flow)
    p.tex('uTex', 0, src.tex)
    gl.bindVertexArray(kit.empty)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** What the relief needs: how far she leans, the lamp that follows the pointer, and the light of the parting worlds. */
  private modelled(p: Program, src: Source, still: Still, struck: number, invert: number): void {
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
    // the light of an open door falls on her from where it stands
    if (this.view.ajar > 0.5) p.f('uLamp', (this.view.slit * 2 - 1) * A, 0.12, 0.22)
    else p.f('uLamp', idle ? Math.sin(now * 0.37) * A * 0.9 : this.aim.x * A, idle ? 0.35 + Math.cos(now * 0.29) * 0.5 : -this.aim.y, 0.3)
    const ink = invert ? W.glass[2].map((c) => 1 - c) : W.glass[2]
    p.fv('uLampInk', 3, ink.map((c) => (W.wash ? 0 : (c * 0.7 + 0.3) * 0.5)))
    p.fv('uEdge', 3, ink)
    this.between(p, true)
    if (!t || struck < 0 || !t.mode) {
      p.f('uBlow', 0)
      return
    }
    const since = struck - (t.soft ? 0 : CUT.impact)
    // two worlds locking together are brightest when they meet; one bursting open, when it bursts
    const { shut } = CUT
    p.f('uBlow', t.mode === 2 ? 0.5 + 1.3 * smooth(0.2 * shut, shut, since) * Math.exp(-Math.max(0, since - shut) * 5) : (this.limbs.has(this.surface) ? 0.7 : 1.7) * Math.exp(-struck * 2.4))
  }

  private slash(t: Turn, since: number, edge: readonly number[]): void {
    const { gl, kit } = this
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
    const p = kit.slash
    p.use()
    const a = t.cut[2]
    const R = 1.9
    p.f('uAspect', this.aspect)
    p.fv('uEdge', 3, edge)
    // a line, not a cloud: thinner on an upright screen, where she fills the width
    p.f('uThick', 0.2 * Math.min(1, 0.4 + 0.5 * this.aspect) * (1 - 0.75 * smooth(0.02, STREAK.gone, since)))
    // most of the way across in the first picture, whole in the third, then it runs out after its own tip
    p.f('uHead', 0.62 + outQuart(since / STREAK.across) * 0.5 + 0.7 * smooth(STREAK.across, STREAK.gone, since))
    p.f('uFade', 1 - smooth(0.12, STREAK.gone, since))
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

  /** The light that passes through the glass: with every blow, and now and then while she rests. How much, and where its front stands. */
  private shine(): [number, number] {
    const wide = this.aspect + 1
    const blow = this.time - this.shineAt
    if (blow < 1.1) return [1 - smooth(0.7, 1.1, blow), lerp(-wide, wide, blow / 0.95)]
    const rest = (this.time - this.shineAt) % 11
    return rest > 7.5 && rest < 10 && !this.shot ? [0.55 * smooth(7.5, 8, rest) * (1 - smooth(9.4, 10, rest)), lerp(-wide, wide, (rest - 7.5) / 2.4)] : [0, 9]
  }

  /** The glass on one side of her, or, with `mirror`, all of it as the water shows it. */
  private shards(into: Target, from: Target, eye: Camera, light: readonly number[], front: boolean, mirror = false): void {
    const { far, all } = this.run
    if (mirror ? !all : front ? all <= far : far <= 0) return
    const { gl, kit } = this
    const W = WORLDS[this.surface]
    this.into(into)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(mirror ? gl.FRONT : gl.BACK)
    const p = kit.room.crystal
    p.use()
    kit.room.eye(p, eye, this.aspect)
    // the far glass belongs to its own world and is cut with it; the near glass hangs in front of both
    this.between(p, front)
    p.f('uMirror', mirror ? 1 : 0)
    p.f('uSea', this.shot ? 1 : 0)
    p.f('uFog', this.shot ? 1 : 0)
    p.f('uFocus', this.shot ? sees(eye, this.footage!.take.hips(this.at()))[2] : STAGE.distance)
    p.f('uRes', this.w, this.h)
    p.f('uTime', this.time)
    p.f('uInvert', W.invert)
    p.f('uWash', W.wash)
    p.f('uShine', ...this.shine())
    p.f('uLight', light[0]!, light[1]!)
    p.fv('uGlass', 3, W.glass.flat())
    p.tex('uPic', 0, from.tex)
    kit.room.draw(front && !mirror ? far : 0, front || mirror ? all : far)
    gl.disable(gl.CULL_FACE)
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
function around(film: Pick<Film, 'contact' | 'dir' | 'span'>): [number, number] {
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
  const [lead, rest] = around(film)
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
    return lerp(0.22, 1, Math.pow(clamp(since / CUT.shut), 1.35))
  }
  if (since < CUT.hold) return 0.004 + 0.02 * (since / CUT.hold)
  return lerp(0.024, 1, 1 - Math.pow(1 - clamp((since - CUT.hold) / CUT.open), 3))
}

const light2 = (c: Camera, p: Vec3): [number, number] => {
  const q = project(c, p)
  return [q[0], q[1]]
}

function full(v: View): Required<View> {
  return { word: '', wordX: 0.5, wordBase: 0.6, wordW: 1, wordH: 1, scrim: 0, scrimFade: 0, scrimTop: 0, shade: 0, shadeTo: 0.5, face: 0, eyes: false, slit: 0.5, ajar: 0, ...v }
}
