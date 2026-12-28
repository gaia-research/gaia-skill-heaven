# PROBE: harness drift re-probe (2026-12-28)

**Date:** 2026-12-28 · **Host:** Linux x64 cloud container, Node `v22.24.0` · base commit `66c384a` (main).
Every harness was installed into a scratch npm prefix and run with a throwaway `HOME` / `CLAUDE_CONFIG_DIR` /
`CODEX_HOME`. No real config home was touched. **No login, no model call, no tokens spent.** Cells that need a live
authenticated session are listed under *Unprobed* and stay unprobed.

Lead: the weekly `harness-compat` job list (run 52223525591 on `main`, all 18 cells green) showed `latest` newer than the
pin for Claude Code (`2.1.358`), pi (`1.12.0`), codex (`0.180.0`) and agy (`1.6.4`). Vendor notes were not used. Only
the commands below changed a pin.

## Versions probed

| Harness | Pin before | Probed | Install |
|---|---|---|---|
| Claude Code | `2.1.357` | `2.1.358` (npm `latest` and `next`; `stable` is `2.1.352`) | `npm i --prefix <scratch> @anthropic-ai/claude-code@2.1.358` |
| pi | `1.10.0` | `1.12.0` | `npm i --prefix <scratch> @earendil-works/pi-coding-agent@1.12.0` |
| codex | `0.179.0` | `0.180.0` | `npm i --prefix <scratch> @openai/codex@0.180.0` |
| grok | `1.0.116` | `1.0.122` (npm `alpha`; `latest` is still `1.0.116`, the pin) | `npm i --prefix <scratch> @xai-official/grok@1.0.122` |
| agy | `1.5.2` | not installed: see *Unprobed* | n/a |
| hermes | `1.0.8` | not installed: see *Unprobed* | n/a |

## Cells that moved a pin: pi `1.12.0`, codex `0.180.0`

Evidence level is the one the previous pins had: structural and dry-run, plus the stand-in model. Nothing here is a
session cell.

| Cell | Command | Observed | Result |
|---|---|---|---|
| pi, all cells | `node scripts/compat-check.mjs pi` | `pi --version` `1.12.0`; `pi-zero --print` exits 0; the 4 door flags are in `pi --help`; `pi install --approve` accepts the plugin; the five typed commands send their skill's text in `--mode rpc`, `pi -p` and `--mode json`, each with skills on and with `--no-skills` (30 of 30); the summon server refuses under `SKILL_HEAVEN_ZERO_CUTS=all`, answers without it, and reads `SKILL_SOURCE` | pass, 38 of 38 |
| codex, all cells | `node scripts/compat-check.mjs codex` | `codex-cli 0.180.0`; `codex-zero --print` exits 0; `app-server skills/list` returns 6 skills in a fresh `CODEX_HOME`; `codex plugin marketplace add` and `codex plugin add` accept the plugin; five typed `$skill-heaven:<name>` commands send their text; the summon server starts, refuses under the cut, answers without it, reads `SKILL_SOURCE` | pass, 14 of 14 |
| codex bundled skills | `skills/list` in a fresh `CODEX_HOME` | 6: `create-statusline`, `imagegen`, `openai-docs`, `review-agent`, `skill-creator`, `skill-installer`. The same six as `0.179.0` | no new bundled skill |
| codex cut | [`codex-cut.mjs`](codex-cut.mjs): one `[[skills.config]] path = <each listed path>, enabled = false` per listed skill, then `skills/list` with `forceReload` | `6 -> 0` enabled | pass: the door's cut route still works |

## Claude Code `2.1.358`: pin NOT moved

Hard signals only: the request body a stub of the Messages API recorded, the CLI's own `system:init` event, and the
`tool_result` the CLI built. No model answered anything.

