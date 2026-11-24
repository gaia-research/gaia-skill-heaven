# Terra review U7H H3 at 979b592

- **Gate:** U7H Terra review, slice H3 (D-064)
- **Reviewed SHA:** `979b59274e65846d8e29727a781142786cae1740`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

issues_found — **CHANGES REQUIRED**

Reviewed SHA: `979b59274e65846d8e29727a781142786cae1740`  
Blocking findings: **yes**

## Findings

- `docs/evidence/ultra-126/PROBE.md:516` — **warning**: The stated checker does not print rows when invoked by the requested command: it exits successfully with no output. Thus the section’s claim that it prints the evidence rows is not reproducible through that invocation. Make the checker executable directly, or document and use the command that actually prints its rows.
- `docs/evidence/ultra-126/PROBE.md:521` — **warning**: The explanation attributes both misses to nobody setting up or approving the campaign. The handoff quotes that reason for r4, but quotes r5 as saying it did not open the campaign and nothing in the conversation asked it to execute it. Report the two stated reasons separately rather than attributing the approval rationale to both.
- `docs/evidence/ultra-126/handoffs/U7H.md:1` — **warning**: The title says the hook “returns the agent to its queue” without qualification, stronger than the observed 3/5 against 0/5 and the unmet 4/5 bar. Qualify it as the measured result, not a general outcome.
- `docs/evidence/ultra-126/handoffs/U7H.md:193` — **warning**: “It is the authority boundary working” and the assertion that the hook’s approval statement did not count for the agent interpret the pane text, but are presented inside an observation paragraph as fact. Label that interpretation as inference; likewise qualify the causal conclusion at line 197.

The deciding-bar figures themselves are stated as 3/5 versus 0/5 and the bar as not met. The handoff labels the pane captures as observations, but the interpretation above goes beyond the quoted text.

## Command output

```text
$ node docs/evidence/ultra-126/probes/u7h/check-records.mjs 2>&1 | head -60
[no output]

$ ls docs/evidence/ultra-126/probes/u7h/logs | head -50
control
d1
```

The direct checker invocation also exited `0` when run without the pipe.

## Verification Limits

The direct U7H checker produced no rows, so its claimed row-by-row backing could not be verified from that command. The review did not inspect material outside the requested question.
