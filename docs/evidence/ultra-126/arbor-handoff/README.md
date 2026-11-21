# Arbor handoff: what Skill Ultra learned about skills that a campaign must not summon by itself

**Status:** research preserved for the founder to lock in with Arbor. Nothing here is an
Arbor record, an accepted label or a curator decision.

**Why this exists.** On 2026-11-22 the founder set the boundary (decision D-045 in
`../campaign.json`): the Tree owns everything on the skill side, skill-heaven owns the
Skill Ultra side, and Skill Ultra consumes Arbor. Issue #126 already said so
(INV-U4: "Arbor is consumed, not invented. No local substitute for canonical Arbor / HH
contracts"). While building the summon gate (unit U5), the campaign ended up holding
skill-side knowledge in server source. This folder is that knowledge, taken out so it
can live where it belongs.

## 1. The question the gate has to answer

During a campaign the person has approved a charter, and the agent may then summon
skills without asking for each one. Issue #126 (K3) and the plan (section 5.5, INV-U6)
require that two kinds of skill are never reached that way:

1. **Human-led skills**: skills a person should invoke, not a model by itself.
2. **Skills that act outside the session**: they publish, send, deploy, write
   credentials or migrate hosted data. The plan calls this the publish-class deny-list.

A person can always summon either kind by asking for it. With no campaign the gate does
not run at all.

## 2. What the Tree tells Skill Ultra today

Measured on the bundled catalog (`plugins/skill-heaven/data/skill-index.json`, Tree
v8.29.1, revision `dc07528`, 400 skills) and on `gaia-skill-tree/registry/arbor/` as
checked out on 2026-11-22:

| Signal the gate reads | Where it comes from | What it holds today |
|---|---|---|
| `invocation` (`human`, `model`, `any`) | the Tree's named index | `any` for all 400 skills |
| `disable-model-invocation: true` | a skill's own frontmatter | read at summon time; not in the index |
| Arbor claims with facet `human-led` or `model-led` | `registry/arbor/runtime/` on the Tree; skill-heaven ships a snapshot in `plugins/skill-heaven/data/arbor/` | 22 skills, 28 claims: 15 skills carry a `human-led` claim, 13 a `model-led` one. All are source-declared (read from the skill's own instructions by an AI session in the Arbor I seed of 2026-11-10); one governed record is `inconclusive` |
| A publish class on the skill | nothing in the Tree | absent; U5 added a pass-through field (`denyListClass`) to the index schema that no Tree build fills |

So for the catalog as it stands, the Tree says who may invoke a skill for 22 of the 400,
through Arbor, and says nothing about publishing. Two of the 66 skills the campaign
classed as publishing have a `human-led` claim (`garrytan/land-and-deploy`,
`mattpocock/wayfinder`); the other 64 have no claim. That gap is why U5 built a local
table.

**Correction, 2026-11-22.** An earlier version of this file said Arbor had one profile.
That was read from a local checkout on another branch. The figures above are from the
Tree's `main`.

**The Tree already told this consumer how to read Arbor.**
`gaia-skill-tree/founder/reports/arbor-i-seed-2026-11-10/HANDOFF.md`, section 12:

- a source-declared claim "never licenses a direction";
- `human-led` claims are "convergence-point candidates, proposed to the person and never
  auto-invoked";
- "a separate human authorization requirement" is **not in Arbor**: it comes from "the
  source's `disable-model-invocation` flag, harness permissions and the ratified campaign
  charter. A `model-led` claim grants nothing; a skill with only a `human-led` claim is
  not thereby forbidden."

So by the Tree's own guidance, what a campaign may summon by itself is settled by the
skill author's flag and by the charter the person approves, with Arbor informing the
proposal. Nothing in that guidance calls for a per-skill list on the consumer side.

## 3. How the gate decides a lane (kept; this is Arbor consumption)

`classifyCardLane` in `packages/skill-summon/src/campaign/gate.ts`, in order:

1. **human-led** if the index says `invocation: human`, or the skill's frontmatter has
   `disable-model-invocation: true`, or the approved charter marks the skill
   convergence-only or human-led.
2. **human-led** if Arbor claims were consulted and the skill has a `human-led` claim
   and no `model-led` claim.
3. **model-led** if the index says `invocation: model`, or the charter says model-led,
   or Arbor has a `model-led` claim.
4. Otherwise **unclassified**, which the gate treats like model-led for automatic
   summons.

Arbor's contract lets one skill carry both facets under different conditions. The gate
does not read the conditions; with both facets present it treats the skill as model-led.
That is a simplification the founder may want to settle when locking this in.

## 4. What the campaign built locally for publishing (being deleted, D-047)

- **The table.** `COMMITTED_CATALOG_T8_REVIEW` in `gate.ts`: one row for each of the 400
  catalog skills, a class or `null`. The rows are preserved in
  [`publish-class-rulings.json`](publish-class-rulings.json) with their provenance:
  57 `publish-to-external-channels`, 7 `secret-bearing-writes`,
  2 `schema-queue-migrations`, 0 `destructive-infra-mutation`, 334 `null`.
  An AI worker classified them and an AI reviewer read them against the catalog.
  **No person has reviewed them.**
- **The review rules** the classifier was held to are in the same file under `classes`
  and `suiteRule`.
- **Wording patterns.** For a skill with no row, `gate.ts` matches its id, name, tags
  and description against five patterns (`EXTERNAL_PUBLISH_RE`, `HOSTED_WRITE_RE`,
  `SECRET_BEARING_WRITE_RE`, `DESTRUCTIVE_INFRA_RE`, `IRREVERSIBLE_MIGRATION_RE`), with
  clause-level handling of negation ("never posts", "dry-run only"). During U5 the
  reviewer rejected patterns alone twice as unreliable; that is what led to the table.
- **Sources outside the Tree** (a non-canonical fetched index) are refused on the
  automatic path, because nothing has curated them.

On 2026-11-22 the founder ruled that the Tree is canon and that Skill Heaven keeps no
list of skills (D-047). Repair lane D025-R6 deletes the table, the checksum and the
patterns from the gate. What they knew goes to the Tree: lane TREE-ARBOR proposes
`human-led` claims for the flagged skills whose own instructions support them, on a Tree
branch the founder reviews and merges together with the Skill Heaven pull request.
Tracking: gaia-skill-heaven#281, gaia-skill-tree#2488.

## 5. What Skill Ultra needs from the Tree, stated as a consumer

Per skill, pinned to the skill's content the way Arbor already pins declarations:

1. **May a model invoke this skill without a person asking for it?** Arbor's `human-led`
   and `model-led` facets already express this. Skill Ultra needs it for the skills
   where the answer is "no", and needs to know how to read a skill that carries both.
2. **Does invoking it act outside the session?** Either this folds into (1), so that a
   publishing skill is simply human-led, or it is its own fact. Folding it in is the
   smaller contract: the gate would then need Rule 2 only, and Rule 3, the table and the
   patterns all go.
3. **Suites.** Whether a suite carries its own answer or inherits from its components.
   The campaign used inheritance (any classed component classes the suite).
4. **Absence.** What Skill Ultra should do for a Tree skill with no answer. Since D-045
   it treats the skill as summonable by a campaign, because curation is the review.

## 6. The 66 skills the campaign classed as acting outside the session

They are the rows with a non-null `class` in
[`publish-class-rulings.json`](publish-class-rulings.json). Two have an Arbor
`human-led` claim today; 64 have none. All have `invocation: any` in the index, a value
skill-heaven's index build fills in when the Tree gives none. If the founder wants the
Tree to carry the fact, these are the candidates. They are candidates only: a
declaration needs a named authority, conditions and a rationale that this file does not
supply, and the Arbor I seed set the precedent for how source-declared claims are
written and attributed.

One thing to know before editing the 66 named-skill records: the Tree handoff's finding
F1 says Arbor's content pin is the hash of the canonical record, so an edit to a record
changes its hash and breaks the join for any Arbor claim on that skill (two of the 66).

## 7. Open points for the founder

1. Is "acts outside the session" the same fact as "human-led", or a separate one?
2. Should the Tree's index carry the answer (so the bundled catalog has it offline), or
   only Arbor profiles?
3. For a skill with both facets, which conditions make it human-led for a campaign?
4. Who may declare, and does the candidate list need a person's pass before any
   declaration is admitted?

## 8. What holds a publishing skill back after D-047

Tree data and the charter, and nothing else: an Arbor `human-led` claim, the skill's own
`disable-model-invocation` flag, or the person excluding it when approving the charter.
A publishing skill the Tree does not mark can be summoned by a campaign. That follows
from the ruling that the Tree is canon; closing it is a matter of Tree data, not of code
here.

## Regenerating the data file

`publish-class-rulings.json` was extracted from `gate.ts` at integration commit
`a19f248` by reading the table's rows and joining each id to the bundled catalog. It is
a snapshot: it is not regenerated when the table changes, because the table is frozen
until it is deleted.
