# PROBE — Grok 0.2.118 skill scoping (WP12)

**Harness:** `grok` 0.2.118 (`[unknown]` channel)
**Date:** 2026-08-07
**Visible evidence pane:** `w8:pQ`
**Account caveat:** this is the free-tier account without SuperGrok. A failure or missing capability below must not be promoted to a harness limitation when it may be an account-tier limitation.

All load-bearing Grok invocations in this probe were sent to the visible herdr pane with `herdr pane send-text`; the exact output files used while probing were under `/tmp/grok-zero-*` and are disposable.

## Baseline and scoped home

Exact baseline cell, repeated twice:

```text
grok inspect
```

Literal load-bearing output from both runs:

```text
  └ Version: 0.2.118 [unknown]
  Skills (110)
```

The skill-source breakdown was stable: **75 user**, **16 bundled**, **10 `plugin: cloudflare`**, **1 `plugin: frontend-design [claude]`**, and **8 `plugin: rock-favor`**. The full human reports differed only in nondeterministic MCP/plugin ordering; count and source counts agreed.

Exact scoped-home cell (two independent disposable homes, each with `cp ~/.grok/auth.json "$SCOPE/auth.json"`), repeated twice per home:

```text
GROK_HOME="$SCOPE" grok inspect
```

Literal comparison:

```text
  Skills (79)
```

Both scoped runs agreed on count/source: **70 user** skills from `~/.agents/skills`, **1 `plugin: frontend-design [claude]`, 8 `plugin: rock-favor`**; bundled skills and the Cloudflare plugin were absent. `Config Sources` reported `User: (none)`. A scoped home without the auth copy was not treated as a valid cell; the copied auth file is the exact Codex-shaped trap this probe was checking.

## Project scope

A disposable git repo `/tmp/grok-zero-project-scope` contained `.claude/skills/project-marker/SKILL.md`; `/tmp/grok-zero-bare-scope` had no `.claude/` directory. Exact cells, each repeated twice:

```text
grok --cwd /tmp/grok-zero-project-scope inspect
grok --cwd /tmp/grok-zero-bare-scope inspect
GROK_HOME="$SCOPE" grok --cwd /tmp/grok-zero-project-scope inspect
```

Results:

```text
project home:  Skills (111), └ project-marker ... project [claude]
bare home:     Skills (110)
scoped home:   Skills (80), └ project-marker ... project [claude]
```

`GROK_CLAUDE_SKILLS_ENABLED=false` and a scoped `[compat.claude] skills = false` config both kept the marker listed as `[disabled]` (80 skills), so compatibility-off is not listing eviction. A scoped config with `[skills] ignore = ["/tmp/grok-zero-project-scope/.claude/skills"]` removed the marker (79 skills) twice. **Conclusion:** project skills can be evicted without changing `--cwd` when the launcher writes an exact discovered-path ignore entry; compatibility-off alone cannot. There is no demonstrated generic wildcard that safely covers arbitrary external/plugin roots.

## Scoped session usability

Exact cell, repeated twice:

```text
GROK_HOME="$SCOPE" grok -p "Reply with exactly: OK"
```

Both exited 0 and printed `OK`. Auth survived: **yes**. The final clean-room composition below also answered `OK` twice.

## Floor composition probe

A disposable scoped home copied `auth.json` and wrote a session-only `config.toml` with:

```toml
[compat.claude]
skills = false
[compat.cursor]
skills = false
[skills]
ignore = [
  "/Users/marcotiongson/.agents/skills",
  "/Users/marcotiongson/.agents/skills/impeccable",
  "/Users/marcotiongson/.agents/skills/pi-config",
  "/Users/marcotiongson/.claude/skills",
  "/Users/marcotiongson/Documents/gaia-research/.claude/skills",
  "/Users/marcotiongson/Documents/pi-config/skills/pi-config",
  "/tmp/grok-zero-floor-final/bundled/skills",
  "/tmp/grok-zero-project-scope/.claude/skills"
]
[plugins]
disabled = ["frontend-design", "rock-favor", "claude-zero"]
```

The `$GROK_HOME/bundled/skills` ignore is load-bearing: a fresh home seeded 21 bundled skills after its first start. With that session path ignored, exact `GROK_HOME=/tmp/grok-zero-floor-final grok inspect` runs reported **`Skills (0)`** twice; the same composition with `--cwd /tmp/grok-zero-project-scope` also reported **`Skills (0)`** twice. `GROK_HOME=... grok -p "Reply with exactly: OK"` answered `OK` twice. This is a verified pinned-machine composition, but its absolute path and installed-plugin inventory are not portable evidence of a universal route; the implementation stays recipe-only for non-native postures rather than guessing.

