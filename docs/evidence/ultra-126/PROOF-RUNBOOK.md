# Skill Ultra proof run: runbook (#126, U9 phase 1)

This is the run that plan §8 calls the definition of done: one recorded campaign in which a
person drives `/skill-ultra` from goal to resumed work. The controller is **provisioned**: wired
and under proof, not yet proven. Nothing on any surface changes until this run is recorded in
`PROOF.md` and every §8 step has its entry.

**You make every decision.** You type the goal, you approve or edit the charter, you answer the
incidents, you decide when to compact, pause and resume. No agent, script or pane keystroke may
answer for you. That is why the run happens in a terminal no agent can type into, and why
`scripts/proof-check.mjs` rejects the run if any operator entry in the trace says otherwise.

The run touches nothing of yours: Claude Code runs against a throwaway config directory, and every
file the run writes lives under one folder you can delete afterwards (P3).

## 0. Before you start

- **Terminal.** Open a new window of a plain terminal app by hand. Not herdr, not tmux, not
  `screen` or zellij, not an editor's built-in terminal where an agent extension runs. Check it:

  ```sh
  env | grep -E '^(TMUX|HERDR_ENV|HERDR_SOCKET_PATH|SKILL_ULTRA_MULTIPLEXED_DECISIONS)='
  ```

  This must print nothing. If it prints a line, close the window and open another. The server
  checks the first three itself and refuses `campaign open` and every decision under a
  multiplexer (fail-closed, D-010); it cannot see `screen` or zellij, so keeping out of those is
  on you. Never set `SKILL_ULTRA_MULTIPLEXED_DECISIONS`: an entry made under it records
  `optIn: true` and is not the proof.
- **Node 22.18 or later** (`node --version`). `proof-check.mjs` reads the campaign vocabulary
  straight from the TypeScript source, which needs Node's built-in type stripping; on an older
  Node it stops at once with exit 2 and says which version it needs.
- **The Claude Code binary**, not a shell alias that adds flags. Below it is `~/.local/bin/claude`;
  use whatever `command -v claude` resolves to once aliases are set aside. Note its version
  (`~/.local/bin/claude --version`): every compaction and resume figure below was measured on
  2.1.330, and a different version is a different measurement.
- **Time.** A run is hours, not minutes. A usage cap may pause it; section 6 covers that.
- **This branch merged.** `scripts/proof-check.mjs` must be in the integration branch you clone.
  The orchestrator merges U9 phase 1 before handing you this runbook.

## 1. A folder for the whole run

Pick a folder outside every repository. Everything the run writes goes under it.

```sh
export PROOF=~/skill-ultra-proof
mkdir -p "$PROOF/config" "$PROOF/tmp"
cat > "$PROOF/env.sh" <<'EOF'
export PROOF=~/skill-ultra-proof
export CLAUDE_BIN=~/.local/bin/claude
export CLAUDE_CONFIG_DIR="$PROOF/config"   # throwaway: never your real ~/.claude
export TMPDIR="$PROOF/tmp"                 # session roots land here, not in the OS temp dir
unset SKILL_ULTRA_MULTIPLEXED_DECISIONS
EOF
. "$PROOF/env.sh"
```

Why `TMPDIR`: the summon server makes its session root under the temp directory, and the campaign
lives in that root. Under `$PROOF/tmp` it is easy to find, the OS does not clean it, and it
survives a reboot. Source `env.sh` in every terminal you use for this run, including after a
pause: a resume finds the campaign only with the same `CLAUDE_CONFIG_DIR`, the same `TMPDIR` and
the same working directory.

Take a fingerprint of your real Claude config now, to show afterwards that the run did not touch
it:

```sh
shasum ~/.claude/settings.json ~/.claude/plugins/installed_plugins.json > "$PROOF/real-config.before" 2>&1
```

## 2. Build and install from the integration branch

```sh
. "$PROOF/env.sh"
git clone --branch integration/skill-ultra-126 https://github.com/gaia-research/gaia-skill-heaven.git "$PROOF/repo"
cd "$PROOF/repo"
git rev-parse HEAD > "$PROOF/commit.txt"
npm ci
npm run build:mcp && npm run build:status && npm run build:console \
  && npm run build:pi-skills -- --check && git diff --exit-code && echo "bundles match the commit"
```

The last line must print `bundles match the commit`. If `git diff` shows a change, stop: the
committed plugin is not what this commit builds, and the orchestrator needs to know.

