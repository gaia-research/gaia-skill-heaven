import type { SkillIndex } from "skill-zero";

/**
 * An index built in memory from a canonical Tree projection (the live
 * `/graph/named/index.json` fallback, or a local Tree checkout's
 * `docs/graph/named/index.json`) must rank under Skill Heaven's calibrated
 * admission floor, exactly like the published `gaia.skill-index/v2` file, which
 * omits `stats.floor` because retrieval policy belongs to the consumer.
 *
 * `buildSkillIndex` writes `floor: null`, the synthetic-fixture default, and
 * `resolveAdmissionFloor` honours an explicit null as "no floor" — so passing
 * the built index through unchanged would silently admit the top hit of any
 * unrelated query. Dropping the field lets the calibrated default apply.
 */
export function withConsumerAdmissionFloor(index: SkillIndex): SkillIndex {
  const stats = { ...index.stats };
  delete stats.floor;
  delete stats.floorCalibration;
  return { ...index, stats };
}
