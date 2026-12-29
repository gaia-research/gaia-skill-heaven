// The skill-zero driver on Ctrl-C, SIGTERM and a closed terminal (#344), through the
// real command with a stub harness. The doors have the same cells in door-contract.
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const bin = resolve(import.meta.dirname, "../bin/skill-zero.mjs");
const SIGNALS = [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "exec-signals-"));
  for (const dir of ["bin", "tmp", "home"]) mkdirSync(join(root, dir));
  // Prints a result, then takes a moment to shut down when signalled, as a harness does.
  writeFileSync(
    join(root, "bin", "claude"),
    `#!/bin/sh
T=; trap 'T=1' TERM INT HUP
echo $$ > "${root}/pid"
echo '{"type":"result","result":"partial","usage":{"input_tokens":1,"output_tokens":1}}'
: > "${root}/ready"
if [ -n "$STUB_BIG" ]; then head -c 3000000 /dev/zero | tr "\\0" x; exit 0; fi
if [ -n "$STUB_HUGE" ]; then exec head -c 70000000 /dev/zero; fi
if [ -n "$STUB_KILLED" ]; then kill -KILL $$; fi
n=0; while [ -z "$T" ] && [ -z "$STUB_QUICK" ] && [ $n -lt 600 ]; do sleep 0.05 & wait $!; n=$((n+1)); done
if [ -n "$T" ]; then sleep 0.5; : > "${root}/termed"; fi
exit 0
`,
  );
  chmodSync(join(root, "bin", "claude"), 0o755);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const sessions = () => readdirSync(join(root, "tmp")).filter((name) => name.startsWith("hh-heaven-"));

function stopGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // the group has already exited
  }
}

async function until(what: string, test: () => boolean): Promise<void> {
  const end = Date.now() + 15_000;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

function start(args: string[], env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, [bin, "--posture", "floor", ...args], {
    detached: true,
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: join(root, "home"), TMPDIR: join(root, "tmp"), ...env },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => void (stdout += chunk));
  child.stderr.on("data", (chunk) => void (stderr += chunk));
  // "close", not "exit": the CLI outlives the shim when the whole group is signalled.
  const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((r) => child.on("close", (code) => r({ code, stdout, stderr })));
  return { child, done };
}

