import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSkillSummonMcpServer, GaiaService, InMemoryGaiaRegistrySource } from "../src/index.js";
import { namedSession, openSession } from "../src/summon/session.js";
import { watchFolder } from "../src/summon/watch-folder.js";
import { loadUltra } from "../src/ultra/store.js";
import { errorFields } from "./error-fields.js";

const service = new GaiaService(new InMemoryGaiaRegistrySource({
  generic: { generatedAt: "2026-07-16T00:00:00Z", skills: [] },
  named: { generatedAt: "2026-07-16", buckets: {} },
}));
let parent: string;
let temporary: string;
let client: Client;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), "session-gone-"));
  temporary = path.join(parent, "temporary");
  await mkdir(temporary);
  for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, temporary);
  for (const name of ["SKILL_SUMMON_SESSION", "CLAUDE_CODE_SESSION_ID"]) vi.stubEnv(name, undefined);
  const [mine, its] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "session-gone-test", version: "1.0.0" });
  await Promise.all([createSkillSummonMcpServer({ service, elicit: async () => ({ action: "accept", content: { answer: "Approve" } }) }).connect(its), client.connect(mine)]);
});

afterEach(async () => {
  await client.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(parent, { recursive: true, force: true, maxRetries: 5 });
});

const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as CallToolResult;
const summon = (more: Record<string, unknown> = {}) => call("summon", { query: "anything", ...more });
const plan = () => call("campaign", {
  op: "plan", goal: "g", strategy: "s", acceptanceCommands: ["true"], recoverLimit: 1, reopenLimit: 1, sessionRetention: 1,
  phases: [{ name: "one", why: "w", rung: "low", queries: ["anything"], skills: [] }],
});
const sessions = async () => (await readdir(temporary)).filter((name) => name.startsWith("skill-summon-session-"));
const rootOf = (result: CallToolResult) => String(result.structuredContent?.sessionRoot);
const text = (result: CallToolResult) => result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
/** As `skill-summon close` and the cleanup do it: aside first, then away. */
async function remove(root: string): Promise<void> {
  await rename(root, `${root}-aside`);
  await rm(`${root}-aside`, { recursive: true, force: true, maxRetries: 5 });
}

