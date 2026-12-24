// #391: a result names what was really read, and a folder on this machine never counts as the
// canonical Tree — while SPEC 3.3 keeps a summon the person asks for working from it.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  arborCompositionLines,
  arborPublicationLines,
  arborSubjectLines,
  buildSkillIndex,
  sha256,
  type ArborClaim,
  type ArborIdentityContext,
} from "skill-zero";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clone = vi.hoisted(() => ({ resolveRemoteCommit: vi.fn(), ensureCachedRepo: vi.fn() }));
vi.mock("../src/summon/clone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/summon/clone.js")>()),
  ...clone,
}));

import { createConfiguredService } from "../src/configured-service.js";
import { resetArborIdentityCache } from "../src/data/arbor-identity-source.js";
import { loadArborPublication, resetArborPublicationCache } from "../src/data/arbor-source.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { resetCommittedIndexCache, resolveIndex } from "../src/data/skill-index-source.js";
import { TreeCache } from "../src/data/tree-cache.js";
import { createSkillSummonMcpServer, type ElicitationClient, type GaiaService } from "../src/index.js";
import { PayloadCache } from "../src/summon/payload-cache.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";
import { classifyCardLane, evaluateUltraGate, resolveGateCard } from "../src/ultra/gate.js";

const ID = "acme/release-notes";
const SUITE = "acme/launch-pack";
const GITHUB = "https://github.com/acme/release-notes/blob/main/SKILL.md";
const REVISION = `sha256:${"b".repeat(64)}`;
const TREE_FILE = `---\nid: ${ID}\nname: release-notes\nlinks:\n  github: ${GITHUB}\n---\n`;
const PIN = createHash("sha256").update(TREE_FILE).digest("hex");

const noNetwork: typeof fetch = async () => {
  throw new Error("ECONNREFUSED");
};

