/**
 * What every page behind the front page needs to know about how a visitor came,
 * and where each place was left. Imported by main.tsx, so it runs before any page.
 */

/** The title the front page has, before any page puts its own there. */
export const HOME = typeof document === 'undefined' ? '' : document.title

const KEPT = 'skill-heaven:left'

/** Positions survive a reload and the way back from another site. A new visit starts at the top. */
function remembered(): [string, number][] {
  try {
    const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type
    return how === 'reload' || how === 'back_forward' ? (JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as [string, number][]) : []
  } catch {
    return []
  }
}

const left = typeof window === 'undefined' ? new Map<string, number>() : new Map(remembered())

export const whereLeft = (spot: string): number | undefined => left.get(spot)

export function leave(spot: string): void {
  left.set(spot, Math.round(window.scrollY))
  try {
    sessionStorage.setItem(KEPT, JSON.stringify([...left].slice(-60)))
  } catch {
    // no storage: the way back still works for as long as the page is open
  }
}

/** Navigation state the site itself uses. `keep`: a choice was made, stay put. `opened`: an old address was opened directly. */
export interface Way {
  keep?: boolean
  opened?: boolean
}
