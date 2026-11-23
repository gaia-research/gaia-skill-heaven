# Terra review U7H H2R at e66f7fe

- **Gate:** U7H Terra re-review, slice H2R (D-064, D-066)
- **Reviewed SHA:** `e66f7fee27125f4b508d338f08af301798b77ba9`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `e66f7fee27125f4b508d338f08af301798b77ba9`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `docs/evidence/ultra-126/probes/u7h/check-records.mjs:36` — **warning**: The D2 check does not verify the note’s approval entry, revision, and progress against the seeded trace. It interpolates `meta.seeded.approvalSeq` into the expected note and hard-codes revision and queue counts. The shared loader checks some seed metadata and pre-transition state, but does not join the approval sequence or progress to trace entries. A matching but incorrect note and metadata could pass. Persist the relevant seeded trace evidence and compare the note’s entry sequence, approval transition and revision, and queue progress against it.

## Prior findings

- Standalone checker silently doing nothing: **closed**. Direct invocation now runs the parent checker.
- Metrics trusting `turn.actions`: **closed**. They are derived from ordered assistant blocks, with an equality assertion against the actions summary.

## Answers

1. The metrics use committed turn-receipt tool-use blocks, not model self-report. No tool call scores false. A non-campaign first tool makes strict `nextFirst` false; a later first campaign `next` can still make `firstCampaignCallIsNext` true. A failed or interrupted `next` attempt counts true by the stated tool-use definition; its server outcome is reported separately.
2. Hook cells check the exact injected note and controls check for absence of campaign hook context. Bundle hashes are checked for hook and control cells; the shared loader checks the stated Claude Code version.
3. **No**: the D2 trace comparison is incomplete, as described above.
4. The driver flags are opt-in. The reviewed U7 checker diff does not weaken the existing row checks.

## Command output

```text
$ node docs/evidence/ultra-126/probes/u7h/check-records.mjs 2>&1 | tail -25
... 24 individual OK row lines ...
Checked 209 rows: 209 OK, 0 MISMATCH

$ node docs/evidence/ultra-126/probes/u7/check-records.mjs 2>&1 | grep -c ' OK'
1
```

The `grep` count matches the summary line, not the number of passing rows.

## Verification limits

Review was restricted to the requested question and files. No live probe cells were run.
