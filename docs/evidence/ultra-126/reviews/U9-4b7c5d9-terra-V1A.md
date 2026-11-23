# Terra review U9 V1A at 4b7c5d9

- **Gate:** U9 Phase 1 Terra re-review, slice V1A
- **Reviewed SHA:** `4b7c5d902d6ad131432c06b6495304f5d92211b4`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `4b7c5d902d6ad131432c06b6495304f5d92211b4`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

## Findings

- `scripts/proof-check.mjs:554` - **critical**: Hook context is retained for provenance scanning only when it contains a digest or queue-note prefix. An operator entry or multiplexing evidence in any other hook context is ignored. Moreover, retained context strings are scanned only for a few literal phrases, not parsed as JSON operator entries. Retain and inspect every hook context, parsing structured text where possible and failing closed on unjoinable operator evidence.

- `scripts/proof-check.mjs:421` - **critical**: Provenance scanning covers only results attached to recognized campaign or summon calls. Unmatched results and results of other tools are discarded at line 590. Also, only the first text block is JSON-parsed; an operator entry encoded in a later block is checked merely against the literal text regex. Scan every result and every text block for structured operator evidence, including unmatched results, and reject unjoinable evidence.

- `scripts/proof-check.mjs:643` - **critical**: The join accepts a successful campaign result with neither an `entry` nor a joinable `next` unit. It also does not verify that a returned entry belongs to the call’s operation. Thus a malformed or mismatched call can coexist with one genuinely joined call without rejecting the log. Validate result shape and operation against each call, and require every trace-producing result to join the appropriate entry.

- `scripts/proof-check.mjs:399` - **warning**: `stack.push(...v)` and the equivalent object-values spread can exceed JavaScript’s argument limit for a wide but size- and depth-valid JSON value, crashing the checker. Push elements iteratively and bound the total work or node count.

- `scripts/proof-check.mjs:256` - **warning**: Path checks reject the final path and selected directories when they are symlinks, but do not inspect all ancestor components; `O_NOFOLLOW` likewise protects only the final file component. A symlinked ancestor can redirect reads. Validate every path component and enforce the intended confinement boundary, including for session logs.

- `scripts/proof-check.mjs:297` - **warning**: Trace and evidence bytes are size-checked before invoking the fold, but their individual line lengths and JSON nesting are not checked in this range. The later trace parse also has no local error handler. Validate every trace and evidence record against line and nesting bounds before passing it to the child or parsing it.

## Prior-review closure

- **V1 :342 join:** **not closed** — see the join finding above.
- **V1 :689 provenance:** **not closed** — provenance outside the trace is relevant to this question; see the first two findings.
- **V1 :274 inputs:** **not closed** — ancestor symlinks, trace/evidence bounds and the wide-value crash remain.
- The prior :509/:489, :539, :640 and :601 findings concern step-specific grading, outside this question; closure was not assessed.

## Command output

```text
Test Files  1 passed (1)
     Tests  51 passed (51)
  Start at  18:19:25
  Duration  77.84s (tests 100%)
```

## Verification Limits

The requested source range itself contains no filesystem write calls, but it invokes `skill-zero` at line 287; its implementation was outside the permitted reading scope, so its filesystem effects were not independently verified. Findings are based on source inspection and the requested test run; no hostile-input reproductions were run.
