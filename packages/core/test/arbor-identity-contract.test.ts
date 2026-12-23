// The consumer side of the Tree-published identity contract (founder ruling H1):
// `gaia.arbor-identity/v1` is read as published, every failure is classified
// (malformed vs incompatible), and the Tree's own `sourceDigest` receipt is
// re-checked so altered pins are never used.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ARBOR_IDENTITY_CORPUS,
  ARBOR_IDENTITY_DERIVATION,
  ARBOR_IDENTITY_SCHEMA,
  arborIdentitySkillsDigest,
  parseArborIdentity,
  parseArborIdentityBytes,
  resolveArborIdentity,
  type ArborIdentityContext,
} from "../src/arbor/identity.js";

const VENDORED = new URL("../../../plugins/skill-heaven/data/arbor-identity.json", import.meta.url);

function synthetic(overrides: Partial<ArborIdentityContext> = {}): ArborIdentityContext {
  const skills = {
    "synthetic/alpha": {
      contentSha256: "a".repeat(64),
      canonicalPath: "registry/named/synthetic/alpha.md",
      sourceUrl: "https://github.com/synthetic/alpha/blob/main/SKILL.md",
    },
    "synthetic/beta": {
      contentSha256: "b".repeat(64),
      canonicalPath: "registry/named/synthetic/beta.md",
      sourceUrl: null,
    },
  };
  return {
    schema: ARBOR_IDENTITY_SCHEMA,
    sourceRevision: `sha256:${"1".repeat(64)}`,
    sourceDigest: arborIdentitySkillsDigest(skills),
    generatedAt: "2026-12-03T00:00:00.000Z",
    corpus: ARBOR_IDENTITY_CORPUS,
    derivation: ARBOR_IDENTITY_DERIVATION,
    counts: { skills: 2 },
    skills,
    ...overrides,
  };
}

