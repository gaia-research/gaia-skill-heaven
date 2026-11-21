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
  `~/.pi/agent/bin/pi-reviewer --agent reviewer-shared --cwd <worktree> --timeout 10800 --json --prompt-file <brief>`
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
  `~/.pi/agent/bin/pi-reviewer --agent reviewer-shared --cwd <worktree> --prompt-file <brief>`.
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

## Lane roster and escalation (founder rule, updated 2026-11-21)

Applies to every lane dispatched from 2026-11-21 on (U7, U9, the D-025 review lane and any
repair lane). U5 and U6 finish in the `agy` sessions they started in. U4 finished on the
Pi team below.

- **Lane lead: the `agy` Neon Orchestrator**
  (`agy --model gemini-pro-orchestrator-neon --dangerously-skip-permissions`). The lead
  owns the unit: it plans, splits the work, integrates the pieces, runs the verification
  and writes the handoff.
- **Workers: Gemini 4 Hydrogen and Gemini 4 Neon, as the lead needs them.** The lead may
  dispatch any `gemini-4-hydrogen-*` or `gemini-4-neon-*` model. Default to Hydrogen xhigh
  for implementation and a cheaper Neon or Hydrogen effort for mechanical work (running a
  probe cell, counting, grepping). Use the harness's own subagent mechanism when it has
  one; otherwise run `agy --model <model> --dangerously-skip-permissions` in a pane split
  inside your own herdr tab and close the pane when the worker reports. Give every worker
  a self-contained brief with exact commands and the exact thing to report. Judgement
  stays with the lead: which cells a probe needs, what a result means, and what goes in
  the handoff. Say in the handoff how many workers ran, on which model, and what each did.
- **Argon, solo, when the Neon pool is capped (founder ruling 2026-11-22, D-046).** The
  Neon and Hydrogen pool hit its usage cap twice on 2026-11-22. The founder then ruled:
  a lane continues **in the same session**, switched to **Gemini 4 Argon, medium or
  high** (`/model gemini-4-argon-high`), working **solo**: no workers, no subagents, no
  split panes. The lead does everything itself, in order, and commits after each
  finding so a later stop loses nothing. Compacting the session is allowed; before you
  compact, commit your work and write the state of each finding into your handoff file.
  `gemini-pro-orchestrator-g1-pro` stays unused. If Argon is capped too, stop and say so:
  do not switch to any other model. This replaces the earlier line that retired Argon,
  for lanes the orchestrator has switched; it does not change any other rule above or
  below.
- **The reviewer is Terra through `pi-reviewer`**
  (`~/.pi/agent/bin/pi-reviewer --agent reviewer-shared`, `openai-codex`), run from a
  shell. Any agent in the lane may run it, lead or worker. It is a review tool, not a Pi
  team: there is no Pi lead, no Pi worker and no Luna.
- **Escalation is reserved: Claude Opus 5.5 medium through `agy`**
  (`agy --model claude-opus-5-5-medium --dangerously-skip-permissions`). Use it only after
  a recorded verification failure (the same blocking finding survives two repair rounds).
  If it cannot run as a subagent, open it in a **separate pane split inside your own herdr
  tab**, give it a self-contained repair brief, and close that pane when it reports.
  Record the escalation and its reason in the handoff. Opus never reviews.
- If a requested model or effort is unavailable, or a quota wall stops you, report it and
  wait; never substitute another model.
- **Disk:** the machine is short on space. Run one full `npm test` at a time, never two in
  parallel, and delete temp dirs your own probes create.

## Pi team roster (U4 only; superseded for later lanes)

- **Providers: `openai-codex` and `antigravity` only.** The `openai` provider is not
  available; never spawn on it (no `openai/...` model ids).
- **Lead: Gemini 4 Hydrogen xhigh** (`antigravity/gemini-4-hydrogen`, thinking `xhigh`)
  orchestrates the lane. Argon is unavailable (founder, 2026-11-19): never spawn any
  `gemini-4-argon` model.
- **Default worker: L2 `worker-hydrogen`** (`antigravity/gemini-4-hydrogen`).
- **L1 `worker-luna-shared`** (`openai-codex/gpt-6-luna:medium`) only for very mechanical
  tasks (renames, counting, formatting, fixture generation). That is a de-escalation from
  the default and needs that reason.
- Escalation from Hydrogen goes **straight to `worker-opus`**
  (`antigravity/claude-opus-5-5:medium`); the Argon step is removed (founder, 2026-11-19).
  Escalate only after a recorded verification failure. Write the reason in the handoff. Opus is
  the last resort; do not reuse it out of habit.
- The reviewer stays Terra via `reviewer-shared` (`openai-codex`). Opus never
  reviews.
- Hydrogen in Pi: use the working route the founder set up (model
  `antigravity/gemini-4-hydrogen`, with extensions enabled), and confirm it with
  `subagent action:"plan"` before the first spawn.
- Set `fallback_models: []` on every spawn. If a requested model or effort is not
  honored, report it unavailable; never substitute another model.
- **Only one Pi lead runs at a time** across the campaign.
- **Lead like the orchestrator.** The lead decomposes into small self-contained
  briefs with exact acceptance checks, fans them out in parallel (mostly to Hydrogen),
  verifies evidence, and sends precise repair requests. The lead does not implement,
  rewrite worker code or micromanage.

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
