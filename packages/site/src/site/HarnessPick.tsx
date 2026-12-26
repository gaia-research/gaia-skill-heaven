import { HARNESS_PATHS } from '@gaia-skill-heaven/status'
import { HarnessMark } from '../harnessMarks'
import { EXAMPLE, NONE, useHarness } from './harness'

/** Which agent do you use? One choice, asked once: the rest of the site remembers it for the visit. */
export function HarnessPick() {
  const { choice, choose } = useHarness()
  return (
    <fieldset className="pick">
      <legend className="sr-only">Which coding agent do you use?</legend>
      {HARNESS_PATHS.map((h) => (
        <label key={h.id}>
          <input type="radio" name="harness" value={h.id} checked={choice === h.id} onChange={() => choose(h.id)} />
          <span className="pane" data-unlit={choice === h.id ? undefined : true}>
            <i aria-hidden="true">{h.bin && <HarnessMark id={h.id} harness={h.name} />}</i>
            {h.bin ? h.name : 'Another one'}
          </span>
        </label>
      ))}
      <label>
        <input type="radio" name="harness" value={NONE} checked={choice === NONE} onChange={() => choose(NONE)} />
        <span className="pane" data-unlit={choice === NONE ? undefined : true}><i aria-hidden="true" />None yet</span>
      </label>
    </fieldset>
  )
}

/** The same choice, where a page only needs it to spell a command. `named`: only agents we know by name. */
export function Spelled({ label = 'Commands for', named = false }: { label?: string; named?: boolean }) {
  const { harness, choose } = useHarness()
  const list = named ? HARNESS_PATHS.filter((h) => h.bin) : HARNESS_PATHS
  const shown = list.find((h) => h.id === harness?.id) ?? EXAMPLE
  return (
    <label className="spelled">
      <span>{label}</span>
      <select value={shown.id} onChange={(e) => choose(e.target.value)}>
        {list.map((h) => <option key={h.id} value={h.id}>{h.bin ? h.name : 'another agent'}</option>)}
      </select>
    </label>
  )
}
