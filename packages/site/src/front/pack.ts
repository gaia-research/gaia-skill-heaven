import type { SurfaceId } from '../product'
import { PACK_V5 } from './packV5'
import { decodes, parseReel, reelsSupported, type ReelData } from './stage/reel'
import { GlassTrack, Take, openTrack, type TakeFile } from './stage/take'
import type { Lighter, LucyPack, Move, Rest } from './stage/types'

/**
 * Which Lucy the page shows. A newer pack lives in `pack-v6/`, which stays out
 * of this repository until her pictures are approved; when the folder is
 * absent the glob is empty and the approved v5 masters are used. Nothing else
 * in the page knows the difference.
 */
const found = import.meta.glob<{ default: LucyPack }>('./pack-v6/index.ts', { eager: true })

export const PACK: LucyPack = Object.values(found)[0]?.default ?? PACK_V5

export interface Progress {
  have: number
  total: number
}

/** Heaven first: it is the state the page opens in and the one a skip needs. */
const ORDER: readonly SurfaceId[] = ['heaven', 'zero', 'hell', 'ultra']

/** The moves the opening is made of, in order. */
export const OPENING: readonly (readonly [SurfaceId, SurfaceId])[] = [['zero', 'hell'], ['hell', 'ultra'], ['ultra', 'heaven']]

const isOpening = (m: Move) => OPENING.some(([a, b]) => (m.from === a && m.to === b) || (m.from === b && m.to === a))

/** Adds up what several downloads have received against sizes that are known beforehand. */
export function tally(sizes: readonly number[], tell: (p: Progress) => void) {
  const have = sizes.map(() => 0)
  const total = sizes.reduce((a, b) => a + b, 0)
  return (i: number, got: number) => {
    // a file that turns out larger than promised never pushes the line past its end
    have[i] = Math.min(got, sizes[i]!)
    tell({ have: have.reduce((a, b) => a + b, 0), total })
  }
}

/** What this visit has downloaded. A visitor who comes back from the document asks the network for nothing twice. */
const kept = new Map<string, Blob>()

async function receive(src: string, signal: AbortSignal, tell: (got: number) => void): Promise<Blob> {
  const had = kept.get(src)
  if (had) {
    tell(had.size)
    return had
  }
  const { parts, type } = await download(src, signal, tell)
  const blob = new Blob(parts as BlobPart[], { type })
  kept.set(src, blob)
  return blob
}

async function download(src: string, signal: AbortSignal, tell: (got: number) => void): Promise<{ parts: Uint8Array[]; type: string }> {
  const res = await fetch(src, { signal })
  if (!res.ok) throw new Error(`${res.status} ${src}`)
  const parts: Uint8Array[] = []
  let got = 0
  const reader = res.body?.getReader()
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer())
    tell(all.byteLength)
    return { parts: [all], type: res.headers.get('content-type') ?? '' }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.byteLength
    tell(got)
  }
  return { parts, type: res.headers.get('content-type') ?? '' }
}

async function still(src: string, signal: AbortSignal, tell: (got: number) => void): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(await receive(src, signal, tell))
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } finally {
    // the element keeps its decoded picture; the page never needs the address again
    URL.revokeObjectURL(url)
  }
  return image
}

async function bytes(src: string, signal: AbortSignal, tell: (got: number) => void): Promise<ArrayBuffer> {
  return (await receive(src, signal, tell)).arrayBuffer()
}

async function reel(src: string, signal: AbortSignal, tell: (got: number) => void): Promise<ReelData> {
  return parseReel(await bytes(src, signal, tell))
}

export interface Receiver {
  still(surface: SurfaceId, image: HTMLImageElement): void
  relief(surface: SurfaceId, image: HTMLImageElement): void
  flow(surface: SurfaceId, image: HTMLImageElement): void
  lids(surface: SurfaceId, image: HTMLImageElement): void
  move(move: Move, data: ReelData): void
  loop(surface: SurfaceId, data: ReelData, rest: Rest): void
  take(take: Take, her: ReelData, glass: GlassTrack): void
  eye(surface: SurfaceId, data: ReelData, at: { from: number; to: number }, x?: number): void
  /** her eyes as one painting, where there is no footage of them */
  portrait(surface: SurfaceId, image: HTMLImageElement, x?: number): void
  glass(surface: SurfaceId, track: GlassTrack): void
}

/**
 * Everything the opening needs: her four pictures and, where footage can be
 * played, the long take with its glass, or the three moves of an older pack. Each picture is handed over the moment it is
 * decoded, so a visitor who skips sees her as early as the network allows.
 * Rejects on the first picture that cannot be had; a missing move is only a
 * missing move, because the stage can cut without footage. Aborting `film`
 * stops the footage and leaves the pictures alone.
 */
