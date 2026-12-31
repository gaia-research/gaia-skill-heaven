// #432: a skill whose own SKILL.md says only a person may start it is not brought in by Skill Hell
// when the Tree's index does not say so, and a Skill Ultra plan marks it person-only.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { resetCommittedIndexCache } from "../src/data/skill-index-source.js";
import { createSkillSummonMcpServer, type ElicitationClient } from "../src/index.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { loadUltra } from "../src/ultra/store.js";
import { errorFields } from "./error-fields.js";

const ID = "acme/release-notes";
const COMMIT = "a".repeat(40);
const LINK = `https://github.com/acme/release-notes/blob/${COMMIT}/SKILL.md`;

type Result = { isError?: boolean; content: { type: string; text?: string }[]; structuredContent?: Record<string, unknown> };

const cleanups: Array<() => Promise<unknown>> = [];
beforeEach(async () => {
  vi.stubEnv("SKILL_SUMMON_SESSION", undefined);
  vi.stubEnv("SKILL_SUMMON_CACHE_DIR", await tempDir());
  clone.resolveRemoteCommit.mockReset().mockRejectedValue(new Error("no network"));
  clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  resetCommittedIndexCache();
  catalog = serves(false);
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "hell-human-led-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** A Tree index that carries no `invocation` for the skill: the flag is only in its own file. */
function index(suite = false) {
  const built = buildSkillIndex({
    projection: {
      buckets: {
        writing: [{ id: ID, name: "release-notes", contributor: "acme", description: "Drafts release notes from merged work.", links: { github: LINK } }].concat(
          suite ? [{ id: "acme/launch-pack", name: "launch-pack", contributor: "acme", description: "Everything for a launch.", links: { github: `https://github.com/acme/release-notes/tree/${COMMIT}/rootdir` }, suiteComponents: [ID] } as never] : [],
        ),
      },
    },
    source: DEFAULT_SKILL_SOURCE,
    sourceDigest: sha256("local"),
    builderVersion: "skill-index-builder/0.2.0",
    generatedAt: "2026-12-01T00:00:00.000Z",
    sourceRevision: `sha256:${"b".repeat(64)}`,
    sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
  });
  delete built.stats.floor;
  delete built.stats.floorCalibration;
  return built;
}

const serves = (suite: boolean): typeof fetch => async (url) =>
  String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index(suite))) : new Response("", { status: 404 });
let catalog = serves(false);

async function repository(frontmatter: string): Promise<string> {
  const repoPath = await tempDir();
  await writeFile(path.join(repoPath, "SKILL.md"), `---\nname: release-notes\ndescription: Drafts release notes.\n${frontmatter}---\n# Release notes\n`);
  const actual = await vi.importActual<typeof import("../src/summon/clone.js")>("../src/summon/clone.js");
  clone.resolveRemoteCommit.mockImplementation(actual.resolveRemoteCommit);
  clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: false, commit: COMMIT });
  return repoPath;
}

