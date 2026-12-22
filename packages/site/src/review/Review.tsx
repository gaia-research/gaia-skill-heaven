import { useCallback, useEffect, useRef, useState } from 'react'
import { chooseCover, useCover } from '../front/Cover'
import { resetLucyVisit } from '../lucy-scene/session'
import { resetVisit } from '../front/useVisit'
import { reelsSupported } from '../front/stage/reel'
import './review.css'

/**
 * The review strip. It exists only in builds made with VITE_PREVIEW=1 and is
 * never part of the public site. One tap swaps the new front page for the
 * present one, and it reads what this very device does with either: that is
 * the only way to know how a real phone behaves.
 */

interface Cut { to: string; answered: number; frames: number; median: number; slow: number }
interface Numbers {
  shown: number
  opening: number
  open: number
  rest: { median: number; slow: number; fps: number } | null
  cuts: Cut[]
}

const EMPTY: Numbers = { shown: 0, opening: 0, open: 0, rest: null, cuts: [] }

function spread(gaps: number[]): { median: number; slow: number; fps: number } {
  const s = [...gaps].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0
  const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)
  return { median: Math.round(at(0.5) * 10) / 10, slow: Math.round(at(0.95) * 10) / 10, fps: Math.round(1000 / Math.max(1, mean)) }
}

const bytes = () =>
  (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).reduce(
    (n, r) => ({ wire: n.wire + (r.transferSize || 0), body: n.body + (r.decodedBodySize || 0), files: n.files + 1 }),
    { wire: 0, body: 0, files: 0 },
  )

export default function Review() {
  const page = useCover()
  const [open, setOpen] = useState(false)
  const [numbers, setNumbers] = useState<Numbers>(EMPTY)
  const [said, setSaid] = useState('')
  const began = useRef(0)
  const gaps = useRef<number[]>([])
  const press = useRef(0)

  // frame gaps, always the last three seconds
  useEffect(() => {
    let id = 0
    let last = 0
    const tick = (t: number) => {
      id = requestAnimationFrame(tick)
      if (last && t - last < 1000) gaps.current.push(t - last)
      last = t
      let sum = 0
      for (let i = gaps.current.length - 1; i >= 0; i--) {
        sum += gaps.current[i]!
        if (sum > 3000) {
          gaps.current.splice(0, i)
          break
        }
      }
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])

  // what the page says about itself, read from the outside
  useEffect(() => {
    began.current = page === 'fall' && !numbers.shown ? 0 : performance.now()
    let phase = ''
    let world = ''
    let cut: { to: string; from: number; answered: number } | null = null
    const down = (e: Event) => {
      if ((e.target as HTMLElement).closest?.('[role=radio], .vha-rung-btn')) press.current = e.timeStamp
    }
    const read = () => {
      const el = document.querySelector<HTMLElement>('.fall')
      const now = performance.now()
      if (document.querySelector('.gate') && !phase) setNumbers((n) => (n.shown ? n : { ...n, shown: Math.round(now - began.current) }))
      if (!el) return
      if (el.dataset.phase !== phase) {
        phase = el.dataset.phase ?? ''
        if (phase === 'opening') setNumbers((n) => ({ ...n, opening: Math.round(now - began.current) }))
        if (phase === 'open') setNumbers((n) => ({ ...n, open: Math.round(now - began.current) }))
      }
      if (el.dataset.world !== world) {
        world = el.dataset.world ?? ''
        if (press.current) {
          cut = { to: world, from: gaps.current.length, answered: Math.round(now - press.current) }
          press.current = 0
          const mine = cut
          window.setTimeout(() => {
            const run = gaps.current.slice(-Math.max(1, Math.round(gaps.current.length * 0.4)))
            const s = spread(run)
            setNumbers((n) => ({ ...n, cuts: [...n.cuts.slice(-7), { to: mine.to, answered: mine.answered, frames: run.length, median: s.median, slow: s.slow }] }))
          }, 1100)
        }
      }
    }
    const seen = new MutationObserver(read)
    seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase', 'data-world', 'data-gate'] })
    window.addEventListener('pointerdown', down, true)
    read()
    return () => {
      seen.disconnect()
      window.removeEventListener('pointerdown', down, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  useEffect(() => {
    if (!open) return undefined
    const t = window.setInterval(() => setNumbers((n) => ({ ...n, rest: spread(gaps.current) })), 700)
    return () => window.clearInterval(t)
  }, [open])

  const swap = useCallback(() => {
    // both start from nothing, as a first visit would
    resetLucyVisit()
    resetVisit()
    window.scrollTo(0, 0)
    window.location.hash = '#/'
    chooseCover(page === 'gold' ? 'fall' : 'gold')
  }, [page])

  const all = bytes()
  const report = {
    page: page === 'gold' ? 'present page' : 'new page',
    device: navigator.userAgent,
    screen: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    footage: reelsSupported() ? 'can be decoded' : 'not supported here',
    graphics: document.querySelector<HTMLElement>('.fall')?.dataset.tier ?? 'as started',
    megabytes: Math.round(all.body / 1e5) / 10,
    ...numbers,
  }
  const copy = () => {
    navigator.clipboard?.writeText(JSON.stringify(report, null, 1)).then(() => setSaid('Copied'), () => setSaid('Could not copy'))
    window.setTimeout(() => setSaid(''), 1600)
  }

  return (
    <aside className="pv" data-open={open || undefined} aria-label="Review tools">
      <div className="pv__row">
        <button type="button" onClick={swap}>{page === 'gold' ? 'See the new page' : 'Compare with gold'}</button>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Close' : 'Numbers'}</button>
      </div>
      {open && (
        <div className="pv__sheet">
          <dl>
            <div><dt>Frames now</dt><dd>{numbers.rest ? `${numbers.rest.fps} per second, slowest ${numbers.rest.slow} ms` : '…'}</dd></div>
            <div><dt>Loading screen, opening, open</dt><dd>{[numbers.shown, numbers.opening, numbers.open].map((n) => (n ? `${(n / 1000).toFixed(1)} s` : 'none')).join(', ')}</dd></div>
            <div><dt>Downloaded</dt><dd>{(all.body / 1e6).toFixed(1)} MB in {all.files} files</dd></div>
            <div><dt>Footage</dt><dd>{report.footage}</dd></div>
            <div><dt>Graphics</dt><dd>{report.graphics}</dd></div>
          </dl>
          {numbers.cuts.length > 0 && (
            <ul>{numbers.cuts.map((c, i) => <li key={i}>{c.to}: answered in {c.answered} ms, frames {c.median} ms, slowest {c.slow} ms</li>)}</ul>
          )}
          <p>Press a few rungs on the blade, wait two seconds after each, then copy.</p>
          <button type="button" onClick={copy}>{said || 'Copy the numbers'}</button>
        </div>
      )}
    </aside>
  )
}
