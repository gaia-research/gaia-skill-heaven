// #41: npm installs harnesses as `.cmd` shims on Windows, which a bare
// spawn() cannot find. The host is injected, so this runs on every OS; the
// real round trip is test/platform-door-launch.test.ts on a Windows runner.
//
// fixtures/command-shims.json holds the files that the shim generators of npm,
// yarn 1 and pnpm really write, unedited; each key names generator, version and
// the installed file (a.js: plain node; flags.js: `env -S node --flags`;
// vars.js: `env FOO=bar node`; c.exe: a program; d.py: python).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { harnessInvocation, parseCommandShim } from "../src/spawn.js";

const SHIMS = JSON.parse(readFileSync(new URL("./fixtures/command-shims.json", import.meta.url), "utf-8")) as Record<string, string>;
const shims = (file: string) => Object.entries(SHIMS).filter(([key]) => key.endsWith(` ${file}`));
const DIR = "C:\\npm global";
const SHIM = `${DIR}\\claude.cmd`;

const host = (files: string[], shim = "", env: NodeJS.ProcessEnv = {}) => ({
  platform: "win32" as const,
  env: { Path: `C:\\none;${DIR};C:\\nodejs`, PATHEXT: ".EXE;.CMD", ...env },
  exists: (p: string) => files.includes(p),
  read: () => shim,
});

describe("harnessInvocation", () => {
  it("is a pass-through off Windows", () => {
    expect(harnessInvocation("claude", ["a&b"], { platform: "linux" })).toEqual({ command: "claude", args: ["a&b"] });
  });

  it("runs an .exe directly, ahead of a .cmd in the same directory", () => {
    const files = [`${DIR}\\claude.exe`, SHIM];
    expect(harnessInvocation("claude", ["a&b"], host(files))).toEqual({ command: files[0], args: ["a&b"] });
  });

  it("starts what a shim starts, never the shim or cmd.exe, with arguments untouched", () => {
    const args = ["a&b", 'say "hi"', "100%", "two\nlines", ""];
    for (const [key, text] of shims("a.js")) {
      expect(harnessInvocation("claude", args, host([SHIM, "C:\\nodejs\\node.exe"], text)), key).toEqual({
        command: "C:\\nodejs\\node.exe",
        args: [`${DIR}\\node_modules\\x\\bin\\a.js`, ...args],
      });
    }
  });

  it("prefers a node.exe beside the shim, as the shim does, and falls back to this node", () => {
    const [, text] = shims("a.js")[0]!;
    const beside = [SHIM, `${DIR}\\node.exe`, "C:\\nodejs\\node.exe"];
    expect(harnessInvocation("claude", [], host(beside, text)).command).toBe(`${DIR}\\node.exe`);
    expect(harnessInvocation("claude", [], host([SHIM], text)).command).toBe(process.execPath);
  });

  it("starts a packaged program directly", () => {
    for (const [key, text] of shims("c.exe")) {
      expect(harnessInvocation("claude", ["a&b"], host([SHIM], text)), key).toEqual({
        command: `${DIR}\\node_modules\\x\\bin\\c.exe`,
        args: ["a&b"],
      });
    }
  });

  it("leaves a command that is not on PATH alone, so ENOENT still reaches the caller", () => {
    expect(harnessInvocation("claude", [], host([]))).toEqual({ command: "claude", args: [] });
  });

  it("refuses a batch file it cannot see through, naming the file and the way out", () => {
    expect(() => harnessInvocation("claude", [], host([SHIM], "@echo off\r\nclaude-real %*\r\n"))).toThrow(
      /C:\\npm global\\claude\.cmd is a batch file.*Install claude with npm/,
    );
  });
});

describe("parseCommandShim", () => {
  it("covers ten generator setups and five kinds of file", () => {
    expect(Object.keys(SHIMS)).toHaveLength(50);
  });

  it("carries node's own flags from the shebang", () => {
    const parsed = shims("flags.js").map(([, text]) => parseCommandShim(text));
    const expected = { node: true, nodeArgs: ["--no-warnings=ExperimentalWarning", "--enable-source-maps"], target: "node_modules\\x\\bin\\flags.js" };
    // Old generators do not understand `env -S`: their shims run a program named "-S".
    expect(parsed.filter(Boolean).length).toBeGreaterThan(3);
    for (const shim of parsed) if (shim) expect(shim).toEqual(expected);
  });

  it("refuses another interpreter and shebang variables", () => {
    for (const [key, text] of [...shims("d.py"), ...shims("vars.js")]) expect(parseCommandShim(text), key).toBeUndefined();
  });

  it.each([
    ["nothing", ""],
    ["a target outside the shim's directory variable", '@"C:\\other\\x.exe" %*'],
    ["a variable inside the target", '@"%~dp0\\%X%.exe" %*'],
    ["a setup line a generator does not write", 'set API=1\r\n@"%~dp0\\a.exe" %*'],
    ["another command before the program", '@call setup & "%~dp0\\a.exe" %*'],
    ["a second command on the line", '@node "%~dp0\\a.js" & "%~dp0\\b.js" %*'],
    ["a non-program without an interpreter", '@"%~dp0\\a.js" %*'],
    ["_prog set to something else", 'SET "_prog=deno"\r\n"%_prog%" "%dp0%\\a.js" %*'],
    ["arguments after the target", '@node "%~dp0\\a.js" extra %*'],
  ])("refuses %s", (_what, text) => {
    expect(parseCommandShim(text)).toBeUndefined();
  });
});
