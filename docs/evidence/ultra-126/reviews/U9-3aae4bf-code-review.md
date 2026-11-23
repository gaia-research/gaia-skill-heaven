# Review U9 at 3aae4bf (/code-review, round 8)

- **Gate:** U9 Phase 1 review (D-073: `/code-review` at effort medium replaces Terra, whose pool is consumed)
- **Reviewed:** PR #290, head `3aae4bf207f428c97036445c2a2d0eb35f96e460`, against `integration/skill-ultra-126`
- **Reviewer:** Claude Code `/code-review medium 290`, run by the orchestrator
- **Verdict:** changes required: 4 important, 2 nits
- **Blocking findings:** yes (1 to 4)

## Findings

1. **important: `scripts/proof-check.mjs:1037`, two `next` calls in a row reject the log.** The deferred join bounds a `next` window by the next already-assigned call, so a second unassigned `next` returning the same unit (or none) is not a boundary; both trace entries match the first call and the join throws `matches 2 trace entries`. Likely trigger: the Console queue note tells the agent to call `next` after a compaction or resume. Result: the whole log is rejected and compaction, resume, jit-summon, recover-reopen and lenses are MISSING for a run that did every step. Fix: assign deferred `next` calls in log order, each window bounded by the next campaign call whether assigned or not (or take the earliest unassigned candidate).
2. **important: `scripts/proof-check.mjs:1340`, the person's `/summon` can count as the model's.** Only the last user record before the call is checked; Claude Code logs the `command-name` record and then an `isMeta` expansion, so the last record is the meta one. Only `/summon` is matched, not the plugin-namespaced `/skill-heaven:summon`. Result: a false pass for step 6. Fix: look back to the last genuine person prompt and check every record from there to the call; match any command name ending in `summon`.
3. **important: `scripts/proof-check.mjs:770`, a second session log after a resume gives NOT THE PROOF.** If the resumed log replays earlier records, the same tool_use ids appear in both files; the provenance pass flags each repeat and `readHarness` (:925) throws `repeats tool_use id`. Fix: treat byte-identical repeated records (same uuid and content) across the given logs as one record, before both passes; or say in the runbook when to pass only the newer log.
4. **important (order not confirmed): `scripts/proof-check.mjs:896`, hook output attributed by position.** A context attachment counts as Skill Heaven's only if it follows one of our `hook_success` records; if Claude Code logs all SessionStart `hook_success` records before their contexts, attribution goes wrong both ways (and the `nextRun` bound at :1516 cuts the window). Fix: confirm the order in a real 2.1.330 log and match context to its run by a field the record carries (hookName or toolUseID), not by position.
5. **nit: `test/ultra-proof-gate.test.ts:63`, the gate switches off on text.** `proofComplete()` trusts a sentence in PROOF.md. Fix: require a fixed-form verdict line (ideally in an attached proof-check output).
6. **nit: `test/ultra-proof-gate.test.ts:73`, `on` in `POSITIVE` flags ordinary copy** ("The campaign is on hold"). Fix: drop it or exclude `on hold|pause|track`.
