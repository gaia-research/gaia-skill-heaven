import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
} from "node:fs/promises";
import path from "node:path";

import {
  parseArborIdentity,
  assertSkillIndex,
  readArborPublication,
  type ArborPublication,
  type ArborPublicationDocuments,
  type SkillIndex,
} from "skill-zero";

import {
  payloadCacheMaxBytes,
  payloadCacheRoot,
} from "../summon/payload-cache.js";
import {
  identityFromRecord,
  missingIdentity,
  type ArborIdentityLoad,
  type CachedIdentityRecord,
} from "./arbor-identity-source.js";
import { readConfinedFile } from "./confined-file.js";

const TREE_CACHE_DIR_NAME = "tree-cache";
const SKILL_INDEX_CACHE_SCHEMA = "gaia.tree-cache-index/v1" as const;
const ARBOR_CACHE_SCHEMA = "gaia.tree-cache-arbor/v1" as const;
const SKILL_INDEX_CACHE_FILE = "skill-index.json";
const ARBOR_CACHE_FILE = "arbor-publication.json";
const WRITE_LOCK_DIR = ".write.lock";
const DARWIN_O_NOFOLLOW_ANY = 0x20000000;

const inProcessWriteQueues = new Map<string, Promise<unknown>>();

export type CachedSkillIndex = Readonly<{
  cachedAt: string;
  source: string;
  index: SkillIndex;
}>;

export type CachedArborPublication = Readonly<{
  cachedAt: string;
  source: string;
  documents: ArborPublicationDocuments;
  publication: ArborPublication;
  /** The identity state the live read that wrote this entry observed, re-classified on read. */
  identity: ArborIdentityLoad;
}>;

export type TreeCacheOptions = {
  /** Override root (defaults to `payloadCacheRoot()`, inside existing P3 location). */
  root?: string | undefined;
  /** Override max bytes (defaults to `SKILL_SUMMON_CACHE_MAX_MB` / 16 MiB). */
  maxBytes?: number | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  now?: (() => Date) | undefined;
  /**
   * Test seam: runs after the temp file is written and before the budget is
   * re-checked and the rename commits it (lets a test grow a sibling entry the
   * way a writer outside this process's lock could).
   */
  beforeCommitForTest?: (() => Promise<void> | void) | undefined;
};

type SerializedIndexEntry = {
  schema: typeof SKILL_INDEX_CACHE_SCHEMA;
  cachedAt: string;
  source: string;
  index: SkillIndex;
};

type SerializedArborEntry = {
  schema: typeof ARBOR_CACHE_SCHEMA;
  cachedAt: string;
  source: string;
  documents: ArborPublicationDocuments;
  /** What the live read learned about `/graph/arbor/identity.json`. */
  identityRecord?: CachedIdentityRecord;
  /** Entries written before the Tree published its identity carried a parsed object here. */
  identity?: unknown;
};

/**
 * Persisted canon Tree cache stored strictly inside `payloadCacheRoot()/tree-cache`
 * alongside `entries/` (zero new top-level write locations under P3).
 */
export class TreeCache {
  readonly root: string;
  readonly cacheDir: string;
  readonly maxBytes: number;
  readonly #now: () => Date;
  readonly #beforeCommit: (() => Promise<void> | void) | undefined;

  constructor(opts: TreeCacheOptions = {}) {
    this.#beforeCommit = opts.beforeCommitForTest;
    this.root = opts.root ?? opts.env?.SKILL_SUMMON_CACHE_DIR ?? payloadCacheRoot();
    this.cacheDir = path.join(this.root, TREE_CACHE_DIR_NAME);
    this.maxBytes = opts.maxBytes ?? payloadCacheMaxBytes(opts.env);
    if (!Number.isFinite(this.maxBytes) || this.maxBytes < 0) {
      throw new Error(
        `Tree cache size must be non-negative, got: ${this.maxBytes}`,
      );
    }
    this.#now = opts.now ?? (() => new Date());
  }

