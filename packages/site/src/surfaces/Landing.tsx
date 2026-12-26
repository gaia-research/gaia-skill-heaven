import { Navigate, useLocation } from 'react-router-dom'
import '../pages/How'
import { forward } from '../site/forward'

/**
 * The way in from the front page. Its door closes over `/landing`, and it fetches
 * this file as soon as somebody reaches for a link: that brings How it works
 * along, so the page is there when the door opens. The modes follow when the link
 * is about one of them.
 */
if (/tab=/.test(window.location.hash)) void import('../pages/Modes').catch(() => undefined)

export default function Landing() {
  const { search } = useLocation()
  return <Navigate to={forward('landing', new URLSearchParams(search))} replace />
}
