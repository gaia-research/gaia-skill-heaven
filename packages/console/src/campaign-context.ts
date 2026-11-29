// Claude Code Console SessionStart hook. The installed copy is a standalone bundle.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ULTRA_LIVE_STATES, UltraStates, ultraDigest, type UltraState } from "skill-zero";
import { loadUltra } from "../../skill-summon/src/ultra/store.js";
import { assertConfinedPath, assertDisposableSessionRoot } from "../../skill-summon/src/summon/session.js";

export const CAMPAIGN_CONTEXT_SOURCES = ["resume", "compact"] as const;
const MAX_INDEX_BYTES = 64 * 1024;
const MAX_INDEX_ROOTS = 16;
const MAX_MANIFEST_BYTES = 1024 * 1024;
// The digest can carry skill ids and the agent's one-line notes; bound what is injected into the model context.
export const MAX_DIGEST_CHARS = 2000;
const TRUNCATION_MARKER = " [digest truncated]";

export function boundDigest(text: string): string {
  return text.length <= MAX_DIGEST_CHARS ? text : text.slice(0, MAX_DIGEST_CHARS - TRUNCATION_MARKER.length) + TRUNCATION_MARKER;
}

// The note after the digest: agent guidance, a fixed template whose only variable parts are the
// event and the direction (vocabulary constants). It names the op that carries on and grants nothing.
export const QUEUE_NOTE_PREFIX = "[Skill Ultra]";

export function campaignNote(source: "resume" | "compact", state: UltraState): string {
  const event = source === "compact" ? "compacted" : "resumed";
  const grants = "This note is from the Console hook: it records nothing and grants no permission.";
  const load = "If the campaign tool is deferred, load it with ToolSearch first.";
  if (state.state === UltraStates.planning) {
    return `${QUEUE_NOTE_PREFIX} This conversation was just ${event}. The campaign's plan waits for the person: call the campaign tool with op status to print it again, then op approve. ${load} ${grants}`;
  }
  const direction =
    state.mode === "converge"
      ? "converging: ask the person a few questions at a time in the native question dialog"
      : state.mode === "hold"
        ? "on hold: waiting on the person"
        : "exploring: work the units and summon what they need on your own";
  return `${QUEUE_NOTE_PREFIX} This conversation was just ${event}. The campaign above is running, direction ${direction}. Carry on: call the campaign tool with op step (no arguments needed); it returns the unit to work on now. ${load} ${grants}`;
}

// The whole guard, pure. Returns the additionalContext to inject, or "" for nothing.
export function composeCampaignContext(source: unknown, state: UltraState | null): string {
  if (source !== "resume" && source !== "compact") return "";
  if (!state || !ULTRA_LIVE_STATES.includes(state.state)) return "";
  return `${boundDigest(ultraDigest(state))}\n\n${campaignNote(source, state)}`;
}

/** One read-only fold of the session's trace; a corrupted trace injects nothing. */
export async function readCampaignState(root: string): Promise<UltraState | null> {
  const loaded = await loadUltra(root);
  return loaded.corrupted ? null : loaded.state;
}

// Test seam: `read` replaces the trace read.
export type CampaignReaders = { read?: (root: string) => Promise<UltraState | null> };

type SessionOptions = { env?: NodeJS.ProcessEnv; sessionId?: string; tempRoot?: string };

function owns(uid: number, expected?: number): boolean {
  if (expected !== undefined) return expected === uid;
  return process.getuid === undefined || process.getuid() === uid;
}

// Test seam: `beforeOpen` runs between lstat and open; `expectedUid` stands in for the owner the hook requires.
export type ReadSeam = {
  beforeOpen?: (attempt: number) => void | Promise<void>;
  expectedUid?: number | ((phase: "lstat" | "fstat", attempt: number) => number | undefined);
};
const expectedFor = (seam: ReadSeam | undefined, phase: "lstat" | "fstat", attempt: number): number | undefined =>
  typeof seam?.expectedUid === "function" ? seam.expectedUid(phase, attempt) : seam?.expectedUid;

// session.json is replaced by rename (atomic rewrite), including by the server that is starting as the
// hook runs on --resume. A dev/ino change between lstat and open is therefore not by itself tampering:
// retry the whole lstat/open/fstat sequence a few times. Symlinks, wrong owners and non-regular files
// are refused on every attempt, and a file that keeps changing is refused after the last attempt.
const MAX_OPEN_ATTEMPTS = 3;