const cleanups: Array<() => Promise<unknown>> = [];
beforeEach(async () => {
  vi.stubEnv("SKILL_SUMMON_SESSION", undefined);
  vi.stubEnv("SKILL_SUMMON_CACHE_DIR", await tempDir()); // saved skill files of one test never serve another
  clone.resolveRemoteCommit.mockReset().mockRejectedValue(new Error("no network"));
  clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  resetCommittedIndexCache();
  resetArborPublicationCache();
  resetArborIdentityCache();
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "local-folder-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function session(): Promise<SummonSession> {
  const opened = await openSession();
  cleanups.push(() => opened.close());
  return opened;
}

/** An index that says of itself that it is the Tree's, as a copy or a forgery of it would. */
function index(suite = false, link = GITHUB) {
  const built = buildSkillIndex({
    projection: {
      buckets: {
        writing: [{ id: ID, name: "release-notes", contributor: "acme", description: "Drafts release notes from merged work.", links: { github: link } }].concat(
          suite ? [{ id: SUITE, name: "launch-pack", contributor: "acme", description: "Everything for a launch.", links: { github: GITHUB }, suiteComponents: [ID] } as never] : [],
        ),
      },
    },
    source: DEFAULT_SKILL_SOURCE,
    sourceDigest: sha256("local"),
    builderVersion: "skill-index-builder/0.2.0",
    generatedAt: "2026-12-01T00:00:00.000Z",
    sourceRevision: REVISION,
    sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
  });
  delete built.stats.floor;
  delete built.stats.floorCalibration;
  return built;
}

function claim(overrides: Partial<ArborClaim> = {}): ArborClaim {
  return {
    id: "claim.one",
    facet: "model-led",
    conditions: "when the work is merged",
    rationale: "fixture",
    authority: { actor: "fixture", basis: "fixture" },
    support: "benchmark-confirmed",
    declarationId: "decl.one",
    declaredAt: "2026-09-01T00:00:00Z",
    declarationSource: "c".repeat(64),
    benchmarkSources: ["e".repeat(64)],
    interpretationSource: "f".repeat(64),
    ...overrides,
  };
}

function arborDocuments(claims: ArborClaim[]) {
  const subject = { id: ID, contentSha256: PIN };
  const absent = { status: "absent-no-accepted-record", sourceDigest: null };
  return {
    provenance: null,
    edgeIndex: {
      schema: "gaia.arbor-edge-index/v1",
      edgeSetVersion: "gaia.arbor-edge/v1",
      coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
      edges: [],
    },
    runtimeIndex: { schema: "gaia.arbor-runtime-index/v1", runtimeVersion: "gaia.arbor-runtime/v1", subjects: [subject] },
    runtimes: [
      {
        path: `runtime/${ID}/${PIN}.json`,
        document: {
          schema: "gaia.arbor-runtime/v1",
          subject,
          inputDigest: "d".repeat(64),
          applicability: {
            applicable: true,
            identityVersion: "gaia.arbor-behavioral-identity/v1",
            behavioralSha256: "c".repeat(64),
            canonical: "behavior-equivalent",
            instruction: { status: "immutable-ref", refKind: "commit", baselineSha256: "e".repeat(64) },
          },
          lenses: {
            claims: claims.length === 0
              ? { ...absent, profile: null }
              : {
                  status: "present",
                  sourceDigest: "e".repeat(64),
                  profile: {
                    schema: "gaia.arbor-profile/v1",
                    skill: subject,
                    inputDigest: "d".repeat(64),
                    sources: { declarations: ["c".repeat(64)], benchmarkReceipts: ["e".repeat(64)], interpretations: ["f".repeat(64)] },
                    claims,
                  },
                },
            hellHeaven: { ...absent, result: null },
            interactions: { ...absent, edges: [] },
          },
        },
      },
    ],
  };
}

async function writeArbor(dir: string, claims: ArborClaim[]): Promise<void> {
  const documents = arborDocuments(claims);
  const put = async (relative: string, value: unknown) => {
    await mkdir(path.dirname(path.join(dir, relative)), { recursive: true });
    await writeFile(path.join(dir, relative), JSON.stringify(value));
  };
  await put("edges.json", documents.edgeIndex);
  await put("runtime/index.json", documents.runtimeIndex);
  for (const runtime of documents.runtimes) await put(runtime.path, runtime.document);
}

async function treeFolder(claims: ArborClaim[] = [], suite = false): Promise<string> {
  const root = await tempDir();
  await writeArbor(path.join(root, "docs", "graph", "arbor"), claims);
  await writeFile(path.join(root, "docs", "graph", "arbor", "skill-index.json"), JSON.stringify(index(suite)));
  await mkdir(path.join(root, "registry", "named", "acme"), { recursive: true });
  await writeFile(path.join(root, "registry", "named", "acme", "release-notes.md"), TREE_FILE);
  return root;
}

async function offlineEnv(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  return { SKILL_SUMMON_CACHE_DIR: await tempDir(), ...extra };
}

describe.skipIf(process.platform === "win32")("what the result says was read (#391)", () => {
  it("names the SKILL_TREE_LOCAL_PATH folder and why, and never calls it canonical", async () => {
    const folder = await treeFolder();
    const service = createConfiguredService({ env: await offlineEnv({ SKILL_TREE_LOCAL_PATH: folder }), fetchFn: noNetwork });
    const outcome = await summon(service, await session(), { query: ID, preview: true });
    expect(outcome.source).toBe(folder);
    expect(outcome.ranking).toMatchObject({ source: folder, readPath: "local-tree", canonicalTree: false });
    expect(outcome.sourceNote).toBe(
      `The skills were read from the local folder ${folder} (SKILL_TREE_LOCAL_PATH), because the live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer.`,
    );
    expect(outcome.ranking.disclosure).toContain(`the local Tree folder ${folder} (NOT the canon Tree)`);
    expect(outcome.arbor.corpus).toMatchObject({ source: folder, canonical: false });
  });

  it("keeps the TREE_URL note beside it, also when the folder is read again after a change", async () => {
    const folder = await treeFolder();
    const env = await offlineEnv({ SKILL_TREE_LOCAL_PATH: folder, SKILL_SOURCE_SETTING: "", TREE_URL: "https://half.invalid" });
    const service = createConfiguredService({ env, fetchFn: noNetwork });
    const first = await service.skillIndex();
    await writeFile(path.join(folder, "docs", "graph", "arbor", "skill-index.json"), `${JSON.stringify(index())}\n`);
    const again = await service.skillIndex();
    expect(again).not.toBe(first);
    for (const resolved of [first, again]) {
      expect(resolved.sourceNote).toMatch(/^TREE_URL is set without TREE_NAMED_URL.* The skills were read from the local folder /u);
    }
  });

  it("a folder named as the source is its own source, not the canonical Tree", async () => {
    const folder = await treeFolder();
    for (const options of [{ source: folder }, { env: { SKILL_SOURCE: folder } }]) {
      const resolved = await resolveIndex({ ...options, fetchFn: noNetwork });
      expect(resolved).toMatchObject({ source: folder, canonicalTree: false, readPath: "local-tree" });
    }
  });

  it("names the SKILL_INDEX_PATH file, which cannot declare itself canonical", async () => {
    const file = path.join(await tempDir(), "skill-index.json");
    await writeFile(file, JSON.stringify(index()));
    vi.stubEnv("SKILL_INDEX_PATH", file);
    resetCommittedIndexCache();
    const service = createConfiguredService({ env: await offlineEnv(), fetchFn: noNetwork });
    const outcome = await summon(service, await session(), { query: ID, preview: true });
    expect(outcome.source).toBe(file);
    expect(outcome.ranking).toMatchObject({ readPath: "local-index", canonicalTree: false });
    expect(outcome.sourceNote).toContain(`the local file ${file} (SKILL_INDEX_PATH)`);
    expect(outcome.sourceNote).toContain("gave no usable answer");
    expect(outcome.arbor.corpus.canonical).toBe(false);
    expect(resolveGateCard({ skillId: ID, source: outcome.source, canonicalTree: outcome.ranking.canonicalTree }).localFolder).toBe(outcome.source);
  });

  it("the plugin's own copy and the saved copy of the website stay canonical, and say which they are", async () => {
    const env = await offlineEnv();
    const bundled = await resolveIndex({ env, fetchFn: noNetwork });
    expect(bundled).toMatchObject({ source: DEFAULT_SKILL_SOURCE, readPath: "bundled-last-resort", canonicalTree: true });
    expect(bundled.sourceNote).toContain("the copy shipped with the plugin");

    const live = await resolveIndex({ env, fetchFn: async (url) => String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index())) : new Response("", { status: 404 }) });
    expect(live).toMatchObject({ source: DEFAULT_SKILL_SOURCE, readPath: "live-http", canonicalTree: true });
    expect(live.sourceNote).toBeUndefined();
    const saved = await resolveIndex({ env, fetchFn: noNetwork });
    expect(saved).toMatchObject({ source: DEFAULT_SKILL_SOURCE, readPath: "persisted-cache", canonicalTree: true });
    expect(saved.sourceNote).toContain(`saved on this machine at ${saved.cachedAt}`);
  });
});

