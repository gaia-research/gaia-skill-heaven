// Post-run process sweep. Killing the harness's process group is not enough:
// the agent's Bash tool starts children in their own process group, and a
// daemonizing child reparents to launchd. Before the receipt is written the
// launcher enumerates every process of this user that carries a mark of THIS
// trial, kills it, and sweeps again. Anything still alive makes the launch
// invalid (check `no-surviving-processes`).
//
// Marks (any one is enough):
//   sandbox-profile  the process runs under THIS trial's Seatbelt profile:
//                    sandbox_check says it is sandboxed, that its sandbox
//                    allows writing the trial dir and denies listing the
//                    trial root (an app sandbox that can write the trial,
//                    e.g. via $TMPDIR, can read its parent too).
//                    A process cannot leave its sandbox, so this follows
//                    every descendant, daemonized or not, whatever its env.
//   env-marker       the environment carries CZB_TRIAL_ID=<trial id> (ps -E;
//                    macOS hides the environment of platform binaries)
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

export interface SweptProcess {
  pid: number;
  exe: string;
  matchedBy: ("sandbox-profile" | "env-marker" | "trial-path" | "open-file")[];
}

export interface ProcessSweep {
  method: string[];
  rounds: number;
  found: SweptProcess[];
  killed: number[];
  survivors: SweptProcess[];
  enumerationErrors: string[];
  residual: string;
}

export const SWEEP_RESIDUAL_CONFINED =
  "enumeration by sandbox identity needs the launcher's python3 (ctypes sandbox_check); without it only env/argv/lsof marks are used";
export const SWEEP_RESIDUAL_UNCONFINED =
  "unconfined: a process that clears its environment, moves its cwd out of the trial, closes every trial file and carries no trial path in argv is not enumerated";

// sandbox_check(pid, NULL, 0): sandboxed at all? sandbox_check(pid,
// "file-write-data", SANDBOX_FILTER_PATH|NO_REPORT, path) == 0: its profile
// allows writing `path`. On Apple arm64 the variadic path is read from the
// stack, so five dummy register arguments push it there.
const SANDBOX_ID_SCRIPT = String.raw`
import ctypes,os,platform,sys
L=ctypes.CDLL("/usr/lib/libSystem.B.dylib")
any_=L.sandbox_check; any_.argtypes=[ctypes.c_int,ctypes.c_void_p,ctypes.c_int]; any_.restype=ctypes.c_int
pc=ctypes.CDLL("/usr/lib/libSystem.B.dylib").sandbox_check; pc.restype=ctypes.c_int
arm=platform.machine()=="arm64"
pc.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int]+([ctypes.c_long]*5 if arm else [])+[ctypes.c_char_p]
pad=[0]*5 if arm else []
path=sys.argv[1].encode(); parent=sys.argv[2].encode()
me=os.getpid()
for line in sys.stdin:
  try: pid=int(line)
  except ValueError: continue
  if pid<=1 or pid==me: continue
  if any_(pid,None,0)!=1: continue
  # this profile: may write the trial dir, may NOT list the trial root (its
  # siblings); a broad app sandbox that can write the trial can also read its parent
  if pc(pid,b"file-write-data",1|0x40000000,*pad,path)==0 and pc(pid,b"file-read-data",1|0x40000000,*pad,parent)!=0: print(pid)
`;

