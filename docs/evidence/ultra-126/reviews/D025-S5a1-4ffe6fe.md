# Review D025-S5a1-4ffe6fe

- **Gate:** D-025 full-scope Terra review, slice S5a1 (`briefs/REVIEW-D025.md`)
- **Reviewed SHA:** `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

## Status

**CHANGES REQUIRED**  
**Blocking findings: yes**  
Reviewed SHA: `4ffe6fed9a04f62b4ddf1380d1dcd38e42d661cb`

## Findings

- `packages/core/src/cli.ts:575` - **critical**: When an approved charter omits `acceptanceCommands`, replay falls back to commands supplied in the agent’s `open` event. Those commands are not named by the approved charter revision, yet can reach `/bin/sh -c`. Remove the fallback for replay, or require the commands to be explicitly incorporated into and approved as part of the charter. Add a test with an omitted charter list and an unlisted open-event command.

- `packages/core/src/cli.ts:385` - **warning**: The disposable-directory check establishes only a temporary-root location and a name prefix; it does not establish that the directory carries the same session ID as the campaign. Consequently, replay can persist into another similarly named session directory. Validate the session binding against trusted session metadata before writing, and test a mismatched session ID.

- `packages/core/src/cli.ts:708` - **warning**: The directory and target checks are path-based and precede the temporary-file creation and rename. A concurrent replacement of the campaign directory after validation can redirect those operations through a symlink. Anchor the write and rename to a securely opened directory handle, or otherwise fail closed if directory identity cannot be maintained across the operation.

## Finding closure

- **F5: not closed** — the open-event fallback at `packages/core/src/cli.ts:575` permits execution of a command absent from the approved charter.
- **F6: not closed** — `packages/core/src/cli.ts:385` lacks session-ID binding, and the path-based write at `packages/core/src/cli.ts:708` remains vulnerable to directory replacement.

## Coverage

- `packages/core/src/cli.ts` — diff and changed functions read in full, including replay and its local helpers.
- `packages/core/test/campaign-cli.test.ts` — diff and changed functions read in full.

## Verification Limits

- `npm run typecheck` — passed.
- `env -u SKILL_SUMMON_SESSION -u CLAUDE_CODE_SESSION_ID npx vitest run packages/core/test/campaign-cli.test.ts` — passed, 13 tests.
- The full test suite was not run, as requested. The directory-replacement race and session mismatch were identified by inspection, not runtime reproduction.
