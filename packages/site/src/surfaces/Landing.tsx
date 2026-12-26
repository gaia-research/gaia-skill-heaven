import { Navigate, useLocation, useNavigationType } from 'react-router-dom'
import '../pages/How'
import type { Way } from '../site/arrival'
import { forward } from '../site/forward'

/**
 * The way in from the front page. Its door closes over `/landing`, and it fetches
 * this file as soon as somebody reaches for a link: that brings How it works
 * along, so the page is there when the door opens. Most of its other links are
 * about a mode, so the modes follow.
 */
void import('../pages/Modes').catch(() => undefined)

export default function Landing() {
  const { search } = useLocation()
  const way: Way = { opened: useNavigationType() === 'POP' }
  return <Navigate to={forward('landing', new URLSearchParams(search))} replace state={way} />
}
