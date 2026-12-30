import { createHash, randomUUID } from "node:crypto";
import { constants, realpathSync } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { UltraStates } from "skill-zero";
import type { ArborSubjectReport, InstallabilityAssessment } from "skill-zero";

import { loadUltra, ULTRA_DIR as CAMPAIGN_DIR_NAME, ultraDir } from "../ultra/store.js";
import { BUSY, replaceFile } from "./replace-file.js";
import type { SkillInvocation, TrustFields } from "../domain/types.js";
import {
  acquireRootLocalClaimForRealRoot,
  acquireSessionClaimForRealRoot,
  assertConfinedPath,
  assertConfinedPrivateMetadataDir,
  checkRootLocalClaimAbsenceForRealRoot,
  combineSessionClaims,
  createCampaignStoreClaimBorrow,
  hasExistingSessionClaimForRealRoot,
  isCurrentProcessUid,
  ROOT_SESSION_CLAIM_FILE,
  type AcquiredSessionClaim,
  type CampaignStoreClaimBorrow,
  type SessionClaimPurpose,
  sessionClaimDir,
} from "./session-ownership.js";
import { isZombie, startedThisProcess } from "./zombie.js";

export { assertConfinedPath };

// Deliberately more specific than a bare "skill-summon-" prefix: the payload
// cache directory (payload-cache.ts CACHE_DIR_NAME) also lives directly under
// tmpdir() and is itself named "skill-summon-payload-cache-v1" — if this
// prefix were only "skill-summon-" the reaper below would treat the payload
// cache directory itself as an abandoned session candidate and delete it.
const SESSION_DIR_PREFIX = "skill-summon-session-";
// Must NOT start with SESSION_DIR_PREFIX so listSessions()/reapSessions()
// never treat the index directory as a disposable session root.
const SESSION_INDEX_DIR_PREFIX = "skill-summon-index-v1";
const MANIFEST_FILE = "session.json";
const CAMPAIGN_PAUSE_FILE = "pause.json";
const DEFAULT_SESSION_TTL_HOURS = 4;
const MAX_INDEX_ENTRY_BYTES = 64 * 1024;
const MAX_INDEX_ROOTS_PER_ID = 16;

/**
 * Environment variable(s) carrying the harness session ID. Kept in one
 * constant so other doors can add theirs without duplicating lookup logic.
 */
export const HARNESS_SESSION_ID_ENV_VARS = Object.freeze([
  "CLAUDE_CODE_SESSION_ID",
] as const);

export function readHarnessSessionId(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  for (const key of HARNESS_SESSION_ID_ENV_VARS) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Per-call `_meta` keys that carry a conversation id stable across a resume, for harnesses that put no session id
 * in the server's environment (#446), by the client name each harness gives in `initialize`. Each was probed equal
 * across a resume, 3/3 (docs/evidence/ultra-126/PROBE-P6.md): Codex sends `sessionId` (= its thread id), Antigravity
 * `antigravity.google/conversation_id`. Only those clients are trusted with those keys: an unprobed client could send
 * a value that is not unique and so take over another conversation's campaign. Pi sends none; Hermes was not probed;
 * Grok is refused an id in the server on purpose.
 */
export const HARNESS_SESSION_ID_META_KEYS: Readonly<Record<string, string>> = Object.freeze({
  "codex-mcp-client": "sessionId",
  "antigravity-client": "antigravity.google/conversation_id",
});

const MAX_META_SESSION_ID_LENGTH = 256;

/**
 * The harness session id a probed client carries in a call's `_meta`, namespaced by its key so that it can never be
 * taken for an id from the environment. Undefined for any other client, or when the key holds no usable value.
 */
export function harnessSessionIdFromMeta(meta: unknown, clientName: string | undefined): string | undefined {
  const key = clientName === undefined ? undefined : HARNESS_SESSION_ID_META_KEYS[clientName];
  if (key === undefined || typeof meta !== "object" || meta === null || Array.isArray(meta)) return undefined;
  const raw = (meta as Record<string, unknown>)[key];
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value || value.length > MAX_META_SESSION_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  return `mcp-meta:${key}:${value}`;
}

const harnessSessionIdFor = (given: string | null | undefined): string | undefined =>
  given === undefined ? readHarnessSessionId() : (given ?? undefined);

/** What the ranker knew about this skill when it chose it (SPEC §5.2). */
export type RetrievalDisclosure = {
  score: number;
  /** `(top − next) / top` across the admitted set. */
  margin: number;
  matchKind: "exact" | "ranked";
  /** Present on an exact match: the skill was resolved by this key, not by score (#240). */
  matchedBy?: { key: "id" | "catalogRef" | "name"; scope: "whole-query" | "within-query" } | undefined;
  /** False when the tree has not bucketed this skill under a generic node. */
  classified: boolean;
  /** False means the summoned skill is not the one the query named — the card must say so. */
  nameMatchesQuery: boolean;
  /** False when the skill was ranked unenriched on its own Tree fields (`expansions.length === 0`). */
  enriched: boolean;
  /** Whether retrieval expansions were present, absent (`unenriched`), or `stale`. */
  enrichmentStatus: "enriched" | "unenriched" | "stale";
};

export type OfflineCopy = {
  commit: string;
  at: string;
  /** Set when the repository gave no answer within this time: it may be slow, and not out of reach. */
  waitedSeconds?: number;
};

export type InstalledSkill = {
  id: string;
  name: string;
  contributor: string;
  invocation?: SkillInvocation | undefined;
  origin?: "tree" | "fleet" | undefined;
  level?: string | undefined;
  trustMagnitude?: number | undefined;
  stars?: number | undefined;
  trust?: TrustFields | undefined;
  /** Tree installability evidence, with unknown applicability kept explicit. */
  installability?: InstallabilityAssessment | undefined;
  sourceUrl: string;
  repoUrl: string;
  branch: string | null;
  subpath: string;
  path: string;
  fileCount: number;
  sha256: string;
  /** "cold" = source fetched; "warm" = payload or resident session hit. */
  cacheState: "cold" | "warm";
  /** Back-compatible alias consumed by Heaven renderers. */
  cache: "cold" | "warm";
  cacheSource: "remote" | "local" | "payload" | "session";
  /** The files are the copy saved in the folder `source` names, not checked against the live one (#391). */
  savedCopy?: true | undefined;
  /** Set with `savedCopy`: whatever the catalog it was found in, these files are not known to be the Tree's. */
  canonicalTree?: false | undefined;
  /** The repository could not be reached, or did not answer in time: the files are those saved from the commit the link was last seen at (#396). */
  offlineCopy?: OfflineCopy | undefined;
  inspectUrl: string;
  /** Where this skill came from — `source` can now vary per call (SPEC §5.4). */
  source?: string | undefined;
  /** Retrieval disclosure, carried onto the card and into `structuredContent`. */
  retrieval?: RetrievalDisclosure | undefined;
  /**
   * Arbor disclosure (SPEC INV-13, issue #118 A3/A4). Present on every summoned
   * skill, including — especially — when no lens could be consulted: absence of
   * behavioral evidence is stated, never left as an empty field.
   */
  arbor?: ArborSubjectReport | undefined;
  card: string;
  cloneSeconds: number;
  materializeSeconds: number;
  totalSeconds: number;
};

export type MaterializedSkillRecord = InstalledSkill & {
  materializedAt: string;
  /** Set when this skill was pulled in as a suite component, not summoned directly. */
  viaSuite?: string | undefined;
};

export type SessionManifest = {
  id: string;
  harnessSessionId?: string | undefined;
  createdAt: string;
  pid: number;
  ownerGeneration?: string | undefined;
  skills: MaterializedSkillRecord[];
};

export type OpenSessionOptions = {
  id?: string | undefined;
  /** Left out: the one in the environment. `null`: none, whatever the environment holds. */
  harnessSessionId?: string | null | undefined;
  tempRoot?: string | undefined;
};

/** For whoever watches the folder of a session: called with a new one as soon as it is made. */
type NewFolder = { onFolder?: (root: string) => void };

export type ResolveSessionResult = {
  session: SummonSession;
  created: boolean;
};

export type ReapSessionOptions = {
  dryRun?: boolean | undefined;
  excludeRoots?: readonly string[] | undefined;
  now?: Date | undefined;
  tempRoot?: string | undefined;
  ttlHours?: number | undefined;
};

export type ReapedSession = {
  root: string;
  ageHours: number;
  bytes: number;
};

export type ReapSessionOutcome = {
  dryRun: boolean;
  ttlHours: number;
  scanned: number;
  candidates: ReapedSession[];
  reclaimedBytes: number;
  liveProtected: string[];
  /**
   * Dead-PID roots kept because a resumed conversation would reattach them
   * (see INDEXED_SESSION_RETENTION_HOURS), or because the harness-session
   * index could not be read and they carry a harness session id.
   */
  indexedProtected?: string[] | undefined;
};

/**
 * How long the root a resumed conversation would reattach is kept: 7 days
 * after the session was created or last materialized a skill.
 *
 * `findIndexedDeadSession` applies no TTL, so a conversation resumed after the
 * ordinary 4h session TTL still reattaches the newest proven-dead root its
 * harness session id indexes. Every reaper — the MCP server's background pass
 * in any process, and the CLI `sessions` / `gc` commands — spares exactly that
 * root for this longer window; older roots indexed under the same id are
 * superseded and follow the ordinary TTL. Past the window the root may be
 * reaped like any other.
 */
export const INDEXED_SESSION_RETENTION_HOURS = 7 * 24;

/**
 * The comparison key for a session root: its real path, so `/tmp/x` and
 * `/private/tmp/x` (or any symlinked spelling of the temp dir) name the same
 * root. Falls back to the resolved path when the root is gone.
 */
export async function sessionRootKey(root: string): Promise<string> {
  try {
    return await realpath(path.resolve(root));
  } catch {
    return path.resolve(root);
  }
}

type IndexedReattachProtection =
  | { kind: "ok"; roots: ReadonlySet<string> }
  | { kind: "unreadable" };

function lastActivityMs(manifest: SessionManifest): number {
  let latest = Date.parse(manifest.createdAt);
  for (const skill of manifest.skills ?? []) {
    const at = Date.parse(skill.materializedAt);
    if (Number.isFinite(at) && (!Number.isFinite(latest) || at > latest)) latest = at;
  }
  return latest;
}

/**
 * For every harness-session index entry, the root `findIndexedDeadSession`
 * would adopt (the newest proven-dead root whose manifest carries that id),
 * kept while it is inside INDEXED_SESSION_RETENTION_HOURS. An index that
 * exists but cannot be read or trusted is "unreadable": the caller then spares
 * every root carrying a harness session id rather than guess.
 */
async function indexedReattachRoots(
  tempRoot: string,
  nowMs: number,
  indexDirListed: boolean,
): Promise<IndexedReattachProtection> {
  // The caller's own listing of tempRoot says whether an index exists at all.
  if (!indexDirListed) return { kind: "ok", roots: new Set() };
  const indexDir = sessionIndexDir(tempRoot);
  let names: string[];
  try {
    await assertConfinedIndexDir(tempRoot, indexDir);
    names = await readdir(indexDir);
  } catch {
    return { kind: "unreadable" };
  }

  const roots = new Set<string>();
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/u.test(name)) continue;
    const entry = await readConfinedIndexFile(indexDir, path.join(indexDir, name));
    if (!entry.exists) continue;
    if (!entry.confined || entry.roots === undefined) return { kind: "unreadable" };

    let adopt: { root: string; manifest: SessionManifest } | undefined;
    for (const candidateRoot of entry.roots) {
      try {
        await assertDisposableSessionRoot(candidateRoot, tempRoot);
      } catch {
        continue;
      }
      const manifest = await readManifestSafely(candidateRoot);
      if (!manifest?.harnessSessionId) continue;
      if (`${harnessSessionIndexKey(manifest.harnessSessionId)}.json` !== name) continue;
      if (!hasProvenDeadPid(manifest.pid)) continue;
      if (adopt === undefined || manifest.createdAt.localeCompare(adopt.manifest.createdAt) > 0) {
        adopt = { root: candidateRoot, manifest };
      }
    }
    if (adopt === undefined) continue;
    const idleHours = (nowMs - lastActivityMs(adopt.manifest)) / 3_600_000;
    if (Number.isFinite(idleHours) && idleHours < INDEXED_SESSION_RETENTION_HOURS) {
      roots.add(await sessionRootKey(adopt.root));
    }
  }
  return { kind: "ok", roots };
}

