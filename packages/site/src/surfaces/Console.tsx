/**
 * /console: what the optional console is, on your agent, and whether you want
 * it. The example on this page is a design fixture drawn by the real status
 * model and is labelled as one; every other state is at /console/states.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { buildConsoleView, renderConsoleText, type HarnessPath } from '@gaia-skill-heaven/status'
import { consoleFixtures } from '@gaia-skill-heaven/status/fixtures'
import { StatusLine } from '../instrument/StatusLine'
import { EXAMPLE, pasted, spell, useHarness } from '../site/harness'
import { Spelled } from '../site/HarnessPick'
import { PAGES, place } from '../site/nav'
import { Cmd, Go, More, Out, Title } from '../site/parts'
import { Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import './console.css'

/** What a person sees of it on each agent. The command that opens it comes from the compat table. */
const SEES: Record<string, { gets: string; but?: string }> = {
  claude: {
    gets: 'One line beside your own status line, and a pane with four sections that you open when you want it.',
    but: 'A preview, built on an early part of Claude Code that can still change. How it looks in the desktop app hasn’t been checked.',
  },
  pi: { gets: 'One status line, and a pane that you open when you want it.', but: 'Needs Pi 1.1 or newer.' },
  codex: { gets: 'A report, when you ask for it.', but: 'There is no status line here.' },
  grok: { gets: 'A report, when you ask for it.', but: 'There is no status line here.' },
  hermes: { gets: 'A report, when you ask for it.', but: 'There is no status line here.' },
  agy: { gets: 'A report, when you ask for it.', but: 'Provisional. It installs, but nobody has confirmed that it runs.' },
}

/** What a console can see where it is told more than what was summoned: its own trust list, in short. */
const READS: Record<string, string> = {
  claude: 'Summons, the mode you chose, and which files and agents your session opens.',
  pi: 'Summons, the mode you chose, and which files were read.',
  agy: 'What was summoned. More, if you give it the conversation’s transcript.',
}

const hasLine = (h: HarnessPath) => h.console.surfaces.status.level === 'native'

/** One invented session, limited to what this agent lets a console see. The line and the report are drawn from the same one. */
const example = (h: HarnessPath) => consoleFixtures(h.console.observes).working!.state

