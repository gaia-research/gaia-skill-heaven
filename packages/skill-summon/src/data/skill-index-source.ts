import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertSkillIndex,
  buildSkillIndex,
  SkillIndexError,
  sha256,
  type ProjectionSkill,
  type SkillIndex,
} from "skill-zero";

import { flattenNamedSkills, type GaiaRegistrySnapshot, type NamedSkill } from "../domain/types.js";
import {
  configuredSkillSource,
  DEFAULT_SKILL_SOURCE,
  resolveTreeBaseUrl,
  resolveSkillSource,
  settingPassed,
  sourceNote,
  uncheckedCacheFolder,
  type SkillSourceResolution,
} from "./configured-source.js";
import { withConsumerAdmissionFloor } from "./consumer-floor.js";
import { loadLocalSource, parseLocalSourcePath } from "./local-source.js";
import { confinedFilesSupported, localFolderUnsupported, platformLabel } from "./platform.js";
import { LINK_LIMIT, LINK_TOO_LONG } from "../summon/giturl.js";
import { displayUrl, displayUrlText, redactUrlCredentials } from "./safe-url.js";
import { jsonProblem, namedRegistrySchema } from "./schemas.js";
import { GaiaDataError } from "./source.js";
import { TreeCache } from "./tree-cache.js";

/** Where the bundled last-resort snapshot lives relative to the plugin root. */
const INDEX_RELATIVE_PATH = join("plugins", "skill-heaven", "data", "skill-index.json");

export const DEFAULT_TREE_FETCH_TIMEOUT_MS = 4_000;

export type TreeReadPath =
  | "live-http"
  | "local-tree"
  | "local-index"
  | "persisted-cache"
  | "bundled-last-resort"
  | "explicit-source"
  | "in-memory";

type CommittedIndex = {
  index: SkillIndex;
  /** The file `SKILL_INDEX_PATH` names, when the index was read from it and not from the plugin. */
  overridePath?: string | undefined;
};

let committed: Promise<CommittedIndex> | undefined;

/**
 * Load the bundled last-resort retrieval index from the plugin package.
 * Cached for the process because the bundled snapshot is static.
 */
export async function loadCommittedIndex(): Promise<SkillIndex> {
  return (await loadCommitted()).index;
}

function loadCommitted(): Promise<CommittedIndex> {
  committed ??= readCommittedIndex();
  return committed;
}

/** The last step of the read order: the plugin's own copy, or the file `SKILL_INDEX_PATH` names (#391). */
export async function resolveCommittedIndex(): Promise<ResolvedIndex> {
  const { index, overridePath } = await loadCommitted();
  if (overridePath !== undefined) {
    return {
      index,
      source: overridePath,
      sourceNote: `The skill list was read from the local file ${overridePath} (SKILL_INDEX_PATH), not from ${DEFAULT_SKILL_SOURCE}.`,
      origin: "committed",
      sourceKind: "unknown",
      canonicalTree: false,
      readPath: "local-index",
    };
  }
  const canonicalTree = isCanonicalTreeIndex(index);
  return {
    index,
    source: index.source,
    origin: "committed",
    sourceKind: canonicalTree ? "tree" : "unknown",
    canonicalTree,
    readPath: "bundled-last-resort",
  };
}

/** Test seam — drops the process-level cache. */
export function resetCommittedIndexCache(): void {
  committed = undefined;
}

async function readCommittedIndex(): Promise<CommittedIndex> {
  const configured = process.env.SKILL_INDEX_PATH?.trim();
  const attempted: string[] = [];
  for (const candidate of candidatePaths()) {
    attempted.push(candidate);
    let raw: string;
    try {
      raw = await readFile(candidate, "utf8");
    } catch {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new SkillIndexError(
        `Bundled last-resort retrieval index is not valid JSON: ${jsonProblem(error)}`,
      );
    }
    assertSkillIndex(parsed);
    return candidate === configured
      ? { index: parsed, overridePath: resolvePath(candidate) }
      : { index: parsed };
  }
  throw new GaiaDataError(
    `Could not find the bundled last-resort retrieval index. Looked in:\n  ${attempted.join("\n  ")}\n` +
      "Set SKILL_INDEX_PATH to point at a valid skill-index.json.",
  );
}