export type SessionSummary = {
  id: string;
  name: string;
  root: string;
  createdAt: string;
  skillCount: number;
  skills: string[];
};

export type ListSessionOptions = {
  tempRoot?: string | undefined;
};

let commitReattachUnderClaim: (
  session: SummonSession,
  claimBorrow: CampaignStoreClaimBorrow,
) => Promise<void>;

/**
 * A session is a single mkdtemp root. All summon writes are confined to it
 * (invariant P3: never write outside the session root, never touch user
 * config). Closing a session deletes the root and everything under it.
 */
export class SummonSession {
  readonly root: string;
  readonly id: string;
  readonly #manifestPath: string;
  readonly #tempRoot: string | undefined;
  #manifest: SessionManifest;
  #manifestWriteQueue: Promise<void> = Promise.resolve();

  private constructor(
    root: string,
    manifest: SessionManifest,
    tempRoot?: string,
  ) {
    this.root = root;
    this.id = manifest.id;
    this.#manifestPath = path.join(root, MANIFEST_FILE);
    this.#tempRoot = tempRoot;
    this.#manifest = manifest;
  }

  static async createAt(
    root: string,
    id: string,
    opts: { harnessSessionId?: string | null | undefined; tempRoot?: string | undefined } = {},
  ): Promise<SummonSession> {
    const tempRoot = opts.tempRoot ?? tmpdir();
    const harnessSessionId = harnessSessionIdFor(opts.harnessSessionId);
    const manifest: SessionManifest = {
      id,
      ...(harnessSessionId === undefined ? {} : { harnessSessionId }),
      createdAt: new Date().toISOString(),
      pid: process.pid,
      ownerGeneration: randomUUID(),
      skills: [],
    };
    const session = new SummonSession(root, manifest, tempRoot);
    const claimAttempt = await acquireSessionClaim(root, tempRoot, "create");
    if (claimAttempt.status === "ineligible") {
      await assertDisposableSessionRoot(root, tempRoot);
      throw new Error(`Session root ${root} is no longer available.`);
    }
    if (claimAttempt.status !== "acquired") {
      throw new Error(
        `Cannot initialize session root ${root}: ownership claim is ${claimAttempt.status}.`,
      );
    }
    try {
      await session.#writeManifest(manifest, { skipRootCheck: true });
    } finally {
      await claimAttempt.release();
    }
    if (harnessSessionId !== undefined) {
      await recordSessionInIndex(tempRoot, harnessSessionId, root).catch(
        () => {},
      );
    }
    return session;
  }

