// Post-run process sweep. Killing the harness's process group is not enough:
// the agent's Bash tool starts children in their own process group, and a
// daemonizing child reparents to launchd. Before the receipt is written the
// launcher enumerates every process of this user that carries a mark of THIS
// trial, kills confirmed trial processes, and sweeps again. Any confirmed
// survivor, ambiguous reference to the trial, or (when confined / on macOS)
// enumeration error makes the launch invalid (check `no-surviving-processes`).
//
// Confirmed marks (safe to SIGKILL):
//   sandbox-profile  the process runs under THIS trial's Seatbelt profile:
//                    sandbox_check says it is sandboxed, that its sandbox
//                    allows writing the trial dir and denies listing the
//                    trial root (an app sandbox that can write the trial,
//                    e.g. via $TMPDIR, can read its parent too).
//                    A process cannot leave its sandbox, so this follows
//                    every descendant, daemonized or not, whatever its env.
//   env-marker       the environment carries CZB_TRIAL_ID=<trial id> (ps -E;
//                    macOS hides the environment of platform binaries)
//   child-lineage    ppid chain reaches a confirmed (sandbox-profile or
//                    env-marker) trial process
//
// Ambiguous marks (NEVER SIGKILLed — could be an operator's editor, shell,
// or monitor inspecting the trial; reported in `ambiguous` and fail-closed):
//   trial-path       argv or environment names a path inside the trial dir
//   open-file        cwd or an open file is inside the trial dir (lsof)
//
// Residual (disclosed): with confinement on, none known (the sandbox mark
// does not depend on anything the process controls). Unconfined
// (confinement: disclosed-none), a process that clears its environment,
// leaves the trial cwd, closes every trial file and carries no trial path in
// argv is not enumerated.

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { PY } from "./selftest.js";

export type SweepMatchKind = "sandbox-profile" | "env-marker" | "child-lineage" | "trial-path" | "open-file";

export interface SweptProcess {
  pid: number;
  exe: string;
  matchedBy: SweepMatchKind[];
}

export interface ProcessSweep {
  method: string[];
  rounds: number;
  found: SweptProcess[];
  killed: number[];
  survivors: SweptProcess[];
  ambiguous: SweptProcess[];
  enumerationErrors: string[];
  residual: string;
}

export const SWEEP_RESIDUAL_CONFINED =
  "enumeration by sandbox identity needs the launcher's python3 (ctypes sandbox_check); without it only env/argv/lsof marks are used";
export const SWEEP_RESIDUAL_UNCONFINED =
  "unconfined: a process that clears its environment, moves its cwd out of the trial, closes every trial file and carries no trial path in argv is not enumerated";

/** True only when the process carries strong evidence of belonging to this
 * trial (`sandbox-profile`, `env-marker`, or `child-lineage`). Processes matched
 * only by `trial-path` / `open-file` may be an operator's editor, shell, or
 * monitoring tool and must never be SIGKILLed. */
export function isConfirmedTrialProcess(p: SweptProcess): boolean {
  return p.matchedBy.some((m) => m === "sandbox-profile" || m === "env-marker" || m === "child-lineage");
}

/** PIDs of this launcher and every ancestor up to PID 1. Never marked or killed. */
export function launcherAncestors(ppids?: Map<number, number>): Set<number> {
  const ancestors = new Set<number>([process.pid]);
  if (process.ppid > 1) ancestors.add(process.ppid);
  let map = ppids;
  if (!map || map.size === 0) {
    map = new Map<number, number>();
    const r = spawnSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status === 0 && r.stdout) {
      for (const line of r.stdout.split("\n")) {
        const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
        if (m) map.set(Number(m[1]), Number(m[2]));
      }
    }
  }
  let cur = process.ppid;
  const seen = new Set<number>([process.pid]);
  while (cur > 1 && !seen.has(cur)) {
    seen.add(cur);
    ancestors.add(cur);
    const next = map.get(cur);
    if (!next || next <= 1) break;
    cur = next;
  }
  return ancestors;
}

