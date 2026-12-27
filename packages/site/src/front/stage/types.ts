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
  /** size of the file, so the loading screen can name a true total before the first byte */
  bytes: number
  /** where the picture sits on the shared stage, so all four are one size */
  rect: Rect
  /** centre of her face on the shared stage */
  face: readonly [number, number]
  /** what the glass gathers around: her sword hand or the thing summoned */
  focus: readonly [number, number]
  /** lowest point of contact with the water, on the shared stage */
  ground?: number
  /** one lens for all four states would leave the seated one small: how much closer the camera goes, and at what point of her stage it looks */
  camera?: { zoom: number; at: readonly [number, number] }
  /** delivered already inverted (the v5 Hell master) */
  negative?: boolean
  sway: readonly Sway[]
  /** which way her surface faces (red, green) and how near it is (blue): lets light and the pointer move over a drawing */
  relief?: Lighter
  /** how the painting moves by itself (film/flow.py): which way each lock and hem swings and how far along the wave it is */
  flow?: Lighter & { amp: number; waves: number; pace: number }
  /** her lids coming down, painted, side by side in one strip; `box` is where they lie on the picture (x, y, width, height) */
  lids?: Lighter & { box: readonly [number, number, number, number]; frames: number }
  /** her eyes, close, as one painting */
  eyes?: Lighter & { x?: number }
  /** painted light that rises from what she holds, on black: three strengths, one above the other. `top` is the share of the picture above it that stays free */
  aura?: Lighter & { top: number }
  /** which part of the painting is an arm and the sword in its hand, and where those turn (shares of the picture; her right arm first) */
  limbs?: Lighter & { right: Limb; left: Limb }
  /** the middle of an open eye that owns a star, and half its height (shares of the picture) */
  star?: readonly [number, number, number]
}

/** The joints of one arm and the two ends of the steel in its hand. */
export interface Limb {
  shoulder: readonly [number, number]
  elbow: readonly [number, number]
  wrist: readonly [number, number]
  guard: readonly [number, number]
  point: readonly [number, number]
}

export interface Lighter {
  src: string
  bytes: number
}

/** A filmed move between two rests. It is played backwards for the opposite direction. */
export interface Move {
  src: string
  bytes: number
  /** the same move for phones */
  small?: Lighter
  from: SurfaceId
  to: SurfaceId
  /** frame on which the blade lands; the world changes on it */
  contact: number
  /** where and at what angle it lands: a point of her stage, and radians */
  cut?: readonly [number, number, number]
  /** the part of it the opening uses, first and last frame: a performance has no pauses */
  opening?: readonly [number, number]
}

/** A living rest: a seamless loop. Behind its own `frames` lie her blinks, each with the picture it replaces, where it starts and how long it is. */
export interface Rest extends Lighter {
  small?: Lighter
  frames?: number
  blinks?: readonly (readonly [number, number, number])[]
}

export interface LucyPack {
  id: string
  stills: Record<SurfaceId, Still>
  /** smaller pictures for phones */
  small?: Partial<Record<SurfaceId, Lighter>>
  /** what the footage is made of; a browser that cannot play it is never asked to download any */
  film?: { codec: string; w: number; h: number }
  moves?: readonly Move[]
  /** the living rest of a state: a seamless loop that starts and ends on its still */
  loops?: Partial<Record<SurfaceId, Rest>>
  /** the glass behind her in each state, drawn: a small file of lines, not footage */
  wings?: Partial<Record<SurfaceId, Lighter>>
  /** Footage the stage can play and the page does not ask for at present. */
  /** the long take: one shot through all four states, with its glass */
  take?: {
    /** the camera, her place in the room, her blades and every blow */
    path: Lighter
    her: Lighter & { small?: Lighter }
    glass: Lighter
    /**
     * Her eyes, close. The shot stops the world for Hell's tear and Ultra's gold, from one second of it to another.
     * On the cover each comes before the blow of the state a visitor asks for. `x` is what a narrow screen must keep in
     * the picture, from the left.
     */
    eyes?: { from: number; to: number; of: Partial<Record<SurfaceId, Lighter & { small?: Lighter; x?: number }>> }
  }
  /** the film, with sound; nothing of it is fetched until somebody asks to see it */
  trailer?: { wide: Lighter; tall: Lighter; seconds: number }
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
  /** the line the word stands on, from the top */
  wordBase?: number
  /** its width (1 = the whole viewport), unless that would make it taller than `wordH` */
  wordW?: number
  wordH?: number
  /** its centre */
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
  /** 1: `x` and `y` are where her face goes, and `h` is the height of her stage without the lens of the state */
  face?: number
  /** the picture is her eyes, where this state has them; `y` is then the line they lie on */
  eyes?: boolean
  /** a door of light stands in the room at this place across the picture, open by this much of what it can be */
  slit?: number
  ajar?: number
}

export type Tier = 'high' | 'mid' | 'low'

export interface StageEvents {
  /** the blade has landed: the picture now shows `surface` */
  onStrike?(surface: SurfaceId): void
  /** the move is over and she is at rest */
  onRest?(surface: SurfaceId): void
  /** her eyes fill the picture, or no longer do */
  onNear?(on: boolean): void
  onTier?(tier: Tier): void
  /** the graphics context cannot be kept */
  onLost?(): void
}
