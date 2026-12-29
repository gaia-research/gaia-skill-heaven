import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BAND_OPENS, DOORS, HOUSES, LADDER_WIP, MECHANIC, PLATFORM_COMMANDS, RUNGS, SITE, surfaceById,
  type Platform, type RungId, type SurfaceId,
} from '../product'
import { RELEASE } from '../release'
import { HarnessMark } from '../harnessMarks'
import { PlatformToggle } from '../components/PlatformToggle'
import { STATE_ALT } from '../surfaces/refractions/lucyState'
import logo from '../assets/brand/skill-heaven-mark.webp'
import { EntropyLine } from './EntropyLine'
import { Gateway } from './Gateway'
import { Arrow, Check, Close, Copy, Down, Picture, Play } from './icons'
import { askAgain, loadEyes, loadPage, loadStill, PACK, type Progress, type Receiver } from './pack'
import { SCENES, artworkFor, bandOf, depthOf, readingAt, viewFor, type SceneId } from './scenes'
import { Stage, paper } from './stage/stage'
import type { LucyPack, Tier, View } from './stage/types'
import { wordFaces } from './stage/word'
import { choose, chosenRung, useVisit } from './useVisit'
import './front.css'

// The direction this page is held to is written in index.html; the build leaves it out of the page.

export type FrontMode = 'live' | 'still'

function wantsStill(): boolean {
  if (typeof window === 'undefined') return true
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

const SKILL = 'obra/systematic-debugging'
const COMMAND = `/summon ${SKILL}`

/** Seconds she sits in Zero, on a first visit, before the one quick cut into the state the page rests in. */
const BREATH = 0.6

/** What each state's door opens on. The deep links are the document's own. */
const DOOR: Record<SurfaceId, { label: string; anchor: string; tab?: string }> = {
  zero: { label: `Open the door · all ${DOORS.length} harnesses`, anchor: 'doors' },
  heaven: { label: 'Open the door · demo converge', anchor: 'run', tab: 'heaven' },
  hell: { label: 'Open the door · demo explore', anchor: 'run', tab: 'hell' },
  ultra: { label: 'Open the door · demo ultra', anchor: 'run', tab: 'ultra' },
}

/** Zero's wash, where her picture is shown without the stage. The stage does the same in its shader. */
const ZERO_WASH = 'grayscale(1) brightness(1.55) contrast(1.06)'

/** `--sh-void`, the ground of the document: the picture parts onto it and closes over it. */
const DOCUMENT_GROUND = [27 / 255, 26 / 255, 28 / 255] as const

/** An upright screen, now: a phone may be turned while the page is open. */
function useTall(): boolean {
  const [tall, setTall] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-aspect-ratio: 1/1)').matches)
  useEffect(() => {
    const mq = window.matchMedia?.('(max-aspect-ratio: 1/1)')
    const sync = () => mq && setTall(mq.matches)
    sync()
    mq?.addEventListener?.('change', sync)
    return () => mq?.removeEventListener?.('change', sync)
  }, [])
  return tall
}

