import type { RungId, SurfaceId } from '../product.js'

/**
 * The pictures the pages behind the front page open with. They are shot on the front page's own set
 * (front/stage): same paintings, same glass, same light, another camera and another word. Nothing is drawn
 * for them. `node scripts/shoot.mjs` takes them again into assets/shots.
 */
/** What the stage is told, as far as a shot uses it: front/stage/types.ts, `View`. Everything is a share of the picture. */
export interface View {
  /** where the lens of her state looks, and how tall her stage stands */
  x: number
  y: number
  h: number
  /** the word behind her: its middle, the line it stands on, how tall, and the most it may be wide */
  word?: string
  wordX?: number
  wordBase?: number
  wordH?: number
  wordW?: number
  /** how much of the bottom is plain ground, how far it takes to get there, and the same for the top */
  scrim?: number
  scrimFade?: number
  scrimTop?: number
  /** the side that carries type: how dark, and up to where */
  shade?: number
  shadeTo?: number
  /** her eyes, close, instead of her */
  face?: number
  eyes?: boolean
  /** the door: where it stands, and that it stands open */
  slit?: number
  ajar?: number
}

export interface Shot {
  surface: SurfaceId
  rung: RungId
  /** the frame for a picture of this shape (width / height) */
  view(aspect: number): View
}

/** The lens of each state (front/pack-v6): how close it is, and what point of her stage it looks at. */
const LENS: Record<SurfaceId, readonly [zoom: number, x: number, y: number]> = {
  zero: [1.153, 0.522, 0.615],
  heaven: [1.0526, 0.5, 0.5],
  hell: [1, 0.5, 0.5],
  ultra: [1.04, 0.399, 0.501],
}
type Point = readonly [x: number, y: number]

/** Puts a point of her stage (her face, a hand) at a point of the picture, at a size. */
const put = (surface: SurfaceId, aspect: number, point: Point, at: Point, h: number): Pick<View, 'x' | 'y' | 'h'> => {
  const [zoom, x, y] = LENS[surface]
  const high = h * zoom
  return { x: at[0] - ((point[0] - x) * 0.75 * high) / aspect, y: at[1] - (point[1] - y) * high, h }
}

const FACE: Record<SurfaceId, Point> = { zero: [0.472, 0.425], heaven: [0.595, 0.249], hell: [0.4525, 0.2705], ultra: [0.404, 0.376] }
/** Heaven's open hand, and the crystal over it; and her blade. */
const HAND: Point = [0.864, 0.5]
const BLADE: Point = [0.3, 0.2]

const WIDE = { scrim: 0.03, scrimFade: 0.17, scrimTop: 0.12, shade: -0.82, shadeTo: 0.4 }
/** the ground comes up to where the line lies */
const LOW = { scrim: 0.13, scrimFade: 0.22 }
const TALL = { scrim: 0.06, scrimFade: 0.3, scrimTop: 0.12 }

interface Frame extends Omit<View, 'x' | 'y' | 'h'> { point?: Point; at: Point; h: number }
const shot = (surface: SurfaceId, rung: RungId, wide: Frame, tall: Frame): Shot => ({
  surface,
  rung,
  view: (aspect) => {
    const { point = FACE[surface], at, h, ...rest }: Frame = aspect > 1 ? { ...WIDE, ...wide } : { ...TALL, ...tall }
    // her eyes, close, are framed by the line they lie on
    return { ...rest, ...(rest.eyes ? { x: at[0], y: at[1], h } : put(surface, aspect, point, at, h)) }
  },
})

