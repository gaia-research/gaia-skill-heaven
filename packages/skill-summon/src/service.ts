import { stat } from "node:fs/promises";
import { join } from "node:path";

import {
  normalize,
  scoreMatch,
  withUnknownInstallability,
} from "skill-zero";
import { SUPPORTED_PROTOCOL_VERSIONS } from "@modelcontextprotocol/sdk/types.js";

import {
  resolveArborForIndex,
  type ResolveArborResult,
} from "./data/arbor-source.js";
import {
  DEFAULT_SKILL_SOURCE,
  resolveTreeBaseUrl,
} from "./data/configured-source.js";
import { GithubFleetSource } from "./data/fleet-source.js";
import {
  HttpGaiaRegistrySource,
  InMemoryGaiaRegistrySource,
  type GaiaRegistrySource,
} from "./data/source.js";
import {
  indexFromSnapshot,
  withSourceNote,
  resolveCommittedIndex,
  readLocalTreeStep,
  resolveIndex,
  resolveLocalSourceIndex,
  sameSource,
  type ResolvedIndex,
} from "./data/skill-index-source.js";
import { LocalDirectoryGaiaRegistrySource } from "./data/local-source.js";
import type { GaiaInstallabilityAdapter } from "./data/installability.js";
import type { TreeCache } from "./data/tree-cache.js";
import {
  TREE_CONTRACT_VERSION,
  flattenNamedSkills,
  type GaiaRegistrySnapshot,
  type InspectResult,
  type NamedSkill,
  type NamedSkillSummary,
  type ResultMetadata,
  type SearchInput,
  type SearchResult,
  type SearchResultItem,
  type StatusResult,
} from "./domain/types.js";
import { LINK_LIMIT, LINK_TOO_LONG } from "./summon/giturl.js";
import { VERSION } from "./version.js";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;
const DEFAULT_MAX_DATA_AGE_MS = 72 * 60 * 60 * 1_000;
/** How long a resolved default-Tree index (and its Arbor read) is reused in process. */
export const DEFAULT_TREE_MEMO_TTL_MS = 10 * 60 * 1_000;

/** `SKILL_TREE_MEMO_TTL_MS`: a non-negative integer; 0 turns the in-process copy off. */
export function parseTreeMemoTtlMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.SKILL_TREE_MEMO_TTL_MS?.trim();
  if (!raw) return DEFAULT_TREE_MEMO_TTL_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_TREE_MEMO_TTL_MS;
  return Math.floor(parsed);
}

/**
 * How good a default-Tree read is, best first. A background refresh whose
 * result ranks below the held copy is a failed refresh: `resolveIndex` never
 * throws for the default Tree (it falls through to the local checkout, the
 * persisted cache and the bundled snapshot), so a dropped network would
 * otherwise replace a good live index with a fallback.
 */
export const TREE_READ_PATH_RANK: Readonly<Record<string, number>> = Object.freeze({
  "live-http": 4,
  "local-tree": 3,
  "persisted-cache": 2,
  "bundled-last-resort": 1,
});

function readPathRank(resolved: ResolvedIndex): number {
  return resolved.readPath === undefined ? 0 : (TREE_READ_PATH_RANK[resolved.readPath] ?? 0);
}

/**
 * The newest modification time of the files a local Tree checkout is read
 * from, or null when neither exists. A held local-tree copy is re-read when
 * this changes: one stat per file, no network.
 */
async function localTreeIndexMtimeMs(root: string): Promise<number | null> {
  let newest: number | null = null;
  for (const relative of [
    ["docs", "graph", "arbor", "skill-index.json"],
    ["docs", "graph", "named", "index.json"],
  ]) {
    try {
      const { mtimeMs } = await stat(join(root, ...relative));
      newest = newest === null ? mtimeMs : Math.max(newest, mtimeMs);
    } catch {
      // Absent: the other file (or none) is what the checkout is read from.
    }
  }
  return newest;
}

