# PROBE: native Windows and macOS pass (#41)

**Date:** 2026-12-23. **Hosts:** GitHub-hosted runners, not simulations. **Workflow:**
`.github/workflows/platforms.yml`. **PR:** #335.

**Evidence class:** structural, dry-run and stubbed-launch only. No credential existed and **no
session ran on either OS**. The first pass, down to "Still unverified", installed no harness: a
"launch" there means a door `spawn`ed a local stub installed the way npm installs a CLI. Real Pi,
Codex and Grok were installed later ([below](#real-pi-codex-and-grok-2026-12-23)), and a second
Windows pass followed ([below](#second-windows-pass-2026-12-24)).

## Runners

| | macOS | Windows |
|---|---|---|
| OS | macOS 26.7.3 (25G342), arm64 | Windows Server 2025, 10.0.26100.34034 |
| Node / npm | v22.24.0 / 10.9.9 | v22.24.0 |
| git | 2.56.1 | 2.56.1.windows.2 |
| Shells | `sh` | `cmd.exe`, Windows PowerShell 5.1.26100, PowerShell 7.6.11 (steps: Git Bash) |

`core.autocrlf` is `true` on the Windows runner.

## Runs

| Run | Head | macOS | Windows |
|---|---|---|---|
| [51269961646](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51269961646) | `5ab68e3` (tests only) | never acquired a runner | **fail**: 260 tests |
| [51270898051](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51270898051) | `702957d` | pass | **fail**: 176 tests |
| [51272553958](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51272553958) | `2b42142` | **pass**: 2352 passed, 20 skipped | **fail**: 6 tests |
| [51273883882](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51273883882) | `800b80e` | never acquired a runner | **pass**: 2175 passed, 154 skipped |
| [51298581507](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51298581507) | `fa40726` (with `main` merged in) | **pass**: 2354 passed, 27 skipped | **pass**: 2176 passed, 161 skipped |
| [51317053777](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51317053777) | `e4b23b3` (first run with the `cmd.exe` route removed) | not started when recorded | **pass**: 2195 passed, 161 skipped, all 24 door launches |

GitHub reported macOS arm64 capacity constraints for the runs it never acquired. `fa40726` is
the first head with both OSes green on the same code; the skip counts below are its counts.

Commands, both OSes: `npm ci`, `npm run typecheck`, `npm test`, each door's `--print` (six) and
`skill-zero --posture floor --print`. macOS also: `install.sh` from a `git archive` of the
checkout into a disposable `HOME` whose path has a space, six doors `--print`, one stubbed
`claude-zero` launch, `uninstall.sh`, then `install-agent-plugin.sh` stage and uninstall.
Windows: `test/windows-installer.test.ts` (13 tests, part of `npm test`) runs `install.ps1` and
`install-agent-plugin.ps1` into disposable profiles under both PowerShell engines, runs the
installed door `.cmd`, and uninstalls. `test/platform-door-launch.test.ts` (24 tests) launches
all six doors with hostile arguments, directly and from `cmd.exe`, PowerShell 5.1 and 7.

## The suspect surfaces in #41

| Surface | Result |
|---|---|
| Harness discovery | **Windows bug, fixed.** A bare `spawn` finds only `.exe`, so npm `.cmd` shims were "not found" by all six doors, core `exec`, and `grok inspect`. `packages/core/src/spawn.ts` resolves PATH/PATHEXT. |
| Shell quoting | **Fixed with the above.** A `.cmd` shim written by npm, pnpm or yarn is read, not run: the program it names is started directly, so `cmd.exe` never parses an argument. Spaces, `& | < > ( ) ^ ! %`, quotes, line breaks, trailing backslash and the empty string arrive unchanged. That includes yarn 1's wrapper around the package's own shim and pnpm's path to a Node it manages. Any other batch file (Volta, Scoop scripts, hand-written) is refused with an error that names it. Codex `skills/list` needed `sh`; Windows now uses a Node child. Claude `statusLine.command` was a bare `.mjs` path; it is now `node "..."` on Windows and quoted on POSIX when needed. |
| Config homes (all OSes) | **Bug, fixed.** `codex-zero` failed with ENOENT for a user with no `~/.codex/auth.json`: `CODEX_HOME` was never created. |
| Line endings | **Windows bug, fixed.** autocrlf rewrote digest-pinned data, frontmatter and bundles (`.gitattributes`, `eol=lf`), and summoned checkouts (`git -c core.autocrlf=false`), so content pins differed by OS. |
| Paths | **Windows bug, fixed.** A TEMP holding an 8.3 name (`RUNNER~1`) made session-root validation fail, so the campaign hook found no campaign. A config root blocked by a file read as "not configured" (Windows says ENOENT, not ENOTDIR). |
| Process liveness, atomic writes | Signal-0 liveness tests pass on both. **Windows bug, fixed:** concurrent re-attach failed with EPERM when renaming `session.json` over a file being read. |
| Symlink vs copy | macOS installer symlinks installed and removed. Windows installer copies `.cmd` files. `gaia install` is not in this repo. |
| `MAX_PATH` | The plugin installer: see the lifecycle note below. The launchers: see the [second Windows pass](#second-windows-pass-2026-12-24). |

## Windows capability limits found (not changed)

`confined-file.ts` and `tree-cache.ts` need a kernel no-symlink open that they implement for
Linux and macOS only, and **fail closed** elsewhere. So on Windows:

- the Arbor publication reports `unavailable` (no composition disclosures);
- a local Tree checkout (`SKILL_TREE_LOCAL_PATH`) is not read, and the persisted tree cache is
  not written or read; reads fall back to live HTTP or the bundled snapshot;
- summoning from a **local directory** source is refused as uninspectable.

Remote summon tests pass. Weakening that check is a security decision and was not made here.
Later (#400, [study](../windows-local-files-400/PROBE.md)) the server got plain messages for the last two
points, and the check stayed. The first point no longer holds: the plugin's own Arbor records are read on
Windows, because they ship beside the server's code.
POSIX mode bits (`0600`/`0700`) are not enforced on Windows.

A harness installed as a hand-written `.cmd` or `.bat` is not started (explicit error), and pnpm's
`NODE_PATH` fallback is not carried over.
From PowerShell, an argument with a cmd metacharacter and **no space** is interpreted by
`cmd.exe` before any Skill Heaven code runs.

## Door contract on macOS

The first macOS run of the door contract, at `d3de426`, failed one of 2471 tests:
`agy-zero` `signal-cleans-session`, waiting for the stub harness to finish on SIGTERM. The
stub was at fault, not the door: it reported ready and then ran `sleep 30 & wait`, and bash
3.2 (macOS's `/bin/sh`) can lose a signal that lands just before `wait`. That snippet alone,
with bash 3.2.57 on Linux, lost the signal in 11 of 2600 runs, and in 28 of 915 in a
reviewer's separate test. The stub now polls a flag: 0 of 2600 for SIGTERM. A reviewer then found that a
foreground `sleep` in that loop could still lose a SIGINT (12 of 4000 at the worst moment), so
it waits on a background `sleep` instead: 0 of 7000. A door that ignores the
signal still fails the cell. That this is what happened on the runner is inferred.

## Every platform skip and exclusion

macOS (27 skipped): the 18 Windows-shell cells of the door launch test, `windows-installer` 1,
one confinement-availability test, and `zombie-owner` 7 (Linux-only, arrived from `main`).

Windows, excluded by the workflow (whole file):

| File | Reason |
|---|---|
| `packages/skill-summon/test/hermetic-session-env.test.ts` | Two cells fail: a nested run of three session suites that requires zero skips, and POSIX descendant reaping. |

Installer lifecycle on Windows: the tests added with #339 (re-runs, unfinished operations, removals
that cannot be confirmed) run there with `.cmd` stub hosts. They showed a limit: Git for Windows
cannot make the local plugin repository when its working folder is 244 characters or longer (243
worked). A default install is near 130. The installer now names that cause.

Windows, skipped in the tests (`skipIf(win32)` unless it predates this change). `door-contract` was
here with 126 tests and now [runs there](#second-windows-pass-2026-12-24):

| Tests | Count | Reason |
|---|---|---|
| `summon-arbor` 40, `consumer-floor` 4, `tree-cache` 3, `tree-read-order` 3, `configured-service` 5, `tree-memo` 2, `local-source` 2, `bundled-index-check` 2, `arbor-file` 1, `installability` 1, `release-acceptance` 1 | 64 | The fail-closed limit above |
| `install-profiles` 30, `installer-epilogue` 7, `installer-onboarding` 10, `agent-plugin-installer` 9, `compat-check-cleanup` 1 | 57 | POSIX `sh` installer or `sh` stub hosts |
| `claude-zero-bench`: `fail-closed` 17, `hardening` 14, `acceptance` 6, `units` 2, `install` 1 | 40 | macOS/Linux research instrument: `/bin/sh`, `ps`, POSIX modes, shebang harness (includes skips that already existed) |
| `zombie-owner` | 7 | Linux-only zombie detection; arrived from `main` |
| `session-ownership` 2, `summon-session` 1, `console-campaign-context` 2 | 5 | POSIX permission bits and file ownership (console ones predate) |

## Still unverified

- Authenticated sessions with any harness on macOS or Windows; whether Claude Code on Windows
  runs the statusline and plugin hook commands as expected.
- Real `hermes` and `agy` installs on either OS (their shim layout may not be npm's). Real npm
  installs of `pi`, `codex` and `grok` were run later, below; other install routes were not.
- `core/src/ultra-stamp/advisory.ts` still spawns `claude` by bare name, so the optional
  advisory does not start from a `.cmd` install. The installer (`scripts/install-profile.ts`) uses the
  launchers' lookup since 2026-12-24 ([run](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51501191337):
  Claude Code `2.1.357` and Codex `0.179.0` from npm, register, update and uninstall, both PowerShells).
  Only a `.cmd` it cannot read through still goes through PowerShell, with fixed arguments.
- macOS Intel.

## Real Pi, Codex and Grok (2026-12-23)

**Evidence class:** real program, stand-in model. No login, no real model, **no session**.
`scripts/compat-check.mjs` installed the plugin into each program in a throwaway home, typed the
five commands, and required the whole text of each skill in the request the program sent.

| Harness | Linux x64 (local, then CI) | Windows Server 2025 (CI) | macOS 26 arm64 (CI) |
|---|---|---|---|
| Pi `1.10.0`, skills on, `--mode rpc` | 5 of 5 | 5 of 5 | 5 of 5 |
| Pi `1.10.0`, `--no-skills`, `--mode rpc` | 5 of 5 | 5 of 5 | 5 of 5 |
| Codex `0.179.0`, `codex exec` | 5 of 5 | 5 of 5 | 5 of 5 |
| Grok `1.0.116`, `grok -p` | 5 of 5 | 5 of 5 | 5 of 5 |

CI run: [51440035490](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51440035490), head
`14900f2`. All three vendors publish Windows and macOS builds.

**The check fails on a broken plugin** (Linux only, `--source` pointing at a broken copy):

| Harness | Broken | Failed |
|---|---|---|
| Pi | adapter without its own-text fallback, as before #363; one word changed in `skill-hell` | all five with `--no-skills`; `/skill-hell` with skills on |
| Codex | `skill-zero` renamed; `skill-hell` cut in half | those two |
| Grok | `user-invocable: false` on `summon` (#366); `skill-hell` cut in half | those two |

**Found, then fixed (#371):** `pi -p "/summon rust review"` and `--mode json` sent no model
request and exited 0. After the fix, at head `b47997f`
([run 51447408615](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51447408615)),
all five commands sent their text and printed the reply in `-p` and `--mode json`, with skills on
and with `--no-skills`, on Linux, Windows and macOS. The summon server started on Codex and Grok on
all three. A copy without `mcp/skill-summon.mjs` failed that check (Linux only).

**What the check proves:** CI installs from the same checkout it reads the expected text from.
So it shows that each program delivers the installed text, not that the text is right.

**Not covered:** the interactive terminal interfaces, a summon tool call, signed-in sessions,
Claude Code, Hermes and Antigravity, Intel Macs, Windows on arm64.

## Second Windows pass (2026-12-24)

**Host:** `windows-latest`, Windows Server 2025, Node 22.24.0. **Runs:** a temporary workflow on this
change's branch, removed again:
[first](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51488811912),
[second](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51491618997),
[third](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51494119800).

**Which `node` starts an MCP server whose command is `node`.** Real programs, stand-in model, each cell
twice, with nothing, another `node.exe`, or another `node.cmd` in the current folder. In all 30 runs the
program started the `node` from `PATH` itself, with no shell between.

| Program | Server set in its config | Server of the installed plugin | The server's current folder |
|---|---|---|---|
| Grok `1.0.116`, `grok -p` | 6 of 6 | 6 of 6 | the session's |
| Codex `0.179.0`, `codex exec` | 6 of 6 | 6 of 6 | the session's; for the plugin, the plugin's |
| Pi `1.10.0`, `pi -p` | not tried | 6 of 6 | the plugin's |

**Status line of `grok-zero`:** now on, see [its record](../../../packages/grok-zero/PROBE.md#status-line-on-windows-41-2026-12-24).

**Launcher contract.** `door-contract.test.ts` runs on Windows with a node stub behind a `.cmd` file as npm
writes it. Three cells per launcher are n/a there: Windows has no signals. A guard keeps that reason
true. What Windows has instead was read with `claude-zero`, `grok-zero` and `hermes-zero` in a pseudo
console, each twice, with a stub that needs 0.7 s to stop. Ctrl-C reached the stub once as SIGINT, and
closing the console as SIGHUP. Each time the launcher waited for it and left no session dir.

**`/summon` at `zero` (#375), stub harness.** The same contract starts the summon server from the session's plugin
copy of `codex-zero`, `grok-zero` and `agy-zero --isolate-home`. On Windows it answered a preview from a catalog
on that machine, and refused under `SKILL_HEAVEN_ZERO_CUTS=all`. Links to folders in the plugin were copied as real
folders ([run](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51535283324), `bedf52f`).
The harness was a stub in those runs. Real Pi, Codex and Grok already made summon calls on Windows, through
the installed plugin (`scripts/compat-check.mjs`, previews that write nothing). What was missing was a summon
through a launcher's session copy; it is [below](#summons-through-the-launchers-real-programs-2026-12-24).

**Bugs found and fixed:**

- With a non-ASCII letter in the user folder (`José` and `日本` were tried), a launch with `--skill`
  ended without a message (exit 3221226505) for every launcher but `pi-zero`. `fs.cpSync` of a folder
  ends Node 22.24.0 there; `copyFileSync`, `rmSync` and `mkdtempSync` do not. The launchers no longer
  use `cpSync`.
- `agy-zero --isolate-home` set only `HOME`. Antigravity `1.6.3` on Windows made its `.gemini` folder in
  `USERPROFILE` and nothing in `HOME`. Both are now set. Whether a login then works was not tried.

**Folders** (all six launchers, stub harness, `zero` and `low`): a user folder with spaces, `& ( ) ' %` and
non-ASCII letters works, and so do session files whose paths pass 260 characters. When the session dir
itself would pass 260, Node cannot make it: the launcher stops with `ENOENT ... mkdtemp` and starts nothing.

## Summons through the launchers, real programs (2026-12-24)

**Evidence class:** real program, stand-in model. No login, no real model, **no session**.
**Host:** `windows-latest`, Windows Server 2025, throwaway home, a temporary workflow that was removed again:
[first](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51540057922), [second](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51543130623),
[third](https://github.com/gaia-research/gaia-skill-heaven/actions/runs/51545538362).

`scripts/compat-launchers.mjs` starts each launcher at `zero`, types `/summon review code changes` (`$skill-heaven:summon`
in Codex, `/skill-heaven:summon` in Claude Code) and lets the stand-in model call the summon tool. The skill comes from
a catalog and a git repository on that machine. A run passes when the command's text is in the request, the summoned
`SKILL.md` can be read while the session runs, the program exits 0 and the launcher leaves no session
dir (the summon server's own temporary folder is not checked). With
`SKILL_HEAVEN_ZERO_CUTS=all` the server must refuse instead.

| Launcher, program | Summon, plain user folder | Summon, folder `José 日本 …` | The cut `all` refuses |
|---|---|---|---|
| `claude-zero`, Claude Code `2.1.357` | 3 of 3 | 5 of 5 | 8 of 8 |
| `codex-zero`, Codex `0.179.0` | 2 of 2 | 3 of 3 | 8 of 8 |
| `grok-zero`, Grok `1.0.116` | 3 of 3 | 5 of 5 | 8 of 8 |

Three more Codex summons, in the first run, failed because of the check itself: git looked for its settings in the runner's own
home (`HOMEDRIVE` and `HOMEPATH`) and not in the throwaway one, so it did not find the local repository. The check now sets both.

**The check fails when it should** (Linux): with a summon server that does not start, both summon checks failed for
all three launchers.

**Status line of `grok-zero`** in a pseudo console: from `0 skills` to `1 skill` after a summon, and it stayed at `0 skills`
under the cut (4 of 4). In 3 of 12 summons it still said `0 skills` 25 s later. After the fix it changed in 12 of
12, none of them late, so the 5-second refresh was not seen correcting a row on Windows. See [its record](../../../packages/grok-zero/PROBE.md#status-line-on-windows-41-2026-12-24).

**Grok's first start is slow there.** With a new, empty `GROK_HOME` and without our launcher, Grok sent its first model request after 33 s
and 24 s; the next starts with the same home took 0.4 s. `grok-zero` makes a new home for every session, so it waited 26 to 37 s each
time. On Linux a new home took 0.1 s. Why was not read, and a normal Windows PC was not tried.

**Kept:** the Windows and macOS job of `harness-compat.yml` runs `scripts/compat-launchers.mjs`. Its first run passed on
both (about 64 s on Windows, 17 s on macOS), so there is one such run on macOS.

**Not covered:** Pi, Hermes and Antigravity through their launchers with a real summon on Windows, the interactive
interfaces of Codex and Claude Code, a signed-in session, a real model.
