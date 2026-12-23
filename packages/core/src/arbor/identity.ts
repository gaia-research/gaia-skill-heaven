// The canonical Arbor identity: what this runtime can PROVE about a candidate
// before it asks Arbor anything.
//
// Arbor binds every record to `{id, contentSha256}` of a skill's canonical Tree
// file. The retrieval index carries the id and nothing else, so a consumer with
// only the index can never prove a candidate is the subject a record describes.
//
// Founder ruling H1 (2026-12-03): the Gaia Skill Tree PUBLISHES that identity
// under its own versioned schema, `gaia.arbor-identity/v1`, at
// `/graph/arbor/identity.json`, built in the same step as the retrieval index.
// Skill Heaven CONSUMES it on every read path and keeps no competing identity of
// its own: nothing here derives a pin from registry bytes, and the retired
// Heaven-built schema (`skill-heaven.arbor-identity-context/v1`) is read as an
// incompatible artifact, not as a second source.
//
// The rules that make a consumed identity honest, and that the loader enforces:
//
//   * The pin is bound to the CANDIDATE'S OWN corpus revision. The Tree stamps
//     the identity with the same `sourceRevision` as the index it was built
//     beside. A hash from a different revision describes different bytes, so
//     when the corpus revision and the identity revision disagree the runtime
//     supplies no pin at all (the identity is STALE for that corpus).
//   * The canonical source route must match too. An id is mutable upstream and
//     is not, on its own, a source.
//   * Every failure — missing, malformed, stale, incompatible — is a form of
//     unknown (SPEC INV-4). None of them grants a lane, and none of them implies
//     a restriction was enforced.

import { createHash } from "node:crypto";

export const ARBOR_IDENTITY_SCHEMA = "gaia.arbor-identity/v1" as const;

/** The retired Heaven-built schema. Recognized only to name it in a disclosure. */
export const RETIRED_HEAVEN_IDENTITY_SCHEMA = "skill-heaven.arbor-identity-context/v1" as const;

/** Where the Tree publishes the identity, relative to the site root. */
export const ARBOR_IDENTITY_URL_PATH = "/graph/arbor/identity.json" as const;

/** Where the identity lives in a Tree checkout. */
export const ARBOR_IDENTITY_TREE_PATH = "docs/graph/arbor/identity.json" as const;

/** Canonical Tree corpus URL stamped on `gaia.arbor-identity/v1`. */
export const ARBOR_IDENTITY_CORPUS = "https://gaiaskilltree.com" as const;

/** Canonical Tree derivation string stamped on `gaia.arbor-identity/v1`. */
export const ARBOR_IDENTITY_DERIVATION =
  "contentSha256 = sha256 of the bytes of registry/named/<id>.md at sourceRevision" as const;

export type ArborIdentityEntry = {
  /** sha256 of the exact canonical Tree file bytes at `sourceRevision`. */
  contentSha256: string;
  /** The canonical path the digest was taken from, for audit. */
  canonicalPath: string;
  /** The canonical route at `sourceRevision`; null records explicit source absence. */
  sourceUrl: string | null;
  /**
   * The Tree's `gaia.arbor-behavioral-identity/v1` digest of the same bytes,
   * when published. Lets a consumer recognise an Arbor record pinned at bytes
   * that differ only in non-behavioral fields. Absent on older publications.
   */
  behavioralSha256?: string | null;
};

/** `gaia.arbor-identity/v1`, exactly as the Tree publishes it. */
export type ArborIdentityContext = {
  schema: typeof ARBOR_IDENTITY_SCHEMA;
  /** Equals the retrieval index `sourceRevision` of the same Tree build. */
  sourceRevision: string;
  /** `sha256:` digest of the canonical serialization of `skills`. */
  sourceDigest: string;
  generatedAt: string;
  /** The corpus the pins describe (the Tree site origin). */
  corpus: string;
  /** How each `contentSha256` was obtained, in the publisher's words. */
  derivation: string;
  counts: { skills: number };
  skills: Record<string, ArborIdentityEntry>;
};

/**
 * Every state an identity read can end in. Only `loaded` can supply a pin, and
 * only for a corpus at its own revision; a loaded identity joined against a
 * corpus at another revision is reported `stale`.
 */
