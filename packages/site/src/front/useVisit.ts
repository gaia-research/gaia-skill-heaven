import { useCallback, useEffect, useRef, useState } from 'react'
import { lucyVisit, setLucyVisit } from '../lucy-scene/session'
import type { RungId } from '../product'
import type { Progress } from './pack'

/**
 * One loading screen per visit.
 *
 * pending: nothing is painted yet; a warm cache never shows the loading screen
 * loading: real bytes, with a way in at any moment
 * ready:   everything is decoded; one beat, then the opening
 * failed:  a file could not be had; try again, or enter without it
 * done:    the page is open
 */
export type Gate = 'pending' | 'loading' | 'ready' | 'failed' | 'done'

export const GATE = { warm: 300, hold: 260, minVisible: 700, ceiling: 20_000 } as const

/**
 * How the page opens. `opening` plays the performance; `skip` goes to the
 * stills and downloads no footage for the rest of the visit; `return` is a
 * visitor coming back from another page of the site.
 */
export type Opens = 'opening' | 'skip' | 'return'

let stillsOnly = false

/** The visitor skipped: stills for the whole visit, on every page. */
export const choseStills = () => stillsOnly

let chosen: RungId = 'low'

/** The rung chosen on the cover. It belongs to the visit: the document and back, or another look at the opening, does not lose it. */
export const chosenRung = () => chosen
export const choose = (rung: RungId): RungId => (chosen = rung)

/** Start over, as a first visit would (tests and the review strip). */
export function resetVisit(): void {
  stillsOnly = false
  chosen = 'low'
}

export interface Visit {
  gate: Gate
  progress: Progress
  late: boolean
  /** true once she has been seen on this visit: no loading screen, no opening */
  returning: boolean
  skip(): void
  retry(): void
}

/**
 * `load` fetches what the opening needs and reports real bytes as they arrive.
 */
export function useVisit(
  enabled: boolean,
  load: (tell: (p: Progress) => void, signal: AbortSignal) => Promise<void>,
  onOpen: (how: Opens) => void,
): Visit {
  const [returning] = useState(() => lucyVisit() !== 'unset')
  const [gate, setGate] = useState<Gate>(enabled && !returning ? 'pending' : 'done')
  const [progress, setProgress] = useState<Progress>({ have: 0, total: 0 })
  const [late, setLate] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const gateRef = useRef(gate)
  gateRef.current = gate
  const shownAt = useRef(0)
  const open = useRef(onOpen)
  open.current = onOpen
  const loadRef = useRef(load)
  loadRef.current = load

  const finish = useCallback((how: Opens) => {
    if (gateRef.current === 'done') return
    gateRef.current = 'done'
    if (how === 'skip') stillsOnly = true
    setGate('done')
    // later pages follow this visit: no second loading screen and no second character file
    setLucyVisit('static')
    open.current(how)
  }, [])

  useEffect(() => {
    if (!enabled) {
      // the page went to the stills on its own (no WebGL, less motion asked for): nothing is left to wait for
      if (gateRef.current !== 'done') {
        gateRef.current = 'done'
        setGate('done')
        setLucyVisit('static')
      }
      return undefined
    }
    const stop = new AbortController()
    let waiting = 0
    let told = 0
    const tell = (p: Progress) => {
      const now = performance.now()
      if (told && now - told < 80 && p.have !== p.total) return
      told = now
      setProgress(p)
    }
    if (returning) open.current('return')
    loadRef.current(tell, stop.signal).then(
      () => {
        if (stop.signal.aborted || gateRef.current === 'done') return
        if (gateRef.current === 'pending') {
          finish('opening')
          return
        }
        setGate('ready')
        const seen = performance.now() - shownAt.current
        waiting = window.setTimeout(() => finish('opening'), Math.max(GATE.hold, GATE.minVisible - seen))
      },
      () => {
        if (!stop.signal.aborted && gateRef.current !== 'done') setGate('failed')
      },
    )
    return () => {
      stop.abort()
      window.clearTimeout(waiting)
    }
  }, [enabled, attempt, returning, finish])

  useEffect(() => {
    if (gate !== 'pending') return undefined
    const t = window.setTimeout(() => {
      shownAt.current = performance.now()
      setGate((g) => (g === 'pending' ? 'loading' : g))
    }, GATE.warm)
    return () => window.clearTimeout(t)
  }, [gate])

  useEffect(() => {
    if (gate !== 'loading') return undefined
    const t = window.setTimeout(() => setLate(true), GATE.ceiling)
    return () => window.clearTimeout(t)
  }, [gate])

  return {
    gate,
    progress,
    late,
    returning,
    skip: useCallback(() => finish('skip'), [finish]),
    retry: useCallback(() => {
      setLate(false)
      setProgress({ have: 0, total: 0 })
      setGate('loading')
      setAttempt((n) => n + 1)
    }, []),
  }
}
