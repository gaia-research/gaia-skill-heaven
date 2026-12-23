import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { ADMISSION_FLOOR, Bm25fRanker, buildSkillIndex, decide, sha256, type SkillIndex } from "skill-zero";
import { afterEach, describe, expect, it } from "vitest";

import { indexFromSnapshot, resolveIndex } from "../src/data/skill-index-source.js";
import { TreeCache } from "../src/data/tree-cache.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

// One weak lexical overlap ("bake") with the unrelated query, nothing more.
const projection = {
  generatedAt: "2026-11-22T00:00:00.000Z",
  buckets: {
    release: [
      {
        id: "acme/release-notes",
        name: "release-notes",
        contributor: "acme",
        genericSkillRef: "release",
        status: "named",
        description: "Drafts release notes from merged pull requests; never bake secrets into the notes.",
        tags: ["release"],
        links: { github: "https://github.com/acme/repo/blob/main/release-notes/SKILL.md" },
      },
      {
        id: "acme/code-review",
        name: "code-review",
        contributor: "acme",
        genericSkillRef: "review",
        status: "named",
        description: "Reviews a diff for correctness bugs.",
        tags: ["review"],
        links: { github: "https://github.com/acme/repo/blob/main/code-review/SKILL.md" },
      },
    ],
  },
};

const UNRELATED = "bake sourdough bread";

function decideFor(index: SkillIndex, query: string) {
  return decide({ index, query, ranked: new Bm25fRanker(index).rank(query) });
}

describe("canonical-Tree indexes built in memory keep the calibrated admission floor", () => {
  it.skipIf(process.platform === "win32")("the weak overlap is real: with the floor disabled the unrelated query admits the top hit", async () => {
    const treeCheckout = await makeTempDir("consumer-floor-local-");
    await mkdir(path.join(treeCheckout, "docs", "graph", "named"), { recursive: true });
    await writeFile(
      path.join(treeCheckout, "docs", "graph", "named", "index.json"),
      JSON.stringify(projection),
    );
    const resolved = await resolveIndex({ source: treeCheckout });
    const ranked = new Bm25fRanker(resolved.index).rank(UNRELATED);
    expect(ranked.length).toBeGreaterThan(0);
    const unfloored = decide({ index: resolved.index, query: UNRELATED, ranked, floor: null });
    expect(unfloored.noMatch).toBeNull();
  });

  it.skipIf(process.platform === "win32")("SKILL_TREE_LOCAL_PATH / local Tree named fallback: an unrelated query is below_floor", async () => {
    const treeCheckout = await makeTempDir("consumer-floor-local-");
    await mkdir(path.join(treeCheckout, "docs", "graph", "named"), { recursive: true });
    await writeFile(
      path.join(treeCheckout, "docs", "graph", "named", "index.json"),
      JSON.stringify(projection),
    );
    const resolved = await resolveIndex({ source: treeCheckout });
    expect(resolved.readPath).toBe("local-tree");
    expect(resolved.index.builder.version).toBe("local-tree-named");
    expect(resolved.index.stats.floor).toBeUndefined();

    const decision = decideFor(resolved.index, UNRELATED);
    expect(decision.floor).toBe(ADMISSION_FLOOR);
    expect(decision.noMatch?.reason).toBe("below_floor");
  });

  it("live Tree /graph/named/index.json fallback (skill-index 404): an unrelated query is below_floor", async () => {
    const cacheRoot = await makeTempDir("consumer-floor-cache-");
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/graph/arbor/skill-index.json")) {
        return new Response("not found", { status: 404 });
      }
      if (url.endsWith("/graph/named/index.json")) {
        return new Response(JSON.stringify(projection), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const resolved = await resolveIndex({
      env: {},
      fetchFn,
      timeoutMs: 1_000,
      treeCache: new TreeCache({ root: cacheRoot }),
    });
    expect(resolved.readPath).toBe("live-http");
    expect(resolved.index.builder.version).toBe("live-tree-named");
    expect(resolved.index.stats.floor).toBeUndefined();

    const decision = decideFor(resolved.index, UNRELATED);
    expect(decision.floor).toBe(ADMISSION_FLOOR);
    expect(decision.noMatch?.reason).toBe("below_floor");

    // The persisted copy served offline later carries the same floor.
    const cached = await new TreeCache({ root: cacheRoot }).readSkillIndex();
    expect(cached?.index.stats.floor).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("a persisted-cache entry written before the fix (floor: null) is read with the floor (round 2, nit 6)", async () => {
    const cacheRoot = await makeTempDir("consumer-floor-cache-");
    const stale = buildSkillIndex({
      projection,
      source: "https://gaiaskilltree.com",
      sourceDigest: sha256(JSON.stringify(projection)),
      builderVersion: "live-tree-named",
      generatedAt: projection.generatedAt,
      sourceWorkflow: "gaia-skill-tree/live-named",
    });
    expect(stale.stats.floor).toBeNull();
    expect(await new TreeCache({ root: cacheRoot }).writeSkillIndex(stale, "https://gaiaskilltree.com")).toBe(true);

    const offline: typeof fetch = async () => {
      throw new Error("ECONNREFUSED");
    };
    const resolved = await resolveIndex({
      env: {},
      fetchFn: offline,
      timeoutMs: 1_000,
      treeCache: new TreeCache({ root: cacheRoot }),
    });
    expect(resolved.readPath).toBe("persisted-cache");
    expect(resolved.index.stats.floor).toBeUndefined();
    const decision = decideFor(resolved.index, UNRELATED);
    expect(decision.floor).toBe(ADMISSION_FLOOR);
    expect(decision.noMatch?.reason).toBe("below_floor");
  });

  // Round 2, nit 5: the documented intent (docs/EVIDENCE.md §8, retrieval
  // schema stats.floor) is that a corpus the floor was not calibrated on runs
  // floorless and says so; only canonical-Tree indexes take ADMISSION_FLOOR.
  it.skipIf(process.platform === "win32")("non-canonical sources stay floorless by design: a local SKILL.md repository", async () => {
    const repo = await makeTempDir("consumer-floor-repo-");
    await mkdir(path.join(repo, "release-notes"), { recursive: true });
    await writeFile(
      path.join(repo, "release-notes", "SKILL.md"),
      "---\nname: release-notes\ndescription: Drafts release notes; never bake secrets into the notes.\n---\n# Release notes\n",
    );
    const resolved = await resolveIndex({ source: repo });
    expect(resolved.sourceKind).toBe("local-repo");
    expect(resolved.canonicalTree).toBe(false);
    expect(resolved.index.stats.floor).toBeNull();
    expect(decideFor(resolved.index, UNRELATED).floor).toBeNull();
  });

  it("non-canonical sources stay floorless by design: a fetched (fleet / explicit) snapshot", () => {
    const index = indexFromSnapshot(
      {
        generic: { generatedAt: projection.generatedAt, skills: [] },
        named: projection,
        source: { kind: "fleet", rootUrl: "https://github.com/acme/repo", fetchedAt: projection.generatedAt },
      } as unknown as Parameters<typeof indexFromSnapshot>[0],
      "https://github.com/acme/repo",
    );
    expect(index.stats.floor).toBeNull();
  });
});
