import type { GL } from './gl'

/**
 * Footage that can run forwards, backwards and round, and turn on any frame.
 *
 * A reel is one H.264 stream cut into short groups of frames, wrapped by
 * scripts/pack-reel.py: a small header, then the samples back to back. Only
 * the group under the playhead and the next one in the direction of travel are
 * decoded; the rest stays compressed. Colour sits above its matte in each
 * picture, because no phone browser agrees on video with transparency.
 *
 * The caller always has a still to fall back on, so nothing here blocks: when a
 * frame is not ready the nearest one is returned, and when decoding is not
 * possible at all the reel says so once and is never asked again. A decoder that
 * cannot keep up is asked for less: one picture of each group instead of five.
 */

export interface ReelHeader {
  codec: string
  /** size of the whole picture, colour and matte together */
  w: number
  h: number
  fps: number
  /** frames, and frames per group */
  n: number
  gop: number
  /** decoder description, base64 */
  desc: string | null
  sizes: readonly number[]
  /** share of the height that is colour; the matte fills the rest, scaled to these shares */
  split: number
  matte: readonly [number, number]
}

export interface ReelData extends ReelHeader {
  samples: Uint8Array[]
}

const MAGIC = 0x314b5046 // "FPK1"

export function parseReel(bytes: ArrayBuffer): ReelData {
  const view = new DataView(bytes)
  if (view.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new Error('not a reel')
  const size = view.getUint32(4, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, size))) as Partial<ReelHeader> & ReelHeader
  let at = 8 + size
  const samples = head.sizes.map((s) => {
    const part = new Uint8Array(bytes, at, s)
    at += s
    return part
  })
  if (at > bytes.byteLength || samples.length !== head.n) throw new Error('reel is cut short')
  return { ...head, split: head.split ?? 0.5, matte: head.matte ?? [1, 0.5], samples }
}

/** The groups worth having decoded: under the playhead, then ahead of it. `soon` is a frame it is about to jump to. */
export function groupsWanted(frame: number, dir: 1 | -1, head: Pick<ReelHeader, 'n' | 'gop'>, soon = frame): number[] {
  const count = Math.ceil(head.n / head.gop)
  const here = Math.floor(frame / head.gop)
  const out = [here]
  for (const g of [Math.floor(soon / head.gop), here + dir]) if (g >= 0 && g < count && !out.includes(g)) out.push(g)
  return out
}

export function reelsSupported(): boolean {
  return typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined'
}

/** Asks the browser whether it plays this kind of footage, before any of it is downloaded. */
export async function decodes(kind: { codec: string; w: number; h: number }): Promise<boolean> {
  if (!reelsSupported()) return false
  try {
    return !!(await VideoDecoder.isConfigSupported({ codec: kind.codec, codedWidth: kind.w, codedHeight: kind.h })).supported
  } catch {
    return false
  }
}

export class Reel {
  dead = false
  /** whether the last picture handed out was the very frame that was asked for */
  exact = false
  private decoder: VideoDecoder | null = null
  private ready = new Map<number, WebGLTexture>()
  private spare: WebGLTexture[] = []
  private pending = new Set<number>()
  private want: number[] = []
  private shown = -1
  private at = 0
  /** how often the decoder fell behind; from the second time on it only gets the first picture of each group */
  private behind = 0
  /** decoders that closed with an error since the last picture came out of one */
  private refused = 0

  constructor(private gl: GL, readonly data: ReelData) {}

  get frames(): number {
    return this.data.n
  }

  /** The number of the picture handed out last, which may lag behind the one asked for on a slow machine. */
  get showing(): number {
    return this.shown
  }

  private open(): VideoDecoder | null {
    this.pending.clear()
    try {
      const d: VideoDecoder = new VideoDecoder({
        output: (f) => (d === this.decoder ? this.keep(f) : f.close()),
        // a browser may close an idle decoder at any time, and seek() opens another; one that keeps refusing is not asked for ever
        error: () => {
          if (d !== this.decoder) return
          this.pending.clear()
          if (++this.refused > 2) this.dead = true
        },
      })
      const { codec, w, h, desc } = this.data
      d.configure({
        codec,
        codedWidth: w,
        codedHeight: h,
        optimizeForLatency: true,
        ...(desc ? { description: Uint8Array.from(atob(desc), (c) => c.charCodeAt(0)) } : {}),
      })
      this.decoder = d
      return d
    } catch {
      this.dead = true
      return null
    }
  }