export async function loadOpening(
  pack: LucyPack,
  small: boolean,
  film: AbortSignal,
  to: Receiver,
  tell: (p: Progress) => void,
  signal: AbortSignal,
): Promise<void> {
  const filmed = (await plays(pack)) && !film.aborted
  const shot = filmed ? pack.take : undefined
  const moves = filmed && !shot ? (pack.moves ?? []).filter(isOpening) : []
  const rests = shot ? (Object.keys(shot.rests) as SurfaceId[]) : []
  // the opening passes Hell's tear and Ultra's gold; the eyes of the other states follow later
  const eyes = (['hell', 'ultra'] as const).filter((s) => shot?.eyes?.of[s])
  // the small pictures that go with a painting: its shape, how it moves, her lids
  const shapes = ORDER.flatMap((s) => (['relief', 'flow', 'lids'] as const).filter((k) => pack.stills[s][k]).map((k) => [s, k] as const))
  const files: Lighter[] = [
    ...ORDER.map((s) => (small && pack.small?.[s]) || pack.stills[s]),
    ...moves.map((m) => (small && m.small) || m),
    ...shapes.map(([s, k]) => pack.stills[s][k]!),
    ...(shot ? [shot.path, shot.glass, (small && shot.her.small) || shot.her] : []),
    ...rests.map((s) => shot!.rests[s]!),
    ...eyes.map((s) => (small && shot!.eyes!.of[s]!.small) || shot!.eyes!.of[s]!),
  ]
  const first = ORDER.length + moves.length + shapes.length
  const add = tally(files.map((f) => f.bytes), tell)
  add(0, 0)
  await Promise.all([
    ...ORDER.map((surface, i) => picture(surface, files[i]!.src, to, signal, (got) => add(i, got))),
    ...moves.map(async (m, k) => {
      const i = ORDER.length + k
      try {
        const data = await reel(files[i]!.src, either(signal, film), (got) => add(i, got))
        if (!signal.aborted) to.move(m, data)
      } catch {
        // the opening will cut without it; the line still has to reach its end
        add(i, files[i]!.bytes)
      }
    }),
    ...shapes.map(async ([surface, kind], k) => {
      const i = ORDER.length + moves.length + k
      try {
        const image = await still(files[i]!.src, signal, (got) => add(i, got))
        if (!signal.aborted) to[kind](surface, image)
      } catch {
        // she is then lit exactly as painted, or holds still
        add(i, files[i]!.bytes)
      }
    }),
    ...(shot ? [bring()] : []),
  ])

  /** The take is one thing: without any of its parts the opening is cut from her pictures instead. */
  async function bring(): Promise<void> {
    const stop = either(signal, film)
    const part = (k: number) => bytes(files[first + k]!.src, stop, (got) => add(first + k, got))
    try {
      const [path, glass, her, ...more] = await Promise.all(files.slice(first).map((_, k) => part(k)))
      const tracks = await Promise.all([glass!, ...more.slice(0, rests.length)].map(openTrack))
      if (signal.aborted || film.aborted) return
      to.take(new Take(JSON.parse(new TextDecoder().decode(path)) as TakeFile), parseReel(her!), new GlassTrack(tracks[0]!))
      rests.forEach((surface, i) => to.glass(surface, new GlassTrack(tracks[i + 1]!)))
      eyes.forEach((surface, i) => to.eye(surface, parseReel(more[rests.length + i]!), shot!.eyes!, shot!.eyes!.of[surface]!.x))
    } catch {
      files.slice(first).forEach((f, k) => add(first + k, f.bytes))
    }
  }
}

/**
 * What the state in front of the visitor needs to feel alive: its own living
 * rest first, then the moves that lead out of it. Nothing is fetched for states
 * nobody has gone to. `have` is shared by all calls of a visit, so a file is
 * asked for once. When she moves on (`here` says no) the file on its way still
 * arrives; the ones after it wait until she is back.
 */
