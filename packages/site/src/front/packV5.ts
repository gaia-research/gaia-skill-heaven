import heaven from '../assets/lucy/v5/delivery/lucy-heaven.webp'
import hell from '../assets/lucy/v5/delivery/lucy-hell.webp'
import ultra from '../assets/lucy/v5/delivery/lucy-ultra.webp'
import zero from '../assets/lucy/v5/delivery/lucy-zero.webp'
import type { LucyPack } from './stage/types'

/**
 * The approved v5 masters, placed on one shared 3:4 stage so she is the same
 * size in all four states. This is what the page shows until a newer pack has
 * been approved and imported (see pack.ts).
 */
export const PACK_V5: LucyPack = {
  id: 'v5',
  stills: {
    zero: {
      src: zero,
      bytes: 667948,
      rect: { x: 0.2308, y: 0.1545, w: 0.5278, h: 0.5938 },
      face: [0.479, 0.333],
      focus: [0.5, 0.56],
      ground: 0.738,
      sway: [{ root: [0.47, 0.17], dir: [0.1, 1], reach: 0.34, amp: 0.004, waves: 9, pace: 0.7 }],
    },
    heaven: {
      src: heaven,
      bytes: 649850,
      rect: { x: 0.0472, y: 0.0301, w: 0.8387, h: 0.9435 },
      face: [0.458, 0.285],
      focus: [0.727, 0.546],
      sway: [
        { root: [0.44, 0.21], dir: [0.75, -0.7], reach: 0.3, amp: 0.012, waves: 17, pace: 2.1 },
        { root: [0.62, 0.36], dir: [1, 0.1], reach: 0.2, amp: 0.006, waves: 14, pace: 1.7 },
        { root: [0.5, 0.46], dir: [0.6, 0.8], reach: 0.22, amp: 0.005, waves: 12, pace: 1.4 },
      ],
    },
    hell: {
      src: hell,
      bytes: 745500,
      rect: { x: 0.0783, y: 0.0101, w: 0.8866, h: 0.9974 },
      face: [0.495, 0.309],
      focus: [0.56, 0.48],
      negative: true,
      sway: [
        { root: [0.47, 0.23], dir: [0.6, -0.8], reach: 0.3, amp: 0.013, waves: 17, pace: 2.3 },
        { root: [0.47, 0.44], dir: [0.4, 0.9], reach: 0.2, amp: 0.005, waves: 12, pace: 1.5 },
      ],
    },
    ultra: {
      src: ultra,
      bytes: 1874654,
      rect: { x: 0.1091, y: 0.0906, w: 0.844, h: 0.8307 },
      face: [0.489, 0.29],
      focus: [0.52, 0.4],
      sway: [
        { root: [0.43, 0.17], dir: [0.7, -0.7], reach: 0.26, amp: 0.01, waves: 17, pace: 2 },
        { root: [0.5, 0.45], dir: [0.6, 0.8], reach: 0.2, amp: 0.004, waves: 12, pace: 1.4 },
      ],
    },
  },
}
