import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({ lstat: vi.fn<(target: string) => Promise<unknown>>(), readFile: vi.fn<(...args: unknown[]) => Promise<unknown>>() }));
vi.mock("node:fs/promises", async (importOriginal) => ({ ...(await importOriginal<object>()), ...fs }));

import { namedSession, SummonSession, type InstalledSkill } from "../src/summon/session.js";

const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
const tsxCli = path.join(path.dirname(createRequire(import.meta.url).resolve("tsx/package.json")), "dist", "cli.mjs");
const skill = (name: string) => ({ id: `acme/${name}`, name }) as unknown as InstalledSkill;
const numbers = (count: number, of = "") => Array.from({ length: count }, (_, i) => `acme/${of}${i}`);
const folders: string[] = [];
let root: string;
let manifest: string;
let lock: string;

beforeEach(async () => {
  for (const name of ["SKILL_SUMMON_SESSION", "CLAUDE_CODE_SESSION_ID"]) vi.stubEnv(name, undefined);
  fs.lstat.mockReset().mockImplementation(actual.lstat);
  fs.readFile.mockReset().mockImplementation(actual.readFile as never);
  root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-shared-"));
  folders.push(root);
  manifest = path.join(root, "session.json");
  lock = path.join(root, ".session.json.lock");
  await SummonSession.createAt(root, "shared");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true, maxRetries: 5 })));
});

const saved = async () => JSON.parse(await actual.readFile(manifest, "utf8")) as { pid: number; ownerGeneration: string; skills: { id: string }[] };
const ids = async () => (await saved()).skills.map(({ id }) => id).sort();
const there = async (target: string) => access(target).then(() => true, () => false);
/** The process that made the session has ended. */
const ownerEnds = async () => writeFile(manifest, JSON.stringify({ ...(await saved()), pid: 99_999_999 }));

/** A process of its own, which has read the session and adds `count` records when it is told to. */
async function recorder(name: string, count: number): Promise<{ go: () => Promise<void> }> {
  const folder = await mkdtemp(path.join(tmpdir(), "session-recorder-"));
  folders.push(folder);
  const script = path.join(folder, "recorder.mts");
  await writeFile(script, `
    const { SummonSession } = await import(${JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, "../src/summon/session.ts")).href)});
    const session = await SummonSession.loadAt(${JSON.stringify(root)});
    process.stdout.write("ready");
    await new Promise((resolve) => process.stdin.once("data", resolve));
    for (let i = 0; i < ${count}; i += 1) await session.recordSkill({ id: \`acme/${name}\${i}\` });
    process.exit(0);
  `);
  const child = spawn(process.execPath, [tsxCli, script], { stdio: ["pipe", "pipe", "pipe"] });
  let errors = "";
  child.stderr.on("data", (data) => { errors += String(data); });
  const ended = new Promise<void>((resolve, reject) => {
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`recorder ${name} ended with ${code}: ${errors}`))));
  });
  await Promise.race([new Promise((resolve) => child.stdout.once("data", resolve)), ended]);
  return { go: () => { child.stdin.write("go"); return ended; } };
}

