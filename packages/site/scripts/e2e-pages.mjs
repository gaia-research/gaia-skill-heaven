// Browser checks for the pages behind the front page, against the BUILT site.
//
//   npm -w @gaia-skill-heaven/site run build
//   npm -w @gaia-skill-heaven/site run e2e:pages
//
// Serves dist/ with `vite preview` and drives headless Chromium: every address
// old and new, titles, focus, the way back, places inside a page, the menu on a
// phone, the remembered harness, copying, the install steps against the shipped
// table, the four modes by keyboard, one open answer at a time, the closed doors
// to the stories, widths from 320 to 1920, and accessibility rules.
//
// Playwright is NOT a dependency of this repo. It is resolved from the
// environment: PLAYWRIGHT_MODULE, a normal install, or the global npm root.
// axe-core is optional and found the same way (AXE=path to axe.min.js); without
// it the accessibility group says that it was skipped.
//
// Env: PORT (default 4181), OUT=path for a JSON report, ONLY=text,text to run matching groups.
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from './serve.mjs'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT || 4181)
const BASE = `http://127.0.0.1:${PORT}/`
const PHONE = { width: 390, height: 844 }
const DESK = { width: 1440, height: 900 }
const require = createRequire(import.meta.url)

function find(name) {
  const tries = [name]
  try {
    tries.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), name))
  } catch {}
  for (const t of tries) {
    try {
      return require.resolve(t)
    } catch {}
  }
  return null
}
const playwright = process.env.PLAYWRIGHT_MODULE || find('playwright') || find('playwright-core')
if (!playwright) throw new Error('Playwright not found. Set PLAYWRIGHT_MODULE or install it outside the repo.')
const { chromium } = require(playwright)
const axe = process.env.AXE || find('axe-core/axe.min.js')

const PAGES = {
  '/how': 'How it works',
  '/modes': 'Four modes',
  '/start': 'Install',
  '/commands': 'Commands',
  '/tested': 'What’s tested',
  '/console': 'The console',
  '/gaia': 'Lucy and the Gaia world',
}
const OLD = {
  '/landing': '#/how',
  '/landing?section=run': '#/how?at=run',
  '/landing?section=run&tab=heaven': '#/modes?m=heaven',
  '/landing?section=run&tab=hell': '#/modes?m=hell',
  '/landing?section=run&tab=ultra': '#/modes?m=ultra',
  '/landing?section=doors': '#/start',
  '/landing?section=session': '#/how?at=questions',
  '/landing?section=directions': '#/modes',
  '/landing?section=house': '#/gaia',
  '/live': '#/tested',
  '/instrument': '#/modes',
}

const results = []
const check = (group) => (name, cond, detail) => {
  results.push({ group, name, pass: !!cond, detail })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${group}: ${name}${cond || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

const server = await serve(SITE, PORT)
const browser = await chromium.launch()

/** A fresh visitor on one page. Errors and requests are kept for the end. */
async function visit(route = '/how', { size = DESK, touch = false, reduced = true, before, path = '', userAgent } = {}) {
  const ctx = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, reducedMotion: reduced ? 'reduce' : 'no-preference', permissions: ['clipboard-read', 'clipboard-write'], ...(userAgent && { userAgent }) })
  const page = await ctx.newPage()
  const errors = []
  const asked = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('request', (r) => asked.push(r.url()))
  if (before) await page.addInitScript(before)
  await page.goto(path ? BASE + path : `${BASE}#${route}`)
  await page.waitForSelector('main h1, h1.cx-title, .cx-banner, .fall')
  const hash = () => page.evaluate(() => location.hash)
  const go = async (to) => {
    const name = to === '/' ? null : (PAGES[to.split('?')[0]] ?? 'No match')
    await page.evaluate((h) => { location.hash = h }, to)
    await page.waitForFunction(([h, n]) => location.hash === '#' + h && (n ? document.title.startsWith(n) && document.querySelector('main h1') : document.querySelector('.fall')), [to, name])
    await page.waitForTimeout(30)
  }
  return { page, errors, asked, hash, go, close: () => ctx.close() }
}
/** React answers a frame later: look until it is true, or for two seconds. */
async function soon(look) {
  for (let i = 0; i < 40; i++) {
    if (await look()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return false
}
const focused = (page) => page.evaluate(() => { const e = document.activeElement; return e ? e.id || e.tagName : null })
const top = (page, selector) => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), selector)
/** Every computed style of everything that can be shown, closed answers too. Custom properties are left out: the
 *  front page registers some, which changes how they are written and nothing else. What they colour is in here. */
const worn = (page) => page.evaluate(() => [...document.querySelectorAll('.sx, .sx *')].filter((e) => {
  for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false
  return true
}).map((e) => {
  const c = getComputedStyle(e)
  return [`${e.tagName}.${e.getAttribute('class') ?? ''}`, ...[...c].filter((k) => !k.startsWith('--')).map((k) => `${k}: ${c.getPropertyValue(k)}`)]
}))
/** The largest difference between two screenshots, in shades of 255. */
const shades = (page, a, b) => page.evaluate(async (pair) => {
  const [x, y] = await Promise.all(pair.map(async (png) => {
    const i = new Image()
    i.src = `data:image/png;base64,${png}`
    await i.decode()
    const c = new OffscreenCanvas(i.width, i.height).getContext('2d')
    c.drawImage(i, 0, 0)
    return c.getImageData(0, 0, i.width, i.height).data
  }))
  return x.length === y.length ? x.reduce((most, v, k) => Math.max(most, Math.abs(v - y[k])), 0) : 255
}, [a, b].map((png) => png.toString('base64')))

