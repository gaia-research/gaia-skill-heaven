# Terra review U7H H2 at 979b592

- **Gate:** U7H Terra review, slice H2 (D-064)
- **Reviewed SHA:** `979b59274e65846d8e29727a781142786cae1740`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `979b59274e65846d8e29727a781142786cae1740`

## Status
issues_found — **CHANGES REQUIRED**

**Blocking findings: yes**

## Findings

- `docs/evidence/ultra-126/probes/u7h/check-records.mjs:237` — **warning**: The requested direct checker invocation exits successfully without checking anything or printing output unless `--render` is supplied. The checks do run through the U7 checker, but a standalone invocation gives a false impression of verification. Add a default standalone check entry point, or fail with a usage message directing callers to the U7 checker.

- `docs/evidence/ultra-126/probes/u7/check-records.mjs:291` — **warning**: Both metrics trust `turn.actions`, while the server-call joins inspect `turn.entries`; the checker never verifies that the action list matches the entries. A stale or inconsistent actions array can therefore change the reported first tool or campaign call despite the committed turn entries showing otherwise. Derive the metrics directly from the ordered assistant blocks in `turn.entries`, or assert that `turn.actions` exactly matches those blocks.

The metric definitions count a `tool_use`, not a successful server response: an attempted `next` can score true even if interrupted or rejected, with the server outcome reported separately. No tool use scores false; an earlier non-campaign tool makes strict `nextFirst` false but does not prevent `firstCampaignCallIsNext` from being true. Hook-note checks cover hook and control cells, and the shared loader checks the stated Claude Code version. The bundle hash is checked for hook cells; control-cell hashes are recorded but not compared to a designated bundle. The driver flags are opt-in, and the U7 checker diff does not weaken its existing row checks.

## Command output

```text
$ node docs/evidence/ultra-126/probes/u7h/check-records.mjs 2>&1 | tail -25
(no output)

$ node docs/evidence/ultra-126/probes/u7/check-records.mjs 2>&1 | grep -c ' OK'
1
```

The second count is not the number of passing rows: the individual lines start with `OK`, whereas the summary contains ` OK`. Running the checker without that filter ends with:

```text
Checked 201 rows: 201 OK, 0 MISMATCH
```

## Verification Limits

Review was limited to the requested checker and driver changes and their shared checker context. No live probe cells were run.
