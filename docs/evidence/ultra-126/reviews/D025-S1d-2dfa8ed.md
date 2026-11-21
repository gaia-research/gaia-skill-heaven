# Review D025-S1d-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S1d (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**CHANGES REQUIRED**  
Reviewed SHA: `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
**Blocking findings: yes**

## Findings

- `packages/core/src/cli.ts:489` - **critical**: Receipt replay executes every command attached to an accepted verify event, but an accepted event does not necessarily establish that its command was approved in the charter. The engine checks named acceptance commands only when `closesUnit` is true; the test at `campaign-cli.test.ts:438` demonstrates that non-closing verify events with commands absent from the charter are replayed. Require each command to match an acceptance command authorized by the applicable approved charter revision before executing it, and add a sentinel test proving an unnamed command is not run.

- `packages/core/src/cli.ts:511` - **warning**: Receipt replay overwrites `receipts.jsonl` beside an arbitrary caller-supplied trace without establishing that the directory is a disposable session directory. This violates P3 and can overwrite a regular file outside the session; the earlier `lstat` also does not protect the later write against replacement. Restrict writes to a validated disposable session root and use a race-resistant file-opening strategy, or emit replay results without modifying the sidecar.

## Coverage

All changed files in the requested slice were read in full:

- `packages/core/src/cli.ts`
- `packages/core/src/index.ts`
- `packages/core/src/arbor/consume.ts`
- `packages/core/src/arbor/contract.ts`
- `packages/core/src/arbor/validate.ts`
- `packages/core/test/campaign-cli.test.ts`
- `packages/core/test/arbor-band-real-record.test.ts`
- `packages/core/test/arbor-contract-parity.test.ts`
- `packages/core/test/fixtures/arbor/PINNED.json`
- `packages/core/test/fixtures/arbor/contracts/runtime.schema.json`
- `packages/core/test/fixtures/arbor/protocol.ts`

## Commands and results

- `git rev-parse HEAD` — reviewed SHA above.
- Scoped `git diff --stat` and `git diff origin/main...HEAD` — inspected the assigned changes.
- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run packages/core/test/campaign-cli.test.ts packages/core/test/arbor-band-real-record.test.ts packages/core/test/arbor-contract-parity.test.ts` — **3 files, 30 tests passed**.
- `git status --short` — no changes reported.

## Verification Limits

The full test suite was not run, as requested. The findings are based on code and test inspection; no destructive command or exploit was executed.