  static async loadAt(
    root: string,
    tempRoot?: string,
  ): Promise<SummonSession> {
    await assertDisposableSessionRoot(root, tempRoot);
    const manifestPath = path.join(root, MANIFEST_FILE);
    await assertConfinedPath(root, manifestPath, "Session manifest");
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch (error) {
      throw new Error(
        `SKILL_SUMMON_SESSION points at ${root}, but no session manifest was found there: ${errorMessage(error)}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error) {
      throw new Error(
        `Invalid session manifest JSON at ${root}: ${errorMessage(error)}`,
      );
    }
    const manifest = parseSessionManifest(parsed);
    if (!manifest) {
      throw new Error(`Invalid session manifest shape at ${root}.`);
    }
    return new SummonSession(root, manifest, tempRoot);
  }

  static async reattachAt(
    root: string,
    tempRoot?: string,
  ): Promise<SummonSession> {
    const resolvedTempRoot = tempRoot ?? tmpdir();
    const prelim = await SummonSession.loadAt(root, resolvedTempRoot);
    const outcome = await tryReattachWithClaim(
      root,
      resolvedTempRoot,
      true,
      prelim.harnessSessionId,
    );
    if (outcome.status !== "adopted") {
      throw new Error(
        `Cannot reattach to session root ${root}: ${outcome.status}.`,
      );
    }
    return outcome.session;
  }

  static {
    commitReattachUnderClaim = (
      session: SummonSession,
      claimBorrow: CampaignStoreClaimBorrow,
    ) => session.#commitReattachUnderClaim(claimBorrow);
  }

  async #commitReattachUnderClaim(
    _claimBorrow: CampaignStoreClaimBorrow,
  ): Promise<void> {
    const pausePath = path.join(this.root, CAMPAIGN_DIR_NAME, CAMPAIGN_PAUSE_FILE);
    await assertConfinedPath(this.root, pausePath, "Campaign pause boundary");
    try {
      const pauseStat = await lstat(pausePath);
      if (pauseStat.isSymbolicLink() || !pauseStat.isFile()) {
        throw new Error(
          `Campaign pause boundary must be a regular file: ${pausePath}`,
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    await assertConfinedPath(this.root, ultraDir(this.root), "Campaign directory");

    await this.#changeManifest((current) => ({
      ...current,
      pid: process.pid,
      ownerGeneration: randomUUID(),
    }));

    // Single authoritative atomic commit point above: `ownerGeneration` on
    // `session.json` invalidates any prior or forged `pause.json` marker even
    // if post-commit cleanup fails, without depending on a second fallible
    // manifest rollback write.
    await clearPauseBoundary(this.root).catch(() => {});
  }

  get harnessSessionId(): string | undefined {
    return this.#manifest.harnessSessionId;
  }

  get pid(): number {
    return this.#manifest.pid;
  }

  get ownerGeneration(): string | undefined {
    return this.#manifest.ownerGeneration;
  }

  get createdAt(): string {
    return this.#manifest.createdAt;
  }

  get skills(): readonly MaterializedSkillRecord[] {
    return this.#manifest.skills;
  }

  /** Directory for transient clone scaffolding: <root>/cache/. */
  get cacheRoot(): string {
    return path.join(this.root, "cache");
  }

  /** Directory under which materialized skills for this session live: <root>/skills/. */
  get skillsRoot(): string {
    return path.join(this.root, "skills");
  }

  async ensureRoots(): Promise<void> {
    // The environment can name an existing directory, and both cache and
    // skills are recursive write targets. Validate the physical root before
    // creating either child so a symlink cannot redirect writes outside it.
    await assertDisposableSessionRoot(this.root, this.#tempRoot);
    await ensureConfinedDirectory(this.root, this.cacheRoot);
    await ensureConfinedDirectory(this.root, this.skillsRoot);
  }

  /** Record a skill (or suite component) already materialized on disk into the session manifest. */
  async recordSkill(
    skill: InstalledSkill,
    opts: { viaSuite?: string | undefined } = {},
  ): Promise<void> {
    const record: MaterializedSkillRecord = {
      ...skill,
      ...(opts.viaSuite === undefined ? {} : { viaSuite: opts.viaSuite }),
      materializedAt: new Date().toISOString(),
    };
    return this.#changeManifest((current) => ({ ...current, skills: [...current.skills, record] }));
  }

  /** With `unlessInUse`, a session is left alone while the program that owns it runs, unless that one started us. */
  async close({ unlessInUse = false } = {}): Promise<void> {
    const harnessSessionId = this.#manifest.harnessSessionId;
    const tempRoot = this.#tempRoot ?? tmpdir();
    const claimAttempt = await acquireSessionClaim(this.root, tempRoot, "close");
    if (claimAttempt.status === "acquired") {
      try {
        await assertDisposableSessionRoot(this.root, tempRoot);
        if (unlessInUse) {
          // As it is now: nobody can take the session over while this holds the claim.
          const { pid } = (await readSavedManifest(this.root)) ?? this.#manifest;
          if (isProcessLive(pid) && !startedThisProcess(pid)) {
            throw new Error(
              `the session was not closed, because process ${pid} is still using it: ${this.root}. ` +
                "Close it when that program has ended, or leave it: old sessions are removed automatically.",
            );
          }
        }
        await quarantineAndRemoveSessionRoot(this.root);
      } catch (error) {
        if (!isConcurrentRemovalErrorOrCause(error)) {
          throw error;
        }
      } finally {
        await claimAttempt.release();
      }
    } else if (claimAttempt.status === "busy") {
      // A claim that a stopped program left is never broken, not even by the cleanup.
      throw new Error(
        `the session was not closed, because another program is closing it or taking it over: ${this.root}. ` +
          "Try again in a moment. If this stays, that program was stopped halfway: remove the folder by hand when nothing uses it.",
      );
    } else if (claimAttempt.status === "unavailable") {
      throw new Error(
        `the session was not closed, because ${sessionClaimDir(tempRoot)}, where summon notes who uses a session, cannot be used: ${this.root}.`,
      );
    }
    if (harnessSessionId !== undefined) {
      await removeSessionFromIndex(
        tempRoot,
        harnessSessionId,
        this.root,
      ).catch(() => {});
    }
  }

  /**
   * Change the manifest as it is on disk: another process can share this session, and have added its own
   * records or taken the session over since this one read it.
   */
  async #changeManifest(change: (current: SessionManifest) => SessionManifest): Promise<void> {
    const run = this.#manifestWriteQueue
      .catch(() => {})
      .then(() => this.#withManifestLock(async () => {
        const saved = await readSavedManifest(this.root);
        const nextManifest = change(saved?.id === this.id ? saved : this.#manifest);
        await this.#writeManifestSnapshot(nextManifest);
        this.#manifest = nextManifest;
      }));
    this.#manifestWriteQueue = run;
    return run;
  }

  /**
   * One process at a time changes the manifest. It takes milliseconds, so a lock that stays is from a
   * process that was stopped. A record without the lock is better than none, so the wait has an end.
   */
  async #withManifestLock(run: () => Promise<void>): Promise<void> {
    await assertDisposableSessionRoot(this.root, this.#tempRoot);
    await assertConfinedPath(this.root, this.#manifestPath, "Session manifest");
    const lock = path.join(this.root, `.${MANIFEST_FILE}.lock`);
    const token = randomUUID();
    const start = Date.now();
    let mine = false;
    while (!mine && Date.now() - start < 3_000) {
      try {
        const handle = await open(lock, "wx", 0o600);
        try {
          await handle.writeFile(token);
        } catch (error) {
          await rm(lock, { force: true }).catch(() => {});
          throw error;
        } finally {
          await handle.close();
        }
        mine = true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? "";
        // Windows says one of BUSY while the last one is being removed.
        if (!["EEXIST", "EMFILE", "ENFILE"].includes(code) && !(process.platform === "win32" && BUSY.has(code))) break;
        if (await isOldLock(lock)) {
          // Another process can have replaced the old one just now. Then this moved the new one, which goes back.
          const aside = `${lock}-${token}`;
          await rename(lock, aside).catch(() => {});
          if (await isOldLock(aside)) await rm(aside, { recursive: true, force: true }).catch(() => {});
          else await rename(aside, lock).catch(() => {});
        }
        await new Promise((resolve) => setTimeout(resolve, 5 + Math.random() * 20));
      }
    }
    try {
      await run();
    } finally {
      // Not one that another process made, after it took this one for old.
      if (mine && (await readFile(lock, "utf8").catch(() => "")) === token) {
        await rm(lock, { force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {});
      }
    }
  }

  async #writeManifest(
    manifest: SessionManifest = this.#manifest,
    opts: { skipRootCheck?: boolean } = {},
  ): Promise<void> {
    const snapshot: SessionManifest = {
      ...manifest,
      skills: [...manifest.skills],
    };
    const run = this.#manifestWriteQueue
      .catch(() => {})
      .then(() => this.#writeManifestSnapshot(snapshot, opts));
    this.#manifestWriteQueue = run;
    return run;
  }

  async #writeManifestSnapshot(
    manifest: SessionManifest,
    opts: { skipRootCheck?: boolean } = {},
  ): Promise<void> {
    if (!opts.skipRootCheck) {
      await assertDisposableSessionRoot(this.root, this.#tempRoot);
    }
    await assertConfinedPath(this.root, this.#manifestPath, "Session manifest");
    const tmpPath = path.join(
      this.root,
      `.${MANIFEST_FILE}.tmp-${process.pid}-${randomUUID()}`,
    );
    let renamed = false;
    try {
      await writeFile(tmpPath, JSON.stringify(manifest, null, 2), {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
      });
      try {
        const targetStat = await lstat(this.#manifestPath);
        if (targetStat.isSymbolicLink()) {
          throw new Error(
            `Session manifest traverses a symlink: ${this.#manifestPath}`,
          );
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
      await replaceFile(tmpPath, this.#manifestPath);
      renamed = true;
    } finally {
      if (!renamed) {
        await rm(tmpPath, { force: true }).catch(() => {});
      }
    }
  }
}

export async function openSession(
  opts: OpenSessionOptions & NewFolder = {},
): Promise<SummonSession> {
  const tempRoot = opts.tempRoot ?? tmpdir();
  const harnessSessionId = harnessSessionIdFor(opts.harnessSessionId);
  const root = await mkdtemp(path.join(tempRoot, SESSION_DIR_PREFIX)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    throw new Error(`The temp folder ${tempRoot} is not there, so no session can be started. Make that folder again, then call again.`);
  });
  opts.onFolder?.(root);
  try {
    return await SummonSession.createAt(root, opts.id ?? randomUUID(), {
      harnessSessionId: harnessSessionId ?? null,
      tempRoot,
    });
  } catch (error) {
    // Nobody has this folder yet, and each further try would leave another one.
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }).catch(() => {});
    throw error;
  }
}

