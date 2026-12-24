// Harness discovery and invocation that works the same on every OS (#41).
//
// Node resolves a bare command name on Windows only to `.exe`. A CLI installed
// with npm is a `.cmd` shim there, so `spawn("claude")` fails with ENOENT while
// typing `claude` in a terminal works. This resolves the name over PATH and
// PATHEXT the way the shell does. A shim is never executed: it is read to find
// the program it starts, and that program is started directly. So no argument
// ever reaches cmd.exe, whose quoting rules differ from every other program's.
// Elsewhere it is a pass-through.

import { spawn, spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { win32 } from "node:path";
import { setRunningHarness, type HarnessLaunch, type HarnessResult } from "./signals.js";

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

/** PATH x PATHEXT lookup. The current directory is deliberately not searched, also not through a relative PATH entry. */
function findOnWindowsPath(command: string, env: NodeJS.ProcessEnv, exists: (p: string) => boolean): string | undefined {
  const extensions = (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const names = win32.extname(command) ? [command] : extensions.map((ext) => `${command}${ext.toLowerCase()}`);
  const dirs = /[\\/]/.test(command)
    ? [""]
    : (envValue(env, "PATH") ?? "").split(";").map((d) => d.replace(/^"(.*)"$/, "$1")).filter((d) => win32.isAbsolute(d));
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
  /** the node the shim names by absolute path, if it does */
  nodePath?: string;
}

/** Every line, trimmed, that the shim generators write besides the ones that start the program. */
const SHIM_LINES =
  /^(?:|@?echo off|goto start|:find_dp0|:start|@?setlocal|endlocal|call :find_dp0|set dp0=%~dp0|exit \/b(?: %errorlevel%)?|@?if exist "(?:%dp0%|%~dp0)\\node\.exe" \(|@if not defined node_path \(|\) else \(|\)|set "_prog=(?:node|%dp0%\\node\.exe)"|@?set pathext=%pathext:;\.js;=;%|@set "node_path=[^"]*"|@set node_path=[^"&|<>^]*)$/i;
/** npm puts this on the same line as the command. */
const NPM_PREFIX = /^endlocal & goto #_undefined_# 2>nul \|\| title %comspec% & (?:set pathext=%pathext:;\.js;=;% & )?/i;
/** `[node [flags]] "<shim dir>\<target>"`, where node is by name, beside the shim, or (pnpm) an absolute path. */
const START =
  /^@?(?:(node|"%_prog%"|"(?:%dp0%|%~dp0)\\node\.exe"|"[a-z]:\\(?:[^"%]*\\)?node(?:\.exe)?")((?:\s+-[\w=.,:/-]+)*)\s+)?"(?:%dp0%|%~dp0)\\([^"%]+)"$/i;

/**
 * Reads the `.cmd` that npm, pnpm and yarn generate for an installed command.
 * A shim may start the program from more than one line (is node.exe beside it?),
 * and those must agree. Anything else is refused, not guessed: another
 * interpreter, variables set by the shebang, any line a generator does not
 * write. pnpm's NODE_PATH fallback is not carried over.
 */
export function parseCommandShim(text: string): ShimTarget | undefined {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim());
  let shim: ShimTarget | undefined;
  for (const [index, line] of lines.entries()) {
    if (!line.endsWith("%*")) {
      if (!SHIM_LINES.test(line)) return undefined;
      // The end of npm's :find_dp0 subroutine; anywhere else it would end the shim early.
      if (/^exit \/b$/i.test(line) && !/^set dp0=/i.test(lines[index - 1] ?? "")) return undefined;
      continue;
    }
    const match = START.exec(line.slice(0, -2).trim().replace(NPM_PREFIX, ""));
    if (!match) return undefined;
    const [, program, flags = "", target = ""] = match;
    if (!program && !/\.(?:exe|cmd)$/i.test(target)) return undefined;
    const nodePath = /^"([a-z]:.*?)(?:\.exe)?"$/i.exec(program ?? "")?.[1];
    const next: ShimTarget = {
      node: program !== undefined,
      nodeArgs: flags.split(/\s+/).filter(Boolean),
      target,
      ...(nodePath ? { nodePath: `${nodePath}.exe` } : {}),
    };
    if (shim && JSON.stringify(shim) !== JSON.stringify(next)) return undefined;
    shim = next;
  }
  return shim;
}

/**
 * What to hand `spawn` so that `command args...` runs as it would from a
 * terminal. Throws ENOENT, as spawn would, for a command that is not on PATH:
 * given the bare name, Windows would go on to look for it in the current
 * directory. Also throws for a batch file it cannot see through; the error's
 * `batchFile` is that file.
 */
export function harnessInvocation(command: string, args: string[], host: InvocationHost = {}): HarnessInvocation {
  const platform = host.platform ?? process.platform;
  if (platform !== "win32") return { command, args };
  const env = host.env ?? process.env;
  const exists = host.exists ?? existsSync;
  const read = host.read ?? ((path: string) => readFileSync(path, "utf-8"));
  const found = findOnWindowsPath(command, env, exists);
  if (!found) throw Object.assign(new Error(`spawn ${command} ENOENT`), { code: "ENOENT" });
  if (!/\.(cmd|bat)$/i.test(found)) return { command: found, args };

  let file = found;
  let shim = parseCommandShim(read(file));
  // yarn 1 puts a shim on PATH that starts the package's own shim.
  if (shim && !shim.node && /\.cmd$/i.test(shim.target)) {
    file = win32.join(win32.dirname(file), shim.target);
    shim = exists(file) ? parseCommandShim(read(file)) : undefined;
    if (shim && !shim.node && /\.cmd$/i.test(shim.target)) shim = undefined;
  }
  if (!shim) {
    const why =
      `${found} is a batch file and the program it starts could not be determined, so it was not run. ` +
      `Install ${command} with its own Windows installer, or with npm, pnpm or yarn, and make sure that copy comes first on PATH`;
    throw Object.assign(new Error(why), { batchFile: found });
  }
  const dir = win32.dirname(file);
  const target = win32.join(dir, shim.target);
  if (!shim.node) return { command: target, args };
  const beside = win32.join(dir, "node.exe");
  const node = shim.nodePath ?? (exists(beside) ? beside : (findOnWindowsPath("node.exe", env, exists) ?? process.execPath));
  return { command: node, args: [...shim.nodeArgs, target, ...args] };
}

/**
 * Finds the harness on the user's PATH and returns the call that starts it. The
 * lookup is separate so a caller can check for a signal between the two: on Windows
 * it reads the disk, and a signal during it should still stop the launch.
 */
export function prepareHarness(
  command: string,
  args: string[],
  options: SpawnSyncOptions = {},
): HarnessLaunch {
  let call: HarnessInvocation;
  try {
    call = harnessInvocation(command, args, { env: options.env ?? process.env });
  } catch (error) {
    const failed = notStarted(error as Error);
    return Object.assign(() => failed, { run: async () => failed });
  }
  return Object.assign(() => spawnSync(call.command, call.args, options), { run: () => runHarness(call, options) });
}

const notStarted = (error: Error): HarnessResult => ({ pid: 0, output: [], stdout: "", stderr: "", status: null, signal: null, error });

/** `spawnSync` for the options a launch uses (stdio, env, encoding, maxBuffer), without blocking. */
function runHarness(call: HarnessInvocation, options: SpawnSyncOptions): Promise<HarnessResult> {
  return new Promise((resolve) => {
    const { encoding, maxBuffer = 1024 * 1024, ...rest } = options;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(call.command, call.args, rest);
    } catch (error) {
      resolve(notStarted(error as Error));
      return;
    }
    setRunningHarness(child);
    let failure: Error | undefined;
    const collect = (stream: NodeJS.ReadableStream | null): (() => string | Buffer) => {
      const chunks: Buffer[] = [];
      let size = 0;
      stream?.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= maxBuffer) chunks.push(chunk);
        else if (!failure) {
          failure = Object.assign(new Error(`${call.command} wrote more than ${maxBuffer} bytes (ENOBUFS)`), { code: "ENOBUFS" });
          child.kill("SIGTERM");
        }
      });
      return () => {
        const all = Buffer.concat(chunks);
        return encoding && encoding !== "buffer" ? all.toString(encoding) : all;
      };
    };
    const stdout = collect(child.stdout);
    const stderr = collect(child.stderr);
    const finish = (status: number | null, signal: NodeJS.Signals | null): void => {
      setRunningHarness(null);
      const [out, err] = [stdout(), stderr()];
      resolve({ pid: child.pid ?? 0, output: [null, out, err], stdout: out, stderr: err, status, signal, ...(failure ? { error: failure } : {}) });
    };
    child.on("error", (error) => {
      // After a start, "error" means a signal could not be sent; the run goes on.
      if (child.pid !== undefined) return;
      failure = error;
      finish(null, null);
    });
    child.on("close", (status, signal) => {
      if (child.pid !== undefined) finish(status, signal);
    });
  });
}

/** `spawnSync` for a harness found on the user's PATH. */
export function spawnHarnessSync(
  command: string,
  args: string[],
  options: SpawnSyncOptions = {},
): SpawnSyncReturns<string | Buffer> {
  return prepareHarness(command, args, options)();
}
