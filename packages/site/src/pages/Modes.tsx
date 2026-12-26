import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { HarnessPath } from '@gaia-skill-heaven/status'
import runs from '../data/runs.json'
import { EntropyLine } from '../front/EntropyLine'
import { BAND_OPENS, RUNG_BAND, RUNGS, type RungId, type SurfaceId } from '../product'
import type { Way } from '../site/arrival'
import { spell, spellRung, useHarness } from '../site/harness'
import { PAGES, place } from '../site/nav'
import { Cmd, Exact, More, Raw } from '../site/parts'
import { Shell } from '../site/Shell'
import { Spelled } from '../site/HarnessPick'
import { ultraNote } from '../site/ultra'
import { HER } from './her'
import { HEAVEN, HELL, LOOKED, OPENED, SENTENCE, SESSIONS, transcript } from './live'
import { MODES, ORDER, QUESTION } from './modes'
import { Plan } from './Plan'
import './sword.css'
import './modes.css'

const { hand, plan } = runs
const isRung = (v: string | null): v is RungId => RUNGS.some((r) => r.id === v)
const isMode = (v: string | null): v is SurfaceId => ORDER.includes(v as SurfaceId)

/** What each mode does with a problem, in the visitor's terms. The limit stands beside the promise it limits. */
const ABOUT: Record<SurfaceId, { says: string; reach: string; limit: ReactNode; see: string }> = {
  zero: {
    says: 'Nothing comes in on its own. Ask for a skill, by name or by need, and that one comes.',
    reach: 'you know what you want, or you want a quiet session.',
    limit: <>Skills your session already has stay loaded. To go without them, <Link className="sx-link" to={place('start', 'clean')}>start clean</Link>.</>,
    see: 'See one summon',
  },
  heaven: {
    says: 'Bring the problem, even a vague one. It asks, a few questions at a time, until you both know what needs solving. Then it closes in on that.',
    reach: 'you’re brainstorming, stress-testing an idea, or want to stay in the loop.',
    limit: 'The decisions stay yours. It may point to a skill that would help, such as one that interviews you, but it’s told to bring nothing in by itself.',
    see: 'See it narrow down',
  },
  hell: {
    says: 'It goes looking. The agent searches around the problem, and brings in skills you didn’t know to ask for.',
    reach: 'you’re exploring options, or don’t know yet what would help.',
    limit: 'It runs until you stop it or the conversation ends. Your permissions still apply, and everything it brings in stays untrusted.',
    see: 'See it go wide',
  },
  ultra: {
    says: 'Hand over a whole goal. It writes one plan that narrows down where things are unclear and goes wide where they’re open. You approve it once.',
    reach: 'the job is long, and you’d rather approve one plan than every step.',
    limit: 'Work starts when you approve the plan, and the agent can’t do that for you. It needs a new approval only if something would go beyond the plan. Where the plan narrows down, it still asks you questions.',
    see: 'See a plan',
  },
}

