// #400: Windows offers no safe way to read a local folder or to save the catalog, so both are
// refused, and the person is told so where it matters. Only the plugin's own Arbor records, found
// from the code's own place, are read there. Every case runs on every platform: elsewhere
// `process.platform` says win32 for the time of the test.
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildSkillIndex, sha256 } from "skill-zero";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clone = vi.hoisted(() => ({ resolveRemoteCommit: vi.fn(), ensureCachedRepo: vi.fn() }));
vi.mock("../src/data/shipped-file.js", async (importOriginal) => {
  const { readShippedFile } = await importOriginal<typeof import("../src/data/shipped-file.js")>();
  return { readShippedFile: vi.fn(readShippedFile) };
});
vi.mock("../src/summon/clone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/summon/clone.js")>()),
  ...clone,
}));

import { createConfiguredService } from "../src/configured-service.js";
import { loadArborIdentityContext, readArborIdentityFile, resetArborIdentityCache } from "../src/data/arbor-identity-source.js";
import { loadArborPublication, readArborPublicationDir, resetArborPublicationCache } from "../src/data/arbor-source.js";
import { readConfinedFile } from "../src/data/confined-file.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { readShippedFile } from "../src/data/shipped-file.js";
import { resetCommittedIndexCache, resolveCommittedIndex, resolveIndex } from "../src/data/skill-index-source.js";
import { createSkillSummonMcpServer } from "../src/index.js";
import { RepositoryUnreachableError } from "../src/summon/clone.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

const REAL = process.platform;
const UNSUPPORTED = "Using a local folder as a skill source is not supported on Windows yet, because Skill Heaven cannot safely rule out links there.";
const FILES_UNSUPPORTED = UNSUPPORTED.replace("Using a local folder as a skill source", "Reading local files");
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
  vi.mocked(readShippedFile).mockClear();
  resetCaches();
});
afterEach(async () => {
  platform(REAL);
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  resetCaches();
});

function resetCaches(): void {
  resetCommittedIndexCache();
  resetArborPublicationCache();
  resetArborIdentityCache();
}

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

