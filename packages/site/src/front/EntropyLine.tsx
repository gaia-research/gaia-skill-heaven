import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DIRECTION_WORD, RUNGS, RUNG_BAND, surfaceById, type RungId } from '../product'

/**
 * The one line, drawn as her katana. Sheathed at zero; every rung draws it a
 * little further; at the crown it is free. Seven buttons, seven readings, no
 * in-between: a rung is a place on the line, never a quantity.
 */

const H = 64
const MID = 30

/** Height of the blade's back at `u` (0 at the guard, 1 at the tip): a shallow, even curve. */
const bow = (u: number) => MID - 9 + 7 * (1 - Math.pow(2 * u - 0.9, 2)) * 0.9

interface Art {
  blade: string
  edge: string
  ridge: string
  temper: string
  sheath: string
  sheathLight: string
}

/** Every curve of the sword for a line `w` pixels long. */
export function swordArt(w: number): Art {
  const n = 28
  const tip = 1 - Math.min(0.07, 46 / w)
  const back: string[] = []
  const edge: string[] = []
  const ridge: string[] = []
  const temper: string[] = []
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * tip
    const x = u * w
    const y = bow(u)
    const d = 19 - 5 * u
    back.push(`${x.toFixed(1)} ${y.toFixed(2)}`)
    edge.unshift(`${x.toFixed(1)} ${(y + d).toFixed(2)}`)
    ridge.push(`${x.toFixed(1)} ${(y + d * 0.34).toFixed(2)}`)
    const wave = Math.sin(i * 2.4) * 0.09 + Math.sin(i * 5.1 + 1) * 0.05
    temper.push(`${x.toFixed(1)} ${(y + d * (0.66 + wave)).toFixed(2)}`)
  }
  const yt = bow(tip)
  const point = `${w.toFixed(1)} ${(bow(1) - 1.5).toFixed(2)}`
  const cap = 6
  const s: string[] = []
  const under: string[] = []
  const light: string[] = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const x = u * (w + 34)
    const y = bow(Math.min(1.02, x / w))
    s.push(`${x.toFixed(1)} ${(y - 3).toFixed(2)}`)
    under.unshift(`${x.toFixed(1)} ${(y + 22 - 2 * u).toFixed(2)}`)
    light.push(`${x.toFixed(1)} ${(y + 2.2).toFixed(2)}`)
  }
  return {
    blade: `M${back.join('L')}L${point}Q${(w * tip + (w - w * tip) * 0.55).toFixed(1)} ${(yt + 11).toFixed(2)} ${edge.join('L')}Z`,
    edge: `M${point}Q${(w * tip + (w - w * tip) * 0.55).toFixed(1)} ${(yt + 11).toFixed(2)} ${edge.join('L')}`,
    ridge: `M${ridge.join('L')}L${point}`,
    temper: `M${temper.join('L')}L${edge.join('L')}Z`,
    sheath: `M${s.join('L')}q${cap} 11 0 22L${under.join('L')}Z`,
    sheathLight: `M${light.join('L')}`,
  }
}

export interface EntropyLineProps {
  rung: RungId
  onPick(rung: RungId): void
  /** the short form that rides along the bottom while she falls */
  compact?: boolean
  label?: string
}

