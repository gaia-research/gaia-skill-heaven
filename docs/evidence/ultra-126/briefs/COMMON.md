# Common rules for every #126 unit brief

Read this file and your unit brief. Do not load the whole plan unless your brief
sends you to a section; the plan is `docs/plans/2026-11-15-skill-ultra-campaign-126.md`.

## Repo rules (from CLAUDE.md, binding)

- TypeScript ESM, Node ≥ 22, **no runtime dependencies**.
- `npm test` (vitest), `npm run typecheck`. Both must be green on your final HEAD, **run twice: once with
  `CLAUDE_CODE_SESSION_ID` unset and once with it set to a fixed value** (e.g. `CLAUDE_CODE_SESSION_ID=test-fixed npm test`).
  Any test that starts a summon server or session must be hermetic about that variable. (U0b shipped a
  leak that only showed when the variable was set, as it is inside any Claude Code session.)
- Rendered text must pass `test/authority-regression.test.ts`.
- Rebuild committed bundles when their sources change: `npm run build:mcp`,
  `npm run build:status`, `npm run build:console`. Commit the rebuilt bundle.
- `test/core-plugin-no-hooks.test.ts` stays green: the Core plugin installs no hooks.
- P3: never write outside a disposable `mkdtemp` / session directory; never touch
  `~/.claude`, user settings, or skills.
- No surface may say the campaign controller is built or available before U9.
  Ultra copy stays "provisioned".
- The campaign's own vocabulary never uses the word "ratify" (FD-6): no state name,
  operator verb or Skill Ultra copy. The step is "decisions" and the verb is `decide`.
  State/verb names are spelled only in `packages/core/src/campaign/vocabulary.ts`. The
  rule does not reach third-party evidence prose in the vendored, hash-pinned Arbor
  mirror (`plugins/skill-heaven/data/arbor/`), which is never edited locally
  (`reviews/D025-S2b3c-2dfa8ed.md`).
- Retrieval scores, margins and `noMatch` never become steering or campaign
  events (INV-U3, K4).
- One logical change per commit. Commit messages end with a trailer naming the
  model that wrote the change, e.g. `Co-Authored-By: <model id> <noreply@…>`.
  Git author identity: leave as configured (`nova-gaia`).

## The boundary with the Tree (founder ruling, 2026-11-22; binding)

The Tree is canon. `gaia-skill-tree` owns everything about a skill; this repository
owns Skill Ultra. Plan section 5.10 and `docs/SPEC.md` section 3.3 state the rule.
For any lane:

