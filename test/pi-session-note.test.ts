// #414: what the summon server says about a session that is gone reaches the model in Pi,
// which gets `content`, and only the message of an error.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Pi supplies typebox when it loads the adapter.
vi.mock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) }));

// What a test adds to the environment of the server that the adapter starts.
const added = vi.hoisted(() => ({ env: {} as Record<string, string> }));
vi.mock("node:child_process", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:child_process")>();
  const spawn = (command: string, args: string[], options: { env: NodeJS.ProcessEnv }) =>
    real.spawn(command, args, { ...options, env: { ...options.env, ...added.env } });
  return { ...real, spawn };
});

type Summon = { execute: (id: string, input: object, signal?: AbortSignal) => Promise<{ content: { type: string; text: string }[] }> };
let parent: string;
let temporary: string;
let stop: () => Promise<void>;
let summon: Summon;

beforeEach(async () => {
  parent = mkdtempSync(join(tmpdir(), "pi-session-note-"));
  temporary = join(parent, "temporary");
  mkdirSync(temporary);
  for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, temporary);
  const source = join(parent, "source");
  mkdirSync(join(source, "alpha"), { recursive: true });
  writeFileSync(join(source, "alpha", "SKILL.md"), "---\nname: alpha\ndescription: Alpha work on lists.\n---\nDo it.\n");
  vi.stubEnv("SKILL_SOURCE", source);
  const { default: adapter } = await import(new URL("../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url).href);
  adapter({
    registerTool: (tool: Summon) => (summon = tool),
    registerCommand: () => {},
    getCommands: () => [],
    sendUserMessage: () => {},
    on: (event: string, handler: () => Promise<void>) => void (event === "session_shutdown" && (stop = handler)),
  });
});
afterEach(async () => {
  await stop();
  added.env = {};
  vi.unstubAllEnvs();
  rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const roots = () => readdirSync(temporary).filter((name) => name.startsWith("skill-summon-session-"));
const removeAll = () => {
  for (const name of roots()) {
    renameSync(join(temporary, name), join(parent, name));
    rmSync(join(parent, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};
const deliver = async (query = "alpha", signal?: AbortSignal) => (await summon.execute("1", { query, surface: "any" }, signal)).content.map((item) => item.text).join("\n");
const NOTE = "The folder of the session is gone";

// Windows takes no local folder as a source (#400).
it.skipIf(process.platform === "win32")("is told with the cards, with an error, and again after an aborted call", async () => {
  expect(await deliver()).toContain('[Summoned] "alpha"');
  removeAll();
  const abort = new AbortController();
  const aborted = expect(deliver("alpha", abort.signal)).rejects.toThrow("aborted");
  await new Promise((sent) => setImmediate(sent));
  abort.abort();
  await aborted;
  const again = await deliver();
  expect(again).toContain(NOTE);
  expect(again).toContain('[Summoned] "alpha"');
  expect(await deliver()).not.toContain(NOTE);

  removeAll();
  // An error of the summon itself, after the note.
  const failed = await summon.execute("1", { query: "alpha", surface: "any", source: join(parent, "nothing") }).then(() => "", (error: Error) => error.message);
  expect(failed).toContain(NOTE);
  expect(failed).toContain("nothing");

  removeAll();
  await deliver("something else entirely");
  await stop();
  expect(roots()).toEqual([]);
  expect(existsSync(temporary)).toBe(true);
}, 60_000);

/** The session of a conversation in another client, whose server has ended. */
async function endedConversation(id: string): Promise<string> {
  const client = new Client({ name: "other", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(import.meta.dirname, "../plugins/skill-heaven/mcp/skill-summon.mjs")],
    env: { PATH: process.env.PATH ?? "", HOME: parent, TMPDIR: temporary, SKILL_SOURCE: process.env.SKILL_SOURCE!, CLAUDE_CODE_SESSION_ID: id },
    stderr: "ignore",
  }));
  const result = await client.callTool({ name: "summon", arguments: { query: "alpha", surface: "any" } });
  await client.close();
  return (result.structuredContent as { sessionRoot: string }).sessionRoot;
}
const usedRoot = async (preview: boolean) =>
  ((await summon.execute("1", { query: "alpha", surface: "any", preview })) as unknown as { details: { sessionRoot: string } }).details.sessionRoot;

it.skipIf(process.platform === "win32")("Pi started from the shell of another client's conversation uses and deletes only its own session", async () => {
  const other = await endedConversation("conversation");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "conversation");
  for (const preview of [true, false]) expect(await usedRoot(preview)).not.toBe(other);
  // Also not when its own folder goes.
  for (const name of roots()) if (join(temporary, name) !== other) rmSync(join(temporary, name), { recursive: true, force: true });
  expect(await usedRoot(false)).not.toBe(other);
  await stop();
  expect(roots().map((name) => join(temporary, name))).toEqual([other]);
  expect(existsSync(join(other, "skills", "source__alpha", "SKILL.md"))).toBe(true);
}, 60_000);

it.skipIf(process.platform === "win32")("a session that the server took over is not deleted", async () => {
  const other = await endedConversation("conversation");
  added.env = { CLAUDE_CODE_SESSION_ID: "conversation" };
  for (const preview of [true, false]) expect(await usedRoot(preview)).toBe(other);
  await stop();
  expect(roots().map((name) => join(temporary, name))).toEqual([other]);
  expect(existsSync(join(other, "session.json"))).toBe(true);
}, 60_000);

it.skipIf(process.platform === "win32")("a session made in place of one that was gone is deleted also when only errors came from it", async () => {
  await usedRoot(true);
  removeAll();
  await expect(summon.execute("1", { query: " ", surface: "any" })).rejects.toThrow(NOTE);
  expect(roots()).toHaveLength(1);
  await stop();
  expect(roots()).toEqual([]);
}, 60_000);
