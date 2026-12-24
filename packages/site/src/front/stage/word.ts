/** Paints the monumental word once and hands it to the stage as a one-channel picture. */

export interface WordArt {
  canvas: HTMLCanvasElement
  /** width / height */
  ratio: number
}

/**
 * `skill` is knocked out of the letters in the brand's handwritten face, so
 * SKILL HEAVEN stays one mark: dark where it crosses a letter, lit where it crosses the gap.
 */
export function paintWord(word: string, skill = false, width = 2048): WordArt {
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')!
  c.font = '400 400px Anton, "Arial Narrow", sans-serif'
  const m = c.measureText(word)
  const px = (400 * (width - 24)) / Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)
  const up = (m.actualBoundingBoxAscent * px) / 400
  const down = (m.actualBoundingBoxDescent * px) / 400
  canvas.width = width
  canvas.height = Math.ceil(up + down + 24)
  c.font = `400 ${px}px Anton, "Arial Narrow", sans-serif`
  c.fillStyle = '#fff'
  c.fillText(word, 12 + (m.actualBoundingBoxLeft * px) / 400, 12 + up)
  if (skill) {
    c.save()
    c.globalCompositeOperation = 'xor'
    const s = Math.min(canvas.height * 0.34, width * 0.13)
    c.font = `700 ${s}px Kalam, cursive`
    c.textAlign = 'center'
    c.translate(width * 0.26, canvas.height * 0.64)
    c.rotate(-0.05)
    c.fillText('SKILL', 0, 0)
    c.restore()
  }
  return { canvas, ratio: canvas.width / canvas.height }
}

/** The faces the stage paints with. Text drawn before they load would freeze in a fallback face. */
export async function wordFaces(): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.all([
    document.fonts.load('400 64px Anton', 'HEAVEN'),
    document.fonts.load('700 64px Kalam', 'SKILL'),
    document.fonts.load('500 32px "JetBrains Mono"', '/summon'),
  ]).catch(() => undefined)
}
