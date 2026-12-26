// Browser checks for the front page (#329) against the BUILT site.
//
//   npm -w @gaia-skill-heaven/site run build
//   npm -w @gaia-skill-heaven/site run e2e:front
//
// Serves dist/ with `vite preview` and drives headless Chromium through
// Playwright: the loading screen, Skip and Try again, slow and failed files, the
// first cut and taking over from it, the cinematic on request, keyboard, touch, rapid reversals, scrolling
// through the scenes, reduced motion, no WebGL, a lost graphics context, a hidden
// tab, browser bars and rotation, going through the door and back.
//
// Playwright is NOT a dependency of this repo. It is resolved from the
// environment: PLAYWRIGHT_MODULE, a normal install, or the global npm root.
//
// All of it is headless EMULATION with a software renderer. Its timings say
// nothing about a phone, and it is not real-device acceptance.
//
// Env: PORT (default 4180), OUT=path for a JSON report, ONLY=text to run matching groups.
import { spawn, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT || 4180)
const BASE = `http://127.0.0.1:${PORT}/`
const PHONE = { width: 390, height: 844 }
const DESK = { width: 1440, height: 900 }

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  const tries = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core']
  try {
    tries.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'))
  } catch {}
  for (const t of tries.filter(Boolean)) {
    try {
      return require(t)
    } catch {}
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_MODULE or install it outside the repo.')
}

const results = []
let failed = 0
let group = ''
const ok = (name, cond, detail) => {
  results.push({ group, name, pass: !!cond, detail })
  if (!cond) failed++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${group}: ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}
const note = (name, detail) => {
  results.push({ group, name, note: detail })
  console.log(`NOTE  ${group}: ${name}  ${JSON.stringify(detail)}`)
}

async function serve() {
  const child = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: SITE, stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(BASE)).ok) return child
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  child.kill()
  throw new Error('vite preview did not start; run the site build first')
}

const { chromium } = loadPlaywright()
const server = await serve()
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

/** Opens the page and records every request and error. */
async function visit({ size = DESK, touch = false, reduced = false, before, route, path = '' } = {}) {
  const context = await browser.newContext({
    viewport: size,
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  const asked = []
  const errors = []
  const arrived = []
  page.on('request', (r) => asked.push(r.url().replace(BASE, '')))
  page.on('requestfinished', (r) => arrived.push(r.url().replace(BASE, '')))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window)
    window.__raf = 0
    window.requestAnimationFrame = (cb) => {
      window.__raf++
      return raf(cb)
    }
  })
  if (before) await page.addInitScript(before)
  if (route) await route(page)
  await page.goto(BASE + path)
  const root = page.locator('.fall')
  const state = () => root.evaluate((e) => ({ ...e.dataset, rung: e.querySelector('[role=radio][aria-checked=true]')?.textContent }))
  const until = (want, timeout = 60_000) =>
    page.waitForFunction((w) => {
      const e = document.querySelector('.fall')
      if (!e) return false
      const s = { ...e.dataset, rung: e.querySelector('[role=radio][aria-checked=true]')?.textContent }
      return Object.entries(w).every(([k, v]) => s[k] === v)
    }, want, { timeout })
  const rung = (name) => page.getByRole('radio', { name: new RegExp(`^${name}:`) })
  /** Straight to the cover, the way a visitor in a hurry does it. */
  const enter = async () => {
    for (let i = 0; i < 400; i++) {
      const s = await state().catch(() => null)
      if (s?.phase === 'open') return
      await page.keyboard.press('Escape')
      await page.waitForTimeout(100)
    }
    throw new Error('the page never opened')
  }
  return { page, context, asked, arrived, errors, state, until, rung, enter, close: () => context.close() }
}

const heavy = (list) => list.filter((u) => /\.(fpk|riv|wasm|mp4|webm)(\?|$)/.test(u))
/** What is played. The drawn glass of a state is a small file of lines, not footage. */
const played = (list) => heavy(list).filter((u) => !/\/glass-(zero|heaven|hell|ultra)\b/.test(u))
const pictures = (list) => list.filter((u) => /assets\/(lucy-)?(zero|heaven|hell|ultra)[^/]*\.webp/.test(u))

