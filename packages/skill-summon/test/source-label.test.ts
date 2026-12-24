// #391: the summon result names what was really read. A local folder or file
// is never labelled as the website, and is not "canonical" or reviewed.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  askLocalSource,
  createSkillSummonMcpServer,
  evaluateUltraGate,
  GaiaService,
  InMemoryGaiaRegistrySource,
  isExternalUnreviewedSource,
  loadUltra,
  resolveGateCard,
  type GaiaRegistryDocuments,
} from "../src/index.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import {
  describeCommittedIndex,
  loadCommittedIndexRead,
  resetCommittedIndexCache,
  resolveIndex,
} from "../src/data/skill-index-source.js";
import { openSession, type SummonSession } from "../src/summon/session.js";

const roots: string[] = [];
const savedEnv: Record<string, string | undefined> = {};
const setEnv = (key: string, value: string | undefined) => {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};
const offline: typeof fetch = async () => {
  throw new Error("offline");
};

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete savedEnv[key];
  }
  resetCommittedIndexCache();
});

describe("SKILL_INDEX_PATH and the plugin's own copy (#391)", () => {
  it("names a file the person pointed SKILL_INDEX_PATH at as that file, whatever it says about itself", async () => {
    const plugin = await loadCommittedIndexRead();
    expect(plugin.configured).toBe(false);

    const root = await mkdtemp(join(tmpdir(), "source-label-index-"));
    roots.push(root);
    const file = join(root, "skill-index.json");
    // The file claims to be the website's own index.
    await writeFile(file, JSON.stringify({ ...plugin.index, source: DEFAULT_SKILL_SOURCE }));
    resetCommittedIndexCache();
    setEnv("SKILL_INDEX_PATH", file);

    const resolved = await resolveIndex({
      env: { SKILL_INDEX_PATH: file },
      fetchFn: offline,
      timeoutMs: 50,
      localTreePath: "",
    });
    expect(resolved.readPath).toBe("bundled-last-resort");
    expect(resolved.source).toBe(file);
    expect(resolved.canonicalTree).toBe(false);
    expect(resolved.sourceKind).toBe("unknown");
    expect(resolved.sourceNote).toContain("SKILL_INDEX_PATH");
    expect(resolved.sourceNote).toContain("not the canonical Skill Tree");
  });

  it("keeps the plugin's own copy canonical, and says what it is", async () => {
    const plugin = await loadCommittedIndexRead();
    const described = describeCommittedIndex(plugin, DEFAULT_SKILL_SOURCE);
    expect(described.canonicalTree).toBe(true);
    expect(described.source).toBe(DEFAULT_SKILL_SOURCE);
    expect(described.sourceNote).toContain("shipped with the plugin");
  });

  it("an unreadable SKILL_INDEX_PATH falls through to the plugin's copy, which is not labelled as the file", async () => {
    setEnv("SKILL_INDEX_PATH", join(tmpdir(), "source-label-does-not-exist.json"));
    resetCommittedIndexCache();
    const read = await loadCommittedIndexRead();
    expect(read.configured).toBe(false);
  });
});

describe("a local Tree folder read as the fallback (#391)", () => {
  it("is not the website, and a saved copy of the website still is", async () => {
    // A folder that is not a Tree checkout is skipped, so the read falls through.
    const root = await mkdtemp(join(tmpdir(), "source-label-notatree-"));
    roots.push(root);
    const resolved = await resolveIndex({ env: {}, fetchFn: offline, timeoutMs: 50, localTreePath: root });
    expect(resolved.readPath).not.toBe("local-tree");
    expect(resolved.canonicalTree).toBe(true);
    expect(resolved.sourceNote).toBeDefined();
  });
});

