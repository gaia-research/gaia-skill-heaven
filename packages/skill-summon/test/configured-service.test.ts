import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConfiguredService } from "../src/configured-service.js";
import { loadArborIdentityContext, resetArborIdentityCache } from "../src/data/arbor-identity-source.js";
import { loadCommittedIndex } from "../src/data/skill-index-source.js";
import { arborIdentitySkillsDigest } from "skill-zero";

const dirs: string[] = [];
beforeEach(() => { vi.stubEnv("ARBOR_IDENTITY_PATH", ""); resetArborIdentityCache(); });
afterEach(async () => {
  vi.unstubAllEnvs(); resetArborIdentityCache();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// All observations below are SYNTHETIC regression fixtures, never publications.
// The shipped identity is the Tree's own file, published at its build's revision,
// which differs from the bundled corpus revision; its pins are
// refused there. These fixtures re-stamp the real vendored pins at the corpus
// revision (SYNTHETIC), recomputing the Tree's sourceDigest so the reader accepts them.
async function useCorpusIdentity() {
  const index = await loadCommittedIndex();
  const { context: vendored } = await loadArborIdentityContext();
  const restamped = { ...vendored!, sourceRevision: index.sourceRevision!, sourceDigest: arborIdentitySkillsDigest(vendored!.skills) };
  const dir = await mkdtemp(join(tmpdir(), "configured-identity-test-")); dirs.push(dir);
  const path = join(dir, "arbor-identity.json");
  await writeFile(path, JSON.stringify(restamped));
  vi.stubEnv("ARBOR_IDENTITY_PATH", path);
  resetArborIdentityCache();
}

async function negativeFixture() {
  await useCorpusIdentity();
  const index = await loadCommittedIndex();
  const { context } = await loadArborIdentityContext();
  const skill = index.docs.find((doc) => !doc.links.github && context?.skills[doc.id]?.sourceUrl === null)!;
  expect(skill).toBeDefined();
  const record = {
    state: "not-materializable", reason: "no-source",
    observationDigest: "a".repeat(64), observedAt: "2026-09-01T00:00:00Z",
    currentSourceRoute: null, currentSkillContentSha256: context!.skills[skill.id]!.contentSha256,
    observedSourceRoute: null, observedSkillContentSha256: null,
    resolvedRevision: null, deliveredContentSha256: null,
  };
  const projection = {
    schema: "gaia.installability/v1", indexPath: "docs/graph/named/index.json",
    observations: [{ digest: record.observationDigest, checkedAt: record.observedAt, runId: "synthetic-configured-service" }],
    skills: { [skill.id]: record },
  };
  const dir = await mkdtemp(join(tmpdir(), "configured-evidence-test-")); dirs.push(dir);
  const path = join(dir, "projection.json");
  await writeFile(path, JSON.stringify(projection));
  return { skill, path, projection };
}

describe("shared CLI/MCP service configuration", () => {
  const offlineTreeFetch = () =>
    vi.fn<typeof fetch>(async (input) => {
      const target = String(input);
      if (target.startsWith("https://gaiaskilltree.com/")) {
        throw new Error("Offline test: live Tree unreachable");
      }
      throw new Error(`Unexpected fetch: ${target}`);
    });

  it.each([undefined, "", "${SKILL_SUMMON_INSTALLABILITY}"])("stays offline and unconfigured for %s", async (value) => {
    const fetchFn = offlineTreeFetch();
    const resolved = await createConfiguredService({ env: { SKILL_SUMMON_INSTALLABILITY: value }, fetchFn }).skillIndex();
    expect(resolved.installability?.status).toBe("not-configured");
    expect(resolved.readPath).toBe("bundled-last-resort");
    expect(fetchFn.mock.calls.every(([u]) => String(u).startsWith("https://gaiaskilltree.com/"))).toBe(true);
  });

  it.each([false, true])("can apply an explicitly configured local projection (file URL %s)", async (asUrl) => {
    const f = await negativeFixture();
    const fetchFn = offlineTreeFetch();
    const resolved = await createConfiguredService({
      env: { SKILL_SUMMON_INSTALLABILITY: asUrl ? pathToFileURL(f.path).href : f.path }, fetchFn,
    }).skillIndex();
    expect(resolved.installability?.status).toBe("applied");
    expect(resolved.index.docs.find((doc) => doc.id === f.skill.id)?.installability).toMatchObject({
      state: "not-materializable", applicability: "verified",
    });
    expect(fetchFn.mock.calls.every(([u]) => String(u).startsWith("https://gaiaskilltree.com/"))).toBe(true);
  });

  it("cannot borrow the observation's content hash as proof", async () => {
    const f = await negativeFixture();
    f.projection.skills[f.skill.id]!.currentSkillContentSha256 = "b".repeat(64);
    await writeFile(f.path, JSON.stringify(f.projection));
    const resolved = await createConfiguredService({
      env: { SKILL_SUMMON_INSTALLABILITY: f.path },
      fetchFn: offlineTreeFetch(),
    }).skillIndex();
    expect(resolved.index.docs.find((doc) => doc.id === f.skill.id)?.installability).toMatchObject({
      state: "unknown", applicabilityReason: "content-mismatch",
    });
  });

  it("degrades malformed configuration inside the optional boundary", async () => {
    const resolved = await createConfiguredService({
      env: { SKILL_SUMMON_INSTALLABILITY: "file:///missing?query=bad" },
      fetchFn: offlineTreeFetch(),
    }).skillIndex();
    expect(resolved.installability?.status).toBe("unavailable");
    expect(resolved.index.docs.every((doc) => doc.installability?.state === "unknown")).toBe(true);
  });

  it("fetches only an explicitly requested HTTP projection", async () => {
    const f = await negativeFixture();
    const url = "https://evidence.invalid/projection.json";
    const response = new Response(JSON.stringify(f.projection));
    Object.defineProperty(response, "url", { value: url });
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === url) return response;
      throw new Error(`Offline test: live Tree unreachable (${String(input)})`);
    });
    const resolved = await createConfiguredService({ env: { SKILL_SUMMON_INSTALLABILITY: url }, fetchFn }).skillIndex();
    expect(resolved.installability?.status).toBe("applied");
    expect(fetchFn).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: "error" }));
  });

  it("preserves custom injected GaiaRegistrySource with default sourceUrl and uses local Arbor on explicit local Tree overrides", async () => {
    const { GaiaService } = await import("../src/service.js");
    const { InMemoryGaiaRegistrySource } = await import("../src/data/source.js");
    const { buildSkillIndex, sha256 } = await import("skill-zero");
    const { mkdir } = await import("node:fs/promises");

    let customLoadCalls = 0;
    const customSource = {
      async load() {
        customLoadCalls++;
        return {
          generic: { generatedAt: "2026-11-22T00:00:00Z", skills: [] },
          named: {
            generatedAt: "2026-11-22T00:00:00Z",
            buckets: {
              custom: [
                {
                  id: "custom/injected",
                  name: "injected",
                  contributor: "custom",
                  status: "named" as const,
                  description: "From custom GaiaRegistrySource.",
                  tags: [],
                  links: { github: "https://github.com/custom/repo/blob/main/SKILL.md" },
                  evidence: [],
                },
              ],
            },
          },
          source: {
            kind: "tree" as const,
            genericUrl: "https://gaiaskilltree.com/graph/gaia.json",
            namedUrl: "https://gaiaskilltree.com/graph/named/index.json",
            fetchedAt: "2026-11-22T00:00:00Z",
          },
        };
      },
    };

    const customSvc = new GaiaService(customSource, {
      sourceUrl: "https://gaiaskilltree.com",
    });
    const customResolved = await customSvc.skillIndex();
    expect(customLoadCalls).toBe(1);
    expect(customResolved.index.docs.map((d) => d.id)).toEqual(["custom/injected"]);

    // Offline service with explicit local Tree override resolves local Arbor data instead of bundled Arbor.
    const localTreeDir = await mkdtemp(join(tmpdir(), "offline-local-tree-override-"));
    dirs.push(localTreeDir);
    const localIdx = buildSkillIndex({
      projection: {
        buckets: {
          b: [
            {
              id: "local/override-skill",
              name: "override-skill",
              contributor: "local",
              description: "Override skill.",
              links: { github: "https://github.com/local/repo/blob/main/SKILL.md" },
            },
          ],
        },
      },
      source: "https://gaiaskilltree.com",
      sourceDigest: sha256("override"),
      builderVersion: "skill-index-builder/0.2.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
      sourceRevision: `sha256:${"e".repeat(64)}`,
      sourceWorkflow: "gaia-skill-tree/override",
    });
    await mkdir(join(localTreeDir, "docs", "graph", "arbor", "runtime"), { recursive: true });
    await writeFile(join(localTreeDir, "docs", "graph", "arbor", "skill-index.json"), JSON.stringify(localIdx));
    await writeFile(
      join(localTreeDir, "docs", "graph", "arbor", "edges.json"),
      JSON.stringify({
        schema: "gaia.arbor-edge-index/v1",
        edgeSetVersion: "gaia.arbor-edge/v1",
        coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
        edges: [],
      }),
    );
    await writeFile(
      join(localTreeDir, "docs", "graph", "arbor", "runtime", "index.json"),
      JSON.stringify({
        schema: "gaia.arbor-runtime-index/v1",
        runtimeVersion: "gaia.arbor-runtime/v1",
        subjects: [],
      }),
    );

    const offlineSvc = new GaiaService(
      new InMemoryGaiaRegistrySource({
        generic: { generatedAt: "2026-11-22T00:00:00Z", skills: [] },
        named: { generatedAt: "2026-11-22T00:00:00Z", buckets: {} },
      }),
    );
    const overrideResolved = await offlineSvc.skillIndex(localTreeDir);
    expect(overrideResolved.readPath).toBe("local-tree");
    const overrideArbor = await offlineSvc.resolveArbor(overrideResolved);
    expect(overrideArbor.readPath).toBe("local-tree");
    // This checkout publishes no identity.json: the identity is missing, and no
    // pin is derived from the checkout in its place (founder ruling H1).
    expect(overrideArbor.identity.state).toBe("missing");
    expect(overrideArbor.identity.context).toBeNull();
    expect(overrideArbor.identity.problem).toMatch(/no docs\/graph\/arbor\/identity.json/u);

    // The same checkout, once the Tree publishes its identity beside the index.
    const skills = {
      "local/override-skill": {
        contentSha256: "d".repeat(64),
        canonicalPath: "registry/named/local/override-skill.md",
        sourceUrl: "https://github.com/local/repo/blob/main/SKILL.md",
      },
    };
    await writeFile(
      join(localTreeDir, "docs", "graph", "arbor", "identity.json"),
      JSON.stringify({
        schema: "gaia.arbor-identity/v1",
        sourceRevision: `sha256:${"e".repeat(64)}`,
        sourceDigest: arborIdentitySkillsDigest(skills),
        generatedAt: "2026-11-22T00:00:00.000Z",
        corpus: "https://gaiaskilltree.com",
        derivation: "contentSha256 = sha256 of the bytes of registry/named/<id>.md at sourceRevision",
        counts: { skills: 1 },
        skills,
      }),
    );
    const published = await offlineSvc.resolveArbor(await offlineSvc.skillIndex(localTreeDir));
    expect(published.identity.state).toBe("loaded");
    expect(published.identity.context?.sourceRevision).toBe(`sha256:${"e".repeat(64)}`);
  });
});
