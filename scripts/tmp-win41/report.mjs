// Writes who started this process; waits until the driver has read the process tree.
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
export function report(kind) {
  const dir = process.env.PROBE_DIR;
  const file = join(dir, `${kind}-${process.pid}.req`);
  const pick = Object.fromEntries(["PROMPT", "MSYSTEM", "SHELL", "SHLVL", "COMSPEC", "PSModulePath", "COLUMNS"].map((k) => [k, process.env[k]]));
  writeFileSync(`${file}.tmp`, JSON.stringify({ kind, pid: process.pid, ppid: process.ppid, execPath: process.execPath, argv0: process.argv0, execArgv: process.execArgv, argv: process.argv, cwd: process.cwd(), env: pick }));
  renameSync(`${file}.tmp`, file);
  const end = Date.now() + 4000;
  while (!existsSync(`${file}.ack`) && Date.now() < end) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
}
