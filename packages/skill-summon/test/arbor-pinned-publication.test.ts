import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveArborForIndex } from "../src/data/arbor-source.js";
import { confinedFilesSupported } from "../src/data/platform.js";
import type { ResolvedIndex } from "../src/data/skill-index-source.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function emptyPublication(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "arbor-pinned-empty-"));
  roots.push(root);
  await mkdir(join(root, "runtime"), { recursive: true });
  await writeFile(
    join(root, "edges.json"),
    JSON.stringify({
      schema: "gaia.arbor-edge-index/v1",
      edgeSetVersion: "gaia.arbor-edge/v1",
      coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
      edges: [],
    }),
  );
  await writeFile(
    join(root, "runtime", "index.json"),
    JSON.stringify({ runtimeVersion: "gaia.arbor-runtime/v1", schema: "gaia.arbor-runtime-index/v1", subjects: [] }),
  );
  return root;
}

const canonical = {
  index: { docs: [] },
  source: "https://gaiaskilltree.com",
  origin: "fetched",
  sourceKind: "tree",
  canonicalTree: true,
  readPath: "live-http",
} as unknown as ResolvedIndex;

describe("ARBOR_PUBLICATION_PATH on the canonical Tree (#318, #330)", () => {
  it.skipIf(!confinedFilesSupported())("uses the pinned publication and never reads the live Tree", async () => {
    const pinned = await emptyPublication();
    let fetched = 0;
    const result = await resolveArborForIndex(canonical, {
      env: { ARBOR_PUBLICATION_PATH: pinned, SKILL_SOURCE: "https://gaiaskilltree.com" },
      fetchFn: (async () => {
        fetched++;
        throw new Error("live Tree must not be read when a publication is pinned");
      }) as typeof fetch,
    });
    expect(fetched).toBe(0);
    expect(result.readPath).toBe("explicit-source");
    expect(result.publication.state).toBe("loaded");
    expect(result.publication.standInFolder).toBe(pinned);
    expect(result.publication.subjects.length).toBe(0);
    expect(result.identity.context).toBeNull();
  });

  it.skipIf(confinedFilesSupported())("fails closed on platforms without confined local file reads (#400)", async () => {
    const pinned = await emptyPublication();
    let fetched = 0;
    const result = await resolveArborForIndex(canonical, {
      env: { ARBOR_PUBLICATION_PATH: pinned, SKILL_SOURCE: "https://gaiaskilltree.com" },
      fetchFn: (async () => {
        fetched++;
        throw new Error("live Tree must not be read when a publication is pinned");
      }) as typeof fetch,
    });
    expect(fetched).toBe(0);
    expect(result.readPath).toBe("explicit-source");
    expect(result.publication.state).toBe("unavailable");
    expect(result.publication.problems.length).toBeGreaterThan(0);
    expect(result.publication.standInFolder).toBe(pinned);
  });

  it.each(["https://gaiaskilltree.com", ""])(
    "ignores ARBOR_PUBLICATION_PATH when a stored Skill URL setting reached the server (%j) (#391)",
    async (setting) => {
      const pinned = await emptyPublication();
      let fetched = 0;
      const result = await resolveArborForIndex(canonical, {
        env: { ARBOR_PUBLICATION_PATH: pinned, SKILL_SOURCE_SETTING: setting },
        fetchFn: (async () => {
          fetched++;
          throw new Error("offline");
        }) as typeof fetch,
        timeoutMs: 50,
      });
      expect(fetched).toBeGreaterThan(0);
      expect(result.readPath).not.toBe("explicit-source");
      expect(result.publication.standInFolder).toBeUndefined();
    },
  );

  it.skipIf(!confinedFilesSupported())("still falls through when the pinned path holds nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "arbor-pinned-missing-"));
    roots.push(root);
    const result = await resolveArborForIndex(canonical, {
      env: { ARBOR_PUBLICATION_PATH: join(root, "nowhere"), SKILL_SOURCE: "https://gaiaskilltree.com" },
      fetchFn: (async () => {
        throw new Error("offline");
      }) as typeof fetch,
      timeoutMs: 50,
    });
    expect(result.readPath).not.toBe("explicit-source");
  });
});
