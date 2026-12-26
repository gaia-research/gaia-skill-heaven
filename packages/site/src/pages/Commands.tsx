import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AGENT_PLUGIN_INSTALL,
  LAUNCHER_INSTALL,
  planProfile,
  profileInstallerCommand,
  type HarnessPath,
  type PlanOp,
  type ProfileId,
  type RenderedStep,
} from '@gaia-skill-heaven/status'
import runs from '../data/runs.json'
import { INSTALL, SITE, type Platform, type SurfaceId } from '../product'
import { EXAMPLE, fullName, pasted, spell, useHarness } from '../site/harness'
import { Spelled } from '../site/HarnessPick'
import { PAGES, place } from '../site/nav'
import { Light } from '../site/Light'
import { Cmd, More, Out, Switch, Title } from '../site/parts'
import { Scene } from '../site/Scene'
import { Shell } from '../site/Shell'
import { useSystem, type System } from '../site/system'
import { ultraNote } from '../site/ultra'
import { MODES } from './modes'
import './commands.css'

const UNINSTALL: Record<Platform, string> = {
  posix: AGENT_PLUGIN_INSTALL.uninstall,
  windows: '& "$env:LOCALAPPDATA\\gaia-skill-heaven-agent-plugin\\uninstall.ps1"',
}
/** What each installer leaves on disk (install-agent-plugin.*, install.*), as each system spells it. */
const PLUGIN_AT: Record<Platform, string> = { posix: AGENT_PLUGIN_INSTALL.root, windows: '$env:LOCALAPPDATA\\gaia-skill-heaven-agent-plugin' }
const LAUNCHERS_AT: Record<Platform, string> = { posix: '$HOME/.local/share/gaia-skill-heaven', windows: '$env:LOCALAPPDATA\\gaia-skill-heaven' }
const BIN_AT: Record<Platform, string> = { posix: '$HOME/.local/bin', windows: '$env:USERPROFILE\\.local\\bin' }

const steps = (h: HarnessPath, profile: ProfileId, op: PlanOp, paths: System['paths']): readonly RenderedStep[] => {
  const plan = planProfile(h, profile, op, paths)
  return plan.kind === 'steps' ? plan.steps : []
}
/** Everything the engine leaves in the temporary folder starts with the same name. */
const SWEEP: Record<Platform, string> = {
  posix: 'rm -rf "${TMPDIR:-/tmp}"/skill-summon-*',
  windows: 'Remove-Item -Recurse -Force "$env:TEMP\\skill-summon-*"',
}
/** Where a harness reads its own variables from, and where the plugin's settings do the job. */
const BY_VARIABLE = new Set(['codex', 'grok', 'pi', 'hermes'])
const OWN_SOURCE = new Set(['codex', 'grok', 'pi'])
/** Agents that load a copy of their own. Pi runs the plugin from the folder the installer made. */
const KEEPS_COPY = new Set(['codex', 'grok', 'hermes', 'agy'])
/** The table's own line for forgetting the marketplace, on the agents that keep one. */
const forget = (h: HarnessPath): readonly RenderedStep[] =>
  h.marketplace ? [{ where: 'shell', run: h.marketplace.remove.join(' '), argv: [...h.marketplace.remove], effect: '', piece: 'core' }] : []

