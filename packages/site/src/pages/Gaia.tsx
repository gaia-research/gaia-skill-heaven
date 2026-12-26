import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { HOUSES } from '../product'
import { Out, Title } from '../site/parts'
import { face, Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import { MODES, ORDER } from './modes'
import './gaia.css'

/**
 * The two reading rooms of the Gaia world. They open on their own dates, decided
 * elsewhere, so their addresses are not in the source: a build that is allowed to
 * open one is given it (VITE_GAIA_MANGA_URL, VITE_GAIA_WIKI_URL). Without it the
 * door is plain text, and nobody is sent to a page that turns them away.
 */
const opened = (address: string | undefined): string | null => (address && /^https:\/\/\S+$/.test(address) ? address : null)

interface Room {
  id: string
  name: string
  what: string
  href: string | null
}

const ROOMS: readonly Room[] = [
  {
    id: 'manga',
    name: 'Gaia Manga',
    what: 'Original stories, told in chapters. No knowledge of the tools required.',
    href: opened(import.meta.env.VITE_GAIA_MANGA_URL),
  },
  {
    id: 'wiki',
    name: 'Gaia Wiki',
    what: 'The companion to the stories: people, places, objects and terms, with care about spoilers.',
    href: opened(import.meta.env.VITE_GAIA_WIKI_URL),
  },
]

/** One light, three names. The order is the order the rays leave the glass in. */
const WORK = [
  ['tree', 'The public registry the skills come from, and the evidence collected for them.'],
  ['research', 'The open lab. It measures what skills cost, and is working on how to tell whether they help. Its mascot, Milim, is somebody else.'],
  ['heaven', 'You are here.'],
].map(([id, what]) => ({ ...HOUSES.find((h) => h.id === id)!, what }))

const STATE = {
  zero: 'At rest, eyes closed.',
  heaven: 'Eyes open, looking at you.',
  hell: 'A photographic negative of herself, with one red tear.',
  ultra: 'One golden eye open, the other closed over a red tear.',
} as const

/** Who she is, and what else is out there. Fiction on one side, tools on the other, and the line between them drawn. */
export default function Gaia() {
  return (
    <Shell
      page="gaia"
      title="Lucy and the Gaia world"
      scene={
        <Scene shot="gaia" className="gaia">
          <div className="sx-head">
            <h1>Her name is Lucy</h1>
            <p className="sx-lede">
              Lucia, officially. She is the face of Skill Heaven, in four states: Zero, Heaven, Hell and Ultra. Same person,
              different amount of sword.
            </p>
            <p className="sx-dim">
              She’s a character, not a feature. The tools work the same whether you know her or not.
            </p>
          </div>
        </Scene>
      }
    >
      <ul className="states">
        {ORDER.map((id) => (
          <li key={id}>
            <Link to={`/modes?m=${id}`} data-world={id}>
              <span className="pane"><img src={face(id)} alt={STATE[id]} width={720} height={960} loading="lazy" decoding="async" /></span>
              <b>{MODES[id].name}</b>
            </Link>
          </li>
        ))}
      </ul>

      <section className="rooms" aria-labelledby="stories-h">
        <div>
          <Title id="stories-h">The stories</Title>
          {ROOMS.some((r) => !r.href) && <p className="sx-small">There’s nothing to sign up for. When they open, the doors will be here.</p>}
        </div>
        <ul className="rooms__doors" data-world="zero">
          {ROOMS.map((r) => (
            <li key={r.id} data-room={r.id} data-open={r.href ? true : undefined}>
              {r.href ? <Out className="rooms__name" href={r.href}>{r.name}</Out> : <span className="rooms__name">{r.name}</span>}
              {!r.href && <span className="rooms__soon">Coming soon</span>}
              <p>{r.what}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rooms" aria-labelledby="work-h">
        <div>
          <Title id="work-h">The work</Title>
          <p className="sx-small">One light, three names.</p>
        </div>
        <div className="work">
          <svg className="work__light" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true" focusable={false}>
            <path className="light__one" d="M-400 50H40" />
            {WORK.map((h, i) => <path key={h.id} style={{ stroke: h.hue }} d={`M40 50 100 ${[16.7, 50, 83.3][i]}`} />)}
          </svg>
          {/* the glass lies on the point where the rays part, so they leave through its faces */}
          <svg className="work__prism" viewBox="0 0 80 92" fill="none" aria-hidden="true" focusable={false}><path d="M4 4 76 46 4 88z" /><path d="M4 4 26 46 4 88M26 46h50" /></svg>
          <ul>
            {WORK.map((h) => (
              <li key={h.id} className="pane" style={{ '--hue': h.hue } as CSSProperties}>
                {h.href ? <Out className="rooms__name" href={h.href}>{h.name}</Out> : <span className="rooms__name">{h.name}</span>}
                <p>{h.what}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </Shell>
  )
}
