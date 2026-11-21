# Review D025-S2a-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S2a (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Blocked: incomplete**  
Reviewed SHA: `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
**Blocking findings: yes**

## Findings

- `scripts/release-acceptance.mjs:407` - **warning**: The release acceptance check still requires `tools/list` to contain only `summon`, but the changed marketplace verification expects `["summon", "campaign"]`. The acceptance script will therefore fail against the new bundle even when it exposes the intended tools. Update this check and the corresponding live-tool check at line 567 to account for `campaign`, while retaining an exact allowlist.

## Coverage report

The tool truncated several large outputs, so I cannot claim complete file coverage:

| File | Coverage |
|---|---|
| `package-lock.json` | not read — tool output truncated |
| `scripts/release-acceptance.mjs` | not read — tool output truncated |
| `scripts/verify-marketplace-install.mjs` | read in full |
| `test/authority-regression.test.ts` | read in full |
| `test/hermetic-session-env.ts` | read in full |
| `test/ladder.test.ts` | read in full |
| `test/plugin-command.test.ts` | not read — tool output truncated |
| `test/session-temp-root-isolation.test.ts` | read in full |
| `test/vitest-setup.ts` | read in full |
| `vitest.config.ts` | read in full |

## Verification limits

- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run test` — **failed**: 120 files passed, one skipped, two failed. The failures were timeouts in `test/install-profiles.test.ts` and a nested Vitest child in `packages/skill-summon/test/hermetic-session-env.test.ts`. The `test` filter also selected package tests; concurrent suites on the machine may have contributed to timing, but that was not established.
- `git diff --stat origin/main...HEAD -- test vitest.config.ts scripts package-lock.json` — completed.
- `git diff origin/main...HEAD -- test vitest.config.ts scripts package-lock.json` — output truncated.
- No full `npm test` was run, as requested. The incomplete file reads and failing targeted command prevent a PASS.
