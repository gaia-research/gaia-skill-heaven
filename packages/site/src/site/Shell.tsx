import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import mark from '../assets/brand/skill-heaven-mark.webp'
import type { SurfaceId } from '../product'
import { useSaid } from './announce'
import { HOME, leave, putBack, spotOf, whereLeft, type Way } from './arrival'
import { Foot } from './Foot'
import { BAR, MENU, PAGES, type PageId } from './nav'
import { Split } from './Scene'
import './site.css'

/**
 * The frame of every page behind the front page: the same bar in the same
 * place, one name per page, one filled action, and one foot that lists it all.
 * A page opens with its `scene`, which reaches from edge to edge and under the
 * bar; `world` puts all of it, bar and foot included, in one of the four states.
 */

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

export function Shell({ page, title, world, scene, children }: { page?: PageId; title: string; world?: SurfaceId; scene?: ReactNode; children: ReactNode }) {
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

  // Arriving: as it was left, at the place the address names, or at the top.
  const arrival = `${here.key} ${here.pathname}${here.search}`
  const now = useRef<{ arrival: string; spot: string; put(): void } | null>(null)
  useLayoutEffect(() => {
    if (now.current?.arrival === arrival) return
    if (now.current) leave(now.current.spot)
    const spot = spotOf(here.key)
    const back = by === 'POP' ? whereLeft(spot) : undefined
    const put = () => {
      if (back) putBack(back)
      else if (!(at && goTo(at)) && !keep) window.scrollTo({ top: 0, behavior: 'instant' })
    }
    now.current = { arrival, spot, put }
    put()
    // The first page of a visit keeps the browser's own focus; every later one hands it over.
    if (by === 'POP' ? back : !(at || keep || opened)) main.current?.focus({ preventScroll: true })
  }, [arrival, at, by, here.key, keep, opened])
  // The front page goes to its own top as it leaves, which is after the layout and before this.
  useEffect(() => now.current?.put(), [])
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

  // over the picture the bar is only its words; past the first few lines it has a ground again
  const staged = Boolean(scene)
  const [over, setOver] = useState(staged)
  useLayoutEffect(() => {
    const look = () => setOver(staged && window.scrollY < 20)
    look()
    window.addEventListener('scroll', look, { passive: true })
    return () => window.removeEventListener('scroll', look)
  }, [staged])

  const skip = (e: MouseEvent) => {
    e.preventDefault()
    main.current?.focus()
    main.current?.scrollIntoView({ behavior: 'instant' })
  }

  return (
    <div className="sx" data-world={world}>
      <Split />
      <a className="sx-skip" href="#main" onClick={skip}>Skip to the page</a>
      <header className="sx-bar" data-open={menu || undefined} data-over={over || undefined}>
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

      <main id="main" className="sx-main" ref={main} tabIndex={-1}>
        {scene}
        <div className="sx-doc">{children}</div>
      </main>

      <Foot world={world} />
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </div>
  )
}
