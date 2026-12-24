// #400: Windows offers no safe way to read a local folder or to save the catalog, so both are
// refused, and the person is told so where it matters. Every case runs on every platform: elsewhere
// `process.platform` says win32 for the time of the test.
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clone = vi.hoisted(() => ({ resolveRemoteCommit: vi.fn(), ensureCachedRepo: vi.fn() }));
vi.mock("../src/summon/clone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/summon/clone.js")>()),
  ...clone,
}));

import { createConfiguredService } from "../src/configured-service.js";
import { readConfinedFile } from "../src/data/confined-file.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { resetCommittedIndexCache, resolveIndex } from "../src/data/skill-index-source.js";
import { createSkillSummonMcpServer } from "../src/index.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const REAL = process.platform;
const UNSUPPORTED = "Reading skills from a local folder is not supported on Windows yet, because Skill Heaven cannot safely rule out links there.";
const INSTEAD = "Use the website source or a GitHub repository instead.";
const NOT_SAVED = "The downloaded catalog is not saved on Windows, so there was no newer copy to use.";
const ID = "acme/release-notes";

const cleanups: Array<() => Promise<unknown>> = [];
const platform = (value: NodeJS.Platform) => Object.defineProperty(process, "platform", { value, configurable: true });

beforeEach(async () => {
  vi.stubEnv("SKILL_SUMMON_SESSION", undefined);
  vi.stubEnv("SKILL_SUMMON_CACHE_DIR", await tempDir());
  clone.resolveRemoteCommit.mockReset().mockResolvedValue("a".repeat(40));
  clone.ensureCachedRepo.mockReset();
  resetCommittedIndexCache();
});
afterEach(async () => {
  platform(REAL);
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  resetCommittedIndexCache();
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "local-windows-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function session(): Promise<SummonSession> {
  const opened = await openSession();
  cleanups.push(() => opened.close());
  return opened;
}

const index = buildSkillIndex({
  projection: {
    buckets: { writing: [{ id: ID, name: "release-notes", contributor: "acme", description: "Drafts release notes from merged work.", links: { github: "https://github.com/acme/release-notes/blob/main/SKILL.md" } }] },
  },
  source: DEFAULT_SKILL_SOURCE,
  sourceDigest: sha256("windows"),
  builderVersion: "skill-index-builder/0.2.0",
  generatedAt: "2026-12-01T00:00:00.000Z",
  sourceRevision: `sha256:${"b".repeat(64)}`,
  sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
});
const live: typeof fetch = async (url) =>
  String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index)) : new Response("", { status: 404 });
const noNetwork: typeof fetch = async () => {
  throw new Error("ECONNREFUSED");
};

async function treeFolder(): Promise<string> {
  const root = await tempDir();
  await mkdir(path.join(root, "docs", "graph", "arbor"), { recursive: true });
  await writeFile(path.join(root, "docs", "graph", "arbor", "skill-index.json"), JSON.stringify(index));
  return root;
}

async function skillFolder(): Promise<string> {
  const root = await tempDir();
  await writeFile(path.join(root, "SKILL.md"), "---\nname: mine\ndescription: Drafts release notes.\n---\n");
  return root;
}

async function skillFiles(subpath = ""): Promise<void> {
  const root = await tempDir();
  await mkdir(path.join(root, subpath), { recursive: true });
  await writeFile(path.join(root, subpath, "SKILL.md"), "# Release notes\n");
  clone.ensureCachedRepo.mockResolvedValue({ path: root, cloneSeconds: 0, warm: true, commit: "a".repeat(40) });
}

/** What the program gets from the summon tool: the text, and whether it is an error. */
async function callSummon(env: Record<string, string>, args: Record<string, unknown>, fetchFn: typeof fetch) {
  const server = createSkillSummonMcpServer({ service: createConfiguredService({ env, fetchFn }) });
  const client = new Client({ name: "test", version: "0" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(left), client.connect(right)]);
  cleanups.push(() => server.close(), () => client.close());
  const result = await client.callTool({ name: "summon", arguments: { query: ID, preview: true, ...args } });
  const text = (result.content as { text?: string }[]).map((part) => part.text ?? "").join("\n");
  return { text, isError: result.isError === true };
}

const times = (text: string, part: string) => text.split(part).length - 1;

