import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile, chown } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openSession } from "../src/summon/session.js";

const repo = path.resolve(import.meta.dirname, "../../..");
const command = path.resolve(import.meta.dirname, "../src/bin/skill-summon.ts");
let parent: string;
let temporary: string;
let owner: ChildProcess;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), "session-command-"));
  temporary = path.join(parent, "temporary");
  await mkdir(temporary);
  // A program that is not above the commands, as the summon server is not.
  owner = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
});

afterEach(async () => {
  await ownerEnds();
  await rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function ownerEnds(): Promise<void> {
  if (owner.exitCode !== null || owner.signalCode !== null) return;
  const ended = new Promise((resolve) => owner.once("exit", resolve));
  owner.kill("SIGKILL");
  await ended;
}

/** #412: every command run inside Claude Code has its session id in the environment. */
describe.each([["inside Claude Code", "a-conversation"], ["outside", undefined]])("skill-summon %s", (_where, id) => {
  async function run(args: string[], named?: string): Promise<{ code: number; out: string; err: string }> {
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary };
    delete env.CLAUDE_CODE_SESSION_ID;
    delete env.SKILL_SUMMON_SESSION;
    if (id !== undefined) env.CLAUDE_CODE_SESSION_ID = id;
    if (named !== undefined) env.SKILL_SUMMON_SESSION = named;
    return new Promise((resolve) => {
      execFile(process.execPath, ["--import", "tsx", command, ...args], { env, cwd: repo }, (error, out, err) => {
        resolve({ code: error === null ? 0 : Number(error.code), out: out.trim(), err });
      });
    });
  }
  async function session(pid: number, harnessSessionId = id): Promise<string> {
    const { root } = await openSession({ tempRoot: temporary, harnessSessionId });
    const manifest = path.join(root, "session.json");
    await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), pid }));
    return root;
  }
  const sessions = async () => (await readdir(temporary)).filter((name) => name.startsWith("skill-summon-session-")).sort();
  const names = (...roots: string[]) => roots.map((root) => path.basename(root)).sort();

  it("uses the named session, also at once, while its owner runs, and from elsewhere", async () => {
    const running = await session(owner.pid!);
    const ended = await session(99_999_999);
    const foreign = await session(owner.pid!, "another-conversation");
    for (const root of [running, ended, foreign]) {
      const results = await Promise.all([run(["path"], root), run(["path"], root), run(["path"], root), run(["list", "--json"], root)]);
      expect(results.map(({ code, err }) => ({ code, err }))).toEqual(results.map(() => ({ code: 0, err: "" })));
      expect(results.slice(0, 3).map(({ out }) => out)).toEqual([root, root, root]);
      expect(JSON.parse(results[3]!.out)).toMatchObject({ sessionRoot: root });
    }
    expect(await sessions()).toEqual(names(running, ended, foreign));
  }, 60_000);

  // The skill is in a local folder, which is no source on Windows (#400).
  it.skipIf(process.platform === "win32")("summons into the named session while its owner runs, which stays the owner", async () => {
    const root = await session(owner.pid!);
    const source = path.join(parent, "skills");
    await mkdir(path.join(source, "alpha-audit"), { recursive: true });
    await writeFile(path.join(source, "alpha-audit", "SKILL.md"), "---\nname: alpha-audit\ndescription: Audits alpha releases.\n---\n");
    const { code, out } = await run(["summon", "alpha-audit", "--source", source, "--json"], root);
    expect(code).toBe(0);
    expect(path.dirname((JSON.parse(out) as { summoned: { path: string }[] }).summoned[0]!.path)).toBe(path.join(root, "skills"));
    expect(JSON.parse(await readFile(path.join(root, "session.json"), "utf8"))).toMatchObject({ pid: owner.pid, skills: [{ name: "alpha-audit" }] });
    expect(await sessions()).toEqual(names(root));
  }, 60_000);

  it("closes the named session only when its owner has ended, and never another one", async () => {
    const other = await session(99_999_999);
    const root = await session(owner.pid!);
    const refused = await run(["close"], root);
    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toContain(`the session was not closed, because process ${owner.pid} is still using it: ${root}.`);
    const json = await run(["close", "--json"], root);
    expect(json.code).toBe(1);
    expect(JSON.parse(json.out)).toMatchObject({ closed: false, sessionRoot: root, reason: expect.stringContaining(String(owner.pid)) });
    expect(await sessions()).toEqual(names(other, root));
    await ownerEnds();
    expect(await run(["close"], root)).toMatchObject({ code: 0, out: `closed    ${root}`, err: "" });
    expect(await sessions()).toEqual(names(other));
    // Nothing is named: nothing is closed.
    expect(await run(["close"])).toMatchObject({ code: 0, out: "(no active session; nothing to close)" });
    expect(await sessions()).toEqual(names(other));
  }, 60_000);

  it("closes a session of the program that started the command", async () => {
    const root = await session(process.pid);
    expect(await run(["close"], root)).toMatchObject({ code: 0, err: "" });
    expect(await sessions()).toEqual([]);
  }, 60_000);

  it("says what to do when another program closes the session or takes it over", async () => {
    const root = await session(99_999_999);
    await writeFile(path.join(root, ".session.claim"), "");
    const refused = await run(["close"], root);
    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toContain(`the session was not closed, because another program is closing it or taking it over: ${root}. Try again in a moment.`);
    expect(await sessions()).toEqual(names(root));
  }, 60_000);

  it.runIf(process.getuid?.() === 0)("does not use a session of another user after all, when it is one of this conversation", async () => {
    const theirs = await session(99_999_999);
    await chown(theirs, 12345, 12345);
    const used = await run(["path"], theirs);
    expect(used.err).toContain(`${theirs} belongs to another user\nskill-summon: using ${used.out} instead.`);
    expect(used.out).not.toBe(theirs);
    expect(await sessions()).toEqual(names(theirs, used.out));
  }, 60_000);

  it("says why a named session cannot be used: list and close stop, the others name the one they use", async () => {
    const outside = path.join(parent, "skill-summon-session-outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "session.json"), "{}");
    const link = path.join(temporary, "skill-summon-session-link");
    await symlink(outside, link, "junction");
    const empty = path.join(temporary, "skill-summon-session-empty");
    await mkdir(empty);
    const cases: [string, string][] = [
      [path.join(temporary, "skill-summon-session-gone"), "is not there\n"],
      [empty, "is not a session: it has no session.json\n"],
      [outside, "is not a session folder in"],
      [link, "is a link or a file, not a folder"],
    ];
    if (process.getuid?.() === 0) {
      const theirs = await session(99_999_999, "another-conversation");
      await chown(theirs, 12345, 12345);
      cases.push([theirs, "belongs to another user"]);
    }
    const before = await sessions();
    for (const [root, reason] of cases) {
      const problem = `skill-summon: the session in SKILL_SUMMON_SESSION cannot be used: ${root} ${reason}`;
      for (const args of [["list"], ["close"]]) {
        const result = await run(args, root);
        expect(result).toMatchObject({ code: 1, out: "" });
        expect(result.err).toContain(problem);
      }
      expect(await sessions()).toEqual(before);
    }
    const [root, reason] = cases[0]!;
    const used = await run(["path"], root);
    expect(used.code).toBe(0);
    expect(used.err).toContain(`${root} ${reason}skill-summon: using ${used.out} instead.\n`);
    expect(await sessions()).toEqual([...before, path.basename(used.out)].sort());
    expect(await readdir(outside)).toEqual(["session.json"]);
  }, 120_000);
});
