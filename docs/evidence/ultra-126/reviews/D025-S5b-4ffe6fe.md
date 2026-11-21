# Review D025-S5b-4ffe6fe

- **Gate:** D-025 full-scope Terra review, slice S5b (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status
issues_found

Reviewed SHA: `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings
- `packages/status/src/console-view.ts:554` — **warning**: When the summon log is missing, the reader now sets `status.summons` to `null`, but Flow still derives `0 summons` from the empty entries array. The detailed Session view also says “Nothing summoned yet” at line 333. Both make absence of the log look like evidence of no summons. Propagate ledger availability into these views and render unknown or unavailable instead; add assertions for the full console output with a missing log.

## Repair verdicts
- **F7 closed** — `scripts/release-acceptance.mjs:57`, `:431`, `:597`: direct and live checks use exact two-tool allowlists.
- **F8 closed** — `packages/status/src/console-view.ts:410`: Scope copy and summary derive from controller kind.
- **F9 not closed** — `packages/console/src/reader.ts:125` sets the count to unknown, but `packages/status/src/console-view.ts:554` still reports zero in Flow.

## Coverage
- `scripts/release-acceptance.mjs` — diff and changed functions read in full.
- `packages/status/src/console-view.ts` — diff and changed functions read in full.
- `packages/console/src/reader.ts` — diff and changed functions read in full.
- `packages/status/test/status.test.ts` — diff and changed test read in full.
- `packages/console/test/adapters.test.ts` — diff and changed tests read in full.

## Verification
- `npm run typecheck` — passed.
- Requested Vitest command — passed: 3 files, 91 tests.
- `npm run build:status && npm run build:console && git status --short` — passed; no tracked drift reported.

## Verification Limits
The release acceptance script was read but not run, as requested. The full test suite and live harness behavior were not verified in this slice.
