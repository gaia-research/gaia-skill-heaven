import { HOUSES } from '../product'
import { Out } from '../site/parts'
import { Shell } from '../site/Shell'
import { HER } from './her'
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

const WORK: Record<string, string> = {
  tree: 'The public registry the skills come from, and the evidence collected for them.',
  research: 'The open lab. It measures what skills cost, and is working on how to tell whether they help. Its mascot, Milim, is somebody else.',
}

/** Who she is, and what else is out there. Fiction on one side, tools on the other, and the line between them drawn. */
export default function Gaia() {
  const her = HER.zero
  return (
    <Shell page="gaia" title="Lucy and the Gaia world">
      <div className="gaia">
        <div className="gaia__say">
          <h1>Her name is Lucy</h1>
          <p className="sx-lede">
            Lucia, officially. She is the face of Skill Heaven, in four states: Zero, Heaven, Hell and Ultra. Same person,
            different amount of sword.
          </p>
          <p className="sx-dim">
            She’s a character, not a feature. The tools work the same whether you know her or not.
          </p>
        </div>
        <picture className="gaia__her">
          <source media="(max-width: 900px)" srcSet={her.small} />
          <img src={her.src} alt={her.alt} width={her.w} height={her.h} />
        </picture>
      </div>

      <div className="rooms">
        <section aria-labelledby="stories-h">
          <h2 id="stories-h">The stories</h2>
          <ul>
            {ROOMS.map((r) => (
              <li key={r.id} data-room={r.id}>
                {r.href ? <Out className="rooms__name" href={r.href}>{r.name}</Out> : <span className="rooms__name">{r.name}</span>}
                {!r.href && <span className="rooms__soon">Coming soon</span>}
                <p>{r.what}</p>
              </li>
            ))}
          </ul>
          {ROOMS.some((r) => !r.href) && <p className="sx-small">There’s nothing to sign up for. When they open, the doors will be here.</p>}
        </section>
        <section aria-labelledby="work-h">
          <h2 id="work-h">The work</h2>
          <ul>
            {[...HOUSES].filter((h) => h.href).reverse().map((h) => (
              <li key={h.id}>
                <Out className="rooms__name" href={h.href!}>{h.name}</Out>
                <p>{WORK[h.id]}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Shell>
  )
}
