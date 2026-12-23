/**
 * A Linux zombie has exited but still answers `kill(pid, 0)` until its parent
 * reaps it. Where PID 1 does not reap orphans (many containers), an MCP server
 * that died stays a zombie for the life of the container, so the session, tree-cache
 * and payload-cache owner checks must treat it as exited.
 */
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildSkillIndex, sha256 } from "skill-zero";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { TreeCache, treeCacheRoot } from "../src/data/tree-cache.js";
import { PayloadCache } from "../src/summon/payload-cache.js";
import { openSession, reapSessions, resolveSession } from "../src/summon/session.js";
import { isZombie } from "../src/summon/zombie.js";

const tempDirs: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "zombie-owner-test-"));
  tempDirs.push(dir);
  return dir;
}

async function setOwner(root: string, pid: number): Promise<void> {
  const file = path.join(root, "session.json");
  const manifest = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  manifest.pid = pid;
  await writeFile(file, JSON.stringify(manifest, null, 2), "utf8");
}

function procState(pid: number): string {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
}

describe.skipIf(process.platform !== "linux")("a zombie owner is an exited owner", () => {
  let holder: ChildProcess;
  let zombiePid: number;

  beforeAll(async () => {
    // The shell starts a child, then execs a program that never waits for it.
    // The child exits only after that exec, so the shell cannot reap it first.
    const child = 'while [ "$(cat /proc/$PPID/comm)" != sleep ]; do sleep 0.01; done';
    holder = spawn("/bin/sh", ["-c", `sh -c '${child}' & echo $!; exec sleep 60`], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    zombiePid = await new Promise<number>((resolve, reject) => {
      holder.once("error", reject);
      holder.stdout!.once("data", (chunk) => resolve(Number(String(chunk).trim())));
    });
    for (let i = 0; i < 200 && procState(zombiePid) !== "Z"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(procState(zombiePid)).toBe("Z");
    expect(() => process.kill(zombiePid, 0)).not.toThrow();
  });

  afterAll(() => {
    holder.kill("SIGKILL");
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("reattaches a resumed conversation to a session whose owner is a zombie", async () => {
    const tempRoot = await makeTempRoot();
    const first = await openSession({ tempRoot, harnessSessionId: "zombie-resume" });
    await setOwner(first.root, zombiePid);

    const resumed = await resolveSession({ tempRoot, harnessSessionId: "zombie-resume" });

    expect(resumed.created).toBe(false);
    expect(resumed.session.root).toBe(first.root);
  });

  it("still protects a session whose owner is running", async () => {
    const tempRoot = await makeTempRoot();
    const session = await openSession({ tempRoot });
    await setOwner(session.root, holder.pid!);

    const outcome = await reapSessions({ tempRoot, ttlHours: 0, now: new Date(Date.now() + 3_600_000) });

    expect(outcome.liveProtected).toEqual([session.root]);
    expect(outcome.candidates).toEqual([]);
  });

  it("reaps an expired session whose owner is a zombie", async () => {
    const tempRoot = await makeTempRoot();
    const session = await openSession({ tempRoot });
    await setOwner(session.root, zombiePid);

    const outcome = await reapSessions({ tempRoot, ttlHours: 0, now: new Date(Date.now() + 3_600_000) });

    expect(outcome.candidates.map((candidate) => candidate.root)).toEqual([session.root]);
  });

  it("evicts a tree-cache write lock left by a zombie", async () => {
    const root = await makeTempRoot();
    const lock = path.join(treeCacheRoot(root), ".write.lock");
    await mkdir(lock, { recursive: true, mode: 0o700 });
    await writeFile(path.join(lock, `pid-${zombiePid}-abc`), `${zombiePid}\n`);
    const index = buildSkillIndex({
      projection: { buckets: {} },
      source: "https://gaiaskilltree.com",
      sourceDigest: sha256("fixture"),
      builderVersion: "test/0.0.0",
      generatedAt: "2026-11-22T00:00:00.000Z",
    });

    await expect(new TreeCache({ root }).writeSkillIndex(index, "https://gaiaskilltree.com")).resolves.toBe(true);
  });

  it("prunes a payload-cache temp directory left by a zombie", async () => {
    const root = await makeTempRoot();
    const entries = path.join(root, "entries");
    await mkdir(path.join(entries, `.tmp-${zombiePid}-abc`), { recursive: true });

    await new PayloadCache({ root }).prune();

    await expect(readdir(entries)).resolves.toEqual([]);
  });

  const hasPython = spawnSync("python3", ["-c", ""]).status === 0;
  it.skipIf(!hasPython)("does not call a process exited while one of its other threads runs", async () => {
    // The main thread ends with pthread_exit; the leader then reads Z with Threads: 2.
    const code = [
      "import ctypes, threading, time",
      "threading.Thread(target=lambda: time.sleep(30)).start()",
      "print('ready', flush=True)",
      "ctypes.CDLL(None).pthread_exit(None)",
    ].join("\n");
    const live = spawn("python3", ["-c", code], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      await new Promise((resolve) => live.stdout!.once("data", resolve));
      for (let i = 0; i < 200 && procState(live.pid!) !== "Z"; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(procState(live.pid!)).toBe("Z");
      expect(isZombie(live.pid!)).toBe(false);
    } finally {
      live.kill("SIGKILL");
    }
  });

  // Needs the right to create a PID namespace: root here, not on every machine.
  const canUnshare = process.platform === "linux" && spawnSync("unshare", ["--pid", "--fork", "true"]).status === 0;
  it.skipIf(!canUnshare)("does not trust a /proc that belongs to another PID namespace", () => {
    const module = path.join(import.meta.dirname, "../src/summon/zombie.ts");
    const loader = import.meta.resolve("tsx");
    const code = `import(${JSON.stringify(module)}).then((m) => console.log(m.isZombie(${zombiePid})))`;
    const ask = (...prefix: string[]) =>
      execFileSync(prefix[0] ?? process.execPath, [...prefix.slice(1), ...(prefix.length ? [process.execPath] : []), "--import", loader, "-e", code], { encoding: "utf8" }).trim();

    expect(ask()).toBe("true");
    expect(ask("unshare", "--pid", "--fork")).toBe("false");
  });
});
