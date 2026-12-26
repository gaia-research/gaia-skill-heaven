import { Link } from 'react-router-dom'
import { tall } from '../site/Scene'
import { MODES, ORDER } from './modes'
import './mode-doors.css'

/** Four panes in a row, one per mode, each cut the way its world is cut: the way from "how" to "how much". */
export function ModeDoors() {
  return (
    <ul className="doors">
      {ORDER.map((id) => (
        <li key={id}>
          <Link to={`/modes?m=${id}`} data-world={id}>
            <span className="pane doors__pane" aria-hidden="true"><img src={tall(id)} alt="" width={1080} height={1440} loading="lazy" decoding="async" /></span>
            <span className="doors__who">{MODES[id].way}</span>
            <span className="doors__name">{MODES[id].name}, {MODES[id].word}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