export const SHOTS = {
  /** what is summoned comes to an open hand */
  how: shot('heaven', 'low',
    { at: [0.7, 0.36], h: 1.76, word: 'SUMMON', wordX: 0.65, wordBase: 0.7, wordH: 0.54, wordW: 0.62 },
    { at: [0.57, 0.28], h: 1.12, word: 'SUMMON', wordBase: 0.46, wordH: 0.3, wordW: 0.96 }),
  /** the four modes: the word is what each one does, and the lower part is left to the line */
  zero: shot('zero', 'zero',
    { at: [0.745, 0.36], h: 1.34, word: 'ZERO', wordX: 0.74, wordBase: 0.6, wordH: 0.42, wordW: 0.42, ...LOW },
    { at: [0.5, 0.3], h: 1.02, word: 'ZERO', wordBase: 0.44, wordH: 0.36, wordW: 0.94 }),
  heaven: shot('heaven', 'low',
    { at: [0.77, 0.33], h: 1.95, word: 'CONVERGE', wordX: 0.705, wordBase: 0.6, wordH: 0.4, wordW: 0.55, ...LOW },
    { at: [0.57, 0.27], h: 1.08, word: 'CONVERGE', wordBase: 0.42, wordH: 0.3, wordW: 0.96 }),
  hell: shot('hell', 'high',
    { at: [0.735, 0.31], h: 1.5, word: 'EXPLORE', wordX: 0.722, wordBase: 0.6, wordH: 0.42, wordW: 0.52, ...LOW },
    { at: [0.44, 0.31], h: 1.06, word: 'EXPLORE', wordBase: 0.46, wordH: 0.3, wordW: 0.96 }),
  ultra: shot('ultra', 'ultra',
    { at: [0.735, 0.35], h: 1.42, word: 'ULTRA', wordX: 0.73, wordBase: 0.58, wordH: 0.42, wordW: 0.5, ...LOW },
    { at: [0.44, 0.38], h: 1.0, word: 'ULTRA', wordBase: 0.45, wordH: 0.32, wordW: 0.96 }),
  /** a door of light, already open a little */
  start: shot('zero', 'zero',
    { at: [0.815, 0.36], h: 1.42, word: '', slit: 0.575, ajar: 1 },
    { at: [0.4, 0.33], h: 1.1, word: '', slit: 0.86, ajar: 1 }),
  /** the slash, and her blade across it */
  commands: shot('heaven', 'low',
    { point: BLADE, at: [0.79, 0.46], h: 2.25, word: '/', wordX: 0.62, wordBase: 1.02, wordH: 1.16, wordW: 0.5, shade: -0.7, shadeTo: 0.3 },
    { point: BLADE, at: [0.6, 0.36], h: 1.7, word: '/', wordX: 0.36, wordBase: 0.78, wordH: 0.86, wordW: 0.9 }),
  /** held up to the light */
  tested: shot('heaven', 'low',
    { point: HAND, at: [0.715, 0.655], h: 3.15, word: 'TESTED', wordX: 0.727, wordBase: 0.5, wordH: 0.48, wordW: 0.47, shade: -0.96, shadeTo: 0.42 },
    { point: HAND, at: [0.72, 0.5], h: 2.6, word: 'TESTED', wordBase: 0.4, wordH: 0.28, wordW: 0.96 }),
  /** she looks back */
  console: shot('heaven', 'low',
    { at: [0.5, 0.36], h: 2.3, word: '', face: 1, eyes: true, scrim: 0.24, scrimFade: 0.26, scrimTop: 0.16, shade: 0 },
    { at: [0.5, 0.4], h: 1.5, word: '', face: 1, eyes: true, scrim: 0.1, scrimFade: 0.2 }),
  /** a portrait */
  gaia: shot('zero', 'zero',
    { at: [0.715, 0.45], h: 2.6, word: 'LUCY', wordX: 0.675, wordBase: 0.7, wordH: 0.58, wordW: 0.55 },
    { at: [0.5, 0.36], h: 1.9, word: 'LUCY', wordBase: 0.5, wordH: 0.44, wordW: 0.95 }),
} satisfies Record<string, Shot>

export type ShotId = keyof typeof SHOTS

/** The same face four times, at the same size and in the same place: one person, four states. Taller than wide. */
const face = (surface: SurfaceId, rung: RungId, h: number, at: Point = [0.5, 0.45]): Shot => ({
  surface,
  rung,
  view: (aspect) => ({ word: '', scrim: 0.02, scrimFade: 0.2, scrimTop: 0, ...put(surface, aspect, FACE[surface], at, h) }),
})
export const FACES: Record<SurfaceId, Shot> = {
  zero: face('zero', 'zero', 2.2),
  heaven: face('heaven', 'low', 3.3),
  hell: face('hell', 'high', 3.3),
  ultra: face('ultra', 'ultra', 3.1),
}
