import { readFileSync } from "node:fs";

/**
 * True when `pid` has exited but has not been reaped. Linux answers
 * `kill(pid, 0)` for such a process until its parent collects it, which never
 * happens where PID 1 does not reap orphans (many containers).
 *
 * `Threads: 1` matters: a thread-group leader also reads `Z` while its other
 * threads are still running, and that process has not exited. Anything that
 * cannot be read counts as not a zombie, so callers keep treating it as live.
 */
export function isZombie(pid: number): boolean {
  if (process.platform !== "linux") return false;
  try {
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    return /^State:\s+[ZX]\b/mu.test(status) && /^Threads:\s+1$/mu.test(status);
  } catch {
    return false;
  }
}