function candidatePaths(): string[] {
  const configured = process.env.SKILL_INDEX_PATH?.trim();
  const here = dirname(fileURLToPath(import.meta.url));
  const paths = configured ? [configured] : [];

  // Bundled: plugins/skill-heaven/mcp/skill-summon.mjs -> ../data/…
  paths.push(join(here, "..", "data", "skill-index.json"));

  // Source tree: walk up looking for the plugin directory, so the same code
  // works from packages/skill-summon/src, from a test, and from a worktree.
  let directory = here;
  for (let depth = 0; depth < 8; depth++) {
    paths.push(join(directory, INDEX_RELATIVE_PATH));
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return paths;
}

export type ResolvedIndex = {
  index: SkillIndex;
  /** Where these candidates came from, echoed on every card (SPEC §5.4). */
  source: string;
  /** The generic map's address, when it was read from another one than the skills (the TREE_URL pair). */
  genericSource?: string | undefined;
  /** Why this source was read, when it was not simply the configured one answering (#391). */
  sourceNote?: string | undefined;
  /** The SKILL_TREE_LOCAL_PATH folder, when the website did not answer and this platform cannot read it (#400). */
  unreadFolder?: string | undefined;
  /** Set when the catalog could have come from a saved copy, but this platform saves none (#400). */
  catalogNotSavedOn?: string | undefined;
  /** "committed" needed no network; "fetched" reached the named source. */
  origin: "committed" | "fetched";
  /** Source class gates Tree-only installability evidence. */
  sourceKind?: "tree" | "fleet" | "local-tree" | "local-repo" | "unknown" | undefined;
  /**
   * True only when the index came from https://gaiaskilltree.com (now, or saved from an earlier read)
   * or is the copy shipped with the plugin. A local folder or file is never canonical (#391).
   */
  canonicalTree?: boolean | undefined;
  /** Which read path supplied this index. */
  readPath?: TreeReadPath | undefined;
  /** Timestamp when a persisted-cache entry was written. */
  cachedAt?: string | undefined;
  /**
   * Set on an in-process copy of a live read that is still being served
   * because refreshing it failed: when it was read, and when the refresh
   * failed. Disclosed on the card, so a held live copy never passes for a
   * fresh read.
   */
  heldAfterFailedRefresh?: { resolvedAt: string; refreshFailedAt: string } | undefined;
  /** Local Tree checkout root when resolved from a local Tree directory. */
  localTreeRoot?: string | undefined;
  /** Local skill repository root when resolved from a local skill repo. */
  localRepoRoot?: string | undefined;
  /** Map of `skillId -> absolute directory` for local skill repository materialization. */
  localSkillPaths?: ReadonlyMap<string, string> | undefined;
  /** Verified frontmatter for local skill repository skills. */
  localFrontmatter?: ReadonlyMap<string, Record<string, unknown>> | undefined;
  /** Optional evidence adapter status, disclosed without affecting retrieval. */
  installability?: {
    status: "not-configured" | "applied" | "not-applicable" | "unavailable";
    projectionIndexPath?: string | undefined;
    sourceUrl?: string | undefined;
    warning?: string | undefined;
  } | undefined;
};

export type ResolveIndexOptions = {
  /** Per-call override of the configured Skill URL or local path (SPEC §5.1). */
  source?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  fetchFn?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  localTreePath?: string | undefined;
  treeCache?: TreeCache | undefined;
  now?: (() => Date) | undefined;
};

/**
 * Resolve the index to rank against.
 *
 * - Default source (`https://gaiaskilltree.com`): follows `(a) live HTTP ->
 *   (b) local Tree (SKILL_TREE_LOCAL_PATH) -> (c) persisted tree-cache ->
 *   (d) bundled last-resort snapshot`.
 * - Non-default explicit `source` (or `SKILL_SOURCE`): resolves ONLY that source
 *   and fails loudly without falling back (SPEC §5.1).
 */
export async function resolveIndex(
  options: ResolveIndexOptions = {},
): Promise<ResolvedIndex> {
  const { source, env, fetchFn } = options;
  const environment = env ?? process.env;

  // Validate GAIASKILLTREE_BASE_URL only when it is actually consulted, so an
  // invalid or query-bearing lower-priority base never rejects a higher-priority
  // per-call source, SKILL_SOURCE, or legacy TREE_URL pair (#385).
  const validatedTreeBaseUrl = (): string => {
    const raw = environment.GAIASKILLTREE_BASE_URL?.trim();
    if (raw && !settingPassed(environment) && !/^\$\{[^}]+\}$/u.test(raw)) {
      assertNoHttpQueryOrFragment(raw);
    }
    return resolveTreeBaseUrl(environment);
  };
  const optionalTreeBaseUrl = (): string | undefined => {
    try {
      return validatedTreeBaseUrl();
    } catch {
      return undefined;
    }
  };

  if (source === undefined) {
    const configuredSource = configuredSkillSource(environment);
    if (configuredSource) assertNoHttpQueryOrFragment(configuredSource);
    const isConfiguredEnvValue = (value: string | undefined): boolean => {
      const trimmed = value?.trim();
      return Boolean(trimmed && !/^\$\{[^}]+\}$/u.test(trimmed));
    };
    const hasLegacyPair =
      !configuredSource &&
      isConfiguredEnvValue(environment.TREE_URL) &&
      isConfiguredEnvValue(environment.TREE_NAMED_URL);
    const fallbackBase = !configuredSource && !hasLegacyPair ? validatedTreeBaseUrl() : undefined;
    const configured = resolveSkillSource({
      env: environment,
      ...(fetchFn ? { fetchFn } : {}),
    });
    if (configured.kind === "local" && configured.localPath) {
      return resolveLocalSourceIndex(configured.localPath, options.now);
    }
    const effectiveTreeBase = fallbackBase ?? optionalTreeBaseUrl();
    if (
      !configured.legacy &&
      (sameTreeBaseUrl(configured.sourceUrl, DEFAULT_SKILL_SOURCE) ||
        (effectiveTreeBase !== undefined && sameTreeBaseUrl(configured.sourceUrl, effectiveTreeBase)))
    ) {
      return withSourceNote(await resolveDefaultTreeIndex(options, environment, configured.sourceUrl), environment);
    }
    return withSourceNote(await loadResolvedSource(configured, configured.sourceUrl), environment);
  }

  const requested = source.trim();
  if (requested.length === 0) {
    throw new GaiaDataError("summon(source) must not be empty.");
  }
  if (requested.length > LINK_LIMIT) throw new GaiaDataError(`Could not resolve source: ${LINK_TOO_LONG}.`);
  const localRequested = parseLocalSourcePath(requested);
  if (localRequested !== null) {
    return resolveLocalSourceIndex(localRequested, options.now);
  }
  assertNoHttpQueryOrFragment(requested);
  const expanded = expandSource(requested);
  if (sameTreeBaseUrl(expanded, DEFAULT_SKILL_SOURCE)) {
    validatedTreeBaseUrl();
    return resolveDefaultTreeIndex(options, environment, DEFAULT_SKILL_SOURCE);
  }
  const treeBaseUrl = optionalTreeBaseUrl();
  if (treeBaseUrl !== undefined && sameTreeBaseUrl(expanded, treeBaseUrl)) {
    return resolveDefaultTreeIndex(options, environment, treeBaseUrl);
  }
  return fetchIndex(expanded, environment, fetchFn);
}

