# EVIDENCE — what was measured

**Status:** the measurement record for [`SPEC.md`](SPEC.md) and
[`PLAN.md`](PLAN.md). Per SPEC §0.1 every number lives here or in
`packages/core/bench/results/`, never as a normative value in the spec.

**Historical Corpus Notice (2026-09-06, [issue 116 decision](https://github.com/gaia-research/gaia-skill-heaven/issues/116#issuecomment-5559466527)):**
The measurements and corpus statistics in this document (e.g. 274/326 skills,
MRR values, G2 refusal percentages, Yggdrasil III churn) represent historical
measurement artifacts from the September 2026 test corpus and benchmark runs.
They stand as preserved empirical evidence and negative findings. They are NOT
claimed as freshly reproduced for the moving Tree. R4 separately records the
controlled v8.4.1 snapshot below; it does not rewrite this historical evidence.

**Provenance:** produced under the superseded 2026-09-03 SPEC/PLAN, whose
*direction* was replaced by [`INTENT.md`](INTENT.md) on 2026-09-04. The
measurements below were not invalidated by that replan — a negative result about
dense retrieval or expansion coverage stands regardless of which document
commissioned it. Section headings still name the old phase structure; they are
kept as-is because rewriting a record after the fact is worse than an
out-of-date label.

Work recorded here maps onto the new lanes as: **Lane R** (everything
retrieval), **Lane X** (the SEP resource surface), **Lane S-now** (the
deterministic controller), and one item that is now debt rather than progress —
the repo-local Arbor type, retired by **Lane A1**.

| Old phase | Outcome |
|---|---|
| **0 — Ground truth** (#108) | Shipped. The ruler exists and the baseline is 0.039 |
| **1 — Index, rank, refuse** (#109) | Shipped, all 12 items. G1 and G3 pass; G2 fails at 75% and is recorded rather than tuned around |
| **2 — Semantic recall** (#110) | **Does not ship.** 2.1's failure analysis killed it: zero vocabulary-gap misses. Negative result (D8) |
| **3 — Ultra** (#111) | Shipped: the historical #111 S-now steering controller (not the later #126 campaign controller, which now ships), calibrated thresholds, stability gate. Superseded intent adds SPEC INV-11: `noMatch` must not drive exploration |
| **4 — Arbor + SEP** (#112) | Split — and the split is now a specified anti-pattern (SPEC INV-16). The SEP half shipped; the Arbor half shipped a local schema that Lane A1 retires |

This document exists because five things were measured that the spec had
guessed, and two of those guesses were wrong in ways that would have shipped a
regression. The numbers live in `packages/core/bench/results/ledger.json`; this
is the narrative around them.
| Gate | Requirement | Result |
|---|---|---|
| **G1** | Δ MRR CI excludes zero | **PASS** — `+0.3433, 95% CI [+0.2593, +0.4313], n = 100` |
| **G2** | ≥90% of 20 unanswerable queries return `noMatch` | **FAIL at the committed floor** — `floor.json` records 70% score-distribution rejection (80% whole `bm25f-decide` refusal rate) while admitting 90.82% of gold; the 95% result is historical partial-coverage data |
| **G3** | Gold set runs green with egress blocked | **PASS**, asserted by the harness rather than promised |

## The systems

    system              MRR    R@5   refuse(neg)  false-refuse   reachable
    baseline-shipped  0.0392  0.06      0.00          0.00          67
    baseline-raw      0.0501  0.06      0.00          0.00         100
    bm25f             0.4658  0.58      0.00          0.02         100
    bm25f-no-expansion 0.2800 0.38      0.00          0.02         100
    bm25f-decide      0.3825  0.47      0.95          0.17          81

`bm25f-decide` is what the product ships. `baseline-shipped` is what it shipped
before this work: it put the right skill first for **four queries in a hundred**
and returned a confident card for **all twenty** queries that have no answer.

### G2 artifact reconciliation

The three refusal percentages in older notes are not interchangeable:

| Artifact and stage | Exact identity | Reported result | Interpretation |
|---|---|---|---|
| Historical partial-expansion index (`88a6ac6`, 2026-09-04 00:38 UTC) | `gaia.skill-index/v1`, 274 docs, 101 expanded; `floor.json` at that commit | floor `27.5559`, answerable `90.82%`, unanswerable rejected `95%` | Historical calibration; superseded when the remaining expansions landed |
| Historical full bucketed index (`fd663a4`, 2026-09-04 00:43 UTC) | `gaia.skill-index/v1`, 274 docs, 273 expanded; `floor.json` at that commit | floor `26.9789`, answerable `90.82%`, unanswerable rejected `75%` | Negative G2 result preserved; not tuned away |
| Inherited historical Reach artifact (pre-R4 / R4) | `gaia.skill-index/v2`, 326 docs, 324 expanded including 51 of 52 awaiting skills (preserved through R4's 354-doc `v8.4.1` snapshot) | recorded floor `27.8563`, answerable `90.82%`, unanswerable rejected `75%`, `meetsG2: false` | Historical calibration preserved in R4 without revalidation against the 354-document corpus |
| Benchmark ledger run (`packages/core/bench/results/ledger.json`, 2026-09-04 00:56 UTC) | Historical v1 ledger over 326 docs/324 expanded | `bm25f-decide.refusalRate = 85%`; its floor sweep's hypothetical 95% point admits only 79% of gold | The 85% value is the whole decide-layer `noMatch` rate, not `floor.json`'s score-distribution rejection; the 95% point is not the shipped floor |
| Controlled refresh (#216, Tree `v8.29.1`, 2026-10-30) | `gaia.skill-index/v2`, 400 docs, 400 expanded (352 bucketed + 48 awaiting); `packages/core/bench/corpus/floor.json` and `packages/core/bench/results/runs/2026-10-30/ledger.json` | recalibrated floor `27.9867`, answerable `90.82%`, score-distribution unanswerable rejected `70%` (`bm25f-decide.refusalRate = 80%`), separation `93.16%`, `meetsG2: false` | Recalibrated under the fixed policy (`>= 90%` gold admitted); hypothetical G2-clearing floor `33.0075` rejects `90%` of unanswerable but admits only `77%` of gold |

Each stage records a G2 failure under the fixed admission policy (`>= 90%` of
answerable gold admitted). The #216 refresh recalibrated `floor.json` (`27.9867`)
against the 400-document `v8.29.1` corpus and recorded the G2 outcome (`70%`
score-distribution rejection, `80%` whole decide-layer refusal, `meetsG2: false`)
without weakening the acceptance threshold.

---

## Eleven findings

The first five are Phase 0–1. The rest came out of Phases 2–4 and out of asking
what happens when the corpus moves.

### 1. The baseline is 0.039, not 0.85

PLAN's kill criterion for the entire programme was *"if today's baseline MRR is
already above ~0.85, retrieval is not the bottleneck."* Measured: **0.0392**.
The diagnosis in `INTENT.md` §1 was, if anything, understated.

### 2. Partial expansion coverage is a regression, not a partial win

SPEC §2.3 prescribed stamping 5★ → 4★ → 3★ → the rest, on the reasoning that
*"a partial index is useful from the first batch."* Expanding 101 of 274 skills
raised aggregate MRR to 0.466 — and dropped the gold queries whose target had
**no** expansions from **0.263 to 0.045**.

An expanded document has a field to match in that an unexpanded one does not.
A half-expanded index does not help half the corpus; it demotes the other half.
Tiered order is still the right order to *generate* in and is not a valid order
to *ship* in. `stats.expandedDocs` and the benchmark's `coverageSplit` exist so
this cannot hide inside an average again.

### 3. The round-trip filter deletes the expansions worth having

SPEC §2.3's guardrail: keep an expansion only if the source skill comes back
top-1 when the expansion is used as a query against the current index.

    cutoff      bm25f MRR   shipped MRR   vs no-expansion
    1  (SPEC)      0.2846        0.2597   +0.005  ns
    3               0.3513        0.3176   +0.071  sig
    5               0.3517        0.3102   +0.072  ns
    10              0.3657        0.3212   +0.086  sig
    none            0.4658        0.3825   +0.186  sig

The filter asks whether the *current* index can already retrieve a skill from
its expansion — and an expansion that surfaces a skill the current index cannot
surface is precisely the one worth having. On a corpus whose pre-expansion MRR
is 0.28, the guardrail removes the signal it was meant to protect. The index
ships unfiltered; the filter stays available and reportable for when the corpus
moves.

### 4. Two classes of candidate were vanishing silently

Both were bugs in the shipped ranker, both found by building the index:

- **Suite roots.** A suite carries no `links.github` of its own — its
  components do — but ranking gated on `isInstallable`, which requires one. All
  20 suites in the corpus were filtered out of every summon, including four
  skills the gold set names as correct answers.
- **Registry-only skills.** The guard lives at the top level of a skill while
  `isInstallable` reads `links.installable`, so a registry-only skill ranked,
  won the summon, and was refused only inside `installSingle` — after a wasted
  network round trip.

Neither was reported by a user, because neither produced an error. They
produced a slightly worse answer, silently, which is the failure mode this
whole plan is aimed at.

### 5. Reachability is worse than the spec's estimate, and it caps the score

SPEC §1 put uninstallable skills at 34 by counting missing `links.github`.
Measured: **80 of 274 are unreachable by summon** — 26 publish no link, and 72
publish one that does not resolve to a `SKILL.md`. Nineteen of the 100 gold
targets are among them, which puts a hard ceiling on MRR that no ranker can
lift. That is a curation problem, and the benchmark reports `mrrOnReachable`
so it is not misread as a retrieval one.

Adjacent, from the expansion pass: a substantial number of `links.github` URLs
**404 when fetched**. The registry's link health is worse than link *shape*
suggests.

---

### 6. Dense retrieval solves a problem this corpus does not have

PLAN 2.1 classified all 59 misses. **Zero** share no lexical term with the
correct skill — the class vectors exist for does not occur here, because
index-time expansion already closed it. That is INTENT §3's bet resolving in
the direction it was made. The residual is 22 curation-bound and 26 ordering,
and ordering wants a better ranking signal, not a better representation.
Dropped and recorded (D8); `bench/analyze-misses.ts` re-runs in one command if
the corpus grows enough to change the first row.

### 7. The round-trip expansion filter deletes the expansions worth having

Survival at top-1 was 199/696, and MRR by cutoff was 0.285 (top-1) · 0.351
(top-3) · 0.366 (top-10) · **0.466 (unfiltered)**. The filter asks whether the
*current* index can already retrieve a skill from its expansion — and the
expansion that surfaces what the current index cannot is precisely the one
worth having. Ships unfiltered.

### 8. The absolute floor is coverage-sensitive, which is a design weakness

Across the historical 274-document stages, FLOOR moved 15.18 → 27.56 →
26.98 as coverage went 0% → 37% → 100%, and G2 flipped from failing (55%) to
passing (95%) to failing (75%) — while MRR rose monotonically 0.28 → 0.466 →
0.657. The current 326-document artifact is a later 75% result (27.8563), as
the reconciliation table above records. Separation barely moved (0.845 →
0.956 → 0.953). What moves is the *threshold*, because expansion raises scores
for everything, unanswerable queries included. A threshold on a raw BM25F score
has no fixed scale. At the historical full-bucketed stage, the ledger's
hypothetical FLOOR 31.13 rejects 90% and admits 79%; it is not moved, because
the calibration policy was declared before the run. The principled fix is a
different quantity (score normalised against the index's own distribution, or
the margin), not a different threshold.

### 9. Ultra's provisional thresholds would have walked it to `max`

SPEC §6.3's 0.20 / 0.45 were set before anyone looked at what `margin` does
here. Its p50 is 0.214, so those values read **46% of gaps as "explore" against
19% "converge"**. Recalibrated to 0.123 / 0.274: the decisions split 33/34/34
and the controller is *more* stable on the same trace (5 rung changes over 80
gaps against 9).

### 10. Partial expansion coverage cannot be fixed on the ranking side

Two mitigations, both measured, both negative: field-presence normalization
moved unexpanded-target MRR from 0.046 to 0.047 and costs 0.006 at full
coverage; mirroring a document's authored text into its generated fields
reached 0.059 against a 0.290 no-expansion baseline. The demotion is not an
artefact — expansion gives a document vocabulary an unexpanded one does not
have, and that vocabulary is what the query matches. **Coverage is the only
fix**, so it is a test (≥95%) and it is made cheap by fingerprinted incremental
regeneration rather than wished for.

### 11. A fifth of the tree was unreachable for a filing reason

`awaitingClassification` holds 52 Named Skills the tree has not bucketed under
a generic node. The runtime read `buckets` only, so none of them could ever be
summoned — including 12 at 4★ and 25 at 3★, 43 of which publish a
SKILL.md-shaped link. Found by reading `gaia-skill-tree`'s
`scripts/install_parity.py`, which sweeps both collections; it had the corpus
right and we did not. They are indexed now, and the card discloses that the
tree has not classified them. The corpus is 326, which is what SPEC §1 always
said it was.

## Maintainability — what a moving corpus costs

The honest answer before this work: a refresh silently made the index worse,
because a skill landing without expansions is *demoted*, not merely un-boosted
(finding 10). A tree that added twenty skills and no expansion pass made those
twenty harder to summon than before expansion existed, and nobody would have
noticed.

What a refresh was then (historical: `snapshot-corpus`, `expansion-plan`,
`filter-expansions` and `build-skill-index` no longer exist, and neither does the
index drift gate; the Tree now publishes the index):

```bash
npx tsx packages/core/scripts/snapshot-corpus.ts        # the only networked step
npx tsx packages/core/scripts/expansion-plan.ts --emit-batches 6
#   -> "missing 6, stale 2, orphaned 1" — generate only those
npx tsx packages/core/scripts/filter-expansions.ts --in ... --rank-cutoff none
npx tsx packages/core/scripts/build-skill-index.ts
npx tsx packages/core/scripts/calibrate-floor.ts && npx tsx packages/core/scripts/build-skill-index.ts
npx tsx packages/core/bench/run.ts --calibrate
```

`expansionFingerprint` covered exactly the fields the generation brief read, so
a re-graded trust level or a repaired link did not trigger regeneration. CI
failed on index drift and on coverage below 95%. Stale expansions were counted
and still ranked — out of date is not wrong, and dropping them would have
re-created the hole they were written to fill.

**What was still manual:** the generation pass itself was an offline LLM pass
over the changed skills. `expansion-plan.ts --emit-batches` wrote the worker
inputs; running them was a human-triggered step. That was the residual cost of a
moving corpus, proportional to what moved rather than to the size of the tree.

## What shipped (historical programme record)

The tables below preserve the pre-extraction programme history. PR128's Reach
foundation intentionally did **not** carry the historical SEP `resource_link`
or repo-local Arbor surfaces. The later bounded integration keeps that Reach
history intact while adding the isolated Lane X Skills API surface; current
boundaries are in `PLAN.md`, and this record keeps the superseded measurements
traceable.

**Phase 0 — `packages/core/bench/`**: 100 gold queries, 20 unanswerable, a
zero-dependency runner (MRR, recall@5, refusal rates, seeded paired bootstrap,
floor sweep, coverage split), the committed corpus snapshot, and the run
ledger. G3 is asserted in-band: the runner replaces `globalThis.fetch` with a
throw before it does anything else.

**Phase 1**:

| PLAN | What landed |
|---|---|
| 1.1 | Index builder → committed `plugins/skill-heaven/data/skill-index.json`, CI drift-checked |
| 1.2 | Offline-first resolution — ranking touches no network; only materialising a payload does |
| 1.3 | BM25F replacing `scoreMatch` for summon ranking |
| 1.4 | Exact-name fast path |
| 1.5 | `source` argument — per-call override, echoed on the card, hard error when unresolvable |
| 1.6 | Absolute floor + `noMatch` with `topCandidates` and `filtered` reasons |
| 1.7 | Retrieval expansion — generated, committed, diffable; kill criterion cleared (+0.186 MRR, CI excludes zero) |
| 1.8 | `preview` argument |
| 1.9 | `structuredContent` + `outputSchema` + `resource_link` on the `skill://` convention |
| 1.10 | Card gains source, match/score/margin, index freshness, and the name-mismatch line |
| 1.11 | Security invariants in the summon skill and the server instructions |
| 1.12 | `summon-log.jsonl` in the session root — local only, never transmitted |

---

**Phases 2–4:**

| PLAN | What landed |
|---|---|
| 2.1 | Failure analysis — and it killed the phase. `bench/analyze-misses.ts` |
| 3.2 | The controller: EWMA → dead band → dwell → single step, clamped to [low, max] |
| 3.3 | An explainability line on every rung change |
| 3.4 | Thresholds calibrated from the observed margin distribution, replacing values that would have drifted Ultra to `max` |
| 3.5 | The stability gate — oscillation is a test failure, including on an adversarial alternating trace |
| 4.4 | `arbor.polarity` consumption, `invocation` fallback, and a `routing` disclosure that says "none" when nothing routed |
| 4.5 | `skill://` identifiers and `resource_link` |
| 4.6 | Re-read the SEP; it is accepted and stabilised, so the MCP resource surface is built |

One rule was added to the Ultra spec that was missing from it: **a `noMatch`
says nothing about depth.** Reaching wider cannot summon a skill the corpus
does not contain, so a refused gap holds the rung. Without it the controller
reads every curation gap as ambiguity and walks itself to `max` — and with 22
of 59 misses curation-bound, that is not hypothetical.

## Open at the time of that programme record (historical; several items have since changed)

1. **G2 fails at 75%**, by policy rather than by accident (finding 8). The
   trade curve is in SPEC §4.4 so the founder can move the policy knowingly.
   The real fix is a scale-free relevance score, and that is the highest-value
   retrieval work left.
2. **Gold-set provenance is weaker than SPEC §7.1 asks for** — LLM-authored
   from the corpus, not human-authored from transcripts. Mitigations are in
   `packages/core/bench/README.md` and the caveat is now in SPEC §7.1. There is
   a further, unquantified risk: expansions and gold queries were written by the
   same model family from the same source text, so their vocabularies may be
   correlated in a way that flatters the expansion delta. The diagnostic that
   would settle it is a human-written query set; the partial check available
   today — lift on metadata-only vs body-fetched expansions (+0.462 vs +0.389)
   — is consistent with real signal but does not rule correlation out.
3. **BM25F field weights are untuned.** Deliberate: tuning eight weights against
   100 queries would overfit before it helped.
4. **`invocation` is absent on all 274 skills**, so `surface` routing is a no-op
   today. Consistent with "stamps are not built"; it is Phase 4's problem.
5. **Arbor is unstamped and Phase 5 is untouched.** Polarity needs a task
   benchmark, so 4.1–4.3 wait on Phase 5. The consumption path is built and
   discloses honestly in the meantime.
6. **Reachability is still a URL-shape heuristic.** `gaia-skill-tree`'s
   `scripts/install_parity.py` actually installs every skill and classifies the
   failure; the expansion pass hit 404s on links with perfectly correct shape,
   so the "96 unreachable" figure is wrong in both directions. The clean fix is
   to run that harness upstream, publish its report, and snapshot it beside the
   projection so the index carries measured reachability. Thin data contract,
   no cross-repo imports. **This is the single highest-value follow-up** —
   unreachability is the largest remaining miss class at 22 of 59.
7. **Ultra was not wired into a driver at the time.** The #111 controller and
   its calibration were shipped and tested, and `/skill-ultra` carried the
   procedure for the agent to follow. Nothing ran it as code across a session.
   The later #126 campaign controller now ships as the `campaign` tool
   ([STEERING.md](STEERING.md)).

## R4 — controlled current-corpus refresh

The committed retrieval index was refreshed from the immutable Tree release
`v8.4.1`, revision
`abf41d304f35fa27bbd8e32be5f6d7d880d6b232`. The source workflow was run in an
isolated archive of that revision:
`gaia-skill-tree/scripts/generateNamedIndex.py` →
`docs/graph/named/index.json`. The source projection bytes have digest
`sha256:16215ffe5bccdab6b9e14d3c02e4ff2f0fb3b73776cabe1ac23d500fd9ec5bb8`.
The prior committed projection digest was
`sha256:38dabbe90d85776d7b4f821bd0c8b070d2c5d5636ba0cf33de7ec31e94eb7268`.

The capability-descriptive diff is exact: **40 added, 12 removed, 11 changed,
303 unchanged** among the 326 prior and 354 refreshed documents. The 11 changed
records touched 10 `name` values, 10 `title` values, and one
`genericSkillRef`; no common-record `tags` or `description` changed. The
refresh also carries the merged default corpus's **354 documents**: **306
bucketed / 48 awaiting-classification**. The count is corpus size, not a promise
that all 354 entries are Skills API-advertisable; entries without authoritative
frontmatter remain an honest omission from `skills/list`.

Expansion provenance is incremental. **302** existing expansion records were
preserved byte-for-byte; **41** missing and **11** fingerprint-invalidated
records were regenerated locally from the refreshed capability metadata; **11**
removed-source records were dropped. The resulting retrieval index is
`gaia.skill-index/v2`, built by `skill-index-builder/0.1.0`, with **354/354
expanded** and zero stale expansions. The committed floor and its calibration
were not changed: the historical G2 result remains **75% rejection** and
`meetsG2: false`. No labels, thresholds, ranker parameters, or benchmark
provenance were changed, and no retrieval-quality comparison is claimed here:
old and new corpora are not a paired ranker experiment.

R5 resolves the public naming collision: this artifact is the **retrieval
index**. **HH Index** refers only to measured behavioral evidence; the internal
`gaia.skill-index/v2` schema and `skill-index.json` path remain compatibility
names.

## #216 — controlled refresh to Tree `v8.29.1`, floor recalibration, and freshness monitor

Issue #216 reported that the `v8.4.1` index (`abf41d304f35fa27bbd8e32be5f6d7d880d6b232`,
354 docs) had drifted against Tree `v8.26.10` (`b0f6d9e502369aea2ebebe13eed8d961675094bd`,
2026-10-24, 398 unique named skills: 350 bucketed + 48 awaiting classification),
with **51 missing** upstream skills and **7 removed** index entries. At the
latest valid upstream release, Tree `v8.29.1`
(`dc07528884a759dbd3668d4a0007469265ab396f`, 2026-10-30), two additional bucketed
skills (`nvidia/accelerated-computing-cudf` and `wheresryan22/anatomy`) landed,
bringing the canonical named projection to **400 documents** (**352 bucketed /
48 awaiting-classification**, `docs/graph/named/index.json` digest
`sha256:6e6d6513428c6f7654e2098712cd4939c2a4cc7c5c3ccfb3394b984a75b55b10`).

Against the prior 354-document `v8.4.1` snapshot, the capability-descriptive
diff at `v8.29.1` is exact: **53 added, 7 removed, 5 changed, 342 unchanged**:

- The **7 removed** entries (`gooseworks/notte-browser`,
  `gsd-build/{discuss-phase,execute-phase,plan-phase,ship,verify-work}`, and
  `yonatangross/orchestkit-rag`) were slug-normalized upstream into
  `gooseworks/browser-automation-notte`,
  `gsd-build/gsd-{discuss-phase,execute-phase,plan-phase,ship,verify-work}`, and
  `yonatangross/rag-retrieval` with identical descriptions, titles, tags, and
  buckets.
- The **5 changed** common records (`mbtiongson1/gaia-{triage,bot-curate,curate,integrity,meta-audit}`)
  touched `description` wording only (`"Gaia registry"` → `"registry"` / `"Gaia skill tree"`).
- **342** existing expansion records were preserved byte-for-byte; **53** missing
  and **5** fingerprint-invalidated records were generated/restamped from
  canonical capability metadata; **7** orphaned records were removed. The
  refreshed index is `gaia.skill-index/v2` (`skill-index-builder/0.1.0`) with
  **400/400 expanded** (`2,835` total expansions, zero stale expansions, zero
  orphans), and `plugins/skill-heaven/data/arbor-identity.json` plus
  `plugins/skill-heaven/data/arbor/provenance.json` are aligned to the same
  upstream commit (`dc07528884a759dbd3668d4a0007469265ab396f`, 400/400 content
  pins resolved).

The relevance floor was recalibrated via `calibrate-floor.ts` under the unchanged
policy (`highest threshold admitting >= 0.9 of the gold set`):

- **Recalibrated floor:** `27.9867` (was `27.8563`)
- **Gold answerable admitted:** `90.82%` (`0.9082`)
- **Unanswerable score-distribution rejected:** `70.00%` (`0.70`, `meetsG2: false`;
  whole `bm25f-decide` refusal rate is `80.00%` / `0.80`)
- **Pairwise score separation:** `93.16%` (`0.9316`)
- **Floor sweep G2 trade point:** `33.0075` rejects `90%` of unanswerable queries
  but admits only `77%` of answerable gold, so the negative G2 finding is
  preserved rather than hidden behind a weakened admission policy.

Measured benchmark outcome on the 400-document `v8.29.1` index
(`packages/core/bench/results/runs/2026-10-30/ledger.json`):

    system              MRR   MRR@reachable   R@5   refuse(neg)  false-refuse  reviewed MRR (n=30)
    baseline-shipped  0.0332     0.0495      0.04      0.00          0.00            0.0056
    baseline-raw      0.0445     0.0469      0.04      0.00          0.00            0.0056
    bm25f             0.5779     0.6083      0.72      0.00          0.02            0.5506
    bm25f-no-expansion 0.1951    0.2054      0.28      0.00          0.02            0.1900
    bm25f-decide      0.4432     0.5683      0.55      0.80          0.16            0.4661

    bm25f vs baseline-shipped         +0.5448  95% CI [+0.4608, +0.6251]  n=100 (G1 met)
    bm25f-decide vs baseline-shipped  +0.4101  95% CI [+0.3240, +0.4965]  n=100 (G1 met)
    bm25f vs bm25f-no-expansion       +0.3828  95% CI [+0.3013, +0.4644]  n=100 (G1 met)

Note on `reachableTargets`: three machine-authored labels in the frozen
`gold.jsonl` set (`gsd-build/{discuss-phase,plan-phase,verify-work}`) reference
pre-normalization slug IDs (`reachableTargets` moves 98 → 95 on unfiltered
systems, while `bm25f-decide` stays at 78 reachable targets and rises from
`0.4603` → `0.4661` MRR on the 30 human-confirmed `reviewed` cases). Per the R3
overlay contract, `gold.jsonl` is never rewritten in place.

A read-only weekly freshness monitor (`.github/workflows/retrieval-freshness.yml`
and `packages/core/scripts/check-index-freshness.ts`) compares the committed
index against the latest released Tree projection and idempotently opens or
updates a single tracking issue when index age exceeds `STALE_AFTER_DAYS` (30)
or upstream skills drift, without auto-committing or publishing index changes.

## Reproducing the #216 refresh (historical: the index-build scripts below no longer exist)

```bash
# Controlled refresh (#216): generate the pinned Tree projection in an isolated
# checkout/archive, then pass its bytes and immutable revision to this repo.
npx tsx packages/core/scripts/snapshot-corpus.ts \
  --source-file /path/to/named-generated.json \
  --source-revision dc07528884a759dbd3668d4a0007469265ab396f \
  --source-version v8.29.1 \
  --source-workflow 'gaia-skill-tree/scripts/generateNamedIndex.py -> docs/graph/named/index.json'
npx tsx packages/core/scripts/filter-expansions.ts --in packages/core/bench/corpus/expansions.raw.jsonl --rank-cutoff none
npx tsx packages/core/scripts/build-skill-index.ts
npx tsx packages/core/scripts/calibrate-floor.ts && npx tsx packages/core/scripts/build-skill-index.ts
npx tsx packages/core/scripts/build-arbor-identity.ts --tree /path/to/gaia-skill-tree
npm run build:mcp
npx tsx packages/core/bench/run.ts --calibrate --out results/runs/2026-10-30
npx tsx packages/core/scripts/check-index-freshness.ts --upstream-file /path/to/named-generated.json --upstream-version v8.29.1 --upstream-revision dc07528884a759dbd3668d4a0007469265ab396f
```

---

## Yggdrasil III — what a full recalibration costs the runtime layer

**Measured 2026-09-04**, `gaia-skill-tree` `origin/main...dev/integration-ygg3-playbooks-2026-09-02`
(PR #1688, 1,098 files, open and founder-gated at time of measurement).

Method: parse YAML frontmatter on both sides of every `registry/named/**/*.md`
present in both trees; classify each modified file by which *class* of field
changed. Ranked fields are the ones the retrieval index scores (`name`, `title`,
`description`, `tags`, `genericSkillRef`); reach fields decide whether a skill
can be materialized (`installable`, `suiteRef`, `suiteComponents`, `status`,
`links`); prestige fields are Yggdrasil's (`level`, `trustMagnitude`,
`overallTrustGrade`, `provisional`).

| | Count |
|---|---|
| Named skills, before → after | 326 → 339 |
| Modified | 291 |
| Unchanged | 35 |
| Newly added | 13 |
| **Modified, prestige fields only** | **287** |
| Modified, a ranked field changed | 1 (`pbakaus/impeccable`, `genericSkillRef`) |
| Modified, a reach field changed | 3 (`remotion-dev/*`, `suiteRef`) |
| Modified, body text changed — invalidating generated expansions | **0** |

Underlying prestige movement: 154 `trustMagnitude` values and 76 `level` values
changed.

**Reading.** A complete Trust Magnitude recalibration of the entire catalogue
costs the retrieval index 13 new documents and four field touches, with zero
expansion regeneration. This is the concrete answer to the maintainability
question raised on 2026-09-03, measured against a real meta shift rather than
argued.

**What it is evidence for.** SPEC INV-5 — the index ranks only on
capability-descriptive fields, and carries prestige without scoring it. The
result is a consequence of that separation. Had Arbor stamping or ranking been
sequenced by star rank, as the superseded SPEC specified, this single PR would
have invalidated 76 `level` values and 154 `trustMagnitude` values and required
re-stamping most of the catalogue.

**What it is not evidence for.** It says nothing about retrieval *quality* under
that historical corpus. The later controlled R4 refresh is recorded above, but
its changed corpus is not a paired ranker comparison and does not rewrite this
historical result.

**Caveat.** Frontmatter was parsed with a line-oriented reader rather than a
YAML library; a multi-line value reformatted without changing meaning would
register as a change. The direction of that bias is conservative — it would
*over*-report ranked-field churn, and ranked-field churn measured at 1.

Script: `packages/core/bench/scripts/ygg3-churn.py`.
