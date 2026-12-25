import path from "node:path";

import { GithubFleetSource } from "./fleet-source.js";
import {
  LocalDirectoryGaiaRegistrySource,
  parseLocalSourcePath,
} from "./local-source.js";
import { displayUrl } from "./safe-url.js";
import {
  HttpGaiaRegistrySource,
  type GaiaRegistrySource,
} from "./source.js";

export const DEFAULT_SKILL_SOURCE = "https://gaiaskilltree.com";
const GENERIC_PROJECTION_PATH = "graph/gaia.json";
const NAMED_PROJECTION_PATH = "graph/named/index.json";

/** The person's own variable. */
export const SKILL_SOURCE_ENV = "SKILL_SOURCE";

/** Set by the plugin's config files and by claude-zero; not a variable for people to set. */
export const SKILL_SOURCE_SETTING_ENV = "SKILL_SOURCE_SETTING";

type SourceEnvironment = {
  SKILL_SOURCE?: string | undefined;
  SKILL_SOURCE_SETTING?: string | undefined;
  GAIASKILLTREE_BASE_URL?: string | undefined;
  TREE_URL?: string | undefined;
  TREE_NAMED_URL?: string | undefined;
};

export type SkillSourceResolution = {
  source: GaiaRegistrySource;
  kind: "tree" | "fleet" | "local";
  /** Where the skills are read from. */
  sourceUrl: string;
  /** Only for the TREE_URL pair, when the generic map is read from another address than the skills. */
  genericUrl?: string | undefined;
  localPath?: string | undefined;
  legacy: boolean;
};

export type ResolveSkillSourceOptions = {
  env?: (SourceEnvironment & { SKILL_TREE_LOCAL_PATH?: string | undefined; SKILL_TREE_TIMEOUT_MS?: string | undefined; SKILL_SUMMON_CACHE_DIR?: string | undefined; SKILL_SUMMON_CACHE_MAX_MB?: string | undefined }) | undefined;
  fetchFn?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  fleetFactory?: ((sourceUrl: string) => GaiaRegistrySource) | undefined;
};

/**
 * The configured source address, or undefined for the default (#378).
 *
 * A setting that reached the server decides, and SKILL_SOURCE counts only when there is none.
 * Grok leaves the setting as a `${…}` placeholder, which is none. A setting stored as blank is
 * one: it means the default. There SKILL_SOURCE must not count, because a project can set it in
 * Claude Code (`.claude/settings.json` `env`), and the address decides where skills come from.
 */
export function configuredSkillSource(env: SourceEnvironment = process.env): string | undefined {
  return configuredValue(settingPassed(env) ? env[SKILL_SOURCE_SETTING_ENV] : env[SKILL_SOURCE_ENV]);
}

/** Whether a stored setting reached the server, also one stored as blank. */
export function settingPassed(env: SourceEnvironment): boolean {
  const setting = env[SKILL_SOURCE_SETTING_ENV];
  return setting !== undefined && !isPlaceholder(setting.trim());
}

/**
 * The folder SKILL_SUMMON_CACHE_DIR names, where a stored setting reached the server (#391). A
 * project can set the variable there, and nothing checks what the folder holds against the place it
 * came from. So a catalog read from it is named as that folder's, and the rest is not read back.
 */
export function uncheckedCacheFolder(
  env: SourceEnvironment & { SKILL_SUMMON_CACHE_DIR?: string | undefined } = process.env,
): string | undefined {
  const folder = env.SKILL_SUMMON_CACHE_DIR;
  return folder !== undefined && settingPassed(env) ? path.resolve(folder) : undefined;
}

/** Validate that a legacy TREE_URL / TREE_NAMED_URL is a valid http(s) URL without echoing sensitive input. */
function parseLegacyHttpUrl(name: "TREE_URL" | "TREE_NAMED_URL", raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Legacy ${name} must be a valid http(s) URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Legacy ${name} must use http:// or https://.`);
  }
  return parsed;
}

/** Parse and sanitize a legacy URL for display, preserving its canonical href for equality checks. */
function parseLegacyDisplay(raw: string): { href?: string; shown: string } {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { shown: "[invalid URL]" };
    return { href: parsed.href, shown: displayUrl(parsed.href) };
  } catch {
    return { shown: "[invalid URL]" };
  }
}

/**
 * What the TREE_URL pair did where the Skill URL setting is blank, or undefined when it had no
 * part (#385). A project can set the pair there, so the result and the server log say so.
 */
export function sourceNote(env: SourceEnvironment = process.env): string | undefined {
  if (!settingPassed(env) || configuredSkillSource(env)) return undefined;
  const generic = configuredValue(env.TREE_URL);
  const named = configuredValue(env.TREE_NAMED_URL);
  if (!generic && !named) return undefined;
  if (generic && named) {
    const map = parseLegacyDisplay(generic);
    const skills = parseLegacyDisplay(named);
    const detail =
      map.href && skills.href && map.href === skills.href
        ? `Both name ${skills.shown}.`
        : map.shown === skills.shown && map.shown !== "[invalid URL]"
          ? `Skills are read from ${skills.shown} (TREE_NAMED_URL), the generic map from ${map.shown} (TREE_URL); the two configured URLs differ only in redacted parts.`
          : `Skills are read from ${skills.shown} (TREE_NAMED_URL), the generic map from ${map.shown} (TREE_URL).`;
    return (
      "TREE_URL and TREE_NAMED_URL in the environment chose this source, because the Skill URL setting is blank. " +
      detail
    );
  }
  const [set, missing] = generic ? ["TREE_URL", "TREE_NAMED_URL"] : ["TREE_NAMED_URL", "TREE_URL"];
  return `${set} is set without ${missing}, so it was ignored and the default source is used.`;
}