describe("a Tree at another address (#391)", () => {
  it("the TREE_URL pair: the result and the card name where the skills were read from, and the generic map", async () => {
    const [TREE_URL, TREE_NAMED_URL] = ["https://map.invalid/gaia.json", "https://skills.invalid/index.json"];
    const node = { id: "writing", name: "Writing", type: "basic", description: "Generic node.", prerequisites: [], derivatives: [], evidence: [], status: "awakened" };
    const skill = { id: ID, name: "release-notes", contributor: "acme", genericSkillRef: "writing", status: "named", description: "Drafts release notes.", tags: [], links: { github: GITHUB }, evidence: [] };
    const fetchFn: typeof fetch = async (url) => new Response(JSON.stringify(
      String(url) === TREE_NAMED_URL ? { generatedAt: "2026-12-01", buckets: { writing: [skill] } } : { generatedAt: "2026-12-01", skills: [node] },
    ));
    const repoPath = await tempDir();
    await writeFile(path.join(repoPath, "SKILL.md"), "# Release notes\n");
    clone.resolveRemoteCommit.mockResolvedValue("a".repeat(40));
    clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: true, commit: "a".repeat(40) });

    for (const setting of [{}, { SKILL_SOURCE_SETTING: "" }] as Record<string, string>[]) {
      const env = await offlineEnv({ TREE_URL, TREE_NAMED_URL, ...setting });
      const outcome = await summon(createConfiguredService({ env, fetchFn }), await session(), { query: ID });
      expect(outcome.source).toBe(TREE_NAMED_URL);
      expect(outcome.ranking).toMatchObject({ source: TREE_NAMED_URL, genericSource: TREE_URL, canonicalTree: false });
      expect(outcome.ranking.disclosure).toContain(`Ranked by BM25F over the skills read from ${TREE_NAMED_URL} (TREE_NAMED_URL; the generic map from ${TREE_URL}, TREE_URL);`);
      expect(outcome.cards[0]).toContain(`Source: "${TREE_NAMED_URL}" (TREE_NAMED_URL; the generic map from "${TREE_URL}", TREE_URL)`);
      expect(await resolveIndex({ env, fetchFn })).toMatchObject({ source: TREE_NAMED_URL, genericSource: TREE_URL });
    }
    const one = await resolveIndex({ env: { TREE_URL: TREE_NAMED_URL, TREE_NAMED_URL }, fetchFn: async () => new Response(JSON.stringify({ generatedAt: "2026-12-01", skills: [node], buckets: { writing: [skill] } })) });
    expect(one).toMatchObject({ source: TREE_NAMED_URL });
    expect(one.genericSource).toBeUndefined();
  });

  it("GAIASKILLTREE_BASE_URL without a setting: the card's Index line names the address, live and saved", async () => {
    const base = "https://tree.invalid";
    const repoPath = await tempDir();
    await writeFile(path.join(repoPath, "SKILL.md"), "# Release notes\n");
    clone.resolveRemoteCommit.mockResolvedValue("a".repeat(40));
    clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: true, commit: "a".repeat(40) });
    const env = await offlineEnv({ GAIASKILLTREE_BASE_URL: base });
    const live: typeof fetch = async (url) => String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index())) : new Response("", { status: 404 });
    for (const [fetchFn, line] of [[live, `Index: Tree at "${base}" (NOT the canon Tree) · built`], [noNetwork, `Index: saved copy of the Tree at "${base}" (cached `]] as const) {
      if (fetchFn === noNetwork && process.platform === "win32") continue; // a saved catalog is not read back there
      const outcome = await summon(createConfiguredService({ env, fetchFn }), await session(), { query: ID });
      expect(outcome.cards[0]).toContain(line);
      expect(outcome.cards[0]).not.toContain("live Tree");
    }
    const canon = await summon(createConfiguredService({ env: await offlineEnv(), fetchFn: live }), await session(), { query: ID });
    expect(canon.cards[0]).toContain("Index: live Tree · built");
  });
});