Install both plugins into the throwaway config dir (no model runs; this only copies files):

```sh
"$CLAUDE_BIN" plugin marketplace add "$PROOF/repo"
"$CLAUDE_BIN" plugin install skill-heaven@gaia-skill-heaven
"$CLAUDE_BIN" plugin install skill-heaven-console@gaia-skill-heaven
"$CLAUDE_BIN" plugin list
```

`plugin list` shows both enabled, with install paths under `$PROOF/config/plugins/cache/`. Each
install mentions two `userConfig` options not yet set; leave them, the defaults are what the run
needs. The Console plugin is required: its `SessionStart` hook is what puts the campaign digest
back after a compaction or resume, and its log entry is how `proof-check` finds a resume. Claude
Code writes no other resume marker in its session log (U9 smoke, 2.1.330). In that smoke, with no
campaign, no hook entry was logged at compaction or resume; in U7's runs with a live campaign the
hook's entry was logged on every with-hook run.

## 3. Log in inside the throwaway dir

A fresh `CLAUDE_CONFIG_DIR` starts logged out (U7 found this; on macOS the login is keyed to the
config directory). Log in there yourself. **Do not copy credential files from `~/.claude`**, and do
not let an agent do the login.

```sh
. "$PROOF/env.sh"; cd "$PROOF/repo"
"$CLAUDE_BIN" --model <the model you choose for the run>
```

In the session: `/login`, finish it in the browser, then check `/status` shows you logged in. Note the model and the permission mode you run in. Elicitation forms appeared in the
TUI in default, auto and bypass modes alike (P1, P1b); headless `-p` cancels every form, so the
run must be the interactive TUI.

Claude Code will ask permission for the `campaign` and `summon` tools (installed through the
marketplace they are named `mcp__plugin_skill-heaven_skill-summon__…`). Granting a tool
permission is not a campaign decision. Your campaign decisions are made only in the elicitation
forms described in section 5.

## 4. The goal

Use this text, or replace it with your own. It is built from the backlog slice plan §8.2
proposed (2026-11-15); the campaign's reconnaissance re-reads every issue, and the charter you
approve is what binds, not this text.

```text
/skill-ultra Work a slice of this repository's open backlog as one campaign: #252 (refresh the committed retrieval index), #35 (forward-compatibility CI matrix), #33 (one harness-agnostic test flow for all doors), #120 (SEP-2640 and MCP conformance), #150 (theme switch by armed mode, spike), #137 (remaining statusline adapters), #208 (a trusted verified_outcome source for stamping), and the four that need my call before any code: #93 (where learned /summon shortcuts live), #29 (reusing the session with --continue), #25 (which baseline slash commands count as essential), #34 (zero-manual-update delivery). Acceptance: npm test and npm run typecheck green for every unit. Work only in this clone, on local branches; never commit to main. Human-only: pushing, opening or merging pull requests, releases, site copy, and anything that touches ~/.claude or user settings. Stop when every unit is done or waiting on me, or when I say stop.
```

