import { commandForRung, commandOnHost, harnessById, type HarnessPath, type Rung } from '@gaia-skill-heaven/status'

/** Until a harness is picked, commands are spelled for the one with the fullest check, and the page says so. */
export const EXAMPLE = harnessById('claude')

/**
 * The product is `/summon`, `/skill-heaven`, `/skill-hell` and `/skill-ultra`, or the same with a dollar sign. The full
 * name puts the plugin in front (`/skill-heaven:summon`), and agents fill that in while somebody types. So every page
 * prints the short one (founder, 2026-12-26), and the full one is said once, where a command isn't found.
 */
const PLUGIN = 'skill-heaven:'
export const fullName = (command: string, harness: HarnessPath | null): string => commandOnHost(command, (harness ?? EXAMPLE).console)
/** A command the way a person types it in this harness: `/summon`, `$summon`. */
export const spell = (command: string, harness: HarnessPath | null): string => fullName(command, harness).replace(PLUGIN, '')
export const spellRung = (rung: Rung, harness: HarnessPath | null): string => commandForRung(rung, (harness ?? EXAMPLE).console).replace(PLUGIN, '')

/**
 * What the copy button hands over for a spelled command. A pasted line gets no help from the agent's list, and these
 * three know a pasted command only by its full name (packages/status/src/console-state.ts, `commandOnHost`).
 */
const FULL_WHEN_PASTED = new Set(['codex', 'hermes', 'agy'])
export const pasted = (run: string, harness: HarnessPath | null): string =>
  harness && FULL_WHEN_PASTED.has(harness.id) ? run.replace(/^([/$])/, `$1${PLUGIN}`) : run
