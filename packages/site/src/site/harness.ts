import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { HARNESS_PATHS, commandForRung, commandOnHost, harnessById, type HarnessPath, type Rung } from '@gaia-skill-heaven/status'
import type { Way } from './arrival'

/**
 * One choice of harness for the whole visit. It lives in the address (`?h=codex`)
 * so that a page can be shared, and in memory so that the next page still knows
 * it. Nothing is stored on the visitor's machine.
 */
export const NONE = 'none'

let held: string | null = null
const told = new Set<() => void>()
const hold = (id: string) => {
  held = id
  for (const f of told) f()
}
const subscribe = (f: () => void) => {
  told.add(f)
  return () => void told.delete(f)
}

const known = (id: string | null): id is string => id === NONE || HARNESS_PATHS.some((h) => h.id === id)

export interface HarnessChoice {
  /** the harness picked, or null: nothing picked yet, or none at hand */
  harness: HarnessPath | null
  choice: string | null
  choose(id: string): void
}

export function useHarness(): HarnessChoice {
  const [params, setParams] = useSearchParams()
  const asked = params.get('h')
  const before = useSyncExternalStore(subscribe, () => held, () => null)
  const choice = known(asked) ? asked : before
  useEffect(() => {
    if (known(asked) && asked !== held) hold(asked)
  }, [asked])
  const choose = useCallback(
    (id: string) => {
      hold(id)
      setParams((now) => {
        const next = new URLSearchParams(now)
        next.set('h', id)
        next.delete('at')
        return next
      }, { replace: true, state: { keep: true } satisfies Way })
    },
    [setParams],
  )
  return { harness: HARNESS_PATHS.find((h) => h.id === choice) ?? null, choice, choose }
}

/** Until a harness is picked, commands are spelled for the one with the fullest check, and the page says so. */
export const EXAMPLE = harnessById('claude')

/** A command the way a person types it in this harness: `/skill-heaven:summon`, `$skill-heaven:summon`, `/summon`. */
export const spell = (command: string, harness: HarnessPath | null): string => commandOnHost(command, (harness ?? EXAMPLE).console)
export const spellRung = (rung: Rung, harness: HarnessPath | null): string => commandForRung(rung, (harness ?? EXAMPLE).console)
