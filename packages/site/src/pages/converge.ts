import session from '../../../../docs/evidence/heaven-converge-2026-12-26/session.json' with { type: 'json' }

/**
 * One live session, cut short. A quote is the agent's own words from the turn it names
 * (test/site-pages.test.ts looks each one up in the recording); `sure` is the agent's own guess.
 */
export interface Beat { turn: number; sure?: string; quotes: readonly string[]; answer?: string }

export const BEATS: readonly Beat[] = [
  { turn: 1, quotes: ['Which one do you mean: teammates, users or both?', 'What’s going wrong?', 'What would “fixed” look like?'] },
  { turn: 2, sure: '35%', quotes: ['When you say “the onboarding”, who is getting onboarded: a new teammate joining the project, or a new user signing up for the product?'], answer: 'New users. They give up at signup.' },
  { turn: 3, sure: '55%', quotes: ['What have you actually seen that shows they give up: numbers or recordings pointing to a particular step, user complaints, or a general sense that too few finish?'], answer: 'They press the button, get an error, and leave.' },
  { turn: 4, sure: '80%', quotes: ['Here’s what I now think you want: Outcome: someone who hits a signup error can tell what’s wrong, fix it and finish.', 'I won’t edit anything until you say yes.'] },
]

export const SESSION = session
/** The whole of it, as text. The first turn only switches the mode on. */
export const TRANSCRIPT = session.turns.map((t) => `YOU\n${t.person}\n\nTHE AGENT\n${t.agent}`).join('\n\n\n')