export default function Console() {
  const { harness } = useHarness()
  const h = harness?.bin ? harness : EXAMPLE
  const sees = SEES[h.id]!
  const session = example(h)
  const { read, rung } = h.console.observes
  const reads = read !== 'unavailable'
  return (
    <Shell
      page="console"
      title="The console"
      scene={
        <Scene shot="console" className="cons">
          <h1>You don’t need the console</h1>
          <div>
            <p className="sx-lede">
              Summoning and the modes work the same without it. It’s for people who like to see what was summoned
              {reads ? ', and whether their agent really opened it' : ''}.
            </p>
            {harness && !harness.bin && <p className="sx-dim">There is no console for other agents. This is how it looks in {EXAMPLE.name}.</p>}
          </div>
        </Scene>
      }
    >
      <div className="con">
        <div className="con__what">
          <h2>On {h.name}</h2>
          <p>{sees.gets}</p>
          {sees.but && <p className="sx-dim">{sees.but}</p>}
          <Cmd run={h.console.command!} label="the command that opens the console" />
          <Spelled label="Show it for" named />
          <Go to={`${PAGES.start.to}?h=${h.id}&with=console`}>Install with the console</Go>
        </div>
        <figure className="con__shot pane">
          <figcaption><b>Example.</b> An invented session, drawn by the code the console uses. Not yours.</figcaption>
          {hasLine(h) && <div className="con__line"><StatusLine status={session.status} mode="compact" /></div>}
          <pre role="region" tabIndex={0} aria-label="Example readout of the console, from an invented session"><code>{renderConsoleText(buildConsoleView(session, h))}</code></pre>
          <p className="con__key">
            {reads ? '“Rung” is the step you chose.' : `“Not observed” means ${h.name} doesn’t tell the console.`} “Ultra unavailable” means the
            console can’t follow a plan yet.
          </p>
        </figure>
      </div>

      <section aria-labelledby="con-h">
        <Title id="con-h">What it does to your session</Title>
        <div className="sx-rows">
          <Row
            ask="What does it read?"
            answer={READS[h.id] ?? 'Only what was summoned. It can’t see your mode, or whether a skill was opened.'}
          >
            {h.id === 'claude' ? (
              <p>
                It watches the results of the summon tool, the mode commands you type, and which files and agents your session opens. It
                adds two small hooks that run when a session starts or resumes. Both only read. If an Ultra plan was running, one of them
                reminds your agent of it.
              </p>
            ) : h.id === 'pi' ? (
              <p>It watches the results of the summon tool, the mode you chose and which files were read, in the session you have open.</p>
            ) : (
              <>
                <p>It reads the record of one summon session, if it’s given one. If not, it says “unknown” instead of guessing.</p>
                {h.id === 'agy' && <p>Give it the full transcript of this conversation instead, and it also reads the mode you chose and which files were opened.</p>}
              </>
            )}
          </Row>
          <Row ask="Does it write anything?" answer="Nothing of its own. What it knows ends with the session.">
            <p>The engine keeps its own folder for each session, with or without the console.</p>
            <Link className="sx-link" to={place('commands', 'files')}>Where every file goes</Link>
          </Row>
          <Row
            ask="Can it do anything by itself?"
            answer={
              h.id === EXAMPLE.id
                ? 'One thing: it can remind your agent of an Ultra plan that was running.'
                : reads ? 'No. It can fill in a command for you. You press Enter.' : 'No. It prints a report, when you ask for one.'
            }
          >
            {h.id === EXAMPLE.id && <p>That happens when a session is resumed or compacted. Everything else waits until you press Enter.</p>}
            <p>It never summons, refuses, approves or submits anything on its own.</p>
          </Row>
          <Row ask="Is a summoned skill always used?" answer="No. It arrives first. It counts once your agent opens it.">
            <p>
              Summoning delivers files and names them. The skill only starts to matter when your agent reads its{' '}
              <code>SKILL.md</code>. {reads
                ? 'The console shows which of the two has happened.'
                : `On ${h.name} the console can’t see that happen${h.id === 'agy' ? ' without the transcript' : ''}, so it says “read not observed”.`}
            </p>
          </Row>
          {h.id === EXAMPLE.id && rung !== 'unavailable' && (
            <Row ask="Does it show an Ultra plan while it runs?" answer="Not yet.">
              <p>It shows that you chose Ultra and prints “no campaign reported”, even while a plan is running. Ask for the plan itself instead:</p>
              <Cmd run={`${spell('/skill-ultra', h)} status`} take={pasted(`${spell('/skill-ultra', h)} status`, h)} label="the Ultra status command" />
              <Out href="https://github.com/gaia-research/gaia-skill-heaven/issues/308">Follow issue 308</Out>
            </Row>
          )}
          <Row ask="How do I get rid of it?" answer="Remove it, and Skill Heaven stays as it was.">
            {h.id === 'claude' ? (
              <Cmd run="/plugin uninstall skill-heaven-console@gaia-skill-heaven" label="the console removal" />
            ) : (
              <>
                <p>Run the install command again with Core. It takes the console out and leaves the rest.</p>
                <Link className="sx-link" to={`${PAGES.start.to}?h=${h.id}`}>The Core command</Link>
                <p>If you added the console by hand, take it out by hand instead.</p>
                <Link className="sx-link" to={place('commands', 'remove')}>Remove it by hand</Link>
              </>
            )}
          </Row>
        </div>
      </section>

      <p className="con__all sx-small">
        Designing or reviewing it? <Link className="sx-link" to="/console/states">Every state on one sheet</Link>
      </p>
    </Shell>
  )
}

const Row = ({ ask, answer, children }: { ask: string; answer: string; children: ReactNode }) => (
  <More group="console" ask={ask} answer={answer}>{children}</More>
)
