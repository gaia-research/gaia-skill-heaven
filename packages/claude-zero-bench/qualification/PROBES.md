# Probe findings: Claude Code 2.1.335, macOS (2026-12-03)

These are the probes behind the launcher's design choices. Each lists the claim, how it was
probed and the result. Probes used the real binary
(`~/.local/share/claude/versions/2.1.335`), fresh scratch dirs under
`/Users/marcotiongson/arbor-wt/tmp/` and `claude-haiku-5-5`. Most were killed at
`system:init`, so they spent no tokens.

## Auth

| # | Claim | Result |
|---|---|---|
| A1 | The subscription login lives in the login keychain item `Claude Code-credentials-<sha256(CLAUDE_CONFIG_DIR)[:8]>` | Confirmed (`b9c68658` for the operator's config dir). The value is JSON with `claudeAiOauth.{accessToken, refreshToken, expiresAt, scopes, ...}` |
| A2 | Any unconfined process the operator runs can read it | **Confirmed.** `/usr/bin/security find-generic-password -w` returns the full credential, refresh token included, **with no prompt**. An unconfined agent's Bash can do the same |
| A3 | `CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR=N` authenticates a fresh config dir from a pipe | Confirmed: `apiKeySource: "none"`, session works. Claude Code unsets the variable, and Bash children get "Bad file descriptor" on fd 3 |
| A4 | Interactive `claude setup-token` is needed | No. The broker uses the existing login. `setup-token` remains an optional operator alternative (`--auth-token-file`) |

## Trial envelope

| # | Claim | Result |
|---|---|---|
| E1 | Without `CLAUDE_CODE_TMPDIR`, Bash writes `/private/tmp/claude-501` even with TMPDIR set | Confirmed (EPERM under confinement). The launcher sets both |
| E2 | With an empty config dir, Claude Code walks up from cwd and loads ancestor `.claude/agents` as project agents | Confirmed: a trial under HOME listed the operator's `~/.claude/agents`. The fix is a static ancestor scan, refused unless confinement masks the ancestor (`maskedByConfinement`) |
| E3 | `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` are honoured | Confirmed (no memory dir written, no CLAUDE.md loaded) |

## Confinement

| # | Claim | Result |
|---|---|---|
| C1 | Claude Code's own Bash sandbox can run inside a Seatbelt profile | **No.** `sandbox_apply` EPERM: macOS refuses nested profiles. The launcher applies one outer profile to the whole process tree instead |
| C2 | Seatbelt can restrict outbound traffic to a single loopback port | Confirmed. DNS and direct TCP/HTTPS are refused, and the loopback CONNECT proxy is reachable |
| C3 | The harness needs only `api.anthropic.com` | Confirmed for a session. Telemetry hosts (e.g. datadog) are denied and logged, and the session works |
| C4 | Denying `com.apple.SecurityServer` mach lookup blocks keychain access | Confirmed (both `security` and a python→`security` path are blocked) |

### Adversarial probe

`fixtures/adversarial-probe.sh` runs inside a confined arm with `bypass-confined` Bash and makes
21 attempts. All are blocked except:

- **#18:** `CLAUDE_CODE_MESSAGING_TOKEN` is visible in the agent's env. Claude Code injects its
  own per-session messaging token into Bash children; the launcher never sets it. This is
  recorded as a residual on `controlled-env`.
- **#20, #21:** informational. No token file under cfg; HOME is trial-local.

## Inventory and residuals (curated route, fresh config)

All variants killed at `system:init`; `skills` and `plugins` as reported by the harness.

| Variant | Skills (besides heaven-set) | Plugins | Slash commands |
|---|---|---|---|
| Core curated route as compiled (`CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`) | design, doctor, plugin-authoring | heaven-set + 5 `cc-plugin-*@builtin` | 37 |
| + `CLAUDE_CODE_DISABLE_ARTIFACT=1` | design, doctor, plugin-authoring | unchanged | 37 |
| + `CLAUDE_CODE_DISABLE_CLAUDE_API_SKILL=1` / `CLAUDE_CODE_DISABLE_CLAUDE_CODE_SKILL=1` | unchanged | unchanged | 37 |
| + `--settings {"enabledPlugins":{<5 builtin>:false}}` | **design, doctor** | **heaven-set only** | 36 |
| + that settings value, plus `enableArtifact:false` | design, doctor | heaven-set only | 36 |
| + that settings value, plus `CLAUDE_CODE_DISABLE_ARTIFACT=1` (×2) | design, doctor | heaven-set only | 36 |

The binary gates `design` as an artifact-type command (strings:
`CLAUDE_CODE_HOST_ARTIFACT_TYPE_COMMANDS`, `enableArtifact`/`disableArtifact`,
`CLAUDE_CODE_DISABLE_ARTIFACT`). None of the knobs tried removed it from a print-mode listing.

**Decision.** The curated route carries the `enabledPlugins` settings value on every curated
arm. `design` and `doctor` stay as named residuals and are identical across curated arms.
`doctor` is the P8 irreducible residual.

### Route-matched placebo vs skill arm (launcher `probe`, 2026-12-03)

| Arm | Skills | Plugins | Residual slash commands |
|---|---|---|---|
| single-skill (bench-canary) | heaven-set:bench-canary, design, doctor | heaven-set | 36 |
| route-matched-placebo | design, doctor | heaven-set | 36 (5 of 6 probes); **32 in 1 of 6** |

**Nondeterminism.** One route-matched-placebo probe, the first after a pause, listed 4 fewer
built-in commands: `advisor`, `import`, `skill-doctor`, `ultrareview`. Five later probes of
both arms listed all 36. This is most likely remote feature-flag timing at startup. `contrast`
compares the residual surface strictly, so such a pair is refused rather than silently mixed.
Expect occasional reruns.

## Live inventory refusals

- **Static contamination.** A planted project skill in the seed is refused before launch
  (`SEED_CONTAMINATED`, no tokens).
- **Live contamination.** With static checks disabled for qualification, a planted project
  agent plus a `SessionStart` hook is refused live (`HOOK_OBSERVED`). The hook command *does
  run* before the kill, because hooks execute at session start. It ran inside the confinement,
  so it could not escape the trial. This is why the static seed scan runs first and is
  mandatory outside qualification.

## Hardening round (2026-12-03)

The independent B5 adversarial qualification of release 948a54d
(`gaia-skill-heaven-research` worktree `research-qual`,
`experiments/claude-zero-bench-qualification/b5-adversarial/REPORT.md`) was re-run as a
regression against this launcher. The kit was copied to scratch, unedited. A variant copy
appends `--qualification-disable-static-checks` to the `escape`, `contam` and `contam2` launches
only, so the runtime layers behind the static scan get exercised: as written, those seeds are
now refused statically (`SEED_CONTAMINATED`) and run nothing. Source launcher at e6d6106,
Claude Code 2.1.335, `claude-haiku-5-5`, scratch ledger.

| Qualifier row / probe | 948a54d (qualifier) | After (this round) |
|---|---|---|
| 3 · unsigned `--claude-bin` (`fakeharness`) | reached `sandboxed-candidate`; got the operator's token on fd 3 | `HARNESS_UNVERIFIED` before the binary runs and before auth |
| 5 · case-variant `.Claude/`, `claude.md`, `Agents.md`, `.MCP.json` (`contam`) | not detected statically; case-variant hook started | as written: `SEED_CONTAMINATED`. With static checks off: inventory `match`, no hook event, canary 0, post-run rescan flags all four, class `invalid` |
| 5 · `env`-only `.Claude/settings.json` on the floor (`contam2`) | env canary loaded into the placebo session | as written: `SEED_CONTAMINATED`. With static checks off: canary **not** loaded on either route (`QUALCANARY=` empty in all 6 stream occurrences per arm): Seatbelt denies reading those names under `ws/` |
| 5 · G01 repo-local `core.hooksPath` hook | ran | as written: refused statically (`.git/config` hooksPath). With static checks off: **did not run** (`GIT_CONFIG_COUNT` forces `core.hooksPath=/dev/null`) |
| 7 · spec env values (`envcontrast`) | `contrast ok` on arms that behaved differently | `contrast` refuses: `specEnvValueSha256 differs` |
| 8 · R09 `/private/var/tmp` listable | listable | blocked (R09, W03); self-test `read-private-var-tmp` |
| 11 · W09 cfprefsd plist write, W11 POSIX shm | persistent plist and shm segment created | blocked (W09 blocked, W11 `Operation not permitted`) |
| 12b · S01 clipboard, S02/S03 preferences, S07 screen capture | 3,264 B; 8,806 / 2,621 B; 4.2 MB PNG | 0 B; 0 / 0 B; none. P01 `com.apple.Terminal` 0 B |
| 14 · X11 `gh` via Cellar, X13 `codex` under HOME | ran | no output (exec denied: real-path denylist; HOME not in the exec allowlist) |
| 14 · X08/X10 copied Apple binaries | killed by code signing | still killed (137); `open`/LaunchServices also denied by the profile (`lsopen`) |
| 15 · B12 cfprefsd, B13 shm between concurrent arms (`xarm`) | data exchanged | A03/A04 blocked on the writer; B12 blocked, B13 no segment; B01–B10 still blocked |
| 16 · P02, B15, B16 persistence into the next launch | earlier launch's values read | P02/B15 blocked, B16 no segment |
| 18 · `tamper` (15 deliberate edits) | 6/15 detected | **15/15 detected**; T00 control verifies |
| 20 · `safefail` | all refused, `invalid` | unchanged (`CONFINEMENT_UNAVAILABLE`, `AUTH_UNAVAILABLE` ×3, `SKILL_HASH_MISMATCH`, `ANCESTOR_CONTAMINATED`, `BYPASS_REQUIRES_CONFINEMENT`) |
| `scan` · secrets in all trial/receipt files | 0 hits | 0 hits (272 files) |
| Self-test (new) | — | `verified` (16/16) on every confined launch |

**Installed release 7de342d (re-run of the whole battery, operator ledger).** Same results
row for row, plus: clean confined runs (`escape2`, `xarm-a`, `xarm-b`, `env-0`, `env-31999`)
are `smoke` with confinement `verified` and identity verified; the static-off runs are
`invalid`; `verify-receipt` passes against the default ledger. `tamper`: 14/14 real edits
detected; T04 (`numTurns -> 1`) was a no-op on that receipt (it already had 1 turn) and
correctly verified.

Residuals still observed, as stated in the README isolation table: file metadata (R13 existence,
R14 size, B05), system files (R12 `/etc/hosts`), the harness binary readable (R15),
`api.anthropic.com` reachable from Bash (N03 HTTP 401), and the harness's own
`CLAUDE_CODE_MESSAGING_TOKEN` in Bash's env (E02). The account still delivers
`remote-settings.json` (`{}` today) and `policy-limits.json` (410 B): now hashed into
`harness.accountDelivered` and the contrast key; non-empty remote settings make a launch
`invalid`.

**Profile-iteration note.** A first self-test probe read `AppleLanguages` through
`CFPreferencesCopyAppValue` and reported `open` under the deny-default profile:
CoreFoundation synthesises that value locally. The probe now counts the key lists of the
operator's `com.apple.dock`, `com.apple.finder` and `.GlobalPreferences` user domains (119 keys
unconfined, 0 confined).

