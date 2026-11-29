// The benchmark runner (PLAN 0.3).
//
//   npx tsx packages/core/bench/run.ts                 # score every system
//   npx tsx packages/core/bench/run.ts --system bm25f  # one system
//   npx tsx packages/core/bench/run.ts --calibrate     # sweep the floor (SPEC §4.4)
//
// Zero dependencies and zero network. `fetch` is trapped below and throws: G3
// ("summon works with the network down") is asserted by the harness itself
// rather than by a promise in a README. If a future ranker reaches for the
// network, this run fails loudly instead of quietly measuring an online system.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Bm25fRanker, marginOf, type ScoredSkill } from "../src/retrieval/bm25f.js";
import { isReachable } from "../src/retrieval/build-index.js";
import { rankBaseline } from "../src/retrieval/baseline.js";
import { decide } from "../src/retrieval/decide.js";
import { ADMISSION_COVERAGE, ADMISSION_FLOOR, clearsAdmission } from "../src/retrieval/floor.js";
import {
  mean,
  pairedBootstrap,
  recallAt,
  reciprocalRank,
  type BootstrapResult,
} from "../src/retrieval/metrics.js";
import { assertSkillIndex, type IndexedSkill, type SkillIndex } from "../src/retrieval/schema.js";
import { INDEX_BUILDER_VERSION } from "../src/retrieval/version.js";
import { loadAdjudication, scoreAdjudicated } from "./adjudication.js";

globalThis.fetch = (() => {
  throw new Error(
    "The benchmark is offline by contract (G3). Something reached for the network.",
  );
}) as typeof fetch;

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const outputArg = argValue("--out") ?? "results";
if (isAbsolute(outputArg)) throw new Error("--out must be relative to the bench directory");
const resultsDir = join(here, outputArg);

export type GoldEntry = {
  query: string;
  skillId: string;
  level?: string;
  rationale?: string;
  overlap?: string[];
  ambiguous?: boolean;
  note?: string;
};

export type UnanswerableEntry = {
  query: string;
  why?: string;
  nearest?: string;
  distance?: "near" | "mid" | "far";
};

type System = {
  id: string;
  label: string;
  /** Full ranking, best first. The floor decision is reported separately. */
  rank: (query: string) => ScoredSkill[];
  /** True when this system declines rather than returning the best of a bad set. */
  refuses: (ranked: ScoredSkill[]) => boolean;
  /**
   * Whether this system could return `doc` at all. A quarter of the gold
   * targets publish neither an installable SKILL.md link nor suite
   * components, so any system that filters for reachability carries a hard
   * MRR ceiling no matter how good its retrieval is. Reporting MRR without
   * that ceiling would blame the ranker for a curation problem.
   */
  reachable: (doc: IndexedSkill) => boolean;
};

const index = loadIndex();
const goldBytes = readFileSync(join(here, "gold.jsonl"));
const unanswerableBytes = readFileSync(join(here, "unanswerable.jsonl"));
const gold = readJsonl<GoldEntry>(goldBytes);
const unanswerable = readJsonl<UnanswerableEntry>(unanswerableBytes);
// #296: short-form sets (<= 10 words). Kept in their own files because the R3
// adjudication overlay pins the bytes of gold.jsonl and unanswerable.jsonl.
// They feed the length-band report and the coverage calibration only; the
// MRR/refusal numbers above stay over the historical sets, comparable run to run.
const goldShort = readJsonl<GoldEntry & { alsoCorrect?: string[] }>(readFileSync(join(here, "gold-short.jsonl")));
const unanswerableShort = readJsonl<UnanswerableEntry>(readFileSync(join(here, "unanswerable-short.jsonl")));
const allGold = [...gold, ...goldShort].filter((entry) => entry.query.trim().length > 0);
const allUnanswerable = [...unanswerable, ...unanswerableShort];
type LengthBand = "<=10" | "11-20" | "21-30" | ">30";
const LENGTH_BANDS: LengthBand[] = ["<=10", "11-20", "21-30", ">30"];
// The R3 overlay binds to the committed sets and throws if either has moved under
// it. It adds metrics; it never changes a label, a score, or a policy.
const adjudication = loadAdjudication(gold, unanswerable, { goldBytes, unanswerableBytes });
const bm25f = new Bm25fRanker(index);

