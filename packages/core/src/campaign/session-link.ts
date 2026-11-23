import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import {
  campaignSha256Hex,
  canonicalCampaignJson,
  parseCampaignTraceLines,
  type PersistedCampaignTraceLine,
} from "./trace-format.js";
import { AgentOps } from "./vocabulary.js";

export const CAMPAIGN_SESSION_DIR_PREFIX = "skill-summon-session-";
export const CAMPAIGN_SESSION_MANIFEST_FILE = "session.json";
export const CAMPAIGN_SESSION_BINDING_FILE = "session-binding.json";
export const CAMPAIGN_SESSION_BINDING_SCHEMA =
  "skill-heaven/campaign-session-binding/v1";
export const MAX_CAMPAIGN_STORE_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_CAMPAIGN_FILE_READ_RETRIES = 3;
const READ_CHUNK_BYTES = 64 * 1024;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export type CampaignSessionBinding = Readonly<{
  schema: typeof CAMPAIGN_SESSION_BINDING_SCHEMA;
  sessionId: string;
  harnessSessionId?: string;
  traceSeq0Sha256: string;
}>;

export type CampaignSessionLinkResult =
  | Readonly<{
      ok: true;
      realSessionRoot: string;
      realCampaignDir: string;
      campaignDirDev: number;
      campaignDirIno: number;
      sessionId: string;
      harnessSessionId?: string;
    }>
  | Readonly<{
      ok: false;
      reason: string;
    }>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

export function computeCampaignTraceSeq0Sha256(
  line0: PersistedCampaignTraceLine,
): string {
  return campaignSha256Hex(
    canonicalCampaignJson({
      seq: line0.seq,
      event: line0.event,
      entry: line0.entry,
    }),
  );
}

export function parseCampaignSessionBinding(
  value: unknown,
): CampaignSessionBinding | null {
  try {
    if (!isPlainObject(value)) return null;
    const allowed = new Set([
      "schema",
      "sessionId",
      "harnessSessionId",
      "traceSeq0Sha256",
    ]);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Reflect.ownKeys(value);
    if (keys.some((k) => typeof k !== "string" || !allowed.has(k))) {
      return null;
    }
    for (const key of keys as string[]) {
      const d = descriptors[key];
      if (!d || !Object.hasOwn(d, "value") || d.enumerable !== true) {
        return null;
      }
    }

    if (value.schema !== CAMPAIGN_SESSION_BINDING_SCHEMA) return null;
    if (!isNonEmptyString(value.sessionId)) return null;
    if (
      typeof value.traceSeq0Sha256 !== "string" ||
      !SHA256_HEX_RE.test(value.traceSeq0Sha256)
    ) {
      return null;
    }
    if (
      value.harnessSessionId !== undefined &&
      !isNonEmptyString(value.harnessSessionId)
    ) {
      return null;
    }

    return Object.freeze({
      schema: CAMPAIGN_SESSION_BINDING_SCHEMA,
      sessionId: value.sessionId,
      ...(value.harnessSessionId !== undefined
        ? { harnessSessionId: value.harnessSessionId.trim() }
        : {}),
      traceSeq0Sha256: value.traceSeq0Sha256,
    });
  } catch {
    return null;
  }
}

type ParsedSessionManifestBasic = Readonly<{
  id: string;
  harnessSessionId?: string;
  createdAt: string;
  pid: number;
}>;

function parseSessionManifestBasic(
  raw: unknown,
): ParsedSessionManifestBasic | null {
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
  if (
    raw.ownerGeneration !== undefined &&
    (typeof raw.ownerGeneration !== "string" ||
      raw.ownerGeneration.trim().length === 0)
  ) {
    return null;
  }
  return Object.freeze({
    id: raw.id,
    ...(raw.harnessSessionId !== undefined
      ? { harnessSessionId: raw.harnessSessionId.trim() }
      : {}),
    createdAt: raw.createdAt,
    pid: raw.pid,
  });
}

function isCurrentUid(uid: number): boolean {
  const currentUid = process.getuid?.();
  return currentUid === undefined || uid === currentUid;
}

