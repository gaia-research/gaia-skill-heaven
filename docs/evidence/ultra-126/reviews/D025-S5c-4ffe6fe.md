# Review D025-S5c-4ffe6fe

- **Gate:** D-025 full-scope Terra review, slice S5c (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status
blocked: incomplete

Reviewed SHA: `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`  
Verdict: **blocked: incomplete**  
Blocking findings: **yes**

## Findings

- `packages/skill-summon/src/campaign/ops/recon.ts:479` — **warning**: Missing invocation metadata is accepted as valid and subsequently rendered as `invocation: "any"`. That does not satisfy the requirement to refuse a candidate whose invocation cannot be established. Reject `undefined`, or establish and document a trusted index-level default before treating it as `"any"`.
- `packages/skill-summon/src/campaign/tool.ts:630` — **warning**: The forbidden-key list for `decide` and `amend` omits `answer`. An agent can supply `answer` to either operation without refusal, contrary to the stated invariant that agent-supplied decision or answer arguments are refused. Add `answer` to the check and test both operations before elicitation.

### Original findings

- **F12 — not closed:** `tool.ts:630` rejects `decision` but not `answer` on `decide` and `amend`.
- **F13 — not closed:** `recon.ts:479` accepts missing invocation metadata.
- **F14 — provisionally closed:** `recon.ts:561` writes empty findings to the trace; the surrounding integration was not fully reviewed.
- **F15 — provisionally closed:** `report.ts:542` blocks the reviewed report transitions out of `needs-human`; remaining integration and tests were not fully reviewed.
- **F16 — not verified:** the changed dependency-blocking tests were not reviewed.

### Coverage

- `tool.ts` — diff and changed function read in full.
- `ops/recon.ts` — diff read; changed function partially read; helpers and callers remain.
- `ops/report.ts` — diff and changed function read in full; relevant external transition helpers remain.
- `campaign-u1.test.ts` — diff and changed tests remain.
- `campaign-u2.test.ts` — diff and changed test read in full.
- `campaign-u6.test.ts` — diff and changed tests remain.

## Verification Limits

- `npm run typecheck` — passed.
- Requested three-file Vitest run — passed: 3 files, 57 tests.
- `npm run build:mcp && git status --short` — passed; no status output or bundle drift.
- Full `npm test` was not run, as instructed.

The unread diffs, functions, helpers, and tests listed above prevent a complete verdict.
