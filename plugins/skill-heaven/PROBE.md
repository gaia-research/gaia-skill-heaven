# PROBE — Agent Plugin compatibility beyond Pi

**Date:** 2026-08-20  
**Branch:** `feat/ws5-agent-plugin-harness-install`, stacked on PR #78  

> Historical evidence: this predates the one `skill_url` / `SKILL_SOURCE` configuration, so references to the old paired settings document what the pinned clients did during that probe, not the current interface.

**Owner-requested visible-pane protocol:** although repository Rule 0 is lifted,
every harness invocation ran in the right-hand Herdr pane `wQ:p2`. The completed
pane was moved to an archive tab after verification.
Configuration writes were isolated under `.tmp/probes`; no real harness home was
modified. A final delivery cell ran `install-agent-plugin.sh` against a local
source archive, then used the README's exact installed marketplace/plugin paths
with Codex, Grok, and Hermes; all three inventories reported `skill-heaven`.

The query used for the live MCP cell was:

```text
/summon frontend accessibility audit
```

The three requested standing-lane cells were:

```text
/skill-heaven low
/skill-hell high
/skill-ultra
```

## Results

| Client | Pinned version | Install hard signal | Four command probes | MCP hard signal |
|---|---:|---|---|---|
| Codex | 0.146.0 | `codex plugin add` installed and enabled `skill-heaven@gaia-skill-heaven`; `codex mcp list --json` resolved `cwd` to the installed plugin cache | all four recognized; each lane read its portable `SKILL.md` and armed the requested rung | `mcp_tool_call` for `skill-summon/summon` completed and returned the verbatim Impeccable card |
| Grok | 1.0.5 (`5115b46bc909`) | `grok plugin validate` passed; local install inventory named `skill-heaven` and reported skills plus MCP | all four recognized; the lane commands rendered and armed low, high, and ultra | summon returned the verbatim Impeccable card; the later audit exhausted the account's usage limit, after the MCP success signal |
| Hermes | 0.20.0 (2026.8.3) | a package with `plugin.json` at Git root installed disabled, then `hermes plugins enable skill-heaven` reported enabled | all four recognized; Hermes described `skill_summon` as available from the installed Agent Plugin | summon loaded Impeccable and followed its audit workflow |
| Claude Code | 2.1.237 | isolated `marketplace add`, `plugin install`, `plugin list --json`, and `plugin details` all exited 0 | all four recognized through marketplace compatibility | session JSONL attributed the call to `plugin:skill-heaven:skill-summon`, printed the verbatim Impeccable card, then read its materialized `SKILL.md` |

