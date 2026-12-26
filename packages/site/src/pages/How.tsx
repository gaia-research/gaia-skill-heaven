import { Link } from 'react-router-dom'
import runs from '../data/runs.json'
import { useHarness, spell } from '../site/harness'
import { Exact, Go, More, Raw } from '../site/parts'
import { PAGES, place } from '../site/nav'
import { Shell } from '../site/Shell'
import { HER } from './her'
import { ModeDoors } from './ModeDoors'
import { QUESTION } from './modes'
import './how.css'

const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`
const { hand, refuse } = runs
const names = (list: readonly { id: string }[]) => list.map((a) => a.id).join(', ')
const shipped = new Date(`${runs.captured}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What happens when somebody asks for a skill. One question, one recorded answer, and the doubts a careful reader has. */
export default function How() {
  const { harness } = useHarness()
  const summon = spell('/summon', harness)
  const near = refuse.closest[0]!

  return (
    <Shell page="how" title="How it works">
      <div className="how-head">
        <div className="sx-head">
          <h1><span>A skill for this session.</span> <span>Not the next one.</span></h1>
          <p className="sx-lede">
            A skill is a page of instructions your coding agent can read: how to debug, how to review, how to write a
            spec. Installed skills sit in every session, needed or not. That’s context bloat. With Skill Heaven you ask for
            one when you need it. Next time, it isn’t there.
          </p>
          <div className="sx-do">
            <Go to={PAGES.start.to}>Install</Go>
            <Link className="sx-link" to={place('how', 'run')}>See one summon</Link>
          </div>
        </div>
        <picture className="how-her">
          <source media="(max-width: 900px)" srcSet={HER.heaven.small} />
          <img src={HER.heaven.src} alt={HER.heaven.alt} width={HER.heaven.w} height={HER.heaven.h} />
        </picture>
        <Link className="sx-link how-who" to={PAGES.gaia.to}>That’s Lucy</Link>
      </div>

      <section id="run" aria-labelledby="run-h">
        <div className="how-title">
          <h2 id="run-h">One summon, start to finish</h2>
          <p className="sx-small">Recorded from the <Exact is={`Skill Heaven ${runs.plugin}`}>real engine</Exact> on {shipped}. Not a script.</p>
        </div>
        <ol className="how-run">
          <li>
            <div>
              <h3>You ask, in your own words</h3>
              <p>You don’t have to know what the skill is called, or that it exists.</p>
            </div>
            <pre><b>{summon}</b> {hand.query}</pre>
          </li>
          <li data-in>
            <div>
              <h3>One skill comes back</h3>
              <p>Your words are matched against a public list, on your machine. The runners-up are named too, in case you’d rather have one of those.</p>
            </div>
            <div className="how-out">
              <p className="how-card"><b>{hand.card.id}</b></p>
              <p>{hand.card.description}</p>
              <p>Also close: {names(hand.alternatives.slice(0, 3))}</p>
            </div>
          </li>
          <li data-in>
            <div>
              <h3>It waits in a temporary folder</h3>
              <p>Your agent opens <code>SKILL.md</code> and works from it. The text can advise. It can’t give itself permission to do anything.</p>
            </div>
            <div className="how-files">
              <table>
                <caption className="sr-only">The files that were delivered</caption>
                <tbody>
                  {hand.delivered.files.map((f) => <tr key={f.path}><th scope="row">{f.path}</th><td>{kb(f.bytes)}</td></tr>)}
                </tbody>
              </table>
            </div>
          </li>
          <li>
            <div>
              <h3>Your repository never noticed</h3>
              <p>The next session starts without the skill. The temporary files are cleared later.</p>
            </div>
            <pre><b>git status</b>{'\n'}{hand.repo.sentence}</pre>
          </li>
        </ol>
        <Raw ask="Show the full record" label="The full record of this summon" note={<><code>admitted: false</code> marks a close one that the engine wouldn’t bring unless it’s asked for by name.</>}>
          {JSON.stringify(hand, null, 2)}
        </Raw>
      </section>

      <section id="questions" aria-labelledby="questions-h">
        <h2 id="questions-h">Fair questions</h2>
        <div className="sx-rows">
          <More group="how" ask="Does it change my repository?" answer="A summon doesn’t. Your agent still can, as always.">
            <p>
              A summon writes to your system’s temporary folder: the skill, and a small cache. Nothing goes into your project.
              What your agent then does with the skill follows your usual permissions.
            </p>
            <Link className="sx-link" to={place('commands', 'files')}>Where every file goes</Link>
          </More>
          <More group="how" ask="Is a stranger’s skill safe to load?" answer="Not always. It arrives as text, never as permission, but a stranger wrote it.">
            <p>
              Summoning runs nothing. What comes back is marked as reference material: it can’t approve a command, widen
              your permissions or change the task, and your agent still asks whatever it would normally ask.
            </p>
            <p>
              None of that makes a bad skill good, and a skill can bring scripts that your agent may want to run. Every card
              links to its source, but a summon brings the skill in right away, and in Skill Hell the agent does that by itself.
              To read one first, stay out of Hell, follow that link, and only then ask for the skill by name.
            </p>
          </More>
          <More group="how" id="refusal" ask="What if nothing fits?" answer="It says so, and brings nothing.">
            <pre className="sx-print"><b>{summon} {refuse.query}</b>{'\n'}No match. Closest: {near.id}, score {near.score.toFixed(1)}. Needed: {near.floor.toFixed(1)}.{'\n'}Summoned: {refuse.summoned}</pre>
            <p>That one is a real refusal. Ask again in other words, or give an exact name such as <code>{hand.card.id}</code>.</p>
          </More>
          <More group="how" ask="Where do the skills come from?" answer="The Gaia Skill Tree, a public registry. Each skill stays in its author’s own repository.">
            <p>
              The list is read from the registry when you’re online. When you’re not, it’s the last list it saved, or the one
              inside the plugin. The skill itself comes from its author’s repository, or from the copy saved the last time you
              summoned it.{harness?.id === 'pi' && ' Pi keeps saved copies only until you close the session.'}
            </p>
            <Link className="sx-link" to={place('commands', 'settings')}>Use your own source</Link>
          </More>
          <More group="how" ask="How does it choose?" answer="By matching words. No model is asked.">
            <p>
              Ranking is by relevance alone. It isn’t a quality score, and test evidence doesn’t change the order yet.
            </p>
            <Link className="sx-link" to={place('tested', 'unproven')}>What isn’t proven</Link>
          </More>
          <More group="how" ask="Can it unload skills I already have?" answer="No. But you can start a session without them.">
            <p>
              Once a session has loaded a skill, nothing can take it out on request. To begin without your installed skills,
              start your agent with Skill Zero’s launcher. It’s a separate, optional install.
            </p>
            <Link className="sx-link" to={place('start', 'clean')}>Start clean</Link>
          </More>
        </div>
      </section>

      <section aria-labelledby="who-h">
        <div className="how-title">
          <h2 id="who-h">{QUESTION}</h2>
          <p className="sx-small">Asking by hand is only the start. The other modes are for when you don’t know what to ask for.</p>
        </div>
        <ModeDoors />
      </section>
    </Shell>
  )
}
