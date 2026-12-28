#!/usr/bin/env node
/**
 * Takes the pictures the inner pages open with (src/site/shots.ts) on the front page's own set.
 *
 *   node scripts/shoot.mjs                     every shot, both shapes, and the loose glass, into src/assets/shots
 *   ONLY=how,glass OUT=/tmp/x node scripts/shoot.mjs
 *
 * It starts a development server on PORT (5190), loads the stage as the front page does, lets it come to
 * rest and keeps what is on the canvas. The renderer is the software one, so any machine takes the same picture.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.PORT ?? 5190), base = `http://127.0.0.1:${port}/`
const out = resolve(process.env.OUT ?? join(site, 'src/assets/shots'))
const only = process.env.ONLY?.split(',')
const SIZES = [
  { shape: 'wide', w: Number(process.env.W ?? 2400), h: Math.round(Number(process.env.W ?? 2400) * 9 / 16), q: 0.84 },
  { shape: 'tall', w: Number(process.env.TW ?? 1080), h: Math.round(Number(process.env.TW ?? 1080) * 4 / 3), q: 0.82 },
  { shape: 'face', w: 720, h: 960, q: 0.82 },
]

const GLASS = [['heaven', 1], ['heaven', 3], ['heaven', 4], ['heaven', 5], ['heaven', 8], ['ultra', 2], ['ultra', 3], ['ultra', 4], ['ultra', 5]]

const up = async () => { try { return (await fetch(base)).ok } catch { return false } }
const server = (await up()) ? null : spawn(process.execPath, [join(dirname(createRequire(join(site, 'package.json')).resolve('vite/package.json')), 'bin/vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--open', 'false'], { cwd: site, stdio: 'ignore' })
for (let i = 0; i < 80 && !(await up()); i += 1) await new Promise((r) => setTimeout(r, 250))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  mkdirSync(out, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}#/nowhere`)
  for (const { shape, w, h, q } of SIZES) {
    const taken = await page.evaluate(async ({ shape, w, h, q, only }) => {
      const [{ Stage }, { PACK, loadStill }, { wordFaces }, { SHOTS, FACES }] = await Promise.all(['/src/front/stage/stage.ts', '/src/front/pack.ts', '/src/front/stage/word.ts', '/src/site/shots.ts'].map((m) => import(m)))
      await wordFaces()
      const canvas = document.createElement('canvas')
      const stage = new Stage(canvas, {}, 'high')
      stage.hush(true)
      // the stage saves pixels for a running picture; one that stands still may have all of them
      stage.sharp = 'yes'
      const to = { portrait: (s, i, x) => stage.setPortrait(s, i, x), glass: (s, t) => stage.setGlass(s, t), aura: (s, i) => stage.setAura(s, i), still: (s, i) => stage.setStill(s, PACK.stills[s], i) }
      const have = new Set(), pictures = []
      stage.resize(w, h, 1)
      for (const [id, shot] of Object.entries(shape === 'face' ? FACES : SHOTS)) {
        if (only && !only.includes(id)) continue
        const view = shot.view(w / h)
        await loadStill(PACK, shot.surface, false, !!view.eyes, to, have, new AbortController().signal)
        stage.frame(view, true)
        stage.go(shot.surface, shot.rung, 'instant')
        stage.pose()
        stage.pose()
        // on the exact size asked for, whatever the stage painted at
        const flat = Object.assign(document.createElement('canvas'), { width: w, height: h })
        flat.getContext('2d').drawImage(canvas, 0, 0, w, h)
        pictures.push([id, flat.toDataURL('image/webp', q), canvas.width])
      }
      stage.dispose()
      return pictures
    }, { shape, w, h, q, only })
    for (const [id, url, painted] of taken) {
      const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
      writeFileSync(join(out, `${id}-${shape}.webp`), data)
      console.log(`${id}-${shape}`.padEnd(16), `${w}x${h}`, `painted ${painted}`, `${Math.round(data.length / 1024)} KB`)
    }
  }
  // the loose glass: the approved shards of the old document page, no larger than two device pixels need
  if (!only || only.includes('glass')) {
    const cut = await page.evaluate(async (list) => Promise.all(list.map(async ([name, src]) => {
      const img = Object.assign(new Image(), { src })
      await img.decode()
      const h = 480, w = Math.round(h * img.naturalWidth / img.naturalHeight)
      const small = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const pen = small.getContext('2d')
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(img, 0, 0, w, h)
      return [name, small.toDataURL('image/webp', 0.8)]
    })), GLASS.map(([state, n]) => [`glass-${state}-${n}`, `/src/assets/lucy/refractions/${state}/shard-0${n}.webp`]))
    for (const [name, url] of cut) {
      const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
      writeFileSync(join(out, `${name}.webp`), data)
      console.log(name.padEnd(16), `${Math.round(data.length / 1024)} KB`)
    }
  }
} finally {
  await browser.close()
  server?.kill()
}
