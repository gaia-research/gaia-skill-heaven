import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_SKILL_SOURCE, resolveSkillSource } from "../src/data/configured-source.js";
import { GaiaService } from "../src/service.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((s) => s.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function trackedSession(): Promise<SummonSession> {
  const session = await openSession();
  sessions.push(session);
  return session;
}

function liveIndex(description: string) {
  const index = buildSkillIndex({
    projection: {
      buckets: {
        review: [
          {
            id: "tree-live/memo-check",
            name: "memo-check",
            contributor: "tree-live",
            description,
            links: { github: "https://github.com/tree-live/repo/blob/main/SKILL.md" },
          },
        ],
      },
    },
    source: DEFAULT_SKILL_SOURCE,
    sourceDigest: sha256(description),
    builderVersion: "skill-index-builder/0.2.0",
    generatedAt: "2026-11-22T00:00:00.000Z",
    sourceRevision: `sha256:${"a".repeat(64)}`,
    sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
  });
  delete index.stats.floor;
  delete index.stats.floorCalibration;
  return index;
}

const edges = {
  schema: "gaia.arbor-edge-index/v1",
  edgeSetVersion: "gaia.arbor-edge/v1",
  coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
  edges: [],
};
const runtimeIndex = {
  schema: "gaia.arbor-runtime-index/v1",
  runtimeVersion: "gaia.arbor-runtime/v1",
  subjects: [],
};