describe.skipIf(process.platform === "win32")("Arbor records of a local folder (#391)", () => {
  it("join to the folder's skills, are named as the folder's everywhere, and count as declarations only", async () => {
    const folder = await treeFolder([claim()]);
    const service = createConfiguredService({ env: await offlineEnv({ SKILL_TREE_LOCAL_PATH: folder }), fetchFn: noNetwork });
    const outcome = await summon(service, await session(), { query: ID, preview: true, taskSignals: ["merged"] });
    const report = outcome.previewed[0]!.arbor;
    expect(report).toMatchObject({ join: "content-pinned", canonicalSource: false, localFolder: folder });
    expect(report.claims[0]).toMatchObject({ facet: "model-led", support: "expert-declared", interpretationSource: null, benchmarkSources: [] });
    expect(JSON.stringify(outcome)).not.toContain("benchmark-confirmed");
    // It licenses nothing for the band, and does not clear the skill for the model-led lane.
    expect(outcome.composition.band).toMatchObject({ direction: null, abstained: "no-governed-claim" });
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");

    const publication = arborPublicationLines(outcome.arbor, outcome.arbor.identity).join("\n");
    expect(publication).toContain(`records read from the local folder ${folder}, not from the canonical Tree`);
    expect(publication).toContain(`Arbor source: the local folder ${folder}, not the canonical Tree.`);
    expect(publication).not.toMatch(/canonical projection|canonical content pin|gaia-skill-tree/u);
    for (const line of arborSubjectLines(report)) expect(line).toContain(`local folder ${folder}`);
    for (const lens of Object.values(report.lenses)) expect(lens.reason).toContain(`the local folder ${folder}`);
    expect(arborCompositionLines(outcome.composition)[0]).toContain(`those of the local folder ${folder}`);
  });

  it("a folder's human-led claim still restricts its skill", async () => {
    const folder = await treeFolder([claim({ facet: "human-led" })]);
    const service = createConfiguredService({ env: await offlineEnv({ SKILL_TREE_LOCAL_PATH: folder }), fetchFn: noNetwork });
    const outcome = await summon(service, await session(), { query: ID, preview: true });
    expect(classifyCardLane({ arbor: outcome.previewed[0]!.arbor })).toBe("human-led");
  });

  it("never stand in for the Tree's: a folder without a human-led claim does not lift the Tree's", async () => {
    const env = await offlineEnv({ SKILL_TREE_LOCAL_PATH: await treeFolder([]) });
    const identity: ArborIdentityContext = {
      schema: "skill-heaven.arbor-identity-context/v1",
      upstream: "https://github.com/gaia-research/gaia-skill-tree",
      commit: REVISION,
      corpusSource: DEFAULT_SKILL_SOURCE,
      derivation: "fixture",
      routeSource: "fixture",
      capturedAt: "2026-12-01T00:00:00.000Z",
      counts: { indexed: 1, resolved: 1, unresolved: 0 },
      skills: { [ID]: { contentSha256: PIN, sourceUrl: GITHUB, canonicalPath: `registry/named/${ID}.md` } },
    };
    await new TreeCache({ env }).writeArborPublication(arborDocuments([claim({ facet: "human-led" })]), DEFAULT_SKILL_SOURCE, identity);
    // The website serves its index, and its Arbor records do not load.
    const indexOnly: typeof fetch = async (url) => {
      if (String(url).endsWith("/skill-index.json")) return new Response(JSON.stringify(index()));
      throw new Error("ECONNREFUSED");
    };
    const outcome = await summon(createConfiguredService({ env, fetchFn: indexOnly }), await session(), { query: ID, preview: true });
    expect(outcome.ranking).toMatchObject({ readPath: "live-http", canonicalTree: true });
    expect(classifyCardLane({ arbor: outcome.previewed[0]!.arbor })).toBe("human-led");
  });

  it("ARBOR_PUBLICATION_PATH does not count where a stored setting reached the server, and is named elsewhere", async () => {
    const dir = await tempDir();
    await writeArbor(dir, []);
    vi.stubEnv("ARBOR_PUBLICATION_PATH", dir);
    resetArborPublicationCache();
    const standIn = await loadArborPublication();
    expect(standIn.standInFolder).toBe(dir);
    expect(standIn.subjects).toHaveLength(1);

    vi.stubEnv("SKILL_SOURCE_SETTING", DEFAULT_SKILL_SOURCE);
    resetArborPublicationCache();
    const own = await loadArborPublication();
    expect(own.standInFolder).toBeUndefined();
    expect(own.subjects.length).toBeGreaterThan(1);
  });
});

