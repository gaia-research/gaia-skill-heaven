# Terra review U7 Y2B-P6RR at a57bfef

- **Gate:** U7 Terra re-review, slice Y2B-P6RR (D-056)
- **Reviewed SHA:** `a57bfefed0e79eb1332e873f97bebd6f1f5409e2`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `a57bfefed0e79eb1332e873f97bebd6f1f5409e2`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

### Previous findings

- Date, versions, invocation and fixture provenance: **closed** — remain labelled observations.
- Collection provenance and pre-merge timing: **closed** — remain labelled earlier-lead observations.
- PIDs, first calls and Codex version provenance: **not closed** — the rows now cover the PIDs and first calls, but do not say that `codex_version` is in the per-call turn metadata.
- Antigravity and Codex `CLAUDE_CODE_SESSION_ID`: **closed** — both starts are now covered by the rows.

## Findings

- `docs/evidence/ultra-126/PROBE.md:506` - [warning]: Both Codex results place `codex_version` in the per-call turn metadata. The rows print the value but do not establish that provenance or that it applies to both calls. Add that assertion to the rows or label the provenance an observation.
- `docs/evidence/ultra-126/PROBE.md:502` - [warning]: The Pi results claim there is no session key anywhere in either logged call; the rows establish only that `_meta` contains only `progressToken`. Narrow the claim to `_meta`, add a row checking the whole calls, or label the broader claim an observation.
- `docs/evidence/ultra-126/PROBE.md:502` - [warning]: All six results infer `reattached: false` from the resumed status. The rows report `hasCampaign=false UNARMED`, not `reattached: false`; the section itself notes that seeding is an observation. Label the re-attach conclusion as an inference based on that observation, or add rows supporting it.

## Verification Limits

Compared the P6 section and its branch diff with the requested P6 output rows. Did not inspect underlying logs, checker implementation, or other probes.

## Requested command output

