// exec() semantics (M2 plan §4): materialize the fsPlan inside a disposable
// mkdtemp dir, substitute "$SESSION", spawn (interactive → inherited stdio;
// headless → capture stdout), delete the temp dir unless --keep-temp.
// Crash-safe by construction (AT-H2): the only writes are inside the tmp dir.
// Ctrl-C, SIGTERM or a closed terminal also delete it (#344).

import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync, type Stats } from "node:fs";
import { constants, homedir, tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import type { CompileResult, FsOp } from "./compile.js";
import { holdSignals, type Steps } from "./signals.js";
import { prepareHarness, spawnHarnessSync } from "./spawn.js";

export interface ExecResult {
  status: number;
  stdout: string | null; // null in interactive mode (inherited stdio)
  wallClockMs: number;
  sessionDir: string;
  keptTemp: boolean;
  /** A signal reached the driver or ended the harness: `status` is 128 + its number, and the run is not a result. */
  interrupted: boolean;
}

const subst = (p: string, session: string) =>
  p.replaceAll("$SESSION", session).replaceAll("$HOME", homedir());

/** Put the session dir into a plan's path. The placeholder counts only as the first part: `$SESSION`
 * further on is the real name of someone's folder, and so is `$HOME` below (#375). */
export const sessionPath = (path: string, session: string): string => path.replace(/^\$SESSION(?=[\\/]|$)/, () => session);

const planPath = (path: string, session: string): string => sessionPath(path, session).replace(/^\$HOME(?=[\\/]|$)/, () => homedir());

/** The most one copied folder may take, about 60 times the largest one in this repository (3.3 MB).
 * Each file and folder counts as at least 4 KB, so empty ones cannot go on for ever either. */
const COPY_LIMIT_MB = 200;
const SMALLEST_ENTRY = 4096;

const isIn = (path: string, folder: string): boolean => (path + sep).startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** What a path leads to; undefined for a link that leads nowhere or round in a circle. */
function target(path: string): Stats | undefined {
  try {
    return statSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ELOOP") return undefined;
    throw error;
  }
}

/**
 * Copy a folder as real files that this session owns (#375). A link is replaced by what it points
 * to, so nothing written into the copy later can reach the original, and a read-only original
 * gives a writable copy. Left out: links that lead nowhere, and any folder that contains the copy
 * itself or a folder being copied, which would never end. `copy` is for the inner calls.
 *
 * Not `cpSync`: on Windows it ends Node 22.24.0 without a word when the folder's path has a letter
 * outside ASCII, such as an accented user name (#41).
 */
function copyReal(from: string, to: string, parents: string[] = [], copy = { from, to: "", left: COPY_LIMIT_MB * 1024 * 1024 }): void {
  mkdirSync(to, { recursive: true });
  // `.native` gives a folder one spelling on Windows, where the temp folder often has a short name.
  copy.to ||= realpathSync.native(to);
  const real = realpathSync.native(from);
  const open = [...parents, real];
  for (const name of readdirSync(real)) {
    const source = join(real, name);
    const stat = target(source);
    if (!stat?.isDirectory() && !stat?.isFile()) continue;
    if (stat.isDirectory()) {
      const folder = realpathSync.native(source);
      if ([copy.to, ...open].some((path) => isIn(path, folder))) continue;
    }
    copy.left -= Math.max(stat.isFile() ? stat.size : 0, SMALLEST_ENTRY);
    if (copy.left < 0) {
      throw new Error(`${copy.from} is too large to copy into the session: the limit is ${COPY_LIMIT_MB} MB, with links counted as what they point to and every file and folder as at least 4 KB`);
    }
    if (stat.isDirectory()) copyReal(source, join(to, name), open, copy);
    else {
      copyFileSync(source, join(to, name));
      chmodSync(join(to, name), (stat.mode & 0o777) | 0o600);
    }
  }
}

export function materialize(fsPlan: FsOp[], session: string): void {
  for (const op of fsPlan) {
    if (op.kind === "write") {
      const path = planPath(op.path, session);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, op.contents);
    } else if (op.kind === "copyDir") {
      copyReal(planPath(op.from, session), planPath(op.to, session));
    } else {
      const from = planPath(op.from, session);
      if (existsSync(from)) {
        const to = planPath(op.to, session);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
      }
    }
  }
}

/** Steps for `runSteps`, which lets node deliver a signal at each yield. */
export function* execSteps(compiled: CompileResult, opts: { keepTemp?: boolean } = {}): Steps<ExecResult> {
  if (compiled.execSupport !== "exec") {
    throw new Error(
      `${compiled.command}: compiled as a recipe (cells not verified for live exec) — use --print`,
    );
  }
  const signals = holdSignals();
  const session = mkdtempSync(join(tmpdir(), "hh-heaven-"));
  const interrupted = (status: number, wallClockMs: number): ExecResult => ({
    status,
    stdout: null,
    wallClockMs,
    sessionDir: session,
    keptTemp: !!opts.keepTemp,
    interrupted: true,
  });
  try {
    materialize(compiled.fsPlan, session);
    const argv = compiled.argv.map((a) => subst(a, session));
    const env = { ...process.env };
    for (const [k, v] of Object.entries(compiled.env)) env[k] = subst(v, session);

    const headless = compiled.argv.includes("-p");
    const launch = prepareHarness(compiled.command, argv, {
      env,
      stdio: headless ? ["ignore", "pipe", "inherit"] : "inherit",
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
    });
    yield;
    const early = signals.caught();
    if (early !== null) return interrupted(early, 0);
    const t0 = Date.now();
    const res = (yield launch)!;
    const wallClockMs = Date.now() - t0;
    // The output may be partial, whoever got the signal (an out-of-memory kill hits
    // only the harness), so it is never recorded. With `error` set, node itself
    // stopped the harness, and that error is thrown below.
    yield;
    const late = signals.caught() ?? (res.signal && !res.error ? 128 + constants.signals[res.signal] : null);
    if (late !== null) return interrupted(late, wallClockMs);
    if (res.error) throw res.error;
    return {
      status: res.status ?? 1,
      stdout: headless ? (res.stdout as string) : null,
      wallClockMs,
      sessionDir: session,
      keptTemp: !!opts.keepTemp,
      interrupted: false,
    };
  } finally {
    if (!opts.keepTemp) rmSync(session, { recursive: true, force: true });
    signals.release();
  }
}

export function harnessVersion(command: string): string {
  const res = spawnHarnessSync(command, ["--version"], { encoding: "utf-8" });
  return String(res.stdout || res.stderr || "unknown").trim().split("\n")[0];
}