The slice has what §8 needs: mechanical units with tests (#252, #35), a large unit (#33), and four
issues that should end in a prepared incident rather than a guess (#93, #29, #25, #34). When the
strategy asks for a pause window (`sessionRetention`), give one longer than the longest pause you
expect, in hours: the session directory is kept that long after the server stops (section 6).

## 5. What each §8 step looks like

`proof-check` reads the trace afterwards; this is what you see while it happens. The order is
§8's. Steps 5 to 8 can interleave once the campaign is executing; compaction and resume can come
at any point after your approval, and a usage-cap pause is a good moment for the resume.

| § 8 step | You do | You see | Trace entry `proof-check` looks for |
|---|---|---|---|
| 1. invoke with a real goal | type the goal (section 4) | the Ultra block prints the campaign goal as provisioned; the agent calls `campaign` with op `open` | agent `open`, UNARMED -> RECON |
| 2. reconnaissance before the proposal | nothing | `campaign` op `recon`: one preview per gap, cards only, nothing materialized; a gap with no capability says so | agent `recon` (recon-complete), before the proposal |
| 3. manifest and control strategy shown | read it | `campaign` op `propose`; the server renders the strategy: phases, arsenal by phase, what runs on its own, what needs you, recovery bounds, pause window, checkpoints, stops, and which lenses are absent | agent `propose`, RECON -> DECISIONS |
| 4. you approve or edit | type `/skill-ultra decide` (or `/skill-ultra amend`) | a form: "MCP server … requests your input", headed `Campaign charter decision (r1)`, with `Channel: mcp-elicitation · Attribution: terminal-input, unauthenticated · Multiplexed: false`. Choose `approve`, `amend` or `decline` yourself. **If it says `Multiplexed: true`, stop: this is not the proof** | operator `decide` DECISIONS -> EXECUTING with `multiplexed: false`, `optIn: false` (an `amend` before it is listed as your edit) |
| 5. work inside the envelope | nothing, or answer tool prompts | `campaign` op `next` returns a work unit; the agent works it and calls `report` with the acceptance command's result | agent `next` with a work unit |
| 6. a real gap, a just-in-time summon | nothing | the agent runs `campaign` op `recon` for the unit it is working (a gap), then calls `summon` with that gap's query and a card comes back. A skill outside the manifest is recorded as `unplanned` and shown in the digest and at your next decision prompt | the gap reconnaissance's recorded gap query and candidates, and a summon call with the same query that materialized one of them (session log); for a skill outside the manifest, also the trace's `unplanned` summon for that unit |
| 7. a failure, an explained recover or reopen | nothing | a `report` with outcome `fail`; the result names `RECOVER` or `REOPEN` and the bound it counts against | engine `verify` (behavioral-failure) on a unit, joined to the `report` result that names `RECOVER` or `REOPEN` and its bound |
| 8. a real human decision, a prepared incident | read the packet | `campaign` op `incident`: what was tried, what is ruled out, at least two options with tradeoffs, why it needs you, the questions. The server refuses a packet with no preparation behind it | agent `incident`, EXECUTING -> CONVERGENCE, person required |
| 9. you answer a small batch | type `/skill-ultra answer` | a form with the incident's questions; you answer. Several incidents may queue; answer them one form at a time | operator `answer` entries, `multiplexed: false` |
| 10. the campaign resumes without replanning | nothing, or `Continue.` | the agent calls `next` again on the same charter revision, with no new proposal | agent `next` after the answer, same charter revision |
| 11. compaction | type `/compact`, then `Continue.` (an automatic compaction counts too) | see "What compaction looks like" below | after the `compact_boundary`: the Console hook's run, digest and (while EXECUTING) queue note, then an accepted campaign entry |
| 12. resume | `/exit`, then resume (section 6), then `Continue.` | the Console hook puts the digest back; the campaign is where you left it | the `SessionStart:resume` hook entry with its digest and (while EXECUTING) queue note, then an accepted campaign entry |
| 13. lenses absent at each stage | read them | the strategy render and each summon card say which lenses (Arbor, Graph, HH, installability, freshness) are absent | a lens status on every recon gap and candidate and every manifest entry, and an Arbor disclosure on a summon while EXECUTING |

`/skill-ultra status` shows the state and digest at any time without changing anything.

### What compaction looks like (measured; D-063, D-064, D-066, U7H)

After `/compact`, the Console hook adds the campaign digest and, for a campaign that is
executing under an approved charter, a queue note: the approval record from the verified trace
(entry, channel, attribution, `multiplexed=false`) and how many units remain. Measured on Haiku
with seeded campaigns on Claude Code 2.1.330: the agent's first campaign call after `/compact`
and `Continue.` was `next` in 4 of 5 runs with the note, against 0 of 5 without it. After a
resume it was `next` in 5 of 5 (that resume cell ran with the earlier note design, D1; the note
now shipped is D2). In your run the campaign is opened and approved in the conversation, which no
probe measured. Look at the agent's first campaign call after you type `Continue.`;
`proof-check` prints it, and `PROOF.md` records what happened, whatever it was. If the agent
holds back and asks you, telling it to continue is your decision to make.

Do not use `--fork-session`: a fork is a new session with no campaign (P2).

## 6. Pausing at a usage cap, and resuming

A campaign belongs to one Claude Code session. A usage cap does not end it.

- **Wait in place.** Leave the session open and type `Continue.` after the cap resets. That is not
  a resume; the server process never stopped.
- **Or exit and resume later.** `/exit`. Later, in a hand-opened terminal (section 0's check
  again):

  ```sh
  . "$PROOF/env.sh"; cd "$PROOF/repo"
  "$CLAUDE_BIN" --resume            # pick this session; or --resume <session id>
  ```

  The server finds the session root by Claude Code's session id and re-attaches to it once the
  old server process is gone (P2: same session id, new server process, campaign re-attached).
  Then `Continue.`.

The session directory is kept for the pause window you approved in the charter
(`sessionRetention`, hours), counted from the pause. Past that window, or if the folder is
deleted, the campaign is over (`ENDED_WITH_SESSION`) and nothing recovers it. Avoid restarting the
machine during a pause: re-attach needs proof that the old server process is dead, and a reused
process id can make that fail (U0b limitation). Write down each pause and resume with its time;
`PROOF.md` lists them.

## 7. Check the run and send it back

When the campaign has done what you want (or you stop it), exit Claude Code and find the two
files `proof-check` reads:

```sh
. "$PROOF/env.sh"
ls -d "$PROOF"/tmp/skill-summon-session-*/campaign     # the session root is the folder above campaign/
ls -t "$PROOF"/config/projects/*/*.jsonl | head -3     # Claude Code's session log for this run
```

Which logs to pass: Claude Code 2.1.330 appends a resumed (or continued) session to the same session file, so
after a resume there is still one file for the run; pass that one (U9 checked U7's resume and continue
probes: one file per session). If your Claude Code version wrote a second file for the resumed session, pass
both, in any order: the checker reads them oldest first by their first record's timestamp (and says so). Claude Code sometimes writes earlier records again under the same uuid (a resume after a
branch switch replays the history into the log, with the branch, slug, version, prompt id, token usage or a
tool-output copy rewritten): such a repeat is read once. A repeat under the same uuid that differs in anything
else makes the verdict `NOT THE PROOF`. Run the check yourself:

```sh
cd "$PROOF/repo"
node scripts/proof-check.mjs "<session root>" --harness-log "<session log>" | tee "$PROOF/proof-check.txt"
shasum ~/.claude/settings.json ~/.claude/plugins/installed_plugins.json 2>&1 | diff "$PROOF/real-config.before" - && echo "real config untouched"
```

`proof-check` folds the trace through `skill-zero --campaign-verify` and `--campaign-explain`,
then prints each §8 step with the trace entry that satisfies it, or `MISSING` with the reason. It
never edits a file. Its last line is one of:

- `every §8 step has its entry (13 of 13)`;
- `INCOMPLETE (n of 13 §8 steps MISSING)`: the run is recorded as it is, and nothing is filled in;
- `NOT THE PROOF (...)`: an operator entry came from a multiplexed terminal, under the opt-in, or
  without terminal provenance, or the trace did not verify. Record it and stop.

### What you share is your choice

Read this before sending anything. The files the run leaves behind are yours, and some of them are
private:

- **The session log** (`$PROOF/config/projects/…/*.jsonl`) is Claude Code's full record of the
  conversation: everything you typed, everything the agent said, tool inputs and outputs, and
  paths on your machine.
- **The session root** (`$PROOF/tmp/skill-summon-session-*`) holds the campaign trace, the goal,
  the reconnaissance and charter, your answers to the incidents as you typed them, and the
  skills summoned into the session.
- `proof-check.txt` holds exactly these: sequence numbers, campaign states, ops, decisions and
  signals, charter revisions and counts; work-unit ids as the proposal named them; skill ids
  (public Tree ids); incident ids (the product makes them); operator provenance values (channel,
  attribution, `multiplexed`, `optIn`); lens statuses; Claude Code's session id; hook names; file
  names and line numbers, with paths shortened to `~` when they are under your home directory.
  Text from the run is never printed: a gap query, the agent's summon query, the acceptance
  command, `skill-zero`'s explanation and error text, and any op name outside the vocabulary are
  shown as a sha256 prefix and a length (for example `sha256:3f1c0a9e2b7d (14 chars)`), so equal
  texts can be matched without being shown. Your prompts, your answers, the goal, the incident
  packet and the agent's messages are not in it.

You decide what to share, and you may decline any of it. Three ways to do it, from least shared
to most:

1. **Send only `proof-check.txt`** and the facts in the list below. You ran the check yourself;
   nobody else reads your files.
2. **Also let the lane run `proof-check` itself** on the two paths, on this machine. It reads the
   files locally and records only what `proof-check` prints. Nothing is uploaded or copied
   elsewhere.
3. **Share specific excerpts** you choose, if a step needs explaining.

If you would rather not share something, say so. Phase 2 then pauses on that point: `PROOF.md` is
written only from what you agreed to share, a step whose evidence you kept back is recorded as
`MISSING` with the reason "not shared", and nothing is filled in from memory or guesswork. You can
change your mind later.

Whatever you share, **private paths and transcripts are never committed**: no conversation text,
no session-log contents, no home-directory paths, no account or organization identifiers. `PROOF.md`
quotes structural values only and writes home paths as `~`.

### What to send

1. `$PROOF/proof-check.txt` and `$PROOF/commit.txt`;
2. the Claude Code version, the model, the permission mode, the terminal app you used, and
   whether `real config untouched` printed;
3. each pause and resume, with times, and anything that surprised you;
4. only if you choose option 2: the session root path and the session log path(s). Paths only; do
   not paste their contents or any of the conversation.

Keep `$PROOF` until `PROOF.md` is merged. Afterwards, `/logout` inside a session started with
`env.sh` (so the throwaway login is removed), then `rm -rf "$PROOF"`.

## 8. What `proof-check` decides, exactly

The checker fails closed: when evidence is malformed, ambiguous, duplicated, unjoinable or weaker
than a step needs, the step is `MISSING` or the run is `NOT THE PROOF`, never a pass.

| Step | Satisfied by | Source |
|---|---|---|
| invoke | accepted agent `open`, UNARMED -> RECON, followed by a reconnaissance | trace |
| recon | the last accepted agent `recon` in RECON before the proposal | trace |
| manifest | the first accepted agent `propose`, RECON -> DECISIONS | trace |
| decisions | accepted operator `decide`, DECISIONS -> EXECUTING, after the proposal, with `operatorChannel: mcp-elicitation`, terminal attribution, `multiplexed: false`, `optIn: false`; approvals are walked in order, the first proof-grade one is reported and any that are not proof-grade are listed on their own | trace |
| envelope | accepted agent `next` with a work unit after the approval | trace |
| jit-summon | a reconnaissance for a work unit after the approval recorded a gap with query Q and candidate X; a later agent `summon` call with query Q materialized exactly X, successfully, while EXECUTING, naming this session root, with the reconnaissance, the call and its result all carrying this campaign's harness session id, not your own `/summon`, before the unit passed verification; X outside the manifest must also be the trace's `unplanned` summon of X for that unit, the only one between the neighbouring joined campaign calls, with that summon call the only one of X between them. The reconnaissance's recon record must hash to the `recon-sha256` citation of its trace event, and the manifest is the one in force at the summon: `charter.json` counts only when it hashes to the `charter-sha256` clause of the trace's charter of that same revision. The trace itself does not record which gap triggered a summon, so this step reads the session log; if the agent's summon query is not exactly a recorded gap query, the step is `MISSING` | session log + trace + `charter.json` |
| recover-reopen | an accepted engine `verify` failure on a unit, inside its bounds, whose trace event carries the failing receipt (a charter acceptance command, non-zero exit) that explains it, joined to the `report` result that repeats that receipt and decided `RECOVER` or `REOPEN` for that unit, with the unit in `recovering` or `reopened` and its count within the limit of the charter in force at the failure, as the trace's last accepted `propose` or `amend` before it records it (not `charter.json`) | trace + session log |
| incident | an accepted, person-required EXECUTING -> CONVERGENCE after the approval: the agent's `incident` packet, or the engine's `verify` that carries a convergence incident when a unit exhausts its recover and reopen bounds. Incidents are walked in order; the first with a proof-grade answer and a resumed queue is reported, the others are listed with what each lacks | trace |
| answer | accepted operator `answer` entries that name that incident's id, with the same provenance as decisions; answers that are not proof-grade are listed on their own | trace |
| resume-queue | accepted agent `next` with a work unit after the answer that returned to EXECUTING, on the incident's charter revision, with no `propose`, `amend` or `open` since the incident and no other incident or convergence since the answer | trace |
| compaction | a `compact_boundary` after the approval; after it, before your next own message, one Console `SessionStart:compact` hook run and the context that same run injected, carrying exactly one campaign digest that names this campaign's state and charter revision at the boundary and "(approved)", and, when the campaign was EXECUTING, the queue note naming this trace's approval entry (nothing logged before the boundary counts); then a joined, accepted campaign entry later in the trace than the last joined entry before it, with no `open` or terminal state in between. The boundary, the hook run, its context and that call must all carry this campaign's session id: the one `session.json`, `campaign/session-binding.json` (bound to this trace's first line) and the open event record | session log + trace + session root |
| resume | the same, with the Console `SessionStart:resume` hook entry as the marker | session log + trace |
| lenses | every recon gap (freshness, installability, Arbor with HH, Graph) and candidate, and every manifest entry (retrieval, lane, installability, Arbor with HH, Graph, freshness), carry a status the product's vocabulary allows (an empty or unknown status fails); plus a successful summon result that materialized a skill while EXECUTING in this session root and this campaign's harness session, whose Arbor disclosure has an allowed publication state. Absent lenses (any status other than present, applied or loaded) are listed for each stage: recon, decisions and execution. `recon.json` must hash to the `recon-sha256` citation of the trace's last accepted recon, and `charter.json` to the `charter-sha256` clause of the trace's charter of its revision; one that does not is `MISSING` | `recon.json`, `charter.json`, session log |