  private keep(f: VideoFrame): void {
    this.refused = 0
    try {
      this.take(f)
    } finally {
      // at once, whatever happens: a held frame stalls a hardware decoder
      f.close()
    }
  }

  private take(f: VideoFrame): void {
    const { gl } = this
    const i = Math.round((f.timestamp * this.data.fps) / 1e6)
    // a late picture is still better than the one on screen when it is nearer to the playhead
    const near = this.shown < 0 || Math.abs(i - this.at) < Math.abs(this.shown - this.at)
    if (!this.ready.has(i) && (near || this.want.includes(Math.floor(i / this.data.gop))) && !gl.isContextLost()) {
      let t = this.spare.pop()
      if (t) gl.bindTexture(gl.TEXTURE_2D, t)
      else {
        t = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.data.w, this.data.h)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, f)
      this.ready.set(i, t)
    }
  }

  private decode(group: number): void {
    const { gop, n, fps, samples } = this.data
    const from = group * gop
    const to = this.thin ? from + 1 : Math.min(n, from + gop)
    if (this.pending.has(group)) return
    let whole = true
    for (let i = from; i < to; i++) if (!this.ready.has(i)) whole = false
    if (whole) return
    const d = this.decoder && this.decoder.state !== 'closed' ? this.decoder : this.open()
    if (!d) return
    this.pending.add(group)
    try {
      for (let i = from; i < to; i++) {
        d.decode(new EncodedVideoChunk({ type: i === from ? 'key' : 'delta', timestamp: Math.round((i * 1e6) / fps), data: samples[i]! as BufferSource }))
      }
      // work that was dropped reports back later; by then the same group may have been asked for again
      const over = () => d === this.decoder && this.pending.delete(group)
      d.flush().then(over, over)
    } catch {
      this.pending.delete(group)
    }
  }

  private get thin(): boolean {
    return this.behind > 1
  }

  /** The texture closest to `frame`, or null while nothing is decoded yet. `soon` names the frame a jump is about to lead to. */
  seek(frame: number, dir: 1 | -1 = 1, soon?: number): WebGLTexture | null {
    if (this.dead) return null
    const { gop, n } = this.data
    const at = (this.at = Math.max(0, Math.min(n - 1, Math.round(frame))))
    const next = groupsWanted(at, dir, this.data, soon)
    this.want = next
    const d = this.decoder
    const jumped = !this.pending.has(next[0]!) && !!d && d.decodeQueueSize > gop
    const slow = !!d && d.decodeQueueSize > gop * 2.5
    if (d && d.state === 'configured' && !this.ready.has(at) && (jumped || slow)) {
      // the playhead is somewhere else by now: drop work nobody will see
      if (slow && !jumped) this.behind += 1
      this.decoder = null
      d.close()
      this.open()
    }
    for (const [i, t] of this.ready) {
      if (i !== this.shown && !next.includes(Math.floor(i / gop))) {
        this.spare.push(t)
        this.ready.delete(i)
      }
    }
    for (const g of next) this.decode(g)
    let best = -1
    for (const i of this.ready.keys()) if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i
    if (best < 0 || Math.abs(best - at) > gop * (this.thin ? 4 : 2)) {
      this.exact = false
      return null
    }
    this.shown = best
    this.exact = best === at
    return this.ready.get(best) ?? null
  }

  /** Decodes the first pictures ahead of time, so a move starts on the frame it is asked for. */
  warm(frame = 0, dir: 1 | -1 = 1): void {
    if (!this.dead) this.seek(frame, dir)
  }

  /** Lets go of the decoder and the pictures; the compressed samples stay. */
  rest(): void {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    this.decoder = null
    this.pending.clear()
    this.want = []
    this.shown = -1
    this.behind = 0
    for (const t of [...this.ready.values(), ...this.spare]) this.gl.deleteTexture(t)
    this.ready.clear()
    this.spare = []
  }

  /** After a lost graphics context the textures are gone; forget them without touching the context. */
  forget(gl: GL): void {
    this.gl = gl
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    this.decoder = null
    this.pending.clear()
    this.ready.clear()
    this.spare = []
    this.shown = -1
  }
}
