# PROBE — codex-cli 0.146.0 skill suppression (WP4, Step A1)

**Harness:** `codex` 0.146.0 (`codex --version` → `codex-cli 0.146.0`)
**Date:** 2026-08-07
**Model used for every probe:** `gpt-5.6-luna -c model_reasoning_effort=low` ("Luna Light" — there
is no `gpt-5.6-luna-light` model id; effort is a `-c` setting on `gpt-5.6-luna`, not a separate
model)
**cwd:** `/Users/marcotiongson/sh-wt-doors`
**Method:** every invocation run in a visible herdr pane (Rule 0), pane id `w8:pA`. Prompt:
`"List every skill you have available, by name. If none, say NONE."` Codex's own `tokens used`
trailer (ground truth, not self-report) is recorded alongside the listing for every cell.

## Cell 1 — baseline isolation flags (no `--ignore-user-config`, no `--ignore-rules`)

```
codex exec --skip-git-repo-check --ephemeral --sandbox read-only \
  --model gpt-5.6-luna -c model_reasoning_effort=low \
  "List every skill you have available, by name. If none, say NONE."
```

Result: a 46-item skill listing (`codex`, `imagegen`, `openai-docs`, `plugin-creator`,
`skill-creator`, `skill-installer`, `browser:control-in-app-browser`, `chrome:control-chrome`,
`computer-use:computer-use`, `documents:documents`, `firecrawl*` (14 items),
`frontend-design:frontend-design`, `github:*` (4 items), `grill-me`, `grill-with-docs`,
`grilling`, `hatch-pet`, `impeccable`, `improve-codebase-architecture`, `pdf:pdf`, `pi-config`,
`presentations:Presentations`, `resolving-merge-conflicts`, `sites:*` (2 items),
`spreadsheets:*` (2 items), `tdd`, `template-creator:template-creator`, `visualize:visualize`).
**`tokens used`: 10,092.**

## Cell 2 — `--ignore-user-config --ignore-rules` added

```
codex exec --skip-git-repo-check --ephemeral --sandbox read-only \
  --ignore-user-config --ignore-rules \
  --model gpt-5.6-luna -c model_reasoning_effort=low \
  "List every skill you have available, by name. If none, say NONE."
```

Result: **NOT suppressed.** The listing does not shrink to `NONE` or even shrink much — it
changes shape to a *different*, larger ~70-item set (`ask-matt`, `codebase-design`,
`decision-mapping`, `design-an-interface`, `diagnosing-bugs`, `domain-modeling`, `edit-article`,
`find-skills`, `firecrawl*` (23 items), `git-guardrails-claude-code`, `graphify`, `grill-me`,
`grill-with-docs`, `grilling`, `handoff`, `hatch-pet`, `impeccable`, `implement`,
`improve-codebase-architecture`, `migrate-to-shoehorn`, `obsidian-vault`, `pi-config`, `pi-cost`,
`prototype`, `qa`, `request-refactor-plan`, `resolving-merge-conflicts`, `review`,
`scaffold-exercises`, `setup-matt-pocock-skills`, `setup-pre-commit`, `tdd`, `teach`, `to-issues`,
`to-prd`, `triage`, `ubiquitous-language`, `writing-beats`, `writing-fragments`,
`writing-great-skills`, `writing-shape`, plus at least `codex`/`imagegen` scrolled out of the
captured pane buffer before the read). **`tokens used`: 6,294** — lower than cell 1, but this is
a *different skill source becoming visible*, not suppression: `--ignore-user-config` evidently
drops whichever config points at the cell-1 set (a bundled/marketplace-flavored list —
`imagegen`, `plugin-creator`, `skill-installer`, namespaced `browser:`/`chrome:`/
`computer-use:`/`documents:`/`github:`/`sites:`/`spreadsheets:` entries) and, with that config
gone, codex falls through to a different root entirely — one that reads like this machine's
general `~/.agents/skills`-flavored skill collection (`codebase-design`, `handoff`, `implement`,
`teach`, `triage`, `ubiquitous-language`, etc., none of which appeared in cell 1 at all). Either
way the model still sees a large, real, named skill listing. **Negative result, recorded
plainly (D8): `--ignore-user-config --ignore-rules` does not get codex to `NONE`.**

## Cell 3 — per-session `skills.config` toggle (finding A2, re-verified here on 0.146.0)

```
codex exec --skip-git-repo-check --ephemeral --sandbox read-only \
  --model gpt-5.6-luna -c model_reasoning_effort=low \
  -c 'skills.config=[{path="/Users/marcotiongson/.codex/skills/hatch-pet/SKILL.md", enabled=false}]' \
  "List every skill you have available, by name. If none, say NONE."
```

