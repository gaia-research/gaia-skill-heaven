// Parity pin for the Tree-owned `gaia.skill-index/v2` contract.
//
// gaia-skill-tree publishes `docs/graph/arbor/skill-index.json` under the
// closed contract `registry/arbor/contracts/skill-index.schema.json`. This repo
// reads that artifact (`assertSkillIndex`, ledger D-065) but never imports Tree
// code (D6). So the contract BYTES are vendored here and pinned by sha256, and
// the reader is checked against them, so that neither side can drift silently.
//
// Pinned upstream: gaia-research/gaia-skill-tree
//   contract last changed in f184118b22e5a7fb612da4c2c9b70f13b277ba70
//   captured at branch infra/arbor-ultra-126-retrieval-index @ 3183b2cf027cbb50ac08a22d142ed906cf06c85c
//   (gaia-skill-tree PR #2490; ratified by founder decision A1, 2026-11-23)
//
// A Tree-side change to the contract MUST update this pin in the same
// coordinated change: re-vendor the bytes into
// `fixtures/arbor/skill-index/skill-index.schema.json`, update the constants
// below, and make `src/retrieval/schema.ts` agree with the new contract.
// Never edit the vendored file by hand.
//
// `fixtures/arbor/skill-index/sample.json` is four documents copied verbatim
// from the Tree artifact at the same commit (header copied verbatim; the stats
// counts recounted for the four; avgFieldLen carried over, since the contract
// constrains only its shape).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { INDEX_FIELDS, SKILL_INDEX_SCHEMA, SkillIndexError, assertSkillIndex } from "../src/retrieval/schema.js";

const TREE_SKILL_INDEX_CONTRACT_SHA256 =
  "0d79f82acb469fb544518c2cc9c3a7ea1dcc84264d53dd357902a0ad14ba5eba";
const TREE_SKILL_INDEX_CONTRACT_COMMIT = "f184118b22e5a7fb612da4c2c9b70f13b277ba70";

const here = dirname(fileURLToPath(import.meta.url));
const pinDir = join(here, "fixtures", "arbor", "skill-index");
const contractPath = join(pinDir, "skill-index.schema.json");

type Json = any;
const contract = JSON.parse(readFileSync(contractPath, "utf8")) as Json;
const sample = (): Json => JSON.parse(readFileSync(join(pinDir, "sample.json"), "utf8"));

// ---------------------------------------------------------------------------
// A minimal draft-07 interpreter covering exactly the keywords the pinned
// contract uses. An unknown keyword throws, so a Tree contract that starts
// using one cannot pass here unchecked.
// ---------------------------------------------------------------------------

const ANNOTATIONS = new Set(["$schema", "$id", "title", "description"]);

function resolve(ref: string): Json {
  const match = /^#\/definitions\/([A-Za-z0-9]+)$/u.exec(ref);
  if (!match) throw new Error(`unsupported $ref ${ref}`);
  const target = contract.definitions[match[1]!];
  if (!target) throw new Error(`dangling $ref ${ref}`);
  return target;
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  return actual === type || (type === "number" && actual === "integer");
}

function errors(schema: Json, value: unknown, at = "$"): string[] {
  const out: string[] = [];
  for (const [keyword, arg] of Object.entries(schema as Record<string, Json>)) {
    if (ANNOTATIONS.has(keyword) || keyword === "definitions") continue;
    switch (keyword) {
      case "$ref":
        out.push(...errors(resolve(arg), value, at));
        break;
      case "type": {
        const types = Array.isArray(arg) ? arg : [arg];
        if (!types.some((type: string) => matchesType(value, type))) out.push(`${at}: not ${types.join("|")}`);
        break;
      }
      case "const":
        if (JSON.stringify(value) !== JSON.stringify(arg)) out.push(`${at}: not const ${JSON.stringify(arg)}`);
        break;
      case "enum":
        if (!arg.some((option: unknown) => JSON.stringify(option) === JSON.stringify(value))) {
          out.push(`${at}: not in enum`);
        }
        break;
      case "pattern":
        if (typeof value === "string" && !new RegExp(arg, "u").test(value)) out.push(`${at}: pattern ${arg}`);
        break;
      case "format":
        if (typeof value !== "string") break;
        if (arg === "date-time" && !Number.isFinite(Date.parse(value))) out.push(`${at}: not date-time`);
        else if (arg === "uri" && !URL.canParse(value)) out.push(`${at}: not uri`);
        else if (arg !== "date-time" && arg !== "uri") throw new Error(`unsupported format ${arg}`);
        break;
      case "minLength":
        if (typeof value === "string" && value.length < arg) out.push(`${at}: shorter than ${arg}`);
        break;
      case "maxLength":
        if (typeof value === "string" && value.length > arg) out.push(`${at}: longer than ${arg}`);
        break;
      case "minimum":
        if (typeof value === "number" && value < arg) out.push(`${at}: below ${arg}`);
        break;
      case "minItems":
        if (Array.isArray(value) && value.length < arg) out.push(`${at}: fewer than ${arg} items`);
        break;
      case "maxItems":
        if (Array.isArray(value) && value.length > arg) out.push(`${at}: more than ${arg} items`);
        break;
      case "items":
        if (Array.isArray(value)) value.forEach((item, i) => out.push(...errors(arg, item, `${at}[${i}]`)));
        break;
      case "required":
        if (typeOf(value) === "object") {
          for (const key of arg as string[]) {
            if (!(key in (value as object))) out.push(`${at}: missing ${key}`);
          }
        }
        break;
      case "properties":
        if (typeOf(value) === "object") {
          for (const [key, sub] of Object.entries(arg as Record<string, Json>)) {
            if (key in (value as object)) out.push(...errors(sub, (value as Json)[key], `${at}.${key}`));
          }
        }
        break;
      case "additionalProperties":
        if (arg !== false) throw new Error("only additionalProperties: false is supported");
        if (typeOf(value) === "object") {
          for (const key of Object.keys(value as object)) {
            if (!(key in (schema.properties ?? {}))) out.push(`${at}: unknown field ${key}`);
          }
        }
        break;
      case "if": {
        const branch = errors(arg, value, at).length === 0 ? schema.then : schema.else;
        if (branch) out.push(...errors(branch, value, at));
        break;
      }
      case "then":
      case "else":
        break;
      default:
        throw new Error(`unsupported keyword ${keyword} at ${at}`);
    }
  }
  return out;
}

