import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UltraPlan } from "skill-zero";
import { openSession, reapSessions, type SummonSession } from "../src/summon/session.js";
import { appendUltra } from "../src/ultra/store.js";

// pi-reviewer round 3 on the reshape: an approved campaign whose plan is being
// redrafted (PLANNING after approval) keeps its approved retention.
const DEAD_PID = 2_147_483_646;
const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

beforeEach(() => {
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "");
  vi.stubEnv("SKILL_SUMMON_SESSION", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(sessions.splice(0).map((s) => s.close().catch(() => {})));
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const plan: UltraPlan = {
  goal: "Keep the redraft", strategy: "One unit.", alternatives: "",
  phases: [{ name: "Do", why: "", rung: "high", queries: ["do"], skills: [], units: ["u1"] }],
  automatic: [], humanOnly: [], acceptanceCommands: ["npm test"],
  recoverLimit: 1, reopenLimit: 1, sessionRetention: 48, notes: [],
};
const by = { multiplexed: false, testDriver: true };
const exists = (p: string) => access(p).then(() => true, () => false);

async function deadSessionWith(events: readonly unknown[]): Promise<string> {
  const tempRoot = await mkdtemp(path.join(tmpdir(), "ultra-retention-test-"));
  tempDirs.push(tempRoot);
  const session = await openSession({ tempRoot });
  await session.ensureRoots();
  for (const e of events) {
    const r = await appendUltra(session.root, e as Parameters<typeof appendUltra>[1]);
    if (!r.ok) throw new Error(r.error);
  }
  const manifestPath = path.join(session.root, "session.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  manifest.pid = DEAD_PID;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return session.root;
}

describe("an approved campaign awaiting a redraft keeps its approved retention", () => {
  it("is not reaped at the ordinary session TTL", async () => {
    const root = await deadSessionWith([
      { type: "plan", plan, planSha256: "p1" },
      { type: "approve", answer: "approve", planSha256: "p1", by },
      { type: "widen", kind: "scope", what: "more docs", why: "asked", answer: "change", words: "add the docs", by },
    ]);
    const outcome = await reapSessions({ tempRoot: tempDirs[0]!, ttlHours: 4, now: new Date(Date.now() + 5 * 3_600_000) });
    expect(outcome.candidates.map((c) => c.root)).not.toContain(root);
    expect(await exists(path.join(root, "campaign", "trace.jsonl"))).toBe(true);
  });

  it("a redraft with a shorter retention does not shorten the approved one", async () => {
    const root = await deadSessionWith([
      { type: "plan", plan, planSha256: "p1" },
      { type: "approve", answer: "approve", planSha256: "p1", by },
      { type: "widen", kind: "scope", what: "more docs", why: "asked", answer: "change", words: "add the docs", by },
      { type: "plan", plan: { ...plan, sessionRetention: 0 }, planSha256: "p2" },
    ]);
    const outcome = await reapSessions({ tempRoot: tempDirs[0]!, ttlHours: 4, now: new Date(Date.now() + 5 * 3_600_000) });
    expect(outcome.candidates.map((c) => c.root)).not.toContain(root);
  });

  it("a first plan never approved is still reaped at the ordinary TTL", async () => {
    const root = await deadSessionWith([{ type: "plan", plan, planSha256: "p1" }]);
    const outcome = await reapSessions({ tempRoot: tempDirs[0]!, ttlHours: 4, now: new Date(Date.now() + 5 * 3_600_000) });
    expect(outcome.candidates.map((c) => c.root)).toContain(root);
  });
});
