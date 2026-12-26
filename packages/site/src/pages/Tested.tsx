import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { HARNESS_PATHS } from '@gaia-skill-heaven/status'
import { DOSES, SITE } from '../product'
import { CHECKED, NOT_CLAIMED, RECEIPT, RELEASE, SHIPPED } from '../release'
import { HarnessMark } from '../harnessMarks'
import { EXAMPLE } from '../site/harness'
import { place } from '../site/nav'
import { Cmd, Exact, More, Out, Title } from '../site/parts'
import { Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import './tested.css'

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const n = (v: number) => v.toLocaleString('en-US')
/** The agents whose automated checks cover the plugin as well as the launcher (.github/workflows/harness-compat.yml). */
const PLUGIN_IN_CI = new Set(['claude', 'codex', 'pi', 'grok'])

/** What we checked, on what, and what nobody has shown. Both halves are written equally plainly. */
export default function Tested() {
  return (
    <Shell
      page="tested"
      title="What’s tested"
      scene={
        <Scene shot="tested" className="tested">
          <div className="sx-head">
            <h1><span>What we checked.</span> <span>What we didn’t.</span></h1>
            <p className="sx-lede">
              The tool works, and this is how we know. Whether it makes your agent better is a different question, and it’s still
              open.
            </p>
          </div>
        </Scene>
      }
    >
      <div className="vers">
        <section className="pane" aria-labelledby="full-h">
          <h2 id="full-h">{CHECKED ? 'What you install today' : 'The last version we checked in full'}</h2>
          <p className="vers__no">Version {RECEIPT.pluginVersion}</p>
          <p>
            <b data-is="ok">{RECEIPT.passed} of {RECEIPT.total} checks passed</b> on {day(RECEIPT.date)}: the public install, the launcher, the
            server, and <Exact is={`${EXAMPLE.name} ${RECEIPT.claude}`}>live sessions</Exact> in {EXAMPLE.name}.
          </p>
          {!CHECKED && <p><b data-is="open">Not yet:</b> version {RELEASE.pluginVersion}, the one you’d get now.</p>}
          <Out href={RELEASE.links.receipts}>Read the record</Out>
        </section>
        <section className="pane" data-unlit aria-labelledby="left-h">
          <h2 id="left-h">What that leaves out</h2>
          <p><b data-is="open">Not among them:</b> {RECEIPT.notCovered}.</p>
          <p>Heaven and Hell were watched in sessions of their own. The other agents had shorter tests, with earlier versions.</p>
          <Link className="sx-link" to={place('tested', 'claims')}>What we claim, and why</Link>
        </section>
      </div>

      <section id="unproven" className="open" aria-label="What isn’t proven, and what isn’t built">
        <Open title="Nobody has shown that…" of="unproven" />
        <Open title="Not built yet" of="unbuilt" />
      </section>

      <section id="agents" aria-labelledby="agents-h">
        <Title id="agents-h" note="In a live test, somebody was signed in and summoned a skill. Automated checks run on every change, with no account and no real model.">
          Agent by agent
        </Title>
        <div className="agents pane" data-unlit>
          <table aria-labelledby="agents-h">
            <thead>
              <tr><th scope="col">Agent</th><th scope="col">Live test</th><th scope="col">Automated checks</th></tr>
            </thead>
            <tbody>
              {HARNESS_PATHS.filter((h) => h.bin).map((h) => (
                <tr key={h.id}>
                  <th scope="row"><i aria-hidden="true"><HarnessMark id={h.id} harness={h.name} /></i>{h.name}</th>
                  <td>
                    <Exact is={`${h.name} ${h.id === EXAMPLE.id ? RECEIPT.claude : h.probedVersion}`}>
                      {h.id === EXAMPLE.id ? 'Start to finish' : 'One summon'}
                    </Exact>
                  </td>
                  <td>{PLUGIN_IN_CI.has(h.id) ? 'Plugin and launcher' : 'Launcher only'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="deep-h">
        <Title id="deep-h">For the careful</Title>
        <div className="sx-rows">
          <More group="tested" ask={`What were the ${RECEIPT.total} checks?`} answer="Five groups, from the installer to live sessions.">
            <p>In the record’s own words:</p>
            {RECEIPT.groups.map((g) => (
              <div key={g.title} className="record">
                <h3>{g.title}</h3>
                <ul>{g.items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
            <Out href={`${SITE.repoUrl}/commit/${RECEIPT.commit}`}>See the commit that was tested</Out>
          </More>
          <More group="tested" ask="Can I run them myself?" answer="Yes, from a copy of the repository.">
            <Cmd run="node scripts/release-acceptance.mjs --no-live" sigil="$" label="the acceptance command" />
            <p>It installs into a throwaway folder and leaves your own setup alone. Without <code>--no-live</code> it also uses your {EXAMPLE.name} account.</p>
            <Out href={RELEASE.links.script}>Read the script</Out>
          </More>
          <More group="tested" id="claims" ask="What exactly do you claim?" answer={`${SHIPPED.length} things, each with what it rests on.`}>
            <dl className="claims">
              {SHIPPED.map((s) => (
                <div key={s.id}>
                  <dt>{s.title}</dt>
                  <dd>{s.claim}</dd>
                  <dd>{s.proof}{s.sources?.map((at) => <Fragment key={at.href}> <Out href={at.href}>{at.label}</Out></Fragment>)}</dd>
                </div>
              ))}
            </dl>
          </More>
          <More group="tested" ask="What about the token figures?" answer="They’re history. Don’t plan around them.">
            <p>
              The front page shows a clean start at {n(DOSES.productFloor)} tokens, {DOSES.deltaVsNative} against an ordinary one. That was
              measured <Exact is={`${EXAMPLE.name} ${DOSES.measuredOn.claude}`}>once</Exact>, on {day(DOSES.measuredOn.date)}, before the summon server
              was part of a clean start. What you’d start with today hasn’t been measured again.
            </p>
            <p>
              The clean start has a saved record. The ordinary start it’s compared with doesn’t, so read the difference as
              background, not as a result.
            </p>
            <Out href="https://github.com/gaia-research/gaia-research/blob/main/content/reports/hh-benchmark/claim-index.md">See which figures have a record</Out>
          </More>
          <More group="tested" ask="Where does the research happen?" answer="At Gaia Research, in the open.">
            <p>
              The open question is what happens as more skills enter a session. We expect it to help, and then to stop helping. Finding
              that point is the work.
            </p>
            <Out href={RELEASE.links.research}>Follow the research</Out>
          </More>
        </div>
      </section>
    </Shell>
  )
}

function Open({ title, of }: { title: string; of: (typeof NOT_CLAIMED)[number]['kind'] }) {
  return (
    <div data-of={of}>
      <Title id={`${of}-h`}>{title}</Title>
      <dl>
        {NOT_CLAIMED.filter((item) => item.kind === of).map((item) => (
          <div key={item.id} className="pane" data-empty>
            <dt>{item.title}</dt>
            <dd>{item.body}{item.source && <> <Out href={item.source.href}>{item.source.label}</Out></>}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
