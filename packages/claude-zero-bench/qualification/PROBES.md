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