export function Front() {
  const navigate = useNavigate()
  const root = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)

  const [mode, setMode] = useState<FrontMode>(() => (wantsStill() ? 'still' : 'live'))
  /** no 3D graphics in this browser, or none any more: her pictures alone */
  const [flat, setFlat] = useState(false)
  const [phase, setPhase] = useState<'gate' | 'open'>(mode === 'live' ? 'gate' : 'open')
  const [cover, keep] = useState<RungId>(chosenRung)
  const setCover = useCallback((rung: RungId) => keep(choose(rung)), [])
  const [scene, setScene] = useState(0)
  const [reading, setReading] = useState<RungId>(chosenRung)
  const [world, setWorld] = useState<SurfaceId>(mode === 'live' ? 'zero' : bandOf(chosenRung()))
  /** the artwork alone, without the page over it */
  const [bare, setBare] = useState(false)
  const bareRef = useRef(bare)
  bareRef.current = bare
  const framing = useCallback((scene: SceneId, surface: SurfaceId) => (bareRef.current ? artworkFor(PACK.stills[surface], surface, aspect()) : viewFor(scene, surface, aspect())), [])
  const [film, setFilm] = useState(false)
  const [platform, setPlatform] = useState<Platform>('posix')
  const [copied, copy] = useCopy()

  const tall = useTall()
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
  /** The picture's own size: behind a phone's browser bars it is taller than the window. */
  const picture = () => [pane.current?.clientWidth || window.innerWidth, pane.current?.clientHeight || window.innerHeight] as const

  /** Where the page stood when it was last looked at. A jump of our own is not a visitor scrolling. */
  const stood = useRef(0)
  const toTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    stood.current = 0
  }, [])
  /** Whoever asked for less motion is there at once. */
  const glide = (): ScrollBehavior => (wantsStill() ? 'instant' : 'smooth')

  /* ------------------------------------------------------------ the stage */

  const wear = useCallback((to: SurfaceId) => {
    const el = root.current
    // each block of type changes colour when the opening reaches it, not before
    if (el && stage.current) {
      const s = stage.current
      const [w, h] = picture()
      // back from another page and already on the way to another state: open the picture as soon as there is one
      if (s.waiting && s.has(to)) void s.door('enter')
      el.querySelectorAll<HTMLElement>('[data-flip]').forEach((b) => {
        const r = b.getBoundingClientRect()
        const seen = r.bottom > 0 && r.top < h
        const at = seen ? s.crossing((r.left + r.width / 2) / w, (r.top + r.height / 2) / h) : 0
        b.style.setProperty('--flip', `${Math.round(at * 1000)}ms`)
      })
      window.clearTimeout(flipped.current)
      flipped.current = window.setTimeout(() => el.querySelectorAll<HTMLElement>('[data-flip]').forEach((b) => b.style.removeProperty('--flip')), 1100)
      el.dataset.world = to
    }
    setWorld(to)
  }, [])

  const got = useRef(new Set<string>())
  /** what a stage that stands still has been given */
  const given = useRef(new Set<string>())
  const receiver = useMemo<Receiver>(() => ({
    still: (surface, image) => {
      const s = stage.current
      s?.setStill(surface, PACK.stills[surface], image)
      // back from the document: the picture closes over its ground as soon as she can be shown
      if (s?.waiting && s.has(s.surface)) void s.door('enter')
      s?.pose()
    },
    relief: (surface, image) => stage.current?.setRelief(surface, image),
    flow: (surface, image) => stage.current?.setFlow(surface, image),
    lids: (surface, image) => stage.current?.setLids(surface, image),
    limbs: (surface, image) => stage.current?.setLimbs(surface, image),
    aura: (surface, image) => {
      stage.current?.setAura(surface, image)
      stage.current?.pose()
    },
    portrait: (surface, image, x) => {
      stage.current?.setPortrait(surface, image, x)
      stage.current?.pose()
    },
    glass: (surface, track) => {
      stage.current?.setGlass(surface, track)
      stage.current?.pose()
    },
  }), [])

  const coveredRef = useRef(true)
  const load = useCallback(async (tell: (p: Progress) => void, signal: AbortSignal) => {
    try {
      await Promise.all([wordFaces(), loadPage(PACK, small, receiver, tell, signal)])
    } catch (e) {
      // the visitor is already on the page, after Skip: nobody but us will ask for her again
      if (!coveredRef.current) void askAgain(PACK, bandOf(coverRef.current), small, receiver, signal)
      throw e
    }
  }, [small, receiver])

  const left = useRef(new AbortController())
  useEffect(() => {
    const c = (left.current = new AbortController())
    return () => c.abort()
  }, [])

  // one scene further down rests on her eyes: they are fetched by whoever begins to scroll
  useEffect(() => {
    if (mode === 'live' && phase === 'open' && scene > 0) void loadEyes(PACK, 'heaven', receiver, got.current, left.current.signal)
  }, [mode, phase, small, receiver, scene])

  // a picture that was lost on the way is asked for again where it is needed
  useEffect(() => {
    if (mode === 'live' && phase === 'open') void askAgain(PACK, bandOf(reading), small, receiver, left.current.signal)
  }, [mode, phase, small, receiver, reading])

  /**
   * The page is there at once, in the state the visitor had chosen. Only a first visit sees how it works:
   * she sits in Zero for a breath, and one quick cut opens the state.
   */
  const breath = useRef(false)
  const open = useCallback((first: boolean) => {
    const s = stage.current
    breath.current = first && !!s
    const from: RungId = breath.current ? 'zero' : coverRef.current
    s?.clearCues()
    s?.frame(viewFor('cover', bandOf(from), aspect()), true)
    s?.go(bandOf(from), from, 'instant')
    toTop()
    setReading(from)
    setPhase('open')
    // whoever has gone further down, or asked for a state of their own, is already past it
    if (breath.current) s?.cue(BREATH, () => {
      if (!breath.current) return
      breath.current = false
      setReading(coverRef.current)
    })
  }, [toTop])

  const visit = useVisit(mode === 'live', load, (how) => open(how === 'first'))
  const gated = visit.gate === 'loading' || visit.gate === 'ready' || visit.gate === 'failed'
  // until the page is open nobody sees the picture behind the loading screen
  const covered = visit.gate !== 'done'
  coveredRef.current = covered
  useEffect(() => {
    if (stage.current) stage.current.quiet = covered
  }, [covered])

  useEffect(() => {
    const host = pane.current
    if (flat || !host) return undefined
    // less motion: the same stage, but it draws every state once and then stands still
    const calm = mode === 'still'
    const without = () => {
      setFlat(true)
      setMode('still')
    }
    // every stage gets a canvas of its own: a released graphics context stays with its element
    const canvas = document.createElement('canvas')
    host.append(canvas)
    let s: Stage
    try {
      s = new Stage(canvas, {
        onStrike: wear,
        onTier: (tier: Tier) => root.current?.setAttribute('data-tier', tier),
        onLost: without,
      }, small ? 'mid' : 'high')
    } catch {
      canvas.remove()
      without()
      return undefined
    }
    stage.current = s
    given.current = new Set()
    s.hush(calm)
    s.quiet = coveredRef.current
    // words painted before their faces had arrived are painted again
    void wordFaces().then(() => {
      if (stage.current !== s) return
      s.reword()
      s.pose()
    })
    const size = () => {
      s.resize(host.clientWidth, host.clientHeight)
      const id = SCENES[sceneRef.current]!.id
      if (calm || phaseRef.current === 'open') s.frame(framing(id, s.surface))
      settle.current()
      s.pose()
    }
    size()
    if (calm) {
      // the state and the scene follow at once, with the reading
    } else if (visit.returning) {
      // back from another page: its ground is held until she can be shown, then the picture closes over it
      const surface = bandOf(coverRef.current)
      s.frame(viewFor('cover', surface, aspect()), true)
      s.go(surface, coverRef.current, 'instant')
      void s.door('wait', DOCUMENT_GROUND)
    } else s.frame({ ...viewFor('zero', 'zero', aspect()), word: '', scrim: 0 }, true)
    s.start()
    const ro = new ResizeObserver(size)
    ro.observe(host)
    const hidden = () => {
      if (document.hidden || filming.current) s.stop()
      else {
        s.start()
        s.pose()
      }
    }
    document.addEventListener('visibilitychange', hidden)
    const move = (e: PointerEvent) => {
      if (calm || e.pointerType === 'touch') return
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
  }, [mode, flat, small, wear, visit.returning])

  // less motion: only what the state in front of the visitor needs, the moment they come to it
  useEffect(() => {
    if (mode !== 'still' || flat) return undefined
    // what is on its way still arrives when they have gone on: they may come back
    void loadStill(PACK, world, small, !!viewFor(SCENES[scene]!.id, world, aspect()).eyes, receiver, given.current, left.current.signal)
  }, [mode, flat, world, scene, small, receiver])

  // the page holds its breath while the film runs
  const filming = useRef(film)
  filming.current = film
  useEffect(() => {
    const s = stage.current
    if (film) s?.stop()
    else if (!document.hidden) s?.start()
  }, [film])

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
    if (mode !== 'still') return
    setPhase('open')
    // the stage that would have ended the breath is gone
    if (breath.current) {
      breath.current = false
      setReading(coverRef.current)
    }
  }, [mode])

  /* ------------------------------------------------------------- the fall */

  useEffect(() => {
    stood.current = window.scrollY
    let due = 0
    const read = () => {
      due = 0
      const h = window.innerHeight
      const y = window.scrollY
      const by = y - stood.current
      stood.current = y
      stage.current?.scroll(by / h)
      const parts = root.current?.querySelectorAll<HTMLElement>('[data-scene]')
      if (!parts || phaseRef.current !== 'open') return
      let at = 0
      let through = 0
      parts.forEach((p, i) => {
        const r = p.getBoundingClientRect()
        // a scene begins when its top reaches the middle; on a wide screen sooner after one with the type under her,
        // before that type has pushed her off the screen
        const early = i > 0 && aspect() >= 1 && parts[i - 1]!.matches('.cover, .scene--under')
        if (r.top <= h * (early ? 0.74 : 0.5)) {
          at = i
          through = Math.max(0, h * 0.5 - r.top) / Math.max(1, r.height)
        }
      })
      const here = parts[at]!
      const texts = [...here.querySelectorAll<HTMLElement>('[data-flip], .tools')]
      const say = here.querySelector<HTMLElement>('[data-say]')
      if (bareRef.current) {
        // nothing is written on the artwork: it needs no ground
        stage.current?.tide(0, 0, at)
        for (const k of ['--from', '--end']) root.current?.style.setProperty(k, '0')
      } else if (say && aspect() < 1) {
        const [, high] = picture()
        const from = 1 - (say.getBoundingClientRect().top + (at === 0 ? 4 : -26)) / high
        const end = 1 - (Math.max(...texts.map((e) => e.getBoundingClientRect().bottom)) + 22) / high
        stage.current?.tide(from, end, at)
        // without a stage the type has a band of ground behind it, and she stands above and below
        root.current?.style.setProperty('--from', from.toFixed(4))
        root.current?.style.setProperty('--end', end.toFixed(4))
      } else if (say && here.matches('.scene--under, .foot')) {
        // type that stands under her has its ground from its first line on, wherever that is, also while it leaves
        stage.current?.tide(1 - say.getBoundingClientRect().top / h, 0, at)
      } else stage.current?.tide(0, 0, at)
      stage.current?.pose()
      // a text belongs to its picture: the cut that takes the picture away takes the text with it
      parts.forEach((p, i) => p.toggleAttribute('data-off', i !== at))
      // the bar takes a ground of its own while text runs under it
      root.current?.toggleAttribute('data-under', texts.some((e) => {
        const r = e.getBoundingClientRect()
        return r.top < 62 && r.bottom > 6
      }))
      setScene(at)
      if (at > 0) breath.current = false
      setReading(at > 0 ? readingAt(at, through) : breath.current ? 'zero' : coverRef.current)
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
  }, [])

  // a text that is higher than the room between bar and line is not pinned: nobody could read it to its end
  useEffect(() => {
    const el = root.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const pins = [...el.querySelectorAll<HTMLElement>('.scene__pin')]
    const measure = () => {
      const px = (name: string) => parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0
      const room = window.innerHeight - px('--bar') - px('--dock') + 24
      for (const pin of pins) {
        const tall = Math.max(...[...pin.children].map((e) => (e as HTMLElement).offsetHeight))
        const scene = pin.parentElement!
        // what stands under her has to leave her half of the picture
        const most = scene.matches('.scene--under') ? Math.min(room, window.innerHeight * 0.5) : room
        scene.toggleAttribute('data-long', aspect() >= 1 && tall > most)
      }
      settle.current()
    }
    const ro = new ResizeObserver(measure)
    for (const pin of pins) for (const e of pin.children) ro.observe(e)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  // the stage follows the reading: a new band is a cut, a new scene only a new framing
  useEffect(() => {
    if (phase !== 'open') return
    const surface = bandOf(reading)
    stage.current?.frame(framing(SCENES[scene]!.id, surface))
    stage.current?.go(surface, reading)
    settle.current()
    stage.current?.pose()
    if (mode === 'still') setWorld(surface)
  }, [scene, reading, phase, mode, bare, framing])

  const pick = useCallback((rung: RungId) => {
    if (sceneRef.current === 0) {
      breath.current = false
      setCover(rung)
      setReading(rung)
      return
    }
    const { scene: id, through } = depthOf(rung)
    const el = document.getElementById(id)
    if (!el) return
    const r = el.getBoundingClientRect()
    window.scrollTo({ top: window.scrollY + r.top - window.innerHeight * 0.5 + r.height * through, behavior: glide() })
  }, [setCover])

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
      const [w, h] = picture()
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
        breath.current = false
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
  }, [mode, setCover])

  /** Through the door: the picture parts where it was pressed, onto the ground the document already stands on. */
  const leaving = useRef(false)
  const late = useRef(0)
  useEffect(() => {
    leaving.current = false
    return () => {
      // gone another way in the meantime: the door leads nowhere any more
      leaving.current = true
      window.clearTimeout(late.current)
      late.current = 0
    }
  }, [])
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
    // no cut of our own through a picture that is parting
    breath.current = false
    s.clearCues()
    root.current?.setAttribute('data-leaving', '')
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.detail ? e.clientX : r.left + r.width / 2
    const y = e.detail ? e.clientY : r.top + r.height / 2
    const [w, h] = picture()
    const through = () => {
      if (!late.current) return
      window.clearTimeout(late.current)
      late.current = 0
      go()
    }
    // never wait on a picture that has stopped moving
    late.current = window.setTimeout(through, 900)
    void s.door('leave', DOCUMENT_GROUND, x / w, y / h).then(through)
  }, [navigate])

  // reaching for the door is enough to have the document's code ready behind it
  const warm = useRef(false)
  const reach = useCallback((e: { target: EventTarget }) => {
    if (warm.current || !(e.target as HTMLElement).closest?.('a[href*="/landing"]')) return
    warm.current = true
    void import('../surfaces/Landing').catch(() => undefined)
  }, [])

  /** A hand on its way to the door is answered by the light behind it. */
  const ajar = (on: boolean) => () => stage.current?.ajar(on)

  const id = SCENES[scene]!.id
  const shown = scene === 0 ? cover : reading
  const door = DOOR[bandOf(cover)]

  const hint = mode === 'live' && phase === 'open' && scene === 0 && !cutOnce && !bare
    ? <p className="hint" aria-hidden="true"><i /><span>Draw a line across her</span></p>
    : null
  const tools = (
    <div className="tools">
      {hint}
      {PACK.trailer && (
        <button type="button" className="tools__film" onClick={() => setFilm(true)}><Play /><span>Play the cinematic</span></button>
      )}
      <button type="button" aria-pressed={bare} onClick={() => setBare((b) => !b)}>
        {bare ? <Close /> : <Picture />}<span>{bare ? 'Show the page' : tall ? 'Artwork' : 'Artwork only'}</span>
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
        {flat ? (
          <StillStage view={framing(id, world)} world={world} small={small} />
        ) : (
          <div ref={pane} className="fall__stage" role="img" aria-label={STATE_ALT[world]} />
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
          <Link className="bar__mark" to="/" aria-label="Skill Heaven, top of the page" onClick={() => window.scrollTo({ top: 0, behavior: glide() })}>
            <img src={logo} alt="" width={28} height={28} />
            <span>Skill Heaven</span>
          </Link>
          <nav className="bar__links" aria-label="Primary">
            <Link className="bar__live" to="/live"><i aria-hidden="true" /><span>Live · </span>v{RELEASE.pluginVersion}</Link>
            <a className="bar__doc" href="#/landing" onClick={enter()}>How it works</a>
            <Link className="plate plate--small" to="/start">Install</Link>
          </nav>
        </header>

        {/* the control of the page: for the keyboard it comes before everything it changes */}
        <aside className="dock" data-flip aria-label="The line">
          <EntropyLine rung={shown} onPick={pick} compact={scene !== 0} />
          <div className="dock__foot">
            <p className="dock__wip">
              <b>Provisional.</b>{' '}
              <span>{LADDER_WIP}</span>
              <span>Evidence for the rungs is still being gathered.</span>
            </p>
            {!tall && tools}
            <button type="button" className="dock__down" onClick={() => document.getElementById('summon')?.scrollIntoView({ behavior: glide() })}>
              <span>Fall</span><Down />
            </button>
          </div>
        </aside>

        <main>
          <section id="cover" data-scene className="cover" aria-labelledby="promise">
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
              <p className="cover__skill">
                <b>{SKILL}</b><span>in this session. Nothing installed.</span>
              </p>
              <CopyLine sigil={PLATFORM_COMMANDS[platform].sigil} text={PLATFORM_COMMANDS[platform].agentPlugin} what="install" label="Install the plugin once" copied={copied} onCopy={copy} />
            </div>
            {tall && tools}
          </section>

          <Scene id="summon" side="left">
            <h2>Installing is permanent. Summoning is borrowed.</h2>
            <p>
              Installing a skill edits your repo. It becomes a directory, a commit, a thing you maintain, and it loads on
              every turn whether the task needs it or not. Summoning makes the loadout session-only. The repo on disk
              never moves.
            </p>
            <SessionProof onChange={() => stage.current?.ring()} />
          </Scene>

          <Scene id="converge" side="under" long={2}>
            <div>
              <h2>Summon narrowly, one gap at a time.</h2>
              <p>
                It asks what needs solving, a few questions at a time, and narrows down to the gap with you. The agent may
                suggest a skill; it brings none in by itself.
              </p>
              <CopyLine sigil="›" text="/skill-heaven" what="heaven" copied={copied} onCopy={copy} />
            </div>
            <div>
              <Beats rungs={['low', 'med']} at={reading} onPick={pick} />
              <Reach>when you are brainstorming, grilling an idea, iterating, or staying in the loop yourself</Reach>
              <a className="link" href="#/landing?section=run&tab=heaven" onClick={enter('run', 'heaven')}>Watch it converge</a>
            </div>
          </Scene>

          <Scene id="explore" side="right" long={3}>
            <h2>Summon widely around the gap.</h2>
            <p>
              More experts in context: better, until it is not. Type <code>/skill-hell</code> and the agent may find,
              safety-check and summon skills itself; skill content stays untrusted.
            </p>
            <CopyLine sigil="›" text="/skill-hell" what="hell" copied={copied} onCopy={copy} />
            <Beats rungs={['high', 'xhigh', 'max']} at={reading} onPick={pick} />
            <Reach>when you are exploring options, yolo-ing, or letting the expert decide</Reach>
            <a className="link" href="#/landing?section=run&tab=hell" onClick={enter('run', 'hell')}>Watch it explore</a>
          </Scene>

          <Scene id="ultra" side="left">
            <h2>Or set nothing at all.</h2>
            <p>{surfaceById('ultra').blurb}</p>
            <p className="tag">Provisional</p>
            <CopyLine sigil="›" text="/skill-ultra" what="ultra" copied={copied} onCopy={copy} />
            <Reach>when you want controlled autonomy, no dial to set, and a fully equipped agent</Reach>
            <a className="link" href="#/landing?section=run&tab=ultra" onClick={enter('run', 'ultra')}>Watch the crown</a>
          </Scene>

          <section id="zero" data-scene className="scene scene--zero" aria-labelledby="zero-h">
            <div className="scene__pin">
              <div className="zero__left" data-say data-flip>
                <h2 id="zero-h">Nothing left behind.</h2>
                <p>
                  The only writes went to a temporary folder, which is cleared later. Nothing stashed, nothing restored.
                </p>
                <p className="zero__git"><code><b>$</b> git status</code><code>nothing to commit, working tree clean</code></p>
              </div>
              <div className="zero__right" data-flip>
                <p>{surfaceById('zero').blurb}</p>
              </div>
            </div>
          </section>

          <section id="door" data-scene className="scene scene--right scene--door" tabIndex={-1} aria-labelledby="door-h">
            <div className="scene__say door" data-say data-flip>
              <h2 id="door-h">Open the door.</h2>
              <p>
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
              <div className="cover__do" onPointerOver={ajar(true)} onPointerOut={ajar(false)} onFocus={ajar(true)} onBlur={ajar(false)}>
                <Link className="plate" to="/start">Choose your harness<Arrow /></Link>
                <a className="link" href="#/landing?section=run" onClick={enter('run')}>Watch a session</a>
                <a className="link" href="#/landing" onClick={enter()}>Read the document</a>
              </div>
              <div className="door__install">
                <div className="door__head">
                  <span>One portable plugin, any Agent Plugins client</span>
                  <PlatformToggle platform={platform} onToggle={setPlatform} />
                </div>
                <CopyLine sigil={PLATFORM_COMMANDS[platform].sigil} text={PLATFORM_COMMANDS[platform].agentPlugin} what="door" copied={copied} onCopy={copy} wrap />
                <p>Puts the plugin on disk and registers nothing. Your harness finishes the install with its own command.</p>
              </div>
            </div>
            <div className="scene__say names" data-flip>
              <h2>Where the skills come from</h2>
              <p>
                Every summon is drawn from the Gaia Skill Tree, a curated registry where each skill is attributed to the
                human who authored it and carries whatever trust the Tree has published for it. Behavioural evidence is
                still sparse, and the runtime says so rather than inventing it. You can also summon straight from any
                GitHub repo, for this session only.
              </p>
              <ul>
                {HOUSES.map((h) => (
                  <li key={h.id}>
                    {h.href ? (
                      <a href={h.href} target="_blank" rel="noreferrer"><b>{h.name}</b><em>{h.action}<Arrow /></em><span>{h.blurb}</span></a>
                    ) : (
                      <div><b>{h.name}</b><em>You are here</em><span>{h.blurb}</span></div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </main>

        <footer id="end" data-scene className="foot">
          <div className="foot__say" data-say data-flip>
            <nav aria-label="Footer">
              <Link to="/landing">How it works</Link>
              <Link to="/start">Install</Link>
              <Link to="/live">What shipped</Link>
              <a href="./guides/">Developer guides</a>
              <Link to="/console">Console</Link>
              <Link to="/instrument">Four modes</Link>
              <a href={SITE.repoUrl} target="_blank" rel="noreferrer">GitHub</a>
              <a href={SITE.issuesUrl} target="_blank" rel="noreferrer">Issues</a>
            </nav>
            <p>{SITE.status} · v{RELEASE.pluginVersion} · portable Agent Plugin · not on npm · {SITE.licence} · Gaia Research</p>
          </div>
        </footer>
      </div>
      {film && PACK.trailer && <Film {...PACK.trailer} onClose={() => setFilm(false)} />}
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

function CopyLine({ sigil, text, what, label, copied, onCopy, wrap }: {
  sigil: string
  text: string
  what: string
  /** what the line does, where nothing around it says so */
  label?: string
  copied: string
  onCopy(text: string, key: string): void
  wrap?: boolean
}) {
  const ok = copied === what
  const no = copied === `${what}!`
  return (
    <div className={`copy${wrap ? ' copy--wrap' : ''}`}>
      <code>{label && <b>{label}</b>}<i aria-hidden="true">{sigil}</i><span>{text}</span></code>
      <button type="button" onClick={() => onCopy(text, what)} aria-label={`Copy ${text}`}>
        {ok ? <Check /> : <Copy />}
        <span aria-live="polite">{ok ? 'Copied' : no ? 'Select it to copy' : 'Copy'}</span>
      </button>
    </div>
  )
}

function Scene({ id, side, long = 1, children }: { id: SceneId; side: 'left' | 'right' | 'under'; long?: number; children: ReactNode }) {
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

function Reach({ children }: { children: ReactNode }) {
  return <p className="reach"><b>Reach for it</b> {children}.</p>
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

/** The film, on request only: nothing of it is fetched before it is asked for. */
function Film({ wide, tall, seconds, onClose }: NonNullable<LucyPack['trailer']> & { onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [upright] = useState(() => window.innerHeight > window.innerWidth)
  useEffect(() => {
    const d = box.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={box}
      className="film"
      aria-label="Skill Heaven, the cinematic"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <video src={(upright ? tall : wide).src} controls autoPlay playsInline aria-describedby="film-says" />
      <p id="film-says" className="sr">
        {seconds} seconds, music, no speech. A swordswoman kneels in the dark while a command is typed: {COMMAND}. She draws
        and cuts it in two. The words on screen are: Installed skills load on every turn. Summon one instead. Hell, explore.
        Ultra, set nothing at all, provisional. Heaven, converge. One session, nothing installed. Stop installing skills,
        start summoning them.
      </p>
      <button type="button" onClick={() => box.current?.close()} aria-label="Close the cinematic"><Close /></button>
    </dialog>
  )
}

/** The side the type stands on, dark in the same places as in the live picture (`uShade`). */
function shadeOf({ shade = 0, shadeTo = 0.5 }: View): CSSProperties | null {
  if (!shade) return null
  const both = Math.abs(shade) > 1.5
  const from = (side: string) => `linear-gradient(to ${side}, transparent ${shadeTo * 100}%, var(--ground) ${(shadeTo + (both ? 0.2 : 0.24)) * 100}%)`
  return { background: both ? `${from('left')}, ${from('right')}` : from(shade < 0 ? 'left' : 'right'), opacity: both ? Math.abs(shade) - 1 : Math.abs(shade) }
}

/** Without 3D graphics, or after they were lost for good: her picture, the word and a ground for the type, in the framing of the live page. */
function StillStage({ view, world, small }: { view: View; world: SurfaceId; small: boolean }) {
  const still = PACK.stills[world]
  const lens = view.face ? { zoom: 1, at: still.face } : still.camera ?? { zoom: 1, at: [0.5, 0.5] as const }
  const eyes = view.eyes ? still.eyes : undefined
  const shade = shadeOf(view)
  const box: CSSProperties = {
    left: `${view.x * 100}%`,
    top: `${view.y * 100}%`,
    height: `${view.h * lens.zoom * 100}lvh`,
    aspectRatio: '3 / 4',
    translate: `${-lens.at[0] * 100}% ${-lens.at[1] * 100}%`,
  }
  return (
    <div className="fall__stage still" role="img" aria-label={STATE_ALT[world]} style={{ '--scrim': view.scrim ?? 0, '--fade': view.scrimFade ?? 0.1 } as CSSProperties}>
      {view.word && (
        <span
          className="still__word"
          style={{ left: `${(view.wordX ?? 0.5) * 100}%`, bottom: `${(1 - (view.wordBase ?? 0.6)) * 100}%`, '--w': view.wordW ?? 1, '--h': view.wordH ?? 1, '--n': view.word.replace('Skill ', '').length } as CSSProperties}
          aria-hidden="true"
        >
          {view.word.replace('Skill ', '')}
        </span>
      )}
      {!!view.ajar && <i className="still__door" style={{ left: `${(view.slit ?? 0.5) * 100}%` }} />}
      {/* the smoke of her blades, at the strength it rests at: the middle one of the three painted ones. It is light on black, so its own box is what blends */}
      {!eyes && still.aura && (
        <div className="still__box still__box--light" style={box}>
          <i
            style={{
              left: `${still.rect.x * 100}%`,
              top: `${(still.rect.y + still.rect.h * still.aura.top) * 100}%`,
              width: `${still.rect.w * 100}%`,
              height: `${still.rect.h * (1 - still.aura.top) * 100}%`,
              backgroundImage: `url(${still.aura.src})`,
            }}
          />
        </div>
      )}
      {eyes ? <img className="still__eyes" src={eyes.src} alt="" style={{ '--y': view.y, '--x': eyes.x ?? 0.5 } as CSSProperties} /> : (
      <div className="still__box" style={box}>
        <img
          src={(small && PACK.small?.[world]?.src) || still.src}
          alt=""
          style={{
            left: `${still.rect.x * 100}%`,
            top: `${still.rect.y * 100}%`,
            width: `${still.rect.w * 100}%`,
            height: `${still.rect.h * 100}%`,
            filter: world === 'zero' ? ZERO_WASH : still.negative || world !== 'hell' ? undefined : 'invert(1)',
          }}
        />
      </div>
      )}
      {shade && <i className="still__shade" style={shade} />}
    </div>
  )
}
