import type { SurfaceId } from '../product.js'

/** The four modes are four answers to this one question. */
export const QUESTION = 'Narrow it down, or go wide?'

/**
 * The answer comes first, because a name explains nothing to a newcomer. The word after the name is
 * the ratified direction (gaia-research/founder/RATIFICATION.md N13): Heaven converges, Hell explores.
 * They don't differ in "who picks a skill": that turns Heaven into a chooser, which it isn't.
 */
export const MODES: Record<SurfaceId, { way: string; name: string; word: string }> = {
  zero: { way: 'Neither. You ask.', name: 'Skill Zero', word: 'by hand' },
  heaven: { way: 'Narrow it down.', name: 'Skill Heaven', word: 'converge' },
  hell: { way: 'Go wide.', name: 'Skill Hell', word: 'explore' },
  ultra: { way: 'Both, in one plan.', name: 'Skill Ultra', word: 'gap by gap' },
}
export const ORDER: readonly SurfaceId[] = ['zero', 'heaven', 'hell', 'ultra']
