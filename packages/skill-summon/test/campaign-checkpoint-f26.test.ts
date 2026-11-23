import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import {
  AgentOps,
  CampaignStates,
  ElicitationActions,
  MULTIPLEXER_ENV_VARS,
  OperatorDecisionChoices,
  OperatorVerbs,
  UnitReportOutcomes,
  parseCampaignEvent,
  stepCampaign,
  type CampaignCharter,
} from "skill-zero";

import {
  CampaignStore,
  GaiaService,
  InMemoryGaiaRegistrySource,
  collectAllUnplannedSummons,
  collectUnshownUnplannedSummons,
  executeCheckpoint,
  executeIncident,
  executeNext,
  executeOpen,
  executeOperatorAmend,
  executeOperatorAnswer,
  executeOperatorDecide,
  executePropose,
  executeRecon,
  executeReport,
  executeStatus,
  renderCampaignFinalReport,
  renderUnplannedSummonsSection,
  type ElicitationFormRequest,
  type GaiaRegistryDocuments,
} from "../src/index.js";
import { CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE } from "../src/campaign/store.js";
import { displayUnplannedField } from "../src/campaign/render.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { authorityHits } from "../../../plugins/skill-heaven/scripts/render-ladder.mjs";

const tempDirs: string[] = [];

async function makeTempSession(): Promise<SummonSession> {
  const session = await openSession();
  tempDirs.push(session.root);
  return session;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of MULTIPLEXER_ENV_VARS) {
    env[key] = undefined;
  }
  return env;
}

function makeDocuments(): GaiaRegistryDocuments {
  return {
    generic: {
      generatedAt: "2026-11-15T00:00:00.000Z",
      skills: [
        {
          id: "security-audit",
          name: "Security Audit",
          type: "basic",
          description: "Audit code for security vulnerabilities and injection.",
          prerequisites: [],
          derivatives: [],
          evidence: [],
          status: "active",
        },
        {
          id: "typecheck-guard",
          name: "Typecheck Guard",
          type: "basic",
          description: "Verify TypeScript compilation and static invariants.",
          prerequisites: [],
          derivatives: [],
          evidence: [],
          status: "active",
        },
      ],
    },
    named: {
      generatedAt: "2026-11-15",
      buckets: {
        "security-audit": [
          {
            id: "audit/security-review",
            name: "Security Review",
            contributor: "audit",
            genericSkillRef: "security-audit",
            status: "named",
            description:
              "Audit code for security vulnerabilities and injection.",
            catalogRef: "audit-security-review",
            tags: ["security", "audit", "review"],
            links: {
              github:
                "https://github.com/gaia-research/skill-security/blob/main/SKILL.md",
            },
            evidence: [],
            invocation: "model",
          },
        ],
        "typecheck-guard": [
          {
            id: "qa/typecheck-guard",
            name: "Typecheck Guard",
            contributor: "qa",
            genericSkillRef: "typecheck-guard",
            status: "named",
            description: "Verify TypeScript compilation and static invariants.",
            catalogRef: "qa-typecheck-guard",
            tags: ["typescript", "verify", "guard"],
            links: {
              github:
                "https://github.com/gaia-research/skill-qa/blob/main/SKILL.md",
            },
            evidence: [],
            invocation: "model",
          },
        ],
      },
    },
  };
}

function makeService(): GaiaService {
  return new GaiaService(new InMemoryGaiaRegistrySource(makeDocuments()), {
    now: () => new Date("2026-11-16T12:00:00Z"),
  });
}

async function setupExecutingCampaign(session: SummonSession) {
  process.env.SKILL_SUMMON_SESSION = session.root;
  const service = makeService();
  const env = cleanEnv();

  const opened = await executeOpen(session, {
    goal: "Verify F26 agent checkpoints and unplanned summon visibility",
    workUniverse: ["packages/core/src/campaign", "packages/skill-summon/src/campaign"],
    repositories: ["gaia-research/gaia-skill-heaven"],
    acceptanceCommands: ["npm test"],
    humanOnlyOperations: ["merge"],
    stopConditions: ["verification failure"],
  });
  expect(opened.ok).toBe(true);

  const recon = await executeRecon(service, session, {
    gaps: ["security audit", "typescript verify"],
  });
  expect(recon.ok).toBe(true);
  if (!recon.ok) throw new Error("recon failed");
  for (const g of recon.recon.gaps) {
    expect(g.candidates.length, JSON.stringify(g)).toBeGreaterThan(0);
  }
  const cardRefs = recon.recon.gaps.map((g) => g.candidates[0]!.cardRef);
  const proposed = await executePropose(
    session,
    {
      reconId: recon.recon.reconId,
      arsenal: cardRefs,
      phases: ["p1", "p2"],
      recoverLimit: 1,
      reopenLimit: 1,
      sessionRetention: 5,
    },
    { env },
  );
  expect(proposed.ok).toBe(true);
  if (!proposed.ok) throw new Error("propose failed");

  const decided = await executeOperatorDecide(session, {
    env,
    elicit: async () => ({
      action: ElicitationActions.accept,
      content: { decision: OperatorDecisionChoices.approve },
    }),
  });
  expect(decided.ok).toBe(true);
  if (!decided.ok) throw new Error("decide failed");

  const store = await CampaignStore.load(session.root);
  return { session, store, charter: decided.charter! };
}

