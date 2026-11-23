# Terra review U9 V1 at 4f6bc3a

- **Gate:** U9 Phase 1 Terra review, slice V1
- **Reviewed SHA:** `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status
issues_found

Reviewed SHA: `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `scripts/proof-check.mjs:342` - **critical**: The session-log join is not strict. Unparseable or missing results are ignored; unmatched `next` results are ignored; and matching full entries can be duplicated or appear out of sequence. Results are also keyed globally by tool-use ID, allowing a later duplicate to replace an earlier result. These paths can associate markers or summons with the wrong trace position. Reject the whole log on malformed, duplicate, unmatched, or out-of-order relevant calls/results, and require an unambiguous one-to-one ordered join.

- `scripts/proof-check.mjs:689` - **critical**: Provenance is checked only on verified trace entries, not operator entries appearing solely in a harness result. Such an entry can evade `NOT THE PROOF`, particularly if it is not attached to a recognized campaign call. Inspect relevant session-log operator entries too, and fail closed on disagreement or unjoinable operator evidence.

- `scripts/proof-check.mjs:509` - **warning**: A successful session-log summon is treated as a just-in-time, model-led response to a real gap without evidence of the gap; a missing `sessionRoot` is accepted, and a mismatched manifest ID is merely reported. Require evidence tying the summon to this session, an actual gap and the applicable manifest. Similarly, `scripts/proof-check.mjs:489` accepts an unplanned trace summon as proof of a real gap without establishing one.

- `scripts/proof-check.mjs:539` - **warning**: Any matching behavioral failure is reported as an **explained recover or reopen**, even when the output explicitly says the trace does not identify which occurred. Require evidence of the actual recovery/reopen decision and its explanation before marking the step satisfied.

- `scripts/proof-check.mjs:640` - **warning**: The lenses step passes if each artifact contains *any* recognized lens status. It does not establish that each stage reports which lenses were absent; execution-stage evidence is optional. Validate the required lens coverage and stage reports before returning `ok`.

- `scripts/proof-check.mjs:601` - **warning**: Compaction and resume pass when an accepted pinned call follows a marker, even if its sequence is at or before the last pinned entry before the marker. The checker also reports missing hooks or queue notes without affecting success. Require ordered continuation and the evidence needed to establish survival rather than just marker presence.

- `scripts/proof-check.mjs:274` - **warning**: Inputs are neither size-bounded nor confined: whole files are read into memory, arbitrary paths and symlinks are accepted, and JSON nesting can exhaust recursion in `deepEqual` or `tallyLenses`. A valid JSON `null` session-log line also throws at `e.timestamp`; malformed lines are skipped while the remainder can still satisfy steps. Set explicit path, file, line and nesting limits; validate each record and reject an unusable log instead of skipping bad lines.

## Command output

```text
$ node scripts/proof-check.mjs --help 2>&1 | head -30
usage: node scripts/proof-check.mjs <session-root | campaign-dir | trace.jsonl> [--harness-log <session.jsonl>]... [--json]

$ npx vitest run --maxWorkers=2 test/proof-check.test.ts 2>&1 | tail -5
 Test Files  1 passed (1)
      Tests  11 passed (11)
   Start at  17:44:20
   Duration  9.98s (tests 97%, transform 3%)
```

## Verification Limits

The checker itself opens files for reading and writes to stdout/stderr; this review did not inspect the invoked CLI implementation beyond the requested flag search, so cannot independently establish its filesystem effects. Invalid traces return `NOT THE PROOF` before provenance inspection; an empty verified trace produces missing steps rather than fabricated entries. The findings identify paths that can produce misleading success or prevent honest evaluation; the existing test suite passed but does not rule out those cases.
