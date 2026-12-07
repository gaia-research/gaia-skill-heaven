// Subscription authentication WITHOUT exposing the credential.
//
// The trial gets a FRESH CLAUDE_CONFIG_DIR, and Claude Code on macOS keys its
// keychain item by sha256(CLAUDE_CONFIG_DIR) — so a fresh config dir is, by
// design, logged out. The launcher therefore brokers an OAuth access token to
// the harness through CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: a pipe on fd 3,
// written once and closed. The value is never placed in the environment,
// argv, a file, a log or a receipt. Probed on 2.1.335: Claude Code reads the
// fd at startup and unsets the variable; a Bash child sees fd 3 as closed
// ("Bad file descriptor") and finds no token in its environment.
//
// Two sources, both the operator's EXISTING subscription login (no API keys,
// no account switching):
//   token-file      a long-lived token the operator created with
//                   `claude setup-token` and stored in a 0600 file.
//   operator-login  the access token of the operator's current login, read
//                   from the macOS keychain item Claude Code itself writes.
//                   The launcher never refreshes it (refreshing would rotate
//                   the operator's refresh token); if it would expire before
//                   the trial's timeout, the launch is refused.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { refuse } from "./refusal.js";

export type AuthSourceKind = "operator-login" | "token-file";

export interface AuthOptions {
  tokenFile?: string;
  /** the operator's CLAUDE_CONFIG_DIR (selects which login's keychain item). */
  operatorConfigDir?: string;
  /** seconds the trial may run; the token must outlive it. */
  mustLastSeconds: number;
  now?: () => number;
  /** test seam: replaces the keychain read. */
  keychainRead?: (service: string) => string | null;
}

export interface BrokeredToken {
  source: AuthSourceKind;
  /** never serialized — see receipt.ts assertNoSecrets */
  readonly value: string;
  /** keychain service name or token file path (not secret). */
  origin: string;
  expiresInMinutes: number | null;
  /** operator-login only: which config dir's login, and how it was chosen. */
  configDir?: string;
  configDirSource?: ConfigDirSource;
}

export type ConfigDirSource = "--operator-config-dir" | "env:CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR" | "env:CLAUDE_CONFIG_DIR" | "default:~/.claude";

/** Which operator login to use. Explicit sources win; the choice is recorded in
 * the receipt (auth.configDir, auth.configDirSource). A Herdr pane's shell does
 * not inherit CLAUDE_CONFIG_DIR, so panes should pass the flag or set
 * CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR. */
export function resolveOperatorConfigDir(flagValue: string | undefined, env: NodeJS.ProcessEnv = process.env): { dir: string | undefined; source: ConfigDirSource } {
  if (flagValue) return { dir: flagValue, source: "--operator-config-dir" };
  if (env.CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR) return { dir: env.CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR, source: "env:CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR" };
  if (env.CLAUDE_CONFIG_DIR) return { dir: env.CLAUDE_CONFIG_DIR, source: "env:CLAUDE_CONFIG_DIR" };
  return { dir: undefined, source: "default:~/.claude" };
}

export const AUTH_FIXES =
  "Supported fixes: pass --operator-config-dir <dir> (the CLAUDE_CONFIG_DIR of the login to use), or export " +
  "CLAUDE_ZERO_BENCH_OPERATOR_CONFIG_DIR=<dir> (or CLAUDE_CONFIG_DIR=<dir>) in the shell that runs the launcher, " +
  "or pass --auth-token-file <0600 file> holding a `claude setup-token` token. Do not start a harness session outside the launcher.";

const TOKEN_SHAPE = /^[A-Za-z0-9._\-]{20,4096}$/;

export function keychainServiceFor(configDir: string | undefined): string {
  if (!configDir) return "Claude Code-credentials";
  return `Claude Code-credentials-${createHash("sha256").update(configDir).digest("hex").slice(0, 8)}`;
}

