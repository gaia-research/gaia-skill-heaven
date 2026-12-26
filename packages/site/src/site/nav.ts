/**
 * Every page behind the front page: one question each, one name each. The bar,
 * the menu on a phone, the footer and the page for a wrong address read this list.
 */
export type PageId = 'how' | 'modes' | 'commands' | 'tested' | 'start' | 'console' | 'gaia'

export interface PageEntry {
  to: string
  label: string
  /** what a visitor finds there, for the places that have room to say it */
  about: string
}

export const PAGES: Record<PageId, PageEntry> = {
  how: { to: '/how', label: 'How it works', about: 'One summon, start to finish' },
  modes: { to: '/modes', label: 'Four modes', about: 'Zero, Heaven, Hell, Ultra: who picks the skill' },
  commands: { to: '/commands', label: 'Commands', about: 'What to type, settings, files, updating, removing' },
  tested: { to: '/tested', label: 'What’s tested', about: 'What was checked, and what isn’t proven' },
  start: { to: '/start', label: 'Install', about: 'The exact steps for your agent' },
  console: { to: '/console', label: 'The console', about: 'An optional view of what was summoned' },
  gaia: { to: '/gaia', label: 'Lucy and the Gaia world', about: 'Who she is, and the stories to come' },
}

/** The bar, left to right. Install stands apart, as the one filled action. */
export const BAR: readonly PageId[] = ['how', 'modes', 'commands', 'tested']
/** What a phone's menu adds: there it is the whole table of contents. */
export const MENU: readonly PageId[] = ['console', 'gaia']

/** A place inside a page. The router owns the hash, so an anchor is part of the address: `#/commands?at=remove`. */
export const place = (page: PageId, at: string, more: Record<string, string> = {}): string =>
  `${PAGES[page].to}?${new URLSearchParams({ ...more, at })}`
