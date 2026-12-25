import { createHash } from "node:crypto";
import { cp, lstat, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";

import { payloadDigest } from "./payload-cache.js";
import { replaceFile } from "./replace-file.js";
import { assertConfinedPath } from "./session-ownership.js";
import { elapsedSeconds, startTiming } from "./timing.js";

export type MaterializeOutcome = {
  path: string;
  materializeSeconds: number;
  fileCount: number;
  sha256: string;
};

/**
 * Copy the validated skill directory (sourceDir) into the session root at
 * destDir. A recursive copy, not a symlink: the session root is disposable
 * and must not leave dangling links once it is removed.
 *
 * `.git` directories are excluded — relevant only when a skill's subpath is
 * the repo root itself, in which case the source directory IS the cloned
 * repo and would otherwise drag its whole git history into the copy.
 *
 * Symlinks are rejected, not copied. A skill is fetched from an untrusted
 * remote; if its tree contained a symlink (e.g. a `SKILL.md` pointing at
 * `/etc/passwd` or `../../secret`) `cp` would faithfully reproduce the link
 * inside the session, and the card returned to the agent would instruct it to
 * read a path outside the summoned payload. Copying with dereference disabled
 * and refusing any symlink keeps the materialized skill confined to its own
 * contents.
 */
export async function materializeSkillDir(
  sourceDir: string,
  destDir: string,
): Promise<MaterializeOutcome> {
  const startedAt = startTiming();
  // Check the source before copying it. A symlink at the source root or in a
  // nested directory must not be followed into an external tree.
  await rejectSymlinks(sourceDir);
  await cp(sourceDir, destDir, {
    recursive: true,
    dereference: false,
    filter: (source) => {
      if (path.basename(source) === ".git") return false;
      return true;
    },
  });
  await rejectSymlinks(destDir);
  const materializeSeconds = elapsedSeconds(startedAt);
  const skillContent = await readFile(path.join(destDir, "SKILL.md"));
  const sha256 = createHash("sha256").update(skillContent).digest("hex");
  const fileCount = await countFiles(destDir);
  return { path: destDir, materializeSeconds, fileCount, sha256 };
}

/**
 * Move a finished copy to its place in the session `root`. What was delivered there before does not mix
 * with it, stays as it is when it has the same files (another summon can have just delivered it), and
 * is set aside and not deleted first, so that it is back in its place when the move does not work.
 */
export async function putInPlace(copy: string, place: string, root: string): Promise<void> {
  const files = await payloadDigest(copy, { executable: true });
  // The checks are repeated directly before each step that changes something.
  const move = async (from: string, to: string) => {
    await assertConfinedPath(root, from, "Materialization path");
    await assertConfinedPath(root, to, "Materialization path");
    await replaceFile(from, to);
  };
  for (let attempt = 1; ; attempt += 1) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 2 * attempt));
    const aside = `${copy}-old-${attempt}`;
    try {
      await assertConfinedPath(root, place, "Materialization path");
      if ((await payloadDigest(place, { executable: true }).catch(() => undefined)) === files) return;
      if (await exists(place)) await move(place, aside);
    } catch (error) {
      if (attempt < ATTEMPTS && isOnTheMove(error)) continue;
      throw error;
    }
    let failure: unknown;
    let taken = false;
    try {
      await move(copy, place);
    } catch (error) {
      failure = error;
      // Another summon of this skill can have put its copy there since. Then the old one is not needed.
      // It can be on its way out again already, so the reason counts too.
      taken = isOnTheMove(error) || (await exists(place));
      if (!taken && (await exists(aside))) {
        await move(aside, place).catch(async (problem: unknown) => {
          if (!(await exists(place))) throw problem;
        });
      }
    }
    // One that is still open on Windows stays in the session's cache folder, which goes with the session.
    await assertConfinedPath(root, aside, "Materialization path");
    await rm(aside, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {});
    if (failure === undefined) return;
    if (!taken || attempt >= ATTEMPTS) throw failure;
  }
}

const ATTEMPTS = 20;

/** What a step says when another summon moved the folder during it. EBADF is what Windows says of its path. */
function isOnTheMove(error: unknown): boolean {
  return ["ENOTEMPTY", "EEXIST", "ENOENT", "EBADF"].includes((error as NodeJS.ErrnoException).code ?? "");
}

async function exists(target: string): Promise<boolean> {
  return lstat(target).then(() => true, () => false);
}

/**
 * Walk the materialized tree and refuse if any entry is a symlink. `cp` with
 * `dereference: false` copies links verbatim rather than following them, so the
 * only way a symlink lands here is a malicious skill payload — reject the whole
 * materialization so a link can never redirect a later `readFile` outside it.
 */
async function rejectSymlinks(dir: string): Promise<void> {
  const root = await lstat(dir);
  if (root.isSymbolicLink() || !root.isDirectory()) {
    throw new Error(
      `refusing to materialize skill: '${dir}' is not a real directory.`,
    );
  }
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(
        `refusing to materialize skill: '${full}' is a symlink, which could redirect reads outside the summoned payload.`,
      );
    }
    if (entry.isDirectory()) await rejectSymlinks(full);
  }
}

export async function countFiles(dir: string): Promise<number> {
  let count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += await countFiles(full);
    else count += 1;
  }
  return count;
}
