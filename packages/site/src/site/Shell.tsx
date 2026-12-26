import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import mark from '../assets/brand/skill-heaven-mark.webp'
import { HOUSES, SITE } from '../product'
import { useSaid } from './announce'
import { HOME, leave, whereLeft, type Way } from './arrival'
import { CURRENT } from './current'
import { BAR, MENU, PAGES, place, type PageId } from './nav'
import { Out } from './parts'
import './site.css'

/**
 * The frame of every page behind the front page: the same bar in the same
 * place, one name per page, one filled action, and one foot that lists it all.
 */

const FOOT: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  ['Understand', [[PAGES.how.to, PAGES.how.label], [PAGES.modes.to, PAGES.modes.label], [PAGES.tested.to, PAGES.tested.label]]],
  ['Use', [[PAGES.start.to, PAGES.start.label], [PAGES.commands.to, PAGES.commands.label], [place('commands', 'settings'), 'Settings'], [place('commands', 'care'), 'Update or remove'], [PAGES.console.to, PAGES.console.label]]],
]

function goTo(id: string): boolean {
  const el = document.getElementById(id)
  if (!el) return false
  if (el instanceof HTMLDetailsElement) el.open = true
  el.scrollIntoView({ block: 'start', behavior: 'instant' })
  const focus = el.matches('details') ? el.querySelector<HTMLElement>('summary') : el
  if (focus && !focus.matches('a, button, summary, input')) focus.tabIndex = -1
  focus?.focus({ preventScroll: true })
  return true
}

export function Shell({ page, title, children }: { page?: PageId; title: string; children: ReactNode }) {
  const here = useLocation()
  const by = useNavigationType()
  const said = useSaid()
  const main = useRef<HTMLElement>(null)
  const [menu, setMenu] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const at = new URLSearchParams(here.search).get('at')
  const { keep, opened } = (here.state ?? {}) as Way

  useEffect(() => {
    document.title = `${title} · Skill Heaven`
    return () => {
      document.title = HOME
    }
  }, [title])

  // The frame looks after the position itself. The browser moves the scroll before the page
  // that is being left is gone, and so would write down the wrong place for the way forward.
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = 'auto'
    }
  }, [])

  // Arriving: where it was left, at the place that was asked for, or at the top. An address typed
  // into the bar has no history entry of its own (its key is always "default"), so its `at` goes first.
  // A position is kept under a key or a page name, never under a choice somebody made.
  const typed = here.key === 'default'
  const spot = typed ? here.pathname : here.key
  const arrival = `${here.key} ${here.pathname}${here.search}`
  const now = useRef<{ arrival: string; spot: string } | null>(null)
  useLayoutEffect(() => {
    if (now.current?.arrival === arrival) return
    if (now.current) leave(now.current.spot)
    now.current = { arrival, spot }
    const back = by === 'POP' && !(at && typed) ? whereLeft(spot) : undefined
    if (back === undefined && at && goTo(at)) return
    if (back === undefined && keep) return
    window.scrollTo({ top: back ?? 0, behavior: 'instant' })
    // the first page of a visit keeps the browser's own focus; every later one hands it over
    if (!opened && (by !== 'POP' || back !== undefined)) main.current?.focus({ preventScroll: true })
  }, [arrival, at, by, keep, opened, spot, typed])
  useLayoutEffect(() => {
    const away = () => {
      if (now.current) leave(now.current.spot)
    }
    window.addEventListener('pagehide', away)
    return () => {
      window.removeEventListener('pagehide', away)
      away()
    }
  }, [])

  // a link to the page in hand closes the menu too
  useEffect(() => setMenu(false), [here.key])
  useEffect(() => {
    if (!menu) return
    const shut = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setMenu(false)
      button.current?.focus()
    }
    window.addEventListener('keydown', shut)
    return () => window.removeEventListener('keydown', shut)
  }, [menu])

  const skip = (e: MouseEvent) => {
    e.preventDefault()
    main.current?.focus()
    main.current?.scrollIntoView({ behavior: 'instant' })
  }

  return (
    <div className="sx">
      <a className="sx-skip" href="#main" onClick={skip}>Skip to the page</a>
      <header className="sx-bar" data-open={menu || undefined}>
        <div className="sx-bar__in">
          <Link className="sx-mark" to="/" aria-label="Skill Heaven, front page">
            <img src={mark} alt="" width={28} height={28} />
            <span>Skill Heaven</span>
          </Link>
          <nav className="sx-nav" id="sx-nav" aria-label="Primary">
            <ul>
              {[...BAR, ...MENU].map((id) => (
                <li key={id} data-menu={MENU.includes(id) || undefined}>
                  <Link to={PAGES[id].to} aria-current={page === id ? 'page' : undefined}>
                    <span>{PAGES[id].label}</span>
                    <small>{PAGES[id].about}</small>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <Link className="sx-plate sx-plate--small" to={PAGES.start.to} aria-current={page === 'start' ? 'page' : undefined}>Install</Link>
          <button ref={button} type="button" className="sx-bar__menu" aria-expanded={menu} aria-controls="sx-nav" onClick={() => setMenu((m) => !m)}>
            {menu ? 'Close' : 'Menu'}
          </button>
        </div>
      </header>

      <main id="main" className="sx-main" ref={main} tabIndex={-1}>{children}</main>

      <footer className="sx-foot">
        <nav aria-label="Every page">
          {FOOT.map(([name, links]) => (
            <div key={name}>
              <h2>{name}</h2>
              <ul>{links.map(([to, label]) => <li key={to}><Link to={to}>{label}</Link></li>)}</ul>
            </div>
          ))}
          <div>
            <h2>Around it</h2>
            <ul>
              <li><Link to={PAGES.gaia.to}>{PAGES.gaia.label}</Link></li>
              {[...HOUSES].filter((h) => h.href).reverse().map((h) => <li key={h.id}><Out className="" href={h.href!}>{h.name}</Out></li>)}
            </ul>
          </div>
          <div>
            <h2>Source</h2>
            <ul>
              <li><Out className="" href={SITE.repoUrl}>GitHub</Out></li>
              <li><Out className="" href={SITE.issuesUrl}>Report a problem</Out></li>
            </ul>
          </div>
        </nav>
        <p>Skill Heaven {CURRENT.version}. Free, {SITE.licence} licence, not on npm.</p>
      </footer>
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </div>
  )
}
