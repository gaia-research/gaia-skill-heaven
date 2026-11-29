# Skill Ultra reshape: a skill-first campaign controller (#126)

**Status:** DRAFT for the founder, 2026-11-29. Nothing here is built. The rulings in §4 marked
*to confirm* are the founder's to make.
**Tracks:** [#126](https://github.com/gaia-research/skill-heaven/issues/126).
**Builds on:** `2026-11-15-skill-ultra-campaign-126.md` (the execution plan). This document replaces
that plan's design (§2, §5), its unit list (§7) and its definition of done (§8). It keeps the
founder decisions and invariants listed in §3. The ledger of record stays
`docs/evidence/ultra-126/campaign.json` (D-081 to D-083 record this reshape).

---

## 1. Why reshape

**The first full run of the merged controller did not finish.** It ran on 2026-11-29, built from
`main` at `4bcb144`, in a plain terminal, with the founder deciding:

- 1 of 5 units finished. The other four were reported `needs-human` and parked. No question
  reached the person, so no incident, answer or resumed queue happened.
- The agent amended the charter twice. Each amendment sent the campaign back to DECISIONS. Nothing
  re-approves after an amendment, so every `Continue.` landed on a campaign waiting for a form. It
  ended there.
- No skill was summoned. Reconnaissance found nothing above the admission floor on any gap.
- `proof-check`: `INCOMPLETE (6 of 13 §8 steps MISSING)`. The founder's real config was untouched.

**The founder's verdict on the product (2026-11-29, in their words, shortened):**

1. Mostly bad UX, very manual. Ultra is meant to be automatic; at worst, agents fill the amendment
   for you from your intentions.
2. The agent does not finish. Any amend or continue fails.
3. Approving with a strange signature is not human-friendly.
4. Heaven should *ask* and Hell should *explore*, and it should be obvious which one is running.
   Today it can't be told apart.
5. The plan can't be read. It gets truncated, and most of it is amendment and lens boilerplate.
   Show the whole plan, ideally with the harness's own plan mode.
6. No skills found. If nothing gets summoned, why use Skill Ultra at all?

**The reach audit (2026-11-29; report kept outside git):**

- Retrieval works; the campaign asks it the wrong way. The floor (27.99, raw BM25F) was
  calibrated on long natural requests: the gold set's median is 27 words, and none is 10 words or
  fewer. Reconnaissance sent 5–10 word labels.
- The right skill ranked first and was still refused on 2 of 5 gaps (`ruvnet/github-workflow-automation`
  24.3; `addy-osmani/documentation-and-adrs` 16.8). Reworded as 25–30 word requests, all five
  clear the floor.
- Reconnaissance runs the same scorer, floor and live Tree index as `/summon`.

**The Tree already has what a skill-first plan needs.** The live index (483 skills) publishes
suites through `suiteComponents`:

| Suite | Skills |
|---|---|
| `garrytan/gstack` | 46 |
| `mattpocock/skills` | 25 |
| `obra/superpowers` | 14 (`writing-plans`, `executing-plans`, `subagent-driven-development`, `requesting-code-review`, `verification-before-completion`, …) |
| `addy-osmani/agent-skills` | 8 |
| `gsd-build/get-shit-done` | 5 |

Loops such as `t3dotgg/sol-loop` (iterative review until every thread and check converges) are
single skills in the same index.

**The controller is large for what it does.** Today it is:
- 20,481 lines of campaign source;
- 2,344 lines of proof checker;
- about 33,000 lines across 41 campaign test files;
- 1,186 evidence files.

Most of that weight goes into hash-binding a charter and proving where an approval came from. Almost none of it helps the
agent work.

## 2. What Skill Ultra is (founder direction, 2026-11-29)

- **The embodiment of agent skills.** Ultra is the best skills in the world working inside one
  long-running session. It is built for the long run, and is not expected to pay off on short tasks.
- **Skill-first planning, once, at the start.** One plan that says, in plain language:
  - which skills will be summoned, and when;
  - how the campaign will be run: operations, governance, and the loop it repeats;
  - how many converge/explore swings it expects before the goal is met.

  For a 100-issue goal, the plan is an abstract pattern (resolve → review → loop), not 100 small
  plans. It names real skills, for example `obra/superpowers` to plan and execute and `t3dotgg/sol-loop`
  for reviews. Skills carry engineering practice a general agent can miss.
- **Variations are part of approval.** When the Tree has more than one fitting suite, the plan
  offers variants (for example `obra/superpowers` or `garrytan/gstack`). The person picks one.
- **Judgement stays with the agent.** When a suite's workflow doesn't fit an issue, the agent uses
  only the part that does, and composes its own mix on the fly.
- **Automatic by default.** The agent drafts amendments from what the person says and from what it
  learns. It asks only when a change would widen what was approved.
- **Heaven asks, Hell explores, and you can see which.**
  - Converge (Heaven): the agent asks the person a few questions at a time, in the harness's own
    question dialog.
  - Explore (Hell): the agent roams and summons on its own.
  - The current mode is always shown.
- **Session-only** (FD-5 stands). The campaign lives and ends with the session; a resume brings it
  back.

## 3. Standing orders this reshape keeps

These come from the lexicon (`gaia-research/founder/LEXICON.md`), the ratification (N13 and
earlier), the 2026-11-15 rulings (FD-0 to FD-10) and #126's invariants. The reshape does not change them.

- **The line.** One ladder, `zero · low · med · high · xhigh · max · ultra`. A session sits at
  one rung. No rung carries a count and no summon is capped. Nothing on the line refuses (N13).
- **Names.**
  - Heaven = converge = lower skill entropy; Hell = explore = higher (FD-6).
  - "Ratify" stays out of shipped copy.
  - `/summon` is the mechanic. Skill entropy is not measured today, and no surface may present it
    as measured.
  - Banned names stay banned.
- **Retrieval first** (INV-U1, K1). Skill-first planning *is* this invariant: the plan is built
  from what reconnaissance found.
- **Cards first, bodies just in time** (INV-U2, K2). The plan names skills; a body comes into
  context only when its phase starts.
- **Scores are not behaviour** (INV-U3, K4). Scores, margins and no-match outcomes never steer the
  campaign or become campaign events.
- **Lenses stay separate and honest** (INV-U4, U5, U11, K5, K6, K13). Arbor is consumed, never invented.
  There is no master score. A missing lens is said once, plainly, not repeated on every line.
- **Human-led stays human-governed** (INV-U6, K3). A `disable-model-invocation: true` skill is used
  only when the approved plan names it for a stated situation, or when the person picks it at a
  converge question.
- **Skills advise; they gain no authority** (INV-U13, K11). Nothing a skill says can approve or
  widen the plan.
- **State is mechanical** (INV-U12, K9). The plan and progress live in the session directory and
  survive compaction and resume. No prose in context is the source of truth.
- **Verification closes work** (INV-U15, K14). Acceptance commands are never weakened to finish faster.
- **Hold is valid; recover and reopen are explicit** (INV-U9, U10). Every recover or reopen comes
  with a one-line reason.
- **The Tree owns skill facts** (2026-11-22). Suites, skills and their facts come from the Tree
  index (`suiteComponents` included). Skill Heaven keeps no list of skills or suites, so the
  plan's suggestions are retrieval results, never a curated table.
- **P3.** Never mutate the person's `~/.claude`, settings or skills.
- **Two-number doses.** The approved standing dose is 1,526 chars4 tokens (D-081). A smaller
  controller must not raise it.

## 4. What changes

| # | Today | After the reshape | Ruling |
|---|---|---|---|
| R1 | A JSON charter rendered as a 13-section block inside a tool result, which the harness truncates | **One plan in plain language** (`plan.md` in the session directory), printed whole by the agent as its own message, with a short machine part (`plan.json`: phases, skills per phase, what runs on its own, what needs the person, bounds) | founder direction |
| R2 | An elicitation form full of hashes, channel and attribution text | **One plain approval:** "Start this plan with variant B? Approve · Change · Stop". The digest is recorded in the trace and never shown | founder direction |
| R3 | Each amendment returns the campaign to DECISIONS and waits for a new `decide` | **Agent-drafted amendments.** A change inside the approved plan (reorder, swap a skill within the chosen suite, tighten) is applied and noted without stopping. Only a widening asks: a new human-only action, a new human-led skill, or scope beyond the goal | founder direction |
| R4 | Mode is a state name in a digest (`effective=med`) | **Converge or explore is visible at every step**, in the agent's status line and every campaign result. Converge asks through the harness's native question dialog; explore summons on its own | founder direction |
| R5 | A unit reported `needs-human` is parked silently | **A unit that needs the person becomes a converge question**, batched with others, asked at once | founder direction |
| R6 | The server refuses decisions under herdr or tmux (D-010) | **herdr is allowed.** The environment is recorded, not refused. Rule kept: an answer made by an agent or a test driver is labelled as such, and never counted as the person's | *to confirm* (founder said "use herdr") |
| R7 | The 13-step `proof-check` gate | **The founder's acceptance run (§6) is the gate.** The trace stays as evidence; `proof-check.mjs` and its fixtures are retired | *to confirm* |
| R8 | Reconnaissance sends issue-title labels | **Reconnaissance asks per phase, in natural requests** ("plan and execute a multi-step implementation with review checkpoints") and returns **suite cards** when a suite's hub matches. The floor stays as it is unless #296 decides otherwise | phrasing: ours; floor: *founder* (#296) |
| R9 | 20,481 lines of campaign source | **A new, smallest controller** written to this spec. It reuses what is proven (session re-attach, summon preview, the fold-over-trace engine pattern, the human-led gate) and deletes the rest in the same series (`git rm`, history kept) | *to confirm* |

**Approval paths.** Approval keeps design rule 3 of the old plan: the agent has no tool that
approves. The one approval and any widening come through the server's own form, which only the
person answers. Converge questions about the work itself are inputs, not grants of authority, so
the native question dialog is right for them. The agent passes the answers on, and they are
recorded as the agent passing on the person's answer.

## 5. The smallest controller

**States**

```
PLANNING ──approve──► RUNNING ──► DONE
   ▲                    │ ├─ explore   (roams, summons)
   └──── change ────────┘ ├─ converge  (asks a few questions)
                          └─ hold      (waiting on the person)
                       └──► STOPPED · ENDED_WITH_SESSION
```

**Operations**
- **`plan`** (agent):
  - runs reconnaissance per phase and per suite;
  - writes `plan.md` and `plan.json` with the variants;
  - returns the plan text for the agent to print whole.
- **`approve`** (the person, through the server's form): once, picking a variant. **`widen`** works
  the same way, and is rare.
- **`step`** (agent): one call to report the last unit's outcome, change mode or amend inside the
  envelope, and get the next unit. It returns a one-line digest (`Ultra · explore · phase 2/4 ·
  unit 7/31 · gstack/review summoned`).
- **`status`** (anyone): read-only.

**Kept from today:** the fold over an append-only trace (pure engine), session-only life with
re-attach on resume, the summon preview path, the human-led gate, and the Console hook that puts the
digest back after compaction.

**Cut:**
- charter hash chains on every load;
- the operator-provenance machinery beyond one form;
- incident packet ceremony;
- lens lists on every line;
- the 13-step checker;
- the copy-gate allowlist for campaign copy.

**Size budget (a target to measure against, not a cap in code):**
- controller source under 4,000 lines;
- tests that cover behaviour rather than restating evidence;
- standing dose not above 1,526.

## 6. Acceptance (the finish gate for the merge)

The founder runs it in **herdr**, in a Claude Code session on the **separate test account
switched in with cswap** (approved for testing, 2026-11-29). The test session loads the build for that session
only (`--plugin-dir`), in its own folder, so nothing shared is installed or changed.

1. `/skill-ultra <real goal>`. Within the first turn, the whole plan is on screen and readable:
   - the strategy and the loop it repeats;
   - phases, with the skills for each phase, when they come in and why;
   - at least two variants when the Tree has two fitting suites;
   - what runs on its own, and what needs the person.
2. The founder approves once and picks a variant. No hashes on screen.
3. Each phase summons the skills the plan named, from the Tree, when that phase starts.
4. The mode is visible throughout. Explore summons on its own; converge asks a few questions at a
   time in the native dialog.
5. The founder changes something in plain words mid-run. The agent amends and keeps going; only
   a widening asks.
6. A failing unit recovers or reopens with a one-line reason.
7. `/compact`, and later `/exit` and resume: the campaign carries on by itself.
8. It ends DONE or STOPPED, with a summary: what got done, what waits on the person, which skills
   were used and where.
9. **The founder's verdict is the gate.** The trace is kept as evidence; no transcript or private
   path is committed.

**Automated end-to-end test** (orchestrator, during the build):
- the same scenario in a herdr pane on the same account;
- answers marked `test-driver`, never counted as the founder's;
- run on every controller PR before review.

## 7. Phases to the finish line

**Phase A: reconcile**
- This plan approved, and ledger D-081 to D-083 recorded.
- A reconciliation table: every 2026-11-15 ruling and campaign decision (FD-0 to FD-10, D-001 to
  D-083) marked kept, superseded or retired, with the reason.
- A lexicon delta prepared for `gaia-research`, for the founder to merge:
  - the `ultra` and `/skill-ultra` entries stop saying "heuristics not built" only when Phase C
    lands;
  - "charter", "incident" and "decisions step" leave shipped copy, in plain words;
  - no new coined terms.

**Phase B: the smallest controller merges to main.** One unit per PR, reviewed under D-076:

| Unit | What | Depends on |
|---|---|---|
| B1 | Reach for Ultra: natural-request phrasing per phase, suite cards from `suiteComponents` | — |
| B2 | Engine and store: states, trace, resume (re-uses the proven re-attach) | — |
| B3 | `plan`: reconnaissance per phase and suite → `plan.md`, `plan.json`, variants; printed whole | B1, B2 |
| B4 | `approve` and `widen`: one plain form; herdr allowed and recorded (R6) | B2 |
| B5 | `step`: run loop, modes, converge questions, recover and reopen, digest line | B2, B4 |
| B6 | The test harness: herdr + the cswap test account + `--plugin-dir` + own folder; the automated scenario | B3–B5 |
| B7 | Remove the old campaign code, checker, fixtures and evidence-only tests; update the command text | B5, B6 |

The gate for the merge is the founder's acceptance run (§6) on the B7 build.

**Phase C: the polish session → the finished product**
- the Console and statusline show the mode;
- site and command copy say what is now true;
- `CONTROL-PLANE.md` and `STEERING.md` are rewritten to match;
- #296 floor decisions, #208, F21;
- the lexicon delta lands.

Done means the product works end to end, not as a prototype.

## 8. Open for the founder

1. **R9:** write the smallest controller fresh and delete the old one (recommended), or carve the
   old one down.
2. **R7:** retire `proof-check` and the 13-step gate in favour of the acceptance run (recommended).
3. **R6:** allow herdr and record it (recommended). The rule that agent or test-driver answers are
   never counted as the person's stays.
4. **R8 / #296:** ship phrasing and suite cards first, and leave the floor as it is (recommended),
   or decide the floor now.
5. **Variants:** offered only when the Tree has two or more fitting suites, with the agent's
   recommended one first (recommended).
