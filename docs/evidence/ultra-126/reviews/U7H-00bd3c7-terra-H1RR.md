# Terra review U7H H1RR at 00bd3c7

- **Gate:** U7H Terra re-review, slice H1RR (D-064, D-066)
- **Reviewed SHA:** `00bd3c7dcb05a3ba1f596165ff851a1305e4da67`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `00bd3c7dcb05a3ba1f596165ff851a1305e4da67`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **no**

## Prior review finding

- **Closed:** The digest and approval record now come from one `CampaignStore.load`. The state-change test asserts exactly one load and would fail the former two-load path.

## Findings

- `packages/console/src/campaign-context.ts:100` — **warning**: A missing or invalid approval record falls back to the digest, but an exception while deriving `approvalRecordOf(store)` propagates to `campaignContextOutput`’s outer catch and suppresses the digest too. To meet the requested digest-only fallback for a failed approval read, catch approval-extraction errors after deriving the digest and return `approval: null`; add a test that exercises that failure separately from a failed store load.

## Review answers

- The note guard requires an EXECUTING digest, `approved === true`, a positive safe-integer revision, valid progress, and a matching valid approval record. Other live states receive the bounded digest only; invalid sources and terminal states produce no output. Source is narrowed before use.
- The digest is bounded but can contain skill IDs; the **note** is bounded and interpolates only validated numbers and booleans or fixed vocabulary. Its historical record wording and explicit disclaimer do not present a new operator decision, approval, charter edit, or permission. D2 no longer uses “which the person already approved.”
- Tests cover the main guards, negative cases, bounds, wording, and one-load behavior. The authority-regression diff only adds lines. The byte-identity test compares the current output with the committed **metadata’s** recorded hook context; it does not independently read the session log.
- Approval facts and progress come from the same loaded store and its digest. The new approval extraction uses that same load rather than a separate file read. The permitted review scope did not include the store implementation, so its internal confinement and size bounds were not independently verified.

## Command output

```text
git diff --stat origin/integration/skill-ultra-126...HEAD -- packages test
 packages/console/src/campaign-context.ts          |  95 ++++++++-
 packages/skill-summon/src/campaign/ops/status.ts  |  11 +-
 packages/status/src/compat.ts                     |   2 +-
 test/authority-regression.test.ts                 |  18 ++
 test/console-campaign-context.test.ts            | 255 ++++++++++++++++++++++-
 test/u7-probe-records.test.ts                    |  36 ++++
 6 files changed, 402 insertions(+), 15 deletions(-)

npx vitest run --maxWorkers=2 test/console-campaign-context.test.ts test/authority-regression.test.ts 2>&1 | tail -5
 Test Files  2 passed (2)
      Tests  126 passed (126)
   Start at  16:53:05
   Duration  6.01s (tests 82%, transform 14%, import 4%)
```

## Verification limits

Review was confined to the requested question and files. Store internals and the underlying D2 session log were not inspected.