export type ArborIdentityState =
  /** A conforming identity was read. */
  | "loaded"
  /** No identity was published or present (404, absent file). */
  | "missing"
  /** Bytes were present but unparseable, or did not conform to the schema. */
  | "malformed"
  /** It does not describe the corpus or publication it is joined against. */
  | "stale"
  /** An unknown schema id, a different major version, or the retired Heaven schema. */
  | "incompatible";

export class ArborIdentityError extends Error {
  override readonly name = "ArborIdentityError";
  readonly kind: "malformed" | "incompatible";
  constructor(message: string, kind: "malformed" | "incompatible") {
    super(message);
    this.kind = kind;
  }
}

export type ArborIdentityParse =
  | { ok: true; context: ArborIdentityContext }
  | { ok: false; state: "malformed" | "incompatible"; problem: string };

/**
 * Why a candidate carries no canonical pin. Every value is a form of unknown —
 * none of them denies anything about the skill.
 */
export type ArborIdentityMiss =
  /** No identity context is available to this runtime. */
  | "no-identity-context"
  /**
   * The identity was published at a different Tree revision than the corpus the
   * candidate came from. Borrowing the hash across revisions would be a guess.
   */
  | "revision-mismatch"
  /** The identity pins nothing for this id at that revision. */
  | "id-not-pinned"
  /** The candidate's source route is not the canonical one recorded for that id. */
  | "source-route-mismatch";

export type ArborIdentityResolution =
  | { pinned: true; contentSha256: string; entry: ArborIdentityEntry }
  | { pinned: false; miss: ArborIdentityMiss };

export type ArborIdentityQuery = {
  skillId: string;
  /** The candidate's own source link, as the retrieval corpus published it. */
  sourceUrl: string | null | undefined;
  /** The Tree revision the retrieval corpus was built from, when it publishes one. */
  corpusRevision: string | null;
};

/**
 * Resolve one candidate's canonical content pin.
 *
 * Deliberately strict and deliberately silent about everything else: it answers
 * only "which exact canonical bytes is this candidate", and a miss is always
 * unknown, never a judgement.
 */
export function resolveArborIdentity(
  context: ArborIdentityContext | null,
  query: ArborIdentityQuery,
): ArborIdentityResolution {
  if (context === null) return { pinned: false, miss: "no-identity-context" };
  // The central rule: the pin must come from the candidate's OWN revision.
  if (query.corpusRevision === null || query.corpusRevision !== context.sourceRevision) {
    return { pinned: false, miss: "revision-mismatch" };
  }
  const entry = Object.hasOwn(context.skills, query.skillId) ? context.skills[query.skillId] : undefined;
  if (entry === undefined) return { pinned: false, miss: "id-not-pinned" };
  if (query.sourceUrl === undefined || query.sourceUrl !== entry.sourceUrl) {
    return { pinned: false, miss: "source-route-mismatch" };
  }
  return { pinned: true, contentSha256: entry.contentSha256, entry };
}

/** One sentence for a disclosure surface. */
export function describeArborIdentityMiss(miss: ArborIdentityMiss): string {
  switch (miss) {
    case "no-identity-context":
      return "this runtime holds no usable Tree-published identity (gaia.arbor-identity/v1), so no content pin could be proven";
    case "revision-mismatch":
      return "the Tree-published identity is stale for this corpus: it was published at a different Tree revision, and a hash from another revision describes other bytes, so none was used";
    case "id-not-pinned":
      return "missing subject: the Tree-published identity has no entry for this id at the corpus revision (no canonical named file there), so it pins no content for it";
    case "source-route-mismatch":
      return "this candidate's source route is not the canonical route recorded for that id, so a matching id would not prove the same skill";
  }
}

/** One sentence per identity state, for a publication-level disclosure. */
export function describeArborIdentityState(state: ArborIdentityState): string {
  switch (state) {
    case "loaded":
      return "the Tree-published identity was read";
    case "missing":
      return "no Tree-published identity (gaia.arbor-identity/v1) is available on this read path, so no candidate's content pin could be proven";
    case "malformed":
      return "an identity was found but is unparseable or does not conform to gaia.arbor-identity/v1, so it was not used";
    case "stale":
      return "the Tree-published identity does not describe this corpus or publication (another Tree revision, or different content pins), so its pins were not used";
    case "incompatible":
      return "an identity was found under a schema this build does not read, so it was not used";
  }
}