| Cell | Command | `2.1.357` | `2.1.358` | Result |
|---|---|---|---|---|
| `claude plugin validate --strict ./plugins/skill-heaven` | CI pinned cell | passes (CI) | passes (this run) | pass |
| `claude plugin validate --strict ./plugins/skill-heaven-console` | same | passes (CI) | passes (this run) | pass |
| `claude plugin test ./plugins/skill-heaven-console` | same | passes (CI) | 50 of 50 | pass |
| `claude-zero --print` and the door tests | `vitest run packages/claude-zero packages/core/test/door-ladder.test.ts test/compat-matrix.test.ts` | pass (CI) | 383 passed, 7 skipped | pass |
| Skill loading, 19 cells | [`../harness-reprobe-2026-12-23/probe.mjs`](../harness-reprobe-2026-12-23/probe.mjs) with `DOOR_PLUGIN` set, compared field by field with the `2.1.356` lines of that record's `results.jsonl` | see [12-23](../harness-reprobe-2026-12-23/PROBE.md) | 18 of 19 identical (init and request skills, listings, Skill tool, MCP, built-in plugins, slash commands). `product-floor` differs, see below | pass, no harness change |
| The knob | `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1` | 14 built-in skills in the request drop to 1 | 14 drop to 1 (`plugin-authoring`) | **the knob still suppresses bundled skills** |
| Benchmark floor (T9b) | T2 + `--setting-sources project` + knob + empty strict MCP | none, no Skill tool | none, no Skill tool | floor holds |
| Curated, built-in plugin off | curated + `cc-plugin-plugin-authoring@builtin` disabled | curated set only | curated set only | pass |
| Built-in plugins at init | `system:init` | 7 (first seen on `2.1.353`, [12-21 record](../harness-reprobe-2026-12-21/PROBE.md)) | the same 7 (`cc-plugin-agents-md`, `-telemetry`, `-privacy`, `-plugin-authoring`, `-flag-gate`, `-flag`, `-verbs`) | no change |
| #123 S0 | `claude plugin details skill-heaven@gaia-skill-heaven` after a marketplace install into a throwaway config dir | `Hooks (0)`, one MCP server | `Hooks (0)`, `MCP servers (1) skill-summon` | pass |
| #123 S6 / S6b | [`cut-probe.mjs`](cut-probe.mjs): the `claude-zero` launcher, a stub API that answers one turn with a `summon` tool call, the `tool_result` read back | S6: refused, no hook event. S6b: answered, no hook event (run again here as a control) | the same, on both versions | pass |
| `node scripts/release-acceptance.mjs --no-live` | phases 1 to 4 and 6 | not run | 64 of 64 checks | pass; phase 4 reads the installed Arbor data as 22 subjects and 3 edges, which the script now expects |

`product-floor` differs from the 12-23 line for a reason that is this repository, not the harness: the five Skill Heaven
commands now carry `disable-model-invocation: true` (#341), so they are in `system:init` and absent from the request's
skills listing, which holds only `plugin-authoring`. A control run of the same cell on `2.1.357` with the same checkout
gave the identical result (`init` lists the five, the request lists `plugin-authoring` alone), so `2.1.358` did not change it.

One note for anyone driving a stub: on both `2.1.357` and `2.1.358` an MCP tool is not in the request's `tools` list on
the first turn. The model reaches `mcp__skill-summon__summon` through `ToolSearch`, so `cut-probe.mjs` answers the first
turn with a `ToolSearch` call and the second with `summon`. The behaviour is the same on both versions; it is recorded
only so the probe is reproducible.

Why the pin stays at `2.1.357`: `RECEIPT.claude` is the version whose **live** receipt the product prints
(`packages/site/src/data/receipt.json`, written only by a full `release-acceptance.mjs --record` run, phase 5 included),
and `CHECKED_ON` prints it in `/skill-heaven`. Moving the pin to `2.1.358` would say a signed-in session ran on it. None
did. Every cell above that can run without a login agrees with `2.1.357`, so there is no finding and no issue to file.

## Unchanged: grok `1.0.116`

`latest` is still the pin. The `alpha` channel (`1.0.122`) passes all 13 cells of `node scripts/compat-check.mjs grok`
(`grok 1.0.122 (6601fc1d2a9d)`; door `--print`; 4 flags; plugin install; five typed commands; summon server starts,
refuses under the cut, answers without it, reads `SKILL_SOURCE`). Informational only.

## Unprobed (needs a live authenticated session, or a host this run cannot reach)

- Claude Code `2.1.358`: `release-acceptance.mjs` phase 5 (live sessions); #123 cells S1 and S1p (marketplace install
  with `zero_cuts=all` through a real model turn: the stub covers the launcher route, S6, only); the console cells L1 to
  L5 and `/hooks`, `/skills`, `/compact` in an interactive terminal.
- pi `1.12.0`: that `--no-skills --no-context-files --no-prompt-templates` still removes the skill listing from the
  model's context. Only version, flags, `--print` and the typed commands were checked.
- codex `0.180.0`: a live `codex exec` turn under the cut.
- grok `1.0.122`: the first-inference seeding of `$GROK_HOME/bundled/skills`.
- agy `1.6.4` (the `latest` cell's version in CI run 52223525591): the vendor manifest host
  (`antigravity-cli-auto-updater-…run.app`) answered 403 through this host's network policy, so the build id in the
  tarball address was unknown and the pinned-style install could not be done. The CI `latest` cell passed; the pin
  stays `1.5.2`.
- hermes `1.1.2` (CI `latest`, pin `1.0.8`): building it needs the upstream source repository, which this host is not
  allowed to read. The CI `latest` cell passed `--version`, `--print` and the flag check; the pin stays `1.0.8`.
- Windows and macOS: the `platforms` job installs the new pi and codex pins and is the only evidence there; read it on
  the pull request.
