// #126 R8 / #296: the length-fair admission test. The raw floor stays the test
// for long requests; a short request is also judged by the share of its own
// ceiling it reaches. These tests hold the code to the calibration metadata.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  benchDir,
  calibrateCoverage,
  loadPinnedIndex,
  readBenchSet,
  wordCount,
} from "../bench/coverage-calibration.js";
import { Bm25fRanker } from "../src/retrieval/bm25f.js";
import { decide } from "../src/retrieval/decide.js";
import {
  ADMISSION_COVERAGE,
  ADMISSION_FLOOR,
  ADMISSION_FLOOR_CALIBRATION,
  COVERAGE_MIN_INFORMATIVE_MATCHES,
  COVERAGE_MIN_SCORE,
  clearsAdmission,
  resolveAdmissionCoverage,
} from "../src/retrieval/floor.js";

const index = loadPinnedIndex();
const ranker = new Bm25fRanker(index);
const gold = [...readBenchSet("gold.jsonl"), ...readBenchSet("gold-short.jsonl")];
const unanswerable = [...readBenchSet("unanswerable.jsonl"), ...readBenchSet("unanswerable-short.jsonl")];
const run = (query: string, coverage?: null) =>
  decide({ index, query, ranked: ranker.rank(query), ...(coverage === null ? { coverage } : {}) });
const admitted = (query: string, coverage?: null) => run(query, coverage).noMatch === null;
const recorded = ADMISSION_FLOOR_CALIBRATION.coverage;
/** One item in the 24-entry short negative set moves a rate by ~0.042; allow two. */
const MARGIN = 0.1;

describe("clearsAdmission", () => {
  const ok = { coverage: 0.5, informativeMatches: 2 };
  it("is the raw floor, or coverage with a minimum score and two informative matches", () => {
    expect(clearsAdmission({ score: 1 }, null, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: ADMISSION_FLOOR, coverage: 0 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: 20, ...ok }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: 20, ...ok, coverage: 0.3 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
    expect(clearsAdmission({ score: COVERAGE_MIN_SCORE - 0.01, ...ok }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
    expect(
      clearsAdmission(
        { score: 20, ...ok, informativeMatches: COVERAGE_MIN_INFORMATIVE_MATCHES - 1 },
        ADMISSION_FLOOR,
        ADMISSION_COVERAGE,
      ),
    ).toBe(false);
    expect(clearsAdmission({ score: 20, ...ok }, ADMISSION_FLOOR, null)).toBe(false);
    expect(clearsAdmission({ score: 20 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
  });

  it("goes with the calibrated floor only; an explicit override wins", () => {
    expect(resolveAdmissionCoverage(null)).toBeNull();
    expect(resolveAdmissionCoverage(1000)).toBeNull();
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR)).toBe(ADMISSION_COVERAGE);
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR, null)).toBeNull();
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR, 0.9)).toBe(0.9);
  });

  it("decide reports the coverage threshold it applied", () => {
    expect(run("simulate a quantum circuit").coverage).toBe(ADMISSION_COVERAGE);
    expect(run("simulate a quantum circuit", null).coverage).toBeNull();
    expect(decide({ index, query: "x", ranked: [], floor: null }).coverage).toBeNull();
  });
});

describe("coverage on the pinned index", () => {
  it("is a share of the query's ceiling: every ranked hit sits in [0, 1)", () => {
    for (const { query } of [...gold, ...unanswerable]) {
      for (const hit of ranker.rank(query)) {
        if (hit.matchKind === "exact") continue;
        expect(hit.coverage).toBeGreaterThanOrEqual(0);
        expect(hit.coverage).toBeLessThan(1);
        expect(hit.coverage).toBeCloseTo(hit.score / ranker.queryCeiling(query), 10);
      }
    }
  });

  it("leaves every query over 10 words decided exactly as the raw floor decided it", () => {
    for (const { query } of [...gold, ...unanswerable].filter((entry) => wordCount(entry.query) > 10)) {
      expect(admitted(query), query).toBe(admitted(query, null));
    }
  });

  it("refuses one- and two-word fuzzy queries that match a single informative word", () => {
    // Each has high coverage (a tiny ceiling) and one rare-word hit.
    for (const query of ["kubernetes", "the kubernetes", "kubernetes cluster", "pytest", "remotion", "deploy"]) {
      expect(run(query).noMatch?.reason, query).toBe("below_floor");
    }
    // A misspelled name matches nothing and stays an honest miss.
    expect(run("figmaa").noMatch?.reason).toBe("no_candidates");
  });

  it("still resolves exact names and owner/name ids through their own path", () => {
    expect(run("garrytan/review").admitted[0]?.doc.id).toBe("garrytan/review");
    expect(run("review").admitted[0]?.matchKind).toBe("exact");
    // Two informative words are enough for the coverage path.
    expect(run("qiskit circuit").admitted[0]?.doc.id).toBe("k-dense-ai/qiskit");
  });
});

describe("the calibration metadata matches the sets and the code", () => {
  const revision = (name: string) =>
    createHash("sha1").update(readFileSync(join(benchDir, name))).digest("hex").slice(0, 12);

  it("names the exact bytes of the four sets", () => {
    expect(recorded.sets).toEqual({
      gold: revision("gold.jsonl"),
      goldShort: revision("gold-short.jsonl"),
      unanswerable: revision("unanswerable.jsonl"),
      unanswerableShort: revision("unanswerable-short.jsonl"),
    });
  });

  const calibration = calibrateCoverage(index, { gold, unanswerable });

  it("the sweep recommends the shipped threshold", () => {
    expect(calibration.recommended).toBe(ADMISSION_COVERAGE);
    expect(recorded.coverage).toBe(ADMISSION_COVERAGE);
    expect(recorded.minScore).toBe(COVERAGE_MIN_SCORE);
    expect(recorded.minInformativeMatches).toBe(COVERAGE_MIN_INFORMATIVE_MATCHES);
  });

  it("reproduces the recorded in-sample and held-out rates", () => {
    expect(calibration.target).toBe(recorded.results.longBandUnanswerableAdmittedAtFloor);
    expect(calibration.inSample).toEqual({
      shortGoldAdmitted: recorded.results.shortGoldAdmitted,
      shortUnanswerableAdmitted: recorded.results.shortUnanswerableAdmitted,
      allGoldAdmitted: recorded.results.allGoldAdmitted,
      allUnanswerableAdmitted: recorded.results.allUnanswerableAdmitted,
    });
    expect(calibration.heldOut.folds).toBe(recorded.heldOut.folds);
    expect(calibration.heldOut.thresholds).toEqual(recorded.heldOut.thresholds);
    expect(calibration.heldOut.shortGoldAdmitted).toBe(recorded.heldOut.shortGoldAdmitted);
    expect(calibration.heldOut.shortUnanswerableAdmitted).toBe(recorded.heldOut.shortUnanswerableAdmitted);
  });

  it("short-query false admission stays near the long-query rate, in-sample and held out", () => {
    // A margin, not a knife edge: one item moves these rates by ~0.04.
    expect(Math.abs(calibration.inSample.shortUnanswerableAdmitted - calibration.target)).toBeLessThanOrEqual(MARGIN);
    expect(Math.abs(calibration.heldOut.shortUnanswerableAdmitted - calibration.target)).toBeLessThanOrEqual(MARGIN);
  });
});
