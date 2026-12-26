import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { HarnessPath } from '@gaia-skill-heaven/status'
import runs from '../data/runs.json'
import { EntropyLine } from '../front/EntropyLine'
import { BAND_OPENS, RUNG_BAND, RUNGS, type RungId, type SurfaceId } from '../product'
import type { Way } from '../site/arrival'
import { spell, spellRung, useHarness } from '../site/harness'
import { PAGES, place } from '../site/nav'
import { Cmd, More } from '../site/parts'
import { Shell } from '../site/Shell'
import { Spelled } from '../site/HarnessPick'
import { TRIED, ultraOn } from '../site/ultra'
import { HER } from './her'
import { MODES, ORDER } from './modes'
import { Plan } from './Plan'
import './sword.css'
import './modes.css'

const { hand, suggest, explore, plan } = runs
const isRung = (v: string | null): v is RungId => RUNGS.some((r) => r.id === v)
const isMode = (v: string | null): v is SurfaceId => ORDER.includes(v as SurfaceId)

/** What each mode is for, in the visitor's terms. The limit stands beside the promise it limits. */
const ABOUT: Record<SurfaceId, { says: string; reach: string; limit: ReactNode; see: string }> = {
  zero: {
    says: 'This is where you start. Nothing is chosen for you: ask for a skill, by name or by need, and that one comes.',
    reach: 'you want a quiet session, or a fair comparison.',
    limit: <>Skills your session already has stay loaded. To go without them, <Link className="sx-link" to={place('start', 'clean')}>start clean</Link>.</>,
    see: 'See one summon',
  },
  heaven: {
    says: 'The agent sees a gap, finds a skill that would fit, and tells you why. You decide whether it comes in.',
    reach: 'you’re still thinking, and want to stay in the loop.',
    limit: 'It’s told to suggest and stop there. That’s an instruction to the agent, not a lock.',
    see: 'See it suggest',
  },
  hell: {
    says: 'A wider search. Type the command and the agent finds, checks and uses skills itself, until you stop it or the conversation ends.',
    reach: 'the problem is wide and you don’t know which expert you need.',
    limit: 'Your permissions still apply. Everything it brings in stays untrusted.',
    see: 'See it search',
  },
  ultra: {
    says: 'Hand over a whole goal. It asks what it has to, finds skills for each part, and writes one plan. You approve it once.',
    reach: 'the job is long, and you’d rather approve one plan than every step.',
    limit: TRIED,
    see: 'See a plan',
  },
}

/** The seven places on the line. A direction and a position, never a number. */
const RUNG_SAYS: Record<RungId, string> = {
  zero: 'Nothing automatic. Asking by hand works here, and at every other step.',
  low: 'Suggests for the gap in front of you. A vague request gets questions first.',
  med: 'Still only suggests, but looks a little wider.',
  high: 'Searches around the gap and uses what fits.',
  xhigh: 'A broader search, and a heavier session to carry it.',
  max: 'The widest reach. We expect extra skills to stop helping about here. Nobody has measured where.',
  ultra: 'Picks direction and reach for each part of the plan you approved.',
}

function useRung(): [RungId, (rung: RungId) => void] {
  const [params, setParams] = useSearchParams()
  const asked = params.get('m')
  const rung = isRung(asked) ? asked : isMode(asked) ? BAND_OPENS[asked] : BAND_OPENS.heaven
  const pick = (next: RungId) =>
    setParams((now) => {
      const q = new URLSearchParams(now)
      q.set('m', next === BAND_OPENS[RUNG_BAND[next]] ? RUNG_BAND[next] : next)
      q.delete('at')
      return q
    }, { replace: true, state: { keep: true } satisfies Way })
  return [rung, pick]
}