export function EntropyLine({ rung, onPick, compact = false, label = 'Skill entropy, one line' }: EntropyLineProps) {
  const id = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const at = RUNGS.findIndex((r) => r.id === rung)
  const active = RUNGS[at]!
  const band = RUNG_BAND[rung]

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const read = () => setW(Math.round(el.clientWidth))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const art = useMemo(() => (w > 0 ? swordArt(w) : null), [w])
  // the mouth of the sheath stands at the rung: shut at zero, gone at the crown
  const drawn = at === 0 ? 0 : at === RUNGS.length - 1 ? w * 1.12 : (w * (at + 0.5)) / RUNGS.length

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
        {art && (
          <svg className="line__sword" width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#1b2446" />
                <stop offset=".3" stopColor="#4a5f9c" />
                <stop offset=".36" stopColor="#dfe8ff" />
                <stop offset=".42" stopColor="#7f95c9" />
                <stop offset="1" stopColor="#b7c6ea" />
              </linearGradient>
              <linearGradient id={`${id}t`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#eef4ff" stopOpacity=".2" />
                <stop offset="1" stopColor="#ffffff" stopOpacity=".95" />
              </linearGradient>
              <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#2b3154" />
                <stop offset=".22" stopColor="#0c0e1d" />
                <stop offset=".8" stopColor="#05060d" />
                <stop offset="1" stopColor="#1d2242" />
              </linearGradient>
              <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#f3d9a8" />
                <stop offset=".35" stopColor="#a87b3e" />
                <stop offset=".75" stopColor="#5d3f1f" />
                <stop offset="1" stopColor="#c49a5c" />
              </linearGradient>
              <clipPath id={`${id}d`}>
                <rect x={0} y={-10} width={w * 1.2} height={H + 20} className="line__drawn" style={{ transform: `scaleX(${Math.max(0, drawn + 4) / (w * 1.2)})` }} />
              </clipPath>
              <clipPath id={`${id}c`}>
                <path d={art.blade} />
              </clipPath>
            </defs>

            <g className="line__blade" clipPath={`url(#${id}d)`}>
              <path d={art.blade} fill={`url(#${id}s)`} />
              <g clipPath={`url(#${id}c)`}>
                <g className="line__prism">
                  {[0.06, 0.17, 0.31, 0.44, 0.58, 0.71, 0.86].map((u, i) => (
                    <polygon
                      key={u}
                      points={`${u * w},0 ${u * w + 26 + i * 5},0 ${u * w - 14 + i * 5},${H} ${u * w - 40},${H}`}
                      fill={['#1ecff9', '#8f7bff', '#ffffff', '#ff8fd8', '#1ecff9', '#ffffff', '#8f7bff'][i]}
                      opacity={0.42}
                    />
                  ))}
                </g>
                <path d={art.temper} fill={`url(#${id}t)`} />
                <rect key={glint} className="line__glint" x={-90} y={0} width={70} height={H} fill="#fff" transform="skewX(-32)" />
              </g>
              <path d={art.ridge} fill="none" stroke="#f4f8ff" strokeOpacity=".75" strokeWidth="1" />
              <path d={art.edge} fill="none" stroke="#fff" strokeWidth="1.2" />
              {RUNGS.map((r, i) =>
                i === 0 || i === RUNGS.length - 1 ? null : (
                  <path
                    key={r.id}
                    d={`M${((i + 0.5) / RUNGS.length) * w} ${bow((i + 0.5) / RUNGS.length) + 2}v6`}
                    stroke="#0b1026"
                    strokeOpacity=".7"
                    strokeWidth="1.5"
                  />
                ),
              )}
            </g>

            <g className="line__sheath" style={{ transform: `translateX(${drawn}px)`, opacity: at === RUNGS.length - 1 ? 0 : 1 }}>
              <path d={art.sheath} fill={`url(#${id}l)`} stroke="#39406b" strokeWidth=".75" />
              <path d={art.sheathLight} fill="none" stroke="#a9b8ff" strokeOpacity=".55" strokeWidth="1.4" />
              <rect x={-3} y={bow(0) - 5} width={12} height={26} rx={2} fill={`url(#${id}b)`} />
              <path d={`M-3 ${bow(0) - 5}v26`} stroke="#fff" strokeOpacity=".8" strokeWidth="1" className="line__mouth" />
            </g>

            <g className="line__hilt">
              <rect x={-420} y={bow(0) - 4} width={408} height={25} fill="#12172f" />
              {Array.from({ length: 24 }, (_, i) => (
                <path key={i} d={`M${-28 - i * 17} ${bow(0) + 8.5}l6.5 -7.5l6.5 7.5l-6.5 7.5z`} fill="#c9c3dc" opacity={0.9} />
              ))}
              <path d={`M-420 ${bow(0) - 4}h408M-420 ${bow(0) + 21}h408`} stroke="#3b4a92" strokeWidth="1.5" />
              <rect x={0} y={bow(0) - 1} width={15} height={21} rx={1.5} fill={`url(#${id}b)`} />
              <rect x={-13} y={bow(0) - 15} width={9} height={48} rx={4.5} fill={`url(#${id}b)`} />
              <path d={`M-8.5 ${bow(0) - 9}v36`} stroke="#fff" strokeOpacity=".45" strokeWidth="1" />
            </g>
          </svg>
        )}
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
