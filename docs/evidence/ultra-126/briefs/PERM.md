# PERM: the plugin commands pre-approve the summon tools under both install names (tier: mechanical)

Read `COMMON.md` (Claude Team section), then this brief. Branch `fix/ws6-ultra-perm` from
`integration/skill-ultra-126`. Worktree `~/skill-heaven-wt/perm`.

## Why (founder ruling D-068)

`plugins/skill-heaven/commands/{summon,skill-heaven,skill-hell,skill-ultra}.md` list
`mcp__skill-summon__summon` (and, for `skill-ultra`, `mcp__skill-summon__campaign`) in
`allowed-tools`. That is the tool name when the `claude-zero` launcher starts the bundled
server. A marketplace install names the same tools
`mcp__plugin_skill-heaven_skill-summon__summon` and `…__campaign` (U9 smoke, 2026-11-23;
`plugins/skill-heaven-console/hooks/model.ts` already recognises both). So after a
marketplace install the pre-approval never matches and every call prompts. The founder
approved correcting the names before the U9 proof run.

## The change

1. In each of the four commands, list **both** names for each tool it already pre-approves.
   Add no tool a command does not already list (`skill-zero.md` stays `Bash(node:*)` only).
   If the command files are generated (check `render-ladder.mjs` and any build step), change
   the source and regenerate; never hand-edit generated output.
2. Tests: pin that each command lists both names for exactly the tools it listed before, and
   no others. Update existing tests that assert the old single name (`test/plugin-command.test.ts`
   and any other); never delete an assertion without replacing it. Authority regression green,
   no removed lines.
3. Docs that state the pre-approved name (`docs/RELEASE-ACCEPTANCE.md`, `docs/CONTROL-PLANE.md`
   if it lists command permissions): say both names and when each applies. Do not touch
   `docs/evidence/**`.
4. Smoke, Claude Haiku in a herdr pane for the founder's visibility (COMMON.md: a plain shell
   pane in a new tab `perm-claude` in workspace `w31`, then `~/.local/bin/claude --model haiku`
   typed with `herdr pane send-text`; never `dispatch.sh ... -- ~/.local/bin/claude`). Install
   the plugin from this branch into a throwaway `CLAUDE_CONFIG_DIR` the same way
   `docs/evidence/ultra-126/PROOF-RUNBOOK.md` does (on the integration branch once U9 lands;
   until then follow U9's branch copy read-only). If the throwaway config is logged out and
   you cannot log in without copying credentials, do not copy them: report the smoke as not
   run, with the reason. If it runs: invoke `/summon` with a fixed query and record whether a
   permission prompt appears for the summon tool, with the pane capture as evidence (text, in
   the handoff; no screenshots). Archive with `~/skill-heaven-wt/archive.sh` and close the tab.

## Report

Handoff `docs/evidence/ultra-126/handoffs/PERM.md`: files changed, the before/after
`allowed-tools` lines, test and doc changes, the smoke (or why not), typecheck, two full runs
(`--maxWorkers=2`, session variable unset, then `CLAUDE_CODE_SESSION_ID=test-fixed`), builds
with no drift. Draft PR into `integration/skill-ultra-126`. Then `Status: READY FOR REVIEW`
or `Status: BLOCKED: <reason>`.

## Team shape

Claude Team (D-061): one Claude **Sonnet** lane. Haiku only for the smoke, in herdr. The lane
starts no other agents and does not review its own change.
