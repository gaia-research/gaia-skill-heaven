import { createHash } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  assertArborIdentityContext,
  assertSkillIndex,
  buildSkillIndex,
  sha256,
  unavailableArborPublication,
  type ArborIdentityContext,
  type ArborIdentityEntry,
  type ArborPublication,
  type ProjectionSkill,
  type SkillIndex,
} from "skill-zero";

import type { GaiaRegistrySnapshot, NamedSkill } from "../domain/types.js";
import type { ArborIdentityLoad } from "./arbor-identity-source.js";
import { readArborPublicationDir } from "./arbor-source.js";
import { readConfinedFile } from "./confined-file.js";
import {
  MAX_DISCOVERY_DEPTH,
  MAX_DISCOVERED_SKILLS,
  MAX_SKILL_MD_BYTES,
  SKIP_DIRECTORIES,
  readSkillFrontmatter,
  readVerifiedSkillFrontmatter,
  slug,
  words,
} from "./fleet-source.js";
import { namedRegistrySchema } from "./schemas.js";
import { GaiaDataError, type GaiaRegistrySource } from "./source.js";

export type LocalSourceResolution =
  | {
      kind: "local-tree";
      source: string;
      treeRoot: string;
      index: SkillIndex;
      canonicalTree: true;
    }
  | {
      kind: "local-repo";
      source: string;
      localRepoRoot: string;
      index: SkillIndex;
      localSkillPaths: ReadonlyMap<string, string>;
      localFrontmatter: ReadonlyMap<string, Record<string, unknown>>;
      canonicalTree: false;
    };

/**
 * Resolve a local filesystem path or `file://` URL to an absolute path.
 * Returns `null` for `http://`, `https://`, and `owner/repo` shorthand.
 */
export function parseLocalSourcePath(
  value: string,
  cwd: string = process.cwd(),
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith("file:")) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new GaiaDataError(`Invalid file:// source URL: ${value}`);
    }
    if (url.protocol !== "file:") {
      throw new GaiaDataError(`Unsupported file:// source URL: ${value}`);
    }
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") {
      throw new GaiaDataError(`Remote host is not allowed in file:// source: ${value}`);
    }
    if (url.search || url.hash) {
      throw new GaiaDataError(`file:// source must not include query or fragment: ${value}`);
    }
    return fileURLToPath(url);
  }

  if (
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("~/") ||
    trimmed.includes("\\") ||
    /^[A-Za-z]:[\\/]/u.test(trimmed)
  ) {
    const expanded = trimmed.startsWith("~/")
      ? path.join(homedir(), trimmed.slice(2))
      : trimmed;
    return path.resolve(cwd, expanded);
  }

  return null;
}

/**
 * Load a local directory as either a canon Tree checkout
 * (`docs/graph/arbor/skill-index.json` preferred, fallback `docs/graph/named/index.json`)
 * or a local skill repository (`SKILL.md` discovery with symlink rejection).
 */
