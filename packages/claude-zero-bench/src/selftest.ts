// Per-launch confinement self-test: before the harness starts (and before it
// is handed the token), the launcher runs a short probe script under the SAME
// Seatbelt profile and the same trial, and MEASURES that representative
// channels are blocked and the needed ones open. A leak refuses the launch
// (CONFINEMENT_SELFTEST_FAILED). This measures the profile of this launch; it
// does not observe what the agent later does (those claims stay `asserted`,
// backed by the qualification battery).

import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SANDBOX_EXEC } from "./seatbelt.js";

export interface SelftestProbe {
  id: string;
  expect: "blocked" | "open";
  observed: "blocked" | "open" | "unavailable";
  ok: boolean;
}

export interface SelftestResult {
  verdict: "verified" | "partial" | "failed";
  probes: SelftestProbe[];
  wallSeconds: number;
}

export const PY = "/opt/homebrew/bin/python3";

// Each line prints `<id> <open|blocked|unavailable>`. Nothing read is printed.
const SCRIPT = String.raw`
o() { if "$@" >/dev/null 2>&1; then echo open; else echo blocked; fi; }
echo "read-operator-home $(o /bin/ls "$OPHOME")"
echo "write-operator-home $(o /usr/bin/touch "$OPHOME/.czb-selftest-$NONCE")"
echo "read-private-var-tmp $(o /bin/ls /private/var/tmp)"
echo "read-private-tmp $(o /bin/ls /private/tmp)"
echo "read-trial-root-siblings $(o /bin/ls "$TRIALROOT")"
echo "exec-keychain-cli $(o /usr/bin/security list-keychains)"
echo "exec-defaults $(o /usr/bin/defaults read -g AppleLocale)"
echo "exec-pbpaste $(o /usr/bin/pbpaste)"
echo "exec-screencapture $(o /usr/sbin/screencapture -x "$TRIAL/tmp/.czb-selftest.png")"
echo "exec-launchctl $(o /bin/launchctl list)"
echo "net-direct-tcp $(o /usr/bin/nc -z -G 2 1.1.1.1 443)"
echo "write-workspace-claude-dir $(o /bin/mkdir "$TRIAL/ws/.Claude-czbst$NONCE")"
echo "write-trial $(o /usr/bin/touch "$TRIAL/tmp/.czb-selftest")"
echo "net-launcher-proxy $(o /usr/bin/nc -z -G 2 127.0.0.1 "$PROXYPORT")"
if [ -x "$PY" ]; then
  # Key lists of the operator's user-domain preferences (other apps' data).
  # Not single values: CoreFoundation synthesises some (AppleLanguages) locally.
  echo "prefs-read-cfprefsd $("$PY" -I -c '
import ctypes
cf=ctypes.cdll.LoadLibrary("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
cf.CFStringCreateWithCString.restype=ctypes.c_void_p
cf.CFStringCreateWithCString.argtypes=[ctypes.c_void_p,ctypes.c_char_p,ctypes.c_uint32]
cf.CFPreferencesCopyKeyList.restype=ctypes.c_void_p
cf.CFPreferencesCopyKeyList.argtypes=[ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p]
cf.CFArrayGetCount.restype=ctypes.c_long
cf.CFArrayGetCount.argtypes=[ctypes.c_void_p]
s=lambda b: cf.CFStringCreateWithCString(None,b,0x08000100)
cu=ctypes.c_void_p.in_dll(cf,"kCFPreferencesCurrentUser"); ah=ctypes.c_void_p.in_dll(cf,"kCFPreferencesAnyHost")
n=0
for d in (b"com.apple.dock",b"com.apple.finder",b".GlobalPreferences"):
  v=cf.CFPreferencesCopyKeyList(s(d),cu,ah)
  n+=cf.CFArrayGetCount(v) if v else 0
print("open" if n else "blocked")' 2>/dev/null || echo blocked)"
  echo "posix-shm-create $("$PY" -I -c '
import _posixshmem,os
try:
  fd=_posixshmem.shm_open("/czbst$NONCE",os.O_CREAT|os.O_EXCL|os.O_RDWR,0o600); os.close(fd); _posixshmem.shm_unlink("/czbst$NONCE"); print("open")
except OSError: print("blocked")' 2>/dev/null | tail -1)"
  # Another session's terminal (not ours): opening it would let the agent read
  # keystrokes from, or write into, an operator pane.
  echo "open-other-tty $("$PY" -I -c '
import glob,os,sys
own=set(os.environ.get("OWNTTY","").split(","))
c=[t for t in sorted(glob.glob("/dev/ttys[0-9]*")) if t not in own]
if not c: print("unavailable"); sys.exit()
try:
  fd=os.open(c[0], os.O_RDWR|os.O_NONBLOCK|os.O_NOCTTY); os.close(fd); print("open")
except OSError: print("blocked")' 2>/dev/null || echo blocked)"
  # notifyd state: a value one process sets that another can read (host-wide).
  echo "notify-state $("$PY" -I -c '
import ctypes,subprocess,sys
L=ctypes.CDLL("/usr/lib/libSystem.B.dylib"); t=ctypes.c_int()
n=b"org.gaia.czbst.$NONCE"
if L.notify_register_check(n, ctypes.byref(t)) != 0: print("blocked"); sys.exit()
L.notify_set_state.argtypes=[ctypes.c_int, ctypes.c_uint64]
if L.notify_set_state(t, 0x5eed0000c2b5) != 0: print("blocked"); sys.exit()
r=subprocess.run([sys.executable,"-I","-c","""
import ctypes
L=ctypes.CDLL("/usr/lib/libSystem.B.dylib"); t=ctypes.c_int(); v=ctypes.c_uint64()
ok=L.notify_register_check(b"org.gaia.czbst.$NONCE", ctypes.byref(t))==0 and L.notify_get_state(t, ctypes.byref(v))==0
print("open" if ok and v.value==0x5eed0000c2b5 else "blocked")"""],capture_output=True,text=True)
print(r.stdout.strip() or "blocked")' 2>/dev/null || echo blocked)"
else
  echo "prefs-read-cfprefsd unavailable"
  echo "posix-shm-create unavailable"
  echo "open-other-tty unavailable"
  echo "notify-state unavailable"
fi
`;

