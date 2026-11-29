// Skill Heaven's calibrated admission floor (SPEC §4.4, DELIVERABLE 4).
//
// The canon Tree does not publish a retrieval floor (`stats.floor` is omitted
// from `gaia.skill-index/v2`), because retrieval policy belongs to the consumer
// rather than the registry. This module holds the calibrated floor moved out of
// `bench/corpus/floor.json` without retuning.

import type { FloorCalibration, SkillIndex } from "./schema.js";

export const ADMISSION_FLOOR = 27.9867;

/**
 * The length-fair second admission test (#126 R8, #296). A candidate below
 * `ADMISSION_FLOOR` is still admitted when its `coverage` (score as a share of
 * the query's own ceiling, `Bm25fRanker.queryCeiling`) reaches this value.
 *
 * Why a second test rather than a new floor: the raw floor was calibrated on
 * long natural requests (gold median 27 words, none of 10 words or fewer), and
 * on those it is left exactly as it was. A short label cannot reach a raw
 * BM25F score built from thirty words, however well it matches; coverage
 * judges it against what its own words could score. See
 * `ADMISSION_FLOOR_CALIBRATION.coverage` for how the value was chosen.
 */
export const ADMISSION_COVERAGE = 0.41;

/**
 * Coverage alone never admits a hit scoring below this. A one- or two-word
 * query that matches only a common word can have high coverage and say almost
 * nothing; this guard keeps it out. It is a sanity guard, not a calibrated
 * value: it binds on no query in the 2026-11-29 measurement sets (the
 * informative-match guard below is the one that does the work).
 */
export const COVERAGE_MIN_SCORE = 10;

/**
 * Coverage alone never admits a hit that matched fewer than this many
 * informative query terms (`ScoredSkill.informativeMatches`). A one- or
 * two-word query has a tiny ceiling, so a single rare-word match ("kubernetes")
 * reaches high coverage while saying almost nothing about fit. Such queries
 * still resolve by exact name or `owner/name` through their own path; a fuzzy
 * one needs a phrase or the raw floor.
 */
export const COVERAGE_MIN_INFORMATIVE_MATCHES = 2;

export type AdmissionCoverageMetadata = {
  readonly coverage: number;
  readonly minScore: number;
  readonly policy: string;
  readonly method: string;
  readonly calibratedAt: string;
  readonly index: string;
  readonly sets: {
    readonly gold: string;
    readonly goldShort: string;
    readonly unanswerable: string;
    readonly unanswerableShort: string;
  };
  readonly minInformativeMatches: number;
  /**
   * IN-SAMPLE: measured on the same short sets the threshold was fitted on.
   * Product path (decide's eligibility filter); n in `note`.
   */
  readonly results: {
    readonly longBandUnanswerableAdmittedAtFloor: number;
    readonly shortGoldAdmitted: number;
    readonly shortUnanswerableAdmitted: number;
    readonly allGoldAdmitted: number;
    readonly allUnanswerableAdmitted: number;
  };
  /** Held out from the fit: 4-fold over the short sets, pooled. */
  readonly heldOut: {
    readonly folds: number;
    readonly thresholds: readonly number[];
    readonly shortGoldAdmitted: number;
    readonly shortUnanswerableAdmitted: number;
  };
  readonly note: string;
};

export type AdmissionFloorMetadata = FloorCalibration & {
  readonly floor: number;
  readonly policy: string;
  readonly separation: number;
  readonly unanswerableSetRevision: string;
  readonly meetsG2: boolean;
  readonly coverage: AdmissionCoverageMetadata;
};