type TreeIndexMemo = {
  /** When the held value was resolved (or a refresh last failed): the TTL clock. */
  at: number;
  /** When the held value itself was read. */
  resolvedAt: number;
  /** For a held local-tree read: localTreeIndexMtimeMs when it was read. */
  localStampMs?: number | null | undefined;
  reloading?: Promise<void> | undefined;
  /** The first resolution; later readers await it instead of starting another. */
  pending: Promise<ResolvedIndex>;
  /** Set once resolved: served immediately, even past the TTL, while a refresh runs. */
  value?: ResolvedIndex | undefined;
  refreshing?: Promise<void> | undefined;
};

export type GaiaServiceOptions = {
  now?: () => Date;
  maxDataAgeMs?: number;
  serverVersion?: string;
  /**
   * The source this service was configured for. Supplied by the caller that
   * resolved it, so `skillIndex()` can answer from the committed index without
   * a network round trip. Omitted (tests, in-memory sources) means "load and
   * build from whatever this source returns".
   */
  sourceUrl?: string | undefined;
  /** The generic map's address, when the TREE_URL pair reads it from another one than the skills. */
  genericUrl?: string | undefined;
  legacySource?: boolean | undefined;
  /**
   * Optional Tree installability projection. Never fetched unless supplied.
   * The shared CLI/MCP factory leaves this undefined unless the operator sets
   * SKILL_SUMMON_INSTALLABILITY. Programmatic hosts may explicitly inject it.
   */
  installabilityAdapter?: Pick<GaiaInstallabilityAdapter, "apply"> | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  fetchFn?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  localTreePath?: string | undefined;
  treeCache?: TreeCache | undefined;
  /**
   * In-process reuse of the default Tree index and its Arbor publication
   * (defaults to `SKILL_TREE_MEMO_TTL_MS`, else 10 minutes; 0 disables). Within
   * the TTL a summon touches no network; past it the held copy is still served
   * at once and one background refresh replaces it on success, so a dead
   * network never adds latency after the first resolution. A refresh that
   * falls back to a worse read path than the held copy (TREE_READ_PATH_RANK)
   * counts as failed, and a held live copy is then marked
   * (`heldAfterFailedRefresh`) — unless the local checkout it fell back to is
   * newer than that copy, which then replaces it. A held local-tree read is
   * re-read, from disk only, whenever the checkout's index files change.
   */
  treeMemoTtlMs?: number | undefined;
};

type ScoredResult = SearchResultItem & { score: number };

export class GaiaService {
  readonly #source: GaiaRegistrySource;
  readonly #now: () => Date;
  readonly #maxDataAgeMs: number;
  readonly #serverVersion: string;
  readonly #sourceUrl: string | undefined;
  readonly #genericUrl: string | undefined;
  readonly #legacySource: boolean;
  readonly #installabilityAdapter:
    | Pick<GaiaInstallabilityAdapter, "apply">
    | undefined;
  readonly #env: NodeJS.ProcessEnv | undefined;
  readonly #fetchFn: typeof fetch | undefined;
  readonly #timeoutMs: number | undefined;
  readonly #localTreePath: string | undefined;
  readonly #treeCache: TreeCache | undefined;
  readonly #treeMemoTtlMs: number;
  #treeIndexMemo: TreeIndexMemo | undefined;
  readonly #arborMemo = new WeakMap<ResolvedIndex, Promise<ResolveArborResult>>();

  constructor(source: GaiaRegistrySource, options: GaiaServiceOptions = {}) {
    this.#source = source;
    this.#now = options.now ?? (() => new Date());
    this.#maxDataAgeMs = options.maxDataAgeMs ?? DEFAULT_MAX_DATA_AGE_MS;
    this.#serverVersion = options.serverVersion ?? VERSION;
    this.#sourceUrl = options.sourceUrl;
    this.#genericUrl = options.genericUrl;
    this.#legacySource = options.legacySource === true;
    this.#installabilityAdapter = options.installabilityAdapter;
    this.#env = options.env;
    this.#fetchFn = options.fetchFn;
    this.#timeoutMs = options.timeoutMs;
    this.#localTreePath = options.localTreePath;
    this.#treeCache = options.treeCache;
    this.#treeMemoTtlMs =
      options.treeMemoTtlMs ?? parseTreeMemoTtlMs(options.env ?? process.env);
  }

