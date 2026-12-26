#!/usr/bin/env node
// Records what the SHIPPED summon engine answers, for the demonstrations on the site.
//
//   node packages/site/scripts/capture-runs.mjs
//
// It starts plugins/skill-heaven/mcp/skill-summon.mjs the way a client does, over
// stdio, inside a throwaway git repository, asks the questions below, and writes the
// answers to src/data/runs.json. No model takes part and nothing summoned is executed.
// The pages print this file and add only their own explanations, so a demonstration
// can be out of date but it cannot be made up. Run it again after a release.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = join(HERE, '../../../plugins/skill-heaven')
const BUNDLE = join(PLUGIN, 'mcp/skill-summon.mjs')
const OUT = join(HERE, '../src/data/runs.json')

const work = mkdtempSync(join(tmpdir(), 'site-capture-'))
const repo = join(work, 'my-project')
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
execFileSync('git', ['init', '-q', '-b', 'main', repo])
writeFileSync(join(repo, 'package.json'), '{ "name": "my-project", "private": true }\n')
git('add', '.')
git('-c', 'user.name=capture', '-c', 'user.email=capture@example.invalid', 'commit', '-q', '-m', 'start')

const server = spawn(process.execPath, [BUNDLE], { cwd: repo, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, TMPDIR: work } })
let buffer = ''
let last = 0
const waiting = new Map()
server.stdout.on('data', (chunk) => {
  buffer += chunk
  for (let end; (end = buffer.indexOf('\n')) >= 0; ) {
    const line = buffer.slice(0, end).trim()
    buffer = buffer.slice(end + 1)
    if (!line) continue
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  }
})
const send = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const ask = (method, params) =>
  new Promise((resolve, reject) => {
    const id = ++last
    const timer = setTimeout(() => reject(new Error(`${method} did not answer`)), 45_000)
    waiting.set(id, (message) => {
      clearTimeout(timer)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    })
    send({ id, method, params })
  })
const tool = async (name, args) => (await ask('tools/call', { name, arguments: args }))

const card = (c) => ({ id: c.id, name: c.name, ...(c.title ? { title: c.title } : {}), ...(c.description ? { description: c.description } : {}), level: c.level, sourceUrl: c.sourceUrl })
const others = (r) => (r.alternatives ?? []).map((a) => ({ id: a.id, about: a.about, admitted: a.admitted, ...(a.why ? { why: a.why } : {}) }))
const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => ({ path: relative(dir, join(f.parentPath ?? f.path, f.name)), bytes: statSync(join(f.parentPath ?? f.path, f.name)).size }))
    .sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))

async function summon(query, surface) {
  const preview = (await tool('summon', { query, surface, preview: true })).structuredContent
  const result = (await tool('summon', { query, surface })).structuredContent
  const s = result.summoned[0]
  return {
    query,
    surface,
    card: { ...card(preview.previewed[0]), ...card(s), title: preview.previewed[0].title, description: preview.previewed[0].description },
    delivered: { folder: s.path.replace(work, '<temp>').replace(/skill-summon-session-[^/]+/, 'skill-summon-session-…'), files: files(s.path), sha256: s.sha256 },
    ranking: result.ranking?.method ?? result.ranking ?? null,
    alternatives: others(result),
    repo: { status: git('status', '--short'), sentence: git('status').split('\n').at(-1) },
  }
}

try {
  await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'site-capture', version: '1' } })
  send({ method: 'notifications/initialized' })

  const hand = await summon('debug a flaky test, find the root cause', 'any')
  const s = (await tool('summon', { query: 'write a product requirements document', surface: 'heaven', preview: true })).structuredContent
  const suggest = { query: s.query, surface: s.surface, card: card(s.previewed[0]), summoned: s.summoned.length, alternatives: others(s) }
  const explore = await summon('review this code for security problems', 'hell')
  const n = (await tool('summon', { query: 'water my houseplants while I am away', surface: 'any' })).structuredContent
  const refuse = { query: n.query, reason: n.noMatch.reason, summoned: n.summoned.length, closest: n.noMatch.topCandidates }

  const goal = 'The checkout test fails about one run in five. Find out why, fix it, and make sure it stays fixed.'
  const plan = {
    op: 'plan',
    goal,
    strategy: 'Settle the cause first, then look wider for how others keep such tests stable, then review the change before it lands.',
    phases: [
      { name: 'Find the cause', why: 'no fix before the failure can be repeated', rung: 'low', queries: ['debug a flaky test, find the root cause'], skills: ['obra/systematic-debugging'], units: ['repeat the failure on demand', 'name the cause'] },
      { name: 'Fix it, looking wider', why: 'there may be a better way to write this test', rung: 'high', queries: ['test-driven development', 'write reliable tests'], skills: ['obra/test-driven-development'], units: ['write the failing test', 'make it pass'] },
      { name: 'Review', why: 'a second reading before it lands', rung: 'low', queries: ['obra/requesting-code-review'], skills: ['obra/requesting-code-review'], units: ['review the change'] },
    ],
    automatic: ['reading the code', 'running the tests'],
    humanOnly: ['pushing the branch'],
    acceptanceCommands: ['npm test'],
    recoverLimit: 2,
    reopenLimit: 1,
    sessionRetention: 24,
  }
  const planned = await tool('campaign', plan)
  const text = planned.content.map((c) => c.text ?? '').join('\n')

  const version = JSON.parse(readFileSync(join(PLUGIN, 'plugin.json'), 'utf8')).version
  const out = {
    note: 'Written by packages/site/scripts/capture-runs.mjs from the shipped engine. Do not edit by hand.',
    captured: new Date().toISOString().slice(0, 10),
    plugin: version,
    engineSha256: createHash('sha256').update(readFileSync(BUNDLE)).digest('hex'),
    source: n.source,
    hand,
    suggest,
    explore,
    refuse,
    plan: { goal, text: text.replaceAll(work, '<temp>') },
  }
  writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`)
  console.log(`runs.json: engine ${version}, ${out.captured}\n  by hand  ${hand.card.id} (${hand.delivered.files.length} files) · repo ${hand.repo.status === '' ? 'clean' : 'CHANGED'}\n  suggest  ${suggest.card.id} · summoned ${suggest.summoned}\n  explore  ${explore.card.id}\n  refuse   ${refuse.reason}`)
} finally {
  server.kill()
  rmSync(work, { recursive: true, force: true })
}