  async writeSkillIndex(index: SkillIndex, source: string): Promise<boolean> {
    if (this.maxBytes === 0) return false;
    const payload: SerializedIndexEntry = {
      schema: SKILL_INDEX_CACHE_SCHEMA,
      cachedAt: this.#now().toISOString(),
      source,
      index,
    };
    return await this.#writeAtomic(
      SKILL_INDEX_CACHE_FILE,
      Buffer.from(`${JSON.stringify(payload)}\n`, "utf8"),
    );
  }

  async readSkillIndex(): Promise<CachedSkillIndex | undefined> {
    if (this.maxBytes === 0) return undefined;
    const raw = await this.#readValidatedBytes(SKILL_INDEX_CACHE_FILE);
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw.toString("utf8")) as unknown;
      if (!isPlainObject(parsed)) return undefined;
      if (parsed.schema !== SKILL_INDEX_CACHE_SCHEMA) return undefined;
      if (!isValidIsoTimestamp(parsed.cachedAt)) return undefined;
      if (typeof parsed.source !== "string" || parsed.source.length === 0) {
        return undefined;
      }
      assertSkillIndex(parsed.index);
      return {
        cachedAt: parsed.cachedAt,
        source: parsed.source,
        index: parsed.index,
      };
    } catch {
      return undefined;
    }
  }

  async writeArborPublication(
    documents: ArborPublicationDocuments,
    source: string,
    identityRecord: CachedIdentityRecord | null = null,
  ): Promise<boolean> {
    if (this.maxBytes === 0) return false;
    const payload: SerializedArborEntry = {
      schema: ARBOR_CACHE_SCHEMA,
      cachedAt: this.#now().toISOString(),
      source,
      documents,
      ...(identityRecord ? { identityRecord } : {}),
    };
    return await this.#writeAtomic(
      ARBOR_CACHE_FILE,
      Buffer.from(`${JSON.stringify(payload)}\n`, "utf8"),
    );
  }

  async readArborPublication(): Promise<CachedArborPublication | undefined> {
    if (this.maxBytes === 0) return undefined;
    const raw = await this.#readValidatedBytes(ARBOR_CACHE_FILE);
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw.toString("utf8")) as unknown;
      if (!isPlainObject(parsed)) return undefined;
      if (parsed.schema !== ARBOR_CACHE_SCHEMA) return undefined;
      if (!isValidIsoTimestamp(parsed.cachedAt)) return undefined;
      if (typeof parsed.source !== "string" || parsed.source.length === 0) {
        return undefined;
      }
      if (!isValidArborDocuments(parsed.documents)) return undefined;
      const publication = readArborPublication(parsed.documents);
      const identity = cachedIdentity(parsed);
      return {
        cachedAt: parsed.cachedAt,
        source: parsed.source,
        documents: parsed.documents,
        publication,
        identity,
      };
    } catch {
      return undefined;
    }
  }

  async #readValidatedBytes(fileName: string): Promise<Buffer | undefined> {
    const target = path.join(this.cacheDir, fileName);
    try {
      return await readConfinedFile(this.cacheDir, target, {
        maxBytes: this.maxBytes,
        requireCurrentOwner: true,
      });
    } catch {
      return undefined;
    }
  }

  async #writeAtomic(fileName: string, content: Buffer): Promise<boolean> {
    if (this.maxBytes === 0 || content.byteLength > this.maxBytes) {
      return false;
    }
    const resolvedCacheDir = darwinAlias(path.resolve(this.cacheDir));
    return await serializeInProcess(resolvedCacheDir, async () => {
      const dirHandle = await this.#ensureVerifiedCacheDir();
      try {
        const dirStat = await dirHandle.stat();
        return await this.#withCrossProcessLock(dirHandle, dirStat, async () => {
          await this.#pruneStaleTempFiles(dirHandle, dirStat);

          const otherBytes = await this.#otherEntryBytes(fileName, dirHandle, dirStat);
          if (otherBytes + content.byteLength > this.maxBytes) {
            return false;
          }

          const tmpName = `.tmp-${process.pid}-${randomUUID()}`;
          const openTarget = descriptorChildPath(dirHandle, dirStat, tmpName);
          const renameTo = descriptorChildPath(dirHandle, dirStat, fileName);
          const openFlags =
            constants.O_WRONLY |
            constants.O_CREAT |
            constants.O_EXCL |
            noFollowOpenFlag();
          try {
            const handle = await open(openTarget, openFlags, 0o600);
            try {
              const handleStat = await handle.stat();
              const pathStat = await lstat(openTarget);
              if (
                !handleStat.isFile() ||
                pathStat.isSymbolicLink() ||
                handleStat.dev !== pathStat.dev ||
                handleStat.ino !== pathStat.ino
              ) {
                throw new Error(`Refusing unexpected temp file inode at ${tmpName}`);
              }
              await handle.chmod(0o600);
              await handle.writeFile(content);
            } finally {
              await handle.close();
            }
            await this.#beforeCommit?.();
            // Check the budget again BEFORE the rename: once the new file has
            // replaced the old one there is nothing to fall back to, so a
            // post-rename failure would leave no cache entry at all. Until the
            // rename the previous entry stays in place and the temp file is
            // removed in `finally`.
            const totalBefore =
              (await this.#otherEntryBytes(fileName, dirHandle, dirStat)) +
              content.byteLength;
            if (totalBefore > this.maxBytes) {
              return false;
            }
            await rename(openTarget, renameTo);
            return true;
          } finally {
            await rm(openTarget, { force: true }).catch(() => {});
          }
        });
      } finally {
        await dirHandle.close();
      }
    });
  }

  async #ensureVerifiedCacheDir(): Promise<Awaited<ReturnType<typeof open>>> {
    if (process.platform !== "darwin" && process.platform !== "linux") {
      throw new Error("Secure tree-cache directory traversal is unavailable on this platform");
    }
    // Anchor traversal to held directory descriptors (/proc/self/fd/<fd> on Linux,
    // /.vol/<dev>/<ino> on Darwin) and open every step with kernel no-symlink flags.
    const canonicalRoot = darwinAlias(path.resolve(this.root));
    const rootParts = canonicalRoot.split("/").filter(Boolean);
    if (rootParts.length === 0) {
      throw new Error(`Invalid tree cache root: ${this.root}`);
    }
    const allParts = [...rootParts, TREE_CACHE_DIR_NAME];
    const dirFlags =
      constants.O_RDONLY |
      constants.O_DIRECTORY |
      noFollowOpenFlag();
    const handles: Array<Awaited<ReturnType<typeof open>>> = [];
    try {
      let currentPath = "";
      let parentHandle = await open("/", dirFlags);
      handles.push(parentHandle);
      let parentStat = await parentHandle.stat();

      for (let i = 0; i < allParts.length; i++) {
        const part = allParts[i]!;
        currentPath += `/${part}`;
        const isManagedTarget = i >= rootParts.length - 1;
        const stepTarget = descriptorChildPath(parentHandle, parentStat, part);

        let st;
        try {
          st = await lstat(stepTarget);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
          try {
            await mkdir(stepTarget, { mode: 0o700 });
          } catch (mkdirErr) {
            if ((mkdirErr as NodeJS.ErrnoException).code !== "EEXIST") {
              throw mkdirErr;
            }
          }
          st = await lstat(stepTarget);
        }
        if (st.isSymbolicLink() || !st.isDirectory()) {
          throw new Error(
            `Tree cache path component is not a regular directory: ${currentPath}`,
          );
        }

        const h = await open(stepTarget, dirFlags);
        handles.push(h);
        const fdStat = await h.stat();
        if (
          !fdStat.isDirectory() ||
          fdStat.dev !== st.dev ||
          fdStat.ino !== st.ino
        ) {
          throw new Error(
            `Tree cache directory changed during traversal: ${currentPath}`,
          );
        }
        if (
          isManagedTarget &&
          typeof process.getuid === "function" &&
          fdStat.uid !== process.getuid()
        ) {
          throw new Error(
            `Tree cache directory is not owned by current user: ${currentPath}`,
          );
        }
        if (i === allParts.length - 1) {
          await h.chmod(0o700);
        }
        parentHandle = h;
        parentStat = fdStat;
      }

      const finalHandle = handles.pop()!;
      await Promise.all(handles.map((h) => h.close()));
      return finalHandle;
    } catch (err) {
      await Promise.all(handles.map((h) => h.close()));
      throw err;
    }
  }

  async #withCrossProcessLock(
    dirHandle: Awaited<ReturnType<typeof open>>,
    dirStat: { dev: number; ino: number },
    fn: () => Promise<boolean>,
  ): Promise<boolean> {
    const lockDirPath = descriptorChildPath(dirHandle, dirStat, WRITE_LOCK_DIR);
    const token = randomUUID();
    const markerName = `pid-${process.pid}-${token}`;
    const stagingName = `.lock-${process.pid}-${token}`;
    const stagingDirPath = descriptorChildPath(dirHandle, dirStat, stagingName);
    const createFlags =
      constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      noFollowOpenFlag();

    // Non-empty directory rename lock:
    // 1. Create private `stagingDirPath` and populate `pid-<pid>-<token>` inside it FIRST.
    // 2. `rename(stagingDirPath, lockDirPath)` atomically creates or replaces an EMPTY
    //    `lockDirPath`, and fails in the kernel with `ENOTEMPTY`/`EEXIST` whenever
    //    `lockDirPath` contains any marker file.
    // 3. Stale cleanup only ever unlinks a specific dead `pid-<deadPid>-<deadToken>` file
    //    and calls `rmdir(lockDirPath)` (never recursive `rm`), so a contender can NEVER
    //    unlink a live marker or remove a non-empty replacement lock directory.
    await mkdir(stagingDirPath, { mode: 0o700 });
    try {
      const mh = await open(`${stagingDirPath}/${markerName}`, createFlags, 0o600);
      try {
        await mh.writeFile(`${process.pid}\n`, "utf8");
      } finally {
        await mh.close();
      }

      let acquired = false;
      for (let attempt = 0; attempt < 200; attempt++) {
        try {
          await rename(stagingDirPath, lockDirPath);
          acquired = true;
          break;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code !== "ENOTEMPTY" && code !== "EEXIST" && code !== "EBUSY") {
            throw err;
          }
          await this.#evictDeadLockMarkers(lockDirPath);
          await new Promise((r) => setTimeout(r, 5));
        }
      }
      if (!acquired) {
        return false;
      }
      try {
        return await fn();
      } finally {
        await unlink(`${lockDirPath}/${markerName}`).catch(() => {});
        await rmdir(lockDirPath).catch(() => {});
      }
    } finally {
      await unlink(`${stagingDirPath}/${markerName}`).catch(() => {});
      await rmdir(stagingDirPath).catch(() => {});
    }
  }

  async #evictDeadLockMarkers(lockDirPath: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(lockDirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const match = /^pid-(\d+)-[0-9a-f-]+$/iu.exec(entry.name);
      if (!match) continue;
      const ownerPid = Number(match[1]);
      if (!isProcessLive(ownerPid)) {
        await unlink(`${lockDirPath}/${entry.name}`).catch(() => {});
      }
    }
  }

  async #pruneStaleTempFiles(
    dirHandle: Awaited<ReturnType<typeof open>>,
    dirStat: { dev: number; ino: number },
  ): Promise<void> {
    const anchoredDir = descriptorDirPath(dirHandle, dirStat);
    let entries;
    try {
      entries = await readdir(anchoredDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.name.startsWith(".tmp-") && !entry.name.startsWith(".lock-")) {
        continue;
      }
      const pid = Number(/^\.(?:tmp|lock)-(\d+)-/u.exec(entry.name)?.[1]);
      if (!isProcessLive(pid)) {
        await rm(descriptorChildPath(dirHandle, dirStat, entry.name), {
          recursive: true,
          force: true,
        }).catch(() => {});
      }
    }
  }

  async #otherEntryBytes(
    replacingFile: string,
    dirHandle: Awaited<ReturnType<typeof open>>,
    dirStat: { dev: number; ino: number },
  ): Promise<number> {
    let total = 0;
    for (const name of [SKILL_INDEX_CACHE_FILE, ARBOR_CACHE_FILE]) {
      if (name === replacingFile) continue;
      try {
        const entryStat = await lstat(descriptorChildPath(dirHandle, dirStat, name));
        if (entryStat.isFile()) total += entryStat.size;
      } catch {
        // Absent or unreadable sibling does not reserve capacity.
      }
    }
    return total;
  }
}

