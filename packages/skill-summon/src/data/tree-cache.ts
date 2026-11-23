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
    await this.#ensureCacheDir();
    await this.#pruneStaleTempFiles();

    const otherBytes = await this.#otherEntryBytes(fileName);
    if (otherBytes + content.byteLength > this.maxBytes) {
      return false;
    }

    const targetPath = path.join(this.cacheDir, fileName);
    const tmpPath = path.join(
      this.cacheDir,
      `.tmp-${process.pid}-${randomUUID()}`,
    );
    try {
      const handle = await open(
        tmpPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        0o600,
      );
      try {
        await handle.writeFile(content);
      } finally {
        await handle.close();
      }
      await chmod(tmpPath, 0o600);
      await rename(tmpPath, targetPath);
      return true;
    } finally {
      await rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  async #ensureCacheDir(): Promise<void> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await assertSafeOwnedDir(this.root);
    await mkdir(this.cacheDir, { recursive: true, mode: 0o700 });
    await assertSafeOwnedDir(this.cacheDir);
    await chmod(this.cacheDir, 0o700);
  }

  async #pruneStaleTempFiles(): Promise<void> {
    let entries;
    try {
      entries = await readdir(this.cacheDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.name.startsWith(".tmp-")) continue;
      const pid = Number(/^\.tmp-(\d+)-/u.exec(entry.name)?.[1]);
      if (!isProcessLive(pid)) {
        await rm(path.join(this.cacheDir, entry.name), {
          recursive: true,
          force: true,
        }).catch(() => {});
      }
    }
  }

  async #otherEntryBytes(replacingFile: string): Promise<number> {
    let total = 0;
    for (const name of [SKILL_INDEX_CACHE_FILE, ARBOR_CACHE_FILE]) {
      if (name === replacingFile) continue;
      try {
        const entryStat = await lstat(path.join(this.cacheDir, name));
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

async function assertSafeOwnedDir(dirPath: string): Promise<void> {
  const dirStat = await lstat(dirPath);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Tree cache directory is not a regular directory: ${dirPath}`);
  }
  if (typeof process.getuid === "function" && dirStat.uid !== process.getuid()) {
    throw new Error(`Tree cache directory is not owned by current user: ${dirPath}`);
  }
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