/**
 * A path is a disposable session root only if it is a direct child of the OS
 * temp directory whose name carries the mkdtemp prefix openSession() uses.
 * SKILL_SUMMON_SESSION is untrusted (inherited from the environment), and both
 * resolveSession() (which writes cache/ and skills/ into it) and close() (which
 * recursively deletes it) trust it — so a value pointing anywhere else would
 * let summon write into, and then delete, a directory that is not one of ours.
 * That would violate P3 (only writes live inside a disposable mkdtemp session
 * dir) and could delete outside the session namespace entirely. Confining the
 * env-supplied root to <tmpdir()>/skill-summon-session-* closes both paths.
 */
export function isDisposableSessionRoot(
  root: string,
  tempRoot: string = tmpdir(),
): boolean {
  if (root.includes("\0")) return false;
  const resolved = path.resolve(root);
  const name = path.basename(resolved);
  if (!name.startsWith(SESSION_DIR_PREFIX)) return false;
  if (path.dirname(resolved) === path.resolve(tempRoot)) return true;

  // macOS commonly exposes /tmp as an alias of /private/tmp. Keep the cheap
  // synchronous predicate useful for callers that only have a path, while the
  // async validator below checks the actual root and all physical boundaries.
  try {
    // `.native` also expands Windows 8.3 names (RUNNER~1), as the async
    // realpath below does; the JavaScript realpath leaves them (#41).
    return realpathSync.native(path.dirname(resolved)) === realpathSync.native(tempRoot);
  } catch {
    return false;
  }
}

/**
 * Validate an env-supplied session root before any session file is read or
 * written. Lexical prefix checks are insufficient: the named root itself, or
 * an ancestor reached through a platform alias, may be a symlink.
 */
export async function assertDisposableSessionRoot(
  root: string,
  tempRoot: string = tmpdir(),
): Promise<void> {
  await resolveValidatedDisposableSessionRoot(root, tempRoot);
}

/**
 * Real paths of roots this process's session layer has validated as disposable
 * children of the temp root it was given (the OS temp directory, or the
 * explicit `tempRoot` seam). The campaign store consults it so a root under a
 * non-default namespace is accepted only if the session layer vouched for it,
 * never because a directory names itself like a session.
 */
const sessionLayerValidatedRoots = new Set<string>();

export function isSessionLayerValidatedRoot(realRoot: string): boolean {
  return sessionLayerValidatedRoots.has(realRoot);
}

async function resolveValidatedDisposableSessionRoot(
  root: string,
  tempRoot: string = tmpdir(),
): Promise<string> {
  if (!isDisposableSessionRoot(root, tempRoot)) {
    throw new Error(
      `Session root ${root} is not a direct child of the OS temp directory (${tempRoot}).`,
    );
  }

  let rootStat;
  try {
    rootStat = await lstat(root);
  } catch (error) {
    throw new Error(
      `Session root ${root} is not an existing directory: ${errorMessage(error)}`,
      { cause: error },
    );
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`Session root ${root} must be a real directory, not a symlink or file.`);
  }

  let rootReal: string;
  let tempReal: string;
  try {
    [rootReal, tempReal] = await Promise.all([realpath(root), realpath(tempRoot)]);
  } catch (error) {
    throw new Error(
      `Session root ${root} could not be resolved: ${errorMessage(error)}`,
      { cause: error },
    );
  }
  if (
    path.dirname(rootReal) !== tempReal ||
    !path.basename(rootReal).startsWith(SESSION_DIR_PREFIX)
  ) {
    throw new Error(
      `Session root ${root} resolves outside the disposable temp-root namespace.`,
    );
  }
  sessionLayerValidatedRoots.add(rootReal);
  return rootReal;
}

async function ensureConfinedDirectory(root: string, target: string): Promise<void> {
  await assertConfinedPath(root, target, "Session directory");
  try {
    await mkdir(target);
  } catch (error) {
    // It is there already. Harnesses send tool calls in parallel, so another one can have just made it.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  await assertConfinedPath(root, target, "Session directory");
  const targetStat = await lstat(target);
  if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
    throw new Error(`Session directory ${target} must be a real directory.`);
  }
}

type ReattachWithClaimOutcome =
  | { status: "adopted"; session: SummonSession }
  | { status: "busy" | "ineligible" };

function isConcurrentRemovalErrorOrCause(error: unknown): boolean {
  if (isConcurrentRemoval(error)) return true;
  if (error instanceof Error && error.cause !== undefined) {
    return isConcurrentRemoval(error.cause);
  }
  return false;
}

async function acquireSessionClaim(
  root: string,
  tempRoot: string,
  purpose: SessionClaimPurpose,
): Promise<
  | AcquiredSessionClaim
  | { readonly status: "busy" | "unavailable" | "ineligible" }
> {
  let realSessionRoot: string;
  try {
    realSessionRoot = await resolveValidatedDisposableSessionRoot(root, tempRoot);
  } catch (error) {
    if (isConcurrentRemovalErrorOrCause(error)) {
      return { status: "ineligible" };
    }
    throw error;
  }

  if (purpose === "reattach") {
    const rootAbsence = await checkRootLocalClaimAbsenceForRealRoot(
      realSessionRoot,
    );
    if (rootAbsence !== "absent") {
      return { status: rootAbsence };
    }
    const externalClaim = await acquireSessionClaimForRealRoot(
      realSessionRoot,
      tempRoot,
      purpose,
    );
    if (externalClaim.status !== "acquired") {
      return externalClaim;
    }
    const rootAbsenceAfter = await checkRootLocalClaimAbsenceForRealRoot(
      realSessionRoot,
    );
    if (rootAbsenceAfter !== "absent") {
      await externalClaim.release();
      return { status: rootAbsenceAfter };
    }
    return externalClaim;
  }

  const rootClaim = await acquireRootLocalClaimForRealRoot(
    realSessionRoot,
    purpose,
  );
  if (rootClaim.status !== "acquired") {
    return rootClaim;
  }

  const externalClaim = await acquireSessionClaimForRealRoot(
    realSessionRoot,
    tempRoot,
    purpose,
  );
  if (externalClaim.status === "acquired") {
    return combineSessionClaims(externalClaim, rootClaim);
  }

  if (externalClaim.status === "unavailable" && purpose === "create") {
    return rootClaim;
  }

  await rootClaim.release();
  return { status: externalClaim.status };
}

async function tryReattachWithClaim(
  root: string,
  tempRoot: string,
  hasExpectedHarnessId: boolean,
  expectedHarnessSessionId: string | undefined,
): Promise<ReattachWithClaimOutcome> {
  const claimAttempt = await acquireSessionClaim(root, tempRoot, "reattach");
  if (claimAttempt.status !== "acquired") {
    return {
      status: claimAttempt.status === "ineligible" ? "ineligible" : "busy",
    };
  }

  let adoptedSession: SummonSession | undefined;
  try {
    let session: SummonSession;
    try {
      session = await SummonSession.loadAt(root, tempRoot);
    } catch (error) {
      if (isConcurrentRemovalErrorOrCause(error)) {
        return { status: "ineligible" };
      }
      throw error;
    }

    if (
      hasExpectedHarnessId &&
      session.harnessSessionId !== expectedHarnessSessionId
    ) {
      return { status: "ineligible" };
    }
    if (!hasProvenDeadPid(session.pid)) {
      return { status: "ineligible" };
    }

    const claimBorrow = createCampaignStoreClaimBorrow(claimAttempt);
    await commitReattachUnderClaim(session, claimBorrow);
    adoptedSession = session;
  } finally {
    await claimAttempt.release();
  }

  if (adoptedSession.harnessSessionId !== undefined) {
    await recordSessionInIndex(
      tempRoot,
      adoptedSession.harnessSessionId,
      root,
    ).catch(() => {});
  }

  return { status: "adopted", session: adoptedSession };
}

