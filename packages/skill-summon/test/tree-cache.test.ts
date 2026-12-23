import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { buildSkillIndex, sha256, type ArborPublicationDocuments, type SkillIndex } from "skill-zero";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TreeCache, treeCacheRoot } from "../src/data/tree-cache.js";
import { readConfinedFile } from "../src/data/confined-file.js";
import { payloadCacheRoot } from "../src/summon/payload-cache.js";

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeTempRoot(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "tree-cache-test-"));
  tempDirs.push(dir);
  return dir;
}

function makeFixtureIndex(): SkillIndex {
  return buildSkillIndex({
    projection: {
      buckets: {
        testing: [
          {
            id: "acme/check",
            name: "Check",
            description: "Verifies repository state.",
            links: { github: "https://github.com/acme/repo/blob/main/SKILL.md" },
          },
        ],
      },
    },
    source: "https://gaiaskilltree.com",
    sourceDigest: sha256("fixture"),
    builderVersion: "test/0.0.0",
    generatedAt: "2026-11-22T00:00:00.000Z",
  });
}

function makeArborDocs(): ArborPublicationDocuments {
  return {
    provenance: null,
    runtimeIndex: {
      schema: "gaia.arbor-runtime-index/v1",
      runtimeVersion: "gaia.arbor-runtime/v1",
      subjects: [],
    },
    edgeIndex: {
      schema: "gaia.arbor-edge-index/v1",
      edgeSetVersion: "gaia.arbor-edge/v1",
      coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
      edges: [],
    },
    runtimes: [],
  };
}