The probe also tried `[plugins].disabled` plain names, `@marketplace` names, `user/...` names, and `"*"`. Plain observed names suppressed the observed plugin skills; the other spellings/wildcard did not. The plugin inventory is therefore an open portability boundary, not a reason to mutate global plugin state.

## Product-floor composition

The nearest launchable product composition used the same session config and auth copy but omitted `[plugins].disabled`, leaving the installed plugin surface as the door. Exact cells, repeated twice each:

```text
GROK_HOME=/tmp/grok-zero-product-final grok inspect
GROK_HOME=/tmp/grok-zero-product-final grok --cwd /tmp/grok-zero-project-scope inspect
GROK_HOME=/tmp/grok-zero-product-final grok -p "Reply with exactly: OK"
```

Both listing cells reported **`Skills (9)`** (the observed plugin skills: eight Rock skills plus the disabled frontend listing), including when the disposable project Claude skill was present. Both answer cells exited 0 and printed `OK`. This preserves the plugin/door surface but remains recipe-only in the compiled door because the portable installed-plugin inventory is not demonstrated.

## Curated readmission

A disposable `SKILL.md` named `grok-zero-path-probe` was copied to `$GROK_HOME/skills/grok-zero-path-probe` in the same clean-room config. Exact cells, repeated twice:

```text
GROK_HOME=/tmp/grok-zero-curated-final grok inspect
GROK_HOME=/tmp/grok-zero-curated-final grok -p "/grok-zero-path-probe"
```

`grok inspect` reported **`Skills (1)`** and the literal source line `grok-zero-path-probe user` in both runs. Both inference runs emitted the marker `GROK_PATH_SKILL_LOADED`; one added a short preamble, so exact prose did not byte-match, but discovery and marker agreement did. **Curated directory placement: yes**, with a session-scoped `GROK_HOME/skills/<name>` copy. No token dose was measured or claimed.

## Conclusion

`GROK_HOME` is a real session-scoping lever and auth survives when copied. Project Claude skills are not removed by compatibility-off, but exact `[skills].ignore` entries remove them without changing `--cwd`. A pinned-machine config can reach zero and a curated copy can reach exactly one, yet there is no verified portable all-plugin/absolute-path wildcard route. Floor/product-floor/curated therefore compile as **recipes**, not live exec routes; native remains untouched. `--no-memory`, `--no-subagents`, `--no-plan`, and `--disable-web-search` are documented session flags and are included in the recipes, but no dose is inferred from them.

## WP14 — inspect-derived exact-path route (2026-08-07)

The earlier negative is retained above: a static wildcard is not demonstrated, and a single
compatibility toggle is not eviction. WP14 tested the route the brief called for: create a
session-scoped `GROK_HOME`, copy auth (**1678 bytes**), ask Grok's disk enumerator
`grok inspect --json` for every discovered skill's `source.path`, and write exact path/parent
entries into `[skills].ignore`. No `grok plugin disable` command or global mutation was used.
All load-bearing cells below ran in visible pane **`w8:p12`**, with each composition repeated
twice.

A one-pass exact-path attempt is a useful negative finding. Starting from the scoped report
(79 skills: 70 user, 9 plugin), ignoring the 79 exact `SKILL.md` paths (or their 79 parent
directories) left 44 skills: 35 user skills from the newly exposed `.claude/skills` root and
all 9 plugin skills. Exact entries must therefore be accumulated across discovery passes, and
plugin skills need the observed plugin names in `[plugins].disabled` for the benchmark floor.

The final iterative floor cell kept the config entirely inside the disposable home. Literal
output from both repetitions:

```text
GROK_ITER_ROUND=1 COUNT=79 SOURCES=plugin:9,user:70
GROK_ITER_IGNORE_TOTAL=158 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=2 COUNT=35 SOURCES=user:35
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=3 COUNT=0 SOURCES=
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=4 COUNT=0 SOURCES=
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_FINAL_COUNT=0
GROK_ITER_FINAL_SOURCES=
GROK_ITER_FINAL_NAMES=
GROK_ITER_OK
GROK_ITER_STATUS=0
```

The product-floor arm intentionally leaves observed plugins as the door surface and does not
claim zero skills. Both repetitions agreed:

