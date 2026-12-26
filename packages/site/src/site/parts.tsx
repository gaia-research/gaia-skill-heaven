import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Arrow, Check, Copy } from '../front/icons'
import { say } from './announce'

/**
 * Something a person types, with a button that takes it. `arg` is theirs to fill in, so it is shown and not copied.
 * `take` is what the button hands over, where that has to be more than what is typed.
 */
export function Cmd({ run, take = run, arg, sigil = '›', label }: { run: string; take?: string; arg?: string; sigil?: string; label: string }) {
  // what was taken, not that something was: the command can change under the button
  const [taken, setTaken] = useState<string | null>(null)
  const text = useRef<HTMLSpanElement>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const word = taken === run ? 'Copied' : 'Copy'

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(arg ? `${take} ` : take)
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

/** What a section is about. `note` is what a reader should know before reading it. */
export const Title = ({ id, note, children }: { id: string; note?: ReactNode; children: ReactNode }) => (
  <div className="sx-title">
    <h2 id={id}>{children}</h2>
    {note && <p className="sx-small">{note}</p>}
  </div>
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

/**
 * The exact version behind a plain statement, for whoever wants it: point at the words, tab to them
 * or tap them. Escape, or leaving, puts it away. The page has to make sense without it.
 */
export function Exact({ is, children }: { is: string; children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const el = tip.current
    if (!open || !el) return
    // never past the edge of a narrow window
    el.style.translate = ''
    const { left, right } = el.getBoundingClientRect()
    const over = left < 12 ? 12 - left : Math.min(0, document.documentElement.clientWidth - 12 - right)
    if (over) el.style.translate = `${over}px 0`
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape) }
  }, [open])

  return (
    <span
      className="sx-exact"
      ref={box}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
    >
      <button
        type="button"
        aria-describedby={id}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => setOpen((o) => (e.nativeEvent as PointerEvent).pointerType === 'mouse' || !o)}
      >
        {children}
      </button>
      <span className="sx-exact__tip" role="tooltip" aria-live="off" id={id} ref={tip} hidden={!open}><span>{is}</span></span>
    </span>
  )
}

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
