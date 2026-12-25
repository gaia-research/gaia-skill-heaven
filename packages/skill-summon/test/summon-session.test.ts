import { vi } from "vitest";

vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return { ...actual, lstat: vi.fn(actual.lstat) };
});

import { lstat as lstatMock } from "node:fs/promises";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  findSession,
  isConcurrentRemoval,
  isDisposableSessionRoot,
  listSessions,
  reapSessions,
  resolveSession,
  SummonSession,
  type InstalledSkill,
} from "../src/summon/session.js";

const cleanupRoots: string[] = [];

beforeEach(() => {
  delete process.env.CLAUDE_CODE_SESSION_ID;
  delete process.env.SKILL_SUMMON_SESSION;
});

afterEach(async () => {
  delete process.env.CLAUDE_CODE_SESSION_ID;
  delete process.env.SKILL_SUMMON_SESSION;
  await Promise.all(
    cleanupRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("summon session garbage collection", () => {
  it("reaps expired abandoned roots but protects live and young sessions", async () => {
    const parent = await temporaryParent();
    const now = new Date("2026-04-01T12:00:00.000Z");
    const old = "2026-04-01T05:00:00.000Z";
    const young = "2026-04-01T11:30:00.000Z";
    const abandoned = await sessionRoot(parent, "abandoned", old, 99_999_999);
    const live = await sessionRoot(parent, "live", old, process.pid);
    const recent = await sessionRoot(parent, "recent", young, 99_999_999);

    const outcome = await reapSessions({ tempRoot: parent, ttlHours: 4, now });

    expect(outcome.candidates.map((item) => item.root)).toEqual([abandoned]);
    expect(outcome.liveProtected).toEqual([live]);
    await expect(access(abandoned)).rejects.toThrow();
    await expect(access(live)).resolves.toBeUndefined();
    await expect(access(recent)).resolves.toBeUndefined();
  });

  it("tolerates a session disappearing during the reap stat", async () => {
    const parent = await temporaryParent();
    await sessionRoot(parent, "disappearing", "2026-04-01T05:00:00.000Z", 99_999_999);
    const statMock = lstatMock as unknown as {
      mockRejectedValueOnce: (error: unknown) => unknown;
    };
    statMock.mockRejectedValueOnce(
      Object.assign(new Error("session disappeared"), { code: "ENOENT" }),
    );
    const outcome = await reapSessions({
      tempRoot: parent,
      ttlHours: 4,
      now: new Date("2026-04-01T12:00:00.000Z"),
    });
    expect(outcome.scanned).toBe(1);
    expect(outcome.candidates).toEqual([]);
    expect(isConcurrentRemoval(Object.assign(new Error("not a directory"), { code: "ENOTDIR" }))).toBe(true);
    expect(isConcurrentRemoval(Object.assign(new Error("permission denied"), { code: "EACCES" }))).toBe(false);
    expect(isConcurrentRemoval(Object.assign(new Error("disk error"), { code: "EIO" }))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("propagates an actual unreadable child instead of treating it as an empty candidate", async () => {
    if (process.getuid?.() === 0) return;
    const parent = await temporaryParent();
    const root = await sessionRoot(parent, "unreadable", "2026-04-01T05:00:00.000Z", 99_999_999);
    const locked = path.join(root, "locked");
    await mkdir(locked);
    await writeFile(path.join(locked, "secret"), "no read");
    await chmod(locked, 0o000);
    try {
      await expect(
        reapSessions({
          tempRoot: parent,
          ttlHours: 4,
          now: new Date("2026-04-01T12:00:00.000Z"),
        }),
      ).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(locked, 0o700);
    }
  });

  it("reports reclaimed bytes as file bytes only, not directory inode sizes (#41)", async () => {
    const parent = await temporaryParent();
    const root = path.join(parent, "skill-summon-session-sized");
    await mkdir(path.join(root, "a", "b"), { recursive: true });
    await writeFile(path.join(root, "session.json"), "not json"); // 8 bytes
    await writeFile(path.join(root, "a", "one.txt"), "12345"); // 5 bytes
    await writeFile(path.join(root, "a", "b", "two.txt"), "123"); // 3 bytes
    await utimes(root, new Date(0), new Date(0));

    const outcome = await reapSessions({
      dryRun: true,
      tempRoot: parent,
      ttlHours: 1,
      now: new Date("2026-04-01T12:00:00.000Z"),
    });

    // Three directories (root, a, b) would add 3 x 4096 on ext4 if counted.
    expect(outcome.candidates[0]?.bytes).toBe(16);
    expect(outcome.reclaimedBytes).toBe(16);
  });

  it("reports dry-run candidates without deleting them", async () => {
    const parent = await temporaryParent();
    const root = path.join(parent, "skill-summon-session-malformed");
    await mkdir(root);
    await writeFile(path.join(root, "session.json"), "not json");
    await utimes(root, new Date(0), new Date(0));

    const outcome = await reapSessions({
      dryRun: true,
      tempRoot: parent,
      ttlHours: 1,
      now: new Date("2026-04-01T12:00:00.000Z"),
    });

    expect(outcome.candidates).toHaveLength(1);
    await expect(access(root)).resolves.toBeUndefined();
  });

  it("lists warm roots and resolves them by id, name, or full root", async () => {
    const parent = await temporaryParent();
    const root = await sessionRoot(
      parent,
      "reattach",
      "2026-04-01T11:30:00.000Z",
      99_999_999,
    );

    const sessions = await listSessions({ tempRoot: parent });

    expect(sessions).toEqual([
      {
        id: "reattach",
        name: "skill-summon-session-reattach",
        root,
        createdAt: "2026-04-01T11:30:00.000Z",
        skillCount: 0,
        skills: [],
      },
    ]);
    await expect(
      findSession("reattach", { tempRoot: parent }),
    ).resolves.toMatchObject({
      root,
    });
    await expect(
      findSession("skill-summon-session-reattach", { tempRoot: parent }),
    ).resolves.toMatchObject({ root });
    await expect(
      findSession(root, { tempRoot: parent }),
    ).resolves.toMatchObject({
      id: "reattach",
    });
  });

  describe("shared by several processes", () => {
    const skill = (name: string) => ({ id: `acme/${name}`, name }) as unknown as InstalledSkill;
    async function shared(count: number): Promise<{ root: string; holders: SummonSession[]; ids: () => Promise<string[]> }> {
      const root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-shared-"));
      cleanupRoots.push(root);
      await SummonSession.createAt(root, "shared");
      // Each holds its own copy of the manifest, as each process does.
      const holders = await Promise.all(Array.from({ length: count }, () => SummonSession.loadAt(root)));
      return { root, holders, ids: async () => (await SummonSession.loadAt(root)).skills.map(({ id }) => id).sort() };
    }

    it("keeps the records of all of them, at once and one after another", async () => {
      const { root, holders, ids } = await shared(8);
      await Promise.all(holders.map((holder, i) => holder.recordSkill(skill(`${i}`))));
      expect(await ids()).toEqual(holders.map((_, i) => `acme/${i}`));
      await holders[0]!.recordSkill(skill("8"));
      await holders[1]!.recordSkill(skill("9"));
      expect(await ids()).toHaveLength(10);
      expect(holders[1]!.skills).toHaveLength(10);
      expect(await readdir(root)).toEqual(["session.json"]);
    });

    it("does not wait for a lock that a stopped process left, and records without one that stays", async () => {
      const { root, holders, ids } = await shared(1);
      const lock = path.join(root, ".session.json.lock");
      await writeFile(lock, "");
      await holders[0]!.recordSkill(skill("one"));
      await utimes(lock, 0, 0);
      const start = Date.now();
      await holders[0]!.recordSkill(skill("two"));
      expect(Date.now() - start).toBeLessThan(2_000);
      expect(await ids()).toEqual(["acme/one", "acme/two"]);
      await expect(access(lock)).rejects.toThrow();
    }, 20_000);
  });

  it("refuses roots that were not discovered under the session temp directory", async () => {
    const parent = await temporaryParent();
    await expect(
      findSession("/tmp/not-a-listed-skill-session", { tempRoot: parent }),
    ).rejects.toThrow(/not found/u);
  });

  it("close removes the complete owned root", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-close-"));
    cleanupRoots.push(root);
    const session = await SummonSession.createAt(root, "close-test");
    await session.ensureRoots();
    await writeFile(path.join(session.cacheRoot, "scaffolding"), "clone");
    await writeFile(path.join(session.skillsRoot, "payload"), "skill");

    await session.close();

    await expect(access(root)).rejects.toThrow();
  });
});

// P3: only writes live inside a disposable mkdtemp session dir. SKILL_SUMMON_SESSION
// is inherited from the environment and therefore untrusted; resolveSession() both
// writes into it (cache/, skills/) and, via close(), recursively deletes it. A value
// pointing anywhere other than a "skill-summon-session-*" mkdtemp under the OS temp
// dir must be refused rather than adopted.
describe("SKILL_SUMMON_SESSION confinement", () => {
  const savedEnv = process.env.SKILL_SUMMON_SESSION;
  afterEach(() => {
    if (savedEnv === undefined) delete process.env.SKILL_SUMMON_SESSION;
    else process.env.SKILL_SUMMON_SESSION = savedEnv;
  });

  it("recognizes only skill-summon-session-* dirs directly under tmpdir()", () => {
    expect(
      isDisposableSessionRoot(path.join(tmpdir(), "skill-summon-session-abc")),
    ).toBe(true);
    // Wrong prefix.
    expect(isDisposableSessionRoot(path.join(tmpdir(), "arbitrary-shared-root"))).toBe(
      false,
    );
    // Right prefix but not a direct child of tmpdir().
    expect(
      isDisposableSessionRoot(
        path.join(tmpdir(), "nested", "skill-summon-session-abc"),
      ),
    ).toBe(false);
    // Outside tmpdir() entirely.
    expect(isDisposableSessionRoot("/etc/skill-summon-session-abc")).toBe(false);
  });

  it("rejects a symlink root before loading or writing a manifest", async () => {
    const outside = await mkdtemp(path.join(tmpdir(), "skill-summon-session-outside-"));
    cleanupRoots.push(outside);
    const link = path.join(tmpdir(), "skill-summon-session-symlink-test");
    cleanupRoots.push(link);
    await symlink(outside, link, "dir");
    process.env.SKILL_SUMMON_SESSION = link;

    await expect(resolveSession()).rejects.toThrow(/real directory|symlink/u);
    await expect(access(path.join(outside, "cache"))).rejects.toThrow();
  });

  it("rejects a nested cache symlink before ensureRoots writes through it", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-nested-"));
    const outside = await mkdtemp(path.join(tmpdir(), "skill-summon-session-outside-"));
    cleanupRoots.push(root, outside);
    const session = await SummonSession.createAt(root, "nested-test");
    await symlink(outside, session.cacheRoot, "dir");

    await expect(session.ensureRoots()).rejects.toThrow(/symlink|outside/u);
    await expect(access(path.join(outside, "skills"))).rejects.toThrow();
  });

  it("makes its folders once when several calls start at once, and still refuses what is no folder", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-parallel-"));
    cleanupRoots.push(root);
    const session = await SummonSession.createAt(root, "parallel-test");
    await Promise.all(Array.from({ length: 20 }, () => session.ensureRoots()));
    await rm(session.skillsRoot, { recursive: true });
    await writeFile(session.skillsRoot, "");
    await expect(session.ensureRoots()).rejects.toThrow(/must be a real directory/u);
  });

  it("refuses to adopt an env-supplied root outside the disposable namespace", async () => {
    const parent = await temporaryParent();
    // A directory with a valid, parseable session.json, but NOT a
    // skill-summon-session-* mkdtemp under tmpdir(). Pre-fix, resolveSession()
    // would load it, ensureRoots() would write cache/ + skills/ into it, and
    // close() would delete the whole thing.
    const arbitrary = path.join(parent, "shared-config");
    await mkdir(arbitrary);
    await writeFile(
      path.join(arbitrary, "session.json"),
      JSON.stringify({ id: "x", createdAt: "2026-04-01T00:00:00.000Z", pid: 1, skills: [] }),
    );
    process.env.SKILL_SUMMON_SESSION = arbitrary;

    await expect(resolveSession()).rejects.toThrow(/not a disposable session directory/u);
    // Still there — nothing was created inside it and it was not deleted.
    await expect(access(path.join(arbitrary, "session.json"))).resolves.toBeUndefined();
  });
});

async function temporaryParent(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "skill-summon-gc-test-"));
  cleanupRoots.push(root);
  return root;
}

async function sessionRoot(
  parent: string,
  name: string,
  createdAt: string,
  pid: number,
): Promise<string> {
  const root = path.join(parent, `skill-summon-session-${name}`);
  await mkdir(root);
  await writeFile(
    path.join(root, "session.json"),
    JSON.stringify({ id: name, createdAt, pid, skills: [] }),
  );
  return root;
}