const groups = {
  async 'loading screen'() {
    const t0 = Date.now()
    const v = await visit({
      // one picture after the other, so there is a while to look at it
      route: (page) => {
        let n = 0
        return page.route('**/lucy-*.webp', async (r) => {
          await new Promise((d) => setTimeout(d, 1500 * ++n))
          await r.continue()
        })
      },
    })
    await v.page.waitForSelector('.gate')
    note('first shown after (ms)', Date.now() - t0)
    ok('the page behind it cannot be reached', await v.page.locator('.fall').evaluate((e) => e.hasAttribute('inert') && e.getAttribute('aria-hidden') === 'true'))
    await v.page.keyboard.press('Tab')
    ok('Skip is the first stop of the keyboard', await v.page.evaluate(() => document.activeElement?.textContent) === 'Skip, enter now')
    const first = await v.page.locator('.gate__read > p').textContent()
    const total = / of (\d+\.\d) MB$/.exec(first ?? '')?.[1]
    ok('it names the total from the first look', Number(total) > 1, first)
    const read = await v.page.waitForFunction(() => /^(?!0\.0)\d+\.\d of \d+\.\d MB/.exec(document.querySelector('.gate__read > p')?.textContent ?? '')?.[0])
    const later = await read.jsonValue()
    ok('then it counts real bytes, towards the same total', later.endsWith(` of ${total} MB`), later)
    ok('and says so once instead of reading out every number', (await v.page.locator('.gate__read [role=status]').textContent()) === 'Loading the page.' && (await v.page.locator('.gate__read > p').getAttribute('aria-hidden')) === 'true')
    await v.page.mouse.move(700, 450)
    for (let i = 0; i < 4; i++) await v.page.mouse.wheel(0, 600)
    await v.page.keyboard.press('PageDown')
    await v.page.waitForTimeout(300)
    ok('nothing scrolls behind it', (await v.page.evaluate(() => scrollY)) === 0, await v.page.evaluate(() => scrollY))
    await v.until({ phase: 'open' })
    ok('it leaves by itself and the page is open', (await v.page.locator('.gate').count()) === 0 && await v.page.getByRole('heading', { level: 1 }).isVisible())
    ok('from the top of the page', (await v.page.evaluate(() => scrollY)) === 0)
    await v.until({ world: 'heaven' })
    ok('one quick cut brings her to the cover, at rung low', (await v.state()).rung === 'low')
    await v.page.waitForTimeout(2500)
    ok('no footage was asked for', played(v.asked).length === 0, played(v.asked))
    note('visit until operable (ms, software renderer)', Date.now() - t0)
    ok('no errors', v.errors.length === 0, v.errors)
    await v.close()
  },

  async 'skip'() {
    const v = await visit({
      route: (page) => page.route(/\.(webp|fpk)(\?|$)/, async (r) => {
        await new Promise((d) => setTimeout(d, 2500))
        await r.continue().catch(() => undefined)
      }),
    })
    await v.page.locator('.gate__skip').click()
    await v.until({ phase: 'open', world: 'heaven' })
    ok('opens the page while files are still on their way', true)
    await v.page.waitForTimeout(3500)
    ok('and no footage or second character is asked for', played(v.asked).length === 0, played(v.asked))
    await v.rung('ultra').click()
    await v.until({ world: 'ultra', rung: 'ultra' })
    ok('the states still work, cut between stills', true)
    ok('each picture is asked for once', new Set(pictures(v.asked)).size === pictures(v.asked).length, pictures(v.asked))
    await v.close()
  },

  async 'failed files'() {
    let broken = true
    const v = await visit({ route: (page) => page.route('**/*.webp', (r) => (broken ? r.abort() : r.continue())) })
    await v.page.waitForSelector('.gate[data-gate=failed]')
    ok('says what happened and offers both ways on', /did not load/.test(await v.page.locator('.gate__read').textContent()) && (await v.page.locator('.gate__skip').count()) === 1)
    broken = false
    await v.page.getByRole('button', { name: 'Try again' }).click()
    await v.until({ phase: 'open', world: 'heaven' })
    ok('Try again loads it and opens the page', true)
    await v.close()

    const w = await visit({ route: (page) => page.route('**/*.webp', (r) => r.abort()) })
    await w.page.waitForSelector('.gate[data-gate=failed]')
    await w.page.locator('.gate__skip').click()
    await w.until({ phase: 'open' })
    await w.rung('high').click()
    await w.until({ world: 'hell', rung: 'high' })
    ok('without any picture the page is still a page', await w.page.getByRole('heading', { level: 1 }).isVisible())
    ok('no errors reach the visitor', w.errors.length === 0, w.errors)
    await w.close()

    // her picture fails only after the visitor has skipped
    let late = 0
    const y = await visit({ route: (page) => page.route(/lucy-heaven[^/]*\.webp/, async (r) => {
      if (/-(relief|flow|lids|eyes)\b/.test(r.request().url()) || late++ > 0) return r.continue()
      await new Promise((d) => setTimeout(d, 3000))
      await r.abort()
    }) })
    await y.page.locator('.gate__skip').click()
    await y.until({ phase: 'open' })
    await y.page.waitForTimeout(5000)
    ok('one that fails after Skip is asked for again by itself', late === 2, late)
    await y.close()

    // one picture is lost, the visitor skips, and later comes to the state that needs it
    let lost = 0
    const x = await visit({ route: (page) => page.route(/lucy-hell[^/]*\.webp/, (r) => (/-(relief|flow|lids|eyes)\b/.test(r.request().url()) || lost++ > 0 ? r.continue() : r.abort())) })
    await x.page.waitForSelector('.gate[data-gate=failed]')
    await x.page.locator('.gate__skip').click()
    await x.until({ phase: 'open' })
    await x.rung('high').click()
    await x.until({ world: 'hell' })
    await x.page.waitForTimeout(1500)
    ok('a lost picture is asked for again where it is needed', lost === 2, lost)
    await x.close()
  },

  async 'missing code'() {
    const loads = (v) => v.asked.filter((u) => u === '' || u.startsWith('?') || u === 'index.html').length
    const v = await visit({ route: (page) => page.route(/assets\/Front-[^/]*\.js/, (r) => r.abort()) })
    await v.page.waitForSelector('.astray', { timeout: 20_000 })
    ok('says so, with a way on, after one fresh load of the site', loads(v) === 2 && (await v.page.getByRole('button', { name: 'Load it again' }).isVisible()), loads(v))
    await v.close()
    let gone = true
    const w = await visit({ route: (page) => page.route(/assets\/Landing-[^/]*\.js/, (r) => (gone ? r.abort() : r.continue())) })
    await w.enter()
    await w.page.evaluate(() => (location.hash = '#/landing'))
    await w.page.waitForSelector('.astray', { timeout: 20_000 })
    ok('the document too', true)
    await w.page.evaluate(() => (location.hash = '#/start'))
    await w.page.waitForFunction(() => !document.querySelector('.astray'))
    ok('and the rest of the site is still there', (await w.page.locator('#root').innerText()).length > 200)
    gone = false
    await w.page.evaluate(() => (location.hash = '#/landing'))
    await w.page.getByRole('button', { name: 'Load it again' }).click()
    await w.page.waitForSelector('.how-run')
    ok('loading again brings it', (await w.page.evaluate(() => location.hash)) === '#/how')
    await w.close()
  },

  async 'the first cut'() {
    // every world she is in from the first one on, and the pictures drawn while she was in it
    const before = () => {
      window.__worlds = []
      window.addEventListener('DOMContentLoaded', () => {
        const watch = () => {
          const e = document.querySelector('.fall[data-phase=open]')
          const last = window.__worlds.at(-1)
          if (e && last?.world === e.dataset.world) last.drawn++
          else if (e) window.__worlds.push({ world: e.dataset.world, drawn: 0 })
          setTimeout(() => requestAnimationFrame(watch))
        }
        watch()
      })
    }
    for (const [name, act, want] of [
      ['nothing', () => undefined, { world: 'heaven', rung: 'low' }],
      ['a rung', (v) => v.rung('ultra').click(), { world: 'ultra', rung: 'ultra' }],
      ['a jump further down', (v) => v.page.evaluate(() => document.getElementById('explore').scrollIntoView({ behavior: 'instant' })), { world: 'hell', at: 'explore' }],
      ['less motion', (v) => v.page.emulateMedia({ reducedMotion: 'reduce' }), { world: 'heaven', rung: 'low', mode: 'still' }],
    ]) {
      const v = await visit({ before })
      await v.until({ phase: 'open' })
      await act(v)
      await v.until(want)
      await v.page.waitForTimeout(2500)
      const s = await v.state()
      const seen = await v.page.evaluate(() => window.__worlds)
      const way = seen.map((w) => w.world).join(' ')
      ok(`${name}: straight from Zero to where she should be`, way === `zero ${want.world}` && Object.entries(want).every(([k, w]) => s[k] === w), { way, rung: s.rung })
      // the stage never goes on by more than 0.05 s a picture, so 0.6 s are twelve pictures or more on any machine
      if (name === 'nothing') ok('she sits in Zero for a breath first', seen[0].drawn >= 12, seen)
      await v.close()
    }
  },

  async 'the cinematic'() {
    const v = await visit()
    await v.enter()
    await v.until({ world: 'heaven' })
    const button = v.page.getByRole('button', { name: 'Play the cinematic' })
    if (!(await button.count())) {
      note('no film in this build, and no button for one', true)
      await v.close()
      return
    }
    await v.page.waitForTimeout(2500)
    ok('nothing of it is fetched before it is asked for', played(v.asked).length === 0, played(v.asked))
    await v.rung('max').click()
    await v.until({ world: 'hell' })
    await button.click()
    await v.page.waitForSelector('dialog.film[open] video')
    await v.page.waitForTimeout(600)
    ok('the button fetches one film and nothing else', new Set(played(v.asked)).size === 1 && /trailer-wide/.test(played(v.asked)[0]), played(v.asked))
    await v.page.keyboard.press('Escape')
    await v.page.waitForSelector('dialog.film', { state: 'detached' })
    const s = await v.state()
    ok('Escape leads back to the state she was left in', s.world === 'hell' && s.rung === 'max', s)
    ok('and the keyboard is back on the button', await button.evaluate((e) => e === document.activeElement))
    ok('no errors', v.errors.length === 0, v.errors)
    await v.close()
    const m = await visit({ size: PHONE, touch: true })
    await m.enter()
    await m.page.getByRole('button', { name: 'Play the cinematic' }).tap()
    await m.page.waitForSelector('dialog.film[open] video')
    await m.page.waitForTimeout(600)
    ok('an upright screen gets the upright film', /trailer-tall/.test(played(m.asked).join()), played(m.asked))
    await m.close()
  },

  async 'the line'() {
    const v = await visit()
    await v.enter()
    const names = await v.page.getByRole('radio').allTextContents()
    ok('has seven rungs in order', names.join(' ') === 'zero low med high xhigh max ultra', names)
    await v.rung('low').focus()
    const walked = []
    for (let i = 0; i < 5; i++) {
      await v.page.keyboard.press('ArrowRight')
      walked.push((await v.state()).rung)
    }
    ok('arrow keys walk it', walked.join(' ') === 'med high xhigh max ultra', walked)
    await v.page.keyboard.press('Home')
    await v.until({ rung: 'zero', world: 'zero' })
    await v.page.keyboard.press('End')
    await v.until({ rung: 'ultra', world: 'ultra' })
    ok('Home and End reach both ends', true)
    ok('it comes before everything it changes, for the keyboard too', await v.page.evaluate(() => {
      const line = document.querySelector('[role=radio]')
      return !!(line.compareDocumentPosition(document.querySelector('main')) & Node.DOCUMENT_POSITION_FOLLOWING)
    }))

    const sword = await v.page.evaluate(() => {
      const shown = (q) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).opacity !== '0').length
      return { painted: shown('.dock .line__blade'), drawn: shown('.dock .drawn__sword') }
    })
    ok('one sword lies on it: her painted one, or the drawn one where her pictures are missing', sword.painted + sword.drawn === 1, sword)

    const order = ['zero', 'max', 'low', 'ultra', 'zero', 'med', 'high', 'low', 'ultra', 'max', 'zero', 'high']
    await v.page.evaluate((list) => {
      const all = [...document.querySelectorAll('[role=radio]')]
      list.forEach((n, i) => setTimeout(() => all.find((b) => b.textContent === n).click(), i * 45))
    }, order)
    await v.page.waitForTimeout(700)
    await v.until({ rung: 'high', world: 'hell' })
    await v.page.waitForTimeout(2500)
    const s = await v.state()
    ok('twelve reversals in half a second end on the last one', s.rung === 'high' && s.world === 'hell', s)
    ok('no errors', v.errors.length === 0, v.errors)
    await v.close()
  },

  async 'the fall'() {
    const v = await visit()
    await v.enter()
    const seen = []
    for (const id of ['summon', 'converge', 'explore', 'ultra', 'zero', 'door']) {
      await v.page.evaluate((i) => {
        const r = document.getElementById(i).getBoundingClientRect()
        window.scrollTo(0, window.scrollY + r.top + r.height * 0.4 - innerHeight * 0.5)
      }, id)
      await v.until({ at: id })
      await v.page.waitForTimeout(1500)
      seen.push(`${id}:${(await v.state()).world}`)
    }
    ok('each scene brings its world', seen.join(' ') === 'summon:heaven converge:heaven explore:hell ultra:ultra zero:zero door:zero', seen)
    await v.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await v.until({ at: 'end', world: 'heaven', rung: 'low' }, 20_000)
    ok('behind the door the page ends in the open sky, with its links', (await v.page.locator('#end nav a').count()) >= 5)
    await v.rung('xhigh').click()
    await v.until({ at: 'explore', rung: 'xhigh', world: 'hell' }, 20_000)
    ok('a rung picked on the way down goes to its depth', true)
    await v.page.evaluate(() => {
      const r = document.getElementById('converge').getBoundingClientRect()
      window.scrollTo(0, window.scrollY + r.top + r.height * 0.25 - innerHeight * 0.5)
    })
    await v.until({ at: 'converge', rung: 'low' })
    await v.rung('low').focus()
    for (let i = 0; i < 3; i++) {
      await v.page.keyboard.press('ArrowRight')
      await v.page.waitForTimeout(60)
    }
    await v.until({ at: 'explore', rung: 'xhigh' }, 20_000)
    ok('three quick presses are three rungs, although the page is still on its way', (await v.page.evaluate(() => document.activeElement?.textContent)) === 'xhigh')
    ok('one stage and no other character on the page', (await v.page.locator('canvas').count()) === 1 && (await v.page.locator('.lucy-rive, .vha-lucy').count()) === 0)
    await v.page.evaluate(() => window.scrollTo(0, 0))
    await v.until({ at: 'cover' })
    await v.page.getByRole('button', { name: 'Summon it' }).click()
    ok('the proof answers', await v.page.getByRole('button', { name: 'End the session' }).isVisible())
    await v.close()
  },

  async 'from one scene to the next'() {
    for (const [name, how] of [['wide', {}], ['phone', { size: PHONE, touch: true }]]) {
      const v = await visit(how)
      await v.enter()
      const [end, high] = await v.page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, innerHeight])
      const wrong = []
      for (let y = 0; y <= end; y += high * 0.17) {
        await v.page.evaluate((to) => window.scrollTo({ top: to, behavior: 'instant' }), y)
        // what is on the screen although its picture is not, and what is missing although it is; a cut takes a moment
        const strays = () => v.page.evaluate(() => {
          const at = document.querySelector('.fall').dataset.at
          return [...document.querySelectorAll('.fall [data-scene] :is([data-flip], .tools)')].filter((e) => {
            const r = e.getBoundingClientRect()
            if (r.bottom < 0 || r.top > innerHeight) return false
            const seen = Number(getComputedStyle(e).opacity)
            return e.closest('[data-scene]').id === at ? seen < 0.95 : seen > 0.05
          }).map((e) => `${Math.round(scrollY)} at ${at}: ${e.closest('[data-scene]').id}`)
        })
        let left = []
        for (let i = 0; i < 24; i++) {
          await v.page.waitForTimeout(130)
          left = await strays()
          if (!left.length) break
        }
        wrong.push(...left)
      }
      ok(`${name}: every text comes and goes with its picture`, wrong.length === 0, wrong.slice(0, 6))
      await v.close()
    }
  },

  async 'a stroke across her'() {
    const v = await visit()
    await v.enter()
    const { width: w, height: h } = v.page.viewportSize()
    const drag = async (x0, y0, x1, y1) => {
      await v.page.mouse.move(w * x0, h * y0)
      await v.page.mouse.down()
      await v.page.mouse.move(w * x1, h * y1, { steps: 8 })
      await v.page.mouse.up()
    }
    await drag(0.45, 0.25, 0.75, 0.4)
    await v.until({ world: 'hell' })
    ok('to the right opens the next world', (await v.rung('high').getAttribute('aria-checked')) === 'true')
    await v.page.waitForTimeout(400)
    await drag(0.75, 0.4, 0.45, 0.25)
    await v.until({ world: 'heaven' })
    ok('to the left goes back', (await v.rung('low').getAttribute('aria-checked')) === 'true')
    await drag(0.5, 0.3, 0.53, 0.31)
    await v.page.waitForTimeout(300)
    ok('a short one changes nothing', (await v.rung('low').getAttribute('aria-checked')) === 'true')
    await v.page.locator('#promise').scrollIntoViewIfNeeded()
    const box = await v.page.locator('#promise').boundingBox()
    await v.page.mouse.move(box.x + 6, box.y + box.height * 0.3)
    await v.page.mouse.down()
    await v.page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 6 })
    await v.page.mouse.up()
    ok('text can still be selected', (await v.page.evaluate(() => String(getSelection()))).length > 3 && (await v.rung('low').getAttribute('aria-checked')) === 'true')
    await v.close()
    const m = await visit({ size: PHONE, touch: true })
    await m.enter()
    const c = await m.page.context().newCDPSession(m.page)
    const touch = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const swipe = async (x0, y0, x1, y1) => {
      await touch('touchStart', x0, y0)
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10)
        await m.page.waitForTimeout(16)
      }
      await touch('touchEnd')
    }
    await swipe(110, 210, 300, 250)
    await m.until({ world: 'hell' })
    ok('a finger cuts sideways', (await m.page.evaluate(() => scrollY)) === 0)
    await swipe(200, 420, 205, 180)
    await m.page.waitForTimeout(600)
    ok('and still scrolls up and down', (await m.page.evaluate(() => scrollY)) > 60 && (await m.page.locator('.fall').getAttribute('data-world')) === 'hell')
    await m.close()
  },

  async 'the door and back'() {
    const v = await visit()
    await v.enter()
    await v.rung('high').click()
    await v.until({ world: 'hell' })
    const link = v.page.getByRole('link', { name: /Open the door/ })
    ok('the door names its deep link', (await link.getAttribute('href')) === '#/landing?section=run&tab=hell', await link.getAttribute('href'))
    const modified = await link.evaluate((el) => !el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true, view: window })))
    ok('a new tab stays the browser\'s business', !modified && (await v.page.locator('.fall[data-leaving]').count()) === 0)
    await v.page.context().pages().slice(1).reduce((p, extra) => p.then(() => extra.close()), Promise.resolve())
    await v.page.bringToFront()
    await link.focus()
    const filmed = heavy(v.asked).length
    await v.page.keyboard.press('Enter')
    ok('the type leaves and the picture parts first', (await v.page.locator('.fall[data-leaving]').count()) === 1 || (await v.page.locator('.modes').count()) === 1)
    await v.page.waitForSelector('.modes')
    ok('leads to the chosen mode, at the top of its page', (await v.page.locator('.modes__win').getAttribute('data-world')) === 'hell' && (await v.page.evaluate(() => location.hash)) === '#/modes?m=hell' && (await v.page.evaluate(() => scrollY)) === 0, await v.page.evaluate(() => [location.hash, scrollY]))
    await v.page.waitForTimeout(1500)
    ok('with no second loading screen and no second character file', (await v.page.locator('.ent, .entrance, .gate').count()) === 0 && heavy(v.asked).length === filmed, heavy(v.asked).slice(filmed))
    const before = v.asked.length
    await v.page.goBack()
    await v.until({ phase: 'open', world: 'hell', rung: 'high' })
    ok('going back opens at once, without a loading screen, on the state the visitor chose', (await v.page.locator('.gate').count()) === 0)
    await v.page.waitForTimeout(1500)
    // the logo, the harness marks and the pieces of the painted sword are ordinary images and come out of the browser's own cache
    const twice = v.asked.slice(before).filter((u) => /\.(webp|fpk|json)(\?|$)/.test(u) && !/skill-heaven-mark|\/hermes-|(blade|hilt|lacquer|mouth)-/.test(u) && v.asked.indexOf(u) < before)
    ok('and nothing is downloaded a second time', twice.length === 0, twice)
    await v.page.evaluate(() => (location.hash = '#/start'))
    await v.page.waitForSelector('.fall', { state: 'detached' })
    await v.page.goBack()
    await v.until({ phase: 'open' })
    await v.page.locator('.bar__doc').focus()
    await v.page.keyboard.press('Enter')
    await v.page.evaluate(() => (location.hash = '#/commands'))
    await v.page.waitForTimeout(1600)
    ok('whoever leaves another way in the meantime is not fetched back', (await v.page.evaluate(() => location.hash)) === '#/commands', await v.page.evaluate(() => location.hash))
    await v.close()
  },

  async 'reduced motion'() {
    const v = await visit({ reduced: true })
    await v.until({ phase: 'open', world: 'heaven' })
    ok('no loading screen', (await v.page.locator('.gate').count()) === 0)
    await v.page.waitForTimeout(1200)
    ok('no footage, no second character, one picture', played(v.asked).length === 0 && pictures(v.asked).length === 1, [...played(v.asked), ...pictures(v.asked)])
    // the stage alone, without the type over it
    const seen = async () => {
      const bare = await v.page.addStyleTag({ content: '.fall > :not(.fall__stage) { visibility: hidden !important }' })
      const shot = await v.page.screenshot()
      await bare.evaluate((e) => e.remove())
      return shot
    }
    const first = await seen()
    await v.page.waitForTimeout(900)
    ok('the picture is there, and stands still', first.length > 90_000 && first.equals(await seen()), first.length)
    await v.rung('ultra').click()
    await v.until({ world: 'ultra' })
    await v.page.waitForTimeout(900)
    ok('a rung changes the picture at once, to a whole one', !first.equals(await seen()) && pictures(v.asked).length === 2, pictures(v.asked))
    const moving = await v.page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
    ok('nothing moves', moving === 0, moving)
    const drift = await v.page.evaluate(async () => {
      const a = window.__raf
      await new Promise((r) => setTimeout(r, 800))
      return window.__raf - a
    })
    ok('nothing draws in the background', drift <= 2, drift)
    await v.page.evaluate(() => document.getElementById('summon').scrollIntoView())
    await v.until({ at: 'summon' })
    await v.rung('zero').click()
    await v.page.waitForTimeout(150)
    const y = await v.page.evaluate(() => scrollY)
    await v.page.waitForTimeout(700)
    ok('and a rung further down is reached in one step, not in a long glide', (await v.state()).at === 'zero' && (await v.page.evaluate(() => scrollY)) === y)
    await v.close()
  },

  async 'no WebGL'() {
    const v = await visit({
      before: () => {
        const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          return type === 'webgl2' ? null : get.call(this, type, ...rest)
        }
      },
    })
    await v.until({ phase: 'open', mode: 'still' })
    ok('falls back to complete stills', await v.page.locator('.still__box img').isVisible())
    await v.page.waitForTimeout(700)
    ok('and no loading screen stays in front of them', (await v.page.locator('.gate').count()) === 0)
    await v.rung('high').click()
    await v.until({ world: 'hell' })
    ok('and stays operable', true)
    ok('no errors', v.errors.length === 0, v.errors)
    await v.close()
  },

  async 'background and context'() {
    const v = await visit()
    await v.enter()
    await v.page.waitForTimeout(500)
    const rest = await v.page.evaluate(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 200))
      const a = window.__raf
      await new Promise((r) => setTimeout(r, 900))
      return window.__raf - a
    })
    ok('a hidden tab draws nothing', rest <= 1, rest)
    const back = await v.page.evaluate(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
      const a = window.__raf
      await new Promise((r) => setTimeout(r, 900))
      return window.__raf - a
    })
    ok('and carries on when it returns', back > 2, back)
    const alive = async () => v.page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      return !gl.isContextLost()
    })
    await v.page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const x = gl.getExtension('WEBGL_lose_context')
      x.loseContext()
      setTimeout(() => x.restoreContext(), 300)
    })
    await v.page.waitForTimeout(1600)
    ok('a lost graphics context comes back', await alive())
    await v.rung('ultra').click()
    await v.until({ world: 'ultra' })
    ok('and the page still answers', (await v.state()).mode === 'live')
    await v.page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    await v.page.waitForTimeout(400)
    ok('while it is away the page keeps its own ground', (await v.page.locator('.fall__stage canvas').evaluate((c) => getComputedStyle(c).visibility)) === 'hidden')
    await v.until({ mode: 'still' }, 8000)
    await v.rung('high').click()
    await v.until({ world: 'hell' })
    ok('one that does not come back is replaced by complete stills', await v.page.locator('.still__box img').isVisible())
    ok('no errors', v.errors.length === 0, v.errors)
    await v.close()
  },

  async 'a window being dragged'() {
    const v = await visit()
    await v.enter()
    await v.rung('high').click()
    await v.until({ world: 'hell' })
    await v.page.waitForTimeout(6000)
    await v.page.evaluate(() => {
      window.__light = []
      const look = () => {
        // after the layout of this frame, and after anything that answered it: this is what gets on the screen
        const c = document.querySelector('.fall__stage canvas')
        const o = document.createElement('canvas')
        o.width = o.height = 8
        const x = o.getContext('2d')
        x.drawImage(c, 0, 0, 8, 8)
        const d = x.getImageData(0, 0, 8, 8).data
        window.__light.push(d.reduce((a, b, i) => a + (i % 4 < 3 ? b : 0), 0) / 192)
      }
      new ResizeObserver(() => queueMicrotask(look)).observe(document.querySelector('.fall__stage'))
    })
    for (let w = 1420; w > 1200; w -= 40) {
      await v.page.setViewportSize({ width: w, height: 900 })
      await v.page.waitForTimeout(120)
    }
    const light = await v.page.evaluate(() => window.__light)
    ok('never shows an empty picture', light.length > 4 && Math.min(...light) > 60, light.map(Math.round))
    await v.close()
  },

  async 'type and its faces'() {
    // the two faces of the great word arrive long after the page has been opened
    let release
    const held = new Promise((r) => (release = r))
    const v = await visit({ route: (page) => page.route(/(anton|kalam)[^/]*\.woff2/i, async (r) => { await held; await r.continue().catch(() => undefined) }) })
    await v.page.waitForSelector('.gate__skip')
    await v.page.locator('.gate__skip').click()
    await v.until({ phase: 'open', world: 'heaven' })
    const word = () => v.page.locator('.fall__stage canvas').evaluate((c) => new Promise((done) => {
      // in the same frame, right after the stage has painted: later the canvas is empty again
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const o = document.createElement('canvas')
        o.width = 90
        o.height = 30
        const x = o.getContext('2d')
        x.drawImage(c, 0, c.height * 0.08, c.width * 0.4, c.height * 0.45, 0, 0, 90, 30)
        done([...x.getImageData(0, 0, 90, 30).data].filter((_, i) => i % 4 === 0))
      }))
    }))
    await v.page.getByRole('button', { name: 'Artwork only' }).click()
    await v.page.waitForTimeout(1500)
    const before = await word()
    ok('the page opens before the faces are there', await v.page.evaluate(() => !document.fonts.check('400 64px Anton')) && Math.max(...before) > 60)
    release()
    await v.page.waitForFunction(() => document.fonts.check('400 64px Anton') && document.fonts.check('700 64px Kalam'), null, { timeout: 20_000 })
    await v.page.waitForTimeout(2500)
    const after = await word()
    const changed = after.filter((a, i) => Math.abs(a - before[i]) > 40).length / after.length
    ok('the great word is painted again when they arrive', changed > 0.05, changed.toFixed(3))
    await v.close()
  },

  async 'what must always be said'() {
    for (const [w, h] of [[390, 844], [844, 390], [1366, 600], [1440, 900]]) {
      const v = await visit({ size: { width: w, height: h }, touch: w < 900 })
      await v.enter()
      const says = (what) => v.page.evaluate((t) => {
        const e = document.querySelector('.dock__wip')
        const r = e.getBoundingClientRect()
        return e.innerText.includes(t) && r.height > 8 && r.bottom <= innerHeight + 1 && getComputedStyle(e).visibility === 'visible'
      }, what)
      const cover = await says('Provisional.')
      await v.rung('ultra').click()
      await v.until({ world: 'ultra' })
      const ultra = await says('Provisioned · supervised run to come.')
      await v.page.evaluate(() => {
        const r = document.getElementById('explore').getBoundingClientRect()
        window.scrollTo(0, window.scrollY + r.top + r.height * 0.4 - innerHeight * 0.5)
      })
      await v.until({ at: 'explore' })
      ok(`${w}x${h}: the line is provisional on the cover and further down, and Ultra still to come`, cover && ultra && (await says('Provisional.')), { cover, ultra })
      await v.close()
    }
  },

  async 'every screen'() {
    // [width, height with the bars expanded, height with them collapsed]
    for (const [w, small, big] of [[412, 732, 823], [390, 664, 844], [375, 553, 667], [360, 560, 640], [1024, 768, 768], [1440, 900, 900]]) {
      const touch = w < 900
      const v = await visit({ size: { width: w, height: small }, touch })
      await v.enter()
      for (const h of small === big ? [small] : [small, big]) {
        await v.page.setViewportSize({ width: w, height: h })
        await v.page.waitForTimeout(500)
        const out = await v.page.evaluate(() => {
          const bad = []
          const h = innerHeight
          let n = 0
          for (const e of document.querySelectorAll('.bar a, .cover a, .cover button, .dock button')) {
            const r = e.getBoundingClientRect()
            if (r.width === 0 || r.bottom <= 0 || r.top >= h || getComputedStyle(e).visibility === 'hidden') continue
            n++
            const x = r.left + r.width / 2
            const y = Math.min(h - 1, r.top + r.height / 2)
            const hit = document.elementFromPoint(x, y)
            if (!hit || !(e === hit || e.contains(hit))) bad.push(`${e.textContent.trim().slice(0, 24)} under ${hit?.className ?? 'nothing'}`)
            if (matchMedia('(pointer: coarse)').matches && r.height < 40) bad.push(`${e.textContent.trim().slice(0, 24)} is ${Math.round(r.height)}px tall`)
          }
          const box = (s) => document.querySelector(s)?.getBoundingClientRect()
          const say = box('.cover__say')
          const bar = box('.bar')
          const dock = box('.dock .line')
          const run = box('.cover__run')
          return {
            n, bad,
            wide: document.documentElement.scrollWidth - innerWidth,
            headline: Math.round(say.top - bar.bottom),
            overlap: Math.round(Math.max(say.bottom, run?.height ? run.bottom : 0) - dock.top),
          }
        })
        ok(`${w}x${h}: ${out.n} controls answer where they are drawn`, out.bad.length === 0, out.bad.length ? out.bad : undefined)
        ok(`${w}x${h}: nothing is wider than the screen, the headline clears the bar, the type clears the line`, out.wide <= 0 && out.headline >= 0 && out.overlap <= 0, out)
      }
      if (touch) {
        const box = await v.rung('ultra').boundingBox()
        await v.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
        await v.until({ world: 'ultra', rung: 'ultra' })
        ok(`${w}: a tap changes the state`, true)
        await v.page.setViewportSize({ width: big, height: w })
        await v.page.waitForTimeout(600)
        ok(`${w}: turned on its side it keeps the state`, (await v.state()).rung === 'ultra' && (await v.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0)
      }
      await v.close()
    }
  },

  async 'every text to its end'() {
    for (const [w, h, touch] of [[1440, 900], [1366, 650], [1024, 768], [844, 390, true], [768, 1024, true], [390, 844, true], [360, 640, true]]) {
      // the layout is the same with less motion, and the walk is quicker
      const v = await visit({ size: { width: w, height: h }, touch: !!touch, reduced: true })
      await v.until({ phase: 'open' })
      const lost = []
      for (const id of ['summon', 'converge', 'explore', 'ultra', 'zero', 'door']) {
        const never = await v.page.evaluate(async (id) => {
          const scene = document.getElementById(id)
          const line = document.querySelector('.dock .line').getBoundingClientRect().top
          const bar = document.querySelector('.bar').getBoundingClientRect().bottom
          const texts = [...scene.querySelectorAll('[data-flip]')]
          const seen = new Set()
          const top = scrollY + scene.getBoundingClientRect().top
          for (let y = top - innerHeight * 0.5; y <= top + scene.offsetHeight; y += innerHeight * 0.08) {
            window.scrollTo({ top: y, behavior: 'instant' })
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            if (document.querySelector('.fall').dataset.at !== id) continue
            texts.forEach((t, i) => {
              const { bottom } = t.lastElementChild.getBoundingClientRect()
              if (bottom > bar && bottom <= line + 2) seen.add(i)
            })
          }
          return texts.length - seen.size
        }, id)
        if (never) lost.push(id)
      }
      ok(`${w}x${h}: the last line of every text stands above the line once`, lost.length === 0, lost)
      await v.close()
    }
  },

  async 'the artwork alone'() {
    for (const [name, how] of [['wide', {}], ['phone', { size: PHONE, touch: true }]]) {
      const v = await visit(how)
      await v.enter()
      const shown = () => v.page.evaluate(() => ['.bar', '.cover__say', '.cover__run', '.line'].filter((s) => getComputedStyle(document.querySelector(s)).visibility !== 'hidden'))
      await v.page.locator('.tools button[aria-pressed]').first().click()
      await v.page.waitForTimeout(400)
      ok(`${name}: nothing lies over it`, (await shown()).length === 0, await shown())
      await v.page.keyboard.press('Escape')
      await v.page.waitForTimeout(400)
      ok(`${name}: Escape brings the page back`, (await shown()).length === 4, await shown())
      await v.close()
    }
  },

  async 'copy'() {
    for (const [name, size, from] of [['wide, on the cover', DESK, '.cover__run'], ['phone, at the door', PHONE, '#door']]) {
      const v = await visit({ size })
      await v.enter()
      await v.page.evaluate(() => navigator.clipboard.writeText(''))
      await v.page.locator(`${from} .copy button`).click()
      const text = await v.page.evaluate(() => navigator.clipboard.readText())
      ok(`${name}: copies the whole install command`, /^curl -fsSL https:\/\/\S+\/install-agent-plugin\.sh \| sh$/.test(text), text)
      await v.close()
    }
  },

  async 'the previous poster'() {
    const v = await visit({ path: '?cover=gold&entrance=off&lucy=static' })
    await v.page.waitForSelector('.vha')
    ok('is one parameter away', (await v.page.locator('.fall').count()) === 0)
    await v.close()
  },
}

try {
  for (const [name, run] of Object.entries(groups)) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue
    group = name
    try {
      await run()
    } catch (e) {
      ok('runs to its end', false, String(e.message ?? e).split('\n')[0])
    }
  }
} finally {
  await browser.close()
  server.kill()
}
const passed = results.filter((r) => r.pass).length
console.log(`\n${passed} passed, ${failed} failed. Headless Chromium, software renderer: emulation, not a device.`)
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(results, null, 1))
process.exit(failed ? 1 : 0)