const SKILL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const REVISION = /^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64})$/u;
const GENERATED_AT_UTC_MIDNIGHT = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T00:00:00\.000Z$/u;
const SKILLS_DIGEST = /^(?:sha256:)?([a-f0-9]{64})$/u;
const HEX64 = /^[a-f0-9]{64}$/u;
const ROOT_KEYS = new Set([
  "schema",
  "sourceRevision",
  "sourceDigest",
  "generatedAt",
  "corpus",
  "derivation",
  "counts",
  "skills",
]);
const COUNTS_KEYS = new Set(["skills"]);
const SKILL_ENTRY_KEYS = new Set(["contentSha256", "behavioralSha256", "canonicalPath", "sourceUrl"]);

function isUtcMidnightTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = GENERATED_AT_UTC_MIDNIGHT.exec(value);
  if (!match) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

/** Parse already-decoded JSON. Never throws. */
export function parseArborIdentity(
  value: unknown,
  label = "Arbor identity",
): ArborIdentityParse {
  try {
    assertArborIdentityContext(value, label);
    return { ok: true, context: value };
  } catch (error) {
    if (error instanceof ArborIdentityError) {
      return { ok: false, state: error.kind, problem: error.message };
    }
    return { ok: false, state: "malformed", problem: String(error) };
  }
}