describe("a local folder on Windows (#400)", () => {
  beforeEach(() => platform("win32"));

  it.each([
    ["SKILL_SOURCE", (folder: string) => ({ env: { SKILL_SOURCE: folder }, args: {} })],
    ["the stored Skill URL", (folder: string) => ({ env: { SKILL_SOURCE_SETTING: folder }, args: {} })],
    ["the summon's own source", (folder: string) => ({ env: {}, args: { source: folder } })],
  ])("named by %s: the tool says once that it is not supported, and what to use", async (_, named) => {
    for (const folder of [await treeFolder(), await skillFolder()]) {
      const { env, args } = named(folder);
      const { text, isError } = await callSummon(env, args, live);
      expect(isError).toBe(true);
      expect(times(text, `${UNSUPPORTED} ${INSTEAD} Folder: ${folder}`)).toBe(1);
      expect(times(text, UNSUPPORTED)).toBe(1);
      expect(text).not.toContain("Secure evidence file");
    }
  });

  it("a folder that is not there is still reported as missing", async () => {
    const missing = path.join(await tempDir(), "gone");
    const { text } = await callSummon({ SKILL_SOURCE: missing }, {}, live);
    expect(text).toContain("does not exist");
    expect(text).not.toContain(UNSUPPORTED);
  });

  it("named by SKILL_TREE_LOCAL_PATH: the website answers, and the result and the card say the folder was not read", async () => {
    const folder = await treeFolder();
    const note = `The local folder ${folder} (SKILL_TREE_LOCAL_PATH) was not read. ${UNSUPPORTED}`;
    const env = { SKILL_TREE_LOCAL_PATH: folder };
    const { text, isError } = await callSummon(env, {}, live);
    expect(isError).toBe(false);
    expect(times(text, UNSUPPORTED)).toBe(1);

    await skillFiles();
    const outcome = await summon(createConfiguredService({ env, fetchFn: live }), await session(), { query: ID });
    expect(outcome).toMatchObject({ source: DEFAULT_SKILL_SOURCE, sourceNote: note, ranking: { readPath: "live-http", canonicalTree: true, unreadFolder: folder } });
    expect(times(outcome.cards[0]!, `Local folder: ${JSON.stringify(folder)} (SKILL_TREE_LOCAL_PATH) was not read; not supported on Windows`)).toBe(1);
  });

  it("without a network it says both things, once each", async () => {
    const { text } = await callSummon({ SKILL_TREE_LOCAL_PATH: await treeFolder() }, {}, noNetwork);
    expect([times(text, UNSUPPORTED), times(text, NOT_SAVED)]).toEqual([1, 1]);
  });

  it("nothing is read through the guard: a plain file, a file link, a junction, or a folder that was swapped", async () => {
    const [root, outside] = [await tempDir(), await tempDir()];
    await mkdir(path.join(root, "inside"));
    for (const file of [path.join(root, "inside", "a.txt"), path.join(outside, "a.txt")]) await writeFile(file, "content");
    const refused = (...parts: string[]) => expect(readConfinedFile(root, path.join(root, ...parts))).rejects.toThrow();
    await refused("inside", "a.txt");
    await symlink(outside, path.join(root, "junction"), "junction");
    await refused("junction", "a.txt");
    await symlink(path.join(outside, "a.txt"), path.join(root, "link.txt"), "file");
    await refused("link.txt");
    const pending = refused("inside", "a.txt");
    // Windows refuses the rename for as long as the check has the folder open.
    await vi.waitFor(() => rename(path.join(root, "inside"), path.join(root, "moved")));
    await symlink(outside, path.join(root, "inside"), "junction");
    await pending;
    await refused("inside", "a.txt");
  });
});

describe("the saved catalog on Windows (#400)", () => {
  beforeEach(() => platform("win32"));

  it("is mentioned only when the website could not be read", async () => {
    const online = await callSummon({}, {}, live);
    expect(online.text).not.toMatch(/not saved on|not supported on|sourceNote/u);
    const offline = await callSummon({}, {}, noNetwork);
    expect(offline.isError).toBe(false);
    expect(times(offline.text, NOT_SAVED)).toBe(1);
    expect(offline.text).not.toContain(UNSUPPORTED);
  });

  it("the card's Index line says it too, and an earlier read left no copy", async () => {
    const env = { SKILL_SUMMON_CACHE_DIR: await tempDir() };
    await resolveIndex({ env, fetchFn: live });
    const offline = await resolveIndex({ env, fetchFn: noNetwork });
    expect(offline).toMatchObject({ readPath: "bundled-last-resort", canonicalTree: true, catalogNotSavedOn: "Windows" });
    expect(offline.sourceNote).toBe(
      `The skills were read from the copy shipped with the plugin. The live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer. ${NOT_SAVED}`,
    );
    const doc = offline.index.docs.find((entry) => entry.links.github?.endsWith("/SKILL.md") && entry.suiteComponents.length === 0 && entry.invocation !== "human" && !entry.registryOnly)!;
    await skillFiles(path.dirname(new URL(doc.links.github!).pathname.split("/").slice(5).join("/")));
    const outcome = await summon(createConfiguredService({ env, fetchFn: noNetwork }), await session(), { query: doc.id, limit: 1 });
    expect(outcome.cards[0]).toContain("Index: bundled last-resort snapshot (NOT live Tree; the downloaded catalog is not saved on Windows) · built");
  });
});

describe.skipIf(REAL === "win32")("Linux and macOS (#400)", () => {
  it("read the folder and the saved catalog as before, and say nothing about Windows", async () => {
    const folder = await treeFolder();
    const env = { SKILL_SUMMON_CACHE_DIR: await tempDir() };
    expect(await resolveIndex({ env: { SKILL_SOURCE: folder }, fetchFn: noNetwork })).toMatchObject({ source: folder, readPath: "local-tree" });
    const bundled = await resolveIndex({ env, fetchFn: noNetwork });
    expect(bundled.sourceNote).toBe(
      `The skills were read from the copy shipped with the plugin. The live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer.`,
    );
    const online = await resolveIndex({ env: { ...env, SKILL_TREE_LOCAL_PATH: folder }, fetchFn: live });
    expect(online.sourceNote).toBeUndefined();
    expect(await resolveIndex({ env, fetchFn: noNetwork })).toMatchObject({ readPath: "persisted-cache" });
    for (const resolved of [bundled, online]) {
      expect(resolved).not.toHaveProperty("unreadFolder");
      expect(resolved).not.toHaveProperty("catalogNotSavedOn");
    }
  });
});
