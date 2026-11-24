import { execFile } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startSessionReaper } from "../src/summon/background-reap.js";
import {
  INDEXED_SESSION_RETENTION_HOURS,
  openSession,
  reapSessions,
  reattachableSessionRoots,
  resolveSession,
  type ReapSessionOptions,
  type SummonSession,
} from "../src/summon/session.js";

const execFileAsync = promisify(execFile);

// A harness session id in the environment would index every session these
// tests open; each test names the id it means.
beforeEach(() => {
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "");
  vi.stubEnv("SKILL_SUMMON_SESSION", "");
});

const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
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

  describe("a resumable conversation's root is spared by every reaper (round 3, findings 3-6)", () => {
    async function deadIndexedSession(
      tempRoot: string,
      harnessSessionId: string | undefined,
      createdAt?: string,
    ): Promise<string> {
      const session = await openSession({ tempRoot, harnessSessionId });
      await session.ensureRoots();
      const manifestPath = path.join(session.root, "session.json");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
      manifest.pid = DEAD_PID;
      if (createdAt !== undefined) manifest.createdAt = createdAt;
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
      return session.root;
    }

    const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);

    it("another process's reaper (no exclusions) keeps conversation A's root at +5h, and A reattaches it", async () => {
      const tempRoot = await makeTempRoot();
      const root = await deadIndexedSession(tempRoot, "conversation-a");

      const outcome = await reapSessions({ tempRoot, now: hoursFromNow(5) });
      expect(outcome.indexedProtected).toEqual([root]);
      expect(await exists(root)).toBe(true);

      const resumed = await resolveSession({ tempRoot, harnessSessionId: "conversation-a" });
      sessions.push(resumed.session);
      expect(resumed.created).toBe(false);
      expect(resumed.session.root).toBe(root);
    });

    it("only the root findIndexedDeadSession would adopt is spared; a superseded root under the same id is reaped", async () => {
      const tempRoot = await makeTempRoot();
      const older = await deadIndexedSession(tempRoot, "conversation-a", new Date(Date.now() - 3_600_000).toISOString());
      const newer = await deadIndexedSession(tempRoot, "conversation-a");

      const outcome = await reapSessions({ tempRoot, now: hoursFromNow(5) });
      expect(outcome.indexedProtected).toEqual([newer]);
      expect(outcome.candidates.map((item) => item.root)).toEqual([older]);
      expect(await exists(newer)).toBe(true);
    });

    it(`after INDEXED_SESSION_RETENTION_HOURS (${INDEXED_SESSION_RETENTION_HOURS}h) the root may be reaped`, async () => {
      const tempRoot = await makeTempRoot();
      const root = await deadIndexedSession(tempRoot, "conversation-a");
      const outcome = await reapSessions({
        tempRoot,
        now: hoursFromNow(INDEXED_SESSION_RETENTION_HOURS + 1),
      });
      expect(outcome.candidates.map((item) => item.root)).toEqual([root]);
      expect(await exists(root)).toBe(false);
    });

    it("an index that cannot be trusted spares every root carrying a harness session id", async () => {
      const tempRoot = await makeTempRoot();
      const indexed = await deadIndexedSession(tempRoot, "conversation-a");
      const plain = await deadIndexedSession(tempRoot, undefined);
      const indexDir = (await readdir(tempRoot)).find((name) => name.startsWith("skill-summon-index-v1"));
      expect(indexDir).toBeDefined();
      await chmod(path.join(tempRoot, indexDir!), 0o755);

      const outcome = await reapSessions({ tempRoot, now: hoursFromNow(5) });
      expect(outcome.indexedProtected).toEqual([indexed]);
      expect(outcome.candidates.map((item) => item.root)).toEqual([plain]);
    });

    it("the CLI gc path spares it too", async () => {
      const tempRoot = await makeTempRoot();
      const fiveHoursAgo = new Date(Date.now() - 5 * 3_600_000).toISOString();
      const kept = await deadIndexedSession(tempRoot, "conversation-a", fiveHoursAgo);
      const reaped = await deadIndexedSession(tempRoot, undefined, fiveHoursAgo);
      const cli = path.resolve(import.meta.dirname, "../src/bin/skill-summon.ts");
      const { stdout } = await execFileAsync(
        process.execPath,
        ["--import", "tsx", cli, "gc", "--json"],
        {
          env: { ...process.env, TMPDIR: tempRoot, TMP: tempRoot, TEMP: tempRoot, CLAUDE_CODE_SESSION_ID: "" },
          cwd: path.resolve(import.meta.dirname, "../../.."),
        },
      );
      const outcome = JSON.parse(stdout) as { candidates: { root: string }[]; indexedProtected: string[] };
      expect(outcome.indexedProtected).toEqual([kept]);
      expect(outcome.candidates.map((item) => item.root)).toEqual([reaped]);
      expect(await exists(kept)).toBe(true);
    });

    it("the SKILL_SUMMON_SESSION exclusion matches any spelling of the temp dir", async () => {
      const tempRoot = await makeTempRoot();
      const root = await deadIndexedSession(tempRoot, undefined, new Date(Date.now() - 5 * 3_600_000).toISOString());
      const linkParent = await makeTempRoot();
      const link = path.join(linkParent, "tmp-link");
      await symlink(tempRoot, link);
      const viaLink = path.join(link, path.basename(root));

      const excluded = await reattachableSessionRoots({ env: { SKILL_SUMMON_SESSION: viaLink } });
      expect(excluded).toEqual([await realpath(root)]);
      const outcome = await reapSessions({ tempRoot, excludeRoots: excluded });
      expect(outcome.candidates).toEqual([]);
      expect(await exists(root)).toBe(true);

      const control = await reapSessions({ tempRoot, excludeRoots: [] });
      expect(control.candidates.map((item) => item.root)).toEqual([root]);
    });

    it("skips a pass whose exclusions cannot be computed", async () => {
      const calls: ReapSessionOptions[] = [];
      const reaper = startSessionReaper({
        intervalMs: 0,
        excludeRoots: () => {
          throw new Error("exclusions unavailable");
        },
        reap: async (opts) => {
          calls.push(opts);
          return { dryRun: false, ttlHours: 1, scanned: 0, candidates: [], reclaimedBytes: 0, liveProtected: [] };
        },
      });
      await reaper.firstPass;
      reaper.stop();
      expect(calls).toEqual([]);
    });
  });
});