export default function Modes() {
  const { harness } = useHarness()
  const [rung, pick] = useRung()
  const mode = RUNG_BAND[rung]
  const tabs = useRef<HTMLDivElement>(null)

  // the world she leaves stays underneath until the cut has passed over it
  const [under, setUnder] = useState<SurfaceId | null>(null)
  const last = useRef(mode)
  useEffect(() => {
    if (last.current === mode) return
    setUnder(last.current)
    last.current = mode
    const t = window.setTimeout(() => setUnder(null), 420)
    return () => window.clearTimeout(t)
  }, [mode])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    const at = ORDER.indexOf(mode)
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? ORDER.length - 1 : step ? (at + step + ORDER.length) % ORDER.length : -1
    if (to < 0) return
    e.preventDefault()
    pick(BAND_OPENS[ORDER[to]!])
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[to]?.focus()
  }

  const command = mode === 'ultra' ? spell('/skill-ultra', harness) : mode === 'zero' ? spell('/summon', harness) : spellRung(rung, harness)
  const arg = mode === 'ultra' ? 'your goal' : mode === 'zero' ? 'what you need' : undefined
  const about = ABOUT[mode]

  return (
    <Shell page="modes" title="Four modes">
      <div className="sx-head modes__head">
        <h1>Who picks the skill?</h1>
        <p className="sx-lede">
          A skill is a page of instructions for your coding agent. Skill Heaven brings one in when it’s needed, and there are four
          ways to decide which.
        </p>
      </div>

      <div className="modes">
        <div className="modes__tabs" role="tablist" aria-label="Four modes" ref={tabs} onKeyDown={onKey}>
          {ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={mode === id}
              aria-controls="mode"
              tabIndex={mode === id ? 0 : -1}
              data-world={id}
              onClick={() => pick(BAND_OPENS[id])}
              onPointerEnter={() => void (new Image().src = window.innerWidth > 900 ? HER[id].src : HER[id].small)}
            >
              <b>{MODES[id].who.map((w) => <span key={w}>{w} </span>)}</b>
              <span>{MODES[id].name}</span>
            </button>
          ))}
        </div>

        <div className="modes__win" id="mode" role="tabpanel" aria-labelledby={`tab-${mode}`} data-world={mode}>
          {under && <Sky key={`under-${under}`} mode={under} />}
          <Sky key={mode} mode={mode} cut={under !== null} />
          <div className="modes__say">
            {/* the word behind her is the name; this one is for whoever can't see it */}
            <h2 className="sr-only">{MODES[mode].name}</h2>
            <p className="modes__lead">{about.says}</p>
            <Cmd run={command} arg={arg} label={`the ${MODES[mode].name} command`} />
            <p>{mode === 'ultra' ? ultraOn(harness) : about.limit}</p>
            <p><b>Reach for it</b> when {about.reach} <Link className="sx-link" to={`/modes?m=${rung}&at=run`}>{about.see}</Link></p>
          </div>
          <div className="modes__line">
            <EntropyLine rung={rung} onPick={pick} compact label="The line, from nothing automatic to a whole plan" />
            <div className="modes__read">
              <p aria-live="polite"><b>{rung}</b> {RUNG_SAYS[rung]}</p>
              <p><Link className="sx-link" to={`/modes?m=${rung}&at=better`}>Provisional</Link>: what each step changes is still being measured.</p>
            </div>
          </div>
        </div>
      </div>

      <section id="run" className="modes__run" aria-labelledby="run-h">
        <Comes mode={mode} harness={harness} />
      </section>

      <section id="open" aria-labelledby="open-h">
        <h2 id="open-h">What’s settled, and what isn’t</h2>
        <div className="sx-rows">
          <More group="modes" ask="Do all four work today?" answer="Zero, Heaven and Hell do in Claude Code. Ultra has only run there in part.">
            <p>
              In live sessions there, Heaven searched and never brought a skill in. Hell looked by itself before every larger
              task and left the small ones alone. The other agents had shorter checks, with earlier versions.
            </p>
            <p>
              The founder’s supervised run of Ultra passed. It was a partial one: a vague goal, and the questions that came
              after. There is no record of a finished plan. Ultra also needs a form that only you can answer: Pi can’t show
              one, in Antigravity it never appeared, and in Codex, Grok and Hermes nobody has run a plan.
            </p>
            <Link className="sx-link" to={PAGES.tested.to}>What’s tested</Link>
          </More>
          <More group="modes" id="better" ask="Does a higher step give better results?" answer="Not known. No step has been shown to beat another.">
            <p>
              The commands are finished. What each step changes in practice is still being measured, and where Heaven and
              Hell begin on the line is a working choice. The line stands for <b>skill entropy</b>: how much variety and volume of
              skill enters a session. It’s a name for a direction. It has no number yet.
            </p>
          </More>
          <More group="modes" ask="How many skills does each step bring?" answer="There is no set number, and no limit on asking.">
            <p>A step sets a direction, and how far to look. How many skills a gap needs is the agent’s call, or yours.</p>
          </More>
          <More group="modes" ask="Why call it Hell?" answer="Matt Pocock’s name for too many skills. Here it’s a direction, not a dare.">
            <p>
              We kept the name for the side of the line that reaches widest. Heaven is the other direction of the same summon:
              narrower, one gap at a time.
            </p>
          </More>
          <More group="modes" ask="And who is she?" answer="Lucy. Four states, one for each mode.">
            <p>She’s the face of Skill Heaven. There are stories to come, and a page about her.</p>
            <Link className="sx-link" to={PAGES.gaia.to}>Meet Lucy</Link>
          </More>
        </div>
      </section>

    </Shell>
  )
}