```text
GROK_ITER_ROUND=1 COUNT=79 SOURCES=plugin:9,user:70
GROK_ITER_IGNORE_TOTAL=158 GROK_ITER_PLUGIN_DISABLE_TOTAL=0
GROK_ITER_ROUND=2 COUNT=44 SOURCES=plugin:9,user:35
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=0
GROK_ITER_ROUND=3 COUNT=9 SOURCES=plugin:9
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=0
GROK_ITER_ROUND=4 COUNT=9 SOURCES=plugin:9
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=0
GROK_ITER_FINAL_COUNT=9
GROK_ITER_FINAL_SOURCES=plugin:9
GROK_ITER_FINAL_NAMES=frontend-design,clear-rock-cache,resave-rock-route,rock-api,rock-favor,rock-merge-duplicates,rock-rostering-assignments,rock-ssh,rock-workflow-forms
GROK_ITER_OK
GROK_ITER_STATUS=0
```

Curated readmission copied a disposable `grok-zero-path-probe` skill into
`GROK_HOME/skills`, excluded its canonical path from the dynamic ignores, and disabled the
observed plugin names. Both repetitions agreed:

```text
GROK_ITER_ROUND=1 COUNT=80 SOURCES=plugin:9,user:71
GROK_ITER_IGNORE_TOTAL=158 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=2 COUNT=36 SOURCES=user:36
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=3 COUNT=1 SOURCES=user:1
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_ROUND=4 COUNT=1 SOURCES=user:1
GROK_ITER_IGNORE_TOTAL=228 GROK_ITER_PLUGIN_DISABLE_TOTAL=3
GROK_ITER_FINAL_COUNT=1
GROK_ITER_FINAL_SOURCES=user:1
GROK_ITER_FINAL_NAMES=grok-zero-path-probe
GROK_ITER_OK
GROK_ITER_STATUS=0
```

**WP14 conclusion:** discovery is reproducible on Grok 0.2.118, auth survives, and the exact
inspect-derived session config closes the old root/plugin gap. Floor reaches zero, product-floor
launches with its 9-skill installed-plugin door surface, and curated reaches exactly one named
skill. This licenses `execSupport: "exec"` for the composed launcher route. The old negative
still applies to a bare static config or wildcard; the launcher must re-discover and accumulate
exact paths each session, and only the benchmark/curated arms may disable the observed plugin
names.

### Door smoke test

After the WP14 probe, the actual door was launched in visible pane **`w8:p12`**:

```text
node packages/grok-zero/bin/grok-zero.mjs --posture product-floor -- \
  -p "Reply with exactly: GROK_HEAVEN_OK"
```

The launcher performed the iterative inspect/config composition and spawned Grok; the session
returned:

```text
GROK_HEAVEN_OK
```

## Status line (#137, 2026-12-23)

**Class: real program, stand-in model.** Grok 1.0.116 (`d45bc0d81417`) and 1.0.119, Linux x64,
Node 22, in a 140x40 pseudo-terminal. There was no Grok login: a small local server answered as the
model through a `[model.x] base_url`, and asked for the `summon` tool when told to. A `grok` shim on
`PATH`, used only for the test, added that model to the session's `config.toml` and then started the
real Grok. The summon server was the bundled plugin, passed with `-- --plugin-dir`, with a local
folder as its skill source. The test runner pressed Enter on Grok's permission prompt.

### What Grok painted

| Case | Before | After one summon |
|---|---|---|
| `product-floor` (1.0.116 and 1.0.119) | `◇ entropy ‹‹ [ZERO] ›› · 0 skills · 1% ctx` | `◇ entropy ‹‹ [ZERO] ›› · 1 skill · 1% ctx` |
| `SKILL_HEAVEN_STATUS=full` | `… · 0 skills / 0 summons · 1% ctx` | `… · 1 skill / 1 summon · +review · 1% ctx` |
| `curated`, one skill named | `◇ entropy ‹‹ [CURATED] ›› · 0 skills · 1% ctx` | `… · 1 skill · 1% ctx` |
| `SKILL_HEAVEN_STATUS=off` | no row | no row |
| `floor` | no row | no row |
| `native`, the user has their own status line | the user's row | the user's row |
| launcher in a folder named ``a b $HOME it's "q" #1`` | as `product-floor` | as `product-floor` |
| skill name with ANSI, OSC and BEL bytes | | `+evilx`, and no such bytes in the terminal output |

A summon with no match left `0 skills`. `/new` after a summon went back to `0 skills`, and a summon in
the new conversation made it `1 skill` (both versions).

**Controls.** With the block left out of the config that is written, and nothing else changed, the
row was gone before and after a summon; put back, it returned. After a `native` run Grok had added
`[marketplace] default_skills_installs_purged` to the user's config. The same file, byte for byte,
came from starting Grok without the launcher, so that is Grok's own.

### How the row finds its summon session

