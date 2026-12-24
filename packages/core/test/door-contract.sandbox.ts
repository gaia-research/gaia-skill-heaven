// Sandbox for the door contract (#33): throwaway HOME, config dirs and TMPDIR,
// plus a recording stub per harness on PATH. Nothing here touches a real home.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { DOORS, type DoorSpec } from "./door-contract.doors.js";

const exec = promisify(execFile);
export const WINDOWS = process.platform === "win32";
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const SKILL_FIXTURE = join(REPO, "packages/core/test/fixtures/impeccable-skill");
export const doorBin = (door: DoorSpec): string => join(REPO, "packages", door.id, "bin", `${door.id}.mjs`);

// ---------------------------------------------------------------------------
// Sandbox: temp HOME + config dirs + TMPDIR + a recording stub per harness.
// ---------------------------------------------------------------------------

export interface Sandbox {
  root: string;
  home: string;
  tmp: string;
  stubs: string;
  records: string;
  env: NodeJS.ProcessEnv;
}

export const HOME_SEED: Record<string, string> = {
  ".claude/settings.json": '{"permissions":{"defaultMode":"default"}}\n',
  ".claude/skills/seed/SKILL.md": "---\nname: seed\ndescription: seed\n---\n",
  ".pi/agent/settings.json": "{}\n",
  ".codex/auth.json": '{"token":"fixture"}\n',
  ".codex/config.toml": "# fixture\n",
  ".grok/auth.json": '{"token":"fixture"}\n',
  ".hermes/config.yaml": "# fixture\n",
  ".gemini/settings.json": "{}\n",
  ".config/agy/settings.json": "{}\n",
};

/** Git for Windows' bash, which Claude Code and Grok can both run commands in. */
function gitBash(): string {
  const git = (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, "git.exe")).find((path) => existsSync(path));
  const found = [git && join(dirname(git), "..", "bin", "bash.exe"), join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe")];
  const bash = found.find((path) => path && existsSync(path));
  if (!bash) throw new Error("the door contract needs Git for Windows (bin\\bash.exe)");
  return bash;
}

/** The sh to run a POSIX command line with. */
export const posixShell = (): string => (WINDOWS ? gitBash() : "sh");

/** What a Windows program needs to start at all; everything else in the sandbox's env is ours. */
const windowsEnv = (tmp: string): NodeJS.ProcessEnv => ({
  SystemRoot: process.env.SystemRoot,
  ComSpec: process.env.ComSpec,
  PATHEXT: process.env.PATHEXT,
  TEMP: tmp,
  TMP: tmp,
  STUB_BASH: gitBash(),
});

/** The stub as npm installs a CLI on Windows: a `.cmd` file that starts a script with node. */
function writeWindowsStub(stubs: string, records: string, door: DoorSpec): void {
  const args = JSON.stringify([door.harness, records, door.manifestEnv ?? "-"]);
  const stub = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "door-contract.stub.mjs")).href;
  writeFileSync(join(stubs, `${door.harness}.mjs`), `process.argv.splice(2, 0, ...${args});\nawait import(${JSON.stringify(stub)});\n`);
  writeFileSync(join(stubs, `${door.harness}.cmd`), `@ECHO off\r\nnode "%~dp0\\${door.harness}.mjs" %*\r\n`);
}

