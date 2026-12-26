import type { HarnessPath } from '@gaia-skill-heaven/status'

/**
 * Where a plan can't be approved yet. Ultra asks in a form that only the person can answer, so it
 * depends on the agent, and a page doesn't print a command as if it worked where it can't. Sources:
 * docs/evidence/ultra-126/PROBE-P6.md (Pi cannot show the form, Antigravity closed it unseen), and the
 * Pi adapter, which offers `summon` and no `campaign`. What else is unproven about Ultra stands on
 * "What's tested" (release.ts).
 */
const NOT_THERE: Record<string, string> = {
  pi: 'It doesn’t run in Pi yet: Pi can’t show the form that asks for your approval.',
  agy: 'It doesn’t run in Antigravity yet: in our test, the form that asks for your approval never appeared.',
}

export const ultraNote = (harness: HarnessPath | null): string | undefined => (harness ? NOT_THERE[harness.id] : undefined)
