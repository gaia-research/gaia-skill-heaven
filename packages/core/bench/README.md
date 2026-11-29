# bench — the ruler

Phase 0 of [`docs/PLAN.md`](../../../docs/PLAN.md). Every threshold in
[`docs/SPEC.md`](../../../docs/SPEC.md) is marked PROVISIONAL because nothing
had measured it. This directory is what replaces a guess with a number.

## Run it

```bash
npx tsx packages/core/bench/run.ts              # score every system
npx tsx packages/core/bench/run.ts --calibrate  # + sweep the absolute floor
npx tsx packages/core/bench/run.ts --system bm25f
```

## Historical vs current measurements

`results/*` (top level) is the 2026-09-04 measurement against
`gaia.skill-index/v1` (326 docs) and is preserved unedited as historical
evidence. `results/runs/2026-10-03/` records the R4 `v8.4.1` measurement
(`gaia.skill-index/v2`, 354 docs). `results/runs/2026-10-30/` is the measurement
of the current index the runtime ships today: `gaia.skill-index/v2` (`v8.29.1`,
400 docs, recalibrated floor `27.9867`), as recorded in its ledger.
`results/runs/2026-11-29/` adds the length-band report and the coverage sweep
(#296) on the same index; its per-query files were byte-identical to
2026-10-30 and are not repeated, so it keeps only `ledger.json`.
Measurements across different corpus snapshots must not be compared as if the
corpus were the same.

Offline by contract. `run.ts` replaces `globalThis.fetch` with a throw before
it does anything else, so **G3 ("summon works with the network down") is
asserted by the harness rather than promised in a README.** A ranker that
reaches for the network fails the run instead of quietly being measured online.

## What is here

The public name of the committed lexical artifact is the **retrieval index**.
The HH Index is a separate behavioral-evidence artifact; the internal
`skill-index.json` filename is retained for compatibility.

| Path | What it is |
|---|---|
| `gold.jsonl` | 100 capability-gap queries, each labelled with one correct skill id |
| `adjudication/adjudication.v1.jsonl` | Human adjudication of a subset of `gold.jsonl` / `unanswerable.jsonl`, keyed by case id. **Read-only, never feeds retrieval** |
| `adjudication/provenance.json` | The overlay's pins, verdict vocabulary, counts and claim limits |
| `unanswerable.jsonl` | 20 plausible gaps nothing in the corpus covers — these calibrate `FLOOR` and gate G2 |
| `gold-short.jsonl` | 46 short (<= 10 words) answerable labels, most a short form of a `gold.jsonl` entry (#296). Feed the length-band report and the coverage calibration only |
| `unanswerable-short.jsonl` | 23 short unanswerable labels, the same split. Calibrate `ADMISSION_COVERAGE` (`--calibrate`, policy in `src/retrieval/floor.ts`) |
| `coverage-calibration.ts` | The coverage fit and its 4-fold held-out check, shared by `run.ts --calibrate` and the tests |
| `corpus/named-projection.json` | The committed corpus snapshot everything reads. A controlled refresh uses `scripts/snapshot-corpus.ts --source-file ... --source-revision ...`; the default URL path is the only networked step |
| `run.ts` | The runner: MRR, recall@5, refusal rates, paired bootstrap, floor sweep |
| `corpus/floor.json` | The calibrated absolute floor and what separation it achieved (`scripts/calibrate-floor.ts`) |
| `corpus/expansions.json` | Generated retrieval expansions that survived the round-trip filter |
| `corpus/expansions.rejected.json` | The ones that did not, with the rank they reached and what outranked them |
| `results/*.jsonl` | Per-query scores, one line per query per system |
| `results/ledger.json` | The committed run record (SPEC §7.5) |

## The systems it scores

| id | what it is |
|---|---|
| `baseline-shipped` | `scoreMatch` exactly as it shipped before Phase 1: installable-only, `MIN_RELEVANCE`, `RELEVANCE_BAND`. **This is the number everything is compared to.** |
| `baseline-raw` | The same scorer with no gates — its ordering ability alone |
| `bm25f` | BM25F over the committed index, exact-name fast path, no floor |
| `bm25f-no-expansion` | The same index with `retrieval.expansions` stripped — PLAN 1.7's kill criterion, as a paired comparison inside one run |
| `bm25f-decide` | BM25F plus the L2 decide layer. **This is what the product ships**, and the only system that can refuse |

`reachableTargets` and `mrrOnReachable` exist because a quarter of the gold
targets publish neither an installable `SKILL.md` link nor suite components.
Summon structurally cannot deliver them, so a system that filters for
reachability carries an MRR ceiling below 1.0 however good its retrieval is.
Reporting raw MRR alone would blame the ranker for a curation problem.

## Provenance of the gold set — read this before citing the number

The gold set was **not** written from real session transcripts, because none
have been collected yet (`summon-log.jsonl` is PLAN 1.12; when it exists, the
next revision of this set should be drawn from it). It was written by five
LLM subagents working from the corpus under
[the brief reproduced below](#the-authoring-brief), one query per assigned
skill, then checked mechanically for target coverage and duplicate labels.

That is a **weaker provenance than SPEC §7.1 asks for**, and it is stated here
rather than buried, because the risk register names exactly this failure mode:
*"the gold set is written to flatter the design."* Three things were done about
it, and one thing was not:

- **Vocabulary leakage is self-audited per query.** Every entry carries an
  `overlap` array listing the distinctive words it shares with the target's
  name/title/tags/description. Current distribution: **65 queries with zero
  overlap, 33 with one word, 2 with two.** A query that copies the description
  is worthless as evidence and is visible in the data as such.
- **The queries were written before any ranker changed.** Phase 0 landed before
  Phase 1's ranker for this reason, and the baseline was scored first.
- **Genuinely indistinguishable targets are flagged, not fudged.** Six entries
  carry `"ambiguous": true` with the sibling skill they collide with. The
  runner reports MRR with and without them.
- **Partially human-reviewed — see [`adjudication/`](adjudication/README.md).**
  A human has adjudicated **55 of 120** cases (44 gold, 11 unanswerable). That
  judgment lives in a separately versioned overlay keyed by case id and bound
  to the exact gold/unanswerable blobs it was made against. The historical set
  above is unchanged and stays unchanged.

  Four states: `reviewed` (30 gold) · `corrected` (6 gold) · `uncertain`
  (8 gold) · `unreviewed` (56 gold). **Only the 30 human-confirmed cases
  support an absolute label-derived claim**, and the runner prints that number
  next to every adjudicated score. `uncertain` and `unreviewed` are counted and
  never scored — a human who said "unsure" is not coerced into a correct skill,
  a wrong skill, or a miss.

  The 100-case set remains valid for **paired same-input deltas between
  systems**, which is what G1 gates on, with the machine-label provenance
  disclosed alongside the number. It is not ground truth, and this file no
  longer implies that it might become ground truth.

## Levels covered

Over-represented at the top, per PLAN 0.1, since those are the skills people
reach for: **5★ 5 · 4★ 20 · 3★ 40 · 2★ 25 · 1★ 10.**

## The authoring brief

Reproduced verbatim in [`GOLD-BRIEF.md`](GOLD-BRIEF.md) so the set can be
regenerated or extended under the same constraints.
