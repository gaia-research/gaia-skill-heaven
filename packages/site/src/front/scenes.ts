import { RUNG_BAND, type RungId, type SurfaceId } from '../product'
import type { Still, View } from './stage/types'

/**
 * The fall. One continuous take down the page: every scene is a depth, every
 * depth is a reading on the line, and a change of world is always a cut.
 */

export type SceneId = 'cover' | 'summon' | 'converge' | 'explore' | 'ultra' | 'zero' | 'door' | 'end'

export const SCENES: readonly { id: SceneId; rungs: readonly RungId[] }[] = [
  { id: 'cover', rungs: ['low'] },
  { id: 'summon', rungs: ['low'] },
  { id: 'converge', rungs: ['low', 'med'] },
  { id: 'explore', rungs: ['high', 'xhigh', 'max'] },
  { id: 'ultra', rungs: ['ultra'] },
  { id: 'zero', rungs: ['zero'] },
  { id: 'door', rungs: ['zero'] },
  // behind the door the page ends where it began: in the open sky, with its own name across it
  { id: 'end', rungs: ['low'] },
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
  if (scene === 'cover' || scene === 'end') return `Skill ${STATE_WORD[surface]}`
  if (scene === 'summon') return 'SUMMON'
  if (scene === 'explore') return 'EXPLORE'
  if (scene === 'ultra') return 'ULTRA'
  if (scene === 'zero') return 'ZERO'
  return ''
}

type Frame = Omit<View, 'word'>

const WIDE: Record<SceneId, Frame> = {
  cover: { x: 0.62, y: 0.62, h: 1.42, wordBase: 0.572, wordH: 0.5, wordW: 0.97, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.12 },
  // the open hand alone: what is summoned comes to it and leaves again
  summon: { x: 0.288, y: 0.745, h: 3.27, wordX: 0.72, wordBase: 0.47, wordH: 0.36, wordW: 0.52, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: -0.98, shadeTo: 0.38 },
  // the narrowest gap there is: her eyes from edge to edge, and the type on the dark below them
  converge: { x: 0.5, y: 0.3, h: 2.3, face: 1, eyes: true, scrim: 0.375, scrimFade: 0.13, scrimTop: 0.1 },
  explore: { x: 0.28, y: 0.572, h: 1.25, wordX: 0.28, wordBase: 0.484, wordH: 0.36, wordW: 0.52, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: 0.98, shadeTo: 0.38 },
  ultra: { x: 0.7, y: 0.548, h: 1.22, wordX: 0.72, wordBase: 0.53, wordH: 0.36, wordW: 0.52, scrim: 0.06, scrimFade: 0.2, scrimTop: 0.14, shade: -0.98, shadeTo: 0.38 },
  zero: { x: 0.5, y: 0.56, h: 1.12, wordBase: 0.52, wordH: 0.36, wordW: 0.36, scrim: 0.04, scrimFade: 0.16, scrimTop: 0.14, shade: 1.9, shadeTo: 0.56 },
  door: { x: 0.25, y: 0.58, h: 1.06, scrim: 0.04, scrimFade: 0.16, scrimTop: 0.1, shade: 0.94, shadeTo: 0.5, slit: 0.475, ajar: 1 },
  end: { x: 0.52, y: 0.445, h: 0.94, wordBase: 0.64, wordH: 0.56, wordW: 0.97, scrim: 0.05, scrimFade: 0.12, scrimTop: 0.1 },
}

/**
 * Phones: she fills the screen first; the ground rises with the type as it is
 * scrolled up (see Stage.tide), so nothing is ever read across her.
 */
const TALL: Record<SceneId, Frame> = {
  cover: { x: 0.5, y: 0.42, h: 0.75, wordBase: 0.232, wordH: 0.17, wordW: 0.95, scrim: 0.4, scrimFade: 0.07, scrimTop: 0.08 },
  summon: { x: -0.39, y: 0.446, h: 1.86, wordBase: 0.245, wordH: 0.19, wordW: 0.94, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  converge: { x: 0.5, y: 0.37, h: 1.5, face: 1, eyes: true, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  explore: { x: 0.5, y: 0.45, h: 0.9, wordBase: 0.258, wordH: 0.19, wordW: 0.94, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  ultra: { x: 0.5, y: 0.45, h: 0.88, wordBase: 0.27, wordH: 0.19, wordW: 0.94, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  zero: { x: 0.5, y: 0.42, h: 0.86, wordBase: 0.28, wordH: 0.19, wordW: 0.96, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1 },
  door: { x: 0.42, y: 0.46, h: 0.76, scrim: 0.12, scrimFade: 0.16, scrimTop: 0.1, slit: 0.86, ajar: 1 },
  end: { x: 0.5, y: 0.49, h: 0.76, wordBase: 0.24, wordH: 0.17, wordW: 0.95, scrim: 0.2, scrimFade: 0.16, scrimTop: 0.08 },
}

/**
 * On the cover two states stand higher and a little further away than the others, so that what makes them is seen above
 * the type: Hell's blade in all its colours, and both of Ultra's katanas. On phones Zero, who sits, is lifted until the
 * sword in her hands clears the headline, and moved aside until SKILL can be read beside her.
 */
const OWN: Record<'wide' | 'tall', Partial<Record<SurfaceId, Partial<Frame>>>> = {
  wide: { hell: { x: 0.69, y: 0.53, h: 1.32, wordX: 0.43 }, ultra: { x: 0.635, y: 0.505, h: 1.25, wordBase: 0.53 } },
  tall: { ultra: { x: 0.575, y: 0.337, h: 0.71, wordX: 0.482 }, zero: { x: 0.6, y: 0.368, wordX: 0.43 } },
}

export function viewFor(scene: SceneId, surface: SurfaceId, aspect: number): View {
  const wide = aspect > 1
  const own = scene === 'cover' ? OWN[wide ? 'wide' : 'tall'][surface] : undefined
  const view = { ...(wide ? WIDE : TALL)[scene], ...own, word: wordFor(scene, surface) }
  // the open hand stays at the same place of the picture, whatever its shape: right of the text, or above it
  if (scene === 'summon') view.x = (wide ? 0.846 : 0.71 - (aspect - 0.46) * 0.31) - (0.273 * view.h) / aspect
  return view
}

/** The artwork alone: the whole painting in the middle of the picture, both blades and both feet, nothing darkened for type. */
export function artworkFor(still: Pick<Still, 'rect' | 'camera'>, surface: SurfaceId, aspect: number): View {
  const { zoom, at } = still.camera ?? { zoom: 1, at: [0.5, 0.5] as const }
  const { x, y, w, h } = still.rect
  // her stage is three wide and four high; this much of the picture's height it may take
  const size = Math.min(0.95 / h, (0.98 * aspect) / (0.75 * w))
  return {
    x: 0.5 + ((at[0] - x - w / 2) * 0.75 * size) / aspect,
    y: 0.5 + (at[1] - y - h / 2) * size,
    h: size / zoom,
    word: wordFor('cover', surface),
    ...(aspect > 1 ? { wordBase: 0.79, wordH: 0.6, wordW: 0.92 } : { wordBase: 0.31, wordH: 0.2, wordW: 0.95 }),
  }
}

export const bandOf = (rung: RungId): SurfaceId => RUNG_BAND[rung]