- Grok gives the script `session_id` and `transcript_path`, the session's own `updates.jsonl` in the
  throwaway `GROK_HOME`. A finished summon is a line there with the engine's result, and the result
  names the summon session folder. The script reads that line, checks the folder, and counts from
  its `session.json`, as `claude-zero` does.
- The engine's own session index does not work here. It records a session only under
  `CLAUDE_CODE_SESSION_ID`. Grok gives its MCP servers `GROK_SESSION_ID`, which equals the stdin
  `session_id`, but the engine does not read it.
- A `CLAUDE_CODE_SESSION_ID` that Grok inherits, from a shell of a Claude Code conversation, reaches the
  plugin's server too (1.0.116, stand-in model), and the engine would take over that conversation's session.
  So the launcher does not pass it on to Grok. Without the launcher it still gets there: Grok reads
  `.mcp.json`, as Claude Code does, and ignores `mcpServers` in a `.grok-plugin/plugin.json`. The server
  therefore does not use the id when the client's name starts with `grok-` (Grok says
  `grok-shell-skill-summon`).
- `SKILL_SUMMON_SESSION` set by the launcher does reach both the server and the script. It was not
  used: `/new` starts a second summon server while the first still runs, and both would write one folder.
- Observed in the record: a refused call and an engine error end as `failed`; a call cancelled while it
  runs has no result, only the end of the turn (shown as `? skills`); a result over Grok's size limit is
  cut in the middle of the JSON, and the folder is then read from the first skill's path.

### Other facts the wiring depends on

- The environment of `grok-zero` reaches the script, and so do the two variables it sets. The working
  directory is the session's. `COLUMNS` is the row's width.
- Grok fills `$NAME` in `command` when it loads the config. The command is fixed text and the script's
  path is in the environment, so no path is ever in it.
- The script loads only its own settings, through the same loader as the launchers. In a folder with its
  own `package.json` and `tsconfig.json`, real Grok (1.0.116 and 1.0.119) painted the normal row before
  and after a summon. A project's `[env]` in `.grok/config.toml` does not reach the script.
- Before the first message stdin has no `transcript_path` and no `session_usage`, and both `session_*`
  token counts are `0` (the guide says they are left out when unknown). That is the one case where the
  row says `0 skills` without a record. Grok paints no status line on its welcome screen.
- **Cost.** The script reads the whole session record each time. One run took 0.08 s for a tiny record,
  0.12 to 0.15 s at 10 MB and 0.2 to 0.3 s at 31 MB, on Linux. During a turn Grok ran it about 2.5 times
  a second. A record over 32 MB is not read, and the row says `? skills`.

### What these sessions offer for summoning

With the Skill Heaven plugin installed by `grok plugin install`, Grok reported no plugins and no MCP
servers under `product-floor`, `floor` and `curated`: the session's `GROK_HOME` is not where the plugin
is installed. Only `native`, or `-- --plugin-dir`, gave a session `/summon`. This does not match the
product-floor result of WP14 above (0.2.118, other plugins), and it is not changed here.
**Since #375** `product-floor` has `/summon` from the launcher's own copy; see below.

### Not covered

macOS with the real program; a real model; Grok's daemon (it sends no `transcript_path`, so
the row should say `? skills` after the first message); a summon made by a subagent; resume, fork and rewind; an organization's
managed policy. The record's format is Grok's own: **re-check on every Grok upgrade.**

## Status line on Windows (#41, 2026-12-24)

Real Grok 1.0.116 from npm in a pseudo console on Windows Server 2025, stand-in model, throwaway home.
Runs: [first](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51488811912),
[second](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51491618997),
[third](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51494119800).

- **Shell.** Grok gives a command line to pwsh, also from a Git Bash terminal. `GROK_SHELL` set to
  `pwsh`, `powershell`, `bash` or `cmd` changes that. PowerShell 7 and Git Bash were installed; without
  them the choice was not read.
- **`node -e "..."`**, the command used on Linux and macOS, painted in pwsh, Windows PowerShell and Git
  Bash, and not in `cmd`. `cmd` may also look in the current folder before `PATH`.
- **A quoted path to `node`** with an argument failed with every shell setting (os error 123).
- **Only the path of a batch file** worked with every shell setting, with and without a space in it.
  Grok starts it itself (`cmd.exe /e:ON /v:OFF /d /c <path>`), with none of those shells between.