// The same index with `retrieval.expansions` stripped, so PLAN 1.7's kill
// criterion ("if expansion does not move MRR beyond what 1.3 delivers alone,
// drop it") is a paired comparison inside one run rather than two runs
// compared by eye.
const withoutExpansion: SkillIndex = {
  ...index,
  builder: { ...index.builder, expansion: "none" },
  docs: index.docs.map((doc) => ({
    ...doc,
    retrieval: { ...doc.retrieval, expansions: [], terms: [] },
  })),
};
const bm25fNoExpansion = new Bm25fRanker(withoutExpansion);

const systems: System[] = [
  {
    id: "baseline-shipped",
    label: "scoreMatch as shipped (installable + MIN_RELEVANCE + BAND)",
    rank: (query) => rankBaseline(index, query, "shipped"),
    // Today's only refusal: nothing cleared MIN_RELEVANCE. There is no
    // absolute floor, which is exactly issue #104.
    refuses: (ranked) => ranked.length === 0,
    reachable: (doc) => doc.installable,
  },
  {
    id: "baseline-raw",
    label: "scoreMatch, ungated — ordering ability alone",
    rank: (query) => rankBaseline(index, query, "raw"),
    refuses: (ranked) => ranked.length === 0,
    reachable: () => true,
  },
  {
    id: "bm25f",
    label: "BM25F over the committed index + exact-name fast path (no floor)",
    rank: (query) => bm25f.rank(query),
    refuses: (ranked) => ranked.length === 0,
    reachable: () => true,
  },
  {
    id: "bm25f-no-expansion",
    label: "BM25F over the same index with expansions stripped",
    rank: (query) => bm25fNoExpansion.rank(query),
    refuses: (ranked) => ranked.length === 0,
    reachable: () => true,
  },
  {
    id: "bm25f-decide",
    label: "BM25F + the L2 decide layer: surface filter, calibrated floor, band",
    rank: (query) => decide({ index, query, ranked: bm25f.rank(query), floor: ADMISSION_FLOOR }).admitted,
    // A `noMatch` is a refusal. This is the system the product ships.
    refuses: (ranked) => ranked.length === 0,
    reachable: isReachable,
  },
];

const requested = argValue("--system");
const selected = requested ? systems.filter((s) => s.id === requested) : systems;
if (selected.length === 0) {
  throw new Error(`Unknown system ${requested}. Known: ${systems.map((s) => s.id).join(", ")}`);
}

mkdirSync(resultsDir, { recursive: true });

const runs = selected.map((system) => scoreSystem(system));
for (const run of runs) {
  writeFileSync(
    join(resultsDir, `${run.system}.jsonl`),
    `${run.perQuery.map((row) => JSON.stringify(row)).join("\n")}\n`,
  );
}

const baselineRun = runs.find((run) => run.system === "baseline-shipped");
const comparisons: Array<{ system: string; against: string } & BootstrapResult> = [];
if (baselineRun) {
  for (const run of runs) {
    if (run.system === baselineRun.system) continue;
    comparisons.push({
      system: run.system,
      against: baselineRun.system,
      ...pairedBootstrap(
        baselineRun.perQuery.map((row) => row.reciprocalRank),
        run.perQuery.map((row) => row.reciprocalRank),
      ),
    });
  }
}

const expansionComparison =
  runs.find((run) => run.system === "bm25f") && runs.find((run) => run.system === "bm25f-no-expansion")
    ? {
        system: "bm25f",
        against: "bm25f-no-expansion",
        ...pairedBootstrap(
          (runs.find((run) => run.system === "bm25f-no-expansion")?.perQuery ?? []).map(
            (row) => row.reciprocalRank,
          ),
          (runs.find((run) => run.system === "bm25f")?.perQuery ?? []).map(
            (row) => row.reciprocalRank,
          ),
        ),
      }
    : undefined;
if (expansionComparison) comparisons.push(expansionComparison);

