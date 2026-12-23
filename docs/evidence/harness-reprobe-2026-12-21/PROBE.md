# PROBE: harness drift re-probe (2026-12-21)

**Date:** 2026-12-21 · **Host:** Linux x64 cloud container, Node `v22.23.5` · base commit
`636c67c` (main). Every harness was installed into a scratch npm prefix and run with a
throwaway `HOME` / `CLAUDE_CONFIG_DIR` / `GROK_HOME` / `CODEX_HOME`. No real config home was
touched. **No login, no model call, no tokens spent.** Cells that need a live authenticated
session are listed under *Unprobed* and stay unprobed.

Lead: the weekly `harness-compat` run showed every `latest` cell newer than its pin (pi
`1.10.0`, codex `0.179.0`, grok `1.0.116`, Claude Code `2.1.353`, agy `1.6.1`). Vendor notes
were not used. Only the commands below changed a pin.

## Versions probed

| Harness | Pin before | Probed `latest` | Install |
|---|---|---|---|
| Claude Code | `2.1.318` | `2.1.353` | `npm i --prefix <scratch> @anthropic-ai/claude-code@2.1.353` |
| pi | `1.5.0` | `1.10.0` | `npm i --prefix <scratch> @earendil-works/pi-coding-agent@1.10.0` |
| codex | `0.166.0` | `0.179.0` | `npm i --prefix <scratch> @openai/codex@0.179.0` |
| grok | `1.0.77` | `1.0.116` (`d45bc0d81417`) | `npm i --prefix <scratch> @xai-official/grok@1.0.116` |
| agy | `1.5.2` | `1.6.1` (from the CI log only) | not installed here: see *Unprobed* |

## Cells that moved a pin: pi `1.10.0`, codex `0.179.0`, grok `1.0.116`

Evidence level is the one the previous pins had: structural and dry-run. Nothing here is a
session cell.

| Cell | Command | Observed | Result |
|---|---|---|---|
| pi version / door / flags | `node scripts/compat-check.mjs pi` | `pi --version` `1.10.0`; `pi-zero --print` exits 0; the 4 door flags are in `pi --help` | pass |
| codex version / door | `node scripts/compat-check.mjs codex` | `codex-cli 0.179.0`; `codex-zero --print` exits 0 | pass |
| codex discovery | same, `app-server skills/list` in a fresh `CODEX_HOME` | `0.166.0`: 5 skills (`imagegen`, `openai-docs`, `review-agent`, `skill-creator`, `skill-installer`). `0.179.0`: 6 skills, the same five plus `create-statusline` | pass, **one new bundled skill** |
| codex cut | the door's mechanism: write one `[[skills.config]] path = <each listed path>, enabled = false` entry per listed skill, re-run `skills/list` with `forceReload` | both versions: all listed skills come back `enabled: false` (`5 -> 0` and `6 -> 0` enabled) | pass: the new bundled skill is cut by the same route |
| grok version / door / flags | `node scripts/compat-check.mjs grok` | `grok 1.0.116 (d45bc0d81417)`; `grok-zero --print` exits 0; 4 door flags accepted | pass |
| grok inventory | `GROK_HOME=<scratch with the door's config.toml> grok inspect`, run for `1.0.77` and `1.0.116` | both: `Skills (None)`, `Plugins (None)`, 3 builtin agents. `1.0.116` adds three `Login Policy` fields (`auth_provider_command`, `auth_provider_label`, `auth_token_ttl`), unset | pass |

Reproduce the codex cut (scratch only):

```bash
H=$(mktemp -d); mkdir "$H/codex"
# initialize, initialized, skills/list{cwds:[<empty dir>], forceReload:true} over `codex app-server --stdio`
# with HOME=$H CODEX_HOME=$H/codex; then write config.toml as above and list again.
```

## Claude Code `2.1.353`: pin NOT moved

Hard signal: the `system:init` event of `claude -p x --output-format stream-json --verbose
--setting-sources ''`, read in a throwaway config dir and killed at init. `apiKeySource` was
`none`; no model request was made.

| Cell | `2.1.318` | `2.1.353` | Result |
|---|---|---|---|
| `claude plugin validate ./plugins/skill-heaven` | passes (CI pinned job, run 50737088377; not re-run here) | passes (this run) | pass |
| `claude plugin validate ./plugins/skill-heaven-console` | passes (CI pinned job; not re-run here) | passes with warnings (this run) | pass |
| `claude-zero --print` | exits 0 (CI) | exits 0 (this run) | pass |
| init skills, default (both measured here, same method) | 19 (`batch`, `claude-api`, `code-review`, `dataviz`, `debug`, `deep-research`, `design`, `design-sync`, `doctor`, ...) | 20 (adds `claude-approvals`, `eval-builder`; `design` is gone) | changed |
| init skills with `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1` | `design`, `doctor`, `plugin-authoring` | `doctor`, `plugin-authoring` | **the knob still suppresses bundled skills** (19 -> 3, 20 -> 2) |
| init builtin plugins | 4: `cc-plugin-agents-md`, `-telemetry`, `-privacy`, `-plugin-authoring` | 7: those four plus `cc-plugin-flag-gate`, `cc-plugin-flag`, `cc-plugin-verbs` | **changed** |
| init slash commands, default / knob | 52 / 36 | 52 / 34 | changed |
| `node scripts/release-acceptance.mjs --no-live` | not run here | phases 1, 2, 3, 6 pass; phase 4 has the four Arbor failures already tracked in #318 (`{"state":"loaded","subjects":47,"edges":5}` against the stale 22/3 expectation); 56 of 60 checks pass | not a version effect |

Why the pin stays at `2.1.318`: `RECEIPT.claude` is the version the live receipt was probed
on, and `release-acceptance.mjs` phase 5 plus the #123 cells S1, S1p and S6 need an
authenticated model call that this run cannot make. Moving the pin without them would claim a
receipt nobody produced. Separately, the builtin-plugin set grew, which matters to
`packages/claude-zero-bench` (its expected set is the five `cc-plugin-*` of `2.1.335`, and it
fails closed on a plugin it does not expect).

## Unprobed (needs a live authenticated session, or a host this run cannot reach)

- Claude Code `2.1.353`: `release-acceptance.mjs` phase 5 (live sessions); #123 cells S1, S1p,
  S6 and S6b (summon refused when `zero_cuts=all`). S0 (`claude plugin details`) was not
  re-run either: the plugin was not installed into a config dir in this run.
- pi `1.10.0`: that `--no-skills --no-context-files --no-prompt-templates` still removes the
  skill listing from the model's context (the earlier pi record measured this as a token
  drop). Only version, flags and `--print` were checked.
- grok `1.0.116`: the first-inference seeding of `$GROK_HOME/bundled/skills` that the
  `1.0.77` record documents (21 skills after the first start). `inspect` on a never-started
  home was probed, not a home after a model turn.
- codex `0.179.0`: a live `codex exec` turn under the cut.
- agy `1.6.1`: not installed here. The proxy refused the vendor manifest host
  (`antigravity-cli-auto-updater-...run.app`, HTTP 403), so no checksum-verified tarball could
  be fetched. The only evidence is the CI `latest` job: `agy --version` `1.6.1`, door
  `--print` exits 0, 1 door flag present in `agy --help`. The agy pin (`1.5.2`) is unchanged.
