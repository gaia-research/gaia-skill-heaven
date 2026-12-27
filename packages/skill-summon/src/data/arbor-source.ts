// Finding, confining and verifying the cached Arbor publication, offline.
//
// The committed publication is the read path, exactly like the retrieval index:
// an ordinary summon — including a `preview` and a `noMatch` — never reaches the
// network for Arbor, and never edits global configuration. Refreshing the cache
// is a separate, explicit, reviewed step.
//
// Two things this loader must do that a naive reader does not:
//
//   * PHYSICAL confinement. The contract's `skillId` pattern rules out a literal
//     `..` segment, but it says nothing about symlinks. A listed subject
//     directory that is a link to somewhere else would turn bytes outside the
//     declared publication into Arbor evidence, rendered to a caller as though
//     upstream had published it. A shared kernel-enforced no-symlink reader
//     closes the gap between path checks and opening the file.
//   * Digest VERIFICATION. A provenance record naming an upstream commit is only
//     a receipt for the bytes beside it. Unless those bytes are hashed, a cache
//     whose content does not match its own manifest still presents the claimed
//     Tree commit on a public surface.
//
// Nothing in here throws at the caller. Arbor is OPTIONAL enrichment: a missing,
// truncated, unconfined or unverifiable publication degrades to a disclosed
// unknown and leaves retrieval byte-for-byte unchanged (SPEC INV-8).

import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { dirname, join, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertArborIdentityContext,
  assertArborRuntimeIndex,
  asLocalFolderPublication,
  parseArborIdentity,
  readArborPublication,
  unavailableArborPublication,
  type ArborIdentityContext,
  type ArborIdentityEntry,
  type ArborProblem,
  type ArborPublication,
  type ArborPublicationDocuments,
  type ArborPublicationProvenance,
  type SkillIndex,
} from "skill-zero";

import {
  loadArborIdentityContext,
  type ArborIdentityLoad,
} from "./arbor-identity-source.js";
import {
  DEFAULT_SKILL_SOURCE,
  settingPassed,
  uncheckedCacheFolder,
} from "./configured-source.js";
import { readConfinedFile } from "./confined-file.js";
import { confinedFilesSupported } from "./platform.js";
import { readShippedFile } from "./shipped-file.js";
import {
  fetchJsonWithTimeout,
  parseTreeTimeoutMs,
  sameSource,
  type ResolvedIndex,
  type TreeReadPath,
} from "./skill-index-source.js";
import { TreeCache } from "./tree-cache.js";

/** Where the cached publication lives relative to the repository root. */
const ARBOR_RELATIVE_PATH = join("plugins", "skill-heaven", "data", "arbor");

/** The two documents the upstream publisher always emits. */
const EDGE_INDEX_FILE = "edges.json";
const RUNTIME_INDEX_FILE = join("runtime", "index.json");
const PROVENANCE_FILE = "provenance.json";

let cached: Promise<ArborPublication> | undefined;

/**
 * Load the cached Arbor publication. Cached for the process — these are static
 * files and re-reading them per summon buys nothing.
 */
export function loadArborPublication(): Promise<ArborPublication> {
  cached ??= readArborPublicationFromDisk();
  return cached;
}

/** Test seam — drops the process-level cache. */
export function resetArborPublicationCache(): void {
  cached = undefined;
}

/** One file read out of a publication directory, with its exact bytes' digest. */
type ReadFile = {
  /** Parsed JSON, `null` when the bytes are present but unparseable. */
  value: unknown;
  sha256: string;
};

/** Exported for tests: read and verify a publication from one explicit directory. */
export function readArborPublicationDir(root: string): Promise<ArborPublication> {
  return readPublication(root, (relativePath) => readConfinedFile(root, join(root, relativePath)));
}

/** Reads one file of a publication, by its path inside the publication. */
type ReadPublicationFile = (relativePath: string) => Promise<Buffer>;

