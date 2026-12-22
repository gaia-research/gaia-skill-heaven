import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BAND_OPENS, DOORS, DOSES, HOUSES, LADDER_WIP, MECHANIC, PLATFORM_COMMANDS, RUNGS, SITE, surfaceById,
  type Platform, type RungId, type SurfaceId,
} from '../product'
import { RELEASE } from '../release'
import { HarnessMark } from '../harnessMarks'
import { PlatformToggle } from '../components/PlatformToggle'
import { STATE_ALT } from '../surfaces/refractions/lucyState'
import logo from '../assets/brand/skill-heaven-logo.png'
import { EntropyLine } from './EntropyLine'
import { Gateway } from './Gateway'
import { Arrow, Check, Close, Copy, Down, Picture, Replay } from './icons'
import { OPENING, PACK, loadOpening, loadRest, type Progress, type Receiver } from './pack'
import { SCENES, bandOf, depthOf, readingAt, viewFor, type SceneId } from './scenes'
import { Stage, paper } from './stage/stage'
import type { Tier, View } from './stage/types'
import { wordFaces } from './stage/word'
import { choseStills, useVisit } from './useVisit'
import './front.css'

// The direction this page is held to is written in index.html, where the built page keeps it.

export type FrontMode = 'live' | 'still'

function wantsStill(): boolean {
  if (typeof window === 'undefined') return true
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

const SKILL = 'obra/systematic-debugging'
const COMMAND = `/summon ${SKILL}`

/** What each state's door opens on. The deep links are the document's own. */
const DOOR: Record<SurfaceId, { label: string; anchor: string; tab?: string }> = {
  zero: { label: `Open the door · all ${DOORS.length} harnesses`, anchor: 'doors' },
  heaven: { label: 'Open the door · demo converge', anchor: 'run', tab: 'heaven' },
  hell: { label: 'Open the door · demo explore', anchor: 'run', tab: 'hell' },
  ultra: { label: 'Open the door · demo ultra', anchor: 'run', tab: 'ultra' },
}

/** `--sh-void`, the ground of the document: the picture parts onto it and closes over it. */
const DOCUMENT_GROUND = [27 / 255, 26 / 255, 28 / 255] as const

const fmt = (n: number) => n.toLocaleString('en-US')

export function Front() {
  const navigate = useNavigate()
  const root = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)

  const [mode, setMode] = useState<FrontMode>(() => (wantsStill() ? 'still' : 'live'))
  const [phase, setPhase] = useState<'gate' | 'opening' | 'open'>(mode === 'live' ? 'gate' : 'open')
  const [cover, setCover] = useState<RungId>('low')
  const [scene, setScene] = useState(0)
  const [reading, setReading] = useState<RungId>('low')
  const [world, setWorld] = useState<SurfaceId>(mode === 'live' ? 'zero' : 'heaven')
  const [command, setCommand] = useState<{ typed: number; cut: boolean; landed: boolean }>({ typed: 0, cut: false, landed: false })
  const [bare, setBare] = useState(false)
  const [platform, setPlatform] = useState<Platform>('posix')
  const [copied, copy] = useCopy()

  const small = useMemo(() => typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 700, [])
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const coverRef = useRef(cover)
  coverRef.current = cover

  const flipped = useRef(0)
  const settle = useRef<() => void>(() => undefined)

  const aspect = () => window.innerWidth / Math.max(1, window.innerHeight)

  /* ------------------------------------------------------------ the stage */

  const wear = useCallback((to: SurfaceId) => {
    const el = root.current
    // each block of type changes colour when the opening reaches it, not before
    if (el && stage.current) {
      const h = window.innerHeight
      const w = window.innerWidth
      el.querySelectorAll<HTMLElement>('[data-flip]').forEach((b) => {
        const r = b.getBoundingClientRect()
        const seen = r.bottom > 0 && r.top < h
        const at = seen ? stage.current!.crossing((r.left + r.width / 2) / w, (r.top + r.height / 2) / h) : 0
        b.style.setProperty('--flip', `${Math.round(at * 1000)}ms`)
      })
      window.clearTimeout(flipped.current)
      flipped.current = window.setTimeout(() => el.querySelectorAll<HTMLElement>('[data-flip]').forEach((b) => b.style.removeProperty('--flip')), 1100)
      el.dataset.world = to
    }
    setWorld(to)
  }, [])

  const got = useRef(new Set<string>())
  const receiver = useMemo<Receiver>(() => ({
    still: (surface, image) => {
      const s = stage.current
      s?.setStill(surface, PACK.stills[surface], image)
      // back from the document: the picture closes over its ground as soon as she can be shown
      if (s?.waiting && surface === s.surface) void s.door('enter')
    },
    relief: (surface, image) => stage.current?.setRelief(surface, image),
    move: (m, data) => {
      got.current.add(`${m.from}-${m.to}`)
      stage.current?.addMove(m, data)
    },
    loop: (surface, data) => stage.current?.addLoop(surface, data),
  }), [])

  const film = useRef(new AbortController())
  const load = useCallback(async (tell: (p: Progress) => void, signal: AbortSignal) => {
    got.current.clear()
    if (choseStills()) film.current.abort()
    await Promise.all([wordFaces(), loadOpening(PACK, small, film.current.signal, receiver, tell, signal)])
  }, [small, receiver])

  // the rest of the footage follows once the page is open, never before
  useEffect(() => {
    if (mode !== 'live' || phase !== 'open' || choseStills()) return undefined
    const stop = new AbortController()
    const t = window.setTimeout(() => void loadRest(PACK, small, receiver, got.current, stop.signal), 900)
    return () => {
      window.clearTimeout(t)
      stop.abort()
    }
  }, [mode, phase, small, receiver])

  /** Zero, the command, the cut, Hell outward, Ultra's arrest, Heaven closing on one skill. */
  const playOpening = useCallback(() => {
    const s = stage.current
    if (!s) return
    const A = aspect()
    const close = viewFor('cover', 'heaven', A)
    s.clearCues()
    setPhase('opening')
    setBare(false)
    setCover('low')
    setReading('zero')
    setCommand({ typed: 0, cut: false, landed: false })
    const alone = { ...viewFor('zero', 'zero', A), word: '', scrim: 0, scrimFade: 0, shade: 0 }
    // she sits low in the frame: the dark above her is where the command is typed
    s.frame({ ...alone, y: A > 1 ? 0.57 : 0.48, h: A > 1 ? 0.84 : 0.66 }, true)
    s.go('zero', 'zero', 'instant')
    s.cue(0.05, () => s.frame({ ...alone, y: A > 1 ? 0.57 : 0.48, h: A > 1 ? 0.94 : 0.73 }))
    for (let i = 1; i <= COMMAND.length; i++) s.cue(0.35 + i * 0.03, () => setCommand((c) => ({ ...c, typed: i })))
    // Filmed moves set the pace; without them the live cuts keep the same beats.
    const films = OPENING.map(([a, b]) => s.filmed(a, b))
    const long = films.every(Boolean) ? films.reduce((n, f) => n + f!.wind + f!.tail, 0) : 0
    const rate = long ? Math.max(1, long / 6.4) : 0
    const shots: { to: SurfaceId; rung: RungId; view: Partial<View>; for: number; blow: number }[] = [
      { to: 'hell', rung: 'max', view: { word: '', x: 0.5, y: A > 1 ? 0.72 : 0.5, h: A > 1 ? 1.9 : 1.12, scrim: 0, scrimFade: 0 }, for: 1.4, blow: 0.12 },
      { to: 'ultra', rung: 'ultra', view: { word: '', x: 0.5, y: A > 1 ? 0.62 : 0.42, h: A > 1 ? 1.45 : 0.86, scrim: 0, scrimFade: 0 }, for: 1.28, blow: 0.12 },
      { to: 'heaven', rung: 'low', view: {}, for: 0.85, blow: 0.12 },
    ]
    let at = 1.62
    shots.forEach((shot, i) => {
      const f = rate ? films[i]! : null
      const blow = f ? f.wind / rate : shot.blow
      s.cue(at, () => {
        // on film she keeps her own framing until the blow; the camera answers it
        if (!f) s.frame({ ...close, ...shot.view })
        s.go(shot.to, shot.rung, 'cut', rate)
      })
      s.cue(at + blow, () => {
        if (f) s.frame({ ...close, ...shot.view })
        setReading(shot.rung)
        if (i === 0) setCommand((c) => ({ ...c, cut: true }))
      })
      at += f ? (f.wind + f.tail) / rate + 0.05 : shot.for
    })
    s.cue(at - 0.12, () => setCommand((c) => ({ ...c, landed: true })))
    s.cue(at, () => setPhase('open'))
  }, [])

  const toCover = useCallback((rung: RungId = coverRef.current) => {
    const s = stage.current
    setPhase('open')
    setCommand({ typed: COMMAND.length, cut: true, landed: true })
    setReading(rung)
    if (!s) return
    s.clearCues()
    const surface = bandOf(rung)
    s.frame(viewFor('cover', surface, aspect()))
    s.go(surface, rung)
  }, [])

  const visit = useVisit(mode === 'live', load, (how) => {
    if (how === 'opening') playOpening()
    else {
      if (how === 'skip') film.current.abort()
      const s = stage.current
      s?.frame(viewFor('cover', 'heaven', aspect()), true)
      s?.go('heaven', 'low', 'instant')
      toCover('low')
    }
  })

  useEffect(() => {
    const host = pane.current
    if (mode !== 'live' || !host) return undefined
    // every stage gets a canvas of its own: a released graphics context stays with its element
    const canvas = document.createElement('canvas')
    host.append(canvas)
    let s: Stage
    try {
      s = new Stage(canvas, {
        onStrike: wear,
        onTier: (tier: Tier) => root.current?.setAttribute('data-tier', tier),
        onLost: () => setMode('still'),
      }, small ? 'mid' : 'high')
    } catch {
      canvas.remove()
      setMode('still')
      return undefined
    }
    stage.current = s
    const size = () => {
      s.resize(host.clientWidth, host.clientHeight)
      const id = SCENES[sceneRef.current]!.id
      if (phaseRef.current === 'open') s.frame(viewFor(id, s.surface, aspect()))
      settle.current()
    }
    size()
    if (visit.returning) {
      // back from another page: its ground is held until she can be shown, then the picture closes over it
      const surface = bandOf(coverRef.current)
      s.frame(viewFor('cover', surface, aspect()), true)
      s.go(surface, coverRef.current, 'instant')
      void s.door('wait', DOCUMENT_GROUND)
    } else s.frame({ ...viewFor('zero', 'zero', aspect()), word: '', scrim: 0 }, true)
    s.start()
    const ro = new ResizeObserver(size)
    ro.observe(host)
    const hidden = () => (document.hidden ? s.stop() : s.start())
    document.addEventListener('visibilitychange', hidden)
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      s.pointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', move, { passive: true })
    if (import.meta.env.DEV) (window as unknown as { stage?: Stage }).stage = s
    return () => {
      ro.disconnect()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pointermove', move)
      s.dispose()
      canvas.remove()
      stage.current = null
    }
  }, [mode, small, wear, visit.returning])

  // a phone's browser bars take the ground of the world behind them
  useEffect(() => {
    const own = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const meta = own ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }))
    const was = meta.content
    meta.content = `rgb(${paper(world).map((c) => Math.round(c * 255)).join(' ')})`
    return () => {
      if (own) meta.content = was
      else meta.remove()
    }
  }, [world])

  // a visitor who asks for less motion while the page is open gets the stills at once
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const sync = () => mq?.matches && setMode('still')
    mq?.addEventListener?.('change', sync)
    return () => mq?.removeEventListener?.('change', sync)
  }, [])

  useEffect(() => {
    if (mode === 'still') {
      setPhase('open')
      setCommand({ typed: COMMAND.length, cut: true, landed: true })
    }
  }, [mode])

  /* ------------------------------------------------------------- the fall */

  useEffect(() => {
    let last = window.scrollY
    let due = 0
    const read = () => {
      due = 0
      const h = window.innerHeight
      const y = window.scrollY
      stage.current?.scroll((y - last) / h)
      if (y !== last && phaseRef.current === 'opening') toCover('low')
      last = y
      const parts = root.current?.querySelectorAll<HTMLElement>('[data-scene]')
      if (!parts || phaseRef.current !== 'open') return
      let at = 0
      let through = 0
      parts.forEach((p, i) => {
        const r = p.getBoundingClientRect()
        if (r.top <= h * 0.5) {
          at = i
          through = (h * 0.5 - r.top) / Math.max(1, r.height)
        }
      })
      const say = aspect() < 1 ? parts[at]?.querySelector<HTMLElement>('[data-say]') : null
      stage.current?.tide(say ? 1 - (say.getBoundingClientRect().top - 26) / h : 0)
      setScene(at)
      setReading(at === 0 ? coverRef.current : readingAt(at, through))
    }
    const ask = () => {
      if (!due) due = requestAnimationFrame(read)
    }
    settle.current = ask
    window.addEventListener('scroll', ask, { passive: true })
    return () => {
      window.removeEventListener('scroll', ask)
      cancelAnimationFrame(due)
      // the next page starts at its own top
      window.scrollTo(0, 0)
    }
  }, [toCover])

  // the stage follows the reading: a new band is a cut, a new scene only a new framing
  useEffect(() => {
    if (phase !== 'open') return
    const surface = bandOf(reading)
    stage.current?.frame(viewFor(SCENES[scene]!.id, surface, aspect()))
    stage.current?.go(surface, reading)
    settle.current()
    if (mode === 'still') setWorld(surface)
  }, [scene, reading, phase, mode])

  const pick = useCallback((rung: RungId) => {
    if (phaseRef.current !== 'open') {
      setCover(rung)
      toCover(rung)
      return
    }
    if (sceneRef.current === 0) {
      setCover(rung)
      setReading(rung)
      return
    }
    const { scene: id, through } = depthOf(rung)
    const el = document.getElementById(id)
    if (!el) return
    const r = el.getBoundingClientRect()
    window.scrollTo({ top: window.scrollY + r.top - window.innerHeight * 0.5 + r.height * through, behavior: 'smooth' })
  }, [toCover])

  // any key or press that is not a control ends the opening
  useEffect(() => {
    if (phase !== 'opening') return undefined
    const end = (e: Event) => {
      if (e instanceof KeyboardEvent && !['Escape', ' ', 'Enter'].includes(e.key)) return
      if ((e.target as HTMLElement).closest?.('button, a, input')) return
      toCover('low')
    }
    window.addEventListener('pointerdown', end)
    window.addEventListener('keydown', end)
    return () => {
      window.removeEventListener('pointerdown', end)
      window.removeEventListener('keydown', end)
    }
  }, [phase, toCover])

  useEffect(() => {
    if (!bare) return undefined
    const back = (e: KeyboardEvent) => e.key === 'Escape' && setBare(false)
    window.addEventListener('keydown', back)
    return () => window.removeEventListener('keydown', back)
  }, [bare])

  /**
   * Draw a line across her and she cuts along it. To the right or upwards the
   * line opens further, to the left or downwards it closes; the blade below
   * says the same thing for keyboards. A finger still scrolls the page: only a
   * sideways stroke is a cut.
   */
  const [cutOnce, setCutOnce] = useState(false)
  useEffect(() => {
    const el = root.current
    if (mode !== 'live' || !el) return undefined
    let from: { x: number; y: number; id: number } | null = null
    let drawn = false
    const size = () => [window.innerWidth, window.innerHeight] as const
    const start = (e: PointerEvent) => {
      if (phaseRef.current !== 'open' || sceneRef.current !== 0 || !e.isPrimary || e.button !== 0) return
      if ((e.target as HTMLElement).closest('a, button, input, [data-flip]')) return
      from = { x: e.clientX, y: e.clientY, id: e.pointerId }
      drawn = false
    }
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const far = Math.hypot(e.clientX - from.x, e.clientY - from.y)
      if (!drawn && far < 14) return
      if (!drawn) {
        drawn = true
        el.setAttribute('data-cutting', '')
      }
      const [w, h] = size()
      stage.current?.draws(from.x / w, from.y / h, e.clientX / w, e.clientY / h)
    }
    const end = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x
      const dy = e.clientY - from.y
      const long = Math.hypot(dx, dy) > Math.min(140, window.innerWidth * 0.22)
      const real = drawn && long && e.type === 'pointerup'
      const order: RungId[] = (['zero', 'heaven', 'hell', 'ultra'] as const).map((b) => BAND_OPENS[b])
      const now = ['zero', 'heaven', 'hell', 'ultra'].indexOf(bandOf(coverRef.current))
      const next = order[now + ((Math.abs(dx) >= Math.abs(dy) ? dx > 0 : dy < 0) ? 1 : -1)]
      stage.current?.release(real && !!next)
      if (real && next) {
        setCover(next)
        setReading(next)
        setCutOnce(true)
      } else if (real) stage.current?.ring()
      if (drawn) el.removeAttribute('data-cutting')
      from = null
      drawn = false
    }
    el.addEventListener('pointerdown', start)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      el.removeEventListener('pointerdown', start)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [mode])

  const replay = useCallback(() => {
    window.scrollTo(0, 0)
    playOpening()
  }, [playOpening])

  /** Through the door: the picture parts where it was pressed, onto the ground the document already stands on. */
  const leaving = useRef(false)
  const enter = useCallback((anchor?: string, tab?: string) => (e: ReactMouseEvent<HTMLAnchorElement>) => {
    // a new tab or window is the browser's business
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (leaving.current) return
    const go = () => (anchor
      ? navigate(`/landing?section=${anchor}${tab ? `&tab=${tab}` : ''}`, { state: { scrollTo: anchor, tab } })
      : navigate('/landing'))
    const s = stage.current
    if (!s?.running) return go()
    leaving.current = true
    root.current?.setAttribute('data-leaving', '')
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.detail ? e.clientX : r.left + r.width / 2
    const y = e.detail ? e.clientY : r.top + r.height / 2
    // never wait on a picture that has stopped moving
    const late = window.setTimeout(go, 900)
    void s.door('leave', DOCUMENT_GROUND, x / window.innerWidth, y / window.innerHeight).then(() => {
      window.clearTimeout(late)
      go()
    })
  }, [navigate])

  // reaching for the door is enough to have the document's code ready behind it
  const warm = useRef(false)
  const reach = useCallback((e: { target: EventTarget }) => {
    if (warm.current || !(e.target as HTMLElement).closest?.('a[href*="/landing"]')) return
    warm.current = true
    void import('../surfaces/Landing').catch(() => undefined)
  }, [])

  const id = SCENES[scene]!.id
  const shown = scene === 0 ? cover : reading
  const door = DOOR[bandOf(cover)]
  const gated = visit.gate === 'loading' || visit.gate === 'ready' || visit.gate === 'failed'

  const hint = mode === 'live' && phase === 'open' && scene === 0 && !cutOnce && !bare
    ? <p className="hint" aria-hidden="true"><i /><span>Draw a line across her</span></p>
    : null
  const tools = (
    <div className="tools">
      {hint}
      {mode === 'live' && (
        <button type="button" onClick={replay}><Replay /><span>Replay</span></button>
      )}
      <button type="button" aria-pressed={bare} onClick={() => setBare((b) => !b)}>
        {bare ? <Close /> : <Picture />}<span>{bare ? 'Show the page' : 'Artwork only'}</span>
      </button>
    </div>
  )

  return (
    <>
      <div
        ref={root}
        className="fall"
        data-world={world}
        data-phase={mode === 'live' ? phase : 'open'}
        data-at={id}
        data-mode={mode}
        data-bare={bare || undefined}
        onPointerOver={reach}
        onFocus={reach}
        {...(gated ? { inert: '' as unknown as boolean, 'aria-hidden': true } : {})}
      >
        {mode === 'live' ? (
          <div ref={pane} className="fall__stage" role="img" aria-label={STATE_ALT[world]} />
        ) : (
          <StillStage scene={id} world={world} />
        )}

        <a className="fall__skip" href="#door" onClick={(e) => {
          e.preventDefault()
          const el = document.getElementById('door')
          el?.focus({ preventScroll: true })
          el?.scrollIntoView()
        }}>
          Skip to install
        </a>

        <header className="bar" data-flip>
          <Link className="bar__mark" to="/" aria-label="Skill Heaven, top of the page" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <img src={logo} alt="" width={28} height={28} />
            <span>Skill Heaven</span>
          </Link>
          <nav className="bar__links" aria-label="Primary">
            <Link className="bar__live" to="/live"><i aria-hidden="true" />Live · v{RELEASE.pluginVersion}</Link>
            <a className="bar__doc" href="#/landing" onClick={enter()}>The document</a>
            <Link className="plate plate--small" to="/start">Install</Link>
          </nav>
        </header>

        <main>
          <section id="cover" data-scene className="cover" aria-labelledby="promise">
            <Command text={COMMAND} state={command} opening={phase === 'opening'} />
            {hint}
            <div className="cover__say" data-say data-flip>
              <h1 id="promise">Stop installing skills. <br />Start summoning them.</h1>
              <p className="cover__line">{MECHANIC.line}</p>
              <div className="cover__do">
                <a className="plate" href={`#/landing?section=${door.anchor}${door.tab ? `&tab=${door.tab}` : ''}`} onClick={enter(door.anchor, door.tab)}>
                  {door.label}<Arrow />
                </a>
                <Link className="link" to="/start">Choose your harness</Link>
              </div>
            </div>
            <div className="cover__run" data-flip>
              <p className="cover__skill" data-landed={command.landed || undefined}>
                <b>{SKILL}</b><span>in this session. Nothing installed.</span>
              </p>
              <CopyLine sigil={PLATFORM_COMMANDS[platform].sigil} text={PLATFORM_COMMANDS[platform].agentPlugin} what="install" copied={copied} onCopy={copy} />
            </div>
          </section>

          <Scene id="summon" side="right">
            <h2>Installing is permanent. Summoning is borrowed.</h2>
            <p>
              Installing a skill edits your repo. It becomes a directory, a commit, a thing you maintain, and it loads on
              every turn whether the task needs it or not. Summoning makes the loadout session-only. The repo on disk
              never moves.
            </p>
            <SessionProof onChange={() => stage.current?.ring()} />
          </Scene>

          <Scene id="converge" side="left" long={2}>
            <h2>Summon narrowly, one gap at a time.</h2>
            <p>
              Fewer skills, chosen tightly against the gap in front of you. The agent may suggest skills; you choose
              whether to summon one.
            </p>
            <CopyLine sigil="›" text="/skill-heaven" what="heaven" copied={copied} onCopy={copy} />
            <Beats rungs={['low', 'med']} at={reading} onPick={pick} />
            <Reach rows={['brainstorming', 'grilling sessions', 'iterating', 'human-in-the-loop']} />
            <a className="link" href="#/landing?section=run&tab=heaven" onClick={enter('run', 'heaven')}>Watch it converge</a>
          </Scene>

          <Scene id="explore" side="right" long={3}>
            <h2>Summon widely around the gap.</h2>
            <p>
              More experts in context: better, until it is not. Type <code>/skill-hell</code> and the agent may find,
              safety-check and summon skills itself; skill content stays untrusted.
            </p>
            <CopyLine sigil="›" text="/skill-hell" what="hell" copied={copied} onCopy={copy} />
            <Beats rungs={['high', 'xhigh', 'max']} at={reading} onPick={pick} />
            <Reach rows={['exploring options', 'yolo-ing', 'let the expert decide', 'full agentic autonomy']} />
            <a className="link" href="#/landing?section=run&tab=hell" onClick={enter('run', 'hell')}>Watch it explore</a>
          </Scene>

          <Scene id="ultra" side="left">
            <h2>Or set nothing at all.</h2>
            <p>{surfaceById('ultra').blurb}</p>
            <p className="tag">Provisioned · supervised run to come</p>
            <CopyLine sigil="›" text="/skill-ultra" what="ultra" copied={copied} onCopy={copy} />
            <Reach rows={['controlled autonomy', 'no dial to set', 'maximize quality', 'fully equipped agent']} />
            <a className="link" href="#/landing?section=run&tab=ultra" onClick={enter('run', 'ultra')}>Watch the crown</a>
          </Scene>

          <section id="zero" data-scene className="scene scene--zero" aria-labelledby="zero-h">
            <div className="scene__pin">
              <div className="zero__left" data-say data-flip>
                <h2 id="zero-h">Nothing left behind.</h2>
                <p>
                  The only writes happened inside a disposable session directory, which died when the process exited.
                  Nothing stashed, nothing restored.
                </p>
                <p className="zero__git"><code><b>$</b> git status</code><code>nothing to commit, working tree clean</code></p>
              </div>
              <div className="zero__right" data-flip>
                <p>{surfaceById('zero').blurb}</p>
                <Dose />
              </div>
            </div>
          </section>

          <section id="door" data-scene className="door" tabIndex={-1} aria-labelledby="door-h">
            <div className="door__in" data-say data-flip>
              <h2 id="door-h">Open the door.</h2>
              <p className="door__lede">
                The plugin goes inside a harness you already use. It puts <code>/summon</code> in your session and never
                installs the harness itself.
              </p>
              <ul className="door__marks" aria-label="Harnesses">
                {DOORS.map((d) => (
                  <li key={d.id}>
                    <Link to="/start">
                      <HarnessMark id={d.id} harness={d.harness} className="door__mark" letterClassName="door__mark door__mark--letter" />
                      <span>{d.harness}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="cover__do">
                <Link className="plate" to="/start">Choose your harness<Arrow /></Link>
                <a className="link" href="#/landing?section=run" onClick={enter('run')}>Watch a session</a>
                <a className="link" href="#/landing" onClick={enter()}>Read the document</a>
              </div>
              <div className="door__install">
                <div className="cover__installhead">
                  <span>One portable plugin, any Agent Plugins client</span>
                  <PlatformToggle platform={platform} onToggle={setPlatform} />
                </div>
                <CopyLine sigil={PLATFORM_COMMANDS[platform].sigil} text={PLATFORM_COMMANDS[platform].agentPlugin} what="door" copied={copied} onCopy={copy} wrap />
                <p>Puts the plugin on disk and registers nothing. Your harness finishes the install with its own command.</p>
              </div>
            </div>
          </section>

          <section className="names" aria-labelledby="names-h" data-flip>
            <h2 id="names-h">Where the skills come from</h2>
            <p>
              Every summon is drawn from the Gaia Skill Tree, a curated registry where each skill is attributed to the
              human who authored it and carries whatever trust the Tree has published for it. Behavioural evidence is
              still sparse, and the runtime says so rather than inventing it. You can also summon straight from any
              GitHub repo, for this session only.
            </p>
            <ul>
              {HOUSES.map((h) => (
                <li key={h.id} style={{ '--house': h.hue } as CSSProperties}>
                  {h.href ? (
                    <a href={h.href} target="_blank" rel="noreferrer"><b>{h.name}</b><span>{h.blurb}</span><em>{h.action}<Arrow /></em></a>
                  ) : (
                    <div><b>{h.name}</b><span>{h.blurb}</span><em>You are here</em></div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </main>

        <footer className="foot" data-flip>
          <p className="foot__word" aria-hidden="true"><span>SKILL HEAVEN</span><span>SKILL HELL</span></p>
          <nav aria-label="Footer">
            <Link to="/landing">The document</Link>
            <Link to="/start">Install</Link>
            <Link to="/live">What shipped</Link>
            <Link to="/console">Console</Link>
            <Link to="/instrument">Instrument</Link>
            <a href={SITE.repoUrl} target="_blank" rel="noreferrer">GitHub</a>
            <a href={SITE.issuesUrl} target="_blank" rel="noreferrer">Issues</a>
          </nav>
          <p>{SITE.status} · v{RELEASE.pluginVersion} · portable Agent Plugin · not on npm · {SITE.licence} · Gaia Research</p>
        </footer>

        <aside className="dock" data-flip aria-label="The line">
          <EntropyLine rung={phase === 'opening' ? reading : shown} onPick={pick} compact={scene !== 0} />
          <div className="dock__foot">
            <p className="dock__wip"><b>Provisional.</b> <span>{LADDER_WIP}</span><span>What a rung means is still being gathered.</span></p>
            {tools}
            <button type="button" className="dock__down" onClick={() => document.getElementById('summon')?.scrollIntoView({ behavior: 'smooth' })}>
              <span>Fall</span><Down />
            </button>
          </div>
        </aside>
        {phase === 'opening' && (
          <button type="button" className="fall__end" onClick={() => toCover('low')}>Skip</button>
        )}
      </div>
      {gated && <Gateway gate={visit.gate} progress={visit.progress} late={visit.late} onSkip={visit.skip} onRetry={visit.retry} />}
    </>
  )
}

export default Front

/* ------------------------------------------------------------------ parts */

function useCopy(): [string, (text: string, key: string) => void] {
  const [copied, setCopied] = useState('')
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = useCallback((text: string, key: string) => {
    const done = (k: string) => {
      setCopied(k)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(''), 1600)
    }
    const p = navigator.clipboard?.writeText(text)
    if (p) p.then(() => done(key), () => done(`${key}!`))
    else done(`${key}!`)
  }, [])
  return [copied, copy]
}

function CopyLine({ sigil, text, what, copied, onCopy, wrap }: {
  sigil: string
  text: string
  what: string
  copied: string
  onCopy(text: string, key: string): void
  wrap?: boolean
}) {
  const ok = copied === what
  const no = copied === `${what}!`
  return (
    <div className={`copy${wrap ? ' copy--wrap' : ''}`}>
      <code><i aria-hidden="true">{sigil}</i><span>{text}</span></code>
      <button type="button" onClick={() => onCopy(text, what)} aria-label={`Copy ${text}`}>
        {ok ? <Check /> : <Copy />}
        <span aria-live="polite">{ok ? 'Copied' : no ? 'Select it to copy' : 'Copy'}</span>
      </button>
    </div>
  )
}

function Scene({ id, side, long = 1, children }: { id: SceneId; side: 'left' | 'right'; long?: number; children: ReactNode }) {
  return (
    <section id={id} data-scene className={`scene scene--${side}`} style={{ '--long': long } as CSSProperties}>
      <div className="scene__pin">
        <div className="scene__say" data-say data-flip>{children}</div>
      </div>
    </section>
  )
}

/** The readings inside one band, the current one lit. */
function Beats({ rungs, at, onPick }: { rungs: readonly RungId[]; at: RungId; onPick(r: RungId): void }) {
  return (
    <ol className="beats">
      {rungs.map((id) => {
        const r = RUNGS.find((x) => x.id === id)!
        return (
          <li key={id} className={id === at ? 'is-on' : undefined}>
            <button type="button" onClick={() => onPick(id)} aria-current={id === at ? 'step' : undefined}>
              <b>{id}</b><span>{r.note}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function Reach({ rows }: { rows: readonly string[] }) {
  return <p className="reach"><b>Reach for it when</b> {rows.join(', ')}.</p>
}

/** The claim as something the visitor does: summon, end the session, look at the tree. */
function SessionProof({ onChange }: { onChange(): void }) {
  const [on, setOn] = useState(false)
  return (
    <div className="proof" data-on={on || undefined}>
      <div className="proof__side">
        <b>On disk</b>
        <pre tabIndex={0} aria-label="Example project folder">{`my-project/
├── .claude/skills/
├── src/
└── package.json`}</pre>
        <em>0 files changed</em>
      </div>
      <div className="proof__side">
        <b>This session</b>
        <p className="proof__slot" aria-live="polite">{on ? <><i aria-hidden="true" />{SKILL}<small>borrowed until you leave</small></> : <small>No skill yet. Try <code>{COMMAND}</code></small>}</p>
        <button type="button" className="plate plate--small" onClick={() => { setOn((v) => !v); onChange() }}>
          {on ? 'End the session' : 'Summon it'}
        </button>
      </div>
      <p className="proof__git"><code><b>$</b> git status</code> <code>nothing to commit, working tree clean</code></p>
    </div>
  )
}

/** Two numbers, never averaged, and the date they were taken. */
function Dose() {
  const rows = [
    ['native, as shipped', DOSES.native],
    ['product floor', DOSES.productFloor],
    ['benchmark floor', DOSES.benchmarkFloor],
  ] as const
  return (
    <figure className="dose">
      <figcaption>Standing dose, measured (historical) <b>{DOSES.deltaVsNative} vs native</b></figcaption>
      <dl>
        {rows.map(([name, n]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd><i style={{ width: `${(n / DOSES.native) * 100}%` }} aria-hidden="true" /><span>{fmt(n)} tok</span></dd>
          </div>
        ))}
      </dl>
      <p>{DOSES.scope}</p>
    </figure>
  )
}

/** The command she cuts in two, and the one skill that comes back out of it. */
function Command({ text, state, opening }: { text: string; state: { typed: number; cut: boolean; landed: boolean }; opening: boolean }) {
  if (!opening) return null
  const line = <><i>›</i>{text.slice(0, state.typed)}<u /></>
  return (
    <div className="order" data-cut={state.cut || undefined} aria-hidden="true">
      <p>{line}</p>
      {state.cut && <p>{line}</p>}
    </div>
  )
}

/** Reduced motion, no WebGL, or a lost graphics context: complete pictures, no engine, nothing to download twice. */
function StillStage({ scene, world }: { scene: SceneId; world: SurfaceId }) {
  const still = PACK.stills[world]
  const view = viewFor(scene, world, typeof window === 'undefined' ? 1.6 : window.innerWidth / window.innerHeight)
  const lens = still.camera ?? { zoom: 1, at: [0.5, 0.5] as const }
  const box: CSSProperties = {
    left: `${view.x * 100}%`,
    top: `${view.y * 100}%`,
    height: `${view.h * lens.zoom * 100}lvh`,
    aspectRatio: '3 / 4',
    translate: `${-lens.at[0] * 100}% ${-lens.at[1] * 100}%`,
  }
  return (
    <div className="fall__stage still" role="img" aria-label={STATE_ALT[world]}>
      {view.word && (
        <span
          className="still__word"
          style={{ left: `${(view.wordX ?? 0.5) * 100}%`, bottom: `${(1 - (view.wordBase ?? 0.6)) * 100}%`, '--w': view.wordW ?? 1, '--h': view.wordH ?? 1, '--n': view.word.replace('Skill ', '').length } as CSSProperties}
          aria-hidden="true"
        >
          {view.word.replace('Skill ', '')}
        </span>
      )}
      <div className="still__box" style={box}>
        <img
          src={still.src}
          alt=""
          style={{
            left: `${still.rect.x * 100}%`,
            top: `${still.rect.y * 100}%`,
            width: `${still.rect.w * 100}%`,
            height: `${still.rect.h * 100}%`,
            filter: still.negative || world !== 'hell' ? undefined : 'invert(1)',
          }}
        />
      </div>
    </div>
  )
}
