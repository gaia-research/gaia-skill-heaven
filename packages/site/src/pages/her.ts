import type { SurfaceId } from '../product'
import zero from '../front/pack-v6/lucy-zero.webp'
import heaven from '../front/pack-v6/lucy-heaven.webp'
import hell from '../front/pack-v6/lucy-hell.webp'
import ultra from '../front/pack-v6/lucy-ultra.webp'
import zeroSmall from '../front/pack-v6/lucy-zero-s.webp'
import heavenSmall from '../front/pack-v6/lucy-heaven-s.webp'
import hellSmall from '../front/pack-v6/lucy-hell-s.webp'
import ultraSmall from '../front/pack-v6/lucy-ultra-s.webp'

/**
 * Her four states, from the pictures the front page already brought along.
 * Hell is delivered as a negative and is turned over here exactly as the front
 * page's standing picture does it (`filter: invert(1)`, see `.her--hell`).
 */
export const HER: Record<SurfaceId, { src: string; small: string; w: number; h: number; alt: string }> = {
  zero: { src: zero, small: zeroSmall, w: 1617, h: 2160, alt: 'Lucy at rest, eyes closed, both hands on a katana that is barely drawn.' },
  heaven: { src: heaven, small: heavenSmall, w: 1617, h: 2160, alt: 'Lucy falling, eyes open, her hair streaming upward, one katana raised.' },
  hell: { src: hell, small: hellSmall, w: 1440, h: 2160, alt: 'Lucy as a photographic negative, eyes closed, with a single red tear and her katana lowered.' },
  ultra: { src: ultra, small: ultraSmall, w: 1531, h: 2160, alt: 'Lucy leaping with two burning katanas, one golden eye open, the other closed over a red tear.' },
}
