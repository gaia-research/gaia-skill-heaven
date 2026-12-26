import { useSyncExternalStore } from 'react'

/** One voice for the whole page: what just happened, for a reader who does not see it. */
let line = ''
const told = new Set<() => void>()

export function say(next: string): void {
  // the same words twice are still two events
  line = next === line ? `${next}\u00a0` : next
  for (const f of told) f()
}

const subscribe = (f: () => void) => {
  told.add(f)
  return () => void told.delete(f)
}

export const useSaid = (): string => useSyncExternalStore(subscribe, () => line, () => '')
