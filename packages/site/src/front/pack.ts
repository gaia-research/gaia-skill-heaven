import type { SurfaceId } from '../product'
import { PACK_V5 } from './packV5'
import { GlassTrack, openTrack } from './stage/take'
import type { Lighter, LucyPack } from './stage/types'

/**
 * Which Lucy the page shows: the paintings in `pack-v6/`. Without that folder
 * the glob is empty and the v5 masters take their place; nothing else in the
 * page knows the difference. A film joins the pack as `trailer`, and brings its
 * button with it.
 */
const found = import.meta.glob<{ default: LucyPack }>('./pack-v6/index.ts', { eager: true })

export const PACK: LucyPack = Object.values(found)[0]?.default ?? PACK_V5

export interface Progress {
  have: number
  total: number
}

/** Heaven first: it is the state the page opens in and the one a skip needs. */
const ORDER: readonly SurfaceId[] = ['heaven', 'zero', 'hell', 'ultra']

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

export interface Receiver {
  still(surface: SurfaceId, image: HTMLImageElement): void
  relief(surface: SurfaceId, image: HTMLImageElement): void
  flow(surface: SurfaceId, image: HTMLImageElement): void
  lids(surface: SurfaceId, image: HTMLImageElement): void
  /** the light that rises from her blades, and which part of the painting her arms are */
  aura(surface: SurfaceId, image: HTMLImageElement): void
  limbs(surface: SurfaceId, image: HTMLImageElement): void
  /** her eyes, close, as one painting */
  portrait(surface: SurfaceId, image: HTMLImageElement, x?: number): void
  glass(surface: SurfaceId, track: GlassTrack): void
}

/**
 * Everything the page stands on: her four paintings, the small pictures that
 * let them move, and the drawn glass behind them. No footage. Each picture is
 * handed over the moment it is decoded, so a visitor who skips sees her as
 * early as the network allows. All four are here before the page opens, or a
 * quick cut would open onto nothing. Rejects on the first painting that cannot
 * be had; without one of the others she only holds still or stands without wings.
 */
export async function loadPage(pack: LucyPack, small: boolean, to: Receiver, tell: (p: Progress) => void, signal: AbortSignal): Promise<void> {
  const shapes = ORDER.flatMap((s) => (['relief', 'flow', 'lids', 'aura', 'limbs'] as const).filter((k) => pack.stills[s][k]).map((k) => [s, k] as const))
  const wings = ORDER.filter((s) => pack.wings?.[s])
  const files: Lighter[] = [
    ...ORDER.map((s) => (small && pack.small?.[s]) || pack.stills[s]),
    ...shapes.map(([s, k]) => pack.stills[s][k]!),
    ...wings.map((s) => pack.wings![s]!),
  ]
  const add = tally(files.map((f) => f.bytes), tell)
  add(0, 0)
  /** a file the page can do without: the line still has to reach its end */
  const extra = async (i: number, run: (src: string, got: (n: number) => void) => Promise<void>) => {
    await run(files[i]!.src, (got) => add(i, got)).catch(() => add(i, files[i]!.bytes))
  }
  await Promise.all([
    ...ORDER.map((surface, i) => picture(surface, files[i]!.src, to, signal, (got) => add(i, got))),
    ...shapes.map(([surface, kind], k) => extra(ORDER.length + k, async (src, got) => {
      const image = await still(src, signal, got)
      if (!signal.aborted) to[kind](surface, image)
    })),
    ...wings.map((surface, k) => extra(ORDER.length + shapes.length + k, async (src, got) => {
      const track = await openTrack(await bytes(src, signal, got))
      if (!signal.aborted) to.glass(surface, new GlassTrack(track))
    })),
  ])
}

/** A scene further down rests on her eyes. */
export async function loadEyes(pack: LucyPack, surface: SurfaceId, to: Receiver, have: Set<string>, signal: AbortSignal): Promise<void> {
  const key = `eye-${surface}`
  const p = pack.stills[surface].eyes
  if (!p || have.has(key)) return
  have.add(key)
  await still(p.src, signal, () => undefined).then((image) => to.portrait(surface, image, p.x), () => have.delete(key))
}

/** Less motion: what one state needs to be seen standing still, and nothing else. Her eyes only where a scene rests on them. */
export async function loadStill(pack: LucyPack, surface: SurfaceId, small: boolean, eyes: boolean, to: Receiver, have: Set<string>, signal: AbortSignal): Promise<void> {
  const quiet = () => undefined
  const once = async (key: string, run: () => Promise<void>) => {
    if (have.has(key)) return
    have.add(key)
    await run().catch(() => have.delete(key))
  }
  const { src, eyes: close, aura } = pack.stills[surface]
  const glass = pack.wings?.[surface]
  await Promise.all([
    once(surface, () => picture(surface, (small && pack.small?.[surface]?.src) || src, to, signal, quiet)),
    glass && once(`glass-${surface}`, async () => to.glass(surface, new GlassTrack(await openTrack(await bytes(glass.src, signal, quiet))))),
    aura && once(`aura-${surface}`, async () => to.aura(surface, await still(aura.src, signal, quiet))),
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
