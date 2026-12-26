/**
 * A campaign plan, set in type. Every word is the engine's own, read from the
 * recording: this only picks out the parts and says where the rest is.
 */
import { RUNG_BAND, type RungId } from '../product'
import { Through } from '../site/Light'
import { Raw } from '../site/parts'

interface Phase { name: string; rung: string; how: string; skills: string[]; work: string[] }

const between = (text: string, from: string, to: RegExp): string => {
  const start = text.indexOf(from)
  if (start < 0) return ''
  const rest = text.slice(start + from.length)
  const end = rest.search(to)
  return end < 0 ? rest : rest.slice(0, end)
}
const items = (block: string): string[] => block.split('\n').map((l) => l.trim()).filter((l) => /^(- |\d+\. )/.test(l)).map((l) => l.replace(/^(- |\d+\. )/, '').replaceAll('`', ''))
const section = (plan: string, title: string) => items(between(plan, `## ${title}\n`, /\n## /))

function phases(plan: string): Phase[] {
  return between(plan, '## Phases\n', /\n## /).split('\n### ').slice(1).map((block) => {
    const [head = ''] = block.split('\n')
    const [, rung = '', how = ''] = /Rung: (\w+) · \w+\. (.+)/.exec(block) ?? []
    return {
      name: head.replace(/^\d+\. /, ''),
      rung,
      how,
      skills: [...between(block, 'Skills:\n', /\nWork:/).matchAll(/- `([^`]+)`/g)].map((m) => m[1]!),
      work: items(between(block, 'Work:\n', /$^/)),
    }
  })
}

const List = ({ of }: { of: string[] }) => <ul>{of.map((l) => <li key={l}>{l}</li>)}</ul>

export function Plan({ text, goal }: { text: string; goal: string }) {
  const [plan = ''] = text.split('\n---\n')
  return (
    <div className="plan pane">
      <h3>{goal}</h3>
      <ol className="plan__phases">
        {phases(plan).map((p) => (
          <li key={p.name}>
            <Through of={RUNG_BAND[p.rung as RungId]} />
            <h4>{p.name}</h4>
            <p><code>{p.rung}</code> {p.how}</p>
            <List of={p.work} />
            <p className="plan__skill">{p.skills.join(', ')}</p>
          </li>
        ))}
      </ol>
      <dl className="plan__limits">
        <div><dt>Runs on its own</dt><dd><List of={section(plan, 'Runs on its own')} /></dd></div>
        <div><dt>Needs you</dt><dd><List of={section(plan, 'Needs you')} /></dd></div>
        <div><dt>Done when this passes</dt><dd><List of={section(plan, 'Checks that close work')} /></dd></div>
      </dl>
      <Raw ask="Read the plan as printed" label="The plan as the engine printed it">{plan.trim()}</Raw>
    </div>
  )
}
