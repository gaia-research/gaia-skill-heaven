import React, { useLayoutEffect, type ReactNode } from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { Arrive, page } from './components/Arrive'
import { Cover } from './front/Cover'
import { leave, putBack, spotOf, whereLeft, type Way } from './site/arrival'
import { forward } from './site/forward'
import './styles/system.css'

// HashRouter so the site works on any static host with no server rewrites.
//
//   "/"          the front page: one fall through the seven readings, live. The
//                previous poster (Hero A · Reredos, the gold reference) stays
//                whole behind `?cover=gold`; see front/Cover.tsx.
//   "/how"       one summon, start to finish, and the doubts a reader has.
//   "/modes"     the four modes and the one line, with what really comes back.
//   "/start"     install: pick your agent, get its steps.
//   "/commands"  what to type, settings, files, updating, removing.
//   "/tested"    what was checked, on what, and what nobody has shown.
//   "/console"   the optional console; "/console/states" is its design sheet.
//   "/gaia"      Lucy, and the doors to the rest of the Gaia world.
//
// "/landing", "/live" and "/instrument" were pages once. They lead to the page
// that answers the same question now (site/forward.ts), and the front page still
// opens the first of them by name.
//
// Every page behind the front page is its own file, fetched when it is opened.
const Landing = page(() => import('./surfaces/Landing'))
const How = page(() => import('./pages/How'))
const Modes = page(() => import('./pages/Modes'))
const Start = page(() => import('./surfaces/Start'))
const Commands = page(() => import('./pages/Commands'))
const Tested = page(() => import('./pages/Tested'))
const Console = page(() => import('./surfaces/Console'))
const ConsoleStates = page(() => import('./surfaces/ConsoleStates'))
const Gaia = page(() => import('./pages/Gaia'))
const NoMatch = page(() => import('./pages/NoMatch'))
// Review builds only (VITE_PREVIEW=1): a strip that swaps the front pages and reads this device.
const Review = import.meta.env.VITE_PREVIEW ? React.lazy(() => import('./review/Review')) : null

// Redirect bare paths (e.g. /start -> /#/start, /live -> /#/live)
// so direct URLs, bookmarks, and dev server refreshes land on the intended surface.
const barePathMatch = window.location.pathname.match(/^(.*)\/(landing|instrument|live|start|console|how|modes|commands|tested|gaia)\/?$/)
if (barePathMatch) {
  const [, base, route] = barePathMatch
  const targetBase = base ? `${base}/` : '/'
  const target = `${targetBase}#/${route}${window.location.search}${window.location.hash}`
  window.history.replaceState(null, '', target)
}

const Room = ({ children }: { children: ReactNode }) => (
  <Arrive at={useLocation().pathname}>
    <React.Suspense fallback={<div style={{ minHeight: '100vh', background: '#1b1a1c' }} />}>{children}</React.Suspense>
  </Arrive>
)

/**
 * Keeps the place on the front page, which looks after everything else itself. It opens at its
 * own top, after this; only for whoever asked for less motion does it stay where it is put.
 * It stands before the routes, so the place is written down while the page is still there.
 */
function FrontPlace() {
  const { key, pathname, search } = useLocation()
  const by = useNavigationType()
  const front = pathname === '/'
  useLayoutEffect(() => {
    if (!front) return undefined
    const spot = spotOf(key)
    const back = by === 'POP' ? whereLeft(spot) : undefined
    if (back) putBack(back)
    const away = () => leave(spot)
    window.addEventListener('pagehide', away)
    return () => {
      window.removeEventListener('pagehide', away)
      away()
    }
  }, [by, front, key, search])
  return null
}

function Moved() {
  const { pathname, search } = useLocation()
  const way: Way = { opened: useNavigationType() === 'POP' }
  return <Navigate to={forward(pathname, new URLSearchParams(search))} replace state={way} />
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <FrontPlace />
      <Routes>
        <Route path="/" element={<Cover />} />
        <Route path="/landing" element={<Room><Landing /></Room>} />
        <Route path="/live" element={<Moved />} />
        <Route path="/instrument" element={<Moved />} />
        <Route path="/how" element={<Room><How /></Room>} />
        <Route path="/modes" element={<Room><Modes /></Room>} />
        <Route path="/start" element={<Room><Start /></Room>} />
        <Route path="/commands" element={<Room><Commands /></Room>} />
        <Route path="/tested" element={<Room><Tested /></Room>} />
        <Route path="/console" element={<Room><Console /></Room>} />
        <Route path="/console/states" element={<Room><ConsoleStates /></Room>} />
        <Route path="/gaia" element={<Room><Gaia /></Room>} />
        <Route path="*" element={<Room><NoMatch /></Room>} />
      </Routes>
      {Review && <React.Suspense fallback={null}><Review /></React.Suspense>}
    </HashRouter>
  </React.StrictMode>,
)
