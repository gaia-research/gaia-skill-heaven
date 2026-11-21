# Review D025-S1a-2dfa8ed

- **Gate:** D-025 full-scope Terra review, slice S1a (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p25`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**issues_found**  
Reviewed SHA: `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `packages/core/test/campaign-engine.test.ts:202` - **warning**: The test named “has no automatic human-led skill path in any campaign state” sends a `summon` operation to the campaign event parser, which has no summon operation at all. It therefore passes without exercising the actual automatic summon path or its human-led policy. The adjacent compaction/resume test similarly checks incident skills rather than attempting a summon. Replace or supplement these with integration tests against the real summon enforcement path in each applicable state and after simulated compaction and resume.

- `packages/core/src/campaign/schema.ts:112` - **warning**: State validation compares queue entries with the charter only by `id`, `skill`, and `reconCitation`; it ignores `phase` and `dependsOn`. A serialized state can consequently pass validation with scheduling metadata different from the approved charter. Compare the complete queue entries, including optional fields, and add tampered-state tests for both fields.

## Coverage

All slice files read in full:

- `packages/core/src/campaign/engine.ts`
- `packages/core/src/campaign/schema.ts`
- `packages/core/src/campaign/trace-format.ts`
- `packages/core/src/campaign/types.ts`
- `packages/core/src/campaign/vocabulary.ts`
- `packages/core/src/campaign/status.ts`
- `packages/core/src/campaign/explain.ts`
- `packages/core/src/campaign/index.ts`
- `packages/core/test/campaign-engine.test.ts`
- `packages/core/test/campaign-terminals.test.ts`
- `packages/core/test/campaign-charter-validation.test.ts`

## Verification Limits

- `npm run typecheck` — passed.
- Targeted Vitest command requested in the brief — passed: **3 files, 770 tests**.
- The full test suite was not run, as instructed. Actual summon-path enforcement and deployment behavior were not independently exercised in this slice.
- Working tree was clean at the end of the review.
