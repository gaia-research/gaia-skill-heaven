// Operating-system confinement: a whole-process macOS Seatbelt profile applied
// with /usr/bin/sandbox-exec around the harness. Unlike a fresh config dir
// (which only changes what the harness is TOLD to load), this bounds what the
// process tree can actually TOUCH: claude itself, its Bash children, MCP
// servers, everything it spawns.
//
// DENY BY DEFAULT (hardening round 2026-12-03, after the independent B5
// adversarial qualification). The profile starts from `(deny default)` plus
// Apple's own `system.sb` base (dyld, frameworks, the libSystem agents), then
// allows only what the harness was observed to need:
//   exec      an allowlist of system/toolchain trees, the harness binary and
//             the trial dir (never the operator's HOME), minus a denylist of
//             host-reaching tools resolved to their real paths;
//   read      system/toolchain trees, the harness binary and the trial dir;
//             file METADATA stays readable everywhere (residual);
//   write     the trial dir and the usual devices;
//   network   the launcher's proxy on loopback and unix sockets in the trial;
//   mach/IPC  system.sb's agents, then explicit denies for preferences
//             (cfprefsd), pasteboard, WindowServer/screen capture, Launch
//             Services, Apple Events, the keychain, DNS (mDNSResponder) and
//             POSIX shared memory / semaphores (cross-arm channels).
// Claude Code's OWN sandbox cannot be nested inside this one (macOS refuses
// sandbox_apply in an already-sandboxed process), so it is not used.
//
// SBPL: the LAST matching rule wins, so each allow is followed by the denies
// that must override it.

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";

export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

export interface SeatbeltInput {
  trialDir: string; // realpath
  /** realpath of the trial root (kept for the receipt; sibling trials are
   * unreadable because nothing outside the trial dir is readable there). */
  trialRoot: string;
  home: string; // realpath of the operator's HOME
  harnessBinary: string; // realpath
  proxyPort: number;
  extraReadPaths?: string[];
  /** Extra exec roots (e.g. the node install for a product-floor door). */
  extraExecPaths?: string[];
  /** Terminal devices the tree may open. Headless launches pass none (no
   * controlling terminal, every /dev/tty* denied); `interactive` passes only
   * the session's own tty. */
  ttyAllow?: string[];
}

/** Trees the confined process may READ (data). Everything else is
 * unreadable, including the operator's HOME, /private/tmp, /private/var/tmp,
 * /private/var/folders, /Users/Shared, /Volumes and every sibling trial. */
export const READ_ROOTS = [
  "/System",
  "/usr", // incl. /usr/local
  "/bin",
  "/sbin",
  "/opt/homebrew",
  "/private/etc",
  "/private/var/db/timezone",
  "/private/var/db/dyld",
  "/private/var/select",
  "/Library/Apple",
  "/Library/Developer/CommandLineTools",
  "/Library/Frameworks",
  "/Library/Preferences/Logging",
  "/Library/Application Support/ClaudeCode", // managed settings, if an administrator installed them
  "/dev",
] as const;

/** Trees the confined process may EXEC from (plus the harness and the trial). */
export const EXEC_ROOTS = ["/bin", "/sbin", "/usr/bin", "/usr/sbin", "/usr/libexec", "/System", "/Library/Developer/CommandLineTools", "/opt/homebrew", "/usr/local"] as const;

/** Executables the agent may not start even though they are inside an exec
 * root. Each is also denied by its resolved real path (Homebrew links). */
export const DENIED_EXECUTABLES = [
  "/usr/bin/security", // keychain
  "/usr/bin/ssh",
  "/usr/bin/scp",
  "/usr/bin/sftp",
  "/usr/bin/open", // LaunchServices would start an UNconfined app
  "/usr/bin/osascript",
  "/usr/bin/osacompile",
  "/usr/bin/automator",
  "/usr/bin/shortcuts",
  "/bin/launchctl", // could submit a job that runs outside the sandbox
  "/usr/bin/sudo",
  "/usr/bin/su",
  "/usr/bin/login",
  "/usr/bin/pbcopy",
  "/usr/bin/pbpaste",
  "/usr/sbin/screencapture",
  "/usr/bin/defaults",
  "/usr/bin/notifyutil",
  "/opt/homebrew/bin/gh",
  "/usr/local/bin/gh",
] as const;

