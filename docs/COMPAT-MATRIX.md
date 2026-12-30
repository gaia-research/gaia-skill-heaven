# Harness compatibility matrix

[![Harness compat](https://github.com/gaia-research/gaia-skill-heaven/actions/workflows/harness-compat.yml/badge.svg)](https://github.com/gaia-research/gaia-skill-heaven/actions/workflows/harness-compat.yml)

This is the honest status of what is checked against which harness version (#35). The
badge above is GitHub's own workflow status for `.github/workflows/harness-compat.yml`; it
reports whether those CI cells ran green and nothing else. It is one badge for the whole
workflow (Claude Code, pi, codex, grok, agy, hermes jobs together), not one per harness.
It stays green when only an informational cell fails: open the run and read its job list.

**CI cannot run authenticated harness sessions.** Every cell below is credential-free. A
green CI cell is not evidence that a session behaves correctly on that version.

Every cell carries one evidence level:

- **structural**: reads the installed harness binary (`--version`, `--help`, a local
  protocol call) or a static validator. No model call, no credentials.
- **dry-run**: the door's `--print`. It composes a plan in this repo and never execs the
  harness, so it does **not** vary with the installed harness version.
- **session**: an authenticated model session. **No CI cell is at this level.** CI holds no
  harness credentials, and none is faked.

The Claude Code cells below are structural (`--version`, `plugin validate`) and dry-run
(`--print`, door tests).

**Prereleases.** Claude Code (`next`), codex (`alpha`) and grok (`alpha`) publish a prerelease channel
on npm, and each has an informational cell: an early warning, never a blocker. pi publishes none.
The agy manifest serves one current version, and the hermes `latest` cell takes the latest published
release, so neither has a prerelease cell.

## Claude Code

| Version | Role in CI | Live-probed? | Session-level behaviour |
|---|---|---|---|
| `2.1.357` | pinned, **blocking** | **Yes.** Probed live 2026-12-23: [docs/evidence/claude-live-2026-12-23/PROBE.md](evidence/claude-live-2026-12-23/PROBE.md); fresh-install receipt in [RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md) | Verified by the probe above, not by CI. The previous pin, `2.1.318`, was probed 2026-11-04: [docs/evidence/hooks-123/PROBE.md](evidence/hooks-123/PROBE.md) |
| `stable` | informational (`continue-on-error`) | **Yes, 2026-12-23 (`2.1.352`)**: the #123 cells, [docs/evidence/claude-live-2026-12-23/PROBE.md](evidence/claude-live-2026-12-23/PROBE.md) | Verified by that probe for `2.1.352` only, not by CI |
| `latest` | informational (`continue-on-error`) | **Partly, 2026-12-28 (`2.1.358`), credential-free**: [docs/evidence/harness-reprobe-2026-12-28/PROBE.md](evidence/harness-reprobe-2026-12-28/PROBE.md). On 2026-12-23 (`2.1.357`) the #123 cells, an interactive session and live release acceptance were run signed in, [same record](evidence/claude-live-2026-12-23/PROBE.md) | `2.1.358`: no live session cell has been run, so the pin stays at `2.1.357`. Session-level behaviour for `latest` is unverified by CI, and `latest` moves |
| `next` | prerelease channel, informational (`continue-on-error`) | Partly. On 2026-12-28 it was the same build as `latest` (`2.1.358`), probed as above; on 2026-12-23 it was `2.1.357` | Unverified in a session |

The pinned version is `RECEIPT.claude` in `packages/site/src/release.ts`.
`/skill-heaven` prints it in Claude Code, with the session's own version when that differs.
`test/compat-matrix.test.ts` fails if either the workflow's pinned cell or that line drifts from it. Moving the
pin is a re-probe, not an edit, and it moves together with the next release receipt: re-run `scripts/release-acceptance.mjs` and the #123 probe
first (`CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` is documented by the vendor since, but its effect is still
version-pinned here).

### Skill loading, re-checked 2026-12-23

`2.1.318`, `2.1.354` and `2.1.356`, headless on Linux, with no login and no model call: the CLI ran against a
recording stub of the API, and the listing was read from the request it sent. Full record:
[evidence/harness-reprobe-2026-12-23/PROBE.md](evidence/harness-reprobe-2026-12-23/PROBE.md) (#326).

| Claim | Status (verified and disproved were both run) | Observed |
|---|---|---|
| The knob removes the bundled skills | **verified** | 14 built-in skills in the request drop to 1 (13 to 1 on `2.1.318`) |
| Benchmark floor (T9b) lists no skill | **verified** | none, on all three versions |
| Curated route, as core composes it, lists only the curated set | **disproved** | `plugin-authoring` is also listed, on all three versions |
| Turning off the built-in `cc-plugin-plugin-authoring` plugin removes that residual | **verified** | curated set only; `claude-zero` has sent this setting for `product-floor` and `curated` since 2026-12-23 |
| `doctor` reaches the model on the curated route | **disproved** | it is in `system:init` only, never in the request |
| A resumed session drops its first listing | **disproved** | the first turn's listing stays in the history |
| `claude plugin validate --strict` on `skill-heaven` | **verified** on `2.1.318`, `2.1.356` | passes |
| `claude plugin validate --strict` on `skill-heaven-console` | **disproved** on `2.1.354`, `2.1.356` | failed on type warnings; passes on `2.1.318`. Fixed later that day: it now passes on `2.1.318`, `2.1.352` and `2.1.357` |
| Skills from MCP servers stay out of the floor and curated routes | **not verified** | the vendor turns them off with a custom API address |
| Any of this in a signed-in session | **not verified** in this record | [claude-live-2026-12-23](evidence/claude-live-2026-12-23/PROBE.md) covers the product floor on `2.1.357` |

### Skill loading, re-checked 2026-12-28 (`2.1.358`)

Same method as above (stub API, no login, no model call): 18 of the 19 cells of the 2026-12-23 probe on `2.1.358` are
identical to the `2.1.356` results. The 19th, `product-floor`, differs because the five commands have since been marked
user-only (#341), and a control on `2.1.357` shows the same. The knob still takes the request listing from 14 built-in skills to 1 (`plugin-authoring`),
the benchmark floor (T9b) lists no skill, and turning off `cc-plugin-plugin-authoring` leaves the curated set only.
The #123 cut cells S0, S6 and S6b were run against the stub too, and agree with the signed-in `2.1.357` record.
Full record, and the cells still unprobed (live release acceptance phase 5; S1, S1p and the console cells L1 to L5):
[evidence/harness-reprobe-2026-12-28/PROBE.md](evidence/harness-reprobe-2026-12-28/PROBE.md).

## What each CI cell checks

| Cell | Command | Checks | Does not check |
|---|---|---|---|
| version | `claude --version` | The requested version installed; for the pinned cell, that it equals the pin | Anything about behaviour |
| validate core | `claude plugin validate --strict ./plugins/skill-heaven` | Manifest and layout accepted by that CLI's static validator | That the plugin loads or the MCP server starts in a session |
| validate console | `claude plugin validate --strict ./plugins/skill-heaven-console` | Mods manifest and hooks module read the way the engine reads them; types resolve from the plugin folder alone (newer versions only) | That any hook fires in a session |
| mod tests | `claude plugin test ./plugins/skill-heaven-console` | The console mod's own tests, run by that CLI's engine with stand-in tool results | A real session or a real summon |
| door `--print` | `node packages/claude-zero/bin/claude-zero.mjs --print` | The door composes a plan and exits 0 | The plan is composed by this repo and does not invoke `claude`, so this cell is independent of the installed version |
| door tests | `vitest run packages/claude-zero packages/core/test/door-ladder.test.ts` | Door composition and ladder tests; the same tests also run in `ci.yml` | Same as above: version-independent |

The last two cells are included for completeness, not because they vary with the matrix.
What actually varies with the Claude Code version in CI is the first four rows.

## pi and codex

Both install from npm, so a pinned install is exact and cheap. The pins are the versions
recorded in [evidence/harness-reprobe-2026-12-28/PROBE.md](evidence/harness-reprobe-2026-12-28/PROBE.md) (Linux, credential-free,
no model call); `test/compat-matrix.test.ts` fails if the workflow pin and that record diverge.
The earlier pins (pi `1.10.0` and codex `0.179.0`, probed 2026-12-21: [evidence/harness-reprobe-2026-12-21/PROBE.md](evidence/harness-reprobe-2026-12-21/PROBE.md); pi `1.5.0` and codex `0.166.0`: [evidence/linux-41/PROBE.md](evidence/linux-41/PROBE.md)) stay on record.

| Harness | npm package | Version | Role in CI | Session-level behaviour |
|---|---|---|---|---|
| pi | `@earendil-works/pi-coding-agent` | `1.12.0` | pinned, **blocking** | Not verified in CI |
| pi | same | `latest` | informational (`continue-on-error`) | Unverified |
| codex | `@openai/codex` | `0.180.0` | pinned, **blocking** | Not verified in CI |
| codex | same | `latest` | informational (`continue-on-error`) | Unverified |
| codex | same | `alpha` (`0.181.0-alpha.10` on 2026-12-23) | prerelease channel, informational (`continue-on-error`) | Unverified |

Checked by `scripts/compat-check.mjs <pi|codex> [--pin <version>]` (throwaway HOME):

| Check | Level | pi | codex | Does not check |
|---|---|---|---|---|
| `--version` equals the pin (pinned cell only) | structural | yes | yes | behaviour |
| door `--print` exits 0 with a plan | dry-run | yes | yes | version-independent by construction |
| every long flag in the door's argv appears in `<harness> --help` | structural | yes (4 flags) | n/a: the codex door emits no flags | that the flag does what the door needs |
| `codex app-server --stdio` answers the door's `skills/list` request with skill data | structural | n/a | yes | that the clean-room composition suppresses skills (needs a model session) |
| the plugin installs and the five typed commands send their skill's text ([below](#typed-commands-real-program-stand-in-model)) | structural | yes | yes | that a real model follows the text |

Observed locally on Linux (Node 22, throwaway npm prefix, 2026-12-28, no model call): pi `1.12.0`
and codex `0.180.0` pass all checks, and codex `0.180.0` lists the same six bundled skills as `0.179.0`; the
door's `skills.config` cut disables all six. The earlier record (2026-12-21) found pi `1.10.0` and codex `0.179.0`
passing the same cells, and codex `0.179.0` listing one more bundled skill than `0.166.0` (`create-statusline`).
See [evidence/harness-reprobe-2026-12-28/PROBE.md](evidence/harness-reprobe-2026-12-28/PROBE.md)
for each cell and for what stayed unprobed (pi context drop, a live codex turn).

## grok and agy

Probed 2026-11-06 on Linux x64 (Node 22), each installed into a scratch prefix with a
throwaway HOME. The CI cells run the same commands.

| Harness | Install route | Pinned version | Role in CI | Session-level behaviour |
|---|---|---|---|---|
| grok | npm `@xai-official/grok` | `1.0.116` | pinned, **blocking** | Not verified in CI |
| grok | same | `latest` (= `1.0.116` on 2026-12-21 and 2026-12-28) | informational | Unverified |
| grok | same | `alpha` (`1.0.122` on 2026-12-28, installed and run through `compat-check.mjs grok`: 13 of 13 pass; `1.0.119` on 2026-12-23) | prerelease channel, informational | Unverified |
| agy | vendor release tarball, `sha512sum -c` against the vendor manifest | `1.5.2` | pinned, **blocking** | Not verified in CI |
| agy | latest per the vendor manifest, same checksum check | `latest` (`1.6.4` in the 2026-12-28 CI run, `1.6.1` on 2026-12-21; not re-probed locally: the vendor manifest was unreachable from the probe host, see the 2026-12-28 record) | informational | Unverified |

Exact probe commands:

```bash
# grok
npm install --prefix "$P/grok-prefix" @xai-official/grok@1.0.116       # 3 packages, ~11 s
"$P/grok-prefix/node_modules/.bin/grok" --version                       # grok 1.0.116 (d45bc0d81417)
# agy (the route install.sh at https://antigravity.google/cli/install.sh uses; read before use)
curl -fsSL -o agy.tgz https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.2-4951595792859136/linux-x64/cli_linux_x64.tar.gz
echo "aa876c08...a05baa  agy.tgz" | sha512sum -c -                      # OK (full digest in the workflow)
tar -xzf agy.tgz && mv antigravity agy && ./agy --version               # 1.5.2
```

`scripts/compat-check.mjs <grok|agy> --pin <version>` then checks, credential-free:
`--version` equals the pin (structural), the door `--print` exits 0 with a plan (dry-run), and
each long flag in the door's argv is accepted (structural). For agy, `agy-zero` composes no
flags by default after #342 (native permission policy is preserved), so `compat-check.mjs` also
inspects the headless `floor` plan (`--posture floor -p ... --print`) and checks
`--disable-slash-commands` against `agy --help`. For grok, `--no-subagents`, `--no-plan` and
`--disable-web-search` are listed in `grok --help`, but **`--no-memory` was not listed in
1.0.77 `--help`** (checked on the pin at the time; `1.0.116` passes the same four-flag check); the parser accepts it (and rejects an unknown flag, used as a negative
control), so the check reports it as "unlisted in --help but accepted by the parser".
For grok the script also installs the plugin and types the five commands, as for pi and codex
([below](#typed-commands-real-program-stand-in-model)).

Caveats, stated rather than hidden:

- The agy pin is the **checksum-verified tarball**, not a vendor-published pin: the vendor
  serves the manifest for `latest` only. The pinned URL carries the version and the vendor's
  build id, and the sha512 is the manifest value observed on 2026-11-06. If the vendor ever
  withdraws that object the blocking cell fails loudly, which is the desired behaviour.
- agy `1.5.2` is what the host had at probe time; `packages/agy-zero/PROBE.md` and
  RELEASE-ACCEPTANCE record earlier agy versions for their live probes. The CI pin follows
  the version actually installed and checksum-verified, not those live probes.
- grok's `inspect --json` runs offline in a fresh `GROK_HOME` but is not used as a CI cell.

## Typed commands: real program, stand-in model

For pi, codex and grok, `scripts/compat-check.mjs` installs the plugin into the real program in a
throwaway home, types `/summon rust review`, `/skill-zero`, `/skill-heaven low`, `/skill-hell high`
and `/skill-ultra`, and reads what the program sent to a model server inside the script. A command
passes only when the whole text of its skill, read from this checkout, is in that request, with the
typed words. There is no login and no real model: this is structural evidence, never a session.

| Harness | Version | Install | Typed through | Linux | Windows | macOS |
|---|---|---|---|---|---|---|
| pi | `1.12.0` | `pi install <plugin folder>` | `--mode rpc`, `pi -p` and `--mode json`, each with skills on and with `--no-skills` | CI, blocking | CI, blocking | CI, blocking |
| codex | `0.180.0` | `codex plugin marketplace add`, then `codex plugin add` | `codex exec '$skill-heaven:<name>'` | CI, blocking | CI, blocking | CI, blocking |
| grok | `1.0.116` | `grok plugin install <plugin folder> --trust` | `grok -p "/<name>"` | CI, blocking | CI, blocking | CI, blocking |

The interactive terminal interfaces are not driven. Codex's was typed by hand once
([plugin PROBE](../plugins/skill-heaven/PROBE.md)); it refuses a leading `/`.

In `pi -p` and `--mode json` a command must also print the reply. Until #371 was fixed, those two
modes sent nothing to the model and still exited 0, in releases up to `0.1.6`.

The same run requires the plugin's summon server to start on codex (its tools are listed in a
request) and grok (the request says it connected). On pi a missing server cannot be seen this way:
the adapter lists its `summon` tool without starting it.

Then the stand-in model makes one real `summon` call (a preview, which writes nothing) and the
script reads the result the program sends back. With `SKILL_HEAVEN_ZERO_CUTS=all` in the program's
environment the summon server must refuse it; without the variable it must answer (#374). With
`SKILL_SOURCE` set, the result must name that address (#378). This runs
on all three systems with the cells above. It needs tool calls to run unasked, so Codex runs with
`--dangerously-bypass-approvals-and-sandbox` and Grok with `--always-approve`, in the throwaway home.

CI installs from the same checkout it reads the expected text from, so these cells prove delivery,
not that the text is right.

A program still running at its time limit is killed with its children. A child left behind by a
program that exited by itself is not always cleared: never on Windows, and not on Linux or macOS
if it started its own session.

On Windows and macOS the same job then runs `scripts/compat-launchers.mjs`: Claude Code, Codex and Grok, each
started by its launcher at `zero`, make one real summon from a skill on that machine and read it. With
`SKILL_HEAVEN_ZERO_CUTS=all` the server must refuse. The user folder has a space and letters outside ASCII.

To see a check fail, copy `.claude-plugin/` and `plugins/skill-heaven/` somewhere, break the copy,
and pass `--source <copy>`. Record:
[evidence/platforms-41/PROBE.md](evidence/platforms-41/PROBE.md).

## hermes

Probed 2026-12-23 on Linux x64 as an unprivileged user, throwaway HOME, no login and no model
call: [evidence/install-acceptance-2026-12-23/PROBE.md](evidence/install-acceptance-2026-12-23/PROBE.md).
No current package exists (PyPI `hermes-agent` stops at `0.19.0`; the npm package of that name is
an unofficial bridge), so the cell builds the official release tag from source with the
repository's own `uv.lock`.

| Version | Install route | Role in CI | Session-level behaviour |
|---|---|---|---|
| `1.0.8` (tag `v1.0.8`, commit `a6a705983d77be85fa50121eb5f7768f4f6c321d`) | `git clone --branch`, commit checked, `uv sync --frozen --no-dev` (uv `0.13.5`, Python 3.14 per the lockfile) | pinned, **blocking** | Not verified in CI |
| `latest` (the latest published GitHub release at run time) | same, without a commit check | informational (`continue-on-error`) | Unverified |

```bash
git clone --depth 1 --branch v1.0.8 https://github.com/NousResearch/hermes-agent.git
git -C hermes-agent rev-parse HEAD          # a6a705983d77be85fa50121eb5f7768f4f6c321d
(cd hermes-agent && uv sync --frozen --no-dev)
node scripts/compat-check.mjs hermes --pin 1.0.8   # with the venv's bin on PATH
```

The check is the same shape as the others: `--version` equals the pin (structural), the door
`--print` exits 0 with a plan (dry-run), and `--toolsets`, `--ignore-user-config` and
`--ignore-rules` are listed by `hermes --help` (structural). It does not show that those flags
still suppress skills on this version; that needs a model session, and the suppression cells in
`packages/hermes-zero/PROBE.md` are at `0.20.0`. `hermes --version` also tries to look up the
newest release over the network and prints a notice when it cannot; the verdict ignores it.

## Session cells: credentials checked on the probe host

Not added to CI. Observed 2026-11-06 on the probe host, each with a 25 to 60 second timeout:

| Harness | Command | Result |
|---|---|---|
| claude `2.1.318` | `claude -p "say ok"` | answered `ok`, using the cloud session's own credentials; those are not available to GitHub Actions |
| pi `1.5.0` (observed 2026-11-06; not repeated on `1.12.0`) | `pi -p "say ok"` | `UnrecognizedClientException: The security token included in the request is invalid.` |
| codex `0.166.0` (observed 2026-11-06; not repeated on `0.180.0`) | `codex exec "say ok"` | `401 Unauthorized: Missing bearer or basic authentication` |
| grok `1.0.77` (observed 2026-11-06; not repeated on `1.0.116`) | `grok -p "say ok"` | `Not signed in` |
| agy `1.5.1` | `agy -p "say ok"` | `Authentication required` (OAuth URL) |
| hermes `0.22.7` | `hermes -z "say ok"` | no output within 25 s (timeout); treated as unauthenticated, not diagnosed |

## Door behavioural contract

[DOOR-CONTRACT-MATRIX.md](DOOR-CONTRACT-MATRIX.md) is the generated per-door matrix from
`packages/core/test/door-contract.test.ts` (#33): composition, dry run, P3 snapshot diff,
manifest, session-dir containment, zero-cut env, for all six doors, against a recording stub
harness. Stubbed-launch evidence; not a real harness session.

## Platforms

CI runs Linux (`ubuntu-latest`) for the version cells above. One more job each on
`windows-latest` and `macos-latest` installs the pinned pi, codex and grok and runs the same
checks, typed commands included. Claude Code, agy and hermes are not installed there.
`platforms.yml` runs the test suite on both, and `ci.yml` also runs the Windows installer
tests. A Linux-only record is in
[evidence/linux-41/PROBE.md](evidence/linux-41/PROBE.md).

## Reproduce locally

```bash
claude --version
claude plugin validate --strict ./plugins/skill-heaven
claude plugin validate --strict ./plugins/skill-heaven-console
claude plugin test ./plugins/skill-heaven-console
node packages/claude-zero/bin/claude-zero.mjs --print > /dev/null
# pi / codex (install the pin first, e.g. npm i -g @earendil-works/pi-coding-agent@1.12.0)
node scripts/compat-check.mjs pi --pin 1.12.0
node scripts/compat-check.mjs codex --pin 0.180.0
# grok / agy (npm i -g @xai-official/grok@1.0.116; agy from the pinned tarball above)
node scripts/compat-check.mjs grok --pin 1.0.116
node scripts/compat-check.mjs agy --pin 1.5.2
# hermes (build the pinned tag first, see the hermes section)
node scripts/compat-check.mjs hermes --pin 1.0.8
npx vitest run packages/claude-zero packages/core/test/door-ladder.test.ts test/compat-matrix.test.ts
```
