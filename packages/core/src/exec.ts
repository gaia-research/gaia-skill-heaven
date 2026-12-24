// exec() semantics (M2 plan §4): materialize the fsPlan inside a disposable
// mkdtemp dir, substitute "$SESSION", spawn (interactive → inherited stdio;
// headless → capture stdout), delete the temp dir unless --keep-temp.
// Crash-safe by construction (AT-H2): the only writes are inside the tmp dir.
// Ctrl-C, SIGTERM or a closed terminal also delete it (#344).

import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { constants, homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

export function materialize(fsPlan: FsOp[], session: string): void {
  for (const op of fsPlan) {
    if (op.kind === "write") {
      const path = subst(op.path, session);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, op.contents);
    } else if (op.kind === "copyDir") {
      cpSync(subst(op.from, session), subst(op.to, session), { recursive: true });
    } else {
      const from = subst(op.from, session);
      if (existsSync(from)) {
        const to = subst(op.to, session);
        mkdirSync(dirname(to), { recursive: true });
        cpSync(from, to);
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