describe("gaia.arbor-identity/v1 consumer contract", () => {
  it("reads the vendored Tree file verbatim, with the Tree's own sourceDigest re-verified", () => {
    const parsed = parseArborIdentityBytes(readFileSync(VENDORED));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.context.schema).toBe("gaia.arbor-identity/v1");
    expect(parsed.context.counts.skills).toBe(Object.keys(parsed.context.skills).length);
    expect(arborIdentitySkillsDigest(parsed.context.skills)).toBe(parsed.context.sourceDigest);
  });

  it("accepts a conforming synthetic identity and resolves a pin only at its own revision", () => {
    const context = synthetic();
    expect(parseArborIdentity(context)).toEqual({ ok: true, context });
    const query = { skillId: "synthetic/alpha", sourceUrl: context.skills["synthetic/alpha"]!.sourceUrl };
    expect(resolveArborIdentity(context, { ...query, corpusRevision: context.sourceRevision })).toMatchObject({ pinned: true });
    expect(resolveArborIdentity(context, { ...query, corpusRevision: `sha256:${"2".repeat(64)}` })).toEqual({
      pinned: false,
      miss: "revision-mismatch",
    });
    expect(resolveArborIdentity(context, { skillId: "constructor", sourceUrl: null, corpusRevision: context.sourceRevision })).toEqual({
      pinned: false,
      miss: "id-not-pinned",
    });
  });

  it("classifies unparseable and schema-invalid bytes as malformed", () => {
    const cases: Array<[string, unknown]> = [
      ["not an object", []],
      ["no schema", { ...synthetic(), schema: undefined }],
      ["bad revision", synthetic({ sourceRevision: "main" })],
      ["bad pin", synthetic({ skills: { "synthetic/alpha": { contentSha256: "xyz", canonicalPath: "registry/named/synthetic/alpha.md", sourceUrl: null } } })],
      ["traversing id", { ...synthetic(), skills: { "../x": { contentSha256: "a".repeat(64), canonicalPath: "registry/named/../x.md", sourceUrl: null } } }],
      ["count disagrees", synthetic({ counts: { skills: 3 } })],
      ["wrong corpus", synthetic({ corpus: "https://evil.example" })],
      ["wrong derivation", synthetic({ derivation: "made up" })],
      ["non-utc-midnight generatedAt", synthetic({ generatedAt: "2026-12-03T01:00:00.000Z" })],
      ["invalid calendar generatedAt", synthetic({ generatedAt: "2026-02-30T00:00:00.000Z" })],
      ["wrong canonicalPath", synthetic({ skills: { "synthetic/alpha": { contentSha256: "a".repeat(64), canonicalPath: "registry/named/other/skill.md", sourceUrl: null } }, sourceDigest: arborIdentitySkillsDigest({ "synthetic/alpha": { contentSha256: "a".repeat(64), canonicalPath: "registry/named/other/skill.md", sourceUrl: null } }), counts: { skills: 1 } })],
      ["empty skills", synthetic({ skills: {}, counts: { skills: 0 }, sourceDigest: arborIdentitySkillsDigest({}) })],
      ["unknown root property", { ...synthetic(), extra: true }],
      ["unknown counts property", { ...synthetic(), counts: { skills: 2, extra: 1 } }],
      ["unknown entry property", synthetic({ skills: { "synthetic/alpha": { contentSha256: "a".repeat(64), canonicalPath: "registry/named/synthetic/alpha.md", sourceUrl: null, extra: 1 } as unknown as ArborIdentityContext["skills"][string] }, sourceDigest: arborIdentitySkillsDigest({ "synthetic/alpha": { contentSha256: "a".repeat(64), canonicalPath: "registry/named/synthetic/alpha.md", sourceUrl: null, extra: 1 } }), counts: { skills: 1 } })],
    ];
    for (const [label, value] of cases) {
      const parsed = parseArborIdentity(value);
      expect(parsed.ok, label).toBe(false);
      if (!parsed.ok) expect(parsed.state, label).toBe("malformed");
    }
    const bytes = parseArborIdentityBytes("{\"schema\":\"gaia.arbor-identity/v1\"");
    expect(bytes).toMatchObject({ ok: false, state: "malformed" });
    if (!bytes.ok) expect(bytes.problem).toMatch(/not valid JSON/u);
  });

  it("refuses pins that do not match the Tree's sourceDigest receipt", () => {
    const context = synthetic();
    const tampered = structuredClone(context);
    tampered.skills["synthetic/alpha"]!.contentSha256 = "0".repeat(64);
    const parsed = parseArborIdentity(tampered);
    expect(parsed).toMatchObject({ ok: false, state: "malformed" });
    if (!parsed.ok) expect(parsed.problem).toMatch(/sourceDigest does not match/u);
  });

  it("classifies another schema id, another major version and the retired Heaven schema as incompatible", () => {
    const cases: Array<[string, RegExp]> = [
      ["gaia.arbor-identity/v2", /major version 2/u],
      ["skill-heaven.arbor-identity-context/v1", /retired Skill Heaven-built schema/u],
      ["something.else/v1", /does not read/u],
    ];
    for (const [schema, message] of cases) {
      const parsed = parseArborIdentity({ ...synthetic(), schema });
      expect(parsed, schema).toMatchObject({ ok: false, state: "incompatible" });
      if (!parsed.ok) expect(parsed.problem, schema).toMatch(message);
    }
  });

  it("reproduces the Tree's Python serialization for the digest, including non-ASCII escapes", () => {
    // Expected value computed with Python: json.dumps(skills, sort_keys=True,
    // separators=(",", ":"), ensure_ascii=True), then sha256.
    const skills = {
      "a/b": {
        sourceUrl: "https://x/é\u{1F600}\u007f",
        contentSha256: "0".repeat(64),
        canonicalPath: "registry/named/a/b.md",
      },
    };
    expect(arborIdentitySkillsDigest(skills)).toBe(
      "sha256:a48886fb5bb8e92d7abda3e143664a30a2281a7683f79f0ca7672804942994fa",
    );
  });
});
