// Finds this conversation's summon session for the statusline, read-only.
//
// The summon engine keeps a private index in the temp dir, one file per harness
// session id, listing the session roots it opened for it
// (packages/skill-summon/src/summon/session.ts). Claude Code gives the statusline
// that same id on stdin. This is a second, small reader on purpose: the statusline
// runs on every prompt render, and the engine's own resolver can create a session.
// packages/claude-zero/test/summon-root.test.ts holds it to what the engine writes.
//
// Every answer but a verified match is null, which renders as unknown. In
// particular "no entry" is not 0: after /clear the id is new while the running
// server still uses the old one. Two running servers for one conversation (the same
// conversation resumed in a second terminal) are unknown too: nothing on stdin says
// which of them this statusline belongs to. Before the second one has summoned, only the
// first has a session, so both terminals show its count.

import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { isZombie } from "../../skill-summon/src/summon/zombie.js";

const MAX_INDEX_BYTES = 64 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_ROOTS = 16;

const owned = (uid: number): boolean => process.getuid === undefined || uid === process.getuid();

function readJson(path: string, maxBytes: number): Record<string, unknown> | null {
  const stat = lstatSync(path);
  if (!stat.isFile() || !owned(stat.uid) || stat.size > maxBytes) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
}

export function findSummonRoot(sessionId: unknown, tempRoot: string = tmpdir()): string | null {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const id = sessionId.trim();
  try {
    const temp = realpathSync(tempRoot);
    const uid = process.getuid?.();
    const index = join(temp, `skill-summon-index-v1${uid === undefined ? "" : `-${uid}`}`);
    const stat = lstatSync(index);
    if (!stat.isDirectory() || !owned(stat.uid)) return null;
    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) return null;

    const key = createHash("sha256").update("skill-summon-harness-session-v1\0").update(id).digest("hex");
    const entry = readJson(join(index, `${key}.json`), MAX_INDEX_BYTES);
    if (entry?.version !== 1 || !Array.isArray(entry.roots)) return null;

    if (entry.roots.length > MAX_ROOTS) return null;
    const found = [...new Set(entry.roots)].map((root) => sessionAt(root, temp, id)).filter((s) => s !== null);
    const running = found.filter((s) => s.running);
    if (running.length > 1) return null;
    // With none running, the newest is the one a resume picks up again.
    const pool = running.length ? running : found;
    return pool.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.root ?? null;
  } catch {
    return null;
  }
}

/** The session at `root` when it is a real session dir of ours for `id`, else null. */
function sessionAt(root: unknown, temp: string, id: string): { root: string; createdAt: string; running: boolean } | null {
  try {
    if (typeof root !== "string" || !isAbsolute(root) || !basename(root).startsWith("skill-summon-session-")) return null;
    // Exact, so neither a symlink nor a trailing slash that would follow one gets through.
    if (realpathSync(root) !== join(temp, basename(root))) return null;
    const stat = lstatSync(root);
    if (!stat.isDirectory() || !owned(stat.uid)) return null;
    const manifest = readJson(join(root, "session.json"), MAX_MANIFEST_BYTES);
    if (manifest?.harnessSessionId !== id || typeof manifest.createdAt !== "string") return null;
    return { root, createdAt: manifest.createdAt, running: isRunning(manifest.pid) };
  } catch {
    return null;
  }
}

/**
 * Stopped means no such process, or one that exited and was not reaped: the engine's
 * own rule. Anything unclear counts as running. A reused pid therefore keeps a dead
 * session current until the next summon.
 */
function isRunning(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return !isZombie(pid);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