async function readPublication(root: string, read: ReadPublicationFile): Promise<ArborPublication> {
  const problems: ArborProblem[] = [];
  const digests = new Map<string, string>();

  const edgeIndex = await readPublicationJson(read, EDGE_INDEX_FILE, problems);
  const runtimeIndexFile = await readPublicationJson(read, RUNTIME_INDEX_FILE, problems);
  if (edgeIndex === undefined || runtimeIndexFile === undefined) {
    // A directory carrying neither document is not a publication at all; say
    // "unavailable", not "broken". One of the two is a real defect.
    return unavailableArborPublication(
      edgeIndex === undefined && runtimeIndexFile === undefined && problems.length === 0
        ? []
        : [
            ...problems,
            ...(edgeIndex === undefined) !== (runtimeIndexFile === undefined)
              ? [
                  {
                    where: root,
                    detail:
                      "an Arbor publication directory is present but is missing edges.json or runtime/index.json",
                  },
                ]
              : [],
          ],
    );
  }
  digests.set(EDGE_INDEX_FILE, edgeIndex.sha256);
  digests.set(RUNTIME_INDEX_FILE, runtimeIndexFile.sha256);

  // Enumerate subject documents from the listing. The listing is re-validated by
  // the pure reader; this pass only decides which files to open.
  const runtimes: { path: string; document: unknown }[] = [];
  const expected = new Set<string>([EDGE_INDEX_FILE, RUNTIME_INDEX_FILE]);
  try {
    assertArborRuntimeIndex(runtimeIndexFile.value);
    for (const subject of runtimeIndexFile.value.subjects) {
      const relativePath = join("runtime", ...subject.id.split("/"), `${subject.contentSha256}.json`);
      expected.add(relativePath);
      const document = await readPublicationJson(read, relativePath, problems);
      if (document === undefined) {
        problems.push({
          where: relativePath,
          detail: "listed in runtime/index.json but the aggregate document is missing or unreadable",
        });
        continue;
      }
      digests.set(relativePath, document.sha256);
      runtimes.push({ path: relativePath, document: document.value });
    }
  } catch {
    // The listing does not conform. The pure reader reports that precisely; do
    // not guess at a subject set from a document we cannot read.
  }

  const receipt = await verifyProvenance(read, expected, digests, problems);
  if (receipt.rejected) {
    // An unverifiable cache must not keep presenting the upstream commit it
    // claims. Fail the whole publication closed rather than disclose a pin the
    // bytes beside it do not support.
    return {
      ...unavailableArborPublication(problems),
      state: "unreadable",
    };
  }

  const publication = readArborPublication({
    provenance: receipt.provenance,
    runtimeIndex: runtimeIndexFile.value,
    edgeIndex: edgeIndex.value,
    runtimes,
  } satisfies ArborPublicationDocuments);

  return problems.length === 0
    ? publication
    : { ...publication, problems: [...publication.problems, ...problems] };
}

async function readArborPublicationFromDisk(): Promise<ArborPublication> {
  const standIn = standInPath();
  const shipped = confinedFilesSupported() ? shippedPaths() : [];
  for (const candidate of standIn ? [standIn, ...shipped] : shipped) {
    const publication = await readArborPublicationDir(candidate);
    if (publication.state !== "unavailable" || publication.problems.length > 0) {
      return candidate === standIn ? { ...publication, standInFolder: candidate } : publication;
    }
  }
  return confinedFilesSupported()
    ? unavailableArborPublication()
    : readPublication("arbor", (relativePath) => readShippedFile(join("arbor", relativePath)));
}

/**
 * `ARBOR_PUBLICATION_PATH` is for our own scripts and tests. It does not count where a stored
 * setting reached the server: a project can set it there, and an empty folder would lift every
 * human-led claim (#391).
 */
function standInPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return settingPassed(env) ? undefined : env.ARBOR_PUBLICATION_PATH?.trim() || undefined;
}

