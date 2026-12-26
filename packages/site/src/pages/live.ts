import heaven from '../../../../docs/evidence/two-directions-2026-12-26/heaven.json' with { type: 'json' }
import hell from '../../../../docs/evidence/two-directions-2026-12-26/hell.json' with { type: 'json' }

/**
 * One sentence, typed in both modes. Two live sessions, cut short: the first recording of each, not the
 * best one. Every quote is the agent's own words from the turn it names (test/site-pages.test.ts looks each
 * one up in the recording; a quote that starts mid-sentence gets a capital).
 */
export const SENTENCE = heaven.turns[1]!.person

/** `sure` is the agent's own guess: the skill it was given tells it to say one. */
export interface Beat { turn: number; sure?: string; quotes: readonly string[]; answer?: string }

export const HEAVEN: readonly Beat[] = [
  { turn: 1, quotes: ['Who is it for?', 'Why do they forget?', 'What do you want out of this?'] },
  { turn: 2, sure: '20%', quotes: ['You want a nudge that gets someone to water a plant before it suffers, probably something small like an app with reminders.'], answer: 'Me. The reminder comes up, I swipe it away, and then I forget.' },
  { turn: 3, sure: '40%', quotes: ['You already get told. The problem is the gap between the reminder and the watering, because one swipe makes it vanish as if the job were done.'], answer: 'Something in the room that I can’t swipe away. A weekend project, for my own plants.' },
  { turn: 4, sure: '70%', quotes: ['You want a physical thing in the room that shows a plant needs water and can’t be dismissed, built in a weekend for your own plants.', 'What should it take to make the thing go quiet?'] },
]

/** What Hell came back with: a name for each idea, and its first line. */
export const HELL: readonly { name: string; is: string }[] = [
  { name: 'The plant with a voice.', is: 'It messages you in character: a dramatic fern, a passive-aggressive cactus.' },
  { name: 'Shared custody.', is: 'If you neglect it for too long, your friend is told, and gets to rename it something embarrassing.' },
  { name: 'No app at all.', is: 'A stake in the pot that visibly raises a little flag when the soil is dry, so the reminder is in the room with you.' },
  { name: 'Check, don’t water.', is: 'It asks you to poke the soil and report “dry” or “damp”, then learns each plant’s rhythm.' },
]
/** What it had looked for, and what came in, on that turn. */
export const LOOKED = hell.turns[1]!.searched![0]!
export const OPENED = [...new Set(hell.turns[1]!.opened!.map((file) => file.split(':')[0]!))]

export const SESSIONS = { heaven, hell } as const
/** All of it from the first request on, as text. The turn before that only switches the mode on. */
export const transcript = (of: keyof typeof SESSIONS): string =>
  SESSIONS[of].turns.slice(1).map((t) => `YOU\n${t.person}\n\nTHE AGENT\n${t.agent}`).join('\n\n\n')
