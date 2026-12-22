import type { SurfaceId } from '../product'
import { PACK_V5 } from './packV5'
import { parseReel, reelsSupported, type ReelData } from './stage/reel'
import type { LucyPack, Move } from './stage/types'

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
  /** 0 until every file has announced its size */
  total: number
}

/** Heaven first: it is the state the page opens in and the one a skip needs. */
const ORDER: readonly SurfaceId[] = ['heaven', 'zero', 'hell', 'ultra']

/** The moves the opening is made of, in order. */
export const OPENING: readonly (readonly [SurfaceId, SurfaceId])[] = [['zero', 'hell'], ['hell', 'ultra'], ['ultra', 'heaven']]

const isOpening = (m: Move) => OPENING.some(([a, b]) => (m.from === a && m.to === b) || (m.from === b && m.to === a))

/** Adds up what several downloads have received. Totals are only claimed once every size is known. */
export function tally(count: number, tell: (p: Progress) => void) {
  const have = Array.from({ length: count }, () => 0)
  const size = Array.from({ length: count }, () => -1)
  const say = () => tell({ have: have.reduce((a, b) => a + b, 0), total: size.every((s) => s > 0) ? size.reduce((a, b) => a + b, 0) : 0 })
  return (i: number, got: number, of?: number) => {
    if (of !== undefined) size[i] = of
    have[i] = got
    say()
  }
}

async function receive(src: string, signal: AbortSignal, tell: (got: number, of?: number) => void): Promise<{ parts: Uint8Array[]; type: string }> {
  const res = await fetch(src, { signal })
  if (!res.ok) throw new Error(`${res.status} ${src}`)
  // a compressed answer announces the wrong length; then no total is shown
  const known = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length')) || 0
  tell(0, known)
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

async function still(src: string, signal: AbortSignal, tell: (got: number, of?: number) => void): Promise<HTMLImageElement> {
  const { parts, type } = await receive(src, signal, tell)
  const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: type || 'image/webp' }))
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

async function reel(src: string, signal: AbortSignal, tell: (got: number, of?: number) => void): Promise<ReelData> {
  const { parts } = await receive(src, signal, tell)
  return parseReel(await new Blob(parts as BlobPart[]).arrayBuffer())
}

export interface Receiver {
  still(surface: SurfaceId, image: HTMLImageElement): void
  move(move: Move, data: ReelData): void
  loop(surface: SurfaceId, data: ReelData): void
}

/**
 * Everything the opening needs: her four pictures and, where they can be
 * played, its three moves. Each picture is handed over the moment it is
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
  const moves = filmAllowed() && !film.aborted ? (pack.moves ?? []).filter(isOpening) : []
  const add = tally(ORDER.length + moves.length, tell)
  await Promise.all([
    ...ORDER.map(async (surface, i) => {
      const src = (small && pack.small?.[surface]) || pack.stills[surface].src
      const image = await still(src, signal, (got, of) => add(i, got, of))
      if (!signal.aborted) to.still(surface, image)
    }),
    ...moves.map(async (m, k) => {
      const i = ORDER.length + k
      try {
        const data = await reel((small && m.small) || m.src, AbortSignal.any([signal, film]), (got, of) => add(i, got, of))
        if (!signal.aborted) to.move(m, data)
      } catch {
        add(i, 0, 1)
      }
    }),
  ])
}

/** The living rests and the remaining moves, one after the other, once the page is open. */
export async function loadRest(pack: LucyPack, small: boolean, to: Receiver, have: ReadonlySet<string>, signal: AbortSignal): Promise<void> {
  if (!filmAllowed()) return
  const quiet = () => undefined
  const jobs: (() => Promise<void>)[] = []
  for (const surface of ORDER) {
    const l = pack.loops?.[surface]
    if (l) jobs.push(async () => to.loop(surface, await reel((small && l.small) || l.src, signal, quiet)))
  }
  for (const m of pack.moves ?? []) {
    if (!have.has(`${m.from}-${m.to}`)) jobs.push(async () => to.move(m, await reel((small && m.small) || m.src, signal, quiet)))
  }
  for (const job of jobs) {
    if (signal.aborted) return
    await job().catch(quiet)
  }
}

/** Footage needs a decoder we can steer, and a visitor who has not asked to save data. */
export function filmAllowed(): boolean {
  if (typeof navigator === 'undefined' || !reelsSupported()) return false
  return !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
}
