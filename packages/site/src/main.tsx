import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Arrive, page } from './components/Arrive'
import { Cover } from './front/Cover'
import Instrument from './surfaces/Hero'
import Live from './surfaces/Live'
import Start from './surfaces/Start'
import Console from './surfaces/Console'
import './styles/system.css'

// HashRouter so the site works on any static host with no server rewrites.
//
// Production surfaces:
//   "/"            the front page: one fall through the seven readings, live.
//                  The previous poster (Hero A · Reredos, the gold reference)
//                  stays whole behind `?cover=gold`; see front/Cover.tsx.
//   "/landing"     the document.
//   "/instrument"  the static "instrument" sampler — operate the one line to
//                  decide which surface to pick; no scrollytelling.
//   "/live"        the production update: what shipped, the clean-install
//                  receipt, and what stays provisional.
//   "/start"       install & onboarding: pick your harness, get its exact path.
//   "/console"     the inspectable prototype of every status/Lens/receipt
//                  projection, rendered from FIXTURE data and labelled so.
// The old /hero-a, /hero-b variation review routes and the prototype Switcher
// are gone.

// The document carries the live figure's runtime, so it is fetched when it is
// opened and never by a visit that stays on the front page.
const Landing = page(() => import('./surfaces/Landing'))
// Review builds only (VITE_PREVIEW=1): a strip that swaps the front pages and reads this device.
const Review = import.meta.env.VITE_PREVIEW ? React.lazy(() => import('./review/Review')) : null

// Redirect bare paths (e.g. /landing -> /#/landing, /live -> /#/live)
// so direct URLs, bookmarks, and dev server refreshes land on the intended surface.
const barePathMatch = window.location.pathname.match(/^(.*)\/(landing|instrument|live|start|console)\/?$/)
if (barePathMatch) {
  const [, base, route] = barePathMatch
  const targetBase = base ? `${base}/` : '/'
  const target = `${targetBase}#/${route}${window.location.search}${window.location.hash}`
  window.history.replaceState(null, '', target)
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/" element={<Cover />} />
        <Route
          path="/landing"
          element={
            <Arrive>
              <React.Suspense fallback={<div style={{ minHeight: '100vh', background: '#1b1a1c' }} />}>
                <Landing />
              </React.Suspense>
            </Arrive>
          }
        />
        <Route path="/instrument" element={<Instrument />} />
        <Route path="/live" element={<Live />} />
        <Route path="/start" element={<Start />} />
        <Route path="/console" element={<Console />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {Review && <React.Suspense fallback={null}><Review /></React.Suspense>}
    </HashRouter>
  </React.StrictMode>,
)