/**
 * The session named by SKILL_SUMMON_SESSION, for a command: used as it is, whoever owns it, so that several
 * commands share it also inside a harness (#412). Undefined when none is named; throws when it cannot be used.
 */
export async function namedSession(tempRoot: string = tmpdir()): Promise<SummonSession | undefined> {
  const root = process.env.SKILL_SUMMON_SESSION;
  if (!root) return undefined;
  const refuse = (reason: string) => new Error(`the session in SKILL_SUMMON_SESSION cannot be used: ${reason}`);
  if (!isDisposableSessionRoot(root, tempRoot)) throw refuse(`${root} is not a session folder in ${tempRoot}`);
  try {
    const rootStat = await lstat(root);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`${root} is a link or a file, not a folder`);
    if (!isCurrentProcessUid(rootStat.uid)) throw new Error(`${root} belongs to another user`);
    if (!(await readdir(root)).includes(MANIFEST_FILE)) throw new Error(`${root} is not a session: it has no ${MANIFEST_FILE}`);
    const session = await SummonSession.loadAt(root, tempRoot);
    await assertConfinedPath(root, ultraDir(root), "Campaign directory");
    return session;
  } catch (error) {
    const gone = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw refuse(gone ? `${root} is not there` : errorMessage(error));
  }
}

/** Why SKILL_SUMMON_SESSION names a session that is not there any more, or not ours, if that is so. */
export async function lostNamedSession(tempRoot: string = tmpdir()): Promise<string | undefined> {
  const root = process.env.SKILL_SUMMON_SESSION;
  if (!root || !isDisposableSessionRoot(root, tempRoot)) return undefined;
  try {
    const rootStat = await lstat(root);
    if (!rootStat.isDirectory()) return undefined;
    if (!isCurrentProcessUid(rootStat.uid)) return `${root} belongs to another user`;
    return (await readdir(root)).includes(MANIFEST_FILE) ? undefined : `${root} is not a session: it has no ${MANIFEST_FILE}`;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? `${root} is not there` : undefined;
  }
}

/**
 * Reuse the session root named by SKILL_SUMMON_SESSION if it is set, so a
 * server keeps to the session it was given, if it can take it over. Otherwise
 * open a fresh session; callers should surface `created` so the invoker
 * knows to export SKILL_SUMMON_SESSION to keep reusing it.
 *
 * The env-supplied root MUST be a disposable session dir we could have created
 * (a `skill-summon-session-*` mkdtemp under the OS temp dir). Anything else is
 * refused rather than adopted — see isDisposableSessionRoot().
 */
export async function resolveSession(
  opts: OpenSessionOptions & NewFolder & { /** Neither use the session in SKILL_SUMMON_SESSION nor find it again another way. */ ignoreNamed?: boolean } = {},
): Promise<ResolveSessionResult> {
  const tempRoot = opts.tempRoot ?? tmpdir();
  const harnessSessionId = harnessSessionIdFor(opts.harnessSessionId);
  const existingRoot = opts.ignoreNamed ? undefined : process.env.SKILL_SUMMON_SESSION;
  if (existingRoot) {
    if (!isDisposableSessionRoot(existingRoot, tempRoot)) {
      throw new Error(
        `SKILL_SUMMON_SESSION points at ${existingRoot}, which is not a disposable ` +
          `session directory. A session root must be a "${SESSION_DIR_PREFIX}*" ` +
          `directory directly under the OS temp dir (${tempRoot}); summon refuses ` +
          `to write into or delete any other path.`,
      );
    }
    const existing = await SummonSession.loadAt(existingRoot, tempRoot);
    if (harnessSessionId === undefined) {
      await assertConfinedPath(existingRoot, ultraDir(existingRoot), "Campaign directory");
      return {
        session: existing,
        created: false,
      };
    }
    if (
      existing.harnessSessionId === harnessSessionId &&
      hasProvenDeadPid(existing.pid)
    ) {
      const outcome = await tryReattachWithClaim(
        existingRoot,
        tempRoot,
        true,
        harnessSessionId,
      );
      if (outcome.status === "adopted") {
        return {
          session: outcome.session,
          created: false,
        };
      }
      // Contender or crash-left claim ("busy") or concurrently invalidated/deleted:
      // skip this root and create a fresh root without waiting or scanning.
      return {
        session: await openSession({ ...opts, harnessSessionId: harnessSessionId ?? null, tempRoot }),
        created: true,
      };
    }
  }

  if (harnessSessionId) {
    const ignored = opts.ignoreNamed ? process.env.SKILL_SUMMON_SESSION : undefined;
    const match = await findIndexedDeadSession(tempRoot, harnessSessionId, ignored);
    if (match) {
      const outcome = await tryReattachWithClaim(
        match,
        tempRoot,
        true,
        harnessSessionId,
      );
      if (outcome.status === "adopted") {
        return {
          session: outcome.session,
          created: false,
        };
      }
    }
  }

  return {
    session: await openSession({ ...opts, harnessSessionId: harnessSessionId ?? null, tempRoot }),
    created: true,
  };
}

type HarnessSessionIndexEntry = {
  version: 1;
  roots: string[];
};

const indexWriteQueues = new Map<string, Promise<void>>();

function sessionIndexDirName(): string {
  const uid = process.getuid?.();
  return uid === undefined
    ? SESSION_INDEX_DIR_PREFIX
    : `${SESSION_INDEX_DIR_PREFIX}-${uid}`;
}

function sessionIndexDir(tempRoot: string): string {
  return path.join(tempRoot, sessionIndexDirName());
}

function harnessSessionIndexKey(harnessSessionId: string): string {
  return createHash("sha256")
    .update("skill-summon-harness-session-v1\0")
    .update(harnessSessionId, "utf8")
    .digest("hex");
}

async function assertConfinedIndexDir(
  tempRoot: string,
  indexDir: string,
): Promise<void> {
  await assertConfinedPrivateMetadataDir(
    tempRoot,
    indexDir,
    "Session index directory",
  );
}

function parseIndexEntry(raw: unknown): string[] | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || !Array.isArray(obj.roots)) {
    return undefined;
  }
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const item of obj.roots) {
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

async function readConfinedIndexFile(
  indexDir: string,
  entryPath: string,
): Promise<{ exists: boolean; confined: boolean; roots?: string[] }> {
  try {
    await assertConfinedPath(indexDir, entryPath, "Session index entry");
  } catch {
    return { exists: true, confined: false };
  }

  let entryStat;
  try {
    entryStat = await lstat(entryPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { exists: false, confined: true };
    }
    return { exists: true, confined: false };
  }

  if (
    entryStat.isSymbolicLink() ||
    !entryStat.isFile() ||
    !isCurrentProcessUid(entryStat.uid)
  ) {
    return { exists: true, confined: false };
  }
  if (entryStat.size > MAX_INDEX_ENTRY_BYTES) {
    return { exists: true, confined: true, roots: undefined };
  }

  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  let handle;
  try {
    handle = await open(entryPath, flags);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { exists: false, confined: true };
    }
    return { exists: true, confined: false };
  }

  try {
    const openedStat = await handle.stat();
    if (!openedStat.isFile() || !isCurrentProcessUid(openedStat.uid)) {
      return { exists: true, confined: false };
    }
    if (openedStat.size > MAX_INDEX_ENTRY_BYTES) {
      return { exists: true, confined: true, roots: undefined };
    }
    const maxReadBytes = MAX_INDEX_ENTRY_BYTES + 1;
    const buffer = Buffer.allocUnsafe(maxReadBytes);
    let totalBytes = 0;
    while (totalBytes < maxReadBytes) {
      const { bytesRead } = await handle.read(
        buffer,
        totalBytes,
        maxReadBytes - totalBytes,
        totalBytes,
      );
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
    }
    if (totalBytes > MAX_INDEX_ENTRY_BYTES) {
      return { exists: true, confined: true, roots: undefined };
    }
    const raw = buffer.subarray(0, totalBytes).toString("utf8");
    return {
      exists: true,
      confined: true,
      roots: parseIndexEntry(JSON.parse(raw) as unknown),
    };
  } catch {
    return { exists: true, confined: true, roots: undefined };
  } finally {
    await handle.close();
  }
}