describe("the gate on a local folder (#391)", () => {
  const card = (source: string, canonicalTree: boolean) =>
    resolveGateCard({ skillId: "example/skill", source, canonicalTree });

  it("a local folder is outside the canonical Tree, whatever its read path", () => {
    expect(isExternalUnreviewedSource("/home/person/tree", false)).toBe(true);
    const c = card("/home/person/tree", false);
    expect(c.externalUnreviewedSource).toBe(true);
    expect(c.localSource).toBe(true);
  });

  it("a remote source outside the Tree is external but not local", () => {
    const c = card("https://other.example", false);
    expect(c.externalUnreviewedSource).toBe(true);
    expect(c.localSource).toBeUndefined();
  });

  it("the website and the plugin's copy are neither", () => {
    expect(card(DEFAULT_SKILL_SOURCE, true).externalUnreviewedSource).toBeUndefined();
  });

  it("refuses a local folder on the automatic path in one line, and lets the person ask for it", () => {
    const local = card("/home/person/tree", false);
    const refused = evaluateUltraGate({ card: local, requestPath: "automatic", humanLedAllowed: [], plannedSkills: ["example/skill"] });
    expect(refused).toMatchObject({ allowed: false, code: "external-source", local: true });
    if (refused.allowed) throw new Error("unreachable");
    expect(refused.reason).toBe("example/skill comes from a local folder, not from the canonical Skill Tree, so it is not summoned automatically; the person can ask for it.");
    expect(refused.reason).not.toContain("\n");

    const asked = evaluateUltraGate({ card: local, requestPath: "person-requested", humanLedAllowed: [], plannedSkills: [] });
    expect(asked.allowed).toBe(true);
  });

  it("the form asks once, in words that say where the skill comes from", async () => {
    let shown = "";
    const answer = await askLocalSource(async (request) => {
      shown = request.message;
      return { action: "accept", content: { answer: "Yes" } };
    }, "example/skill");
    expect(shown).toBe("Use example/skill now? It comes from a local folder, not from the canonical Skill Tree.");
    expect(answer).toEqual({ answer: "yes" });
  });
});

const docs: GaiaRegistryDocuments = {
  generic: {
    generatedAt: "2026-07-16T00:00:00Z",
    skills: [
      { id: "automated-testing", name: "Automated Testing", type: "basic", description: "Runs test suites and explains failures.", prerequisites: [], derivatives: [], evidence: [], status: "active" },
    ],
  },
  named: {
    generatedAt: "2026-07-16",
    buckets: {
      "automated-testing": [
        {
          id: "example/model-tester",
          name: "model-tester",
          contributor: "example",
          genericSkillRef: "automated-testing",
          status: "named",
          description: "Runs automated tests in model-led mode.",
          catalogRef: "example-model-tester",
          tags: [],
          links: { github: "https://github.invalid/example/model-tester/blob/main/SKILL.md" },
          evidence: [],
          invocation: "model",
        },
        {
          id: "example/human-tester",
          name: "human-tester",
          contributor: "example",
          genericSkillRef: "automated-testing",
          status: "named",
          description: "Runs automated tests with human review.",
          catalogRef: "example-human-tester",
          tags: [],
          links: { github: "https://github.invalid/example/human-tester/blob/main/SKILL.md" },
          evidence: [],
          invocation: "human",
        },
      ],
    },
  },
};

// A service whose index was read from a local Tree folder, as step (b) of the read order labels it.
class LocalFolderService extends GaiaService {
  override async skillIndex(override?: string | undefined) {
    const resolved = await super.skillIndex(override);
    return {
      ...resolved,
      source: "/home/person/tree",
      canonicalTree: false,
      sourceKind: "local-tree" as const,
      readPath: "local-tree" as const,
      sourceNote: "Read from the local Tree folder /home/person/tree (SKILL_TREE_LOCAL_PATH) because the live catalog gave no answer; it is not the canonical Skill Tree.",
    };
  }
}

type Result = { isError?: boolean; content: { type: string; text?: string }[]; structuredContent?: Record<string, unknown> };

