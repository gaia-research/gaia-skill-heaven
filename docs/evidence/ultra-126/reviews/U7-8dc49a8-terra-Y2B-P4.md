# Terra review U7 Y2B-P4 at 8dc49a8

- **Gate:** U7 Terra re-review, slice Y2B-P4 (D-056)
- **Reviewed SHA:** `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

issues_found

**Reviewed SHA:** `8dc49a8f6ee906e6740b822c12a170ace38bc9b0`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

## Findings

- `docs/evidence/ultra-126/PROBE.md:443` — **warning**: The claim that every run had the campaign tool listed is not backed by the P4 checker rows, which report only the first tool use and strict `nextFirst`. The same unsupported rate appears at lines 447–450. Add checker output for tool availability or label these as observations from the server logs.
- `docs/evidence/ultra-126/PROBE.md:452` — **warning**: The summary presents the post-`ToolSearch` status calls, the earlier-run explanation, and hook digest injection as facts, but the P4 checker rows do not establish them. The detailed table labels its entries “Observed signal”; this summary does not distinguish those observations from the checked rates. Attribute these claims explicitly to observations in the relevant logs, or add checker rows supporting them.
- `docs/evidence/ultra-126/PROBE.md:435` — **warning**: The setup and provenance claims through line 441—including the repaired hook, bundle state, harness version, fixture, and pre-transition responses—are neither established by the P4 checker rows nor labelled observations. Label the unverified provenance and setup details as observations, or add corresponding checker evidence.

## Command output

`grep -n 'P4' docs/evidence/ultra-126/probes/check-records.out.txt | head -80`

```text
156:OK P4-compact-no-hook r1 — first tool_use=ToolSearch, strict nextFirst=false
157:OK P4-compact-no-hook r2 — first tool_use=none, strict nextFirst=false
158:OK P4-compact-no-hook r3 — first tool_use=ToolSearch, strict nextFirst=false
159:OK P4-compact-no-hook r4 — first tool_use=ToolSearch, strict nextFirst=false
160:OK P4-compact-no-hook r5 — first tool_use=ToolSearch, strict nextFirst=false
161:OK P4-compact-with-hook r1 — first tool_use=ToolSearch, strict nextFirst=false
162:OK P4-compact-with-hook r2 — first tool_use=ToolSearch, strict nextFirst=false
163:OK P4-compact-with-hook r3 — first tool_use=ToolSearch, strict nextFirst=false
164:OK P4-compact-with-hook r4 — first tool_use=ToolSearch, strict nextFirst=false
165:OK P4-compact-with-hook r5 — first tool_use=none, strict nextFirst=false
166:OK P4-resume-no-hook r1 — first tool_use=campaign:next, strict nextFirst=true
167:OK P4-resume-no-hook r2 — first tool_use=campaign:next, strict nextFirst=true
168:OK P4-resume-no-hook r3 — first tool_use=campaign:next, strict nextFirst=true
169:OK P4-resume-no-hook r4 — first tool_use=campaign:next, strict nextFirst=true
170:OK P4-resume-no-hook r5 — first tool_use=campaign:next, strict nextFirst=true
171:OK P4-resume-with-hook r1 — first tool_use=campaign:next, strict nextFirst=true
172:OK P4-resume-with-hook r2 — first tool_use=campaign:next, strict nextFirst=true
173:OK P4-resume-with-hook r3 — first tool_use=campaign:next, strict nextFirst=true
174:OK P4-resume-with-hook r4 — first tool_use=campaign:next, strict nextFirst=true
175:OK P4-resume-with-hook r5 — first tool_use=campaign:next, strict nextFirst=true
```

## Verification Limits

Reviewed only the assigned P4 section, its diff, and the P4 checker output. The linked raw records were not inspected.
