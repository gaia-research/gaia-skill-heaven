# Terra review U9 V1A3 at a1bfdde

- **Gate:** U9 Phase 1 Terra re-review, slice V1A3
- **Reviewed SHA:** `a1bfdde14507675f6c99734fe953f49e6e928ee5`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `a1bfdde14507675f6c99734fe953f49e6e928ee5`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

## Findings

- `scripts/proof-check.mjs:580` — **critical**: A parsed operator record is examined only if it already contains at least one provenance-related field. A record such as `{"op":"decide","accepted":true,"seq":1}` is silently ignored, even though its missing provenance must fail closed. Identify operator records independently of their provenance fields and reject missing or ambiguous provenance.

- `scripts/proof-check.mjs:588` — **critical**: An accepted operator record is matched to the trace only by sequence, acceptance and operation. Other decision-bearing fields can disagree with the trace while the record passes. Compare the record’s decision-bearing contents against the corresponding trace entry or event using an explicit mapping, rejecting disagreements.

- `scripts/proof-check.mjs:824` — **warning**: An unmatched tool result is retained only in `earlyResults`; if no corresponding call appears later, the log is accepted. This violates the required rejection of unmatched results. Track unmatched results and reject the log if any remain unresolved, while retaining the independent provenance scan.

- `scripts/proof-check.mjs:878` — **warning**: Any result without `ok: true` is treated as a refusal, including malformed objects such as `{}`. A malformed campaign result can therefore coexist with genuinely joined calls without rejecting the log. Validate explicit success and refusal schemas; reject absent or invalid status fields.

- `scripts/proof-check.mjs:907` — **warning**: Ordering is checked in call order, not result order. Two calls followed by their results in reverse order can still join successfully. Enforce the required call/result ordering using result positions as well as call positions.

## Prior-review closure

- **V1A hook-context and tool-result provenance findings:** **not closed** — source coverage was expanded, but operator-record identification and agreement remain incomplete as described above.
- **V1A result shape and operation join:** **not closed** — malformed refusal shapes remain accepted.
- **V1A wide-value crash:** **closed** — the provenance walk pushes iteratively and has a node budget.
- **V1A ancestor symlinks:** **closed** — path components are checked.
- **V1A trace/evidence record bounds:** **closed** — both are read record by record before the fold.
- **V1B carried provenance finding:** **closed** for unreadable logs: the independent provenance pass flags logs it cannot read whole.
- The other V1B findings concern step grading outside this assigned question and were not assessed.

## Command output

```text
Test Files  1 passed (1)
     Tests  76 passed (76)
   Start at  19:33:27
   Duration  62.73s (tests 99%)
```

## Verification Limits

Review was restricted to the requested source range and supplied review and handoff material. No hostile-input reproductions were run. The range contains no direct filesystem writes, but invokes `skill-zero`; its implementation and filesystem effects were outside the permitted reading scope.