// #414: every later summon failed until the harness started the server again.
describe("a session whose folder is removed", () => {
  it("between two calls is followed by one new session, and all calls at that moment say so", async () => {
    const old = rootOf(await summon());
    await remove(old);
    const results = await Promise.all(Array.from({ length: 8 }, () => summon()));
    const now = path.join(temporary, (await sessions())[0]!);
    expect(await sessions()).toHaveLength(1);
    for (const result of results) {
      expect(result.isError).toBeFalsy();
      expect(rootOf(result)).toBe(now);
      expect(result.structuredContent?.sessionNote).toContain(`The folder of the session is gone, with the files of the skills summoned into it: ${old}.`);
      expect(text(result)).toContain(`This server now uses the session in ${now}.`);
      expect(text(result)).not.toContain("campaign that was open");
    }
    const next = await summon();
    expect(rootOf(next)).toBe(now);
    expect(next.structuredContent).not.toHaveProperty("sessionNote");
  });

  it("by `skill-summon close` is followed by a new one when the server was only given it", async () => {
    const { root } = await openSession();
    const manifest = path.join(root, "session.json");
    await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), pid: 99_999_999 }));
    vi.stubEnv("SKILL_SUMMON_SESSION", root);
    expect(rootOf(await summon())).toBe(root);
    await (await namedSession())!.close({ unlessInUse: true });
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = await summon();
      expect(result.isError).toBeFalsy();
      expect(rootOf(result)).not.toBe(root);
    }
    expect(await sessions()).toHaveLength(1);
  });

  it("is followed by a new one, not by an older one of the same conversation", async () => {
    vi.stubEnv("CLAUDE_CODE_SESSION_ID", "a-conversation");
    const old = rootOf(await summon());
    const older = (await openSession()).root;
    const manifest = path.join(older, "session.json");
    await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), pid: 99_999_999 }));
    await remove(old);
    expect([old, older]).not.toContain(rootOf(await summon()));
  });

  it.each([["", false], [", also when its path is made again", true]])("during a call fails that call, which says why%s", async (_name, again) => {
    const old = rootOf(await summon());
    const skillIndex = service.skillIndex.bind(service);
    vi.spyOn(service, "skillIndex").mockImplementationOnce(async (...args) => {
      await remove(old);
      if (again) await mkdir(path.join(old, "cache"), { recursive: true });
      return skillIndex(...args);
    });
    const during = await summon();
    expect(during.isError).toBe(true);
    expect(text(during)).toMatch(/The folder of the session is gone.*It happened while this call ran, so its result is not given\. Call again\./su);
    expect(errorFields(during)).toMatchObject({ error: { name: "SessionLostError", retryable: true } });
    const next = await summon();
    expect(next.isError).toBeFalsy();
    expect(rootOf(next)).not.toBe(old);
    expect(next.structuredContent).not.toHaveProperty("sessionNote");
  });

  it("is still told when the new session cannot be made at first", async () => {
    const old = rootOf(await summon());
    await rename(temporary, `${temporary}-aside`);
    expect(text(await summon())).toBe(`The temp folder ${temporary} is not there, so no session can be started. Make that folder again, then call again.`);
    await mkdir(temporary);
    expect((await summon()).structuredContent?.sessionNote).toContain(old);
  });

  it("stops the first summons when a campaign was open, and says that it is gone", async () => {
    const old = rootOf(await summon());
    expect(text(await plan())).toContain("waiting for your approval");
    await remove(old);
    for (const result of await Promise.all([summon(), summon()])) {
      expect(result.isError).toBe(true);
      expect(text(result)).toMatch(/The campaign that was open is gone, .* Tell the person.* Nothing was summoned by this call\.$/u);
      expect(errorFields(result)).toMatchObject({ error: { retryable: false } });
    }
    expect((await summon()).isError).toBeFalsy();
    expect(text(await call("campaign", { op: "status" }))).toBe("Ultra · no campaign");
  });

  it.each([["folder", remove], ["record", (root: string) => rm(path.join(root, "campaign", "trace.jsonl"))]])("fails a call that runs while the %s of an open campaign goes, which counts as the stop", async (_what, lose) => {
    const old = rootOf(await summon());
    await plan();
    const skillIndex = service.skillIndex.bind(service);
    let gate: string | null = null;
    vi.spyOn(service, "skillIndex").mockImplementationOnce(async (...args) => {
      await lose(old);
      gate = (await loadUltra(old)).corrupted;
      return skillIndex(...args);
    });
    const during = await summon();
    // An open campaign without its record is not the same as none: the gate stays closed.
    expect(gate).not.toBeNull();
    expect(text(during)).toMatch(/The campaign that was open is gone, .* It happened while this call ran, so its result is not given\.$/u);
    expect(errorFields(during)).toMatchObject({ error: { name: "SessionLostError", retryable: false } });
    expect((await summon()).isError).toBeFalsy();
  });

  it("does not name a campaign that had ended", async () => {
    const old = rootOf(await summon());
    await plan();
    expect((await call("campaign", { op: "approve" })).isError).toBeFalsy();
    expect(text(await call("campaign", { op: "step", stop: "the person said so" }))).toContain("The campaign has ended.");
    await remove(old);
    const result = await summon();
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent?.sessionNote).not.toContain("The campaign that was open");
  });
});

it.skipIf(process.platform === "win32")("a folder that belongs to another user is not the one of the session", async () => {
  expect(watchFolder(temporary)()).toBe(false);
  vi.spyOn(process, "getuid").mockReturnValue(process.getuid!() + 1);
  expect(watchFolder(temporary)()).toBe(true);
});
