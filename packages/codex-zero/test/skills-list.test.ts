// How codex-zero asks Codex for its skills (#399): it waits for the answer and no longer, says what
// went wrong, and leaves no process behind. `codex` is a stand-in here; ../PROBE.md has the real one.

import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listCodexSkills } from "../src/skills-list.js";

const BIN = resolve(fileURLToPath(new URL("../bin/codex-zero.mjs", import.meta.url)));
const WINDOWS = process.platform === "win32";

// Like the real one, it stops at the end of its input, answered or not, unless told to be stubborn.
const STAND_IN = `
import { spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { STAND_IN: how = "", RECORDS: records } = process.env;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const inPieces = async (message) => {
  const bytes = Buffer.from(JSON.stringify(message) + "\\n");
  const cut = bytes.indexOf(0xc3) + 1; // inside the two bytes of "é"
  for (const piece of [bytes.subarray(0, 5), bytes.subarray(5, cut), bytes.subarray(cut, -1), bytes.subarray(-1)]) {
    process.stdout.write(piece);
    await new Promise((done) => setTimeout(done, 100));
  }
};
const answer = () => {
  if (how.includes("asks")) send({ id: 2, method: "item/tool/requestUserInput", params: {} });
  const list = { id: 2, result: { data: [{ skills: [{ path: join(records, "é.md"), enabled: true }] }] } };
  if (how.includes("pieces")) inPieces(list);
  else send(list);
  writeFileSync(join(records, "answered"), String(Date.now()));
};
if (process.argv[2] !== "app-server") {
  writeFileSync(join(records, "launched"), "");
  process.exit(0);
}
appendFileSync(join(records, "pids"), process.pid + "\\n");
if (how.includes("helper")) {
  const helper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" });
  appendFileSync(join(records, "pids"), helper.pid + "\\n");
}
process.stdin.on("end", () => {
  writeFileSync(join(records, "ended"), String(Date.now()));
  if (!how.includes("stubborn")) process.exit(0);
});
let asked = "";
process.stdin.on("data", (chunk) => {
  asked += chunk;
  if (!asked.includes("skills/list")) return;
  asked = "";
  writeFileSync(join(records, "asked"), "");
  send({ id: 1, result: {} });
  if (how.includes("late")) setTimeout(answer, 5500);
  else if (how.includes("never")) return;
  else if (how.includes("error")) send({ id: 2, error: { code: -32603, message: "the disk is on fire" } });
  else if (how.includes("broken")) process.stdout.write('{"id":2,"result":{"data":[\\n');
  else if (how.includes("no list")) send({ id: 2, result: {} });
  else if (how.includes("early")) {
    process.stderr.write("bad config\\n");
    process.exitCode = 3;
    process.stdin.destroy();
    if (how.includes("helper")) process.exit();
  } else answer();
});
if (how.includes("stubborn")) setInterval(() => {}, 1000);
`;

let root: string;
let records: string;
let temp: string;
const saved = { PATH: process.env.PATH, STAND_IN: process.env.STAND_IN, RECORDS: process.env.RECORDS };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "codex-list-"));
  [records, temp] = [join(root, "records"), join(root, "temp")];
  for (const dir of ["bin", "records", "temp", "home", "codex"]) mkdirSync(join(root, dir));
  writeFileSync(join(root, "bin", "codex.mjs"), STAND_IN);
  if (WINDOWS) writeFileSync(join(root, "bin", "codex.cmd"), `@ECHO off\r\nnode "%~dp0\\codex.mjs" %*\r\n`);
  else {
    writeFileSync(join(root, "bin", "codex"), `#!/bin/sh\nexec "${process.execPath}" "${join(root, "bin", "codex.mjs")}" "$@"\n`);
    chmodSync(join(root, "bin", "codex"), 0o755);
  }
  process.env.PATH = `${join(root, "bin")}${delimiter}${saved.PATH}`;
  process.env.RECORDS = records;
});
afterEach(async () => {
  for (const pid of pids()) if (alive(pid)) process.kill(pid, "SIGKILL");
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  // Windows lets go of a folder a moment after the last process in it has ended (up to 0.3 s in 30 runs),
  // and rmSync does not retry EBUSY. A folder that is still in use after 5 s fails the test.
  let error: unknown;
  const removed = await until(() => {
    try {
      rmSync(root, { recursive: true, force: true });
      return true;
    } catch (cause) {
      error = cause;
      return false;
    }
  }, 5_000);
  if (!removed) throw error;
});

const at = (name: string): number => Number(readFileSync(join(records, name), "utf8"));
const pids = (): number[] => (existsSync(join(records, "pids")) ? readFileSync(join(records, "pids"), "utf8").trim().split("\n").map(Number) : []);
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(test: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(20)) if (test()) return true;
  return test();
}
async function expectNoProcess(count: number): Promise<void> {
  expect(pids()).toHaveLength(count);
  await until(() => !pids().some(alive), 3_000);
  expect(pids().filter(alive)).toEqual([]);
}
const list = (how: string, over: Partial<Parameters<typeof listCodexSkills>[0]> = {}) => {
  process.env.STAND_IN = how;
  return listCodexSkills({ home: join(root, "codex"), cwd: root, ...over });
};
const launcherEnv = (how: string): NodeJS.ProcessEnv => {
  process.env.STAND_IN = how;
  return { ...process.env, HOME: join(root, "home"), USERPROFILE: join(root, "home"), TMPDIR: temp, TEMP: temp, TMP: temp };
};
const sessions = (): string[] => readdirSync(temp).filter((name) => name.startsWith("codex-zero-"));