/** One world: its light, its word, and her in it. */
function Sky({ mode, cut }: { mode: SurfaceId; cut?: boolean }) {
  const her = HER[mode]
  return (
    <div className={`modes__sky${cut ? ' is-cut' : ''}`} data-world={mode}>
      <span className="modes__word" aria-hidden="true">{mode}</span>
      <picture>
        <source media="(max-width: 900px)" srcSet={her.small} />
        <img className={`her her--${mode}`} src={her.src} alt={her.alt} width={her.w} height={her.h} />
      </picture>
    </div>
  )
}

/** What really comes back. Every id, sentence and file count below is read from the recorded run. */
function Comes({ mode, harness }: { mode: SurfaceId; harness: HarnessPath | null }) {
  const summon = spell('/summon', harness)
  const when = `Recorded from the engine that ships in ${runs.plugin}.`

  if (mode === 'zero') {
    return (
      <Exchange title="You ask, one comes" note={when} more={<Link className="sx-link" to={place('how', 'run')}>This one in full</Link>}>
        <Turn who="You type"><code>{summon} {hand.query}</code></Turn>
        <Turn who="It brings"><b>{hand.card.id}</b>{hand.card.description}</Turn>
        <Turn who="It leaves alone">Your repository, and the skills you already have.</Turn>
        <Turn who="To come back to Zero"><code>{spell('/skill-zero', harness)}</code></Turn>
      </Exchange>
    )
  }
  if (mode === 'heaven') {
    return (
      <Exchange title="It suggests, and stops there" note={<>{when} Normally your agent starts the search. Here, we did.</>}>
        <Turn who="The gap">{suggest.query}</Turn>
        <Turn who="It suggests"><b>{suggest.card.id}</b>{suggest.card.description}</Turn>
        <Turn who="Also close"><Ids of={suggest.alternatives.slice(1, 5)} /></Turn>
        <Turn who="Brought in">Nothing yet.</Turn>
        <Turn who="If you want it"><code>{summon} {suggest.card.id}</code></Turn>
      </Exchange>
    )
  }
  if (mode === 'hell') {
    const held = explore.alternatives.filter((a) => !a.admitted)
    return (
      <Exchange title="It looks, checks, and brings one in" note={<>{when} Normally your agent starts the search. Here, we did.</>}>
        <Turn who="The gap">{explore.query}</Turn>
        <Turn who="It brings"><b>{explore.card.id}</b>{explore.card.description}</Turn>
        <Turn who="Delivered">{explore.delivered.files.length} files, to a temporary folder. Nothing was run.</Turn>
        {held.length > 0 && <Turn who="Held back"><Ids of={held} /> It won’t come in unless it’s asked for by name.</Turn>}
        <Turn who="To stop it"><code>{spell('/skill-zero', harness)}</code></Turn>
      </Exchange>
    )
  }
  return (
    <Exchange
      title="One plan, before any work"
      note={<>{when} We wrote the goal and the phases. The engine found the skills and wrote the plan. Work starts when you approve it, in a form the agent can’t answer for you.</>}
      wide
    >
      <Plan text={plan.text} goal={plan.goal} />
    </Exchange>
  )
}

const Ids = ({ of }: { of: readonly { id: string }[] }) => <span className="modes__ids">{of.map((a) => a.id).join(', ')}.</span>

function Exchange({ title, note, more, wide, children }: { title: string; note: ReactNode; more?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <>
      <div className="modes__note">
        <h2 id="run-h">{title}</h2>
        <p className="sx-small">{note}</p>
        <Spelled />
        {more}
      </div>
      {wide ? children : <dl className="modes__turns">{children}</dl>}
    </>
  )
}

const Turn = ({ who, children }: { who: string; children: ReactNode }) => (
  <div>
    <dt>{who}</dt>
    <dd>{children}</dd>
  </div>
)