export function withSourceNote(resolved: ResolvedIndex, env: NodeJS.ProcessEnv): ResolvedIndex {
  const note = sourceNote(env);
  if (note === undefined) return resolved;
  return { ...resolved, sourceNote: resolved.sourceNote === undefined ? note : `${note} ${resolved.sourceNote}` };
}

export async function resolveLocalSourceIndex(
  localPath: string,
  now?: () => Date,
): Promise<ResolvedIndex> {
  const local = await loadLocalSource(localPath, { ...(now ? { now } : {}) });
  if (local.kind === "local-tree") {
    return {
      index: local.index,
      source: local.source,
      origin: "committed",
      sourceKind: "local-tree",
      canonicalTree: false,
      readPath: "local-tree",
      localTreeRoot: local.treeRoot,
    };
  }
  return {
    index: local.index,
    source: local.source,
    origin: "fetched",
    sourceKind: "local-repo",
    canonicalTree: false,
    readPath: "explicit-source",
    localRepoRoot: local.localRepoRoot,
    localSkillPaths: local.localSkillPaths,
    localFrontmatter: local.localFrontmatter,
  };
}

/** Build an in-memory index from an already-loaded snapshot, so a fetched source ranks through exactly the same code as the committed one. */
export function indexFromSnapshot(snapshot: GaiaRegistrySnapshot, sourceUrl: string): SkillIndex {
  const named = flattenNamedSkills(snapshot.named);
  const bucketedIds = new Set(Object.values(snapshot.named.buckets).flat().map((skill) => skill.id));
  const bucketed = named.filter((skill) => bucketedIds.has(skill.id));
  const awaitingClassification = named.filter((skill) => !bucketedIds.has(skill.id));
  // Floorless by design, and disclosed on every card ("no calibrated relevance
  // floor in this index"): ADMISSION_FLOOR is a raw BM25F threshold calibrated
  // on the canonical Tree corpus's gold and unanswerable sets, and a raw BM25F
  // threshold has no fixed scale across corpora (docs/EVIDENCE.md §8; SPEC Q6
  // is the open scale-free replacement). Applying it to a corpus it was never
  // calibrated on would be a guessed floor, which the index contract says is
  // worse than none (retrieval/schema.ts, stats.floor). Only canonical-Tree
  // indexes take it (withConsumerAdmissionFloor).
  return buildSkillIndex({
    projection: {
      buckets: { fetched: bucketed.map(toProjectionSkill) },
      ...(awaitingClassification.length > 0
        ? { awaitingClassification: awaitingClassification.map(toProjectionSkill) }
        : {}),
    },
    source: sourceUrl,
    sourceDigest: sha256(JSON.stringify(named)),
    builderVersion: "runtime-fetch",
    generatedAt: snapshot.named.generatedAt ?? snapshot.source.fetchedAt,
  });
}

