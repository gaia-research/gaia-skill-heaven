import { Suspense, lazy, useState } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Which front page is live. Turning this back to 'gold' is the whole rollback:
 * the previous poster, its live figure and its loading screen are untouched.
 */
export const FRONT_PAGE: 'fall' | 'gold' = 'fall'

const Front = lazy(() => import('./Front'))
const Gold = lazy(() => import('../variations/VariationHeroA').then((m) => ({ default: m.VariationHeroA })))

/** `?cover=gold` or `?cover=fall`, before or after the hash, for a side-by-side look. */
function requested(search: string): 'fall' | 'gold' | null {
  for (const q of [search, typeof window === 'undefined' ? '' : window.location.search]) {
    const v = new URLSearchParams(q).get('cover')
    if (v === 'gold' || v === 'fall') return v
  }
  return null
}

export function Cover() {
  const { search } = useLocation()
  const [first] = useState(search)
  const page = requested(search) ?? requested(first) ?? FRONT_PAGE
  return (
    <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: page === 'gold' ? '#1b1a1c' : '#050608' }} />}>
      {page === 'gold' ? <Gold /> : <Front />}
    </Suspense>
  )
}
