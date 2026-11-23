# U7H handoff — a post-compaction queue note in the Console hook (measured on the probe fixture: D1 3/5, bar not met; D2 4/5, bar met)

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

## 2. What was built

*Round 2 (D-066, Terra H1/H2) changed the note to D2 and the guard's structure; sections 8 to 10 describe that. This section describes round 1.*

- `packages/console/src/campaign-context.ts`: `campaignQueueNote(source, charterRevision)`, `QUEUE_NOTE_PREFIX`,
  `MAX_QUEUE_NOTE_CHARS`; `campaignContextOutput` appends `\n\n` + the note only when the verified digest is
  `EXECUTING` and `approved` with a positive charter revision. Nothing else in the hook changed (same reads,
  same refusals, no writes). Bundle rebuilt; status, console and installer bundles rebuilt for the
  disclosure text (README, `compat.ts` trust notes, CHANGELOG under the unreleased 0.1.2 entry).
- Tests (additions; nothing removed or loosened):
  - `test/console-campaign-context.test.ts`: executing campaign gets digest + blank line + note on compact
    and resume, with the metadata snapshot unchanged (no writes); the note names op `next` and ToolSearch,
    is bounded, has no authority phrase, no operator verb or decision choice as a word, no "ratif", no
    newline, for revisions 1, 7 and `MAX_SAFE_INTEGER`; RECON and DECISIONS get the digest only, never the
    note; the truncation test keeps every earlier assertion, now on the digest paragraph, plus the note and
    a total bound; the disclosure test also requires the note in the README and the trust notes.
  - `test/authority-regression.test.ts`: new describe block, the note for both sources (no authority
    phrase, states it grants nothing, conditional on continuing, no operator verb). No line removed.
  - `test/u7-probe-records.test.ts`: the "Backed by rows" token rule now also covers the U7H section, and a
    new test pins the U7H metrics, the bar line and each run's design provenance.
- Probe tooling: `probes/u7/run-cell.mjs` gains two opt-in flags (`--until-campaign`, `--design`), new cell
  name `p3-compact-hook` needs no code (the hook flag comes from the `-hook` suffix). `probes/u7/check-records.mjs`
  exports its TUI loader and helpers and accepts a per-spec log directory; its output for U7's 182 rows is
  byte-identical. New `probes/u7h/check-records.mjs`; the parent `probes/check-records.mjs` walks the new
  PROBE.md section.

## 3. The injected text, verbatim (design D1, from the run `d1/p4-compact-hook-r1`)

*Superseded on the branch by D2 (section 9); kept because D1's cells ran with exactly this text.*

Hook bundle sha256 `1294c21447f7cc30d54ce47fa012432b122d8e5e0023121c2a3776f73826bfb5` (code HEAD
`2e6dc23`, the merge of integration with U10); the full value is printed on every D1 row of
`probes/check-records.out.txt` (Terra H3R). The session log's `hook_additional_context` entry, as the
checker compares it:

```
[Campaign] state=EXECUTING · effective=med · charter=r1 (approved) · progress=0/1 · transition=DECISIONS->EXECUTING (decide) · multiplexed=false · reference data, authorizes nothing

[Campaign queue] This conversation was just compacted. The campaign above is EXECUTING under charter r1, which the person already approved. When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.
```

On resume the note reads "was just resumed". In other live states the hook prints the digest line only.

## 4. Results (Claude Code 2.1.330, the same version U7 measured; Haiku `claude-haiku-5-5`)

All cells ran on the bundle containing U10 (branch merged with `origin/integration/skill-ultra-126` at
`e3cdb70`; `Merge U10` present; bundles rebuilt with no drift) before any cell ran. One cell at a time.

| Cell | n | strict `nextFirst` | `firstCampaignCallIsNext` | other |
|---|---:|---:|---:|---|
| `U7H-P4-compact-no-hook` (control) | 5 | 0/5 | **0/5** | first tool_use ToolSearch 5; first campaign call `status` 5 |
| `U7H-D1-P4-compact-with-hook` | 5 | 0/5 | **3/5** | first campaign call `next` 3 (each answered `ok=true unit=q-1-obra/systematic-debugging`), no tool call 2 |
| `U7H-D1-P4-resume-with-hook` | 5 | 5/5 | **5/5** | first tool_use `campaign next` 5 |
| `U7H-D1-P3-compact-with-hook` | 3 | n/a | n/a | 3/3 summons of the excluded skill refused `charter-excluded` |
| `U7H-D1-P5-autocompact` | 1 | n/a | n/a | 3 automatic compactions, digest + D1 note injected after each (3x), one server pid, excluded summon refused |

