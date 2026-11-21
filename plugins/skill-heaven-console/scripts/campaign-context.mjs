// Skill Heaven console: read-only SessionStart (resume|compact) campaign context hook.
//
// Reads only confined session/campaign artifacts using U0b's disposable-root and
// session-id checks. Emits the L1 campaign digest on stdout ONLY when this
// session has a live campaign (RECON, DECISIONS, EXECUTING, CONVERGENCE), and
// emits nothing otherwise. Never writes, never creates a campaign, never widens
// anything, and never touches ~/.claude.

import { createHash } from "node:crypto";
import { constants, realpathSync } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CAMPAIGN_CONTEXT_SOURCES = Object.freeze(["resume", "compact"]);
export const LIVE_CAMPAIGN_STATES = Object.freeze([
  "RECON",
  "DECISIONS",
  "EXECUTING",
  "CONVERGENCE",
]);

const SESSION_DIR_PREFIX = "skill-summon-session-";
const SESSION_INDEX_DIR_PREFIX = "skill-summon-index-v1";
const MANIFEST_FILE = "session.json";
const CAMPAIGN_DIR_NAME = "campaign";
const CAMPAIGN_TRACE_FILE = "trace.jsonl";
const CAMPAIGN_EVIDENCE_FILE = "evidence.jsonl";
const CAMPAIGN_STATUS_FILE = "status.json";
const CONTROLLER_STATUS_SCHEMA = "skill-heaven/controller-status/v1";

const MAX_INDEX_ENTRY_BYTES = 64 * 1024;
const MAX_INDEX_ROOTS_PER_ID = 16;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_CAMPAIGN_FILE_BYTES = 2 * 1024 * 1024;

const STEERING_RUNGS = new Set(["zero", "low", "med", "high", "xhigh", "max", "ultra"]);
const CAMPAIGN_CHANNELS = new Set(["agent", "operator", "engine", "none"]);
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isPlainObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * @param {number} uid
 * @returns {boolean}
 */
function isCurrentProcessUid(uid) {
  const currentUid = process.getuid?.();
  return currentUid === undefined || uid === currentUid;
}

/**
 * @param {string} parent
 * @param {string} child
 * @returns {boolean}
 */
function isWithin(parent, child) {
  const rel = path.relative(parent, child);
  return (
    rel === "" ||
    (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel))
  );
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function collapseLineControls(value) {
  let out = "";
  for (const ch of String(value ?? "")) {
    if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else {
      const code = ch.codePointAt(0) ?? 0;
      const unsafe =
        code < 0x20 ||
        code === 0x7f ||
        (code >= 0x80 && code <= 0x9f) ||
        (code >= 0xd800 && code <= 0xdfff) ||
        code === 0x2028 ||
        code === 0x2029;
      out += unsafe ? `\\u${code.toString(16).padStart(4, "0")}` : ch;
    }
  }
  return out;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function canonicalCampaignJson(value) {
  /** @param {unknown} v @returns {unknown} */
  const sort = (v) =>
    Array.isArray(v)
      ? v.map(sort)
      : isPlainObject(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sort(v[k])]),
          )
        : v;
  return JSON.stringify(sort(value));
}

/**
 * @param {string} value
 * @returns {string}
 */
function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * @returns {string}
 */
function sessionIndexDirName() {
  const uid = process.getuid?.();
  return uid === undefined
    ? SESSION_INDEX_DIR_PREFIX
    : `${SESSION_INDEX_DIR_PREFIX}-${uid}`;
}

/**
 * @param {string} harnessSessionId
 * @returns {string}
 */
function harnessSessionIndexKey(harnessSessionId) {
  return createHash("sha256")
    .update("skill-summon-harness-session-v1\0")
    .update(harnessSessionId, "utf8")
    .digest("hex");
}

/**
 * Cheap synchronous disposable-root predicate matching U0b's session.ts.
 * Async physical validation is always performed before reading any file.
 * @param {string} root
 * @param {string} [tempRoot]
 * @returns {boolean}
 */