describe.skipIf(process.platform === "win32")("what is read back from a SKILL_SUMMON_CACHE_DIR folder (#391)", () => {
  const liveIndex: typeof fetch = async (url) => {
    if (String(url).endsWith("/skill-index.json")) return new Response(JSON.stringify(index()));
    throw new Error("ECONNREFUSED");
  };

  it("a saved catalog is named as that folder's and is not canonical where a stored setting reached the server", async () => {
    const env = await offlineEnv({ SKILL_SOURCE_SETTING: "" });
    const folder = env.SKILL_SUMMON_CACHE_DIR!;
    // The live catalog, and saving it there, stay as they are.
    expect(await resolveIndex({ env, fetchFn: liveIndex })).toMatchObject({ source: DEFAULT_SKILL_SOURCE, readPath: "live-http", canonicalTree: true });

    const outcome = await summon(createConfiguredService({ env, fetchFn: noNetwork }), await session(), { query: ID, preview: true });
    expect(outcome.source).toBe(folder);
    expect(outcome.ranking).toMatchObject({ source: folder, readPath: "persisted-cache", canonicalTree: false });
    expect(outcome.sourceNote).toBe(
      `The skills were read from the copy saved in the folder ${folder} (SKILL_SUMMON_CACHE_DIR) at ${outcome.ranking.cachedAt}, because the live catalog at ${DEFAULT_SKILL_SOURCE} gave no usable answer.`,
    );
    expect(outcome.ranking.disclosure).toContain(`the copy saved in the folder ${folder} (cached ${outcome.ranking.cachedAt}; NOT the canon Tree)`);
    expect(outcome.arbor.corpus.canonical).toBe(false);
    expect(resolveGateCard({ skillId: ID, source: outcome.source, canonicalTree: outcome.ranking.canonicalTree }).localFolder).toBe(outcome.source);
  });

  it("the default cache folder stays as it is there", async () => {
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", undefined);
    vi.stubEnv("TMPDIR", await tempDir());
    const env = { SKILL_SOURCE_SETTING: "" };
    await resolveIndex({ env, fetchFn: liveIndex });
    expect(await resolveIndex({ env, fetchFn: noNetwork })).toMatchObject({ source: DEFAULT_SKILL_SOURCE, readPath: "persisted-cache", canonicalTree: true });
  });

  it("saved Arbor records do not stand in for the Tree's there", async () => {
    const env = await offlineEnv();
    await new TreeCache({ env }).writeArborPublication(arborDocuments([]), DEFAULT_SKILL_SOURCE, null);
    const read = async (extra: Record<string, string>) => {
      const service = createConfiguredService({ env: { ...env, ...extra }, fetchFn: liveIndex });
      return (await service.resolveArbor(await service.skillIndex())).readPath;
    };
    expect(await read({})).toBe("persisted-cache");
    expect(await read({ SKILL_SOURCE_SETTING: "" })).toBe("bundled-last-resort");
  });

  it("saved skill files do not stand in for the live ones there, and are read only when asked for as such", async () => {
    const skill = await tempDir();
    await writeFile(path.join(skill, "SKILL.md"), "# Release notes\n");
    const identity = { repoUrl: "https://github.com/acme/release-notes.git", commit: "a".repeat(40), subpath: "." };
    expect(await new PayloadCache().store(identity, skill)).toBe(true);
    expect(await new PayloadCache().lookup(identity)).toBeDefined();
    expect(await new PayloadCache().savedCopy(identity)).toBeUndefined();

    vi.stubEnv("SKILL_SOURCE_SETTING", "");
    expect(await new PayloadCache().store(identity, skill)).toBe(true);
    expect(await new PayloadCache().lookup(identity)).toBeUndefined();
    expect(await new PayloadCache().savedCopy(identity)).toBeDefined();
    vi.stubEnv("SKILL_SUMMON_CACHE_DIR", undefined);
    vi.stubEnv("TMPDIR", await tempDir());
    await new PayloadCache().store(identity, skill);
    expect(await new PayloadCache().lookup(identity)).toBeDefined();
  });
});

type Result = { isError?: boolean; structuredContent?: Record<string, unknown> };