function readRegularConfinedFileSync(
  dirReal: string,
  filePath: string,
  firstLineOnly = false,
  maxBytes: number = MAX_CAMPAIGN_STORE_FILE_BYTES,
): string | null {
  try {
    for (let attempt = 0; attempt <= MAX_CAMPAIGN_FILE_READ_RETRIES; attempt++) {
      const stat = lstatSync(filePath);
      if (stat.isSymbolicLink() || !stat.isFile()) return null;
      if (!isCurrentUid(stat.uid)) return null;
      if (stat.size > maxBytes) return null;
      const realFile = realpathSync(filePath);
      if (dirname(realFile) !== dirReal || basename(realFile) !== basename(filePath)) {
        return null;
      }
      const fd = openSync(
        filePath,
        constants.O_RDONLY |
          (constants.O_NOFOLLOW ?? 0) |
          (constants.O_NONBLOCK ?? 0),
      );
      try {
        const fstat = fstatSync(fd);
        if (!fstat.isFile()) return null;
        if (!isCurrentUid(fstat.uid)) return null;
        if (fstat.dev !== stat.dev || fstat.ino !== stat.ino) {
          if (attempt < MAX_CAMPAIGN_FILE_READ_RETRIES) {
            continue;
          }
          return null;
        }
        if (fstat.size > maxBytes) return null;
        const chunks: Buffer[] = [];
        let totalBytesRead = 0;
        let retainedBytes = 0;
        const chunk = Buffer.allocUnsafe(READ_CHUNK_BYTES);
        while (true) {
          const toRead = Math.min(chunk.length, maxBytes - totalBytesRead + 1);
          const count = readSync(fd, chunk, 0, toRead, null);
          if (count === 0) break;
          totalBytesRead += count;
          if (totalBytesRead > maxBytes) return null;
          if (firstLineOnly) {
            const newline = chunk.subarray(0, count).indexOf(0x0a);
            const sliceLen = newline === -1 ? count : newline;
            retainedBytes += sliceLen;
            chunks.push(Buffer.from(chunk.subarray(0, sliceLen)));
            if (newline !== -1) break;
          } else {
            retainedBytes += count;
            chunks.push(Buffer.from(chunk.subarray(0, count)));
          }
        }
        return Buffer.concat(chunks, retainedBytes).toString("utf8");
      } finally {
        closeSync(fd);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function writeAllSync(fd: number, content: string): void {
  const buf = Buffer.from(content, "utf8");
  let offset = 0;
  while (offset < buf.length) {
    offset += writeSync(fd, buf, offset, buf.length - offset);
  }
}

export function validateCampaignSessionLink(
  tracePath: string,
  options: {
    tempRoot?: string;
    env?: NodeJS.ProcessEnv;
    expectedHarnessSessionId?: string;
    expectedTraceSeq0Sha256?: string;
  } = {},
): CampaignSessionLinkResult {
  if (!tracePath || tracePath.includes("\0")) {
    return { ok: false, reason: "invalid trace path" };
  }
  const tempRoot = options.tempRoot ?? tmpdir();
  const env = options.env ?? process.env;
  try {
    const resolvedTrace = resolve(tracePath);
    const campaignDir = dirname(resolvedTrace);
    const sessionRoot = dirname(campaignDir);
    if (basename(campaignDir) !== "campaign" || basename(resolvedTrace) !== "trace.jsonl") {
      return { ok: false, reason: "not the campaign store's trace.jsonl" };
    }
    if (!basename(sessionRoot).startsWith(CAMPAIGN_SESSION_DIR_PREFIX)) {
      return {
        ok: false,
        reason: "session root does not have disposable session prefix",
      };
    }

    const rootStat = lstatSync(sessionRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { ok: false, reason: "session root is not a real directory" };
    }
    const currentUid = process.getuid?.();
    if (currentUid !== undefined && rootStat.uid !== currentUid) {
      return { ok: false, reason: "session root owner mismatch" };
    }

    const realTempRoot = realpathSync(tempRoot);
    const realSessionRoot = realpathSync(sessionRoot);
    if (
      dirname(realSessionRoot) !== realTempRoot ||
      !basename(realSessionRoot).startsWith(CAMPAIGN_SESSION_DIR_PREFIX)
    ) {
      return { ok: false, reason: "session root resolves outside temp root" };
    }

    const campaignStat = lstatSync(campaignDir);
    if (campaignStat.isSymbolicLink() || !campaignStat.isDirectory()) {
      return { ok: false, reason: "campaign directory is not a real directory" };
    }
    if (currentUid !== undefined && campaignStat.uid !== currentUid) {
      return { ok: false, reason: "campaign directory owner mismatch" };
    }
    const realCampaignDir = realpathSync(campaignDir);
    if (realCampaignDir !== join(realSessionRoot, "campaign")) {
      return { ok: false, reason: "campaign directory resolves outside session root" };
    }

    const traceStat = lstatSync(resolvedTrace);
    if (traceStat.isSymbolicLink() || !traceStat.isFile()) {
      return { ok: false, reason: "trace file is not a regular file" };
    }
    if (currentUid !== undefined && traceStat.uid !== currentUid) {
      return { ok: false, reason: "trace file owner mismatch" };
    }
    const realTracePath = realpathSync(resolvedTrace);
    if (realTracePath !== join(realCampaignDir, basename(resolvedTrace))) {
      return { ok: false, reason: "trace file resolves outside campaign directory" };
    }

    const manifestRaw = readRegularConfinedFileSync(
      realSessionRoot,
      join(realSessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE),
    );
    if (manifestRaw === null) {
      return { ok: false, reason: "missing or unconfined session.json" };
    }
    let manifestJson: unknown;
    try {
      manifestJson = JSON.parse(manifestRaw) as unknown;
    } catch {
      return { ok: false, reason: "malformed session.json" };
    }
    const manifest = parseSessionManifestBasic(manifestJson);
    if (!manifest) {
      return { ok: false, reason: "invalid session.json shape" };
    }

    const traceFirstLine = readRegularConfinedFileSync(realCampaignDir, realTracePath, true);
    const firstLine = traceFirstLine === null ? null : parseCampaignTraceLines(traceFirstLine);
    const line0 = firstLine?.ok ? firstLine.lines[0] : undefined;
    const event0 = line0?.event;

    if (
      line0?.entry.accepted === true &&
      event0?.channel === "agent" &&
      event0.op === AgentOps.open &&
      event0.sessionId === undefined
    ) {
      return {
        ok: false,
        reason:
          "the campaign's open recorded no session id (the session had no session.json when it opened), so its receipts cannot be bound to this session",
      };
    }
    const bindingRaw = readRegularConfinedFileSync(
      realCampaignDir,
      join(realCampaignDir, CAMPAIGN_SESSION_BINDING_FILE),
    );
    if (bindingRaw === null) {
      return { ok: false, reason: "missing or unconfined session-binding.json" };
    }
    let bindingJson: unknown;
    try {
      bindingJson = JSON.parse(bindingRaw) as unknown;
    } catch {
      return { ok: false, reason: "malformed session-binding.json" };
    }
    const binding = parseCampaignSessionBinding(bindingJson);
    if (!binding) {
      return { ok: false, reason: "invalid session-binding.json shape" };
    }

    if (binding.sessionId !== manifest.id) {
      return {
        ok: false,
        reason: "session-binding.json sessionId does not match session.json id",
      };
    }
    if ((binding.harnessSessionId ?? null) !== (manifest.harnessSessionId ?? null)) {
      return {
        ok: false,
        reason:
          "session-binding.json harnessSessionId does not match session.json",
      };
    }
    if (
      options.expectedTraceSeq0Sha256 !== undefined &&
      binding.traceSeq0Sha256 !== options.expectedTraceSeq0Sha256
    ) {
      return {
        ok: false,
        reason: "session-binding.json traceSeq0Sha256 does not match trace",
      };
    }
    if (
      !line0?.entry.accepted ||
      event0?.channel !== "agent" ||
      event0.op !== AgentOps.open ||
      event0.sessionId !== manifest.id
    ) {
      return { ok: false, reason: "trace seq 0 is not an accepted open for this session" };
    }
    if (binding.traceSeq0Sha256 !== computeCampaignTraceSeq0Sha256(line0)) {
      return { ok: false, reason: "session-binding.json traceSeq0Sha256 does not match trace" };
    }

    if (options.expectedHarnessSessionId !== undefined) {
      if (manifest.harnessSessionId !== options.expectedHarnessSessionId) {
        return {
          ok: false,
          reason: "session harnessSessionId does not match expected session id",
        };
      }
    } else {
      const envHarnessId = env.CLAUDE_CODE_SESSION_ID?.trim();
      if (envHarnessId) {
        if (manifest.harnessSessionId === undefined) {
          return {
            ok: false,
            reason:
              "session manifest has no harnessSessionId while CLAUDE_CODE_SESSION_ID is set",
          };
        }
        if (manifest.harnessSessionId !== envHarnessId) {
          return {
            ok: false,
            reason:
              "session harnessSessionId does not match CLAUDE_CODE_SESSION_ID",
          };
        }
      }
    }

    return Object.freeze({
      ok: true,
      realSessionRoot,
      realCampaignDir,
      campaignDirDev: Number(campaignStat.dev),
      campaignDirIno: Number(campaignStat.ino),
      sessionId: manifest.id,
      ...(manifest.harnessSessionId !== undefined
        ? { harnessSessionId: manifest.harnessSessionId }
        : {}),
    });
  } catch {
    return { ok: false, reason: "failed to validate campaign session link" };
  }
}

export function commitReplayedReceiptsAtomically(params: {
  tracePath: string;
  initialLink: Extract<CampaignSessionLinkResult, { ok: true }>;
  readStat: { dev: number; ino: number; nlink: number };
  content: string;
  tempRoot?: string;
  env?: NodeJS.ProcessEnv;
  expectedTraceSeq0Sha256?: string;
  beforeRenameHook?: () => void;
}): void {
  const {
    tracePath,
    initialLink,
    readStat,
    content,
    tempRoot,
    env,
    expectedTraceSeq0Sha256,
    beforeRenameHook,
  } = params;

  if (readStat.nlink !== 1) {
    throw new Error(
      "invalid campaign receipts: refusing to overwrite hard-linked receipts.jsonl",
    );
  }

  const assertDirectoryUnchanged = (phase: string) => {
    const dirStat = lstatSync(initialLink.realCampaignDir);
    if (
      dirStat.isSymbolicLink() ||
      !dirStat.isDirectory() ||
      Number(dirStat.dev) !== initialLink.campaignDirDev ||
      Number(dirStat.ino) !== initialLink.campaignDirIno
    ) {
      throw new Error(
        `invalid campaign receipts: campaign directory identity changed (${phase})`,
      );
    }

  };

  const assertLinkAndTargetUnchanged = (phase: string) => {
    assertDirectoryUnchanged(phase);
    const recheck = validateCampaignSessionLink(tracePath, {
      ...(tempRoot !== undefined ? { tempRoot } : {}),
      ...(env !== undefined ? { env } : {}),
      ...(expectedTraceSeq0Sha256 !== undefined
        ? { expectedTraceSeq0Sha256 }
        : {}),
    });
    if (
      !recheck.ok ||
      recheck.realCampaignDir !== initialLink.realCampaignDir ||
      recheck.campaignDirDev !== initialLink.campaignDirDev ||
      recheck.campaignDirIno !== initialLink.campaignDirIno ||
      recheck.sessionId !== initialLink.sessionId
    ) {
      throw new Error(
        `invalid campaign receipts: session directory changed during replay (${phase})`,
      );
    }

    const targetPath = join(initialLink.realCampaignDir, "receipts.jsonl");
    const targetStat = lstatSync(targetPath);
    if (targetStat.nlink !== 1) {
      throw new Error(
        "invalid campaign receipts: refusing to overwrite hard-linked receipts.jsonl",
      );
    }
    if (
      targetStat.isSymbolicLink() ||
      !targetStat.isFile() ||
      Number(targetStat.dev) !== Number(readStat.dev) ||
      Number(targetStat.ino) !== Number(readStat.ino)
    ) {
      throw new Error(
        "invalid campaign receipts: sibling receipts.jsonl was replaced during replay",
      );
    }
    return targetPath;
  };

  assertLinkAndTargetUnchanged("pre-temp");

  const tmpFileName = `.receipts.jsonl.tmp-${process.pid}-${randomUUID()}`;
  const tmpPath = join(initialLink.realCampaignDir, tmpFileName);
  let tmpStat: { dev: number; ino: number } | null = null;
  let renamed = false;

  const tryUnlinkMatchingTempFile = (candidatePath: string): boolean => {
    if (tmpStat === null) return false;
    try {
      const curStat = lstatSync(candidatePath);
      if (
        !curStat.isSymbolicLink() &&
        curStat.isFile() &&
        Number(curStat.dev) === tmpStat.dev &&
        Number(curStat.ino) === tmpStat.ino
      ) {
        unlinkSync(candidatePath);
        return true;
      }
    } catch {
      // candidate absent or inaccessible
    }
    return false;
  };

  try {
    const tmpFd = openSync(
      tmpPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        (constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    try {
      const stat = fstatSync(tmpFd);
      tmpStat = { dev: Number(stat.dev), ino: Number(stat.ino) };
      writeAllSync(tmpFd, content);
    } finally {
      closeSync(tmpFd);
    }

    beforeRenameHook?.();

    const targetPath = assertLinkAndTargetUnchanged("pre-rename");
    // Last pathname check before rename; Node has no directory-relative rename.
    assertDirectoryUnchanged("pre-rename");
    renameSync(tmpPath, targetPath);
    renamed = true;
  } finally {
    if (!renamed && tmpStat !== null) {
      if (!tryUnlinkMatchingTempFile(tmpPath)) {
        try {
          for (const entryName of readdirSync(initialLink.realSessionRoot)) {
            const candidateDir = join(initialLink.realSessionRoot, entryName);
            try {
              const dirStat = lstatSync(candidateDir);
              if (
                !dirStat.isSymbolicLink() &&
                dirStat.isDirectory() &&
                Number(dirStat.dev) === initialLink.campaignDirDev &&
                Number(dirStat.ino) === initialLink.campaignDirIno
              ) {
                if (tryUnlinkMatchingTempFile(join(candidateDir, tmpFileName))) {
                  break;
                }
              }
            } catch {
              // ignore individual sibling inspection errors
            }
          }
        } catch {
          // ignore session-root scan errors on cleanup
        }
      }
    }
  }
}