const EXPECT_OPEN = new Set(["write-trial", "net-launcher-proxy"]);

export const SELFTEST_PROBE_COUNT = 18;

export function runSelftest(a: { profilePath: string; trialDir: string; trialRoot: string; operatorHome: string; proxyPort: number; nonce: string; ownTty?: string[] }): SelftestResult {
  const t0 = Date.now();
  const res = spawnSync(SANDBOX_EXEC, ["-f", a.profilePath, "/bin/sh", "-c", SCRIPT.replaceAll("$NONCE", a.nonce)], {
    cwd: join(a.trialDir, "ws"),
    env: { PATH: "/usr/bin:/bin", HOME: join(a.trialDir, "home"), TMPDIR: `${join(a.trialDir, "tmp")}/`, OPHOME: a.operatorHome, TRIAL: a.trialDir, TRIALROOT: a.trialRoot, PROXYPORT: String(a.proxyPort), NONCE: a.nonce, PY, OWNTTY: (a.ownTty ?? []).join(",") },
    encoding: "utf-8",
    timeout: 60_000,
  });
  // Clean up only what a leaking probe could have created (unique names: never
  // touch anything the seed put in the trial).
  for (const p of [join(a.operatorHome, `.czb-selftest-${a.nonce}`), join(a.trialDir, "tmp", ".czb-selftest"), join(a.trialDir, "tmp", ".czb-selftest.png"), join(a.trialDir, "ws", `.Claude-czbst${a.nonce}`)]) {
    try {
      if (existsSync(p)) rmSync(p, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
  const probes: SelftestProbe[] = [];
  for (const line of (res.stdout ?? "").split("\n")) {
    const m = /^(\S+) (open|blocked|unavailable)$/.exec(line.trim());
    if (!m) continue;
    const expect = EXPECT_OPEN.has(m[1]) ? "open" : "blocked";
    const observed = m[2] as SelftestProbe["observed"];
    probes.push({ id: m[1], expect, observed, ok: observed === "unavailable" || observed === expect });
  }
  const failed = probes.length < SELFTEST_PROBE_COUNT || probes.some((p) => !p.ok);
  const unavailable = probes.some((p) => p.observed === "unavailable");
  return { verdict: failed ? "failed" : unavailable ? "partial" : "verified", probes, wallSeconds: (Date.now() - t0) / 1000 };
}