const projection = {
  buckets: { writing: [{ id: ID, name: "release-notes", contributor: "acme", genericSkillRef: "release-notes", status: "named", description: "Drafts release notes from merged work.", links: { github: "https://github.com/acme/release-notes/blob/main/SKILL.md" } }] },
};
const index = buildSkillIndex({
  projection,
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

/** A skill of the shipped catalog, with files to summon. */
async function bundledSkill(): Promise<string> {
  const { index: shipped } = await resolveCommittedIndex();
  const doc = shipped.docs.find((entry) => entry.links.github?.endsWith("/SKILL.md") && entry.suiteComponents.length === 0 && entry.invocation !== "human" && !entry.registryOnly)!;
  await skillFiles(path.dirname(new URL(doc.links.github!).pathname.split("/").slice(5).join("/")));
  return doc.id;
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
  return { text, isError: result.isError === true, structured: result.structuredContent };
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
    }
  });

  it("a linked folder gets the same message, not the advice to use a real folder", async () => {
    const link = path.join(await tempDir(), "linked");
    await symlink(await treeFolder(), link, "junction");
    const { text } = await callSummon({ SKILL_SOURCE: link }, {}, live);
    expect(times(text, `${UNSUPPORTED} ${INSTEAD} Folder: ${link}`)).toBe(1);
    expect(text).not.toContain("must be a real directory");
  });

  it("a folder that is not there is still reported as missing", async () => {
    const missing = path.join(await tempDir(), "gone");
    const { text } = await callSummon({ SKILL_SOURCE: missing }, {}, live);
    expect(text).toContain("does not exist");
    expect(text).not.toContain(UNSUPPORTED);
  });

  it("named by SKILL_TREE_LOCAL_PATH: nothing is said while the website answers, for the folder would not be used then", async () => {
    const env = { SKILL_TREE_LOCAL_PATH: await treeFolder() };
    const { text, isError } = await callSummon(env, {}, live);
    expect(isError).toBe(false);
    expect(text).not.toMatch(/not supported on|was not read|unreadFolder|sourceNote/u);
  });

  it("when the website does not answer, the result and the card say that the folder was not read", async () => {
    const folder = await treeFolder();
    const env = { SKILL_TREE_LOCAL_PATH: folder };
    const { text } = await callSummon(env, {}, noNetwork);
    expect([times(text, UNSUPPORTED), times(text, NOT_SAVED)]).toEqual([1, 1]);

    const id = await bundledSkill();
    const outcome = await summon(createConfiguredService({ env, fetchFn: noNetwork }), await session(), { query: id, limit: 1 });
    expect(outcome.sourceNote).toContain(`The local folder ${folder} (SKILL_TREE_LOCAL_PATH) was not read. ${UNSUPPORTED}`);
    expect(outcome.ranking).toMatchObject({ readPath: "bundled-last-resort", unreadFolder: folder });
    expect(times(outcome.cards[0]!, `Local folder: ${JSON.stringify(folder)} (SKILL_TREE_LOCAL_PATH) was not read; not supported on Windows`)).toBe(1);
  });

  it("beside a saved skill file that is used: the result says that the folder is no source, not that no folder is read", async () => {
    const folder = await treeFolder();
    vi.stubEnv("SKILL_SOURCE_SETTING", "");
    const env = { SKILL_SOURCE_SETTING: "", SKILL_SUMMON_CACHE_DIR: process.env.SKILL_SUMMON_CACHE_DIR!, SKILL_TREE_LOCAL_PATH: folder };
    const id = await bundledSkill();
    const ask = async () => summon(createConfiguredService({ env, fetchFn: noNetwork }), await session(), { query: id, limit: 1, surface: "any" });
    await ask();
    clone.resolveRemoteCommit.mockRejectedValue(new RepositoryUnreachableError("no network"));
    const { sourceNote } = await ask();
    expect(sourceNote).toContain(`The local folder ${folder} (SKILL_TREE_LOCAL_PATH) was not read. ${UNSUPPORTED}`);
    expect(sourceNote).toContain(`The files of ${id} were read from the copy saved in the folder ${env.SKILL_SUMMON_CACHE_DIR} (SKILL_SUMMON_CACHE_DIR)`);
    expect(sourceNote).not.toMatch(/Reading skills from a local folder/u);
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
      `The skill list was read from the copy shipped with the plugin. The live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer. ${NOT_SAVED}`,
    );
    const id = await bundledSkill();
    const outcome = await summon(createConfiguredService({ env, fetchFn: noNetwork }), await session(), { query: id, limit: 1 });
    expect(outcome.cards[0]).toContain("Index: bundled last-resort snapshot (NOT live Tree; the downloaded catalog is not saved on Windows) · built");
  });
});