describe.skipIf(process.platform === "win32")("skill-zero when interrupted (#344; POSIX signals and sh stub)", () => {
  it.each(SIGNALS)("removes its session dir after the harness has shut down (%s)", async (signal) => {
    const run = start([]);
    try {
      await until("the harness to start", () => existsSync(join(root, "ready")));
      expect(sessions()).toHaveLength(1);
      process.kill(-run.child.pid!, signal);
      await run.done;
      expect(existsSync(join(root, "termed"))).toBe(true);
      expect(sessions()).toEqual([]);
    } finally {
      stopGroup(run.child.pid!);
    }
  }, 30_000);

  it.each(SIGNALS)("passes on a signal that only it got, waits for the harness, then exits (%s, #352)", async (signal, code) => {
    const run = start([]);
    try {
      await until("the harness to start", () => existsSync(join(root, "ready")));
      process.kill(run.child.pid!, signal);
      const r = await run.done;
      expect(r.code, r.stderr).toBe(code);
      expect(existsSync(join(root, "termed"))).toBe(true);
      expect(sessions()).toEqual([]);
    } finally {
      stopGroup(run.child.pid!);
    }
  }, 30_000);

  // Signals the launcher as spawn() returns, before it can do anything else.
  it.each(SIGNALS)("passes on a signal that lands while the launcher starts its CLI (%s, #352)", async (signal) => {
    const hook = join(root, "hook.mjs");
    writeFileSync(
      hook,
      `import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
if (process.argv[1]?.endsWith("skill-zero.mjs")) {
  const real = cp.spawn;
  cp.spawn = (...args) => {
    const child = real(...args);
    process.kill(process.pid, ${JSON.stringify(signal)});
    return child;
  };
  syncBuiltinESMExports();
}
`,
    );
    const run = start([], { NODE_OPTIONS: `--import ${hook}` });
    try {
      const r = await run.done;
      expect(r.code, r.stderr).not.toBe(0);
      expect(existsSync(join(root, "ready")) && !existsSync(join(root, "termed")), "harness left running").toBe(false);
      expect(sessions()).toEqual([]);
    } finally {
      stopGroup(run.child.pid!);
    }
  }, 30_000);

  it("stops the harness when the launcher is killed outright", async () => {
    const run = start([]);
    try {
      await until("the harness to start", () => existsSync(join(root, "ready")));
      process.kill(run.child.pid!, "SIGKILL");
      await until("the harness to shut down", () => existsSync(join(root, "termed")));
      await until("the session dir to be removed", () => sessions().length === 0);
    } finally {
      stopGroup(run.child.pid!);
    }
  }, 30_000);

  it("stops a harness that a SIGTERM to the launcher and its CLI missed, as with pkill -f", async () => {
    const run = start([]);
    try {
      await until("the harness to start", () => existsSync(join(root, "ready")));
      const cli = execFileSync("ps", ["-o", "ppid=", "-p", readFileSync(join(root, "pid"), "utf8").trim()], { encoding: "utf8" });
      process.kill(run.child.pid!, "SIGTERM");
      process.kill(Number(cli), "SIGTERM");
      const r = await run.done;
      expect(r.code, r.stderr).toBe(143);
      expect(existsSync(join(root, "termed"))).toBe(true);
      expect(sessions()).toEqual([]);
    } finally {
      stopGroup(run.child.pid!);
    }
  }, 30_000);

  it.each(SIGNALS)("does not start the harness when signalled first (%s)", async (signal, code) => {
    const hook = join(root, "hook.mjs");
    writeFileSync(
      hook,
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const real = fs.mkdtempSync;
fs.mkdtempSync = (prefix, ...rest) => {
  const dir = real(prefix, ...rest);
  if (String(prefix).endsWith("hh-heaven-")) process.kill(process.pid, ${JSON.stringify(signal)});
  return dir;
};
syncBuiltinESMExports();
`,
    );
    const r = await start([], { NODE_OPTIONS: `--import ${hook}` }).done;
    expect(r.code, r.stderr).toBe(code);
    expect(r.stderr).toContain("interrupted");
    expect(existsSync(join(root, "ready"))).toBe(false);
    expect(sessions()).toEqual([]);
  }, 30_000);

  it("no package script starts a launcher through the tsx CLI, which would skip the cleanup", () => {
    const packages = resolve(import.meta.dirname, "../..");
    for (const name of ["core", "agy-zero", "claude-zero", "codex-zero", "grok-zero", "hermes-zero", "pi-zero"]) {
      const { scripts } = JSON.parse(readFileSync(join(packages, name, "package.json"), "utf-8")) as { scripts: Record<string, string> };
      expect(scripts.launch ?? scripts.launcher, name).toMatch(/^node bin\//);
    }
  });

  const recordArgs = () => ["--record", "--benchmark-id", "b", "--task", "t", "--record-out", join(root, "record.json"), "-p", "x"];

  it("records nothing from an interrupted run, and --keep-temp still keeps the dir", async () => {
    const run = start([...recordArgs(), "--keep-temp"]);
    await until("the harness to start", () => existsSync(join(root, "ready")));
    process.kill(-run.child.pid!, "SIGINT");
    const r = await run.done;
    expect(r.stderr).toMatch(/interrupted \(exit \d+\); nothing was recorded/);
    expect(r.stdout).toBe("");
    expect(existsSync(join(root, "record.json"))).toBe(false);
    expect(sessions()).toHaveLength(1);
  }, 30_000);

  it("writes no telemetry from an interrupted run", async () => {
    const out = join(root, "telemetry.json");
    const run = start(["--telemetry-out", out, "-p", "x"]);
    await until("the harness to start", () => existsSync(join(root, "ready")));
    process.kill(-run.child.pid!, "SIGHUP");
    expect((await run.done).stderr).toMatch(/interrupted \(exit \d+\); nothing was recorded/);
    expect(existsSync(out)).toBe(false);
    expect(sessions()).toEqual([]);
  }, 30_000);

  it("records nothing when the harness alone is killed after printing a result", async () => {
    const r = await start(recordArgs(), { STUB_KILLED: "1" }).done;
    expect(r.code, r.stderr).toBe(137);
    expect(existsSync(join(root, "record.json"))).toBe(false);
    expect(sessions()).toEqual([]);
  }, 30_000);

  it("reports too much output as that, not as an interruption", async () => {
    const r = await start(recordArgs(), { STUB_HUGE: "1" }).done;
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("ENOBUFS");
    expect(existsSync(join(root, "record.json"))).toBe(false);
    expect(sessions()).toEqual([]);
  }, 30_000);

  it("delivers large headless output to a slow reader in full", async () => {
    const { child, done } = start(["-p", "x"], { STUB_BIG: "1" });
    child.stdout.pause();
    setTimeout(() => child.stdout.resume(), 2_000);
    const r = await done;
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout.length).toBeGreaterThan(3_000_000);
  }, 30_000);

  it("exits 141 when piped stdout closes early (EPIPE)", async () => {
    const { child, done } = start(["-p", "x"], { STUB_BIG: "1" });
    child.stdout.once("data", () => child.stdout.destroy());
    const r = await done;
    expect({ code: r.code, stderr: r.stderr }).toMatchObject({ code: 141, stderr: expect.not.stringContaining("write failed") });
  }, 30_000);

  // Fails the driver's final flush of stdout with the given error code.
  const failStdout = (code: string, message: string) => {
    const hook = join(root, "stdout-err-hook.mjs");
    writeFileSync(
      hook,
      `if (process.argv[1]?.endsWith("cli.ts") || process.argv[1]?.endsWith("skill-zero.mjs")) {
  const realWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    const cb = typeof rest[rest.length - 1] === "function" ? rest[rest.length - 1] : undefined;
    if (chunk === "" && cb) {
      const err = Object.assign(new Error(${JSON.stringify(message)}), { code: ${JSON.stringify(code)} });
      queueMicrotask(() => cb(err));
      return false;
    }
    return realWrite(chunk, ...rest);
  };
}
`,
    );
    return start(["-p", "x"], { STUB_QUICK: "1", NODE_OPTIONS: `--import ${hook}` }).done;
  };

  it("exits 141 when macOS reports the closed reader as ENOTCONN", async () => {
    const r = await failStdout("ENOTCONN", "write ENOTCONN");
    expect(r.code).toBe(141);
    expect(r.stderr).not.toContain("stdout write failed");
  }, 30_000);

  it("exits non-zero and reports error when stdout fails for another reason", async () => {
    const r = await failStdout("ENOSPC", "no space left on device");
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("stdout write failed");
  }, 30_000);

  it("refuses an invalid --endpoint-regex before the harness runs", async () => {
    const r = await start([...recordArgs(), "--endpoint-regex", "("], { STUB_QUICK: "1" }).done;
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("--endpoint-regex: Invalid regular expression");
    expect(existsSync(join(root, "ready"))).toBe(false);
  }, 30_000);

  it("refuses unsupported backreferences in --endpoint-regex before the harness runs", async () => {
    const r = await start([...recordArgs(), "--endpoint-regex", "(a)\\1"], { STUB_QUICK: "1" }).done;
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("--endpoint-regex: Invalid regular expression");
    expect(existsSync(join(root, "ready"))).toBe(false);
  }, 30_000);

  it("still records a run that finished", async () => {
    const r = await start(recordArgs(), { STUB_QUICK: "1" }).done;
    expect(r.code, r.stderr).toBe(0);
    expect(existsSync(join(root, "record.json"))).toBe(true);
    expect(sessions()).toEqual([]);
  }, 30_000);
});
