# Terra review U9 V2R at 4b7c5d9

- **Gate:** U9 Phase 1 Terra re-review, slice V2R
- **Reviewed SHA:** `4b7c5d902d6ad131432c06b6495304f5d92211b4`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `4b7c5d902d6ad131432c06b6495304f5d92211b4`

## Status

**CHANGES REQUIRED**  
Blocking findings: **yes**

### Previous review

- **Copy-gate wording and negation gaps: not closed.** The detector is broader and the allowlist adds review coverage, but differently worded claims can still bypass both.
- **Inherited real HOME: closed.** Checker subprocesses receive disposable `HOME` and `TMPDIR` values.

## Findings

- `test/ultra-proof-gate.test.ts:32` — **warning**: The allowlist only captures lines containing the literal word `controller`, while the detector recognizes a finite set of subject/predicate forms. For example, a new line saying “The campaign orchestrator is operational” bypasses both, even without PROOF.md. Thus the gate cannot guarantee that *any* built claim fails. Expand the reviewed-copy boundary to cover relevant Ultra/campaign copy regardless of the word “controller,” and add adversarial tests for alternate subjects and predicates.
- `test/ultra-proof-gate.test.ts:188` — **warning**: The supposed exact comparison uses membership rather than array equality, so duplicating an already allowlisted line on the same surface passes. Compare the sorted arrays directly, preserving multiplicity.
- `test/ultra-controller-copy.txt:32` — **warning**: The allowlist includes “Shipped. Controller” for historical Ultra #111. It appears to describe the earlier controller rather than the #126 campaign controller, but the line itself is a shipping claim and the detector does not flag it. Explicitly distinguish the historical controller in the copy and allowlist so it cannot be mistaken for the campaign controller.

## Answers

1. **Yes.** Each of the 13 §8 steps has a missing-step case asserting JSON `MISSING`, text `MISSING`, and exit 1. The failure-event case additionally asserts that only `recover-reopen` is missing.
2. Tests reject multiplexed and opt-in entries together without a valid approval, multiplexed entries with a later valid approval, and an opt-in entry alongside a valid approval. They also reject an entry without terminal elicitation provenance.
3. The detector runs on allowlisted lines as well as full scanned surfaces. New or reworded lines containing `controller` normally fail the allowlist comparison, subject to the duplicate-line exception above; other wording can slip through. The scan includes root and top-level docs, package and plugin READMEs, site product copy and TS/TSX source, plugin command and skill Markdown, the ladder renderer, and the proof runbook. This includes the listed Phase 3 surfaces and Ultra skill and command text.
4. Fixtures use disposable directories and cleanup; checker subprocesses use disposable home and temp directories. No network use is evident, though network access is not explicitly blocked.

## Verification Limits

The allowlist was reviewed from its listed lines; surrounding evidence for every historical claim was not independently inspected under this question’s scope.

Command:

```text
npx vitest run --maxWorkers=2 test/proof-check.test.ts test/ultra-proof-gate.test.ts 2>&1 | tail -5

 Test Files  2 passed (2)
      Tests  59 passed (59)
   Start at  18:22:59
   Duration  44.37s (tests 99%, transform 1%)
```
