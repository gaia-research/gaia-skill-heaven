// #419: a client that has listed the tools holds every reply against the tool's output schema, errors too, and shows
// its own complaint in place of a reply that does not fit. The clients in all tests here list the tools first
// (test/mcp-list-tools-first.ts), so the errors that other tests get, of a campaign's gate or a lost session, are checked there.
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { createSkillSummonMcpServer, GaiaDataError, GaiaService, InMemoryGaiaRegistrySource } from "../src/index.js";
import { summonOutputSchema } from "../src/mcp/server.js";
import type { SummonOutcome } from "../src/summon/summon.js";
import { ZERO_CUT_REFUSAL } from "../src/zero-cut.js";
import { errorFields } from "./error-fields.js";

type Wire = z.input<typeof summonOutputSchema>;
type Json<Value> = unknown extends Value ? Value
  : Value extends readonly (infer Item)[] ? Json<Item>[]
  : Value extends object ? { -readonly [Key in keyof Value]: Json<Value[Key]> } : Value;
type Listed<Schema> = unknown extends Schema ? Schema : NonNullable<Schema>;
/** The fields of `Value`, at any depth, that `Schema` does not list. The schema that clients get allows no others. */
type Unlisted<Value, Schema> = unknown extends Schema ? never
  : Value extends readonly (infer Item)[] ? (Schema extends readonly (infer Of)[] ? Unlisted<Item, Of> : never)
  : Value extends object ? { [Key in keyof Value & string]-?: Key extends keyof Schema ? Unlisted<Value[Key], Listed<Schema[Key]>> : Key }[keyof Value & string]
  : never;
// Checked by `npm run typecheck`: whatever a summon finds, delivers, skips or saves, its result fits the schema.
const fits: Json<SummonOutcome> extends Wire ? true : false = true;
const nothingUnlisted: [Unlisted<SummonOutcome, Wire>] extends [never] ? true : false = true;

const skill = (id: string, more: object = {}) => ({
  id, name: id.split("/")[1]!, contributor: "example", genericSkillRef: "testing", status: "named", description: "Runs automated tests.",
  catalogRef: id.replace("/", "-"), tags: [], links: { github: `https://github.com/${id}/blob/main/SKILL.md` }, evidence: [], installable: false, ...more,
});
const documents = {
  generic: { generatedAt: "2026-07-16T00:00:00Z", skills: [{
    id: "testing", name: "Testing", type: "basic", description: "Runs test suites.", prerequisites: [], derivatives: [], evidence: [], status: "active",
  }] },
  named: { generatedAt: "2026-07-16", buckets: { testing: [
    skill("example/health"),
    skill("example/ready", { installable: undefined }),
    skill("example/kit", { description: "A kit for gardens.", links: {}, installable: undefined, suiteComponents: ["example/health", "example/absent"] }),
  ] } },
} as unknown as ConstructorParameters<typeof InMemoryGaiaRegistrySource>[0];

const service = new GaiaService(new InMemoryGaiaRegistrySource(documents));
const closing: (() => Promise<void>)[] = [];
let temporary: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "output-schema-"));
  for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, temporary);
});
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function connect(options: Partial<Parameters<typeof createSkillSummonMcpServer>[0]> = {}): Promise<Client> {
  const server = createSkillSummonMcpServer({ service, ...options });
  const client = new Client({ name: "output-schema-test", version: "1.0.0" });
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  await server.connect(theirs);
  await client.connect(ours);
  closing.push(() => client.close(), () => server.close());
  await client.listTools();
  return client;
}
const call = async (client: Client, args: Record<string, unknown>, name = "summon") =>
  (await client.callTool({ name, arguments: args })) as CallToolResult;
const text = (result: CallToolResult) => result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");

describe("an error of summon reaches a client that knows the output schema", () => {
  const thrown = (error: unknown) => () => void vi.spyOn(service, "skillIndex").mockRejectedValue(error);
  type Case = { before?: () => unknown; args?: Record<string, unknown>; options?: Parameters<typeof connect>[0]; says: string | RegExp; fields?: object };
  const cases: Record<string, Case> = {
    "an empty query": { args: { query: " " }, says: "Summon query must not be empty.", fields: { name: "Error", retryable: false } },
    "a catalog that cannot be read": { before: thrown(new GaiaDataError("the catalog is away")), says: "the catalog is away", fields: { name: "GaiaDataError", retryable: true } },
    "an error of another kind": { before: thrown(new TypeError("odd")), says: "odd", fields: { name: "TypeError", retryable: false } },
    "something thrown that is no error": { before: thrown("only words"), says: "only words", fields: { name: "Error", retryable: false } },
    "a source that is not there": { args: { query: "tests", source: path.join(tmpdir(), "no-such-folder") }, says: "no-such-folder", fields: { name: "GaiaDataError" } },
    "the zero cut": { options: { zeroCut: "all" }, says: ZERO_CUT_REFUSAL, fields: { name: "ZeroCutError" } },
    "a session that is no session folder": { before: () => vi.stubEnv("SKILL_SUMMON_SESSION", path.join(tmpdir(), "elsewhere")), says: "not a disposable session directory", fields: { retryable: false } },
    "a temp folder that is gone": { before: () => rm(temporary, { recursive: true, maxRetries: 5, retryDelay: 100 }), says: "is not there, so no session can be started", fields: { retryable: false } },
    // The SDK's own errors have no fields.
    "arguments of a wrong form": { args: { query: "tests", limit: 0 }, says: "Input validation error" },
  };

  it.each(Object.entries(cases))("%s", async (_name, { before, args = { query: "tests" }, options, says, fields }) => {
    const client = await connect(options);
    await before?.();
    const result = await call(client, args);
    expect(result.isError).toBe(true);
    expect(text(result)).toContain(says);
    expect(result).not.toHaveProperty("structuredContent");
    if (fields) expect(errorFields(result).error).toMatchObject({ ...fields, message: expect.stringContaining(String(says)) });
  });
});

describe("a success fits the output schema", () => {
  it("for every kind of result", async () => {
    expect([fits, nothingUnlisted]).toEqual([true, true]);
    const client = await connect();
    const structured = async (args: Record<string, unknown>) => {
      const result = await call(client, { surface: "any", ...args });
      expect(result.isError, text(result)).toBeFalsy();
      return result.structuredContent as unknown as SummonOutcome;
    };
    expect((await structured({ query: "example/ready", preview: true })).previewed).not.toHaveLength(0);
    expect((await structured({ query: "zxqv blorp quux" })).noMatch).not.toBeNull();
    expect((await structured({ query: "example/health" })).filtered).toHaveLength(1);
    expect((await structured({ query: "example/kit" })).suites).toHaveLength(1);
  });

  it("also with what happened to the session", async () => {
    const client = await connect();
    const first = (await call(client, { query: "automated tests", preview: true })).structuredContent!;
    await rm(String(first.sessionRoot), { recursive: true, maxRetries: 5, retryDelay: 100 });
    const { structuredContent } = await call(client, { query: "automated tests", preview: true });
    expect(structuredContent).toMatchObject({ sessionNote: expect.any(String), sessionReplacement: structuredContent!.sessionRoot });
  });
});

it("every tool that has an output schema is one of those checked here", async () => {
  const { tools } = await (await connect()).listTools();
  expect(tools.filter((tool) => tool.outputSchema).map((tool) => tool.name)).toEqual(["summon"]);
  // The rest says its errors in its own fields, which nothing holds against a schema.
  const failed = await call(await connect(), { op: "step" }, "campaign");
  expect(failed).toMatchObject({ isError: true, structuredContent: { ok: false } });
});