Result: the **same 46-item cell-1 listing, minus `hatch-pet`** — confirmed absent this run.
**`tokens used`: 10,058** (a 34-token drop off cell 1's 10,092, consistent with removing one
small skill's listing entry). **A2 holds on 0.146.0**, same as the 0.145.0 finding this brief
cites (gaia-research PR #133): the per-session `-c 'skills.config=[...]'` toggle reaches the
skills surface per invocation, nothing written to `config.toml`, no restart needed.

## What was NOT re-probed here (and why)

A fourth cell — scoping `CODEX_HOME` to an empty session dir (the actual `compileCodex()` route)
— was attempted to directly test whether `CODEX_HOME` scoping alone evicts the cell-1 set, but
copying `auth.json` into the scoped dir was blocked by this session's own tool-permission
classifier (copying a credentials file). Not re-attempted; not worked around. This does not
change the conclusion below — cell 2 already establishes, empirically, that a *much broader*
suppression than plain `CODEX_HOME` scoping (`--ignore-user-config` + `--ignore-rules`, which
subsumes anything `CODEX_HOME`-scoped config alone could do) still leaves a full, real skill
listing visible. If the broader flags can't reach `NONE`, `CODEX_HOME` scoping alone — which is
strictly weaker — cannot either.

## Conclusion

**No combination of CLI-level suppression flags tested (`--ignore-user-config`,
`--ignore-rules`, or both together) gets codex to `NONE`.** They only change *which* skill root
is visible, never zero out the surface. This matches — and re-confirms on 0.146.0 — the standing
conclusion already recorded in `packages/core/src/compile.ts`'s `compileCodex()` comment: codex
discovers skills from multiple independent roots (at least two are directly demonstrated here by
cells 1 vs. 2; the matrix additionally documents `.agents/skills`, `~/.agents/skills`,
`/etc/codex/skills`, and bundled system skills as further roots), and no flag or env var
suppresses all of them at once. The per-session `skills.config` toggle (cell 3, A2) is real and
reproduces cleanly — but it only removes skills named explicitly in that one flag, one at a time;
it does not compute a disable entry for every skill discovered across every root, so it cannot by
itself produce a clean `floor` or a leak-free `curated` set.

**`execSupport` stays `"recipe"` for codex.** See `compileCodex()`'s existing comment for the
full reasoning — this probe adds fresh, version-pinned (0.146.0) evidence for exactly that
conclusion rather than overturning it. A negative result is a first-class finding here (D8): the
honest outcome of Step A1 is "still cannot be spawned cleanly," not a promotion to `exec`.

## WP14 — exact-path clean-room re-probe (2026-08-07)

The earlier negative is retained above: isolation flags alone still do not suppress the
independent roots. WP14 answered the specific remaining gap rather than erasing that finding.
Codex 0.146.0's app-server exposes a disk-backed `skills/list` method with each discovered
`SKILL.md` path and an `enabled` field. This is the hard instrument for this cell; no model
self-report was used for the count. All cells below ran in visible pane **`w8:p11`**, twice.

The baseline app-server cell was:

```text
codex app-server --stdio
  initialize(clientInfo=wp14, experimentalApi=true)
  initialized
  skills/list(cwds=["/Users/marcotiongson/sh-wt-exec"], forceReload=true)
```

Literal repeated output:

```text
CODEX_APP_BASELINE_COUNT=90
CODEX_APP_BASELINE_ENABLED=45
CODEX_APP_BASELINE_REPEAT_COUNT=90
CODEX_APP_BASELINE_REPEAT_ENABLED=45
```

The composed cell created a disposable `$SCOPE/codex`, copied
`$HOME/.codex/auth.json` into it (**4224 bytes**), ran the same `skills/list` against that
scoped home, generated one `[[skills.config]]` `enabled = false` entry for each exact path
reported by that scan, and then rescanned. Literal output from both repetitions:

```text
CODEX_SCOPED_COUNT=76
CODEX_SCOPED_ENABLED=76
CODEX_SCOPED_SCOPES=system,user
CODEX_DISABLE_ENTRIES=76
CODEX_AUTH_BYTES=    4224
CODEX_COMPOSED_COUNT=76
CODEX_COMPOSED_ENABLED=0
```

The config entries are generated from Codex's own discovered paths, so this closes the old
"other roots are not computed" gap without assuming a portable root list. The total metadata
count remains 76, but **zero** entries are enabled; that distinction is the hard result. No
shared `~/.codex` file was written; each scope was removed after the cell.

A real scoped inference followed each composed scan:

```text
CODEX_HOME="$SCOPE/codex" codex exec --skip-git-repo-check --ephemeral \
  --sandbox read-only --ignore-rules --model gpt-5.6-luna \
  -c model_reasoning_effort=low "Reply with exactly: CODEX_COMPOSED_OK"
```

Both visible launches authenticated and exited 0:

```text
CODEX_COMPOSED_OK
tokens used
1,802
CODEX_COMPOSED_STATUS=0
```

For curated readmission, a disposable `wp14-canary` skill was copied under the scoped
`CODEX_HOME/skills`, the same exact-path scan disabled every other result, and macOS `/tmp`
was canonicalized to `/private/tmp` before matching. Both repetitions reported:

```text
CODEX_CURATED_DISCOVERED=77
CODEX_CURATED_DISABLED=76
CODEX_CURATED_COUNT=77
CODEX_CURATED_ENABLED=1
CODEX_CURATED_ENABLED_NAMES=wp14-canary
CODEX_CURATED_OK
tokens used
1,951
CODEX_CURATED_STATUS=0
```

**WP14 conclusion:** the route is now licensed for live exec when the launcher performs the
same session-local sequence: copy auth, materialize curated skills, ask `skills/list` for exact
discovered paths, write session-local `skills.config` disables for every non-readmitted path,
then spawn `codex exec`. The old flag-only negative remains true and is not a license by itself;
the dynamic exact-path discovery is what closes it. `execSupport` may move to `"exec"` only for
this composed launcher route, not for a bare `$CODEX_HOME` or `--ignore-user-config` recipe.

### Door smoke test

After the probe was recorded, the actual door was launched in the same visible pane
**`w8:p11`**:

```text
node packages/codex-zero/bin/codex-zero.mjs --posture product-floor \
  --model gpt-5.6-luna -- -c model_reasoning_effort=low \
  "Reply with exactly: CODEX_HEAVEN_OK"
```

The launcher performed the session-local discovery/config write, then spawned Codex and
returned:

```text
CODEX_HEAVEN_OK
tokens used
1,594
```

## Interactive door route (codex-cli 0.154.0, 2026-09-15)

**Negative that prompted it:** a bare `codex-zero` (herdr pane `w7:p3Y`) composed
`codex exec --skip-git-repo-check --ephemeral --sandbox read-only --ignore-rules` with no
prompt and exited 1 with `No prompt provided. Either specify one as an argument or pipe the
prompt into stdin.` The door could only run headlessly with a prompt.

**Route:** core's `CompileInput` contract is "headless when a prompt is present, interactive
otherwise". `compileCodex` now composes `codex exec` plus its exec-only flags only when there
is a prompt or passthrough; otherwise argv is empty (plus `-m <model>` when given), so the door
spawns the interactive TUI. `--skip-git-repo-check`, `--ephemeral` and `--ignore-rules` are not
accepted by interactive `codex --help`, and a read-only sandbox would leave the session unable
to work. Session scoping (`CODEX_HOME`, auth copy, `skills/list` + `skills.config` disables)
is unchanged.

**Evidence (same pane):**

- `node packages/codex-zero/bin/codex-zero.mjs` from `/tmp` opened `OpenAI Codex (v0.154.0)`,
  past the directory-trust prompt, to the input box.
- While it ran, `skills/list` against the live session `CODEX_HOME` returned
  `listed 40 enabled 0`, and `config.toml` held 40 `enabled = false` entries.
- Headless regression: `codex-zero -- "Reply with exactly: CODEX_ZERO_HEADLESS_OK"` still
  spawned `codex exec`, which authenticated and printed the session header. The account was at
  its usage limit, so no model reply is claimed.

**Open finding, not closed by this route:** the TUI `$` picker still listed `[Skill]` and `[App]`
entries (for example `Audit`, `Build Report`). They come from
`$CODEX_HOME/plugins/cache/openai-curated-remote/**`, 66 `SKILL.md` files that Codex 0.154.0
syncs at startup, after the launcher's pre-spawn `skills/list` scan. This applies to both routes
and is newer than the 0.146.0 WP14 probe. It needs its own probe before any disable is composed.

## How long the `skills/list` answer takes (#399, 2026-12-24)

Linux x64, 4 cores, `codex-zero` with a personal skill and the plugin in place, throwaway home, no login.
Time from the start of the launcher to the launch of `codex` itself. "Cold": Codex's program files dropped
from the disk cache before each start, with 60 busy processes.

| Codex | Until #399: input closed after 3 s | Since: closed at the answer |
|---|---|---|
| `0.179.0` | 3.1 to 3.3 s (5 runs) | 0.27 to 0.36 s (5 runs) |
| `0.181.0-alpha.10` | 3.1 to 3.5 s (5 runs) | 0.29 to 0.33 s (5 runs) |
| `0.179.0`, cold | **no launch, 6 of 6**: `codex skills/list returned no skill data` | 2.3 to 3.3 s (5 runs) |
| `0.181.0-alpha.10`, cold | not run | 2.9 to 3.5 s (5 runs) |

- **Cause.** `codex app-server` stops at the end of its input, answered or not. A Codex that needed longer
  than the fixed 3 seconds never answered.
- The answer did not change: both routes wrote the same `config.toml`, on both versions.
- After its answer Codex ended by itself about 10 ms after its input closed, with exit code 0.
- **The limit is 60 s.** The slowest answer from Codex we have seen took about 3 s. Another harness needed
  24 to 33 s for its first start on a new Windows host (Grok,
  [record](../../docs/evidence/platforms-41/PROBE.md#summons-through-the-launchers-real-programs-2026-12-24)),
  so the limit is about twice that.
- On `windows-latest` and `macos-latest` the real 0.179.0 also started and summoned through `codex-zero`
  this way ([run](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51596261437), stand-in model).
- **Not covered:** a slow first start on Windows or macOS, a signed-in home.

## Windows and macOS (#41, 2026-12-23)

The harness findings above were not re-run on Windows or macOS as part of #41 and hold only
for the hosts and versions they name. On GitHub-hosted `windows-latest` and `macos-latest`
this door's `--print` composition and a launch against a stub harness were exercised. On 2026-12-24
one summon through the launcher was added with the real program and a stand-in model: no login, no
real model. See [the platform record](../../docs/evidence/platforms-41/PROBE.md).

## The plugin at `zero` (#375, 2026-12-24)

Codex **0.179.0** and **0.181.0-alpha.10**, Linux x64, throwaway homes, a local stand-in model that
records every request and calls the summon tool as Codex offers it. No login and no real model, so
this shows what Codex sends and runs, not how a model behaves. All launches went through
`codex-zero.mjs`; both versions gave the same result in every row.

| Case | Command text reaches the model | Summon |
|---|---|---|
| interactive UI in a pty, tool allowed at Codex's own question | yes | answered |
| the same with `SKILL_HEAVEN_ZERO_CUTS=all` and an inherited `SKILL_HEAVEN_ZERO_CUTS_SETTING=temporary` | yes | refused |
| `codex exec` | yes | cancelled by Codex: "interactive approval is unavailable in exec mode" |

**`codex exec` cannot allow this one call.** Codex has `default_tools_approval_mode` per server. For a
plugin's server the key is `plugins.<plugin>@<marketplace>.mcp_servers.<server>`, so it needs the
marketplace name, which is random here. The key on the server's name alone,
`mcp_servers.skill-summon`, does not reach a plugin's server: Codex stops with "invalid transport". With
`--dangerously-bypass-approvals-and-sandbox`, which turns off every prompt and the sandbox, the
summon was answered.

**Where it goes.** Codex has no flag for a plugin folder. `codex plugin add` puts a copy at
`$CODEX_HOME/plugins/cache/<marketplace>/<plugin>/<version>` and enables it in `config.toml`. The
launcher does the same in the session's `CODEX_HOME`. Codex accepted `local` as the version, and
needed no marketplace entry.

**The marketplace name is random.** The first version used `gaia-skill-heaven`, the public name. In a
trusted project with a marketplace of that name (this repository has one), `/plugins` and then `/new`
made Codex replace our copy with the project's plugin: the model listed all five commands, and the
project's server ran. This happened on both versions. With a random name (128 bits, new in each
session) the same steps on both versions listed no command, the project's server did not start, and
our copy answered.

**A project's own server still wins.** A trusted project whose `.codex/config.toml` defines
`[mcp_servers.skill-summon]` with a command: its server started, and the model got its `summon` tool
and not ours. Not trusted, ours was there (0.179.0). Both 0.179.0 and 0.181.0-alpha.10, `codex exec`.

**Other skills.** The home held ten personal skills, in `.agents`, `.claude`, `.grok`, `.codex` and
`.cursor`, and an installed, enabled copy of the plugin. Plain `codex` (0.179.0) listed four of the
personal skills, its own four and the plugin's five. `codex-zero` listed none, before and after. The request
for `hello` differed only in its tools: the summon server and Codex's three MCP resource tools.

**Typed-only commands.** Codex does not read `disable-model-invocation`, so an installed copy puts
the plugin's five skills in the model's list. The session's copy gets `agents/openai.yaml` with
`allow_implicit_invocation: false`. That removed them, and the typed commands still worked.

**The cut** comes from `env_vars` in `.codex.mcp.json` (#374). An `env` entry in that file did not
reach the server on either version, so the launcher relies on `env_vars` alone.

**Windows.** The plugin starts its server as `node`, without a path. Codex 0.179.0 on Windows takes the
`node` from `PATH`, also with another `node.exe` or `node.cmd` in the current folder (#41,
[record](../../docs/evidence/platforms-41/PROBE.md#second-windows-pass-2026-12-24)). That was an
installed plugin. The real `codex-zero` then summoned from this copy there too, and refused under the cut
([real program, stand-in model](../../docs/evidence/platforms-41/PROBE.md#summons-through-the-launchers-real-programs-2026-12-24)).
