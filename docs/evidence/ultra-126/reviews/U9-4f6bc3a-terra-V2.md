# Terra review U9 V2 at 4f6bc3a

- **Gate:** U9 Phase 1 Terra review, slice V2
- **Reviewed SHA:** `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`

## Status

**CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `test/ultra-proof-gate.test.ts:30` — **warning**: The copy gate cannot fail for every differently worded built claim. For example, “The campaign controller works” and “The campaign controller is operational” do not match its patterns. The negation filter can also suppress a positive claim if an unrelated negation appears earlier on the line. Use a more constrained, auditable copy policy or broaden the detector and add adversarial wording and negation tests.
- `test/proof-check.test.ts:181` — **warning**: Checker subprocesses inherit the real environment, including `HOME`; the checker calls `homedir()`. The tests therefore are not fully isolated from the real home directory. Pass a controlled environment with `HOME` set to a disposable directory, including for child processes.

## Answers and verification limits

1. **Yes, for the tested case:** removing the failure event must produce `MISSING` for `recover-reopen` and exit 1. Only **some** of the 13 steps have missing-step cases: `recover-reopen`, `jit-summon`, `compaction`, and `resume`.
2. A multiplexed **and** opt-in entry is rejected without another valid approval; a multiplexed entry is rejected even with a later valid approval. An entry without elicitation provenance is rejected. Opt-in alone, particularly alongside a valid entry, is not separately tested.
3. The gate scans root and top-level docs, package and plugin READMEs, site product copy and TS/TSX source, plugin command and skill Markdown, the ladder renderer, and the proof runbook. These include the listed Phase 3 surfaces, including Ultra skill and command text. Its claim matching has the gaps noted above.
4. Synthetic sessions and logs are created in temporary directories and cleaned after each test. No network use is evident in the tests, but network access is not explicitly blocked. The inherited home environment prevents calling the suite fully hermetic.

Command output:

```text
 Test Files  2 passed (2)
      Tests  15 passed (15)
   Start at  17:45:06
   Duration  10.08s (tests 96%, transform 3%)
```
