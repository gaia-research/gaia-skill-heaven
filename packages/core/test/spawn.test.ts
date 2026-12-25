// #41: npm installs harnesses as `.cmd` shims on Windows, which a bare
// spawn() cannot find. The host is injected, so this runs on every OS; the
// real round trip is test/platform-door-launch.test.ts on a Windows runner.
//
// fixtures/command-shims.json holds the files that the shim generators of npm
// and pnpm really write, unedited; each key names generator, version and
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

  // What `yarn global add` (1.22.22) really puts on PATH: a shim for the package's own shim.
  const YARN = '@"%~dp0\\..\\..\\gf\\node_modules\\.bin\\codex.cmd"   %*\r\n';
  const yarnHost = (inner: string) => ({
    platform: "win32" as const,
    env: { Path: "C:\\a\\bin;C:\\nodejs", PATHEXT: ".EXE;.CMD" },
    exists: (p: string) => ["C:\\a\\bin\\claude.cmd", "C:\\gf\\node_modules\\.bin\\codex.cmd", "C:\\nodejs\\node.exe"].includes(p),
    read: (p: string) => (p.startsWith("C:\\a\\bin") ? YARN : inner),
  });

  it("follows a yarn global install to the package's own shim, once", () => {
    const inner = SHIMS["npm cmd-shim 2.0.2 a.js"]!;
    expect(harnessInvocation("claude", ["a&b"], yarnHost(inner))).toEqual({
      command: "C:\\nodejs\\node.exe",
      args: ["C:\\gf\\node_modules\\.bin\\node_modules\\x\\bin\\a.js", "a&b"],
    });
    expect(() => harnessInvocation("claude", [], yarnHost(YARN))).toThrow(/could not be determined/);
  });

  // pnpm 10.34.10 with a Node it manages itself; only the drive and directory were changed.
  it("uses the node that pnpm names by path", () => {
    const text =
      '@SETLOCAL\r\n@IF NOT DEFINED NODE_PATH (\r\n  @SET "NODE_PATH=C:\\pnpm\\global\\5\\.pnpm\\node_modules"\r\n) ELSE (\r\n' +
      '  @SET "NODE_PATH=C:\\pnpm\\global\\5\\.pnpm\\node_modules;%NODE_PATH%"\r\n)\r\n' +
      '@"C:\\pnpm\\nodejs\\22\\node"  "%~dp0\\global\\5\\.pnpm\\@openai+codex@0.180.0\\bin\\codex.js" %*\r\n';
    expect(harnessInvocation("claude", [], host([SHIM, "C:\\nodejs\\node.exe"], text))).toEqual({
      command: "C:\\pnpm\\nodejs\\22\\node.exe",
      args: [`${DIR}\\global\\5\\.pnpm\\@openai+codex@0.180.0\\bin\\codex.js`],
    });
  });

  it("reports a command that is not on PATH as ENOENT, never as a bare name for Windows to look up", () => {
    let error: NodeJS.ErrnoException | undefined;
    try {
      harnessInvocation("claude", [], host([]));
    } catch (e) {
      error = e as NodeJS.ErrnoException;
    }
    expect(error?.code).toBe("ENOENT");
  });

  it("looks in absolute PATH folders only", () => {
    const files = ["claude.exe", ".\\claude.exe", "bin\\claude.exe", `${DIR}\\claude.exe`];
    expect(harnessInvocation("claude", [], host(files, "", { Path: `;.;bin;"${DIR}"` })).command).toBe(files[3]);
    expect(() => harnessInvocation("claude", [], host(files, "", { Path: ";.;bin" }))).toThrow("ENOENT");
  });

  it("refuses a batch file it cannot see through, naming the file and the way out", () => {
    expect(() => harnessInvocation("claude", [], host([SHIM], "@echo off\r\nclaude-real %*\r\n"))).toThrow(
      /C:\\npm global\\claude\.cmd is a batch file.*could not be determined.*Install claude with/,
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
    ["branches that start different scripts", '@IF EXIST "%~dp0\\node.exe" (\r\n"%~dp0\\node.exe" "%~dp0\\a.js" %*\r\n) ELSE (\r\nnode "%~dp0\\b.js" %*\r\n)'],
    ["another command that takes the arguments", 'del /q x %*\r\n@node "%~dp0\\a.js" %*'],
    ["_prog changed after node", 'SET "_prog=node"\r\nSET "_prog=deno"\r\n"%_prog%" "%dp0%\\a.js" %*'],
    ["a command hidden behind NODE_PATH", '@SET NODE_PATH=x & calc\r\n@node "%~dp0\\a.js" %*'],
    ["an early exit", 'exit /b\r\n@node "%~dp0\\a.js" %*'],
    ["volta", "volta run %~n0 %*"],
    ["_prog set to something else", 'SET "_prog=deno"\r\n"%_prog%" "%dp0%\\a.js" %*'],
    ["arguments after the target", '@node "%~dp0\\a.js" extra %*'],
  ])("refuses %s", (_what, text) => {
    expect(parseCommandShim(text)).toBeUndefined();
  });
});