// sandbox_check(pid, NULL, 0): sandboxed at all? sandbox_check(pid,
// "file-write-data", SANDBOX_FILTER_PATH|NO_REPORT, path) == 0: its profile
// allows writing `path`. On Apple arm64 the variadic path is read from the
// stack, so five dummy register arguments push it there.
const SANDBOX_ID_SCRIPT = String.raw`
import ctypes,errno,os,platform,sys
L_any=ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
L_pc=ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
any_=L_any.sandbox_check; any_.argtypes=[ctypes.c_int,ctypes.c_void_p,ctypes.c_int]; any_.restype=ctypes.c_int
pc=L_pc.sandbox_check; pc.restype=ctypes.c_int
arm=platform.machine()=="arm64"
pc.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int]+([ctypes.c_long]*5 if arm else [])+[ctypes.c_char_p]
pad=[0]*5 if arm else []
path=sys.argv[1].encode(); parent=sys.argv[2].encode()
me=os.getpid()
errors=0
for line in sys.stdin:
  try: pid=int(line)
  except ValueError: continue
  if pid<=1 or pid==me: continue
  ctypes.set_errno(0)
  is_sb=any_(pid,None,0)
  err=ctypes.get_errno()
  if is_sb==-1:
    # Only ESRCH means the process exited between ps and sandbox_check; all other errors (incl. errno 0) fail closed.
    if err!=errno.ESRCH:
      errors+=1
      sys.stderr.write(f"sandbox_check(any) failed for pid {pid}: errno={err}\n")
    continue
  if is_sb!=1: continue
  ctypes.set_errno(0)
  w_trial=pc(pid,b"file-write-data",1|0x40000000,*pad,path)
  err_w=ctypes.get_errno()
  if w_trial==-1:
    if err_w!=errno.ESRCH:
      errors+=1
      sys.stderr.write(f"sandbox_check(write) failed for pid {pid}: errno={err_w}\n")
    continue
  ctypes.set_errno(0)
  r_parent=pc(pid,b"file-read-data",1|0x40000000,*pad,parent)
  err_r=ctypes.get_errno()
  if r_parent==-1:
    if err_r!=errno.ESRCH:
      errors+=1
      sys.stderr.write(f"sandbox_check(read) failed for pid {pid}: errno={err_r}\n")
    continue
  # this profile: may write the trial dir, may NOT list the trial root (its
  # siblings); a broad app sandbox that can write the trial can also read its parent
  if w_trial==0 and r_parent!=0: print(pid)
if errors: sys.exit(2)
`;

function sandboxIdentified(trialDir: string, pids: number[], errors: string[]): number[] | null {
  let real: string;
  try {
    real = realpathSync(trialDir);
  } catch (e) {
    errors.push(`sandbox identity check could not resolve ${trialDir}: ${(e as Error).message}`);
    return null;
  }
  const py = existsSync(PY) ? PY : null;
  if (!py) {
    errors.push(`sandbox identity unavailable: ${PY} not found`);
    return null;
  }
  const r = spawnSync(py, ["-I", "-c", SANDBOX_ID_SCRIPT, real, dirname(real)], { input: pids.join("\n"), encoding: "utf-8", timeout: 30_000 });
  if (r.status !== 0) {
    errors.push(`sandbox identity check exited ${r.status}${r.stderr?.trim() ? `: ${r.stderr.trim()}` : ""}`);
    return null;
  }
  return r.stdout.split("\n").filter(Boolean).map(Number);
}

function prefixes(trialDir: string): string[] {
  const out = new Set<string>([`${trialDir}/`]);
  try {
    out.add(`${realpathSync(trialDir)}/`);
  } catch {
    /* trial dir gone */
  }
  return [...out];
}

export interface EnumerateHooks {
  runPsPlain?: () => { status: number | null; stdout: string };
  runPsEnv?: () => { status: number | null; stdout: string };
  runLsof?: (uid: number) => { status: number | null; stdout: string };
  runSandboxId?: (trialDir: string, pids: number[], errors: string[]) => number[] | null;
}

/** Isolate the appended environment portion of `ps -E` by removing the
 * plain `ps` argv prefix when both agree; if no plain `ps` baseline exists
 * for that pid (e.g. short-lived or ps race), treat undifferentiated output as
 * ambiguous rather than confirmed env. */
export function extractPsEnvTail(plainArgsByPid: Map<number, string>, pid: number, psECommandAndEnv: string): { argvText: string; envText: string | null } {
  const plain = plainArgsByPid.get(pid);
  if (plain === undefined) return { argvText: psECommandAndEnv, envText: null };
  if (psECommandAndEnv === plain) return { argvText: plain, envText: "" };
  if (psECommandAndEnv.startsWith(`${plain} `)) {
    return { argvText: plain, envText: psECommandAndEnv.slice(plain.length + 1) };
  }
  return { argvText: psECommandAndEnv, envText: null };
}

