// #126 R8 / #296: the length-fair admission test. The raw floor stays the test
// for long requests; a short label is also judged by the share of its own
// ceiling it reaches. These tests hold the code to the calibration metadata.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { Bm25fRanker } from "../src/retrieval/bm25f.js";
import { decide } from "../src/retrieval/decide.js";
import {
  ADMISSION_COVERAGE,
  ADMISSION_FLOOR,
  ADMISSION_FLOOR_CALIBRATION,
  COVERAGE_MIN_SCORE,
  clearsAdmission,
  resolveAdmissionCoverage,
} from "../src/retrieval/floor.js";
import { assertSkillIndex, type SkillIndex } from "../src/retrieval/schema.js";

const bench = join(dirname(fileURLToPath(import.meta.url)), "..", "bench");
const raw: unknown = JSON.parse(readFileSync(join(bench, "fixtures", "pinned-skill-index.json"), "utf8"));
assertSkillIndex(raw);
const index: SkillIndex = raw;
const ranker = new Bm25fRanker(index);

type Entry = { query: string; skillId?: string };
function readSet(name: string): Entry[] {
  return readFileSync(join(bench, name), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("//"))
    .map((line) => JSON.parse(line) as Entry)
    .filter((entry) => entry.query.trim().length > 0);
}
const words = (query: string) => query.trim().split(/\s+/).length;
const gold = [...readSet("gold.jsonl"), ...readSet("gold-short.jsonl")];
const unanswerable = [...readSet("unanswerable.jsonl"), ...readSet("unanswerable-short.jsonl")];
const admitted = (query: string, coverage?: null) =>
  decide({ index, query, ranked: ranker.rank(query), ...(coverage === null ? { coverage } : {}) }).noMatch === null;

describe("clearsAdmission", () => {
  it("is the raw floor, or coverage with a minimum score", () => {
    expect(clearsAdmission({ score: 1 }, null, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: ADMISSION_FLOOR, coverage: 0 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: 20, coverage: 0.5 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(true);
    expect(clearsAdmission({ score: 20, coverage: 0.3 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
    expect(clearsAdmission({ score: COVERAGE_MIN_SCORE - 0.01, coverage: 0.99 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
    expect(clearsAdmission({ score: 20, coverage: 0.9 }, ADMISSION_FLOOR, null)).toBe(false);
    expect(clearsAdmission({ score: 20 }, ADMISSION_FLOOR, ADMISSION_COVERAGE)).toBe(false);
  });

  it("goes with the calibrated floor only; an explicit override wins", () => {
    expect(resolveAdmissionCoverage(null)).toBeNull();
    expect(resolveAdmissionCoverage(1000)).toBeNull();
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR)).toBe(ADMISSION_COVERAGE);
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR, null)).toBeNull();
    expect(resolveAdmissionCoverage(ADMISSION_FLOOR, 0.9)).toBe(0.9);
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
    for (const { query } of [...gold, ...unanswerable].filter((entry) => words(entry.query) > 10)) {
      expect(admitted(query), query).toBe(admitted(query, null));
    }
  });

  it("reproduces the short-band rates recorded in ADMISSION_FLOOR_CALIBRATION.coverage", () => {
    const shortGold = gold.filter((entry) => words(entry.query) <= 10);
    const shortNeg = unanswerable.filter((entry) => words(entry.query) <= 10);
    const longNeg = unanswerable.filter((entry) => words(entry.query) > 10);
    const rate = (entries: Entry[], coverage?: null) =>
      Math.round((entries.filter((entry) => admitted(entry.query, coverage)).length / entries.length) * 10_000) / 10_000;
    const recorded = ADMISSION_FLOOR_CALIBRATION.coverage.results;
    expect(rate(shortGold)).toBe(recorded.shortGoldAdmitted);
    expect(rate(shortNeg)).toBe(recorded.shortUnanswerableAdmitted);
    expect(rate(longNeg, null)).toBe(recorded.longBandUnanswerableAdmittedAtFloor);
    // The parity policy: short-band false admission no worse than the floor's long-band rate.
    expect(recorded.shortUnanswerableAdmitted).toBeLessThanOrEqual(recorded.longBandUnanswerableAdmittedAtFloor);
  });
});
