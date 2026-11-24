# Review U6-47bdc4c

- **Reviewed SHA:** `47bdc4c9c35a7fdb21477f2948914dafddf49ff4`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Exit code:** 0

> **Provenance note (runner receipt):** Executed via `~/.pi/agent/bin/pi-reviewer --agent reviewer-shared --cwd <worktree> --timeout 10800 --json` (`status: "completed"`, `exit_code: 0`, `agent: "reviewer-shared"`, `model: "openai-codex/gpt-6.1-terra:high"`, `thinking: "high"`, `tools: "read,grep,find,ls,bash"`). Terra's verbatim output follows unchanged below the divider.

---

## Status
issues_found — FAIL

## Findings
- `packages/skill-summon/src/campaign/ops/incident.ts:208` - [warning]: A `no-match` retrieval is treated as an explicit refusal, allowing it to satisfy the incident preparation gate. The same classification can cause `A.report` to emit a `retrieval-refusal` outcome. This turns `noMatch` into both a campaign decision input and a campaign event, contrary to COMMON.md’s INV-U3/K4 restriction. Distinguish an actual retrieval refusal from an ordinary no-match, and do not use no-match to grant preparation or emit a refusal outcome.

## Verification Limits
- HEAD matches the requested SHA. The specified base commit exists and is an ancestor of HEAD, but the local `origin/integration/skill-ultra-126` ref now points to `2dfa8ed1961cec15bd820a3fdc687f8f1a3d6d3f`, not the supplied base SHA.
- The two targeted U6 test files passed: 18 tests. Full suites, typecheck, build determinism, and both session-variable configurations were not run.
- The Round 4 ledger and unscoped-claim removal was inspected, but crash-boundary behavior was not independently fault-injected.
