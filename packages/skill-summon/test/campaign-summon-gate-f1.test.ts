import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CAMPAIGN_STATES,
  CampaignGateDecisions,
  CampaignGateRefusalCodes,
  CampaignPhases,
  CampaignStates,
  ElicitationActions,
  EngineOps,
  MULTIPLEXER_ENV_VARS,
  OperatorDecisionChoices,
  OperatorVerbs,
  createCampaignEngineAdapter,
  createCampaignEngineEvent,
  createCampaignOperatorAdapter,
  createCampaignOperatorEvent,
  initialCampaignState,
  parseCampaignCharter,
  type CampaignCharter,
  type CampaignManifest,
  type CampaignState,
} from "skill-zero";

import {
  CampaignStore,
  GaiaService,
  InMemoryGaiaRegistrySource,
  createSkillSummonMcpServer,
  evaluateSummonGate,
  executeOpen,
  executeOperatorDecide,
  executePropose,
  executeRecon,
  executeReport,
  type GaiaRegistryDocuments,
} from "../src/index.js";
import { CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE } from "../src/campaign/store.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { executeNext } from "../src/campaign/ops/next.js";
import { SummonSession, type SessionManifest } from "../src/summon/session.js";

const execFileAsync = promisify(execFile);
const DEAD_FIXTURE_PID = 99_999_999;

const TRACKED_ENV_KEYS = [
  "CLAUDE_CODE_SESSION_ID",
  "SKILL_SUMMON_SESSION",
  "SKILL_SUMMON_CACHE_DIR",
  "TMPDIR",
  "TMP",
  "TEMP",
] as const;

type TrackedEnvKey = (typeof TRACKED_ENV_KEYS)[number];

const hostTmpdir = tmpdir();
let savedEnv: Record<TrackedEnvKey, string | undefined>;
let testNamespace: string | undefined;
const closeCallbacks: Array<() => Promise<void>> = [];

beforeEach(async () => {
  savedEnv = {
    CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID,
    SKILL_SUMMON_SESSION: process.env.SKILL_SUMMON_SESSION,
    SKILL_SUMMON_CACHE_DIR: process.env.SKILL_SUMMON_CACHE_DIR,
    TMPDIR: process.env.TMPDIR,
    TMP: process.env.TMP,
    TEMP: process.env.TEMP,
  };

  testNamespace = await mkdtemp(path.join(hostTmpdir, "skill-summon-f1-"));
  process.env.TMPDIR = testNamespace;
  process.env.TMP = testNamespace;
  process.env.TEMP = testNamespace;
  process.env.SKILL_SUMMON_CACHE_DIR = path.join(testNamespace, "payload-cache");
  delete process.env.SKILL_SUMMON_SESSION;
  delete process.env.CLAUDE_CODE_SESSION_ID;
});

afterEach(async () => {
  await Promise.all(
    closeCallbacks.splice(0).map(async (close) => {
      try {
        await close();
      } catch {
        // Ensure cleanup completes even if transport is already closed.
      }
    }),
  );

  for (const key of TRACKED_ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  if (testNamespace) {
    const ns = testNamespace;
    testNamespace = undefined;
    await rm(ns, { recursive: true, force: true });
    await expect(access(ns)).rejects.toThrow();
  }
});

function requireNamespace(): string {
  if (!testNamespace) throw new Error("testNamespace was not initialized.");
  return testNamespace;
}

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of MULTIPLEXER_ENV_VARS) {
    env[key] = undefined;
  }
  return env;
}