const ledger = {
  schema: "gaia.bench-ledger/v1",
  ranAt: new Date().toISOString(),
  index: {
    schema: index.schema,
    generatedAt: index.generatedAt,
    sourceDigest: index.sourceDigest,
    builder: index.builder,
    docs: index.stats.docs,
    expandedDocs: index.stats.expandedDocs,
    expansionCoverage: round4(index.stats.expandedDocs / (index.stats.docs || 1)),
  },
  builderVersion: INDEX_BUILDER_VERSION,
  goldSet: { queries: gold.length, ambiguous: gold.filter((entry) => entry.ambiguous).length },
  unanswerableSet: { queries: unanswerable.length },
  /**
   * Human adjudication, reported beside the machine labels rather than merged
   * into them. `reviewed` is the only subset an absolute label-derived claim may
   * be stated over; `uncertain` and `unreviewed` are counted, never scored.
   */
  adjudication: {
    provenance: adjudication.provenance,
    claimLimits: adjudication.provenance.claimLimits,
  },
  systems: runs.map(({ perQuery: _perQuery, ...summary }) => summary),
  comparisons,
  floorSweep: argFlag("--calibrate") ? sweepFloor() : undefined,
  coverageSweep: argFlag("--calibrate") ? sweepCoverage() : undefined,
  lengthBands: lengthBands(),
};

writeFileSync(join(resultsDir, "ledger.json"), `${JSON.stringify(ledger, null, 2)}\n`);
printReport();

function hasExpansions(id: string): boolean {
  return (index.docs.find((doc) => doc.id === id)?.retrieval.expansions.length ?? 0) > 0;
}

function scoreSystem(system: System) {
  const perQuery = gold.map((entry) => {
    const ranked = system.rank(entry.query);
    const ids = ranked.map((hit) => hit.doc.id);
    return {
      query: entry.query,
      correctId: entry.skillId,
      ...(entry.level ? { level: entry.level } : {}),
      returned: ids.slice(0, 10),
      rank: ids.indexOf(entry.skillId) + 1 || null,
      reciprocalRank: reciprocalRank(ids, entry.skillId),
      topScore: ranked[0]?.score ?? 0,
      margin: marginOf(ranked),
      matchKind: ranked[0]?.matchKind ?? null,
      refused: system.refuses(ranked),
    };
  });

  const refusals = unanswerable.map((entry) => {
    const ranked = system.rank(entry.query);
    return {
      query: entry.query,
      ...(entry.distance ? { distance: entry.distance } : {}),
      refused: system.refuses(ranked),
      topScore: ranked[0]?.score ?? 0,
      topId: ranked[0]?.doc.id ?? null,
    };
  });

  const byId = new Map(index.docs.map((doc) => [doc.id, doc]));
  const reachableRows = perQuery.filter((row) => {
    const doc = byId.get(row.correctId);
    return doc !== undefined && system.reachable(doc);
  });

  // Adjudication is scored off the SAME rankings this run already produced. It
  // never re-ranks, never filters, and never feeds the floor.
  const rankedByCase = new Map<string, string[]>();
  perQuery.forEach((row, position) => {
    rankedByCase.set(`gold-${String(position + 1).padStart(3, "0")}`, row.returned);
  });
  // A human-named alternative only scores if it is a real id in this corpus.
  const corpusIds = new Set(index.docs.map((doc) => doc.id));

  return {
    system: system.id,
    label: system.label,
    /** Gold targets this system could return at all. Its MRR ceiling is this / 100. */
    reachableTargets: reachableRows.length,
    /** MRR over the queries this system can actually answer — the ranker's own score. */
    mrrOnReachable: round4(mean(reachableRows.map((row) => row.reciprocalRank))),
    /**
     * Partial expansion coverage is not neutral — an expanded document has a
     * field to match in that an unexpanded one does not. Split the score by
     * whether the correct answer carries expansions, so a coverage gap shows
     * up as the regression it is instead of hiding inside an average.
     */
    coverageSplit: {
      expandedTargets: {
        n: perQuery.filter((row) => hasExpansions(row.correctId)).length,
        mrr: round4(
          mean(
            perQuery
              .filter((row) => hasExpansions(row.correctId))
              .map((row) => row.reciprocalRank),
          ),
        ),
      },
      unexpandedTargets: {
        n: perQuery.filter((row) => !hasExpansions(row.correctId)).length,
        mrr: round4(
          mean(
            perQuery
              .filter((row) => !hasExpansions(row.correctId))
              .map((row) => row.reciprocalRank),
          ),
        ),
      },
    },
    mrr: round4(mean(perQuery.map((row) => row.reciprocalRank))),
    /**
     * Human-adjudicated slices. Strictly additive: the numbers above are
     * computed from the machine labels and are unchanged by their presence.
     * Only `adjudicated.reviewed` supports an absolute label-derived claim.
     */
    adjudicated: scoreAdjudicated(adjudication, gold, rankedByCase, corpusIds),
    // Six gold entries name a target that no honest query can separate from a
    // sibling (README § Provenance). Reported both ways rather than quietly
    // dropped: excluding them is a judgement, and the reader gets to see it.
    mrrExcludingAmbiguous: round4(
      mean(
        perQuery
          .filter((_row, position) => !gold[position]?.ambiguous)
          .map((row) => row.reciprocalRank),
      ),
    ),
    recallAt5: round4(
      recallAt(
        perQuery.map((row) => ({ ranked: row.returned, correctId: row.correctId })),
        5,
      ),
    ),
    // G2 — the fraction of deliberately-unanswerable queries that get a
    // `noMatch` rather than a confident wrong card.
    refusalRate: round4(
      refusals.length === 0 ? 0 : refusals.filter((row) => row.refused).length / refusals.length,
    ),
    /** Answerable queries wrongly refused. A floor that refuses everything passes G2 and fails the product. */
    falseRefusalRate: round4(
      perQuery.length === 0 ? 0 : perQuery.filter((row) => row.refused).length / perQuery.length,
    ),
    perQuery,
    refusals,
  };
}