/** The seven places on the line. A direction and a position, never a number. */
const RUNG_SAYS: Record<RungId, string> = {
  zero: 'No skill comes in by itself. Asking by hand works here, and at every other step.',
  low: 'Converges on the gap: the one thing that’s missing. A vague request gets questions first.',
  med: 'Still converging, with more room to move around the same gap.',
  high: 'Explores: searches around the problem, and uses what fits.',
  xhigh: 'A broader search, and a heavier session to carry it.',
  max: 'The widest reach. We expect extra skills to stop helping at some point. Nobody has found where.',
  ultra: 'For each part of the plan you approved, it narrows down with you or goes looking.',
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
  const notYet = mode === 'ultra' ? ultraNote(harness) : undefined

  return (
    <Shell page="modes" title="Four modes">
      <div className="sx-head modes__head">
        <h1>{QUESTION}</h1>
        <p className="sx-lede">
          A skill is a page of instructions for your coding agent. Every mode brings one in the same way. What changes is the
          direction: closing in on the problem with you, or searching all around it.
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
              <b>{MODES[id].way}</b>
              <span><em>Skill </em>{MODES[id].name.slice(6)}<i>{MODES[id].word}</i></span>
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
            {notYet ? <p>{notYet}</p> : (
              <>
                <Cmd run={command} arg={arg} label={`the ${MODES[mode].name} command`} />
                <p>{about.limit}</p>
              </>
            )}
            <p><b>Reach for it</b> when {about.reach} <Link className="sx-link" to={`/modes?m=${rung}&at=run`}>{about.see}</Link></p>
          </div>
          <div className="modes__line">
            <EntropyLine rung={rung} onPick={pick} compact label="Skill entropy, one line" />
            <div className="modes__read">
              <p aria-live="polite"><b>{rung}</b> {RUNG_SAYS[rung]}</p>
              <p>
                The line is skill entropy: how much skill comes in, and how varied it is.{' '}
                <Link className="sx-link" to={`/modes?m=${rung}&at=better`}>Provisional</Link>: nobody has measured yet what each step changes.
              </p>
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
          <More group="modes" ask="Can I change my mind halfway?" answer="Yes. Type another command. It changes what happens next.">
            <p>
              Go from Heaven to Hell when you’ve pinned the problem down and want more eyes on it, or back again. What’s already in the
              session stays: you can’t take a loaded skill out. A new session starts without it.
            </p>
            <Link className="sx-link" to={PAGES.commands.to}>What to type</Link>
          </More>
          <More group="modes" id="better" ask="Does a higher step give better results?" answer="Not known. No step has been shown to beat another.">
            <p>
              The commands are finished. Nobody has measured yet what each step changes in practice, and starting Heaven at low and
              Hell at high is a working choice. <b>Skill entropy</b> names what the line stands for. It isn’t a score, and
              no step has a number.
            </p>
            <Link className="sx-link" to={place('tested', 'unproven')}>What isn’t proven</Link>
          </More>
          <More group="modes" ask="How many skills does each step bring?" answer="There is no set number, and no limit on asking.">
            <p>A step sets a direction, and how far to look. How many skills a gap needs is the agent’s call, or yours.</p>
          </More>
          <More group="modes" ask="Why call it Hell?" answer="Matt Pocock, a developer and teacher, named Skill Hell: having far too many skills.">
            <p>
              We kept his name for the side that goes wide on purpose. Heaven is the other direction of the same summon: narrower, one
              problem at a time.
            </p>
          </More>
          <More group="modes" ask="And who is she?" answer="Lucy, the face of Skill Heaven. She has a state for each mode.">
            <p>There are stories to come, and a page about her.</p>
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

/** What really comes back. Every id, sentence and file count below is read from a recording: of the engine, or of a live session. */
function Comes({ mode, harness }: { mode: SurfaceId; harness: HarnessPath | null }) {
  const summon = spell('/summon', harness)
  const when = <>Recorded from the <Exact is={`Skill Heaven ${runs.plugin}`}>real engine</Exact>.</>
  const live = (which: keyof typeof SESSIONS) => (
    <>
      A real session in <Exact is={`${SESSIONS[which].harness} ${SESSIONS[which].version}`}>{SESSIONS[which].harness}</Exact>, shortened. We typed the
      person’s side. The rest is the agent’s.
    </>
  )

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
      <Exchange
        title="It asks until the goal is clear"
        note={<>{live('heaven')} The percentages are its own guesses: the skill tells it to say them.</>}
        more={<Link className="sx-link" to="/modes?m=hell&at=run">The same sentence in Skill Hell</Link>}
        after={<Raw ask="Read all of it" label="The session from the first request, word for word">{transcript('heaven')}</Raw>}
      >
        <Turn who="You">{SENTENCE}</Turn>
        <Turn who="It asks"><Quotes of={HEAVEN[0]!.quotes} /></Turn>
        <Turn who="You bring in"><code>{summon} addy-osmani/interview-me</code><p>It had pointed to that one: a skill that asks one question at a time.</p></Turn>
        {HEAVEN.slice(1).map((b) => (
          <Turn key={b.turn} who={<>It’s <b>{b.sure}</b> sure</>}>
            <Quotes of={b.quotes} />
            {b.answer && <p className="modes__you"><span>You</span> {b.answer}</p>}
          </Turn>
        ))}
      </Exchange>
    )
  }
  if (mode === 'hell') {
    return (
      <Exchange
        title="It goes looking, and comes back with more"
        note={live('hell')}
        more={<Link className="sx-link" to="/modes?m=heaven&at=run">The same sentence in Skill Heaven</Link>}
        after={<Raw ask="Read all of it" label="The session from the request on, word for word">{transcript('hell')}</Raw>}
      >
        <Turn who="You">{SENTENCE}</Turn>
        <Turn who="It looks for"><Quotes of={[LOOKED.query.replaceAll('\'', '’')]} /></Turn>
        <Turn who="It brings in">
          <Ids of={LOOKED.broughtIn} />
          <p>You hadn’t asked for any of them. It opened {OPENED.length === 1 ? 'the first' : OPENED.length}, and worked from that.</p>
        </Turn>
        <Turn who="It comes back with">
          <ul className="modes__ideas">{HELL.map((idea) => <li key={idea.name}><b>“{idea.name}</b> {idea.is}”</li>)}</ul>
        </Turn>
        <Turn who="To stop it"><code>{spell('/skill-zero', harness)}</code></Turn>
      </Exchange>
    )
  }
  return (
    <Exchange
      title="One plan, before any work"
      note={<>{when} We wrote the goal and the phases. The engine found the skills and wrote the plan.</>}
      wide
    >
      <Plan text={plan.text} goal={plan.goal} />
    </Exchange>
  )
}

const Ids = ({ of }: { of: readonly string[] }) => <span className="modes__ids">{of.map((id) => <span key={id}>{id}</span>)}</span>

function Exchange({ title, note, more, after, wide, children }: { title: string; note: ReactNode; more?: ReactNode; after?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <>
      <div className="modes__note">
        <h2 id="run-h">{title}</h2>
        <p className="sx-small">{note}</p>
        <Spelled />
        {more}
      </div>
      {wide ? children : <div><dl className="modes__turns">{children}</dl>{after}</div>}
    </>
  )
}

const Quotes = ({ of }: { of: readonly string[] }) => <>{of.map((q) => <p key={q}>“{q}”</p>)}</>

const Turn = ({ who, children }: { who: ReactNode; children: ReactNode }) => (
  <div>
    <dt>{who}</dt>
    <dd>{children}</dd>
  </div>
)
