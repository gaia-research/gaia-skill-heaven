import type { SurfaceId } from '../../product'

/** A rectangle on her shared 3:4 stage: 0..1 of its width and height, y down. */
export interface Rect { x: number; y: number; w: number; h: number }

/** A part of a still that streams: it swings about `root` and grows looser along `dir`. */
export interface Sway {
  root: readonly [number, number]
  dir: readonly [number, number]
  /** distance from the root at which it is fully loose, in picture heights */
  reach: number
  /** widest swing, in picture heights */
  amp: number
  waves: number
  pace: number
}

export interface Still {
  src: string
  /** where the picture sits on the shared stage, so all four are one size */
  rect: Rect
  /** centre of her face on the shared stage */
  face: readonly [number, number]
  /** what the glass gathers around: her sword hand or the thing summoned */
  focus: readonly [number, number]
  /** lowest point of contact with the water, on the shared stage */
  ground?: number
  /** delivered already inverted (the v5 Hell master) */
  negative?: boolean
  sway: readonly Sway[]
}

/** A filmed move between two rests. It is played backwards for the opposite direction. */
export interface Move {
  src: string
  /** the same move for phones */
  small?: string
  from: SurfaceId
  to: SurfaceId
  /** frame on which the blade lands; the world changes on it */
  contact: number
  /** where and at what angle it lands: a point of her stage, and radians */
  cut?: readonly [number, number, number]
}

export interface LucyPack {
  id: string
  stills: Record<SurfaceId, Still>
  /** smaller pictures for phones and slow lines */
  small?: Partial<Record<SurfaceId, string>>
  moves?: readonly Move[]
  /** the living rest of a state: a seamless loop that starts and ends on its still */
  loops?: Partial<Record<SurfaceId, { src: string; small?: string }>>
}

/** How a scene frames her. Fractions of the viewport unless noted. */
export interface View {
  /** centre of her stage */
  x: number
  y: number
  /** height of her stage, in viewport heights */
  h: number
  /** the word behind her, or none */
  word?: string
  /** centre height of the word and its width (1 = the whole viewport) */
  wordY?: number
  wordW?: number
  wordX?: number
  /** share of the picture, from the bottom, that is solid ground for type, and the fade above it */
  scrim?: number
  scrimFade?: number
  /** a fade at the top, for the bar */
  scrimTop?: number
  /** the side that carries type: -1 left, 1 right, with a strength; 2 shades both sides (1 + strength) */
  shade?: number
  /** how far across the shade begins, from the far side (0..1) */
  shadeTo?: number
}

export type Tier = 'high' | 'mid' | 'low'

export interface StageEvents {
  /** the blade has landed: the picture now shows `surface` */
  onStrike?(surface: SurfaceId): void
  /** the move is over and she is at rest */
  onRest?(surface: SurfaceId): void
  onTier?(tier: Tier): void
  /** the graphics context cannot be kept */
  onLost?(): void
}
