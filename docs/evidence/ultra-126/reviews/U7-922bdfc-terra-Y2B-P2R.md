# Terra review U7 Y2B-P2R at 922bdfc

- **Gate:** U7 Terra re-review, slice Y2B-P2R (D-056)
- **Reviewed SHA:** `922bdfc25a0683dc2c4580e7e4d1cef83a7b1857`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Verdict: CHANGES REQUIRED**  
**Blocking findings: yes**  
**Reviewed SHA:** `922bdfc25a0683dc2c4580e7e4d1cef83a7b1857`

### Prior findings

- **Setup and bundle claims: not closed.** The bundle rebuild, drift and wrapper claims are now labelled observations, but the new “Backed by rows” statement includes setup claims that the P2 rows do not establish.
- **Full re-folded state claim: closed.** The section now limits digest equality to the reported digest and expressly disclaims equality of the whole state.

## Findings

- `docs/evidence/ultra-126/PROBE.md:374` - [warning]: The “Backed by rows” paragraph claims that the P2 output rows establish the argv flags, model-to-server `toolUseId` joins, and seeded session ID equality. The P2 rows print none of those facts. The resume, continue and fork rows also do not report the claimed post-transition assistant model; only the compact rows do. Add P2 check-output rows covering those claims, or label the unsupported claims as observations rather than row-backed results.

## Verification Limits

This review compared the P2 section and its branch diff with the requested P2 check-record output. Checks were not rerun.

## Command output

`grep -n 'P2' docs/evidence/ultra-126/probes/check-records.out.txt | head -80`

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
138:OK P2-compact r1 — pid 33030 before and after, one server start; boundary manual; status digest equal before/after; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330; post-turn 4 assistant msg(s) all claude-haiku-5-5 | section Date: 2026-11-22 (`2026-11-22T01:56:44Z` – `2026-11-22T02:07:17Z`)
139:OK P2-compact r2 — pid 33724 before and after, one server start; boundary manual; status digest equal before/after; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330; post-turn 5 assistant msg(s) all claude-haiku-5-5
140:OK P2-compact r3 — pid 34404 before and after, one server start; boundary manual; status digest equal before/after; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330; post-turn 4 assistant msg(s) all claude-haiku-5-5
141:OK P2-resume r1 — session ccbabace same; pid 35086->35496; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
142:OK P2-resume r2 — session 50f66302 same; pid 36190->36604; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
143:OK P2-resume r3 — session d64b3ebf same; pid 36894->37431; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
144:OK P2-continue r1 — session ee733232 same; pid 37728->38096; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
145:OK P2-continue r2 — session 598982ef same; pid 38417->38847; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
146:OK P2-continue r3 — session 7a56552f same; pid 39150->39587; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots 1; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
147:OK P2-fork r1 — new session 32063684 (orig e14782f5); pid 39895->40323; first server call status hasCampaign=false UNARMED; roots 1->2; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
148:OK P2-fork r2 — new session dfd3639a (orig 3db4e8e3); pid 40629->41036; first server call status hasCampaign=false UNARMED; roots 1->2; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
149:OK P2-fork r3 — new session 581e9a41 (orig fe841faf); pid 41265->41594; first server call status hasCampaign=false UNARMED; roots 1->2; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
```
