// Harness discovery and invocation that works the same on every OS (#41).
//
// Node resolves a bare command name on Windows only to `.exe`. A CLI installed
// with npm is a `.cmd` shim there, so `spawn("claude")` fails with ENOENT while
// typing `claude` in a terminal works. This resolves the name over PATH and
// PATHEXT the way the shell does. A shim is never executed: it is read to find
// the program it starts, and that program is started directly. So no argument
// ever reaches cmd.exe, whose quoting rules differ from every other program's.
// Elsewhere it is a pass-through.

import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { win32 } from "node:path";

export interface HarnessInvocation {
  command: string;
  args: string[];
}

export interface InvocationHost {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  read?: (path: string) => string;
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** PATH x PATHEXT lookup. The current directory is deliberately not searched. */
function findOnWindowsPath(command: string, env: NodeJS.ProcessEnv, exists: (p: string) => boolean): string | undefined {
  const extensions = (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const names = win32.extname(command) ? [command] : extensions.map((ext) => `${command}${ext.toLowerCase()}`);
  const dirs = /[\\/]/.test(command)
    ? [""]
    : (envValue(env, "PATH") ?? "").split(";").map((d) => d.replace(/^"(.*)"$/, "$1")).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = dir ? win32.join(dir, name) : name;
      if (exists(candidate)) return candidate;
    }
  }
  return undefined;
}

/** What a command shim starts, or undefined when it is not a shim this understands. */
export interface ShimTarget {
  /** true: a script for node. false: a program of its own. */
  node: boolean;
  nodeArgs: string[];
  /** relative to the shim's directory */
  target: string;
}

/** Every line, trimmed, that the shim generators write besides the one that starts the program. */
const SHIM_LINES =
  /^(?:|@?echo off|goto start|:find_dp0|:start|@?setlocal|endlocal|call :find_dp0|set dp0=%~dp0|exit \/b(?: %errorlevel%)?|@?if exist "[^"]*" \(|@if not defined node_path \(|\) else \(|\)|set "_prog=[^"]*"|@?set pathext=%pathext:;\.js;=;%|@set "?node_path=[^"]*"?)$/i;
const NPM_PREFIX = "endlocal & goto #_undefined_# 2>nul || title %comspec% & ";

/**
 * Reads the `.cmd` that npm, pnpm and yarn generate for an installed command.
 * Its last command line is `[program [args]] "<shim dir>\\<target>" %*`. Anything
 * else is refused, not guessed: another interpreter, variables set by the
 * shebang, any line a generator does not write. pnpm's NODE_PATH fallback is not carried over.
 */
export function parseCommandShim(text: string): ShimTarget | undefined {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const starts = lines.filter((line) => line.endsWith("%*"));
  if (!lines.every((line) => line.endsWith("%*") || SHIM_LINES.test(line))) return undefined;
  // Two when the shim asks whether node.exe is beside it: same target, so the last one will do.
  let last = starts.at(-1)?.slice(0, -2).trim();
  if (last?.toLowerCase().startsWith(NPM_PREFIX)) {
    last = last.slice(NPM_PREFIX.length).replace(/^set PATHEXT=%PATHEXT:;\.JS;=;% & /, "");
  }
  if (!last?.endsWith('"')) return undefined;
  const open = last.lastIndexOf('"', last.length - 2);
  if (open < 0) return undefined;
  const path = last.slice(open + 1, -1);
  const dir = ["%dp0%\\", "%~dp0\\"].find((prefix) => path.startsWith(prefix));
  if (!dir) return undefined;
  const target = path.slice(dir.length);
  if (!target || target.includes("%")) return undefined;
  const [program = "", ...nodeArgs] = last.slice(0, open).trim().replace(/^@/, "").split(/\s+/);
  if (!program) return /\.exe$/i.test(target) ? { node: false, nodeArgs: [], target } : undefined;
  const node = program === "node" || (program === '"%_prog%"' && lines.includes('SET "_prog=node"'));
  if (!node || nodeArgs.some((arg) => !/^-[\w=.,:/-]+$/.test(arg))) return undefined;
  return { node: true, nodeArgs, target };
}

/**
 * What to hand `spawn` so that `command args...` runs as it would from a
 * terminal. A command that is not found is returned as given, so callers keep
 * their ENOENT handling. Throws for a batch file it cannot see through.
 */
export function harnessInvocation(command: string, args: string[], host: InvocationHost = {}): HarnessInvocation {
  const platform = host.platform ?? process.platform;
  if (platform !== "win32") return { command, args };
  const env = host.env ?? process.env;
  const exists = host.exists ?? existsSync;
  const found = findOnWindowsPath(command, env, exists);
  if (!found) return { command, args };
  if (!/\.(cmd|bat)$/i.test(found)) return { command: found, args };
  const dir = win32.dirname(found);
  const shim = parseCommandShim((host.read ?? ((path) => readFileSync(path, "utf-8")))(found));
  if (!shim) {
    throw new Error(
      `${found} is a batch file, not a command installed by npm, pnpm or yarn, so it cannot be started safely. ` +
        `Install ${command} with npm or with its own Windows installer`,
    );
  }
  const target = win32.join(dir, shim.target);
  if (!shim.node) return { command: target, args };
  const beside = win32.join(dir, "node.exe");
  const node = exists(beside) ? beside : (findOnWindowsPath("node.exe", env, exists) ?? process.execPath);
  return { command: node, args: [...shim.nodeArgs, target, ...args] };
}

/** `spawnSync` for a harness found on the user's PATH. */
export function spawnHarnessSync(
  command: string,
  args: string[],
  options: SpawnSyncOptions = {},
): SpawnSyncReturns<string | Buffer> {
  let call: HarnessInvocation;
  try {
    call = harnessInvocation(command, args, { env: options.env ?? process.env });
  } catch (error) {
    return { pid: 0, output: [], stdout: "", stderr: "", status: null, signal: null, error: error as Error };
  }
  return spawnSync(call.command, call.args, options);
}
