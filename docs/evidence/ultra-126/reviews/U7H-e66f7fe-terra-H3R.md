# Terra review U7H H3R at e66f7fe

- **Gate:** U7H Terra re-review, slice H3R (D-064, D-066)
- **Reviewed SHA:** `e66f7fee27125f4b508d338f08af301798b77ba9`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**CHANGES REQUIRED**  
Reviewed SHA: `e66f7fee27125f4b508d338f08af301798b77ba9`  
Blocking findings: **yes**

## Findings

- `docs/evidence/ultra-126/handoffs/U7H.md:159` and `:340` — **warning**: The full D1 and D2 bundle hashes are stated as facts, but the checker rows print only their 12-character prefixes. The full hashes are not labelled as observations. Print the full hashes in the checker rows, or explicitly label the full values as observations and identify their source.

### Prior H3 findings

All four are **closed**:

1. Direct checker invocation: closed; it now prints rows.
2. Two D1 misses attributed to the same reason: closed; the reasons are quoted separately.
3. Unqualified handoff title: closed; it now states the measured results and bar outcomes.
4. Unlabelled authority-boundary interpretation: closed; the interpretation is labelled as inference.

D2 is reported as meeting the bar, not as established to be better than D1. Resume and P5 are identified as D1-only measurements. The D2 miss has its own quoted reason.

## Command output

The requested checker command printed its first 60 lines, beginning with `OK PROBE.md P1 C1-h r1` and ending with `OK PROBE-P2a.md P2a A-headless r3`. The first 60 lines do not reach U7H; a separate filtered invocation printed the U7H rows, including D1 **3/5**, D2 **4/5**, and control **0/5**.

```text
$ ls docs/evidence/ultra-126/probes/u7h/logs | head -50
control
d1
d2
```

## Verification Limits

Review was confined to the requested evidence-wording question. The full bundle hashes were not independently verified against artifacts; the finding concerns their presentation relative to checker output.
