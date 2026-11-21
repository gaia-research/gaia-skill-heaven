# Review D025-S2b1-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S2b1 (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status
issues_found

Reviewed SHA: `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `packages/status/src/console-view.ts:435` — **warning**: A reported campaign is added to Scope, but the same view still says “controller unavailable” when Ultra is selected and displays the unconditional `ULTRA_COPY` saying no controller is choosing. The brief Scope summary also always says “Ultra unavailable.” A live reported controller can therefore be presented alongside contradictory claims that it is unavailable. Derive these messages from `status.controller.kind` and add coverage for a selected Ultra reading with reported campaign state.

- `packages/console/src/reader.ts:116` — **warning**: Any valid campaign status makes a missing summon log count as an empty log. If the log is missing after summons occurred, the console reports **0 summons**, rather than unknown or an error, even when the session manifest contains materialized skills. Distinguish a known fresh session from a missing ledger, or report the summon count as unknown when the log is absent. Add a test with a valid campaign, nonempty manifest and missing log.

## Coverage

All changed files in the assigned slice were read in full:

- `docs/PLAN.md` — read in full
- `docs/SPEC.md` — read in full
- `packages/console/src/reader.ts` — read in full
- `packages/console/test/adapters.test.ts` — read in full
- `packages/status/src/adapters.ts` — read in full
- `packages/status/src/console-view.ts` — read in full
- `packages/status/src/render.ts` — read in full
- `packages/status/test/status.test.ts` — read in full

## Verification Limits

Commands run:

- `git rev-parse HEAD` — confirmed the SHA above.
- Scoped `git diff --stat` and `--name-only` — identified the eight files above.
- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run packages/console packages/status` — passed: 4 files, 140 tests.

The full test suite and builds were not run, as directed. The findings are based on code inspection; no separate runtime reproduction was run for them.