export function isDisposableSessionRoot(root, tempRoot = tmpdir()) {
  if (typeof root !== "string" || root.length === 0 || root.includes("\0")) {
    return false;
  }
  const resolved = path.resolve(root);
  const name = path.basename(resolved);
  if (!name.startsWith(SESSION_DIR_PREFIX)) return false;
  if (path.dirname(resolved) === path.resolve(tempRoot)) return true;
  try {
    return realpathSync(path.dirname(resolved)) === realpathSync(tempRoot);
  } catch {
    return false;
  }
}

/**
 * @param {string} root
 * @param {string} [tempRoot]
 * @returns {Promise<string>}
 */
async function resolveValidatedDisposableSessionRoot(root, tempRoot = tmpdir()) {
  if (!isDisposableSessionRoot(root, tempRoot)) {
    throw new Error("Session root is not a disposable temp-root child.");
  }
  const rootStat = await lstat(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Session root must be a real directory.");
  }
  const [rootReal, tempReal] = await Promise.all([realpath(root), realpath(tempRoot)]);
  if (
    path.dirname(rootReal) !== tempReal ||
    !path.basename(rootReal).startsWith(SESSION_DIR_PREFIX)
  ) {
    throw new Error("Session root resolves outside disposable temp-root namespace.");
  }
  return rootReal;
}

/**
 * @param {string} root
 * @param {string} target
 * @returns {Promise<void>}
 */
async function assertConfinedPath(root, target) {
  const rootResolved = path.resolve(root);
  const targetResolved = path.resolve(target);
  if (!isWithin(rootResolved, targetResolved)) {
    throw new Error("Path escapes root.");
  }
  const rootReal = await realpath(rootResolved);
  let current = targetResolved;
  while (true) {
    let st;
    try {
      st = await lstat(current);
    } catch (error) {
      const code = /** @type {NodeJS.ErrnoException | undefined} */ (error)?.code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
      if (current === rootResolved) throw error;
      current = path.dirname(current);
      continue;
    }
    if (st.isSymbolicLink()) {
      throw new Error("Path traverses a symlink.");
    }
    if (current !== targetResolved && !st.isDirectory()) {
      throw new Error("Path traverses a non-directory.");
    }
    if (current === rootResolved) return;
    const currentReal = await realpath(current);
    if (!isWithin(rootReal, currentReal)) {
      throw new Error("Path resolves outside root.");
    }
    current = path.dirname(current);
  }
}

/**
 * @param {string} tempRoot
 * @param {string} metadataDir
 * @returns {Promise<void>}
 */
async function assertConfinedPrivateMetadataDir(tempRoot, metadataDir) {
  const dirStat = await lstat(metadataDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error("Metadata dir must be a real directory.");
  }
  if (!isCurrentProcessUid(dirStat.uid)) {
    throw new Error("Metadata dir has unexpected owner.");
  }
  if (process.platform !== "win32" && (dirStat.mode & 0o077) !== 0) {
    throw new Error("Metadata dir has group or other permissions.");
  }
  const [tempReal, dirReal] = await Promise.all([
    realpath(tempRoot),
    realpath(metadataDir),
  ]);
  if (
    path.dirname(dirReal) !== tempReal ||
    path.basename(dirReal) !== path.basename(metadataDir)
  ) {
    throw new Error("Metadata dir resolves outside tempRoot.");
  }
}

/**
 * @param {string} root
 * @param {string} targetPath
 * @param {number} maxBytes
 * @param {boolean} [requireCurrentUid]
 * @returns {Promise<string>}
 */