const groups = {
  async 'every page'(ok) {
    const v = await visit('/how')
    const titles = new Set()
    for (const [route, label] of Object.entries(PAGES)) {
      await v.go(route)
      await v.page.waitForFunction((l) => document.title.startsWith(l), label)
      titles.add(await v.page.title())
      const m = await v.page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, main: document.querySelectorAll('main').length, current: [...document.querySelectorAll('header [aria-current=page]')].filter((a) => a.checkVisibility()).map((a) => a.textContent), levels: [...document.querySelectorAll('main h1, main h2, main h3, main h4')].map((h) => Number(h.tagName[1])) }))
      ok(`${route} has one heading, one main and its own title`, m.h1 === 1 && m.main === 1, m)
      ok(`${route} skips no heading level`, m.levels.every((l, i) => i === 0 || l - m.levels[i - 1] <= 1), m.levels)
      const inBar = ['/how', '/modes', '/commands', '/tested', '/start'].includes(route)
      ok(`${route} is marked in the bar${inBar ? '' : ' nowhere, because it is not in it'}`, m.current.length === (inBar ? 1 : 0), m.current)
    }
    ok('every title is different', titles.size === Object.keys(PAGES).length, [...titles])
    await v.go('/')
    ok('nothing went wrong on the way', v.errors.length === 0, v.errors)
    await v.close()
  },

  async 'old addresses'(ok) {
    const v = await visit('/how')
    for (const [from, to] of Object.entries(OLD)) {
      await v.page.evaluate((h) => { location.hash = h }, from)
      await v.page.waitForFunction((h) => location.hash === h, to, { timeout: 5000 }).catch(() => undefined)
      ok(`${from} arrives`, (await v.hash()) === to, await v.hash())
    }
    await v.page.evaluate(() => { location.hash = '/landing?section=run&tab=hell' })
    await v.page.waitForSelector('.sx[data-world=hell]')
    await v.page.waitForTimeout(150)
    ok('and a link about a mode opens the page at its top, with that mode on the stage', (await v.page.evaluate(() => scrollY)) === 0 && (await v.page.locator('[role=tab][aria-selected=true]').getAttribute('id')) === 'tab-hell')
    await v.close()
    for (const path of ['live', 'landing', 'how', 'commands']) {
      const w = await visit('', { path })
      ok(`/${path} without the hash is a page too`, (await w.hash()) === (path === 'live' ? '#/tested' : path === 'landing' ? '#/how' : `#/${path}`), await w.hash())
      await w.close()
    }
    const x = await visit('/nowhere/at-all')
    ok('a wrong address says so and lists what there is', (await x.page.locator('h1').innerText()) === 'No match' && (await x.page.locator('main li a').count()) === Object.keys(PAGES).length)
    await x.close()
  },

  async 'the way back'(ok) {
    const v = await visit('/how')
    await v.page.evaluate(() => scrollTo(0, 1400))
    await v.page.waitForTimeout(300)
    const y = await v.page.evaluate(() => scrollY)
    await v.page.locator('header').getByRole('link', { name: 'Commands' }).click()
    await v.page.waitForSelector('.type')
    ok('a new page starts at its top', (await v.page.evaluate(() => scrollY)) === 0)
    ok('and takes the focus', (await focused(v.page)) === 'main', await focused(v.page))
    await v.page.goBack()
    await v.page.waitForSelector('.how-run')
    await v.page.waitForTimeout(120)
    ok('going back returns to the same spot', y > 1000 && Math.abs((await v.page.evaluate(() => scrollY)) - y) < 4, [y, await v.page.evaluate(() => scrollY)])
    await v.close()
    const w = await visit('/tested')
    ok('the first page of a visit leaves the focus alone', (await focused(w.page)) === 'BODY', await focused(w.page))
    await w.page.keyboard.press('Tab')
    ok('the first stop is the way past the bar', (await w.page.evaluate(() => document.activeElement.textContent)) === 'Skip to the page')
    await w.page.keyboard.press('Enter')
    ok('which lands on the page and keeps the address', (await focused(w.page)) === 'main' && (await w.hash()) === '#/tested', await w.hash())
    await w.close()
  },

  async 'coming and going'(ok) {
    const at = (v) => v.page.evaluate(() => Math.round(scrollY))
    const to = async (v, y) => { await v.page.evaluate((n) => scrollTo(0, n), y); await v.page.waitForTimeout(60) }
    await Promise.all([
      (async () => {
        const v = await visit('/how')
        await to(v, 500)
        await v.page.locator('header').getByRole('link', { name: 'What’s tested' }).click()
        await v.page.waitForSelector('.vers')
        await to(v, 1100)
        await v.page.goBack()
        await v.page.waitForSelector('.how-run')
        await v.page.waitForTimeout(100)
        ok('back returns to the spot', Math.abs((await at(v)) - 500) < 3, await at(v))
        await v.page.goForward()
        await v.page.waitForSelector('.vers')
        await v.page.waitForTimeout(100)
        ok('and forward to the other one', Math.abs((await at(v)) - 1100) < 3, await at(v))
        await v.page.reload()
        await v.page.waitForSelector('.vers')
        await v.page.waitForTimeout(150)
        ok('loading a page again stays where it was', Math.abs((await at(v)) - 1100) < 3, await at(v))
        await v.close()
      })(),
      (async () => {
        const v = await visit('/how')
        await to(v, 1500)
        await v.go('/tested')
        await v.page.waitForTimeout(80)
        ok('an address typed into the bar opens at its top', (await at(v)) === 0, await at(v))
        await to(v, 700)
        await v.go('/commands?at=remove')
        await v.page.waitForTimeout(80)
        ok('or at the place it names', (await v.page.locator('#remove').evaluate((e) => e.open)) && (await top(v.page, '#remove')) < 200, await top(v.page, '#remove'))
        await v.go('/how')
        await to(v, 2400)
        await v.page.locator('footer').getByRole('link', { name: 'How it works' }).click()
        ok('a link to the page in hand goes to its top', await soon(async () => (await at(v)) === 0), await at(v))
        await v.close()
      })(),
      (async () => {
        // through the front page and back, where the browser's own idea of a position is not enough. Measured by what
        // stands where on the screen: a font that arrives late moves the text, and the position with it
        const v = await visit('/how', { reduced: false })
        await to(v, 1500)
        await v.page.evaluate(() => document.fonts.ready)
        await v.page.waitForTimeout(60)
        const left = await top(v.page, '.how-run')
        await v.page.locator('.sx-mark').click()
        await v.page.waitForSelector('.fall')
        await v.page.waitForTimeout(250)
        await v.page.goBack()
        await v.page.waitForSelector('.how-run')
        await v.page.waitForTimeout(150)
        ok('back from the front page returns to the spot', left < 0 && Math.abs((await top(v.page, '.how-run')) - left) < 3, [left, await top(v.page, '.how-run')])
        await v.page.goForward()
        await v.page.waitForSelector('.fall')
        await v.page.waitForTimeout(250)
        await v.go('/commands?at=remove')
        await v.page.waitForSelector('#remove[open]')
        await v.page.waitForTimeout(150)
        ok('an address typed on the front page lands at the place it names', (await top(v.page, '#remove')) >= 0 && (await top(v.page, '#remove')) < 200, await top(v.page, '#remove'))
        await v.go('/how')
        await v.page.waitForSelector('.how-run')
        ok('a page typed a second time opens at its top', await soon(async () => (await at(v)) === 0), await at(v))
        await v.close()
      })(),
      (async () => {
        const v = await visit('/how')
        const answer = v.page.locator('details', { hasText: 'Does it change my repository?' }).first()
        await answer.locator('summary').click()
        await answer.getByRole('link', { name: 'Where every file goes' }).scrollIntoViewIfNeeded()
        await v.page.waitForTimeout(60)
        const was = await at(v)
        await answer.getByRole('link', { name: 'Where every file goes' }).click()
        await v.page.waitForSelector('#files[open]')
        await to(v, 300)
        await v.page.reload()
        await v.page.waitForSelector('#files')
        await v.page.waitForTimeout(150)
        ok('loading a named place again keeps the spot and the answer', Math.abs((await at(v)) - 300) < 3 && (await v.page.locator('#files').evaluate((e) => e.open)), await at(v))
        await v.page.goBack()
        await v.page.waitForSelector('.how-run')
        await v.page.waitForTimeout(150)
        ok('an answer somebody left through a link is open when they come back', (await answer.evaluate((e) => e.open)) && Math.abs((await at(v)) - was) < 3, [await answer.evaluate((e) => e.open), await at(v), was])
        await v.close()
      })(),
      (async () => {
        const v = await visit('/live')
        await v.page.waitForSelector('.vers')
        ok('an old address opened directly keeps the browser’s own focus', (await focused(v.page)) !== 'main', await focused(v.page))
        await v.page.locator('header').getByRole('link', { name: 'Commands' }).click()
        await v.page.waitForSelector('.type')
        await v.page.goBack()
        await v.page.waitForSelector('.vers')
        ok('and coming back to it hands over the focus', await soon(async () => (await focused(v.page)) === 'main'), await focused(v.page))
        await v.close()
      })(),
      (async () => {
        // the front page opens at its own top, except for whoever asked for less motion
        const v = await visit('/')
        await v.page.waitForSelector('.fall')
        await v.page.waitForTimeout(300)
        await to(v, 9000)
        await v.page.locator('a[href="#/start"]').first().evaluate((e) => e.click())
        await v.page.waitForSelector('.inst')
        await v.page.goBack()
        await v.page.waitForSelector('.fall')
        await v.page.waitForTimeout(250)
        ok('with less motion the front page is where it was, however short the page in between', Math.abs((await at(v)) - 9000) < 3, await at(v))
        await v.close()
      })(),
      (async () => {
        const v = await visit('/console/states')
        await v.go('/console')
        await v.page.locator('.sx-mark').click()
        await v.page.waitForSelector('.fall')
        ok('the front page gets its own title back, wherever the visit began', /^Skill Heaven — /.test(await v.page.title()), await v.page.title())
        await v.close()
      })(),
      (async () => {
        const v = await visit('/')
        const link = v.page.locator('a[href="#/landing"]').first()
        const had = v.asked.filter((u) => /\/Modes-/.test(u)).length
        await link.dispatchEvent('pointerover')
        await link.focus()
        ok('reaching for a door on the front page fetches what is behind it', had === 0 && (await soon(() => ['How', 'Modes'].every((n) => v.asked.some((u) => new RegExp(`/${n}-[^/]+\\.js$`).test(u))))), v.asked.filter((u) => /assets\/[A-Z]/.test(u)).map((u) => u.split('/').pop()))
        await v.page.keyboard.press('Enter')
        await v.page.waitForSelector('.how-run')
        ok('and going through it hands over the focus', await soon(async () => (await focused(v.page)) === 'main'), await focused(v.page))
        await v.close()
      })(),
      (async () => {
        const v = await visit('/start')
        await v.page.route(/\/How-[^/]+\.js/, (r) => r.abort())
        await v.page.locator('header').getByRole('link', { name: 'How it works' }).click()
        await v.page.waitForSelector('.astray', { timeout: 15000 })
        ok('a page that does not arrive says so', (await v.page.locator('.astray').innerText()).includes('did not arrive'))
        await v.page.locator('.astray a').click()
        ok('and the next one still does', await soon(async () => (await v.page.locator('.inst').count()) === 1))
        await v.close()
      })(),
    ])
  },

  async 'for the visitor’s own system'(ok) {
    const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    const text = (v, id) => v.page.locator(`#${id}`).innerText()
    const v = await visit('/commands?h=claude&at=remove', { userAgent: WINDOWS })
    ok('removal starts with the system in hand', /LOCALAPPDATA\\gaia-skill-heaven\\uninstall\.ps1/.test(await text(v, 'remove')) && !/uninstall\.sh/.test(await text(v, 'remove')), await text(v, 'remove'))
    await v.page.locator('#remove label', { hasText: 'macOS, Linux' }).click()
    ok('and can be changed there', await soon(async () => /\/gaia-skill-heaven\/uninstall\.sh/.test(await text(v, 'remove'))))
    await v.page.locator('header').getByRole('link', { name: 'Install' }).click()
    await v.page.waitForSelector('.inst')
    await v.page.locator('.pick label', { hasText: 'Codex' }).click()
    ok('the next page remembers it', await soon(async () => /^\$\s*curl/.test(await v.page.locator('.inst__list code').first().innerText())))
    await v.close()
    const w = await visit('/commands?h=pi&at=off', { userAgent: WINDOWS })
    ok('a variable is set the way PowerShell sets it', (await text(w, 'off')).includes("$env:SKILL_HEAVEN_ZERO_CUTS = 'all'") && !(await text(w, 'off')).includes('export '), await text(w, 'off'))
    await w.go('/commands?at=files')
    ok('folders are named the way Windows names them', /\$env:LOCALAPPDATA\\gaia-skill-heaven-agent-plugin/.test(await text(w, 'files')) && !/\$HOME/.test(await text(w, 'files')), await text(w, 'files'))
    ok('and Pi’s own rule about them holds', (await text(w, 'files')).includes('deleted when you close the session') && !(await text(w, 'files')).includes('seven days'))
    await w.close()
  },

  async 'what is true for this agent'(ok) {
    const v = await visit('/console?h=other')
    ok('the console page does not pass one agent’s console off as another’s', (await v.page.locator('main').innerText()).includes('There is no console for other agents') && (await v.page.locator('.spelled option').allInnerTexts()).every((t) => t !== 'another agent'))
    for (const [h, want] of [['claude', 'which files and agents your session opens'], ['codex', 'Only what was summoned'], ['agy', 'if you give it the conversation’s transcript']]) {
      await v.go(`/console?h=${h}`)
      const said = await v.page.locator('main').innerText()
      ok(`${h}: the console promises what it can see`, said.includes(want) && (h === 'claude') === said.includes('really opened it'), said.slice(0, 300))
    }
    for (const [h, want] of [['claude', null], ['codex', null], ['pi', 'doesn’t run in Pi yet'], ['agy', 'doesn’t run in Antigravity yet']]) {
      await v.go(`/modes?m=ultra&h=${h}`)
      const said = await v.page.locator('.modes__say').innerText()
      ok(`${h}: Ultra says ${want ? 'that it can’t run there' : 'how work starts'}`, said.includes(want ?? 'Work starts when you approve') && said.includes('doesn’t run in') === !!want, said)
      ok(`${h}: and offers its command only where it runs`, (await v.page.locator('.modes__say .sx-cmd').count()) === (want ? 0 : 1))
      await v.go(`/commands?h=${h}`)
      const typed = await v.page.locator('.type').innerText()
      ok(`${h}: and so does its command`, want ? typed.includes(want) && !typed.includes('skill-ultra') : !typed.includes('doesn’t run in') && typed.includes('skill-ultra'), typed)
    }
    await v.go('/modes?m=xhigh')
    await v.page.getByRole('link', { name: 'Provisional' }).click()
    await v.page.waitForTimeout(100)
    ok('asking what is provisional keeps the step', (await v.hash()) === '#/modes?m=xhigh&at=better' && (await v.page.locator('.modes__read b').innerText()) === 'xhigh', await v.hash())
    await v.close()
  },

  // Founder, 2026-12-26: which version of an agent was tested does not have to show.
  async 'tested versions stay out of sight'(ok) {
    const { HARNESS_PATHS } = await table()
    const seen = []
    const versions = /\bv?\d+\.\d+\.\d+\b/g
    // the plugin's own two: the one you'd get, and on the page that says so, the last one checked in full
    const own = JSON.parse(readFileSync(join(SITE, '../../plugins/skill-heaven/plugin.json'), 'utf8')).version
    const checked = JSON.parse(readFileSync(join(SITE, 'src/data/receipt.json'), 'utf8')).pluginVersion
    const allowed = (route, found) => found === own || (found === checked && (route === '/tested' || route === '/console/states'))
    await Promise.all(['none', ...HARNESS_PATHS.map((h) => h.id)].map(async (h) => {
      const v = await visit(`/how?h=${h}`)
      for (const route of ['/how', '/modes?m=zero', '/modes?m=heaven', '/modes?m=hell', '/modes?m=ultra', '/start', '/commands', '/tested', '/console', '/gaia']) {
        await v.go(`${route}${route.includes('?') ? '&' : '?'}h=${h}`)
        const text = await v.page.evaluate(() => { for (const d of document.querySelectorAll('details:not(.sx-raw)')) { d.removeAttribute('name'); d.open = true } return document.body.innerText })
        for (const [found] of text.matchAll(versions)) if (!allowed(route, found)) seen.push([h, route, found])
      }
      await v.close()
    }))
    await Promise.all(['/', '/console/states'].map(async (route) => {
      const v = await visit(route)
      for (const [found] of (await v.page.evaluate(() => document.body.innerText)).matchAll(versions)) if (!allowed(route, found.replace('v', ''))) seen.push([route, found])
      await v.close()
    }))
    ok('no page shows one, for any agent, with every answer open', seen.length === 0, seen.slice(0, 5))

    const codex = HARNESS_PATHS.find((h) => h.id === 'codex')
    const says = `Codex ${codex.probedVersion}`
    const v = await visit('/start?h=codex')
    const words = v.page.locator('.sx-exact button').first()
    const tip = v.page.locator('.sx-exact [role=tooltip]').first()
    await words.hover()
    ok('pointing at the words shows the exact one', (await tip.isVisible()) && (await tip.innerText()) === says, await tip.textContent())
    await tip.hover()
    ok('the pointer can go to it', await tip.isVisible())
    await v.page.mouse.move(5, 5)
    ok('and leaving puts it away', !(await tip.isVisible()))
    await v.page.locator('h1').click()
    for (let i = 0; i < 40 && !(await words.evaluate((e) => e === document.activeElement)); i++) await v.page.keyboard.press('Tab')
    ok('so does the keyboard', await tip.isVisible())
    await v.page.keyboard.press('Escape')
    ok('Escape puts it away, and the focus stays', !(await tip.isVisible()) && (await words.evaluate((e) => e === document.activeElement)))
    ok('a screen reader hears it with the words', (await words.evaluate((e) => document.getElementById(e.getAttribute('aria-describedby')).textContent)) === says)
    await v.close()

    for (const [width, route] of [[320, '/tested'], [320, '/start?h=claude'], [390, '/tested']]) {
      const t = await visit(route, { size: { width, height: 800 }, touch: true })
      const all = t.page.locator('.sx-exact')
      const off = []
      for (let i = 0; i < (await all.count()); i++) {
        if (!(await all.nth(i).isVisible())) continue
        await all.nth(i).locator('button').tap()
        const box = await all.nth(i).locator('[role=tooltip] > span').boundingBox()
        if (!box || box.x < 0 || box.x + box.width > width) off.push([i, box])
      }
      ok(`${route} at ${width}: a tap shows it inside the window`, off.length === 0, off)
      ok(`${route} at ${width}: one at a time`, (await t.page.locator('.sx-exact [role=tooltip]:not([hidden])').count()) === 1)
      await t.page.locator('h1').tap()
      ok(`${route} at ${width}: a tap elsewhere puts it away`, (await t.page.locator('.sx-exact [role=tooltip]:not([hidden])').count()) === 0)
      await t.close()
    }
  },

  async 'a place inside a page'(ok) {
    const v = await visit('/commands?at=remove')
    await v.page.waitForTimeout(100)
    ok('opens it', await v.page.locator('#remove').evaluate((e) => e.open))
    const y = await top(v.page, '#remove')
    ok('and shows it under the bar', y >= 60 && y < 200, y)
    await v.go('/how')
    await v.page.getByRole('link', { name: 'See one summon' }).click()
    await v.page.waitForTimeout(100)
    ok('a link within the page moves to the place', (await top(v.page, '#run')) < 200, await top(v.page, '#run'))
    await v.page.evaluate(() => scrollTo(0, 0))
    await v.page.getByRole('link', { name: 'See one summon' }).click()
    await v.page.waitForTimeout(100)
    ok('and does so again the second time', (await top(v.page, '#run')) < 200, await top(v.page, '#run'))
    await v.go('/modes?m=hell&at=run')
    ok('the example of a mode is a place too', (await top(v.page, '#run')) > 40 && (await top(v.page, '#run')) < 600, await top(v.page, '#run'))
    await v.page.evaluate(() => scrollTo(0, 0))
    await v.page.locator('#tab-ultra').click()
    await soon(async () => (await v.hash()) === '#/modes?m=ultra')
    ok('a choice made on the page does not pull the visitor along', (await v.page.evaluate(() => scrollY)) === 0 && (await v.hash()) === '#/modes?m=ultra', await v.hash())
    await v.close()
  },

  async 'answers'(ok) {
    for (const route of ['/how', '/modes', '/start', '/commands', '/tested', '/console']) {
      const v = await visit(route)
      const all = v.page.locator('details.sx-more')
      const n = await all.count()
      ok(`${route} opens as a list of closed answers`, n > 2 && (await v.page.locator('details.sx-more[open]').count()) === 0, n)
      for (let i = 0; i < n; i++) await all.nth(i).locator('> summary').click()
      ok(`${route} keeps one open at a time`, (await v.page.locator('details.sx-more[open]').count()) === 1)
      const over = await v.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      ok(`${route} still fits with one open`, over <= 0, over)
      await v.close()
    }
  },

  async 'the menu on a phone'(ok) {
    const v = await visit('/how', { size: PHONE, touch: true })
    const button = v.page.locator('.sx-bar__menu')
    ok('starts closed', (await button.getAttribute('aria-expanded')) === 'false' && !(await v.page.locator('#sx-nav').isVisible()))
    await button.click()
    ok('opens as a table of contents, with a line about each page', (await v.page.locator('#sx-nav li small:visible').count()) === 6 && (await button.getAttribute('aria-expanded')) === 'true')
    await v.page.locator('#sx-nav').getByRole('link', { name: 'How it works' }).click()
    ok('choosing the page in hand closes it too', await soon(async () => !(await v.page.locator('#sx-nav').isVisible())))
    await button.click()
    await v.page.keyboard.press('Escape')
    ok('Escape closes it and returns the focus', !(await v.page.locator('#sx-nav').isVisible()) && (await v.page.evaluate(() => document.activeElement.className)) === 'sx-bar__menu')
    await button.click()
    await v.page.locator('#sx-nav').getByRole('link', { name: 'Four modes' }).click()
    await v.page.waitForSelector('.modes')
    ok('choosing a page closes it', !(await v.page.locator('#sx-nav').isVisible()))
    const small = await v.page.evaluate(() => [...document.querySelectorAll('header a, header button, main button, main summary, main .sx-plate, main label')].filter((e) => e.checkVisibility()).map((e) => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect()]).filter(([, r]) => r.height < 24 || r.width < 24).map(([t, r]) => `${t} ${Math.round(r.width)}×${Math.round(r.height)}`))
    ok('every control is big enough to touch', small.length === 0, small)
    await v.close()
  },

  async 'one harness for the visit'(ok) {
    const v = await visit('/start')
    ok('nothing is chosen for the visitor', (await v.page.locator('input[name=harness]:checked').count()) === 0)
    await v.page.locator('.pick label', { hasText: 'Codex' }).click()
    ok('the choice is in the address', await soon(async () => (await v.hash()) === '#/start?h=codex'), await v.hash())
    await v.page.locator('header').getByRole('link', { name: 'Commands' }).click()
    await v.page.waitForSelector('.type')
    ok('the next page spells for it', /^›\s*\$summon debug/.test(await v.page.locator('.type code').first().innerText()), await v.page.locator('.type code').first().innerText())
    await v.page.locator('.type .sx-cmd button').first().click()
    ok('and its copy button takes the name Codex knows a pasted line by', (await v.page.evaluate(() => navigator.clipboard.readText())) === '$skill-heaven:summon ')
    await v.go('/modes?m=hell')
    ok('and the one after', (await v.page.locator('.modes__say code').innerText()).includes('$skill-hell high'), await v.page.locator('.modes__say code').innerText())
    await v.page.locator('.spelled select').selectOption('pi')
    ok('changing it there changes it here', await soon(async () => /^›\s*\/skill-hell high/.test(await v.page.locator('.modes__say code').innerText())), await v.page.locator('.modes__say code').innerText())
    await v.go('/how')
    const kept = await v.page.evaluate(() => ({ keys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)], all: JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]) }))
    ok('the choice is not written down anywhere, only where each page was left', kept.keys.join() === 'skill-heaven:left' && !/codex|\bpi\b|h=/.test(kept.all), kept)
    await v.close()
  },

  async 'install'(ok) {
    const { HARNESS_PATHS, profileInstallerCommand, planProfile } = await table()
    const v = await visit('/start')
    const shown = () => v.page.locator('.inst__list .sx-cmd code > span').allInnerTexts()
    for (const h of HARNESS_PATHS.filter((x) => x.bin)) {
      const choose = async (label, want) => {
        await label.click()
        await soon(async () => (await v.page.locator('.inst__top h2').innerText()) === h.name && (await v.page.locator('.inst__top input:checked').getAttribute('value')) === want)
      }
      await choose(v.page.locator('.pick label', { hasText: h.name }), 'core')
      const core = await shown()
      const want = h.needsInstaller ? [profileInstallerCommand(h.id, 'core', 'posix', true)] : h.commands
      ok(`${h.name}: the table's own steps, then the first command`, core.length === want.length + 1 && want.every((c, i) => core[i] === c), core)
      ok(`${h.name}: the first command is the short one, spelled its way`, core.at(-1).startsWith(h.firstRun.split(' ')[0].replace('skill-heaven:', '') + ' '), core.at(-1))
      await choose(v.page.locator('.inst__top label', { hasText: 'Core + Console' }), 'full')
      const full = await shown()
      const extra = planProfile(h, 'full', 'register').steps.filter((s) => s.piece === 'console').map((s) => s.run)
      ok(`${h.name}: the console is one more step or one more word`, h.needsInstaller ? full[0] === profileInstallerCommand(h.id, 'full', 'posix', true) : extra.every((c) => full.includes(c)), full)
      await choose(v.page.locator('.inst__top label', { hasText: /^Core$/ }), 'core')
    }
    await v.page.locator('.pick label', { hasText: 'Codex' }).click()
    await v.page.locator('.inst__run label', { hasText: 'Windows' }).click()
    ok('Windows gets PowerShell, and the limit beside it', await soon(async () => (await shown())[0] === profileInstallerCommand('codex', 'core', 'windows', true)) && (await v.page.locator('.inst__list').innerText()).includes('No signed-in session has been confirmed on Windows yet'))
    await v.page.locator('.pick label', { hasText: 'None yet' }).click()
    await v.page.getByRole('button', { name: /Show the Claude Code steps/ }).click()
    ok('without an agent there is a way on', await soon(async () => (await v.hash()) === '#/start?h=claude' && (await shown()).length === 3), await v.hash())
    await v.page.locator('input[name=harness]:checked').focus()
    await v.page.keyboard.press('ArrowDown')
    ok('the arrow keys choose', await soon(async () => (await v.hash()) === '#/start?h=codex'), await v.hash())
    ok('choosing does not move the page or the focus', (await v.page.evaluate(() => document.activeElement.getAttribute('name'))) === 'harness')
    await v.close()
    const w = await visit('/start?h=claude&with=console')
    ok('the console page hands its choice over', (await w.page.locator('.inst__list .sx-cmd').count()) === 4)
    await w.close()
  },

  async 'copying'(ok) {
    const v = await visit('/start?h=claude')
    const buttons = v.page.locator('.inst__list .sx-cmd button')
    await buttons.first().click()
    ok('takes the whole line', (await v.page.evaluate(() => navigator.clipboard.readText())) === '/plugin marketplace add gaia-research/gaia-skill-heaven')
    ok('says so on the button and aloud', (await buttons.first().innerText()).startsWith('Copied') && (await v.page.locator('[role=status]').innerText()).includes('Copied: Claude Code line 1'))
    await buttons.last().click()
    ok('leaves out what is the visitor’s to fill in', (await v.page.evaluate(() => navigator.clipboard.readText())) === '/summon ')
    ok('every button says what it takes', (await v.page.locator('.sx-cmd button').evaluateAll((all) => all.every((b) => /^(Copy|Copied) \S/.test(b.getAttribute('aria-label') ?? '')))))
    await v.go('/modes?m=heaven')
    await v.page.locator('.modes__say button').click()
    await soon(async () => (await v.page.locator('.modes__say button').innerText()) === 'Copied')
    await v.page.locator('#tab-hell').click()
    await soon(async () => (await v.page.locator('.modes__say code').innerText()).includes('skill-hell'))
    ok('a command that nobody copied does not say Copied', (await v.page.locator('.modes__say button').innerText()) === 'Copy')
    await v.close()
    const w = await visit('/start?h=claude', { before: () => Object.defineProperty(navigator, 'clipboard', { value: undefined }) })
    await w.page.locator('.inst__list .sx-cmd button').first().click()
    ok('where it is not allowed, the text is selected and the reason is said', (await w.page.evaluate(() => getSelection().toString())) === '/plugin marketplace add gaia-research/gaia-skill-heaven' && (await w.page.locator('[role=status]').innerText()).includes('copy it by hand'))
    await w.close()
  },

  async 'the four modes'(ok) {
    const v = await visit('/modes')
    const world = () => v.page.locator('.sx').getAttribute('data-world')
    ok('opens on Heaven', (await world()) === 'heaven')
    await v.page.locator('[role=tab][aria-selected=true]').focus()
    for (const [key, want] of [['ArrowRight', 'hell'], ['ArrowRight', 'ultra'], ['ArrowRight', 'zero'], ['End', 'ultra'], ['Home', 'zero'], ['ArrowLeft', 'ultra']]) {
      await v.page.keyboard.press(key)
      ok(`${key} leads to ${want}, and the focus follows`, await soon(async () => (await world()) === want && (await v.page.evaluate(() => document.activeElement.id)) === `tab-${want}`), await world())
    }
    const said = {}
    const cuts = {}
    for (const id of ['zero', 'heaven', 'hell', 'ultra']) {
      await v.page.locator(`#tab-${id}`).click()
      await soon(async () => (await world()) === id)
      said[id] = { cmd: await v.page.locator('.modes__say code').innerText(), run: await v.page.locator('#run h2').innerText() }
      cuts[id] = await v.page.evaluate(() => [...document.querySelectorAll('[role=tab]')].map((e) => ['--pane', '--face', '--rim'].map((k) => getComputedStyle(e).getPropertyValue(k)).join()))
    }
    for (const [i, id] of Object.keys(cuts).entries()) ok(`the pane of ${id} keeps its own frame in every world`, new Set(Object.values(cuts).map((c) => c[i])).size === 1)
    ok('each has its own command and its own example', new Set(Object.values(said).map((s) => s.cmd)).size === 4 && new Set(Object.values(said).map((s) => s.run)).size === 4, said)
    for (const [i, rung] of ['zero', 'low', 'med', 'high', 'xhigh', 'max', 'ultra'].entries()) {
      await v.page.locator('.line__rung').nth(i).click()
      const at = () => v.page.evaluate(() => ({ read: document.querySelector('.modes__read b').textContent, tab: document.querySelector('[role=tab][aria-selected=true]').id }))
      const band = i === 0 ? 'zero' : i < 3 ? 'heaven' : i < 6 ? 'hell' : 'ultra'
      ok(`${rung} on the line is a place in ${band}`, await soon(async () => { const m = await at(); return m.read === rung && m.tab === `tab-${band}` }), await at())
    }
    await v.go('/modes?m=xhigh')
    ok('a step can be linked to', (await v.page.locator('.modes__say code').innerText()).includes('skill-hell xhigh'))
    ok('the reservation stands beside the line', (await v.page.locator('.modes__read').innerText()).includes('Provisional'))
    ok('nothing went wrong', v.errors.length === 0, v.errors)
    await v.close()
    const w = await visit('/modes', { reduced: false })
    // the four panes and what is said stop before her, in every state and at every width
    const met = []
    for (const id of ['zero', 'heaven', 'hell', 'ultra']) {
      await w.page.locator(`#tab-${id}`).click()
      await soon(async () => (await w.page.locator('.sx-scene__still').count()) === 1 && (await w.page.locator('.sx').getAttribute('data-world')) === id)
      for (const width of [905, 1024, 1185, 1280, 1440, 1600, 1920, 2560]) {
        await w.page.setViewportSize({ width, height: 900 })
        const most = await w.page.evaluate(() => Math.max(...['#tab-ultra', '.modes__say'].map((s) => document.querySelector(s).getBoundingClientRect().right)) / innerWidth)
        if (most > 0.64) met.push(`${id} at ${width}: ${most.toFixed(2)}`)
      }
    }
    ok('her face stays clear of the panes and the text, at every width', met.length === 0, met)
    await w.page.setViewportSize(DESK)
    await w.page.locator('#tab-heaven').click()
    await soon(async () => (await w.page.locator('.sx-scene__still').count()) === 1)
    await w.page.locator('#tab-hell').click()
    ok('with motion, the old world stays under the cut', await soon(async () => (await w.page.locator('.sx-scene__still').count()) === 2))
    await w.page.waitForTimeout(700)
    ok('and is gone after it', (await w.page.locator('.sx-scene__still').count()) === 1)
    await w.close()
  },

  async 'the doors to the stories'(ok) {
    const v = await visit('/gaia')
    for (const room of ['manga', 'wiki']) {
      const li = v.page.locator(`[data-room=${room}]`)
      ok(`${room} is named, closed, and no link`, (await li.innerText()).includes('Coming soon') && (await li.locator('a').count()) === 0)
    }
    const hosts = [...new Set(v.asked.map((u) => new URL(u).host))]
    ok('the page asks nobody else for anything', hosts.length === 1, hosts)
    const out = await v.page.evaluate(() => [...document.querySelectorAll('main a[target]')].map((a) => a.href))
    ok('the open doors are the tree and the lab', out.length === 2 && out.every((h) => /gaiaskilltree\.com\/$/.test(h)), out)
    await v.close()
  },

  async 'every width'(ok) {
    await Promise.all([320, 360, 390, 600, 768, 900, 1024, 1280, 1920].map(async (width) => {
      const v = await visit('/how', { size: { width, height: 800 } })
      const bad = []
      for (const route of [...Object.keys(PAGES), '/modes?m=ultra', '/start?h=codex', '/start?h=claude&with=console', '/nowhere']) {
        await v.go(route)
        await v.page.waitForTimeout(60)
        const wide = await v.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, clipped: [...document.querySelectorAll('main h1, main h2, main h3, main p, main button, main a, main dt, main dd')].filter((e) => e.checkVisibility() && !e.closest('.sr-only, .agents, .sx-print')).filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 }).map((e) => e.textContent.trim().slice(0, 40)) }))
        if (wide.over > 0 || wide.clipped.length) bad.push([route, wide])
      }
      ok(`${width}: nothing is cut off`, bad.length === 0, bad)
      await v.close()
    }))
  },

  async 'arriving from the front page'(ok) {
    for (const size of [DESK, PHONE]) {
      const direct = await visit('/how', { size })
      const toured = await visit('/', { size })
      for (const route of ['/how', '/modes?m=hell', '/start?h=codex', '/tested']) {
        const shots = []
        const styles = []
        for (const v of [direct, toured]) {
          await v.go(route)
          await v.page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].filter((i) => i.loading !== 'lazy').map((i) => i.decode().catch(() => 0))); scrollTo(0, 0); document.activeElement?.blur() })
          await v.page.waitForTimeout(120)
          shots.push(await v.page.screenshot())
          styles.push(await worn(v.page))
        }
        const apart = styles[0].flatMap((row, i) => row.filter((said, k) => said !== styles[1][i]?.[k]).slice(0, 2).map((said) => `${row[0]} ${said}`))
        ok(`${route} wears the same styles as on a direct visit (${size.width})`, styles[0].length === styles[1].length && styles[0].length > 100 && apart.length === 0, [styles.map((x) => x.length), apart.slice(0, 4)])
        // Not to the last shade: the browser scales a turned picture a little differently from one visit to the next,
        // up to 16 of 255 on one piece of glass, also between two visits that never saw the front page.
        const worst = await shades(direct.page, ...shots)
        ok(`${route} looks the same as on a direct visit (${size.width})`, worst <= 24, worst)
      }
      await direct.close()
      await toured.close()
    }
  },

  async 'accessibility'(ok) {
    if (!axe || !existsSync(axe)) {
      console.log('SKIP  accessibility: axe-core not found; set AXE to its axe.min.js')
      return
    }
    const source = readFileSync(axe, 'utf8')
    const routes = [...Object.keys(PAGES), '/modes?m=zero', '/modes?m=hell', '/modes?m=ultra', '/start?h=codex', '/start?h=claude', '/start?h=none', '/console?h=codex', '/nowhere']
    await Promise.all([DESK, PHONE].map(async (size) => {
      const v = await visit('/how', { size })
      await v.page.evaluate(source)
      for (const route of routes) {
        await v.go(route)
        await v.page.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; await document.fonts.ready })
        for (const open of [false, true]) {
          // an answer is checked too: every group shows its longest one
          if (open) await v.page.evaluate(() => { for (const d of document.querySelectorAll('details')) { d.removeAttribute('name'); d.open = true } })
          const found = await v.page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations.map((x) => `${x.id} (${x.impact}): ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`))
          ok(`${route}${open ? ', every answer open' : ''} (${size.width})`, found.length === 0, found)
        }
        const hint = v.page.locator('.sx-exact button').first()
        if (!(await hint.count())) continue
        await hint.focus()
        ok(`${route}, an exact version can be opened (${size.width})`, await v.page.locator('.sx-exact [role=tooltip]:not([hidden])').first().isVisible())
        const found = await v.page.evaluate(async () => (await window.axe.run(document.querySelector('.sx-exact').parentElement, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((x) => x.id))
        ok(`${route}, an exact version open (${size.width})`, found.length === 0, found)
      }
      await v.close()
    }))
  },
}

/** The shipped table, read from source the same way the site reads it. */
async function table() {
  const { build } = require('esbuild')
  const out = await build({ entryPoints: [join(SITE, '../status/src/index.ts')], bundle: true, write: false, format: 'esm', platform: 'node' })
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
}

const wanted = Object.entries(groups).filter(([name]) => !process.env.ONLY || process.env.ONLY.split(',').some((part) => name.includes(part)))
await Promise.all(wanted.map(async ([name, run]) => {
  const ok = check(name)
  try {
    await run(ok)
  } catch (e) {
    ok('ran to its end', false, String(e).split('\n').slice(0, 3).join(' '))
  }
}))
await browser.close()
server.kill()
const failed = results.filter((r) => !r.pass).length
console.log(`\n${results.length - failed} passed, ${failed} failed. Headless Chromium: emulation, not a device.`)
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(results, null, 1))
process.exit(failed ? 1 : 0)