export function treeCacheRoot(root?: string): string {
  return path.join(root ?? payloadCacheRoot(), TREE_CACHE_DIR_NAME);
}

function noFollowOpenFlag(): number {
  return process.platform === "darwin" ? DARWIN_O_NOFOLLOW_ANY : constants.O_NOFOLLOW;
}

function descriptorDirPath(
  dirHandle: Awaited<ReturnType<typeof open>>,
  dirStat: { dev: number; ino: number },
): string {
  if (process.platform === "linux") {
    return `/proc/self/fd/${dirHandle.fd}`;
  }
  if (process.platform === "darwin") {
    return `/.vol/${dirStat.dev}/${dirStat.ino}`;
  }
  throw new Error("Descriptor-anchored directory path is unavailable on this platform");
}

function descriptorChildPath(
  dirHandle: Awaited<ReturnType<typeof open>>,
  dirStat: { dev: number; ino: number },
  childName: string,
): string {
  return `${descriptorDirPath(dirHandle, dirStat)}/${childName}`;
}

async function serializeInProcess<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = inProcessWriteQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  inProcessWriteQueues.set(key, next);
  try {
    return await next;
  } finally {
    if (inProcessWriteQueues.get(key) === next) {
      inProcessWriteQueues.delete(key);
    }
  }
}

