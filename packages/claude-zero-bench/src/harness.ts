// The harness binary: resolved once, hashed, and executed by its RESOLVED
// path, so the bytes that were hashed are the bytes that run even if the
// auto-updater swaps the `claude` symlink mid-trial. Founder ruling "dont
// pin" (2026-12-03): no version is refused for being new; every receipt
// records the exact version and binary sha256, and the live inventory check
// is what catches a version that breaks the clean route.

import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { fileSha256 } from "./hash.js";
import { refuse } from "./refusal.js";

export interface HarnessIdentity {
  requestedPath: string;
  binaryPath: string; // realpath, what is executed
  binarySha256: string;
  version: string;
  codesign: { verified: boolean; teamId: string | null; authority: string | null; identifier?: string | null; requirement?: string; detail: string };
}

/** Anthropic PBC's Apple Developer ID team. */
export const ANTHROPIC_TEAM_ID = "Q6L2SF6YDW";
/** Verified cryptographically by codesign (not parsed from text). */
export const ANTHROPIC_REQUIREMENT = `anchor apple generic and certificate leaf[subject.OU] = "${ANTHROPIC_TEAM_ID}"`;

/** The identity gate: only a binary with a valid signature from Anthropic's
 * team may be handed the operator's login. */
export function verifyHarnessIdentity(h: Pick<HarnessIdentity, "codesign">): { ok: boolean; reason: string } {
  const c = h.codesign;
  if (!c.verified) return { ok: false, reason: `code signature not valid (${c.detail})` };
  if (c.teamId !== ANTHROPIC_TEAM_ID) return { ok: false, reason: `signed by team ${c.teamId ?? "(none)"}, not ${ANTHROPIC_TEAM_ID}` };
  if (c.requirement !== "satisfied") return { ok: false, reason: `designated requirement \`${ANTHROPIC_REQUIREMENT}\` not satisfied` };
  return { ok: true, reason: `valid signature, team ${ANTHROPIC_TEAM_ID}, requirement satisfied` };
}

function isExecutableFile(p: string): boolean {
  try {
    if (!statSync(p).isFile()) return false;
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * `claude` on the operator's shell is a FUNCTION wrapping cswap, so the
 * launcher never asks a shell. Resolution order: --claude-bin, then
 * $CLAUDE_ZERO_BENCH_CLAUDE_BIN, then ~/.local/bin/claude (the native
 * installer's link), then the first `claude` executable on PATH.
 */
export function resolveHarnessBinary(explicit?: string, env: NodeJS.ProcessEnv = process.env): string {
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  else {
    if (env.CLAUDE_ZERO_BENCH_CLAUDE_BIN) candidates.push(env.CLAUDE_ZERO_BENCH_CLAUDE_BIN);
    candidates.push(join(homedir(), ".local", "bin", "claude"));
    for (const dir of (env.PATH ?? "").split(delimiter)) if (dir) candidates.push(join(dir, "claude"));
  }
  for (const c of candidates) {
    if (existsSync(c) && isExecutableFile(c)) return c;
    if (explicit) break;
  }
  refuse(
    "HARNESS_MISSING",
    explicit
      ? `--claude-bin ${explicit} is not an executable file`
      : "no Claude Code binary found (tried $CLAUDE_ZERO_BENCH_CLAUDE_BIN, ~/.local/bin/claude, PATH). Pass --claude-bin <path>.",
  );
}

export function codesignInfo(binary: string): HarnessIdentity["codesign"] {
  const verify = spawnSync("/usr/bin/codesign", ["--verify", "--strict", binary], { encoding: "utf-8" });
  const info = spawnSync("/usr/bin/codesign", ["-dv", "--verbose=2", binary], { encoding: "utf-8" });
  const text = `${info.stderr ?? ""}${info.stdout ?? ""}`;
  const teamId = /TeamIdentifier=(\S+)/.exec(text)?.[1] ?? null;
  const authority = /Authority=(.+)/.exec(text)?.[1]?.trim() ?? null;
  const identifier = /^Identifier=(.+)$/m.exec(text)?.[1]?.trim() ?? null;
  const req = spawnSync("/usr/bin/codesign", ["--verify", "--strict", `-R=${ANTHROPIC_REQUIREMENT}`, binary], { encoding: "utf-8" });
  return {
    verified: verify.status === 0,
    teamId: teamId === "not" ? null : teamId,
    authority,
    identifier,
    requirement: req.status === 0 ? "satisfied" : "not-satisfied",
    detail: verify.status === 0 ? "codesign --verify --strict passed" : `codesign --verify failed: ${(verify.stderr ?? "").trim().slice(0, 200)}`,
  };
}

/** `claude --version` with a scratch env so it cannot touch operator config. */
export function readHarnessVersion(binary: string, scratchDir: string): string {
  const res = spawnSync(binary, ["--version"], {
    encoding: "utf-8",
    env: { PATH: "/usr/bin:/bin", HOME: scratchDir, CLAUDE_CONFIG_DIR: scratchDir, TMPDIR: scratchDir },
    timeout: 30_000,
  });
  const line = (res.stdout || "").trim().split("\n")[0] ?? "";
  const m = /^(\d+\.\d+\.\d+)/.exec(line);
  if (res.status !== 0 || !m) {
    refuse("HARNESS_VERSION_UNREADABLE", `${binary} --version did not report a version (status ${res.status}): ${line.slice(0, 120)}`);
  }
  return m[1];
}

/** Resolve, hash and check the signature; `beforeExec` (the identity gate)
 * runs BEFORE the binary is executed for its version, so an unverified binary
 * is never run at all. */
export function identifyHarness(requested: string, scratchDir: string, beforeExec?: (h: Omit<HarnessIdentity, "version">) => void): HarnessIdentity {
  const binaryPath = realpathSync(requested);
  const partial = {
    requestedPath: requested,
    binaryPath,
    binarySha256: fileSha256(binaryPath),
    codesign: process.platform === "darwin" ? codesignInfo(binaryPath) : { verified: false, teamId: null, authority: null, detail: "not macOS" },
  };
  beforeExec?.(partial);
  return { ...partial, version: readHarnessVersion(binaryPath, scratchDir) };
}
