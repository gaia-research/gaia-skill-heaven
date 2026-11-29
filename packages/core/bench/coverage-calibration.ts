// The coverage calibration (#296, review of #299), pure so the runner and the
// tests share one implementation. Reads an index and the bench sets; writes
// nothing.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Bm25fRanker } from "../src/retrieval/bm25f.js";
import { decide } from "../src/retrieval/decide.js";
import { ADMISSION_FLOOR, clearsAdmission } from "../src/retrieval/floor.js";
import { assertSkillIndex, type SkillIndex } from "../src/retrieval/schema.js";

export const benchDir = dirname(fileURLToPath(import.meta.url));

export type BenchEntry = { query: string; skillId?: string; alsoCorrect?: string[] };

export function readBenchSet(name: string): BenchEntry[] {
  return readFileSync(join(benchDir, name), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("//"))
    .map((line) => JSON.parse(line) as BenchEntry)
    .filter((entry) => entry.query.trim().length > 0);
}

export function loadPinnedIndex(): SkillIndex {
  const raw: unknown = JSON.parse(readFileSync(join(benchDir, "fixtures", "pinned-skill-index.json"), "utf8"));
  assertSkillIndex(raw);
  return raw;
}

export function wordCount(query: string): number {
  return query.trim().split(/\s+/).filter(Boolean).length;
}

export type CoverageRow = {
  query: string;
  short: boolean;
  exact: boolean;
  score: number;
  coverage: number;
  informativeMatches: number;
  id: string | null;
};

/** The product path: decide's own eligibility filter, no floor, top eligible hit. */
export function coverageRow(index: SkillIndex, ranker: Bm25fRanker, query: string): CoverageRow {
  const top = decide({ index, query, ranked: ranker.rank(query), floor: null }).admitted[0];
  return {
    query,
    short: wordCount(query) <= 10,
    exact: top?.matchKind === "exact",
    score: top?.score ?? 0,
    coverage: top?.coverage ?? 0,
    informativeMatches: top?.informativeMatches ?? 0,
    id: top?.doc.id ?? null,
  };
}

export function admits(row: CoverageRow, coverage: number | null): boolean {
  return row.exact || clearsAdmission(row, ADMISSION_FLOOR, coverage);
}

const share = (rows: readonly CoverageRow[], coverage: number | null) =>
  rows.length === 0 ? 0 : rows.filter((row) => admits(row, coverage)).length / rows.length;

export const COVERAGE_GRID = Array.from({ length: 81 }, (_, i) => (20 + i) / 100);

/**
 * Policy: the lowest coverage threshold at which the short band (<= 10 words)
 * admits no larger a share of the unanswerable set than the raw floor already
 * admits on the long band (> 10 words). The target comes from the long
 * negatives at the fixed floor; only the short negatives choose the threshold.
 */
export function fitCoverage(shortNeg: readonly CoverageRow[], target: number): number | null {
  return COVERAGE_GRID.find((threshold) => share(shortNeg, threshold) <= target + 1e-9) ?? null;
}

export type Calibration = {
  target: number;
  recommended: number | null;
  inSample: { shortGoldAdmitted: number; shortUnanswerableAdmitted: number; allGoldAdmitted: number; allUnanswerableAdmitted: number };
  heldOut: {
    folds: number;
    thresholds: Array<number | null>;
    shortGoldAdmitted: number;
    shortUnanswerableAdmitted: number;
    note: string;
  };
};

/**
 * Fit on the whole short set (in-sample), and k-fold: fit on k-1 folds of the
 * short negatives, then count admissions on the held-out fold of each short
 * set with that fold's threshold, pooled. Folds are assigned by position
 * (i mod k), so the split is deterministic.
 */
export function calibrateCoverage(
  index: SkillIndex,
  sets: { gold: readonly BenchEntry[]; unanswerable: readonly BenchEntry[] },
  folds = 4,
): Calibration {
  const ranker = new Bm25fRanker(index);
  const goldRows = sets.gold.map((entry) => coverageRow(index, ranker, entry.query));
  const negRows = sets.unanswerable.map((entry) => coverageRow(index, ranker, entry.query));
  const shortGold = goldRows.filter((row) => row.short);
  const shortNeg = negRows.filter((row) => row.short);
  const target = share(negRows.filter((row) => !row.short), null);
  const recommended = fitCoverage(shortNeg, target);

  const thresholds: Array<number | null> = [];
  let goldAdmitted = 0;
  let negAdmitted = 0;
  for (let fold = 0; fold < folds; fold++) {
    const threshold = fitCoverage(shortNeg.filter((_, i) => i % folds !== fold), target);
    thresholds.push(threshold);
    goldAdmitted += shortGold.filter((row, i) => i % folds === fold && admits(row, threshold)).length;
    negAdmitted += shortNeg.filter((row, i) => i % folds === fold && admits(row, threshold)).length;
  }

  return {
    target: round4(target),
    recommended,
    inSample: {
      shortGoldAdmitted: round4(share(shortGold, recommended)),
      shortUnanswerableAdmitted: round4(share(shortNeg, recommended)),
      allGoldAdmitted: round4(share(goldRows, recommended)),
      allUnanswerableAdmitted: round4(share(negRows, recommended)),
    },
    heldOut: {
      folds,
      thresholds,
      shortGoldAdmitted: round4(goldAdmitted / (shortGold.length || 1)),
      shortUnanswerableAdmitted: round4(negAdmitted / (shortNeg.length || 1)),
      note:
        "Held out from the threshold fit only. The short sets are short forms of the long sets, so they are not " +
        "independent of the long-band target, and they are small; neither number stands in for real session queries.",
    },
  };
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
