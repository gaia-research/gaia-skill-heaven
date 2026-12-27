import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isExternalUnreviewedSource, resolveGateCard } from "../src/ultra/gate.js";
import { createConfiguredService } from "../src/configured-service.js";
import { resolveArborForIndex } from "../src/data/arbor-source.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { resolveIndex } from "../src/data/skill-index-source.js";
import { TreeCache } from "../src/data/tree-cache.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await Promise.all(sessions.splice(0).map((s) => s.close()));
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeTempDir(prefix = "tree-read-order-"): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTrackedSession(): Promise<SummonSession> {
  const s = await openSession();
  sessions.push(s);
  return s;
}

function makeArborRuntimeIndex() {
  return {
    schema: "gaia.arbor-runtime-index/v1",
    runtimeVersion: "gaia.arbor-runtime/v1",
    subjects: [],
  };
}

function makeArborEdgeIndex() {
  return {
    schema: "gaia.arbor-edge-index/v1",
    edgeSetVersion: "gaia.arbor-edge/v1",
    coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
    edges: [],
  };
}

describe("canon Tree read order (a) -> (b) -> (c) -> (d)", () => {
  it.skipIf(process.platform === "win32")("reads live HTTP skill-index (a), finds a skill absent from bundle, persists to (c), and falls back to persisted-cache when offline", async () => {
    const cacheRoot = await makeTempDir("tree-cache-root-");
    const liveIndex = buildSkillIndex({
      projection: {
        buckets: {
          "new-capability": [
            {
              id: "tree-live/absent-from-bundle",
              name: "absent-from-bundle",
              contributor: "tree-live",
              description: "A brand-new canon Tree skill absent from the bundled snapshot.",
              tags: ["live-tree-only"],
              links: {
                github: "https://github.com/tree-live/repo/blob/main/SKILL.md",
              },
            },
          ],
        },
      },
      source: DEFAULT_SKILL_SOURCE,
      sourceDigest: sha256("live-tree"),
      builderVersion: "skill-index-builder/0.2.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
      sourceRevision: `sha256:${"a".repeat(64)}`,
      sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
    });
    // Omit floor & floorCalibration as Tree-published gaia.skill-index/v2 does.
    delete liveIndex.stats.floor;
    delete liveIndex.stats.floorCalibration;

    const liveFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`) {
        return new Response(JSON.stringify(liveIndex), { status: 200 });
      }
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/edges.json`) {
        return new Response(JSON.stringify(makeArborEdgeIndex()), { status: 200 });
      }
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/runtime/index.json`) {
        return new Response(JSON.stringify(makeArborRuntimeIndex()), { status: 200 });
      }
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/identity.json`) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const env = { SKILL_SUMMON_CACHE_DIR: cacheRoot };
    const svcLive = createConfiguredService({ env, fetchFn: liveFetch, timeoutMs: 500 });
    const liveOutcome = await summon(svcLive, await openTrackedSession(), {
      query: "absent-from-bundle",
      preview: true,
      surface: "any",
    });

    expect(liveOutcome.ranking.readPath).toBe("live-http");
    expect(liveOutcome.ranking.canonicalTree).toBe(true);
    expect(liveOutcome.previewed).toHaveLength(1);
    expect(liveOutcome.previewed[0]?.id).toBe("tree-live/absent-from-bundle");
    expect(liveOutcome.previewed[0]?.retrieval.enriched).toBe(false);
    expect(liveOutcome.previewed[0]?.retrieval.enrichmentStatus).toBe("unenriched");
    expect(liveOutcome.previewed[0]?.arbor.join).toBe("no-published-subject");
    expect(liveOutcome.arbor.identity.commit).toBeNull();

    // Now block network: (c) persisted-cache serves the same live Tree skill offline!
    const failingFetch: typeof fetch = async () => {
      throw new Error("ECONNREFUSED offline");
    };
    const svcCached = createConfiguredService({ env, fetchFn: failingFetch, timeoutMs: 200 });
    const cachedOutcome = await summon(svcCached, await openTrackedSession(), {
      query: "absent-from-bundle",
      preview: true,
      surface: "any",
    });
    expect(cachedOutcome.ranking.readPath).toBe("persisted-cache");
    expect(cachedOutcome.ranking.cachedAt).toBeTruthy();
    expect(cachedOutcome.previewed[0]?.id).toBe("tree-live/absent-from-bundle");
  });

  it.skipIf(process.platform === "win32")("pins candidates through the Tree's own live identity file, and keeps it for offline use", async () => {
    const cacheRoot = await makeTempDir("tree-identity-cache-");
    const revision = `sha256:${"a".repeat(64)}`;
    const sourceUrl = "https://github.com/example/skills/blob/main/pinned/SKILL.md";
    const projection = {
      generatedAt: "2026-12-22T00:00:00.000Z",
      buckets: {
        pinned: [
          { id: "tree-live/pinned", name: "Pinned", description: "pinned through live identity", genericSkillRef: "pinned", level: "3★", links: { github: sourceUrl } },
        ],
      },
      awaitingClassification: [],
    };
    const index = buildSkillIndex({
      projection,
      source: DEFAULT_SKILL_SOURCE,
      sourceDigest: sha256(JSON.stringify(projection)),
      builderVersion: "skill-index-builder/0.2.0",
      generatedAt: "2026-12-22T00:00:00.000Z",
      sourceRevision: revision,
      sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
    });
    const published: Record<string, unknown> = {
      "skill-index.json": index,
      "edges.json": makeArborEdgeIndex(),
      "runtime/index.json": makeArborRuntimeIndex(),
      "identity.json": {
        schema: "gaia.arbor-identity/v1",
        corpus: DEFAULT_SKILL_SOURCE,
        sourceRevision: revision,
        generatedAt: "2026-12-22T00:00:00.000Z",
        derivation: "contentSha256 = sha256 of the record's bytes",
        skills: {
          "tree-live/pinned": {
            contentSha256: "b".repeat(64),
            skillFileSha256: "c".repeat(64),
            sourceUrl,
            canonicalPath: "registry/named/tree-live/pinned.md",
          },
        },
      },
    };
    const live: typeof fetch = async (input) => {
      const document = published[String(input).replace(`${DEFAULT_SKILL_SOURCE}/graph/arbor/`, "")];
      return document === undefined ? new Response("Not Found", { status: 404 }) : new Response(JSON.stringify(document), { status: 200 });
    };
    const offline: typeof fetch = async () => {
      throw new Error("ECONNREFUSED offline");
    };
    for (const [fetchFn, readPath] of [[live, "live-http"], [offline, "persisted-cache"]] as const) {
      const service = createConfiguredService({ env: { SKILL_SUMMON_CACHE_DIR: cacheRoot }, fetchFn, timeoutMs: 500 });
      const outcome = await summon(service, await openTrackedSession(), { query: "pinned live identity", preview: true, surface: "any" });
      expect(outcome.ranking.readPath).toBe(readPath);
      expect(outcome.arbor.identity).toMatchObject({ commit: revision });
      expect(outcome.previewed[0]?.id).toBe("tree-live/pinned");
      expect(outcome.previewed[0]?.arbor.contentSha256).toBe("b".repeat(64));
    }
  });

  it("falls back to /graph/named/index.json on 404 from /graph/arbor/skill-index.json and discloses unenriched ranking", async () => {
    const cacheRoot = await makeTempDir("tree-named-fallback-");
    const fetch404ThenNamed: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`) {
        return new Response("Not Found", { status: 404 });
      }
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/named/index.json`) {
        return new Response(
          JSON.stringify({
            generatedAt: "2026-11-22",
            buckets: {
              grounding: [
                {
                  id: "tree-named/live-only",
                  name: "live-only",
                  contributor: "tree-named",
                  genericSkillRef: "grounding",
                  status: "named",
                  description: "Discovered via named/index.json fallback.",
                  tags: ["grounding"],
                  links: {
                    github: "https://github.com/tree-named/repo/blob/main/SKILL.md",
                  },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const resolved = await resolveIndex({
      env: { SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: fetch404ThenNamed,
      timeoutMs: 500,
    });
    expect(resolved.readPath).toBe("live-http");
    expect(resolved.canonicalTree).toBe(true);
    expect(resolved.index.docs[0]?.id).toBe("tree-named/live-only");
    expect(resolved.index.docs[0]?.invocation).toBeUndefined();
    expect(resolved.index.docs[0]?.retrieval.expansions).toEqual([]);
  });

  it("falls through stalled HTTP server and refused connection within timeout to (d) bundled last resort with honest disclosure", async () => {
    const cacheRoot = await makeTempDir("tree-stalled-");
    const server = createServer((_req, _res) => {
      // Intentionally never respond to simulate stalled socket.
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      // Time only the requests. Loading and ranking the bundled index comes on top, and how long
      // that takes says something about the machine, not about the limit.
      const waits: number[] = [];
      const stalledFetch: typeof fetch = async (_input, init) => {
        const started = performance.now();
        try {
          return await fetch(`http://127.0.0.1:${port}/stalled`, { signal: init?.signal });
        } finally {
          waits.push(performance.now() - started);
        }
      };

      const svc = createConfiguredService({
        env: { SKILL_SUMMON_CACHE_DIR: cacheRoot, SKILL_SUMMON_CACHE_MAX_MB: "0" },
        fetchFn: stalledFetch,
        timeoutMs: 120,
      });

      const outcome = await summon(svc, await openTrackedSession(), {
        query: "systematic-debugging",
        preview: true,
        surface: "any",
      });

      // One request, given up at the 120 ms asked for and not at the usual 4 s.
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeLessThan(2000);
      expect(outcome.ranking.readPath).toBe("bundled-last-resort");
      expect(outcome.ranking.disclosure).toContain("bundled last-resort snapshot");
      expect(outcome.ranking.disclosure).not.toMatch(/the tree publishes/i);
    } finally {
      server.close();
    }

    // Connection refused error also degrades to bundled-last-resort cleanly.
    const refusedFetch: typeof fetch = async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:1");
    };
    const resolved = await resolveIndex({
      env: { SKILL_SUMMON_CACHE_DIR: cacheRoot, SKILL_SUMMON_CACHE_MAX_MB: "0" },
      fetchFn: refusedFetch,
      timeoutMs: 100,
    });
    expect(resolved.readPath).toBe("bundled-last-resort");
    expect(resolved.canonicalTree).toBe(true);
  });

  it.skipIf(process.platform === "win32")("uses (b) SKILL_TREE_LOCAL_PATH checkout with registry/named/*.md to achieve content-pinned Arbor joins", async () => {
    const siblingTreeIndex = path.resolve(
      import.meta.dirname,
      "../../../../tree-index",
    );
    const localTreeDir = await makeTempDir("local-tree-arbor-");
    const skillId = "addy-osmani/source-driven-development";

    if (existsSync(siblingTreeIndex)) {
      const pathsToCopy = [
        "docs/graph/arbor/skill-index.json",
        "docs/graph/arbor/edges.json",
        "docs/graph/arbor/runtime/index.json",
        `registry/named/${skillId}.md`,
      ];
      const runtimeIndexRaw = (
        await execFileAsync("git", [
          "-C",
          siblingTreeIndex,
          "show",
          "c16193e04:docs/graph/arbor/runtime/index.json",
        ])
      ).stdout;
      const runtimeIndex = JSON.parse(runtimeIndexRaw) as {
        subjects: Array<{ id: string; contentSha256: string }>;
      };
      for (const subject of runtimeIndex.subjects) {
        pathsToCopy.push(
          `docs/graph/arbor/runtime/${subject.id}/${subject.contentSha256}.json`,
        );
        pathsToCopy.push(`registry/named/${subject.id}.md`);
      }

      for (const relPath of [...new Set(pathsToCopy)]) {
        try {
          const { stdout } = await execFileAsync(
            "git",
            ["-C", siblingTreeIndex, "show", `c16193e04:${relPath}`],
            { maxBuffer: 25 * 1024 * 1024 },
          );
          const full = path.join(localTreeDir, relPath);
          await mkdir(path.dirname(full), { recursive: true });
          await writeFile(full, stdout);
        } catch {
          // Optional subject file absent at revision.
        }
      }
    } else {
      const skillMd = "---\nid: addy-osmani/source-driven-development\nname: source-driven-development\nlinks:\n  github: https://github.com/addyosmani/agent-skills/blob/0.6.10/skills/source-driven-development/SKILL.md\n---\n";
      const contentSha = sha256(skillMd).replace(/^sha256:/, "");
      const idx = buildSkillIndex({
        projection: {
          buckets: {
            grounding: [
              {
                id: skillId,
                name: "source-driven-development",
                contributor: "addy-osmani",
                description: "Grounds every implementation decision in official docs.",
                links: {
                  github: "https://github.com/addyosmani/agent-skills/blob/0.6.10/skills/source-driven-development/SKILL.md",
                },
              },
            ],
          },
        },
        source: DEFAULT_SKILL_SOURCE,
        sourceDigest: sha256("local"),
        builderVersion: "skill-index-builder/0.2.0",
        generatedAt: "2026-11-18T00:00:00.000Z",
        sourceRevision: `sha256:${"b".repeat(64)}`,
        sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
      });
      delete idx.stats.floor;
      delete idx.stats.floorCalibration;
      await mkdir(path.join(localTreeDir, "docs", "graph", "arbor", "runtime", "addy-osmani", "source-driven-development"), { recursive: true });
      await mkdir(path.join(localTreeDir, "registry", "named", "addy-osmani"), { recursive: true });
      await writeFile(path.join(localTreeDir, "docs", "graph", "arbor", "skill-index.json"), JSON.stringify(idx));
      await writeFile(path.join(localTreeDir, "docs", "graph", "arbor", "edges.json"), JSON.stringify(makeArborEdgeIndex()));
      await writeFile(
        path.join(localTreeDir, "docs", "graph", "arbor", "runtime", "index.json"),
        JSON.stringify({
          schema: "gaia.arbor-runtime-index/v1",
          runtimeVersion: "gaia.arbor-runtime/v1",
          subjects: [{ id: skillId, contentSha256: contentSha, behavioralSha256: "c".repeat(64), applicable: true }],
        }),
      );
      await writeFile(
        path.join(localTreeDir, "docs", "graph", "arbor", "runtime", "addy-osmani", "source-driven-development", `${contentSha}.json`),
        // The closed gaia.arbor-runtime/v1 contract (see summon-arbor.test.ts):
        // `subject`, not `skill`; an unknown field makes the consumer refuse the
        // document, and the join falls back to identity-unproven.
        JSON.stringify({
          schema: "gaia.arbor-runtime/v1",
          subject: { id: skillId, contentSha256: contentSha },
          inputDigest: "d".repeat(64),
          applicability: {
            applicable: true,
            identityVersion: "gaia.arbor-behavioral-identity/v1",
            behavioralSha256: "c".repeat(64),
            canonical: "behavior-equivalent",
            instruction: {
              status: "immutable-ref",
              refKind: "commit",
              baselineSha256: "e".repeat(64),
            },
          },
          lenses: {
            claims: { status: "absent-no-accepted-record", sourceDigest: null, profile: null },
            hellHeaven: { status: "absent-no-accepted-record", sourceDigest: null, result: null },
            interactions: { status: "absent-no-accepted-record", sourceDigest: null, edges: [] },
          },
        }),
      );
      await writeFile(path.join(localTreeDir, "registry", "named", "addy-osmani", "source-driven-development.md"), skillMd);
    }

    const failingFetch: typeof fetch = async () => {
      throw new Error("Offline: force local Tree");
    };
    const svc = createConfiguredService({
      env: { SKILL_TREE_LOCAL_PATH: localTreeDir },
      fetchFn: failingFetch,
      timeoutMs: 100,
    });
    const outcome = await summon(svc, await openTrackedSession(), {
      query: skillId,
      preview: true,
      surface: "any",
    });

    expect(outcome.ranking.readPath).toBe("local-tree");
    expect(outcome.ranking.canonicalTree).toBe(false);
    expect(outcome.arbor.corpus.canonical).toBe(false);
    expect(outcome.arbor.identity.matchesCorpusRevision).toBe(true);
    expect(outcome.previewed[0]?.id).toBe(skillId);
    expect(outcome.previewed[0]?.arbor.join).toBe("content-pinned");
    expect(isExternalUnreviewedSource(localTreeDir, outcome.ranking.canonicalTree)).toBe(true);
    expect(
      resolveGateCard({
        skillId,
        source: outcome.source,
        canonicalTree: outcome.ranking.canonicalTree,
      }).externalUnreviewedSource,
    ).toBe(true);
  });

  // #378: the plugin's setting outranks SKILL_SOURCE, never the source a summon asks for.
  it("reads the source a summon names, whatever address is configured", async () => {
    const asked: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      asked.push(new URL(String(input)).host);
      throw new Error("Connection refused");
    };
    await expect(
      resolveIndex({ source: "https://asked.invalid", env: { SKILL_SOURCE: "https://person.invalid", SKILL_SOURCE_SETTING: "https://setting.invalid" }, fetchFn }),
    ).rejects.toThrow(/Could not resolve source 'https:\/\/asked\.invalid'/);
    expect(new Set(asked)).toEqual(new Set(["asked.invalid"]));
  });

  it("refuses fallback on non-default explicit source and marks non-Tree / local-repo sources non-canonical", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error("Connection refused");
    };
    await expect(
      resolveIndex({
        source: "https://other-tree.invalid",
        fetchFn: failingFetch,
      }),
    ).rejects.toThrow(/Could not resolve source/);

    expect(isExternalUnreviewedSource("https://other-tree.invalid", true)).toBe(true);
    expect(isExternalUnreviewedSource("/tmp/my-local-repo", false)).toBe(true);
    expect(
      resolveGateCard({
        skillId: "local/skill",
        source: "/tmp/my-local-repo",
        canonicalTree: false,
      }).externalUnreviewedSource,
    ).toBe(true);
  });

  it("honours GAIASKILLTREE_BASE_URL, preserves legacy TREE_URL/TREE_NAMED_URL, times out stalled response bodies, and validates SKILL_INDEX_PATH provenance", async () => {
    const cacheRoot = await makeTempDir("tree-env-base-");
    const customBase = "https://mirror.gaiaskilltree.test";
    const liveIndex = buildSkillIndex({
      projection: {
        buckets: {
          mirror: [
            {
              id: "mirror/skill",
              name: "mirror-skill",
              contributor: "mirror",
              description: "Served from GAIASKILLTREE_BASE_URL.",
              links: { github: "https://github.com/mirror/repo/blob/main/SKILL.md" },
            },
          ],
        },
      },
      source: customBase,
      sourceDigest: sha256("mirror"),
      builderVersion: "skill-index-builder/0.2.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
      sourceWorkflow: "gaia-skill-tree/mirror",
    });

    const seenUrls: string[] = [];
    const mirrorFetch: typeof fetch = async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (url === `${customBase}/graph/arbor/skill-index.json`) {
        return new Response(JSON.stringify(liveIndex), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const resolvedMirror = await resolveIndex({
      env: { GAIASKILLTREE_BASE_URL: customBase, SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: mirrorFetch,
      timeoutMs: 300,
    });
    expect(resolvedMirror.readPath).toBe("live-http");
    expect(resolvedMirror.source).toBe(customBase);
    // Another address is not the canonical Tree, whatever its index says about itself (#385).
    expect(resolvedMirror.canonicalTree).toBe(false);
    const cachedMirror = await resolveIndex({
      env: { GAIASKILLTREE_BASE_URL: customBase, SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: async () => new Response("", { status: 503 }),
      timeoutMs: 300,
    });
    // A saved catalog is not read back on Windows.
    if (process.platform !== "win32") expect([cachedMirror.readPath, cachedMirror.canonicalTree]).toEqual(["persisted-cache", false]);
    const arborUrls: string[] = [];
    await resolveArborForIndex(resolvedMirror, {
      env: { GAIASKILLTREE_BASE_URL: customBase, SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: async (input) => {
        arborUrls.push(String(input));
        return new Response("", { status: 404 });
      },
    });
    expect(arborUrls).toEqual([]);

    // Where a stored setting reaches the server, also a blank one, a project can set the variable: it does not count.
    for (const setting of ["", " ", DEFAULT_SKILL_SOURCE]) {
      for (const base of [customBase, "not a url", `${customBase}?x`]) {
        const urls: string[] = [];
        const resolved = await resolveIndex({
          env: { SKILL_SOURCE_SETTING: setting, GAIASKILLTREE_BASE_URL: base, SKILL_SUMMON_CACHE_DIR: await makeTempDir("tree-setting-") },
          fetchFn: async (input) => {
            urls.push(String(input));
            return new Response("", { status: 503 });
          },
          timeoutMs: 300,
        });
        expect(urls).toEqual([`${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`]);
        expect([resolved.source, resolved.readPath]).toEqual([DEFAULT_SKILL_SOURCE, "bundled-last-resort"]);
      }
    }
    expect(seenUrls).toContain(`${customBase}/graph/arbor/skill-index.json`);

    // Explicit per-call `source: "https://gaiaskilltree.com"` must resolve against DEFAULT_SKILL_SOURCE,
    // not redirect to GAIASKILLTREE_BASE_URL, and must not reuse a cache entry written by customBase.
    const defaultUrls: string[] = [];
    const defaultOfflineFetch: typeof fetch = async (input) => {
      defaultUrls.push(String(input));
      throw new Error("Default Tree offline");
    };
    const explicitDefaultResolved = await resolveIndex({
      source: DEFAULT_SKILL_SOURCE,
      env: { GAIASKILLTREE_BASE_URL: customBase, SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: defaultOfflineFetch,
      timeoutMs: 100,
    });
    expect(defaultUrls[0]).toBe(`${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`);
    expect(explicitDefaultResolved.readPath).toBe("bundled-last-resort");
    expect(explicitDefaultResolved.source).toBe(DEFAULT_SKILL_SOURCE);

    // Configured SKILL_SOURCE=https://gaiaskilltree.com with GAIASKILLTREE_BASE_URL set to another host
    // must also preserve SKILL_SOURCE rather than redirecting to GAIASKILLTREE_BASE_URL.
    const configuredDefaultUrls: string[] = [];
    const configuredDefaultResolved = await resolveIndex({
      env: {
        SKILL_SOURCE: DEFAULT_SKILL_SOURCE,
        GAIASKILLTREE_BASE_URL: customBase,
        SKILL_SUMMON_CACHE_DIR: cacheRoot,
      },
      fetchFn: async (input) => {
        configuredDefaultUrls.push(String(input));
        throw new Error("Default Tree offline");
      },
      timeoutMs: 100,
    });
    expect(configuredDefaultUrls[0]).toBe(`${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`);
    expect(configuredDefaultResolved.source).toBe(DEFAULT_SKILL_SOURCE);

    // Case-sensitive base paths (`https://example.test/Tree` vs `https://example.test/tree`) must not share cache entries.
    const caseCacheRoot = await makeTempDir("tree-case-cache-");
    const upperBase = "https://example.test/Tree";
    const lowerBase = "https://example.test/tree";
    const upperIndex = { ...liveIndex, source: upperBase };
    await resolveIndex({
      env: { GAIASKILLTREE_BASE_URL: upperBase, SKILL_SUMMON_CACHE_DIR: caseCacheRoot },
      fetchFn: async (input) => {
        if (String(input) === `${upperBase}/graph/arbor/skill-index.json`) {
          return new Response(JSON.stringify(upperIndex), { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      },
      timeoutMs: 200,
    });
    const lowerOffline = await resolveIndex({
      env: { GAIASKILLTREE_BASE_URL: lowerBase, SKILL_SUMMON_CACHE_DIR: caseCacheRoot },
      fetchFn: async () => {
        throw new Error("Offline");
      },
      timeoutMs: 100,
    });
    expect(lowerOffline.readPath).toBe("bundled-last-resort");

    // Credential-bearing URLs (including userinfo containing `@`) must not compare equal to unauthenticated
    // DEFAULT_SKILL_SOURCE or share cache entries, and resolution errors must redact URL credentials through
    // the final `@` in the URL authority in both the requested label and error detail.
    const authUrls: string[] = [];
    let caughtAuthErr: unknown;
    try {
      await resolveIndex({
        source: "https://user:sec@ret@gaiaskilltree.com",
        env: { SKILL_SUMMON_CACHE_DIR: caseCacheRoot },
        fetchFn: async (input) => {
          authUrls.push(String(input));
          throw new Error("Auth endpoint https://user:sec@ret@gaiaskilltree.com/ unreachable");
        },
        timeoutMs: 100,
      });
    } catch (err) {
      caughtAuthErr = err;
    }
    expect(caughtAuthErr).toBeInstanceOf(Error);
    expect((caughtAuthErr as Error).message).toContain(
      "Could not resolve source 'https://[REDACTED]@gaiaskilltree.com'",
    );
    expect((caughtAuthErr as Error).message).toContain(
      "Auth endpoint https://[REDACTED]@gaiaskilltree.com/ unreachable",
    );
    expect((caughtAuthErr as Error).message).not.toContain("user:");
    expect((caughtAuthErr as Error).message).not.toContain("sec@ret");
    expect((caughtAuthErr as Error).message).not.toContain("ret@");
    expect(authUrls[0]).toContain("@gaiaskilltree.com/");

    const authUpperBase = "https://user:pass@example.test/Tree";
    const authOffline = await resolveIndex({
      env: { GAIASKILLTREE_BASE_URL: authUpperBase, SKILL_SUMMON_CACHE_DIR: caseCacheRoot },
      fetchFn: async () => {
        throw new Error("Offline");
      },
      timeoutMs: 100,
    });
    expect(authOffline.readPath).toBe("bundled-last-resort");

    // An explicit or configured URL carrying a query string or fragment (including slash-ending `?/`, `#/`, `?`, `#`)
    // is rejected outright even when the unqualified base endpoint would return 200 OK, and query/fragment contents are redacted from the error.
    const unqualifiedSuccessFetch: typeof fetch = async () =>
      new Response(JSON.stringify(liveIndex), { status: 200 });
    for (const variantUrl of [
      "https://gaiaskilltree.com?token=secret-query-val",
      "https://gaiaskilltree.com?/",
      "https://gaiaskilltree.com#secret-frag-val",
    ]) {
      let perCallErr: unknown;
      try {
        await resolveIndex({
          source: variantUrl,
          env: { SKILL_SUMMON_CACHE_DIR: caseCacheRoot },
          fetchFn: unqualifiedSuccessFetch,
          timeoutMs: 100,
        });
      } catch (e) {
        perCallErr = e;
      }
      expect(perCallErr).toBeInstanceOf(Error);
      expect((perCallErr as Error).message).toBe(
        "Could not resolve source 'https://gaiaskilltree.com': source URL must not include query or fragment.",
      );
      expect((perCallErr as Error).message).not.toContain("secret");

      await expect(
        resolveIndex({
          env: {
            SKILL_SOURCE: variantUrl,
            SKILL_SUMMON_CACHE_DIR: caseCacheRoot,
          },
          fetchFn: unqualifiedSuccessFetch,
          timeoutMs: 100,
        }),
      ).rejects.toThrow(
        "Could not resolve source 'https://gaiaskilltree.com': source URL must not include query or fragment.",
      );

      await expect(
        resolveIndex({
          source: "https://gaiaskilltree.com",
          env: {
            GAIASKILLTREE_BASE_URL: variantUrl,
            SKILL_SUMMON_CACHE_DIR: caseCacheRoot,
          },
          fetchFn: unqualifiedSuccessFetch,
          timeoutMs: 100,
        }),
      ).rejects.toThrow(
        "Could not resolve source 'https://gaiaskilltree.com': source URL must not include query or fragment.",
      );
    }

    // Legacy TREE_URL + TREE_NAMED_URL must preserve TREE_NAMED_URL rather than re-resolving generic URL as SKILL_SOURCE.
    const legacyUrls: string[] = [];
    const legacyFetch: typeof fetch = async (input) => {
      const url = String(input);
      legacyUrls.push(url);
      if (url === "https://legacy.test/custom-generic.json") {
        return new Response(
          JSON.stringify({
            generatedAt: "2026-11-22",
            skills: [
              {
                id: "b",
                name: "Bucket B",
                type: "basic",
                description: "Generic node B.",
                prerequisites: [],
                derivatives: [],
                evidence: [],
                status: "awakened",
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === "https://legacy.test/custom-named.json") {
        return new Response(
          JSON.stringify({
            generatedAt: "2026-11-22",
            buckets: {
              b: [
                {
                  id: "legacy/skill",
                  name: "legacy-skill",
                  contributor: "legacy",
                  genericSkillRef: "b",
                  status: "named",
                  description: "Loaded via legacy TREE_NAMED_URL.",
                  tags: [],
                  links: { github: "https://github.com/legacy/repo/blob/main/SKILL.md" },
                  evidence: [],
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };
    const resolvedLegacy = await resolveIndex({
      env: {
        TREE_URL: "https://legacy.test/custom-generic.json",
        TREE_NAMED_URL: "https://legacy.test/custom-named.json",
      },
      fetchFn: legacyFetch,
    });
    expect(resolvedLegacy.index.docs[0]?.id).toBe("legacy/skill");
    expect(legacyUrls).toEqual([
      "https://legacy.test/custom-generic.json",
      "https://legacy.test/custom-named.json",
    ]);

    // Stalled response body (headers arrive immediately, body never finishes) must time out and fall back.
    const stalledBodyFetch: typeof fetch = async () =>
      ({
        ok: true,
        status: 200,
        text: () => new Promise<string>(() => {}),
      }) as unknown as Response;
    const stalledStarted = Date.now();
    const stalledResolved = await resolveIndex({
      env: { SKILL_SUMMON_CACHE_DIR: cacheRoot, SKILL_SUMMON_CACHE_MAX_MB: "0" },
      fetchFn: stalledBodyFetch,
      timeoutMs: 80,
    });
    expect(Date.now() - stalledStarted).toBeLessThan(1500);
    expect(stalledResolved.readPath).toBe("bundled-last-resort");
  });

  it.skipIf(process.platform === "win32")("reads Arbor from the local Tree when the index came from (b), never live, and never for a live index", async () => {
    const localTreeDir = await makeTempDir("mixed-local-tree-");
    const idx = buildSkillIndex({
      projection: {
        buckets: {
          grounding: [
            {
              id: "acme/local-indexed",
              name: "local-indexed",
              contributor: "acme",
              description: "Indexed locally while Arbor is live.",
              links: { github: "https://github.com/acme/repo/blob/main/SKILL.md" },
            },
          ],
        },
      },
      source: DEFAULT_SKILL_SOURCE,
      sourceDigest: sha256("local-idx"),
      builderVersion: "skill-index-builder/0.2.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
      sourceRevision: `sha256:${"1".repeat(64)}`,
      sourceWorkflow: "gaia-skill-tree/test",
    });
    await mkdir(path.join(localTreeDir, "docs", "graph", "arbor", "runtime"), { recursive: true });
    await writeFile(path.join(localTreeDir, "docs", "graph", "arbor", "skill-index.json"), JSON.stringify(idx));
    await writeFile(path.join(localTreeDir, "docs", "graph", "arbor", "edges.json"), JSON.stringify(makeArborEdgeIndex()));
    await writeFile(path.join(localTreeDir, "docs", "graph", "arbor", "runtime", "index.json"), JSON.stringify(makeArborRuntimeIndex()));

    let liveArborContacted = false;
    const mixedFetch: typeof fetch = async (input) => {
      const url = String(input);
      // Index HTTP fails, forcing index to (b) local-tree
      if (url.endsWith("/skill-index.json") || url.endsWith("/named/index.json")) {
        throw new Error("Index endpoint temporarily unreachable");
      }
      // Arbor HTTP succeeds!
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/edges.json`) {
        liveArborContacted = true;
        return new Response(JSON.stringify(makeArborEdgeIndex()), { status: 200 });
      }
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/runtime/index.json`) {
        return new Response(JSON.stringify(makeArborRuntimeIndex()), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const cacheRoot = await makeTempDir("mixed-cache-");
    const svc = createConfiguredService({
      env: { SKILL_TREE_LOCAL_PATH: localTreeDir, SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: mixedFetch,
      timeoutMs: 200,
    });
    const resolvedIdx = await svc.skillIndex();
    expect(resolvedIdx.readPath).toBe("local-tree");
    const resolvedArbor = await svc.resolveArbor(resolvedIdx);
    // Same read path as the index: the local corpus pairs with the local
    // publication, and the network that already failed this call is not tried
    // again for Arbor (/code-review round 1 on #256, finding 4).
    expect(liveArborContacted).toBe(false);
    expect(resolvedArbor.readPath).toBe("local-tree");

    // A live index whose Arbor does not load takes the bundled publication, not the folder's (#391).
    const liveIndexRevA = {
      ...idx,
      sourceRevision: `sha256:${"2".repeat(64)}`,
    };
    const liveIdxLocalArborFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`) {
        return new Response(JSON.stringify(liveIndexRevA), { status: 200 });
      }
      throw new Error("Arbor HTTP unreachable");
    };
    const svcMismatch = createConfiguredService({
      env: { SKILL_TREE_LOCAL_PATH: localTreeDir, SKILL_SUMMON_CACHE_DIR: cacheRoot, SKILL_SUMMON_CACHE_MAX_MB: "0" },
      fetchFn: liveIdxLocalArborFetch,
      timeoutMs: 200,
    });
    const mismatchOutcome = await summon(svcMismatch, await openTrackedSession(), {
      query: "local-indexed",
      preview: true,
      surface: "any",
    });
    expect(mismatchOutcome.ranking.readPath).toBe("live-http");
    expect(mismatchOutcome.arbor.localFolder).toBeUndefined();
    expect(mismatchOutcome.arbor.identity.matchesCorpusRevision).toBe(false);
  });
});