export async function loadAround(pack: LucyPack, surface: SurfaceId, small: boolean, to: Receiver, have: Set<string>, here: () => boolean, signal: AbortSignal): Promise<void> {
  if (!(await plays(pack))) return
  const quiet = () => undefined
  const jobs: { key: string; run: () => Promise<void> }[] = []
  const l = pack.loops?.[surface]
  if (l) jobs.push({ key: `rest-${surface}`, run: async () => to.loop(surface, await reel(((small && l.small) || l).src, signal, quiet), l) })
  // the eyes a visitor would meet on the way out of here
  for (const [s, e] of Object.entries(pack.take?.eyes?.of ?? {}) as [SurfaceId, Lighter & { small?: Lighter; x?: number }][]) {
    if (s === surface) continue
    jobs.push({ key: `eye-${s}`, run: async () => to.eye(s, await reel(((small && e.small) || e).src, signal, quiet), pack.take!.eyes!, e.x) })
  }
  for (const m of pack.moves ?? []) {
    if (m.from !== surface && m.to !== surface) continue
    jobs.push({ key: `${m.from}-${m.to}`, run: async () => to.move(m, await reel(((small && m.small) || m).src, signal, quiet)) })
  }
  for (const { key, run } of jobs) {
    if (signal.aborted || !here()) return
    if (have.has(key)) continue
    have.add(key)
    // a file that could not be had may be asked for again the next time she is here
    await run().catch(() => have.delete(key))
  }
}

/** A scene further down rests on her eyes: the living ones where footage plays, the painting of them where it does not. */
export async function loadEyes(pack: LucyPack, surface: SurfaceId, small: boolean, filmed: boolean, to: Receiver, have: Set<string>, signal: AbortSignal): Promise<void> {
  const key = `eye-${surface}`
  if (have.has(key)) return
  have.add(key)
  const quiet = () => undefined
  const e = filmed && (await plays(pack)) ? pack.take?.eyes?.of[surface] : undefined
  const p = pack.stills[surface].eyes
  try {
    if (e) to.eye(surface, await reel(((small && e.small) || e).src, signal, quiet), pack.take!.eyes!, e.x)
    else if (p) to.portrait(surface, await still(p.src, signal, quiet), p.x)
  } catch {
    have.delete(key)
  }
}

/** Less motion: what one state needs to be seen standing still, and nothing else. Her eyes only where a scene rests on them. */
export async function loadStill(pack: LucyPack, surface: SurfaceId, small: boolean, eyes: boolean, to: Receiver, have: Set<string>, signal: AbortSignal): Promise<void> {
  const quiet = () => undefined
  const once = async (key: string, run: () => Promise<void>) => {
    if (have.has(key)) return
    have.add(key)
    await run().catch(() => have.delete(key))
  }
  const { src, eyes: close } = pack.stills[surface]
  const glass = pack.take?.rests[surface]
  await Promise.all([
    once(surface, () => picture(surface, (small && pack.small?.[surface]?.src) || src, to, signal, quiet)),
    glass && once(`glass-${surface}`, async () => to.glass(surface, new GlassTrack(await openTrack(await bytes(glass.src, signal, quiet))))),
    eyes && close && once(`eyes-${surface}`, async () => to.portrait(surface, await still(close.src, signal, quiet), close.x)),
  ])
}

/** Her pictures that could not be had. A visitor may be on the page without one of them, after Skip. */
const missing = new Set<SurfaceId>()

async function picture(surface: SurfaceId, src: string, to: Receiver, signal: AbortSignal, tell: (got: number) => void): Promise<void> {
  missing.delete(surface)
  try {
    const image = await still(src, signal, tell)
    if (!signal.aborted) to.still(surface, image)
  } catch (e) {
    if (!signal.aborted) missing.add(surface)
    throw e
  }
}

/** Asks once more for a picture that failed, when the visitor comes to the state that needs it. */
export async function askAgain(pack: LucyPack, surface: SurfaceId, small: boolean, to: Receiver, signal: AbortSignal): Promise<void> {
  if (!missing.has(surface)) return
  await picture(surface, ((small && pack.small?.[surface]) || pack.stills[surface]).src, to, signal, () => undefined).catch(() => undefined)
}

/** Stops as soon as one of the two does. (AbortSignal.any is younger than some browsers that can play the footage.) */
export function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  const both = new AbortController()
  const stop = () => both.abort()
  for (const s of [a, b]) {
    if (s.aborted) stop()
    else s.addEventListener('abort', stop, { once: true, signal: both.signal })
  }
  return both.signal
}

/** Footage needs a decoder we can steer, and a visitor who has not asked to save data. */
export function filmAllowed(): boolean {
  if (typeof navigator === 'undefined' || !reelsSupported()) return false
  return !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
}

let answer: Promise<boolean> | null = null
/** Whether this pack's footage is worth asking for: the browser is asked once a visit, before the first byte of it. */
function plays(pack: LucyPack): Promise<boolean> {
  if (!filmAllowed()) return Promise.resolve(false)
  return (answer ??= pack.film ? decodes(pack.film) : Promise.resolve(true))
}