function enqueueIndexUpdate(
  indexDir: string,
  key: string,
  fn: () => Promise<void>,
): Promise<void> {
  const queueKey = `${indexDir}\0${key}`;
  const prev = indexWriteQueues.get(queueKey) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tracked = next.then(
    () => {
      if (indexWriteQueues.get(queueKey) === tracked) {
        indexWriteQueues.delete(queueKey);
      }
    },
    () => {
      if (indexWriteQueues.get(queueKey) === tracked) {
        indexWriteQueues.delete(queueKey);
      }
    },
  );
  indexWriteQueues.set(queueKey, tracked);
  return next;
}

async function writeIndexEntryAtomically(
  indexDir: string,
  entryPath: string,
  key: string,
  roots: readonly string[],
): Promise<void> {
  const tmpPath = path.join(
    indexDir,
    `.tmp-${key}-${process.pid}-${randomUUID()}`,
  );
  const payload: HarnessSessionIndexEntry = {
    version: 1,
    roots: [...roots],
  };
  try {
    await writeFile(tmpPath, `${JSON.stringify(payload)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await replaceFile(tmpPath, entryPath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => {});
  }
}

async function recordSessionInIndex(
  tempRoot: string,
  harnessSessionId: string,
  sessionRoot: string,
): Promise<void> {
  const indexDir = sessionIndexDir(tempRoot);
  const key = harnessSessionIndexKey(harnessSessionId);
  const absoluteRoot = path.resolve(sessionRoot);
  await enqueueIndexUpdate(indexDir, key, async () => {
    try {
      await mkdir(indexDir, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") return;
    }
    try {
      await assertConfinedIndexDir(tempRoot, indexDir);
    } catch {
      return;
    }

    const entryPath = path.join(indexDir, `${key}.json`);
    const existing = await readConfinedIndexFile(indexDir, entryPath);
    if (!existing.confined) return;
    const existingRoots = existing.roots ?? [];
    if (existingRoots[0] === absoluteRoot) return;

    const nextRoots = [
      absoluteRoot,
      ...existingRoots.filter((item) => item !== absoluteRoot),
    ].slice(0, MAX_INDEX_ROOTS_PER_ID);

    await writeIndexEntryAtomically(indexDir, entryPath, key, nextRoots);
  });
}

async function removeSessionFromIndex(
  tempRoot: string,
  harnessSessionId: string,
  sessionRoot: string,
): Promise<void> {
  const indexDir = sessionIndexDir(tempRoot);
  const key = harnessSessionIndexKey(harnessSessionId);
  const absoluteRoot = path.resolve(sessionRoot);
  await enqueueIndexUpdate(indexDir, key, async () => {
    try {
      await assertConfinedIndexDir(tempRoot, indexDir);
    } catch {
      return;
    }

    const entryPath = path.join(indexDir, `${key}.json`);
    const existing = await readConfinedIndexFile(indexDir, entryPath);
    if (!existing.confined || !existing.exists || !existing.roots) return;
    if (!existing.roots.includes(absoluteRoot)) return;

    const nextRoots = existing.roots.filter((item) => item !== absoluteRoot);
    if (nextRoots.length === 0) {
      await rm(entryPath, { force: true });
      return;
    }

    await writeIndexEntryAtomically(indexDir, entryPath, key, nextRoots);
  });
}

async function findIndexedDeadSession(
  tempRoot: string,
  harnessSessionId: string,
  except?: string,
): Promise<string | undefined> {
  const indexDir = sessionIndexDir(tempRoot);
  try {
    await assertConfinedIndexDir(tempRoot, indexDir);
  } catch {
    return undefined;
  }

  const key = harnessSessionIndexKey(harnessSessionId);
  const entryPath = path.join(indexDir, `${key}.json`);
  const existing = await readConfinedIndexFile(indexDir, entryPath);
  if (!existing.confined || !existing.exists || !existing.roots || existing.roots.length === 0) {
    return undefined;
  }

  const matches: { root: string; createdAt: string }[] = [];
  const exceptKey = except ? await sessionRootKey(except) : undefined;
  for (const candidateRoot of existing.roots) {
    if (exceptKey !== undefined && (await sessionRootKey(candidateRoot)) === exceptKey) continue;
    try {
      await assertDisposableSessionRoot(candidateRoot, tempRoot);
      await assertConfinedPath(
        candidateRoot,
        path.join(candidateRoot, MANIFEST_FILE),
        "Session manifest",
      );
    } catch {
      continue;
    }
    const manifest = await readManifestSafely(candidateRoot);
    if (!manifest || manifest.harnessSessionId !== harnessSessionId) continue;
    if (!hasProvenDeadPid(manifest.pid)) continue;
    matches.push({
      root: candidateRoot,
      createdAt: manifest.createdAt,
    });
  }

  if (matches.length === 0) return undefined;
  matches.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return matches[0]!.root;
}

/**
 * The root this process was told to reuse (`SKILL_SUMMON_SESSION`), keyed with
 * `sessionRootKey` so any spelling of the temp dir names the same root. The
 * background reaper excludes it. Resumable roots indexed by harness session id
 * are protected by `reapSessions` itself (INDEXED_SESSION_RETENTION_HOURS), for
 * every reaper in every process, so they are not listed here.
 */
export async function reattachableSessionRoots(
  opts: { env?: NodeJS.ProcessEnv | undefined } = {},
): Promise<string[]> {
  const envRoot = (opts.env ?? process.env).SKILL_SUMMON_SESSION?.trim();
  return envRoot ? [await sessionRootKey(envRoot)] : [];
}

/** List valid warm roots without creating or mutating a session. */
export async function listSessions(
  opts: ListSessionOptions = {},
): Promise<SessionSummary[]> {
  const tempRoot = opts.tempRoot ?? tmpdir();
  let entries;
  try {
    entries = await readdir(tempRoot, { withFileTypes: true });
  } catch (error) {
    throw new Error(
      `Could not list session roots in ${tempRoot}: ${errorMessage(error)}`,
    );
  }

  const sessions: SessionSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(SESSION_DIR_PREFIX)) {
      continue;
    }
    const root = path.join(tempRoot, entry.name);
    const manifest = await readManifestSafely(root);
    if (!manifest) continue;
    sessions.push({
      id: manifest.id,
      name: entry.name,
      root,
      createdAt: manifest.createdAt,
      skillCount: manifest.skills.length,
      skills: manifest.skills.map((skill) => skill.id),
    });
  }
  return sessions.sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
}

/** Resolve a listed session by manifest id, generated directory name, or root. */
export async function findSession(
  identifier: string,
  opts: ListSessionOptions = {},
): Promise<SessionSummary> {
  const cleaned = identifier.trim();
  if (!cleaned) throw new Error("Session identifier must not be empty.");
  const matches = (await listSessions(opts)).filter(
    (session) =>
      session.id === cleaned ||
      session.name === cleaned ||
      path.resolve(session.root) === path.resolve(cleaned),
  );
  if (matches.length === 0) {
    throw new Error(`Warm session not found: ${cleaned}`);
  }
  if (matches.length > 1) {
    throw new Error(`Warm session identifier is ambiguous: ${cleaned}`);
  }
  return matches[0]!;
}

type RetentionDecision =
  | { kind: "preserve"; needsPauseWrite: boolean }
  | { kind: "reap"; ageHours: number; needsPauseWrite: boolean };

async function evaluateRetentionDecision(
  sessionRoot: string,
  manifest: SessionManifest | undefined,
  mtimeMs: number,
  paused: PausedCampaignRetention,
  ttlHours: number,
  nowMs: number,
  dryRun: boolean,
): Promise<RetentionDecision> {
  if (paused.kind === "preserve") {
    return { kind: "preserve", needsPauseWrite: false };
  }
  const createdAt = manifest ? Date.parse(manifest.createdAt) : Number.NaN;
  let startedAt = Number.isFinite(createdAt) ? createdAt : mtimeMs;
  let effectiveTtlHours = ttlHours;
  let needsPauseWrite = false;

  if (paused.kind === "paused") {
    if (manifest === undefined) {
      return { kind: "preserve", needsPauseWrite: false };
    }
    const pauseBoundary = await resolvePauseBoundaryMs(
      sessionRoot,
      manifest.pid,
      manifest.ownerGeneration,
      paused.recordSha256,
      nowMs,
      dryRun,
    );
    if (pauseBoundary.kind === "preserve") {
      return { kind: "preserve", needsPauseWrite: false };
    }
    startedAt = pauseBoundary.boundaryMs;
    effectiveTtlHours = paused.retentionHours;
    needsPauseWrite = pauseBoundary.needsMutation;
  }

  const ageHours = Math.max(0, (nowMs - startedAt) / 3_600_000);
  if (ageHours < effectiveTtlHours) {
    return { kind: "preserve", needsPauseWrite };
  }
  return { kind: "reap", ageHours, needsPauseWrite };
}

/** Remove expired, abandoned session roots while preserving every live PID. */
export async function reapSessions(
  opts: ReapSessionOptions = {},
): Promise<ReapSessionOutcome> {
  const dryRun = opts.dryRun ?? false;
  const ttlHours = opts.ttlHours ?? sessionTtlHours();
  if (!Number.isFinite(ttlHours) || ttlHours < 0) {
    throw new Error(
      `Session TTL must be a non-negative number, got: ${ttlHours}`,
    );
  }

  const root = opts.tempRoot ?? tmpdir();
  const excluded = new Set(
    await Promise.all((opts.excludeRoots ?? []).map((item) => sessionRootKey(item))),
  );
  const now = (opts.now ?? new Date()).getTime();
  const candidates: ReapedSession[] = [];
  const liveProtected: string[] = [];
  const indexedProtected: string[] = [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    throw new Error(
      `Could not scan session roots in ${root}: ${errorMessage(error)}`,
    );
  }
  const reattachable = await indexedReattachRoots(
    root,
    now,
    entries.some((entry) => entry.name === sessionIndexDirName()),
  );

  let scanned = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(SESSION_DIR_PREFIX))
      continue;
    const sessionRoot = path.join(root, entry.name);
    const rootKey = await sessionRootKey(sessionRoot);
    if (excluded.has(rootKey)) continue;
    scanned++;

    const prelimManifest = await readManifestSafely(sessionRoot);
    if (prelimManifest?.pid !== undefined && isProcessLive(prelimManifest.pid)) {
      liveProtected.push(sessionRoot);
      continue;
    }
    let prelimStat;
    try {
      prelimStat = await lstat(sessionRoot);
    } catch (error) {
      if (isConcurrentRemoval(error)) continue;
      throw error;
    }
    if (prelimStat.isSymbolicLink() || !prelimStat.isDirectory()) {
      continue;
    }

    const prelimPaused = await loadPausedCampaignRetention(sessionRoot);
    // A paused campaign's root follows its charter's own retention, which the
    // person decided; the indexed window covers every other resumable root.
    if (
      prelimPaused.kind === "absent" &&
      (reattachable.kind === "unreadable"
        ? prelimManifest?.harnessSessionId !== undefined
        : reattachable.roots.has(rootKey))
    ) {
      indexedProtected.push(sessionRoot);
      continue;
    }
    const prelimDecision = await evaluateRetentionDecision(
      sessionRoot,
      prelimManifest,
      prelimStat.mtimeMs,
      prelimPaused,
      ttlHours,
      now,
      true,
    );

    if (dryRun) {
      if (prelimDecision.kind !== "reap") continue;
      let realSessionRoot: string;
      try {
        realSessionRoot = await realpath(sessionRoot);
      } catch (error) {
        if (isConcurrentRemoval(error)) continue;
        throw error;
      }
      if (await hasExistingSessionClaimForRealRoot(realSessionRoot, root)) {
        continue;
      }
      let bytes = 0;
      try {
        bytes = await directorySize(sessionRoot);
      } catch (error) {
        if (isConcurrentRemoval(error)) continue;
        throw error;
      }
      candidates.push({
        root: sessionRoot,
        ageHours: prelimDecision.ageHours,
        bytes,
      });
      continue;
    }

    if (
      !prelimDecision.needsPauseWrite &&
      prelimDecision.kind !== "reap"
    ) {
      continue;
    }

    const claimAttempt = await acquireSessionClaim(sessionRoot, root, "gc");
    if (claimAttempt.status !== "acquired") {
      continue;
    }

    try {
      let sessionStat;
      try {
        sessionStat = await lstat(sessionRoot);
      } catch (error) {
        if (isConcurrentRemoval(error)) continue;
        throw error;
      }
      if (sessionStat.isSymbolicLink() || !sessionStat.isDirectory()) {
        continue;
      }

      const manifest = await readManifestSafely(sessionRoot);
      if (manifest?.pid !== undefined && isProcessLive(manifest.pid)) {
        liveProtected.push(sessionRoot);
        continue;
      }

      const paused = await loadPausedCampaignRetention(
        sessionRoot,
        createCampaignStoreClaimBorrow(claimAttempt),
      );
      const decision = await evaluateRetentionDecision(
        sessionRoot,
        manifest,
        sessionStat.mtimeMs,
        paused,
        ttlHours,
        now,
        false,
      );
      if (decision.kind !== "reap") continue;

      let bytes = 0;
      try {
        bytes = await directorySize(sessionRoot);
      } catch (error) {
        if (isConcurrentRemoval(error)) continue;
        throw error;
      }
      try {
        await quarantineAndRemoveSessionRoot(sessionRoot);
      } catch (error) {
        if (isConcurrentRemoval(error)) continue;
        throw error;
      }
      candidates.push({ root: sessionRoot, ageHours: decision.ageHours, bytes });
      if (manifest?.harnessSessionId !== undefined) {
        await removeSessionFromIndex(
          root,
          manifest.harnessSessionId,
          sessionRoot,
        ).catch(() => {});
      }
    } finally {
      await claimAttempt.release();
    }
  }

  return {
    dryRun,
    ttlHours,
    scanned,
    candidates,
    reclaimedBytes: candidates.reduce((total, item) => total + item.bytes, 0),
    liveProtected,
    indexedProtected,
  };
}

type PausedCampaignRetention =
  | { kind: "absent" }
  | { kind: "not_paused" }
  | { kind: "preserve" }
  | { kind: "paused"; retentionHours: number; recordSha256: string };

async function loadPausedCampaignRetention(
  sessionRoot: string,
  _claimBorrow?: CampaignStoreClaimBorrow,
): Promise<PausedCampaignRetention> {
  const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
  let campaignStat;
  try {
    campaignStat = await lstat(campaignDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "absent" };
    }
    return { kind: "preserve" };
  }
  if (campaignStat.isSymbolicLink() || !campaignStat.isDirectory()) {
    return { kind: "preserve" };
  }
  const loaded = await loadUltra(sessionRoot);
  if (!loaded.exists) return { kind: "absent" };
  if (loaded.corrupted || !loaded.recordSha256) return { kind: "preserve" };
  const { state, plan, approval } = loaded.state;
  // An approved campaign keeps its approved retention while it runs and while a
  // requested change is being redrafted (PLANNING after approval).
  const approved = state === UltraStates.running || (state === UltraStates.planning && approval !== null);
  if (approved && plan !== null) {
    return {
      kind: "paused",
      // While a change is redrafted, the retention the person approved holds until a new plan is approved.
      retentionHours: state === UltraStates.planning ? Math.max(approval?.retention ?? 0, plan.sessionRetention) : plan.sessionRetention,
      recordSha256: loaded.recordSha256,
    };
  }
  return { kind: "not_paused" };
}

async function quarantineAndRemoveSessionRoot(
  sessionRoot: string,
): Promise<void> {
  const parentDir = path.dirname(path.resolve(sessionRoot));
  const quarantinePath = path.join(
    parentDir,
    `.skill-summon-reap-${process.pid}-${randomUUID()}`,
  );
  await rename(sessionRoot, quarantinePath);
  await rm(quarantinePath, { recursive: true, force: true });
}

async function clearPauseBoundary(sessionRoot: string): Promise<void> {
  const pausePath = path.join(sessionRoot, CAMPAIGN_DIR_NAME, CAMPAIGN_PAUSE_FILE);
  await assertConfinedPath(sessionRoot, pausePath, "Campaign pause boundary");
  let pauseStat;
  try {
    pauseStat = await lstat(pausePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (pauseStat.isSymbolicLink() || !pauseStat.isFile()) {
    throw new Error(
      `Campaign pause boundary must be a regular file: ${pausePath}`,
    );
  }
  await rm(pausePath, { force: true });
}

type PauseBoundaryResolution =
  | { kind: "preserve" }
  | { kind: "boundary"; boundaryMs: number; needsMutation: boolean };

async function resolvePauseBoundaryMs(
  sessionRoot: string,
  expectedPid: number,
  expectedOwnerGeneration: string | undefined,
  expectedRecordSha256: string,
  nowMs: number,
  dryRun: boolean,
): Promise<PauseBoundaryResolution> {
  const pausePath = path.join(sessionRoot, CAMPAIGN_DIR_NAME, CAMPAIGN_PAUSE_FILE);
  try {
    await assertConfinedPath(sessionRoot, pausePath, "Campaign pause boundary");
  } catch {
    return { kind: "preserve" };
  }

  let stat;
  try {
    stat = await lstat(pausePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      if (!dryRun) {
        try {
          await writePauseBoundary(
            pausePath,
            expectedPid,
            expectedOwnerGeneration,
            expectedRecordSha256,
            nowMs,
          );
        } catch {
          return { kind: "preserve" };
        }
      }
      return { kind: "boundary", boundaryMs: nowMs, needsMutation: true };
    }
    return { kind: "preserve" };
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { kind: "preserve" };
  }

  let raw: string;
  try {
    raw = await readFile(pausePath, "utf8");
  } catch {
    return { kind: "preserve" };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      if (!dryRun) {
        try {
          await writePauseBoundary(
            pausePath,
            expectedPid,
            expectedOwnerGeneration,
            expectedRecordSha256,
            nowMs,
          );
        } catch {
          return { kind: "preserve" };
        }
      }
      return { kind: "boundary", boundaryMs: nowMs, needsMutation: true };
    }
    const obj = parsed as Record<string, unknown>;
    const pausedAtMs =
      typeof obj.pausedAt === "string" ? Date.parse(obj.pausedAt) : Number.NaN;
    const objOwnerGen =
      typeof obj.ownerGeneration === "string" &&
      obj.ownerGeneration.trim().length > 0
        ? obj.ownerGeneration
        : undefined;
    const hasValidOwnerGenField =
      obj.ownerGeneration === undefined || objOwnerGen !== undefined;
    const ownerGenMatches =
      hasValidOwnerGenField && objOwnerGen === expectedOwnerGeneration;
    if (
      !Number.isFinite(pausedAtMs) ||
      pausedAtMs > nowMs ||
      obj.pid !== expectedPid ||
      obj.recordSha256 !== expectedRecordSha256 ||
      !ownerGenMatches
    ) {
      if (!dryRun) {
        try {
          await writePauseBoundary(
            pausePath,
            expectedPid,
            expectedOwnerGeneration,
            expectedRecordSha256,
            nowMs,
          );
        } catch {
          return { kind: "preserve" };
        }
      }
      return { kind: "boundary", boundaryMs: nowMs, needsMutation: true };
    }
    return { kind: "boundary", boundaryMs: pausedAtMs, needsMutation: false };
  } catch {
    if (!dryRun) {
      try {
        await writePauseBoundary(
          pausePath,
          expectedPid,
          expectedOwnerGeneration,
          expectedRecordSha256,
          nowMs,
        );
      } catch {
        return { kind: "preserve" };
      }
    }
    return { kind: "boundary", boundaryMs: nowMs, needsMutation: true };
  }
}

async function writePauseBoundary(
  pausePath: string,
  pid: number,
  ownerGeneration: string | undefined,
  recordSha256: string,
  nowMs: number,
): Promise<void> {
  const campaignDir = path.dirname(pausePath);
  const tmpPath = path.join(
    campaignDir,
    `.${CAMPAIGN_PAUSE_FILE}.tmp-${process.pid}-${randomUUID()}`,
  );
  const payload = {
    pausedAt: new Date(nowMs).toISOString(),
    pid,
    ...(ownerGeneration === undefined ? {} : { ownerGeneration }),
    recordSha256,
  };
  let renamed = false;
  try {
    await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    try {
      const targetStat = await lstat(pausePath);
      if (targetStat.isSymbolicLink() || !targetStat.isFile()) {
        throw new Error(
          `Campaign pause boundary must be a regular file: ${pausePath}`,
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    await replaceFile(tmpPath, pausePath);
    renamed = true;
  } finally {
    if (!renamed) {
      await rm(tmpPath, { force: true }).catch(() => {});
    }
  }
}

function sessionTtlHours(): number {
  const configured = process.env.SKILL_SUMMON_TTL_HOURS;
  if (configured === undefined) return DEFAULT_SESSION_TTL_HOURS;
  const value = Number(configured);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(
      `SKILL_SUMMON_TTL_HOURS must be a non-negative number, got: ${configured}`,
    );
  }
  return value;
}

/** Seconds are plenty for a change of the manifest. One dated in the future is no newer than an old one. */
async function isOldLock(lock: string): Promise<boolean> {
  return lstat(lock).then(({ mtimeMs }) => Math.abs(Date.now() - mtimeMs) > 10_000, () => false);
}

/** The manifest on disk, or undefined when there is none or no usable one. A read that fails is tried again. */
async function readSavedManifest(root: string): Promise<SessionManifest | undefined> {
  for (let attempt = 1; ; attempt += 1) {
    let raw: string;
    try {
      raw = await readFile(path.join(root, MANIFEST_FILE), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      if (attempt >= 10) {
        throw new Error(`Could not read the skill list of session ${root}, so it was not changed: ${errorMessage(error)}`, { cause: error });
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
      continue;
    }
    try {
      return parseSessionManifest(JSON.parse(raw) as unknown);
    } catch {
      return undefined;
    }
  }
}

async function readManifestSafely(
  root: string,
): Promise<SessionManifest | undefined> {
  try {
    const parsed = JSON.parse(
      await readFile(path.join(root, MANIFEST_FILE), "utf8"),
    ) as unknown;
    return parseSessionManifest(parsed);
  } catch {
    return undefined;
  }
}

function parseSessionManifest(raw: unknown): SessionManifest | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || obj.id.length === 0) return undefined;
  if (typeof obj.createdAt !== "string") return undefined;
  if (!isValidPid(obj.pid)) return undefined;
  if (!Array.isArray(obj.skills)) return undefined;
  if (
    obj.harnessSessionId !== undefined &&
    (typeof obj.harnessSessionId !== "string" ||
      obj.harnessSessionId.trim().length === 0)
  ) {
    return undefined;
  }
  if (
    obj.ownerGeneration !== undefined &&
    (typeof obj.ownerGeneration !== "string" ||
      obj.ownerGeneration.trim().length === 0)
  ) {
    return undefined;
  }
  return obj as SessionManifest;
}

function isValidPid(pid: unknown): pid is number {
  return typeof pid === "number" && Number.isSafeInteger(pid) && pid > 0;
}

function hasProvenDeadPid(pid: unknown): boolean {
  if (!isValidPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return isZombie(pid);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

function isProcessLive(pid: unknown): boolean {
  if (!isValidPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return !isZombie(pid);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    return true;
  }
}

/**
 * Total size of the session's FILES. A directory's own inode size is excluded:
 * it is platform-dependent (4096 on ext4, ~64 on APFS), so counting it makes
 * `reclaimedBytes` report a different number for identical content per host.
 * Same rule as payload-cache's directorySize (#41).
 */
async function directorySize(root: string, isRoot = true): Promise<number> {
  const target = await lstat(root);
  if (!target.isDirectory()) return target.size;
  let bytes = 0;
  for (const entry of await readdir(root)) {
    if (isRoot && entry === ROOT_SESSION_CLAIM_FILE) continue;
    bytes += await directorySize(path.join(root, entry), false);
  }
  return bytes;
}

export function isConcurrentRemoval(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