function defaultKeychainRead(service: string): string | null {
  if (process.platform !== "darwin") return null;
  const r = spawnSync("/usr/bin/security", ["find-generic-password", "-s", service, "-w"], {
    encoding: "utf-8",
    timeout: 20_000,
  });
  return r.status === 0 ? r.stdout : null;
}

export function brokerToken(opts: AuthOptions): BrokeredToken {
  const now = opts.now ?? Date.now;
  if (opts.tokenFile) {
    let st;
    try {
      st = statSync(opts.tokenFile);
    } catch {
      refuse("AUTH_UNAVAILABLE", `token file ${opts.tokenFile} does not exist`);
    }
    if ((st.mode & 0o077) !== 0) {
      refuse("AUTH_UNAVAILABLE", `token file ${opts.tokenFile} must be mode 0600 (it is ${(st.mode & 0o777).toString(8)})`);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      refuse("AUTH_UNAVAILABLE", `token file ${opts.tokenFile} is not owned by the current user`);
    }
    const value = readFileSync(opts.tokenFile, "utf-8").trim();
    if (!TOKEN_SHAPE.test(value)) refuse("AUTH_UNAVAILABLE", `token file ${opts.tokenFile} does not contain a single token`);
    return { source: "token-file", value, origin: opts.tokenFile, expiresInMinutes: null };
  }

  const { dir: configDir, source: configDirSource } = resolveOperatorConfigDir(opts.operatorConfigDir);
  const service = keychainServiceFor(configDir);
  const raw = (opts.keychainRead ?? defaultKeychainRead)(service);
  if (!raw) {
    refuse(
      "AUTH_UNAVAILABLE",
      `no subscription login found for operator config dir ${configDir ?? join(homedir(), ".claude")} (chosen by ${configDirSource}; ` +
        `keychain item "${service}"). ${AUTH_FIXES}`,
    );
  }
  let parsed: { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown } };
  try {
    parsed = JSON.parse(raw);
  } catch {
    refuse("AUTH_UNAVAILABLE", `keychain item "${service}" is not the JSON Claude Code writes; refusing to guess its format`);
  }
  const oauth = parsed.claudeAiOauth;
  const value = typeof oauth?.accessToken === "string" ? oauth.accessToken : "";
  if (!TOKEN_SHAPE.test(value)) refuse("AUTH_UNAVAILABLE", `keychain item "${service}" carries no subscription access token`);
  const expiresAt = typeof oauth?.expiresAt === "number" ? oauth.expiresAt : null;
  const expiresInMinutes = expiresAt === null ? null : Math.floor((expiresAt - now()) / 60_000);
  const needMinutes = Math.ceil(opts.mustLastSeconds / 60) + 5;
  if (expiresInMinutes !== null && expiresInMinutes < needMinutes) {
    refuse(
      "AUTH_UNAVAILABLE",
      `the operator login's access token expires in ${expiresInMinutes} min, less than this trial's ${needMinutes} min budget. ` +
        "The launcher never refreshes it (that would rotate the operator's refresh token); it refreshes during the operator's own " +
        `ordinary use of that account. Or pass --auth-token-file <0600 file> holding a \`claude setup-token\` token. Do not start a harness session outside the launcher.`,
    );
  }
  return { source: "operator-login", value, origin: `keychain:${service}`, expiresInMinutes, configDir: configDir ?? join(homedir(), ".claude"), configDirSource };
}

/** After a run: does the credential appear in any file under these roots? */
export function scanForResidue(value: string, files: string[]): string[] {
  const hits: string[] = [];
  const needle = Buffer.from(value);
  for (const f of files) {
    try {
      const st = statSync(f);
      if (!st.isFile() || st.size > 200 * 1024 * 1024) continue;
      if (readFileSync(f).includes(needle)) hits.push(f);
    } catch {
      /* unreadable files cannot hold a residue we could leak either */
    }
  }
  return hits;
}