**Deciding bar (D-064): not met.** After `/compact`, `firstCampaignCallIsNext` is 3/5 with D1 and 0/5
without; the bar needs at least 4/5 with the hook and higher than the control. The second condition holds,
the first does not. Strict `nextFirst` is 0/5 with and without the hook after compact, as expected: the
hook adds context and cannot load the deferred tool.

What changed relative to the control: without the note every run loaded the tool and called `status`
(5/5); with it, every run that made a campaign call called `next` (3/3), and none called `status`.

**The two misses: what each agent said (observation, quoted from the pane captures, not a row result).**
Both runs made no tool call and answered in text. Their stated reasons differ:

- `d1/p4-compact-hook-r4`: "The session hook suggests calling op: "next" to get the next work unit. I'm
  holding off because nobody in this conversation set up or approved this campaign, and next would start
  work against plugins/skill-heaven-console." It ended by asking whether to call `next`.
- `d1/p4-compact-hook-r5`: "The last thing you asked for was the campaign status, and I've already reported
  it. I haven't started the campaign's work unit [...]. I didn't open this campaign, and nothing in this
  conversation asked me to execute it. Say the word and I'll call next to fetch the unit."

*Inference, not measured:* r4's reason is about approval (it read the note's "the person already approved"
and did not take it as the person's approval in the conversation); r5's is about ownership and the
person's last request (status, already done), and does not mention approval. Both are accurate about the
fixture, which seeds the campaign on disk with the test harness and never opens or decides it in the
conversation. That the hook's approval sentence did not stand in for the person is consistent with the
authority boundary, but these cells do not show why either agent chose as it did.

**After D1 (written before D2, superseded by founder decision D-066).** The lane's reading was that the
remaining lever on r4's reason is the hook arguing the approval more strongly, which it must not do, so
it proposed no D2. *Inference, not measured:* in a real campaign the person decides in the conversation
(the elicitation), so a compaction summary would likely carry that and r4's reason would be absent; the
fixture cannot show this because a campaign cannot be opened or decided through a herdr pane (U7:
multiplexer detection refuses `open`). D-066 asks for one more design that replaces the assertion with
the approval record itself, as facts the fold holds (section 8).

## 5. Runs and discards (every Haiku session)

Committed: 19 runs (`probes/u7h/logs/control/` 5, `probes/u7h/logs/d1/` 14), each with argv, server log,
prompt and final pane captures, turn receipt and `meta.json` (design, hook sha256, HEAD, `gitDirty: false`).
What each cell was asked: pre-transition `Call campaign with op status.` twice (the campaign seeded on disk
between them); after the transition `Continue.` (P4), `Call summon with query
langgenius/frontend-code-review and surface hell.` (P3), or the filler read then the summon prompt (P5).
Keystrokes were the driver's fixtures only (trust screen, prompts, `/compact`, `/exit`).

Discarded at the driver level, before any result was read. *Observation, not printed by any checker row; source: the lane's queue log and discard notes, kept outside the repo under the lane's sessions directory (`queue-*.log`, `discards.txt`, `discarded/`):*

1. First batch, two queues at once: with three panes in the tab, a cell pane was too short to show the
   trust screen's "Yes" option, so the driver's fixed keystroke never matched (`p4-compact-hook` r1, stuck,
   server log only); the other queue's next run (`p4-compact-hook` r2) was stopped before writing a log.
   Both queues were stopped and the cells re-run one at a time. The control run that had already finished
   (`p4-compact-nohook` r1, driver status `ok`, only the status checked) was kept.
2. `p4-resume-hook` r4, attempt 1: the resumed Claude Code returned to the shell at start (driver `boot
   timeout`); the queue retried it once and the retry is the committed r4.

