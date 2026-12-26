/**
 * How a visitor came to the place in view, and how each place was left.
 * Imported by main.tsx, so it runs before any page.
 *
 * Positions are kept here for the whole visit. The browser puts the scroll back
 * while the page that is being left is still up: it then writes down the wrong
 * place for the way forward, and a short page cuts off the way back to a long one.
 */
if (typeof history !== 'undefined') history.scrollRestoration = 'manual'

/** The title the front page has, before any page puts its own there. */
export const HOME = typeof document === 'undefined' ? '' : document.title

/** How far down, and the questions whose answers were open: links stand inside answers, and people come back to them. */
interface Left {
  y: number
  open: readonly string[]
}

const KEPT = 'skill-heaven:left'

/** Places survive a reload and the way back from another site. A new visit starts at the top. */
function remembered(): [string, Left][] {
  try {
    const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type
    return how === 'reload' || how === 'back_forward' ? (JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as [string, Left][]) : []
  } catch {
    return []
  }
}

const left = typeof window === 'undefined' ? new Map<string, Left>() : new Map(remembered())

/**
 * The name of one entry in the history. The router names its own; an address typed into the
 * bar comes without a name, and gets one here that the router finds again on the way back.
 */
export function spotOf(key: string): string {
  if (key !== 'default') return key
  const state = history.state as { key?: string; idx?: number | null } | null
  if (state?.key) return state.key
  const own = Math.random().toString(36).slice(2, 10)
  history.replaceState({ ...state, idx: state?.idx ?? null, key: own }, '')
  return own
}

export const whereLeft = (spot: string): Left | undefined => left.get(spot)

const answers = () => [...document.querySelectorAll<HTMLDetailsElement>('.sx-main details')]
const question = (d: HTMLDetailsElement) => d.querySelector('summary')?.firstChild?.textContent ?? ''

export function leave(spot: string): void {
  left.delete(spot)
  left.set(spot, { y: Math.round(window.scrollY), open: answers().filter((d) => d.open).map(question) })
  try {
    sessionStorage.setItem(KEPT, JSON.stringify([...left].slice(-60)))
  } catch {
    // no storage: the way back still works for as long as the page is open
  }
}

export function putBack({ y, open }: Left): void {
  for (const d of answers()) if (open.includes(question(d))) d.open = true
  window.scrollTo({ top: y, behavior: 'instant' })
}

/** Navigation state the site itself uses. `keep`: a choice was made, stay put. `opened`: an old address was opened directly. */
export interface Way {
  keep?: boolean
  opened?: boolean
}