  /**
   * The index summon ranks against (SPEC §2.2, PLAN 1.2).
   *
   * For the default Tree source, follows `(a) live HTTP -> (b) local Tree ->
   * (c) persisted tree-cache -> (d) bundled last-resort snapshot` (unless an
   * offline `InMemoryGaiaRegistrySource` test double without `fetchFn` was
   * injected). An explicit non-default `override` resolves ONLY that source and
   * fails loudly rather than falling back (SPEC §5.1).
   */
  async skillIndex(override?: string | undefined): Promise<ResolvedIndex> {
    if (override !== undefined) {
      return this.#decorateInstallability(
        await resolveIndex({
          source: override,
          env: this.#env,
          fetchFn: this.#fetchFn,
          timeoutMs: this.#timeoutMs,
          localTreePath: this.#localTreePath,
          treeCache: this.#treeCache,
          now: this.#now,
        }),
      );
    }

    if (this.#source instanceof LocalDirectoryGaiaRegistrySource && this.#sourceUrl) {
      return this.#decorateInstallability(
        await resolveLocalSourceIndex(this.#sourceUrl, this.#now),
      );
    }

    const treeBaseUrl = resolveTreeBaseUrl(this.#env ?? process.env);
    if (
      this.#sourceUrl !== undefined &&
      !this.#legacySource &&
      (sameSource(this.#sourceUrl, DEFAULT_SKILL_SOURCE) ||
        sameSource(this.#sourceUrl, treeBaseUrl))
    ) {
      if (
        this.#source instanceof InMemoryGaiaRegistrySource &&
        this.#fetchFn === undefined
      ) {
        return this.#decorateInstallability(await resolveCommittedIndex());
      }
      if (this.#source instanceof HttpGaiaRegistrySource) {
        return this.#memoizedTreeIndex(async () =>
          this.#decorateInstallability(
            await resolveIndex({
              env: this.#env,
              fetchFn: this.#fetchFn,
              timeoutMs: this.#timeoutMs,
              localTreePath: this.#localTreePath,
              treeCache: this.#treeCache,
              now: this.#now,
            }),
          ),
        );
      }
    }

    const snapshot = await this.#source.load();
    const sourceUrl =
      this.#sourceUrl ?? snapshot.source.rootUrl ?? snapshot.source.namedUrl;
    return this.#decorateInstallability(withSourceNote({
      index: indexFromSnapshot(snapshot, sourceUrl),
      source: sourceUrl,
      ...(this.#genericUrl === undefined ? {} : { genericSource: this.#genericUrl }),
      origin: "fetched",
      sourceKind: snapshot.source.kind,
      canonicalTree:
        !this.#legacySource && snapshot.source.kind === "tree" && sameSource(sourceUrl, DEFAULT_SKILL_SOURCE),
      readPath:
        this.#source instanceof InMemoryGaiaRegistrySource
          ? "in-memory"
          : "explicit-source",
    }, this.#legacySource ? (this.#env ?? process.env) : {}));
  }

  /**
   * Resolve Arbor publication & identity context following the same
   * `(a) -> (b) -> (c) -> (d)` order for canonical Tree indexes.
   */
  async resolveArbor(resolved: ResolvedIndex): Promise<ResolveArborResult> {
    // The held default-Tree index object is reused for the TTL, and so is the
    // Arbor publication read for it: keyed by object identity, it is dropped
    // with the index it describes.
    const held = this.#arborMemo.get(resolved);
    if (held) return held;
    const pending = this.#resolveArborUncached(resolved);
    if (this.#isHeldTreeIndex(resolved)) {
      this.#arborMemo.set(resolved, pending);
      pending.catch(() => this.#arborMemo.delete(resolved));
    }
    return pending;
  }

  #isHeldTreeIndex(resolved: ResolvedIndex): boolean {
    return this.#treeIndexMemo?.value === resolved;
  }

  /**
   * At most one blocking resolution per process; past the TTL the held copy is
   * served immediately while a single background refresh (index, then its
   * Arbor read) runs, and replaces it only on success.
   */
  async #memoizedTreeIndex(load: () => Promise<ResolvedIndex>): Promise<ResolvedIndex> {
    if (this.#treeMemoTtlMs <= 0) return load();
    const nowMs = this.#now().getTime();
    const memo = this.#treeIndexMemo;
    if (memo === undefined) {
      const pending = load();
      const entry: TreeIndexMemo = { at: nowMs, resolvedAt: nowMs, pending };
      this.#treeIndexMemo = entry;
      pending.then(
        async (value) => {
          if (value.readPath === "local-tree" && value.localTreeRoot) {
            entry.localStampMs = await localTreeIndexMtimeMs(value.localTreeRoot);
          }
          entry.value = value;
        },
        () => {
          if (this.#treeIndexMemo === entry) this.#treeIndexMemo = undefined;
        },
      );
      return pending;
    }
    if (memo.value === undefined) return memo.pending;

    // A held local-tree read follows its checkout: re-read it (disk only)
    // when the checkout's index files changed since it was read.
    const held = memo.value;
    if (held.readPath === "local-tree" && held.localTreeRoot) {
      const root = held.localTreeRoot;
      const stamp = await localTreeIndexMtimeMs(root);
      if (stamp !== memo.localStampMs) {
        memo.reloading ??= (async () => {
          try {
            const fresh = await readLocalTreeStep(
              root,
              resolveTreeBaseUrl(this.#env ?? process.env),
              this.#now,
            );
            if (fresh && this.#treeIndexMemo === memo) {
              this.#holdTreeIndex(
                await this.#decorateInstallability(withSourceNote(fresh, this.#env ?? process.env)),
                stamp,
              );
            }
          } finally {
            memo.reloading = undefined;
          }
        })();
        await memo.reloading;
        const current = this.#treeIndexMemo;
        if (current?.value !== undefined && current !== memo) return current.value;
      }
    }

    if (nowMs - memo.at >= this.#treeMemoTtlMs && memo.refreshing === undefined) {
      memo.refreshing = this.#refreshHeldTreeIndex(memo, load);
    }
    return memo.value;
  }

  #holdTreeIndex(value: ResolvedIndex, localStampMs?: number | null): void {
    const nowMs = this.#now().getTime();
    this.#treeIndexMemo = {
      at: nowMs,
      resolvedAt: nowMs,
      pending: Promise.resolve(value),
      value,
      ...(localStampMs === undefined ? {} : { localStampMs }),
    };
  }

