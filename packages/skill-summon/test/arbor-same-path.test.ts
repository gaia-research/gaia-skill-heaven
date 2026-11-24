import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createConfiguredService } from "../src/configured-service.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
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

const liveEdges = {
  schema: "gaia.arbor-edge-index/v1",
  edgeSetVersion: "gaia.arbor-edge/v1",
  coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
  edges: [],
};
const liveRuntimeIndex = {
  schema: "gaia.arbor-runtime-index/v1",
  runtimeVersion: "gaia.arbor-runtime/v1",
  subjects: [],
};

/** The index endpoints time out; the Arbor endpoints would answer at once. */
function timeoutIndexLiveArbor(arborCalls: string[]): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url.startsWith(`${DEFAULT_SKILL_SOURCE}/graph/arbor/`) && !url.endsWith("/skill-index.json")) {
      arborCalls.push(url);
      if (url.endsWith("/edges.json")) return new Response(JSON.stringify(liveEdges), { status: 200 });
      if (url.endsWith("/runtime/index.json")) return new Response(JSON.stringify(liveRuntimeIndex), { status: 200 });
      return new Response("not found", { status: 404 });
    }
    return await new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  };
}

describe("Arbor is read from the same path as the index (/code-review round 1 on #256, finding 4)", () => {
  it("a timed-out index that fell back to the bundled snapshot pairs with the bundled Arbor publication, never live", async () => {
    const cacheRoot = await makeTempDir("arbor-same-path-cache-");
    const arborCalls: string[] = [];
    const svc = createConfiguredService({
      env: { SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: timeoutIndexLiveArbor(arborCalls),
      timeoutMs: 50,
    });

    const resolved = await svc.skillIndex();
    expect(resolved.readPath).toBe("bundled-last-resort");
    const arbor = await svc.resolveArbor(resolved);
    expect(arbor.readPath).toBe("bundled-last-resort");
    expect(arborCalls).toEqual([]);
  });

  it("the summon disclosure carries no cross-path note when both reads come from the bundled snapshot", async () => {
    const cacheRoot = await makeTempDir("arbor-same-path-cache-");
    const arborCalls: string[] = [];
    const svc = createConfiguredService({
      env: { SKILL_SUMMON_CACHE_DIR: cacheRoot },
      fetchFn: timeoutIndexLiveArbor(arborCalls),
      timeoutMs: 50,
    });
    const session = await openSession();
    sessions.push(session);
    const outcome = await summon(svc, session, { query: "code review", preview: true, surface: "any" });
    expect(outcome.ranking.readPath).toBe("bundled-last-resort");
    expect(arborCalls).toEqual([]);
    expect(outcome.arbor.note).not.toContain("but the Arbor publication from");
  });
});
