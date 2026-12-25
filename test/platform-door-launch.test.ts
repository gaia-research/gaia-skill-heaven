// #41: every door, launched for real against a STUB harness that is installed
// the way npm installs a CLI on each OS (a POSIX shebang script, or a `.cmd`
// shim on Windows that forwards `%*`). No harness, credential or model is
// involved: this proves PATH/PATHEXT discovery and argument quoting, not a
// session.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IS_WINDOWS = process.platform === "win32";
const DOORS = ["claude", "pi", "codex", "hermes", "grok", "agy"] as const;

/** Characters that a POSIX shell, cmd.exe or a batch `%*` would each eat. */
const TRICKY = [
  "plain",
  "two words",
  "a&b|c",
  "x<y>z",
  "(paren) ^caret !bang",
  "100% %PATH%",
  'say "hi"',
  "two\nlines",
  "it's",
  "C:\\dir with space\\",
  "",
];

const STUB = `
import { readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const [name, ...argv] = process.argv.slice(2);
if (name === "codex" && argv[0] === "app-server") {
  let seen = "";
  process.stdin.on("data", (d) => {
    seen += d;
    if (seen.includes('"skills/list"')) {
      seen = "";
      process.stdout.write(JSON.stringify({ id: 2, result: { data: [{ skills: [] }] } }) + "\\n");
    }
  });
  process.stdin.on("end", () => process.exit(0));
} else if (name === "grok" && argv[0] === "inspect") {
  process.stdout.write(JSON.stringify({ skills: [], plugins: [] }));
} else {
  const sessions = readdirSync(tmpdir()).filter((entry) => entry.startsWith(name + "-zero-"));
  writeFileSync(process.env.STUB_OUT, JSON.stringify({ name, argv, sessions }));
}
`;

let root: string;
let binDir: string;

function writeStubs(): void {
  // A space and parentheses in the harness's own directory: the shim path
  // itself has to survive whatever layer launches it.
  binDir = join(root, "stub bin (x86)");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, "stub.mjs"), STUB);
  for (const name of DOORS) {
    if (IS_WINDOWS) {
      // As npm's cmd-shim 9 writes it for a global install.
      writeFileSync(join(binDir, `${name}.mjs`), `process.argv.splice(2, 0, "${name}");\nawait import("./stub.mjs");\n`);
      writeFileSync(
        join(binDir, `${name}.cmd`),
        [
          "@ECHO off",
          "GOTO start",
          ":find_dp0",
          "SET dp0=%~dp0",
          "EXIT /b",
          ":start",
          "SETLOCAL",
          "CALL :find_dp0",
          "",
          'IF EXIST "%dp0%\\node.exe" (',
          '  SET "_prog=%dp0%\\node.exe"',
          ") ELSE (",
          '  SET "_prog=node"',
          ")",
          "",
          `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & "%_prog%"  "%dp0%\\${name}.mjs" %*`,
          "",
        ].join("\r\n"),
      );
    } else {
      const path = join(binDir, name);
      writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" "${join(binDir, "stub.mjs")}" ${name} "$@"\n`);
      chmodSync(path, 0o755);
    }
  }
}

function sandboxEnv(label: string, extraPath: string[] = []): { env: NodeJS.ProcessEnv; out: string; home: string } {
  const home = mkdtempSync(join(root, `${label}-`));
  const env: NodeJS.ProcessEnv = { ...process.env };
  const inherited = process.env.PATH ?? process.env.Path ?? "";
  // Windows env names are case-insensitive; a copied object is not.
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  delete env.CLAUDE_CONFIG_DIR;
  delete env.SKILL_SOURCE;
  delete env.SKILL_HEAVEN_ZERO_CUTS;
  env.PATH = [binDir, ...extraPath, inherited].join(delimiter);
  env.HOME = home;
  env.USERPROFILE = home;
  const out = join(home, "stub-out.json");
  env.STUB_OUT = out;
  return { env, out, home };
}

/** `needle` appears in `argv` contiguously and unchanged (pi appends its own flags after it). */
function expectRun(argv: string[], needle: string[]): void {
  const at = argv.indexOf(needle[0]);
  expect(argv.slice(at, at + needle.length), JSON.stringify(argv)).toEqual(needle);
}

const doorBin = (door: string) => join(REPO, "packages", `${door}-zero`, "bin", `${door}-zero.mjs`);

