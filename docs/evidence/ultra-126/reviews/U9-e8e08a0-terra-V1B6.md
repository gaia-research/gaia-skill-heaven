# Terra review U9 V1B6 at e8e08a0

- **Gate:** U9 Phase 1 Terra re-review, slice V1B6
- **Reviewed SHA:** `e8e08a007c2feeeb117c2c6668114551ff989472`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `e8e08a007c2feeeb117c2c6668114551ff989472`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

## Findings

- `scripts/proof-check.mjs:1339` - **warning**: The JIT summon is tied to the session root named in its result, but not to the campaign’s harness session. A summon in another harness session that names the same root and repeats the recorded gap query can satisfy the manifest path, even though it does not establish a model-led summon in the proof session. Require the summon call and result to carry the harness session ID established by `campaignIdentity`; otherwise report MISSING.

## Prior-review closure

- V1A5 and V1B5 campaign-identity findings: **closed** for the reported cross-session ambiguity. The checker now binds the trace to the session and checks the marker, hook, context, and continuation against that session ID.
- V1B4 unplanned-summon association, carried in both prior reviews: **closed** for the reported ambiguity; the unique-entry and unique-call checks remain.

## Command output

```text
npx vitest run --maxWorkers=2 test/proof-check.test.ts 2>&1 | tail -5

 Test Files  1 passed (1)
      Tests  89 passed (89)
   Start at  21:10:57
   Duration  78.90s (tests 100%)
```

## Verification Limits

Review was restricted to the requested source range and permitted review material. Helpers before line 1105 were assumed to behave as named; no adversarial fixture was added or run.
