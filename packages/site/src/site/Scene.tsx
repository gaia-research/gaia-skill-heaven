import type { CSSProperties, ReactNode } from 'react'
import heaven1 from '../assets/shots/glass-heaven-1.webp'
import heaven3 from '../assets/shots/glass-heaven-3.webp'
import heaven4 from '../assets/shots/glass-heaven-4.webp'
import heaven5 from '../assets/shots/glass-heaven-5.webp'
import heaven8 from '../assets/shots/glass-heaven-8.webp'
import ultra2 from '../assets/shots/glass-ultra-2.webp'
import ultra3 from '../assets/shots/glass-ultra-3.webp'
import ultra4 from '../assets/shots/glass-ultra-4.webp'
import ultra5 from '../assets/shots/glass-ultra-5.webp'
import type { SurfaceId } from '../product'
import type { ShotId } from './shots'
import './scene.css'

const files = import.meta.glob<string>('../assets/shots/*.webp', { eager: true, import: 'default', query: '?url' })
const file = (shot: ShotId, shape: 'wide' | 'tall') => files[`../assets/shots/${shot}-${shape}.webp`]!
/** The picture for a window of this width, for whoever wants it fetched early. */
export const early = (shot: ShotId) => void (new Image().src = file(shot, window.innerWidth > 900 ? 'wide' : 'tall'))
export const tall = (shot: ShotId) => file(shot, 'tall')
/** Her face in one of the four states. */
export const face = (state: SurfaceId) => files[`../assets/shots/${state}-face.webp`]!

/** What each picture shows, for whoever can't see it. */
const ALT: Record<ShotId, string> = {
  how: 'Lucy in mid-air with her katana raised, a crystal floating over her open hand, wings of broken glass behind her.',
  zero: 'Lucy at rest, eyes closed, both hands on a katana that is barely drawn.',
  heaven: 'Lucy falling, eyes open, her hair streaming upward, one katana raised in front of wings of broken glass.',
  hell: 'Lucy as a photographic negative on white, eyes closed, a single red tear, her katana lowered.',
  ultra: 'Lucy facing you, arms spread, golden smoke rising from the katana in each hand, one golden eye open, the other closed over a red tear.',
  start: 'Lucy kneeling with her eyes closed beside a door that stands open a crack and lets in a line of light.',
  commands: 'Lucy’s katana cutting across a slash of glass as tall as the picture.',
  tested: 'Lucy’s open hand under a crystal that is held up to the light.',
  console: 'Lucy’s eyes, close up, looking straight at you.',
  gaia: 'Lucy in black and white, close up, eyes closed, light running through her hair.',
}

/**
 * Loose glass, nearer than she is: the approved shards of the old document page. Hell has none of its own and turns
 * Heaven's over; Zero has none at all. A piece hangs on the cut: `x` is how far along it, in hundredths, `up` how far
 * above it and `h` how tall, both measured in the height the cut falls, `r` its turn.
 */
export type Piece = readonly [src: string, x: number, up: number, h: number, r: number]
const HEAVEN: readonly Piece[] = [[heaven4, -1.6, -0.3, 2.7, 6], [heaven8, 93.6, 0.9, 2.7, 4], [heaven5, 7, -0.75, 1.5, -8], [heaven1, 84, -0.05, 1.3, -14], [heaven3, 43.5, -0.1, 1.15, 20]]
/** on the four modes the words go down to the cut, so the glass keeps to the right of them */
const RIGHT: readonly Piece[] = [[heaven8, 95.2, 0.7, 2.3, 4], [heaven1, 88.8, -0.35, 1.2, -14], [heaven3, 47, -0.45, 1, 20], [heaven5, 1, -1.05, 1.1, -8]]
const HELL: readonly Piece[] = [[heaven8, 95, 0.6, 2.1, -32], [heaven4, 87.6, -0.4, 1.3, 28], [heaven3, 46, -0.5, 1, 44], [heaven5, 1, -1.05, 1.1, -20]]
const ULTRA: readonly Piece[] = [[ultra5, 94.4, 0.7, 2, 0], [ultra4, 87.4, -0.4, 1.3, 0], [ultra3, 47, -0.45, 1, 8], [ultra2, 0.6, -1.05, 1.1, -8]]
const LOOSE: Record<ShotId, readonly Piece[]> = {
  how: HEAVEN, commands: HEAVEN, tested: HEAVEN, heaven: RIGHT, hell: HELL, ultra: ULTRA,
  zero: [], start: [], console: [], gaia: [],
}

export const Loose = ({ of, turned, late }: { of: readonly Piece[]; turned?: boolean; late?: boolean }) => (
  <div className="loose" data-turned={turned || undefined} aria-hidden="true">
    {of.map(([src, x, up, h, r], i) => (
      <img key={i} src={src} alt="" loading={late ? 'lazy' : undefined} decoding="async" draggable={false} {...{ fetchpriority: 'low' }} style={{ '--x': `${x}%`, '--up': up, '--h': h, '--r': `${r}deg`, '--i': i } as CSSProperties} />
    ))}
  </div>
)

/** Six hues of one beam, edge to edge. Defined once a page (Shell), in the colours of the page's world. */
export const Split = () => (
  <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden="true" focusable={false}>
    <defs>
      <linearGradient id="split">
        {[1, 2, 3, 4, 5, 6].flatMap((n, i) => [i / 6, (i + 1) / 6].map((at) => <stop key={at + n} offset={at} style={{ stopColor: `var(--p${n})` }} />))}
      </linearGradient>
    </defs>
  </svg>
)

/** The line along which one thing ends and the next begins: her blade, and the light it splits. A path a hair off level, because a gradient needs a box. */
export const Cut = () => (
  <svg className="cut" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable={false}>
    <path d="M0 100 100 0" />
    <path d="M0 114 100 14" />
  </svg>
)

const Still = ({ of, cut, plain }: { of: ShotId; cut?: boolean; plain?: boolean }) => (
  <picture className={`sx-scene__still${cut ? ' is-cut' : ''}`}>
    <source media="(max-width: 900px)" srcSet={file(of, 'tall')} width={1080} height={1440} />
    {/* React 18 knows the attribute only by its own name */}
    <img src={file(of, 'wide')} width={2400} height={1350} alt={plain ? '' : ALT[of]} draggable={false} {...{ fetchpriority: 'high' }} />
  </picture>
)

/**
 * Where a page opens: a picture of her world from edge to edge, what the page says first on top of it, and a cut
 * into the document. The glass on it is Heaven's, except on the page about the modes, where it is the mode's own.
 * `under` is the picture that was there before, for as long as the cut takes to pass over it.
 */
export function Scene({ shot, world = 'heaven', under, className, children }: { shot: ShotId; world?: SurfaceId; under?: ShotId | null; className?: string; children: ReactNode }) {
  return (
    <div className={`sx-scene${className ? ` ${className}` : ''}`} data-shot={shot} data-world={world}>
      <div className="sx-scene__room">
        {under && <Still key={`under-${under}`} of={under} plain />}
        <Still key={shot} of={shot} cut={Boolean(under)} />
      </div>
      <Loose of={LOOSE[shot]} turned={world === 'hell'} />
      <Cut />
      <div className="sx-scene__in">{children}</div>
    </div>
  )
}