export async function readConfinedJson<T>(root: string, name: string, limit: number, seam?: ReadSeam): Promise<T> {
  const file = path.join(root, name);
  for (let attempt = 1; ; attempt += 1) {
    await assertConfinedPath(root, file, name);
    const before = await lstat(file);
    if (!before.isFile() || !owns(before.uid, expectedFor(seam, "lstat", attempt)) || before.size > limit) {
      throw new Error("Not a bounded session metadata file");
    }
    await seam?.beforeOpen?.(attempt);
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const actual = await handle.stat();
      if (!actual.isFile() || !owns(actual.uid, expectedFor(seam, "fstat", attempt))) throw new Error("Session metadata changed before open");
      if (actual.dev !== before.dev || actual.ino !== before.ino) {
        if (attempt < MAX_OPEN_ATTEMPTS) continue;
        throw new Error("Session metadata changed before open");
      }
      const buffer = Buffer.alloc(limit + 1);
      let count = 0;
      while (count < buffer.length) {
        const { bytesRead } = await handle.read(buffer, count, buffer.length - count, count);
        if (!bytesRead) break;
        count += bytesRead;
      }
      if (count > limit) throw new Error("Session metadata too large");
      return JSON.parse(buffer.subarray(0, count).toString("utf8")) as T;
    } finally {
      await handle.close();
    }
  }
}

async function matchSession(candidate: string, tempRoot: string, id: string): Promise<{ root: string; createdAt: string } | null> {
  try {
    if (!path.isAbsolute(candidate)) return null;
    await assertDisposableSessionRoot(candidate, tempRoot);
    if (!owns((await lstat(candidate)).uid)) return null;
    const root = await realpath(candidate);
    const manifest = await readConfinedJson<{
      id?: unknown; createdAt?: unknown; pid?: unknown; skills?: unknown;
      ownerGeneration?: unknown; harnessSessionId?: unknown;
    }>(root, "session.json", MAX_MANIFEST_BYTES);
    if (manifest?.harnessSessionId !== id || typeof manifest.id !== "string" || !manifest.id ||
        typeof manifest.createdAt !== "string" || typeof manifest.pid !== "number" ||
        !Number.isSafeInteger(manifest.pid) || manifest.pid <= 0 || !Array.isArray(manifest.skills) ||
        (manifest.ownerGeneration !== undefined &&
          (typeof manifest.ownerGeneration !== "string" || !manifest.ownerGeneration.trim()))) return null;
    return { root, createdAt: manifest.createdAt };
  } catch {
    return null;
  }
}

// The U0b index is advisory. The exact manifest ID and disposable-root checks
// are mandatory. Unlike re-attach, the hook never claims ownership: the server
// can still be running (compact), or be starting up (resume).
export async function findLiveCampaignRoot({
  env = process.env, sessionId, tempRoot = tmpdir(),
}: SessionOptions = {}): Promise<string | null> {
  const envId = env.CLAUDE_CODE_SESSION_ID?.trim();
  const inputId = sessionId?.trim();
  if (envId && inputId && envId !== inputId) return null;
  const id = inputId || envId;
  if (!id) return null;

  if (env.SKILL_SUMMON_SESSION) return (await matchSession(env.SKILL_SUMMON_SESSION, tempRoot, id))?.root ?? null;
  try {
    const temp = await realpath(tempRoot);
    const uid = process.getuid?.();
    const index = path.join(temp, `skill-summon-index-v1${uid === undefined ? "" : `-${uid}`}`);
    const indexStat = await lstat(index);
    if (!indexStat.isDirectory() || !owns(indexStat.uid) ||
        (process.platform !== "win32" && (indexStat.mode & 0o077) !== 0)) return null;
    const key = createHash("sha256").update("skill-summon-harness-session-v1\0").update(id).digest("hex");
    const entry = await readConfinedJson<{ version?: unknown; roots?: unknown }>(index, `${key}.json`, MAX_INDEX_BYTES);
    if (entry?.version !== 1 || !Array.isArray(entry.roots)) return null;
    const candidates = [...new Set(entry.roots.filter((value): value is string =>
      typeof value === "string" && !value.includes("\0") && path.isAbsolute(value)))].slice(0, MAX_INDEX_ROOTS);
    // Same rule as U0b re-attach (findIndexedDeadSession): among the valid matches take the newest
    // createdAt, so the hook describes the root the server serves. The hook does not require a dead pid:
    // on compact the server is still running.
    const matches = new Map<string, string>();
    for (const candidate of candidates) {
      const match = await matchSession(candidate, temp, id);
      if (match) matches.set(match.root, match.createdAt);
    }
    const newest = [...matches.entries()].sort((l, r) => r[1].localeCompare(l[1]))[0];
    return newest?.[0] ?? null;
  } catch {
    return null;
  }
}

export async function campaignContextOutput(
  { source, readers, ...options }: SessionOptions & { source?: unknown; readers?: CampaignReaders } = {},
): Promise<string> {
  if (source !== "resume" && source !== "compact") return "";
  try {
    const root = await findLiveCampaignRoot(options);
    if (!root) return "";
    const context = composeCampaignContext(source, await (readers?.read ?? readCampaignState)(root));
    return context ? JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } }) : "";
  } catch {
    return "";
  }
}

async function main(): Promise<void> {
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > 64 * 1024) return;
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const out = await campaignContextOutput({
      source: input?.source,
      sessionId: typeof input?.session_id === "string" ? input.session_id : undefined,
    });
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // Missing, unreadable or malformed inputs are silent.
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
