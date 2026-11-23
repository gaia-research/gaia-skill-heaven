# Terra review PERM P1 at ea53e2b

- **Gate:** PERM Terra review, slice P1 (D-068)
- **Reviewed SHA:** `ea53e2b1d7e173112f313ba84ab93c4469c23886`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**PASS** — Reviewed SHA `ea53e2b1d7e173112f313ba84ab93c4469c23886`  
**Blocking findings: no**

## Findings

None.

- Each changed command retains its previous grants and adds only the marketplace name for each previously listed MCP tool. No new tool or wildcard was added; `skill-zero.md` is unchanged.
- The marketplace names match the declared plugin and server names and the existing console matcher.
- The tests pin the exact grants for each command, including both install names, and reject extra grants. No assertions were removed or weakened.
- The documentation describes the two naming routes consistently. The handoff explicitly says the Haiku smoke was not run and explains the fresh-config login constraint.

## Command output

`git diff --stat origin/integration/skill-ultra-126...HEAD`:

```text
 docs/RELEASE-ACCEPTANCE.md                    | 11 +++--
 docs/evidence/ultra-126/handoffs/PERM.md      | 70 +++++++++++++++++++++++++++
 plugins/skill-heaven/commands/skill-heaven.md |  2 +-
 plugins/skill-heaven/commands/skill-hell.md   |  2 +-
 plugins/skill-heaven/commands/skill-ultra.md  |  2 +-
 plugins/skill-heaven/commands/summon.md       |  2 +-
 test/plugin-command.test.ts                   | 23 ++++++++-
 7 files changed, 103 insertions(+), 9 deletions(-)
```

`npx vitest run --maxWorkers=2 test/plugin-command.test.ts test/authority-regression.test.ts 2>&1 | tail -5`:

```text
 Test Files  2 passed (2)
      Tests  183 passed (183)
   Start at  18:25:23
   Duration  1.30s (tests 56%, transform 36%, import 8%, setup 1%)
```

## Verification Limits

The live Haiku permission-prompt smoke was not run in this review; the handoff records it as pending.