function darwinAlias(value: string): string {
  if (process.platform !== "darwin") return value;
  if (value === "/tmp" || value.startsWith("/tmp/")) return `/private${value}`;
  if (value === "/var" || value.startsWith("/var/")) return `/private${value}`;
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

/**
 * The identity a cache entry recorded. An unusable identity never discards the
 * publication beside it: it is classified and disclosed like any other read.
 */
function cachedIdentity(entry: Record<string, unknown>): ArborIdentityLoad {
  const location = "persisted tree-cache";
  const record = entry.identityRecord;
  if (isPlainObject(record) && typeof record.url === "string") {
    if (record.status === "fetched" && typeof record.raw === "string") {
      return { ...identityFromRecord({ status: "fetched", url: record.url, raw: record.raw }), location: `${location} (${record.url})` };
    }
    if (record.status === "not-published" && typeof record.httpStatus === "number") {
      return { ...identityFromRecord({ status: "not-published", url: record.url, httpStatus: record.httpStatus }), location: `${location} (${record.url})` };
    }
    if (record.status === "unreachable") {
      return { ...identityFromRecord({ status: "unreachable", url: record.url }), location: `${location} (${record.url})` };
    }
    return { ...missingIdentity(location, "the cached identity record does not conform"), state: "malformed" };
  }
  if (entry.identity !== undefined && entry.identity !== null) {
    // Written by a build that cached a parsed object: classify it as it is.
    const parsed = parseArborIdentity(entry.identity, "Cached Arbor identity");
    return parsed.ok
      ? { state: "loaded", context: parsed.context, problem: null, sha256: null, location, provenance: null }
      : { state: parsed.state, context: null, problem: parsed.problem, sha256: null, location, provenance: null };
  }
  return missingIdentity(location, "the cached publication was stored without an identity");
}

function isValidArborDocuments(value: unknown): value is ArborPublicationDocuments {
  if (!isPlainObject(value)) return false;
  if (!("runtimeIndex" in value) || !("edgeIndex" in value)) return false;
  if (!Array.isArray(value.runtimes)) return false;
  return value.runtimes.every(
    (entry) =>
      isPlainObject(entry) &&
      typeof entry.path === "string" &&
      "document" in entry,
  );
}

function isProcessLive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