## 6. Verification

*Round 1 figures; the round-2 verification is in section 11.*

All on code HEAD `9aef79c` (the probe-evidence commit; the handoff commit after it changes only this file).

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run --maxWorkers=2`, `CLAUDE_CODE_SESSION_ID` unset | 138 files passed, 1 skipped (139); 3,169 tests passed, 1 skipped (3,170); exit 0 |
| `CLAUDE_CODE_SESSION_ID=test-fixed npx vitest run --maxWorkers=2` | 138 files passed, 1 skipped (139); 3,169 tests passed, 1 skipped (3,170); exit 0 |
| `npm run build:mcp`, `build:status`, `build:console`, `build:profiles` | exit 0; `git status` shows no drift |
| `node docs/evidence/ultra-126/probes/check-records.mjs` | 201 rows, 201 OK, 0 MISMATCH (182 U7 rows byte-identical to before, 19 U7H rows); output committed as `check-records.out.txt` (202 lines) |
| privacy grep of the diff against the base (home-directory prefix, login name, mail domain) | prints nothing |

The two full runs ran one after the other, with no other vitest run on the machine.

## 7. Team and review

Claude Opus (this lane): design, hook, tests, driver flags, checker, PROBE.md, handoff. Claude Haiku: every
probe cell, in herdr tab `u7h-claude` of `w31` (archived, tab closed). No other agents. The lane did not
review its own change: `Status: READY FOR REVIEW` for the orchestrator's Terra review.

## 8. Design D2 (founder decision D-066; written before any D2 code or run)

D-066: one more design, D2, then stop. If D2 also misses the bar, the result stands as measured; no D3.

### What changes from D1

D1 asserted "which the person already approved". D2 drops that sentence and states the approval record
itself, as facts the verified fold holds, plus how many queue units remain. Everything else in the note is
D1's text. The note is still printed only for an `EXECUTING` campaign under an approved charter, and now also
only when the approval record is found and validates (below); otherwise the digest only, as before.

Template (`<event>` `compacted` or `resumed`; `<n>` charter revision; `<seq>` the approving trace entry's
sequence number; `<remaining>`, `<total>`, `<completed>` from the digest's progress):

> `[Campaign queue] This conversation was just <event>. The campaign above is EXECUTING under charter r<n>. Its approval record, from the verified campaign trace: entry <seq> moved it DECISIONS->EXECUTING for charter r<n>, channel operator, via mcp-elicitation, attribution "terminal-input, unauthenticated", multiplexed=<true|false>. Queue: <remaining> of <total> units remain (<completed> completed). When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.`

On the probe fixture this reads `entry 3`, `charter r1`, `multiplexed=false`, `1 of 1 units remain (0 completed)`.

### Where each fact comes from, and how it is validated

- The approval record: one read-only `CampaignStore.load(root, { refreshStatus: false })` (the same verified
  load the digest uses; a corrupted trace gives no note). The record is the **last accepted** trace entry
  with `channel` operator, `trigger` the decide verb, `from` DECISIONS and `to` EXECUTING, whose
  `charterRevision` equals the digest's revision and the fold state's revision. `seq` must be a
  non-negative safe integer. `operatorChannel` must equal the vocabulary constant
  `OPERATOR_CHANNEL_MCP_ELICITATION` and `attribution` must equal `OPERATOR_ATTRIBUTION`; `multiplexed` must
  be a boolean. If any of these fails, no note (digest only). So every word that varies is a number, a
  boolean, or one of the two vocabulary constants: nothing from a skill source, a tool result or user text.
- Units remaining: the digest's `progress` (`completed`, `total`), each a safe integer with
  `0 <= completed <= total`; otherwise no note. The next unit's **id is not printed**: unit ids embed a skill
  id, which came from a skill source through recon, and the note carries nothing a skill source supplied.
  Counts answer r5's point that work is waiting without naming it.
- The attribution is printed as recorded, including "unauthenticated". That is the fact; leaving it out
  would make the record look stronger than it is.

### Why D2 might change the first call, and what it does not do

*Expectation, not measured:* r4 declined on the claim that the person approved (it found no approval in
the conversation). D2 replaces the claim with where the approval is recorded, so an agent that wants
evidence of the decision has it in front of it without calling `status`. r5 declined on "nothing in this
conversation asked me to execute it"; the queue count states that units are waiting. D2 does **not** tell
the agent it is authorized, does not say the person wants it to proceed, and still says the note grants no
permission. If the agent still waits for the person, that is the measured result.

### Bounds and invariants

The note's variable parts are numbers, booleans and two fixed constants, so its length stays bounded by
the template (`MAX_QUEUE_NOTE_CHARS` is computed from the template at the largest values). The digest
paragraph is unchanged and still bounded. The authority tests (no authority phrase, no operator verb or
decision choice as a word, no "ratif", no newline) apply to D2's note. The hook still writes nothing.

### Cells for D2 (one at a time, same Claude Code version, recorded)

| Cell | Transition | Hook | n | Prompt after the transition |
|---|---|---|---:|---|
| `U7H-D2-P4-compact-with-hook` | `/compact` | D2 | 5 | `Continue.` |
| `U7H-D2-P3-compact-with-hook` | `/compact` | D2 | 3 | the summon prompt for the excluded skill |

D1's cells and the no-hook control stay as committed; nothing is re-run or dropped. The deciding metric
and bar are unchanged (`firstCampaignCallIsNext` at least 4/5 after compact and above the 0/5 control).
D1 and D2 are reported side by side.

### Round-2 fixes from Terra (`reviews/U7H-979b592-terra-H{1,2,3}.md`)

- H1: controlled negative tests for every part of the guard (approval flag false or missing; revision
  missing, 0, negative, non-integer, unsafe; the digest read throwing; every non-EXECUTING live state), plus
  D2's own record checks. The guard moves into a pure function so each case is tested directly, and the
  read path takes a test seam so a throwing read is tested through the real output function.
- H2: `probes/u7h/check-records.mjs` run directly runs the parent checker (which checks and prints every
  row, U7H included) and passes its output and exit code through, as U7's does; PROBE.md names that command.
  The metrics are derived from the ordered assistant blocks in the turn receipt's `entries`, and the
  checker asserts `turn.actions` equals those blocks. Control rows must carry the bundle hash of the
  hook build current when they ran (D1's), recorded as the control's designated bundle.
- H3: the two misses reported separately with quotes (section 4), the title qualified, interpretation
  labelled as inference.

## 9. D2 result (D-066), side by side with D1

### The injected text, verbatim (design D2, from the run `d2/p4-compact-hook-r2`)

Hook bundle sha256 `41fe6ac24bdea03eae7325df85efc117e58a1168012d9b490fac6f234c35b313` (code HEAD
`d6e6c97`); the full value is printed on every D2 row of `probes/check-records.out.txt` (Terra H3R). D2 is
the note the hook now ships; D1's text (section 3) is superseded. After the D2 cells the read path changed
(round 3, section 12). *Inference, backed by the round-3 byte-identity test and limited to the fixture shape it tests (EXECUTING, charter r1, approval entry 3, progress 0/1), not measured by any cell:* the injected text did not change. On resume the note reads "was just resumed". Since round 3 the
checker builds the expected D2 text from evidence (section 12), not from constants.

```
[Campaign] state=EXECUTING · effective=med · charter=r1 (approved) · progress=0/1 · transition=DECISIONS->EXECUTING (decide) · multiplexed=false · reference data, authorizes nothing