/**
 * SPEC §4.4 — score both sets, then choose the threshold maximising separation.
 * Reported, never silently applied: a floor picked to make the gate pass is the
 * failure mode the risk register names.
 */
function sweepFloor() {
  // Exact name/id hits skip ranking entirely (SPEC §3.4), so they never meet a
  // floor and must not stretch the sweep's range. They are counted, not scored.
  const topScores = (entries: ReadonlyArray<{ query: string }>) =>
    entries
      .map((entry) => bm25f.rank(entry.query)[0])
      .filter((hit) => hit?.matchKind !== "exact")
      .map((hit) => hit?.score ?? 0);
  const answerable = topScores(gold);
  const rejectable = topScores(unanswerable);
  const exactBypass = gold.length - answerable.length;
  const ceiling = Math.max(0, ...answerable, ...rejectable);
  const steps = 200;

  const points = [];
  for (let step = 0; step <= steps; step++) {
    const floor = (ceiling * step) / steps;
    const admitted = answerable.filter((score) => score >= floor).length / (answerable.length || 1);
    const rejected =
      rejectable.filter((score) => score < floor).length / (rejectable.length || 1);
    points.push({ floor: round4(floor), answerableAdmitted: round4(admitted), unanswerableRejected: round4(rejected) });
  }

  // The floor is the cheapest one that clears G2 (>= 0.9 rejected); among those,
  // the one admitting the most answerable queries.
  const viable = points.filter((point) => point.unanswerableRejected >= 0.9);
  const recommended =
    viable.length === 0
      ? null
      : viable.reduce((best, point) =>
          point.answerableAdmitted > best.answerableAdmitted ? point : best,
        );

  return {
    exactBypass,
    answerableTopScores: answerable.map(round4),
    unanswerableTopScores: rejectable.map(round4),
    points,
    recommended,
    note:
      recommended === null
        ? "No floor rejects >=90% of the unanswerable set. That is a finding (D8), not a knob to turn."
        : undefined,
  };
}

// ---- #296: length bands and the coverage calibration ---------------------


function wordCount(query: string): number {
  return query.trim().split(/\s+/).filter(Boolean).length;
}

function bandOf(query: string): LengthBand {
  const words = wordCount(query);
  return words <= 10 ? "<=10" : words <= 20 ? "11-20" : words <= 30 ? "21-30" : ">30";
}

/** Everything both admission tests read, from the product path: decide's own eligibility filter, no floor. */
function topEligible(query: string) {
  const top = decide({ index, query, ranked: bm25f.rank(query), floor: null }).admitted[0];
  return top
    ? { exact: top.matchKind === "exact", score: top.score, coverage: top.coverage ?? 0, id: top.doc.id }
    : { exact: false, score: 0, coverage: 0, id: null };
}


/**
 * Admission by query-length band, for the historical and short sets together,
 * under three policies: the raw floor alone (what shipped before #296), the
 * raw floor or the coverage test (what ships now). Product path: the same
 * eligibility filter `decide` applies, so these are the rates a person sees.
 */
