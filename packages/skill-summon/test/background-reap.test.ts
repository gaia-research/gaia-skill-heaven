import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { startSessionReaper } from "../src/summon/background-reap.js";
import { openSession, type ReapSessionOptions, type SummonSession } from "../src/summon/session.js";

const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((s) => s.close().catch(() => {})));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempRoot(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "background-reap-test-"));
  tempDirs.push(dir);
  return dir;
}

// Same convention as campaign-session-lookup.test.ts: no process holds it.
const DEAD_PID = 99_999_999;

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

describe("session reaping off the request path (/code-review round 1 on #256, finding 3)", () => {
  it("starts without scanning, then reaps expired roots and keeps live-PID roots and non-session dirs", async () => {
    const tempRoot = await makeTempRoot();

    // Expired and abandoned: its recorded process is gone.
    const abandonedSession = await openSession({ tempRoot });
    await abandonedSession.ensureRoots();
    const abandoned = abandonedSession.root;
    const manifestPath = path.join(abandoned, "session.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    manifest.pid = DEAD_PID;
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    // Just as old, but its manifest records this (live) process.
    const live = await openSession({ tempRoot });
    sessions.push(live);
    await live.ensureRoots();

    // Not ours: never touched (P3).
    const foreign = path.join(tempRoot, "someone-elses-dir");
    await mkdir(foreign);

    const passes: ReapSessionOptions[] = [];
    const reaper = startSessionReaper({
      intervalMs: 0,
      reapOptions: { tempRoot, ttlHours: 1, now: new Date("2099-01-01T00:00:00.000Z") },
      reap: async (opts) => {
        passes.push(opts);
        const { reapSessions } = await import("../src/summon/session.js");
        return reapSessions(opts);
      },
    });
    // Nothing ran synchronously: the caller (server start-up) is not held up.
    expect(passes).toHaveLength(0);
    await reaper.firstPass;
    reaper.stop();

    expect(passes).toHaveLength(1);
    expect(await exists(abandoned)).toBe(false);
    expect(await exists(live.root)).toBe(true);
    expect(await exists(foreign)).toBe(true);
    // Only the abandoned session root went; the reaper's own claim registry
    // (skill-summon-claims-*) may remain beside the survivors.
    expect(
      (await readdir(tempRoot)).filter((name) => !name.startsWith("skill-summon-claims-")).sort(),
    ).toEqual([path.basename(live.root), "someone-elses-dir"].sort());
  });

  it("passes the process's own roots as exclusions, swallows a failed pass, never overlaps, and stops", async () => {
    let concurrent = 0;
    let maxConcurrent = 0;
    const calls: ReapSessionOptions[] = [];
    const errors: unknown[] = [];
    let release: (() => void) | undefined;
    const reaper = startSessionReaper({
      intervalMs: 5,
      excludeRoots: () => ["/tmp/skill-summon-session-mine"],
      onError: (error) => errors.push(error),
      reap: async (opts) => {
        calls.push(opts);
        concurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        if (calls.length === 1) {
          concurrent -= 1;
          throw new Error("scan failed");
        }
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        concurrent -= 1;
        return { dryRun: false, ttlHours: 1, scanned: 0, candidates: [], reclaimedBytes: 0, liveProtected: [] };
      },
    });
    await reaper.firstPass;
    expect(errors).toHaveLength(1);
    expect(calls[0]?.excludeRoots).toEqual(["/tmp/skill-summon-session-mine"]);

    // Let several intervals elapse while the second pass is held open.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(maxConcurrent).toBe(1);
    const seen = calls.length;
    expect(seen).toBe(2);
    reaper.stop();
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls.length).toBe(seen);
  });
});