function sandboxIdentified(trialDir: string, pids: number[], errors: string[]): number[] | null {
  let real: string;
  try {
    real = realpathSync(trialDir);
  } catch {
    return null;
  }
  const py = existsSync(PY) ? PY : null;
  if (!py) {
    errors.push(`sandbox identity unavailable: ${PY} not found`);
    return null;
  }
  const r = spawnSync(py, ["-I", "-c", SANDBOX_ID_SCRIPT, real, dirname(real)], { input: pids.join("\n"), encoding: "utf-8", timeout: 30_000 });
  if (r.status !== 0) {
    errors.push(`sandbox identity check exited ${r.status}`);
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

/** One enumeration pass. Never includes the launcher itself. */
export function enumerateTrialProcesses(trialDir: string, opaqueId: string, errors: string[] = [], confined = true): SweptProcess[] {
  const marks = new Map<number, SweptProcess>();
  const mark = (pid: number, exe: string, by: SweptProcess["matchedBy"][number]) => {
    if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return;
    const cur = marks.get(pid) ?? { pid, exe, matchedBy: [] };
    if (!cur.exe && exe) cur.exe = exe;
    if (!cur.matchedBy.includes(by)) cur.matchedBy.push(by);
    marks.set(pid, cur);
  };
  const pre = prefixes(trialDir);
  const marker = `CZB_TRIAL_ID=${opaqueId}`;
  const exes = new Map<number, string>();

  // ps -E appends each same-user process's environment to its command line.
  const ps = spawnSync("/bin/ps", ["-E", "-ww", "-x", "-o", "pid=,command="], { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
  if (ps.status !== 0) errors.push(`ps exited ${ps.status}`);
  for (const line of (ps.stdout ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\S*)(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const exe = basename(m[2]);
    exes.set(pid, exe);
    const rest = ` ${m[2]}${m[3]} `;
    if (rest.includes(` ${marker} `) || rest.endsWith(` ${marker}`)) mark(pid, exe, "env-marker");
    if (pre.some((p) => rest.includes(p) || rest.includes(p.slice(0, -1) + " "))) mark(pid, exe, "trial-path");
  }

  // Sandbox identity: every same-user process running under this trial's profile.
  if (confined) {
    const hits = sandboxIdentified(trialDir, [...exes.keys()], errors);
    for (const pid of hits ?? []) mark(pid, exes.get(pid) ?? "", "sandbox-profile");
  }

  // lsof: cwd and open files (names only).
  const uid = process.getuid ? process.getuid() : null;
  if (uid !== null) {
    const lsof = spawnSync("/usr/sbin/lsof", ["-n", "-P", "-w", "-F", "pn", "-u", String(uid)], { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
    if (lsof.status !== 0 && !lsof.stdout) errors.push(`lsof exited ${lsof.status}`);
    let pid = 0;
    for (const line of (lsof.stdout ?? "").split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1));
      else if (line.startsWith("n") && pid) {
        const name = line.slice(1);
        if (pre.some((p) => name.startsWith(p) || name === p.slice(0, -1))) mark(pid, exes.get(pid) ?? "", "open-file");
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

/** Sweep, SIGKILL, re-sweep (bounded). Survivors are what the last pass still finds alive. */
export async function sweepTrialProcesses(trialDir: string, opaqueId: string, opts: { maxRounds?: number; confined?: boolean } = {}): Promise<ProcessSweep> {
  const confined = opts.confined ?? true;
  const maxRounds = opts.maxRounds ?? 4;
  const errors: string[] = [];
  const found = new Map<number, SweptProcess>();
  const killed = new Set<number>();
  let rounds = 0;
  let last: SweptProcess[] = [];
  for (; rounds < maxRounds; ) {
    rounds++;
    last = enumerateTrialProcesses(trialDir, opaqueId, errors, confined).filter((p) => alive(p.pid));
    if (!last.length) break;
    for (const p of last) {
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
  if (last.length && rounds >= maxRounds) {
    last = enumerateTrialProcesses(trialDir, opaqueId, errors, confined).filter((p) => alive(p.pid));
  }
  return {
    method: [
      ...(confined ? ["sandbox_check: sandboxed, its profile allows writing this trial dir and denies listing the trial root (this trial's Seatbelt profile)"] : []),
      `ps -E: environment carries CZB_TRIAL_ID=<trial id> (not shown for platform binaries)`,
      "ps -E: argv or environment names a path inside the trial dir",
      "lsof -u <uid>: cwd or an open file inside the trial dir",
      "SIGKILL every match, re-enumerate until none are left (bounded rounds)",
    ],
    rounds,
    found: [...found.values()],
    killed: [...killed].sort((a, b) => a - b),
    survivors: last,
    enumerationErrors: errors,
    residual: confined ? SWEEP_RESIDUAL_CONFINED : SWEEP_RESIDUAL_UNCONFINED,
  };
}
