// Reading the Tree-published Arbor identity (`gaia.arbor-identity/v1`).
//
// Founder ruling H1 (2026-12-03): the Tree publishes the canonical identity and
// Skill Heaven consumes it; nothing in this package derives or maintains a pin
// of its own. Every read path classifies what it found the same way, through
// `classifyArborIdentityBytes`:
//
//   loaded        a conforming identity (its pins still have to match the
//                 corpus revision before any is used; see `stale` in summon)
//   missing       nothing was published or present (404, absent file)
//   malformed     unparseable, schema-invalid, or not the bytes its receipt names
//   incompatible  another schema id or major version, or the retired Heaven schema
//
// None of these throws, and none of them is a negative: a summon with no usable
// identity simply proves no content pin, and says so (SPEC INV-4, INV-8).
//
// The bundled copy (`plugins/skill-heaven/data/arbor-identity.json`) is a
// VERBATIM vendored copy of the Tree's published file. Its receipt sits beside
// it (`arbor-identity.provenance.json`) and names where the bytes came from and
// their sha256; bytes that do not match their receipt are not used.

import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseArborIdentityBytes,
  type ArborIdentityContext,
} from "skill-zero";

import { readConfinedFile } from "./confined-file.js";

/** Where the committed identity lives relative to the repository root. */
const IDENTITY_RELATIVE_PATH = join("plugins", "skill-heaven", "data", "arbor-identity.json");

export const VENDORED_IDENTITY_PROVENANCE_SCHEMA = "skill-heaven.vendored-arbor-identity/v1" as const;

/** The receipt for a vendored copy: where the bytes came from, and which bytes. */
export type VendoredIdentityProvenance = {
  schema: typeof VENDORED_IDENTITY_PROVENANCE_SCHEMA;
  /** The URL the bytes were copied from (a Tree site URL or a pinned GitHub blob). */
  sourceUrl: string;
  /** The Tree repository. */
  upstream: string;
  /** The Tree commit the file was read at, or null when copied from the live site. */
  commit: string | null;
  /** The file's path in the Tree. */
  path: string;
  /** The identity's own `sourceRevision`, restated so a reader can compare without parsing. */
  sourceRevision: string;
  /** sha256 of the exact vendored bytes. */
  sha256: string;
  capturedAt: string;
};

/** Load-level identity states. `stale` is relational and decided at join time. */
export type ArborIdentityLoadState = "loaded" | "missing" | "malformed" | "incompatible";

export type ArborIdentityLoad = {
  state: ArborIdentityLoadState;
  /** Present only when `state` is `loaded`. */
  context: ArborIdentityContext | null;
  /** Why an identity that was found could not be used, or why none was found. */
  problem: string | null;
  /** sha256 of the exact bytes read, so a surface can name what it consulted. */
  sha256: string | null;
  /** Where it was read from (a URL, a path, or the persisted cache). */
  location: string | null;
  /** The vendoring receipt, for the bundled copy, when present and verified. */
  provenance: VendoredIdentityProvenance | null;
};

/** No identity was published or present at `location`. */
export function missingIdentity(location: string | null, problem: string | null = null): ArborIdentityLoad {
  return { state: "missing", context: null, problem, sha256: null, location, provenance: null };
}

/** Classify raw identity bytes from any read path. Never throws. */
export function classifyArborIdentityBytes(
  bytes: Uint8Array | string,
  location: string | null,
  label = "Tree-published Arbor identity",
): ArborIdentityLoad {
  const digest = createHash("sha256").update(bytes).digest("hex");
  const parsed = parseArborIdentityBytes(bytes, label);
  return parsed.ok
    ? { state: "loaded", context: parsed.context, problem: null, sha256: digest, location, provenance: null }
    : { state: parsed.state, context: null, problem: parsed.problem, sha256: digest, location, provenance: null };
}

/**
 * What a live read learned about the identity, as the persisted cache stores it:
 * the raw bytes when fetched, or why there were none. An offline re-read then
 * discloses exactly the state the live read did, from the same bytes.
 */
export type CachedIdentityRecord =
  | { status: "fetched"; url: string; raw: string }
  | { status: "not-published"; url: string; httpStatus: number }
  | { status: "unreachable"; url: string };

/** Classify a cached or freshly fetched identity record. Never throws. */
export function identityFromRecord(record: CachedIdentityRecord): ArborIdentityLoad {
  switch (record.status) {
    case "fetched":
      return classifyArborIdentityBytes(record.raw, record.url);
    case "not-published":
      return missingIdentity(
        record.url,
        record.httpStatus === 404
          ? "the Tree does not publish an identity at this URL (404)"
          : `the identity request returned HTTP ${record.httpStatus}`,
      );
    case "unreachable":
      return missingIdentity(record.url, "the identity could not be fetched (network error or timeout)");
  }
}

