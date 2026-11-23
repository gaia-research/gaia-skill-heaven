// Claude Code Console SessionStart hook. The installed copy is a standalone bundle.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AgentOps, CampaignStates, type CampaignStateName } from "skill-zero";
import { readSessionCampaignDigest } from "../../skill-summon/src/campaign/ops/status.js";
import { assertConfinedPath, assertDisposableSessionRoot } from "../../skill-summon/src/summon/session.js";

export const CAMPAIGN_CONTEXT_SOURCES = ["resume", "compact"] as const;
const LIVE_STATES = new Set<CampaignStateName>([
  CampaignStates.recon, CampaignStates.decisions, CampaignStates.executing, CampaignStates.convergence,
]);
const MAX_INDEX_BYTES = 64 * 1024;
const MAX_INDEX_ROOTS = 16;
const MAX_MANIFEST_BYTES = 1024 * 1024;
// The digest can carry skill ids from unplanned summons; bound what is injected into the model context.
export const MAX_DIGEST_CHARS = 2000;
const TRUNCATION_MARKER = " [digest truncated]";

export function boundDigest(text: string): string {
  return text.length <= MAX_DIGEST_CHARS ? text : text.slice(0, MAX_DIGEST_CHARS - TRUNCATION_MARKER.length) + TRUNCATION_MARKER;
}

// The queue note (U7H, D-064). Agent-channel guidance printed after the factual digest, separated from it
// by a blank line, only when the verified fold says the campaign is EXECUTING under an approved charter.
// Fixed template: its only variables are the transition and the charter revision, so it is bounded.
// It names the op that continues the queue; it records no decision, changes no charter, grants nothing.
export const QUEUE_NOTE_PREFIX = "[Campaign queue]";
export function campaignQueueNote(source: "resume" | "compact", charterRevision: number): string {
  const event = source === "compact" ? "compacted" : "resumed";
  const next = JSON.stringify(AgentOps.next);
  return `${QUEUE_NOTE_PREFIX} This conversation was just ${event}. The campaign above is ${CampaignStates.executing} under charter r${charterRevision}, which the person already approved. When you continue this campaign's work, your first campaign call is the campaign tool with op ${next}: it returns the work unit to do now. The status above is current, so no ${AgentOps.status} call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op ${next}. This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.`;
}
// Upper bound of any note the template can produce (charter revisions are safe integers).
export const MAX_QUEUE_NOTE_CHARS = campaignQueueNote("compact", Number.MAX_SAFE_INTEGER).length;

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

export async function campaignContextOutput({ source, ...options }: SessionOptions & { source?: unknown } = {}): Promise<string> {
  if (source !== "resume" && source !== "compact") return "";
  try {
    const root = await findLiveCampaignRoot(options);
    if (!root) return "";
    // Use the same read-only verified fold and factual digest as the summon tool.
    // status.json alone is a projection, not evidence of a live campaign.
    const digest = await readSessionCampaignDigest(root);
    if (!digest || !LIVE_STATES.has(digest.state)) return "";
    const executing = digest.state === CampaignStates.executing && digest.approved === true &&
      Number.isSafeInteger(digest.charterRevision) && digest.charterRevision > 0;
    const context = executing
      ? `${boundDigest(digest.text)}\n\n${campaignQueueNote(source, digest.charterRevision)}`
      : boundDigest(digest.text);
    return JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } });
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
