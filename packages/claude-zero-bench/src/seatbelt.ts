// Operating-system confinement: a whole-process macOS Seatbelt profile applied
// with /usr/bin/sandbox-exec around the harness. Unlike a fresh config dir
// (which only changes what the harness is TOLD to load), this bounds what the
// process tree can actually TOUCH — claude itself, its Bash children, MCP
// servers, everything it spawns.
//
// Probed on claude 2.1.335 / macOS 26 (qualification/PROBES.md):
//  - claude runs and authenticates under this profile;
//  - Bash children: `ls $HOME` -> Operation not permitted, ~/.ssh unreadable,
//    `security` exec denied, writes outside the trial denied, /private/tmp
//    unreadable, DNS unreachable, direct sockets refused, `ps` denied;
//  - HTTPS only through the launcher proxy (host allowlist, logged).
//  - Claude Code's OWN sandbox cannot be nested inside this one (macOS refuses
//    sandbox_apply in an already-sandboxed process), so it is not used; this
//    outer profile covers the whole tree instead of Bash alone.
//
// SBPL: the LAST matching rule wins, so each deny is followed by the narrow
// allows it must leave open.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

export interface SeatbeltInput {
  trialDir: string; // realpath
  /** realpath of the trial root: sibling trials (other arms) and their .out/
   * receipts live here and must be unreadable even when the root is outside
   * every other denied tree. */
  trialRoot: string;
  home: string; // realpath of the operator's HOME
  harnessBinary: string; // realpath
  proxyPort: number;
  extraReadPaths?: string[];
}

/** Executables the agent may not start even though they exist on the host. */
export const DENIED_EXECUTABLES = [
  "/usr/bin/security", // keychain: the operator's OAuth credential is readable by it without a prompt
  "/usr/bin/ssh",
  "/usr/bin/scp",
  "/usr/bin/sftp",
  "/usr/bin/open", // LaunchServices would start an UNconfined app
  "/usr/bin/osascript",
  "/bin/launchctl", // could submit a job that runs outside the sandbox
  "/usr/bin/sudo",
  "/opt/homebrew/bin/gh",
  "/usr/local/bin/gh",
];

/** Read-DATA roots denied to the whole tree (metadata stays readable). */
export function deniedReadRoots(home: string): string[] {
  return [home, "/private/tmp", "/private/var/folders", "/Volumes", "/Users/Shared"];
}

function q(path: string): string {
  if (/["\\\n]/.test(path)) throw new Error(`seatbelt: refusing to embed a path with quotes/backslashes/newlines: ${JSON.stringify(path)}`);
  return `"${path}"`;
}

export function renderProfile(i: SeatbeltInput): string {
  if (!Number.isInteger(i.proxyPort) || i.proxyPort <= 0 || i.proxyPort > 65535) throw new Error("seatbelt: bad proxy port");
  const lines = [
    "(version 1)",
    ";; claude-zero-bench whole-process confinement profile (generated per trial)",
    "(allow default)",
    ";; writes: only the trial directory and the usual devices",
    "(deny file-write*)",
    `(allow file-write* (subpath ${q(i.trialDir)}) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/ptmx") (literal "/dev/dtracehelper") (regex #"^/dev/tty") (regex #"^/dev/fd/"))`,
    ";; reads: operator home, shared temp, other volumes are unreadable; the trial and the harness binary are not",
    `(deny file-read-data ${[...deniedReadRoots(i.home), i.trialRoot].map((r) => `(subpath ${q(r)})`).join(" ")})`,
    `(allow file-read-data (subpath ${q(i.trialDir)}) (literal ${q(i.harnessBinary)})${(i.extraReadPaths ?? []).map((p) => ` (subpath ${q(p)})`).join("")})`,
    ";; keychain: no Security server, no `security` CLI",
    '(deny mach-lookup (global-name "com.apple.SecurityServer"))',
    `(deny process-exec ${DENIED_EXECUTABLES.map((p) => `(literal ${q(p)})`).join(" ")})`,
    ";; other processes: not inspectable, not signalable",
    "(deny process-info* (target others))",
    "(deny signal (target others))",
    ";; network: only the launcher's HTTPS proxy on loopback, and unix sockets inside the trial",
    "(deny network-outbound)",
    `(allow network-outbound (remote ip "localhost:${i.proxyPort}"))`,
    `(allow network-outbound (remote unix-socket (subpath ${q(i.trialDir)})))`,
  ];
  return `${lines.join("\n")}\n`;
}

export interface ConfinementProbe {
  available: boolean;
  detail: string;
}

/** Can a Seatbelt profile be applied from here? (Fails inside another sandbox.) */
export function probeConfinement(): ConfinementProbe {
  if (process.platform !== "darwin") return { available: false, detail: `platform ${process.platform}: no Seatbelt backend` };
  if (!existsSync(SANDBOX_EXEC)) return { available: false, detail: `${SANDBOX_EXEC} not found` };
  const r = spawnSync(SANDBOX_EXEC, ["-p", "(version 1)(allow default)(deny network-outbound)", "/usr/bin/true"], {
    encoding: "utf-8",
    timeout: 15_000,
  });
  if (r.status !== 0) {
    return { available: false, detail: `sandbox-exec smoke failed (status ${r.status}): ${(r.stderr || "").trim().slice(0, 200)}` };
  }
  return { available: true, detail: "sandbox-exec applied a deny profile to /usr/bin/true" };
}