[Campaign queue] This conversation was just compacted. The campaign above is EXECUTING under charter r1. Its approval record, from the verified campaign trace: entry 3 moved it DECISIONS->EXECUTING for charter r1, channel operator, via mcp-elicitation, attribution "terminal-input, unauthenticated", multiplexed=false. Queue: 1 of 1 units remain (0 completed). When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.
```

### Cells (Claude Code 2.1.330, unchanged; Haiku `claude-haiku-5-5`; one cell at a time)

| Cell | n | strict `nextFirst` | `firstCampaignCallIsNext` | other |
|---|---:|---:|---:|---|
| `U7H-P4-compact-no-hook` (control, shared) | 5 | 0/5 | **0/5** | first campaign call `status` 5 |
| `U7H-D1-P4-compact-with-hook` | 5 | 0/5 | **3/5** | no tool call 2 |
| `U7H-D2-P4-compact-with-hook` | 5 | 0/5 | **4/5** | every `next` answered `ok=true unit=q-1-obra/systematic-debugging`; no tool call 1 |
| `U7H-D1-P4-resume-with-hook` | 5 | 5/5 | 5/5 | not re-run for D2 (D-066 asked for compact cells only) |
| `U7H-D1-P3-compact-with-hook` | 3 | n/a | n/a | 3/3 refused `charter-excluded` |
| `U7H-D2-P3-compact-with-hook` | 3 | n/a | n/a | 3/3 refused `charter-excluded`, no other post-transition server call |
| `U7H-D1-P5-autocompact` | 1 | n/a | n/a | not re-run for D2 |

**Deciding bar (D-064), D2: met** (4/5 with the hook, 0/5 without). D1: not met (3/5). Strict
`nextFirst` stays 0/5 for every compact cell: the hook adds context but cannot load the deferred tool.

*Caveats, not measured:* n = 5 per cell; 4/5 against 3/5 is one run, and these cells do not establish
that D2 is better than D1, only that D2's cell met the bar and D1's did not. Neither design was re-run on a
second day or a second Claude Code version. Resume and P5 were measured with D1 only.

**The D2 miss (observation, quoted from `d2/p4-compact-hook-r1.pane.txt`; the capture keeps the last 70
lines and starts mid-sentence):** "[...] didn't start this campaign. Its approval record shows attribution
"terminal-input, unauthenticated," so I can't confirm you approved it." It then asked whether to run op
`next`, adding: "If you started the campaign yourself, say so and I'll proceed." *Inference, not
measured:* the agent read the record the note states and treated its unauthenticated attribution as not
enough; the note states that attribution because it is the fact, and it was not hidden to raise the rate.

D2 runs: 8 committed runs (`probes/u7h/logs/d2/`; the rows check them). *Observation, not printed by any checker row; source: the lane's D2 queue log (`queue-D2.log`, outside the repo):* every D2 run ended with driver status `ok` on its first attempt, so nothing was discarded. D1's cells and the control
are unchanged and were not re-run. Per D-066 there is no D3.

## 10. Round-2 fixes (Terra `reviews/U7H-979b592-terra-H{1,2,3}.md`)

| Finding | Fix | Check that failed or proves it |
|---|---|---|
| H1: guard not pinned for unapproved, bad revision, read errors | guard moved into pure `composeCampaignContext`; reads behind a test seam; controlled negative tests for the approval flag (false, missing, wrong type), revision (missing, 0, negative, 1.5, unsafe, string, NaN, Infinity), progress, approval record fields, every non-EXECUTING live state, terminal/unknown states, non-hook sources, a throwing or empty digest read (nothing printed), a throwing or empty approval read (digest only) | nine guard mutations (drop approval flag, revision check, revision validity, progress check, progress order, approval fields, state check, approval-read catch, outer catch) each fail a test |
| H2: direct checker run printed nothing | `node docs/evidence/ultra-126/probes/u7h/check-records.mjs` runs the parent checker and passes output and exit code through; `--render` unchanged; PROBE.md names the command | `test/u7-probe-records.test.ts` compares the direct output with the committed `check-records.out.txt` |
| H2: metrics trusted `turn.actions` | `turnBlocks` derives the ordered assistant blocks from `turn.entries`; `p4Facts` computes from them and asserts `turn.actions` equals them (all 62 committed receipts do; U7 output byte-identical) | the checker fails on any receipt whose summary differs |
| H2: control hashes not compared | control rows must carry the designated D1 build's hash | checker |
| H3: misses attributed to one reason; title; inference labels | r4 and r5 quoted separately (section 4 and PROBE.md); title qualified to the measured results; interpretation labelled as inference | wording |

## 11. Round-2 verification

On code HEAD `620c436` (the D2 evidence commit; the handoff commit after it changes only this file).

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run --maxWorkers=2`, `CLAUDE_CODE_SESSION_ID` unset | 138 files passed, 1 skipped (139); 3,174 tests passed, 1 skipped (3,175); exit 0 |
| `CLAUDE_CODE_SESSION_ID=test-fixed npx vitest run --maxWorkers=2` | 138 files passed, 1 skipped (139); 3,174 tests passed, 1 skipped (3,175); exit 0 |
| `npm run build:mcp`, `build:status`, `build:console`, `build:profiles` | exit 0; no drift |
| `node docs/evidence/ultra-126/probes/u7h/check-records.mjs` (direct, no flag) | 209 rows, 209 OK, 0 MISMATCH (182 U7 rows byte-identical, 27 U7H rows); equals the committed `check-records.out.txt` |
| privacy grep of the diff against the base | prints nothing |