/** One enumeration pass. Never includes the launcher itself or its ancestors. */
export function enumerateTrialProcesses(trialDir: string, opaqueId: string, errors: string[] = [], confined = true, hooks?: EnumerateHooks): SweptProcess[] {
  const pre = prefixes(trialDir);
  const marker = `CZB_TRIAL_ID=${opaqueId}`;
  const exes = new Map<number, string>();
  const ppids = new Map<number, number>();
  const plainArgs = new Map<number, string>();
  const psHits: Array<{ pid: number; exe: string; by: SweepMatchKind }> = [];

  // Query plain argv first (without -E) so environment entries in ps -E can
  // be distinguished cleanly from an operator command carrying CZB_TRIAL_ID= in argv.
  const psPlain = hooks?.runPsPlain
    ? hooks.runPsPlain()
    : spawnSync("/bin/ps", ["-ww", "-x", "-o", "pid=,ppid=,command="], { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
  if (psPlain.status !== 0) errors.push(`ps plain exited ${psPlain.status}`);
  for (const line of (psPlain.stdout ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    plainArgs.set(Number(m[1]), m[3].trimEnd());
  }

  // ps -E appends each same-user process's environment to its command line.
  const ps = hooks?.runPsEnv
    ? hooks.runPsEnv()
    : spawnSync("/bin/ps", ["-E", "-ww", "-x", "-o", "pid=,ppid=,command="], { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
  if (ps.status !== 0) errors.push(`ps exited ${ps.status}`);
  for (const line of (ps.stdout ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S*)(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const ppid = Number(m[2]);
    const exe = basename(m[3]);
    ppids.set(pid, ppid);
    exes.set(pid, exe);
    const fullCmd = `${m[3]}${m[4]}`;
    const { envText } = extractPsEnvTail(plainArgs, pid, fullCmd);
    const hasMarkerIn = (text: string | null) => {
      if (!text) return false;
      const padded = ` ${text} `;
      return padded.includes(` ${marker} `);
    };
    if (hasMarkerIn(envText)) {
      psHits.push({ pid, exe, by: "env-marker" });
    } else if (hasMarkerIn(fullCmd)) {
      // Appeared in argv (or undifferentiated ps line) — do NOT treat as confirmed env-marker.
      psHits.push({ pid, exe, by: "trial-path" });
    }
    const rest = ` ${fullCmd} `;
    if (pre.some((p) => rest.includes(p) || rest.includes(p.slice(0, -1) + " "))) psHits.push({ pid, exe, by: "trial-path" });
  }

  const ancestors = launcherAncestors(ppids);
  const marks = new Map<number, SweptProcess>();
  const mark = (pid: number, exe: string, by: SweepMatchKind) => {
    if (!Number.isInteger(pid) || pid <= 1 || ancestors.has(pid)) return;
    const cur = marks.get(pid) ?? { pid, exe, matchedBy: [] };
    if (!cur.exe && exe) cur.exe = exe;
    if (!cur.matchedBy.includes(by)) cur.matchedBy.push(by);
    marks.set(pid, cur);
  };
  for (const h of psHits) mark(h.pid, h.exe, h.by);

  // Sandbox identity: every same-user process running under this trial's profile.
  if (confined) {
    const hits = hooks?.runSandboxId ? hooks.runSandboxId(trialDir, [...exes.keys()], errors) : sandboxIdentified(trialDir, [...exes.keys()], errors);
    for (const pid of hits ?? []) mark(pid, exes.get(pid) ?? "", "sandbox-profile");
  }

  // lsof: cwd and open files (names only). Nonzero exit is always an enumeration error even with partial stdout.
  const uid = process.getuid ? process.getuid() : null;
  if (uid !== null) {
    const lsof = hooks?.runLsof
      ? hooks.runLsof(uid)
      : spawnSync("/usr/sbin/lsof", ["-n", "-P", "-w", "-F", "pn", "-u", String(uid)], { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
    if (lsof.status !== 0) errors.push(`lsof exited ${lsof.status}`);
    let pid = 0;
    for (const line of (lsof.stdout ?? "").split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1));
      else if (line.startsWith("n") && pid) {
        const name = line.slice(1);
        if (pre.some((p) => name.startsWith(p) || name === p.slice(0, -1))) mark(pid, exes.get(pid) ?? "", "open-file");
      }
    }
  }

  // Propagate child lineage from confirmed (sandbox-profile / env-marker) processes.
  const confirmedRoots = new Set<number>();
  for (const p of marks.values()) {
    if (p.matchedBy.includes("sandbox-profile") || p.matchedBy.includes("env-marker")) confirmedRoots.add(p.pid);
  }
  if (confirmedRoots.size > 0) {
    for (const pid of ppids.keys()) {
      if (pid <= 1 || ancestors.has(pid) || confirmedRoots.has(pid)) continue;
      let cur = ppids.get(pid);
      const seen = new Set<number>([pid]);
      while (cur && cur > 1 && !ancestors.has(cur) && !seen.has(cur)) {
        if (confirmedRoots.has(cur)) {
          mark(pid, exes.get(pid) ?? "", "child-lineage");
          break;
        }
        seen.add(cur);
        cur = ppids.get(cur);
      }
    }
  }

  return [...marks.values()].sort((a, b) => a.pid - b.pid);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface SweepOptions {
  maxRounds?: number;
  confined?: boolean;
  /** test seam */
  enumerate?: (trialDir: string, opaqueId: string, errors: string[], confined: boolean) => SweptProcess[];
}

/** Sweep, SIGKILL confirmed trial matches only, re-sweep (bounded). Ambiguous
 * (`trial-path` / `open-file` only) matches are NEVER killed and are reported
 * separately in `ambiguous`. Confirmed survivors or ambiguous matches both make
 * `no-surviving-processes` fail closed. */
export async function sweepTrialProcesses(trialDir: string, opaqueId: string, opts: SweepOptions = {}): Promise<ProcessSweep> {
  const confined = opts.confined ?? true;
  const maxRounds = opts.maxRounds ?? 4;
  const enumerate = opts.enumerate ?? enumerateTrialProcesses;
  const ancestors = launcherAncestors();
  const errors: string[] = [];
  const found = new Map<number, SweptProcess>();
  const killed = new Set<number>();
  let rounds = 0;
  let lastConfirmed: SweptProcess[] = [];
  let lastAmbiguous: SweptProcess[] = [];
  const sample = () => {
    const all = enumerate(trialDir, opaqueId, errors, confined).filter((p) => p.pid > 1 && !ancestors.has(p.pid) && alive(p.pid));
    return {
      confirmed: all.filter(isConfirmedTrialProcess),
      ambiguous: all.filter((p) => !isConfirmedTrialProcess(p)),
    };
  };
  for (; rounds < maxRounds; ) {
    rounds++;
    const pass = sample();
    lastConfirmed = pass.confirmed;
    lastAmbiguous = pass.ambiguous;
    if (!lastConfirmed.length) break;
    for (const p of lastConfirmed) {
      found.set(p.pid, found.get(p.pid) ?? p);
      try {
        process.kill(p.pid, "SIGKILL");
        killed.add(p.pid);
      } catch {
        /* gone or not ours; the next pass decides */
      }
    }
    await pause(150);
  }
  if (lastConfirmed.length && rounds >= maxRounds) {
    const finalPass = sample();
    lastConfirmed = finalPass.confirmed;
    lastAmbiguous = finalPass.ambiguous;
  }
  return {
    method: [
      ...(confined ? ["sandbox_check: sandboxed, its profile allows writing this trial dir and denies listing the trial root (this trial's Seatbelt profile)"] : []),
      `ps -E: environment carries CZB_TRIAL_ID=<trial id> (not shown for platform binaries)`,
      "ps -E: argv or environment names a path inside the trial dir (ambiguous unless paired with a confirmed mark)",
      "lsof -u <uid>: cwd or an open file inside the trial dir (ambiguous unless paired with a confirmed mark)",
      "SIGKILL only confirmed trial matches (sandbox-profile, env-marker, child-lineage) and never launcher ancestors; ambiguous matches are reported without killing and fail closed",
    ],
    rounds,
    found: [...found.values()],
    killed: [...killed].sort((a, b) => a - b),
    survivors: lastConfirmed,
    ambiguous: lastAmbiguous,
    enumerationErrors: errors,
    residual: confined ? SWEEP_RESIDUAL_CONFINED : SWEEP_RESIDUAL_UNCONFINED,
  };
}
