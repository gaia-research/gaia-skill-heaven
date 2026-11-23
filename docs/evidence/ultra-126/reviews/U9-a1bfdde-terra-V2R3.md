# Terra review U9 V2R3 at a1bfdde

- **Gate:** U9 Phase 1 Terra re-review, slice V2R3
- **Reviewed SHA:** `a1bfdde14507675f6c99734fe953f49e6e928ee5`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `a1bfdde14507675f6c99734fe953f49e6e928ee5`  
Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Previous review

- **Alternate wording bypass: not closed.** The boundary and detector are broader, but a claim can still bypass both.
- **Duplicate allowlisted lines: closed.** The comparison preserves multiplicity.
- **Historical shipping claim: closed.** The line now distinguishes the shipped #111 controller from the provisioned #126 controller.

## Findings

- `test/ultra-proof-gate.test.ts:32` — **warning**: The gate does not catch every new or reworded claim on a scanned surface. For example, “The orchestrator is fully functional” contains none of the allowlist keywords, and `functional` is not a detector predicate. It can therefore pass without PROOF.md. Expand the reviewed-copy boundary beyond keyword-bearing lines—for example, review complete designated copy sections—and add adversarial cases for alternate names and predicates. The current comparison also trims lines, so whitespace-only changes are not detected.
- `test/ultra-controller-copy.txt:481` — **warning**: The allowlist includes site copy saying Skill Ultra decomposed a task and merged orchestration into a PR. These are apparent controller-work claims; the isolated lines do not establish whether they are labelled demonstrations. Make their fixture status explicit in the reviewed copy and ensure the gate reviews that context, rather than allowing operational-looking claims solely as isolated lines.

## Answers

0. **D-070:** Yes. A complete synthetic proof passes with operator-looking text in Read, Grep, Bash, assistant/user text and another plugin’s hooks; corresponding campaign-result and Console-hook cases fail. A separate case covers a summon result through the shared result path only indirectly; the same-text negative case explicitly uses campaign results.
1. **All 13 §8 steps** have missing-step cases asserting JSON and printed `MISSING` and exit 1. One case also verifies that the omitted failure is the *only* missing step.
2. Tests reject multiplexed and opt-in entries, including alongside valid entries, and reject an entry lacking terminal elicitation provenance.
3. The detector runs both over allowlisted lines and complete scanned files. The gate covers the listed Phase 3 documents, Ultra command and skill text, plus root/top-level docs, package and plugin READMEs, site TS/TSX, other skill and command Markdown, the ladder renderer and runbook. It catches changes to keyword-bearing trimmed lines with multiplicity, but not every possible claim as described above. The allowlist explicitly says the **historical #111** controller shipped (`test/ultra-controller-copy.txt:73`), not the #126 controller. The site claims noted above warrant clarification.
4. Fixtures and checker subprocess HOME/TMPDIR use disposable directories cleaned after each test. No network use is evident, although network access is not explicitly disabled.

## Verification Limits

Historical claim evidence and surrounding site-copy context were not independently inspected, in keeping with the requested scope. No network-isolation test was run.

## Command output

```text
npx vitest run --maxWorkers=2 test/proof-check.test.ts test/ultra-proof-gate.test.ts 2>&1 | tail -5

 Test Files  2 passed (2)
      Tests  84 passed (84)
   Start at  19:36:33
   Duration  62.12s (tests 99%, transform 1%)
```
