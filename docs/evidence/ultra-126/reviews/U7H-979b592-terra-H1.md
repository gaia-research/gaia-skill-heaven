# Terra review U7H H1 at 979b592

- **Gate:** U7H Terra review, slice H1 (D-064)
- **Reviewed SHA:** `979b59274e65846d8e29727a781142786cae1740`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `979b59274e65846d8e29727a781142786cae1740`

Verdict: **CHANGES REQUIRED**  
Blocking findings: **no**

## Findings

- `test/console-campaign-context.test.ts:385` — **warning**: The new negative tests cover RECON and unapproved DECISIONS, but do not independently pin the EXECUTING guard against an unapproved or missing approval flag, invalid or missing revision, or digest-read errors. Add controlled cases for those inputs so removing any part of the guard or error handling causes a test failure.

## Review answers

1. The code narrows `source` to `resume | compact` before use. It emits the queue note only when the digest reports EXECUTING, `approved === true`, and a positive safe-integer revision. Missing fields and other live states yield no note; errors yield no output.
2. The injected context is bounded. The **note’s** variable parts are limited to the source-derived event and validated numeric revision. The existing digest can carry skill IDs from unplanned summons; it is separately bounded to 2,000 characters.
3. The note is conditional agent guidance and explicitly disclaims decisions, charter changes, and permission. Its “person already approved” statement is gated by the digest’s approved flag.
4. Tests cover the positive paths, wording, bounds, and some negative states, with the gap noted above. The authority-regression diff only adds lines.

## Command output

```text
git diff --stat origin/integration/skill-ultra-126...HEAD -- packages test
 packages/console/src/campaign-context.ts |  22 ++++++-
 packages/status/src/compat.ts            |   2 +-
 test/authority-regression.test.ts        |  16 +++++
 test/console-campaign-context.test.ts    | 102 +++++++++++++++++++++++++++++--
 test/u7-probe-records.test.ts            |  14 +++++
 5 files changed, 148 insertions(+), 8 deletions(-)

npx vitest run --maxWorkers=2 test/console-campaign-context.test.ts test/authority-regression.test.ts 2>&1 | tail -5
 Test Files  2 passed (2)
      Tests  120 passed (120)
   Start at  15:51:01
   Duration  5.48s (tests 81%, transform 14%, import 4%)
```

## Verification limits

Review was restricted to the requested question and files. The verified-fold implementation itself was not inspected, as directed.
