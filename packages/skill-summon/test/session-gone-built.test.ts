// What the server that ships says and does when its session, or the campaign in it, goes away (#414).
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorFields } from "./error-fields.js";

const BUNDLE = path.resolve(import.meta.dirname, "../../../plugins/skill-heaven/mcp/skill-summon.mjs");
// One skill that cannot be installed: the summon works, and needs no network.
const GENERIC = { generatedAt: "2026-07-16T00:00:00Z", skills: [{
  id: "testing", name: "Testing", type: "basic", description: "Runs test suites.", prerequisites: [], derivatives: [], evidence: [], status: "active",
}] };
const NAMED = { generatedAt: "2026-07-16", buckets: { testing: [{
  id: "example/health", name: "Health", contributor: "example", genericSkillRef: "testing", status: "named", description: "Runs tests.",
  catalogRef: "example-health", tags: [], links: { github: "https://github.com/example/health/blob/main/SKILL.md" }, evidence: [], installable: false,
}] } };
let parent: string;
let temporary: string;
let catalog: Server;
let client: Client;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), "session-gone-built-"));
  temporary = path.join(parent, "temporary");
  await mkdir(temporary);
  catalog = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(request.url === "/named.json" ? NAMED : GENERIC));
  });
  await new Promise<void>((done) => catalog.listen(0, "127.0.0.1", done));
});

afterEach(async () => {
  await client?.close();
  await new Promise((done) => catalog.close(done));
  await rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function start(extra: Record<string, string> = {}, name = "session-gone-built"): Promise<void> {
  const address = `http://127.0.0.1:${(catalog.address() as AddressInfo).port}`;
  client = new Client({ name, version: "1.0.0" }, { capabilities: { elicitation: {} } });
  client.setRequestHandler(ElicitRequestSchema, () => ({ action: "accept", content: { answer: "Approve" } }));
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [BUNDLE],
    env: {
      PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", HOME: parent, USERPROFILE: parent,
      TMPDIR: temporary, TEMP: temporary, TMP: temporary,
      TREE_URL: `${address}/generic.json`, TREE_NAMED_URL: `${address}/named.json`,
      ...extra,
    },
    stderr: "ignore",
  }));
}

const call = async (name: string, args: Record<string, unknown>, signal?: AbortSignal) =>
  (await client.callTool({ name, arguments: args }, undefined, signal ? { signal } : {})) as CallToolResult;