So on Windows the session dir has a `grok-zero-statusline.cmd` that starts `node` by its full path, and
the command is `$GROK_ZERO_STATUSLINE_CMD`, which Grok fills in with the path of that file. No program is
looked up by name. The real `grok-zero` painted the row with that in all five shell settings, twice each,
with another `node.exe` and `node.cmd` in the current folder; ours ran. It also painted from a user folder
with spaces, `& ( ) ' %` and non-ASCII letters, and after `/exit` no session dir was left (7 of 7).
A folder name with a variable between percent signs (`%PATH%`) gave `[status line: exit 1]`, 2 of 2.

**After a summon** ([first](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51540057922), [second](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51543130623),
[third](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51545538362), stand-in model). In 9 of 12 runs the row
went from `0 skills` to `1 skill`. In the other 3 it stayed at `0 skills` for the 25 s we waited. The one of these that was looked at had
the finished summon in Grok's record, and the row said `1 skill` after the next message. Grok's guide says that it does not run
the script while the session is idle, so the last run of the turn probably came before the record was written. That is an
inference. It was not seen on Linux (10 of 10 correct). On Windows the block now also sets Grok's `refresh_interval = 5`: 12 of 12.
In those 12 runs the row was already right within a second, so none of them shows the timer correcting a late row. On Linux, real
Grok with this setting ran the script every 5 s while idle, and not at all without it.

## Windows and macOS (#41, 2026-12-23)

Apart from the status line, the harness findings above were not re-run on Windows or macOS as part of
#41 and hold only for the hosts and versions they name. For the rest, this door's `--print`
composition and a launch against a stub harness were exercised there, and on 2026-12-24 one summon
through the launcher with real Grok and a stand-in model. See [the platform record](../../docs/evidence/platforms-41/PROBE.md).

## The plugin at `zero` (#375, 2026-12-24)

Grok **1.0.116** and **1.0.119** (alpha), Linux x64, throwaway homes, a local stand-in model that
records every request and calls the summon tool as Grok offers it. No login and no real model, so
this shows what Grok sends and runs, not how a model behaves. All launches went through
`grok-zero.mjs`; both versions gave the same result in every row.

| Case | Command text reaches the model | Summon |
|---|---|---|
| before #375, `grok -p "/summon rust review"` | no: `Unknown command: /summon` | none |
| now, `grok -p`, nothing allowed | yes | not run: "a headless run cannot ask for approval" |
| now, `grok -p` with `--allow 'MCPTool(skill-summon__summon)'`, or with `--always-approve` | yes | answered |
| now, with `--always-approve` and `SKILL_HEAVEN_ZERO_CUTS=all` | yes | refused |
| now, interactive UI in a pty, "Yes" at Grok's own question | yes | answered; the status line goes from `0 skills` to `1 skill` |
| the same with the cut and an inherited `SKILL_HEAVEN_ZERO_CUTS_SETTING=temporary` (1.0.116) | yes | refused; the status line stays at `0 skills` |
| no plugin folder beside the launcher | no, and the launcher says so | none |

**Other skills.** The home held ten personal skills, in `.agents`, `.claude`, `.grok`, `.codex` and
`.cursor`. Plain `grok` (1.0.116) listed six of them to the model. `grok-zero` listed none, before and after.
The model's first real request for `hello` differed in one block only: the connected `skill-summon`
server. The five plugin commands are not in the model's list.

**One copy only.** With the plugin also installed in Claude Code (which Grok reads), each copy's
server wrote its name to a file at start: only the session's copy started, with the Claude Code copy
turned on and turned off. With an extra `-- --plugin-dir <dir>`, only that folder's server started.

**A project's own copy.** With `skill-heaven` in the project's `.grok/plugins` or `.claude/plugins`,
`grok inspect --json` shows that copy instead of ours, and `enabled = ["skill-heaven"]` would turn it
on once the folder is trusted. The launcher sees this in its inspect pass, leaves the name off and
says that it added nothing.

**Why a copy and not `--plugin-dir`.** The hidden flag works, but Grok refuses it together with a
subcommand (`grok-zero -- models` would break), documents that it is ignored in leader mode, and does not load a
plugin whose name is turned off in Claude Code's settings. A copy in `GROK_HOME/plugins` has none of
these limits. It stays off until `[plugins] enabled` names it.

**Windows.** The plugin starts its server as `node`, without a path. Grok 1.0.116 on Windows takes the
`node` from `PATH`, also with another `node.exe` or `node.cmd` in the current folder (#41,
[record](../../docs/evidence/platforms-41/PROBE.md#second-windows-pass-2026-12-24)). That was an
installed plugin. The real `grok-zero` then summoned from this copy there too, and refused under the cut
([real program, stand-in model](../../docs/evidence/platforms-41/PROBE.md#summons-through-the-launchers-real-programs-2026-12-24)).
