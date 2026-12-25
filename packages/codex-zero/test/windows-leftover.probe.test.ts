// TEMPORARY, removed before this is merged: what is left of a killed codex-zero on Windows, and for how long?
// It prints, for each launch, when each process of the launcher ended and when Windows let go of its folder.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "vitest";

const BIN = resolve(fileURLToPath(new URL("../bin/codex-zero.mjs", import.meta.url)));
const WINDOWS = process.platform === "win32";
const STAND_IN = `
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const at = (name) => join(process.env.RECORDS, name);
writeFileSync(at("pid"), String(process.pid));
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (chunk) => { if (String(chunk).includes("skills/list")) writeFileSync(at("asked"), ""); });
`;
interface Row { pid: number; parent: number; line: string }

const powershell = (script: string): string => {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", maxBuffer: 1e8, cwd: tmpdir() });
  return r.stdout || `(powershell: ${r.status} ${r.stderr.slice(0, 500)})`;
};
function processes(): Row[] {
  if (!WINDOWS) {
    return spawnSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" }).stdout.trim().split("\n").map((text) => {
      const [, pid, parent, line] = /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(text)!;
      return { pid: Number(pid), parent: Number(parent), line: line! };
    });
  }
  const rows = JSON.parse(powershell("Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress")) as
    { ProcessId: number; ParentProcessId: number; Name: string; CommandLine: string | null }[];
  return rows.map((row) => ({ pid: row.ProcessId, parent: row.ParentProcessId, line: row.CommandLine ?? row.Name }));
}
function family(pid: number, rows: Row[]): Row[] {
  const found = rows.filter((row) => row.pid === pid);
  for (const one of found) found.push(...rows.filter((row) => row.parent === one.pid && !found.includes(row)));
  return found;
}
/** The process ids that Windows says use this folder (FileProcessIdsUsingFileInformation). */
const users = (folder: string): string => (WINDOWS ? powershell(`
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class U {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr p, uint d, uint f, IntPtr t);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationFile(IntPtr h, IntPtr[] io, IntPtr b, int l, int c);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static string Of(string path) {
    IntPtr h = CreateFileW(path, 0x80, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);
    if (h == new IntPtr(-1)) return "open failed: " + Marshal.GetLastWin32Error();
    IntPtr b = Marshal.AllocHGlobal(65536);
    int s = NtQueryInformationFile(h, new IntPtr[2], b, 65536, 47);
    var ids = new List<string>();
    if (s == 0) for (int i = 0; i < Marshal.ReadInt32(b); i++) ids.Add(Marshal.ReadIntPtr(b, IntPtr.Size * (i + 1)).ToString());
    Marshal.FreeHGlobal(b); CloseHandle(h);
    return s == 0 ? "[" + string.Join(" ", ids) + "]" : "query failed: 0x" + s.ToString("x");
  }
}
'@
[U]::Of('${folder}')`).trim() : "(Windows only)");
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** What the first step of the clean-up says about the folder, which is not empty: ENOTEMPTY when nobody holds it. */
const rmdir = (folder: string): string => {
  try {
    rmdirSync(folder);
    return "removed";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? String(error);
  }
};
const turn = () => new Promise((done) => setImmediate(done));
const name = (row: Row): string => (/esbuild/u.test(row.line) ? "esbuild" : /cli\.ts/u.test(row.line) ? "cli" : /codex\.mjs/u.test(row.line) ? "codex" : /codex-zero\.mjs/u.test(row.line) ? "launcher" : row.line.slice(0, 60));

async function round(label: string, control: boolean): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "codex-probe-"));
  for (const dir of ["bin", "records", "temp", "home"]) mkdirSync(join(root, dir));
  const [bin, records, temp, home] = ["bin", "records", "temp", "home"].map((dir) => join(root, dir)) as [string, string, string, string];
  writeFileSync(join(bin, "codex.mjs"), STAND_IN);
  if (WINDOWS) writeFileSync(join(bin, "codex.cmd"), `@ECHO off\r\nnode "%~dp0\\codex.mjs" %*\r\n`);
  else {
    writeFileSync(join(bin, "codex"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "codex.mjs")}" "$@"\n`);
    chmodSync(join(bin, "codex"), 0o755);
  }
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, RECORDS: records, HOME: home, USERPROFILE: home, TMPDIR: temp, TEMP: temp, TMP: temp };
  const child = spawn(process.execPath, [BIN], { env, cwd: root, stdio: "ignore" });
  for (const end = Date.now() + 60_000; !existsSync(join(records, "asked")) && Date.now() < end; ) await new Promise((done) => setTimeout(done, 20));
  const rows = family(child.pid!, processes());
  const lines: string[] = [];
  if (control) lines.push(`  before the kill: ${rows.map((row) => `${name(row)} ${row.pid}<${row.parent}`).join(", ")}; users of the folder: ${users(root)}`);

  const codex = Number(readFileSync(join(records, "pid"), "utf8"));
  const ended = new Map<number, number>();
  let free: number | undefined;
  let atCodexEnd = "";
  child.kill("SIGKILL");
  const start = performance.now();
  const ms = () => Math.round((performance.now() - start) * 10) / 10;
  while (ms() < 3_000 && (free === undefined || ended.size < rows.length)) {
    for (const row of rows) if (!ended.has(row.pid) && !alive(row.pid)) {
      ended.set(row.pid, ms());
      // Here the test goes on to its clean-up.
      if (row.pid === codex) atCodexEnd = rmdir(root);
    }
    if (free === undefined && rmdir(root) !== "EBUSY") free = ms();
    await turn();
  }
  lines.unshift(`${label}: ended ${rows.map((row) => `${name(row)} ${ended.get(row.pid) ?? "STILL THERE"}`).join(", ")}; when codex ended rmdir said ${atCodexEnd}; folder free ${free ?? "NOT YET"} (ms after the kill)`);
  if (free === undefined || ended.size < rows.length) {
    lines.push(`  after 3 s: users of the folder: ${users(root)}`);
    const now = processes();
    lines.push(...now.filter((row) => row.line.includes(root) || rows.some((old) => old.pid === row.pid || old.pid === row.parent)).map((row) => `  still there: ${row.pid} (parent ${row.parent}): ${row.line}`));
    for (; ms() < 60_000 && rmdir(root) === "EBUSY"; ) await new Promise((done) => setTimeout(done, 100));
    lines.push(`  folder ${rmdir(root)} at ${ms()} ms`);
  }
  for (const row of rows) if (alive(row.pid)) process.kill(row.pid, "SIGKILL");
  await new Promise((done) => setTimeout(done, 200));
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return lines.join("\n");
}

it.runIf(WINDOWS || process.env.PROBE !== undefined)("probe: what is left of a killed codex-zero", { timeout: 900_000 }, async () => {
  const report: string[] = [];
  const rounds = Number(process.env.PROBE ?? 15);
  for (let i = 1; i <= rounds; i += 1) report.push(await round(`quiet ${i}`, i === 1));
  const load: ChildProcess[] = Array.from({ length: availableParallelism() * 2 }, () => spawn(process.execPath, ["-e", "for (;;);"], { stdio: "ignore", cwd: tmpdir() }));
  try {
    for (let i = 1; i <= rounds; i += 1) report.push(await round(`busy ${i}`, false));
  } finally {
    for (const one of load) one.kill("SIGKILL");
  }
  console.log(`PROBE-START\n${report.join("\n")}\nPROBE-END`);
  if (process.env.PROBE_OUT) appendFileSync(process.env.PROBE_OUT, `${report.join("\n")}\n`);
});
