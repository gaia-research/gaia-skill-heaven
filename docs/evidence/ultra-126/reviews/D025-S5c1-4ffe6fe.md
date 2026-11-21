# Review D025-S5c1-4ffe6fe

- **Gate:** D-025 full-scope Terra review, slice S5c1 (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**CHANGES REQUIRED**  
Blocking findings: **yes**  
Reviewed SHA: `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`

## Findings

- `packages/skill-summon/src/campaign/ops/recon.ts:479` - **critical**: Recon accepts a retrieved index document whose `invocation` is `undefined`, then renders it as `invocation: "any"` at line 778. The retrieved `IndexedSkill` contract requires the field, and its validator rejects missing values (`packages/core/src/retrieval/schema.ts:67,228`). Although index *construction* defaults absent source metadata to `"any"`, an absent field in the resulting index is not an established default. Refuse missing invocation metadata, as already done for invalid values, and add a regression test for that case.

### Repair disposition

- **F12 — closed:** `packages/skill-summon/test/campaign-u1.test.ts:1689` tests refusal of decision-shaped arguments before elicitation and includes clean decide/amend controls.
- **F13 — not closed:** `packages/skill-summon/src/campaign/ops/recon.ts:479` still accepts missing retrieved invocation metadata. The second-lookup failure case itself is covered by the captured retrieval index.
- **F14 — closed:** `packages/skill-summon/src/campaign/ops/recon.ts:557` excludes findings from trace recon; the no-match trace regression is exercised at `packages/skill-summon/test/campaign-u1.test.ts:1957`.

### Coverage

- `packages/skill-summon/src/campaign/ops/recon.ts` — diff and changed functions read in full.
- `packages/skill-summon/test/campaign-u1.test.ts` — diff and changed functions read in full.
- `packages/skill-summon/test/campaign-u2.test.ts` — diff and changed function read in full.

## Verification Limits

- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run packages/skill-summon/test/campaign-u1.test.ts packages/skill-summon/test/campaign-u2.test.ts` — passed, 42 tests.
- Full `npm test` was not run, as requested.