/** Everything a person types, and everything they ask once they use it. A page to come back to, not one to read. */
export default function Commands() {
  const { harness } = useHarness()
  const h = harness ?? EXAMPLE
  const isClaude = h.id === EXAMPLE.id
  const system = useSystem()
  const { platform, sigil, paths } = system
  const say = (c: string) => spell(c, harness)
  const full = fullName('/summon', harness)
  const named = h.bin ? h.name : 'other agents'

  return (
    <Shell
      page="commands"
      title="Commands"
      scene={
        <Scene shot="commands" className="cmds">
          <div className="cmds__head">
            <h1>What to type</h1>
            <Spelled />
          </div>
          <div className="type">
            <Type run={say('/summon')} arg="debug a flaky test" of="summon">Brings one skill for what you need.</Type>
            <Type run={say('/summon')} arg={runs.hand.card.id} of="summon">Brings exactly that skill.</Type>
            <Type run={say('/skill-heaven')} arg="low or med" of="heaven">Narrow it down: it asks until the problem is clear, then closes in on it.</Type>
            <Type run={say('/skill-hell')} arg="high, xhigh or max" of="hell">Go wide: it searches around the problem, and brings in skills by itself.</Type>
            {ultraNote(harness) ? (
              <Type name="Skill Ultra" of="ultra">{ultraNote(harness)}</Type>
            ) : (
              <Type run={say('/skill-ultra')} arg="your goal" of="ultra">
                One plan for a long job, approved once. Add <code>status</code> to see where it is, <code>stop</code> to end it.
              </Type>
            )}
            <Type run={say('/skill-zero')} of="zero">Back to nothing automatic.</Type>
          </div>
        </Scene>
      }
    >
      <section id="settings" aria-labelledby="settings-h">
        <Title id="settings-h">Settings</Title>
        <div className="sx-rows">
          <More group="cmd" id="off" ask="Turn summoning off" answer={isClaude || BY_VARIABLE.has(h.id) ? 'One setting refuses every summon, even one you type.' : `Not tested in ${named}.`}>
            {isClaude && (
              <>
                <Cmd run="/plugin configure skill-heaven@gaia-skill-heaven" label="the settings command" />
                <p>Set “Zero cuts” to <code>all</code>. It’s saved in your {h.name} settings, and holds until you set it back to <code>temporary</code>.</p>
                <p>If you start with <code>claude-zero</code>, set the variable <code>SKILL_HEAVEN_ZERO_CUTS</code> to <code>all</code> instead.</p>
              </>
            )}
            {BY_VARIABLE.has(h.id) && (
              <>
                {system.choice}
                <Cmd run={system.set('SKILL_HEAVEN_ZERO_CUTS', 'all')} sigil={sigil} label="the variable that turns summoning off" />
                <p>Set it in the terminal you start {h.name} from. It lasts until you close that terminal.</p>
              </>
            )}
            {!isClaude && !BY_VARIABLE.has(h.id) && <p>In some agents one setting refuses every summon. To be sure in yours, remove the plugin.</p>}
          </More>
          <More group="cmd" ask="Use your own skills" answer={isClaude || OWN_SOURCE.has(h.id) ? 'Point it at a GitHub repository of your own.' : h.bin ? `Not in ${named} yet.` : `Not tested in ${named}.`}>
            {isClaude && (
              <>
                <Cmd run="/plugin configure skill-heaven@gaia-skill-heaven" label="the settings command" />
                <p>Set “Skill URL” to the address of the repository. With <code>claude-zero</code>, set the variable <code>SKILL_SOURCE</code> instead.</p>
              </>
            )}
            {OWN_SOURCE.has(h.id) && (
              <>
                {system.choice}
                <Cmd run={system.set('SKILL_SOURCE', 'https://github.com/mattpocock/skills')} sigil={sigil} label="the variable that sets the source" />
                <p>Put your repository’s address there, in the terminal you start {h.name} from.</p>
              </>
            )}
            {!isClaude && !OWN_SOURCE.has(h.id) && (
              <p>{h.bin ? `There is no setting for it. ${h.name} reads from the Gaia Skill Tree.` : <>The variable <code>SKILL_SOURCE</code> may work in yours.</>}</p>
            )}
            <p>
              Most GitHub repositories with folders that hold a <code>SKILL.md</code> will do. A private one needs a login that Git
              has already saved. If an author marked a skill for people only, the agent is told to leave it alone: you have to ask
              for it.
            </p>
          </More>
          <More group="cmd" ask="See what was summoned" answer="With the console, if you want one.">
            <p>It’s optional. What it shows depends on your agent.</p>
            <Link className="sx-link" to={PAGES.console.to}>Do you want it?</Link>
          </More>
        </div>
      </section>

      <section id="care" aria-labelledby="care-h">
        <Title id="care-h">Looking after it</Title>
        <div className="sx-rows">
          <Update h={h} system={system} />
          <More group="cmd" id="remove" ask="Remove it" answer={isClaude ? 'One line in a terminal.' : 'One command takes back what the installer added.'}>
            {isClaude ? (
              <>
                <Lines of={steps(h, 'core', 'remove', paths)} sigil={sigil} />
                <p>If you added the console, take it out as well:</p>
                <Lines of={steps(h, 'full', 'remove', paths).filter((s) => s.piece === 'console')} sigil={sigil} />
                <p>To make {h.name} forget the address it came from:</p>
                <Lines of={forget(h)} sigil={sigil} />
              </>
            ) : (
              <>
                {system.choice}
                <Cmd run={UNINSTALL[platform]} sigil={sigil} label="the uninstall command" />
                {steps(h, 'full', 'remove', paths).length > 0 && (
                  <>
                    <p>If you added the plugin to {h.name} by hand, take it out by hand before you run that. Skip the console if you never added it:</p>
                    <Lines of={[...steps(h, 'full', 'remove', paths), ...forget(h)]} sigil={sigil} />
                  </>
                )}
              </>
            )}
            <p>
              {h.id === 'pi'
                ? 'Pi deletes its temporary files when you close the session. If it crashed, this clears what it left:'
                : 'Temporary files stay until you or your system clear them. Close your agents first, and this clears them:'}
            </p>
            {isClaude && system.choice}
            <Cmd run={SWEEP[platform]} sigil={sigil} label="the command that clears temporary files" />
            <p>Launchers have an uninstaller of their own. It also takes the plugin out of {EXAMPLE.name}, if the launchers put it there:</p>
            <Cmd run={platform === 'windows' ? `& "${INSTALL.uninstallPs1}"` : LAUNCHER_INSTALL.uninstall} sigil={sigil} label="the launchers’ uninstall command" />
          </More>
          <More group="cmd" id="files" ask="Where every file goes" answer={`${isClaude ? `${h.name}’s plugin folder` : `One folder of its own, what ${h.bin ? h.name : 'your agent'} keeps for any plugin`}, and temporary files. Nothing in your project.`}>
            {system.choice}
            <dl className="files">
              <div>
                <dt>The skill you summoned</dt>
                <dd>
                  A folder named <code>skill-summon-session-…</code> in your system’s temporary folder.{' '}
                  {h.id === 'pi'
                    ? 'It’s deleted when you close the session.'
                    : `Once your agent is closed and the folder is four hours old, it’s cleared the next time Skill Heaven runs.${isClaude ? ' A session you can resume keeps its files for up to seven days.' : ''}`}
                  {isClaude && <> <code>skill-summon-index-v1</code> notes which folder belongs to which session.</>}
                </dd>
              </div>
              <div>
                <dt>A small cache</dt>
                <dd>
                  {h.id === 'pi'
                    ? 'Inside that same folder, and deleted with it.'
                    : <><code>skill-summon-payload-cache-v1</code>, next to it.</>}{' '}
                  It holds the last list of skills, and up to 16 MB of skills, so the same one isn’t downloaded twice.
                </dd>
              </div>
              <div>
                <dt>The plugin</dt>
                <dd>
                  {isClaude
                    ? `In ${h.name}’s own plugin folder. ${h.name} may keep a copy there after you remove it.`
                    : <><code>{PLUGIN_AT[platform]}</code>, and {KEEPS_COPY.has(h.id) ? `a copy in ${h.name}’s own plugin folder` : `${h.bin ? `${h.name}’s` : 'your agent’s'} own record of it`}, until you remove it.</>}
                </dd>
              </div>
              <div>
                <dt>The launchers, if you added them</dt>
                <dd><code>{LAUNCHERS_AT[platform]}</code>, with {platform === 'windows' ? 'small .cmd files' : 'links'} in <code>{BIN_AT[platform]}</code>, until you remove them.</dd>
              </div>
            </dl>
          </More>
        </div>
      </section>

      <section id="problems" aria-labelledby="problems-h">
        <Title id="problems-h">If something goes wrong</Title>
        <div className="sx-rows">
          <More group="cmd" ask="The command isn’t found" answer="Start typing it, and take it from the list your agent shows.">
            {full !== say('/summon') && (
              <p>
                {h.bin ? h.name : 'Your agent'} may file it under its full name, <code>{full}</code>: the plugin, then the command.
                {h.id === 'codex' && ' Here they start with a dollar sign, not a slash.'}
              </p>
            )}
            <p>
              A session that was open before you installed won’t know the commands yet, so start a new one
              {h.id === 'pi' ? ', or type /reload' : ''}.
            </p>
          </More>
          <More group="cmd" ask="It says “no match”" answer="Nothing was close enough. Say it in other words.">
            <p>
              Name the kind of work instead of your project: “write a migration plan” finds more than “the thing we talked
              about”. An exact name, like <code>{runs.hand.card.id}</code>, skips the matching.
            </p>
            <Link className="sx-link" to={place('how', 'refusal')}>What a refusal looks like</Link>
          </More>
          <More group="cmd" ask="It still runs the old version" answer="Update, then start a new session.">
            <p>Most agents keep their own copy of a plugin and load it when a session starts.</p>
          </More>
          {isClaude && (
            <More group="cmd" ask="The console isn’t found in the marketplace" answer={`${h.name} is reading an older list. Refresh it.`}>
              <Cmd run="/plugin marketplace update gaia-skill-heaven" label="the refresh command" />
              <p>Then install the console again.</p>
            </More>
          )}
          <More group="cmd" ask="Something else" answer="Tell us what happened.">
            <Out href={SITE.issuesUrl}>Report a problem on GitHub</Out>
          </More>
        </div>
      </section>
    </Shell>
  )
}

