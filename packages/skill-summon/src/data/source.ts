import type {
  GaiaRegistryDocuments,
  GaiaRegistrySnapshot,
} from "../domain/types.js";
import { TREE_CONTRACT_VERSION } from "../domain/types.js";
import { displayUrl, displayUrlText } from "./safe-url.js";
import { genericRegistrySchema, jsonProblem, namedRegistrySchema, validationSummary } from "./schemas.js";

export const DEFAULT_GENERIC_REGISTRY_URL =
  "https://gaiaskilltree.com/graph/gaia.json";
export const DEFAULT_NAMED_REGISTRY_URL =
  "https://gaiaskilltree.com/graph/named/index.json";

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1_000;

export function resolveConfiguredRegistryUrl(
  value: string | undefined,
  fallback: string,
): string {
  const configured = value?.trim();
  if (!configured || /^\$\{[^}]+\}$/.test(configured)) return fallback;
  return configured;
}

export class GaiaDataError extends Error {
  override readonly name = "GaiaDataError";
}

export interface GaiaRegistrySource {
  load(): Promise<GaiaRegistrySnapshot>;
}

export type HttpGaiaRegistrySourceOptions = {
  genericUrl?: string;
  namedUrl?: string;
  rootUrl?: string;
  legacy?: boolean;
  fetchFn?: typeof fetch;
  now?: () => Date;
  cacheTtlMs?: number;
};

export class HttpGaiaRegistrySource implements GaiaRegistrySource {
  readonly #genericUrl: string;
  readonly #namedUrl: string;
  readonly #rootUrl?: string;
  readonly #legacy: boolean;
  readonly #fetchFn: typeof fetch;
  readonly #now: () => Date;
  readonly #cacheTtlMs: number;
  #cache?: { snapshot: GaiaRegistrySnapshot; expiresAt: number };