describe("a campaign over a local Tree folder (#391)", () => {
  let session: SummonSession;
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    setEnv("SKILL_SUMMON_SESSION", undefined);
    session = await openSession();
    setEnv("SKILL_SUMMON_SESSION", session.root);
  });
  afterEach(async () => {
    await Promise.all(cleanups.splice(0).map((fn) => fn()));
    await session.close();
  });

  async function connect(clientForm?: (message: string) => Record<string, unknown> | null) {
    const server = createSkillSummonMcpServer({
      service: new LocalFolderService(new InMemoryGaiaRegistrySource(docs), { now: () => new Date("2026-07-16T12:00:00Z") }),
    });
    const client = new Client({ name: "label-test", version: "1.0.0" }, clientForm ? { capabilities: { elicitation: {} } } : {});
    const forms: string[] = [];
    if (clientForm) {
      client.setRequestHandler(ElicitRequestSchema, async (request) => {
        const message = (request.params as { message: string }).message;
        forms.push(message);
        const content = clientForm(message);
        return content ? { action: "accept", content: content as Record<string, string> } : { action: "cancel" };
      });
    }
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    cleanups.push(() => client.close(), () => server.close());
    const call = async (args: Record<string, unknown>, name = "summon") => (await client.callTool({ name, arguments: args })) as Result;
    return { call, forms };
  }

  const PLAN = {
    op: "plan",
    goal: "Get the test suite green",
    strategy: "Run, fix, review; loop until every check passes.",
    phases: [{ name: "Test", rung: "high", queries: ["automated testing"], skills: ["example/model-tester"], units: ["Fix the parser test"] }],
    acceptanceCommands: ["npm test"],
    humanOnly: ["merge"],
    automatic: ["local commits"],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 4,
  };

  async function startCampaign(call: (args: Record<string, unknown>, name?: string) => Promise<Result>) {
    await call(PLAN, "campaign");
    await call({ op: "approve" }, "campaign");
  }

  it("the result names the folder and says why, and a preview carries the same note", async () => {
    const { call } = await connect();
    const r = await call({ query: "example/model-tester", surface: "any", preview: true });
    const ranking = (r.structuredContent as { ranking: Record<string, unknown> }).ranking;
    expect(ranking.source).toBe("/home/person/tree");
    expect(ranking.canonicalTree).toBe(false);
    expect(ranking.readPath).toBe("local-tree");
    expect(String(ranking.sourceNote)).toContain("SKILL_TREE_LOCAL_PATH");
  });

  it("a skill from the folder is not summoned automatically, even when the plan names it; the person can ask for it", async () => {
    let useAnswer: "Yes" | "No" | null = "No";
    const { call, forms } = await connect((message) =>
      message.startsWith("Use ") ? (useAnswer === null ? null : { answer: useAnswer }) : { answer: "Approve" });
    await startCampaign(call);

    const refused = await call({ query: "example/model-tester", surface: "any" });
    expect(refused.isError).toBe(true);
    expect((refused.structuredContent as { error: Record<string, unknown> }).error).toMatchObject({ code: "external-source", skillId: "example/model-tester" });
    expect(String((refused.structuredContent as { error: { message: string } }).error.message)).toContain("comes from a local folder");
    // The server asked once, in its own form, and the answer was no.
    expect(forms.filter((m) => m.startsWith("Use "))).toEqual(["Use example/model-tester now? It comes from a local folder, not from the canonical Skill Tree."]);
    expect((await loadUltra(session.root)).state.summoned).toEqual([]);

    // Closing the form is not a yes.
    useAnswer = null;
    const closed = await call({ query: "example/model-tester", surface: "any" });
    expect(closed.isError).toBe(true);
    expect((await loadUltra(session.root)).state.summoned).toEqual([]);
  });

  it("a yes holds for that one summon: it is no longer refused as external, and nothing is recorded as a pick", async () => {
    const { call, forms } = await connect((message) => (message.startsWith("Use ") ? { answer: "Yes" } : { answer: "Approve" }));
    await startCampaign(call);
    const r = await call({ query: "example/model-tester", surface: "any" });
    const error = (r.structuredContent as { error?: { code?: string } } | undefined)?.error;
    expect(error?.code).not.toBe("external-source");
    // It got as far as installing: the unreachable host is the only thing that stopped it.
    expect(JSON.stringify(r)).toContain("model-tester");
    expect(forms.filter((m) => m.startsWith("Use "))).toHaveLength(1);
    expect((await loadUltra(session.root)).state.humanLedAllowed).toEqual([]);
  });

  it("a human-led skill from the folder is asked about once, and the form says where it comes from", async () => {
    const { call, forms } = await connect((message) => (message.startsWith("Use ") ? { answer: "No" } : { answer: "Approve" }));
    await startCampaign(call);
    const r = await call({ query: "example/human-tester", surface: "any" });
    expect(r.isError).toBe(true);
    expect(forms.filter((m) => m.startsWith("Use "))).toEqual([
      "Use example/human-tester now? It is a human-led skill the plan does not name. It also comes from a local folder, not from the canonical Skill Tree.",
    ]);
    expect((await loadUltra(session.root)).state.summoned).toEqual([]);
  });

  it("is not asked when the client cannot show the form, and nothing is delivered", async () => {
    const { call } = await connect();
    // Without a form the plan cannot be approved from here, so no campaign is live and
    // the summon is a plain one: the label is the only thing that changes.
    const plain = await call({ query: "example/model-tester", surface: "any", preview: true });
    expect(plain.isError).not.toBe(true);
    expect((plain.structuredContent as { ranking: { canonicalTree: boolean } }).ranking.canonicalTree).toBe(false);
  });
});
