import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { gitFailure, oneLine, withinTime, withoutAsking, withoutLogin } from "./git-login.js";
import { elapsedSeconds, startTiming } from "./timing.js";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 60_000;
/** How long a repository may take to answer when a saved copy can be used instead (#396). */
export const SHORT_WAIT_MS = 10_000;
const COMMIT_SHA = /^[0-9a-f]{40}$/i;

/** The network did not get us to the repository. One that answers, also with a refusal, is not this. */
export class RepositoryUnreachableError extends Error {
  /** Set when nothing came back within this time. The repository may only be slow. */
  readonly waitedSeconds: number | undefined;
  constructor(message: string, waitedSeconds?: number) {
    super(message);
    this.waitedSeconds = waitedSeconds;
  }
}

/**
 * What git prints when there was no connection. Only at the start of git's own lines, because a
 * server can send text of its own, which git prints after "remote: ". So no `m` flag: with it, `^`
 * also matches after a lone carriage return.
 */
const UNREACHABLE =
  /(?:^|\n)(?:fatal: unable to access '[^'\n]*': (?:Could not resolve (?:host|proxy)\b|Failed to connect to |Could(?:n't| not) connect to server|(?:Connection|Operation|Resolving) timed out)|ssh: (?:Could not resolve hostname |connect to host \S+ port \d+: ))[^\r\n]*/u;

/** Addresses that git reads itself: a path, git@host:path, or one of these schemes. */
const PLAIN_ADDRESS = /^(?:(?:https?|ftps?|ssh|git|git\+ssh|ssh\+git|file):\/\/|(?![a-z0-9+.-]*::)(?![a-z0-9+.-]*:\/\/))/iu;

/**
 * For any other address git starts a helper program. A catalog must not choose one, so git is told that
 * the address did not come from the person: it then uses only helpers they allowed for that case
 * (protocol.<name>.allow = always).
 */
function addressRule(repoUrl: string): NodeJS.ProcessEnv {
  return PLAIN_ADDRESS.test(repoUrl) ? {} : { GIT_PROTOCOL_FROM_USER: "0" };
}

export type CloneOutcome = {
  path: string;
  cloneSeconds: number;
  /** false = freshly cloned ("cold"), true = existing cache reused via pull ("warm"). */
  warm: boolean;
  commit: string;
};

/** Remove transient clone scaffolding after its payload has been extracted. */
export async function discardCachedRepo(cacheDir: string): Promise<void> {
  await rm(cacheDir, { recursive: true, force: true });
}

/**
 * Ensure repoUrl@branch is checked out at cacheDir, mirroring install.py's
 * `_install_single` caching step: clone if absent, `git pull` if a valid
 * cache exists, and repair (rmtree + re-clone) a partial cache or a failed
 * pull rather than trusting it as-is.
 */
export async function ensureCachedRepo(
  cacheDir: string,
  repoUrl: string,
  branch: string | null,
): Promise<CloneOutcome> {
  const startedAt = startTiming();

  const exists = await pathExists(cacheDir);
  const validRepo = exists && (await pathExists(path.join(cacheDir, ".git")));
  if (exists && !validRepo) {
    await rm(cacheDir, { recursive: true, force: true });
  }

  let warm: boolean;
  if (!(await pathExists(cacheDir))) {
    await cloneRepo(repoUrl, branch, cacheDir);
    warm = false;
  } else if (branch && COMMIT_SHA.test(branch)) {
    // Commit-pinned fleet cache: checked out detached with no upstream, so
    // `git pull` always fails here. Reuse as-is when already at that commit
    // (the common case — no network call needed); otherwise re-fetch the
    // pinned commit into the existing directory rather than re-cloning.
    warm = await tryReuseCommitPinnedCache(cacheDir, repoUrl, branch);
    if (!warm) {
      await rm(cacheDir, { recursive: true, force: true });
      await cloneRepo(repoUrl, branch, cacheDir);
    }
  } else {
    try {
      await runGit(["pull"], cacheDir, addressRule(repoUrl));
      warm = true;
    } catch {
      await rm(cacheDir, { recursive: true, force: true });
      await cloneRepo(repoUrl, branch, cacheDir);
      warm = false;
    }
  }

  const commit = await gitOutput(["rev-parse", "HEAD"], cacheDir);
  return {
    path: cacheDir,
    cloneSeconds: elapsedSeconds(startedAt),
    warm,
    commit,
  };
}

/** Whether a link names a fixed commit instead of a branch or tag. */
export function isCommit(branch: string | null): branch is string {
  return branch !== null && COMMIT_SHA.test(branch);
}

/**
 * Resolve the remote commit so cache lookup cannot silently use a stale branch payload.
 * Throws RepositoryUnreachableError when the network does not get there, or nothing comes back in time.
 */
