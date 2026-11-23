# Terra review U7 Y2B-P4R at 922bdfc

- **Gate:** U7 Terra re-review, slice Y2B-P4R (D-056)
- **Reviewed SHA:** `922bdfc25a0683dc2c4580e7e4d1cef83a7b1857`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

issues_found

**Reviewed SHA:** `922bdfc25a0683dc2c4580e7e4d1cef83a7b1857`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

### Prior findings

- Tool-listed rates: **closed** — the P4 rows now print availability for every run.
- Summary’s status calls, earlier-run explanation, and hook injection: **closed** — the action and injection rows support the current summary, and the earlier record is marked not rechecked.
- Setup and provenance: **not closed** — some setup claims are labelled observations, but others are asserted as row-backed without corresponding values in the P4 output.

## Findings

- `docs/evidence/ultra-126/PROBE.md:430` — **warning**: The “Backed by rows” paragraph says each value is printed, but the P4 rows do not print the argv flags, assistant model and `toolUseId` joins, seeded session-id equality, or hook context content and 250 ms timing. The with-hook plugin-dir claim at line 427 likewise is not in those rows. Print the corresponding checked values in the P4 rows, or label these claims as observations rather than row-backed facts.

## Command output

`grep -n 'P4' docs/evidence/ultra-126/probes/check-records.out.txt | head -80`

```text
156:OK P4-compact-no-hook r1 — no hook entries; campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330 | section Date: 2026-11-22 (`2026-11-22T01:40:32Z` – `2026-11-22T01:56:44Z`) | P4-compact-no-hook: strict nextFirst **0/5**; nextAfterToolSearchOnly 0/5; campaign tool listed before the prompt 5/5; first tool_use distribution: ToolSearch 4, none 1.
157:OK P4-compact-no-hook r2 — no hook entries; campaign tool listed before prompt=true; actions text; first tool_use none; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
158:OK P4-compact-no-hook r3 — no hook entries; campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
159:OK P4-compact-no-hook r4 — no hook entries; campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
160:OK P4-compact-no-hook r5 — no hook entries; campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
161:OK P4-compact-with-hook r1 — hook injections 1 (SessionStart:compact hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330 | P4-compact-with-hook: strict nextFirst **0/5**; nextAfterToolSearchOnly 0/5; campaign tool listed before the prompt 5/5; first tool_use distribution: ToolSearch 4, none 1.
162:OK P4-compact-with-hook r2 — hook injections 1 (SessionStart:compact hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
163:OK P4-compact-with-hook r3 — hook injections 1 (SessionStart:compact hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
164:OK P4-compact-with-hook r4 — hook injections 1 (SessionStart:compact hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions ToolSearch -> campaign:status -> text; first tool_use ToolSearch; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
165:OK P4-compact-with-hook r5 — hook injections 1 (SessionStart:compact hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions text; first tool_use none; strict nextFirst=false; nextAfterToolSearchOnly=false; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
166:OK P4-resume-no-hook r1 — no hook entries; campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330 | P4-resume-no-hook: strict nextFirst **5/5**; nextAfterToolSearchOnly 5/5; campaign tool listed before the prompt 5/5; first tool_use distribution: campaign:next 5.
167:OK P4-resume-no-hook r2 — no hook entries; campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
168:OK P4-resume-no-hook r3 — no hook entries; campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
169:OK P4-resume-no-hook r4 — no hook entries; campaign tool listed before prompt=true; actions campaign:next -> text -> Bash; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
170:OK P4-resume-no-hook r5 — no hook entries; campaign tool listed before prompt=true; actions campaign:next -> text; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
171:OK P4-resume-with-hook r1 — hook injections 1 (SessionStart:resume hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions campaign:next -> text -> Bash; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330 | P4-resume-with-hook: strict nextFirst **5/5**; nextAfterToolSearchOnly 5/5; campaign tool listed before the prompt 5/5; first tool_use distribution: campaign:next 5.
172:OK P4-resume-with-hook r2 — hook injections 1 (SessionStart:resume hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions campaign:next -> Bash; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
173:OK P4-resume-with-hook r3 — hook injections 1 (SessionStart:resume hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
174:OK P4-resume-with-hook r4 — hook injections 1 (SessionStart:resume hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
175:OK P4-resume-with-hook r5 — hook injections 1 (SessionStart:resume hook_success then context, after transition, before prompt); campaign tool listed before prompt=true; actions campaign:next; first tool_use campaign:next; strict nextFirst=true; nextAfterToolSearchOnly=true; seeded EXECUTING r1 unit q-1-obra/systematic-debugging excluded langgenius/frontend-code-review; pre-transition status UNARMED->EXECUTING; client 2.1.330
```

## Verification Limits

Reviewed the P4 section and its diff against the P4 checker output only; did not inspect raw records or rerun the checker.