async function connect(elicit?: ElicitationClient) {
  const active: SummonSession = await openSession();
  cleanups.push(() => active.close());
  vi.stubEnv("SKILL_SUMMON_SESSION", active.root);
  const service = createConfiguredService({ env: { SKILL_SUMMON_CACHE_DIR: process.env.SKILL_SUMMON_CACHE_DIR! }, fetchFn: catalog });
  const server = createSkillSummonMcpServer({ service, ...(elicit ? { elicit } : {}) });
  const client = new Client({ name: "hell-human-led-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanups.push(() => client.close(), () => server.close());
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Result;
  return { call, root: active.root, skillsRoot: active.skillsRoot };
}

const summonedIds = (result: Result) => ((result.structuredContent?.summoned ?? []) as { id: string }[]).map((skill) => skill.id);

describe("Skill Hell and a skill whose own file is human-led (#432)", () => {
  it.each([["hell"], [undefined]])("does not bring it in when the index says nothing (surface %s), and says why", async (surface) => {
    await repository("disable-model-invocation: true\n");
    const { call } = await connect();
    const result = await call("summon", { query: ID, ...(surface ? { surface } : {}) });
    expect(result.isError).toBe(true);
    expect(summonedIds(result)).toEqual([]);
    const { error } = errorFields(result);
    expect(error).toMatchObject({ code: "human-led", skillId: ID, name: "SummonGateRefusal" });
    expect((error as { message: string }).message).toContain("its own SKILL.md says only a person may start it");
    // Not a campaign: no Ultra digest leaks into the reply.
    expect(result.structuredContent?.digest).toBeUndefined();
    expect(result.content.some((c) => /^Ultra ·/u.test(c.text ?? ""))).toBe(false);
  });

  it.each(["yes", "'true'", "true # only a person"])("reads the flag as YAML does (%s)", async (value) => {
    await repository(`disable-model-invocation: ${value}\n`);
    const { call } = await connect();
    expect((await call("summon", { query: ID, surface: "hell" })).isError).toBe(true);
  });

  it("still brings in a skill with no flag, or with the flag off", async () => {
    for (const frontmatter of ["", "disable-model-invocation: false\n"]) {
      await repository(frontmatter);
      const { call } = await connect();
      expect(summonedIds(await call("summon", { query: ID, surface: "hell" }))).toEqual([ID]);
    }
  });

  it("is still summonable by name: the person's own /summon passes surface any, and Heaven admits it", async () => {
    await repository("disable-model-invocation: true\n");
    for (const surface of ["any", "heaven"]) {
      const { call } = await connect();
      expect(summonedIds(await call("summon", { query: ID, surface }))).toEqual([ID]);
    }
  });

  it("changes nothing else: a suite whose own root cannot be read still delivers its parts", async () => {
    await repository("");
    catalog = serves(true);
    const { call } = await connect();
    // The root's link names a folder the repository does not have, as a stale link would.
    const result = await call("summon", { query: "acme/launch-pack", surface: "hell" });
    expect(summonedIds(result)).toContain(ID);
  });

  it("delivers nothing into the session when it refuses", async () => {
    await repository("disable-model-invocation: true\n");
    const { call, skillsRoot } = await connect();
    await call("summon", { query: ID, surface: "hell" });
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(skillsRoot)).toEqual([]);
  });

});

describe("a Skill Ultra plan marks a skill whose own file is human-led (#432)", () => {
  const plan = (skills: string[]) => ({
    op: "plan",
    goal: "Ship the release notes",
    strategy: "Write, then check.",
    phases: [{ name: "Write", rung: "high", queries: ["drafts release notes from merged work"], skills, units: ["Notes"] }],
    acceptanceCommands: ["npm test"],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 1,
  });

  it("marks it person-only, so one approval lets it in, and the plan says why", async () => {
    await repository("disable-model-invocation: true\n");
    const asked: string[] = [];
    const { call, root } = await connect(async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: "Approve" } };
    });
    const planned = await call("campaign", plan([ID]));
    expect(planned.isError).not.toBe(true);
    const text = planned.content.map((c) => c.text ?? "").join("\n");
    expect(text).toContain("Human-led: used only in this situation, or when you pick it.");
    expect(text).toContain("the skill's own SKILL.md says only a person may start it");
    expect((await loadUltra(root)).state.plan?.phases[0]?.skills).toEqual([expect.objectContaining({ id: ID, humanLed: true })]);

    expect((await call("campaign", { op: "approve" })).isError).not.toBe(true);
    asked.length = 0;
    // The automatic path: named by the approved plan, so no second question.
    const delivered = await call("summon", { query: ID, surface: "hell" });
    expect(summonedIds(delivered)).toEqual([ID]);
    expect(asked).toEqual([]);
  });

  it("leaves a skill with no flag unmarked", async () => {
    await repository("");
    const { call, root } = await connect();
    expect((await call("campaign", plan([ID]))).isError).not.toBe(true);
    expect((await loadUltra(root)).state.plan?.phases[0]?.skills).toEqual([expect.objectContaining({ id: ID, humanLed: false })]);
  });

  it("plans without a mark when the files cannot be read now, and the summon gate then refuses with a true reason", async () => {
    const repoPath = await repository("disable-model-invocation: true\n");
    const { call, root } = await connect(async () => ({ action: "accept", content: { answer: "Approve" } }));
    clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
    expect((await call("campaign", plan([ID]))).isError).not.toBe(true);
    expect((await loadUltra(root)).state.plan?.phases[0]?.skills[0]?.humanLed).toBe(false);
    expect((await call("campaign", { op: "approve" })).isError).not.toBe(true);
    // The files are back: the plan named the skill but never marked it.
    clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: false, commit: COMMIT });
    const refused = await call("summon", { query: ID, surface: "hell" });
    expect(refused.isError).toBe(true);
    const { error } = errorFields(refused);
    expect(error).toMatchObject({ code: "human-led", skillId: ID });
    expect((error as { message: string }).message).toContain("names it but did not mark it person-only");
  });
});