function lengthBands() {
  const goldRows = allGold.map((entry) => ({
    band: bandOf(entry.query),
    ...topEligible(entry.query),
    correct: new Set([entry.skillId, ...((entry as { alsoCorrect?: string[] }).alsoCorrect ?? [])]),
  }));
  const negRows = allUnanswerable.map((entry) => ({ band: bandOf(entry.query), ...topEligible(entry.query) }));
  const policies = {
    rawFloor: (row: { exact: boolean; score: number; coverage: number }) =>
      row.exact || clearsAdmission(row, ADMISSION_FLOOR, null),
    floorOrCoverage: (row: { exact: boolean; score: number; coverage: number }) =>
      row.exact || clearsAdmission(row, ADMISSION_FLOOR, ADMISSION_COVERAGE),
  };
  const out: Record<string, unknown> = {};
  for (const [name, admits] of Object.entries(policies)) {
    out[name] = Object.fromEntries(
      LENGTH_BANDS.map((band) => {
        const g = goldRows.filter((row) => row.band === band);
        const n = negRows.filter((row) => row.band === band);
        const admittedGold = g.filter(admits);
        return [
          band,
          {
            gold: { n: g.length, admitted: admittedGold.length, admittedCorrectTop: admittedGold.filter((row) => row.id !== null && row.correct.has(row.id)).length },
            unanswerable: { n: n.length, admitted: n.filter(admits).length },
          },
        ];
      }),
    );
  }
  return out;
}

/**
 * The coverage threshold (ADMISSION_COVERAGE). Policy: the lowest threshold at
 * which the short band (<= 10 words) admits no larger a share of the
 * unanswerable set than the raw floor already admits on the long band
 * (> 10 words). Equal false-admission across lengths is what "judged fairly"
 * means here; recall is then whatever that buys, reported rather than chased.
 */
function sweepCoverage() {
  const rowsOf = (entries: ReadonlyArray<{ query: string }>) =>
    entries.filter((entry) => entry.query.trim()).map((entry) => ({ short: wordCount(entry.query) <= 10, ...topEligible(entry.query) }));
  const goldRows = rowsOf(allGold);
  const negRows = rowsOf(allUnanswerable);
  const longNeg = negRows.filter((row) => !row.short);
  const shortNeg = negRows.filter((row) => row.short);
  const shortGold = goldRows.filter((row) => row.short);
  const rawAdmits = (row: { exact: boolean; score: number; coverage: number }) =>
    row.exact || clearsAdmission(row, ADMISSION_FLOOR, null);
  const target = longNeg.filter(rawAdmits).length / (longNeg.length || 1);
  const points = [];
  for (let step = 20; step <= 100; step++) {
    const threshold = step / 100;
    const admits = (row: { exact: boolean; score: number; coverage: number }) =>
      row.exact || clearsAdmission(row, ADMISSION_FLOOR, threshold);
    points.push({
      coverage: threshold,
      shortGoldAdmitted: round4(shortGold.filter(admits).length / (shortGold.length || 1)),
      shortUnanswerableAdmitted: round4(shortNeg.filter(admits).length / (shortNeg.length || 1)),
      allGoldAdmitted: round4(goldRows.filter(admits).length / (goldRows.length || 1)),
      allUnanswerableAdmitted: round4(negRows.filter(admits).length / (negRows.length || 1)),
    });
  }
  const recommended = points.find((point) => point.shortUnanswerableAdmitted <= target) ?? null;
  return {
    policy:
      "lowest coverage threshold whose short-band (<=10 words) unanswerable admission does not exceed the raw floor's long-band (>10 words) unanswerable admission",
    longBandUnanswerableAdmittedAtFloor: round4(target),
    sets: { gold: allGold.length, goldShort: goldShort.length, unanswerable: allUnanswerable.length, unanswerableShort: unanswerableShort.length },
    points,
    recommended,
    shipped: ADMISSION_COVERAGE,
  };
}

