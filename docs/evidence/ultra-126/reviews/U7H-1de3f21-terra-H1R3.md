# Terra review U7H H1R3 at 1de3f21

- **Gate:** U7H Terra re-review, slice H1R3 (D-064, D-066)
- **Reviewed SHA:** `1de3f21bfb5f0ccfb46bf5c36cca74bb43d29993`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `1de3f21bfb5f0ccfb46bf5c36cca74bb43d29993`  
Verdict: **PASS**  
Blocking findings: **no**

## Prior findings

- **Closed:** Digest and approval facts come from one verified load; the state-change test asserts one load and would reject the old two-read path.
- **Closed:** Approval extraction errors now return the digest with `approval: null`; a separate test exercises that failure after a successful load.

## Findings

None.

## Review answers

1. The queue note requires an EXECUTING, approved digest, a positive safe-integer revision, valid progress, and a matching valid approval record. Other live states get at most the digest; invalid sources are rejected before use.
2. The digest and note are bounded. The digest may carry skill IDs; the note interpolates only validated numbers and booleans and fixed vocabulary, not free text from a skill source, trace, or user.
3. The note describes a historical trace record and explicitly says it grants no permission, records no decision, and changes no charter. In context, `channel operator` and the attribution describe that record rather than creating an operator entry or approval. D2 no longer uses “which the person already approved.”
4. The tests cover the guards, negative cases, fallback, bounds, and authority wording. The authority-regression diff only adds lines.
5. Digest and approval derive from one load. The byte-identity test compares against the committed metadata’s extract of the session log, **not the session log itself**.
6. Approval is extracted from the loaded store’s trace; progress comes from its digest. Values are checked against safe-integer ranges, booleans, or fixed vocabulary, and extraction failure yields the digest alone. The approval extraction introduces no separate file read.

## Command output

```text
git diff --stat origin/integration/skill-ultra-126...HEAD -- packages test
 packages/console/src/campaign-context.ts         | 109 ++++++++-
 packages/skill-summon/src/campaign/ops/status.ts |  11 +-
 packages/status/src/compat.ts                    |   2 +-
 test/authority-regression.test.ts                |  18 ++
 test/console-campaign-context.test.ts            | 280 ++++++++++++++++++++++-
 test/u7-probe-records.test.ts                    |  36 +++
 6 files changed, 441 insertions(+), 15 deletions(-)

npx vitest run --maxWorkers=2 test/console-campaign-context.test.ts test/authority-regression.test.ts 2>&1 | tail -5
 Test Files  2 passed (2)
      Tests  127 passed (127)
   Start at  17:02:00
   Duration  6.08s (tests 82%, transform 14%, import 4%)
```

## Verification limits

The requested scope excludes store internals, so the underlying load’s confinement and size bounds were not independently verified. The D2 session log itself is not committed; the identity test uses its committed metadata extract.
