import { Link } from 'react-router-dom'
import mark from '../assets/brand/skill-heaven-mark.webp'
import heaven3 from '../assets/shots/glass-heaven-3.webp'
import heaven4 from '../assets/shots/glass-heaven-4.webp'
import heaven8 from '../assets/shots/glass-heaven-8.webp'
import ultra2 from '../assets/shots/glass-ultra-2.webp'
import ultra3 from '../assets/shots/glass-ultra-3.webp'
import ultra4 from '../assets/shots/glass-ultra-4.webp'
import { HOUSES, SITE, type SurfaceId } from '../product'
import { RELEASE } from '../release'
import { PAGES, place } from './nav'
import { Out } from './parts'
import { Loose, type Piece } from './Scene'
import './foot.css'

type To = readonly [to: string, label: string]
const COLUMNS: readonly (readonly [string, readonly To[]])[] = [
  ['Product', [[PAGES.how.to, PAGES.how.label], [PAGES.start.to, PAGES.start.label], [PAGES.commands.to, PAGES.commands.label], [PAGES.console.to, PAGES.console.label], [PAGES.tested.to, PAGES.tested.label]]],
  ['Modes', [['/modes?m=zero', '/skill-zero'], ['/modes?m=heaven', '/skill-heaven'], ['/modes?m=hell', '/skill-hell'], ['/modes?m=ultra', '/skill-ultra']]],
  ['Look after it', [[place('commands', 'settings'), 'Settings'], [place('commands', 'care'), 'Update or remove'], [place('commands', 'problems'), 'If something goes wrong']]],
]

/** The name of the house, and the one under it. Which stands on top depends on the world the page is in. */
const NAMES: Record<SurfaceId, readonly [string, string]> = {
  zero: ['SKILL ZERO', 'SKILL HEAVEN'],
  heaven: ['SKILL HEAVEN', 'SKILL HELL'],
  hell: ['SKILL HELL', 'SKILL HEAVEN'],
  ultra: ['SKILL ULTRA', 'SKILL ZERO'],
}
/** The glass lies where the two names leave room for it. Zero has none. */
const GLASS: Record<SurfaceId, readonly Piece[]> = {
  zero: [],
  heaven: [[heaven4, 87, 0.1, 1.9, 8], [heaven8, 80.6, 0.18, 1.05, -16], [heaven3, 95.6, 1.95, 0.8, 26]],
  hell: [[heaven4, 88.6, 1.72, 1.5, 32], [heaven8, 82.4, 2.2, 0.9, -26], [heaven3, 96, 1.5, 0.7, 60]],
  ultra: [[ultra4, 88.6, 0.12, 1.9, 4], [ultra2, 85.2, 1.5, 1, -8], [ultra3, 96, 1.7, 0.9, 14]],
}
/** Anton, set to the width of the page: how wide each name is when the longest is 1000. */
const WIDE: Record<string, number> = { 'SKILL HEAVEN': 1000, 'SKILL HELL': 789, 'SKILL ZERO': 822, 'SKILL ULTRA': 861 }

export function Foot({ world = 'heaven' }: { world?: SurfaceId }) {
  const [name, ghost] = NAMES[world]
  return (
    <footer className="sx-foot">
      <nav className="foot__cols" aria-label="Every page">
        <div className="foot__brand">
          <Link to="/"><img src={mark} alt="" width={44} height={44} loading="lazy" /><span>{SITE.repoName}<span className="sr-only">, front page</span></span></Link>
          <p>One angel, two directions. Converge on the problem, or explore all around it. One session, no skill installed.</p>
        </div>
        {COLUMNS.map(([title, links]) => (
          <div key={title}>
            <h2>{title}</h2>
            <ul>{links.map(([to, label]) => <li key={to}><Link to={to}>{label}</Link></li>)}</ul>
          </div>
        ))}
        <div>
          <h2>Gaia</h2>
          <ul>
            <li><Link to={PAGES.gaia.to}>{PAGES.gaia.label}</Link></li>
            {[...HOUSES].filter((h) => h.href).reverse().map((h) => <li key={h.id}><Out className="" href={h.href!}>{h.name}</Out></li>)}
            <li><a href="./guides/">Developer guides</a></li>
            <li><Out className="" href={SITE.repoUrl}>GitHub</Out></li>
            <li><Out className="" href={SITE.issuesUrl}>Report a problem</Out></li>
          </ul>
        </div>
      </nav>
      <i className="foot__band" aria-hidden="true" />
      <div className="foot__word" aria-hidden="true">
        <svg viewBox="0 0 1000 322" focusable={false}>
          <text className="foot__ghost" x="9" y="306" textLength={WIDE[ghost]! * 0.988} lengthAdjust="spacingAndGlyphs">{ghost}</text>
          <text className="foot__name" x="0" y="174" textLength={WIDE[name]} lengthAdjust="spacingAndGlyphs">{name}</text>
        </svg>
        <Loose late turned={world === 'hell'} of={GLASS[world]} />
      </div>
      <p className="foot__bar">
        <span>Skill Heaven {RELEASE.pluginVersion} · Portable Agent Plugin · Not on npm</span>
        <span>Gaia Research · {SITE.licence}</span>
      </p>
    </footer>
  )
}