/** A command with what it does. Where an agent can't run one yet, its `name` stands there instead, with nothing to copy. */
/** One thing to type, on the glass of its mode, with what that mode does to the light: the way to the page about it. */
function Type({ run, name, arg, of, children }: ({ run: string; name?: never } | { run?: never; name: string }) & { arg?: string; of: SurfaceId | 'summon'; children: ReactNode }) {
  const { harness } = useHarness()
  return (
    <div className="slat" data-lit data-world={of === 'summon' ? undefined : of}>
      {run ? <Cmd run={run} take={pasted(run, harness)} arg={arg} label={run} /> : <p className="type__name">{name}</p>}
      <p>{children}</p>
      {of === 'summon' ? <Light of={of} /> : <Link to={`${PAGES.modes.to}?m=${of}`} aria-label={`About ${MODES[of].name}`}><Light of={of} /></Link>}
    </div>
  )
}

function Update({ h, system: { platform, sigil, paths, choice } }: { h: HarnessPath; system: System }) {
  const [profile, setProfile] = useState<ProfileId>('core')
  const isClaude = h.id === EXAMPLE.id
  const byHand = steps(h, profile, 'update', paths)
  const which = h.bin && (
    <Switch<ProfileId> label="What you installed" value={profile} options={[['core', 'Core'], ['full', 'Core + Console']]} onPick={setProfile} />
  )
  return (
    <More group="cmd" id="update" ask="Update it" answer={isClaude ? 'Refresh the list, then the plugin.' : 'Run the install command again.'}>
      {isClaude ? (
        <>
          {which}
          <Lines of={byHand} sigil={sigil} />
        </>
      ) : (
        <>
          <div className="sx-do">{which}{choice}</div>
          <Cmd run={h.bin ? profileInstallerCommand(h.id, profile, platform, true) : AGENT_PLUGIN_INSTALL[platform]} sigil={sigil} label="the update command" />
          {h.bin ? (
            <>
              <p>Pick what you installed: running it with Core takes the console out.</p>
              <p>If you added the plugin by hand, use {byHand.length > 0 ? 'these' : 'this'} instead:</p>
              <Cmd run={AGENT_PLUGIN_INSTALL[platform]} sigil={sigil} label="the command that only renews the files on disk" />
              {byHand.length > 0 && <Lines of={byHand} sigil={sigil} />}
            </>
          ) : (
            <p>Your agent may keep its own copy. Add the plugin again afterwards.</p>
          )}
        </>
      )}
      <p>Then start a new session.</p>
    </More>
  )
}

/** The table's own steps, once each, in the order it gives them. */
function Lines({ of, sigil }: { of: readonly RenderedStep[]; sigil: string }) {
  const seen = of.filter((s, i) => of.findIndex((t) => t.run === s.run) === i)
  return (
    <div className="sx-cmds">
      {seen.map((s, i) => <Cmd key={s.run} run={s.run} sigil={s.where === 'harness' ? '›' : sigil} label={`step ${i + 1}`} />)}
    </div>
  )
}