export async function loadLocalSource(
  rawPath: string,
  options: { now?: () => Date; cwd?: string } = {},
): Promise<LocalSourceResolution> {
  const resolvedRoot =
    parseLocalSourcePath(rawPath, options.cwd) ??
    path.resolve(options.cwd ?? process.cwd(), rawPath.trim());
  const now = options.now ?? (() => new Date());

  let rootStat;
  try {
    rootStat = await lstat(resolvedRoot);
  } catch (error) {
    throw new GaiaDataError(
      `Local skill source does not exist (${resolvedRoot}): ${errorMessage(error)}`,
    );
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new GaiaDataError(
      `Local skill source must be a real directory (symlinks are refused): ${resolvedRoot}`,
    );
  }

  // 1a. Local Tree checkout: preferred `docs/graph/arbor/skill-index.json`.
  const treeIndexPath = path.join(
    resolvedRoot,
    "docs",
    "graph",
    "arbor",
    "skill-index.json",
  );
  if (await pathExistsOrSymlink(treeIndexPath)) {
    let raw: Buffer;
    try {
      raw = await readConfinedFile(resolvedRoot, treeIndexPath);
    } catch (error) {
      throw new GaiaDataError(
        `Could not read local Tree index at ${treeIndexPath}: ${errorMessage(error)}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString("utf8"));
    } catch (error) {
      throw new GaiaDataError(
        `Local Tree index at ${treeIndexPath} is not valid JSON: ${errorMessage(error)}`,
      );
    }
    assertSkillIndex(parsed);
    return {
      kind: "local-tree",
      source: resolvedRoot,
      treeRoot: resolvedRoot,
      index: parsed,
      canonicalTree: true,
    };
  }

  // 1b. Local Tree checkout fallback: `docs/graph/named/index.json` indexed in memory.
  const namedIndexPath = path.join(
    resolvedRoot,
    "docs",
    "graph",
    "named",
    "index.json",
  );
  if (await pathExistsOrSymlink(namedIndexPath)) {
    let raw: Buffer;
    try {
      raw = await readConfinedFile(resolvedRoot, namedIndexPath);
    } catch (error) {
      throw new GaiaDataError(
        `Could not read local Tree named projection at ${namedIndexPath}: ${errorMessage(error)}`,
      );
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.toString("utf8"));
    } catch (error) {
      throw new GaiaDataError(
        `Local Tree named projection at ${namedIndexPath} is not valid JSON: ${errorMessage(error)}`,
      );
    }
    const validated = namedRegistrySchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new GaiaDataError(
        `Local Tree named projection at ${namedIndexPath} is invalid: ${validated.error.message}`,
      );
    }
    const index = buildSkillIndex({
      projection: {
        generatedAt: validated.data.generatedAt,
        buckets: toProjectionBuckets(validated.data.buckets),
        ...(validated.data.awaitingClassification
          ? { awaitingClassification: validated.data.awaitingClassification.map(toProjectionSkill) }
          : {}),
      },
      source: resolvedRoot,
      sourceDigest: sha256(raw),
      builderVersion: "local-tree-named",
      generatedAt: validated.data.generatedAt ?? now().toISOString(),
      sourceWorkflow: "gaia-skill-tree/local-named",
    });
    return {
      kind: "local-tree",
      source: resolvedRoot,
      treeRoot: resolvedRoot,
      index,
      canonicalTree: true,
    };
  }

  // 2. Local skill repository (`SKILL.md` discovery, zero network).
  const discovered = await discoverLocalRepoSkills(resolvedRoot);
  if (discovered.length === 0) {
    throw new GaiaDataError(
      `Local skill source ${resolvedRoot} contains neither a Tree graph nor any SKILL.md files.`,
    );
  }

  const localSkillPaths = new Map<string, string>();
  const localFrontmatter = new Map<string, Record<string, unknown>>();
  const projectionSkills: ProjectionSkill[] = [];
  for (const item of discovered) {
    localSkillPaths.set(item.skill.id, item.skillDir);
    if (item.verifiedFrontmatter) {
      localFrontmatter.set(item.skill.id, item.verifiedFrontmatter);
    }
    projectionSkills.push(toProjectionSkill(item.skill));
  }

  const index = buildSkillIndex({
    projection: { buckets: { local: projectionSkills } },
    source: resolvedRoot,
    sourceDigest: sha256(JSON.stringify(projectionSkills)),
    builderVersion: "local-repo",
    generatedAt: now().toISOString(),
  });
  for (const doc of index.docs) {
    if (!doc.registryOnly && localSkillPaths.has(doc.id)) {
      doc.installable = true;
    }
  }

  return {
    kind: "local-repo",
    source: resolvedRoot,
    localRepoRoot: resolvedRoot,
    index,
    localSkillPaths,
    localFrontmatter,
    canonicalTree: false,
  };
}

/**
 * Load a local Tree checkout's Arbor publication and derive canonical content
 * pins from confined `registry/named/<id>.md` bound to the Tree's index revision.
 */
export async function loadLocalTreeArbor(
  treeRoot: string,
  index: SkillIndex,
  now: () => Date = () => new Date(),
): Promise<{ publication: ArborPublication; identity: ArborIdentityLoad }> {
  const arborDir = path.join(treeRoot, "docs", "graph", "arbor");
  let arborDirStat;
  try {
    arborDirStat = await lstat(arborDir);
  } catch {
    return {
      publication: unavailableArborPublication(),
      identity: { context: null, problem: null, sha256: null },
    };
  }
  if (arborDirStat.isSymbolicLink() || !arborDirStat.isDirectory()) {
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

  const publication = await readArborPublicationDir(arborDir);
  const revision = resolvePinRevision(index);
  if (!revision || publication.state !== "loaded") {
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
    const filePath = path.join(treeRoot, "registry", "named", parts[0]!, `${parts[1]!}.md`);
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
    upstream: "https://github.com/gaia-research/gaia-skill-tree",
    commit: revision,
    corpusSource: index.source,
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

/** `GaiaRegistrySource` adapter for `resolveSkillSource` / `GaiaService` callers on local paths. */
export class LocalDirectoryGaiaRegistrySource implements GaiaRegistrySource {
  readonly #path: string;
  readonly #now: () => Date;

  constructor(localPath: string, options: { now?: () => Date } = {}) {
    this.#path = localPath;
    this.#now = options.now ?? (() => new Date());
  }

  async load(): Promise<GaiaRegistrySnapshot> {
    const resolved = await loadLocalSource(this.#path, { now: this.#now });
    const skills: NamedSkill[] = resolved.index.docs.map((doc) => ({
      id: doc.id,
      name: doc.name,
      ...(doc.title ? { title: doc.title } : {}),
      contributor: doc.contributor,
      ...(doc.genericSkillRef ? { genericSkillRef: doc.genericSkillRef } : {}),
      ...(doc.invocation ? { invocation: doc.invocation } : {}),
      origin: resolved.kind === "local-tree" ? "tree" : "fleet",
      status: resolved.kind === "local-tree" ? "named" : "local",
      ...(doc.level ? { level: doc.level } : {}),
      description: doc.description,
      ...(doc.catalogRef ? { catalogRef: doc.catalogRef } : {}),
      tags: doc.tags,
      links: { ...doc.links },
      evidence: [],
      ...(doc.suiteComponents.length > 0 ? { suiteComponents: doc.suiteComponents } : {}),
      ...(doc.registryOnly ? { installable: false } : {}),
    }));
    const generatedAt = resolved.index.generatedAt;
    const url = pathToFileURL(resolved.source).href;
    return {
      generic: { generatedAt, skills: [] },
      named: { generatedAt, buckets: { local: skills } },
      source: {
        kind: resolved.kind === "local-tree" ? "tree" : "fleet",
        rootUrl: url,
        genericUrl: url,
        namedUrl: url,
        fetchedAt: this.#now().toISOString(),
      },
    };
  }
}

type DiscoveredLocalSkill = {
  skill: NamedSkill;
  skillDir: string;
  verifiedFrontmatter: Record<string, unknown> | undefined;
};

async function discoverLocalRepoSkills(
  repoRoot: string,
): Promise<DiscoveredLocalSkill[]> {
  const discovered: DiscoveredLocalSkill[] = [];
  const usedIds = new Set<string>();
  const contributor = slug(path.basename(repoRoot)) || "local";

  async function walk(directory: string, depth: number): Promise<void> {
    if (depth > MAX_DISCOVERY_DEPTH || discovered.length >= MAX_DISCOVERED_SKILLS) {
      return;
    }
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      if (entry.isSymbolicLink()) {
        throw new GaiaDataError(
          `Refusing symlink in local skill repository: ${path.join(directory, entry.name)}`,
        );
      }
    }

    const skillFile = entries.find((entry) => entry.name === "SKILL.md");
    if (skillFile) {
      if (!skillFile.isFile()) {
        throw new GaiaDataError(
          `Expected regular SKILL.md file in local skill repository: ${path.join(directory, skillFile.name)}`,
        );
      }
      const skillPath = path.join(directory, skillFile.name);
      const raw = await readConfinedFile(repoRoot, skillPath, {
        maxBytes: MAX_SKILL_MD_BYTES,
      });
      const sourceText = raw.toString("utf8");
      const legacyFrontmatter = readSkillFrontmatter(sourceText);
      const verifiedFrontmatter = readVerifiedSkillFrontmatter(sourceText);
      const relativeDirectory = path
        .relative(repoRoot, directory)
        .split(path.sep)
        .filter(Boolean)
        .join("/");
      const fallbackName = path.basename(directory);
      const name = legacyFrontmatter.name || fallbackName;
      const idPath = relativeDirectory || fallbackName;
      const baseSlug = slug(idPath);
      let id = `${contributor}/${baseSlug}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id}-${suffix}`)) suffix++;
        id = `${id}-${suffix}`;
      }
      usedIds.add(id);

      const humanLed = legacyFrontmatter["disable-model-invocation"] === "true";
      const rawInv = legacyFrontmatter.invocation;
      const invocation = humanLed
        ? "human"
        : rawInv === "human" || rawInv === "model" || rawInv === "any"
          ? rawInv
          : undefined;
      const skillMdPath = relativeDirectory ? `${relativeDirectory}/SKILL.md` : "SKILL.md";

      discovered.push({
        skillDir: directory,
        verifiedFrontmatter,
        skill: {
          id,
          name,
          contributor,
          ...(invocation ? { invocation } : {}),
          origin: "fleet",
          status: "local",
          description:
            legacyFrontmatter.description ||
            `Local skill from ${repoRoot} at ${skillMdPath}.`,
          ...(verifiedFrontmatter ? { frontmatter: verifiedFrontmatter } : {}),
          catalogRef: slug(name),
          tags: [...new Set([...words(name), ...words(relativeDirectory)])],
          links: {},
          evidence: [],
        },
      });
      return;
    }

    for (const entry of entries) {
      if (SKIP_DIRECTORIES.has(entry.name) || !entry.isDirectory()) continue;
      await walk(path.join(directory, entry.name), depth + 1);
      if (discovered.length >= MAX_DISCOVERED_SKILLS) break;
    }
  }

  await walk(repoRoot, 0);
  if (discovered.length >= MAX_DISCOVERED_SKILLS) {
    throw new GaiaDataError(
      `Local skill repository exceeds the ${MAX_DISCOVERED_SKILLS}-skill discovery limit.`,
    );
  }
  return discovered;
}

async function pathExistsOrSymlink(targetPath: string): Promise<boolean> {
  try {
    await lstat(targetPath);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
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

function toProjectionBuckets(
  buckets: Record<string, NamedSkill[]>,
): Record<string, ProjectionSkill[]> {
  const out: Record<string, ProjectionSkill[]> = {};
  for (const [key, skills] of Object.entries(buckets)) {
    out[key] = skills.map(toProjectionSkill);
  }
  return out;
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
