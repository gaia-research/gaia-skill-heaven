# Review D025-S1c-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S1c (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**issues_found — CHANGES REQUIRED**

Reviewed SHA: `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
Blocking findings: **yes**

## Findings

- `packages/core/src/campaign/receipts.ts:168` — **warning**: A receipt marked `replayed` is accepted when its replayed digest or exit code differs from the original. `canReceiptCloseUnit` checks the replayed exit code but not the digest, so a claimed successful replay with different output can close a unit and be presented as replayed. Require both replayed values to equal their original counterparts when parsing a replayed receipt, and add mismatch tests for parsing and closure.

- `packages/core/src/campaign/queue.ts:367` — **warning**: Whether regrouping requires a checkpoint is determined solely by the caller-supplied `approved` argument, even when `parsed.decisionsApproved` is already true. Passing `false` to an approved queue changes its batches without a checkpoint while retaining `decisionsApproved: true`. Derive the requirement from the queue’s approval history as well as the current approval state, and test regrouping an already-approved queue with `false`, including after an amendment.

## Coverage

- `packages/core/src/campaign/queue.ts` — read in full
- `packages/core/src/campaign/receipts.ts` — read in full
- `packages/core/src/campaign/units.ts` — read in full
- `packages/core/test/campaign-u4.test.ts` — read in full

## Commands and results

- `git rev-parse HEAD` — returned the SHA above.
- Scoped `git diff --stat origin/main...HEAD` — four added files, 2,256 lines.
- Scoped `git diff origin/main...HEAD | wc -l` — 2,280 diff lines; the changed files were read directly in full.
- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run packages/core/test/campaign-u4.test.ts` — passed, 23 tests.
- `git status --short` — clean.

## Verification Limits

The full test suite and builds were not run, as directed. Callers outside the slice were read for context, not reviewed in full.
