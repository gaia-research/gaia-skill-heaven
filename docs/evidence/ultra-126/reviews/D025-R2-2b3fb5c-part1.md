# Historical review D025-R2-2b3fb5c-part1

- Reviewed SHA: `2b3fb5cd7aa4fff259927155736f43b340338719`
- Reviewer: `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- Runner: `completed` (exit `0`)
- Blocking findings: yes
- Historical run; does not clear the takeover HEAD.

---

## Status
issues_found

## Findings
- `packages/skill-summon/test/campaign-summon-gate-f1.test.ts:484` - [warning]: The live state matrix tests human-led summons only. Charter-excluded summons are tested after simulated compaction and resume, both from EXECUTING, so the requested cross-state exclusion enforcement is not covered. Add excluded-skill assertions for each applicable state with a charter, including terminal states.
- `packages/skill-summon/test/campaign-summon-gate-f1.test.ts:424` - [warning]: The live-state fixture does not assert that incident and stop appends actually transition to their requested states. Since the human-led refusal takes precedence regardless of state, those cases can pass even if seeding fails. Assert the persisted state after each seed operation, and cover the remaining terminal states.

F2 compares all five queue-item fields, including ordered `dependsOn` entries and presence versus absence of optional metadata. The tampering tests exercise those distinctions.

## Verification Limits
The focused F1 and charter-validation tests passed. The full suite and a real harness `/compact` or process-death resume were not run; the reviewed tests simulate those events.

Blocking findings: yes
