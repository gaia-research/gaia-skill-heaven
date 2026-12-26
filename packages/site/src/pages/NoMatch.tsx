import { Link, useLocation } from 'react-router-dom'
import { PAGES } from '../site/nav'
import { Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import './no-match.css'

/** An address that is no page here. The site answers the way the engine does: it says so, and names what is close. */
export default function NoMatch() {
  const { pathname } = useLocation()
  return (
    <Shell
      title="No match"
      scene={
        <Scene shot="zero" className="none">
          <div className="sx-head">
            <h1>No match</h1>
            <p className="sx-lede">There is nothing here called <code className="lost">{pathname}</code>, and we don’t guess. This is what there is:</p>
          </div>
        </Scene>
      }
    >
      <ul className="found">
        {Object.values(PAGES).map((p) => (
          <li key={p.to}>
            <Link className="slat" to={p.to}>
              <b>{p.label}</b>
              <span>{p.about}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  )
}
