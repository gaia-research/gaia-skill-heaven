import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { DIRECTION_WORD, RUNGS, RUNG_BAND, surfaceById, type RungId } from '../product'
import { DrawnSword } from './DrawnSword'

/**
 * The one line, drawn as her katana. Sheathed at zero; every rung draws it a
 * little further; at the crown it is free. Seven buttons, seven readings, no
 * in-between: a rung is a place on the line, never a quantity.
 *
 * The painted sword comes with her pictures (pack.ts) and lies here once per
 * world, one picture on top of the other; the cut decides which of them is
 * seen. Nothing is measured: blade and sheath follow the width of the line in
 * per cent, and the sheath covers whatever has not been drawn yet. Without
 * those pictures the sword is drawn in code (DrawnSword).
 */

const ART = import.meta.glob<string>('./pack-v6/line/*.webp', { eager: true, query: '?no-inline', import: 'default' })
const PAINTED = Object.keys(ART).length > 0

const MID = 30

/** Height of the blade's back at `u` (0 at the guard, 1 at the tip): a shallow, even curve. */
const bow = (u: number) => MID - 9 + 7 * (1 - Math.pow(2 * u - 0.9, 2)) * 0.9

/** The blade's outline, per cent along and px down: the glint stays inside it. */
const OUTLINE = (() => {
  const u = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]
  const back = u.map((at) => `${at * 100}% ${bow(at).toFixed(1)}px`)
  const edge = u.map((at) => `${at * 100}% ${(bow(at) + 19 - 5 * at).toFixed(1)}px`).reverse()
  return `polygon(${[...back, `100% ${(bow(1) - 1.5).toFixed(1)}px`, 'max(95%, 100% - 26px) 33px', ...edge].join(', ')})`
})()

/** One piece of the sword in every tone it has, each with the worlds that show it. */
function Piece({ name, tones }: { name: string; tones: Record<string, string> }) {
  return Object.entries(tones).map(([tone, worlds]) => (
    <picture key={tone}>
      <source media="(max-width: 640px)" srcSet={ART[`./pack-v6/line/${name}-${tone}-s.webp`]} />
      <img className={`line__${name}`} data-in={worlds} src={ART[`./pack-v6/line/${name}-${tone}.webp`]} alt="" decoding="sync" draggable={false} />
    </picture>
  ))
}

const BLADE = { zero: 'zero', heaven: 'heaven', hell: 'hell', ultra: 'ultra' }
const HILT = { steel: 'zero heaven', hell: 'hell', ultra: 'ultra' }
const LACQUER = { dark: 'zero heaven ultra', light: 'hell' }

export interface EntropyLineProps {
  rung: RungId
  onPick(rung: RungId): void
  /** the short form that rides along the bottom while she falls */
  compact?: boolean
  label?: string
}

export function EntropyLine({ rung, onPick, compact = false, label = 'Skill entropy, one line' }: EntropyLineProps) {
  const box = useRef<HTMLDivElement>(null)
  const at = RUNGS.findIndex((r) => r.id === rung)
  const active = RUNGS[at]!
  const band = RUNG_BAND[rung]

  // the mouth of the sheath stands at the rung: shut at zero, gone at the crown
  const drawn = at === 0 ? 0 : at === RUNGS.length - 1 ? 1.12 : (at + 0.5) / RUNGS.length

  // one glint runs down the steel whenever the reading changes
  const [glint, setGlint] = useState(0)
  useEffect(() => setGlint((n) => n + 1), [rung])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>('.line__rung') ?? [])]
    // from the rung in hand: further down, the page is still on its way to the last one that was asked for
    const here = all.indexOf(e.target as HTMLButtonElement)
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? RUNGS.length - 1 : step ? (here < 0 ? at : here) + step : -1
    if (to < 0 || to >= RUNGS.length) return
    e.preventDefault()
    onPick(RUNGS[to]!.id)
    all[to]?.focus({ preventScroll: true })
  }

  return (
    <div className={`line${compact ? ' line--compact' : ''}`} data-band={band}>
      <div className="line__box" ref={box}>
        {PAINTED ? (
          <div className="line__sword" aria-hidden="true" style={{ '--drawn': drawn } as CSSProperties}>
            <Piece name="blade" tones={BLADE} />
            <div className="line__steel" style={{ clipPath: OUTLINE }}>
              <i key={glint} className="line__glint" />
            </div>
            <Piece name="hilt" tones={HILT} />
            <div className="line__sheath">
              <Piece name="lacquer" tones={LACQUER} />
              <Piece name="mouth" tones={LACQUER} />
            </div>
          </div>
        ) : <DrawnSword at={at} />}
        <div className="line__rungs" role="radiogroup" aria-label={label} onKeyDown={onKey}>
          {RUNGS.map((r, i) => {
            const on = i === at
            return (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${r.id}: ${surfaceById(RUNG_BAND[r.id]).name}, ${r.position}`}
                tabIndex={on ? 0 : -1}
                className={`line__rung line__rung--${RUNG_BAND[r.id]}${on ? ' is-on' : ''}`}
                onClick={() => onPick(r.id)}
              >
                <span className="line__name">{r.id}</span>
              </button>
            )
          })}
        </div>
      </div>
      <p className="line__note" aria-live="polite">
        <b>{surfaceById(band).command}</b> <em>{DIRECTION_WORD[active.direction]}</em> {active.note}
      </p>
    </div>
  )
}