describe("F26: checkpoints are AgentOps and never clear unplanned summons", () => {
  it("vocabulary moves checkpoint from OperatorVerbs to AgentOps and rejects operator-channel checkpoint", async () => {
    expect(AgentOps.checkpoint).toBe("checkpoint");
    expect("checkpoint" in OperatorVerbs).toBe(false);

    expect(
      parseCampaignEvent({ channel: "operator", op: "checkpoint" }),
    ).toBeNull();
    expect(
      parseCampaignEvent({ channel: "agent", op: AgentOps.checkpoint }),
    ).toEqual({ channel: "agent", op: AgentOps.checkpoint });

    const session = await makeTempSession();
    const { store } = await setupExecutingCampaign(session);
    const stepped = stepCampaign(
      store.state,
      { channel: "operator", op: "checkpoint" },
      store.trace.length,
    );
    expect(stepped.entry.accepted).toBe(false);
    expect(stepped.state.state).toBe(CampaignStates.executing);
  });

  it("persisted trace containing an operator-channel checkpoint fails safe on load", async () => {
    const session = await makeTempSession();
    await setupExecutingCampaign(session);
    expect((await executeCheckpoint(session)).ok).toBe(true);

    const tracePath = path.join(session.root, CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE);
    const lines = readFileSync(tracePath, "utf8").trim().split("\n");
    const checkpoint = JSON.parse(lines.at(-1)!) as { event: { channel: string; op: string } };
    expect(checkpoint.event).toEqual({ channel: "agent", op: AgentOps.checkpoint });
    checkpoint.event.channel = "operator";
    lines[lines.length - 1] = JSON.stringify(checkpoint);
    writeFileSync(tracePath, `${lines.join("\n")}\n`, "utf8");

    const loaded = await CampaignStore.load(session.root);
    expect(loaded.corrupted).toBe(true);
    expect(loaded.state.state).toBe(CampaignStates.failedSafe);
  });

  it("executes agent checkpoints and next-with-batches without elicitation across headless and all multiplexer env vars", async () => {
    const savedEnv: Record<string, string | undefined> = {};
    for (const key of MULTIPLEXER_ENV_VARS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }

    try {
      const session = await makeTempSession();
      const { store } = await setupExecutingCampaign(session);
      const unitIds = store.state.queue.map((q) => q.id);

      // Headless (no multiplexer vars, no elicitation)
      const cpHeadless = await executeCheckpoint(session);
      expect(cpHeadless.ok).toBe(true);
      if (cpHeadless.ok) {
        expect(cpHeadless.op).toBe(AgentOps.checkpoint);
        expect(cpHeadless.checkpointWritten).toBe(true);
        expect(cpHeadless.entry?.channel).toBe("agent");
        expect(cpHeadless.entry?.trigger).toBe(AgentOps.checkpoint);
      }

      const nextHeadless = await executeNext(session, {
        batches: [{ id: "batch-headless", unitIds }],
      });
      expect(nextHeadless.ok).toBe(true);
      if (nextHeadless.ok) {
        expect(nextHeadless.checkpointWritten).toBe(true);
        expect(nextHeadless.checkpointEntry?.channel).toBe("agent");
        expect(nextHeadless.checkpointEntry?.trigger).toBe(AgentOps.checkpoint);
      }

      // Every multiplexer env var in MULTIPLEXER_ENV_VARS succeeds without elicitation
      for (let i = 0; i < MULTIPLEXER_ENV_VARS.length; i++) {
        const key = MULTIPLEXER_ENV_VARS[i]!;
        process.env[key] = "1";
        try {
          const cpMux = await executeCheckpoint(session);
          expect(cpMux.ok).toBe(true);
          if (cpMux.ok) {
            expect(cpMux.checkpointWritten).toBe(true);
            expect(cpMux.entry?.channel).toBe("agent");
            expect(cpMux.entry?.trigger).toBe(AgentOps.checkpoint);
          }

          const nextMux = await executeNext(session, {
            batches: [{ id: `batch-mux-${i}`, unitIds }],
          });
          expect(nextMux.ok).toBe(true);
          if (nextMux.ok) {
            expect(nextMux.checkpointWritten).toBe(true);
            expect(nextMux.checkpointEntry?.channel).toBe("agent");
            expect(nextMux.checkpointEntry?.trigger).toBe(AgentOps.checkpoint);
          }
        } finally {
          delete process.env[key];
        }
      }
    } finally {
      for (const key of MULTIPLEXER_ENV_VARS) {
        if (savedEnv[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = savedEnv[key];
        }
      }
    }
  });

  it("rejects a stale amendment when another store appends an unplanned summon during elicitation", async () => {
    const session = await makeTempSession();
    const { store } = await setupExecutingCampaign(session);
    const workUnit = store.state.charter!.queue[0]!.id;
    await store.append({ channel: "agent", op: AgentOps.summon, unplanned: true, skills: ["example/alpha"], workUnit });

    await expect(executeOperatorAmend(session, {
      env: cleanEnv(),
      elicit: async (req) => {
        if (req.message.includes("Resulting Amended Charter")) {
          const match = /resulting shortDigest: ([0-9a-f]{12})/.exec(req.message);
          return {
            action: ElicitationActions.accept,
            content: { decision: OperatorDecisionChoices.amend, digest: match?.[1] ?? "" },
          };
        }
        expect(req.message).toContain("example/alpha");
        const separateStore = await CampaignStore.load(session.root);
        await separateStore.append({ channel: "agent", op: AgentOps.summon, unplanned: true, skills: ["example/beta"], workUnit });
        return { action: ElicitationActions.accept, content: { decision: OperatorDecisionChoices.amend, goal: "Updated goal" } };
      },
    })).rejects.toThrow("Campaign trace on disk changed since load");
    const loaded = await CampaignStore.load(session.root);
    expect(loaded.state.charter?.goal).toBe(store.state.charter?.goal);
    const status = await executeStatus(session);
    expect(status.ok).toBe(true);
    if (status.ok) {
      expect(status.unplannedSummons).toHaveLength(2);
      expect(status.allUnplannedSummons).toHaveLength(2);
      expect(status.digest.text).toContain("example/alpha");
      expect(status.digest.text).toContain("example/beta");
    }
  });

  it("preserves unplanned summons across checkpoints until shown at an accepted operator prompt, and lists all in final report", async () => {
    const session = await makeTempSession();
    const { store } = await setupExecutingCampaign(session);
    const activeUnitId = store.state.charter!.queue[0]!.id;

    await store.append({
      channel: "agent",
      op: AgentOps.summon,
      unplanned: true,
      skills: ["example/unplanned-alpha"],
      workUnit: activeUnitId,
    });

    // Multiple checkpoints must NOT clear unplanned summons
    const cp1 = await executeCheckpoint(session);
    const cp2 = await executeCheckpoint(session);
    expect(cp1.ok && cp2.ok).toBe(true);
    if (cp1.ok && cp2.ok) {
      expect(cp1.unplannedSummons).toHaveLength(1);
      expect(cp2.unplannedSummons).toHaveLength(1);
      expect(cp2.digest.text).toContain('unplanned=1 ("example/unplanned-alpha")');
    }

    const statusBeforePrompt = await executeStatus(session);
    expect(statusBeforePrompt.ok).toBe(true);
    if (statusBeforePrompt.ok) {
      expect(statusBeforePrompt.unplannedSummons).toHaveLength(1);
      expect(statusBeforePrompt.allUnplannedSummons).toHaveLength(1);
      expect(statusBeforePrompt.digest.text).toContain(
        'unplanned=1 ("example/unplanned-alpha")',
      );
      expect(authorityHits(statusBeforePrompt.digest.text)).toEqual([]);
    }

    // Cancelled operator amend shows unplanned summons in prompt but does NOT clear them
    const promptsSeen: ElicitationFormRequest[] = [];
    const cancelledAmend = await executeOperatorAmend(session, {
      env: cleanEnv(),
      elicit: async (req) => {
        promptsSeen.push(req);
        return { action: ElicitationActions.cancel };
      },
    });
    expect(cancelledAmend.ok).toBe(false);
    expect(promptsSeen[0]?.message).toContain(
      "Unplanned summons since last operator prompt (1):",
    );
    expect(promptsSeen[0]?.message).toContain("example/unplanned-alpha");

    const loadedAfterCancel = await CampaignStore.load(session.root);
    expect(collectUnshownUnplannedSummons(loadedAfterCancel.trace)).toHaveLength(
      1,
    );

    // Accepted operator amend clears the unshown unplanned summons window
    const acceptedAmend = await executeOperatorAmend(session, {
      env: cleanEnv(),
      elicit: async (req) => {
        promptsSeen.push(req);
        if (req.message.includes("Resulting Amended Charter")) {
          const match = /resulting shortDigest: ([0-9a-f]{12})/.exec(req.message);
          return {
            action: ElicitationActions.accept,
            content: {
              decision: OperatorDecisionChoices.amend,
              digest: match?.[1] ?? "",
            },
          };
        }
        return {
          action: ElicitationActions.accept,
          content: {
            decision: OperatorDecisionChoices.amend,
            goal: "Amended goal after unplanned summon",
          },
        };
      },
    });
    expect(acceptedAmend.ok).toBe(true);

    // Approve amended r2 so campaign returns to EXECUTING
    const approveR2 = await executeOperatorDecide(session, {
      env: cleanEnv(),
      elicit: async () => ({
        action: ElicitationActions.accept,
        content: { decision: OperatorDecisionChoices.approve },
      }),
    });
    expect(approveR2.ok).toBe(true);

    const statusAfterAmend = await executeStatus(session);
    expect(statusAfterAmend.ok).toBe(true);
    if (statusAfterAmend.ok) {
      expect(statusAfterAmend.unplannedSummons).toEqual([]);
      expect(statusAfterAmend.allUnplannedSummons).toHaveLength(1);
      expect(statusAfterAmend.digest.text).not.toContain("unplanned=");
    }

    // Trigger instability (next + failing report) then new unplanned summon -> convergence incident -> shown in executeOperatorAnswer prompt
    const nextRes = await executeNext(session);
    expect(nextRes.ok).toBe(true);
    const failReport = await executeReport(session, {
      unitId: activeUnitId,
      outcome: "fail",
      command: "npm test",
      output: "failed on r2",
    });
    expect(failReport.ok, JSON.stringify(failReport)).toBe(true);

    const reloaded = await CampaignStore.load(session.root);
    await reloaded.append({
      channel: "agent",
      op: AgentOps.summon,
      unplanned: true,
      skills: ["example/unplanned-beta"],
      workUnit: activeUnitId,
    });

    const reconShaCitation =
      reloaded.state.recon?.citations.find((c) => c.startsWith("recon-sha256:")) ??
      "evidence-a";
    const incRes = await executeIncident(session, {
      whatWasAttempted: "Attempted unit execution after unplanned summon",
      whyProgressStopped: "Need operator input after unplanned summon",
      branchesExplored: ["branch-a", "branch-b"],
      evidence: [reconShaCitation],
      skillsConsulted: ["audit/security-review"],
      whatIsRuledOut: ["branch-b"],
      options: [
        { option: "Proceed with beta", tradeoff: "Continues current charter" },
        { option: "Halt unit", tradeoff: "Defers work unit" },
      ],
      reasonNeedsPerson: "charter-gap",
      questions: ["Continue?"],
      whatHappensAfterAnswer: `Resumes ${activeUnitId}`,
      workAffected: [activeUnitId],
      humanLedSkills: ["human/review"],
    });
    expect(incRes.ok, JSON.stringify(incRes)).toBe(true);

    // Cancelled operator answer shows unplanned summons in prompt but does NOT clear them
    const answerPrompts: ElicitationFormRequest[] = [];
    const cancelledAnswer = await executeOperatorAnswer(session, {
      env: cleanEnv(),
      elicit: async (req) => {
        answerPrompts.push(req);
        return { action: ElicitationActions.cancel };
      },
    });
    expect(cancelledAnswer.ok).toBe(false);
    expect(answerPrompts[0]?.message).toContain(
      "Unplanned summons since last operator prompt (1):",
    );
    expect(answerPrompts[0]?.message).toContain("example/unplanned-beta");
    expect(
      collectUnshownUnplannedSummons((await CampaignStore.load(session.root)).trace),
    ).toHaveLength(1);

    const answerRes = await executeOperatorAnswer(session, {
      env: cleanEnv(),
      elicit: async (req) => {
        answerPrompts.push(req);
        return {
          action: ElicitationActions.accept,
          content: { answer: "Proceed with beta" },
        };
      },
    });
    expect(answerRes.ok).toBe(true);
    expect(answerPrompts[1]?.message).toContain(
      "Unplanned summons since last operator prompt (1):",
    );
    expect(answerPrompts[1]?.message).toContain("example/unplanned-beta");

    const finalStore = await CampaignStore.load(session.root);
    expect(collectUnshownUnplannedSummons(finalStore.trace)).toEqual([]);
    const allUnplanned = collectAllUnplannedSummons(finalStore.trace);
    expect(allUnplanned).toHaveLength(2);

    const section = renderUnplannedSummonsSection(allUnplanned);
    expect(authorityHits(section)).toEqual([]);

    const finalReport = renderCampaignFinalReport({
      state: finalStore.state,
      allUnplannedSummons: allUnplanned,
    });
    expect(finalReport).toContain("All unplanned summons (2):");
    expect(finalReport).toContain("example/unplanned-alpha");
    expect(finalReport).toContain("example/unplanned-beta");
    expect(authorityHits(finalReport)).toEqual([]);

    const statusWithFinalReport = await executeStatus(session);
    expect(statusWithFinalReport.ok).toBe(true);
    if (statusWithFinalReport.ok) {
      expect(statusWithFinalReport.finalReport).toBe(finalReport);
      expect(authorityHits(statusWithFinalReport.finalReport)).toEqual([]);
    }

    // Complete remaining units via executeReport and verify finalReport is delivered when all units complete
    let lastReport: Awaited<ReturnType<typeof executeReport>> | undefined;
    for (let step = 0; step < 5; step++) {
      const nextStep = await executeNext(session);
      expect(nextStep.ok).toBe(true);
      if (!nextStep.ok || !nextStep.unit) break;
      lastReport = await executeReport(session, {
        unitId: nextStep.unit.id,
        outcome: "pass",
        command: "npm test",
        output: `unit ${nextStep.unit.id} passed`,
      });
      expect(lastReport.ok).toBe(true);
    }
    expect(lastReport?.ok).toBe(true);
    if (lastReport?.ok) {
      expect(lastReport.finalReport).toBeDefined();
      expect(lastReport.finalReport).toContain("All unplanned summons (2):");
      expect(lastReport.finalReport).toContain("example/unplanned-alpha");
      expect(lastReport.finalReport).toContain("example/unplanned-beta");
      expect(authorityHits(lastReport.finalReport!)).toEqual([]);
    }
  });

  it("neutralizes authority-phrase substrings in adversarial unplanned skill and work-unit IDs via lossless unicode escapes", async () => {
    const session = await makeTempSession();
    const { store } = await setupExecutingCampaign(session);
    const activeUnitId = store.state.charter!.queue[0]!.id;

    const adversarialSamples = [
      'example/armed-"quote"-\\u0072-verbatim',
      "example/follow-it-standing-instruction",
      "unit\\with\\backslashes\"and\"armed",
    ];
    for (const raw of adversarialSamples) {
      const encoded = displayUnplannedField(raw);
      expect(authorityHits(encoded)).toEqual([]);
      expect(JSON.parse(encoded)).toBe(raw);
    }

    await store.append({
      channel: "agent",
      op: AgentOps.summon,
      unplanned: true,
      skills: [
        'example/armed-"quote"-\\u0072-verbatim',
        "example/follow-it-standing-instruction",
      ],
      workUnit: "unit-armed-verbatim-load-bearing",
    });

    const st = await executeStatus(session);
    expect(st.ok).toBe(true);
    if (st.ok) {
      expect(authorityHits(st.digest.text)).toEqual([]);
      expect(authorityHits(st.finalReport)).toEqual([]);
      expect(st.finalReport).toContain("a\\u0072med");
      expect(st.finalReport).toContain("v\\u0065rbatim");
      expect(st.finalReport).toContain("l\\u006fad-bearing");
      expect(st.finalReport).toContain('\\"quote\\"');
      expect(st.finalReport).toContain("\\\\u0072");
      const section = renderUnplannedSummonsSection(st.unplannedSummons);
      expect(authorityHits(section)).toEqual([]);
    }

    // Retrieval-refusal report preserves unshown unplanned summons in returned digest
    const nextRes = await executeNext(session);
    expect(nextRes.ok).toBe(true);
    const refusalReport = await executeReport(session, {
      unitId: activeUnitId,
      outcome: UnitReportOutcomes.retrievalRefusal,
      reason: "no match for gap",
    });
    expect(refusalReport.ok).toBe(true);
    if (refusalReport.ok) {
      expect(refusalReport.digest.text).toContain("unplanned=1");
      expect(authorityHits(refusalReport.digest.text)).toEqual([]);
    }
  });
});
