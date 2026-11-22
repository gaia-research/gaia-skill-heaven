# Review — D025-R2 at 08ae169 (round 2)

- **Reviewed:** PR #282, head `08ae16923d53345d7d3561ec025e7c583de8babb`, against `integration/skill-ultra-126`
- **Reviewer:** the orchestrator (Claude Opus 5.5) through Claude Code `/code-review`, effort medium, founder ruling D-053 (Claude Team)
- **Verdict:** changes required — findings 2 (second half), 3 and 4 block; findings 1 and 2 (first half) were already ruled in round 1
- **Method (as reported):** whole PR diff (~574 KB), TypeScript in `packages/core` and `packages/skill-summon`, the CLI, the plugin command doc and `render-ladder.mjs`; the rebuilt bundle checked only for the moved gate code. No CLAUDE.md violations found.

## Findings

1. **important (ruled, no change) — `packages/core/src/campaign/engine.ts` (~230), also `ops/report.ts`, CLI replay.** Charters approved before this PR have no `acceptanceCommands`; with the fallback removed every verify is refused, and a trace holding a verify accepted under the old fallback no longer replays. *Orchestrator ruling (round 1, finding 4): no campaign has run outside the integration branch; pre-PR charters and traces are deliberately unsupported and recorded as such in the handoff.*
2. **important — `packages/core/src/campaign/session-link.ts` (~352).** Replay is refused forever when seq-0 `open` has no `sessionId`. (a) Legacy opens: ruled as above. (b) **Current code:** the store also omits `sessionId` when `session.json` is missing or malformed at open (`readSessionManifestIdIfPresent` returns undefined), while the load-time repair still writes `session-binding.json`, so the campaign looks bound but can never pass, and the reason given is the generic "trace seq 0 is not an accepted open for this session".
3. **important — `packages/core/src/cli.ts` (~597).** When the session link fails, `--campaign-replay-receipts` prints `valid: true`, exits 0 and counts every receipt as `unchanged` although nothing ran; scripts checking the exit code or `valid` read a refusal as success.
4. **important — `packages/skill-summon/src/campaign/store.ts` (~948).** `open` throws on an unreadable session manifest: `readSessionManifestIdIfPresent` rethrows non-ENOENT errors before the append and `assertConfinedPath` throws; the person cannot start a campaign and gets an uncaught exception.
5. **nit — `packages/skill-summon/src/campaign/operator.ts` (~325).** Amended acceptance commands from the elicitation form are split on newlines and kept untrimmed while matching is exact; leading spaces make a command that never matches, and multi-line commands cannot be entered.
6. **nit — `packages/core/src/cli.ts` (~530).** Every refused verify not in `approvedCharter?.acceptanceCommands ?? []` is reported as "not authorized by the applicable approved charter revision", including refusals for an unapproved or non-EXECUTING state where no approved charter existed.
7. **nit — `plugins/skill-heaven/scripts/render-ladder.mjs` (~659).** Concise `/skill-ultra stop` says stop is not wired yet still prints `operator channel: mcp-elicitation`.
