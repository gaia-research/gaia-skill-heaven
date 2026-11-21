// Claude Code Console SessionStart hook. The installed copy is a standalone bundle.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CampaignStates, type CampaignStateName } from "skill-zero";
import { readSessionCampaignDigest } from "../../skill-summon/src/campaign/ops/status.js";
import { assertConfinedPath, assertDisposableSessionRoot } from "../../skill-summon/src/summon/session.js";

export const CAMPAIGN_CONTEXT_SOURCES = ["resume", "compact"] as const;
const LIVE_STATES = new Set<CampaignStateName>([
  CampaignStates.recon, CampaignStates.decisions, CampaignStates.executing, CampaignStates.convergence,
]);
const MAX_INDEX_BYTES = 64 * 1024;
const MAX_INDEX_ROOTS = 16;
const MAX_MANIFEST_BYTES = 1024 * 1024;

type SessionOptions = { env?: NodeJS.ProcessEnv; sessionId?: string; tempRoot?: string };

function owns(uid: number): boolean {
  return process.getuid === undefined || process.getuid() === uid;
}

async function readConfinedJson<T>(root: string, name: string, limit: number): Promise<T> {
  const file = path.join(root, name);
  await assertConfinedPath(root, file, name);
  const before = await lstat(file);
  if (!before.isFile() || !owns(before.uid) || before.size > limit) {
    throw new Error("Not a bounded session metadata file");
  }
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const actual = await handle.stat();
    if (!actual.isFile() || !owns(actual.uid) || actual.dev !== before.dev || actual.ino !== before.ino) {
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

async function matchSession(candidate: string, tempRoot: string, id: string): Promise<string | null> {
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
    return root;
  } catch {
    return null;
  }
}

// The U0b index is advisory. The exact manifest ID and disposable-root checks
// are mandatory. Unlike re-attach, the hook never claims ownership: the server
// can still be running (compact), or be starting up (resume). An ambiguous
// index does not tell the hook which of several roots owns this session.
export async function findLiveCampaignRoot({
  env = process.env, sessionId, tempRoot = tmpdir(),
}: SessionOptions = {}): Promise<string | null> {
  const envId = env.CLAUDE_CODE_SESSION_ID?.trim();
  const inputId = sessionId?.trim();
  if (envId && inputId && envId !== inputId) return null;
  const id = inputId || envId;
  if (!id) return null;

  if (env.SKILL_SUMMON_SESSION) return matchSession(env.SKILL_SUMMON_SESSION, tempRoot, id);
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
    const matches = new Set<string>();
    for (const candidate of candidates) {
      const root = await matchSession(candidate, temp, id);
      if (root) matches.add(root);
      if (matches.size > 1) return null;
    }
    return matches.values().next().value ?? null;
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
    return JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: digest.text } });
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
