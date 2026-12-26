/**
 * Where the old addresses lead now. The front page still opens the document by
 * its old name, and people keep links, so every address this site ever printed
 * arrives at the page that answers the same question today.
 */
export const OLD = ['landing', 'live', 'instrument'] as const

const SECTIONS = new Map([
  ['doors', '/start'],
  ['session', '/how?at=questions'],
  ['directions', '/modes'],
  ['house', '/gaia'],
])

/** `path` is one of `OLD`, with or without its slash; `query` is what followed it. */
export function forward(path: string, query: URLSearchParams): string {
  const page = path.replace(/^\//, '')
  if (page === 'live') return '/tested'
  if (page === 'instrument') return '/modes'
  const section = query.get('section') ?? ''
  if (section === 'run') {
    const tab = query.get('tab') ?? ''
    return /^(zero|heaven|hell|ultra)$/.test(tab) ? `/modes?m=${tab}&at=run` : '/how?at=run'
  }
  return SECTIONS.get(section) ?? '/how'
}
