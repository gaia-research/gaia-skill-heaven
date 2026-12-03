import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { treeHash } from "../src/hash.js";
import { Refusal } from "../src/refusal.js";
import { ARM_KINDS, forbiddenEnvName, parseArmSpec, PERMISSION_POSTURES, resolveInputs } from "../src/spec.js";
import { makeFixture } from "./fixture.js";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  return "OK";
};

describe("arm spec v1", () => {
  const fx = makeFixture();
  const schema = JSON.parse(readFileSync(join(__dirname, "..", "schema", "arm-spec.v1.schema.json"), "utf-8"));

  it("schema and validator agree on the closed enums", () => {
    expect(schema.properties.kind.enum).toEqual([...ARM_KINDS]);
    expect(schema.properties.permission.properties.posture.enum).toEqual([...PERMISSION_POSTURES]);
    expect(schema.additionalProperties).toBe(false);
  });

  it("accepts a placebo and defaults its role to placebo", () => {
    const s = parseArmSpec(fx.spec());
    expect(s.analysisRole).toBe("placebo");
    expect(s.confinement).toBe("required");
  });

  it("route-matched placebo: curated route, zero skills, placebo role only", () => {
    const s = parseArmSpec(fx.spec({ kind: "route-matched-placebo" }));
    expect(s.analysisRole).toBe("placebo");
    expect(s.route).toBe("curated");
    expect(parseArmSpec(fx.spec()).route).toBe("floor");
    const one = { dir: fx.skillDir, sha256: treeHash(fx.skillDir) };
    expect(code(() => parseArmSpec(fx.spec({ kind: "route-matched-placebo", skills: [one] })))).toBe("SKILL_COUNT");
    expect(code(() => parseArmSpec(fx.spec({ kind: "route-matched-placebo", analysisRole: "control" })))).toBe("PLACEBO_ROLE_MISMATCH");
  });

  it("refuses a spec whose asserted route differs from its kind's route", () => {
    expect(code(() => parseArmSpec(fx.spec({ route: "curated" })))).toBe("ROUTE_MISMATCH");
    expect(code(() => parseArmSpec(fx.spec({ kind: "route-matched-placebo", route: "floor" })))).toBe("ROUTE_MISMATCH");
    expect(code(() => parseArmSpec(fx.spec({ kind: "route-matched-placebo", route: "curated" })))).toBe("OK");
    expect(code(() => parseArmSpec(fx.spec({ route: "native" })))).toBe("SPEC_INVALID");
  });

  it("refuses an unknown arm kind", () => {
    expect(code(() => parseArmSpec(fx.spec({ kind: "native" })))).toBe("UNKNOWN_ARM_KIND");
  });

  it("refuses a product-floor requested as the placebo", () => {
    expect(code(() => parseArmSpec(fx.spec({ kind: "product-floor", analysisRole: "placebo" })))).toBe("PRODUCT_FLOOR_AS_PLACEBO");
    expect(code(() => parseArmSpec(fx.spec({ kind: "product-floor", analysisRole: "control" })))).toBe("PRODUCT_FLOOR_AS_PLACEBO");
    expect(parseArmSpec(fx.spec({ kind: "product-floor" })).analysisRole).toBe("product-comparison");
  });

  it("refuses a placebo role on a non-placebo kind and vice versa", () => {
    const skills = [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }];
    expect(code(() => parseArmSpec(fx.spec({ kind: "single-skill", skills, analysisRole: "placebo" })))).toBe("PLACEBO_ROLE_MISMATCH");
    expect(code(() => parseArmSpec(fx.spec({ analysisRole: "treatment" })))).toBe("PLACEBO_ROLE_MISMATCH");
  });

  it("enforces skill counts per kind", () => {
    const one = { dir: fx.skillDir, sha256: treeHash(fx.skillDir) };
    expect(code(() => parseArmSpec(fx.spec({ skills: [one] })))).toBe("SKILL_COUNT");
    expect(code(() => parseArmSpec(fx.spec({ kind: "skill-pair", skills: [one] })))).toBe("SKILL_COUNT");
    expect(code(() => parseArmSpec(fx.spec({ kind: "ordered-composition", skills: [one] })))).toBe("SKILL_COUNT");
    expect(code(() => parseArmSpec(fx.spec({ kind: "suite", skills: [one] })))).toBe("SPEC_INVALID"); // suite.id required
    expect(code(() => parseArmSpec(fx.spec({ kind: "suite", suite: { id: "s" }, skills: [one] })))).toBe("OK");
  });

  it("refuses skill arms whose tool list cannot invoke skills", () => {
    const one = { dir: fx.skillDir, sha256: treeHash(fx.skillDir) };
    expect(code(() => parseArmSpec(fx.spec({ kind: "single-skill", skills: [one], tools: ["Read"] })))).toBe("SKILL_TOOL_MISSING");
  });

  it("refuses unknown fields instead of ignoring them", () => {
    expect(code(() => parseArmSpec(fx.spec({ pinVersion: "2.1.335" })))).toBe("SPEC_INVALID");
  });

  it("refuses credential, auth, harness and proxy env names", () => {
    for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "GH_TOKEN", "HTTPS_PROXY", "MY_SECRET", "AWS_REGION", "PATH", "NODE_OPTIONS"]) {
      expect(forbiddenEnvName(n), n).not.toBeNull();
      expect(code(() => parseArmSpec(fx.spec({ env: { [n]: "x" } }))), n).toBe("ENV_FORBIDDEN");
    }
    expect(forbiddenEnvName("FIXTURE_MODE")).toBeNull();
  });

  it("refuses bypass permissions without OS confinement", () => {
    expect(code(() => parseArmSpec(fx.spec({ permission: { posture: "bypass-confined" }, confinement: "disclosed-none" })))).toBe("BYPASS_REQUIRES_CONFINEMENT");
  });

  it("refuses a skill whose tree hash does not match", () => {
    const s = parseArmSpec(fx.spec({ kind: "single-skill", skills: [{ dir: fx.skillDir, sha256: "0".repeat(64) }] }));
    expect(code(() => resolveInputs(s))).toBe("SKILL_HASH_MISMATCH");
  });

  it("refuses a prompt whose hash does not match", () => {
    const s = parseArmSpec(fx.spec({ prompt: { file: fx.promptFile, sha256: "f".repeat(64) } }));
    expect(code(() => resolveInputs(s))).toBe("PROMPT_HASH_MISMATCH");
  });

  it("resolves admitted skills with tree and SKILL.md hashes, in order", () => {
    const skills = [
      { dir: fx.skillDir, sha256: treeHash(fx.skillDir) },
      { dir: fx.shamDir, sha256: treeHash(fx.shamDir) },
    ];
    const r = resolveInputs(parseArmSpec(fx.spec({ kind: "ordered-composition", skills })));
    expect(r.skills.map((s) => [s.id, s.order])).toEqual([["canary", 0], ["sham", 1]]);
    expect(r.skills[0].contentSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a hash changes when a skill file changes", () => {
    const before = treeHash(fx.shamDir);
    writeFileSync(join(fx.shamDir, "extra.md"), "x");
    expect(treeHash(fx.shamDir)).not.toBe(before);
  });
});
