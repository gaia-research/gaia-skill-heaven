// The copy gate for the Skill Ultra controller (#126, U9). Until PROOF.md records a run in
// which every plan §8 step has its trace entry, no surface may say the campaign controller is
// built, available, released or proven, and the surfaces U9 phase 3 will change keep their
// "provisioned" copy. This test fails the moment a surface claims otherwise without the record.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const ROOT = join(import.meta.dirname, "..");
const PROOF = join(ROOT, "docs/evidence/ultra-126/PROOF.md");

/** The surfaces U9 phase 3 changes (brief U9, plan Appendix A); each keeps a provisioned marker until then. */
const PHASE3_SURFACES = [
  "docs/CONTROL-PLANE.md",
  "docs/LADDER-FLOW.md",
  "docs/AGENT-PLUGIN.md",
  "packages/console/README.md",
  "packages/site/PRODUCT.md",
  "plugins/skill-heaven/commands/skill-ultra.md",
  "plugins/skill-heaven/scripts/render-ladder.mjs",
];
const PROVISIONED_MARKER = /provisioned|not built|controller unavailable|no working controller/i;

/** A complete record: PROOF.md exists, carries proof-check's complete verdict, and no step is MISSING. */
function proofComplete(): boolean {
  if (!existsSync(PROOF)) return false;
  const text = readFileSync(PROOF, "utf8");
  return /every §8 step has its entry \(13 of 13\)/.test(text) && !/\bMISSING\b/.test(text) && !/NOT THE PROOF/.test(text);
}

const CLAIMS = [
  /\b(?:campaign\s+|ultra\s+)?controller\b[^.\n]{0,40}?\b(?:is|has\s+been|are|was)\s+(?:now\s+|fully\s+)?(?:built|available|live|released|proven|shipped|working|ready|running)\b/gi,
  /\bcontroller\s+(?:now\s+)?(?:built|available|proven|released|live|shipped|running)\b/gi,
  /\b(?:skill\s+)?ultra\b[^.\n]{0,30}?\b(?:is|now)\s+(?:now\s+)?(?:built|proven|released|shipped)\b/gi,
  /\bcampaign\s+controller\b[^.\n]{0,40}?\bproven\b/gi,
];
/** A claim with one of these just before it on the same line is a rule or a negation, not a claim. */
const NEGATION = /\b(?:no|not|never|nor|until|before|once|when|whenever|if|unless|whether|would|will|cannot|yet)\b|n't\b/i;

function builtClaims(text: string): string[] {
  const hits: string[] = [];
  for (const re of CLAIMS) {
    for (const m of text.matchAll(re)) {
      const lineStart = text.lastIndexOf("\n", m.index) + 1;
      const window = text.slice(Math.max(lineStart, m.index - 60), m.index + m[0].length);
      if (!NEGATION.test(window)) hits.push(m[0]);
    }
  }
  return hits;
}

function walk(dir: string, keep: (p: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === "dist") return [];
    return statSync(p).isDirectory() ? walk(p, keep) : keep(p) ? [p] : [];
  });
}

/** Every product surface that can describe the controller: docs, READMEs, site copy, Ultra command/skill text, the runbook. */
function surfaces(): string[] {
  const md = (p: string) => p.endsWith(".md");
  const top = (dir: string) => readdirSync(join(ROOT, dir)).filter((n) => n.endsWith(".md")).map((n) => join(ROOT, dir, n));
  return [
    join(ROOT, "README.md"),
    ...top("docs"),
    ...readdirSync(join(ROOT, "packages")).map((p) => join(ROOT, "packages", p, "README.md")).filter((p) => existsSync(p)),
    join(ROOT, "packages/site/PRODUCT.md"),
    ...walk(join(ROOT, "packages/site/src"), (p) => /\.(ts|tsx)$/.test(p)),
    ...walk(join(ROOT, "plugins/skill-heaven/commands"), md),
    ...walk(join(ROOT, "plugins/skill-heaven/skills"), md),
    join(ROOT, "plugins/skill-heaven/scripts/render-ladder.mjs"),
    ...readdirSync(join(ROOT, "plugins")).map((p) => join(ROOT, "plugins", p, "README.md")).filter((p) => existsSync(p)),
    join(ROOT, "docs/evidence/ultra-126/PROOF-RUNBOOK.md"),
  ];
}

describe("Ultra controller copy gate (U9)", () => {
  it("the detector flags a built claim and passes provisioned and negated copy", () => {
    for (const claim of [
      "The campaign controller is built.",
      "Ultra's controller is now available on every door.",
      "Skill Ultra · controller available",
      "The campaign controller has been proven end to end.",
      "Skill Ultra is now released.",
      "selected ULTRA · controller running",
    ]) expect(builtClaims(claim), claim).not.toEqual([]);
    for (const fine of [
      "Ultra remains provisioned with no working controller (#126).",
      "Skill Ultra · provisioned. Controller unavailable — no controller is reporting state.",
      "its controller is not built.",
      "No surface may say the campaign controller is built before U9.",
      CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT,
    ]) expect(builtClaims(fine), fine).toEqual([]);
  });

  it("names surfaces that exist", () => {
    for (const f of PHASE3_SURFACES) expect(existsSync(join(ROOT, f)), f).toBe(true);
    expect(surfaces().length).toBeGreaterThan(20);
  });

  describe.runIf(!proofComplete())("while PROOF.md is absent or incomplete", () => {
    it("no surface says the controller is built, available, released or proven", () => {
      const offenders = surfaces().flatMap((f) => builtClaims(readFileSync(f, "utf8")).map((c) => `${relative(ROOT, f)}: ${c}`));
      expect(offenders).toEqual([]);
    });

    it("the surfaces phase 3 would change keep their provisioned copy", () => {
      for (const f of PHASE3_SURFACES) expect(readFileSync(join(ROOT, f), "utf8"), f).toMatch(PROVISIONED_MARKER);
      expect(CAMPAIGN_CONTROLLER_PROVISIONED_STATEMENT).toMatch(/provisioned/);
    });
  });
});