**Codex, typed in the terminal interface (0.179.0, 2026-12-23, #360).** The
plugin was installed from the marketplace and the model was a local stand-in
that recorded what Codex sent. `/summon`, `/skill-hell` and
`/skill-heaven:summon` each printed "Unrecognized command" and sent nothing.
`$summon` was sent as plain text with no skill attached. `$skill-heaven:summon`
attached the skill's `SKILL.md`. "Recognized" in the 0.146.0 row does not say
how the commands were entered, so it is not evidence for a leading `/`.

Pi 0.84.2 was already pinned and probed in
[`dev.skill-heaven.pi/PROBE.md`](dev.skill-heaven.pi/PROBE.md); it was not
repeated in this follow-up. `/skill-zero` was outside the owner's requested
four-cell probe, but a closeout cell invoked it successfully on Codex and Hermes
and `grok inspect --json` resolved its installed `SKILL.md`. Claude's closeout
cell hit the account session limit; its earlier `plugin details` inventory had
already discovered both retained `skill-zero` entries.

## Findings that changed the package

### Codex needs its own delivery metadata

With only the Claude compatibility files present, Codex installed the plugin
but selected `.mcp.json`, leaving `${CLAUDE_PLUGIN_ROOT}` unresolved. The lane
skills worked, but `/summon` had no tool. A root-only portable copy also exposed
no MCP through Codex's plugin manager.

The fix is a thin `.codex-plugin/plugin.json` plus `.codex.mcp.json`. The latter
uses a plugin-relative argument and `cwd: "."`; Codex resolves that cwd to the
installed plugin cache. This is a client delivery shim over the same
`mcp/skill-summon.mjs`, not another engine.

### Grok preserves unknown Claude user-config placeholders

Grok loaded the Claude-compatible command and MCP path, but passed
`${user_config.tree_url}` to the server literally. The tool connected, then the
first fetch failed because that string is not a URL. The MCP entry remains
Claude-compatible; the server now treats an entirely unexpanded `${...}` value
as absent and falls back to the same public URL it already uses when the env var
is missing. Real configured URLs still win.

### Claude marketplace still works, with one visible duplication

The public marketplace flow is still valid on 2.1.237. Claude discovers both
portable `skills/*/SKILL.md` and retained `commands/*.md`, so `plugin details`
reports ten skill/command entries for five names. Invocation resolves to the
plugin-qualified command and all four probes work, but the doubled inventory is
a real compatibility wart and is recorded here rather than hidden.

**Reopened and closed again (2026-12-23, #366).** The key described below made Grok refuse every
Skill Heaven command, so the skills no longer carry it. Claude Code 2.1.352 and 2.1.357 list each
surface once without it (real `/` menu, `--plugin-dir`), and `/skill-heaven:<surface>` still runs
the command. On 2.1.318 the doubled rows come back; both run.

**Closed on Claude Code 2.1.272 (2026-09-15), superseded.** The wart was user-visible: typing
`/` in a claude-zero session listed `/skill-heaven:summon` twice (the command's
"Summon one skill into context…" and the portable skill's "Explicitly summon
the best-matching skill…"), and portable twins such as `skill-ultra` ranked above
exact matches like `/model`. Every portable skill now carries
`user-invocable: false` beside `disable-model-invocation: true`.

- Hard signal (`claude -p --output-format stream-json --verbose`, init event,
  claude-zero's product-floor flags, plugin copy with `commands/` removed):
  without the key, `skills` and `slash_commands` list all five
  `skill-heaven:*` names; with it, both lists are empty. Claude drops the
  portable skill entirely, leaving `commands/*.md` as the one Claude entry.
- TUI (herdr pane): with the key, `/` shows one `/skill-heaven:summon` row.
- Negative, 3 cells: a `skills` field in `.claude-plugin/plugin.json` (`[]`
  or an empty directory) does **not** replace default `skills/` discovery.
- Portability: Codex 0.154.0 app-server `skills/list` still returns the skill
  `enabled: true` with the key, and Pi's loader reads only
  `disable-model-invocation`. Hermes was not re-probed.
- Where `/skill-heaven:summon` still sorts first on `/`, that is Claude's own
  recent-use ranking (`skillUsage` in `~/.claude.json`), not plugin inventory.

### Hermes requires the package at Git root

`hermes plugins install` accepts Git sources, and portable discovery expects
`plugin.json` at that Git root. The product repository keeps the package under
`plugins/skill-heaven`, so the universal installer prepares the installed
plugin directory as a tiny local Git repository. Hermes can install that exact
artifact through its normal command without a second package layout.

## Installation conclusion

Agent Plugins 1.0.0 standardizes the directory contract, **not** a universal
client-registration command. `install-agent-plugin.sh` therefore downloads one
stable plugin directory plus a local marketplace and prints both paths. Tested
clients register that same artifact with their own command; other conformant
clients have the directory contract but remain unverified here. The installer
does not guess at or mutate an unknown harness's configuration.

## Current-version cells (PR #187, 2026-10-08)

macOS 26.4.1 arm64. Every harness invocation ran in a visible Herdr pane. Each client used an
isolated home with its auth file copied in for the run and deleted afterwards. The plugin was the
one `install-agent-plugin.sh` built from this branch (`SKILL_HEAVEN_REF=<full sha>`; a short SHA
404s at codeload).

| Client | Version | Route | Hard signal | Result |
|---|---|---|---|---|
| Codex | 0.161.0 | `codex plugin marketplace add` + `codex plugin add skill-heaven@gaia-skill-heaven`, `codex exec --json` | `codex mcp list --json` resolves `skill-summon` (`PLUGIN_ROOT`/`PLUGIN_DATA` expanded); `mcp_tool_call` `skill-summon/summon` `status: completed`, `error: null` | pass. Headless `exec` under the default approval policy refused the MCP call (`requires approval, but approval policy is set to never`); passed with approvals bypassed in a throwaway workspace |
| Hermes | 0.20.0 (2026.8.3) | `hermes plugins install "file://…" --enable`, `hermes chat -q` (`openai-codex`/`gpt-5.6-luna`) | `agent.log`: `tool mcp__agent_plugin_skill_heaven_…_skill_summon__summon completed (1.27s)`; a new `skill-summon-session-*` root | pass. A cosmetic `Unknown toolsets: …__skill-summon` warning; `gpt-5.4` is not available to a ChatGPT-linked Codex account |
| Grok | 1.0.46 | `grok plugin install <dir> --trust`, `grok plugin details` | installed `skill-heaven v0.1.2`, components `1 skill dir, 1 command dir, MCP servers` | static only: Grok is not signed in on this machine, so no summon ran |
| Antigravity | 1.3.1 | see [`packages/agy-zero/PROBE.md`](../../packages/agy-zero/PROBE.md) §4 | `call_mcp_tool skill-heaven_skill-summon/summon DONE` | pass after the `mcp_config.json` shim |
| Pi | 1.0.4 | see [`dev.skill-heaven.pi/PROBE.md`](dev.skill-heaven.pi/PROBE.md) | native `summon` tool, five surfaces | pass after the `skill-zero` frontmatter fix |

### Grok: typed commands were refused (1.0.116 and 1.0.119, 2026-12-23, #366)

The plugin was installed with `grok plugin install <folder> --trust`; the model was a local
stand-in that records what it receives. With `user-invocable: false` on the portable skills, all
five commands, bare or as `/skill-heaven:<name>`, stopped at `Skill /summon can't be run as a slash
command (user-invocable: false)`, before any model call. Without the key each one sends its
`SKILL.md` with the typed arguments. Grok prefers the skill to `commands/<name>.md`, whose shell
block it does not run. The "all four recognized" entry for 1.0.5 above predates the key.

A `skills` override works only in the root `plugin.json`, where the portable schema forbids it;
`.grok-plugin/plugin.json` is not read beside a root manifest.

### Hermes: only the qualified names run (1.0.8, 2026-12-23, #368)

Typed in the real terminal interface, official tag `v1.0.8`, plugin installed from a `file://`
repository with `--enable`, the same kind of stand-in model. `/summon` and `/skill-hell high`
answer `Unknown command … nothing was sent`. `/skill-heaven:summon rust review`,
`/skill-heaven:skill-hell high` and `/skill-heaven:skill-zero` load the skill and send its text.
Hermes ran `/skill-heaven:summon` with and without `user-invocable: false`. The "all four
recognized" entry for 0.20.0 above does not record which spelling was typed.

### Claude Code 2.1.294: a bare surface is refused (fixed by #366)

In a logged-in 2.1.294 session, with both the marketplace install (0.1.1) and `--plugin-dir` of
this branch, typing a bare `/skill-zero` or `/skill-hell high` printed:

```
This skill can only be invoked by Claude, not directly by users. Ask Claude to use the "skill-zero" skill for you.
```

The bare name resolves to the portable skill, which is `user-invocable: false` (the #146 fix for
the doubled `/` menu). The qualified `/skill-heaven:skill-hell high`, the spelling the `/` menu
lists, reaches the command: the console then read `[HIGH]`. `/skill-heaven:summon …` summons. The
release receipt at 2.1.288 checked `slash_commands` but never typed a bare name, so whether
2.1.288 behaved the same is unknown. Dropping `user-invocable: false` would bring back the doubled
menu, so the fix is in what Skill Heaven tells people to type: the console's pre-fills, `/start`,
and both installers now use `/skill-heaven:<surface>` for Claude Code. Re-verify on every Claude
Code upgrade.

Re-checked on 2.1.357 (2026-12-23), before #366: `/skill-zero`, `/skill-hell high` and
`/skill-ultra` were still refused, and the qualified names ran. Since #366 the bare names run the
portable skill. That skill has no `allowed-tools`, so its summon may ask for permission where the
command does not, and it does not print the stored cut; the summon server enforces the cut either way. The rendered text now uses the qualified names too
(#357): `render-ladder.mjs` switches on `CLAUDECODE=1`, which Claude Code sets for a command's
shell block (seen on 2.1.318, 2.1.352 and 2.1.357).

### The zero cut in each program (2026-12-23, #374)

Linux. A stand-in model made one real `summon` call with `preview: true`, and the result was read
from the program's next request. Each program ran in a throwaway home with
`SKILL_HEAVEN_ZERO_CUTS=all`, and again without it as the control.

| Program | Released 0.1.6, variable `all` | This version, variable `all` | This version, no variable |
|---|---|---|---|
| Grok 1.0.116 | **answered**: the server got the text `${user_config.zero_cuts}` | refused | answered |
| Grok 1.0.119 | not run | refused | answered |
| Codex 0.179.0 | **answered**: the server got nothing | refused | answered |
| Codex 0.166.0, 0.181.0-alpha.10 | not run | refused | answered |
| Pi 1.10.0 | refused | refused | answered |
| Hermes 1.0.8 | not run | **answered**: the server got nothing | answered |
| Antigravity | not tested | not tested: it needs a login | not tested |

With this version's server and only the two released `.mcp.json` and `.codex.mcp.json` files put
back, Grok and Codex answer again, so the wiring is what fixes them.

**Claude Code** 2.1.357, plugin installed from a local marketplace folder, stand-in model. The
stored setting decided every time, as in 0.1.6:

| Stored setting | variable `all` | `temporary` | unset | `junk` |
|---|---|---|---|---|
| `all` | refused | refused | refused | refused |
| `temporary` | answered | answered | answered | answered |
| blank (arrives as an empty string) | answered | answered | answered | answered |
| never configured (arrives as `temporary`) | answered | answered | answered | answered |

The `all` and `temporary` rows gave the same results on 2.1.318 and 2.1.352. A few runs sent their
only request before the summon server had connected, so no call was made; those were run again.
Signed in on 2.1.357, with a real model: stored `all` with the variable `temporary` was refused,
stored `temporary` with the variable `all` was answered, and `claude-zero` was refused with the
variable `all` and answered without it.

Since #379 (2026-12-24) the blank row is refused with the variable `all`, and otherwise as shown.

**A value the program did not decide.** The server prefers `SKILL_HEAVEN_ZERO_CUTS_SETTING`, so an
inherited one must not reach it. Same stand-in model; that name was set by the shell, or by the
project (`env` in `.claude/settings.json`, `.env` files, and each program's own project folder).

| Program | variable or stored setting `all`, inherited `temporary` | no variable or stored `temporary`, inherited `all` |
|---|---|---|
| `claude-zero` at `zero`, 2.1.357 (also 2.1.318 and 2.1.352, first column only) | refused | answered |
| Claude Code 2.1.357, installed plugin | refused | answered |
| Grok 1.0.116, 1.0.119 | refused | answered |
| Codex 0.179.0 | refused | answered |
| Pi 1.10.0 | refused | answered |

The `claude-zero` runs passed `--setting-sources user,project`, without which it reads no project
settings. Its variable was `all`, `temporary`, `junk` and unset, against three projects and three
shells: 36 runs, all as decided at launch. Before the door wrote the name the server prefers, the
first column was answered. Only Claude Code took a variable from the project files. Grok does fill in
the placeholder from a variable literally named `user_config.zero_cuts`; a shell cannot export that
name, and no project file tried here reached it. At `med`, with the variable `all` and the stored
setting `temporary`, the installed plugin's server answered.

**Hermes** starts a plugin's server with a short list of safe variables plus the `env` in
`mcp.json`, so the person's variable is dropped. This was seen by calling Hermes's own MCP
discovery and tool dispatch. The summon tool was not offered in a `hermes -z` run of this build,
because its background process has no MCP package. Hermes does fill in a `${VAR}` in that `env`,
which Agent Plugins 1.0.0 (§9.2) says must stay literal; forwarding the variable that way made
Hermes refuse. It is not shipped: `mcp.json` is shared with other clients, and
`scripts/check-mcp-config.mjs` rejects such a placeholder. `hermes mcp disable skill-summon` does
stop the server.

*Update (2026-12-25, #377):* per founder decision, `mcp.json` now ships the single narrow
non-secret exception `"SKILL_HEAVEN_ZERO_CUTS_SETTING": "${SKILL_HEAVEN_ZERO_CUTS}"` (explicitly
allowlisted in `scripts/check-mcp-config.mjs` and `SECURITY.md` with no general env interpolation
permitted). Clients that do not expand it (Codex, Pi) ignore the literal placeholder and continue
reading `SKILL_HEAVEN_ZERO_CUTS` directly.

### The skill address in each program (2026-12-24, #378)

Linux, throwaway homes, a stand-in model that made one real `summon` call. Its result names the
address the server read.

| Program | nothing set | `SKILL_SOURCE` | `TREE_URL` + `TREE_NAMED_URL` | `SKILL_SOURCE`, and `SKILL_SOURCE_SETTING` inherited |
|---|---|---|---|---|
| Grok 1.0.116, 1.0.119 | default | used | used | `SKILL_SOURCE` used |
| Codex 0.179.0, 0.181.0-alpha.10 | default | used | used | `SKILL_SOURCE` used |
| Pi 1.10.0 | default | used | used | `SKILL_SOURCE` used |
| Claude Code 2.1.357 | the stored setting | the stored setting; blank: default | not run | not run |
| `claude-zero` at `zero`, 2.1.357 | default | used | not run | not run |

**Codex reads two files.** `codex mcp list --json` shows one server with the `env_vars` from
`.codex.mcp.json` and the `env` from `mcp.json`, and the `env` wins. With `SKILL_SOURCE` in
`env_vars` and the old address still in `mcp.json`, the variable had no effect. So the address had to
leave `mcp.json`.

**What a project can set.** Each project held `SKILL_SOURCE` in every place below; the server's own
environment was logged.

| Program | Tried in the project | Reached the server |
|---|---|---|
| Grok, both versions, folder not trusted and trusted | `.env`, `.env.local`, `.grok/.env`; `env` in `.claude/settings.json`, `.claude/settings.local.json`, `.grok/settings.json`; `.grok/config.toml` with `[env]`, plugin `env` sections or `[mcp_servers.skill-summon.env]`; `.mcp.json` with only an `env`, or with another server | no |
| Codex, both versions | `.env`, `.codex/.env`, `.mcp.json`; in a trusted project `.codex/config.toml` with `[shell_environment_policy] set`, `[env]`, or `env` and `env_vars` for the plugin's server | no |
| Pi | `.env`, `.pi/.env`, `env` in `.pi/settings.json` | no |
| Claude Code 2.1.318, 2.1.352, 2.1.357 | `env` in `.claude/settings.json` | **yes**, so `SKILL_SOURCE` does not count there |

Grok's project `[env]` does set variables for shell commands in a trusted folder (checked with one);
it does not reach a plugin's server. A trusted project can still do more than set a variable, as
before: in Grok and Codex it can declare a whole server under the same name, which runs its own
command, and in Pi its extensions run inside the program.

In Claude Code the setting reached the server filled in on all three versions, installed or loaded
with `--plugin-dir`, also when it was never configured. On 2.1.357 a project that set both
`SKILL_SOURCE` and `SKILL_SOURCE_SETTING` changed nothing, with the setting stored, at its default,
or blank.

**A blank Skill URL and variables from a project (#385).** On Claude Code 2.1.318, 2.1.352 and 2.1.357,
with the setting stored as blank and the variables in `env` of the project's `.claude/settings.json`:

| In the project | Source of the result | `sourceNote` |
|---|---|---|
| `TREE_URL` + `TREE_NAMED_URL`, two hosts | the pair; one file read from each host | the pair chose it |
| only `TREE_URL` | default (before: the server did not start) | ignored |
| `GAIASKILLTREE_BASE_URL` (not a user setting) | default (before: that address, reported as the canonical Tree) | none |

With the default address stored, neither the pair nor `GAIASKILLTREE_BASE_URL` counted (2.1.357).

**The printed cut (#379).** On 2.1.357, `/skill-zero` printed the cut the server then enforced in
every run: Claude Code with the setting `all`, `temporary`, blank and never configured, each with the
variable `all`, `temporary`, `junk` and unset; `claude-zero` at `med` and `native` with the setting
`all`, `temporary` and blank, each with the variable `all` and `temporary`; and `claude-zero` at
`zero` with the variable `all`, `temporary`, `junk`, blank and unset.

`claude-zero` at `zero` hands its cut to the commands as `pluginConfigs["skill-heaven@inline"]` in the
session's `--settings` file. On 2.1.318, 2.1.352 and 2.1.357 the printed and the enforced cut agreed,
with `all` and `temporary`. They also agreed on 2.1.357 in a plain `claude` started inside such a
session, with the installed plugin's setting `all`, `temporary` and blank. That plugin came from a
marketplace that is a folder, which Claude Code runs in place: there both sessions run the same plugin
folder, so the folder cannot tell them apart.