function shippedPaths(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  const paths: string[] = [];

  // Bundled: plugins/skill-heaven/mcp/skill-summon.mjs -> ../data/arbor
  paths.push(join(here, "..", "data", "arbor"));

  // Source tree: walk up looking for the plugin directory, so the same code
  // works from packages/skill-summon/src, from a test, and from a worktree.
  let directory = here;
  for (let depth = 0; depth < 8; depth++) {
    paths.push(join(directory, ARBOR_RELATIVE_PATH));
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return paths;
}

/**
 * Read one file from inside the publication root.
 *
 * `undefined` means absent (or refused): the caller treats that as "no such
 * file". A `value` of `null` means the bytes were there and did not parse — a
 * real defect, distinct from absence.
 *
 * `read` checks confinement against the ROOT's own real path. Ancestors above the
 * root are deliberately not policed: on macOS the system temp directory is
 * itself reached through a symlink, and the question here is whether a listed
 * path escapes the publication, not where the publication was put.
 */
async function readPublicationJson(
  read: ReadPublicationFile,
  relativePath: string,
  problems: ArborProblem[],
): Promise<ReadFile | undefined> {
  try {
    const bytes = await read(relativePath);
    const digest = createHash("sha256").update(bytes).digest("hex");
    try {
      return { value: JSON.parse(bytes.toString("utf8")) as unknown, sha256: digest };
    } catch {
      return { value: null, sha256: digest };
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      problems.push({ where: relativePath, detail: describe(error) });
    }
    return undefined;
  }
}

type ProvenanceReceipt = {
  provenance: ArborPublicationProvenance | null;
  rejected: boolean;
};

/**
 * Verify the consumer-side provenance record against the bytes beside it.
 *
 * What this proves and what it does not, stated plainly: hashing the cached
 * files against a manifest that ships in the same directory proves the cache is
 * INTERNALLY CONSISTENT. It is a self-supplied receipt. It is not a signature,
 * it is not upstream admission, and it does not establish that the named commit
 * ever published these bytes. It is still worth doing, because without it a
 * cache whose content was swapped keeps presenting a trusted-looking Tree
 * commit on a public surface.
 *
 * A cache with NO provenance is explicitly unauditable and is still consumed;
 * a cache with a provenance record that does not match is refused outright.
 */
async function verifyProvenance(
  read: ReadPublicationFile,
  expected: ReadonlySet<string>,
  digests: ReadonlyMap<string, string>,
  problems: ArborProblem[],
): Promise<ProvenanceReceipt> {
  const file = await readPublicationJson(read, PROVENANCE_FILE, problems);
  if (file === undefined) {
    problems.push({
      where: PROVENANCE_FILE,
      detail:
        "no provenance record; this cache is UNAUDITABLE — it names no upstream revision and its bytes were not checked against any manifest",
    });
    return { provenance: null, rejected: false };
  }
  const reject = (detail: string): ProvenanceReceipt => {
    problems.push({ where: PROVENANCE_FILE, detail });
    return { provenance: null, rejected: true };
  };
  if (file.value === null || typeof file.value !== "object" || Array.isArray(file.value)) {
    return reject("provenance record is not a JSON object");
  }

  const record = file.value as Record<string, unknown>;
  const upstream = record.upstream;
  const commit = record.commit;
  const path = record.path;
  const capturedAt = record.capturedAt;
  if (typeof upstream !== "string" || upstream.length === 0) {
    return reject("provenance.upstream must be a non-empty string");
  }
  if (typeof commit !== "string" || !/^[a-f0-9]{40}$/u.test(commit)) {
    return reject("provenance.commit must be a 40-character commit id");
  }
  if (typeof path !== "string" || path.length === 0) {
    return reject("provenance.path must be a non-empty string");
  }
  if (typeof capturedAt !== "string" || capturedAt.length === 0) {
    return reject("provenance.capturedAt must be a non-empty string");
  }
  if (!record.files || typeof record.files !== "object" || Array.isArray(record.files)) {
    return reject("provenance.files must be an object of path -> sha256");
  }

  const declared = new Map<string, string>();
  for (const [rawPath, digest] of Object.entries(record.files as Record<string, unknown>)) {
    if (typeof digest !== "string" || !/^[a-f0-9]{64}$/u.test(digest)) {
      return reject(`provenance.files['${rawPath}'] must be a sha256 digest`);
    }
    const normalized = normalizeRelative(rawPath);
    if (normalized === null) {
      return reject(`provenance.files['${rawPath}'] escapes the publication directory`);
    }
    const existing = declared.get(normalized);
    if (existing !== undefined) {
      // Two spellings of one path are conflicting receipts for the same bytes.
      return reject(
        existing === digest
          ? `provenance.files lists '${normalized}' more than once`
          : `provenance.files gives conflicting digests for '${normalized}'`,
      );
    }
    declared.set(normalized, digest);
  }

  for (const [relativePath, digest] of declared) {
    if (!expected.has(relativePath)) {
      return reject(
        `provenance.files declares '${relativePath}', which is not part of this publication`,
      );
    }
    const actual = digests.get(relativePath);
    if (actual === undefined) {
      return reject(`provenance.files declares '${relativePath}', which could not be read`);
    }
    if (actual !== digest) {
      return reject(
        `'${relativePath}' hashes to ${actual}, but the provenance record claims ${digest}`,
      );
    }
  }
  for (const relativePath of expected) {
    if (!declared.has(relativePath)) {
      return reject(`provenance.files does not cover '${relativePath}'`);
    }
  }

  return {
    provenance: { upstream, commit, path, capturedAt, files: Object.fromEntries(declared) },
    rejected: false,
  };
}

/** Normalize a manifest path, or `null` when it escapes or is absolute. */
function normalizeRelative(value: string): string | null {
  if (value.length === 0 || isAbsolute(value)) return null;
  const normalized = relative(".", join(".", value));
  if (normalized.length === 0) return null;
  if (normalized === ".." || normalized.startsWith(`..${sep}`)) return null;
  return normalized;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type ResolveArborResult = {
  publication: ArborPublication;
  identity: ArborIdentityLoad;
  readPath: TreeReadPath;
};

export type ResolveArborOptions = {
  env?: NodeJS.ProcessEnv | undefined;
  fetchFn?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  treeCache?: TreeCache | undefined;
  now?: (() => Date) | undefined;
  offlineBundledOnly?: boolean | undefined;
};

/**
 * Load a local Tree checkout's Arbor publication and derive content pins from its confined
 * `registry/named/<id>.md`, bound to its own index revision. The records stay that folder's: they
 * join to the folder's skills only and count as declarations only (#391).
 */
export async function loadLocalTreeArbor(
  treeRoot: string,
  index: SkillIndex,
  now: () => Date = () => new Date(),
  corpusSource: string = index.source,
): Promise<{ publication: ArborPublication; identity: ArborIdentityLoad }> {
  const arborDir = join(treeRoot, "docs", "graph", "arbor");
  const traversalCheck = await checkRegularDirectoryChain(treeRoot, [
    "docs",
    "graph",
    "arbor",
  ]);
  if (traversalCheck === "missing") {
    return {
      publication: unavailableArborPublication(),
      identity: { context: null, problem: null, sha256: null },
    };
  }
  if (traversalCheck === "invalid") {
    return {
      publication: {
        ...unavailableArborPublication([
          {
            where: arborDir,
            detail: "local Tree docs/graph/arbor is not a regular directory",
          },
        ]),
        state: "unreadable",
      },
      identity: { context: null, problem: null, sha256: null },
    };
  }

  const publication = asLocalFolderPublication(await readArborPublicationDir(arborDir), treeRoot);
  if (publication.state !== "loaded") {
    return {
      publication,
      identity: { context: null, problem: null, sha256: null },
    };
  }

  const revision = resolvePinRevision(index);
  if (!revision) {
    return {
      publication,
      identity: { context: null, problem: null, sha256: null },
    };
  }

  const docById = new Map(index.docs.map((doc) => [doc.id, doc]));
  const skills: Record<string, ArborIdentityEntry> = Object.create(null);
  let resolvedCount = 0;
  let unresolvedCount = 0;

  for (const subject of publication.subjects) {
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/u.test(subject.id)) {
      unresolvedCount++;
      continue;
    }
    const parts = subject.id.split("/");
    const canonicalPath = `registry/named/${parts[0]}/${parts[1]}.md`;
    const filePath = join(treeRoot, "registry", "named", parts[0]!, `${parts[1]!}.md`);
    try {
      const bytes = await readConfinedFile(treeRoot, filePath);
      const contentSha256 = createHash("sha256").update(bytes).digest("hex");
      const doc = docById.get(subject.id);
      const sourceUrl = doc?.links.github ?? extractNamedMdGithubUrl(bytes.toString("utf8")) ?? null;
      skills[subject.id] = {
        contentSha256,
        sourceUrl,
        canonicalPath,
      };
      resolvedCount++;
    } catch {
      unresolvedCount++;
    }
  }

  const context: ArborIdentityContext = {
    schema: "skill-heaven.arbor-identity-context/v1",
    upstream: treeRoot,
    commit: revision,
    corpusSource,
    derivation: "sha256 of confined local Tree registry/named/<id>.md bytes",
    routeSource: "local Tree retrieval index and registry/named/<id>.md links.github",
    capturedAt: now().toISOString(),
    counts: {
      indexed: index.docs.length,
      resolved: resolvedCount,
      unresolved: unresolvedCount,
    },
    skills,
  };
  assertArborIdentityContext(context, "Local Tree Arbor identity");
  const digest = createHash("sha256").update(JSON.stringify(context)).digest("hex");
  return {
    publication,
    identity: {
      context,
      problem: null,
      sha256: digest,
    },
  };
}

/**
 * Resolve Arbor publication and canonical identity in `(a) live HTTP -> (c) persisted tree-cache ->
 * (d) bundled last resort` order for the canonical Tree. (b), a local Tree folder, serves only an
 * index read from that same folder: its records never stand in for the Tree's, or a folder without
 * a skill's human-led claim would lift that claim (#391).
 *
 * Non-canonical sources (external URLs, GitHub fleets, `local-repo`) receive the
 * publication without any canonical identity context so joins stay `source-not-canonical`.
 * Live HTTP / persisted cache reads NEVER borrow the bundled `arbor-identity.json`.
 */
export async function resolveArborForIndex(
  resolved: ResolvedIndex,
  options: ResolveArborOptions = {},
): Promise<ResolveArborResult> {
  if (options.offlineBundledOnly) {
    return {
      publication: await loadArborPublication(),
      identity: await loadArborIdentityContext(),
      readPath: "bundled-last-resort",
    };
  }

  const env = options.env ?? process.env;
  const isDefaultCanonicalSource =
    resolved.canonicalTree !== false && sameSource(resolved.source, DEFAULT_SKILL_SOURCE);

  if (!isDefaultCanonicalSource) {
    if (resolved.readPath === "local-tree" && resolved.localTreeRoot) {
      const local = await loadLocalTreeArbor(
        resolved.localTreeRoot,
        resolved.index,
        options.now,
        resolved.source,
      );
      if (local.publication.state === "loaded") {
        return { ...local, readPath: "local-tree" };
      }
    }
    return {
      publication: await loadArborPublication(),
      identity: { context: null, problem: null, sha256: null },
      readPath: resolved.readPath === "local-tree" ? "bundled-last-resort" : resolved.readPath ?? "explicit-source",
    };
  }

  // An operator-pinned publication (ARBOR_PUBLICATION_PATH) wins over the
  // live -> local -> cache -> bundled order, as it already does for
  // non-canonical sources. Without this the live Tree answered first and an
  // explicit (even an empty) publication was silently ignored (#318). Preserves
  // the #391 guard: ignored when a stored setting reached the server (e.g.
  // Claude Code, where a project can set env vars), and marks standInFolder.
  // A path with nothing at it still falls through, exactly like before.
  const pinned = standInPath(env);
  if (pinned) {
    const publication = await readArborPublicationDir(pinned);
    if (publication.state !== "unavailable" || publication.problems.length > 0) {
      return {
        publication: { ...publication, standInFolder: pinned },
        identity: { context: null, problem: null, sha256: null },
        readPath: "explicit-source",
      };
    }
  }

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? parseTreeTimeoutMs(env);
  const now = options.now ?? (() => new Date());
  const cache =
    options.treeCache ??
    new TreeCache({
      env,
      now,
    });

  // Same read path as the index first (live<->live, local<->local,
  // cache<->cache, bundled<->bundled), so the corpus and the Arbor publication
  // describe the same upstream state whenever that path can serve both. The
  // live Tree is only consulted when the index itself came live: an index that
  // fell back past (a) means the network already failed this call, and a live
  // Arbor read would both add a second timeout and pair an offline corpus with
  // a newer publication the disclosure could not tell apart.
  const readLive = async (): Promise<ResolveArborResult | null> => {
    const live = await fetchLiveArborPublication(DEFAULT_SKILL_SOURCE, {
      fetchFn,
      timeoutMs,
      cache,
    });
    return live ? { ...live, readPath: "live-http" } : null;
  };

  // (c) Persisted Tree cache, unless its folder could hold anyone's records: they would stand in for the Tree's (#391).
  const readCached = async (): Promise<ResolveArborResult | null> => {
    if (uncheckedCacheFolder(env) !== undefined) return null;
    try {
      const cached = await cache.readArborPublication();
      if (
        cached &&
        sameSource(cached.source, DEFAULT_SKILL_SOURCE) &&
        cached.publication.state === "loaded"
      ) {
        return {
          publication: cached.publication,
          identity: cached.identity
            ? {
                context: cached.identity,
                problem: null,
                sha256: createHash("sha256").update(JSON.stringify(cached.identity)).digest("hex"),
              }
            : { context: null, problem: null, sha256: null },
          readPath: "persisted-cache",
        };
      }
    } catch {
      // Fall through cleanly to the next step.
    }
    return null;
  };

  const steps: Array<() => Promise<ResolveArborResult | null>> =
    resolved.readPath === "persisted-cache"
      ? [readCached]
      : resolved.readPath === "bundled-last-resort"
        ? []
        : [readLive, readCached];
  for (const step of steps) {
    const result = await step();
    if (result) return result;
  }

  // (d) Bundled last-resort snapshot.
  return {
    publication: await loadArborPublication(),
    identity: await loadArborIdentityContext(),
    readPath: "bundled-last-resort",
  };
}

async function fetchLiveArborPublication(
  baseUrl: string,
  options: { fetchFn: typeof fetch; timeoutMs: number; cache: TreeCache },
): Promise<{ publication: ArborPublication; identity: ArborIdentityLoad } | null> {
  const { fetchFn, timeoutMs, cache } = options;
  const arborBase = `${baseUrl}/graph/arbor`;
  const [edgesRes, runtimeIndexRes] = await Promise.all([
    fetchJsonWithTimeout(`${arborBase}/edges.json`, fetchFn, timeoutMs),
    fetchJsonWithTimeout(`${arborBase}/runtime/index.json`, fetchFn, timeoutMs),
  ]);
  if (!edgesRes || edgesRes.status !== 200 || !runtimeIndexRes || runtimeIndexRes.status !== 200) {
    return null;
  }

  const problems: ArborProblem[] = [];
  const runtimes: { path: string; document: unknown }[] = [];
  try {
    assertArborRuntimeIndex(runtimeIndexRes.json);
    const subjects = runtimeIndexRes.json.subjects;
    const concurrency = 8;
    for (let start = 0; start < subjects.length; start += concurrency) {
      const batch = subjects.slice(start, start + concurrency);
      const batchResults = await Promise.all(
        batch.map(async (subject) => {
          if (
            !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/u.test(subject.id) ||
            !/^[a-f0-9]{64}$/u.test(subject.contentSha256)
          ) {
            problems.push({
              where: subject.id,
              detail: "subject id or contentSha256 is invalid in runtime/index.json",
            });
            return null;
          }
          const relativePath = `runtime/${subject.id}/${subject.contentSha256}.json`;
          const subjectRes = await fetchJsonWithTimeout(
            `${arborBase}/${relativePath}`,
            fetchFn,
            timeoutMs,
          );
          if (!subjectRes || subjectRes.status !== 200) {
            problems.push({
              where: relativePath,
              detail: "listed in runtime/index.json but subject aggregate could not be fetched",
            });
            return null;
          }
          return { path: relativePath, document: subjectRes.json };
        }),
      );
      for (const item of batchResults) {
        if (item) runtimes.push(item);
      }
    }
  } catch {
    // Non-conforming runtime index is handled below by readArborPublication.
  }

  const identityRes = await fetchJsonWithTimeout(`${arborBase}/identity.json`, fetchFn, timeoutMs);
  let identity: ArborIdentityLoad = { context: null, problem: null, sha256: null };
  if (identityRes && identityRes.status === 200) {
    const digest = createHash("sha256").update(identityRes.raw).digest("hex");
    try {
      const context = parseArborIdentity(identityRes.json, "Live Tree Arbor identity");
      identity = { context, problem: null, sha256: digest };
    } catch (error) {
      identity = { context: null, problem: describe(error), sha256: digest };
    }
  }

  const documents: ArborPublicationDocuments = {
    provenance: null,
    runtimeIndex: runtimeIndexRes.json,
    edgeIndex: edgesRes.json,
    runtimes,
  };
  const publication = readArborPublication(documents);
  const fullPublication: ArborPublication =
    problems.length === 0
      ? publication
      : { ...publication, problems: [...publication.problems, ...problems] };
  if (fullPublication.state !== "loaded") return null;

  await cache
    .writeArborPublication(documents, baseUrl, identity.context)
    .catch(() => false);
  return { publication: fullPublication, identity };
}

function resolvePinRevision(index: SkillIndex): string | null {
  if (
    typeof index.sourceRevision === "string" &&
    /^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64})$/u.test(index.sourceRevision)
  ) {
    return index.sourceRevision;
  }
  if (/^sha256:[a-f0-9]{64}$/u.test(index.sourceDigest)) {
    return index.sourceDigest;
  }
  if (/^[a-f0-9]{64}$/u.test(index.sourceDigest)) {
    return `sha256:${index.sourceDigest}`;
  }
  return null;
}

async function checkRegularDirectoryChain(
  root: string,
  segments: readonly string[],
): Promise<"ok" | "missing" | "invalid"> {
  let rootStat;
  try {
    rootStat = await lstat(root);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "invalid";
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return "invalid";

  let current = root;
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i]!);
    let st;
    try {
      st = await lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return "missing";
      }
      return "invalid";
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return "invalid";
    }
  }
  return "ok";
}

function extractNamedMdGithubUrl(markdown: string): string | null {
  const lines = markdown.split(/\r?\n/u);
  if (lines[0]?.trim() !== "---") return null;
  let inLinks = false;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (line.trim() === "---") break;
    if (/^links:\s*$/u.test(line)) {
      inLinks = true;
      continue;
    }
    if (inLinks) {
      const match = /^\s+github:\s*(.+?)\s*$/u.exec(line);
      if (match?.[1]) {
        return match[1].replace(/^['"]|['"]$/gu, "").trim() || null;
      }
      if (/^[A-Za-z_]/u.test(line)) {
        inLinks = false;
      }
    }
  }
  return null;
}

