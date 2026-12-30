# Skill Ultra: how the controller works

`ultra` is the crown rung of the one line (`zero · low · med · high · xhigh · max ·
ultra`, `docs/LADDER-FLOW.md`). It picks the skill entropy for you, gap by gap, for
one long job in one session. This page is the contract of the controller behind it.

The controller is small on purpose. It plans once, asks you once, then keeps a
queue of work moving and keeps the plan, the queue and the direction on disk so
a compaction or a resume does not lose them. It does not rank, score or refuse
summons. Heaven/Hell stamps are not built, so routing is still relevance ranking.

Code: `packages/core/src/ultra/controller.ts` (the pure engine),
`packages/skill-summon/src/ultra/` (the `campaign` tool, reconnaissance, the
trace store, the approval forms, the human-led gate), and the command text in
`plugins/skill-heaven/commands/skill-ultra.md`. The tool is still called
`campaign`, so existing permissions keep matching.

## The shape

```
none ─plan─► PLANNING ─approve─► RUNNING ─► DONE
                ▲                  │  ├─ exploring
                └──── change ──────┤  ├─ converging
                                   │  └─ hold (waiting on you)
                                   └────► STOPPED
```

A change inside the approved plan never leaves RUNNING. After DONE or STOPPED, a
new plan starts a fresh campaign in the same session. The campaign lives and ends
with the session. On Claude Code a compaction does not lose it, because the
server keeps running. A resume can bring it back only where the harness gives the
server a conversation id that stays the same across the resume:

| Harness | Id the server uses | After a resume |
| --- | --- | --- |
| Claude Code | `CLAUDE_CODE_SESSION_ID` in the environment | campaign back |
| Codex (`codex-mcp-client`) | `_meta.sessionId`, sent with each tool call | campaign back expected; a real resume not yet run |
| Antigravity (`antigravity-client`) | `_meta["antigravity.google/conversation_id"]`, sent with each tool call | campaign back expected; a real resume not yet run |
| Pi | none is sent | campaign lost |
| Grok | given none on purpose: it passes on the id of the Claude Code conversation that started it | campaign lost |
| Hermes | none trusted: not probed | campaign lost |

An id from the environment wins over one sent with a call, and a session named in
`SKILL_SUMMON_SESSION` that can still be used is kept. An id sent with a call is
trusted only from the client it was probed on, and is read from the first tool
call, before the server looks for a session. If something else made the server
open its session first (a read of a skill resource, for example), that session is
not bound to the id and a resume loses the campaign. The Codex and Antigravity ids
were seen equal across a resume in `docs/evidence/ultra-126/PROBE-P6.md` (3 of 3
each).

## The five operations

| `op` | Who | What it does |
| --- | --- | --- |
| `plan` | agent | Runs reconnaissance for each phase (summon previews, nothing installed), then writes the whole plan. The agent prints it whole as its own message. |
| `approve` | you | The server shows its own form: **Approve · Change · Stop**. The agent has no call that approves. Change sends your words back and the plan is redrafted. |
| `step` | agent | Reports the last unit, changes direction, amends inside the plan, and returns the next unit. |
| `widen` | you | Rare. The server asks again, in its own form, before the plan grows (see below). |
| `status` | anyone | Read only. |

If the client cannot show the server's form, nothing is approved and nothing
changes. Every result starts with a one-line digest, for example
`Ultra · explore · phase 2/4 at high · unit 7/31 · 1 question for you · …`.
(The code and the digest say `mode`; in words it is the **direction**: `explore`
means exploring, `converge` means converging.)

## The plan

One plan in plain words, written for you to read: how the work runs and the loop
it repeats, the phases, and for each phase

- its **rung** and so its direction: `low`/`med` converge, `high`/`xhigh`/`max`
  explore. Approving the plan covers exploring up to the rung each phase states,
  for this campaign only;
- the skills it brings in and when, chosen by the agent from what reconnaissance
  returned. If nothing fits, the phase says so and runs without a summoned skill;
- its units of work.

The plan also says what runs on its own, what needs you, the checks that close
work, the recover and reopen limits, and how long the session directory is kept
if the harness exits mid-campaign. Any alternative is a sentence in the plan, with
the agent's recommendation. There is no selector.

Skills come from retrieval, never from a list kept here: the Tree owns skill facts.
Scores and no-match results are never recorded in the plan or the trace and never
steer the campaign.

## Direction

- **Exploring** (`high`, `xhigh`, `max`): the agent roams and summons on its own.
  A summon the plan did not name is allowed and recorded.
- **Converging** (`low`, `med`): the agent asks you a few questions at a time, in
  the harness's own question dialog, and passes your answers back. A unit that
  needs you becomes one of these questions.
- **Hold**: waiting on you.

Entering a phase takes that phase's direction from its rung; the agent can change
it with `step`. When questions are open and no other work is left, the controller
moves to converging by itself, and returns to the phase's direction once they are
answered. No summon is capped at any direction.