let cached: Promise<ArborIdentityLoad> | undefined;

/** The bundled (vendored) identity, cached for the process. */
export function loadArborIdentityContext(): Promise<ArborIdentityLoad> {
  cached ??= readIdentityFromDisk();
  return cached;
}

/** Test seam — drops the process-level cache. */
export function resetArborIdentityCache(): void {
  cached = undefined;
}

/** The receipt's path for a vendored identity file. */
export function vendoredProvenancePath(identityPath: string): string {
  return join(dirname(identityPath), basename(identityPath).replace(/\.json$/u, "") + ".provenance.json");
}

/**
 * Read one explicit identity file, and verify it against its vendoring receipt
 * when one sits beside it. A file with no receipt is read and disclosed as
 * carrying none; a file whose bytes or revision disagree with its receipt is
 * `malformed` — they are not the bytes the receipt says were vendored.
 */
export async function readArborIdentityFile(path: string): Promise<ArborIdentityLoad> {
  const directory = dirname(path);
  let bytes: Buffer;
  try {
    bytes = await readConfinedFile(directory, path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return missingIdentity(path);
    return { ...missingIdentity(path, describe(error)), state: "malformed" };
  }
  const load = classifyArborIdentityBytes(bytes, path);

  let receiptBytes: Buffer | undefined;
  try {
    receiptBytes = await readConfinedFile(directory, vendoredProvenancePath(path));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      return reject(load, `the vendoring receipt could not be read: ${describe(error)}`);
    }
  }
  if (receiptBytes === undefined) return load;

  let receipt: unknown;
  try {
    receipt = JSON.parse(receiptBytes.toString("utf8"));
  } catch {
    return reject(load, "the vendoring receipt is not valid JSON");
  }
  const problem = checkReceipt(receipt, load);
  if (problem !== null) return reject(load, problem);
  return { ...load, provenance: receipt as VendoredIdentityProvenance };
}

function checkReceipt(value: unknown, load: ArborIdentityLoad): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "the vendoring receipt is not a JSON object";
  }
  const receipt = value as Record<string, unknown>;
  if (receipt.schema !== VENDORED_IDENTITY_PROVENANCE_SCHEMA) {
    return `the vendoring receipt is not ${VENDORED_IDENTITY_PROVENANCE_SCHEMA}`;
  }
  for (const key of ["sourceUrl", "upstream", "path", "sourceRevision", "capturedAt"]) {
    if (typeof receipt[key] !== "string" || (receipt[key] as string).length === 0) {
      return `the vendoring receipt's ${key} must be a non-empty string`;
    }
  }
  if (receipt.commit !== null && (typeof receipt.commit !== "string" || !/^[a-f0-9]{40}$/u.test(receipt.commit))) {
    return "the vendoring receipt's commit must be a 40-character commit id or null";
  }
  if (typeof receipt.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(receipt.sha256)) {
    return "the vendoring receipt's sha256 must be a sha256 digest";
  }
  if (receipt.sha256 !== load.sha256) {
    return `the vendored bytes hash to ${load.sha256}, but their receipt records ${receipt.sha256}`;
  }
  if (load.context !== null && receipt.sourceRevision !== load.context.sourceRevision) {
    return `the vendoring receipt names sourceRevision ${String(receipt.sourceRevision)}, the identity ${load.context.sourceRevision}`;
  }
  return null;
}

function reject(load: ArborIdentityLoad, problem: string): ArborIdentityLoad {
  return { ...load, state: "malformed", context: null, problem, provenance: null };
}

async function readIdentityFromDisk(): Promise<ArborIdentityLoad> {
  for (const candidate of candidatePaths()) {
    const load = await readArborIdentityFile(candidate);
    if (load.state !== "missing") return load;
  }
  return missingIdentity(null, "no bundled Tree-published identity is shipped with this build");
}

function candidatePaths(): string[] {
  const configured = process.env.ARBOR_IDENTITY_PATH?.trim();
  const here = dirname(fileURLToPath(import.meta.url));
  const paths = configured ? [configured] : [];

  // Bundled: plugins/skill-heaven/mcp/skill-summon.mjs -> ../data/arbor-identity.json
  paths.push(join(here, "..", "data", "arbor-identity.json"));

  let directory = here;
  for (let depth = 0; depth < 8; depth++) {
    paths.push(join(directory, IDENTITY_RELATIVE_PATH));
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return paths;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
