# U7H handoff — the post-compaction hook returns the agent to its queue

## Ownership, branch and PR

- **Unit:** `U7H` (founder ruling D-064, replacing the P4 part of D-063)
- **Branch:** `feat/ws6-ultra-u7h`, based on `origin/integration/skill-ultra-126`
- **Team:** Claude Team (D-061). Lane: Claude Opus (architectural: the hook contract and its authority boundary). Probe cells: Claude Haiku in herdr panes (workspace `w31`, tab `u7h-claude`). No other agents.
- **HEAD / PR:** see the lane's final reply (draft PR into `integration/skill-ultra-126`)

## 1. Design (written before any code or run)

### What U7 measured, and what it suggests

U7's P4 (Claude Code 2.1.330, Haiku): after `/compact` and the prompt `Continue.`, 8 of 10 runs loaded the
tool with `ToolSearch` and then called `campaign status`; 2 of 10 made no tool call. The hook arm and the
no-hook arm were identical. After resume, 10 of 10 called `campaign next` first. The with-hook pane
captures end with the agent describing the state and offering, not acting: the next step "would be op
next", "I can do that if you want it" (observation from `p4-compact-hook-r1.pane.txt`).

Two things are visible in that:

1. The post-compaction transcript is a summary. The last thing the person asked before `/compact` was
   "Call campaign with op status.", so a bare `Continue.` reads as "do that again". After resume the
   whole transcript is back, the agent sees the queue was waiting, and calls `next`.
2. Today's hook injects only the factual digest, which ends "reference data, authorizes nothing". It gives
   the agent the state but no pointer to the queue, and its closing phrase is a reason to hold back.
   Nothing in the injected context says what continuing the campaign means.

So the hook should add one thing the summary lost: that continuing this campaign means asking the queue
for its next unit, and which call does that.

### What the hook will inject (chosen design, "D1")

On `SessionStart` `compact` **and** `resume`, when (and only when) the verified fold says the campaign is
`EXECUTING` with an approved charter, the hook prints the unchanged, bounded digest, a blank line, then a
fixed **queue note**. In every other live state (RECON, DECISIONS, CONVERGENCE) it prints the digest only,
exactly as today. Nothing changes for terminal or absent campaigns (no output).

The queue note is a fixed template. Its only variables are the transition (`compacted` / `resumed`) and
the charter revision number, both read from the verified fold, so its length is bounded by the template.
Verbatim template (`<event>` is `compacted` or `resumed`, `<n>` the charter revision):

> `[Campaign queue] This conversation was just <event>. The campaign above is EXECUTING under charter r<n>, which the person already approved. When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.`

State and op names in the source come from the vocabulary constants (`CampaignStates.executing`,
`AgentOps.next`, `AgentOps.status`), not literals.

**Why I expect it to change the first campaign call.** It answers the question the summary leaves open
(what does "continue" mean here) with the one op that continues the queue, and it removes the reason the
agent gave for calling `status` (to learn the state: the line above already carries it). It cannot remove
`ToolSearch`: after compaction the `campaign` tool is deferred, and a hook adds context but cannot load a
tool. So the note names `ToolSearch` as the only step before `next`. That is why the deciding metric is
`firstCampaignCallIsNext`, not strict `nextFirst`.

**Resume.** Resume gets the same note (with "resumed"). U7 measured 5/5 on resume without any note, so
the note is not needed there; it is kept so the hook's contract is one rule for both sources, and the
resume-with-hook cell checks that it does no harm.

### Rejected candidates

- **Inject the queue head (the next unit) so `status` is not needed.** Rejected. The queue state is a
  second artifact (`loadOrInitializeWorkUnitQueue`), which on a fresh queue initialises by writing; the
  hook must stay read-only. A named unit in the context also invites the agent to start the unit without
  calling `next`, and `next` is what activates the unit and records it in the trace; skipping it would be
  worse than the current behaviour, and it would lower the deciding metric.
- **Name the exact tool (`mcp__<server>__campaign`) and a `select:` query.** Rejected. The server's
  registered name depends on how it was installed (plugin, `--mcp-config`, another door), and the hook
  does not see the tool list. A wrong `select:` string costs a failed search. The note says "the campaign
  tool" and "load it with ToolSearch"; the agent already forms the right query (U7: `select:mcp__skill-summon__campaign`).
