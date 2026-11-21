# TREE-INDEX: the Tree builds and publishes the retrieval index, under Arbor (tier: heavy)

**You work in `gaia-skill-tree`, not in `gaia-skill-heaven`.** Your worktree is a checkout
of the Tree on branch `infra/arbor-ultra-126-retrieval-index`, cut from the Tree's
`origin/main`. Read the Tree's own `CLAUDE.md` first and follow it; where it and this
brief disagree, stop and report. Then read, in the Tree: `registry/arbor/README.md`,
`registry/arbor/contracts/`, and how the existing Arbor projections under
`docs/graph/arbor/` are generated and checked in CI.

Read-only, in the Skill Heaven integration checkout beside you (`../integration/`):

- `docs/SPEC.md` sections 3.2 to 3.4 (as amended 2026-11-22) and
  `docs/plans/2026-11-15-skill-ultra-campaign-126.md` section 5.10
- `docs/evidence/ultra-126/campaign.json`, decisions D-047 and D-048
- the pipeline you are moving: `packages/core/scripts/{snapshot-corpus,expansion-plan,filter-expansions,build-skill-index,check-index-freshness}.ts`,
  `packages/core/src/retrieval/{build-index,schema,version}.ts`, and its data
  `packages/core/bench/corpus/{named-projection.json,expansions.json,expansions.raw.jsonl,expansions.rejected.json}`
- the artifact it produces today: `plugins/skill-heaven/data/skill-index.json`
  (`gaia.skill-index/v2`)

## The ruling

The founder, 2026-11-22: the Tree is canon and owns everything on the skill side. The
retrieval index, generated expansions and terms included, "should be built by the tree
possibly in CI, not in skill heaven", and it "is now owned by Arbor". Skill Heaven will
read what the Tree publishes (its unit U10) and will stop building the file.

## Deliver, in the Tree

1. **The index as an Arbor projection.** A published artifact with the same schema
   (`gaia.skill-index/v2`) and the same content as today's, generated from the Tree's
   own records. Put it where the other Arbor projections are published and say where in
   the handoff. Its schema becomes a contract file beside the other Arbor contracts,
   closed to unknown fields like them.
2. **The build, in the Tree's CI.** Deterministic: from the Tree's current named
   records and the committed expansions, the same inputs always give the same bytes.
   CI rebuilds it on every change to a skill record or to the expansions and fails on
   drift, the way the Tree's other generated projections are gated.
3. **The expansions as Tree data.** Move `expansions.json` and its provenance
   (`expansions.raw.jsonl`, the rejected list, who expanded what) into the Tree under
   Arbor. Keep the fingerprint rule exactly: an expansion belongs to the source text it
   was generated from; when that text changes, the expansion is stale and the skill is
   published unenriched, never with the stale terms.
4. **The plan step.** A Tree command that says which skills have no expansion or a stale
   one (today's `expansion-plan.ts`). Generating new expansions stays a reviewed data
   change made by a person or an agent, not a CI step: CI must not call a model.
5. **Byte parity first.** Before anything else changes, show that the Tree build
   reproduces `plugins/skill-heaven/data/skill-index.json` byte for byte from the same
   Tree revision (`dc07528884a759dbd3668d4a0007469265ab396f`, v8.29.1) and the same
   expansions, **except** the two fields item 6 removes. Record the command and the
   digests in the handoff. Only then build it for the Tree's current revision.
6. **What does not move.** The admission floor and its calibration
   (`stats.floor`, `stats.floorCalibration`) are how Skill Heaven decides to refuse, not
   facts about skills: leave them out of the Tree's artifact and say so in the contract.
   The ranker stays in Skill Heaven. So does the benchmark and its gold set.
7. **No defaults for facts the Tree does not hold.** Today's builder writes
   `invocation: any` when the Tree gives no value, and the Tree's named records have no
   such field. Do not publish a made-up value: omit the field, and note it in the
   handoff for U10. Do not add a field to the named-skill schema.

## How to carry the code across

The builder is TypeScript in another repository. Choose the smallest honest way and say
why: port it into the Tree in the language the Tree's generators use, or carry the
TypeScript across as Tree-owned source with its tests. Either way the Tree must not
import from `gaia-skill-heaven` at build time, and byte parity (item 5) is the proof the
port is right. Bring the builder's tests with it.

## What not to do

- Nothing in `gaia-skill-heaven`: its side is unit U10.
- No change to any canonical skill record, to the named-skill schema, or to the site's
  visible pages.
- No model call in CI. No new runtime dependency for consumers.
- No merge, and no push to the Tree's `main`. The founder reviews and merges.
- No images, no private absolute paths, no credentials in any commit.

## Branch, pull request, review

**Branch name and the Tree's scope check (ruled 2026-11-22, D-050).** The Tree's
`branch-scope` CI accepts only its listed prefixes, so this lane's branch is
`infra/arbor-ultra-126-retrieval-index`. Your change crosses scopes, and your pull request goes into the
integration branch `dev/arbor-ultra-126`, not into `main`. The Tree's `CLAUDE.md` says
the integration branch does not have to be green, that branch scopes are for naming and
leniency is expected, and that the only CI that gates is integration into `main`. So a
red `branch-scope` check on your pull request into `dev/arbor-ultra-126` is accepted:
say so in the pull request body and in the handoff, do not add the `skip-scope-check`
label yourself (that is the founder's), and keep every other check green.

- Commit as you go. Push `infra/arbor-ultra-126-retrieval-index`.
- The integration branch is `dev/arbor-ultra-126` (create it from the Tree's
  `origin/main` if lane TREE-ARBOR has not already). Open a **draft** pull request from
  your branch into it, body written to a file and passed with `--body-file`.
- Review: Terra with `~/.pi/agent/bin/pi-reviewer`, from a
  shell, on your final HEAD, at most two source files per run, one file per tool call.
  Give it this brief's items 1 to 7 as the things to confirm. A run that returns
  `blocked: incomplete` is not a pass. Save each review, Terra's text unchanged, under
  your handoff folder.
- Handoff: `founder/reports/arbor-ultra-126-2026-11-22/INDEX-HANDOFF.md` in the Tree:
  where the artifact is published, the exact path a consumer reads, the parity proof,
  what U10 must know (fields omitted, the Tree revision field, how staleness shows),
  and what remains for the founder.

Report in the pane when done, exactly:

```
PR: <url>
Commit: <full sha>
Handoff: founder/reports/arbor-ultra-126-2026-11-22/INDEX-HANDOFF.md
Status: READY FOR REVIEW
```

or `Status: BLOCKED` with the reason. Keep your pane open afterwards.

## Team shape

Founder ruling D-049 (2026-11-22): you are a Pi lead, Sol at thinking `xhigh` on
`openai-codex`. Read `../integration/docs/evidence/ultra-126/briefs/COMMON.md`, sections
"Lane roster" and "If you are taking over a lane", and follow them: workers are
`worker-luna-shared`, `worker-terra-shared` and `worker-sol-shared` only, at the
thinking levels listed there; `advisor-astra-shared` for one specific fork if you need
it; the reviewer is Pi's `reviewer` agent through `pi-reviewer` with no `--agent` flag.
An earlier lead on Antigravity was capped minutes after starting; check the worktree
for anything it left. If `openai-codex` is capped, stop and say so.