- Keep no list, label or classification of skills in source, tests or fixtures that
  pretend to be the Tree. A per-skill fact comes from Tree data (Arbor claims, the
  skill's own flags) or from the charter the person approved.
- A Tree change is a data change. Nothing you build may need an edit, a rebuild or a
  release here when the Tree changes, and no test may depend on what the bundled
  catalog happens to contain.
- A bundled copy is not the Tree. Do not make it a default read path, and do not
  describe it as the Tree.
- Do not fill a value the Tree does not give with a default. Unknown stays unknown.
- A person's own `/summon` reaches any source they indicate. Gates are for summons a
  campaign makes without a per-skill request.
- If your unit seems to need a fact the Tree does not carry, stop and report it as a
  Tree-side request. Do not invent it here.

## Git

- Work only in the worktree you were given. Never touch `<founder main checkout>`
  (the founder's checkout) and never commit to `main`.
- Your branch: `feat/ws6-ultra-<unit>`, based on `origin/integration/skill-ultra-126`.
- Open your PR with `--base integration/skill-ultra-126` (draft is fine until review passes).
- **Screenshots never go in git** (founder rule, 2026-11-18). Keep them outside the repo,
  under `~/skill-heaven-wt/sessions/<lane>/`, and describe them in text in the handoff.
- **No absolute paths in committed files.** Write `<worktree>` or a repo-relative path,
  never your home directory (two handoffs needed a redaction).
- Never force-push, never delete branches, never merge your own PR. The orchestrator
  integrates after review.
- Before the PR is final: `git fetch origin && git merge origin/integration/skill-ultra-126`
  if the integration branch moved, and re-run tests.

## Who runs the review (founder directive)

- **Your lane runs its own Terra review** with `~/.pi/agent/bin/pi-reviewer`
  (or the Pi native `reviewer`, also `openai-codex` Terra) from its own shell, and loops until
  no blocking findings remain. The orchestrator does not run reviews. The lane
  lead reports to the orchestrator only when Terra has cleared the exact HEAD, or
  when the lane is BLOCKED.
- **Antigravity escalation:** start on Gemini 4 Hydrogen. If Hydrogen is stuck in a
  review loop (the same blocking finding survives two repair rounds), escalate the
  repair to **Opus medium through `agy`** (see "Lane roster and escalation"; Argon is
  retired) and record the escalation in your handoff. Terra stays the reviewer;
  Opus never reviews.

## Reviewer invocation (founder directive, updated 2026-11-16)

- **Run the reviewer from your own shell.** No herdr split and no visible pane are needed:
  `~/.pi/agent/bin/pi-reviewer --cwd <worktree> --timeout 10800 --json --prompt-file <brief>`
  (no `--agent` flag: the default `reviewer` agent, Terra on the `openai` provider, D-049)
  (or the Pi native `reviewer` subagent). The reviewer now has `bash` and verifies
  claims itself (git diff, tests, typecheck, builds). Its agent definition limits shell
  use to verification: no commits, pushes, branch changes or config edits.
- Ask the reviewer for targeted `npx vitest run <files>` plus one full `npm test`. No watch mode and no
  long-running servers: a reviewer once hung until its 3-hour timeout.
- Tell the reviewer the base (`origin/integration/skill-ultra-126`) and the exact HEAD
  SHA, and ask it to run the verification commands itself, not to trust your counts.
- Fallback only: if a reviewer reports it could not run commands, give it an evidence
  packet (`git diff --name-status`, the full diff, and the command outputs written to files
  outside the repo), then re-run it.
- **Keep each review run small (D-035, 2026-11-22).** Terra's tool output is capped at
  about 50 KB per call and its context is small. A run given seven files stopped after
  the diffs and returned `blocked: incomplete`; the same code cut into two-file runs was
  read through and turned up two critical defects that a diff-only pass had cleared.
  So: at most two source files (with their tests) per run, one file per tool call, and
  ask the reviewer to read every function the diff touches from its first line to its
  last, not the diff alone. A run that returns `blocked: incomplete` is not a pass: cut
  it smaller and repeat it. File every run's record, including the incomplete ones.

## Independent review gate (mandatory)

- Reviewer: Terra High, independent context. Either the Pi native `reviewer`
  subagent (`openai-codex/gpt-6.1-terra:high`) or the centralized command
  `~/.pi/agent/bin/pi-reviewer --cwd <worktree> --prompt-file <brief>`.
  No other model may act as final reviewer. No silent fallback: if Terra is
  unavailable, stop and report `BLOCKED: awaiting Terra`.
- The reviewer must read the actual diff (`git diff origin/integration/skill-ultra-126...HEAD`),
  run nothing destructive, and validate load-bearing claims against source.
- Save each review verbatim to `docs/evidence/ultra-126/reviews/<unit>-<shortsha>.md`
  with: reviewed SHA, reviewer agent + model, verdict, blocking findings (yes/no),
  each finding.
- Blocking findings go back to the implementing worker (not the reviewer). After a
  repair, Terra reviews the **new** HEAD. Repeat until no blocking findings remain.
- The worker that wrote the code never approves it.

## Visibility (founder directive, 2026-11-16)

- Lanes run in **visible herdr panes**, dispatched per
  `packages/core/skills/herdr-dispatch/SKILL.md`. You are probably already in one.
- Any harness you invoke yourself (`claude`, `pi`, `agy`, `codex`, `hermes`, `grok`)
  goes in a visible pane too. The exception is `pi-reviewer`, which you run from your
  own shell (see "Reviewer invocation"):
  split one probe pane next to yours with `herdr pane split <your pane> --direction down --cwd <worktree>`
  (find your pane with `herdr pane current`), run it there, and `herdr pane read` the
  result. Record the pane id beside any result you rely on. Never take over pane `w31:p1`,
  which belongs to the orchestrator.
- Pi `subagent` fan-out inside your own pane is visible and allowed (skill §6).
- `git`, `npm`, `node`, `gh` and file inspection stay on your normal shell.
- Each lane runs in **its own herdr tab**. Keep any probe panes you split inside
  that tab, and close a probe pane once you have recorded its result. When you
  finish, leave your lane pane as it is: the orchestrator archives your session
  files (Pi JSONL, agy transcripts) to `~/skill-heaven-wt/sessions/<lane>/` and
  then closes the tab.

## Teams (founder rule, 2026-11-22, D-052)

The founder approves rosters as **teams**. A roster is usually temporary, so each team
stays recorded here once named and is never deleted; only which team is **active**
changes. Lanes are dispatched only from the active team.

| Team | Members | Status |
|---|---|---|
| **Claude Team** | The orchestrator (Claude Opus) plus Claude lane agents in the orchestrator's harness: Sonnet for most lanes, Opus for architectural lanes; a lane starts Claude Haiku in a herdr pane when benchmarking or exercising Skill Heaven. Earlier configuration: Sonnet lanes only (D-052, D-053) | Inactive D-057 to D-065; **active** again with the unlocked roster since U10's acceptance (D-061, D-065) |
| **Pi Team** | One Pi lead (Sol `xhigh`, `openai-codex`) and its listed workers | Inactive since D-051; rules kept below |
| **Antigravity Team** | One `agy` pane: a Neon orchestrator (`gemini-pro-orchestrator-neon`, effort `high`) running every lane through Hydrogen agents (`gemini-4-hydrogen-high`); the founder set these as agy defaults on 2026-11-23. Earlier configurations: Hydrogen or Neon lanes, several panes (to D-046); Argon solo (D-046) | Active 2026-11-23 (D-057); Argon (`gemini-4-argon`, effort `high`) finished U10 alone (D-061); **inactive** since U10's acceptance (D-065) |

### Antigravity Team (active from 2026-11-23, D-057; Argon solo to the end of U10, D-061)

From D-061 the Hydrogen agents are out: Argon (`gemini-4-argon`, effort `high`) has taken
over the Neon pane and finishes the current task alone. Nobody stops it; when that task
ends gracefully the team goes inactive and the Claude Team takes the next lanes.

While this team is active, this section overrides every unit brief's "Team shape"
section, and every reviewer command in a brief runs with `--agent reviewer-shared`.

- **One `agy` team, in one herdr pane, at a time.** Its lead is the Neon orchestrator
  (`agy --model gemini-pro-orchestrator-neon --effort high`). The lead may run several
  lanes at once, but only inside that one pane, through Hydrogen agents at effort `high`
  (`gemini-4-hydrogen-high`). No second `agy` pane, no other model.
- **The lead orchestrates.** It splits each lane into self-contained tasks with exact
  acceptance checks, hands them to Hydrogen agents, verifies what comes back, integrates,
  and writes the handoff. It keeps each lane in its own worktree and branch.
- **Review: Terra through `pi-reviewer` with `--agent reviewer-shared`**
  (`openai-codex/gpt-6.1-terra:high`), at most two source files per run (D-035), from a
  shell. Any agent may run it; the author of a change never reviews it. A run that returns
  `blocked: incomplete` is not a pass. Loop until Terra clears the lane's exact HEAD.
- **If a model or effort is not honoured, or the pool is capped, stop and report it.**
  Never substitute another model.

### Claude Team (D-052, D-053, D-056, D-057; active again with the unlocked roster, D-061)

**Unlocked roster (founder, 2026-11-23, D-061).** When the Antigravity Team's current
task ends, the Claude Team is active again with these lane models: **Claude Sonnet for
most lanes; Claude Opus for architectural lanes** (design of a contract, a store, a
cross-package boundary, or anything where a wrong shape is expensive). Both run in the
orchestrator's harness. Haiku stays the benchmark model, started in a herdr pane for the
founder's visibility (below). Everything else in this section still applies.


While the Claude Team is active, this section overrides every unit brief's "Team shape"
section and any step there that tells the lane to run Terra or `pi-reviewer`: the lane
skips those steps and reports for the orchestrator's review instead.

- **Lanes are Claude Sonnet agents** (Opus for architectural lanes, D-061), started by the
  orchestrator in its own harness. No Pi, no `agy`, no other model for lane work.
- **Haiku in a herdr pane, for the founder's visibility.** When a lane benchmarks, or
  exercises Skill Heaven itself (the plugin, `/summon`, the MCP server, a door), it does
  not do that inside its own session: it starts a new Claude Haiku session in its own
  herdr pane and drives it there, so the founder can see which model ran. Use
  a new herdr tab in workspace `w31` with a plain shell pane, then
  `herdr pane send-text <pane> "~/.local/bin/claude --model haiku"` and Enter, as the U7,
  U7H and U9 drivers did (write the Haiku's brief to a file first; exact argv and the
  exact thing to report). Do **not** use `dispatch.sh ... claude ... -- ~/.local/bin/claude ...`:
  `herdr agent start --kind claude` launches the shell's `claude` alias itself, so the
  binary path arrives as the first prompt (found by U9, 2026-11-23).
  Record what the Haiku was asked and what came back in the handoff. Archive it with
  `~/skill-heaven-wt/archive.sh <name> <worktree>` and close its tab when done. Ordinary
  work (editing, typecheck, `npm test`, builds) stays in the lane's own session.
- **A lane starts no other agents.** If the unit is too big for one agent, it says so.
- **Review (D-076, 2026-11-24): Claude Code `/code-review` at effort `medium`, run on Claude
  Sonnet** (the orchestrator starts a Sonnet agent that runs the skill), on the lane's pushed
  HEAD. Before D-076 the same review ran on the orchestrator's model (D-073, 2026-11-23), because Terra's `openai-codex` pool is fully
  consumed. Terra is not used for review loops until the founder says so. Before D-073:
  **Terra through `pi-reviewer`, `reviewer-shared` on `openai-codex`** (founder,
  D-056; replaces D-053's `/code-review`). The orchestrator runs it on each lane's
  pushed HEAD, in runs of at most two source files (D-035), and sends blocking findings
  back to the lane. Lanes do not review their own change. A run that returns
  `blocked: incomplete` is not a pass. The Terra-only wording in "Independent review
  gate" applies again, with `reviewer-shared` as the agent.
- **At most two implementation lanes at once** (orchestrator's limit), and never two
  lanes writing the same file at the same time.

### Pi Team (inactive since D-051; D-049 rules kept)

- **One Pi team at a time, for the whole campaign (founder rule, standing since the
  first roster; restated 2026-11-22, D-051).** A Pi team is one lead and its workers.
  All lanes share that one team: the orchestrator dispatches one Pi lead, it finishes or
  stops, and only then the next. Never two Pi leads at once. (Several `agy` lanes at once
  are allowed when they are Hydrogen or Neon; that pool is capped this week.)
- **Provider: `openai-codex` only**, for the lead and for every worker. Never spawn a
  worker on `openai/...`, `antigravity/...` or any other provider.
- **Lead: Sol, thinking `xhigh`** (`pi --model openai-codex/gpt-6.2-sol --thinking xhigh`).
  The lead owns the unit: it plans, splits the work, verifies what comes back,
  integrates it and writes the handoff.
- **Workers, through Pi's subagent tool, these three agents only:**
  `worker-luna-shared` at thinking `high`, `xhigh` or `max`;
  `worker-terra-shared` at `medium`, `high` or `xhigh`;
  `worker-sol-shared` at `low`, `medium` or `high`.
  Use Luna for mechanical work (running a probe cell, counting, renames, fixtures),
  Terra for ordinary implementation, Sol for the hard parts. Give every worker a
  self-contained brief with exact commands and the exact thing to report.
- **`advisor-astra-shared` is unlocked** for a specific fork in the road where the team
  would otherwise have to stop and ask: one round, fully scoped context, no tools. Say in
  the handoff what you asked it and what you did with the answer. It is not a reviewer
  and not a worker.
- **No other agent.** No planner, scout, steward or non-shared worker agents. Set
  `fallback_models: []` on every spawn. If a model or thinking level is not honoured,
  report it unavailable; never substitute. If `openai-codex` is capped, stop and say so.
- **The reviewer is Terra on the `openai` provider**: Pi's `reviewer` agent
  (`openai/gpt-6.1-terra:high`), run with `~/.pi/agent/bin/pi-reviewer` and **no**
  `--agent` flag, or as the native `reviewer` subagent. This is the one use of the
  `openai` provider. `reviewer-shared` (`openai-codex`) is no longer used for reviews.
  The author of a change never reviews it.
- Say in the handoff which model did which part, including any part an earlier lead on
  another harness left in the worktree.

### If you are taking over a lane (2026-11-22)

An earlier lead, on Antigravity, stopped at a usage cap partway through this unit. Its
work is in your worktree, some committed, some not. Before anything else:

1. `git status`, `git log --oneline origin/integration/skill-ultra-126..HEAD`, and read
   the whole diff against the base. Read the handoff file if one exists, and any review
   records under `docs/evidence/ultra-126/reviews/` for this unit.
2. `git fetch origin` and merge `origin/integration/skill-ultra-126` into the branch
   (the briefs, `docs/SPEC.md`, `docs/PLAN.md` and the campaign plan changed several
   times on 2026-11-22). Resolve doc conflicts in favour of the integration branch
   unless the brief gives you that paragraph to edit.
3. Re-read your brief in full **from the integration branch's copy**. The earlier lead
   worked through several revisions of it; some of what it built may follow a revision
   that has since been withdrawn. Check each finding's current wording against the
   code, keep what matches, undo what does not, and say which in the handoff.
4. Do not discard uncommitted work without reading it. Commit what you keep as your
   first commit, with a message that says it is the earlier lead's work.
5. A review record the earlier lead filed for an older commit is history, not a pass
   for your HEAD. Your final HEAD gets its own review.

## Subagent limits (founder rule)

- Any subagent or reviewer spawn: **never set max turns.** Timeouts practically unlimited:
  **≥ 7200 s (2 h)** per spawn. Same for `pi-reviewer --timeout 7200` or more.
  A worker killed mid-task by a short limit forces the expensive lead to redo
  the work; that is what this rule prevents.

## Handoff (required before reporting done)

Push `docs/evidence/ultra-126/handoffs/<unit>.md` on your branch containing:
unit; owning team and worker(s); model, effort and harness for each; branch and HEAD
SHA; PR URL; files changed; implementation summary; commands and tests run with
actual results (counts); security considerations; known limitations; outstanding
issues; dependency changes (should be none); review files and final verdict;
next recommended action.

No unpushed work counts. No unreviewed work counts.

## Final reply (keep it to these four lines)

```
PR: <number and URL>
Commit: <HEAD SHA>
Handoff: <repository path>
Status: READY FOR REVIEW | BLOCKED: <one line>
```

`READY FOR REVIEW` here means: Terra reviewed this exact HEAD and reported no
blocking findings.