export { sameSource };

export function parseTreeTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.SKILL_TREE_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_TREE_FETCH_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TREE_FETCH_TIMEOUT_MS;
  return Math.floor(parsed);
}

export async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<{ status: number; raw: string; json: unknown } | null> {
  const controller = new AbortController();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const onAbort = () => controller.abort();
  timeoutSignal.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const response = await fetchFn(url, {
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (!response) return null;
        if (response.status === 404) {
          return { status: 404, raw: "", json: undefined };
        }
        if (!response.ok) return null;
        const raw = await response.text();
        const json = JSON.parse(raw) as unknown;
        return { status: response.status, raw, json };
      })(),
      new Promise<null>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Timed out after ${timeoutMs}ms fetching ${url}`));
        }, timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    timeoutSignal.removeEventListener("abort", onAbort);
  }
}

export function isCanonicalTreeIndex(index: SkillIndex): boolean {
  return (
    sameTreeBaseUrl(index.source, DEFAULT_SKILL_SOURCE) &&
    Boolean(index.sourceWorkflow?.startsWith("gaia-skill-tree/"))
  );
}

/** The default Tree, and what a folder named beside it has to do with the answer (#400). */
async function resolveDefaultTreeIndex(
  options: ResolveIndexOptions,
  environment: NodeJS.ProcessEnv,
  treeBaseUrl: string = resolveTreeBaseUrl(environment),
): Promise<ResolvedIndex> {
  const resolved = await readDefaultTreeIndex(options, environment, treeBaseUrl);
  const folder = (options.localTreePath ?? environment.SKILL_TREE_LOCAL_PATH)?.trim();
  // The folder stands in only for a website that does not answer, here as elsewhere.
  if (!folder || confinedFilesSupported() || resolved.readPath === "live-http") return resolved;
  const unread = `The local folder ${folder} (SKILL_TREE_LOCAL_PATH) was not read. ${localFolderUnsupported()}`;
  return {
    ...resolved,
    unreadFolder: folder,
    sourceNote: resolved.sourceNote === undefined ? unread : `${resolved.sourceNote} ${unread}`,
  };
}

async function readDefaultTreeIndex(
  options: ResolveIndexOptions,
  environment: NodeJS.ProcessEnv,
  treeBaseUrl: string,
): Promise<ResolvedIndex> {
  const canonicalTree = sameTreeBaseUrl(treeBaseUrl, DEFAULT_SKILL_SOURCE);
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? parseTreeTimeoutMs(environment);
  const now = options.now ?? (() => new Date());
  const cache =
    options.treeCache ??
    new TreeCache({
      env: environment,
      now,
    });

  // (a) Live canon Tree: prefer `/graph/arbor/skill-index.json`, fall back on 404 to `/graph/named/index.json`.
  try {
    const prebuiltUrl = `${treeBaseUrl}/graph/arbor/skill-index.json`;
    const prebuiltRes = await fetchJsonWithTimeout(prebuiltUrl, fetchFn, timeoutMs);
    if (prebuiltRes && prebuiltRes.status === 200) {
      assertSkillIndex(prebuiltRes.json);
      await cache.writeSkillIndex(prebuiltRes.json, treeBaseUrl).catch(() => false);
      return {
        index: prebuiltRes.json,
        source: treeBaseUrl,
        origin: "fetched",
        sourceKind: "tree",
        canonicalTree,
        readPath: "live-http",
      };
    }
    if (prebuiltRes && prebuiltRes.status === 404) {
      const namedUrl = `${treeBaseUrl}/graph/named/index.json`;
      const namedRes = await fetchJsonWithTimeout(namedUrl, fetchFn, timeoutMs);
      if (namedRes && namedRes.status === 200) {
        const validated = namedRegistrySchema.safeParse(namedRes.json);
        if (validated.success) {
          const buckets: Record<string, ProjectionSkill[]> = {};
          for (const [bucket, skills] of Object.entries(validated.data.buckets)) {
            buckets[bucket] = skills.map(toProjectionSkill);
          }
          const awaitingClassification = validated.data.awaitingClassification?.map(
            toProjectionSkill,
          );
          const built = withConsumerAdmissionFloor(buildSkillIndex({
            projection: {
              generatedAt: validated.data.generatedAt,
              buckets,
              ...(awaitingClassification ? { awaitingClassification } : {}),
            },
            source: treeBaseUrl,
            sourceDigest: sha256(namedRes.raw),
            builderVersion: "live-tree-named",
            generatedAt: validated.data.generatedAt ?? now().toISOString(),
            sourceWorkflow: "gaia-skill-tree/live-named",
          }));
          assertSkillIndex(built);
          await cache.writeSkillIndex(built, treeBaseUrl).catch(() => false);
          return {
            index: built,
            source: treeBaseUrl,
            origin: "fetched",
            sourceKind: "tree",
            canonicalTree,
            readPath: "live-http",
          };
        }
      }
    }
  } catch {
    // Fall through cleanly to (b) -> (c) -> (d).
  }

  // (b) Local Tree checkout (`SKILL_TREE_LOCAL_PATH`).
  const localTreePath = (options.localTreePath ?? environment.SKILL_TREE_LOCAL_PATH)?.trim();
  if (localTreePath) {
    const local = await readLocalTreeStep(localTreePath, treeBaseUrl, now);
    if (local) return local;
    // Fall through cleanly to (c) -> (d).
  }

  // (c) Persisted Tree cache in `payloadCacheRoot()/tree-cache`.
  try {
    const cached = await cache.readSkillIndex();
    if (cached && sameTreeBaseUrl(cached.source, treeBaseUrl)) {
      const folder = uncheckedCacheFolder(environment);
      const copy = folder === undefined
        ? `copy saved on this machine at ${cached.cachedAt}`
        : `copy saved in the folder ${folder} (SKILL_SUMMON_CACHE_DIR) at ${cached.cachedAt}`;
      return {
        // The Tree never publishes `floor: null`; on this canonical path a null
        // can only be an entry our own in-memory build wrote before 058ba72
        // (live-named / local-named fallbacks), which must not run floorless.
        index:
          cached.index.stats.floor === null
            ? withConsumerAdmissionFloor(cached.index)
            : cached.index,
        source: folder ?? treeBaseUrl,
        sourceNote: `The skill list was read from the ${copy}, because the live catalog at ${displayUrl(treeBaseUrl)} gave no usable answer.`,
        origin: "committed",
        sourceKind: folder === undefined ? "tree" : "unknown",
        canonicalTree: folder === undefined && canonicalTree,
        readPath: "persisted-cache",
        cachedAt: cached.cachedAt,
      };
    }
  } catch {
    // Fall through cleanly to (d).
  }

  // (d) Bundled last-resort snapshot (explicitly labeled last-resort, never "the Tree").
  const last = await resolveCommittedIndex();
  const notSavedOn = confinedFilesSupported() ? undefined : platformLabel();
  const why = `The live catalog at ${displayUrl(treeBaseUrl)} gave no usable answer.` +
    (notSavedOn === undefined ? "" : ` The downloaded catalog is not saved on ${notSavedOn}, so there was no newer copy to use.`);
  return {
    ...last,
    ...(notSavedOn === undefined ? {} : { catalogNotSavedOn: notSavedOn }),
    sourceNote: `${last.sourceNote ?? "The skill list was read from the copy shipped with the plugin."} ${why}`,
  };
}

/**
 * Step (b) of the default Tree read order on its own: the local Tree checkout,
 * or undefined when it is absent or not a Tree checkout. No network.
 */
export async function readLocalTreeStep(
  localTreePath: string,
  treeBaseUrl: string,
  now: () => Date = () => new Date(),
): Promise<ResolvedIndex | undefined> {
  try {
    const local = await loadLocalSource(localTreePath, { now });
    if (local.kind !== "local-tree") return undefined;
    return {
      index: local.index,
      source: local.source,
      sourceNote: `The skill list was read from the local folder ${local.source} (SKILL_TREE_LOCAL_PATH), because the live catalog at ${displayUrl(treeBaseUrl)} gave no usable answer.`,
      origin: "committed",
      sourceKind: "local-tree",
      canonicalTree: false,
      readPath: "local-tree",
      localTreeRoot: local.treeRoot,
    };
  } catch {
    return undefined;
  }
}

async function fetchIndex(
  sourceUrl: string,
  env: NodeJS.ProcessEnv,
  fetchFn: typeof fetch | undefined,
): Promise<ResolvedIndex> {
  const resolution = resolveSkillSource({
    env: { ...env, SKILL_SOURCE_SETTING: sourceUrl },
    ...(fetchFn ? { fetchFn } : {}),
  });
  return loadResolvedSource(resolution, sourceUrl);
}

async function loadResolvedSource(
  resolution: SkillSourceResolution,
  requestedLabel: string,
): Promise<ResolvedIndex> {
  if (resolution.kind === "local" && resolution.localPath) {
    return resolveLocalSourceIndex(resolution.localPath);
  }

  let snapshot: GaiaRegistrySnapshot;
  try {
    snapshot = await resolution.source.load();
  } catch (error) {
    // Never fall back to the configured source: a caller who named a repo and
    // silently got results from somewhere else has been misled (SPEC §5.1).
    const safeLabel = displayUrl(requestedLabel);
    const safeDetail = displayUrlText(
      error instanceof Error ? error.message : String(error),
      requestedLabel,
    );
    throw new GaiaDataError(
      `Could not resolve source '${safeLabel}': ${safeDetail}`,
    );
  }

  return {
    index: indexFromSnapshot(snapshot, resolution.sourceUrl),
    source: resolution.sourceUrl,
    ...(resolution.genericUrl === undefined ? {} : { genericSource: resolution.genericUrl }),
    origin: "fetched",
    sourceKind: resolution.kind === "local" ? "unknown" : resolution.kind,
    canonicalTree: false,
    readPath: "explicit-source",
  };
}

function toProjectionSkill(skill: NamedSkill): ProjectionSkill {
  return {
    id: skill.id,
    name: skill.name,
    ...(skill.title ? { title: skill.title } : {}),
    contributor: skill.contributor,
    ...(skill.genericSkillRef ? { genericSkillRef: skill.genericSkillRef } : {}),
    ...(skill.catalogRef ? { catalogRef: skill.catalogRef } : {}),
    description: skill.description,
    tags: skill.tags,
    ...(skill.level ? { level: skill.level } : {}),
    ...(skill.status ? { status: skill.status } : {}),
    ...(skill.invocation ? { invocation: skill.invocation } : {}),
    ...(skill.overallTrustGrade ? { overallTrustGrade: skill.overallTrustGrade } : {}),
    ...(skill.trustMagnitude === undefined ? {} : { trustMagnitude: skill.trustMagnitude }),
    ...(skill.suiteComponents?.length ? { suiteComponents: skill.suiteComponents } : {}),
    ...(skill.installable === false ? { installable: false } : {}),
    ...(skill.installability ? { installability: skill.installability } : {}),
    links: skill.links,
  };
}

/** `owner/repo` is accepted as shorthand for a flat GitHub fleet (SPEC §5.1). */
export function expandSource(value: string): string {
  if (parseLocalSourcePath(value) !== null) return value;
  if (!value.startsWith(".") && /^[\w.-]+\/[\w.-]+$/u.test(value)) {
    return `https://github.com/${value}`;
  }
  return value;
}

