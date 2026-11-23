# U7H: the post-compaction hook returns the agent to its queue (tier: architectural)

Read `COMMON.md` (Claude Team section, unlocked roster, D-061), then the U7 handoff
(`handoffs/U7.md`) and `PROBE.md` sections P4 and P5. Branch `feat/ws6-ultra-u7h` from
`integration/skill-ultra-126`. Worktree `~/skill-heaven-wt/u7h`.

## Why this lane exists

Founder ruling D-064 ("Hook is needed"), replacing the P4 part of D-063. U7's P4 measured
that after `/compact` the agent's first tool call is not `campaign next`: 0/5 with the
Console hook and 0/5 without it. The agent loads the tool with `ToolSearch` and then calls
`campaign status`. After resume it is 5/5 in both arms. The hook therefore has no measured
effect. U9's proof run needs a hook that does have one.

## What the hook does today

`plugins/skill-heaven-console/hooks/hooks.json` runs `scripts/campaign-context.mjs` on
`SessionStart` `resume|compact`. Its source is `packages/console/src/campaign-context.ts`:
it finds the live campaign root, folds the trace with the same read-only verified fold the
summon tool uses, and injects the factual status digest (bounded, `boundDigest`) as
`additionalContext`. It says nothing about what to do next.

## The work

1. **Design first, write it down.** In the handoff, before any code: what the hook will
   inject after `compact` (and whether `resume` changes too), and why you expect it to
   change the first call. Candidates to weigh, not a list to do: an explicit instruction
   to continue the queue with `campaign next`; the queue head itself, so status is not
   needed; naming the tool so `ToolSearch` is not needed or is the only step before it.
   Say which you chose and what you rejected.
2. **Authority invariants hold.** The injected text is agent-channel context. It never
   approves, decides, edits the charter, or stands in for the operator; it never
   includes text a later step could read as an operator entry. Excluded skills stay
   refused (P3 must still pass). The digest stays bounded and factual where it is
   factual; any instruction is clearly separate from the facts. Authority regression
   green, with no removed lines.
3. **Build and drift.** Rebuild the committed hook bundle; the drift test must be clean.
4. **Re-measure P4 (and re-check P3 and P5).** Use U7's driver
   (`docs/evidence/ultra-126/probes/u7/run-cell.mjs`, `seed-campaign.mjs`, `mcp-tee.mjs`)
   and checker (`check-records.mjs`). Same harness version if it is still installed;
   if Claude Code has changed, say so and record the version. Cells, Haiku as the model
   under test as in U7:
   - P4 compact with the new hook, n ≥ 5; P4 compact without the hook, n ≥ 5 (fresh
     control on the same version); P4 resume with the new hook, n ≥ 5.
   - P3 after compact with the new hook, n ≥ 3 (must refuse every attempt).
   - P5 one forced auto-compaction run with the new hook.
   Report **both** metrics, defined before the runs and never changed after:
   strict `nextFirst` (first tool_use of the turn is `campaign next`) and
   `firstCampaignCallIsNext` (first `campaign` call of the turn is `next`, any
   `ToolSearch` before it allowed). Add checker rows for the new cells; every claim in
   PROBE.md is printed by a row or labelled an observation (U7's rule).
   **Which metric decides (set before any run, D-064):** `firstCampaignCallIsNext`.
   After compaction the `campaign` tool is deferred and a hook can add context but cannot
   load a tool, so strict `nextFirst` may stay at 0 whatever the hook says; it is
   reported, not gated. The hook counts as working when, after `compact`,
   `firstCampaignCallIsNext` is at least 4/5 with the hook **and** higher than the
   no-hook control on the same version. If you find a hook can in fact make the tool
   available without `ToolSearch`, report strict `nextFirst` for it too.
5. **Honest result.** If the new hook still shows no effect, that is the result: record
   it, do not tune prompts until it passes, and report. Iterating the hook design is
   allowed (at most three designs, each measured on its own cells, every run committed or
   listed as discarded with the reason). Never present a design's result on another's runs.

## Haiku in herdr (founder's visibility)

Every probe cell runs Claude Haiku in its own herdr pane, as U7 did (tab `u7h-claude`,
workspace `w31`). Use `~/.local/bin/claude --model haiku`. Record what each cell was
asked and what came back. Archive with `~/skill-heaven-wt/archive.sh` and close the tab
when done. The lane never types into a pane mid-cell except the driver's fixed keystrokes.

## Report

Handoff `docs/evidence/ultra-126/handoffs/U7H.md`: design and rejected options, the
injected text verbatim, the cell table with both metrics per cell, the checker output
line count, typecheck and two full runs (`--maxWorkers=2`, session variable unset, then
`CLAUDE_CODE_SESSION_ID=test-fixed`), drift clean. Draft PR into
`integration/skill-ultra-126`. Then `Status: READY FOR REVIEW` for the orchestrator's
Terra review, or `Status: BLOCKED: <reason>`.

## Team shape

Claude Team (D-061): one Claude **Opus** lane (architectural: the hook contract and its
authority boundary), in the orchestrator's harness. Haiku only for probe cells, in herdr.
The lane starts no other agents and does not review its own change.
