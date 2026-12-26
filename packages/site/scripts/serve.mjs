// One server for one run of the browser checks: dist/ through `vite preview`.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/**
 * Refuses a port that somebody already answers on: the checks would quietly look at that
 * site instead of this one. Started without npx, because stopping npx leaves the server
 * itself running, and it would be the one that answers next time.
 */
export async function serve(site, port) {
  const base = `http://127.0.0.1:${port}/`
  const answers = () => fetch(base).then((r) => r.ok, () => false)
  if (await answers()) throw new Error(`something already answers on ${base}. Stop it, or set PORT`)
  const vite = join(dirname(createRequire(join(site, 'package.json')).resolve('vite/package.json')), 'bin/vite.js')
  const child = spawn(process.execPath, [vite, 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: site, stdio: 'ignore' })
  process.once('exit', () => child.kill())
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1))
  for (let i = 0; i < 60 && child.exitCode === null; i++) {
    if (await answers()) return child
    await new Promise((r) => setTimeout(r, 250))
  }
  child.kill()
  throw new Error('vite preview did not start; run the site build first')
}
