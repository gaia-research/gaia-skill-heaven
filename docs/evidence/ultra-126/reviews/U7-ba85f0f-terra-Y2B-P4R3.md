# Terra review U7 Y2B-P4R3 at ba85f0f

- **Gate:** U7 Terra re-review, slice Y2B-P4R3 (D-056)
- **Reviewed SHA:** `ba85f0f77d227a700f442be2daa42916a0921832`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

issues_found

**Reviewed SHA:** `ba85f0f77d227a700f442be2daa42916a0921832`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

### Prior findings

- Tool-listed rates: **closed**.
- Summary status calls, earlier-run explanation, and hook injection: **closed**.
- Setup and provenance, including the full plugin path: **closed**. The full-path claim is now labelled an observation.

## Findings

- `docs/evidence/ultra-126/PROBE.md:427` - **warning**: “Re-run with the Console hook as built at this branch’s code” is not established by the P4 rows, which identify the plugin only as `skill-heaven-console`. The adjacent observation label covers the stale-bundle rebuild, not clearly the claim that these runs used the hook built from this branch’s code. Label that provenance claim as an observation too, or print evidence establishing it in the checker rows.

## Verification Limits

Compared the P4 section and its branch diff against the committed P4 checker-output rows. Did not inspect raw records or rerun the checker.

## Command output

Ran:

```sh
grep -n 'P4' docs/evidence/ultra-126/probes/check-records.out.txt | head -80
```

The command returned 20 `OK` rows, lines **156–175**: five runs each for compact/no-hook, compact/with-hook, resume/no-hook, and resume/with-hook. Their run-1 summary output was:

```text
P4-compact-no-hook: strict nextFirst 0/5; nextAfterToolSearchOnly 0/5; campaign tool listed before the prompt 5/5; first tool_use distribution: ToolSearch 4, none 1.
P4-compact-with-hook: strict nextFirst 0/5; nextAfterToolSearchOnly 0/5; campaign tool listed before the prompt 5/5; first tool_use distribution: ToolSearch 4, none 1.
P4-resume-no-hook: strict nextFirst 5/5; nextAfterToolSearchOnly 5/5; campaign tool listed before the prompt 5/5; first tool_use distribution: campaign:next 5.
P4-resume-with-hook: strict nextFirst 5/5; nextAfterToolSearchOnly 5/5; campaign tool listed before the prompt 5/5; first tool_use distribution: campaign:next 5.
```

This is an excerpt, not the full command output; the individual rows also print the setup, action sequences, session IDs, message counts, and hook timing.
