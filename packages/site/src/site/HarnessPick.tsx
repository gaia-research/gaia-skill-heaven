import { HARNESS_PATHS } from '@gaia-skill-heaven/status'
import { HarnessMark } from '../harnessMarks'
import { EXAMPLE, NONE, useHarness } from './harness'

/** Which agent do you use? One choice, asked once: the rest of the site remembers it for the visit. */
export function HarnessPick({ onPick }: { onPick?(id: string): void }) {
  const { choice, choose } = useHarness()
  const pick = (id: string) => {
    choose(id)
    onPick?.(id)
  }
  return (
    <fieldset className="pick">
      <legend className="sr-only">Which coding agent do you use?</legend>
      {HARNESS_PATHS.map((h) => (
        <label key={h.id}>
          <input type="radio" name="harness" value={h.id} checked={choice === h.id} onChange={() => pick(h.id)} />
          <span>
            <i aria-hidden="true">{h.bin && <HarnessMark id={h.id} harness={h.name} />}</i>
            {h.bin ? h.name : 'Another one'}
          </span>
        </label>
      ))}
      <label>
        <input type="radio" name="harness" value={NONE} checked={choice === NONE} onChange={() => pick(NONE)} />
        <span><i aria-hidden="true" />None yet</span>
      </label>
    </fieldset>
  )
}

/** The same choice, where a page only needs it to spell a command. */
export function Spelled({ label = 'Commands spelled for' }: { label?: string }) {
  const { harness, choose } = useHarness()
  return (
    <label className="spelled">
      <span>{label}</span>
      <select value={(harness ?? EXAMPLE).id} onChange={(e) => choose(e.target.value)}>
        {HARNESS_PATHS.map((h) => <option key={h.id} value={h.id}>{h.bin ? h.name : 'another client'}</option>)}
      </select>
    </label>
  )
}
