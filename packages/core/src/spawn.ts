// Harness discovery and invocation that works the same on every OS (#41).
//
// Node resolves a bare command name on Windows only to `.exe`. A CLI installed
// with npm is a `.cmd` shim there, so `spawn("claude")` fails with ENOENT while
// typing `claude` in a terminal works. This resolves the name over PATH and
// PATHEXT the way the shell does, and runs a batch shim through cmd.exe with
// every argument escaped. Elsewhere it is a pass-through.

import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";

export interface HarnessInvocation {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

export interface InvocationHost {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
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

// cmd.exe quoting, as established by cross-spawn (MIT) and
// https://qntm.org/cmd: quote for the program's own argv parser, then
// caret-escape for cmd. A batch shim forwards `%*`, which cmd parses a second
// time, so shim arguments are escaped twice.
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

function escapeShimArgument(value: string): string {
  const quoted = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`;
  return quoted.replace(CMD_META, "^$1").replace(CMD_META, "^$1");
}

/**
 * What to hand `spawn` so that `command args...` runs as it would from a
 * terminal. A command that is not found is returned as given, so callers keep
 * their ENOENT handling.
 */
export function harnessInvocation(command: string, args: string[], host: InvocationHost = {}): HarnessInvocation {
  const platform = host.platform ?? process.platform;
  if (platform !== "win32") return { command, args };
  const env = host.env ?? process.env;
  const found = findOnWindowsPath(command, env, host.exists ?? existsSync);
  if (!found) return { command, args };
  if (!/\.(cmd|bat)$/i.test(found)) return { command: found, args };
  if (args.some((a) => /[\r\n]/.test(a))) {
    throw new Error(
      `${command} is a ${win32.extname(found)} shim on this system and cmd.exe cannot carry a line break in an argument`,
    );
  }
  const line = [win32.normalize(found).replace(CMD_META, "^$1"), ...args.map(escapeShimArgument)].join(" ");
  return {
    command: envValue(env, "COMSPEC") || "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    windowsVerbatimArguments: true,
  };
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
  return spawnSync(call.command, call.args, {
    ...options,
    windowsVerbatimArguments: call.windowsVerbatimArguments,
  });
}
