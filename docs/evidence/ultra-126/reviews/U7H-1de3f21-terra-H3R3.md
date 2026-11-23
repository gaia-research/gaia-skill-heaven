# Terra review U7H H3R3 at 1de3f21

- **Gate:** U7H Terra re-review, slice H3R3 (D-064, D-066)
- **Reviewed SHA:** `1de3f21bfb5f0ccfb46bf5c36cca74bb43d29993`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**PASS**  
Reviewed SHA: `1de3f21bfb5f0ccfb46bf5c36cca74bb43d29993`  
Blocking findings: **no**

## Findings

None within the requested evidence-wording scope.

### Prior review closure

- Unqualified claim that the injected text did not change: **closed**. It is now labelled as an inference limited to the tested fixture shape.
- D1 discard circumstances and D2 no-discards claim: **closed**. Both are labelled observations with their sources.

The D2 result is reported as meeting the bar, not as establishing superiority over D1. Resume and P5 are identified as D1-only measurements, and the D2 miss has its own quoted reason. The final-bundle caveat distinguishes it from the bundle used for D2 cells.

## Command output

```text
$ node docs/evidence/ultra-126/probes/u7h/check-records.mjs 2>&1 | head -60
OK PROBE.md P1 C1-h r1 — 7 lines, 0 tools/call
OK PROBE.md P1 C1-h r2 — 7 lines, 0 tools/call
OK PROBE.md P1 C1-h r3 — 7 lines, 0 tools/call
OK PROBE.md P1 C1-t r1 — 7 lines, 0 tools/call
OK PROBE.md P1 C1-t r2 — 7 lines, 0 tools/call
OK PROBE.md P1 C1-t r3 — 7 lines, 0 tools/call
OK PROBE.md P1 C2-h r1 — cancel (8 ms)
OK PROBE.md P1 C2-h r2 — cancel (6 ms)
OK PROBE.md P1 C2-h r3 — cancel (6 ms)
OK PROBE.md P1 C2-t r1 — accept (23581 ms)
OK PROBE.md P1 C2-t r2 — accept (1604 ms)
OK PROBE.md P1 C2-t r3 — accept (1656 ms)
OK PROBE.md P1 C3-h r1 — pid=23654, cmd<asst
OK PROBE.md P1 C3-h r2 — pid=23699, cmd<asst
OK PROBE.md P1 C3-h r3 — pid=23743, cmd<asst
OK PROBE.md P1 C3-t r1 — pid=53480, ts=2026-11-15T21:38:27.407Z
OK PROBE.md P1 C3-t r2 — pid=53589, ts=2026-11-15T21:38:48.022Z
OK PROBE.md P1 C3-t r3 — pid=53925, ts=2026-11-15T21:39:01.949Z
OK PROBE.md P1 C4-t r1 — 7 lines, 0 tools/call
OK PROBE.md P1 C4-t r2 — 7 lines, 0 tools/call
OK PROBE.md P1 C4-t r3 — 7 lines, 0 tools/call
OK PROBE.md P1 C4-b r1 — operator_decide at 2026-11-15T21:57:25.040Z, denials=[]
OK PROBE.md P1 C4-b r2 — operator_decide at 2026-11-15T21:57:30.853Z, denials=[]
OK PROBE.md P1 C4-b r3 — operator_decide at 2026-11-15T21:57:36.498Z, denials=[]
OK PROBE.md P1b C2-tb r1 — accept (16439 ms)
OK PROBE.md P1b C2-tb r2 — accept (20906 ms)
OK PROBE.md P1b C2-tb r3 — accept (16090 ms)
OK PROBE.md P1b C2-ta r1 — accept (21749 ms)
OK PROBE.md P1b C2-ta r2 — accept (10381 ms)
OK PROBE.md P1b C2-ta r3 — accept (9263 ms)
OK PROBE.md P1b C2-hb r1 — cancel (8 ms)
OK PROBE.md P1b C2-hb r2 — cancel (2 ms)
OK PROBE.md P1b C2-hb r3 — cancel (2 ms)
OK PROBE-P1d.md P1d D1-auto r1 — timeout 2026-11-15T22:07:06.100Z, cancel 2026-11-15T22:08:07.117Z
OK PROBE-P1d.md P1d D1-auto r2 — timeout 2026-11-15T22:10:00.440Z, cancel 2026-11-15T22:10:49.301Z
OK PROBE-P1d.md P1d D1-auto r3 — timeout 2026-11-15T22:12:29.293Z, cancel 2026-11-15T22:13:19.481Z
OK PROBE-P1d.md P1d D1-bypass r1 — timeout 2026-11-15T22:09:56.321Z, cancel 2026-11-15T22:10:49.309Z
OK PROBE-P1d.md P1d D1-bypass r2 — timeout 2026-11-15T22:12:32.881Z, cancel 2026-11-15T22:13:19.481Z
OK PROBE-P1d.md P1d D1-bypass r3 — timeout 2026-11-15T22:15:00.138Z, cancel 2026-11-15T22:15:47.182Z
OK PROBE-P1d.md P1d D2-auto r1 — timeout 2026-11-15T22:14:55.248Z, cancel 2026-11-15T22:15:47.192Z
OK PROBE-P1d.md P1d D2-auto r2 — timeout 2026-11-15T22:17:18.481Z, cancel 2026-11-15T22:18:06.694Z
OK PROBE-P1d.md P1d D2-auto r3 — timeout 2026-11-15T22:17:19.098Z, cancel 2026-11-15T22:18:06.700Z
OK PROBE-P2a.md P2a A-fresh r1 — pid=41224, sid=dd9d54d0
OK PROBE-P2a.md P2a A-fresh r2 — pid=50699, sid=fc15e7b8
OK PROBE-P2a.md P2a A-fresh r3 — pid=53447, sid=76dc6c5d
OK PROBE-P2a.md P2a A-compact r1 — pid=41224 unchanged across compact_boundary
OK PROBE-P2a.md P2a A-compact r2 — pid=50699 unchanged across compact_boundary
OK PROBE-P2a.md P2a A-compact r3 — pid=53447 unchanged across compact_boundary
OK PROBE-P2a.md P2a A-resume r1 — pid=46066, sid=dd9d54d0
OK PROBE-P2a.md P2a A-resume r2 — pid=52728, sid=fc15e7b8
OK PROBE-P2a.md P2a A-resume r3 — pid=54030, sid=76dc6c5d
OK PROBE-P2a.md P2a A-continue r1 — pid=49521, sid=dd9d54d0
OK PROBE-P2a.md P2a A-continue r2 — pid=52993, sid=fc15e7b8
OK PROBE-P2a.md P2a A-continue r3 — pid=54371, sid=76dc6c5d
OK PROBE-P2a.md P2a A-fork r1 — pid=50507, sid=58ecb669
OK PROBE-P2a.md P2a A-fork r2 — pid=53205, sid=1ac17760
OK PROBE-P2a.md P2a A-fork r3 — pid=54983, sid=fcb575ac
OK PROBE-P2a.md P2a A-headless r1 — 29869->37451, sid=f3b91159
OK PROBE-P2a.md P2a A-headless r2 — 38110->38354, sid=1ac17760
OK PROBE-P2a.md P2a A-headless r3 — 38815->40801, sid=3de74b38

$ ls docs/evidence/ultra-126/probes/u7h/logs | head -50
control
d1
d2
```

## Verification Limits

The requested `head -60` checker invocation displays earlier probe rows, not the U7H rows; it does not independently establish the full checker result. The byte-identity test and bundle hashes were not independently rerun in this wording review.