function printReport(): void {
  console.log(`\ngold ${gold.length} queries · unanswerable ${unanswerable.length} · index ${index.stats.docs} docs @ ${index.generatedAt}\n`);
  console.log(
    ["system", "MRR", "R@5", "refuse(neg)", "false-refuse"].map(pad).join(" ") + "\n" + "-".repeat(72),
  );
  for (const run of runs) {
    console.log(
      [run.system, run.mrr.toFixed(4), run.recallAt5.toFixed(4), run.refusalRate.toFixed(4), run.falseRefusalRate.toFixed(4)]
        .map(pad)
        .join(" "),
    );
  }
  if (runs[0]?.adjudicated) {
    console.log(
      `\nadjudicated — absolute label-derived claims may only be stated over the ` +
        `${runs[0].adjudicated.reviewed.n} human-confirmed case(s). ` +
        `uncertain and unreviewed are counted, never scored.\n` +
        ["system", "confirmed n", "MRR", "R@5", "resolved n", "MRR", "R@5", "corr", "uns", "unrev", "prose"]
          .map(pad)
          .join(" "),
    );
    for (const run of runs) {
      const a = run.adjudicated;
      console.log(
        [
          run.system,
          String(a.reviewed.n),
          a.reviewed.mrr.toFixed(4),
          a.reviewed.recallAt5.toFixed(4),
          String(a.resolved.n),
          a.resolved.mrr.toFixed(4),
          a.resolved.recallAt5.toFixed(4),
          String(a.corrected),
          String(a.uncertain),
          String(a.unreviewed),
          String(a.namedAlternativeUnresolvable),
        ]
          .map(pad)
          .join(" "),
      );
    }
  }
  for (const comparison of comparisons) {
    console.log(
      `\nΔ MRR (${comparison.system} vs ${comparison.against}) = ${signed(comparison.delta)}, ` +
        `95% CI [${signed(comparison.ciLow)}, ${signed(comparison.ciHigh)}], n = ${gold.length} — ` +
        `${comparison.excludesZero ? "CI excludes zero (G1 met)" : "CI includes zero (G1 NOT met)"}`,
    );
  }
  if (ledger.floorSweep) {
    const recommended = ledger.floorSweep.recommended;
    console.log(
      recommended
        ? `\nfloor sweep — recommended FLOOR ${recommended.floor} · admits ${(recommended.answerableAdmitted * 100).toFixed(0)}% of gold · rejects ${(recommended.unanswerableRejected * 100).toFixed(0)}% of unanswerable`
        : `\nfloor sweep — ${ledger.floorSweep.note}`,
    );
  }
  if (ledger.coverageSweep) {
    const recommended = ledger.coverageSweep.recommended;
    console.log(
      recommended
        ? `\ncoverage sweep — recommended COVERAGE ${recommended.coverage} (shipped ${ADMISSION_COVERAGE}) · short gold admitted ${(recommended.shortGoldAdmitted * 100).toFixed(0)}% · short unanswerable admitted ${(recommended.shortUnanswerableAdmitted * 100).toFixed(0)}% (long-band target ${(ledger.coverageSweep.longBandUnanswerableAdmittedAtFloor * 100).toFixed(0)}%)`
        : "\ncoverage sweep — no threshold meets the parity policy",
    );
  }
  console.log("\nadmission by query length (gold admitted/n [correct top] · unanswerable admitted/n)");
  for (const [policy, bands] of Object.entries(ledger.lengthBands)) {
    const cells = Object.entries(bands as Record<string, { gold: { n: number; admitted: number; admittedCorrectTop: number }; unanswerable: { n: number; admitted: number } }>)
      .map(([band, row]) => `${band}: ${row.gold.admitted}/${row.gold.n} [${row.gold.admittedCorrectTop}] · ${row.unanswerable.admitted}/${row.unanswerable.n}`);
    console.log(`  ${pad(policy)} ${cells.join("   ")}`);
  }
  console.log(`\nledger  ${join(resultsDir, "ledger.json")}`);
}

function loadIndex(): SkillIndex {
  const raw = JSON.parse(
    readFileSync(join(here, "fixtures", "pinned-skill-index.json"), "utf8"),
  );
  assertSkillIndex(raw);
  return raw;
}

function readJsonl<T>(bytes: Uint8Array): T[] {
  return Buffer.from(bytes)
    .toString("utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("//"))
    .map((line) => JSON.parse(line) as T);
}

function argValue(flag: string): string | undefined {
  const at = process.argv.indexOf(flag);
  return at === -1 ? undefined : process.argv[at + 1];
}

function argFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function pad(value: string): string {
  return value.padEnd(14);
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(4)}`;
}

function round4(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : value;
}
