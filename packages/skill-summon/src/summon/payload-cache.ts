import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { uncheckedCacheFolder } from "../data/configured-source.js";
import { BUSY, replaceFile } from "./replace-file.js";
import { isZombie } from "./zombie.js";

const DEFAULT_CACHE_MAX_MB = 16;
const CACHE_DIR_NAME = "skill-summon-payload-cache-v1";
const METADATA_FILE = "metadata.json";
const PAYLOAD_DIR = "payload";

type CacheMetadata = PayloadIdentity & {
  key: string;
  retainedAt: string;
  bytes: number;
  /** Of the files as they were saved. An entry from before 0.1.10 has none, and gets none: what it lost since cannot be seen. */
  digest?: string | undefined;
  /** The branches found at this commit, and when that was last seen, newest first (#396). */
  links?: SeenLink[] | undefined;
};

type SeenLink = { branch: string | null; at: string };

/** One entry is one commit of one folder: more branches than this at one commit are not worth keeping. */
const MAX_LINKS = 8;

/** A link to a branch, or with `null` to a repository's default branch. */
export type BranchLink = { repoUrl: string; branch: string | null; subpath: string };

/** The commit a link's branch was at when it was last asked for, with the files saved from it. */
export type LastSaved = { identity: PayloadIdentity; at: string };

export type PayloadIdentity = {
  repoUrl: string;
  commit: string;
  subpath: string;
};

export type PayloadCacheOptions = {
  root?: string | undefined;
  maxBytes?: number | undefined;
};

/** A bounded, commit-addressed store containing payload directories, never clones. */
export class PayloadCache {
  readonly root: string;
  readonly maxBytes: number;
  readonly #entriesRoot: string;
  /** Set when nothing vouches for what this folder holds: a project can have chosen it (#391). */
  readonly uncheckedFolder: string | undefined;
  /** What was in each folder of saved files when it was given out, and whether a hash showed that it was all. */
  readonly #given = new Map<string, { digest: string; checked: boolean }>();

  constructor(opts: PayloadCacheOptions = {}) {
    this.root = opts.root ?? payloadCacheRoot();
    this.uncheckedFolder = opts.root === undefined ? uncheckedCacheFolder() : undefined;
    this.maxBytes = opts.maxBytes ?? payloadCacheMaxBytes();
    if (!Number.isFinite(this.maxBytes) || this.maxBytes < 0) {
      throw new Error(
        `Payload cache size must be non-negative, got: ${this.maxBytes}`,
      );
    }
    this.#entriesRoot = path.join(this.root, "entries");
  }

  /** The saved files, or undefined. An unchecked folder never answers here, so the skill is fetched. */
  async lookup(identity: PayloadIdentity): Promise<string | undefined> {
    await this.prune().catch(() => {}); // A summon does not fail over the cache.
    return this.uncheckedFolder === undefined ? this.#read(identity) : undefined;
  }

  /**
   * The files an unchecked folder holds, for a skill whose live copy could not be fetched (SPEC 3.3:
   * a summoned skill persists locally). An entry's key is checked and its files are not, so the
   * caller must ask the gate first and name the folder.
   */
  async savedCopy(identity: PayloadIdentity): Promise<string | undefined> {
    return this.uncheckedFolder === undefined ? undefined : this.#read(identity);
  }

  /** Whether saved files given out had a hash from when they were saved. Without one nothing shows whether some are gone. */
  wasChecked(saved: string): boolean {
    return this.#given.get(saved)?.checked === true;
  }

  /**
   * Whether a copy has the files that the saved ones had when they were given out, and no others.
   * Another server can change them while they are copied, and a copy of what was left looks like a small skill.
   */
  async copiedWhole(saved: string, copy: string): Promise<boolean> {
    return this.#given.get(saved)?.digest === (await payloadDigest(copy));
  }