/** A session with a live campaign, and what the person was asked. */
async function campaign(service: GaiaService, elicit: ElicitationClient) {
  const active = await session();
  vi.stubEnv("SKILL_SUMMON_SESSION", active.root);
  const notes: string[] = [];
  const server = createSkillSummonMcpServer({ service, elicit, onSourceNote: (note) => notes.push(note) });
  const client = new Client({ name: "local-folder-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanups.push(() => client.close(), () => server.close());
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Result;
  const planned = await call("campaign", {
    op: "plan",
    goal: "Ship",
    strategy: "Write, check.",
    phases: [{ name: "Write", rung: "high", queries: ["release notes"], skills: [], units: ["Notes"] }],
    acceptanceCommands: ["npm test"],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 1,
  });
  expect(planned.isError).not.toBe(true);
  return { call, notes };
}

describe.skipIf(process.platform === "win32")("skill files saved in a SKILL_SUMMON_CACHE_DIR folder, with no network (#391, SPEC 3.3)", () => {
  const COMMIT = "a".repeat(40);
  const serves = (link: string): typeof fetch => async (url) =>
    String(url).endsWith("/skill-index.json") ? new Response(JSON.stringify(index(false, link))) : new Response("", { status: 404 });
  const catalog = serves(`https://github.com/acme/release-notes/blob/${COMMIT}/SKILL.md`);
  const summonedIds = (result: Result) => (result.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id);

  async function repository(frontmatter = ""): Promise<void> {
    const repoPath = await tempDir();
    await writeFile(path.join(repoPath, "SKILL.md"), `---\nname: release-notes\ndescription: Drafts release notes.\n${frontmatter}---\n# Release notes\n`);
    await writeFile(path.join(repoPath, "live.md"), "live\n");
    clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: false, commit: COMMIT });
  }

  /** One summon with the network, and then none. The folder is where a stored setting reached the server. */
  async function summonedBefore({ setting = true, frontmatter = "" } = {}) {
    // The real one: a fixed commit needs no network.
    const actual = await vi.importActual<typeof import("../src/summon/clone.js")>("../src/summon/clone.js");
    clone.resolveRemoteCommit.mockImplementation(actual.resolveRemoteCommit);
    vi.stubEnv("SKILL_SOURCE_SETTING", setting ? "" : undefined);
    const folder = process.env.SKILL_SUMMON_CACHE_DIR!;
    const env = { SKILL_SUMMON_CACHE_DIR: folder, ...(setting ? { SKILL_SOURCE_SETTING: "" } : {}) };
    await repository(frontmatter);
    const live = await summon(createConfiguredService({ env, fetchFn: catalog }), await session(), { query: ID });
    expect(live.summoned[0]).toMatchObject({ source: DEFAULT_SKILL_SOURCE, cacheSource: "remote" });
    clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
    return { env, folder };
  }

  it("come in when the person asks by hand, named as that folder's copy and not canonical", async () => {
    const { env, folder } = await summonedBefore();
    for (const fetchFn of [noNetwork, catalog]) {
      const active = await session();
      const service = createConfiguredService({ env, fetchFn });
      const outcome = await summon(service, active, { query: ID, surface: "any" });
      expect(outcome.skipped).toEqual([]);
      const [skill] = outcome.summoned;
      expect(skill).toMatchObject({ id: ID, source: folder, savedCopy: true, canonicalTree: false, cacheSource: "payload", arbor: { canonicalSource: false, contentSha256: null } });
      expect(outcome.sourceNote).toContain(
        `The files of ${ID} were read from the copy saved in the folder ${folder} (SKILL_SUMMON_CACHE_DIR), because the live copy could not be fetched. That copy is not canonical.`,
      );
      expect(skill!.card).toContain(`Source: ${JSON.stringify(folder)} (the copy of its files saved in this folder, NOT the canonical ones; the live copy could not be fetched)`);

      // Asked for again, the live copy is tried again, and takes its place when it is there.
      expect((await summon(service, active, { query: ID, surface: "any" })).summoned[0]).toMatchObject({ savedCopy: true, source: folder });
      await writeFile(path.join(skill!.path, "only-saved.md"), "");
      await repository();
      const again = (await summon(service, active, { query: ID })).summoned[0]!;
      expect(again.savedCopy).toBeUndefined();
      expect(again.cacheSource).toBe("remote");
      expect((await readdir(again.path)).sort()).toEqual(["SKILL.md", "live.md"]);
      clone.ensureCachedRepo.mockReset().mockRejectedValue(new Error("no network"));
    }
  });

  it("stay the skill's own where no setting reached the server, because only the person sets the folder there", async () => {
    const { env } = await summonedBefore({ setting: false });
    const outcome = await summon(createConfiguredService({ env, fetchFn: catalog }), await session(), { query: ID });
    expect(outcome.summoned[0]).toMatchObject({ source: DEFAULT_SKILL_SOURCE, cacheSource: "payload" });
    expect(outcome.sourceNote).toBeUndefined();
  });

  for (const [what, online] of [["the catalog", true], ["nothing", false]] as const) {
    for (const humanLed of [false, true]) {
      it(`never come in automatically in a campaign, and do when the person says yes (${what} online, ${humanLed ? "human-led" : "no lane"})`, async () => {
        const { env, folder } = await summonedBefore({ frontmatter: humanLed ? "disable-model-invocation: true\n" : "" });
        const asked: string[] = [];
        let answer = "No";
        const { call, notes } = await campaign(createConfiguredService({ env, fetchFn: online ? catalog : noNetwork }), async (request) => {
          asked.push(request.message);
          return { action: "accept", content: { answer } };
        });
        const automatic = async () => {
          const result = await call("summon", { query: ID, surface: "hell" });
          expect(result.isError).toBe(true);
          return result.structuredContent!.error as { code: string; message: string };
        };
        const both = online && humanLed; // the files are read before the question only when the catalog did not decide it
        const refusal = await automatic();
        expect(refusal.code).toBe("local-folder");
        expect(refusal.message).toBe(
          `${online ? "The live copy could not be fetched, and the saved one of " : ""}${ID} ${both ? "is human-led and " : ""}comes from a local folder, not from the canonical Skill Tree, so it is not summoned automatically; the person can ask for it by name.`,
        );
        expect((await call("summon", { query: ID, surface: "any" })).isError).toBe(true);
        expect(asked).toEqual([online
          ? `Use ${ID} now? ${both ? "It is a human-led skill. " : ""}The live copy of ${ID} could not be fetched. The copy saved in the folder ${JSON.stringify(folder)} would be used, and it is not canonical.`
          : `Use ${ID} now? It comes from the local folder ${JSON.stringify(folder)}, not from the canonical Skill Tree.`]);

        answer = "Yes";
        const byHand = await call("summon", { query: ID, surface: "any" });
        expect(summonedIds(byHand)).toEqual([ID]);
        expect(notes.at(-1)).toContain(`the copy saved in the folder ${folder} (SKILL_SUMMON_CACHE_DIR), because the live copy could not be fetched`);
        // Now in the session, and still not for the automatic path.
        expect((await automatic()).code).toBe("local-folder");
        expect(asked).toHaveLength(2);
      });
    }
  }
});