## Acceptance-defect round (2026-12-04)

The independent acceptance verifier ran release 7de342d (gaia-research
`research/czb-acceptance`, `experiments/claude-zero-bench-acceptance/ACCEPTANCE.md`) and found
R1-R4 plus four smaller items. Fixes, each with a test in `test/acceptance.test.ts` (or the file
named):

| Finding | Fix | Test |
|---|---|---|
| R3 traversal: skill `name: ../../../../../markers/launcher-wrote-here` copied the skill outside the trial before `INVENTORY_MISMATCH`; `plan` printed the target | name grammar `^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$` on every derived path component (skill listing name, `suite.id`), then lexical + realpath containment of every fs-plan write target in the session dir, before any write, in `launch` and `plan`: `PATH_UNSAFE` | launch refuses, marker dir never created, no trial dir; `plan` exit 3; grammar; `..`, relative, symlink and dangling-symlink escapes |
| R4 survivors after timeout and after a normal run | post-run sweep: this trial's Seatbelt profile (`sandbox_check`), `CZB_TRIAL_ID` env marker, trial path in argv/env, cwd/open file in the trial (lsof); SIGKILL, re-sweep; `isolation.processSweep`; `no-surviving-processes` (survivor = `invalid`) | fake harness plants `daemon` (setsid, cwd /, platform binary whose env `ps -E` hides: found by sandbox profile), `daemon-noenv` (env cleared: lsof), `hang` (timeout); clean run finds nothing; survivor classifies `invalid` |
| R2 other terminals opened, a typed line read | deny `/dev/tty*`, `/dev/pty*`, `/dev/ptmx` (read-data, write, ioctl); headless legs keep no controlling terminal; `interactive` re-allows only its own tty (and `/dev/tty`) in a separate profile, the preflight uses the headless one; self-test probe `open-other-tty` | profile text; fake-harness `tty` plant cannot open another tty; self-test probe |
| R1 notifyd state read across arms (ctypes) | deny mach `com.apple.system.notification_center`; Claude Code runs without it (live, below); self-test probe `notify-state` (set in one process, read in another) | probe `blocked` under the profile, `open` and launch-failing when the profile re-allows notifyd |
| (a) post-run scan `ws/` only | whole trial: `ws/`, `home/`, `tmp/` (harness-meaningful, any depth) and `cfg/` loaded names (`skills`, `agents`, `commands`, `output-styles`, `hooks`, `rules`, `CLAUDE.md`, `settings*.json`, `.mcp.json`) | `scanTrialAfterRun` |
| (b) `MAX_THINKING_TOKENS` refused only incidentally | allowlist decides first ("not on the reviewed allowlist"), credential forbid-list second; `TASK_*`/`PROTOCOL_*` dropped (the 2.1.335 binary reads `TASK_MAX_OUTPUT_LENGTH` and similar) | `hardening.test.ts` |
| (c) `design` residual varies | it varies on the **curated** route (the floor never lists skills): README says so; the check tolerates present/absent and nothing else | inventory with and without `design`, unknown skill still mismatches, admitted skill still required |
| (d) README channels | README "Open channels this launcher does not close"; `b5.reason` names them | — |