const contractErrors = (value: unknown): string[] => errors(contract, value);

/**
 * Fields the contract requires that the reader deliberately treats as
 * optional, with the reason. The reader also reads indexes Skill Heaven built
 * itself before the Tree published one; every Tree artifact carries these.
 * Any other contract-required field the reader stops requiring fails below.
 */
const READER_LENIENT: Record<string, string> = {
  "$.sourceRevision": "legacy Skill Heaven-built indexes predate the field",
};

/** Consumer-owned fields the reader accepts that the Tree contract excludes. */
const CONSUMER_ONLY = {
  stats: ["floor", "floorCalibration"],
  skill: ["invocation", "installability"],
};

describe("Tree gaia.skill-index/v2 contract pin", () => {
  it("vendors the exact contract bytes the Tree ratified", () => {
    const digest = createHash("sha256").update(readFileSync(contractPath)).digest("hex");
    expect(digest).toBe(TREE_SKILL_INDEX_CONTRACT_SHA256);
    expect(TREE_SKILL_INDEX_CONTRACT_COMMIT).toMatch(/^[a-f0-9]{40}$/u);
  });

  it("the reader accepts exactly the contract's schema id", () => {
    expect(contract.$id).toBe(SKILL_INDEX_SCHEMA);
    expect(contract.properties.schema.const).toBe(SKILL_INDEX_SCHEMA);
  });

  it("the reader's ranked fields are the contract's avgFieldLen fields, in wire order", () => {
    expect(contract.definitions.stats.properties.avgFieldLen.required).toEqual([...INDEX_FIELDS]);
  });

  it("the sample conforms to both the contract and the reader", () => {
    expect(contractErrors(sample())).toEqual([]);
    expect(() => assertSkillIndex(sample())).not.toThrow();
  });

  it("every field the contract requires, the reader requires too", () => {
    const scopes: Array<[string, (index: Json) => Json, string[]]> = [
      ["$", (index) => index, contract.required],
      ["$.stats", (index) => index.stats, contract.definitions.stats.required],
      [
        "$.stats.avgFieldLen",
        (index) => index.stats.avgFieldLen,
        contract.definitions.stats.properties.avgFieldLen.required,
      ],
      ["$.docs[0]", (index) => index.docs[0], contract.definitions.skill.required],
      ["$.docs[0].retrieval", (index) => index.docs[0].retrieval, contract.definitions.retrieval.required],
    ];
    const lenient: string[] = [];
    for (const [scope, pick, required] of scopes) {
      expect(required.length).toBeGreaterThan(0);
      for (const field of required) {
        const index = sample();
        delete pick(index)[field];
        const path = `${scope}.${field}`;
        expect(contractErrors(index), path).not.toEqual([]);
        try {
          assertSkillIndex(index);
          lenient.push(path);
        } catch (error) {
          expect(error, path).toBeInstanceOf(SkillIndexError);
        }
      }
    }
    expect(lenient.sort()).toEqual(Object.keys(READER_LENIENT).sort());
  });

  it("consumer-owned fields stay out of the Tree contract, and the reader does not require them", () => {
    const statsProps = Object.keys(contract.definitions.stats.properties);
    const skillProps = Object.keys(contract.definitions.skill.properties);
    for (const field of CONSUMER_ONLY.stats) expect(statsProps).not.toContain(field);
    for (const field of CONSUMER_ONLY.skill) expect(skillProps).not.toContain(field);

    // The Tree artifact carries no floor (D-065): the closed contract rejects
    // one, and the reader accepts the artifact without it.
    const withFloor = sample();
    withFloor.stats.floor = 0.5;
    expect(contractErrors(withFloor)).toContain("$.stats: unknown field floor");
    expect(sample().stats).not.toHaveProperty("floor");
    expect(() => assertSkillIndex(sample())).not.toThrow();
  });

  it("both sides reject a different schema version", () => {
    const other = sample();
    other.schema = "gaia.skill-index/v1";
    expect(contractErrors(other)).not.toEqual([]);
    expect(() => assertSkillIndex(other)).toThrow(SkillIndexError);
  });
});
