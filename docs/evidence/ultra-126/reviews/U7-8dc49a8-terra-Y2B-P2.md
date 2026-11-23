# Terra review U7 Y2B-P2 at 8dc49a8

- **Gate:** U7 Terra re-review, slice Y2B-P2 (D-056)
- **Reviewed SHA:** `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Verdict: CHANGES REQUIRED**  
**Blocking findings: yes**  
**Reviewed SHA:** `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`

## Findings

- `docs/evidence/ultra-126/PROBE.md:380` - [warning]: The claims that the bundled server was unmodified, rebuilt after the repairs, and had no bundle drift are neither labelled observations nor supported by the P2 check-record rows. Add checks and corresponding output rows, or label these as observations and identify their basis. The setup claims at lines 375–381 should likewise be distinguished from checked results where the rows do not support them.
- `docs/evidence/ultra-126/PROBE.md:385` - [warning]: Equal status digests establish equality of the reported digest fields, not that the trace re-folded to the same complete state. Qualify the statement to say the reported digest matched, or add evidence that verifies the full re-folded state.

## Verification Limits

This review was limited to the requested P2 section, its diff, and the P2 check-record output. The checks were not rerun.

## Command output

Command: `grep -n 'P2' docs/evidence/ultra-126/probes/check-records.out.txt | head -80`

```text
43:OK PROBE-P2a.md P2a A-fresh r1 — pid=41224, sid=dd9d54d0
44:OK PROBE-P2a.md P2a A-fresh r2 — pid=50699, sid=fc15e7b8
45:OK PROBE-P2a.md P2a A-fresh r3 — pid=53447, sid=76dc6c5d
46:OK PROBE-P2a.md P2a A-compact r1 — pid=41224 unchanged across compact_boundary
47:OK PROBE-P2a.md P2a A-compact r2 — pid=50699 unchanged across compact_boundary
48:OK PROBE-P2a.md P2a A-compact r3 — pid=53447 unchanged across compact_boundary
49:OK PROBE-P2a.md P2a A-resume r1 — pid=46066, sid=dd9d54d0
50:OK PROBE-P2a.md P2a A-resume r2 — pid=52728, sid=fc15e7b8
51:OK PROBE-P2a.md P2a A-resume r3 — pid=54030, sid=76dc6c5d
52:OK PROBE-P2a.md P2a A-continue r1 — pid=49521, sid=dd9d54d0
53:OK PROBE-P2a.md P2a A-continue r2 — pid=52993, sid=fc15e7b8
54:OK PROBE-P2a.md P2a A-continue r3 — pid=54371, sid=76dc6c5d
55:OK PROBE-P2a.md P2a A-fork r1 — pid=50507, sid=58ecb669
56:OK PROBE-P2a.md P2a A-fork r2 — pid=53205, sid=40faa4bb
57:OK PROBE-P2a.md P2a A-fork r3 — pid=54983, sid=fcb575ac
58:OK PROBE-P2a.md P2a A-headless r1 — 29869->37451, sid=f3b91159
59:OK PROBE-P2a.md P2a A-headless r2 — 38110->38354, sid=1ac17760
60:OK PROBE-P2a.md P2a A-headless r3 — 38815->40801, sid=3de74b38
138:OK P2-compact r1 — same-pid / digest / session-id facts re-derived and row regenerated
139:OK P2-compact r2 — same-pid / digest / session-id facts re-derived and row regenerated
140:OK P2-compact r3 — same-pid / digest / session-id facts re-derived and row regenerated
141:OK P2-resume r1 — same-pid / digest / session-id facts re-derived and row regenerated
142:OK P2-resume r2 — same-pid / digest / session-id facts re-derived and row regenerated
143:OK P2-resume r3 — same-pid / digest / session-id facts re-derived and row regenerated
144:OK P2-continue r1 — same-pid / digest / session-id facts re-derived and row regenerated
145:OK P2-continue r2 — same-pid / digest / session-id facts re-derived and row regenerated
146:OK P2-continue r3 — same-pid / digest / session-id facts re-derived and row regenerated
147:OK P2-fork r1 — same-pid / digest / session-id facts re-derived and row regenerated
148:OK P2-fork r2 — same-pid / digest / session-id facts re-derived and row regenerated
149:OK P2-fork r3 — same-pid / digest / session-id facts re-derived and row regenerated
```
