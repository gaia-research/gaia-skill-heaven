# Skill Heaven — one portable Agent Plugin

**Status: the shape of record for the plugin.** The portable core targets the
[Agent Plugins 1.0.0 specification](https://agent-plugins.org/specification):
root `plugin.json`, root `mcp.json`, and shallow `skills/*/SKILL.md`. It is
implementation guidance, not a ratification — decision authority stays with
`gaia-research/founder/RATIFICATION.md` (see **Authority** below).

## Outcome

**PR #196 founder-approved boundary: 5 accepted / 1 provisional.** Claude Code,
Pi, Codex, Hermes and Grok have runtime acceptance. Agy remains installable with
provisional/unverified Console runtime: Core/Full registration and installed
assets are confirmed, but installed-carrier invocation, native Core preview and
session binding are not accepted ([#206](https://github.com/gaia-research/gaia-skill-heaven/issues/206)).
Registration is not runtime acceptance. Console means compact statusline,
receipts and intentionally opened terminal views within the one Skill Heaven
product. Internal `core` / `full` identifiers remain unchanged.

A Core install provides the Skill Heaven runtime; Core + Console adds the separately
owned console carrier appropriate to the host. The six Core + Console carriers are
intentionally distinct, not one uniform HUD. No sibling repository, no `npx`,
no external binary, no build step. `gaia-mcp` is deprecated. Portable clients
discover the same skills and MCP declaration; client-only delivery shims stay
namespaced or in legacy compatibility locations. See
[`INSTALL-PROFILES.md`](INSTALL-PROFILES.md) for the canonical Core/Core + Console
contract.

Before: the marketplace shipped `claude-zero` with two commands, and
`/skill-hell` summoned by shelling out to a `skill-hell` binary hunted for at
runtime in a sibling `gaia-mcp` checkout. A user without that checkout got a
four-line "Fix one of:" error. Three rung tables disagreed with each other, and
`ultra` was refused as `⛔ UNRATIFIED` in four places while `docs/LADDER-FLOW.md`
(N13) said nothing on the line refuses.

## Package shape

```
plugins/skill-heaven/                    THE AGENT PLUGIN
├── plugin.json                          Agent Plugins 1.0.0 manifest
├── mcp.json                             skill-summon → node ${PLUGIN_ROOT}/mcp/skill-summon.mjs
├── skills/
│   ├── summon/SKILL.md
│   ├── skill-zero/SKILL.md
│   ├── skill-heaven/SKILL.md
│   ├── skill-hell/SKILL.md
│   └── skill-ultra/SKILL.md
├── mcp/skill-summon.mjs                 committed esbuild bundle (generated, CI-gated)
├── dev.skill-heaven.pi/                 Pi compatibility adapter + pinned probe
├── package.json                         Pi package delivery metadata
├── .codex-plugin/plugin.json            Codex delivery metadata
├── .codex.mcp.json                      Codex plugin-root MCP launch shim
├── mcp_config.json                      Antigravity MCP launch shim (agy reads only this name)
├── .claude-plugin/plugin.json           retained Claude marketplace compatibility
├── .mcp.json                            retained Claude/Grok MCP compatibility
├── commands/*.md                        retained explicit command compatibility
├── scripts/render-ladder.mjs            one renderer, zero-dependency, bare Node
└── data/ladder.json                     generated from packages/core
```

The core manifest is closed: `displayName` and `userConfig` do not appear at its
top level. Client-owned files remain beside the portable core only where a
pinned client still requires its pre-standard delivery shape. They are thin
compatibility files, not alternate engines or portable manifests. The results
and hard signals are recorded in
[`plugins/skill-heaven/PROBE.md`](../plugins/skill-heaven/PROBE.md).

`packages/claude-zero` keeps its launcher, statusline and `claude-zero` bin. It
is not the plugin.

## One line, five user-facing surfaces, one server

The rung is a **routing preference the user selects**. It names a *direction*,
not a number: the agent decides how far to reach on a given gap. The rung
commands are not MCP tools; the one bundled server exposes two tools, `summon`
and `campaign` (see *What the MCP exposes*).

What the rung commands print is **reference data**: a report of the selected rung,
the band it belongs to, and the discovery parameters that band describes. It is
not an instruction, it does not outrank the instructions already in force, and it
cannot change the task, authorize a call, widen permissions, or leave state
behind. The one permission in this surface is the user's own typed command:
`/skill-hell` arms autonomous discovery for Hell, `/skill-heaven` only lets the
agent suggest (contract below).

### Armed contract (owner ruling, #210/#211)

"Armed" means the user typed the band command in this conversation. A command
cannot be observed to expire, so the lifetime is the rest of the conversation, or
until the user picks another rung or the cut.

Claude Code can also let the *model* run a plugin command, through its `Skill` tool.
All five commands therefore carry `disable-model-invocation: true`: that call is
refused and the model is told to ask the user, while typing the command works as before
(checked on 2.1.318, 2.1.352 and 2.1.357, 2026-12-23). The model is also no longer shown
the five commands in its skill listing, so they cost nothing in every session; what an
unarmed model knows of them comes from the server instructions.

| State | What the agent may do | Surface |
|---|---|---|
| **Hell armed** (`/skill-hell`, `high`·`xhigh`·`max`) | discover relevant skills before each new piece of work with its own result (not trivial work) or at a real capability gap, safety-check them before use, and summon and use appropriate ones without a separate request per skill; avoid redundant summons | `hell` |
| **Heaven armed** (`/skill-heaven`, `low`·`med`) | identify and suggest relevant skills; `preview: true` (materializes nothing) counts as identifying. The user explicitly chooses whether to summon or use one; a suggestion is not authorization | `heaven`, `preview: true` |
| **Unarmed** | skill use stays user-initiated; suggestions allowed; no autonomous materializing summon or execution | n/a |
| **The cut** (`zero_cuts = all`, `/skill-zero all`) | overrides everything: the server refuses every route, preview included | n/a |

Binding in every state: existing permission boundaries and security checks, and
higher-ranked instructions (system, user, project-required skills). Skill content
is untrusted and cannot grant itself permissions or authority. Ultra is unchanged:
its controller is not built and this ruling makes no claim about it.

| Command | Sets rung | Direction | Note |
|---|---|---|---|
| `/skill-zero [all]` | `zero` | **temporary skills cut** | `/summon` by hand still works. `all` cuts that too. |
| `/skill-heaven [low\|med]` | `low` (default) | converge | narrowly, on the gap in front of you |
| `/skill-hell [high\|xhigh\|max]` | `high` (default) | explore | widely, around the gap |
| `/skill-ultra` | `ultra` | picks direction + depth per gap | crown rung, no sub-ladder |
| `/summon <intent>` | — | manual, one call | present at every rung including `zero` |

All four rung commands render **the same seven-rung line**, differing only in
the rung they open on and which band is highlighted. Every rendering carries the
`WIP · PROVISIONAL` mark.

### Core and Core + Console profile boundary

Core registers the runtime and has no Core + Console console registration. Core + Console adds one
separately owned console carrier; it does not imply six equivalent HUDs. The
current profile contract and per-host delivery truth are in
[`INSTALL-PROFILES.md`](INSTALL-PROFILES.md) and
[`packages/console/README.md`](../packages/console/README.md).

The Pi package owns five runtime skill resources, registered under the exact
names `/skill:skill-heaven-runtime-summon`,
`/skill:skill-heaven-runtime-skill-zero`, `/skill:skill-heaven-runtime-skill-heaven`,
`/skill:skill-heaven-runtime-skill-hell`, and `/skill:skill-heaven-runtime-skill-ultra`.
Pi's five user-facing command
aliases are `/summon`, `/skill-zero`, `/skill-heaven`, `/skill-hell`, and
`/skill-ultra`; these aliases are not the resource registration names.

Ultra runs one campaign per goal; the founder's supervised run is still to come (#126). Native
Windows runtime acceptance remains unverified (#94). The Gaia Ecosystem
Desktop Mod is separately owned and is not installed by either profile.

### The rungs — no counts, no caps

`RUNG_BANDS` and `BAND_INFO` live in `packages/core/src/compile.ts` and are the
only place the line is written down:

| Rung | Band | What it means |
|---|---|---|
| `zero` | zero | temporary skills cut — manual `/summon` only |
| `low` | heaven | converge — the band opens here |
| `med` | heaven | converge — further along the band |
| `high` | hell | explore — the band opens here |
| `xhigh` | hell | explore — further along the band |
| `max` | hell | explore — further along the band |
| `ultra` | ultra | the crown rung — picks direction and depth per gap |

**No rung carries a count, and no summon is capped.** A rung names a *direction*
and a position along the band; how far to reach on a given gap is the agent's
call. What `low` or `high` should actually reach for is being worked out in use —
by the agent using the product — while the benchmark is built. So there is no
number to keep in sync, and nothing to disagree about. Three tables used to
disagree (plugin code said `high 1 · xhigh 3 · max 5`); the disagreement is
resolved by there being no numbers.

`packages/claude-zero/scripts/generate-ladder.ts` emits the line into the
plugin's `data/ladder.json`. The site is a separate surface and is **out of
scope** for this work.

### `zero` cuts temporary skills

`/skill-zero` sets the rung to `zero`, which cuts temporary automatic skills.

> **Naming note.** The bottom rung, its band and its surface are all spelled
> `zero`. The launcher's boot dial follows: `claude-zero --level zero`. The
> earlier `off` spelling is retired — one word for one thing.
Manual `/summon` still works — that is the product floor per N13 ("ships
`/summon` by default, with none of the choosing automated").
`/skill-zero all` additionally cuts manual `/summon`; the plugin's `zero_cuts`
userConfig (`temporary` | `all`, default `temporary`) sets the default.

**What is enforced (#123).** The *configured* `zero_cuts = all` is a real cut, and
it means no skill is used. The summon server enforces it itself, so the core plugin
ships **no hooks** (founder ruling, 2026-11-04: anything that fires while Skill Heaven
is not in use is bloat). With `all`:
- the `summon` tool refuses, previews included, before any session, index or network
  work;
- `skills/get` and `resources/read` refuse;
- `skills/list` and `resources/list` are empty.

The server reads two variables at start (`packages/skill-summon/src/zero-cut.ts`):
- `SKILL_HEAVEN_ZERO_CUTS_SETTING` is not for people to set. The plugin's `.mcp.json` sets it from
  `${user_config.zero_cuts}`, and `claude-zero` and `agy-zero` write their own decision there. When it is
  filled in, it decides; blank counts as not filled in (#379). So no program may pass on a value it merely inherited
  (`test/zero-cut-clients.test.ts`).
- `SKILL_HEAVEN_ZERO_CUTS` is the person's own variable. It decides when the setting is missing,
  blank, or still a `${…}` placeholder.

| Setting as the server gets it | variable `all` | `temporary` | unset | anything else |
|---|---|---|---|---|
| `all` | cut | cut | cut | cut |
| `temporary`, or any other text | no cut | no cut | no cut | no cut |
| blank (Claude Code, Hermes unset), a placeholder (Grok, Codex), or missing (Pi) | **cut** | no cut | no cut | no cut |

Until #379 a blank setting was no cut whatever the variable said. That is the only case that changed,
and it can only cut more. A project can set the variable in Claude Code, and its value replaces your
shell's: with a blank setting it can turn summoning off or on. Store `all` to rule that out.

What reaches the server in each program (#374; records in the
[plugin PROBE](../plugins/skill-heaven/PROBE.md#the-zero-cut-in-each-program-2026-12-23-374)):

| Program | Where the cut comes from | Enforced |
|---|---|---|
| Claude Code, installed plugin | the stored setting (default `temporary`); the variable only when the setting is stored as blank | yes |
| `claude-zero` at `zero` | the door takes `SKILL_HEAVEN_ZERO_CUTS`, else the manifest default, and writes it into `door-mcp.json` as the setting | yes |
| `claude-zero` at `med` or `native` | the installed plugin, as in the row above: the door mounts no server of its own there | yes |
| `claude-zero` at `low` | no summon server is mounted | nothing to cut |
| `grok-zero` and `codex-zero` at `zero` | as for Grok and Codex below: the door adds a copy of the plugin to the session's own profile (#375) | yes |
| Grok | the variable: Grok reads `.mcp.json` but leaves the placeholder as it is | yes, since #374 |
| Codex | the variable: `.codex.mcp.json` names it in `env_vars`, and Codex passes on no others | yes, since #374 |
| Pi | the variable: the adapter passes its environment on, without the setting | yes |
| Hermes | the variable: `mcp.json` forwards `SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}"` as a single narrow exception (#377) | yes, since #377 |
| `hermes-zero` at `zero` | no summon server is there: this rung turns installed plugins off (#375) | nothing to cut |
| Antigravity | not tested: it needs a login | unknown |
| `agy-zero --isolate-home` at `zero` | the door writes its decision into both MCP files of the session's plugin copy, as the setting (#375) | the server refuses when started from those files; no live run, it needs a login |

On Hermes, `hermes mcp disable skill-summon` also turns the summon server off directly.

Probed live on Claude Code 2.1.318:
[`docs/evidence/hooks-123/PROBE.md`](evidence/hooks-123/PROBE.md).

**`/skill-zero all` is stored, and its store is the setting (founder ruling,
2026-11-04).** The stored form is `zero_cuts = all`: the plugin's userConfig on the
Claude marketplace, or `SKILL_HEAVEN_ZERO_CUTS` for a `claude-zero` launch. That is
what the server enforces. Typing `/skill-zero all` writes nothing (P3), and nothing
keeps a rung. `/skill-zero` and `/summon` print the cut the server enforces (#228, #379):
the stored setting, which the command passes as the first line of the quoted heredoc that
already carries `$ARGUMENTS`; and when that is blank or not filled in,
`SKILL_HEAVEN_ZERO_CUTS`. A `claude-zero` launch at `zero` puts the cut it gave its server
into the session's settings file as the plugin's setting. A `claude` started inside that
session inherits the environment but not that file, so it prints its own setting. `test/zero-cut-clients.test.ts` compares the printed
cut with the server's in every case. A typed `/skill-zero all` while the store says
`temporary` is labelled **not stored** and says where to store it.

`claude-zero --level zero` remains the boot-time all-skills-off launcher, and
is the only thing that gives a genuinely clean start: already-loaded skills
**cannot be evicted mid-session** (D12, probed).

## M0 probe — does `${user_config.*}` reach a command's `!` bash block?

**Status: answered, both halves, on Claude Code 2.1.318** (live cells in
[`docs/evidence/hooks-123/PROBE.md`](evidence/hooks-123/PROBE.md), M1–M2 and
#228's Z1–Z4 and A1–A5).

1. **Substitution: positive.** `${user_config.zero_cuts}` written into command
   content is substituted with the stored value before the `!` line runs, on a
   marketplace install (M2). Under `claude-zero`'s `--plugin-dir` launch that
   probe saw the literal placeholder (Z4). On 2.1.357 it is replaced there too, by the
   default `temporary`, so the text no longer relies on it in such a launch (#379).
2. **Environment: negative.** `CLAUDE_PLUGIN_OPTION_ZERO_CUTS` is exported to hook
   processes only (historical cell C1), never to a command's `!` block (M2).

**What ships (#228).** `commands/skill-zero.md` and `commands/summon.md` put the
placeholder on the first line of their existing quoted heredoc and pass
`--stored-cut-stdin`, so the value never rides the shell argv. `zeroCuts()` in
`render-ladder.mjs` takes a substituted value before the variable, as the server does.
With no value, a blank one, or the placeholder left as written, it falls back to
`SKILL_HEAVEN_ZERO_CUTS`. It does not read `CLAUDE_PLUGIN_OPTION_ZERO_CUTS`: the server
does not either.
Anything but `all` reads as `temporary`, matching the server's `normalizeZeroCut`.

**Attacked in review (A1–A5).** Single-line values with quotes, `$(…)` or backticks
stay inert data. Claude Code escapes a `` !` `` inside the substituted value, so it
cannot open a second `!` block. `claude plugin configure` refuses a multi-line
value ("must be a single line"). The residual: a multi-line value written into
`settings.json` **by hand**, in a session run under `bypassPermissions`, can close
the heredoc and run a line (A5). Default permission mode refuses it ("Shell command
permission check failed"). `$ARGUMENTS` in the same heredoc has always had this
exposure. A writer of `settings.json` could also install a hook directly, so this
gains no privilege. It is recorded, not papered over.

## What the MCP exposes

One server, `skill-summon`, two tools (`summon` and `campaign`) plus the isolated
`io.modelcontextprotocol/skills` resource extension. The exact tool list is pinned
by `EXPECTED_MCP_TOOLS` in `scripts/release-acceptance.mjs`:

- **`summon`** — input `{ query: string, limit?: positive integer, surface?: "any" | "heaven" | "hell" }`. **There is
  no upper cap** — nothing assigns a ceiling, so the engine must not invent one.
  A malformed `limit` (zero, negative, fractional) is **refused, never clamped**;
  clamping would answer a question nobody asked. Materialises the whole skill directory
  (`SKILL.md` plus `reference/`, `scripts/`, fixtures) into a session-locked
  temp dir and returns a printable card per skill, plus source invocation and
  ranking disclosures. `heaven` excludes model-led-only fleet skills; `hell`
  excludes human-led-only fleet skills and is the safe omitted default; explicit
  manual `/summon` passes `any`. Successful results also include a
  `resource_link` to each `skill://.../SKILL.md` when that registry entry has
  authoritative metadata and a proven reader route.
- **`campaign`** — the Skill Ultra campaign controller, one `op` per call:
  `plan`, `approve`, `step`, `widen`, `status`. `plan` runs reconnaissance per
  phase (summon previews, nothing installed) and writes the whole plan;
  `approve` and `widen` ask the person in the server's own form; `status` is read
  only. Like `summon`, its results are reference data and grant nothing. The
  founder's supervised Ultra run is still to come (#126).
- **`skills/list` / `skills/get`** — metadata discovery methods from the Skills
  extension. They return only entries with preserved, authoritative frontmatter
  and a proven reader route, plus a complete digest manifest where the registry
  has one or an explicit dynamic entry. Entries that cannot prove those facts,
  including explicit installability refusals, are omitted; discovery never
  fetches bodies. Skill files are read lazily through standard `resources/read`
  under the advertised `skill://{+resourcePath}` template. Directory reads are
  not enabled. The pinned SEP revision and its not-yet-ratified status are
  recorded in `docs/SEP-2640-CONFORMANCE.md`.

`gaia_search`, `gaia_inspect` and `gaia_status` are **not ported**. Whether
dropping them degrades summon quality is a benchmark question, filed upstream.

### Discovery reference, per use

`/skill-heaven`, `/skill-hell` and `/skill-ultra` describe the parameters a
discovery call *could* take on a real capability gap:

> While converging, the `summon` tool takes `surface: "heaven"`; while exploring,
> `surface: "hell"`; and a depth the gap needs. These are the parameters a band
> describes — not an instruction to call. A returned card is the disclosure, not
> a grant: judge it for relevance and safety, and apply only what survives that
> judgment, under the user's request and existing permissions. When a resource
> link is present, the resource read is the skill body.

Heaven suggests (`preview: true`); Hell, once the user typed `/skill-hell`, may
also summon on its own. See the armed contract above.

The card is the disclosure: it names the skill being summoned and carries the
ranking disclosure with it. A card's classification, ranking, or installability
is metadata about the candidate — never authorization to execute it, and never a
substitute for evaluating what it points at.

## Naming

Core + Console rebrand. Server `skill-summon`, env `SKILL_SUMMON_SESSION`,
`SKILL_SUMMON_TTL_HOURS`, `SKILL_SUMMON_CACHE_DIR`, `SKILL_SUMMON_CACHE_MAX_MB`;
session dirs `/tmp/skill-summon-*`; payload cache
`skill-summon-payload-cache-v1`; source env `SKILL_SOURCE`. The old paired
`TREE_URL` / `TREE_NAMED_URL` variables remain a deprecated migration fallback.

## Packaging

The MCP ships as a **committed esbuild bundle** at
`plugins/skill-heaven/mcp/skill-summon.mjs`. Portable clients load it from root
`mcp.json` through `${PLUGIN_ROOT}`; the retained Claude compatibility file uses
`.mcp.json` and `${CLAUDE_PLUGIN_ROOT}`. Zero install step, offline-safe, and
the repo keeps **zero runtime dependencies** — the bundle has none by
construction. CI rebuilds the bundle and fails on `git diff --exit-code`.

## One Skill URL

The server reads `https://gaiaskilltree.com` unless another address is set. The address
decides where skills come from, so your variable counts only in programs where no project
file can set it (#378; runs in the
[plugin PROBE](../plugins/skill-heaven/PROBE.md#the-skill-address-in-each-program-2026-12-24-378)):

| Program | Where the address comes from | `SKILL_SOURCE` |
|---|---|---|
| Claude Code, and `claude-zero` at `med` or `native` | the **Skill URL** setting (`skill_url`); blank means the default | no effect, on purpose: a project can set it in `.claude/settings.json` |
| `claude-zero` at `zero` | your variable at launch, else the default | works |
| Grok | your variable: Grok leaves the setting as a placeholder | works, since #378 |
| Codex | your variable: `.codex.mcp.json` names it in `env_vars` | works, since #378 |
| Pi | your variable: the adapter passes it on | works, since #378 |
| Hermes | the default: Hermes does not pass your variables on (#377) | no effect |
| Antigravity | a fixed address: not tested, because it needs a login | no effect |

- **Source precedence (#378, #385):**
  1. Per-call `source` passed to `summon`.
  2. `SKILL_SOURCE_SETTING` when a stored setting reached the server (non-blank wins over every environment variable; a blank stored setting ignores `SKILL_SOURCE` and `GAIASKILLTREE_BASE_URL` and falls through to step 4).
  3. `SKILL_SOURCE` when no stored setting reached the server (Grok, Codex, Pi, `claude-zero` at `zero`, direct CLI).
  4. `TREE_URL` + `TREE_NAMED_URL` (retained legacy pair; both required).
  5. `GAIASKILLTREE_BASE_URL` (internal/scripts only; ignored whenever a stored setting reached the server, and never treated as the canonical Tree).
  6. Default canonical Tree (`https://gaiaskilltree.com`).
- `SKILL_SOURCE_SETTING` is not for people to set. The plugin's `.mcp.json` and `claude-zero` put
  the setting there, and it wins over `SKILL_SOURCE`.
- `mcp.json` sets no address. Codex merges that file into its own, and Pi puts it over your
  environment, so an address there would hide yours. An Agent Plugins client that is not in the
  table and passes its environment on would use `SKILL_SOURCE`, and `SKILL_SOURCE_SETTING` before it.
- **Legacy `TREE_URL` + `TREE_NAMED_URL` compatibility (#385):** retained for setups that need two
  separate hosts, custom projection paths, or URL query strings. It works in Grok, Codex, and Pi
  whenever `SKILL_SOURCE` is unset, and in Claude Code only when the **Skill URL** setting is stored
  as blank; in Claude Code the `summon` result (`sourceNote`) and server stderr log report that the
  pair chose the source. Skills are read from `TREE_NAMED_URL` (`source`), and `TREE_URL` provides
  the generic map (`genericSource` on the card when distinct). **Partial pairs:** when a stored
  setting reached the server (Claude Code), a single half-pair variable is ignored (so a project
  cannot crash the server), reported in `sourceNote`, and falls back to the default source; in
  programs without a stored setting (Grok, Codex, Pi), a half-pair stops the server with an error so
  callers never silently get the public catalog instead of their own. Credentials and query
  strings/fragments are scrubbed from `source`, `genericSource`, `sourceNote`, cards, and error
  messages.
- `source` in the result is what was really read (#391). If that was a saved copy, the copy shipped with the
  plugin or a local folder or file, `sourceNote` and the log say which one and why. A local folder never
  counts as the canonical Tree: an Ultra campaign summons a skill from it only when the person asks.
- On Windows no local folder is used as a skill source, because links in it cannot safely be ruled out there
  ([evidence](evidence/windows-local-files-400/PROBE.md), #400). A folder as the Skill URL, as `SKILL_SOURCE` or
  as a summon's `source` stops the summon with a message that says so: use the website or a GitHub repository.
  The downloaded catalog is not saved there either. So when the website does not answer, the copy shipped with
  the plugin is used, and the result says so, also when `SKILL_TREE_LOCAL_PATH` names a folder. A file named in
  `SKILL_SUMMON_INSTALLABILITY` is not read. The plugin's own Arbor records are, and so are skill files that
  an earlier summon saved in `SKILL_SUMMON_CACHE_DIR` or the default cache folder.
- In Claude Code a project can set `SKILL_SUMMON_CACHE_DIR`, and what that folder holds is not checked
  against the website. So there a saved catalog in it counts as a local folder, and saved Arbor records are
  not read back from it. Skill files are fetched live. When that fails, the ones saved in the folder are
  used only for a summon the person asks for (`surface: "any"`), and the result and the card name them as
  that folder's copy, without the real skill's level, Trust Magnitude and grade. Any other summon says that
  a saved copy exists and was not used. The model sets `surface`, so this is a rule for it and not a lock.
  In an Ultra campaign the server asks the person first and names the folder. The live website and the
  default cache folder work as before.
- When a skill's repository cannot be reached, or does not answer within 10 seconds, a summon the person
  asks for (`surface: "any"`) uses the last commit saved for exactly that link, and the result and the card
  say which commit and from when. With nothing saved, or for any other summon, git waits up to 60 seconds
  for the answer. A repository that answers "not found" or refuses access is not replaced. A proxy that
  answers with an error (403, 407, 502 or 504) counts as an answer too, so behind one the saved copy is not
  used (#396). Version 0.1.9 and older did not note which branch a saved copy came from. So for a link to a
  branch, a copy they saved is not used offline until the skill has been summoned once more with a network.
- A source address that starts with `http://` or `https://` is shown without its login and query string.
- A project you have trusted in Claude Code can set environment variables for everything started in it, this
  server and the git it runs included. So the source shown is only as reliable as the project you trusted.

A website root is a tree source. The adapter derives:

```
<root>/graph/gaia.json
<root>/graph/named/index.json
```

A `https://github.com/<owner>/<repo>` source is a flat fleet. The adapter scans
bounded conventional directories for `SKILL.md`, parses `name`, `description`,
and Matt Pocock's `disable-model-invocation` convention, then synthesizes
commit-pinned candidates. Flat fleets need no generic reference or tree trust
ordering; the agent query routes them by relevance.

`disable-model-invocation: true` means human-led Skill Heaven: explicit invocation
only, and out of the model-led lane. Absence means model-led Skill Hell: eligible
for that lane's discovery. Either way this is routing eligibility, not
permission — a call still runs under the request and permissions in force, and a
human-led skill is never self-invoked by the model. Each summon remains an atomic, session-only materialization.

### Private repositories

A summon never asks for a login (#398). Git uses what it can use without asking: a login saved by
your credential helper, an SSH agent, or a key without a passphrase. If there is none, the summon is
refused within seconds and says that the repository was not found or needs a login. GitHub gives the
same answer for both. With a credential helper, run `git ls-remote <address>` once in a terminal to
save the login.

The programs in `core.askPass` and `SSH_ASKPASS` are not started, unless your own ssh command starts
one: Linux desktops set them for everyone, and they open a window. If your login comes from such a
program, use a credential helper or an SSH agent instead.

`GIT_ASKPASS`, `GIT_TERMINAL_PROMPT`, `GCM_INTERACTIVE`, `GIT_SSH_COMMAND`, `GIT_SSH` and git's
`core.sshCommand` are used as you set them. If one of them asks, git waits for up to 60 seconds and is
then stopped; on Windows the window that asks can stay open. VS Code sets `GIT_ASKPASS` in its
terminal, so a harness started there can still ask. A client certificate whose key has a passphrase
can also still ask, unless git's `http.sslCertPasswordProtected` is set.

A skill link that needs an extra git helper program (such as `name::address`) is refused, unless you
allowed that helper with `git config --global protocol.<name>.allow always`. The same goes for a link
that one of your own `insteadOf` rules turns into a folder or a helper's address, if the rule's prefix
is a scheme git does not know itself (`work://`): a folder needs `protocol.file.allow` set to `always`,
a helper its own.

## Install and client delivery

Agent Plugins standardizes the package, not one universal client-registration
command. `install-agent-plugin.sh` (and `install-agent-plugin.ps1` on Windows)
therefore installs one stable package and a local marketplace without mutating
any harness configuration:

**macOS / Linux (POSIX):**
```bash
curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.ps1 | iex
```

The script requires Node 22+ and Git, then prints both paths. Any
standards-conformant Agent Plugins client can load the plugin directory, though
clients outside the pinned probe remain unverified. Pinned clients with their own package
manager use the commands in the README compatibility table; this is delivery
over one installed artifact, not five repackaged plugins. Clients may cache a
copy, so updating or deleting the local artifact does not update or unregister
client-managed copies.

Claude Code 2.1.288 accepts the public marketplace flow (verified from a fresh install, [`docs/RELEASE-ACCEPTANCE.md`](RELEASE-ACCEPTANCE.md)):

```text
/plugin marketplace add gaia-research/gaia-skill-heaven
/plugin install skill-heaven@gaia-skill-heaven
```

Pi remains a namespaced adapter because it is not a native Agent Plugins client.
Pi 0.99+ has its own MCP runtime, but re-probed on 1.0.4 that route was not
equivalent: under an MCP replacement extension the summon tool was no longer
declared directly, and `--no-mcp` removes it. The adapter maps portable skills
and `mcp.json` into Pi's extension API and works under any of them; see its
[`PROBE.md`](../plugins/skill-heaven/dev.skill-heaven.pi/PROBE.md).

Antigravity reads plugin MCP servers only from `mcp_config.json`; the plugin
ships one beside `mcp.json` (the same server with a fixed address, held by a test). Both files set
`CLAUDE_CODE_SESSION_ID` to nothing, so that a client started from a shell of a Claude Code
conversation does not use that conversation's summon session. On
Antigravity the surfaces are namespaced (`/skill-heaven:summon`).
`install.sh` remains separate and installs the standalone `*-zero` launchers.

`gaia-mcp` remains deprecated. Existing
`claude-zero@gaia-skill-heaven` marketplace installs migrate through the
`renames` entry in `marketplace.json` (Claude Code ≥ 2.1.193).

## Optional console for Claude Code (preview)

`plugins/skill-heaven-console` is a second, optional plugin in the same
marketplace, built on Claude Code 2.1.293's early-access Mods API (function
hooks). It is a **projection**, not part of the portable package: the portable
`skill-heaven` plugin is unchanged, and no other client sees the console. It
stays dormant until Skill Heaven is used in the session (a summon, a rung command, `/heaven` or `/lens`;
its one exception is an opt-in `SessionStart` context line, `session_context = on`, default off; Core still has no hooks;
founder ruling 2026-11-04), then adds a status entry beside the user's own (`$.ui.status` — it never touches
`statusLine` settings), the Lens band, and the `/heaven` pane. It observes summon
results, `Read`s of materialized `SKILL.md` files, `/skill-*` command text and
agent ids; it returns every observed result unchanged, writes nothing to disk,
and its only tool call is `/lens`'s `preview: true` summon, which materializes
nothing. Its copy of the status model is a committed bundle of `packages/status`
(`npm run build:status`, CI-checked). Static evidence on Claude Code 2.1.293:
`claude plugin validate plugins/skill-heaven-console` passes (it reads the module
and reports only `$.state` writes — no filesystem, process, network, store or
settings calls), and `claude plugin test` runs 45 engine tests over the
terminal and desktop surfaces, all passing. The terminal surface was probed live
in a logged-in 2.1.294 session (PR #187), which fixed five defects the probe
exposed. **Not yet probed:** desktop paint; the console stays labelled preview. Design of record:
[`docs/CONTROL-PLANE.md`](CONTROL-PLANE.md).

## Installed harness versions drifted from the pins (2026-10-07) — resolved 2026-10-08

The cloud control-plane pass found the installed versions ahead of the pins and could only run
static checks. PR #187 ran the logged-in cells locally (macOS, Herdr panes):

| Client | Version | Result | Evidence |
|---|---|---|---|
| Claude Code | 2.1.294 | plugin + console live in the terminal. A bare `/skill-zero` was refused until #366; `/skill-heaven:<surface>` works | [`plugins/skill-heaven/PROBE.md`](../plugins/skill-heaven/PROBE.md) |
| Codex | 0.161.0 | plugin added, summon call completed | same |
| Pi | 1.0.4 | adapter correct and kept; `skill-zero` frontmatter fixed | [`dev.skill-heaven.pi/PROBE.md`](../plugins/skill-heaven/dev.skill-heaven.pi/PROBE.md) |
| Grok | 1.0.46 | install + details only (not signed in here) | [`plugins/skill-heaven/PROBE.md`](../plugins/skill-heaven/PROBE.md) |
| Hermes | 0.20.0 | installed, enabled, summon call completed | same |
| Antigravity | 1.3.1 | **Partial → Compatible** after `mcp_config.json`: summon + four surfaces live, real HOME | [`packages/agy-zero/PROBE.md`](../packages/agy-zero/PROBE.md) |

Still open: the console's desktop paint (needs a user-scope install) and the native Windows
installer run (#94).

## Not built

Stated here so no surface implies otherwise:

- **Heaven/Hell stamps.** Routing falls back to relevance ranking, and no
  surface may present stamp-gated routing as running.
- **The entropy benchmark.** What each rung should reach for is being worked
  out in use until it lands.
- **Hard enforcement of the `zero` cut.** No server-side gate exists; the cut is
  honoured per use by the caller, and generated output never enforces it.
- **Behavior-aware Ultra composition.** The core S-now controller is
  deterministic and event-driven; it holds without an explicit validated
  behavioral event. Arbor-backed composition and campaign orchestration are
  not built here.
- **Relevance-band filtering.** The engine takes a depth, not a score band.
- **Every possible client's install UX.** The package is portable, but the
  Agent Plugins specification leaves install and enable flows to clients. The
  pinned Codex, Hermes, Grok, Claude and Pi paths are probed; other conformant
  clients may load the same installed directory through their own UI or command,
  but are not claimed as verified.

## Authority

Every surface in this repo cites **N13** (`docs/LADDER-FLOW.md`) for "nothing on
the line refuses — Hell and Ultra are ratified; what is outstanding is
implementation, not permission."

⚠️ **The local `gaia-research` checkout's `founder/RATIFICATION.md` carries no
N11, N12 or N13, and still carries `P2 | INVARIANT — Hell and ultra are
gated`.** Either that clone needs a fetch, or the ratification delta must land
upstream. This is flagged, not papered over: the implementation here follows
N13 as recorded in `docs/LADDER-FLOW.md`, and the owner needs to reconcile the
two (D9).