  constructor(options: HttpGaiaRegistrySourceOptions = {}) {
    this.#genericUrl = options.genericUrl ?? DEFAULT_GENERIC_REGISTRY_URL;
    this.#namedUrl = options.namedUrl ?? DEFAULT_NAMED_REGISTRY_URL;
    this.#rootUrl = options.rootUrl;
    this.#legacy = options.legacy ?? false;
    this.#fetchFn = options.fetchFn ?? fetch;
    this.#now = options.now ?? (() => new Date());
    this.#cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  }

  async load(): Promise<GaiaRegistrySnapshot> {
    const now = this.#now();
    if (this.#cache && this.#cache.expiresAt > now.getTime()) {
      return this.#cache.snapshot;
    }

    const [genericJson, namedJson] = await Promise.all([
      this.#fetchJson(this.#genericUrl),
      this.#fetchJson(this.#namedUrl),
    ]);
    assertSupportedContract(genericJson, this.#genericUrl);
    assertSupportedContract(namedJson, this.#namedUrl);
    const generic = genericRegistrySchema.safeParse(genericJson);
    if (!generic.success) {
      throw new GaiaDataError(
        `Generic Gaia projection at ${displayUrl(this.#genericUrl)} is incomplete or incompatible with ${TREE_CONTRACT_VERSION}. Restore/regenerate the projection, then retry. Validation: ${validationSummary(generic.error)}`,
      );
    }
    const named = namedRegistrySchema.safeParse(namedJson);
    if (!named.success) {
      throw new GaiaDataError(
        `Named Gaia projection at ${displayUrl(this.#namedUrl)} is incomplete or incompatible with ${TREE_CONTRACT_VERSION}. Restore/regenerate the projection, then retry. Validation: ${validationSummary(named.error)}`,
      );
    }
    if (generic.data.skills.length === 0) {
      throw new GaiaDataError(
        `Generic Gaia projection at ${displayUrl(this.#genericUrl)} contains no skills. Restore/regenerate the projection, then retry.`,
      );
    }
    const genericIds = new Set(generic.data.skills.map((skill) => skill.id));
    const namedSkills = [
      ...Object.values(named.data.buckets).flat(),
      ...(named.data.awaitingClassification ?? []),
    ];
    if (namedSkills.length === 0) {
      throw new GaiaDataError(
        `Named Gaia projection at ${displayUrl(this.#namedUrl)} contains no Named Skills. Restore/regenerate the projection, then retry.`,
      );
    }
    const orphanedNamedSkills = namedSkills.filter(
      (skill) =>
        skill.genericSkillRef !== undefined &&
        !genericIds.has(skill.genericSkillRef),
    );
    if (orphanedNamedSkills.length > 0) {
      const examples = orphanedNamedSkills
        .slice(0, 3)
        .map((skill) => `${skill.id} -> ${skill.genericSkillRef}`)
        .join(", ");
      throw new GaiaDataError(
        `Named Gaia projection is inconsistent with the generic projection: ${orphanedNamedSkills.length} Named Skill references a missing generic skill (${examples}). Regenerate both projections from the same Gaia build, then retry.`,
      );
    }

    const snapshot: GaiaRegistrySnapshot = {
      generic: generic.data,
      named: {
        ...named.data,
        buckets: Object.fromEntries(
          Object.entries(named.data.buckets).map(([bucket, skills]) => [
            bucket,
            skills.map((skill) => ({ ...skill, origin: "tree" as const })),
          ]),
        ),
        ...(named.data.awaitingClassification
          ? {
              awaitingClassification: named.data.awaitingClassification.map((skill) => ({
                ...skill,
                origin: "tree" as const,
              })),
            }
          : {}),
      },
      source: {
        kind: "tree",
        ...(this.#rootUrl ? { rootUrl: this.#rootUrl } : {}),
        ...(this.#legacy ? { legacy: true } : {}),
        genericUrl: displayUrl(this.#genericUrl),
        namedUrl: displayUrl(this.#namedUrl),
        fetchedAt: now.toISOString(),
      },
    };
    this.#cache = {
      snapshot,
      expiresAt: now.getTime() + this.#cacheTtlMs,
    };
    return snapshot;
  }

  async #fetchJson(url: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.#fetchFn(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new GaiaDataError(
        `Could not fetch Gaia projection ${displayUrl(url)}: ${displayUrlText(errorMessage(error), url)}`,
      );
    }
    if (!response.ok) {
      throw new GaiaDataError(
        `Could not fetch Gaia projection ${displayUrl(url)}: HTTP ${response.status}`,
      );
    }
    try {
      return await response.json();
    } catch (error) {
      throw new GaiaDataError(
        `Gaia projection ${displayUrl(url)} is not valid JSON: ${jsonProblem(error)}`,
      );
    }
  }
}

export class InMemoryGaiaRegistrySource implements GaiaRegistrySource {
  readonly #documents: GaiaRegistryDocuments;

  constructor(documents: GaiaRegistryDocuments) {
    this.#documents = structuredClone(documents);
  }

  async load(): Promise<GaiaRegistrySnapshot> {
    return {
      ...structuredClone(this.#documents),
      source: {
        kind: "tree",
        genericUrl: "memory://gaia/generic",
        namedUrl: "memory://gaia/named",
        fetchedAt: new Date().toISOString(),
      },
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertSupportedContract(value: unknown, url: string): void {
  if (typeof value !== "object" || value === null) return;
  const document = value as Record<string, unknown>;
  const advertised = document.contractVersion ?? document.schemaVersion;
  if (advertised === undefined) return;
  if (advertised !== TREE_CONTRACT_VERSION) {
    throw new GaiaDataError(
      `Gaia projection ${displayUrl(url)} advertises unsupported contract ${String(advertised)}. This server supports ${TREE_CONTRACT_VERSION}; install a compatible skill-summon version or restore a supported projection.`,
    );
  }
}
