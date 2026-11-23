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
} from "node:fs/promises";
import path from "node:path";

import {
  assertArborIdentityContext,
  assertSkillIndex,
  readArborPublication,
  type ArborIdentityContext,
  type ArborPublication,
  type ArborPublicationDocuments,
  type SkillIndex,
} from "skill-zero";

import {
  payloadCacheMaxBytes,
  payloadCacheRoot,
} from "../summon/payload-cache.js";
import { readConfinedFile } from "./confined-file.js";

const TREE_CACHE_DIR_NAME = "tree-cache";
const SKILL_INDEX_CACHE_SCHEMA = "gaia.tree-cache-index/v1" as const;
const ARBOR_CACHE_SCHEMA = "gaia.tree-cache-arbor/v1" as const;
const SKILL_INDEX_CACHE_FILE = "skill-index.json";
const ARBOR_CACHE_FILE = "arbor-publication.json";
const WRITE_LOCK_FILE = ".write.lock";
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
  identity: ArborIdentityContext | null;
}>;

export type TreeCacheOptions = {
  /** Override root (defaults to `payloadCacheRoot()`, inside existing P3 location). */
  root?: string | undefined;
  /** Override max bytes (defaults to `SKILL_SUMMON_CACHE_MAX_MB` / 16 MiB). */
  maxBytes?: number | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  now?: (() => Date) | undefined;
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
  identity?: ArborIdentityContext | null;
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

  constructor(opts: TreeCacheOptions = {}) {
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
    identity: ArborIdentityContext | null = null,
  ): Promise<boolean> {
    if (this.maxBytes === 0) return false;
    const payload: SerializedArborEntry = {
      schema: ARBOR_CACHE_SCHEMA,
      cachedAt: this.#now().toISOString(),
      source,
      documents,
      ...(identity ? { identity } : {}),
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
      let identity: ArborIdentityContext | null = null;
      if (parsed.identity !== undefined && parsed.identity !== null) {
        assertArborIdentityContext(parsed.identity, "Cached Arbor identity");
        identity = parsed.identity;
      }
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
        return await this.#withCrossProcessLock(dirHandle.fd, resolvedCacheDir, async () => {
          await this.#pruneStaleTempFiles(resolvedCacheDir);

          const otherBytes = await this.#otherEntryBytes(fileName, resolvedCacheDir);
          if (otherBytes + content.byteLength > this.maxBytes) {
            return false;
          }

          const targetPath = path.join(resolvedCacheDir, fileName);
          const tmpName = `.tmp-${process.pid}-${randomUUID()}`;
          const tmpPath = path.join(resolvedCacheDir, tmpName);
          try {
            await assertSameDirectoryInode(resolvedCacheDir, dirStat);
            const openTarget =
              process.platform === "linux"
                ? `/proc/self/fd/${dirHandle.fd}/${tmpName}`
                : tmpPath;
            const openFlags =
              constants.O_WRONLY |
              constants.O_CREAT |
              constants.O_EXCL |
              constants.O_NOFOLLOW;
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
                throw new Error(`Refusing unexpected temp file inode at ${tmpPath}`);
              }
              await handle.chmod(0o600);
              await handle.writeFile(content);
            } finally {
              await handle.close();
            }
            await assertSameDirectoryInode(resolvedCacheDir, dirStat);
            const renameFrom =
              process.platform === "linux"
                ? `/proc/self/fd/${dirHandle.fd}/${tmpName}`
                : tmpPath;
            const renameTo =
              process.platform === "linux"
                ? `/proc/self/fd/${dirHandle.fd}/${fileName}`
                : targetPath;
            await rename(renameFrom, renameTo);
            await assertSameDirectoryInode(resolvedCacheDir, dirStat);

            const totalAfter =
              (await this.#otherEntryBytes(fileName, resolvedCacheDir)) + content.byteLength;
            if (totalAfter > this.maxBytes) {
              await rm(renameTo, { force: true }).catch(() => {});
              return false;
            }
            return true;
          } finally {
            await rm(tmpPath, { force: true }).catch(() => {});
          }
        });
      } finally {
        await dirHandle.close();
      }
    });
  }

  async #ensureVerifiedCacheDir(): Promise<Awaited<ReturnType<typeof open>>> {
    // Reject symlinks in EVERY ancestor component from / down to cacheDir,
    // creating missing components under root one level at a time with 0o700.
    const canonicalRoot = darwinAlias(path.resolve(this.root));
    const rootParts = canonicalRoot.split("/").filter(Boolean);
    if (rootParts.length === 0) {
      throw new Error(`Invalid tree cache root: ${this.root}`);
    }
    const allParts = [...rootParts, TREE_CACHE_DIR_NAME];
    const handles: Array<Awaited<ReturnType<typeof open>>> = [];
    try {
      let currentPath = "";
      let parentHandle: Awaited<ReturnType<typeof open>> | undefined;
      if (process.platform === "linux") {
        parentHandle = await open(
          "/",
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        handles.push(parentHandle);
      }

      for (let i = 0; i < allParts.length; i++) {
        const part = allParts[i]!;
        currentPath += `/${part}`;
        const isManagedTarget = i >= rootParts.length - 1;
        const stepTarget =
          process.platform === "linux" && parentHandle
            ? `/proc/self/fd/${parentHandle.fd}/${part}`
            : currentPath;

        let st;
        try {
          st = await lstat(stepTarget);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
          await mkdir(stepTarget, { mode: 0o700 });
          st = await lstat(stepTarget);
        }
        if (st.isSymbolicLink() || !st.isDirectory()) {
          throw new Error(
            `Tree cache path component is not a regular directory: ${currentPath}`,
          );
        }

        const dirFlags =
          constants.O_RDONLY |
          constants.O_DIRECTORY |
          constants.O_NOFOLLOW;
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
      }

      const finalHandle = handles.pop()!;
      await Promise.all(handles.map((h) => h.close()));
      return finalHandle;
    } catch (err) {
      await Promise.all(handles.map((h) => h.close()));
      throw err;
    }
  }

  async #withCrossProcessLock<T>(
    dirFd: number,
    resolvedCacheDir: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const lockPath =
      process.platform === "linux"
        ? `/proc/self/fd/${dirFd}/${WRITE_LOCK_FILE}`
        : path.join(resolvedCacheDir, WRITE_LOCK_FILE);
    const lockFlags =
      constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW;
    let acquired = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const lh = await open(lockPath, lockFlags, 0o600);
        try {
          await lh.writeFile(`${process.pid}\n`, "utf8");
        } finally {
          await lh.close();
        }
        acquired = true;
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        try {
          const raw = await readConfinedFile(
            resolvedCacheDir,
            path.join(resolvedCacheDir, WRITE_LOCK_FILE),
            { maxBytes: 64, requireCurrentOwner: true },
          );
          const ownerPid = Number(raw.toString("utf8").trim());
          if (!isProcessLive(ownerPid)) {
            await rm(lockPath, { force: true }).catch(() => {});
            continue;
          }
        } catch {
          // Wait briefly if lock is mid-write.
        }
        await new Promise((r) => setTimeout(r, 10));
      }
    }
    if (!acquired) {
      throw new Error("Timed out acquiring TreeCache write lock");
    }
    try {
      return await fn();
    } finally {
      await rm(lockPath, { force: true }).catch(() => {});
    }
  }

  async #pruneStaleTempFiles(resolvedCacheDir: string = this.cacheDir): Promise<void> {
    let entries;
    try {
      entries = await readdir(resolvedCacheDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.name.startsWith(".tmp-")) continue;
      const pid = Number(/^\.tmp-(\d+)-/u.exec(entry.name)?.[1]);
      if (!isProcessLive(pid)) {
        await rm(path.join(resolvedCacheDir, entry.name), {
          recursive: true,
          force: true,
        }).catch(() => {});
      }
    }
  }

  async #otherEntryBytes(
    replacingFile: string,
    resolvedCacheDir: string = this.cacheDir,
  ): Promise<number> {
    let total = 0;
    for (const name of [SKILL_INDEX_CACHE_FILE, ARBOR_CACHE_FILE]) {
      if (name === replacingFile) continue;
      try {
        const entryStat = await lstat(path.join(resolvedCacheDir, name));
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

async function assertSameDirectoryInode(
  dirPath: string,
  expected: { dev: number; ino: number },
): Promise<void> {
  const current = await lstat(dirPath);
  if (
    current.isSymbolicLink() ||
    !current.isDirectory() ||
    current.dev !== expected.dev ||
    current.ino !== expected.ino
  ) {
    throw new Error(`Tree cache directory was replaced during write: ${dirPath}`);
  }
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
