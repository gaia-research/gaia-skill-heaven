import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Arrow, Check, Copy, Down } from '../front/icons'
import { say } from './announce'

/** Something a person types, with a button that takes it. `arg` is theirs to fill in, so it is shown and not copied. */
export function Cmd({ run, arg, sigil = '›', label }: { run: string; arg?: string; sigil?: string; label: string }) {
  const [done, setDone] = useState(false)
  const text = useRef<HTMLSpanElement>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(arg ? `${run} ` : run)
      setDone(true)
      say(`Copied: ${label}`)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setDone(false), 1600)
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
          <span ref={text}>{run}</span>
          {arg && <em> {arg}</em>}
        </span>
      </code>
      <button type="button" onClick={copy}>
        {done ? <Check /> : <Copy />}
        <span>{done ? 'Copied' : 'Copy'}</span>
        <span className="sr-only"> {label}</span>
      </button>
    </div>
  )
}

/** The one filled action of a page. */
export const Go = ({ to, state, small, children }: { to: string; state?: unknown; small?: boolean; children: ReactNode }) => (
  <Link className={`sx-plate${small ? ' sx-plate--small' : ''}`} to={to} state={state}>
    {children}
    {!small && <Arrow />}
  </Link>
)

export const Out = ({ href, children, className = 'sx-link' }: { href: string; children: ReactNode; className?: string }) => (
  <a className={className} href={href} target="_blank" rel="noreferrer noopener">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
)

/** A question whose short answer is already on the page. Opening it adds detail and nothing a reader had to know. */
export function More({ id, ask, answer, group, open, children }: { id?: string; ask: string; answer: ReactNode; group?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="sx-more" id={id} {...(group ? { name: group } : {})} open={open}>
      <summary>
        <span className="sx-more__ask">{ask}</span>
        <span className="sx-more__answer">{answer}</span>
        <Down />
      </summary>
      <div className="sx-more__body">{children}</div>
    </details>
  )
}

/** A skill that is in the session: the same cut stone as on the front page. */
export const Stone = ({ out = false }: { out?: boolean }) => <i className={`sx-stone${out ? ' sx-stone--out' : ''}`} aria-hidden="true" />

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
