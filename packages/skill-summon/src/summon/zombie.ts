import { readFileSync, readlinkSync } from "node:fs";

/**
 * True when `pid` has exited but has not been reaped. Linux answers
 * `kill(pid, 0)` for such a process until its parent collects it, which never
 * happens where PID 1 does not reap orphans (many containers).
 *
 * `Threads: 1` matters: a thread-group leader also reads `Z` while its other
 * threads are still running, and that process has not exited. Anything that
 * cannot be read counts as not a zombie, so callers keep treating it as live.
 *
 * `kill` answers for this process's PID namespace and `/proc` for the one it was
 * mounted from. In a sandbox that shares the outer `/proc` they are different
 * processes, so `/proc` is trusted only when it knows this process by its own pid.
 */
export function isZombie(pid: number): boolean {
  if (process.platform !== "linux") return false;
  try {
    if (readlinkSync("/proc/self") !== String(process.pid)) return false;
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    // A process name may hold a raw \r, which `^` would take for a new line.
    return /\nState:\s+[ZX]\b/u.test(status) && /\nThreads:\s+1\n/u.test(status);
  } catch {
    return false;
  }
}

/**
 * True when `pid` started this process, itself or through others, as far as that can be told: every
 * system knows the direct parent, and Linux the ones above it (read under the same rule as in `isZombie`).
 */
export function startedThisProcess(pid: number): boolean {
  let parent = process.ppid;
  for (let step = 0; step < 100 && parent > 1; step += 1) {
    if (parent === pid) return true;
    try {
      if (process.platform !== "linux" || readlinkSync("/proc/self") !== String(process.pid)) return false;
      parent = Number(/\nPPid:\s+(\d+)\n/u.exec(readFileSync(`/proc/${parent}/status`, "utf8"))?.[1] ?? 0);
    } catch {
      return false;
    }
  }
  return false;
}