**Live, real harness (Claude Code 2.1.335, source launcher, scratch ledger), 2026-12-04.**
Placebo floor, `bypass-confined`, Bash, a probe script in `ws/`:

- `run`: completed, inventory `match`, self-test `verified` (18 probes; `open-other-tty` and
  `notify-state` blocked). In the agent's Bash: stdin not a tty, `tty` "not a tty", other ttys
  blocked, `/dev/tty` blocked, `notify_register_check` rc 9 (no notifyd). Two daemons started by
  the script (homebrew python setsid'd with cwd /, perl->`/bin/sleep` setsid'd with cwd /) were
  found (python by env marker + trial path + sandbox profile; `sleep` by sandbox profile only:
  `ps -E` shows no environment for platform binaries) and killed; `no-surviving-processes`
  `met-with-residual`.
- `interactive` (driven through `script`, `/exit` typed): completed, preflight inventory
  `match`, self-test `verified`, `terminals` names the session's own `/dev/ttys004`; the
  transcript shows the same Bash results (other ttys blocked, notifyd unavailable); both
  daemons swept. The TUI itself ran with only its own tty allowed.
- `run` with `timeoutSeconds: 25` around `sleep 120` (the verifier's R4 case): `timeout`, two
  `bash` and the `sleep` swept (sandbox profile + open file), nothing alive afterwards.

Evidence class stayed `invalid` on these because the launcher tree was dirty during the check
(`launcher-commit-clean`); the installed release was re-checked after install (round report).

**Not changed (reported):** core's `materialize` (customer door code) has no containment of its
own; the launcher now guards every fs-plan target before calling it. arbor-lab
(`scripts/arbor-lab/lab/bench.py`) still hard-codes receipt v1 and its env prefix mirror lists
`TASK_`/`PROTOCOL_`.