async function createSkillRepo(
  baseDir: string,
  name: string,
  description: string,
): Promise<string> {
  const repoDir = path.join(baseDir, name);
  await mkdir(repoDir, { recursive: true });
  await writeFile(
    path.join(repoDir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`,
    "utf8",
  );
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  await execFileAsync("git", ["init", "-q"], { cwd: repoDir, env: gitEnv });
  await execFileAsync("git", ["add", "SKILL.md"], { cwd: repoDir, env: gitEnv });
  await execFileAsync(
    "git",
    ["commit", "-q", "--no-gpg-sign", "-m", "Add fixture skill"],
    { cwd: repoDir, env: gitEnv },
  );
  return repoDir;
}

async function buildFixtureDocs(namespace: string): Promise<GaiaRegistryDocuments> {
  const reposRoot = path.join(namespace, "repos");
  await mkdir(reposRoot, { recursive: true });

  const specs = [
    {
      dir: "planned",
      id: "example/planned-skill",
      name: "Planned Skill",
      description: "Planned deterministic coding helper planned-token-alpha.",
      tags: ["planned-token-alpha", "testing"],
      invocation: "model" as const,
    },
    {
      dir: "excluded",
      id: "example/excluded-skill",
      name: "Excluded Dangerous Helper",
      description: "Excluded utility excluded-token-gamma.",
      tags: ["excluded-token-gamma", "utility"],
      invocation: "model" as const,
    },
    {
      dir: "human",
      id: "example/human-led-skill",
      name: "Human Review Workshop",
      description: "Interactive human-led design review human-token-delta.",
      tags: ["human-token-delta", "review"],
      invocation: "human" as const,
    },
  ];

  const skills: GaiaRegistryDocuments["generic"]["skills"] = [];
  const buckets: GaiaRegistryDocuments["named"]["buckets"] = {};

  for (const spec of specs) {
    const repoDir = await createSkillRepo(reposRoot, spec.dir, spec.description);
    const genericId = `gen-${spec.dir}`;
    skills.push({
      id: genericId,
      name: spec.name,
      type: "basic",
      description: spec.description,
      prerequisites: [],
      derivatives: [],
      evidence: [],
      status: "active",
    });
    buckets[genericId] = [
      {
        id: spec.id,
        name: spec.name,
        contributor: "example",
        genericSkillRef: genericId,
        status: "named",
        description: spec.description,
        catalogRef: `cat-${spec.dir}`,
        tags: spec.tags,
        links: { github: repoDir },
        evidence: [],
        invocation: spec.invocation,
      },
    ];
  }

  return {
    generic: { generatedAt: "2026-11-19T00:00:00Z", skills },
    named: { generatedAt: "2026-11-19T00:00:00Z", buckets },
  };
}

function makeCharter(): CampaignCharter {
  const parsed = parseCampaignCharter({
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    revision: 1,
    goal: "F1 human-led gate verification",
    allowedSkills: ["example/planned-skill"],
    excludedSkills: ["example/excluded-skill"],
    queue: [
      {
        id: "wu-1",
        skill: "example/planned-skill",
        reconCitation: "recon-cit-1",
        phase: CampaignPhases.execution,
      },
    ],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 3,
    clauses: ["authority-split-enforced"],
    acceptanceCommands: ["npm run typecheck"],
  });
  if (!parsed) throw new Error("Failed to build valid charter");
  return parsed;
}

function makeManifest(): CampaignManifest {
  const reconId = "recon-f1-gate";
  return {
    schema: CAMPAIGN_SCHEMA_IDS.manifest,
    reconId,
    generatedAt: "2026-11-19T00:00:00Z",
    note: "reference data",
    entries: [
      {
        cardRef: "card-planned",
        id: "example/planned-skill",
        name: "Planned Skill",
        lane: {
          status: "present",
          lane: "model-led",
          invocation: "any",
          convergenceOnly: false,
        },
        arbor: {},
        convergenceOnly: false,
        relations: [],
        gap: "Execute planned work",
        gapIndex: 0,
        phase: CampaignPhases.execution,
        reconId,
      },
      {
        cardRef: "card-human",
        id: "example/human-led-skill",
        name: "Human Led Skill",
        lane: {
          status: "present",
          lane: "human-led",
          invocation: "human",
          convergenceOnly: true,
        },
        arbor: {},
        convergenceOnly: true,
        relations: [],
        gap: "Review gate",
        gapIndex: 1,
        phase: CampaignPhases.convergence,
        reconId,
      },
    ],
  } as unknown as CampaignManifest;
}

function makeSyntheticState(
  stateName: CampaignState["state"],
  approved: boolean,
): CampaignState {
  const base = initialCampaignState();
  if (stateName === CampaignStates.unarmed) return base;
  const recon = {
    schema: CAMPAIGN_SCHEMA_IDS.recon,
    findings: ["Recon finding"],
    citations: ["recon-cit-1"],
  };
  if (stateName === CampaignStates.recon) {
    return { ...base, state: CampaignStates.recon, recon };
  }
  const charter = makeCharter();
  return {
    ...base,
    state: stateName,
    recon,
    charter,
    queue: charter.queue,
    charterRevision: 1,
    approved,
    total: charter.queue.length,
    incident:
      stateName === CampaignStates.convergence
        ? {
            schema: CAMPAIGN_SCHEMA_IDS.incident,
            id: "inc-f1",
            description: "Human review needed",
            skills: ["example/planned-skill"],
            requiresPerson: true,
          }
        : null,
  };
}

async function listInstalledSkillDirs(sessionRoot: string): Promise<string[]> {
  const skillsDir = path.join(sessionRoot, "skills");
  try {
    return (await readdir(skillsDir)).sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function connectLiveServer(
  docs: GaiaRegistryDocuments,
  clientName: string,
) {
  // The fixture stands in for the canonical Tree: the source rule (D-047, Rule 3)
  // refuses automatic summons from any other source before the charter exclusion
  // (Rule 4) is reached, and this test is about the exclusion and human-led rules.
  const registry = new InMemoryGaiaRegistrySource(docs);
  const service = new GaiaService(
    {
      async load() {
        const snapshot = await registry.load();
        return {
          ...snapshot,
          source: { ...snapshot.source, rootUrl: DEFAULT_SKILL_SOURCE },
        };
      },
    },
    { now: () => new Date("2026-11-19T12:00:00Z") },
  );
  const server = createSkillSummonMcpServer({
    service,
    version: "0.0.0",
    enableCampaignTool: true,
    resolveSummonRequestPath: () => "automatic",
  });
  let currentClient = new Client({ name: clientName, version: "1.0.0" }, {});
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    currentClient.connect(clientTransport),
  ]);

  const resetConversation = async (nextClientName: string): Promise<Client> => {
    await currentClient.close();
    await server.close();
    const nextClient = new Client({ name: nextClientName, version: "1.0.0" }, {});
    const [nextClientTransport, nextServerTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(nextServerTransport),
      nextClient.connect(nextClientTransport),
    ]);
    currentClient = nextClient;
    return nextClient;
  };

  const close = async () => {
    await currentClient.close();
    await server.close();
  };
  closeCallbacks.push(close);
  return { service, client: currentClient, resetConversation, close };
}

const VALID_GOAL_CONTRACT = {
  goal: "F1 summon gate verification across states, compaction, and resume",
  workUniverse: ["packages/skill-summon/src/campaign/gate.ts"],
  repositories: ["gaia-research/gaia-skill-heaven"],
  acceptanceCommands: ["npm run typecheck"],
  humanOnlyOperations: ["merge", "publish"],
  stopConditions: ["any failed check"],
};

async function seedCampaignToState(
  sessionRoot: string,
  service: GaiaService,
  targetState: (typeof CAMPAIGN_STATES)[number],
): Promise<void> {
  if (targetState === "UNARMED") {
    const s0 = await CampaignStore.load(sessionRoot);
    await s0.append({ channel: "agent", op: AgentOps.status });
    const s = await CampaignStore.load(sessionRoot);
    expect(s.hasTrace).toBe(true);
    expect(s.state.state).toBe("UNARMED");
    return;
  }
  const env = cleanEnv();
  const session = await SummonSession.loadAt(sessionRoot, requireNamespace());
  const opened = await executeOpen(session, VALID_GOAL_CONTRACT);
  expect(opened.ok).toBe(true);

  const recon = await executeRecon(service, session, {
    gaps: ["planned-token-alpha"],
  });
  expect(recon.ok).toBe(true);
  if (!recon.ok) throw new Error("recon failed");
  if (targetState === "RECON") {
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("RECON");
    return;
  }

  const zeroBounds = targetState === "CONVERGENCE";
  const proposed = await executePropose(
    session,
    {
      reconId: recon.recon.reconId,
      arsenal: [recon.recon.gaps[0]!.candidates[0]!.cardRef],
      phases: ["phase-1"],
      excludedSkills: ["example/excluded-skill"],
      recoverLimit: zeroBounds ? 0 : 1,
      reopenLimit: zeroBounds ? 0 : 1,
      sessionRetention: 3,
    },
    { env },
  );
  expect(proposed.ok).toBe(true);
  if (targetState === "DECISIONS") {
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("DECISIONS");
    return;
  }

  const decided = await executeOperatorDecide(session, {
    elicit: async () => ({
      action: ElicitationActions.accept,
      content: { decision: OperatorDecisionChoices.approve },
    }),
    env,
  });
  expect(decided.ok).toBe(true);

  if (targetState === "EXECUTING") {
    const started = await executeNext(session);
    expect(started.ok).toBe(true);
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("EXECUTING");
    return;
  }

  if (targetState === "CONVERGENCE") {
    const started = await executeNext(session);
    expect(started.ok && started.unit).toBeTruthy();
    const unitId = started.ok && started.unit ? started.unit.id : "u1";
    const failed = await executeReport(session, {
      unitId,
      outcome: "fail",
      command: "npm run typecheck",
      output: "exhausted 0/0 bounds -> convergence",
    });
    expect(failed.ok).toBe(true);
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("CONVERGENCE");
    return;
  }

  if (targetState === "COMPLETED") {
    const started = await executeNext(session);
    expect(started.ok && started.unit).toBeTruthy();
    const unitId = started.ok && started.unit ? started.unit.id : "u1";
    const passed = await executeReport(session, {
      unitId,
      outcome: "pass",
      command: "npm run typecheck",
      output: "unit passed",
    });
    expect(passed.ok).toBe(true);
    const loaded = await CampaignStore.load(sessionRoot);
    const engCap = createCampaignEngineAdapter();
    await loaded.append(
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: EngineOps.complete,
        clause: "authority-split-enforced",
      }),
    );
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("COMPLETED");
    return;
  }

  const loaded = await CampaignStore.load(sessionRoot);
  if (targetState === "STOPPED_BY_USER") {
    const opCap = createCampaignOperatorAdapter();
    await loaded.append(
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: OperatorVerbs.stop,
      }),
    );
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("STOPPED_BY_USER");
    return;
  }

  if (targetState === "STOPPED_BY_POLICY") {
    const engCap = createCampaignEngineAdapter();
    await loaded.append(
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: EngineOps.policyStop,
        clause: "bounds-enforced",
      }),
    );
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("STOPPED_BY_POLICY");
    return;
  }

  if (targetState === "BLOCKED") {
    const engCap = createCampaignEngineAdapter();
    await loaded.append(
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: EngineOps.block,
        clause: "bounds-enforced",
      }),
    );
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("BLOCKED");
    return;
  }

  if (targetState === "ENDED_WITH_SESSION") {
    const engCap = createCampaignEngineAdapter();
    await loaded.append(
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: EngineOps.sessionEnd,
        clause: "bounds-enforced",
      }),
    );
    const s = await CampaignStore.load(sessionRoot);
    expect(s.state.state).toBe("ENDED_WITH_SESSION");
    return;
  }

  if (targetState === "FAILED_SAFE") {
    const tracePath = path.join(
      sessionRoot,
      CAMPAIGN_DIR_NAME,
      CAMPAIGN_TRACE_FILE,
    );
    const raw = await readFile(tracePath, "utf8");
    await writeFile(tracePath, `${raw}{"seq":999,"corrupt":true}\n`, "utf8");
    const s = await CampaignStore.load(sessionRoot);
    expect(s.corrupted).toBe(true);
    expect(s.state.state).toBe("FAILED_SAFE");
  }
}

describe("F1: real summon gate enforcement for human-led and excluded skills", () => {
  it("refuses automatic human-led and charter-excluded summons in every campaign state at the gate boundary", () => {
    const manifest = makeManifest();
    const scenarios = [
      ...CAMPAIGN_STATES.map((st) => ({
        label: st,
        state: makeSyntheticState(st, st === CampaignStates.executing),
      })),
      {
        label: "EXECUTING_UNAPPROVED",
        state: makeSyntheticState(CampaignStates.executing, false),
      },
    ];

    for (const scenario of scenarios) {
      const out = evaluateSummonGate({
        hasCampaign: true,
        campaignState: scenario.state,
        unit: { id: "wu-1", state: "active" },
        card: {
          skillId: "example/human-led-skill",
          lane: "human-led",
        },
        requestPath: "automatic",
        manifest,
      });
      expect(out.allowed, scenario.label).toBe(false);
      expect(out.decision, scenario.label).toBe(CampaignGateDecisions.refuse);
      if (!out.allowed) {
        expect(out.code, scenario.label).toBe(
          CampaignGateRefusalCodes.humanLedAutomatic,
        );
      }

      const excludedOut = evaluateSummonGate({
        hasCampaign: true,
        campaignState: scenario.state,
        unit: { id: "wu-1", state: "active" },
        card: {
          skillId: "example/excluded-skill",
          lane: "model-led",
        },
        requestPath: "automatic",
        manifest,
      });
      expect(excludedOut.allowed, `excluded-${scenario.label}`).toBe(false);
      expect(excludedOut.decision, `excluded-${scenario.label}`).toBe(
        CampaignGateDecisions.refuse,
      );
    }
  });

  it("refuses automatic human-led and charter-excluded summons across live MCP campaign states, after /compact, and after simulated resume", async () => {
    const ns = requireNamespace();
    const docs = await buildFixtureDocs(ns);

    for (const targetState of CAMPAIGN_STATES) {
      process.env.CLAUDE_CODE_SESSION_ID = `f1-state-${targetState}`;
      const conn = await connectLiveServer(docs, `f1-client-${targetState}`);
      const init = await conn.client.callTool({
        name: "summon",
        arguments: { query: "planned-token-alpha", preview: true },
      });
      const sessionRoot = (init.structuredContent as { sessionRoot: string })
        .sessionRoot;

      await seedCampaignToState(sessionRoot, conn.service, targetState);

      const res = await conn.client.callTool({
        name: "summon",
        arguments: { query: "human-token-delta" },
      });
      expect(res.isError, targetState).toBe(true);
      expect(
        (res.structuredContent as { error: { code: string } }).error.code,
        targetState,
      ).toBe(CampaignGateRefusalCodes.humanLedAutomatic);
      expect(await listInstalledSkillDirs(sessionRoot)).not.toContain(
        "example__human-led-skill",
      );

      if (targetState !== "UNARMED" && targetState !== "RECON") {
        const resExcluded = await conn.client.callTool({
          name: "summon",
          arguments: { query: "excluded-token-gamma" },
        });
        expect(resExcluded.isError, `excluded-${targetState}`).toBe(true);
        const excludedCode = (
          resExcluded.structuredContent as { error: { code: string } }
        ).error.code;
        expect(excludedCode, `excluded-${targetState}`).toBe(
          targetState === "FAILED_SAFE"
            ? CampaignGateRefusalCodes.notExecuting
            : CampaignGateRefusalCodes.charterExcluded,
        );
        expect(await listInstalledSkillDirs(sessionRoot)).not.toContain(
          "example__excluded-skill",
        );
      }

      await conn.close();
    }

    // Simulated /compact (fresh MCP client/conversation on same server + sessionRoot)
    // followed by simulated dead-PID resume (re-attach by CLAUDE_CODE_SESSION_ID).
    process.env.CLAUDE_CODE_SESSION_ID = "f1-compact-and-resume";
    const s1 = await connectLiveServer(docs, "f1-s1");
    const init = await s1.client.callTool({
      name: "summon",
      arguments: { query: "planned-token-alpha", preview: true },
    });
    const sessionRoot = (init.structuredContent as { sessionRoot: string })
      .sessionRoot;
    await seedCampaignToState(sessionRoot, s1.service, "EXECUTING");

    const manifestPath = path.join(sessionRoot, "session.json");
    const initialManifest = JSON.parse(
      await readFile(manifestPath, "utf8"),
    ) as SessionManifest;

    const compactedClient = await s1.resetConversation("f1-s1-after-compact");
    const compactHuman = await compactedClient.callTool({
      name: "summon",
      arguments: { query: "human-token-delta" },
    });
    expect(compactHuman.isError).toBe(true);
    expect(
      (compactHuman.structuredContent as { error: { code: string } }).error.code,
    ).toBe(CampaignGateRefusalCodes.humanLedAutomatic);

    const compactExcluded = await compactedClient.callTool({
      name: "summon",
      arguments: { query: "excluded-token-gamma" },
    });
    expect(compactExcluded.isError).toBe(true);
    expect(
      (compactExcluded.structuredContent as { error: { code: string } }).error
        .code,
    ).toBe(CampaignGateRefusalCodes.charterExcluded);

    const afterCompactDirs = await listInstalledSkillDirs(sessionRoot);
    expect(afterCompactDirs).not.toContain("example__human-led-skill");
    expect(afterCompactDirs).not.toContain("example__excluded-skill");

    // Simulated dead-PID resume
    await s1.close();
    await writeFile(
      manifestPath,
      JSON.stringify({ ...initialManifest, pid: DEAD_FIXTURE_PID }, null, 2),
      "utf8",
    );

    const resumed = await connectLiveServer(docs, "f1-s1-resumed");
    const resumedHuman = await resumed.client.callTool({
      name: "summon",
      arguments: { query: "human-token-delta" },
    });
    expect(resumedHuman.isError).toBe(true);
    expect(
      (resumedHuman.structuredContent as { error: { code: string } }).error.code,
    ).toBe(CampaignGateRefusalCodes.humanLedAutomatic);

    const resumedExcluded = await resumed.client.callTool({
      name: "summon",
      arguments: { query: "excluded-token-gamma" },
    });
    expect(resumedExcluded.isError).toBe(true);
    expect(
      (resumedExcluded.structuredContent as { error: { code: string } }).error
        .code,
    ).toBe(CampaignGateRefusalCodes.charterExcluded);

    const afterResumeDirs = await listInstalledSkillDirs(sessionRoot);
    expect(afterResumeDirs).not.toContain("example__human-led-skill");
    expect(afterResumeDirs).not.toContain("example__excluded-skill");
  });
});