**The session log is read whole or not at all.** One malformed or blank record, a missing final
newline, a campaign or summon call with no result or two, a result before its call, or a campaign
result that is not JSON rejects the whole log. So does any campaign result that does not join: a
result whose shape does not match its op, a successful result that should have produced a trace
entry and joins none, an entry of another op, an entry out of trace order, joined twice, or not the
trace's own. Every step that needs the log is then `MISSING`. Inputs are bounded (session log
512 MiB, one line 16 MiB, JSON nesting 64, trace and evidence 64 MiB and checked line by line,
each artifact 16 MiB), and **no component of any path read may be a symlink**, from the filesystem
root down. That is why `env.sh` puts `TMPDIR` under `$PROOF`: on macOS the default temp directory
sits under `/var`, which is a symlink. If Claude Code ever shortened a large campaign result in its
log, that result is not JSON and the log is rejected; this is recorded as it is. The trace is
read once: the entries judged are parsed from the same bytes `skill-zero --campaign-verify` checks,
and a trace or `evidence.jsonl` that changes while the check runs is not judged. If the output has
a `limits:` line, `PROOF_CHECK_TEST_LIMITS` is set in your shell: it only ever applies under the
test runner, so unset it and run the check again for a clean record.

**Operator evidence, from its real sources (founder ruling D-070).** Only three places can carry
evidence of how a decision was made, and only they are checked: the campaign trace (every
operator entry proof-grade); every result of the campaign and summon tools, under either install
name, including a result whose call is missing from the log, every text block parsed and raw;
and the output of Skill Heaven's own Console hook, recognised by the full command string its `hooks.json` declares (a script of the same name anywhere else is not it). There, any
`multiplexed` or `optIn` with any value but `false`, any multiplexer refusal, any operator entry that is not a
proof-grade entry of this trace, any operator record without non-multiplexed MCP-elicitation
provenance, operator-looking text that cannot be parsed, a log line that is not a JSON record, and a tool-use id that appears twice make the verdict `NOT THE PROOF`. A decide or amend record's digests must match `charter.json` (when it verifies); an answer record's digest is its incident's (from `incidents.json` when that verifies against the trace, else the incident in force) and must match. Inside a result that parses, the evidence is structured (operator entries and records, refusal codes, provenance fields, the digest): text the agent or you wrote that a result echoes back (the incident packet, your answer, the charter goal and its rendering, gap queries, skill cards) is not read for operator wording, so it may talk about the multiplexer freely; a whole operator record pasted into it as JSON, and any structure nested below it, is still checked. The Console hook output is recognised by the commands its `hooks.json` declares: if the checkout's `hooks.json` cannot be read, the check stops with exit 2 rather than skip that output. The
check runs even when the log is rejected for its join, and a log it cannot read whole is itself
`NOT THE PROOF`. A cancelled or declined form, or a decline you choose inside the form (an operator record
with `accepted: false` and clean provenance, in the no-decision result the product returns), changes nothing
and is allowed: you may cancel, decline or amend and then approve, and cancel an answer form and answer later. Everything else in the log (what Read, Grep, Bash or
any other tool returned, what the agent or you wrote, other plugins' hooks) is content the agent
saw, not evidence, and is never scanned: no tool outside Skill Heaven can write an operator entry
into the trace, and the trace is verified, so that text cannot change what the trace says you
decided. The campaign can therefore work anywhere in the repository, including the campaign code,
its tests and `docs/evidence/ultra-126/`.
