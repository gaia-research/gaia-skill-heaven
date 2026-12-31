/** Validate the actual deploy output, not merely the source templates. */
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const base = 'https://gaia-research.github.io/gaia-skill-heaven/'
const paths = ['', 'guides/', 'guides/install-agent-plugin/', 'guides/summon-agent-skills/', 'guides/skill-entropy-modes/', 'guides/compatibility/']
const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8')
assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), paths.map(p => base + p))
const titles = new Set(), descriptions = new Set()
for (const path of paths) {
  const html = await readFile(join(dist, path, 'index.html'), 'utf8')
  assert.equal([...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].length, 1)
  assert.ok(html.includes(`rel="canonical" href="${base + path}"`))
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1]
  const description = html.match(/name="description"\s+content="([^"]+)"/s)?.[1]
  assert.ok(title && description, path + ': metadata')
  assert.ok(!titles.has(title) && !descriptions.has(description), path + ': unique metadata')
  titles.add(title); descriptions.add(description)
  assert.equal((html.match(/<h1>/g) || []).length, 1, path + ': one H1')
  assert.ok(html.includes('property="og:url" content="' + base + path + '"'))
  assert.ok(!html.includes('skill-heaven.dev'), path + ': no deferred host')
  assert.ok(!html.includes('name="robots" content="noindex"'), path + ': no unintended noindex')
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const u = new URL(href, base + path)
    if (!u.href.startsWith(base) || u.hash) continue
    const local = u.pathname.slice(new URL(base).pathname.length)
    assert.ok((await stat(join(dist, local, 'index.html'))).isFile(), path + ': broken crawl link ' + href)
  }
  if (path) {
    assert.ok(!/<script\b/.test(html), path + ': JavaScript-free')
    assert.ok(html.includes('<p>') && html.includes('<h2>'), path + ': meaningful text')
  } else {
    for (const p of paths.slice(1)) assert.ok(html.includes(`href="./${p}"`), 'homepage guide discovery: ' + p)
  }
}
const modes = await readFile(join(dist, 'guides/skill-entropy-modes/index.html'), 'utf8')
for (const requirement of [
  'Applies the zero cut.',
  'invoke <code>/summon</code> manually',
  'separate optional Skill Zero launcher starts a new session',
  'operator approval is required before work begins',
  'Work outside the approved plan needs additional operator approval',
  'Without a goal, Ultra is reference only',
]) assert.ok(modes.includes(requirement), 'mode contract: ' + requirement)
assert.ok((await stat(join(dist, 'share/skill-heaven-logo.png'))).size > 0)
console.log('SEO deploy-output check: six canonical, linked indexable pages; five JavaScript-free guides; unique metadata and existing share image.')
