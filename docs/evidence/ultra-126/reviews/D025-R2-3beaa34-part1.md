# Historical review D025-R2-3beaa34-part1

- Reviewed SHA: `3beaa345bb3890e761e22b94a4da9b07da992cd5`
- Reviewer: `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- Runner: `completed` (exit `0`)
- Blocking findings: yes
- Historical run; does not clear the takeover HEAD.

---

## Status
issues_found

## Findings
- `packages/skill-summon/test/campaign-summon-gate-f1.test.ts:605` - [warning]: The live MCP test omits UNARMED, BLOCKED, and ENDED_WITH_SESSION. The separate all-state loop calls `evaluateSummonGate` directly with synthetic states, so it does not establish that the actual summon path enforces the gate in those states. Add live cases for the missing states, with persisted-state and refusal assertions; account for states where no charter exclusion can yet exist.

F2 compares all five queue-item fields, including ordered `dependsOn` entries and optional-field presence. The F1 live suite exercises both refusals after simulated compaction and dead-PID resume.

## Verification Limits
This was a static review; tests were not run. Compaction and dead-PID resume are simulations, not actual harness lifecycle events.

Blocking findings: yes
