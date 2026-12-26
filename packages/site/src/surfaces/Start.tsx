/**
 * /start: install. Pick the agent you use, get its exact steps, type the first
 * command. Everything that differs between harnesses is read from the compat
 * table in @gaia-skill-heaven/status, the same table the installer uses, so the
 * page cannot print a step the installer would not take.
 *
 * The choice lives in the address (`#/start?h=codex`). Nothing else is kept.
 */
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AGENT_PLUGIN_INSTALL,
  DEFAULT_PLAN_PATHS,
  LAUNCHER_INSTALL,
  planProfile,
  profileInstallerCommand,
  type HarnessPath,
  type RenderedStep,
  type ProfileId,
} from '@gaia-skill-heaven/status'
import { DOORS, SITE } from '../product'
import { CHECKED, RECEIPT } from '../release'
import { NONE, EXAMPLE, pasted, spell, useHarness } from '../site/harness'
import { HarnessPick } from '../site/HarnessPick'
import { PAGES, place } from '../site/nav'
import { Cmd, Exact, More, Out, Switch, Title } from '../site/parts'
import { Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import { useSystem, type System } from '../site/system'
import './start.css'

const PROFILES = [['core', 'Core'], ['full', 'Core + Console']] as const
const flagship = DOORS.find((d) => d.status === 'flagship')!

/** Claude Code installs from inside itself; every other harness needs the files on disk first. */
const inside = (h: HarnessPath) => !h.needsInstaller

/** The lines typed inside the harness: Core as published, and the console as one more. */
function insideSteps(h: HarnessPath, profile: ProfileId): string[] {
  const plan = planProfile(h, profile, 'register', DEFAULT_PLAN_PATHS)
  const extra = plan.kind === 'steps' ? plan.steps.filter((s) => s.piece === 'console').map((s) => s.run) : []
  return [...h.commands, ...extra]
}

export default function Start() {
  const { harness, choice, choose } = useHarness()
  const system = useSystem()
  const { platform, sigil, paths } = system
  const [asked] = useSearchParams()
  const [profile, setProfile] = useState<ProfileId>(asked.get('with') === 'console' ? 'full' : 'core')
  const first = spell('/summon', harness)
  const byHand = harness && !inside(harness) && harness.bin ? planProfile(harness, profile, 'register', paths) : null

  return (
    <Shell
      page="start"
      title="Install"
      scene={
        <Scene shot="start" className="inst">
          <div className="sx-head">
            <h1>Install Skill{'\u00a0'}Heaven</h1>
            <p className="sx-lede">It goes into a coding agent you already use. Pick yours.</p>
          </div>
          <HarnessPick />
          <section className="inst__steps pane" data-unlit={harness ? undefined : true} aria-live="polite" aria-label="Your steps">
            {!choice && (
              <div className="inst__wait">
                <h2>Two steps, whichever you use</h2>
                <ol className="inst__list">
                  <li>
                    <h3>Add the plugin</h3>
                    <p className="sx-dim">Two lines typed into {EXAMPLE.name}. For the others, one command in a terminal.</p>
                  </li>
                  <li>
                    <h3>Open a new session, and ask</h3>
                    <p className="sx-dim">
                      Say what you need in your own words. One skill comes back, with its name and its source.{' '}
                      <Link className="sx-link" to={place('how', 'run')}>See one summon</Link>
                    </p>
                  </li>
                </ol>
              </div>
            )}

            {choice === NONE && (
              <div className="inst__wait">
                <h2>You’ll need one of these first</h2>
                <p>
                  Skill Heaven works inside a coding agent. It doesn’t bring one. If you’re still choosing, {EXAMPLE.name} is
                  the one we’ve checked most thoroughly.
                </p>
                <button type="button" className="sx-plate" onClick={() => choose(EXAMPLE.id)}>Show the {EXAMPLE.name} steps</button>
              </div>
            )}

            {harness && (
              <>
                <div className="inst__top">
                  <h2>{harness.bin ? harness.name : 'Another agent'}</h2>
                  {!harness.fullBlocked && harness.bin && <Switch<ProfileId> label="What to install" value={profile} options={PROFILES} onPick={setProfile} />}
                </div>
                <Checked harness={harness} />
                {harness.bin && (
                  <p className="sx-small">
                    {profile === 'core' ? 'Core is all you need. The console' : 'The console'} adds a view of what was summoned.{' '}
                    {profile === 'full' && harness.id === 'agy' ? `On ${harness.name} it installs, but nobody has confirmed that it runs. ` : ''}
                    <Link className="sx-link" to={PAGES.console.to}>Do you want it?</Link>
                  </p>
                )}

                <ol className="inst__list">
                  <li>
                    {inside(harness) ? (
                      <>
                        <h3>Type these in {harness.name}</h3>
                        <div className="sx-cmds">
                          {insideSteps(harness, profile).map((run, i) => <Cmd key={run} run={run} label={`${harness.name} line ${i + 1}`} />)}
                        </div>
                        <p className="sx-small">Needs Node 22 or newer, and Git, on your computer.</p>
                      </>
                    ) : (
                      <>
                        <div className="inst__run">
                          <h3>Run this in a terminal</h3>
                          {system.choice}
                        </div>
                        <Cmd
                          run={harness.bin ? profileInstallerCommand(harness.id, profile, platform, true) : AGENT_PLUGIN_INSTALL[platform]}
                          sigil={sigil}
                          label="the install command"
                        />
                        <p className="sx-small">
                          {harness.bin && <>It puts the plugin in one folder and adds it to {harness.name}. </>}
                          Needs Node 22 or newer, and Git.
                          {platform === 'windows' && ' No signed-in session has been confirmed on Windows yet.'}
                        </p>
                      </>
                    )}
                  </li>
                  {!harness.bin && (
                    <li>
                      <h3>Point your agent at the plugin</h3>
                      <Cmd run={paths.pluginDir} sigil="" label="the plugin folder" />
                      <p className="sx-small">Use your agent’s own way of adding a plugin. No command works in all of them, and we haven’t tested yours.</p>
                    </li>
                  )}
                  <li>
                    <h3>{harness.id === 'pi' ? 'Open a new session, or type /reload. Then ask' : 'Open a new session, and ask'}</h3>
                    <Cmd run={first} take={pasted(first, harness)} arg="debug a flaky test" label="the first command" />
                    <p className="sx-small">
                      Say what you need in your own words. One skill comes back, with its name and its source.{' '}
                      <Link className="sx-link" to={place('how', 'run')}>See one summon</Link>
                    </p>
                  </li>
                </ol>
              </>
            )}
          </section>
        </Scene>
      }
    >

      <section aria-labelledby="before-h">
        <Title id="before-h">Before you install</Title>
        <div className="sx-rows">
          <Puts harness={harness} paths={paths} />
          {byHand?.kind === 'steps' && harness && (
            <More group="start" ask="Can I add it by hand?" answer="Yes. For a second agent you have to: the installer handles only one.">
              {profile === 'full' && <p>For a second agent this works with Core only. The folder holds one console, made for the first.</p>}
              <Step run={profile === 'core' ? AGENT_PLUGIN_INSTALL[platform] : profileInstallerCommand(harness.id, profile, platform)} sigil={sigil} label="the command that only puts the files on disk">This only puts the files on disk:</Step>
              <Steps steps={byHand.steps} sigil={sigil}>Then add the plugin yourself:</Steps>
              <p>What you add by hand, you also remove by hand. The uninstaller only takes back what the installer added.</p>
            </More>
          )}
          <More group="start" id="clean" ask="Can I start without my installed skills?" answer="Yes, with Skill Zero’s launcher. It’s a separate, optional install.">
            <p>
              Once a session has loaded a skill, you can’t unload it. Skill Zero’s launcher starts your agent without them in the
              first place, for that session only, and leaves your settings as they are.
            </p>
            {system.choice}
            <Cmd run={LAUNCHER_INSTALL[platform]} sigil={sigil} label="the launcher install command" />
            <p>Then, instead of <code>{EXAMPLE.bin}</code>, run:</p>
            <Cmd run={flagship.launch} sigil={sigil} label="the launcher" />
            <p>
              <code>{flagship.launch}</code> is the finished one. The others are prototypes: {DOORS.filter((d) => d !== flagship).map((d) => d.launch).join(', ')}.{' '}
              <code>agy-zero</code> keeps your installed skills unless you add <code>--isolate-home</code>.
            </p>
            <p>If {EXAMPLE.name} is on your computer, this installer adds the plugin to it as well.</p>
          </More>
          <More group="start" ask="Does it work on Windows?" answer="It installs there. A signed-in session hasn’t been confirmed.">
            <p>
              The PowerShell installer and the automated tests run on Windows. What’s missing is a person using it in a real
              session. If that’s you, we’d like to hear how it went.
            </p>
            <Out href={`${SITE.issuesUrl}/new/choose`}>Tell us on GitHub</Out>
          </More>
          <More group="start" ask="How do I take it out again?" answer={harness && inside(harness) ? 'One line in a terminal.' : 'One command. It takes back what it added.'}>
            <Link className="sx-link" to={place('commands', 'remove')}>Remove it</Link>
          </More>
        </div>
      </section>
    </Shell>
  )
}

/** How far this harness has been checked, in one sentence. The version it was checked on is there for whoever asks. */
function Checked({ harness }: { harness: HarnessPath }) {
  const more = <Link className="sx-link" to={PAGES.tested.to}>What’s tested</Link>
  if (harness.id === EXAMPLE.id) {
    return (
      <p className="inst__checked" data-is="ok">
        <b>Checked from install to session</b> in <span className="sx-keep"><Exact is={`${harness.name} ${RECEIPT.claude}, with Skill Heaven ${RECEIPT.pluginVersion}`}>live sessions</Exact>.</span>{' '}
        {!CHECKED && 'You’ll get a newer version than the one we checked. '}{more}
      </p>
    )
  }
  if (!harness.probedVersion) return <p className="inst__checked" data-is="open"><b>Not tested.</b> The plugin follows the open Agent Plugins format.</p>
  return (
    <p className="inst__checked" data-is="ok">
      <b>Worked</b> in <span className="sx-keep"><Exact is={`${harness.name} ${harness.probedVersion}`}>a live test</Exact>,</span> with an earlier version of Skill Heaven. {more}
    </p>
  )
}

function Puts({ harness, paths }: { harness: HarnessPath | null; paths: System['paths'] }) {
  const ask = 'What does it put on my computer?'
  if (harness && inside(harness)) {
    return (
      <More group="start" ask={ask} answer={`What ${harness.name} keeps for any plugin, and temporary files. Nothing in your project.`}>
        <p>
          {harness.name} stores its own copy, remembers where it came from, and starts the plugin’s small server with each
          session. The server waits until it’s asked. Core adds no hooks. The console adds two, which run when a session starts
          or resumes. The rest of your settings, your skills and your repository are left alone.
        </p>
        <Link className="sx-link" to={place('commands', 'files')}>Where every file goes</Link>
      </More>
    )
  }
  return (
    <More group="start" ask={ask} answer="One folder, what your agent keeps for any plugin, and temporary files. Nothing in your project.">
      <pre className="sx-print">{paths.marketplaceDir.replace(/\/marketplace$/, '')}</pre>
      <p>
        The folder holds the plugin and its uninstaller. The plugin is added with the agent’s own plugin command, and most
        agents then keep a copy of their own. The rest of your settings, your skills and your repository are left alone.
      </p>
      <Link className="sx-link" to={place('commands', 'files')}>Where every file goes</Link>
    </More>
  )
}

const Step = ({ run, sigil, label, children }: { run: string; sigil: string; label: string; children: ReactNode }) => (
  <>
    <p>{children}</p>
    <Cmd run={run} sigil={sigil} label={label} />
  </>
)

/** Steps as the shipped table gives them: some for a terminal, some for the agent itself. */
export function Steps({ steps, sigil, children }: { steps: readonly RenderedStep[]; sigil: string; children?: ReactNode }) {
  return (
    <>
      {children && <p>{children}</p>}
      <div className="sx-cmds">
        {steps.map((s, i) => <Cmd key={`${s.run}-${i}`} run={s.run} sigil={s.where === 'harness' ? '›' : sigil} label={`step ${i + 1}`} />)}
      </div>
    </>
  )
}