export function makeSandbox(): Sandbox {
  // The real path: Windows CI has an 8.3 name (RUNNER~1) in TEMP, and programs spell it out.
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "door-contract-")));
  const home = join(root, "home");
  const tmp = join(root, "tmp");
  const stubs = join(root, "stubs");
  const records = join(root, "records");
  for (const d of [home, tmp, stubs, records]) mkdirSync(d, { recursive: true });
  for (const [rel, body] of Object.entries(HOME_SEED)) {
    mkdirSync(dirname(join(home, rel)), { recursive: true });
    writeFileSync(join(home, rel), body);
  }
  // The stub records argv, a selection of env, the session temp listing (taken
  // while the "harness" runs, i.e. while the door's session dir must exist) and a
  // copy of any manifest the door pointed it at. STUB_* variables, which reach it
  // through the door's env passthrough, drive the failure and lifecycle cells.
  // It exits 0 unless told otherwise: no model, no auth.
  // On Windows door-contract.stub.mjs does the same.
  for (const d of DOORS) {
    if (WINDOWS) {
      writeWindowsStub(stubs, records, d);
      continue;
    }
    const manifestEnv = d.manifestEnv ?? "";
    const probe = ['if [ -n "$STUB_PROBE_FAIL" ]; then echo "stub discovery failure" >&2; exit 3; fi'];
    const script = [
      "#!/bin/sh",
      `R="${records}/${d.harness}"`,
      `echo "\${1:--}" >> "$R.invocations"`,
      // Door-internal discovery probes (codex app-server skills/list, grok inspect
      // --json) answer with an empty skill list and are not recorded as the launch.
      ...(d.harness === "codex"
        ? ['if [ "$1" = "app-server" ]; then', ...probe, 'while read -r line; do case "$line" in *skills/list*) break;; esac; done; echo \'{"id":2,"result":{"data":[{"skills":[]}]}}\'; exit 0; fi']
        : []),
      ...(d.harness === "grok" ? ['if [ "$1" = "inspect" ]; then', ...probe, 'echo \'{"skills":[]}\'; exit 0; fi'] : []),
      `echo "$@" > "$R.args"`,
      `env | sort > "$R.env"`,
      `ls "$TMPDIR" > "$R.tmplist"`,
      `if [ -n "${manifestEnv}" ]; then eval "M=\\$${manifestEnv}"; if [ -n "$M" ] && [ -f "$M" ]; then cp "$M" "$R.manifest"; fi; fi`,
      // Run the statusline exactly as the session settings declare it.
      'if [ -n "$STUB_STATUSLINE" ]; then',
      ...(d.statusline?.from === "grok-config"
        ? [`  C=$(sed -n "/^\\[ui.status_line\\]/,\\$ s/^command = '\\(.*\\)'\\$/\\1/p" "$GROK_HOME/config.toml")`]
        : [
            '  S=""; while [ $# -gt 0 ]; do if [ "$1" = "--settings" ]; then S="$2"; fi; shift; done',
            `  C=$("$STUB_NODE" -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).statusLine.command)' "$S")`,
          ]),
      `  printf %s "$STUB_STATUSLINE" | PATH="$(dirname "$STUB_NODE"):$PATH" sh -c "$C" > "$R.statusline"`,
      "fi",
      // Stay alive inside the session dir until released, leaving a sentinel.
      'if [ -n "$STUB_HOLD" ]; then',
      '  eval "H=\\$$STUB_SESSION_ENV"; if [ -f "$H" ]; then H=$(dirname "$H"); fi',
      '  : > "$H/sentinel-$STUB_HOLD"; printf %s "$H" > "$R.$STUB_HOLD.home"; : > "$R.$STUB_HOLD.ready"',
      '  n=0; while [ ! -f "$R.release" ] && [ $n -lt 600 ]; do sleep 0.1; n=$((n+1)); done',
      '  ls "$H" > "$R.$STUB_HOLD.peek"',
      "fi",
      // A harness that takes a moment to shut down when signalled, as real ones do.
      'if [ -n "$STUB_TERM" ]; then',
      // The trap only sets a flag, checked between short waits. macOS's bash 3.2 can lose
      // a signal just before a long `wait`, and a SIGINT as a foreground `sleep` ends.
      `  T=; trap 'T=1; echo x >> "$R.signals"' TERM INT HUP; : > "$R.ready"`,
      '  n=0; while [ -z "$T" ] && [ $n -lt 600 ]; do sleep 0.05 & wait $!; n=$((n+1)); done',
      '  if [ -n "$T" ]; then sleep 0.7; : > "$R.termed"; exit 0; fi',
      "fi",
      'if [ -n "$STUB_KILL_SELF" ]; then kill -KILL $$; fi',
      'exit "${STUB_EXIT:-0}"',
      "",
    ].join("\n");
    const p = join(stubs, d.harness);
    writeFileSync(p, script);
    chmodSync(p, 0o755);
  }
  const env: NodeJS.ProcessEnv = {
    ...(WINDOWS ? windowsEnv(tmp) : {}),
    PATH: `${stubs}${delimiter}${process.env.PATH ?? ""}`,
    HOME: home,
    USERPROFILE: home,
    TMPDIR: tmp,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(root, "cache"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    CODEX_HOME: join(home, ".codex"),
    LANG: "C",
  };
  return { root, home, tmp, stubs, records, env };
}

/** Deterministic content snapshot of a tree (relative path -> sha256 | "dir"). */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const rel = relative(dir, full);
      if (statSync(full).isDirectory()) {
        out[rel] = "dir";
        walk(full);
      } else out[rel] = createHash("sha256").update(readFileSync(full)).digest("hex");
    }
  };
  walk(dir);
  return out;
}

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

export async function runDoor(sb: Sandbox, door: DoorSpec, args: string[], extraEnv: NodeJS.ProcessEnv = {}, bin = doorBin(door)): Promise<Run> {
  try {
    const r = await exec(process.execPath, [bin, ...args], {
      env: { ...sb.env, ...extraEnv },
      cwd: sb.root,
      encoding: "utf8",
      timeout: 60_000,
    });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    return { code: typeof err.code === "number" ? err.code : 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

export const sessionDirs = (sb: Sandbox, door: DoorSpec): string[] =>
  readdirSync(sb.tmp).filter((n) => n.startsWith(`${door.id}-`));
