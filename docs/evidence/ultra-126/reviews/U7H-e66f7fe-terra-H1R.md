# Terra review U7H H1R at e66f7fe

- **Gate:** U7H Terra re-review, slice H1R (D-064, D-066)
- **Reviewed SHA:** `e66f7fee27125f4b508d338f08af301798b77ba9`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `e66f7fee27125f4b508d338f08af301798b77ba9`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **no**

## Prior finding

- **Closed:** The H1 negative-test gap is addressed by controlled guard cases and throwing-read tests.

## Findings

- `packages/console/src/campaign-context.ts:85` — **warning**: The approval record is read in a second store load, but that load does not verify that its fold is still EXECUTING and approved. If the campaign changes after the digest read, an old EXECUTING digest and an approval entry from the newer fold can still produce a queue note, even if the newer fold is no longer executing. Prefer deriving the digest and approval record from one verified load; alternatively, validate and reconcile the second fold against the digest, falling back to the digest alone on inconsistency. Add a test for a state change between reads.

## Review answers

- The source is narrowed to `resume | compact` before use. The digest guard requires EXECUTING, `approved === true`, and a positive safe-integer revision; invalid fields and digest errors withhold the note. The separate-load consistency issue is noted above.
- The note is bounded and its variable parts are validated numbers, booleans, or fixed vocabulary. The separately bounded digest can include skill IDs from unplanned summons.
- The note identifies itself as hook guidance and disclaims decisions, charter changes, and permission. The record’s `channel operator` and attribution are presented as historical trace facts, not an operator entry or new approval. D2 removed “which the person already approved.”
- Approval facts come from `readApprovalRecord`’s `CampaignStore.load`; progress comes from the digest. The approval load uses the same load mechanism as the digest; its internal confinement and size bounds were outside the permitted inspection scope. Invalid or failed approval reads fall back to the digest, subject to the consistency finding above.
- Tests cover the principal guards, bounds, and authority wording. The authority-regression diff only adds lines.

## Command output

```text
git diff --stat origin/integration/skill-ultra-126...HEAD -- packages test
 packages/console/src/campaign-context.ts |  95 ++++++++++++++-
 packages/status/src/compat.ts            |   2 +-
 test/authority-regression.test.ts        |  18 +++
 test/console-campaign-context.test.ts    | 197 ++++++++++++++++++++++++++++++-
 test/u7-probe-records.test.ts            |  31 +++++
 5 files changed, 331 insertions(+), 12 deletions(-)

npx vitest run --maxWorkers=2 test/console-campaign-context.test.ts test/authority-regression.test.ts 2>&1 | tail -5
 Test Files  2 passed (2)
      Tests  124 passed (124)
   Start at  16:40:33
   Duration  6.00s (tests 82%, transform 14%, import 4%)
```

## Verification limits

The review was confined to the requested question and files. The store’s internal confinement, size bounds, and verified-fold implementation were not inspected.
