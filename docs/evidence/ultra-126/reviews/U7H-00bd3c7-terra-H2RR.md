# Terra review U7H H2RR at 00bd3c7

- **Gate:** U7H Terra re-review, slice H2RR (D-064, D-066)
- **Reviewed SHA:** `00bd3c7dcb05a3ba1f596165ff851a1305e4da67`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `00bd3c7dcb05a3ba1f596165ff851a1305e4da67`  
Verdict: **PASS**  
Blocking findings: **no**

## Findings

None within the requested scope.

### Prior review findings

- D2 approval, revision and progress evidence: **closed**, with the documented historical limit. The committed D2 runs retain only the seed record’s `approvalSeq` for the entry sequence; revision and progress are checked against the server’s pre-compaction status answer. New seed records also carry the approving entry and queue totals for comparison.
- Standalone checker silently doing nothing: **closed**.
- Metrics trusting `turn.actions`: **closed**.

## Answers

1. Both metrics are derived from ordered assistant tool-use blocks in the committed turn receipts, not model self-report. No tool call scores false. A non-campaign first call makes strict `nextFirst` false; a later campaign `next` can still satisfy `firstCampaignCallIsNext`. A failed or interrupted `next` attempt counts under the defined **tool-use** metric; the server outcome is reported separately.
2. The checker verifies the exact queue note for hook cells and absence of campaign hook context for controls. It checks the designated bundle hash and Claude Code version for each cell.
3. The D2 expected note is constructed from seed and server evidence and compared to the injected text. The historical entry-sequence limitation is stated in the handoff and identified in row output.
4. The entry sequence is compared with `approvalSeq`; revision and progress are checked against the server status and available seed facts. For newer records, the full approving entry and seed queue totals are also compared. The historical runs cannot independently corroborate the sequence beyond `approvalSeq`.
5. Both driver flags are opt-in. The U7 checker changes preserve the existing checks, with an additional consistency assertion on the action summary.

## Command output

```text
$ node docs/evidence/ultra-126/probes/u7h/check-records.mjs 2>&1 | tail -25
... 24 individual OK row lines ...
Checked 209 rows: 209 OK, 0 MISMATCH

$ node docs/evidence/ultra-126/probes/u7/check-records.mjs 2>&1 | grep -c ' OK'
1
```

The grep count is the summary line, not the count of passing rows.

## Verification limits

Review was restricted to the requested question and materials. No live probe cells were run.
