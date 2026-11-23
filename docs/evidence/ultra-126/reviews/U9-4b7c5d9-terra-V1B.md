# Terra review U9 V1B at 4b7c5d9

- **Gate:** U9 Phase 1 Terra re-review, slice V1B
- **Reviewed SHA:** `4b7c5d902d6ad131432c06b6495304f5d92211b4`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**Reviewed SHA:** `4b7c5d902d6ad131432c06b6495304f5d92211b4`  
**Verdict:** CHANGES REQUIRED  
**Blocking findings:** yes

## Findings

- `scripts/proof-check.mjs:907` — **warning**: Recover/reopen checks the decision, unit state and count, but does not require an explanation for the decision. A report with those fields alone satisfies the “explained recover or reopen” step. Require and report evidence of the explanation before passing it.

- `scripts/proof-check.mjs:688` — **warning**: Lens coverage accepts any string as a status, including an empty or unrecognized value; `absentText` then reports “no lens absent” unless the string starts with `absent`. The execution report also prints publication state without reporting whether the execution lens was absent. Validate statuses against the applicable schema and explicitly report absent lenses at every stage, including execution.

- `scripts/proof-check.mjs:980` — **warning**: Hook evidence can be taken from up to three positions *before* the marker, and the digest and queue note need not belong to the same hook run. Earlier or unrelated hook evidence can therefore satisfy survival after a marker. Associate the required hook, digest and note with the particular marker and require them in the prescribed post-marker window.

- `scripts/proof-check.mjs:756` — **warning**: `manifest` requires the existence of an open and a recon, but not `open.seq < recon.seq`; approval likewise depends on their existence rather than the enforced ordering. Thus downstream steps can be marked satisfied even when the prerequisite ordering is not established. Gate the proposal and approval chain on the ordered open–recon–proposal sequence.

## Prior V1 findings in this slice

- **`:689` provenance:** **Not closed.** `check` scans harness flags only if `readHarness` returns successfully. If reading fails after encountering operator evidence, the result cannot classify that evidence as NOT THE PROOF; log-dependent steps instead become MISSING. Preserve and classify safely readable operator evidence even when the log is rejected.
- **`:509`/`:489` jit-summon:** **Not closed.** The manifest path checks that a prior unit and a named manifest gap exist, but does not join that gap to the handed-out unit or establish that it triggered this summon. Require that association rather than inferring it from proximity.
- **`:539` recover/reopen:** **Not closed** — explanation remains unchecked, as above.
- **`:640` lenses:** **Not closed** — status validation and execution-stage absence reporting remain insufficient, as above.
- **`:601` compaction/resume:** **Not closed** — ordered continuation is checked, but hook evidence can precede or be unrelated to the marker, as above.

`render` displays the evaluated statuses and reasons, and the verdict-to-exit-code mapping is consistent: NOT THE PROOF → 2, incomplete → 1, complete → 0.

## Command output

```text
$ npx vitest run --maxWorkers=2 test/proof-check.test.ts 2>&1 | tail -5
 Test Files  1 passed (1)
      Tests  51 passed (51)
   Start at  18:21:19
   Duration  64.97s (tests 99%, transform 1%)
```

## Verification Limits

Review was restricted to the requested slice and supplied review/handoff. Helper implementations before line 684 were not inspected; findings involving their outputs are based on how the slice consumes those outputs. No adversarial fixtures were added or run.
