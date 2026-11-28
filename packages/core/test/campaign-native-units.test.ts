import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_SCHEMA_IDS,
  buildNativeManifestEntry,
  formatGapRef,
  isValidCharterForRecon,
  parseCampaignCharter,
  parseCampaignManifest,
  parseGapRef,
  buildWorkUnitQueue,
  parseWorkUnitRecord,
  type CampaignCharter,
  type CampaignRecon,
} from "../src/index.js";

const gap = { gapIndex: 1, query: "nothing to find", status: "no-match" } as const;
const manifest = (nativeEntries: unknown[]) => ({
  schema: CAMPAIGN_SCHEMA_IDS.manifest,
  reconId: "r1",
  gaps: [
    { gapIndex: 0, query: "q0", status: "matched", refused: false, refusal: null, selectedCardRefs: [] },
    { gapIndex: 1, query: gap.query, status: "no-match", refused: true, refusal: { kind: "no-match", reason: "x", note: "y" }, selectedCardRefs: [] },
  ],
  entries: [],
  nativeEntries,
});
const recon: CampaignRecon = {
  schema: CAMPAIGN_SCHEMA_IDS.recon,
  findings: [],
  citations: ["recon-sha256:r1:" + "a".repeat(64)],
};
const charter = (queue: CampaignCharter["queue"]): CampaignCharter => ({
  schema: CAMPAIGN_SCHEMA_IDS.charter,
  revision: 1,
  goal: "g",
  allowedSkills: [],
  queue,
  recoverLimit: 1,
  reopenLimit: 1,
  sessionRetention: 1,
  clauses: ["recon-cited"],
});

describe("native work units (core)", () => {
  it("gap references are recon:<id>:gap:<n> and a card reference is not one", () => {
    expect(parseGapRef(formatGapRef("r1", 3))).toEqual({ reconId: "r1", gapIndex: 3 });
    expect(parseGapRef("recon:r1:gap:3:card:x/y")).toBeNull();
    expect(parseGapRef("cit:1")).toBeNull();
  });

  it("a native manifest entry has every lens absent and no score or margin", () => {
    const e = buildNativeManifestEntry("r1", gap);
    expect(JSON.stringify(e)).not.toMatch(/score|margin/);
    for (const lens of ["retrieval", "lane", "installability", "arbor", "graph", "freshness"] as const) {
      expect((e[lens] as { status: string }).status).toMatch(/^absent-/);
    }
    expect(parseCampaignManifest(manifest([e]))).not.toBeNull();
  });

  it("rejects a tampered native entry, an empty list, a duplicate and a status that disagrees with the gap", () => {
    const e = buildNativeManifestEntry("r1", gap);
    expect(parseCampaignManifest(manifest([{ ...e, gapStatus: "refused" }]))).toBeNull();
    expect(parseCampaignManifest(manifest([{ ...e, retrieval: { score: 1, margin: 0.2, matchKind: "ranked", classified: true, nameMatchesQuery: true } }]))).toBeNull();
    expect(parseCampaignManifest(manifest([e, e]))).toBeNull();
    expect(parseCampaignManifest(manifest([]))).toBeNull();
    expect(parseCampaignManifest(manifest([{ ...buildNativeManifestEntry("r1", { gapIndex: 0, query: "q0", status: "no-match" }), gapStatus: "matched" }]))).toBeNull();
  });

  it("a skill-less queue item must cite a gap reference of the recon the campaign holds", () => {
    const ok = charter([{ id: "n1", reconCitation: "recon:r1:gap:1" }]);
    expect(parseCampaignCharter(ok)).not.toBeNull();
    expect(isValidCharterForRecon(recon, ok, 1)).toBe(true);
    expect(parseCampaignCharter(charter([{ id: "n1", reconCitation: "cit:1" }]))).toBeNull();
    expect(isValidCharterForRecon(recon, charter([{ id: "n1", reconCitation: "recon:other:gap:1" }]), 1)).toBe(false);
  });

  it("a native work unit is a unit with skill null, and the record round-trips", () => {
    const q = buildWorkUnitQueue(charter([{ id: "n1", reconCitation: "recon:r1:gap:1" }]), {});
    const unit = q.units[0]!;
    expect(unit.skill).toBeNull();
    expect(parseWorkUnitRecord(JSON.parse(JSON.stringify(unit)))).toEqual(unit);
  });
});