export const ADMISSION_FLOOR_CALIBRATION: AdmissionFloorMetadata = Object.freeze({
  floor: ADMISSION_FLOOR,
  policy: "highest threshold admitting >= 0.9 of the gold set",
  answerableAdmitted: 0.9082,
  unanswerableRejected: 0.7,
  separation: 0.9316,
  goldSetRevision: "bef70b19e710",
  unanswerableSetRevision: "0fcf0f3b786d",
  calibratedAt: "2026-10-30T16:13:11.049Z",
  meetsG2: false,
  note:
    "G2 (>=90% of the unanswerable set refused) is NOT met at a floor that keeps the product usable. " +
    "The two score distributions overlap: raw BM25F separates them on 93% of pairs, and reaching 90% rejection " +
    "would cost more than 10% of answerable queries. Recorded as a finding (D8) rather than resolved by moving " +
    "the threshold. n=20 negatives is also small; expansion (PLAN 1.7) should lift answerable scores without " +
    "lifting unanswerable ones, and this is re-run after it.",
  coverage: Object.freeze({
    coverage: ADMISSION_COVERAGE,
    minScore: COVERAGE_MIN_SCORE,
    minInformativeMatches: COVERAGE_MIN_INFORMATIVE_MATCHES,
    policy:
      "lowest coverage threshold whose short-band (<=10 words) unanswerable admission does not exceed " +
      "the raw floor's long-band (>10 words) unanswerable admission",
    method:
      "admit when score >= ADMISSION_FLOOR, or when score / queryCeiling(query) >= coverage, score >= minScore and " +
      "the hit matched >= minInformativeMatches query terms with idf >= 1; " +
      "queryCeiling = sum over query terms of idf(t) * (k1 + 1), unknown terms at maximal idf. " +
      "Swept 0.20..1.00 in 0.01 steps by `bench/run.ts --calibrate` (bench/coverage-calibration.ts; ledger results/runs/2026-11-29), " +
      "plus a 4-fold check: fit on 3/4 of the short negatives, count admissions on the held-out quarter",
    calibratedAt: "2026-11-29T05:15:48.806Z",
    index: "bench/fixtures/pinned-skill-index.json (gaia.skill-index/v2, 400 docs, generated 2026-10-30)",
    sets: Object.freeze({
      gold: "bef70b19e710",
      goldShort: "ff2b4bed93b6",
      unanswerable: "0fcf0f3b786d",
      unanswerableShort: "9ee59ecf6370",
    }),
    results: Object.freeze({
      longBandUnanswerableAdmittedAtFloor: 0.2105,
      shortGoldAdmitted: 0.8913,
      shortUnanswerableAdmitted: 0.2083,
      allGoldAdmitted: 0.8681,
      allUnanswerableAdmitted: 0.2093,
    }),
    heldOut: Object.freeze({
      folds: 4,
      thresholds: Object.freeze([0.44, 0.41, 0.52, 0.44]),
      shortGoldAdmitted: 0.8478,
      shortUnanswerableAdmitted: 0.2083,
    }),
    note:
      "The raw floor was calibrated on long requests (gold median 27 words, none <= 10). The coverage test leaves " +
      "every query > 10 words in both historical sets admitted or refused exactly as before; on the short band it " +
      "moves gold admission from 15/46 to 41/46 and unanswerable admission from 2/24 to 5/24 (in-sample), the rate " +
      "the floor already allows on long queries (4/19). Held out 4-fold: 39/46 gold and 5/24 unanswerable admitted. " +
      "Caveats: the short sets are short forms of the long sets (not independent of the long-band target), were " +
      "written by the B1 lane rather than drawn from real sessions, and are small (46 + 24): one item moves a rate by " +
      "about 0.04. Re-run when real session queries exist. " +
      "On the 483-doc live index cached 2026-11-24 the same threshold admits 41/46 short gold and 5/24 short unanswerable.",
  }),
});

/**
 * Whether `hit` clears the admission policy: the raw floor, or, failing that,
 * the length-fair coverage test. `floor === null` admits everything (the
 * synthetic-fixture and non-canonical-source contract); `coverage === null`
 * leaves the raw floor alone.
 */
export function clearsAdmission(
  hit: { score: number; coverage?: number | undefined; informativeMatches?: number | undefined },
  floor: number | null,
  coverage: number | null,
): boolean {
  if (floor === null || hit.score >= floor) return true;
  if (coverage === null || hit.coverage === undefined) return false;
  return (
    hit.coverage >= coverage &&
    hit.score >= COVERAGE_MIN_SCORE &&
    (hit.informativeMatches ?? 0) >= COVERAGE_MIN_INFORMATIVE_MATCHES
  );
}

/**
 * The coverage threshold that goes with `floor`. `ADMISSION_COVERAGE` was
 * calibrated together with `ADMISSION_FLOOR`, so it applies only when that is
 * the floor in force; an index-carried or caller-chosen floor is a different
 * policy and keeps the raw test alone. An explicit override (including `null`,
 * which turns the coverage test off) wins.
 */
export function resolveAdmissionCoverage(
  floor: number | null,
  overrideCoverage?: number | null | undefined,
): number | null {
  if (overrideCoverage !== undefined) return overrideCoverage;
  return floor === ADMISSION_FLOOR ? ADMISSION_COVERAGE : null;
}

/**
 * Precedence:
 * 1. Explicit caller override (`overrideFloor !== undefined`, including `null`)
 * 2. Index-carried floor (`index.stats.floor !== undefined`, preserving `null`
 *    on synthetic test fixtures from `buildSkillIndex`)
 * 3. Skill Heaven's calibrated default (`ADMISSION_FLOOR`) when the index omits
 *    `stats.floor` (canon Tree `gaia.skill-index/v2` shape).
 */
export function resolveAdmissionFloor(
  index: Pick<SkillIndex, "stats">,
  overrideFloor?: number | null | undefined,
): number | null {
  if (overrideFloor !== undefined) return overrideFloor;
  if (index.stats.floor !== undefined) return index.stats.floor;
  return ADMISSION_FLOOR;
}
