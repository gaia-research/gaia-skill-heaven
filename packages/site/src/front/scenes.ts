import { RUNG_BAND, type RungId, type SurfaceId } from '../product'
import type { View } from './stage/types'

/**
 * The fall. One continuous take down the page: every scene is a depth, every
 * depth is a reading on the line, and a change of world is always a cut.
 */

export type SceneId = 'cover' | 'summon' | 'converge' | 'explore' | 'ultra' | 'zero' | 'door'

export const SCENES: readonly { id: SceneId; rungs: readonly RungId[] }[] = [
  { id: 'cover', rungs: ['low'] },
  { id: 'summon', rungs: ['low'] },
  { id: 'converge', rungs: ['low', 'med'] },
  { id: 'explore', rungs: ['high', 'xhigh', 'max'] },
  { id: 'ultra', rungs: ['ultra'] },
  { id: 'zero', rungs: ['zero'] },
  { id: 'door', rungs: ['zero'] },
]

export const STATE_WORD: Record<SurfaceId, string> = { zero: 'ZERO', heaven: 'HEAVEN', hell: 'HELL', ultra: 'ULTRA' }

/** The reading at a depth: the scene in view and how far through it the visitor is. */
export function readingAt(scene: number, through: number): RungId {
  const { rungs } = SCENES[scene]!
  return rungs[Math.min(rungs.length - 1, Math.max(0, Math.floor(through * rungs.length)))]!
}

/** Where on the page a rung lives, for a visitor who picks it while falling. */
export function depthOf(rung: RungId): { scene: SceneId; through: number } {
  const scene = SCENES.findIndex((s, i) => i > 1 && s.rungs.includes(rung))
  const { id, rungs } = SCENES[scene]!
  return { scene: id, through: (rungs.indexOf(rung) + 0.5) / rungs.length }
}

/** The word that stands behind her. On the cover it names the state; below, the direction. */
export function wordFor(scene: SceneId, surface: SurfaceId): string {
  if (scene === 'cover') return `Skill ${STATE_WORD[surface]}`
  if (scene === 'summon') return 'SUMMON'
  if (scene === 'converge') return 'CONVERGE'
  if (scene === 'explore') return 'EXPLORE'
  if (scene === 'ultra') return 'ULTRA'
  if (scene === 'zero') return 'ZERO'
  return ''
}

type Frame = Omit<View, 'word'>

const WIDE: Record<SceneId, Frame> = {
  cover: { x: 0.62, y: 0.62, h: 1.42, wordBase: 0.572, wordH: 0.5, wordW: 0.97, scrim: 0.17, scrimFade: 0.27, scrimTop: 0.12 },
  summon: { x: 0.28, y: 0.62, h: 1.4, wordX: 0.3, wordBase: 0.456, wordH: 0.36, wordW: 0.56, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: 0.98, shadeTo: 0.42 },
  converge: { x: 0.72, y: 0.84, h: 1.95, wordX: 0.7, wordBase: 0.42, wordH: 0.36, wordW: 0.57, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: -0.98, shadeTo: 0.42 },
  explore: { x: 0.28, y: 0.6, h: 1.34, wordX: 0.3, wordBase: 0.484, wordH: 0.36, wordW: 0.56, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: 0.98, shadeTo: 0.42 },
  ultra: { x: 0.7, y: 0.62, h: 1.42, wordX: 0.7, wordBase: 0.53, wordH: 0.36, wordW: 0.56, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: -0.98, shadeTo: 0.42 },
  zero: { x: 0.5, y: 0.56, h: 1.12, wordBase: 0.52, wordH: 0.36, wordW: 0.36, scrim: 0.04, scrimFade: 0.16, scrimTop: 0.14, shade: 1.9, shadeTo: 0.56 },
  door: { x: 0.5, y: 0.2, h: 0.54, scrim: 0.3, scrimFade: 0.36, scrimTop: 0.1 },
}

/**
 * Phones: she fills the screen first; the ground rises with the type as it is
 * scrolled up (see Stage.tide), so nothing is ever read across her.
 */
const TALL: Record<SceneId, Frame> = {
  cover: { x: 0.53, y: 0.4, h: 0.86, wordBase: 0.258, wordH: 0.19, wordW: 1, scrim: 0.3, scrimFade: 0.24, scrimTop: 0.1 },
  summon: { x: 0.5, y: 0.45, h: 0.86, wordBase: 0.245, wordH: 0.19, wordW: 1, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  converge: { x: 0.52, y: 0.56, h: 1.2, wordBase: 0.235, wordH: 0.19, wordW: 1, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  explore: { x: 0.5, y: 0.45, h: 0.9, wordBase: 0.258, wordH: 0.19, wordW: 1, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  ultra: { x: 0.5, y: 0.45, h: 0.88, wordBase: 0.27, wordH: 0.19, wordW: 1, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  zero: { x: 0.5, y: 0.42, h: 0.86, wordBase: 0.28, wordH: 0.19, wordW: 0.96, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  door: { x: 0.5, y: 0.19, h: 0.48, scrim: 0.3, scrimFade: 0.3, scrimTop: 0.1 },
}

/**
 * On the cover two states stand higher and a little further away than the others, so that what makes them is seen above
 * the type: Hell's blade in all its colours, and both of Ultra's katanas.
 */
const OWN: Record<'wide' | 'tall', Partial<Record<SurfaceId, Partial<Frame>>>> = {
  wide: { hell: { x: 0.69, y: 0.53, h: 1.32, wordX: 0.43 }, ultra: { x: 0.635, y: 0.505, h: 1.25, wordBase: 0.53 } },
  tall: { ultra: { y: 0.365 } },
}

export function viewFor(scene: SceneId, surface: SurfaceId, aspect: number): View {
  const wide = aspect > 1
  const own = scene === 'cover' ? OWN[wide ? 'wide' : 'tall'][surface] : undefined
  return { ...(wide ? WIDE : TALL)[scene], ...own, word: wordFor(scene, surface) }
}

export const bandOf = (rung: RungId): SurfaceId => RUNG_BAND[rung]