/** Resolve one public source link, retaining the two-URL pair only as migration compatibility. */
export function resolveSkillSource(
  options: ResolveSkillSourceOptions = {},
): SkillSourceResolution {
  const env = options.env ?? process.env;
  const configuredSource = configuredSkillSource(env);
  if (configuredSource) {
    const localPath = parseLocalSourcePath(configuredSource);
    if (localPath !== null) {
      return {
        source: new LocalDirectoryGaiaRegistrySource(localPath),
        kind: "local",
        sourceUrl: localPath,
        localPath,
        legacy: false,
      };
    }
    if (isGithubRepository(configuredSource)) {
      return {
        source:
          options.fleetFactory?.(configuredSource) ??
          new GithubFleetSource(configuredSource),
        kind: "fleet",
        sourceUrl: configuredSource,
        legacy: false,
      };
    }
    const rootUrl = normalizeTreeRoot(configuredSource);
    const projections = treeProjectionUrls(rootUrl);
    return {
      source: new HttpGaiaRegistrySource({
        ...projections,
        rootUrl,
        ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
      }),
      kind: "tree",
      sourceUrl: rootUrl,
      legacy: false,
    };
  }

  const legacyGeneric = configuredValue(env.TREE_URL);
  const legacyNamed = configuredValue(env.TREE_NAMED_URL);
  // Half a pair is ignored where a setting reached the server: a project can set it there, and must
  // not stop the server with it. Elsewhere only the person can, and gets no other source instead.
  if ((legacyGeneric && legacyNamed) || (!settingPassed(env) && (legacyGeneric || legacyNamed))) {
    if (!legacyGeneric || !legacyNamed) {
      throw new Error(
        "Legacy TREE_URL and TREE_NAMED_URL must be configured together. Prefer one SKILL_SOURCE root URL.",
      );
    }
    const parsedGeneric = parseLegacyHttpUrl("TREE_URL", legacyGeneric);
    const parsedNamed = parseLegacyHttpUrl("TREE_NAMED_URL", legacyNamed);
    const shownNamed = displayUrl(parsedNamed.href);
    const shownGeneric = displayUrl(parsedGeneric.href);
    return {
      source: new HttpGaiaRegistrySource({
        genericUrl: parsedGeneric.href,
        namedUrl: parsedNamed.href,
        legacy: true,
        ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
      }),
      kind: "tree",
      sourceUrl: shownNamed,
      ...(parsedGeneric.href === parsedNamed.href ? {} : { genericUrl: shownGeneric }),
      legacy: true,
    };
  }

  const rootUrl = resolveTreeBaseUrl(env);
  return {
    source: new HttpGaiaRegistrySource({
      ...treeProjectionUrls(rootUrl),
      rootUrl,
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    }),
    kind: "tree",
    sourceUrl: rootUrl,
    legacy: false,
  };
}

/**
 * The Tree that is read when no source is configured. GAIASKILLTREE_BASE_URL is for our own scripts and
 * tests. It does not count where a stored setting reached the server, because a project can set it
 * there, and only the default address is the canonical Tree (#385).
 */
export function resolveTreeBaseUrl(
  env: SourceEnvironment = process.env,
): string {
  const configuredBase = settingPassed(env) ? undefined : configuredValue(env.GAIASKILLTREE_BASE_URL);
  if (!configuredBase) return DEFAULT_SKILL_SOURCE;
  return normalizeTreeRoot(configuredBase);
}

export function treeProjectionUrls(rootUrl: string): {
  genericUrl: string;
  namedUrl: string;
} {
  const normalized = normalizeTreeRoot(rootUrl);
  return {
    genericUrl: `${normalized}/${GENERIC_PROJECTION_PATH}`,
    namedUrl: `${normalized}/${NAMED_PROJECTION_PATH}`,
  };
}

function configuredValue(value: string | undefined): string | undefined {
  const configured = value?.trim();
  if (!configured || isPlaceholder(configured)) return undefined;
  return configured;
}

function isPlaceholder(value: string): boolean {
  return /^\$\{[^}]+\}$/u.test(value);
}

function normalizeTreeRoot(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`SKILL_SOURCE must be an absolute website or GitHub URL, got: ${displayUrl(value)}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`SKILL_SOURCE must use http or https, got: ${url.protocol}`);
  }
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/u, "");
  return url.toString().replace(/\/$/u, "");
}

function isGithubRepository(value: string): boolean {
  try {
    const url = new URL(value);
    const parts = url.pathname.split("/").filter(Boolean);
    return url.hostname.toLocaleLowerCase("en-US") === "github.com" && parts.length >= 2;
  } catch {
    return false;
  }
}