export async function resolveRemoteCommit(
  repoUrl: string,
  branch: string | null,
  waitMs = GIT_TIMEOUT_MS,
): Promise<string> {
  if (branch && COMMIT_SHA.test(branch)) return branch.toLowerCase();
  const refs = branch
    ? [`refs/heads/${branch}`, `refs/tags/${branch}^{}`, `refs/tags/${branch}`]
    : ["HEAD"];
  // git reads the settings of the repository it is run in. This is a question about a
  // remote, so it is asked from an empty folder, not from the person's project.
  const empty = await realpath(await mkdtemp(path.join(tmpdir(), "skill-summon-git-")));
  let output: string;
  try {
    const args = ["ls-remote", "--exit-code", "--", repoUrl, ...refs];
    const env = { ...addressRule(repoUrl), GIT_CEILING_DIRECTORIES: path.dirname(empty), GIT_DIR: undefined };
    try {
      // First with no sign-in, which can wait for the person, so that a wait is the network's; and in
      // English, so that the reason can be read.
      output = await gitOutput(["-c", "credential.helper=", ...args], empty, {
        ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GCM_INTERACTIVE: "never",
      }, waitMs);
    } catch (error) {
      const { killed, stderr } = (error as Error).cause as { killed?: boolean; stderr?: string } ?? {};
      if (killed === true) throw new RepositoryUnreachableError(`no answer within ${waitMs / 1000} seconds`, waitMs / 1000);
      const reason = UNREACHABLE.exec(stderr ?? "")?.[0];
      if (reason !== undefined) throw new RepositoryUnreachableError(withoutLogin(oneLine(reason.replace(/^\n?(?:fatal: )?/u, ""))));
      // It answered. Git may need the person to sign in, so it is asked as git asks on its own.
      output = await gitOutput(args, empty, env);
    }
  } finally {
    await rm(empty, { recursive: true, force: true }).catch(() => {});
  }
  const lines = output.split("\n").filter(Boolean);
  const preferred = branch
    ? (lines.find((line) => line.endsWith(`refs/heads/${branch}`)) ??
      lines.find((line) => line.endsWith(`refs/tags/${branch}^{}`)) ??
      lines[0])
    : lines[0];
  const commit = preferred?.split(/\s+/u)[0];
  if (!commit)
    throw new Error(`git ls-remote returned no commit for ${repoUrl}`);
  return commit;
}

/** True if cacheDir already holds (or now holds, after a targeted fetch) the pinned commit. */
async function tryReuseCommitPinnedCache(
  cacheDir: string,
  repoUrl: string,
  commit: string,
): Promise<boolean> {
  try {
    const currentCommit = await gitOutput(["rev-parse", "HEAD"], cacheDir);
    if (currentCommit.toLowerCase() === commit.toLowerCase()) return true;
    await runGit(["fetch", "--depth", "1", "origin", commit], cacheDir, addressRule(repoUrl));
    await runGit(["checkout", "--detach", "FETCH_HEAD"], cacheDir);
    return true;
  } catch {
    return false;
  }
}

async function cloneRepo(
  repoUrl: string,
  branch: string | null,
  dest: string,
): Promise<void> {
  await mkdir(path.dirname(dest), { recursive: true });
  if (branch && COMMIT_SHA.test(branch)) {
    await mkdir(dest, { recursive: true });
    await runGit(["init"], dest);
    await runGit(["remote", "add", "--", "origin", repoUrl], dest);
    await runGit(["fetch", "--depth", "1", "origin", branch], dest, addressRule(repoUrl));
    await runGit(["checkout", "--detach", "FETCH_HEAD"], dest);
    return;
  }
  const args = ["clone", "--single-branch", "--depth", "1"];
  if (branch) args.push("-b", branch);
  args.push("--", repoUrl, dest);
  await runGit(args, undefined, addressRule(repoUrl));
}

/**
 * The full path of the person's git, from the absolute folders on PATH. A bare name can also be
 * looked up in the folder the command runs in: always on Windows, elsewhere with "." on PATH.
 */
export async function gitProgram(
  searchPath = process.env.PATH || (process.platform === "win32" ? "" : "/usr/bin:/bin"),
): Promise<string> {
  const name = process.platform === "win32" ? "git.exe" : "git";
  for (const entry of searchPath.split(path.delimiter)) {
    const dir = entry.replace(/^"(.*)"$/u, "$1");
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, name);
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // Not in this folder.
    }
  }
  throw new Error("git was not found on PATH.");
}

async function runGit(args: string[], cwd?: string, env?: NodeJS.ProcessEnv): Promise<void> {
  await gitOutput(args, cwd, env);
}

async function gitOutput(args: string[], cwd?: string, env?: NodeJS.ProcessEnv, timeout = GIT_TIMEOUT_MS): Promise<string> {
  try {
    // Summoned bytes are content-pinned, so a checkout must be the committed
    // bytes on every OS: Git for Windows would otherwise write CRLF (#41).
    const git = await gitProgram();
    const { stdout } = await withinTime(execFileAsync(git, ["-c", "core.autocrlf=false", "-c", "core.eol=lf", ...args], {
      cwd,
      env: await withoutAsking(git, { ...process.env, ...env }, cwd),
    }), timeout);
    return stdout.trim();
  } catch (error) {
    throw new Error(gitFailure(args, error), { cause: error });
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

