/** Build crawlable, JavaScript-free reference guides, without changing HashRouter or installer paths. */
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const out = fileURLToPath(new URL('../dist/', import.meta.url))
const base = 'https://gaia-research.github.io/gaia-skill-heaven/'
const repo = 'https://github.com/gaia-research/gaia-skill-heaven'
const image = base + 'share/skill-heaven-logo.png'
const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const guides = [
  {
    slug: '', title: 'Skill Heaven guides: on-demand AI agent skills', label: 'Developer guides',
    description: 'Learn how to summon agent skills for one session, install the portable Agent Plugin, choose an entropy mode, and verify harness compatibility.',
    body: `<p>Skill Heaven is an open-source portable Agent Plugin for coding agents. Instead of loading every installed skill at the start of a session, summon the instructions you need when you need them. The skill is delivered to temporary storage, and the project is not changed by the summon itself.</p>
<h2>Choose a practical guide</h2><p>Start with the installation instructions if you are new. Read the summon workflow for the difference between skills and installation, and the modes guide when you want more or less automated selection.</p><p>These text-first guides require no JavaScript. For interactive choices, visit <a href="../">the Skill Heaven experience</a>.</p>`
  },
  {
    slug: 'install-agent-plugin/', title: 'Install Skill Heaven for Claude Code, Codex and other agents', label: 'Install the Agent Plugin',
    description: 'Install Skill Heaven from its Claude Code marketplace or portable Agent Plugin package; check prerequisites, client-specific registration and permissions.',
    body: `<p>Skill Heaven works inside a coding agent you already use. You need Git and Node.js 22 or newer. The Agent Plugin is the recommended path; launchers such as claude-zero and codex-zero are separate and optional.</p>
<h2>Claude Code marketplace</h2><p>In Claude Code, type these two commands:</p><pre><code>/plugin marketplace add gaia-research/gaia-skill-heaven
/plugin install skill-heaven@gaia-skill-heaven</code></pre>
<p>Open a new session. Try <code>/skill-heaven:summon</code> to request a specific skill or describe a task. Keep your agent’s usual permission policy.</p>
<h2>Codex, Pi, Hermes and Grok</h2><p>Skill Heaven is delivered as one portable Agent Plugin package. Its client-registration steps differ by harness; choose your agent in the <a href="../../#/start">interactive installer</a> rather than assuming every client uses the Claude Code commands. Antigravity support is partial; check the compatibility page before relying on the summon engine.</p>
<h2>Update or remove</h2><p>Clients may cache plugin copies. Follow their own update, reload or uninstall instructions in the <a href="../../#/commands">command reference</a>. Read the <a href="${repo}/blob/main/docs/AGENT-PLUGIN.md">package and client delivery documentation</a> before running an installer.</p>`
  },
  {
    slug: 'summon-agent-skills/', title: 'How to summon AI agent skills without permanent installation', label: 'On-demand skills with /summon',
    description: 'See how Skill Heaven finds, delivers and admits a SKILL.md for one coding-agent session, with temporary files, local relevance ranking and honest no-match responses.',
    body: `<p>A skill is a page of instructions, often a SKILL.md, that a coding agent can consult for a task. Skill Heaven offers an on-demand alternative to loading every skill automatically. One summon delivers one skill for the current session, from its source.</p>
<h2>Ask for a capability or an exact skill</h2><p>Try asking for help debugging a flaky test; the mechanism matches words against a public registry. You can also request a skill by name. Use the <a href="../../#/how?at=run">recorded summon walkthrough</a> to see a real response, files and a refusal before trying it locally.</p>
<h2>What gets written?</h2><p>The summon downloads a skill into a temporary directory, not into your project. The agent can then read SKILL.md and work from it. A skill cannot grant itself tool permissions, change the task or make untrusted code safe. Review the source before executing any accompanying scripts.</p>
<h2>What if nothing fits?</h2><p>Matching is by relevance alone, not a quality grade; there is an explicit no-match response. The list comes from the <a href="https://gaiaskilltree.com/">Gaia Skill Tree</a>, and the skill remains attributed to its original author. A loaded skill cannot be removed from the current session; the separate Skill Zero launcher can start the next session with the nearest clean catalogue.</p>`
  },
  {
    slug: 'skill-entropy-modes/', title: 'Skill Zero, Heaven, Hell and Ultra: agent skill entropy explained', label: 'Four skill entropy modes',
    description: 'Compare the four Skill Heaven modes on one entropy ladder and learn what each changes about automated skill selection, with provisional research boundaries.',
    body: `<p>Skill entropy describes how much skill variety and volume enters an agent session. Skill Heaven uses one ladder: zero, low, med, high, xhigh, max and ultra. A rung describes a direction, not a fixed skill count or a cap.</p>
<h2>Choose a direction</h2><dl>
<dt><code>/skill-zero</code> — zero</dt><dd>Applies the zero cut. In the Zero band, invoke <code>/summon</code> manually to ask for a skill by name or need. The separate optional Skill Zero launcher starts a new session from the nearest achievable clean catalogue.</dd>
<dt><code>/skill-heaven</code> — low to med</dt><dd>Converge: narrow the gap first; the agent can suggest skills, and you choose whether to summon one.</dd>
<dt><code>/skill-hell</code> — high to max</dt><dd>Explore: search around the gap and let the agent summon relevant skills as needed.</dd>
<dt><code>/skill-ultra</code> — ultra</dt><dd>With a goal, the provisioned campaign controller proposes a plan; operator approval is required before work begins. Then it steps through per-phase converge or explore rungs, gap by gap. Work outside the approved plan needs additional operator approval. Without a goal, Ultra is reference only. Check the current harness-specific capability before assuming full support.</dd>
</dl>
<h2>What is actually proven?</h2><p>The tool is live, while the research on quality and cost across the entropy curve remains provisional. Heaven and Hell use relevance ranking; the proposed stamp-based routing is not built. A mode is not an efficacy guarantee, a fixed count, a permission override or a measured token-saving result.</p><p>Explore <a href="../../#/modes">the interactive mode demonstration</a>, <a href="../../#/tested">what has been tested</a> and the <a href="${repo}/blob/main/docs/LADDER-FLOW.md">published ladder specification</a>.</p>`
  },
  {
    slug: 'compatibility/', title: 'Skill Heaven compatibility and evidence for coding agents', label: 'Compatibility and evidence',
    description: 'Check what is verified in Claude Code, Codex, Pi, Hermes and Grok, what is partial in Antigravity, and the limits of current benchmark evidence.',
    body: `<p>Skill Heaven ships from the public GitHub repository. Installation and live summon behavior have been checked in particular harness versions; neither that nor a passing static test is a blanket guarantee for every release or agent.</p>
<h2>Read the current record</h2><p>Claude Code has the most thorough fresh-install and live-session coverage. Codex, Pi, Hermes and Grok have earlier pinned probes. Antigravity is partial: its command loading and its summon-server support must not be conflated. Use the <a href="../../#/tested">live evidence and versions table</a> for the latest recorded release, and the <a href="${repo}/blob/main/docs/RELEASE-ACCEPTANCE.md">acceptance record</a> for the precise test environment.</p>
<h2>Benchmark limits</h2><p>A successful summon is evidence of delivery, not that it improves a task. The quality-and-cost entropy curve is a research question. Do not treat historical token measurements, relevance ranking or planned stamp-based routing as demonstrated gains. Follow <a href="https://research.gaiaskilltree.com/">Gaia Research</a> for published evidence and limitations.</p>
<h2>Inspect before running</h2><p>The source and license are public on <a href="${repo}">GitHub</a>. Start with the <a href="../../#/start">harness-specific installer</a> and keep normal permissions intact. Report reproducible problems on the repository’s issue tracker.</p>`
  },
]
const style = `html{color-scheme:dark}*{box-sizing:border-box}body{max-width:47rem;margin:0 auto;padding:2rem clamp(1.2rem,5vw,3rem) 4rem;background:#1b1a1c;color:#f1eee7;font:1rem/1.7 system-ui,sans-serif}a{color:#f0cb88;text-underline-offset:.2em;overflow-wrap:anywhere}nav{display:flex;gap:1rem;flex-wrap:wrap}header{padding-bottom:1.4rem;border-bottom:1px solid #77613e}header img{width:2rem;height:2rem;vertical-align:middle;margin-right:.5rem}h1{font-size:clamp(2rem,5vw,3.1rem);line-height:1.12;letter-spacing:-.035em;margin:2rem 0 1.2rem}h2{font-size:1.35rem;line-height:1.35;margin-top:2rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem;border-left:3px solid #f0cb88;background:#29262a}code{font-family:ui-monospace,monospace;font-size:.94em}dt{color:#f0cb88;font-weight:700;margin-top:1.2rem}dd{margin-left:0}aside{margin-top:2rem;border-top:1px solid #77613e}footer{margin-top:2rem;color:#c3bbaa;font-size:.9rem}a:focus-visible{outline:2px solid #f0cb88;outline-offset:4px}`
for (const page of guides) {
  const canonical = base + 'guides/' + page.slug
  const rel = page.slug ? '../../' : '../'
  const links = guides.filter(g => g !== page).map(g => `<li><a href="${rel}guides/${g.slug}">${escape(g.label)}</a></li>`).join('')
  const title = page.title + ' | Gaia Skill Heaven'
  const description = escape(page.description)
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title>
<meta name="description" content="${description}"><link rel="canonical" href="${canonical}"><link rel="icon" href="${rel}favicon.png">
<meta property="og:type" content="article"><meta property="og:site_name" content="Gaia Skill Heaven"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${description}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${image}"><meta property="og:image:alt" content="Skill Heaven logo">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}"><style>${style}</style></head>
<body><header><nav aria-label="Site navigation"><a href="${rel}"><img src="${rel}favicon.png" alt="">Skill Heaven</a><a href="${rel}guides/">Developer guides</a><a href="${rel}#/start">Interactive install</a></nav></header>
<main><h1>${escape(page.title)}</h1>${page.body}<aside><h2>Related guides</h2><ul>${links}</ul></aside></main>
<footer>Gaia Research · MIT-licensed software · <a href="${repo}">Source and issue tracker</a> · <a href="https://gaiaskilltree.com/">Gaia Skill Tree</a></footer></body></html>\n`
  const dir = join(out, 'guides', page.slug)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'index.html'), html)
}
await mkdir(join(out, 'share'), { recursive: true })
await copyFile(new URL('../src/assets/brand/skill-heaven-logo.png', import.meta.url), join(out, 'share', 'skill-heaven-logo.png'))
const urls = [base, ...guides.map(g => base + 'guides/' + g.slug)]
await writeFile(join(out, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n') + '\n</urlset>\n')
// The site lives below a shared host, so robots.txt must be managed at the host root;
// a project-path robots.txt would make no claims about crawler policy.
const index = await readFile(join(out, 'index.html'), 'utf8')
if (!index.includes('rel="canonical"') || !index.includes('guides/')) throw new Error('Homepage SEO or guide discovery missing')
console.log(`Static guide URLs: ${urls.length}; no new runtime dependencies`)