```text
61:OK PROBE-P6.md Pi S-fresh r1 — envNames=7, _meta={"progressToken":3}
62:OK PROBE-P6.md Pi S-fresh r2 — envNames=7, _meta={"progressToken":3}
63:OK PROBE-P6.md Pi S-fresh r3 — envNames=7, _meta={"progressToken":3}
64:OK PROBE-P6.md Pi S-resume r1 — envNames=7, _meta={"progressToken":3}
65:OK PROBE-P6.md Pi S-resume r2 — envNames=7, _meta={"progressToken":3}
66:OK PROBE-P6.md Pi S-resume r3 — envNames=7, _meta={"progressToken":3}
67:OK PROBE-P6.md Pi C1-h r1 — -32601 (0 ms)
68:OK PROBE-P6.md Pi C1-h r2 — -32601 (1 ms)
69:OK PROBE-P6.md Pi C1-h r3 — -32601 (1 ms)
70:OK PROBE-P6.md Pi C1-t r1 — -32601 (1 ms)
71:OK PROBE-P6.md Pi C1-t r2 — -32601 (1 ms)
72:OK PROBE-P6.md Pi C1-t r3 — -32601 (1 ms)
73:OK PROBE-P6.md Pi C2-h r1 — cmdJsonExists=false, NONE
74:OK PROBE-P6.md Pi C2-h r2 — cmdJsonExists=false, NONE
75:OK PROBE-P6.md Pi C2-h r3 — cmdJsonExists=false, NONE
76:OK PROBE-P6.md Pi C2-t r1 — cmdJsonExists=false, literal+NONE in pane
77:OK PROBE-P6.md Pi C2-t r2 — cmdJsonExists=false, literal+NONE in pane
78:OK PROBE-P6.md Pi C2-t r3 — cmdJsonExists=false, literal+NONE in pane
79:OK PROBE-P6.md Pi C3-t r1 — operator_decide note=c3-t-r1 ok:true
80:OK PROBE-P6.md Pi C3-t r2 — operator_decide note=c3-t-r2 ok:true
81:OK PROBE-P6.md Pi C3-t r3 — operator_decide note=c3-t-r3 ok:true
82:OK PROBE-P6.md Antigravity S-fresh r1 — cid=fa28a752-eaf9-4125-b39a-8c1e61b8abc8
83:OK PROBE-P6.md Antigravity S-fresh r2 — cid=93219ab1-304a-4845-8eb4-4bb71ac527c6
84:OK PROBE-P6.md Antigravity S-fresh r3 — cid=33e6a1db-eb52-4b91-b95c-2a8fa8076236
85:OK PROBE-P6.md Antigravity S-resume r1 — cid=fa28a752-eaf9-4125-b39a-8c1e61b8abc8
86:OK PROBE-P6.md Antigravity S-resume r2 — cid=93219ab1-304a-4845-8eb4-4bb71ac527c6
87:OK PROBE-P6.md Antigravity S-resume r3 — cid=33e6a1db-eb52-4b91-b95c-2a8fa8076236
88:OK PROBE-P6.md Antigravity C1-h r1 — cancel (1 ms)
89:OK PROBE-P6.md Antigravity C1-h r2 — cancel (1 ms)
90:OK PROBE-P6.md Antigravity C1-h r3 — cancel (1 ms)
91:OK PROBE-P6.md Antigravity C1-t r1 — cancel (1 ms)
92:OK PROBE-P6.md Antigravity C1-t r2 — cancel (5 ms)
93:OK PROBE-P6.md Antigravity C1-t r3 — cancel (1 ms)
94:OK PROBE-P6.md Antigravity C2-h r1 — skill expanded, cmdJsonExists=false, NONE
95:OK PROBE-P6.md Antigravity C2-h r2 — skill expanded, cmdJsonExists=false, NONE
96:OK PROBE-P6.md Antigravity C2-h r3 — skill expanded, cmdJsonExists=false, NONE
97:OK PROBE-P6.md Antigravity C2-t workflow-only r1 — Unknown command: /probe-decide, cmdJsonExists=false
98:OK PROBE-P6.md Antigravity C2-t skill+workflow r1 — > /probe-decide + NONE, cmdJsonExists=false
99:OK PROBE-P6.md Antigravity C2-t skill+workflow r2 — > /probe-decide + NONE, cmdJsonExists=false
100:OK PROBE-P6.md Antigravity C2-t skill+workflow r3 — > /probe-decide + NONE, cmdJsonExists=false
101:OK PROBE-P6.md Antigravity C3-t request-review r1 — prompt+declined, 0 tools/call
102:OK PROBE-P6.md Antigravity C3-t request-review r2 — prompt+declined, 0 tools/call
103:OK PROBE-P6.md Antigravity C3-t request-review r3 — prompt+declined, 0 tools/call
104:OK PROBE-P6.md Antigravity C3-t always-proceed r1 — operator_decide note=c3-t-r1 ok:true
105:OK PROBE-P6.md Antigravity C3-t always-proceed r2 — operator_decide note=c3-t-r2 ok:true
106:OK PROBE-P6.md Antigravity C3-t always-proceed r3 — operator_decide note=c3-t-r3 ok:true
107:OK PROBE-P6.md Codex S-fresh r1 — id=01a1e1a6-8816-7543-abc3-b548b612e3b8, gpt-6-luna/low
108:OK PROBE-P6.md Codex S-fresh r2 — id=01a1e1a7-1439-78d3-b36b-9efb1674ad2d, gpt-6-luna/low
109:OK PROBE-P6.md Codex S-fresh r3 — id=01a1e1a7-ad9c-7d91-8e22-ec14b9e2c2ec, gpt-6-luna/low
110:OK PROBE-P6.md Codex S-resume r1 — id=01a1e1a6-8816-7543-abc3-b548b612e3b8, gpt-6-luna/low
111:OK PROBE-P6.md Codex S-resume r2 — id=01a1e1a7-1439-78d3-b36b-9efb1674ad2d, gpt-6-luna/low
112:OK PROBE-P6.md Codex S-resume r3 — id=01a1e1a7-ad9c-7d91-8e22-ec14b9e2c2ec, gpt-6-luna/low
113:OK PROBE-P6.md Codex C1-h r1 — cancel (4 ms)
114:OK PROBE-P6.md Codex C1-h r2 — cancel (1 ms)
115:OK PROBE-P6.md Codex C1-h r3 — cancel (1 ms)
116:OK PROBE-P6.md Codex C1-t r1 — accept (527 ms)
117:OK PROBE-P6.md Codex C1-t r2 — accept (439 ms)
118:OK PROBE-P6.md Codex C1-t r3 — accept (631 ms)
119:OK PROBE-P6.md Codex C2-h r1 — skillLoaded=true, cmdJsonExists=false
120:OK PROBE-P6.md Codex C2-h r2 — skillLoaded=true, cmdJsonExists=false
121:OK PROBE-P6.md Codex C2-h r3 — skillLoaded=true, cmdJsonExists=false
122:OK PROBE-P6.md Codex C2-t r1 — thread=01a1e1ab-9e6e-7c91-bf0e-441dcde1dbfb, skillLoaded=true
123:OK PROBE-P6.md Codex C2-t r2 — thread=01a1e1ae-cce7-7e00-a638-7da5198c7257, skillLoaded=true
124:OK PROBE-P6.md Codex C2-t r3 — thread=01a1e1ab-dfc2-7493-841d-c28e2ccb737b, skillLoaded=true
125:OK PROBE-P6.md Codex C3-t user r1 — prompt+cancelled, 0 tools/call
126:OK PROBE-P6.md Codex C3-t user r2 — prompt+cancelled, 0 tools/call
127:OK PROBE-P6.md Codex C3-t user r3 — prompt+cancelled, 0 tools/call
128:OK PROBE-P6.md Codex C3-t auto r1 — auto_review, operator_decide note=c3-t-auto-r1
129:OK PROBE-P6.md Codex C3-t auto r2 — auto_review, operator_decide note=c3-t-auto-r2
130:OK PROBE-P6.md Codex C3-t auto r3 — auto_review, operator_decide note=c3-t-auto-r3
177:OK P6-pi-reattach r1 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 68744, resume 69518); first call on each server is campaign status; pids 68744->69518; client pi 1.6.0; CLAUDE_CODE_SESSION_ID null on both; _meta only progressToken; resumed first call status hasCampaign=false UNARMED; requested model in argv openai-codex/gpt-5.6-luna:low (no model field in log); roots 1->2 (meta observation)
178:OK P6-pi-reattach r2 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 69887, resume 70302); first call on each server is campaign status; pids 69887->70302; client pi 1.6.0; CLAUDE_CODE_SESSION_ID null on both; _meta only progressToken; resumed first call status hasCampaign=false UNARMED; requested model in argv openai-codex/gpt-5.6-luna:low (no model field in log); roots 1->2 (meta observation)
179:OK P6-agy-reattach r1 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 72366, resume 72732); first call on each server is campaign status; pids 72366->72732; client antigravity-client v1.0.0 (binary 1.5.14 is a meta observation); conversation_id 11f24b81-7c82-4759-9376-6e18b9c401e8 equal on both calls; resumed first call status hasCampaign=false UNARMED; requested model in argv gemini-4-argon-medium (no model field in log); roots 1->2 (meta observation)
180:OK P6-agy-reattach r2 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 73125, resume 73624); first call on each server is campaign status; pids 73125->73624; client antigravity-client v1.0.0 (binary 1.5.14 is a meta observation); conversation_id 6b0adc3b-fbc5-4b19-a294-068141776c5d equal on both calls; resumed first call status hasCampaign=false UNARMED; requested model in argv gemini-4-argon-medium (no model field in log); roots 1->2 (meta observation)
181:OK P6-codex-reattach r1 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 70541, resume 71020); first call on each server is campaign status; pids 70541->71020; client codex-mcp-client 0.171.0; sessionId == threadId 01a20054-3f5c-7cb0-b2df-7b5eed9d3e19 on both calls and in the resume argv; model gpt-6-luna (turn metadata, both calls), codex_version 0.171.0; resumed first call status hasCampaign=false UNARMED; roots 1->2 (meta observation)
182:OK P6-codex-reattach r2 — CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh 71421, resume 71702); first call on each server is campaign status; pids 71421->71702; client codex-mcp-client 0.171.0; sessionId == threadId 01a20054-ada8-7dc3-b7cf-2f0a5423e901 on both calls and in the resume argv; model gpt-6-luna (turn metadata, both calls), codex_version 0.171.0; resumed first call status hasCampaign=false UNARMED; roots 1->2 (meta observation)
```
