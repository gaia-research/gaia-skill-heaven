import type { SurfaceId } from '../product'

/** The four modes in plain words first. Their names come second, because a name explains nothing to a newcomer. */
export const MODES: Record<SurfaceId, { who: readonly string[]; name: string }> = {
  zero: { who: ['You pick.'], name: 'Skill Zero' },
  heaven: { who: ['It suggests.', 'You pick.'], name: 'Skill Heaven' },
  hell: { who: ['It picks.', 'You said it could.'], name: 'Skill Hell' },
  ultra: { who: ['It plans.', 'You approve.'], name: 'Skill Ultra' },
}
export const ORDER: readonly SurfaceId[] = ['zero', 'heaven', 'hell', 'ultra']