  /**
   * Remember that this link's branch is at this commit now, if its files are saved. Of two branches
   * noted for one commit at the same moment one can be lost, until it is asked for again.
   */
  async sawLink(identity: PayloadIdentity, branch: string | null): Promise<void> {
    const entryRoot = this.#entryRoot(identity);
    const metadata = await readMetadata(entryRoot);
    if (!metadata) return;
    const links = [
      { branch, at: new Date().toISOString() },
      ...seenLinks(metadata).filter((link) => link.branch !== branch),
    ].slice(0, MAX_LINKS);
    // Not in the entry: another server can be reading that, and would find the file and then miss it.
    const temporaryRoot = this.#temporaryRoot();
    try {
      await mkdir(temporaryRoot, { recursive: true });
      const temporary = path.join(temporaryRoot, METADATA_FILE);
      await writeFile(temporary, JSON.stringify({ ...metadata, links }, null, 2), "utf8");
      await replaceFile(temporary, path.join(entryRoot, METADATA_FILE));
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }

  /** The commit this link was last seen at, among those whose files are saved. The files are not checked here. */
  async lastSaved(link: BranchLink): Promise<LastSaved | undefined> {
    let last: LastSaved | undefined;
    for (const name of await readdir(this.#entriesRoot).catch(() => [])) {
      if (name.startsWith(".")) continue;
      const metadata = await readMetadata(path.join(this.#entriesRoot, name));
      if (!metadata || metadata.repoUrl !== link.repoUrl || metadata.subpath !== link.subpath) continue;
      if (!/^[0-9a-f]{40}$/iu.test(metadata.commit)) continue;
      const at = seenLinks(metadata).find((seen) => seen.branch === link.branch)?.at;
      if (at === undefined || (last !== undefined && last.at >= at)) continue;
      last = { identity: { repoUrl: metadata.repoUrl, commit: metadata.commit, subpath: metadata.subpath }, at };
    }
    return last;
  }

  /**
   * An entry's files, when they are the ones saved from that commit: the entry is found by the
   * commit, and one hash over all files must be the one written with them. That shows damage and
   * later edits. It is no proof against someone who can write to the folder and changes both.
   */
  async #read(identity: PayloadIdentity): Promise<string | undefined> {
    const entryRoot = this.#entryRoot(identity);
    const payload = path.join(entryRoot, PAYLOAD_DIR);
    try {
      const metadata = JSON.parse(
        await readFile(path.join(entryRoot, METADATA_FILE), "utf8"),
      ) as CacheMetadata;
      if (metadata.key !== cacheKey(identity)) return undefined;
      if (!(await stat(path.join(payload, "SKILL.md"))).isFile())
        return undefined;
      const digest = await payloadDigest(payload);
      if (metadata.digest !== undefined && metadata.digest !== digest) {
        throw new Error("The saved files were changed.");
      }
      this.#given.set(payload, { digest, checked: metadata.digest !== undefined });
      const now = new Date();
      await utimes(entryRoot, now, now);
      return payload;
    } catch (error) {
      // On Windows a file that another server is replacing cannot be read for a moment. It is not damaged.
      const replaced = process.platform === "win32" && BUSY.has((error as NodeJS.ErrnoException).code ?? "");
      if (!replaced) await rm(entryRoot, { recursive: true, force: true }).catch(() => {});
      return undefined;
    }
  }

  /** Retain a completed payload atomically. Returns false when it exceeds the cap. */
  async store(identity: PayloadIdentity, sourceDir: string): Promise<boolean> {
    const payloadBytes = await directorySize(sourceDir);
    if (payloadBytes > this.maxBytes || this.maxBytes === 0) return false;

    await mkdir(this.#entriesRoot, { recursive: true });
    const key = cacheKey(identity);
    const entryRoot = path.join(this.#entriesRoot, key);
    const digest = await payloadDigest(sourceDir);
    // Files that are there and differ from these, just fetched from that commit, are replaced.
    const saved = await this.#read(identity);
    if (saved !== undefined && this.wasChecked(saved) && this.#given.get(saved)?.digest === digest) {
      await this.prune();
      return true;
    }
    await rm(entryRoot, { recursive: true, force: true });

    const temporaryRoot = this.#temporaryRoot();
    try {
      const payload = path.join(temporaryRoot, PAYLOAD_DIR);
      await mkdir(temporaryRoot, { recursive: true });
      await cp(sourceDir, payload, {
        recursive: true,
        filter: (source) => path.basename(source) !== ".git",
      });
      const metadata: CacheMetadata = {
        ...identity,
        key,
        retainedAt: new Date().toISOString(),
        bytes: payloadBytes,
        digest,
      };
      await writeFile(
        path.join(temporaryRoot, METADATA_FILE),
        JSON.stringify(metadata, null, 2),
        "utf8",
      );
      try {
        await rename(temporaryRoot, entryRoot);
      } catch (error) {
        if (!(await pathExists(entryRoot))) throw error;
      }
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }

    await this.prune();
    return await pathExists(entryRoot);
  }

  async prune(): Promise<void> {
    let entries;
    try {
      entries = await readdir(this.#entriesRoot, { withFileTypes: true });
    } catch {
      return;
    }

    const retained: Array<{ root: string; bytes: number; accessedAt: number }> =
      [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const entryRoot = path.join(this.#entriesRoot, entry.name);
      if (entry.name.startsWith(".tmp-")) {
        const pid = Number(/^\.tmp-(\d+)-/u.exec(entry.name)?.[1]);
        if (!isProcessLive(pid)) {
          await rm(entryRoot, { recursive: true, force: true });
        }
        continue;
      }
      try {
        const entryStat = await lstat(entryRoot);
        retained.push({
          root: entryRoot,
          bytes: await directorySize(entryRoot),
          accessedAt: entryStat.mtimeMs,
        });
      } catch (error) {
        // Another server removed it while it was measured.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }

    let totalBytes = retained.reduce((total, entry) => total + entry.bytes, 0);
    retained.sort((left, right) => left.accessedAt - right.accessedAt);
    for (const entry of retained) {
      if (totalBytes <= this.maxBytes) break;
      await rm(entry.root, { recursive: true, force: true });
      totalBytes -= entry.bytes;
    }
  }

  /** Named after this process: `prune` removes what a dead one left. */
  #temporaryRoot(): string {
    return path.join(this.#entriesRoot, `.tmp-${process.pid}-${randomUUID()}`);
  }

  #entryRoot(identity: PayloadIdentity): string {
    return path.join(this.#entriesRoot, cacheKey(identity));
  }
}

export function payloadCacheRoot(): string {
  return (
    process.env.SKILL_SUMMON_CACHE_DIR ?? path.join(tmpdir(), CACHE_DIR_NAME)
  );
}

export function payloadCacheMaxBytes(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const configured = env.SKILL_SUMMON_CACHE_MAX_MB;
  if (configured === undefined) return DEFAULT_CACHE_MAX_MB * 1024 ** 2;
  const megabytes = Number(configured);
  if (!Number.isFinite(megabytes) || megabytes < 0) {
    throw new Error(
      `SKILL_SUMMON_CACHE_MAX_MB must be a non-negative number, got: ${configured}`,
    );
  }
  return Math.floor(megabytes * 1024 ** 2);
}

function cacheKey(identity: PayloadIdentity): string {
  return createHash("sha256")
    .update(
      JSON.stringify([identity.repoUrl, identity.commit, identity.subpath]),
    )
    .digest("hex");
}

/**
 * Total size of the payload's FILES. A directory's own inode size is
 * deliberately excluded: it is platform-dependent — roughly 64 bytes on APFS
 * but 4096 on ext4 — so counting it makes the cache's size cap mean something
 * different per platform, and can push a genuinely tiny payload over a small
 * cap on Linux while it fits on macOS. Only file bytes are the payload.
 */
async function directorySize(root: string): Promise<number> {
  const target = await lstat(root);
  if (!target.isDirectory()) return target.size;
  let bytes = 0;
  for (const entry of await readdir(root)) {
    bytes += await directorySize(path.join(root, entry));
  }
  return bytes;
}

async function readMetadata(entryRoot: string): Promise<CacheMetadata | undefined> {
  try {
    const metadata = JSON.parse(await readFile(path.join(entryRoot, METADATA_FILE), "utf8")) as CacheMetadata;
    // An entry is found by its key, so one that says it is another's is not believed.
    return metadata.key === cacheKey(metadata) && metadata.key === path.basename(entryRoot) ? metadata : undefined;
  } catch {
    return undefined;
  }
}

function seenLinks(metadata: CacheMetadata): SeenLink[] {
  return (Array.isArray(metadata.links) ? metadata.links : []).flatMap((link) =>
    typeof link?.at === "string" && !Number.isNaN(Date.parse(link.at)) && (link.branch === null || typeof link.branch === "string")
      ? [{ branch: link.branch, at: new Date(link.at).toISOString() }]
      : []);
}

/**
 * One hash over every file's place and bytes. With `executable` also over which ones can be run, for a
 * comparison: the hashes in the saved entries are without it. Windows has no such mark.
 */
export async function payloadDigest(root: string, { executable = false } = {}): Promise<string> {
  const hash = createHash("sha256");
  for (const file of await payloadFiles(root, executable && process.platform !== "win32")) hash.update(`${file}\n`);
  return hash.digest("hex");
}

/** Every file's place and the hash of its bytes, in a fixed order. */
async function payloadFiles(root: string, executable: boolean): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.name !== ".git");
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const place = `${prefix}${entry.name}`;
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), `${place}/`);
      else if (entry.isFile()) {
        const bytes = createHash("sha256").update(await readFile(path.join(dir, entry.name))).digest("hex");
        const mark = executable && ((await stat(path.join(dir, entry.name))).mode & 0o100) !== 0 ? " x" : "";
        files.push(`${JSON.stringify(place)} ${bytes}${mark}`);
      } else throw new Error(`${place} is not a regular file.`);
    }
  };
  await walk(root, "");
  return files;
}

function isProcessLive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return !isZombie(pid);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}
