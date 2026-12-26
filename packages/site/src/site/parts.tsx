import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Arrow, Check, Copy } from '../front/icons'
import { say } from './announce'

/** Something a person types, with a button that takes it. `arg` is theirs to fill in, so it is shown and not copied. */
export function Cmd({ run, arg, sigil = '›', label }: { run: string; arg?: string; sigil?: string; label: string }) {
  // what was taken, not that something was: the command can change under the button
  const [taken, setTaken] = useState<string | null>(null)
  const text = useRef<HTMLSpanElement>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const word = taken === run ? 'Copied' : 'Copy'

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(arg ? `${run} ` : run)
      setTaken(run)
      say(`Copied: ${label}`)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setTaken(null), 1600)
    } catch {
      const all = document.createRange()
      if (text.current) all.selectNodeContents(text.current)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(all)
      say('Copying is not available here. The command is selected: copy it by hand.')
    }
  }

  return (
    <div className="sx-cmd">
      <code>
        <i aria-hidden="true">{sigil}</i>
        <span>
          <span ref={text}>{unbroken(run)}</span>
          {arg && <> <em>{arg}</em></>}
        </span>
      </code>
      <button type="button" onClick={copy} aria-label={`${word} ${label}`}>
        {word === 'Copied' ? <Check /> : <Copy />}
        <span>{word}</span>
      </button>
    </div>
  )
}

/** A long line may break between words, or inside an address. A flag and a short word stay whole. */
const unbroken = (run: string): ReactNode =>
  run.split(' ').map((word, i) => (
    <span key={i}>
      {i > 0 && ' '}
      {word.length <= 30 ? <span className="sx-whole">{word}</span> : word}
    </span>
  ))

/** The one filled action of a page. */
export const Go = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link className="sx-plate" to={to}>
    {children}
    <Arrow />
  </Link>
)

export const Out = ({ href, children, className = 'sx-link' }: { href: string; children: ReactNode; className?: string }) => (
  <a className={className} href={href} target="_blank" rel="noreferrer noopener">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
)

/** There is more under this. Without a stem, because the front page's stemmed arrow means "fall". */
const Under = () => (
  <svg className="sx-under" width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden focusable={false}>
    <path d="M3.8 6 8 10.2 12.2 6" />
  </svg>
)

/** A question whose short answer is already on the page. Opening it adds detail and nothing a reader had to know. */
export function More({ id, ask, answer, group, children }: { id?: string; ask: string; answer: ReactNode; group?: string; children: ReactNode }) {
  return (
    <details className="sx-more" id={id} {...(group ? { name: group } : {})}>
      <summary>
        <span className="sx-more__ask">{ask}</span>
        <span className="sx-more__answer">{answer}</span>
        <Under />
      </summary>
      <div className="sx-more__body">{children}</div>
    </details>
  )
}

/** The machine's own words in full, for whoever wants to check. */
export const Raw = ({ ask, label, note, children }: { ask: string; label: string; note?: ReactNode; children: string }) => (
  <details className="sx-raw">
    <summary>{ask}<Under /></summary>
    {note && <p className="sx-small">{note}</p>}
    <pre className="sx-print" role="region" tabIndex={0} aria-label={label}>{children}</pre>
  </details>
)

/** Two or three words to choose between, where the choice changes only what stands beside it. */
export function Switch<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string])[]; onPick(value: T): void }) {
  // the same switch can stand twice on a page, and a radio group is known by its name
  const name = useId()
  return (
    <fieldset className="sx-switch">
      <legend className="sr-only">{label}</legend>
      {options.map(([id, word]) => (
        <label key={id}>
          <input type="radio" name={name} value={id} checked={value === id} onChange={() => onPick(id)} />
          <span>{word}</span>
        </label>
      ))}
    </fieldset>
  )
}