function sameSource(left: string, right: string): boolean {
  return canonical(left) === canonical(right);
}

export function sameTreeBaseUrl(left: string, right: string): boolean {
  return canonicalTreeBase(left) === canonicalTreeBase(right);
}

function canonicalTreeBase(value: string): string {
  const trimmed = expandSource(value).trim();
  try {
    const parsed = new URL(trimmed);
    const auth =
      parsed.username || parsed.password
        ? `${parsed.username}:${parsed.password}@`
        : "";
    const pathname = parsed.pathname.replace(/\/+$/u, "");
    const rawSuffixIndex = trimmed.search(/[?#]/u);
    const queryAndHash =
      rawSuffixIndex >= 0
        ? trimmed.slice(rawSuffixIndex)
        : `${parsed.search}${parsed.hash}`;
    return `${parsed.protocol.toLocaleLowerCase("en-US")}//${auth}${parsed.host.toLocaleLowerCase("en-US")}${pathname}${queryAndHash}`;
  } catch {
    let end = trimmed.length;
    while (end > 0 && trimmed.charCodeAt(end - 1) === 0x2f) end -= 1;
    return trimmed.slice(0, end).toLocaleLowerCase("en-US");
  }
}

function assertNoHttpQueryOrFragment(rawValue: string): void {
  const trimmed = expandSource(rawValue).trim();
  if (!/^https?:\/\//iu.test(trimmed)) return;
  if (/[?#]/u.test(trimmed)) {
    const stripped = rawValue.trim().replace(/[?#].*$/su, "");
    const safeLabel = redactUrlCredentials(stripped);
    throw new GaiaDataError(
      `Could not resolve source '${safeLabel}': source URL must not include query or fragment.`,
    );
  }
}

function canonical(value: string): string {
  const trimmed = expandSource(value).trim();
  let end = trimmed.length;
  while (end > 0 && trimmed.charCodeAt(end - 1) === 0x2f) end -= 1;
  return trimmed.slice(0, end).toLocaleLowerCase("en-US");
}
