# TREE-ARBOR: propose Arbor claims for the skills a campaign must not summon by itself (tier: standard)

**You work in `gaia-skill-tree`, not in `gaia-skill-heaven`.** Your worktree is a checkout
of the Tree on branch `review/meta/arbor-ultra-126-human-led`, cut from the Tree's `origin/main`.
Read the Tree's own `CLAUDE.md` first and follow it; where it and this brief disagree,
stop and report. Then read, in the Tree:

- `registry/arbor/README.md` and `registry/arbor/contracts/`
- `founder/reports/arbor-i-seed-2026-11-10/HANDOFF.md`, all of it. Sections 3, 4, 5, 7
  and 12 are your method: you are extending that seed, the same way.

And, read-only, in the Skill Heaven integration checkout beside you
(`../integration/docs/evidence/ultra-126/`):

- `arbor-handoff/README.md` and `arbor-handoff/publish-class-rulings.json`
- `campaign.json`, decisions D-045, D-046 and D-047

## Why

The founder ruled on 2026-11-22 that the Tree is canon and owns every fact about a
skill; Skill Ultra consumes Arbor and keeps no list of its own. While building Skill
Ultra's summon gate, a lane classified the 400 catalog skills and flagged 66 as acting
outside the session (they publish, send, deploy, write credentials or migrate hosted
data). That table is being deleted from Skill Heaven. The founder wants what it knows
proposed to Arbor, on a branch the founder reviews, to merge together with the Skill
Heaven pull request.

## What to produce

Source-declared Arbor claims, in the seed's exact form and through the seed's own
tooling, for the flagged skills whose **own instructions** support the claim.

1. Start from the 66 rows with a non-null `class` in `publish-class-rulings.json`. Two
   already carry a `human-led` claim (`garrytan/land-and-deploy`,
   `mattpocock/wayfinder`): leave them alone and list them as already covered.
2. For each of the other 64, read the skill's actual instructions at a pinned commit, as
   the seed did. The table was made from catalog descriptions, by an AI worker, and no
   person reviewed it: **it is a list of candidates, not evidence.**
3. Declare a `human-led` claim only when the instructions themselves show the skill acts
   outside the session when invoked. Write `conditions` that say when (for example
   "when run to completion it posts the review to the pull request") and a `rationale`
   that cites the lines you read. Record `authority` the way the seed's section 4 does:
   the skill owner as primary attribution, and yourself, with model and session, as the
   supporting author whose reading it is.
4. If the instructions do not support it (the skill only drafts, only reads, asks before
   it sends, or the source is unreachable), **do not declare**. Put the skill in a
   "not declared" table in the handoff with the reason in one line. A short honest list
   is the goal; a claim per row is not.
5. If a skill's instructions also describe a mode a model can safely run by itself, you
   may add a `model-led` claim with its own conditions, as the contract allows. Do not
   add `model-led` claims for skills outside the 64.
6. Do not edit any canonical skill record under `registry/named/` or `registry/nodes/`.
   The seed's finding F1 says the content pin is the hash of the canonical record: an
   edit there breaks joins. Arbor sources and generated Arbor projections only.
7. Regenerate whatever the Tree requires for an Arbor change (profiles, runtime files,
   provenance, the published projection under `docs/graph/arbor/`) with the Tree's own
   commands, and run the Tree's Arbor checks and tests. Use the commands the seed's
   section 14 records; do not write your own generator.

## What not to do

- No schema or contract change. No new field on named skills. No tags.
- No bulk labelling beyond the 64 candidates, and no claim you cannot cite.
- Nothing in `gaia-skill-heaven`. Nothing on the Tree's site or frontend.
- No merge. Do not push to the Tree's `main`. The founder reviews and merges.
- No images, no private absolute paths, no credentials in any commit.

## Branch, pull request, review

**Branch name and the Tree's scope check (ruled 2026-11-22, D-050).** The Tree's
`branch-scope` CI accepts only its listed prefixes, so this lane's branch is
`review/meta/arbor-ultra-126-human-led`. Your change crosses scopes, and your pull request goes into the
integration branch `dev/arbor-ultra-126`, not into `main`. The Tree's `CLAUDE.md` says
the integration branch does not have to be green, that branch scopes are for naming and
leniency is expected, and that the only CI that gates is integration into `main`. So a
red `branch-scope` check on your pull request into `dev/arbor-ultra-126` is accepted:
say so in the pull request body and in the handoff, do not add the `skip-scope-check`
label yourself (that is the founder's), and keep every other check green.

- Commit as you go, one logical step per commit. Push `review/meta/arbor-ultra-126-human-led`.
- Create the integration branch `dev/arbor-ultra-126` from the Tree's `origin/main` and
  open a **draft** pull request from your branch into it. Write the body to a file and
  use `--body-file`. The founder may retarget it.
- Review: run Terra with `~/.pi/agent/bin/pi-reviewer` on your
  final HEAD, from a shell, in runs of at most ten claims each, one file per tool call.
  Ask it, for each claim, whether the cited lines exist at the pinned commit and say
  what the claim says, and whether any declared skill should not have been declared.
  A run that returns `blocked: incomplete` is not a pass: cut it smaller. Save each
  review, Terra's text unchanged, where the seed kept its review records.
- Handoff: `founder/reports/arbor-ultra-126-2026-11-22/HANDOFF.md` in the Tree, modelled
  on the seed's: what was declared, what was not and why, attribution, validation
  output, and what remains for the founder.

Report in the pane when done, exactly:

```
PR: <url>
Commit: <full sha>
Handoff: founder/reports/arbor-ultra-126-2026-11-22/HANDOFF.md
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
