// A summon never asks for a login (#398). GitHub answers for a missing repository as it does for a
// private one, by asking for a login, and git then waits for a person: on the terminal the harness
// runs in, or in a window. A login that git can use without asking still works.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REMOTE_COMMANDS = new Set(["ls-remote", "clone", "fetch", "pull"]);

/**
 * What to add to `env` for a git command that reaches a repository. A variable the person set stays
 * as it is. LANGUAGE only chooses the language of git's messages, which `gitFailure` reads.
 */
export async function withoutAsking(
  git: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  cwd?: string,
): Promise<NodeJS.ProcessEnv> {
  if (!REMOTE_COMMANDS.has(args[0] ?? "")) return env;
  const added: NodeJS.ProcessEnv = { LANGUAGE: "C" };
  const unlessSet = (name: string, value: string): void => {
    if (process.env[name] === undefined) added[name] = value;
  };
  unlessSet("GIT_TERMINAL_PROMPT", "0");
  unlessSet("GIT_ASKPASS", ""); // Empty: git also skips core.askPass and SSH_ASKPASS, which open a window.
  unlessSet("GCM_INTERACTIVE", "never"); // Git Credential Manager: use what is saved, open no window.
  // ssh asks by itself, for a passphrase or about a host it does not know. This variable wins over
  // the person's GIT_SSH and core.sshCommand, so it is set only when there is neither.
  if (process.env.GIT_SSH === undefined && !(await sshCommand(git, env, cwd))) {
    unlessSet("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
  }
  return { ...env, ...added };
}

async function sshCommand(git: string, env: NodeJS.ProcessEnv, cwd?: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(git, ["config", "--get", "core.sshCommand"], { cwd, env, timeout: 10_000 });
    return stdout.trim();
  } catch {
    return ""; // git exits 1 when it is not set.
  }
}

/** An address without the login in it. */
export function withoutLogin(text: string): string {
  return text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/?#\s'"]*@/giu, "$1");
}

/** git's own line when the repository answered, and it is not there or it wants a login. */
const NOT_FOUND_OR_LOGIN = new RegExp(
  "^(?:" +
    [
      "fatal: could not read (?:Username|Password) for ",
      "fatal: Authentication failed for ",
      "fatal: repository '[^'\\n]*' not found",
      "ERROR: Repository not found", // GitHub, over ssh
      "(?:\\S+: )?Permission denied \\(",
      "Host key verification failed",
    ].join("|") +
    ")[^\\r\\n]*",
  "mu",
);

/** Why a git command failed, for the person: one line when git's reason is a missing login. */
export function gitFailure(args: readonly string[], error: unknown): string {
  const { stderr, message } = error as { stderr?: string; message?: string };
  const line = NOT_FOUND_OR_LOGIN.exec(stderr ?? "")?.[0];
  return withoutLogin(
    line === undefined
      ? `git ${args.join(" ")} failed: ${message ?? String(error)}`
      : `the repository was not found, or it needs a login that git does not have (${line.replace(/^fatal: /u, "").trim()})`,
  );
}