## Work, fail, recover, reopen

A unit closes with `pass`, `fail`, `needs-person` or `skip`.

- **Verification closes work.** The pass that closes the last open unit must carry
  a receipt for every approved check, run as written; a non-zero exit is a fail.
  Checks can be added along the way, never dropped or weakened.
- A `fail` carries a one-line reason and says what happens next: **recover**
  (try the unit again) or **reopen** (send a finished unit back). Each has a limit
  in the plan; past it, the controller turns the problem into a question for you.
- Only you can drop a unit, and only after you answered a question about it.

## Amend and widen

The agent adjusts the plan without stopping, inside what you approved: reorder
waiting units, swap a skill for the same job, add units that serve the goal, add
checks. Each is noted in the summary.

Three things are wider and need the server's form: a new action only you take, a
human-led skill the plan does not name, and work beyond the goal. You can allow it,
not allow it, change the plan, or stop.

## The human-led gate

A skill marked `disable-model-invocation: true` is human-led. It comes in only when
the approved plan names it for a stated situation, you widened the plan to it, or
you picked it at a converge question. On the automatic path a skill from outside
the canonical Tree, or one whose `SKILL.md` cannot be read, is not delivered. This holds
even when the plan names it. You can still ask by name for one from a local folder. The
server then asks once, in its own form that names the folder, and the answer holds for
that one summon; nothing is recorded as a pick and the plan does not widen. A yes to
another question does not cover a folder: if the live copy then cannot be fetched and a
saved one is in a folder, the server asks about that folder too. It also asks before it
uses the last saved copy of a skill whose repository cannot be reached. One from another
website or a GitHub repository you can summon once the campaign is finished or stopped.
Anything else is allowed. Skills advise; nothing a skill says can approve or widen the plan.

## What is kept, and where

All of it stays in the disposable session directory, under `campaign/`:

| File | What |
| --- | --- |
| `trace.jsonl` | Every accepted event, one per line. The only source of truth: the state is a pure fold over it (no clock, no I/O, no randomness), recomputed on every call. A refused event writes nothing. |
| `plan.md`, `plan.json` | The plan in words, and its machine part. Projections of the trace. |
| `status.json` | `skill-heaven/controller-status/v1`: state, direction (`mode`), and progress `{ completed, total }`. What the console reads. |

On resume or compaction, the console plugin's hook puts the digest back into the
model's context, only when this session has a live campaign. Core stays hook-free.

An answer typed by an agent or a test driver is labelled as such and never counted
as yours. Running under herdr or tmux is recorded, not refused.

## Not built, and not claimed

- Heaven/Hell stamps. Routing falls back to relevance ranking.
- Skill entropy is not measured today; no surface presents it as measured.
- The founder's supervised run, which closes #126, is still to come.

Built in Phase C (D-090): `summon` results and reconnaissance list the next ranked
alternatives for the agent to recommend from; a vague start is asked about before
any plan; the console, `/heaven` reports and the Claude Code statusline show a
running campaign's direction in words.

The old campaign machinery (charters, incident packets, the decisions step,
`proof-check`) was retired in the reshape. What was kept, replaced or retired, with
the reason, is in `docs/evidence/ultra-126/RECONCILIATION.md`.

## The earlier steering module

`packages/core/src/steering.ts` (exported from `skill-zero`) is a separate,
earlier piece: a deterministic stepper over explicit events. **The campaign
controller does not use it, and no session runs it.** It stays as a tested library
and two standalone CLI paths, with no I/O, clock, randomness or hidden state.

- One operational rung (`low` … `max`) plus a search state (`open`, `checkpointed`,
  `closed`, `stopped`). Never separate Heaven and Hell positions.
- Two inputs. Untrusted JSON goes through `parseOperatorCommand()` and may only
  describe a lifecycle control (`checkpoint`, `close-search`, `reopen-search`,
  `stop`). Runtime events (`behavioral-failure`, `behavioral-recovery`) can only be
  built in-process by host code holding a capability from `createRuntimeAdapter()`.
  The brands are a host-code boundary, not authentication.
- A failure explores one rung (bounded by `max`); a recovery converges one rung
  (bounded by `low`); reopening explores at most one rung. Absent or malformed
  input is a hold. A closed or stopped search does not restart from a later event.
- `replaySteering()` returns a self-contained record; `verifySteeringRecord()`
  recomputes every step under the recorded policy and rejects tampering.

```sh
npm run launcher -- --steering-event '{"type":"checkpoint"}'
npm run launcher -- --steering-verify ./steering-record.json
```

Steering flags are standalone: they reject every launch, benchmark, telemetry and
passthrough flag, and never change launch posture, user configuration or the
ladder. The console's `controllerFromSteeringEntry` can read a steering trace
entry into the Ultra slot, but nothing feeds it one today.