describe("TreeCache (P3-confined persisted Tree reads)", () => {
  it.skipIf(process.platform === "win32")("stays strictly inside payloadCacheRoot()/tree-cache with 0o700 dir and 0o600 files", async () => {
    const root = await makeTempRoot();
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", root);

    expect(treeCacheRoot()).toBe(path.join(payloadCacheRoot(), "tree-cache"));
    const cache = new TreeCache({
      now: () => new Date("2026-11-22T12:00:00.000Z"),
    });
    expect(cache.root).toBe(root);
    expect(cache.cacheDir).toBe(path.join(root, "tree-cache"));

    const index = makeFixtureIndex();
    const writtenIndex = await cache.writeSkillIndex(index, "https://gaiaskilltree.com");
    const writtenArbor = await cache.writeArborPublication(
      makeArborDocs(),
      "https://gaiaskilltree.com",
    );
    expect(writtenIndex).toBe(true);
    expect(writtenArbor).toBe(true);

    const rootEntries = await readdir(root);
    expect(rootEntries).toEqual(["tree-cache"]);

    const dirStat = await stat(cache.cacheDir);
    expect(dirStat.mode & 0o777).toBe(0o700);
    const fileStat = await stat(path.join(cache.cacheDir, "skill-index.json"));
    expect(fileStat.mode & 0o777).toBe(0o600);

    const readIndex = await cache.readSkillIndex();
    expect(readIndex?.cachedAt).toBe("2026-11-22T12:00:00.000Z");
    expect(readIndex?.source).toBe("https://gaiaskilltree.com");
    expect(readIndex?.index.docs[0]?.id).toBe("acme/check");

    const readArbor = await cache.readArborPublication();
    expect(readArbor?.cachedAt).toBe("2026-11-22T12:00:00.000Z");
    expect(readArbor?.publication.state).toBe("loaded");
    expect(readArbor?.publication.subjects).toEqual([]);
  });

  it("writes nothing when SKILL_SUMMON_CACHE_MAX_MB is 0", async () => {
    const root = await makeTempRoot();
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", root);
    vi.stubEnv("SKILL_SUMMON_CACHE_MAX_MB", "0");

    const cache = new TreeCache();
    expect(cache.maxBytes).toBe(0);
    expect(await cache.writeSkillIndex(makeFixtureIndex(), "https://gaiaskilltree.com")).toBe(
      false,
    );
    expect(await cache.writeArborPublication(makeArborDocs(), "https://gaiaskilltree.com")).toBe(
      false,
    );
    expect(await readdir(root)).toEqual([]);
    expect(await cache.readSkillIndex()).toBeUndefined();
    expect(await cache.readArborPublication()).toBeUndefined();
  });

  it("refuses symlinked, oversized, and schema-corrupt cache entries fail-closed", async () => {
    const root = await makeTempRoot();
    const outside = await makeTempRoot();
    const outsideFile = path.join(outside, "evil.json");
    const index = makeFixtureIndex();
    await writeFile(
      outsideFile,
      JSON.stringify({
        schema: "gaia.tree-cache-index/v1",
        cachedAt: "2026-11-22T00:00:00.000Z",
        source: "https://gaiaskilltree.com",
        index,
      }),
    );

    const cache = new TreeCache({ root, maxBytes: 1024 * 1024 });
    await mkdir(cache.cacheDir, { recursive: true });
    await symlink(outsideFile, path.join(cache.cacheDir, "skill-index.json"));
    expect((await lstat(path.join(cache.cacheDir, "skill-index.json"))).isSymbolicLink()).toBe(
      true,
    );
    expect(await cache.readSkillIndex()).toBeUndefined();

    await rm(path.join(cache.cacheDir, "skill-index.json"));
    await writeFile(
      path.join(cache.cacheDir, "skill-index.json"),
      JSON.stringify({ schema: "gaia.tree-cache-index/v1", cachedAt: "2026-11-22T00:00:00.000Z", source: "x", index: { bad: true } }),
    );
    expect(await cache.readSkillIndex()).toBeUndefined();

    const tinyCache = new TreeCache({ root, maxBytes: 64 });
    expect(await tinyCache.writeSkillIndex(index, "https://gaiaskilltree.com")).toBe(false);
    expect(await tinyCache.readSkillIndex()).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("rejects ancestor symlinks, serializes concurrent capacity checks, and bounds readConfinedFile to maxBytes + 1", async () => {
    const parent = await makeTempRoot();
    const targetDir = await makeTempRoot();
    const symlinkRoot = path.join(parent, "linked-root");
    await symlink(targetDir, symlinkRoot);

    const index = makeFixtureIndex();
    const ancestorSymlinkCache = new TreeCache({
      root: path.join(symlinkRoot, "nested-cache"),
      maxBytes: 1024 * 1024,
    });
    await expect(
      ancestorSymlinkCache.writeSkillIndex(index, "https://gaiaskilltree.com"),
    ).rejects.toThrow(/not a regular directory|ELOOP|ENOTDIR/i);
    expect(await readdir(targetDir)).toEqual([]);

    // Concurrent writers cannot exceed maxBytes together.
    const capRoot = await makeTempRoot();
    const probeCache = new TreeCache({ root: capRoot, maxBytes: 1024 * 1024 });
    await probeCache.writeSkillIndex(index, "https://gaiaskilltree.com");
    await probeCache.writeArborPublication(makeArborDocs(), "https://gaiaskilltree.com");
    const indexSize = (await stat(path.join(probeCache.cacheDir, "skill-index.json"))).size;
    const arborSize = (await stat(path.join(probeCache.cacheDir, "arbor-publication.json"))).size;

    const raceRoot = await makeTempRoot();
    const tightMax = Math.max(indexSize, arborSize) + 16;
    expect(tightMax).toBeLessThan(indexSize + arborSize);
    const writerA = new TreeCache({ root: raceRoot, maxBytes: tightMax });
    const writerB = new TreeCache({ root: raceRoot, maxBytes: tightMax });
    const [okIndex, okArbor] = await Promise.all([
      writerA.writeSkillIndex(index, "https://gaiaskilltree.com"),
      writerB.writeArborPublication(makeArborDocs(), "https://gaiaskilltree.com"),
    ]);
    expect([okIndex, okArbor].filter(Boolean)).toHaveLength(1);

    // Bounded readConfinedFile rejects files exceeding maxBytes without unbounded readFile().
    const boundedDir = await makeTempRoot();
    const boundedFile = path.join(boundedDir, "payload.txt");
    await writeFile(boundedFile, "0123456789abcdef");
    expect((await readConfinedFile(boundedDir, boundedFile, { maxBytes: 16 })).toString("utf8")).toBe(
      "0123456789abcdef",
    );
    await expect(
      readConfinedFile(boundedDir, boundedFile, { maxBytes: 15 }),
    ).rejects.toThrow(/exceeds maximum allowed size/);

    // Multi-process race: 4 separate OS processes concurrently initialize a missing root/cacheDir
    // and race index + Arbor writes under tightMax. None may fail with EEXIST and total bytes on disk must stay <= tightMax.
    const mpBase = await makeTempRoot();
    const mpRoot = path.join(mpBase, "uninitialized-mp-root");
    const tsxCli = path.resolve(import.meta.dirname, "../../../node_modules/tsx/dist/cli.mjs");
    const treeCacheModule = path.resolve(import.meta.dirname, "../src/data/tree-cache.ts");
    const workerScript = path.join(mpBase, "worker.mts");
    await writeFile(
      workerScript,
      [
        `import { TreeCache } from ${JSON.stringify(treeCacheModule)};`,
        `const root = process.argv[2]!;`,
        `const maxBytes = Number(process.argv[3]!);`,
        `const kind = process.argv[4]!;`,
        `const payload = JSON.parse(process.argv[5]!);`,
        `const cache = new TreeCache({ root, maxBytes });`,
        `const ok = kind === "index"`,
        `  ? await cache.writeSkillIndex(payload, "https://gaiaskilltree.com")`,
        `  : await cache.writeArborPublication(payload, "https://gaiaskilltree.com");`,
        `console.log(JSON.stringify({ ok }));`,
      ].join("\n"),
      "utf8",
    );
    const mpResults = await Promise.all([
      execFileAsync(process.execPath, [tsxCli, workerScript, mpRoot, String(tightMax), "index", JSON.stringify(index)]),
      execFileAsync(process.execPath, [tsxCli, workerScript, mpRoot, String(tightMax), "arbor", JSON.stringify(makeArborDocs())]),
      execFileAsync(process.execPath, [tsxCli, workerScript, mpRoot, String(tightMax), "index", JSON.stringify(index)]),
      execFileAsync(process.execPath, [tsxCli, workerScript, mpRoot, String(tightMax), "arbor", JSON.stringify(makeArborDocs())]),
    ]);
    for (const r of mpResults) {
      expect(JSON.parse(r.stdout.trim())).toHaveProperty("ok");
    }
    const mpCacheDir = path.join(mpRoot, "tree-cache");
    const mpFiles = await readdir(mpCacheDir);
    let totalMpBytes = 0;
    for (const f of mpFiles) {
      if (f === "skill-index.json" || f === "arbor-publication.json") {
        totalMpBytes += (await stat(path.join(mpCacheDir, f))).size;
      }
    }
    expect(totalMpBytes).toBeGreaterThan(0);
    expect(totalMpBytes).toBeLessThanOrEqual(tightMax);

    // Crash recovery: spawn a child process that acquires `.write.lock` through `TreeCache.writeSkillIndex`
    // and terminates via SIGKILL while holding the lock; verify a subsequent TreeCache write evicts the dead
    // lock holder's marker, takes over the lock, and succeeds.
    const crashRoot = await makeTempRoot();
    const crashScript = path.join(mpBase, "crash-holder.mts");
    await writeFile(
      crashScript,
      [
        `import { existsSync } from "node:fs";`,
        `import path from "node:path";`,
        `import { TreeCache } from ${JSON.stringify(treeCacheModule)};`,
        `const root = process.argv[2]!;`,
        `const payload = JSON.parse(process.argv[3]!);`,
        `const cache = new TreeCache({ root, maxBytes: 1024 * 1024 });`,
        `Object.defineProperty(cache, "maxBytes", {`,
        `  get() {`,
        `    if (existsSync(path.join(cache.cacheDir, ".write.lock"))) {`,
        `      process.kill(process.pid, "SIGKILL");`,
        `    }`,
        `    return 1024 * 1024;`,
        `  },`,
        `});`,
        `await cache.writeSkillIndex(payload, "https://gaiaskilltree.com");`,
      ].join("\n"),
      "utf8",
    );
    await expect(
      execFileAsync(process.execPath, [tsxCli, crashScript, crashRoot, JSON.stringify(index)]),
    ).rejects.toThrow();

    const crashCache = new TreeCache({ root: crashRoot, maxBytes: 1024 * 1024 });
    const leftBehindMarkers = await readdir(path.join(crashCache.cacheDir, ".write.lock"));
    expect(leftBehindMarkers.some((name) => name.startsWith("pid-"))).toBe(true);

    expect(await crashCache.writeSkillIndex(index, "https://gaiaskilltree.com")).toBe(true);
    expect((await crashCache.readSkillIndex())?.index.docs[0]?.id).toBe("acme/check");
  });

  it.skipIf(process.platform === "win32")("keeps the previous good entry when the budget is exceeded just before commit", async () => {
    const root = await makeTempRoot();
    const index = makeFixtureIndex();
    const size = Buffer.byteLength(JSON.stringify(index));
    const budget = size * 3;
    const first = new TreeCache({
      root,
      maxBytes: budget,
      now: () => new Date("2026-11-22T00:00:00.000Z"),
    });
    expect(await first.writeSkillIndex(index, "https://gaiaskilltree.com")).toBe(true);

    // A sibling entry grows between the pre-write check and the commit, the way
    // a writer outside this process's lock could make it grow.
    const second = new TreeCache({
      root,
      maxBytes: budget,
      now: () => new Date("2026-11-23T00:00:00.000Z"),
      beforeCommitForTest: async () => {
        await writeFile(
          path.join(first.cacheDir, "arbor-publication.json"),
          "x".repeat(budget),
          { mode: 0o600 },
        );
      },
    });
    expect(await second.writeSkillIndex(index, "https://gaiaskilltree.com")).toBe(false);

    const kept = await first.readSkillIndex();
    expect(kept?.cachedAt).toBe("2026-11-22T00:00:00.000Z");
    expect(kept?.index.docs[0]?.id).toBe("acme/check");
    expect((await readdir(first.cacheDir)).filter((name) => name.startsWith(".tmp-"))).toEqual([]);
  });
});