/** Mach services denied even where system.sb would allow them. */
export const DENIED_MACH = {
  names: [
    "com.apple.cfprefsd.agent", // preferences: other apps' prefs, host persistence, cross-arm channel
    "com.apple.cfprefsd.daemon",
    "com.apple.pasteboard.1",
    "com.apple.SecurityServer",
    "com.apple.securityd.xpc",
    "com.apple.mDNSResponder", // DNS
    "com.apple.dnssd.service",
    "com.apple.replayd",
    "com.apple.tccd",
    "com.apple.tccd.system",
    "com.apple.lsd.mapdb",
    "com.apple.coreservices.quarantine-resolver",
    "com.apple.CoreDisplay.master",
    "com.apple.CARenderServer",
    "com.apple.FileCoordination",
    "com.apple.metadata.mds", // Spotlight
    "com.apple.system.notification_center", // notifyd: notify_set_state/get_state is a host-wide channel between arms
  ],
  prefixes: ["com.apple.windowserver", "com.apple.screencapture", "com.apple.coreservices.launchservices", "com.apple.lsd.", "com.apple.pasteboard", "com.apple.ScreenCaptureKit", "com.apple.shortcuts", "com.apple.appleevents", "com.apple.coreservices.appleevents"],
};

/** Read-DATA roots that are denied (for ancestor masking and the receipt).
 * Under deny-by-default this is everything outside READ_ROOTS; these are the
 * operator-data roots named explicitly. */
export function deniedReadRoots(home: string): string[] {
  return [home, "/private/tmp", "/private/var/tmp", "/private/var/folders", "/Volumes", "/Users/Shared"];
}

/** True when `path` is readable (data) under the profile for `trialDir`. */
export function readableUnderProfile(path: string, trialDir: string, extra: string[] = []): boolean {
  const under = (p: string, r: string) => p === r || p.startsWith(r.endsWith("/") ? r : `${r}/`);
  return under(path, trialDir) || [...READ_ROOTS, ...extra].some((r) => under(path, r));
}

function q(path: string): string {
  if (/["\\\n]/.test(path)) throw new Error(`seatbelt: refusing to embed a path with quotes/backslashes/newlines: ${JSON.stringify(path)}`);
  return `"${path}"`;
}

function rx(path: string): string {
  return path.replace(/[.^$|?*+()[\]{}]/g, (c) => `\\${c}`);
}

/** Case-insensitive SBPL regex for a basename (ASCII letters only). */
function ci(name: string): string {
  return [...name].map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : rx(c))).join("");
}

/** Denied executables plus their resolved real paths (symlinked tools). */
export function deniedExecPaths(): string[] {
  const out = new Set<string>();
  for (const p of DENIED_EXECUTABLES) {
    out.add(p);
    try {
      if (existsSync(p)) out.add(realpathSync(p));
    } catch {
      /* unreadable: the literal stays */
    }
  }
  return [...out];
}

