import { access, rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { InMemoryGaiaRegistrySource } from "../src/data/source.js";
import type { GaiaRegistryDocuments } from "../src/domain/types.js";
import { GaiaService } from "../src/service.js";
import { SUMMON_LOG_FILE } from "../src/summon/log.js";
import { openSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const documents: GaiaRegistryDocuments = {
  generic: {
    generatedAt: "2026-07-16T00:00:00Z",
    skills: [
      {
        id: "automated-testing",
        name: "Automated Testing",
        type: "basic",
        description: "Automated testing.",
        prerequisites: [],
        derivatives: [],
        evidence: [],
        status: "awakened",
      },
    ],
  },
  named: {
    generatedAt: "2026-07-16T00:00:00Z",
    buckets: {
      "automated-testing": [
        {
          id: "example/health",
          name: "Health",
          contributor: "example",
          genericSkillRef: "automated-testing",
          status: "named",
          description: "Runs the automated test suite and reports failures.",
          tags: ["testing"],
          links: { github: "https://github.com/example/health/blob/main/SKILL.md" },
          evidence: [],
          installable: false,
        },
      ],
    },
  },
};

// Installable, so the candidate is admitted and reaches the gate.
const installableDocuments: GaiaRegistryDocuments = structuredClone(documents);
for (const skill of Object.values(installableDocuments.named.buckets).flat()) {
  delete skill.installable;
}

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function session() {
  const active = await openSession();
  roots.push(active.root);
  return active;
}

describe("a summon refused by the gate before materializing (/code-review round 1 on #256, nit 5)", () => {
  it("names the refused candidate and the reason in skipped, materializes nothing, and logs no line", async () => {
    const service = new GaiaService(new InMemoryGaiaRegistrySource(installableDocuments));
    const active = await session();
    const outcome = await summon(service, active, {
      query: "run the test suite",
      surface: "any",
      onBeforeMaterialize: () => ({ allow: false, reason: "charter excludes it" }),
    });

    expect(outcome.summoned).toEqual([]);
    expect(outcome.noMatch).toBeNull();
    expect(outcome.skipped).toEqual([
      {
        id: "example/health",
        name: "Health",
        reason: "refused by the summon gate: charter excludes it",
      },
    ]);
    // A refused call is not a summon call: the log the statusline counts stays empty.
    await expect(access(join(active.root, SUMMON_LOG_FILE))).rejects.toThrow();
  });

  it("a gate refusal over a no-match lists no candidate as refused (round 2, nit 3)", async () => {
    const service = new GaiaService(new InMemoryGaiaRegistrySource(documents));
    const outcome = await summon(service, await session(), {
      query: "run the test suite",
      surface: "any",
      onBeforeMaterialize: () => ({ allow: false, reason: "charter excludes it" }),
    });
    expect(outcome.noMatch?.reason).toBe("all_filtered");
    expect(outcome.skipped).toEqual([]);
  });

  it("an allowed gate over a no-match adds no refusal", async () => {
    const service = new GaiaService(new InMemoryGaiaRegistrySource(documents));
    const outcome = await summon(service, await session(), {
      query: "run the test suite",
      surface: "any",
      onBeforeMaterialize: () => ({ allow: true }),
    });
    expect(outcome.noMatch?.reason).toBe("all_filtered");
    expect(outcome.skipped).toEqual([]);
  });
});
