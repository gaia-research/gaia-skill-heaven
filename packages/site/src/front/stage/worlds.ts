import type { SurfaceId } from '../../product'
import type { Vec3 } from './math'

/**
 * The four worlds, always described un-inverted.
 *
 * Hell is a photographic negative: its palette below is the Heaven side of the
 * picture, and the last pass of the stage inverts the whole frame (ground
 * #0b0d11 becomes the paper #f4f2ee). Nothing is ever inverted twice.
 */
export interface World {
  ground: Vec3
  /** the light that comes off her */
  key: Vec3
  glow: number
  /** thin streaks of light sliding up past her: the fall */
  streaks: number
  /** wide, slow columns of light */
  shafts: number
  word: Vec3
  /** the colour the letters sink into, away from her light */
  wordDeep: Vec3
  /** how much of the word is still visible far from her light */
  wordFloor: number
  invert: 0 | 1
  /** her picture washed to black and white, and the room left flat: Zero's look */
  wash: 0 | 1
  bloom: number
  /** still water under her: 0 none, 1 mirror */
  water: number
  /** facets of the glass from shadow to spark */
  glass: readonly [Vec3, Vec3, Vec3, Vec3, Vec3]
}

const hex = (h: string): Vec3 => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
]

export const WORLDS: Record<SurfaceId, World> = {
  // washed charcoal and bone, no coloured light anywhere: the v5 Zero look (#455)
  zero: {
    ground: hex('#1b1a1c'),
    key: hex('#8b8890'),
    glow: 0.16,
    streaks: 0,
    shafts: 0.1,
    word: hex('#77747c'),
    wordDeep: hex('#353337'),
    wordFloor: 0.16,
    invert: 0,
    wash: 1,
    bloom: 0.85,
    water: 1,
    glass: [hex('#0f0e10'), hex('#3a383c'), hex('#cfcdd2'), hex('#b4b1b8'), hex('#ffffff')],
  },
  heaven: {
    ground: hex('#05060b'),
    key: hex('#4a7dff'),
    glow: 0.62,
    streaks: 0.5,
    shafts: 0.5,
    word: hex('#eef3ff'),
    // light enough at its far end that SKILL stands out of it, dark on light
    wordDeep: hex('#9db4f0'),
    wordFloor: 0.66,
    invert: 0,
    wash: 0,
    bloom: 0.66,
    water: 0,
    glass: [hex('#060a1e'), hex('#1c4ee7'), hex('#1ecff9'), hex('#c79bf6'), hex('#ffffff')],
  },
  hell: {
    ground: hex('#0b0d11'),
    key: hex('#2f8ed8'),
    glow: 0.4,
    streaks: 0.7,
    shafts: 0.2,
    word: hex('#f2f6ff'),
    wordDeep: hex('#f2f6ff'),
    wordFloor: 1,
    invert: 1,
    wash: 0,
    bloom: 0.5,
    water: 0,
    // complements: inverted they become cobalt, magenta, orange and pale cyan, the breaks in her hair and glass
    glass: [hex('#0c0a08'), hex('#cbd732'), hex('#13d768'), hex('#0083e4'), hex('#3a0d02')],
  },
  ultra: {
    ground: hex('#070503'),
    key: hex('#e0a43c'),
    glow: 0.6,
    streaks: 0.45,
    shafts: 0.4,
    word: hex('#fff3d6'),
    wordDeep: hex('#8a5514'),
    wordFloor: 0.2,
    invert: 0,
    wash: 0,
    bloom: 0.62,
    water: 0,
    glass: [hex('#0d0720'), hex('#5a43d6'), hex('#ffb52e'), hex('#ffd98a'), hex('#fffdf4')],
  },
}