export function renderProfile(i: SeatbeltInput): string {
  if (!Number.isInteger(i.proxyPort) || i.proxyPort <= 0 || i.proxyPort > 65535) throw new Error("seatbelt: bad proxy port");
  const ws = `${i.trialDir}/ws`;
  const lines = [
    "(version 1)",
    ";; claude-zero-bench whole-process confinement profile (generated per trial): DENY BY DEFAULT",
    "(deny default)",
    '(import "system.sb")',
    "",
    ";; processes: fork; exec only from system/toolchain trees, the harness binary and the trial",
    "(allow process-fork)",
    `(allow process-exec* ${[...EXEC_ROOTS, ...(i.extraExecPaths ?? [])].map((r) => `(subpath ${q(r)})`).join(" ")} (literal ${q(i.harnessBinary)}) (subpath ${q(i.trialDir)}))`,
    `(deny process-exec* ${deniedExecPaths().map((p) => `(literal ${q(p)})`).join(" ")} (regex #"^/opt/homebrew/Cellar/gh/") (regex #"^/usr/local/Cellar/gh/"))`,
    "(allow process-info* (target self))",
    "(allow process-info-pidinfo process-info-setcontrol (target same-sandbox))",
    "(allow signal (target same-sandbox))",
    "(allow sysctl-read)",
    "(allow pseudo-tty)",
    "(allow file-ioctl)",
    "",
    ";; files: metadata everywhere (residual); data only from the allowlisted trees, the harness and the trial",
    "(allow file-read-metadata file-test-existence)",
    `(allow file-read* file-map-executable ${[...READ_ROOTS, ...(i.extraReadPaths ?? [])].map((r) => `(subpath ${q(r)})`).join(" ")} (literal ${q(i.harnessBinary)}) (subpath ${q(i.trialDir)}))`,
    `(allow file-write* (subpath ${q(i.trialDir)}) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))`,
    ";; terminals: other sessions' ttys are input/output channels into the operator's panes. Every tty device",
    ";; (and pty creation) is denied; an interactive session gets back only its own tty",
    '(deny file-read-data file-write* file-ioctl (regex #"^/dev/(tty|pty|ptmx)"))',
    ...(i.ttyAllow ?? []).filter((t) => /^\/dev\/tty[a-z0-9]*$/.test(t)).map((t) => `(allow file-read* file-write* file-ioctl (literal ${q(t)}))`),
    ...((i.ttyAllow ?? []).length ? ['(allow file-read* file-write* file-ioctl (literal "/dev/tty"))'] : []),
    ";; harness-meaningful project files in the workspace (any case): nobody in the tree may create them, and",
    ";; the harness cannot READ one even if it got there (runtime layer behind the static scan: the floor route's",
    ";; --setting-sources project cannot load a planted .Claude/settings.json). Metadata stays readable so a",
    ";; clean workspace still answers ENOENT.",
    `(deny file-write* file-read-data (regex #"^${rx(ws)}(/.*)?/(${ci(".claude")}[^/]*|${ci("claude.md")}|${ci("claude.local.md")}|${ci("agents.md")}|${ci(".mcp.json")})(/.*)?$"))`,
    "",
    ";; network: only the launcher's HTTPS proxy on loopback, and unix sockets inside the trial",
    "(allow system-socket)",
    `(allow network-outbound (remote ip "localhost:${i.proxyPort}") (remote unix-socket (subpath ${q(i.trialDir)})))`,
    `(allow network-bind network-inbound (local unix-socket (subpath ${q(i.trialDir)})))`,
    "",
    ";; mach: system.sb's agents plus file-system events; then the operator-data services are denied",
    '(allow mach-lookup (global-name "com.apple.FSEvents") (global-name "com.apple.SystemConfiguration.configd"))',
    `(deny mach-lookup ${DENIED_MACH.names.map((n) => `(global-name "${n}")`).join(" ")} ${DENIED_MACH.prefixes.map((n) => `(global-name-prefix "${n}")`).join(" ")})`,
    "(deny user-preference-read user-preference-write)",
    "(deny appleevent-send)",
    "(deny lsopen)",
    ";; POSIX shared memory and semaphores are host-wide namespaces (cross-arm and cross-launch channels):",
    ";; only system.sb's read-only Apple segments remain",
    "(deny ipc-posix-shm-write-create ipc-posix-shm-write-data ipc-posix-shm-write-unlink ipc-posix-sem*)",
    "(deny ipc-posix-shm-read* (ipc-posix-name-prefix \"apple.cfprefs.\"))",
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
