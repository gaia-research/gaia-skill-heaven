import type { SurfaceId } from '../product'

/**
 * A session is a beam of light, and a skill is a crystal in it. What a mode does to the light is the whole
 * difference between the modes: Zero leaves it alone, Heaven brings the rays together, Hell sends one ray wide,
 * Ultra does both.
 */
const HUES = [1, 2, 3, 4, 5, 6].map((n) => `var(--p${n})`)
/** where six rays stand when they are apart, across a height of 24 */
const APART = [1.5, 5.7, 9.9, 14.1, 18.3, 22.5]

const Rays = ({ d }: { d: (y: number) => string }) => <>{APART.map((y, i) => <path key={y} d={d(y)} style={{ stroke: HUES[i] }} />)}</>

export function Light({ of, className = '' }: { of: SurfaceId | 'summon'; className?: string }) {
  return (
    <svg className={`light ${className}`} data-of={of} viewBox="0 0 72 24" width={72} height={24} fill="none" aria-hidden="true" focusable={false}>
      {of === 'zero' && <path className="light__one" d="M0 12h72" />}
      {of === 'summon' && (
        <>
          <path className="light__one" d="M0 12h26M46 12h26" />
          <path style={{ fill: HUES[0] }} d="M36 1 28 12h8z" /><path style={{ fill: HUES[2] }} d="M36 1l8 11h-8z" /><path style={{ fill: HUES[1] }} d="M28 12h8v11z" /><path style={{ fill: HUES[4] }} d="M44 12h-8v11z" />
        </>
      )}
      {of === 'heaven' && <><Rays d={(y) => `M0 ${y} 50 12`} /><path className="light__one" d="M50 12h22" /></>}
      {of === 'hell' && <><path className="light__one" d="M0 12h22" /><Rays d={(y) => `M22 12 72 ${y}`} /></>}
      {of === 'ultra' && <><path className="light__one" d="M0 12h8M64 12h8" /><Rays d={(y) => `M8 12 36 ${y} 64 12`} /></>}
    </svg>
  )
}

/**
 * The same light, running down beside a conversation. In Heaven the rays close in while it does, and don't quite
 * meet: neither does the talk. In Hell one ray goes in and all of them come out.
 */
export function Beam({ of }: { of: SurfaceId }) {
  const wide = [4, 22, 40, 60, 78, 96]
  return (
    <svg className="beam" data-of={of} viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true" focusable={false}>
      {of === 'zero' && <path className="light__one" d="M50 0V100" />}
      {of === 'heaven' && wide.map((x, i) => <path key={x} d={`M${x} 0C${x} 46 ${50 + (x - 50) * 0.2} 40 ${50 + (x - 50) * 0.14} 100`} style={{ stroke: HUES[i] }} />)}
      {of === 'hell' && <><path className="light__one" d="M50 0V22" />{wide.map((x, i) => <path key={x} d={`M50 22C50 48 ${x} 44 ${x} 100`} style={{ stroke: HUES[i] }} />)}</>}
    </svg>
  )
}

/** The same light, going through one part of a plan from left to right. Set side by side, the parts are one beam. */
export function Through({ of }: { of: SurfaceId }) {
  const out = of === 'hell'
  return (
    <svg className="through" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true" focusable={false}>
      {[2, 21, 40, 60, 79, 98].map((y, i) => <path key={y} d={out ? `M0 50C34 50 40 ${y} 100 ${y}` : `M0 ${y}C60 ${y} 66 50 100 50`} style={{ stroke: HUES[i] }} />)}
    </svg>
  )
}

/**
 * The session is the light, and the skill is a crystal it passes through. White, until a skill stands in it;
 * all its colours while the skill is there; white again afterwards. Each step of a list draws its own part.
 */
const RAYS = [7, 16, 25, 34, 43, 52]
export function Ray({ part }: { part: 'one' | 'split' | 'all' | 'join' }) {
  return (
    <span className="ray" data-part={part} aria-hidden="true">
      {part === 'split' && (
        <svg viewBox="0 0 60 150" width={60} height={150} fill="none" focusable={false}>
          <path className="light__one" d="M29.5 0V24" />
          {RAYS.map((x, i) => <path key={x} style={{ stroke: HUES[i] }} d={`M29.5 98 ${x} 150`} />)}
          <path className="ray__cut" style={{ fill: HUES[1] }} d="M29.5 16 14 50l15.5 8z" />
          <path className="ray__cut" style={{ fill: HUES[4] }} d="M29.5 16 45 50l-15.5 8z" />
          <path className="ray__cut" style={{ fill: HUES[2] }} d="M14 50l15.5 8v48z" />
          <path className="ray__cut" style={{ fill: HUES[0] }} d="M45 50l-15.5 8v48z" />
        </svg>
      )}
      {part === 'join' && (
        <svg viewBox="0 0 60 84" width={60} height={84} fill="none" focusable={false}>
          {RAYS.map((x, i) => <path key={x} style={{ stroke: HUES[i] }} d={`M${x} 0 29.5 84`} />)}
        </svg>
      )}
    </span>
  )
}
