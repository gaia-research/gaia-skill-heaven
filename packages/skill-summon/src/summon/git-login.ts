// A summon never asks for a login (#398). GitHub answers for a missing repository as it does for a
// private one, by asking for a login, and git then waits for a person: on the terminal the harness
// runs in, or in a window. A login that git can use without asking still works.

import { execFile, type PromiseWithChild } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * `env` for a git command, with which it asks nothing. For every command: a checkout can reach a
 * server too, through a filter such as git-lfs. A variable the person set stays as it is. LANGUAGE
 * only chooses the language of git's messages, which `gitFailure` reads.
 */
export async function withoutAsking(
  git: string,
  env: NodeJS.ProcessEnv,
  cwd?: string,
): Promise<NodeJS.ProcessEnv> {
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

/**
 * An address without the login in it. A password can hold a quote, and one typed as it is also `/`,
 * `?` or `#`; `:` and digits before a `/` are a port.
 */
export function withoutLogin(text: string): string {
  return text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)(?:[^/?#\s]*:(?!\d+[/?#])\S*|[^/?#\s]*)@/giu, "$1");
}

/** git's own line when the repository answered, and it is not there or it wants a login. */
const NOT_FOUND_OR_LOGIN = new RegExp(
  "^(?:" +
    [
      "fatal: could not read (?:Username|Password) for ",
      "fatal: Authentication failed for ",
      "fatal: repository '[^\\n]*' not found",
      "ERROR: Repository not found", // GitHub, over ssh
      "(?:\\S+: )?Permission denied \\(",
      "Host key verification failed",
    ].join("|") +
    ")[^\\r\\n]*",
  "mu",
);

/** More than this of what git or a server wrote helps nobody, and long text takes long to clean. */
const TEXT_LIMIT = 4000;
/** So much of that is kept from the end, where git itself says why it stopped. */
const END_LIMIT = 1000;

/** Text that git or a server wrote, as one line without control characters. */
export function oneLine(text: string): string {
  return shortened(text)
    .trim()
    .replace(/\s*[\r\n\u2028\u2029]+\s*/gu, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Without its middle. Cut between two words, so that a login is never cut off from the "@" it is recognised by. */
function shortened(text: string): string {
  if (text.length <= TEXT_LIMIT) return text;
  const start = /^[^]*[ \n]/u.exec(text.slice(0, TEXT_LIMIT - END_LIMIT))?.[0] ?? "";
  const end = /[ \n][^]*$/u.exec(text.slice(-END_LIMIT))?.[0] ?? "";
  return `${start}…${end}`;
}

/** Why a git command failed, for the person, in one line. */
export function gitFailure(args: readonly string[], error: unknown): string {
  const { killed, stderr = "", message } = error as { killed?: boolean; stderr?: string; message?: string };
  const line = NOT_FOUND_OR_LOGIN.exec(stderr)?.[0];
  return withoutLogin(oneLine(
    killed === true
      ? `git ${args.join(" ")} was stopped: it got no answer in time`
      : /^@ +WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! +@/mu.test(stderr)
        ? "the server's host key is not the one this computer knows, so ssh did not trust it"
        : line === undefined
          ? `git ${args.join(" ")} failed: ${message ?? String(error)}`
          : `the repository was not found, or it needs a login that git does not have (${line.replace(/^fatal: /u, "").trim()})`,
  ));
}

/**
 * Stops git after `ms`, and on Linux and macOS the programs it started: one that asks for a login
 * outlives git otherwise. A git that was stopped fails with `killed`, as with execFile's own time
 * limit. Then our ends of its pipes are closed, because a program that is left can hold them open.
 */
export async function withinTime<T>(running: PromiseWithChild<T>, ms: number): Promise<T> {
  const { child } = running;
  const ended = (): boolean => child.exitCode !== null || child.signalCode !== null;
  let stopped = false;
  const stop = async (): Promise<void> => {
    const started = ended() ? [] : await startedBy(child.pid!);
    // Once git has ended, its id can be another program's, and so can what was found under it.
    if (!ended()) {
      stopped = true;
      child.kill();
      for (const pid of started) {
        try {
          process.kill(pid);
        } catch {
          // It has ended.
        }
      }
    }
    child.stdout?.destroy();
    child.stderr?.destroy();
  };
  const timer = setTimeout(() => void stop(), ms);
  try {
    return await running;
  } catch (error) {
    throw stopped ? Object.assign(error as Error, { killed: true }) : error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The programs that a running program started, and those they started. None on Windows: it keeps the
 * id of a parent that has ended, so an unrelated program can look like a child there.
 */
async function startedBy(pid: number): Promise<number[]> {
  if (process.platform === "win32") return [];
  try {
    const { stdout } = await execFileAsync("/bin/ps", ["-A", "-o", "pid=,ppid="], { timeout: 10_000 });
    const rows = stdout.trim().split("\n").map((row) => row.trim().split(/\s+/u).map(Number));
    const found = [pid];
    for (const parent of found) found.push(...rows.filter((row) => row[1] === parent).map((row) => row[0]!));
    return found.slice(1);
  } catch {
    return []; // Then only git itself is stopped.
  }
}
