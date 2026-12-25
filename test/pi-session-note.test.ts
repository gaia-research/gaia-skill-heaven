// #414: what the summon server says about a session that is gone reaches the model in Pi,
// which gets `content`, and only the message of an error.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Pi supplies typebox when it loads the adapter.
vi.mock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) }));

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
