// Skill Heaven's calibrated admission floor (SPEC §4.4, DELIVERABLE 4).
//
// The canon Tree does not publish a retrieval floor (`stats.floor` is omitted
// from `gaia.skill-index/v2`), because retrieval policy belongs to the consumer
// rather than the registry. This module holds the calibrated floor moved out of
// `bench/corpus/floor.json` without retuning.

import type { FloorCalibration, SkillIndex } from "./schema.js";

export const ADMISSION_FLOOR = 27.9867;

export type AdmissionFloorMetadata = FloorCalibration & {
  readonly floor: number;
  readonly policy: string;
  readonly separation: number;
  readonly unanswerableSetRevision: string;
  readonly meetsG2: boolean;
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
});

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