const summon = (more: Record<string, unknown> = {}, signal?: AbortSignal) => call("summon", { query: "anything", surface: "any", ...more }, signal);
const status = () => call("campaign", { op: "status" });
const step = () => call("campaign", { op: "step" });
const plan = () => call("campaign", {
  op: "plan", goal: "g", strategy: "s", acceptanceCommands: ["true"], recoverLimit: 1, reopenLimit: 1, sessionRetention: 1,
  phases: [{ name: "one", why: "w", rung: "low", queries: ["anything"], skills: [] }],
});
const approve = () => call("campaign", { op: "approve" });
const text = (result: CallToolResult) => result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
const rootOf = (result: CallToolResult) => String(result.structuredContent?.sessionRoot);
async function remove(root: string): Promise<void> {
  await rename(root, `${root}-aside`);
  await rm(`${root}-aside`, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const LOST = "The campaign that was open is gone";

/** A session with a campaign that the person approved. */
async function campaign(): Promise<string> {
  await start();
  const root = rootOf(await summon());
  await plan();
  expect((await approve()).structuredContent).toMatchObject({ ok: true, state: "RUNNING" });
  return root;
}
async function expectOneStop(...roots: string[]): Promise<void> {
  const stopped = await summon();
  expect(stopped.isError).toBe(true);
  expect(errorFields(stopped)).toMatchObject({ error: { name: "SessionLostError", retryable: false } });
  expect(text(stopped)).toContain(LOST);
  expect(text(stopped)).toContain("Nothing was summoned by this call.");
  for (const root of roots) expect(text(stopped)).toContain(root);
  const next = await summon();
  expect(next.isError).toBeFalsy();
  expect(text(next)).not.toMatch(/ is gone[ ,]/u);
}

describe("the loss of an open campaign", { timeout: 60_000 }, () => {
  /** The whole folder, or as a cleanup of the temp folder does it: files deleted, folders left. */
  const ways: [string, (root: string) => Promise<void>][] = [
    ["with the folder", remove],
    ["as deleted files in a folder that stays", (root) => rm(path.join(root, "campaign", "trace.jsonl"))],
  ];

  it.each(ways)("%s stops the next summon, whatever is asked before", async (_name, lose) => {
    const root = await campaign();
    await lose(root);
    for (const before of [() => summon({ preview: true }), status, step, plan, status]) {
      const result = await before();
      expect(text(result)).toContain(LOST);
      expect(text(result)).toContain(root);
    }
    await expectOneStop(root);
    expect(text(await status())).not.toMatch(/ is gone[ ,]/u);
  });

  it.each(ways)("%s is not told by a call that the client cancelled", async (_name, lose) => {
    const root = await campaign();
    await lose(root);
    const cancel = new AbortController();
    const cancelled = summon({}, cancel.signal);
    cancel.abort();
    await expect(cancelled).rejects.toThrow();
    await expectOneStop(root);
  });

  it.each(ways)("%s is not told by a reply that the client cancelled just before it came", async (_name, lose) => {
    const root = await campaign();
    await lose(root);
    const transport = client.transport!;
    const send = vi.spyOn(transport, "send");
    expect(text(await summon())).toContain(LOST);
    const { id } = send.mock.calls[0]![0] as { id: number };
    expect(id).toBeGreaterThan(0);
    // The server had sent its reply when this cancel came.
    await client.notification({ method: "notifications/cancelled", params: { requestId: id } });
    await expectOneStop(root);
  });

  // The SDK's client keeps listening to the signal of a call it has the reply of. One abort per turn is common.
  it.each(ways)("%s comes back at most once when the client aborts after every reply", async (_name, lose) => {
    await lose(await campaign());
    const stopped: boolean[] = [];
    for (let turn = 0; turn < 5; turn += 1) {
      const abort = new AbortController();
      stopped.push((await summon({}, abort.signal)).isError === true);
      abort.abort();
    }
    expect(stopped).toEqual([true, true, false, false, false]);
  });

  it.each(ways)("%s does not come back once the person approved a new campaign", async (_name, lose) => {
    await lose(await campaign());
    const abort = new AbortController();
    expect(text(await summon({}, abort.signal))).toContain(LOST);
    await plan();
    expect((await approve()).structuredContent).toMatchObject({ ok: true, state: "RUNNING" });
    expect((await summon({}, abort.signal)).isError).toBeFalsy();
    abort.abort();
    const next = await summon();
    expect(next.isError).toBeFalsy();
    expect(text(next)).toContain("Ultra · ");
    expect(text(next)).not.toContain(LOST);
  });

  it("is still named when the new folder goes too", async () => {
    const root = await campaign();
    await remove(root);
    const second = /now uses the session in (\S+)\./u.exec(text(await status()))![1]!;
    expect(second).not.toBe(root);
    await remove(second);
    await expectOneStop(root, second);
  });

  it.each(ways)("%s is settled when the person approves a new campaign", async (_name, lose) => {
    await lose(await campaign());
    expect(text(await plan())).toContain(LOST);
    const approved = await approve();
    expect(approved.structuredContent).toMatchObject({ ok: true, state: "RUNNING" });
    expect(text(approved)).not.toContain(LOST);
    const next = await summon();
    expect(next.isError).toBeFalsy();
    expect(text(next)).toContain("Ultra · ");
    expect(text(next)).not.toMatch(/ is gone[ ,]/u);
  });

  it("is only the loss of a campaign that was open", async () => {
    await start();
    const root = rootOf(await summon());
    await rm(path.join(root, "session.json"));
    expect((await summon()).structuredContent).not.toHaveProperty("sessionNote");
    await remove(root);
    const next = await summon();
    expect(next.isError).toBeFalsy();
    expect(text(next)).toContain(root);
    expect(text(next)).not.toContain(LOST);
  });
});

describe("a session that is not there at the start", { timeout: 60_000 }, () => {
  it.each([["gone", "is not there"], ["emptied", "is not a session: it has no session.json"]])("is followed by another one, and the first reply says so (%s)", async (how, reason) => {
    const named = path.join(temporary, "skill-summon-session-named");
    if (how === "emptied") await mkdir(named);
    await start({ SKILL_SUMMON_SESSION: named });
    const first = await summon();
    expect(first.isError, text(first)).toBeFalsy();
    expect(first.structuredContent?.sessionNote).toContain(`The session in SKILL_SUMMON_SESSION cannot be used: ${named} ${reason}.`);
    expect(rootOf(first)).not.toBe(named);
    expect(await readdir(temporary)).toContain(path.basename(rootOf(first)));
    const next = await summon();
    expect(rootOf(next)).toBe(rootOf(first));
    expect(next.structuredContent).not.toHaveProperty("sessionNote");
  });

  it("says which folder it made in place of one that was gone, and never names one that it took over", async () => {
    const conversation = { CLAUDE_CODE_SESSION_ID: "conversation" };
    await start(conversation);
    const root = rootOf(await summon());
    await client.close();
    await start(conversation);
    const taken = await summon();
    expect(rootOf(taken)).toBe(root);
    expect(taken.structuredContent).not.toHaveProperty("sessionReplacement");
    await remove(root);
    const replaced = await summon();
    expect(rootOf(replaced)).not.toBe(root);
    expect(replaced.structuredContent?.sessionReplacement).toBe(rootOf(replaced));
    await client.close();
    // Also when the folder it was to use is gone, and it takes over another one.
    await start({ ...conversation, SKILL_SUMMON_SESSION: path.join(temporary, "skill-summon-session-named") });
    const other = await summon();
    expect(rootOf(other)).toBe(rootOf(replaced));
    expect(other.structuredContent).toHaveProperty("sessionNote");
    expect(other.structuredContent).not.toHaveProperty("sessionReplacement");
  });

  describe("with the id of a Claude Code conversation in the environment", () => {
    const conversation = { CLAUDE_CODE_SESSION_ID: "conversation" };
    const sessions = async () => (await readdir(temporary)).filter((entry) => entry.startsWith("skill-summon-session-")).sort();
    const manifest = async (root: string) => JSON.parse(await readFile(path.join(root, "session.json"), "utf8")) as { pid: number; harnessSessionId?: string };
    let ended: string;
    beforeEach(async () => {
      await start(conversation, "claude-code");
      ended = rootOf(await summon());
      await client.close();
    });

    it.each(["claude-code", "another-client", "my-grok-client"])("the session that ended is taken over for %s", async (name) => {
      await start(conversation, name);
      expect(rootOf(await summon())).toBe(ended);
    });

    it("no session is looked for before the first call that needs one", async () => {
      const before = await manifest(ended);
      await start(conversation, "claude-code");
      await client.listTools();
      expect(await sessions()).toEqual([path.basename(ended)]);
      expect(await manifest(ended)).toEqual(before);
    });

    it("Grok gets a session of its own, also after that one is gone, and Claude Code still finds its own", async () => {
      const before = await manifest(ended);
      await start(conversation, "grok-shell-skill-summon");
      const own = rootOf(await summon());
      expect(own).not.toBe(ended);
      await remove(own);
      const next = rootOf(await summon());
      expect([own, ended]).not.toContain(next);
      expect(await manifest(next)).not.toHaveProperty("harnessSessionId");
      expect(await manifest(ended)).toEqual(before);
      await client.close();
      await start(conversation, "claude-code");
      expect(rootOf(await summon())).toBe(ended);
    });

    it("Grok uses the session that SKILL_SUMMON_SESSION names", async () => {
      await start({ ...conversation, SKILL_SUMMON_SESSION: ended }, "grok-shell-skill-summon");
      expect(rootOf(await summon())).toBe(ended);
    });
  });

  it("says in plain words that the temp folder is gone, and goes on when it is back", async () => {
    await start();
    await summon();
    await remove(temporary);
    const result = await summon();
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^The temp folder .* is not there, so no session can be started\./u);
    await mkdir(temporary);
    expect((await summon()).structuredContent?.sessionNote).toContain("The folder of the session is gone");
  });
});

// Windows takes no local folder as a source (#400).
it.skipIf(process.platform === "win32")("delivers a skill again when some of its files are gone", async () => {
  const source = path.join(parent, "source");
  await mkdir(path.join(source, "alpha", "parts"), { recursive: true });
  await writeFile(path.join(source, "alpha", "SKILL.md"), "---\nname: alpha\ndescription: Alpha work on lists.\n---\nRead parts/one.md.\n");
  await writeFile(path.join(source, "alpha", "parts", "one.md"), "one\n");
  await start({ SKILL_SOURCE: source });
  const deliver = async () => {
    const result = await summon({ query: "alpha" });
    return (result.structuredContent!.summoned as { path: string; cacheSource: string }[])[0]!;
  };
  const { path: place } = await deliver();
  expect((await deliver()).cacheSource).toBe("session");
  for (const file of ["SKILL.md", "parts/one.md"]) {
    await rm(path.join(place, file));
    const again = await deliver();
    expect(again).toMatchObject({ path: place });
    expect(again.cacheSource).not.toBe("session");
    expect((await lstat(path.join(place, file))).isFile()).toBe(true);
  }
}, 60_000);