describe("codex-zero, from start to launch", { timeout: 60_000 }, () => {
  const launch = (how: string) => spawnSync(process.execPath, [BIN], { env: launcherEnv(how), cwd: root, encoding: "utf8" });

  it("waits for a Codex that needs over 5 seconds, and starts it", async () => {
    const r = launch("late");
    expect(r.stderr).not.toMatch(/codex-zero: (?!waiting)/);
    expect(r.status).toBe(0);
    expect(existsSync(join(records, "launched"))).toBe(true);
    await expectNoProcess(1);
  });

  it("does not wait after the answer", () => {
    expect(launch("").status).toBe(0);
    expect(existsSync(join(records, "launched"))).toBe(true);
    expect(at("ended") - at("answered")).toBeLessThan(1_500);
  });

  it("refuses the launch with a message when Codex ends early", () => {
    const r = launch("early");
    expect(r.status).toBe(2);
    expect(r.stderr).toBe("codex-zero: Codex ended before it listed its skills (exit code 3):\nbad config\n");
    expect(existsSync(join(records, "launched"))).toBe(false);
    expect(sessions()).toEqual([]);
  });

  // Windows has no signals: `kill` there ends only the launcher itself, as in the next test.
  it.skipIf(WINDOWS).each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ] as const)("%s to the launcher alone ends the wait, and everything Codex started", async (signal, status) => {
    const child = spawn(process.execPath, [BIN], { env: launcherEnv("never stubborn helper"), cwd: root, stdio: "ignore" });
    const ended = new Promise((done) => child.on("exit", done));
    expect(await until(() => existsSync(join(records, "asked")), 20_000)).toBe(true);
    child.kill(signal);
    expect(await ended).toBe(status);
    expect(existsSync(join(records, "launched"))).toBe(false);
    expect(sessions()).toEqual([]);
    await expectNoProcess(2);
  });

  it("a killed launcher leaves no process", async () => {
    const child = spawn(process.execPath, [BIN], { env: launcherEnv("never"), cwd: root, stdio: "ignore" });
    expect(await until(() => existsSync(join(records, "asked")), 20_000)).toBe(true);
    child.kill("SIGKILL");
    await expectNoProcess(1);
    // On Windows Node ends the launcher's second process with it, so nothing is left to remove the folder.
    if (!WINDOWS) expect(await until(() => sessions().length === 0, 5_000)).toBe(true);
  });
});

describe("listCodexSkills", { timeout: 30_000 }, () => {
  it("returns the answer, and not a request of Codex's own with the same id", async () => {
    expect(await list("asks")).toEqual([{ path: join(records, "é.md"), enabled: true }]);
    await expectNoProcess(1);
  });

  it("puts an answer together that comes in pieces", async () => {
    expect(await list("pieces")).toEqual([{ path: join(records, "é.md"), enabled: true }]);
    await expectNoProcess(1);
  });

  it("reports a broken answer at once, not at the limit", async () => {
    await expect(list("broken")).rejects.toThrow(/^Codex answered with invalid JSON when asked for its skills: /);
    await expectNoProcess(1);
  });

  it("stops at the limit and ends everything Codex started", async () => {
    await expect(list("never stubborn helper", { limitMs: 1_500 })).rejects.toThrow(/^Codex did not list its skills within 1\.5 seconds, so it was not started\. A first start can be slow: try again\.$/);
    await expectNoProcess(2);
  });

  it("ends a Codex that goes on after its answer", async () => {
    expect(await list("stubborn helper")).toHaveLength(1);
    await expectNoProcess(2);
  });

  // On Windows nothing can be found once the parent is gone.
  it.skipIf(WINDOWS)("ends what an early Codex left behind", async () => {
    await expect(list("early helper")).rejects.toThrow(/^Codex ended before it listed its skills \(exit code 3\):\nbad config$/);
    await expectNoProcess(2);
  });

  it("passes on an error answer, and refuses an answer without a list", async () => {
    await expect(list("error")).rejects.toThrow(/^Codex answered with an error when asked for its skills: the disk is on fire$/);
    await expect(list("no list")).rejects.toThrow(/^Codex answered without a list of skills\./);
    await expectNoProcess(2);
  });

  it("says once that it is waiting, when that takes long", async () => {
    const waits: number[] = [];
    await list("late", { onSlow: (limit) => waits.push(limit) });
    expect(waits).toEqual([60_000]);
    await list("", { onSlow: (limit) => waits.push(limit) });
    expect(waits).toHaveLength(1);
  });

  it("names codex when it is not there", async () => {
    process.env.PATH = join(root, "home");
    await expect(list("")).rejects.toThrow("could not run codex skills/list: spawn codex ENOENT");
  });
});
