# Skill Ultra (#126): reconciliation against the 2026-11-29 reshape

The yardstick is `docs/plans/2026-11-29-skill-ultra-reshape-126.md`: what Ultra is now (§2), the standing orders it keeps (§3), the rulings R1 to R9 (§4, §8) and the phases (§7). Every ruling and decision in `campaign.json` is marked **kept**, **superseded**, **retired** or **unclear**, with a one-line reason. "Kept (record)" means the entry is history and stays true as history, but binds nothing today. History is never deleted; "retired" only means the step is finished and nothing replaced it.

Counts, over 104 rows: kept 25, kept (record) 18, superseded 47, retired 14, unclear 0 (FD-1 and FD-7 ruled by the founder on 2026-11-30, D-087). The rows cover all 93 ledger entries; FD-0 to FD-10 share one ledger entry, and FD-6 is split in two because its two halves got different verdicts. A decision whose accepted code is removed in B7 (R9) is marked superseded; a merge or acceptance that only records what landed is marked kept (record).

| ID | Date | What it said (15 words or fewer) | Verdict | Reason / replaced by |
|---|---|---|---|---|
| FD-0 | 2026-11-15 | Continue the masterplan; compaction probes use a multiplexer; herdr roster runs the PRs | **superseded** | Reshape replaces that plan's design, unit list and done-line; herdr is now allowed (R6). |
| FD-1 | 2026-11-15 | A decided campaign grants Hell's reach for automatic summons, this campaign only | **kept** | Founder 2026-11-30 (D-087): approving the plan pre-authorizes exploring, for the kinds of skills and explore rungs it states, that campaign only. Recorded in N14 (gaia-research#336). |
| FD-2 | 2026-11-15 | D5 governs the router | **kept** | Reshape leaves routing alone; the shared MCP and D5 still apply. |
| FD-3 | 2026-11-15 | Human-led skills inside a campaign only at convergence | **kept** | Reshape §3 keeps it. It adds one route: an approved plan may name one for a stated situation. |
| FD-4 | 2026-11-15 | Core stays hook-free; the Console plugin may carry a campaign hook | **kept** | Reshape §5 keeps the Console hook that restores the digest after compaction. |
| FD-5 | 2026-11-15 | Campaign state is session-only; a resume brings it back | **kept** | Reshape §2 says FD-5 stands. |
| FD-6a | 2026-11-15 | Converge = Heaven = low skill entropy; explore = Hell = high skill entropy | **kept** | Reshape §3 (Names) keeps the pairing. |
| FD-6b | 2026-11-15 | "Ratify" is renamed "decisions", with the name kept open | **superseded** | R2 replaces it with one plain approval; Phase A takes "decisions step" out of shipped copy. "Ratify" stays out (§3). |
| FD-7 | 2026-11-15 | A new N entry in the oracle, landing with U3 | **kept (rewritten)** | Founder 2026-11-30 (D-087): N14 rewritten for the reshape in gaia-research#336; lands with Phase C. |
| FD-8 | 2026-11-15 | Harness scope follows the environment: Claude Code in cloud; four harnesses under herdr locally | **kept** | Reshape §6 tests on Claude Code only, which this allows; nothing widens it. |
| FD-9 | 2026-11-15 | Proof target is this repo's backlog; founder states roster per run; no budget | **kept** | Reshape §6 still uses a real goal; roster and usage caps stay the founder's call. |
| FD-10 | 2026-11-15 | Execution environment left open; the preflight decides at run time | **superseded** | Reshape §6 and R6 fix it: visible herdr split pane, cswap test account, plugin-dir build. |
| FD-11 | 2026-11-16 | Approvals inside multiplexers: advanced opt-in only, not advertised; default keeps safeguards | **superseded** | R6/D-084: herdr allowed and recorded, not refused. Rule kept: agent or test-driver answers are labelled, never counted as the person's. |
| EXEC-DIRECTIVE | 2026-11-16 | One integration branch, one PR to main for founder merge; Terra reviews | **superseded** | Integration branch merged and deleted (D-078); reshape §7 uses one PR per unit, reviewed under D-076. No merge to main without founder order still stands. |
| VISIBILITY-DIRECTIVE | 2026-11-16 | Lanes and their harness calls run in visible herdr panes | **superseded** | Lane dispatch changed with the Claude Team (D-053, D-061). Visibility survives only for the §6 test run (visible split pane). |
| TABS-DIRECTIVE | 2026-11-16 | No pane limit; one herdr tab per lane; archive session logs for cost | **kept** | Not touched by the reshape; §6 only adds the visible split pane for the test run. |
| ROSTER-DIRECTIVE | 2026-11-16 | Pi ladder Luna, Hydrogen, Terra before Sol; one Pi lead at a time | **superseded** | Rosters were replaced by later teams (D-027, D-049, D-052). The one-Pi-team rule survives in D-051. |
| REVIEWER-DIRECTIVE | 2026-11-16 | Reviewer may use the shell; any lane may invoke it from bash | **superseded** | Terra is consumed (D-073); reviews are /code-review medium on Sonnet (D-076). |
| D-001 | 2026-11-16 | Merge unit PRs into the integration branch with local no-ff merges | **superseded** | Integration branch merged to main and deleted (D-078); reshape §7 is one PR per unit. |
| D-002 | 2026-11-16 | Keep the U1 server-option gate until U3 | **retired** | Done: U3 landed and the campaign tool is registered. |
| D-003 | 2026-11-16 | One git worktree per lane; the founder's main checkout is never touched | **kept** | Reshape does not change lane isolation; still the way to avoid collisions. |
| D-004 | 2026-11-16 | Run probe P1 (operator channel) now, in parallel | **retired** | Probe finished; what it found lives on in D-009 and D-010. |
| D-005 | 2026-11-16 | Merge the DASH lane (dashboard and log renderer) after an orchestrator check | **retired** | One-off merge; the ledger of record stays (reshape header). |
| D-006 | 2026-11-16 | Start U8 prep early; add the render half after U2 | **retired** | One-off sequencing; U8 integrated (D-023). |
| D-007 | 2026-11-16 | Let headless lanes finish; later lanes run in herdr panes, two at most | **superseded** | Superseded by D-008, which removed the two-pane limit. |
| D-008 | 2026-11-16 | One tab per lane; archive its session logs for cost and resume | **kept** | Operating habit, unchanged. Cost still comes from skill-cost. |
| D-009 | 2026-11-16 | Terminal input is not authentication; record attribution; test keystrokes never count as a person's | **superseded** | R6 and the cut of provenance machinery (§5). The labelling rule survives. |
| D-010 | 2026-11-16 | Fail closed under a multiplexer; unadvertised opt-in; person types the digest | **superseded** | R6 (herdr allowed, recorded) and R2 (digest never shown) replace it. |
| D-011 | 2026-11-16 | Dispatch three Antigravity lanes while OpenAI quota is out | **retired** | One-off dispatch. Its session re-attach facts are reused by B2. |
| D-012 | 2026-11-16 | Accept U0a (campaign engine) after a full matrix and Terra confirmation | **superseded** | Engine code is rewritten fresh (R9); only the fold-over-trace pattern carries over. |
| D-013 | 2026-11-16 | Return U0b to its lead: session-id-hermetic tests, re-attach proof | **kept (record)** | History. Session re-attach is one of the pieces the reshape reuses (§5). |
| D-014 | 2026-11-18 | U7 bumps version and changelog only; no tag, no publish, no marketplace push | **kept** | Agents still make no release; the U7 step itself is done. |
| D-015 | 2026-11-18 | Founder runs the proof outside herdr and tmux, no opt-in | **superseded** | R6 allows herdr; R7 retires the proof gate. The founder's supervised run moves to Phase C (§6). |
| D-016 | 2026-11-18 | Merge main into integration (no-ff) after the Lucia design change | **retired** | One-off merge on a branch that is now deleted. |
| D-017 | 2026-11-18 | Squash-merge #269 to main on founder instruction; reconcile integration | **kept (record)** | History: the patch is on main. |
| D-018 | 2026-11-18 | Pi lead Gemini 4 Argon High; set worker roster L1 to L4 | **superseded** | Superseded by D-027, then by later teams (D-052). |
| D-019 | 2026-11-18 | Merge #270 (Safari fix) after removing screenshots from git | **kept (record)** | History: on main. Screenshots stay out of git. |
| D-020 | 2026-11-18 | Accept U0b (store, session re-attach, status, CLI); unblock U1 | **kept (record)** | History. Re-attach is reused (§5); the store is replaced under R9. |
| D-021 | 2026-11-18 | Accept U1 (campaign open, recon, status) after three review rounds | **superseded** | Old campaign code goes in B7 (R9). |
| D-022 | 2026-11-18 | Accept U2 (manifest build and renderer) | **superseded** | Old campaign code goes in B7 (R9); R1 replaces the rendering. |
| D-023 | 2026-11-18 | Accept U8 (Arbor refresh, declared claims, #253 doc fix) | **kept (record)** | History. Arbor data is consumed, never invented (§3). |
| D-024 | 2026-11-19 | Hydrogen xhigh takes over as Pi lead after Argon is refused | **superseded** | Superseded by D-027 and the later team changes (D-052, D-061). |
| D-025 | 2026-11-19 | Add a final full-scope Terra review of integration against main | **retired** | Overtaken by the founder's merge; D-078 says it is not run after the fact. |
| D-026 | 2026-11-19 | Accept U3 after tightening the multiplexer opt-in to an exact match | **superseded** | The opt-in check is replaced by R6. The N14 draft is the open question under FD-7. |
| D-027 | 2026-11-19 | All lanes become agy Hydrogen xhigh sessions; Pi team and Argon dropped | **superseded** | Replaced by later teams (D-049, D-052, D-061); rosters are kept as named teams. |
| D-028 | 2026-11-19 | Accept U4 (work-unit queue, receipts, steering wiring) | **superseded** | Old campaign code goes in B7 (R9); B5 `step` replaces the queue. |
| D-029 | 2026-11-21 | Orchestrator seat moves to Fable 5.2; new lane roster after quota walls | **superseded** | Replaced by the Claude Team (D-052, D-061). |
| D-030 | 2026-11-21 | Slice the full-scope Terra review by path, in two phases | **superseded** | Terra is gone (D-073); reviews follow D-076. |
| D-031 | 2026-11-22 | Accept repair lane 1 (receipt replay and related findings F3 to F9) | **superseded** | Receipt replay and approval-record code is removed under R9 and B7. |
| D-032 | 2026-11-22 | Accept U6 (question packets, called "incident packets", and answers) | **superseded** | Cut in §5 ("incident packet ceremony"); R5 turns blocked units into converge questions. |
| D-033 | 2026-11-22 | Accept repair lane 3 (findings F12 to F16 on decide, amend, recon) | **superseded** | Decide and amend are replaced by approve and widen (R3); recon is rewritten (R8). |
| D-034 | 2026-11-22 | Accept repair lane 4: probe records separate committed signals from observations | **kept (record)** | History: the probe records stay as evidence. |
| D-035 | 2026-11-22 | Dispatch repair lane 5 for delta findings; merge after U5 | **retired** | One-off dispatch; lane merged (D-039). |
| D-036 | 2026-11-22 | Split repair work; approved plan becomes the only source of acceptance commands | **superseded** | The old approval record is replaced by plan.json (R1). Verification closing work is kept (§3). |
| D-037 | 2026-11-22 | Accept U5 (summon gate under a campaign) | **superseded** | Campaign code goes under R9. The human-led gate and summon preview are reused. |
| D-038 | 2026-11-22 | Windows installer CI job red on every PR; recorded, not repaired here | **retired** | One-off CI note; D-078 records CI repair in #292. |
| D-039 | 2026-11-22 | Merge repair lane 5 (F13b, F12b, F9b) | **superseded** | Its recon and decide fixes fall under R8 and R9. |
| D-040 | 2026-11-22 | Open repair lane 6 for ten findings; F17 and F26 rulings | **superseded** | F26 replaced by D-042; F17 (multiplexer check) replaced by R6. |
| D-041 | 2026-11-22 | Delta slices pass; three test findings added to lane 6 | **retired** | One-off review step. |
| D-042 | 2026-11-22 | Checkpoints need no approval, agent channel only; interim table gate for automatic path | **superseded** | Table replaced by D-045 and D-047; the new controller has no checkpoint operation (§5). |
| D-043 | 2026-11-22 | Narrow the receipt store checks to attested or replayed only | **superseded** | Receipts store goes with the old controller (R9). |
| D-044 | 2026-11-22 | Refuse campaign open under a multiplexer without the opt-in (F32) | **superseded** | R6: herdr is allowed and recorded. |
| D-045 | 2026-11-22 | Tree owns skill facts; no reviewed label; Arbor carries stamps; handoff preserved | **kept** | §3 "The Tree owns skill facts". |
| D-046 | 2026-11-22 | Tree gets an invocation field for now; stamps will be authoritative later | **kept** | Stamps still not built. Its roster half is replaced (D-052). |
| D-047 | 2026-11-22 | Arbor and the Tree are canon; runtime follows the canon Tree | **kept** | §3 keeps it. |
| D-048 | 2026-11-22 | The Tree builds the index; ranker, floor and benchmark stay in skill-heaven | **kept** | R8 works on the floor, which stays here by this ruling. |
| D-049 | 2026-11-22 | Archive the agy lanes; Pi on openai-codex only, Sol lead | **superseded** | Replaced by D-052 and the Claude Team. |
| D-050 | 2026-11-22 | Lane 6 owns one core test file; Tree branch names fixed | **retired** | One-off ownership call. |
| D-051 | 2026-11-22 | Stop and pause after five Pi leads were launched at once | **kept** | The rule it restated (one Pi team at a time) stands. The pause ended in D-052. |
| D-052 | 2026-11-22 | Resume; rosters are recorded as named teams and never removed | **kept** | Still how rosters are kept. |
| D-053 | 2026-11-22 | Claude Team: Sonnet lanes, Haiku in herdr, orchestrator runs /code-review | **superseded** | Lane model carried on in D-061. Review part replaced by D-056, D-073, D-076. |
| D-054 | 2026-11-22 | Accept repair lane 2 (PR #282) and merge into integration | **superseded** | Its engine and approval-record fixes go under R9. |
| D-055 | 2026-11-22 | Accept repair lane 6 (PR #283); publish-class table deleted | **kept (record)** | The table deletion matches "the Tree owns skill facts"; the rest of its code falls under R9. |
| D-056 | 2026-11-23 | Reviews go back to Terra via pi-reviewer; re-review lane 2 and 6 changes | **superseded** | Terra consumed (D-073); then D-076. |
| D-057 | 2026-11-23 | Antigravity Team active: Neon orchestrator, Hydrogen High agents | **superseded** | Replaced by D-061. |
| D-058 | 2026-11-23 | Accept the Tree PR for human-led claims (#2492); founder merges | **kept (record)** | History: merged with the Tree dev branch (#2523, D-078). |
| D-059 | 2026-11-23 | Accept repair lane 7 (PR #287): fixes on lanes 2 and 6, store loader | **superseded** | Store loader and related code go under R9. |
| D-060 | 2026-11-23 | Accept the Tree PR for the retrieval index (#2490); founder merges | **kept (record)** | History: merged (D-078). The Tree-built index is what R8 tunes against. |
| D-061 | 2026-11-23 | Claude Team active again: Sonnet for most lanes, Opus for architecture | **kept** | Current team; rosters are kept as teams (D-052). |
| D-062 | 2026-11-23 | Accept and merge U7 (compaction probes, Console hook, release readiness) | **kept (record)** | History. The Console hook is kept (§5); its text follows the new states in Phase C. |
| D-063 | 2026-11-23 | Accept P2 to P5 as measured; P4 stands as a negative result | **superseded** | Part on P4 replaced by D-064. P2, P3 and P5 acceptance stood. |
| D-064 | 2026-11-23 | Founder: "Hook is needed"; redesign the compaction hook | **kept** | §5 and Phase C keep the Console hook. |
| D-065 | 2026-11-23 | Accept and merge U10 (runtime follows the canon Tree) | **kept (record)** | History; matches "the Tree owns skill facts". |
| D-066 | 2026-11-23 | One more hook design (D2), then stop | **retired** | Executed; D-067 holds the result. |
| D-067 | 2026-11-23 | Accept and merge U7H: hook adds a queue note after compaction | **kept (record)** | History. Note wording describes old states; it is rewritten for the new ones in Phase C. |
| D-068 | 2026-11-23 | Correct command permissions to list both install names of the summon tools | **retired** | Executed (D-069); no ruling left open. |
| D-069 | 2026-11-23 | Accept and merge PERM: four commands list both tool names | **kept (record)** | History: on main. |
| D-070 | 2026-11-23 | Scope the proof-check provenance scan to real sources | **superseded** | proof-check is retired (R7). |
| D-071 | 2026-11-23 | Keep eight site lines as demo copy until Phase 3; pinned by copy-gate test | **superseded** | Copy-gate allowlist is cut (§5); Phase C revisits site and command copy. |
| D-072 | 2026-11-23 | Review slice mis-pointed; wait, no substitute reviewer or quota workaround | **kept** | The rule against quota circumvention and silent harness substitution still stands. |
| D-073 | 2026-11-23 | Terra consumed; fall back to /code-review medium | **superseded** | Narrowed by D-076 (run by a Sonnet agent). |
| D-074 | 2026-11-23 | Resume after a pause; same roster; review PR #290 at medium | **retired** | One-off resume. |
| D-075 | 2026-11-24 | proof-check scans structured fields and unparseable sources only | **superseded** | proof-check is retired (R7). |
| D-076 | 2026-11-24 | Reviews: /code-review medium on Sonnet agents; skip-scope label on Tree PRs | **kept** | §7 reviews Phase B units under D-076. |
| D-077 | 2026-11-24 | Accept U9 Phase 1 (proof runbook and proof-check) after 15 rounds; merge | **superseded** | proof-check and its fixtures are retired (R7, B7). |
| D-078 | 2026-11-28 | Founder merged #256, #292 and Tree #2523; remaining phases continue as PRs to main | **kept (record)** | History: where the campaign landed. The D-025 gate it overtakes is under D-025. |
| D-079 | 2026-11-28 | Native work units (U11) after proof run 1 stopped at RECON; #296 filed | **superseded** | Unit design replaced by R9; reach fix is B1 (R8, #296). |
| D-080 | 2026-11-28 | Accept U11 native work units (PR #297); stays draft | **superseded** | The controller it extends is rewritten (R9). |
| D-081 | 2026-11-29 | Standing dose of 1,526 chars4 tokens approved; a later controller must not raise it | **kept** | §3 two-number doses and §5 size budget keep it. |
| D-082 | 2026-11-29 | Founder proof run 2: INCOMPLETE; verdict on UX; reach audit | **kept (record)** | History: the evidence the reshape starts from (§1). |
| D-083 | 2026-11-29 | Reshape: skill-first plan, suite variants at approval, smallest controller | **kept (record)** | History. The suite-variants part is replaced by D-084 (alternatives in plain words). |
| D-084 | 2026-11-29 | Founder rulings R6 to R9 and alternatives instead of suite variants | **kept** | The reshape itself (§4, §8). |
| D-085 | 2026-11-29 | Accept B1 and B-core after the first automated end-to-end run | **kept (record)** | History: scenario items 1 to 5 and 8 passed; 6 and 7 were left open. |
| D-086 | 2026-11-29 | Run scenario items 6 and 7: recover, reopen, compact over 200k, resume; all pass | **kept (record)** | History: §6 items 1 to 8 now pass across D-085 and D-086. |

## Still binding after the reshape

**The line and the names**
- One ladder, `zero · low · med · high · xhigh · max · ultra`; a session sits at one rung; nothing on it refuses (reshape §3).
- Heaven means converge (lower skill entropy); Hell means explore (higher) (FD-6a). "Ratify" stays out of shipped copy.
- D5 governs the router (FD-2).

**Who decides what**
- The campaign is session-only; a resume brings it back (FD-5).
- Human-led skills are used only at a converge question, or when the approved plan names one for a stated situation (FD-3).
- The Console plugin may carry a hook; core stays hook-free (FD-4, D-064).
- Nothing merges to main without the founder's order; agents make no tag or publish (D-014).
- Answers typed by an agent or a test driver are labelled as such and never counted as the person's (R6, from D-009 and FD-11).
- The founder states the roster per run, and usage caps are the pause (FD-9). Rosters are kept as named teams (D-052). One Pi team at a time (D-051). The Claude Team runs lanes (D-061).
- Reviews are `/code-review` medium on Sonnet agents (D-076). No quota workarounds or silent harness swaps (D-072).
- Lane work stays in its own worktree (D-003); lane session logs are archived for cost (D-008, TABS-DIRECTIVE). Cost comes from skill-cost.

**Where skill facts live**
- The Tree owns skill facts and consumes Arbor; Skill Heaven keeps no list of skills or suites (D-045, D-047).
- The Tree builds the retrieval index; the ranker, the floor and the benchmark stay in skill-heaven (D-048). Stamps are still not built, and the invocation field is only a stand-in for them (D-046).

**Cost and size**
- The approved standing dose is 1,526 chars4 tokens; a smaller controller must not raise it (D-081).

**Reshape itself**
- D-084 (R6 to R9 and alternatives instead of suite variants) governs Phase B and Phase C.
- Records still true as history: the proof runs and the reach audit (D-082), the reshape direction (D-083), the first automated runs (D-085, D-086), and the merged Tree and plugin work listed as kept (record).

**Still to settle**
- FD-1: whether approving a plan still grants Hell's reach for that campaign only.
- FD-7: whether the draft N14 entry is rewritten or dropped.