function received(out: string): { name: string; argv: string[]; sessions: string[] } {
  expect(existsSync(out), "the stub harness was never reached").toBe(true);
  return JSON.parse(readFileSync(out, "utf8"));
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "door-launch-"));
  writeStubs();
});
// #424: Windows holds directory handles briefly after child processes exit, and
// `root` accumulates ~42 sandboxes including deep (>260-char) trees. Synchronous
// `rmSync(..., { maxRetries: 20, retryDelay: 100 })` can linearly back off up to
// 21 s per entry while blocking the event loop past Vitest's 10 s default
// hookTimeout, and does not retry EBUSY on Windows Node 22.24.0. Retry
// asynchronously within a bounded deadline so transient teardown lag succeeds
// while a genuinely leaked handle still fails with the real filesystem error.
afterAll(async () => {
  if (!root) return;
  const deadline = Date.now() + 20_000;
  let lastError: unknown;
  while (true) {
    try {
      // maxRetries: 0 so each attempt fails fast on a locked entry and the outer
      // deadline loop owns all backoff without overshooting the hook timeout.
      await rm(root, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      lastError = error;
      if (Date.now() >= deadline) throw lastError;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}, 60_000);

describe("door launch against a stub harness", () => {
  it.each(DOORS)("%s-zero finds the harness on PATH and delivers hostile arguments unchanged", (door) => {
    const { env, out, home } = sandboxEnv(door);
    const run = spawnSync(process.execPath, [doorBin(door), "--", ...TRICKY], {
      cwd: home,
      env,
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(run.status, `${run.stderr}\n${run.stdout}`).toBe(0);
    const got = received(out);
    expect(got.name).toBe(door);
    expectRun(got.argv, TRICKY);
  }, 90_000);
});

/** Every file a launch writes is below the temporary folder, which is in the user's own folder on Windows. */
describe("door launch with an unusual user folder", () => {
  /** A folder below `home` whose path has `length` characters. */
  const deep = (home: string, length: number): string => {
    let path = home;
    while (path.length < length) path = join(path, "d".repeat(Math.max(1, Math.min(50, length - path.length - 1))));
    return path;
  };
  const FOLDERS: Record<string, (home: string) => string> = {
    "spaces, shell characters and non-ASCII letters": (home) => join(home, "Jos\u00e9 \u65e5\u672c & (x) 100% it's"),
    "session files past 260 characters": (home) => deep(home, 200),
    "a session folder past 260 characters": (home) => deep(home, 300),
  };
  describe.each(Object.entries(FOLDERS))("%s", (name, folder) => {
    it.each(DOORS)("%s-zero", (door) => {
      const { env, out, home } = sandboxEnv(door);
      const user = folder(home);
      const skill = join(user, "my skill");
      mkdirSync(skill, { recursive: true });
      writeFileSync(join(skill, "SKILL.md"), "---\nname: review\ndescription: review code\n---\nbody\n");
      writeFileSync(join(skill, `${"long".repeat(25)}.md`), "a reference");
      for (const token of [".codex/auth.json", ".grok/auth.json", ".hermes/auth.json", ".gemini/oauth_creds.json"]) {
        mkdirSync(dirname(join(user, token)), { recursive: true });
        writeFileSync(join(user, token), "{}");
      }
      const temp = join(user, "Temp");
      mkdirSync(temp);
      Object.assign(env, { HOME: user, USERPROFILE: user, TMPDIR: temp, TEMP: temp, TMP: temp });
      const low = ["--level", "low", "--skill", skill, ...(door === "agy" ? ["--isolate-home"] : [])];
      for (const args of [[], low]) {
        rmSync(out, { force: true });
        const run = spawnSync(process.execPath, [doorBin(door), ...args, "--", "hello"], { cwd: home, env, encoding: "utf8", timeout: 60_000 });
        if (process.platform === "win32" && name.startsWith("a session folder")) {
          // Node itself cannot make the folder there. The launch must stop, not run without a session.
          expect(run.status).toBe(1);
          expect(run.stderr).toContain("mkdtemp");
          expect(existsSync(out), "launched without a session").toBe(false);
          continue;
        }
        expect(run.status, `${run.stderr}\n${run.stdout}`).toBe(0);
        const got = received(out);
        expectRun(got.argv, ["hello"]);
        expect(got.sessions, "the session was not in that folder").toHaveLength(1);
        expect(readdirSync(temp).filter((name) => name.startsWith(`${door}-zero-`)), "session dir leaked").toEqual([]);
      }
    }, 120_000);
  });
});

// The door launcher install.ps1 writes is `<door>-zero.cmd` running
// `node "<bin>" %*`; these drive that shim from each Windows shell.
describe.skipIf(!IS_WINDOWS)("door launch from Windows shells (needs cmd.exe / PowerShell, win32 only)", () => {
  let doorDir: string;
  beforeAll(() => {
    doorDir = join(root, "door shims");
    mkdirSync(doorDir, { recursive: true });
    for (const door of DOORS) {
      writeFileSync(join(doorDir, `${door}-zero.cmd`), `@echo off\r\n"${process.execPath}" "${doorBin(door)}" %*`);
    }
  });

  it.each(DOORS)("cmd.exe: %s-zero.cmd", (door) => {
    const { env, out, home } = sandboxEnv(`cmd-${door}`, [doorDir]);
    const script = join(home, "run.cmd");
    // Inside a batch file a literal percent is written %%.
    writeFileSync(script, `@echo off\r\ncall ${door}-zero -- "two words" "a&b|c" "(paren)" "100%%%%"\r\nexit /b %ERRORLEVEL%\r\n`);
    const run = spawnSync("cmd.exe", ["/d", "/c", script], { cwd: home, env, encoding: "utf8", timeout: 60_000 });
    expect(run.status, `${run.stderr}\n${run.stdout}`).toBe(0);
    expectRun(received(out).argv, ["two words", "a&b|c", "(paren)", "100%"]);
  }, 90_000);

  describe.each(["powershell.exe", "pwsh.exe"])("%s", (shell) => {
    it.each(DOORS)("%s-zero.cmd", (door) => {
      const { env, out, home } = sandboxEnv(`${shell}-${door}`, [doorDir]);
      const script = join(home, "run.ps1");
      // Arguments containing spaces are what PowerShell quotes on the way into
      // a .cmd; a metacharacter in an unquoted argument is cmd.exe's to eat.
      writeFileSync(script, `${door}-zero -- 'two words' 'a & b | c' 'x (y) z'\r\nexit $LASTEXITCODE\r\n`);
      const run = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], {
        cwd: home,
        env,
        encoding: "utf8",
        timeout: 60_000,
      });
      expect(run.status, `${run.stderr}\n${run.stdout}`).toBe(0);
      expectRun(received(out).argv, ["two words", "a & b | c", "x (y) z"]);
    }, 90_000);
  });
});
