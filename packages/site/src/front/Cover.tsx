import { Suspense, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { Arrive, page as fetched } from '../components/Arrive'

/**
 * Which front page is live. Turning this back to 'gold' is the whole rollback:
 * the previous poster, its live figure and its loading screen are untouched.
 */
export const FRONT_PAGE: 'fall' | 'gold' = 'fall'

type Page = 'fall' | 'gold'

// A choice made while the page is open, by the review strip only.
let chosen: Page | null = null
const told = new Set<() => void>()
export function chooseCover(page: Page): void {
  chosen = page
  for (const f of told) f()
}
const subscribe = (f: () => void) => {
  told.add(f)
  return () => void told.delete(f)
}
const useChosen = () => useSyncExternalStore(subscribe, () => chosen, () => null)

const Front = fetched(() => import('./Front'))
const Gold = fetched(() => import('../variations/VariationHeroA').then((m) => ({ default: m.VariationHeroA })))

/** `?cover=gold` or `?cover=fall`, before or after the hash, for a side-by-side look. */
function requested(search: string): Page | null {
  for (const q of [search, typeof window === 'undefined' ? '' : window.location.search]) {
    const v = new URLSearchParams(q).get('cover')
    if (v === 'gold' || v === 'fall') return v
  }
  return null
}

export function useCover(): Page {
  const { search } = useLocation()
  const [first] = useState(search)
  return useChosen() ?? requested(search) ?? requested(first) ?? FRONT_PAGE
}

export function Cover() {
  const page = useCover()
  return (
    <Arrive>
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: page === 'gold' ? '#1b1a1c' : '#050608' }} />}>
        {page === 'gold' ? <Gold /> : <Front />}
      </Suspense>
    </Arrive>
  )
}