/** Parse raw bytes. Unparseable JSON is `malformed`. Never throws. */
export function parseArborIdentityBytes(
  bytes: Uint8Array | string,
  label = "Arbor identity",
): ArborIdentityParse {
  const text = typeof bytes === "string" ? bytes : Buffer.from(bytes).toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      state: "malformed",
      problem: `${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return parseArborIdentity(value, label);
}

/**
 * The digest the Tree stamps as `sourceDigest`: sha256 of the sorted-key,
 * compact, ASCII-escaped JSON of `skills` (Python `json.dumps(..., sort_keys=True,
 * separators=(",", ":"), ensure_ascii=True)`).
 */
export function arborIdentitySkillsDigest(skills: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(skills), "utf8").digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  // Per UTF-16 unit, no `u` flag: astral characters escape as surrogate pairs,
  // as Python's ensure_ascii does (which escapes DEL, 0x7f, too).
  return JSON.stringify(sortKeys(value)).replace(
    /[^\x00-\x7e]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/** Structural validation of a decoded identity. Throws `ArborIdentityError`. */
export function assertArborIdentityContext(
  value: unknown,
  label = "Arbor identity",
): asserts value is ArborIdentityContext {
  const malformed = (message: string): never => {
    throw new ArborIdentityError(message, "malformed");
  };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    malformed(`${label} must be a JSON object.`);
  }
  const record = value as Record<string, unknown>;
  if (typeof record.schema !== "string" || record.schema.length === 0) {
    malformed(`${label} names no schema.`);
  }
  if (record.schema !== ARBOR_IDENTITY_SCHEMA) {
    const schema = record.schema as string;
    const major = /^gaia\.arbor-identity\/v(\d+)(?:\.\d+)*$/u.exec(schema)?.[1];
    throw new ArborIdentityError(
      schema === RETIRED_HEAVEN_IDENTITY_SCHEMA
        ? `${label} uses the retired Skill Heaven-built schema ${schema}; this build reads only the Tree-published ${ARBOR_IDENTITY_SCHEMA}.`
        : major !== undefined && major !== "1"
          ? `${label} is ${schema}, major version ${major}; this build reads ${ARBOR_IDENTITY_SCHEMA}.`
          : `${label} advertises schema ${schema}, which this build does not read; it reads ${ARBOR_IDENTITY_SCHEMA}.`,
      "incompatible",
    );
  }
  for (const key of Object.keys(record)) {
    if (!ROOT_KEYS.has(key)) {
      malformed(`${label} carries unknown field '${key}'.`);
    }
  }
  if (typeof record.sourceRevision !== "string" || !REVISION.test(record.sourceRevision)) {
    malformed(`${label}.sourceRevision must be a 40-character commit id or sha256:<64-hex> source revision.`);
  }
  if (!isUtcMidnightTimestamp(record.generatedAt)) {
    malformed(`${label}.generatedAt must be a UTC-midnight ISO-8601 timestamp (YYYY-MM-DDT00:00:00.000Z).`);
  }
  if (record.corpus !== ARBOR_IDENTITY_CORPUS) {
    malformed(`${label}.corpus must be '${ARBOR_IDENTITY_CORPUS}'.`);
  }
  if (record.derivation !== ARBOR_IDENTITY_DERIVATION) {
    malformed(`${label}.derivation must be '${ARBOR_IDENTITY_DERIVATION}'.`);
  }
  if (typeof record.sourceDigest !== "string" || !SKILLS_DIGEST.test(record.sourceDigest)) {
    malformed(`${label}.sourceDigest must be a sha256 digest.`);
  }
  if (!record.skills || typeof record.skills !== "object" || Array.isArray(record.skills)) {
    malformed(`${label}.skills must be an object.`);
  }
  const skills = record.skills as Record<string, unknown>;
  for (const [id, entry] of Object.entries(skills)) {
    if (!SKILL_ID.test(id) || id.split("/").some((part) => part === "." || part === "..")) {
      malformed(`${label}.skills has an id '${id}' that is not <owner>/<slug>.`);
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      malformed(`${label}.skills['${id}'] must be an object.`);
    }
    const fields = entry as Record<string, unknown>;
    for (const key of Object.keys(fields)) {
      if (!SKILL_ENTRY_KEYS.has(key)) {
        malformed(`${label}.skills['${id}'] carries unknown field '${key}'.`);
      }
    }
    if (typeof fields.contentSha256 !== "string" || !HEX64.test(fields.contentSha256)) {
      malformed(`${label}.skills['${id}'].contentSha256 must be a sha256 digest.`);
    }
    const expectedPath = `registry/named/${id}.md`;
    if (fields.canonicalPath !== expectedPath) {
      malformed(`${label}.skills['${id}'].canonicalPath must equal '${expectedPath}'.`);
    }
    if (!Object.hasOwn(fields, "sourceUrl")) {
      malformed(`${label}.skills['${id}'].sourceUrl is required (a URL or explicit null).`);
    }
    if (fields.sourceUrl !== null && (typeof fields.sourceUrl !== "string" || fields.sourceUrl.length === 0)) {
      malformed(`${label}.skills['${id}'].sourceUrl must be a non-empty string or explicit null.`);
    }
    if (Object.hasOwn(fields, "behavioralSha256") && fields.behavioralSha256 !== null &&
        (typeof fields.behavioralSha256 !== "string" || !HEX64.test(fields.behavioralSha256))) {
      malformed(`${label}.skills['${id}'].behavioralSha256 must be a sha256 digest or null.`);
    }
  }
  const counts = record.counts as Record<string, unknown> | undefined;
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) {
    malformed(`${label}.counts must be an object.`);
  }
  for (const key of Object.keys(counts!)) {
    if (!COUNTS_KEYS.has(key)) {
      malformed(`${label}.counts carries unknown field '${key}'.`);
    }
  }
  if (typeof counts!.skills !== "number" || !Number.isSafeInteger(counts!.skills) || counts!.skills < 1) {
    malformed(`${label}.counts.skills must be a positive integer.`);
  }
  const listed = Object.keys(skills).length;
  if (listed < 1) {
    malformed(`${label}.skills must name at least one skill.`);
  }
  if ((counts as { skills: number }).skills !== listed) {
    malformed(`${label}.counts.skills is ${(counts as { skills: number }).skills}, but ${listed} skill(s) are listed.`);
  }
  // The digest is the publisher's own receipt for the pins. Bytes that disagree
  // with it are not the identity the Tree published.
  const claimed = SKILLS_DIGEST.exec(record.sourceDigest as string)![1];
  const actual = arborIdentitySkillsDigest(skills).slice("sha256:".length);
  if (claimed !== actual) {
    malformed(`${label}.sourceDigest does not match its skills (sha256:${actual}); the pins are not the ones the Tree stamped.`);
  }
}
