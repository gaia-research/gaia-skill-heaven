import { HARNESS_PATHS } from '@gaia-skill-heaven/status'
import { DOSES, SITE } from '../product'
import { NOT_CLAIMED, RECEIPT, RELEASE, SHIPPED } from '../release'
import { CURRENT } from '../site/current'
import { EXAMPLE } from '../site/harness'
import { Cmd, More, Out } from '../site/parts'
import { Shell } from '../site/Shell'
import './tested.css'

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const n = (v: number) => v.toLocaleString('en-US')
const { checks } = CURRENT

/** What we checked, on what, and what nobody has shown. Both halves are written equally plainly. */
export default function Tested() {
  return (
    <Shell page="tested" title="What’s tested">
      <div className="sx-head">
        <h1><span>What we checked.</span> <span>What we didn’t.</span></h1>
        <p className="sx-lede">
          The tool works, and this is how we know. Whether it makes your agent better is a different question, and it’s still
          open.
        </p>
      </div>

      <div className="vers">
        <section aria-labelledby="now-h">
          <h2 id="now-h">{CURRENT.version}</h2>
          <p className="vers__what">What you install today</p>
          {checks ? (
            <>
              <p>
                <b data-is="ok">Checked</b> on {day(checks.date)}: the public install, the upgrade from {RECEIPT.pluginVersion}, the removal, a
                real summon and a refusal.
              </p>
              <p><b data-is="open">Not yet:</b> a signed-in {EXAMPLE.name} session on this version.</p>
              <Out href={checks.receipt}>Read the record</Out>
            </>
          ) : (
            <p><b data-is="open">Not recorded here yet.</b> The last version with a record is on the right.</p>
          )}
        </section>
        <section aria-labelledby="full-h">
          <h2 id="full-h">{RECEIPT.pluginVersion}</h2>
          <p className="vers__what">The last full check</p>
          <p>
            <b data-is="ok">{RECEIPT.passed} of {RECEIPT.total} checks passed</b> on {day(RECEIPT.date)}, from a fresh install to live
            sessions in {EXAMPLE.name} {RECEIPT.claude}.
          </p>
          <p>They didn’t cover everything that was new in that version.</p>
          <Out href={`${SITE.repoUrl}/commit/${RECEIPT.commit}`}>See the commit that was tested</Out>
        </section>
      </div>

      <section id="unproven" className="open" aria-label="What isn’t proven, and what isn’t built">
        <Open title="Nobody has shown that…" of="unproven" />
        <Open title="Not built yet" of="unbuilt" />
      </section>

      <section id="agents" aria-labelledby="agents-h">
        <div className="agents__head">
          <h2 id="agents-h">Agent by agent</h2>
          <p className="sx-small">A live session means somebody was signed in and used it there. Automated checks have no account: they start the program and look at how the plugin fits.</p>
        </div>
        <div className="agents">
          <table aria-labelledby="agents-h">
            <thead>
              <tr><th scope="col">Agent</th><th scope="col">Last live session</th><th scope="col">Automated checks</th></tr>
            </thead>
            <tbody>
              {HARNESS_PATHS.filter((h) => h.bin).map((h) => (
                <tr key={h.id}>
                  <th scope="row">{h.name}</th>
                  <td>{h.id === EXAMPLE.id ? RECEIPT.claude : h.probedVersion}{h.id === EXAMPLE.id && <small>full check</small>}</td>
                  <td>{checks?.pinned[h.id] ?? 'none for this version'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="deep-h">
        <h2 id="deep-h">For the careful</h2>
        <div className="sx-rows">
          <More group="tested" ask={`What were the ${RECEIPT.total} checks?`} answer="Five groups, from the installer to live sessions.">
            {RECEIPT.groups.map((g) => (
              <div key={g.title} className="record">
                <h3>{g.title}</h3>
                <ul>{g.items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
            <p>{RECEIPT.platform}, Node {RECEIPT.node}, commit <code>{RECEIPT.commit.slice(0, 7)}</code>.</p>
          </More>
          <More group="tested" ask="Can I run them myself?" answer="Yes, from a copy of the repository.">
            <Cmd run="node scripts/release-acceptance.mjs --no-live" sigil="$" label="the acceptance command" />
            <p>It installs into a throwaway folder and leaves your own setup alone. Without <code>--no-live</code> it also uses your {EXAMPLE.name} account.</p>
            <Out href={RELEASE.links.script}>Read the script</Out>
          </More>
          <More group="tested" ask="What exactly do you claim?" answer="Eleven things, each with what it rests on.">
            <dl className="claims">
              {SHIPPED.map((s) => (
                <div key={s.id}>
                  <dt>{s.title}</dt>
                  <dd>{s.claim}</dd>
                  <dd>{s.proof}</dd>
                </div>
              ))}
            </dl>
          </More>
          <More group="tested" ask="What about the token figures?" answer="They’re history. Don’t plan around them.">
            <p>
              The front page shows a clean start at {n(DOSES.productFloor)} tokens, {DOSES.deltaVsNative} against an ordinary one. That was
              measured once, on {EXAMPLE.name} {DOSES.measuredOn.claude} on {day(DOSES.measuredOn.date)}, before the summon server was part of a
              clean start. What you’d start with today hasn’t been measured again.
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
      <h2>{title}</h2>
      <dl>
        {NOT_CLAIMED.filter((item) => item.kind === of).map((item) => (
          <div key={item.id}>
            <dt>{item.title}</dt>
            <dd>{item.body}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
