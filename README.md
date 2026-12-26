![Skill Heaven's one line of seven rungs measures skill entropy — how much skill variety and volume enters a session. Zero is the human-led floor, Heaven converges narrowly on the gap, Hell explores widely around it, and Ultra picks the entropy for you, gap by gap.](docs/assets/entropy-ladder.svg)

# Skill Heaven

**Your coding agent is carrying skills it never uses. That is context bloat. Skill Heaven brings one in when a task needs it, for one session, with nothing installed.**

Pin a vague problem down with `/skill-heaven`, or search widely around it with `/skill-hell`. Or start the harness clean and add nothing at all.

> **Status: live.** Skill Heaven is a production tool: it installs from `main`, and a fresh install is checked end to end, live Claude Code sessions included. See [what's tested](https://gaia-research.github.io/gaia-skill-heaven/#/live) and the [receipts](docs/RELEASE-ACCEPTANCE.md). What each rung means *in behaviour* is still provisional (SPEC INV-10 stands, unmet; composition is relevance-only).

### What you get

- **A clean start.** `claude-zero` launches Claude Code with its skill catalogue cut to the nearest achievable zero and a strict MCP allowlist that admits exactly one server — the bundled `skill-summon`. Ambient MCP servers, project skills, project hooks and your own enabled plugins stay out. (A historical measurement, from July 2026: −28.9% vs native, taken *before* the summon MCP was admitted. The native figure behind it has no saved record, and the shipped floor is not re-priced.)
- **Ephemeral, on-demand skills.** `/summon` brings one `SKILL.md` into a single session. Nothing is installed.
- **Honest retrieval.** Ranking runs on your machine and is deterministic, over the live Skill Tree list or, when that can't be reached, a saved or bundled copy. A query with no fit is an explicit refusal, not a forced match.
- **Reference data, not authority.** Commands, cards and MCP text say what they are and cannot change the task, authorize a tool call or widen permissions.
- **Your permission choices survive the clean room.** An explicit flag wins; a configured default mode is the one setting carried through.
- **One portable Agent Plugin.** Checked from scratch on Claude Code. On Codex, Pi, Hermes, Grok and Antigravity a summon worked in a live session. Skill Ultra needs an approval form that Pi and Antigravity can't show yet (table below).
- **A quiet instrument, not a dashboard.** `◇ entropy ‹‹ [ZERO] ›› · 0 skills` — where you are on the line and how many skills actually entered the session, the same in the terminal and the desktop ([design](docs/CONTROL-PLANE.md)).
- **One line, not a count.** `zero · low · med · high · xhigh · max · ultra` measures *skill entropy* — a rung names a direction, never a number of skills.

[![Skill Tree](https://img.shields.io/badge/Skill_Tree-gaiaskilltree.com-f59e0b)](https://gaiaskilltree.com/)
[![Research](https://img.shields.io/badge/Research-research.gaiaskilltree.com-ec4899)](https://research.gaiaskilltree.com/)
[![Skill Heaven Preview](https://img.shields.io/badge/Skill_Heaven-gaia--research.github.io%2Fgaia--skill--heaven-a58ae0)](https://gaia-research.github.io/gaia-skill-heaven/)

Works with **Claude Code · Codex · Pi · Hermes · Grok · Antigravity**

---

## Install

**Not sure which path?** [Pick your harness](https://gaia-research.github.io/gaia-skill-heaven/#/start) — it shows the exact commands for it, what changes on your machine, and how to update or remove it.

Requires **Node.js 22+ and Git**. Two ways in — install the Agent Plugin, or just the launchers.

| | You get | Best if |
|---|---|---|
| **1 · The Agent Plugin** | All five surfaces + the summon engine | Any harness — **start here** |
| **2 · The launchers** | `claude-zero`, `pi-zero`, and four more | You want to start harnesses clean from your shell |

---

### 1 · The Agent Plugin — *recommended*

**One package, every harness.** Skill Heaven ships as an [Agent Plugin](https://agent-plugins.org) — the portable package standard: one manifest, the bundled MCP, and the skills. Install that package once:

**macOS / Linux (POSIX):**
```bash
curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.ps1 | iex
```

The script puts the plugin at
`$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace/plugins/skill-heaven` (or `%LOCALAPPDATA%\gaia-skill-heaven-agent-plugin\marketplace\plugins\skill-heaven` on Windows)
and prints that path. Point any **standards-conformant Agent Plugins client** at it. The standard intentionally leaves installation and enablement to each client, so the script delivers one stable package without guessing at or silently editing an unknown harness's configuration. Clients outside this table are unverified.

These are the registration commands that worked in our tests:

| Client | Register the installed package |
|---|---|
| Codex | `codex plugin marketplace add "$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace"` then `codex plugin add skill-heaven@gaia-skill-heaven` |
| Grok | `grok plugin install "$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace/plugins/skill-heaven" --trust` |
| Hermes | `hermes plugins install "file://$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace/plugins/skill-heaven" --enable` |
| Pi | `pi install "$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace/plugins/skill-heaven" --approve` |
| Antigravity | `agy plugin install "$HOME/.local/share/gaia-skill-heaven-agent-plugin/marketplace/plugins/skill-heaven"` |

**In Claude Code, use the public marketplace directly.** No local install is required:

```text
/plugin marketplace add gaia-research/gaia-skill-heaven
/plugin install skill-heaven@gaia-skill-heaven
```

Run `/reload` in a Pi session that was already open; other clients pick up the plugin in a new session. Then `/summon`, `/skill-zero`, `/skill-heaven`, `/skill-hell`, and `/skill-ultra` are available. Type them as `/skill-heaven:summon` in Claude Code, Antigravity and Hermes, and as `$skill-heaven:summon` in Codex. There is no second engine or sibling repository.

#### Optional — the console for Claude Code (preview)

```text
/plugin install skill-heaven-console@gaia-skill-heaven
```

If that answers `Plugin "skill-heaven-console" not found in marketplace "gaia-skill-heaven"`, you added the marketplace before the console was listed and Claude Code is still reading its older copy. Refresh the marketplace (`claude plugin marketplace update gaia-skill-heaven` from a shell), then install again:

```text
/plugin marketplace update gaia-skill-heaven
/plugin install skill-heaven-console@gaia-skill-heaven
```

Stays dormant until you use Skill Heaven in a session, then adds a status entry beside yours (it never replaces your statusLine), the **Lens** band — what a summon returned and whether the skill body actually entered context — and `/heaven`, a pane with the session's receipts, scope, agents and what you are trusting. It only *observes*: it never calls a tool on its own, never changes a summon, and writes nothing to disk. It is built on Claude Code 2.1.293's early-access Mods API and is labelled **preview** until a logged-in desktop session has been probed ([what it reads and writes](plugins/skill-heaven-console/README.md)).

Some clients copy plugins into their own cache. Re-running the script updates the stable local artifact; run that client's update or reinstall command to refresh its cached copy.

📖 [Agent Plugin details](docs/AGENT-PLUGIN.md) · [pinned harness probe](plugins/skill-heaven/PROBE.md)

> **Just want `/summon`?** Install the full plugin anyway — that is the recommended path, and summon is the mechanic underneath every surface, so you lose nothing by taking all of them. There is no separate summon-only install.

---

### 2 · The Skill Zero launchers

Six shell commands that start a harness with a clean context, independent of any plugin.

**macOS / Linux (POSIX):**
```bash
curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://gaia-research.github.io/gaia-skill-heaven/install.ps1 | iex
```

```text
claude-zero   codex-zero   pi-zero   hermes-zero   grok-zero   agy-zero
```

Run one instead of your usual harness command. The installer also registers the Agent Plugin above if your `claude` binary is already on `PATH`.

It does **not** install the harnesses themselves. Binaries land in `$HOME/.local/share/gaia-skill-heaven/bin` (or `%LOCALAPPDATA%\gaia-skill-heaven\bin` on Windows) and are automatically linked into `$HOME/.local/bin` (or added to User PATH on Windows). If your shell does not yet include `~/.local/bin` in `PATH`, add it:

**macOS / Linux (POSIX):**
```bash
export PATH="$HOME/.local/bin:$PATH"
```

**Windows (PowerShell):**
```powershell
$env:Path = "$env:LOCALAPPDATA\gaia-skill-heaven\bin;$env:Path"
```

---

## Try it in 60 seconds

Once the plugin is installed, in any session:

```text
/summon         pull one skill into context — this session only, nothing installed
/skill-heaven   converge — it asks what needs solving, then closes in on the gap
/skill-hell     explore — it searches around the problem and brings in experts itself
```

Nothing you summon is installed, and nothing is left behind when the session ends.

### One Skill URL

The plugin reads skills from one address. Where you set it:

| Program | Set |
|---|---|
| Claude Code, also when started with `claude-zero --level med` | `skill_url` in the plugin's settings |
| `claude-zero`, Grok, Codex, Pi | `SKILL_SOURCE` in your shell |
| Hermes, Antigravity | nothing yet: they always use `https://gaiaskilltree.com` |

The address can be:

- A Skill Tree website root such as `https://gaiaskilltree.com` derives its generic and named projections.
- A GitHub repository such as `https://github.com/mattpocock/skills` is a flat fleet: directories containing `SKILL.md` become relevance-routed summon candidates, with no generic map required.

Fleet invocation follows Matt Pocock's convention. `disable-model-invocation: true` marks a human-led **Skill Heaven** skill that requires explicit authorization. A fleet skill without that flag is model-led **Skill Hell** and may be reached automatically. Manual `/summon` is explicit and may reach either; materialization remains atomic and session-only.

The legacy `TREE_URL` + `TREE_NAMED_URL` pair remains supported for compatibility (in Grok, Codex,
and Pi when `SKILL_SOURCE` is unset, and in Claude Code when the Skill URL setting is blank); see
[One Skill URL](docs/AGENT-PLUGIN.md#one-skill-url) for precedence, partial-pair handling, and
redacted source attribution. Configure one Skill URL for new installs.

With the launchers, from your shell:

```bash
claude-zero --print   # see what a clean launch would compose — nothing is spawned
claude-zero           # start your harness with a clean context
```

---

## The four surfaces

One mechanic — **`/summon`**, one skill into context, one session, nothing installed. The four surfaces are **directions** of that one summon: narrow the problem down, or go wide.

| Surface | Command | Direction | Reach for it when |
|---|---|---|---|
| **Skill Zero** | `/skill-zero` | **Neither.** Nothing comes in on its own; you ask with `/summon` | you know what you want, or want a quiet session |
| **Skill Heaven** | `/skill-heaven` | **Converge.** It asks what needs solving, a few questions at a time, and closes in on the gap | the problem is vague, or you want to stay in the loop |
| **Skill Hell** | `/skill-hell` | **Explore.** It searches around the problem and brings in more experts than you would have picked | you don't yet know which expert you need |
| **Skill Ultra** | `/skill-ultra` | **Both,** gap by gap, from one plan that you approve once | the job is long, and you would rather approve one plan than every step |

**Heaven is human-led. Hell is model-led.** Heaven does not ask you which skills to install: it asks what the problem is, and you stay the author. It may suggest a skill, such as one that interviews you, and brings nothing in by itself. Hell finds and uses skills on its own until you stop it or the conversation ends; your permissions still apply.

> **Status.** `claude-zero` and all five in-session commands are live and checked from a clean install in Claude Code. The other launchers are prototypes with narrower evidence. GitHub fleets route invocation safety from `SKILL.md` metadata and route candidates by relevance. Heaven/Hell stamps are not built, so routing is relevance-only; nothing here is stamp-gated.

Skill Ultra runs one campaign: planned once, approved once by the person in the server's own form, then worked unit by unit. Each phase's rung sets its direction, converging or exploring, and every step is recorded so the campaign replays and resumes. [How the campaign runs →](docs/STEERING.md)

---

## The one line

All four surfaces are bands on a **single line** of seven rungs. A session sits at exactly one rung.

```text
zero  ·  low   med  ·  high   xhigh   max  ·  ultra
 └Zero┘   └─Heaven─┘   └────── Hell ──────┘   └Ultra┘
```

| Rung | Surface | What it means |
|---|---|---|
| `zero` | Zero | nothing comes in on its own — manual `/summon` only |
| `low` `med` | Heaven | converge — narrow onto the gap |
| `high` `xhigh` `max` | Hell | explore — widen around the gap |
| `ultra` | Ultra | sets direction and reach for each part of the plan you approved |

The line measures **skill entropy** — how much skill variety and volume enters a session. Climbing it isn't switching modes; it's turning one dial. No rung carries a count and no summon is capped: how far to reach on a given gap is the agent's call.

Nothing on the line refuses — every rung is reachable. Heaven's representative rung (`low`) and Hell's (`high`) stay **provisional** until the benchmark lands.

📖 Full statement: [`docs/LADDER-FLOW.md`](docs/LADDER-FLOW.md)

---

## Start clean — Skill Zero

Launch any supported harness with a clean context:

```bash
claude-zero          # or: codex-zero · pi-zero · hermes-zero · grok-zero · agy-zero
```

Pick how clean you want the *launch* to be with `--level`:

| `--level` | You get |
|---|---|
| `zero` | The cleanest launchable start for that harness — **the default** |
| `low` | Clean, then only the skills you name with `--skill` |
| `med` · `native` | Your normal, untouched harness |

The upper rungs (`high` · `xhigh` · `max` · `ultra`) aren't boot settings — you select them in-session with `/skill-hell` or `/skill-ultra`. Claude Code, Antigravity and Hermes need the prefix (`/skill-heaven:skill-hell`) and Codex a mention (`$skill-heaven:skill-hell`). `claude-zero`, `codex-zero`, `grok-zero` and `agy-zero --isolate-home` add them at `zero`, together with `/summon`; `pi-zero` adds `/skill-hell`. For anything else, and for Hermes, install the plugin and start the harness itself. `--level <rung>` tells you which applies.

```bash
# start clean, then admit exactly one skill
claude-zero --level low --skill ./skills/my-skill
```

The folder is copied for the session. Links in it are copied as real files, so changes made in the
session stay in the copy. A folder of more than 200 MB, counted with what its links point to and
with at least 4 KB for every file and folder, stops the launch with an error.
`pi-zero` reads the folder in place instead.

Two things worth knowing:

- **Your config is never touched.** Each launch composes a temporary session and deletes it on exit. Your real `~/.claude`, settings, and skills are left exactly as they were.
- **It fails closed.** Harnesses hide their skills in different places. If Skill Zero can't give you a genuinely clean launch, it tells you instead of pretending.

### Optional local telemetry

Runtime observations are off by default. Add `--telemetry-out ./observation.json`
to an existing `skill-zero` execution to write one local, versioned observation;
validate it with `skill-zero --telemetry-validate ./observation.json`. The export
contains pseudonymous session and exact skill-hash identity plus only observed
signals—never raw prompts, outputs, credentials, or absolute local paths—and is
never transmitted automatically. Telemetry identifies uncertainty; it does not
prove or stamp a claim or trigger a benchmark. [Telemetry contract and flags →](docs/TELEMETRY.md)

---

## Harness support

| Harness | Launcher | A summon in a live session | Skill Ultra |
|---|---|---|---|
| Claude Code | ✅ `claude-zero` | ✅ checked from a fresh install | ✅ a campaign has run; no record of a finished one yet |
| Codex | ✅ `codex-zero` | ✅ | ◻️ not tried |
| Pi | ✅ `pi-zero` | ✅ | ✗ can't show the approval form yet |
| Hermes | ✅ `hermes-zero` | ✅ | ◻️ not tried |
| Grok | ✅ `grok-zero` | ✅ | ◻️ not tried |
| Antigravity (agy) | ✅ `agy-zero` | ✅ | ✗ the approval form never appeared |
| Other conformant Agent Plugins clients | — | ◻️ load the same directory; not tested here | ◻️ |

Which versions were tested is in [`docs/COMPAT-MATRIX.md`](docs/COMPAT-MATRIX.md) and the probe records it links.

---

## The research behind it

Skill Heaven is also a measuring instrument. The **Hell–Heaven (HH) Index** asks one question:

> **When does adding capability actually help, and when does it just add noise?**

The benchmark's job is the **entropy curve** — how quality and cost move together as skill entropy rises. It's expected to rise and then turn, because Skill Hell puts more experts in context: better, until it isn't. Where "isn't" begins is what the benchmark exists to find.

**None of this is measured yet.** No curve has been plotted, and no rung has been shown to beat any other. The launcher does not auto-route from HH-Index results.

[![Read the benchmark method →](https://img.shields.io/badge/Read%20the%20benchmark%20method%20%E2%86%92-in%20progress-ff4fa3?style=flat-square)](https://research.gaiaskilltree.com/research/hh-benchmark)

---

![Skill Heaven site preview](https://raw.githubusercontent.com/gaia-research/gaia-skill-heaven/main/docs/assets/site-preview.png)

---

## Uninstall

Remove the recommended Agent Plugin artifact:

**macOS / Linux (POSIX):**
```bash
$HOME/.local/share/gaia-skill-heaven-agent-plugin/uninstall.sh
```

**Windows (PowerShell):**
```powershell
& "$env:LOCALAPPDATA\gaia-skill-heaven-agent-plugin\uninstall.ps1"
```

This does not remove copies or registrations managed by Codex, Grok, Hermes, Pi, Antigravity, or Claude; use that client's plugin remove command too. If you also installed the standalone launchers, remove those separately:

**macOS / Linux (POSIX):**
```bash
$HOME/.local/share/gaia-skill-heaven/uninstall.sh
```

**Windows (PowerShell):**
```powershell
& "$env:LOCALAPPDATA\gaia-skill-heaven\uninstall.ps1"
```

## Docs & links

| | |
|---|---|
| The ladder, in full | [`docs/LADDER-FLOW.md`](docs/LADDER-FLOW.md) |
| The Agent Plugin | [`docs/AGENT-PLUGIN.md`](docs/AGENT-PLUGIN.md) |
| Engine internals & harness quirks | [`docs/CORE-AND-QUIRKS.md`](docs/CORE-AND-QUIRKS.md) |
| What a real install looks like | [`docs/INSTALL-TRANSCRIPT.md`](docs/INSTALL-TRANSCRIPT.md) |
| Vision · Mission | [VISION](https://github.com/gaia-research/gaia-research/blob/main/docs/skill-heaven/VISION.md) · [MISSION](https://github.com/gaia-research/gaia-research/blob/main/docs/skill-heaven/MISSION.md) |
| Hell / Heaven benchmark | [research.gaiaskilltree.com](https://research.gaiaskilltree.com/research/hh-benchmark) |
| Lucy Alive · Rive character direction | [`docs/lucy/rive/LUCY_ALIVE.md`](docs/lucy/rive/LUCY_ALIVE.md) |

## Development

```bash
npm install
npm test
npm run launcher -- --level zero --print
```

Node.js **22+**, TypeScript ESM. No runtime dependencies, and no harness binaries are installed as dependencies.

## License

[MIT](LICENSE) © 2026 Gaia Research.