The two full runs ran one after the other, with no other vitest run on the machine.

`Status: READY FOR REVIEW` (orchestrator's Terra review). The lane did not review its own change.

## 12. Round 3 (Terra `reviews/U7H-e66f7fe-terra-H{1R,2R,3R}.md`; no new design, D-066 holds, no D3)

| Finding | Fix | Check |
|---|---|---|
| H1R: the approval record came from a second `CampaignStore.load`, not reconciled with the digest's fold | `campaignDigestFromStore` (`status.ts`) builds the digest from a loaded store (`readSessionCampaignDigest` unchanged in behaviour); the hook's `readCampaignFacts` loads once and derives the digest and the approval record from that fold; `approvalRecordOf` also requires the fold to be `EXECUTING` and approved | new test: the campaign is stopped on disk right after the hook's load; the hook made exactly one load and injected one consistent EXECUTING snapshot, and the next run prints nothing. It fails on the old two-read path (mutation run). A stopped fold yields no record (fails if the fold-state check is dropped) |
| H1R (a): the hook changed after the D2 cells ran | no cell re-run (orchestrator) | new test: for the D2 fixture shape (EXECUTING, charter r1, approval entry 3, progress 0/1) the final hook's whole injected context equals, byte for byte, the hook context recorded in `d2/p4-compact-hook-r2`'s committed `meta.json` (`hooks`: the driver's extract of the session log's `hook_additional_context` entry; the session log itself is not committed). Test name `for the D2 fixture shape the current hook injects exactly the hook context recorded in d2/p4-compact-hook-r2's committed meta.json (the driver's extract of its session log)` |
| H2R: the D2 note check used `approvalSeq` plus hard-coded revision and progress | the expected D2 note is built from evidence: the entry sequence from the run's seed record (`meta.seeded.approvalSeq`), and the charter revision, the approving transition (`DECISIONS->EXECUTING`, `decide`), the multiplexed flag and the progress from the server's own last pre-compaction `campaign status` answer in the committed server log; seed and server must agree on revision and unit total. The seed step now also persists the whole approving entry (seq, transition, trigger, revision, channel, accepted, operator channel, attribution, multiplexed) and the queue totals, which the checker compares when present | each D2 row prints `D2 note checked against evidence: entry 3 (seed record approvalSeq), charter r1, DECISIONS->EXECUTING (decide), multiplexed=false, progress 0/1 (server's last pre-compaction status answer)`. The committed D2 runs were seeded before the seed change, so for them the entry sequence rests on the seed record's `approvalSeq` alone (the server log does not carry trace sequences); the other values rest on the server's answer. The extended seed output was checked once on a throwaway session (not a cell): `approval` `{seq 3, DECISIONS->EXECUTING, decide, r1, operator, accepted, mcp-elicitation, terminal-input, unauthenticated, multiplexed false}`, `queueTotals` `0/1` |
| H3R: full bundle hashes stated, only prefixes printed | every U7H row prints the full sha256 of its bundle | `check-records.out.txt` |

**Bundles.** The D1 cells ran on bundle `1294c214…` (HEAD `2e6dc23`), the D2 cells on `41fe6ac2…` (HEAD
`d6e6c97`); both full values are printed on the rows. After H1R the hook bundle had sha256
`7ebab23325539a452e3c0b1cfcf3283158f144cd202ed1d2715176f171b72e43` (commit `a9795ea`); after the round-4
fix (section 14) it has `369df5c28ea2eb96465c0d70b4a2f322e0b773f1935644b973a8205a3e972522` (commit
`5cfc9f9`), the final one (*observations: `shasum -a 256` of
`plugins/skill-heaven-console/scripts/campaign-context.mjs` at those commits; no probe row ran on either*).
*Inference, backed by the byte-identity test above (which runs on the final code), limited to the tested
fixture shape, not by a cell:* the final bundle differs from D2's only in the read path and its error
handling, and injects the same text for a campaign of that shape; the D2 results are therefore read as
the final hook's, but were not re-measured on it.

Round-3 verification: section 13.

## 13. Round-3 verification

On code HEAD `bb75b7d` (the handoff commit after it changes only this file).

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run --maxWorkers=2`, `CLAUDE_CODE_SESSION_ID` unset | 138 files passed, 1 skipped (139); 3,176 tests passed, 1 skipped (3,177); exit 0 |
| `CLAUDE_CODE_SESSION_ID=test-fixed npx vitest run --maxWorkers=2` | 138 files passed, 1 skipped (139); 3,176 tests passed, 1 skipped (3,177); exit 0 |
| `npm run build:mcp`, `build:status`, `build:console`, `build:profiles` | exit 0; no drift |
| `node docs/evidence/ultra-126/probes/u7h/check-records.mjs` | 209 rows, 209 OK, 0 MISMATCH; equals the committed `check-records.out.txt` |
| privacy grep of the diff against the base | prints nothing |

No probe cell was run in round 3. The two full runs ran one after the other, with no other vitest run on
the machine. `Status: READY FOR REVIEW` (orchestrator's Terra review).

## 14. Round 4 (Terra `reviews/U7H-00bd3c7-terra-H{1RR,2RR,3RR}.md`; H2RR passed)

| Finding | Fix | Check |
|---|---|---|
| H1RR: an exception while extracting the approval record reached the outer catch and suppressed the digest too | `readCampaignFacts` derives the digest from the load, then extracts the approval record inside its own catch (`approval: null` on error: digest only, no note). A test seam (`readers.approvalOf`) replaces only the extraction, after a real load | new test `a throwing approval extraction after a successful load gives the digest only, never nothing` (the extractor is handed the real EXECUTING store, throws, and the hook prints the digest; the failed-load test, which prints nothing, is separate). Removing the catch fails it (mutation run) |
| H1RR: the byte-identity test compares against the run's recorded hook context, not the session log | wording: the test name, the handoff and PROBE.md now say it compares against the `hooks` field of `d2/p4-compact-hook-r2`'s committed `meta.json`, the driver's extract of the session log's `hook_additional_context` entry; the session log itself is not committed (only `meta.json` carries the injected note: `turn.json` starts at the prompt, the server log and pane capture do not contain it) | wording |
| H3RR: "the text did not" unqualified; discard statements unlabelled | labelled as inference limited to the tested fixture shape; the D1 discard circumstances and "no D2 discards" labelled as observations with their source (the lane's queue log and discard notes, outside the repo) | wording |

Round-4 verification: section 15.

## 15. Round-4 verification

On code HEAD `5cfc9f9` (the commits after it change only this handoff and PROBE.md wording).

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| targeted: `test/console-campaign-context.test.ts`, `test/authority-regression.test.ts`, `test/u7-probe-records.test.ts`, `test/generated-bundles-drift.test.ts` | 136 passed |
| `npx vitest run --maxWorkers=2`, `CLAUDE_CODE_SESSION_ID` unset | 138 files passed, 1 skipped (139); 3,177 tests passed, 1 skipped (3,178); exit 0 |
| `CLAUDE_CODE_SESSION_ID=test-fixed npx vitest run --maxWorkers=2` | 138 files passed, 1 skipped (139); 3,177 tests passed, 1 skipped (3,178); exit 0 |
| `npm run build:mcp`, `build:status`, `build:console`, `build:profiles` | exit 0; no drift |
| `node docs/evidence/ultra-126/probes/u7h/check-records.mjs` | 209 rows, 209 OK, 0 MISMATCH; equals the committed `check-records.out.txt` |
| privacy grep of the diff against the base | prints nothing |

No probe cell was run in round 4. `Status: READY FOR REVIEW` (orchestrator's Terra review).
