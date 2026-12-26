import type { HarnessPath } from '@gaia-skill-heaven/status'

/**
 * Where a plan can run. Ultra asks for approval in a form that only the person can
 * answer, so it depends on the agent. Sources: docs/evidence/ultra-126/PROBE-P6.md
 * (Pi 1.5.2 cannot show the form, Antigravity 1.5.9 closed it unseen, Codex 0.169.0
 * showed it in a test), and the Pi adapter, which offers `summon` and no `campaign`.
 * The supervised run (#126, D-091) was in Claude Code and was partial. Nothing on
 * record shows a plan approved and worked to its end.
 */
const NOT_THERE: Record<string, string> = {
  pi: 'It doesn’t run in Pi yet: Pi can’t show the form that asks for your approval.',
  agy: 'It doesn’t run in Antigravity yet: in our test, the form that asks for your approval never appeared.',
}

export const TRIED = 'So far, it has only run in Claude Code, and there’s no record of a finished plan.'

/** One sentence beside every Ultra command: whether it has been seen to work in the visitor's agent. */
export const ultraOn = (harness: HarnessPath | null): string => (harness && NOT_THERE[harness.id]) ?? TRIED