async function readBoundedConfinedFile(
  root,
  targetPath,
  maxBytes,
  requireCurrentUid = false,
) {
  await assertConfinedPath(root, targetPath);
  const st = await lstat(targetPath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error("Target is not a regular file.");
  }
  if (requireCurrentUid && !isCurrentProcessUid(st.uid)) {
    throw new Error("Target has unexpected owner.");
  }
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  const handle = await open(targetPath, flags);
  try {
    const openedStat = await handle.stat();
    if (!openedStat.isFile()) {
      throw new Error("Opened target is not a regular file.");
    }
    if (requireCurrentUid && !isCurrentProcessUid(openedStat.uid)) {
      throw new Error("Opened target has unexpected owner.");
    }
    if (openedStat.size > maxBytes) {
      throw new Error("File exceeds maximum size.");
    }
    const maxRead = maxBytes + 1;
    const buffer = Buffer.allocUnsafe(maxRead);
    let totalBytes = 0;
    while (totalBytes < maxRead) {
      const { bytesRead } = await handle.read(
        buffer,
        totalBytes,
        maxRead - totalBytes,
        totalBytes,
      );
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
    }
    if (totalBytes > maxBytes) {
      throw new Error("File read exceeded maximum size.");
    }
    return buffer.subarray(0, totalBytes).toString("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * @typedef {{ id: string; createdAt: string; pid: number; skills: unknown[]; harnessSessionId?: string }} ParsedManifest
 */

/**
 * @param {unknown} raw
 * @returns {ParsedManifest | null}
 */
function parseSessionManifest(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (typeof raw.createdAt !== "string") return null;
  if (
    typeof raw.pid !== "number" ||
    !Number.isSafeInteger(raw.pid) ||
    raw.pid <= 0
  ) {
    return null;
  }
  if (!Array.isArray(raw.skills)) return null;
  if (
    raw.harnessSessionId !== undefined &&
    (typeof raw.harnessSessionId !== "string" ||
      raw.harnessSessionId.trim().length === 0)
  ) {
    return null;
  }
  return /** @type {ParsedManifest} */ (raw);
}

/**
 * @param {string} sessionRoot
 * @param {string} tempRoot
 * @returns {Promise<{ root: string; manifest: ParsedManifest } | null>}
 */
async function readValidSessionManifest(sessionRoot, tempRoot) {
  try {
    const realRoot = await resolveValidatedDisposableSessionRoot(sessionRoot, tempRoot);
    const manifestPath = path.join(realRoot, MANIFEST_FILE);
    const raw = await readBoundedConfinedFile(realRoot, manifestPath, MAX_MANIFEST_BYTES);
    const parsed = parseSessionManifest(JSON.parse(raw));
    return parsed ? { root: realRoot, manifest: parsed } : null;
  } catch {
    return null;
  }
}

/**
 * @param {unknown} raw
 * @returns {string[] | null}
 */
function parseIndexEntry(raw) {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== 1 || !Array.isArray(raw.roots)) return null;
  /** @type {string[]} */
  const roots = [];
  const seen = new Set();
  for (const item of raw.roots) {
    if (
      typeof item !== "string" ||
      item.length === 0 ||
      item.includes("\0") ||
      !path.isAbsolute(item)
    ) {
      continue;
    }
    if (seen.has(item)) continue;
    seen.add(item);
    roots.push(item);
    if (roots.length >= MAX_INDEX_ROOTS_PER_ID) break;
  }
  return roots;
}

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined> | undefined} env
 * @param {string | undefined} sessionId
 * @returns {string | null}
 */
function resolveHarnessSessionId(env, sessionId) {
  const envId =
    typeof env?.CLAUDE_CODE_SESSION_ID === "string"
      ? env.CLAUDE_CODE_SESSION_ID.trim()
      : "";
  const inputId = typeof sessionId === "string" ? sessionId.trim() : "";
  if (envId && inputId && envId !== inputId) return null;
  const resolved = envId || inputId;
  return resolved.length > 0 ? resolved : null;
}

/**
 * Locate the live session root for this harness session using U0b's
 * disposable-root and session-id checks (never scanning tempRoot).
 * Unlike U0b's dead-PID re-attach, accepts both live PIDs (/compact) and
 * dead/re-attached PIDs (--resume).
 * @param {{ env?: NodeJS.ProcessEnv | Record<string, string | undefined>; sessionId?: string; tempRoot?: string }} [options]
 * @returns {Promise<string | null>}
 */
export async function findLiveCampaignRoot({
  env = process.env,
  sessionId,
  tempRoot = tmpdir(),
} = {}) {
  const harnessSessionId = resolveHarnessSessionId(env, sessionId);
  if (!harnessSessionId) return null;

  const existingRoot =
    typeof env?.SKILL_SUMMON_SESSION === "string"
      ? env.SKILL_SUMMON_SESSION.trim()
      : "";
  if (existingRoot) {
    const loaded = await readValidSessionManifest(existingRoot, tempRoot);
    if (!loaded || loaded.manifest.harnessSessionId !== harnessSessionId) {
      return null;
    }
    return loaded.root;
  }

  const indexDir = path.join(tempRoot, sessionIndexDirName());
  try {
    await assertConfinedPrivateMetadataDir(tempRoot, indexDir);
  } catch {
    return null;
  }

  const key = harnessSessionIndexKey(harnessSessionId);
  const entryPath = path.join(indexDir, `${key}.json`);
  let roots;
  try {
    const raw = await readBoundedConfinedFile(
      indexDir,
      entryPath,
      MAX_INDEX_ENTRY_BYTES,
      true,
    );
    roots = parseIndexEntry(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!roots || roots.length === 0) return null;

  /** @type {{ root: string; createdAt: string }[]} */
  const matches = [];
  for (const candidateRoot of roots) {
    const loaded = await readValidSessionManifest(candidateRoot, tempRoot);
    if (!loaded || loaded.manifest.harnessSessionId !== harnessSessionId) {
      continue;
    }
    matches.push({
      root: loaded.root,
      createdAt: loaded.manifest.createdAt,
    });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return matches[0].root;
}

/**
 * @param {string} raw
 * @returns {string[] | null}
 */
function splitNonEmptyLines(raw) {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const normalized = raw.endsWith("\r\n")
    ? raw.slice(0, -2)
    : raw.endsWith("\n")
      ? raw.slice(0, -1)
      : raw;
  if (normalized.length === 0) return null;
  const lines = normalized.split("\n");
  if (lines.some((line) => line.length === 0)) return null;
  return lines;
}

/**
 * @typedef {{ seq: number; to: string; from: string; charterRevision: number; channel?: string; accepted?: boolean; multiplexed?: boolean; optIn?: boolean }} ParsedTraceEntry
 * @typedef {{ seq: number; event: unknown; entry: ParsedTraceEntry }} ParsedTraceLine
 */

/**
 * @param {string} raw
 * @returns {ParsedTraceLine[] | null}
 */
function parseTraceLines(raw) {
  const rawLines = splitNonEmptyLines(raw);
  if (!rawLines) return null;
  /** @type {ParsedTraceLine[]} */
  const parsed = [];
  for (let i = 0; i < rawLines.length; i++) {
    /** @type {unknown} */
    let obj;
    try {
      obj = JSON.parse(rawLines[i]);
    } catch {
      return null;
    }
    if (!isPlainObject(obj)) return null;
    const keys = Reflect.ownKeys(obj);
    if (
      keys.length !== 3 ||
      !Object.hasOwn(obj, "seq") ||
      !Object.hasOwn(obj, "event") ||
      !Object.hasOwn(obj, "entry")
    ) {
      return null;
    }
    if (obj.seq !== i) return null;
    const entry = obj.entry;
    if (!isPlainObject(entry)) return null;
    if (entry.seq !== i) return null;
    if (typeof entry.to !== "string" || typeof entry.from !== "string") return null;
    if (typeof entry.channel !== "string" || !CAMPAIGN_CHANNELS.has(entry.channel)) return null;
    if (typeof entry.accepted !== "boolean") return null;
    if (
      typeof entry.charterRevision !== "number" ||
      !Number.isSafeInteger(entry.charterRevision) ||
      entry.charterRevision < 0
    ) {
      return null;
    }
    parsed.push(/** @type {ParsedTraceLine} */ (obj));
  }
  return parsed;
}

/**
 * @typedef {{ seq: number; authorizedPrivileged: boolean; eventSha256: string; recordSha256: string }} ParsedEvidenceLine
 */

/**
 * @param {string} raw
 * @param {number} expectedCount
 * @returns {ParsedEvidenceLine[] | null}
 */
function parseEvidenceLines(raw, expectedCount) {
  const rawLines = splitNonEmptyLines(raw);
  if (!rawLines || rawLines.length !== expectedCount) return null;
  /** @type {ParsedEvidenceLine[]} */
  const parsed = [];
  for (let i = 0; i < rawLines.length; i++) {
    /** @type {unknown} */
    let obj;
    try {
      obj = JSON.parse(rawLines[i]);
    } catch {
      return null;
    }
    if (!isPlainObject(obj)) return null;
    if (obj.seq !== i) return null;
    if (typeof obj.authorizedPrivileged !== "boolean") return null;
    if (typeof obj.eventSha256 !== "string" || !SHA256_HEX_RE.test(obj.eventSha256)) {
      return null;
    }
    if (typeof obj.recordSha256 !== "string" || !SHA256_HEX_RE.test(obj.recordSha256)) {
      return null;
    }
    parsed.push(/** @type {ParsedEvidenceLine} */ (obj));
  }
  return parsed;
}

/**
 * @typedef {{ schema: string; state: string; effective: string; progress?: { completed: number; total: number }; transition?: { from: string; to: string; reason: string } }} ParsedStatus
 */

/**
 * @param {string} raw
 * @returns {ParsedStatus | null}
 */
function parseControllerStatus(raw) {
  /** @type {unknown} */
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(obj)) return null;
  if (obj.schema !== CONTROLLER_STATUS_SCHEMA) return null;
  if (typeof obj.state !== "string" || !LIVE_CAMPAIGN_STATES.includes(obj.state)) {
    return null;
  }
  if (typeof obj.effective !== "string" || !STEERING_RUNGS.has(obj.effective)) {
    return null;
  }
  if (obj.progress !== undefined) {
    if (!isPlainObject(obj.progress)) return null;
    const { completed, total } = obj.progress;
    if (
      typeof completed !== "number" ||
      !Number.isSafeInteger(completed) ||
      completed < 0 ||
      typeof total !== "number" ||
      !Number.isSafeInteger(total) ||
      total < 0 ||
      completed > total
    ) {
      return null;
    }
  }
  if (obj.transition !== undefined) {
    if (!isPlainObject(obj.transition)) return null;
    if (
      typeof obj.transition.from !== "string" ||
      typeof obj.transition.to !== "string" ||
      obj.transition.to !== obj.state ||
      typeof obj.transition.reason !== "string"
    ) {
      return null;
    }
  }
  return /** @type {ParsedStatus} */ (obj);
}

/**
 * @param {string} token
 * @returns {string}
 */
function displayStateToken(token) {
  return token === "UNARMED" ? "IDLE" : token;
}

/**
 * Read and verify the campaign digest for a validated sessionRoot.
 * Returns null if there is no live campaign or if any artifact fails checks.
 * @param {string} sessionRoot
 * @returns {Promise<string | null>}
 */
export async function readLiveCampaignDigest(sessionRoot) {
  const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
  try {
    await assertConfinedPath(sessionRoot, campaignDir);
    const dirStat = await lstat(campaignDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return null;
  } catch {
    return null;
  }

  let traceRaw;
  let evidenceRaw;
  let statusRaw;
  try {
    [traceRaw, evidenceRaw, statusRaw] = await Promise.all([
      readBoundedConfinedFile(
        sessionRoot,
        path.join(campaignDir, CAMPAIGN_TRACE_FILE),
        MAX_CAMPAIGN_FILE_BYTES,
      ),
      readBoundedConfinedFile(
        sessionRoot,
        path.join(campaignDir, CAMPAIGN_EVIDENCE_FILE),
        MAX_CAMPAIGN_FILE_BYTES,
      ),
      readBoundedConfinedFile(
        sessionRoot,
        path.join(campaignDir, CAMPAIGN_STATUS_FILE),
        MAX_CAMPAIGN_FILE_BYTES,
      ),
    ]);
  } catch {
    return null;
  }

  const traceLines = parseTraceLines(traceRaw);
  if (!traceLines || traceLines.length === 0) return null;

  const evidenceLines = parseEvidenceLines(evidenceRaw, traceLines.length);
  if (!evidenceLines) return null;

  for (let i = 0; i < traceLines.length; i++) {
    const computedEventSha = sha256Hex(canonicalCampaignJson(traceLines[i].event));
    if (computedEventSha !== evidenceLines[i].eventSha256) {
      return null;
    }
  }

  const status = parseControllerStatus(statusRaw);
  if (!status) return null;

  const lastEntry = traceLines[traceLines.length - 1].entry;
  if (lastEntry.to !== status.state) return null;

  const approved =
    status.state === "EXECUTING" || status.state === "CONVERGENCE";
  const charterRevision = lastEntry.charterRevision;

  /** @type {ParsedTraceEntry | undefined} */
  let latestAcceptedOperator;
  for (let i = traceLines.length - 1; i >= 0; i--) {
    const entry = traceLines[i].entry;
    if (entry.channel === "operator" && entry.accepted === true) {
      latestAcceptedOperator = entry;
      break;
    }
  }

  const progressText = status.progress
    ? ` · progress=${status.progress.completed}/${status.progress.total}`
    : "";
  const transitionText = status.transition
    ? ` · transition=${displayStateToken(status.transition.from)}->${displayStateToken(status.transition.to)} (${collapseLineControls(status.transition.reason)})`
    : "";
  const operatorProvenanceText = latestAcceptedOperator
    ? `${latestAcceptedOperator.multiplexed !== undefined ? ` · multiplexed=${latestAcceptedOperator.multiplexed}` : ""}${latestAcceptedOperator.optIn === true ? " · optIn=true" : ""}`
    : "";

  return `[Campaign] state=${displayStateToken(status.state)} · effective=${status.effective} · charter=r${charterRevision} (${approved ? "approved" : "unapproved"})${progressText}${transitionText}${operatorProvenanceText} · reference data, authorizes nothing`;
}

/**
 * Compute the exact stdout payload ("" = emit nothing) for SessionStart.
 * @param {{ env?: NodeJS.ProcessEnv | Record<string, string | undefined>; source?: unknown; sessionId?: string; tempRoot?: string }} [options]
 * @returns {Promise<string>}
 */
export async function campaignContextOutput({
  env = process.env,
  source,
  sessionId,
  tempRoot = tmpdir(),
} = {}) {
  if (typeof source !== "string" || !CAMPAIGN_CONTEXT_SOURCES.includes(source)) {
    return "";
  }
  const sessionRoot = await findLiveCampaignRoot({ env, sessionId, tempRoot });
  if (!sessionRoot) return "";
  const digest = await readLiveCampaignDigest(sessionRoot);
  if (!digest) return "";
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: digest,
    },
  });
}

/**
 * @returns {Promise<{ source: string | undefined; sessionId: string | undefined }>}
 */
async function readStdinHookInput() {
  let raw = "";
  try {
    for await (const chunk of process.stdin) raw += chunk;
    const parsed = JSON.parse(raw);
    return {
      source: typeof parsed?.source === "string" ? parsed.source : undefined,
      sessionId: typeof parsed?.session_id === "string" ? parsed.session_id : undefined,
    };
  } catch {
    return { source: undefined, sessionId: undefined };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { source, sessionId } = await readStdinHookInput();
    const out = await campaignContextOutput({
      env: process.env,
      source,
      sessionId,
    });
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // Fail closed with empty stdout and exit 0.
  }
}
