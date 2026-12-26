import type { SceneState } from '../../lucy-scene/scene'

/** What each state of her looks like, in words, for a reader who does not see the front page. */
export const STATE_ALT: Record<SceneState, string> = {
  zero: 'Lucy in Skill Zero: seated at rest, eyes closed, a single katana, no wings.',
  heaven: 'Lucy in Skill Heaven: falling with her hair lifting, both diamond eyes open, one katana.',
  hell: 'Lucy in Skill Hell: the inverted Heaven, both eyes closed, a single red tear.',
  ultra: 'Lucy in Skill Ultra: one gold diamond eye open, the other closed with a red tear, two katanas.',
}