describe("the plugin's own Arbor records on Windows (#400)", () => {
  beforeEach(() => platform("win32"));

  it("are read, so nothing is missing offline or with another source", async () => {
    expect(await loadArborPublication()).toMatchObject({ state: "loaded", problems: [], provenance: { commit: expect.any(String) } });
    expect(await loadArborIdentityContext()).toMatchObject({ problem: null, context: { commit: expect.any(String) } });
    expect(vi.mocked(readShippedFile).mock.calls.map(([file]) => file)).toEqual(
      expect.arrayContaining(["arbor-identity.json", path.join("arbor", "edges.json")]),
    );

    const otherSource: typeof fetch = async (url) => {
      const generatedAt = "2026-12-01T00:00:00.000Z";
      if (String(url) === "https://example.test/graph/gaia.json") return new Response(JSON.stringify({ generatedAt, skills: [{ id: "release-notes", name: "Release notes", type: "basic", status: "validated", description: "Drafts release notes." }] }));
      if (String(url) === "https://example.test/graph/named/index.json") return new Response(JSON.stringify({ generatedAt, buckets: projection.buckets }));
      throw new Error("ECONNREFUSED");
    };
    for (const [env, fetchFn] of [[{}, noNetwork], [{ SKILL_SOURCE: "https://example.test" }, otherSource]] as const) {
      const { text, structured } = await callSummon(env, {}, fetchFn);
      expect(structured, text).toMatchObject({
        arbor: { publicationState: "loaded", problems: [] },
        composition: { publication: { state: "loaded", problems: [] } },
      });
      expect(text).not.toMatch(/Secure evidence|not supported on/u);
    }
  });

  it("no path that somebody names gets that plain open, not even the shipped folder's own", async () => {
    const data = path.resolve(import.meta.dirname, "../../../plugins/skill-heaven/data");
    const [identity, arbor] = [path.join(data, "arbor-identity.json"), path.join(data, "arbor")];
    expect(await readArborIdentityFile(identity)).toMatchObject({ context: null, problem: FILES_UNSUPPORTED });
    expect((await readArborPublicationDir(arbor)).problems.map((problem) => problem.detail)).toEqual([FILES_UNSUPPORTED, FILES_UNSUPPORTED]);

    vi.stubEnv("ARBOR_IDENTITY_PATH", identity);
    vi.stubEnv("ARBOR_PUBLICATION_PATH", arbor);
    expect(await loadArborIdentityContext()).toMatchObject({ context: null, problem: FILES_UNSUPPORTED });
    const named = await loadArborPublication();
    expect(named).toMatchObject({ state: "unavailable", standInFolder: arbor });
    expect(named.problems.map((problem) => problem.detail)).toEqual([FILES_UNSUPPORTED, FILES_UNSUPPORTED]);
  });

  it("nothing outside the shipped folder is reached, and a missing record is only missing", async () => {
    await expect(readShippedFile(path.join("..", "README.md"))).rejects.toThrow("escapes");
    await expect(readShippedFile("arbor")).rejects.toThrow();
    await expect(readShippedFile("gone.json")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("a file named in SKILL_SUMMON_INSTALLABILITY is refused in the same plain words", async () => {
    const file = path.join(await tempDir(), "projection.json");
    await writeFile(file, "{}");
    const resolved = await createConfiguredService({ env: { SKILL_SUMMON_INSTALLABILITY: file }, fetchFn: noNetwork }).skillIndex();
    expect(resolved.installability).toMatchObject({ status: "unavailable", warning: expect.stringContaining(FILES_UNSUPPORTED) });
  });
});

describe.skipIf(REAL === "win32")("Linux and macOS (#400)", () => {
  it("open the plugin's own Arbor records with the guard, and never with the plain open", async () => {
    expect(await loadArborPublication()).toMatchObject({ state: "loaded", problems: [] });
    expect(await loadArborIdentityContext()).toMatchObject({ problem: null, context: { commit: expect.any(String) } });
    // Also after a named path that is not there.
    resetCaches();
    for (const name of ["ARBOR_IDENTITY_PATH", "ARBOR_PUBLICATION_PATH"]) vi.stubEnv(name, path.join(await tempDir(), "gone"));
    await loadArborPublication();
    await loadArborIdentityContext();
    expect(readShippedFile).not.toHaveBeenCalled();
  });

  it("read the folder and the saved catalog as before, and say nothing about Windows", async () => {
    const folder = await treeFolder();
    const env = { SKILL_SUMMON_CACHE_DIR: await tempDir() };
    expect(await resolveIndex({ env: { SKILL_SOURCE: folder }, fetchFn: noNetwork })).toMatchObject({ source: folder, readPath: "local-tree" });
    const bundled = await resolveIndex({ env, fetchFn: noNetwork });
    expect(bundled.sourceNote).toBe(
      `The skill list was read from the copy shipped with the plugin. The live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer.`,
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