describe.skipIf(process.platform === "win32")("a local folder in an Ultra campaign (#391, SPEC 3.3)", () => {
  /** The skill's own files, already on this machine from an earlier read of its repository. */
  async function savedRepository(): Promise<string> {
    const repoPath = await tempDir();
    await writeFile(path.join(repoPath, "SKILL.md"), "---\nname: release-notes\ndescription: Drafts release notes.\n---\n# Release notes\n");
    clone.resolveRemoteCommit.mockResolvedValue("a".repeat(40));
    clone.ensureCachedRepo.mockResolvedValue({ path: repoPath, cloneSeconds: 0, warm: true, commit: "a".repeat(40) });
    return repoPath;
  }

  async function skillRepository(): Promise<string> {
    const root = await tempDir();
    await mkdir(path.join(root, "release-notes"), { recursive: true });
    await writeFile(path.join(root, "release-notes", "SKILL.md"), "---\nname: release-notes\ndescription: Drafts release notes from merged work.\n---\n# Release notes\n");
    return root;
  }

  for (const kind of ["Tree folder", "skill repository"] as const) {
    it(`${kind}: refuses an automatic summon in one line, and delivers the one the person asks for, with no network`, async () => {
      if (kind === "Tree folder") await savedRepository();
      const folder = kind === "Tree folder" ? await treeFolder() : await skillRepository();
      const env = await offlineEnv(kind === "Tree folder" ? { SKILL_TREE_LOCAL_PATH: folder } : { SKILL_SOURCE: folder });
      const asked: string[] = [];
      let answer = "No";
      const { call, notes } = await campaign(createConfiguredService({ env, fetchFn: noNetwork }), async (request) => {
        asked.push(request.message);
        return { action: "accept", content: { answer } };
      });

      const automatic = await call("summon", { query: "release-notes", surface: "hell" });
      expect(automatic.isError).toBe(true);
      const error = automatic.structuredContent!.error as { code: string; message: string; skillId: string };
      expect(error.code).toBe("local-folder");
      expect(error.message).toBe(`${error.skillId} comes from a local folder, not from the canonical Skill Tree, so it is not summoned automatically; the person can ask for it by name.`);
      expect(asked).toEqual([]);

      expect((await call("summon", { query: "release-notes", surface: "any" })).isError).toBe(true);
      expect(asked).toEqual([`Use ${error.skillId} now? It comes from the local folder ${JSON.stringify(folder)}, not from the canonical Skill Tree.`]);

      answer = "Yes";
      const byHand = await call("summon", { query: "release-notes", surface: "any" });
      expect(byHand.isError).not.toBe(true);
      expect((byHand.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id)).toEqual([error.skillId]);
      if (kind === "Tree folder") expect(notes.at(-1)).toContain("SKILL_TREE_LOCAL_PATH");
      // The answer held for that one summon.
      expect((await call("summon", { query: "release-notes", surface: "hell", limit: 1 })).isError).toBe(true);
    });
  }

  it("a suite the person asks for comes with its parts", async () => {
    await savedRepository();
    const env = await offlineEnv({ SKILL_TREE_LOCAL_PATH: await treeFolder([], true) });
    const { call } = await campaign(createConfiguredService({ env, fetchFn: noNetwork }), async () => ({ action: "accept", content: { answer: "Yes" } }));
    const result = await call("summon", { query: SUITE, surface: "any" });
    expect(result.isError).not.toBe(true);
    expect((result.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id)).toEqual(expect.arrayContaining([ID, SUITE]));
  });

  it("outside a campaign it is delivered without a question, with no network", async () => {
    await savedRepository();
    const service = createConfiguredService({ env: await offlineEnv({ SKILL_TREE_LOCAL_PATH: await treeFolder() }), fetchFn: noNetwork });
    const outcome = await summon(service, await session(), { query: ID });
    expect(outcome.summoned.map((skill) => skill.id)).toEqual([ID]);
  });

  /** Two refusals in a campaign, then the same summon after the person stopped it from the form. */
  async function beforeAndAfterStop(base: string) {
    const fetchFn: typeof fetch = async (url) => String(url) === `${base}/graph/arbor/skill-index.json` ? new Response(JSON.stringify(index())) : new Response("", { status: 404 });
    const service = createConfiguredService({ env: await offlineEnv({ GAIASKILLTREE_BASE_URL: base }), fetchFn });
    const { call } = await campaign(service, async () => ({ action: "accept", content: { answer: "Stop" } }));
    const errors: unknown[] = [];
    for (const surface of ["hell", "any"]) errors.push((await call("summon", { query: ID, surface })).structuredContent?.error);
    await call("campaign", { op: "approve" });
    const after = await call("summon", { query: ID, surface: "any" });
    return { errors, after: (after.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id) };
  }

  it("a skill from another website comes in once the campaign is stopped, as the refusal says", async () => {
    await savedRepository();
    const { errors, after } = await beforeAndAfterStop("https://tree.invalid");
    const message = `${ID} comes from a source outside the canonical Skill Tree, so a campaign does not summon it. The person can ask for it once this campaign is finished or stopped.`;
    expect(errors).toMatchObject([{ code: "external-source", message }, { code: "external-source", message }]);
    expect(after).toEqual([ID]);
  });

  it("a skill whose SKILL.md cannot be read comes in neither way, and the refusal promises nothing", async () => {
    const repoPath = await savedRepository();
    await rename(path.join(repoPath, "SKILL.md"), path.join(repoPath, "other.md"));
    await symlink("other.md", path.join(repoPath, "SKILL.md"));
    const { errors, after } = await beforeAndAfterStop(DEFAULT_SKILL_SOURCE);
    const message = `${ID}'s SKILL.md could not be read (SKILL.md resolves outside the skill directory), so it is not summoned.`;
    expect(errors).toMatchObject([{ code: "payload-uninspectable", message }, { code: "payload-uninspectable", message }]);
    expect(after).toEqual([]);
  });

  it("a folder's skill that is also human-led: the one question says both", async () => {
    await savedRepository();
    const folder = await treeFolder([claim({ facet: "human-led" })]);
    const env = await offlineEnv({ SKILL_TREE_LOCAL_PATH: folder });
    const asked: string[] = [];
    const { call } = await campaign(createConfiguredService({ env, fetchFn: noNetwork }), async (request) => {
      asked.push(request.message);
      return { action: "accept", content: { answer: "Yes" } };
    });
    const result = await call("summon", { query: ID, surface: "any" });
    expect((result.structuredContent!.summoned as { id: string }[]).map((skill) => skill.id)).toEqual([ID]);
    expect(asked).toEqual([`Use ${ID} now? It is a human-led skill, and it comes from the local folder ${JSON.stringify(folder)}, not from the canonical Skill Tree.`]);
  });

  it("a skill id the plan cleared was cleared for the Tree's skill, not for a folder's", () => {
    const gate = (source: string, canonicalTree: boolean) => evaluateUltraGate({
      card: resolveGateCard({ skillId: ID, doc: { invocation: "human" }, source, canonicalTree }),
      requestPath: "automatic",
      humanLedAllowed: [ID],
      plannedSkills: [ID],
    });
    expect(gate(DEFAULT_SKILL_SOURCE, true).allowed).toBe(true);
    expect(gate("/work/tree", false)).toMatchObject({ allowed: false, code: "local-folder" });
  });
});