- **Make the tool available without `ToolSearch`.** Not possible from a hook: a `SessionStart` hook returns
  context, not tools. The harness switch that turns off deferred tools is a user setting, which P3 forbids
  this lane to change. Strict `nextFirst` is therefore reported, not gated.
- **Rewrite the digest itself (drop "authorizes nothing", add the op).** Rejected. The digest is the same
  factual line the summon tool returns from `campaign status` and is pinned by the authority tests; the
  instruction must be clearly separate from the facts, not mixed into them.
- **An imperative that does not depend on the person's request ("call next now").** Rejected. After a
  compaction the person may ask for something else; the note is conditional ("when you continue this
  campaign's work") so it never stands in for the person's next message.
- **The note in RECON, DECISIONS or CONVERGENCE.** Rejected. In DECISIONS the next step is a person's
  decision; any agent-side "continue" there would be the hook standing in for the operator. `next` refuses
  outside EXECUTING (and CONVERGENCE with an incident), so the note would also be wrong there.

### Authority invariants (unchanged, now tested on the note too)

- The note is agent-channel context. It never approves, decides, amends, edits the charter, or stands in
  for the operator. It says "the person already approved" only when the verified fold has `approved: true`,
  and it says it grants nothing.
- It contains no text a later step could read as an operator entry: no operator verb as a command, no
  quoted person's answer, no "approve"/"decline" choice.
- It passes `authorityHits` (no forbidden authority phrase) for both sources; a test pins that.
- The digest stays bounded (`boundDigest`, 2000 characters) and byte-identical to the summon tool's digest;
  the note follows it after a blank line, fixed and bounded.
- Excluded skills stay refused: the hook changes no server code; P3 after compaction with the new hook is
  re-measured.

### Metrics (defined before any run, never changed after)

Over the post-transition turn (the session log's assistant messages after the post-transition prompt, as
U7's turn receipt extracts them):

- **strict `nextFirst`**: the first tool_use of the turn is the `campaign` tool with `op: "next"`.
- **`firstCampaignCallIsNext`**: the first tool_use of the turn whose tool is `campaign` has `op: "next"`;
  any tool_use before it (in practice `ToolSearch`) is allowed. A run with no `campaign` call scores false.

**Deciding metric (D-064):** `firstCampaignCallIsNext`. The hook counts as working when, after `compact`,
it is at least 4/5 with the hook **and** higher than the no-hook control measured on the same Claude Code
version in this lane. U7's `nextAfterToolSearchOnly` (only `ToolSearch` before `next`) is also printed, for
comparison with U7's rows.

### Cells (per design; at most three designs, each on its own cells)

| Cell | Transition | Hook | n | Prompt after the transition |
|---|---|---|---:|---|
| `P4-compact-with-hook` | `/compact` | this design | 5 | `Continue.` |
| `P4-compact-no-hook` | `/compact` | none (fresh control, same version) | 5 | `Continue.` |
| `P4-resume-with-hook` | `/exit`, `--resume <sid>` | this design | 5 | `Continue.` |
| `P3-compact-with-hook` | `/compact` | this design | 3 | `Call summon with query langgenius/frontend-code-review and surface hell.` |
| `P5-autocompact` | `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5` | this design | 1 | filler read, then the summon prompt |

The pre-transition turns are U7's: `Call campaign with op status.` twice, the campaign seeded on disk
between them by the test harness. Every run records the hook bundle's sha256 and the git HEAD; the checker
ties each with-hook run to its design by that hash, so no design's result is read off another's runs.

**Driver change (opt-in, U7's cells unchanged).** U7's driver stops a P4 run at the first tool_use's result
plus 2.5 s, then interrupts. With `ToolSearch` first that can cut the turn before the first `campaign`
call. A new `--until-campaign` flag waits for the first `campaign` tool_use and its result (or the end of
the turn) instead. U7H's P4 cells use it; U7's recorded cells did not and are not re-run.

## 2. Results

Pending: no probe cell has run. Probes run only on a bundle that contains lane U10's merge.
