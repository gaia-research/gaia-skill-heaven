import { Link } from 'react-router-dom'
import { HER } from './her'
import { MODES, ORDER } from './modes'
import './mode-doors.css'

/** Four windows in a row, one per mode: the way from "how" to "how much". */
export function ModeDoors() {
  return (
    <ul className="doors">
      {ORDER.map((id) => (
        <li key={id}>
          <Link to={`/modes?m=${id}`} data-world={id}>
            <span className="doors__pane" aria-hidden="true">
              <img className={`her her--${id}`} src={HER[id].small} alt="" width={HER[id].w} height={HER[id].h} loading="lazy" decoding="async" />
            </span>
            <span className="doors__who">{MODES[id].who.map((w) => <span key={w}>{w} </span>)}</span>
            <span className="doors__name">{MODES[id].name}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