  async #refreshHeldTreeIndex(
    memo: TreeIndexMemo,
    load: () => Promise<ResolvedIndex>,
  ): Promise<void> {
    const held = memo.value!;
    try {
      const fresh = await load();
      const freshStamp =
        fresh.readPath === "local-tree" && fresh.localTreeRoot
          ? await localTreeIndexMtimeMs(fresh.localTreeRoot)
          : undefined;
      let accept = readPathRank(fresh) >= readPathRank(held);
      // A local checkout written after the held live copy was read is the
      // newer corpus, even though live outranks local as a read path.
      if (
        !accept &&
        held.readPath === "live-http" &&
        fresh.readPath === "local-tree" &&
        typeof freshStamp === "number" &&
        freshStamp > memo.resolvedAt
      ) {
        accept = true;
      }
      if (!accept) throw new Error(`refresh fell back to ${fresh.readPath ?? "an unknown path"}`);
      if (fresh.readPath !== "local-tree") {
        // Read its Arbor before swapping, so the next summon pays no network.
        const arbor = this.#resolveArborUncached(fresh);
        await arbor;
        this.#arborMemo.set(fresh, arbor);
      }
      if (this.#treeIndexMemo === memo) this.#holdTreeIndex(fresh, freshStamp);
    } catch {
      // Keep serving the held copy; try again after another TTL. A held live
      // copy says so on the card instead of passing for a fresh read.
      const failedAt = this.#now().getTime();
      memo.at = failedAt;
      if (held.readPath === "live-http") {
        held.heldAfterFailedRefresh = {
          resolvedAt: new Date(memo.resolvedAt).toISOString(),
          refreshFailedAt: new Date(failedAt).toISOString(),
        };
      }
    } finally {
      memo.refreshing = undefined;
    }
  }

  /** Test seam: settles once the background refresh (if any) has finished. */
  async settleTreeRefreshForTest(): Promise<void> {
    await this.#treeIndexMemo?.refreshing;
  }

  async #resolveArborUncached(resolved: ResolvedIndex): Promise<ResolveArborResult> {
    const isTestDoubleSource =
      !(this.#source instanceof HttpGaiaRegistrySource) &&
      !(this.#source instanceof GithubFleetSource) &&
      !(this.#source instanceof LocalDirectoryGaiaRegistrySource);
    const offlineBundledOnly =
      isTestDoubleSource &&
      this.#fetchFn === undefined &&
      resolved.readPath !== "local-tree";
    return resolveArborForIndex(resolved, {
      env: this.#env,
      fetchFn: this.#fetchFn,
      timeoutMs: this.#timeoutMs,
      treeCache: this.#treeCache,
      now: this.#now,
      offlineBundledOnly,
    });
  }

  async #decorateInstallability(resolved: ResolvedIndex): Promise<ResolvedIndex> {
    // The URL heuristic remains only as a compatibility field on old indexes.
    // Every production summon decision gets an explicit unknown assessment
    // first, so absent or unverified Tree evidence cannot become unreachable.
    const unknown = withUnknownInstallability(resolved.index);
    if (this.#installabilityAdapter === undefined) {
      return {
        ...resolved,
        index: unknown,
        installability: { status: "not-configured" },
      };
    }

    try {
      const applied = await this.#installabilityAdapter.apply(unknown, {
        source: resolved.source,
        sourceKind:
          resolved.sourceKind === "local-tree"
            ? "unknown"
            : resolved.sourceKind === "local-repo"
              ? "fleet"
              : (resolved.sourceKind ?? "unknown"),
      });
      return {
        ...resolved,
        index: applied.index,
        installability: applied.status,
      };
    } catch (error) {
      // Optional evidence is never allowed to destroy a successful offline
      // summon, preview, or no-match. The safe degraded output is unknown.
      return {
        ...resolved,
        index: unknown,
        installability: {
          status: "unavailable",
          warning: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  async search(input: SearchInput): Promise<SearchResult> {
    const query = input.query.trim();
    if (query.length === 0) {
      throw new Error("Search query must not be empty.");
    }

    const snapshot = await this.#source.load();
    const kinds = new Set(input.kinds ?? ["generic", "named"]);
    const requestedTypes = [...(input.types ?? []), ...(input.tiers ?? [])];
    const allowedTypes =
      requestedTypes.length > 0
        ? new Set(requestedTypes.map((value) => normalize(value)))
        : undefined;
    const allowedContributors = input.contributors
      ? new Set(input.contributors.map((value) => normalize(value)))
      : undefined;
    const namedSkills = flattenNamed(snapshot);
    const genericTypes = new Map(
      snapshot.generic.skills.map((skill) => [skill.id, skill.type]),
    );
    const scored: ScoredResult[] = [];

    if (kinds.has("generic")) {
      for (const skill of snapshot.generic.skills) {
        if (allowedTypes && !allowedTypes.has(normalize(skill.type))) continue;
        const implementations = namedSkills.filter(
          (named) => named.genericSkillRef === skill.id,
        );
        const installable = implementations.some(isInstallable);
        const maxTrustMagnitude = Math.max(
          ...implementations.map((named) => named.trustMagnitude ?? -1),
        );
        const maxStars = Math.max(
          starCount(skill.namedMaxLevel),
          ...implementations.map((named) => starCount(named.level)),
        );
        if (input.minStars !== undefined && maxStars < input.minStars) continue;
        if (
          input.minTrustMagnitude !== undefined &&
          maxTrustMagnitude < input.minTrustMagnitude
        ) {
          continue;
        }
        if (
          allowedContributors &&
          !implementations.some((named) =>
            allowedContributors.has(normalize(named.contributor)),
          )
        ) {
          continue;
        }
        if (
          input.installable !== undefined &&
          installable !== input.installable
        ) {
          continue;
        }
        const score = scoreMatch(query, [
          [skill.name, 12],
          [skill.id, 10],
          [skill.title ?? "", 8],
          [skill.summary ?? "", 4],
          [skill.description, 3],
        ]);
        if (score === 0) continue;
        scored.push({
          score: score + 1,
          kind: "generic",
          id: skill.id,
          name: skill.name,
          ...(skill.title ? { title: skill.title } : {}),
          description: skill.description,
          type: skill.type,
          status: skill.status,
          ...(skill.namedMaxLevel ? { level: skill.namedMaxLevel } : {}),
          ...(skill.overallTrustGrade
            ? { overallTrustGrade: skill.overallTrustGrade }
            : {}),
          evidenceCount: skill.evidence.length,
          installable,
        });
      }
    }

    if (kinds.has("named")) {
      for (const skill of namedSkills) {
        const resolvedType =
          skill.type ??
          (skill.genericSkillRef
            ? genericTypes.get(skill.genericSkillRef)
            : undefined);
        if (
          allowedTypes &&
          (!resolvedType || !allowedTypes.has(normalize(resolvedType)))
        ) {
          continue;
        }
        if (
          allowedContributors &&
          !allowedContributors.has(normalize(skill.contributor))
        ) {
          continue;
        }
        if (
          input.minStars !== undefined &&
          starCount(skill.level) < input.minStars
        ) {
          continue;
        }
        if (
          input.minTrustMagnitude !== undefined &&
          (skill.trustMagnitude ?? -1) < input.minTrustMagnitude
        ) {
          continue;
        }
        const installable = isInstallable(skill);
        if (
          input.installable !== undefined &&
          installable !== input.installable
        ) {
          continue;
        }
        const score = scoreMatch(query, [
          [skill.name, 12],
          [skill.id, 10],
          [skill.title ?? "", 10],
          [skill.catalogRef ?? "", 8],
          [skill.genericSkillRef ?? "", 8],
          [skill.tags.join(" "), 6],
          [skill.description, 3],
        ]);
        if (score === 0) continue;
        scored.push({
          score,
          kind: "named",
          id: skill.id,
          name: skill.name,
          ...(skill.title ? { title: skill.title } : {}),
          description: skill.description,
          ...(resolvedType ? { type: resolvedType } : {}),
          status: skill.status,
          ...(skill.genericSkillRef
            ? { genericSkillRef: skill.genericSkillRef }
            : {}),
          ...(skill.invocation ? { invocation: skill.invocation } : {}),
          contributor: skill.contributor,
          ...(skill.level === undefined ? {} : { level: skill.level }),
          ...(skill.trustMagnitude === undefined
            ? {}
            : { trustMagnitude: skill.trustMagnitude }),
          ...(skill.overallTrustGrade
            ? { overallTrustGrade: skill.overallTrustGrade }
            : {}),
          ...(skill.trust === undefined ? {} : { trust: skill.trust }),
          evidenceCount: skill.evidence.length,
          installable,
          ...sourceUrlOf(skill),
        });
      }
    }

    const limit = Math.min(
      Math.max(input.limit ?? DEFAULT_LIMIT, 1),
      MAX_LIMIT,
    );
    const results = scored
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.kind.localeCompare(right.kind) ||
          left.name.localeCompare(right.name),
      )
      .slice(0, limit)
      .map(({ score: _score, ...result }) => result);

    const found = new Set(results.map((result) => result.id));
    return { query, results, meta: this.#metadata(snapshot, namedSkills.filter((skill) => found.has(skill.id))) };
  }

  async inspect(identifier: string): Promise<InspectResult> {
    const normalizedIdentifier = identifier.trim();
    const snapshot = await this.#source.load();
    const generic = snapshot.generic.skills.find(
      (skill) => skill.id === normalizedIdentifier,
    );

    if (generic) {
      const implementations = flattenNamed(snapshot).filter((skill) => skill.genericSkillRef === generic.id);
      const namedImplementations = implementations
        .map(toNamedSummary)
        .sort(
          (left, right) =>
            (right.trustMagnitude ?? -1) - (left.trustMagnitude ?? -1) ||
            left.name.localeCompare(right.name),
        );
      return {
        skill: {
          kind: "generic",
          ...generic,
          namedImplementations,
        },
        meta: this.#metadata(snapshot, implementations),
      };
    }

    const named = flattenNamed(snapshot).find(
      (skill) =>
        skill.id === normalizedIdentifier ||
        skill.catalogRef === normalizedIdentifier,
    );
    if (named) {
      const genericSkill = snapshot.generic.skills.find(
        (skill) => skill.id === named.genericSkillRef,
      );
      return {
        skill: {
          kind: "named",
          ...named,
          links: Object.fromEntries(Object.entries(named.links).filter(([, link]) => !isTooLong(link))),
          ...(genericSkill
            ? {
                genericSkill: {
                  id: genericSkill.id,
                  name: genericSkill.name,
                  type: genericSkill.type,
                  status: genericSkill.status,
                },
              }
            : {}),
        },
        meta: this.#metadata(snapshot, [named]),
      };
    }

    throw new Error(`Gaia skill not found: ${normalizedIdentifier}`);
  }

  async status(): Promise<StatusResult> {
    const snapshot = await this.#source.load();
    return {
      counts: {
        genericSkills: snapshot.generic.skills.length,
        namedSkills: flattenNamed(snapshot).length,
      },
      tools: ["summon"],
      bondedCapabilities: false,
      missingCapabilities: [
        "bonded-local-context",
        "workspace-analysis",
        "progression-paths",
      ],
      ...this.#metadata(snapshot),
    };
  }

  /** Full pool of Named Skills, for callers (summon) that rank on raw fields. */
  async namedSkills(): Promise<NamedSkill[]> {
    const snapshot = await this.#source.load();
    return flattenNamed(snapshot);
  }

  #metadata(snapshot: GaiaRegistrySnapshot, shown: readonly NamedSkill[] = []): ResultMetadata {
    const sourceKind = snapshot.source.kind ?? "unknown";
    const generatedTimes = [
      Date.parse(snapshot.generic.generatedAt),
      Date.parse(snapshot.named.generatedAt),
    ].filter(Number.isFinite);
    const oldestGeneratedAt =
      generatedTimes.length > 0 ? Math.min(...generatedTimes) : undefined;
    const now = this.#now().getTime();
    const stale =
      generatedTimes.length !== 2 ||
      oldestGeneratedAt === undefined ||
      now - oldestGeneratedAt > this.#maxDataAgeMs;
    const dataAgeSeconds =
      oldestGeneratedAt === undefined
        ? null
        : Math.max(0, Math.floor((now - oldestGeneratedAt) / 1_000));
    const upstreamDeclaresContractVersion =
      sourceKind === "fleet" ||
      [
        snapshot.generic.contractVersion ?? snapshot.generic.schemaVersion,
        snapshot.named.contractVersion ?? snapshot.named.schemaVersion,
      ].every((version) => version === TREE_CONTRACT_VERSION);
    const warnings: string[] = [];
    if (sourceKind === "fleet") {
      warnings.push(
        "Collection-only GitHub fleet: the agent query routes flat SKILL.md entries by relevance; no generic map or tree trust ordering is active.",
      );
    } else if (sourceKind === "unknown") {
      warnings.push(
        "Source kind is unknown; Tree-scoped installability evidence is not applied.",
      );
    } else if (!upstreamDeclaresContractVersion) {
      warnings.push(
        `Gaia's public projections do not both advertise a contract version. Compatibility is being enforced by the ${TREE_CONTRACT_VERSION} shape adapter; verify the source URLs before stateful follow-up work.`,
      );
    }
    for (const { id } of shown.filter((skill) => Object.values(skill.links).some(isTooLong))) {
      warnings.push(`A link of '${id}' is left out: ${LINK_TOO_LONG}.`);
    }
    if (snapshot.source.legacy) {
      warnings.push(
        "TREE_URL + TREE_NAMED_URL compatibility is deprecated; configure one SKILL_SOURCE root URL.",
      );
    }
    if (stale) {
      warnings.push(
        dataAgeSeconds === null
          ? "One or more Gaia projection timestamps are invalid. Regenerate the public projections or restore a valid generatedAt value."
          : `Gaia projection data is ${dataAgeSeconds} seconds old, beyond the ${Math.floor(this.#maxDataAgeMs / 1_000)}-second freshness window. Check the Gaia build pipeline or retry after regeneration.`,
      );
    }

    return {
      serverVersion: this.#serverVersion,
      mode: "registry",
      sourceKind,
      routingMode:
        sourceKind === "fleet"
          ? "collection-only"
          : "generic-map+collection",
      contractVersion: TREE_CONTRACT_VERSION,
      supportedContractVersions: [TREE_CONTRACT_VERSION],
      upstreamDeclaresContractVersion,
      freshness: stale ? "stale" : "fresh",
      dataAgeSeconds,
      genericGeneratedAt: snapshot.generic.generatedAt,
      namedGeneratedAt: snapshot.named.generatedAt,
      fetchedAt: snapshot.source.fetchedAt,
      sources: {
        generic: snapshot.source.genericUrl,
        named: snapshot.source.namedUrl,
      },
      compatibility: {
        mcpSdk: "@modelcontextprotocol/sdk@1.32.0",
        mcpProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
        gaiaPublicData: [TREE_CONTRACT_VERSION],
        gaiaCli: "none",
        node: ">=22.14.0",
        transports: ["stdio"],
      },
      warnings,
    };
  }
}

function flattenNamed(snapshot: GaiaRegistrySnapshot): NamedSkill[] {
  return flattenNamedSkills(snapshot.named);
}

function toNamedSummary(skill: NamedSkill): NamedSkillSummary {
  return {
    id: skill.id,
    name: skill.name,
    ...(skill.title ? { title: skill.title } : {}),
    contributor: skill.contributor,
    ...(skill.level === undefined ? {} : { level: skill.level }),
    description: skill.description,
    ...(skill.catalogRef ? { catalogRef: skill.catalogRef } : {}),
    ...(skill.invocation ? { invocation: skill.invocation } : {}),
    ...(skill.trustMagnitude === undefined
      ? {}
      : { trustMagnitude: skill.trustMagnitude }),
    ...(skill.overallTrustGrade
      ? { overallTrustGrade: skill.overallTrustGrade }
      : {}),
    ...(skill.trust === undefined ? {} : { trust: skill.trust }),
    ...sourceUrlOf(skill),
  };
}

/** A link summon refuses for its length is not shown either. */
function isTooLong(link: unknown): boolean {
  return typeof link === "string" && link.length > LINK_LIMIT;
}

function sourceUrlOf({ links: { github } }: NamedSkill): { sourceUrl?: string } {
  return typeof github === "string" && !isTooLong(github) ? { sourceUrl: github } : {};
}

export function starCount(level: string | undefined): number {
  if (!level) return -1;
  const match = /^(\d)★/.exec(level);
  return match?.[1] === undefined ? -1 : Number(match[1]);
}

/**
 * Whether summon can deliver this skill at all. A suite root carries no
 * `links.github` of its own — its components do (gaia-skill-tree CONTRIBUTING
 * §12) — so gating candidates on `isInstallable` alone dropped all 20 suites
 * in the corpus from every result, silently. Payload-level installability is
 * still `isInstallable`; this is the ranking gate.
 */
export function isSummonable(skill: NamedSkill): boolean {
  // The registry-only guard is an explicit registry refusal, not a URL-shape
  // inference. Once scoped upstream evidence is present, unknown remains
  // summonable; only a verified not-materializable result withholds.
  if (skill.installable === false) return false;
  if (skill.installability !== undefined) {
    return skill.installability.applicability !== "verified" ||
      skill.installability.state !== "not-materializable";
  }
  return isInstallable(skill) || (skill.suiteComponents?.length ?? 0) > 0;
}

/** Legacy link-shape helper used by the compatibility search/baseline surface. */
export function isInstallable(skill: NamedSkill): boolean {
  if (skill.links.installable === false) return false;
  return (
    typeof skill.links.github === "string" &&
    !isTooLong(skill.links.github) &&
    /(?:\/SKILL\.md(?:$|[?#])|raw\.githubusercontent\.com)/i.test(
      skill.links.github,
    )
  );
}

// `normalize` and `scoreMatch` live in `skill-zero` so the benchmark scores the
// SAME function the product runs (packages/core/src/retrieval/lexical.ts). A
// second copy here would drift, and the baseline number would stop meaning
// anything. Re-exported because callers across this package import them here.
export { normalize, scoreMatch };