function countingLiveFetch(calls: string[], description: () => string): typeof fetch {
  return async (input) => {
    const url = String(input);
    calls.push(url);
    if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/skill-index.json`) {
      return new Response(JSON.stringify(liveIndex(description())), { status: 200 });
    }
    if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/edges.json`) {
      return new Response(JSON.stringify(edges), { status: 200 });
    }
    if (url === `${DEFAULT_SKILL_SOURCE}/graph/arbor/runtime/index.json`) {
      return new Response(JSON.stringify(runtimeIndex), { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  };
}

function makeService(opts: {
  fetchFn: typeof fetch;
  cacheRoot: string;
  clock: { ms: number };
  ttlMs?: number;
  timeoutMs?: number;
  env?: Record<string, string>;
}): GaiaService {
  const env = { SKILL_SUMMON_CACHE_DIR: opts.cacheRoot, ...opts.env };
  const { source, sourceUrl } = resolveSkillSource({ env, fetchFn: opts.fetchFn });
  return new GaiaService(source, {
    sourceUrl,
    env,
    fetchFn: opts.fetchFn,
    timeoutMs: opts.timeoutMs ?? 500,
    now: () => new Date(opts.clock.ms),
    ...(opts.ttlMs === undefined ? {} : { treeMemoTtlMs: opts.ttlMs }),
  });
}

describe("in-process copy of the default Tree index and Arbor read (/code-review round 1 on #256, finding 2)", () => {
  it("repeated summons within the TTL touch the network once", async () => {
    const calls: string[] = [];
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: countingLiveFetch(calls, () => "Checks the in-process memo."),
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
    });

    const first = await summon(svc, await trackedSession(), { query: "memo-check", preview: true, surface: "any" });
    expect(first.ranking.readPath).toBe("live-http");
    expect(first.previewed[0]?.id).toBe("tree-live/memo-check");
    const afterFirst = calls.length;
    expect(afterFirst).toBeGreaterThan(0);

    for (let i = 0; i < 3; i += 1) {
      clock.ms += 10_000;
      const again = await summon(svc, await trackedSession(), { query: "memo-check", preview: true, surface: "any" });
      expect(again.previewed[0]?.id).toBe("tree-live/memo-check");
    }
    expect(calls.length).toBe(afterFirst);
  });

  it("concurrent first summons share one resolution", async () => {
    const calls: string[] = [];
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: countingLiveFetch(calls, () => "Checks the in-process memo."),
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
    });
    const [a, b] = await Promise.all([svc.skillIndex(), svc.skillIndex()]);
    expect(a).toBe(b);
    expect(calls.filter((url) => url.endsWith("/skill-index.json"))).toHaveLength(1);
  });

  it("a dead network costs one timeout, then nothing while the copy is held, and past the TTL the copy is served at once", async () => {
    const calls: string[] = [];
    const deadFetch: typeof fetch = async (input, init) => {
      calls.push(String(input));
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    };
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: deadFetch,
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
      timeoutMs: 300,
    });

    const startedFirst = performance.now();
    const first = await summon(svc, await trackedSession(), { query: "code review", preview: true, surface: "any" });
    expect(first.ranking.readPath).toBe("bundled-last-resort");
    expect(performance.now() - startedFirst).toBeGreaterThanOrEqual(250);
    const afterFirst = calls.length;

    clock.ms += 30_000;
    const startedSecond = performance.now();
    await summon(svc, await trackedSession(), { query: "code review", preview: true, surface: "any" });
    expect(performance.now() - startedSecond).toBeLessThan(250);
    expect(calls.length).toBe(afterFirst);

    // Past the TTL: still served immediately; one background refresh runs.
    clock.ms += 60_000;
    const startedThird = performance.now();
    const third = await svc.skillIndex();
    expect(performance.now() - startedThird).toBeLessThan(250);
    expect(third.readPath).toBe("bundled-last-resort");
    await svc.settleTreeRefreshForTest();
    expect(calls.length).toBeGreaterThan(afterFirst);
  });

  it("past the TTL a successful background refresh replaces the held copy", async () => {
    const calls: string[] = [];
    let description = "First generation of the memo-check skill.";
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: countingLiveFetch(calls, () => description),
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
    });
    const first = await svc.skillIndex();
    expect(first.index.docs[0]?.description).toContain("First generation");

    description = "Second generation of the memo-check skill.";
    clock.ms += 61_000;
    const stale = await svc.skillIndex();
    expect(stale).toBe(first);
    await svc.settleTreeRefreshForTest();
    const fresh = await svc.skillIndex();
    expect(fresh).not.toBe(first);
    expect(fresh.index.docs[0]?.description).toContain("Second generation");

    // The refresh also read the new copy's Arbor publication, so this costs nothing.
    const before = calls.length;
    await svc.resolveArbor(fresh);
    expect(calls.length).toBe(before);
  });

  it("a TTL of 0 resolves every call", async () => {
    const calls: string[] = [];
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: countingLiveFetch(calls, () => "Checks the in-process memo."),
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 0,
    });
    await svc.skillIndex();
    await svc.skillIndex();
    expect(calls.filter((url) => url.endsWith("/skill-index.json"))).toHaveLength(2);
  });

  it("a refresh that falls back to a worse read path keeps the held live copy (round 2, finding 1)", async () => {
    const calls: string[] = [];
    let online = true;
    const live = countingLiveFetch(calls, () => "Checks the in-process memo.");
    const flaky: typeof fetch = async (input, init) => {
      if (!online) {
        calls.push(String(input));
        throw new Error("ECONNREFUSED");
      }
      return live(input, init);
    };
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: flaky,
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
      // No persisted cache: a refresh with the network down can only reach the bundled snapshot.
      env: { SKILL_SUMMON_CACHE_MAX_MB: "0" },
    });
    const first = await svc.skillIndex();
    expect(first.readPath).toBe("live-http");

    online = false;
    clock.ms += 61_000;
    expect(await svc.skillIndex()).toBe(first);
    await svc.settleTreeRefreshForTest();
    const afterRefresh = await svc.skillIndex();
    expect(afterRefresh).toBe(first);
    expect(afterRefresh.readPath).toBe("live-http");

    // The failed refresh restarted the TTL: no second attempt until it expires again.
    const attempts = calls.length;
    clock.ms += 30_000;
    await svc.skillIndex();
    await svc.settleTreeRefreshForTest();
    expect(calls.length).toBe(attempts);

    // Back online and past the TTL again: an equal-or-better read replaces it.
    online = true;
    clock.ms += 31_000;
    await svc.skillIndex();
    await svc.settleTreeRefreshForTest();
    const replaced = await svc.skillIndex();
    expect(replaced).not.toBe(first);
    expect(replaced.readPath).toBe("live-http");
  });

  it("an index read from a local Tree checkout is not held (round 2, finding 4)", async () => {
    const localTree = await makeTempDir("tree-memo-local-");
    await mkdir(path.join(localTree, "docs", "graph", "named"), { recursive: true });
    await writeFile(
      path.join(localTree, "docs", "graph", "named", "index.json"),
      JSON.stringify({
        generatedAt: "2026-11-22T00:00:00.000Z",
        buckets: {
          review: [
            {
              id: "acme/local-check",
              name: "local-check",
              contributor: "acme",
              genericSkillRef: "review",
              status: "named",
              description: "A skill read from the local checkout.",
              tags: [],
              links: { github: "https://github.com/acme/repo/blob/main/SKILL.md" },
            },
          ],
        },
      }),
    );
    const calls: string[] = [];
    const offline: typeof fetch = async (input) => {
      calls.push(String(input));
      throw new Error("ECONNREFUSED");
    };
    const clock = { ms: Date.parse("2026-11-24T00:00:00.000Z") };
    const svc = makeService({
      fetchFn: offline,
      cacheRoot: await makeTempDir("tree-memo-cache-"),
      clock,
      ttlMs: 60_000,
      env: { SKILL_TREE_LOCAL_PATH: localTree },
    });
    const first = await svc.skillIndex();
    expect(first.readPath).toBe("local-tree");
    const second = await svc.skillIndex();
    expect(second.readPath).toBe("local-tree");
    expect(second).not.toBe(first);
    expect(calls.filter((url) => url.endsWith("/skill-index.json"))).toHaveLength(2);
  });
});
