// What the person excluded from a Skill Ultra campaign stays out (N14(2), #444).
import { describe, expect, it } from "vitest";

import { evaluateUltraGate, matchExclusion, resolveGateCard } from "../src/index.js";

const gstackReview = { id: "garrytan/review", github: "https://github.com/garrytan/gstack/blob/main/review/SKILL.md" };

describe("matchExclusion", () => {
  it("matches the skill id, its owner, its name, its repository and the repository's name, as the person wrote it", () => {
    expect(matchExclusion(["garrytan/review"], gstackReview)).toBe("garrytan/review");
    expect(matchExclusion(["review"], gstackReview)).toBe("review");
    expect(matchExclusion(["@garrytan"], gstackReview)).toBe("@garrytan");
    expect(matchExclusion(["github.com/garrytan/gstack"], gstackReview)).toBe("github.com/garrytan/gstack");
    expect(matchExclusion(["https://github.com/garrytan/gstack/tree/main/review"], gstackReview)).toBe("https://github.com/garrytan/gstack/tree/main/review");
    expect(matchExclusion(["git@github.com:garrytan/gstack.git"], gstackReview)).toBe("git@github.com:garrytan/gstack.git");
    expect(matchExclusion(["GarryTan"], gstackReview)).toBe("GarryTan");
    expect(matchExclusion(["garrytan/*"], gstackReview)).toBe("garrytan/*");
    expect(matchExclusion(["garrytan/gstack"], gstackReview)).toBe("garrytan/gstack");
    expect(matchExclusion(["gstack"], gstackReview)).toBe("gstack");
    expect(matchExclusion(["https://github.com/garrytan/gstack.git"], gstackReview)).toBe("https://github.com/garrytan/gstack.git");
    expect(matchExclusion(["https://github.com/garrytan/gstack/"], gstackReview)).toBe("https://github.com/garrytan/gstack/");
  });

  it("matches nothing for another skill, a part of a name, prose, or an empty entry", () => {
    expect(matchExclusion(["garrytan/qa", "revie", "gsta", "anything from gstack", "", "  ", "https://github.com/mattpocock/skills"], gstackReview)).toBeUndefined();
    expect(matchExclusion(["gstack"], { id: "mattpocock/grill-me", github: "https://github.com/mattpocock/skills/blob/main/grill-me/SKILL.md" })).toBeUndefined();
    expect(matchExclusion([], gstackReview)).toBeUndefined();
  });

  it("stays linear on hostile input, such as a long run of slashes", () => {
    const started = Date.now();
    expect(matchExclusion([`garrytan${"/".repeat(200_000)}x`, `${"/".repeat(200_000)}`], gstackReview)).toBeUndefined();
    expect(matchExclusion([`garrytan${"/".repeat(200_000)}`], gstackReview)).toBe(`garrytan${"/".repeat(200_000)}`);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("without a GitHub link, only the id and owner can match", () => {
    expect(matchExclusion(["gstack"], { id: "garrytan/review" })).toBeUndefined();
    expect(matchExclusion(["garrytan"], { id: "garrytan/review", github: "https://gitlab.com/garrytan/gstack" })).toBe("garrytan");
    expect(matchExclusion(["gstack"], { id: "garrytan/review", github: "not a url" })).toBeUndefined();
  });
});

describe("evaluateUltraGate with exclusions", () => {
  const card = resolveGateCard({
    skillId: gstackReview.id,
    doc: { invocation: "model", links: { github: gstackReview.github } },
    source: "https://gaiaskilltree.com/",
  });
  const base = { card, humanLedAllowed: [], plannedSkills: [gstackReview.id] };

  it("refuses an excluded skill on the automatic path, even when the plan names it", () => {
    const decision = evaluateUltraGate({ ...base, requestPath: "automatic", excluded: ["gstack"] });
    expect(decision).toMatchObject({ allowed: false, code: "excluded" });
    expect(!decision.allowed && decision.reason).toMatch(/excluded from this campaign \("gstack"\)/);
  });

  it("refuses before the human-led check, so no pick is offered for it", () => {
    const humanLed = resolveGateCard({ skillId: gstackReview.id, doc: { invocation: "human", links: { github: gstackReview.github } }, source: "https://gaiaskilltree.com/" });
    expect(evaluateUltraGate({ ...base, card: humanLed, requestPath: "automatic", excluded: ["garrytan"] })).toMatchObject({ allowed: false, code: "excluded" });
  });

  it("with an unreadable campaign record, nothing comes in automatically, since its exclusions are unknown", () => {
    const decision = evaluateUltraGate({ ...base, requestPath: "automatic", exclusionsUnknown: true });
    expect(decision).toMatchObject({ allowed: false, code: "excluded" });
    expect(!decision.allowed && decision.reason).toMatch(/cannot be read/);
    expect(evaluateUltraGate({ ...base, requestPath: "person-requested", exclusionsUnknown: true })).toEqual({ allowed: true, planned: true });
  });

  it("lets the person's own request through, and leaves a campaign with no exclusions unchanged", () => {
    expect(evaluateUltraGate({ ...base, requestPath: "person-requested", excluded: ["gstack"] })).toEqual({ allowed: true, planned: true });
    expect(evaluateUltraGate({ ...base, requestPath: "automatic" })).toEqual({ allowed: true, planned: true });
    expect(evaluateUltraGate({ ...base, requestPath: "automatic", excluded: ["mattpocock"] })).toEqual({ allowed: true, planned: true });
  });
});