describe("a session that several processes share", () => {
  it("keeps the records of all of them, at once and one after another", async () => {
    const first = await SummonSession.loadAt(root);
    const recorders = await Promise.all(["a", "b", "c", "d"].map((name) => recorder(name, 5)));
    await Promise.all(recorders.map(({ go }) => go()));
    const all = ["a", "b", "c", "d"].flatMap((name) => numbers(5, name));
    expect(await ids()).toEqual(all);
    await first.recordSkill(skill("e0"));
    expect(await ids()).toEqual([...all, "acme/e0"]);
    expect(await readdir(root)).toEqual(["session.json"]);
  }, 60_000);

  it("keeps all records and the new owner when it is taken over while another process records", async () => {
    await ownerEnds();
    const { go } = await recorder("a", 60);
    const recorded = go();
    await vi.waitFor(async () => expect((await saved()).skills.length).toBeGreaterThan(3), { timeout: 10_000, interval: 5 });
    const session = await SummonSession.reattachAt(root);
    await recorded;
    expect(await ids()).toEqual(numbers(60, "a").sort());
    expect(await saved()).toMatchObject({ pid: process.pid, ownerGeneration: session.ownerGeneration });
  }, 60_000);

  it("keeps a record that comes between the reading and the writing of a takeover", async () => {
    await ownerEnds();
    const other = await SummonSession.loadAt(root);
    let done = false;
    fs.lstat.mockImplementation(async (target) => {
      if (!done && target.endsWith("pause.json")) {
        done = true;
        await other.recordSkill(skill("0"));
      }
      return actual.lstat(target);
    });
    await SummonSession.reattachAt(root);
    expect(done).toBe(true);
    expect(await saved()).toMatchObject({ pid: process.pid, skills: [{ id: "acme/0" }] });
  });

  it("keeps the new owner when the takeover comes between the reading and the writing of a record", async () => {
    await ownerEnds();
    const other = await SummonSession.loadAt(root);
    let takeover: Promise<SummonSession> | undefined;
    fs.lstat.mockImplementation(async (target) => {
      // The record has its lock and has read the manifest by the time it checks the place again.
      if (takeover === undefined && target === manifest && fs.readFile.mock.calls.filter(([file]) => file === manifest).length > 0) {
        takeover = SummonSession.reattachAt(root);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return actual.lstat(target);
    });
    fs.readFile.mockClear();
    await other.recordSkill(skill("0"));
    const session = await takeover;
    expect(session).toBeDefined();
    expect(await saved()).toMatchObject({ pid: process.pid, ownerGeneration: session!.ownerGeneration, skills: [{ id: "acme/0" }] });
  });
});

describe("the lock of the manifest", () => {
  let session: SummonSession;
  beforeEach(async () => { session = await SummonSession.loadAt(root); });
  const quick = async () => {
    const start = Date.now();
    await session.recordSkill(skill("0"));
    expect(Date.now() - start).toBeLessThan(2_000);
    expect(await ids()).toEqual(["acme/0"]);
    expect(await readdir(root)).toEqual(["session.json"]);
  };

  it("is not waited for when a stopped process left it", async () => {
    await writeFile(lock, "other");
    await utimes(lock, 0, 0);
    await quick();
  });

  it("is not waited for when it is dated in the future", async () => {
    await writeFile(lock, "other");
    const later = new Date(Date.now() + 3_600_000);
    await utimes(lock, later, later);
    await quick();
  });

  it("is not waited for when it is an old folder", async () => {
    await mkdir(path.join(lock, "inside"), { recursive: true });
    await utimes(lock, 0, 0);
    await quick();
  });

  it("does not stop a record for good, and stays with the process that has it", async () => {
    await writeFile(lock, "other");
    await session.recordSkill(skill("0"));
    expect(await ids()).toEqual(["acme/0"]);
    expect(await actual.readFile(lock, "utf8")).toBe("other");
  }, 20_000);

  it("is removed only by the one who made it", async () => {
    fs.readFile.mockImplementation(async (...args) => {
      // Another process took this lock for an old one, and made its own.
      if (args[0] === manifest) await writeFile(lock, "other");
      return actual.readFile(...(args as Parameters<typeof actual.readFile>));
    });
    await session.recordSkill(skill("0"));
    expect(await actual.readFile(lock, "utf8")).toBe("other");
  });

  it("goes back when it was a new one after all", async () => {
    await writeFile(lock, "other");
    const old = Object.assign(await stat(lock), { mtimeMs: 0 });
    fs.lstat.mockImplementation(async (target) => {
      if (target !== lock) return actual.lstat(target);
      fs.lstat.mockImplementation(actual.lstat);
      return old;
    });
    const recorded = session.recordSkill(skill("0"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await actual.readFile(lock, "utf8")).toBe("other");
    expect(await ids()).toEqual([]);
    await rm(lock);
    await recorded;
    expect(await ids()).toEqual(["acme/0"]);
  });
});

describe("a manifest that cannot be read for a moment", () => {
  const busy = Object.assign(new Error("EMFILE: too many open files, open"), { code: "EMFILE" });
  let session: SummonSession;
  let failures: number;
  beforeEach(async () => {
    session = await SummonSession.loadAt(root);
    await (await SummonSession.loadAt(root)).recordSkill(skill("0"));
    fs.readFile.mockImplementation(async (...args) => {
      if (args[0] === manifest && (failures -= 1) >= 0) throw busy;
      return actual.readFile(...(args as Parameters<typeof actual.readFile>));
    });
  });

  it("is read again, so that no record is lost", async () => {
    failures = 3;
    await session.recordSkill(skill("1"));
    expect(await ids()).toEqual(["acme/0", "acme/1"]);
  });

  it("is left as it is when that does not help, with the reason", async () => {
    failures = Infinity;
    await expect(session.recordSkill(skill("1"))).rejects.toThrow(/Could not read the skill list .*EMFILE/u);
    expect(await ids()).toEqual(["acme/0"]);
    expect(await there(lock)).toBe(false);
  });
});

it.skipIf(process.platform === "win32")("a command does not use a session of another user", async () => {
  vi.stubEnv("SKILL_SUMMON_SESSION", root);
  expect((await namedSession())?.root).toBe(root);
  const theirs = Object.assign(await stat(root), { uid: process.getuid!() + 1 });
  fs.lstat.mockImplementation(async (target) => (target === root ? theirs : actual.lstat(target)));
  await expect(namedSession()).rejects.toThrow(/belongs to another user/u);
});
