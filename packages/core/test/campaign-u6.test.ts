import { describe, expect, it } from "vitest";
import {
  AgentOps,
  CampaignDecisions,
  CampaignSignals,
  CampaignStates,
  CAMPAIGN_SCHEMA_IDS,
  DecisionActions,
  EngineOps,
  INCIDENT_REASONS,
  IncidentReasons,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
  UnitReportOutcomes,
  WorkUnitStates,
  activateWorkUnit,
  buildWorkUnitQueue,
  campaignSha256Hex,
  canonicalCampaignJson,
  createAttestedReceipt,
  createCampaignEngineAdapter,
  createCampaignEngineEvent,
  createCampaignOperatorAdapter,
  createCampaignOperatorEvent,
  initialCampaignState,
  markWorkUnitNeedsHuman,
  parseCampaignEvent,
  replayCampaign,
  reportUnitVerification,
  resumeWorkUnitFromHuman,
  selectNextWorkUnit,
  serializeCampaignRecord,
  stepCampaign,
  updateWorkUnitInQueue,
  verifyCampaignRecord,
  type CampaignCharter,
  type CampaignRecon,
  type ConvergenceIncident,
} from "../src/index.js";

const RECON_CIT_A = "recon-sha256:recon-0:" + "a".repeat(64);

const BASE_CHARTER: CampaignCharter = {
  schema: CAMPAIGN_SCHEMA_IDS.charter,
  revision: 1,
  goal: "Ship U6 convergence incident and answer",
  allowedSkills: ["skill/a", "skill/b"],
  recoverLimit: 1,
  reopenLimit: 1,
  sessionRetention: 2,
  queue: [
    { id: "u1", skill: "skill/a", reconCitation: RECON_CIT_A },
    { id: "u2", skill: "skill/b", reconCitation: RECON_CIT_A },
  ],
  acceptanceCommands: ["npm test"],
  clauses: ["allowedSkills", "verify-command"],
};

const BASE_RECON: CampaignRecon = {
  schema: CAMPAIGN_SCHEMA_IDS.recon,
  findings: ["found u1/u2 capabilities"],
  citations: [RECON_CIT_A],
};

function setupExecutingState() {
  const op = createCampaignOperatorAdapter();
  const s0 = initialCampaignState();
  const s1 = stepCampaign(s0, { channel: "agent", op: AgentOps.open }, 0).state;
  const s2 = stepCampaign(s1, { channel: "agent", op: AgentOps.recon, recon: BASE_RECON }, 1).state;
  const s3 = stepCampaign(s2, { channel: "agent", op: AgentOps.propose, charter: BASE_CHARTER }, 2).state;
  const decideEvent = createCampaignOperatorEvent(op, {
    channel: "operator",
    op: OperatorVerbs.decide,
    action: DecisionActions.approve,
    charterRevision: 1,
    attribution: OPERATOR_ATTRIBUTION,
    operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
    multiplexed: false,
    optIn: false,
  });
  const s4 = stepCampaign(s3, decideEvent, 3).state;
  expect(s4.state).toBe(CampaignStates.executing);
  return { op, state: s4 };
}

describe("U6 core campaign vocabulary, schema, and convergence transitions", () => {
  it("exports frozen closed INCIDENT_REASONS vocabulary", () => {
    expect(Object.isFrozen(IncidentReasons)).toBe(true);
    expect(INCIDENT_REASONS).toEqual([
      "product-intent",
      "irreversible",
      "authority-boundary",
      "charter-gap",
    ]);
  });

  it("parses U6 optional fields on recon/report/incident/answer while preserving closed validation and exact answer bytes", () => {
    const reconEv = parseCampaignEvent({
      channel: "agent",
      op: AgentOps.recon,
      workUnit: "u1",
      recon: BASE_RECON,
    });
    expect(reconEv).toEqual({
      channel: "agent",
      op: AgentOps.recon,
      workUnit: "u1",
      recon: BASE_RECON,
    });
    expect(
      parseCampaignEvent({
        channel: "agent",
        op: AgentOps.recon,
        workUnit: "u1",
        recon: BASE_RECON,
        extra: true,
      }),
    ).toBeNull();

    const reportEv = parseCampaignEvent({
      channel: "agent",
      op: AgentOps.report,
      outcome: UnitReportOutcomes.retrievalRefusal,
      workUnit: "u1",
      unitsSha256: "b".repeat(64),
    });
    expect(reportEv).toEqual({
      channel: "agent",
      op: AgentOps.report,
      outcome: UnitReportOutcomes.retrievalRefusal,
      workUnit: "u1",
      unitsSha256: "b".repeat(64),
    });
    expect(
      parseCampaignEvent({
        channel: "agent",
        op: AgentOps.report,
        outcome: "invalid-outcome",
        workUnit: "u1",
      }),
    ).toBeNull();

    const exactWhitespaceAndUnicode = "  Keep API v1\n\t— こんにちは ✓  ";
    const answerEv = parseCampaignEvent({
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: "incident-r1-s5",
      answer: exactWhitespaceAndUnicode,
      unitsSha256: "c".repeat(64),
      incidentSha256: "d".repeat(64),
    });
    expect(answerEv?.channel === "operator" && answerEv.op === OperatorVerbs.answer && answerEv.answer).toBe(
      exactWhitespaceAndUnicode,
    );

    // Reject nextIncidentWorkUnit without nextIncident on O.answer
    expect(
      parseCampaignEvent({
        channel: "operator",
        op: OperatorVerbs.answer,
        incidentId: "incident-r1-s5",
        answer: "ok",
        nextIncidentWorkUnit: "u2",
      }),
    ).toBeNull();
  });

  it("allows recon(workUnit), next(workUnit), and report in CONVERGENCE while preserving incident and rejecting no-workUnit next", () => {
    const { op, state: execState } = setupExecutingState();
    const incident: ConvergenceIncident = {
      schema: CAMPAIGN_SCHEMA_IDS.incident,
      id: "incident-r1-s4",
      description: "Need intent decision on u1",
      skills: ["skill/a"],
      requiresPerson: true,
    };

    const incStep = stepCampaign(
      execState,
      {
        channel: "agent",
        op: AgentOps.incident,
        incident,
        unitsSha256: "a".repeat(64),
        incidentSha256: "b".repeat(64),
      },
      4,
    );
    expect(incStep.entry.accepted).toBe(true);
    expect(incStep.state.state).toBe(CampaignStates.convergence);
    expect(incStep.state.incident).toEqual(incident);

    // Post-instability / convergence recon with valid workUnit succeeds and keeps incident
    const reconU2 = stepCampaign(
      incStep.state,
      {
        channel: "agent",
        op: AgentOps.recon,
        workUnit: "u2",
        recon: {
          schema: CAMPAIGN_SCHEMA_IDS.recon,
          findings: ["preview u2"],
          citations: ["recon-sha256:recon-5:" + "e".repeat(64)],
        },
      },
      5,
    );
    expect(reconU2.entry.accepted).toBe(true);
    expect(reconU2.entry.workUnit).toBe("u2");
    expect(reconU2.state.state).toBe(CampaignStates.convergence);
    expect(reconU2.state.incident).toEqual(incident);

    // Unknown workUnit recon is rejected
    const badRecon = stepCampaign(
      reconU2.state,
      {
        channel: "agent",
        op: AgentOps.recon,
        workUnit: "u-unknown",
        recon: BASE_RECON,
      },
      6,
    );
    expect(badRecon.entry.accepted).toBe(false);

    // Independent work unit next(workUnit: "u2") works in CONVERGENCE
    const nextU2 = stepCampaign(
      reconU2.state,
      {
        channel: "agent",
        op: AgentOps.next,
        workUnit: "u2",
        unitsSha256: "f".repeat(64),
      },
      6,
    );
    expect(nextU2.entry.accepted).toBe(true);
    expect(nextU2.entry.decision).toBe(CampaignDecisions.explore);
    expect(nextU2.entry.workUnit).toBe("u2");
    expect(nextU2.state.state).toBe(CampaignStates.convergence);
    expect(nextU2.state.incident).toEqual(incident);

    // next without workUnit refuses with person-required
    const nextBlocked = stepCampaign(
      nextU2.state,
      { channel: "agent", op: AgentOps.next },
      7,
    );
    expect(nextBlocked.entry.accepted).toBe(false);
    expect(nextBlocked.entry.signal).toBe(CampaignSignals.personRequired);
    expect(nextBlocked.entry.skills).toEqual(["skill/a"]);

    // report in CONVERGENCE works and keeps incident intact
    const reportU2 = stepCampaign(
      nextU2.state,
      {
        channel: "agent",
        op: AgentOps.report,
        outcome: UnitReportOutcomes.retrievalRefusal,
        workUnit: "u2",
        unitsSha256: "0".repeat(64),
      },
      7,
    );
    expect(reportU2.entry.accepted).toBe(true);
    expect(reportU2.entry.workUnit).toBe("u2");
    expect(reportU2.state.incident).toEqual(incident);

    // Unauthenticated operator answer (plain object / non-capability or multiplexed without opt-in) is rejected
    const forgedAnswer = stepCampaign(
      reportU2.state,
      {
        channel: "operator",
        op: OperatorVerbs.answer,
        incidentId: incident.id,
        answer: "forged",
      },
      8,
    );
    expect(forgedAnswer.entry.accepted).toBe(false);
    expect(forgedAnswer.state.state).toBe(CampaignStates.convergence);

    const unoptedMultiplexed = createCampaignOperatorEvent(op, {
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: incident.id,
      answer: "  exact answer \n✓ ",
      attribution: OPERATOR_ATTRIBUTION,
      operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
      multiplexed: true,
      optIn: false,
    });
    const muxRejected = stepCampaign(reportU2.state, unoptedMultiplexed, 8);
    expect(muxRejected.entry.accepted).toBe(false);

    // Authorized operator answer resolves convergence byte-for-byte
    const exactAnswer = "  Keep API v1\n\t— ✓  ";
    const validAnswer = createCampaignOperatorEvent(op, {
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: incident.id,
      answer: exactAnswer,
      attribution: OPERATOR_ATTRIBUTION,
      operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
      multiplexed: false,
      optIn: false,
      unitsSha256: "1".repeat(64),
      incidentSha256: "2".repeat(64),
    });
    const resolved = stepCampaign(reportU2.state, validAnswer, 8);
    expect(resolved.entry.accepted).toBe(true);
    expect(resolved.state.state).toBe(CampaignStates.executing);
    expect(resolved.state.incident).toBeNull();
    expect(resolved.entry.signal).toBe(CampaignSignals.answer);
    const parsedAnswerEvent = parseCampaignEvent(validAnswer);
    expect(parsedAnswerEvent?.channel).toBe("operator");
    if (parsedAnswerEvent?.channel === "operator" && parsedAnswerEvent.op === OperatorVerbs.answer) {
      expect(parsedAnswerEvent.answer).toBe(exactAnswer);
      expect(
        Buffer.from(parsedAnswerEvent.answer, "utf8").equals(
          Buffer.from(exactAnswer, "utf8"),
        ),
      ).toBe(true);
    }

    // O.answer carrying atomic nextIncident stays in CONVERGENCE with nextIncident active (and rejects invalid skills/workUnit)
    const promotedIncident: ConvergenceIncident = {
      schema: CAMPAIGN_SCHEMA_IDS.incident,
      id: "convergence-u2-r1-s8",
      description: "Queued bounds exhaustion on u2",
      skills: ["skill/b"],
      requiresPerson: true,
    };
    const badSkillNext = createCampaignOperatorEvent(op, {
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: incident.id,
      answer: exactAnswer,
      nextIncident: { ...promotedIncident, skills: ["skill/not-in-charter"] },
      nextIncidentWorkUnit: "u2",
    });
    expect(stepCampaign(reportU2.state, badSkillNext, 8).entry.accepted).toBe(false);
    const badUnitNext = createCampaignOperatorEvent(op, {
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: incident.id,
      answer: exactAnswer,
      nextIncident: promotedIncident,
      nextIncidentWorkUnit: "u-unknown",
    });
    expect(stepCampaign(reportU2.state, badUnitNext, 8).entry.accepted).toBe(false);
    const atomicPromote = createCampaignOperatorEvent(op, {
      channel: "operator",
      op: OperatorVerbs.answer,
      incidentId: incident.id,
      answer: exactAnswer,
      nextIncident: promotedIncident,
      nextIncidentWorkUnit: "u2",
    });
    const promotedStep = stepCampaign(reportU2.state, atomicPromote, 8);
    expect(promotedStep.entry.accepted).toBe(true);
    expect(promotedStep.entry.signal).toBe(CampaignSignals.answer);
    expect(promotedStep.state.state).toBe(CampaignStates.convergence);
    expect(promotedStep.state.incident).toEqual(promotedIncident);

    // Full replay determinism including incident + answer
    const engine = createCampaignEngineAdapter();
    const events = [
      { channel: "agent", op: AgentOps.open },
      { channel: "agent", op: AgentOps.recon, recon: BASE_RECON },
      { channel: "agent", op: AgentOps.propose, charter: BASE_CHARTER },
      createCampaignOperatorEvent(op, {
        channel: "operator",
        op: OperatorVerbs.decide,
        action: DecisionActions.approve,
        charterRevision: 1,
      }),
      {
        channel: "agent",
        op: AgentOps.incident,
        incident,
        unitsSha256: "a".repeat(64),
        incidentSha256: "b".repeat(64),
      },
      {
        channel: "agent",
        op: AgentOps.next,
        workUnit: "u2",
        unitsSha256: "f".repeat(64),
      },
      createCampaignEngineEvent(engine, {
        channel: "engine",
        op: EngineOps.verify,
        passed: false,
        clause: "verify-command",
        workUnit: "u2",
        unitsSha256: "f".repeat(64),
        receipt: createAttestedReceipt({
          unitId: "u2",
          command: "npm test",
          output: "fail",
          exitCode: 1,
        }),
      }),
      validAnswer,
    ];
    const replayed1 = replayCampaign(events);
    const replayed2 = replayCampaign(events);
    expect(replayed1.final.state).toBe(CampaignStates.executing);
    expect(replayed1.final.incident).toBeNull();
    expect(replayed1.final).toEqual(replayed2.final);
    expect(replayed1.final.state).toBe(resolved.state.state);
    expect(replayed1.final.incident).toEqual(resolved.state.incident);
    expect(serializeCampaignRecord(replayed1.record)).toBe(
      serializeCampaignRecord(replayed2.record),
    );
    const replayedAnswerEvent = replayed1.record.events[7];
    expect(replayedAnswerEvent?.channel).toBe("operator");
    if (
      replayedAnswerEvent?.channel === "operator" &&
      replayedAnswerEvent.op === OperatorVerbs.answer
    ) {
      expect(
        Buffer.from(replayedAnswerEvent.answer, "utf8").equals(
          Buffer.from(exactAnswer, "utf8"),
        ),
      ).toBe(true);
    }
    const expectedSerialized = serializeCampaignRecord(replayed1.record);
    expect(
      verifyCampaignRecord(replayed2.record, {
        authorize: (descriptor) =>
          descriptor.channel === "operator" || descriptor.channel === "engine",
        expectedRecord: expectedSerialized,
      }).valid,
    ).toBe(true);
    expect(
      verifyCampaignRecord(replayed2.record, {
        authorize: (descriptor) =>
          descriptor.channel === "operator" || descriptor.channel === "engine",
        expectedRecord: expectedSerialized.replace(
          `"state":"${CampaignStates.executing}"`,
          `"state":"${CampaignStates.convergence}"`,
        ),
      }).valid,
    ).toBe(false);
  });

  it("enforces K8 DAG blocking: needs-human unit blocks dependents while independent branch runs and completes", () => {
    const queueItems = [
      { id: "u1", skill: "skill/a", reconCitation: RECON_CIT_A },
      { id: "u2", skill: "skill/b", reconCitation: RECON_CIT_A },
      { id: "u3", skill: "skill/a", reconCitation: RECON_CIT_A },
      { id: "u4", skill: "skill/b", reconCitation: RECON_CIT_A },
    ];
    let q = buildWorkUnitQueue(
      {
        ...BASE_CHARTER,
        queue: queueItems,
        recoverLimit: 1,
        reopenLimit: 1,
      },
      {
        decisionsApproved: true,
        dependencies: {
          u2: ["u1"],
          u4: ["u3"],
        },
      },
    );

    // Move u1 to needs-human (affected by convergence incident)
    q = updateWorkUnitInQueue(
      q,
      markWorkUnitNeedsHuman(
        q.units.find((u) => u.id === "u1")!,
        "convergence incident opened on u1",
      ),
    );

    // u2 depends on u1 -> waitingOnDependencies=1; independent u3 IS selected!
    const pick1 = selectNextWorkUnit(q);
    expect(pick1.next?.id).toBe("u3");
    expect(pick1.counts.needsHuman).toBe(1);
    expect(pick1.counts.waitingOnDependencies).toBe(2); // u2 waiting on u1, u4 waiting on u3

    // Execute & pass u3 -> now u4 unblocks and runs while u2 remains blocked on u1
    const u3Active = activateWorkUnit(pick1.next!);
    q = updateWorkUnitInQueue(q, u3Active);
    const u3Done = reportUnitVerification(u3Active, {
      outcome: UnitReportOutcomes.pass,
      bounds: q.bounds,
      charterCommands: ["npm test"],
      receipt: {
        schema: CAMPAIGN_SCHEMA_IDS.receipt,
        unitId: "u3",
        command: "npm test",
        outputSha256: "a".repeat(64),
        exitCode: 0,
        status: "attested",
      },
    }).unit;
    q = updateWorkUnitInQueue(q, u3Done);

    const pick2 = selectNextWorkUnit(q);
    expect(pick2.next?.id).toBe("u4");
    const u4Active = activateWorkUnit(pick2.next!);
    q = updateWorkUnitInQueue(q, u4Active);
    const u4Done = reportUnitVerification(u4Active, {
      outcome: UnitReportOutcomes.pass,
      bounds: q.bounds,
      charterCommands: ["npm test"],
      receipt: {
        schema: CAMPAIGN_SCHEMA_IDS.receipt,
        unitId: "u4",
        command: "npm test",
        outputSha256: "b".repeat(64),
        exitCode: 0,
        status: "attested",
      },
    }).unit;
    q = updateWorkUnitInQueue(q, u4Done);

    // Independent branch finished, only u2 waiting on needs-human u1 remains -> next is null!
    const pick3 = selectNextWorkUnit(q);
    expect(pick3.next).toBeNull();
    expect(pick3.counts.done).toBe(2);
    expect(pick3.counts.needsHuman).toBe(1);
    expect(pick3.counts.waitingOnDependencies).toBe(1);

    // After O.answer resumes u1 -> u1 completes -> u2 unblocks!
    q = updateWorkUnitInQueue(
      q,
      resumeWorkUnitFromHuman(q.units.find((u) => u.id === "u1")!),
    );
    const pick4 = selectNextWorkUnit(q);
    expect(pick4.next?.id).toBe("u1");
    const u1Done = reportUnitVerification(activateWorkUnit(pick4.next!), {
      outcome: UnitReportOutcomes.pass,
      bounds: q.bounds,
      charterCommands: ["npm test"],
      receipt: {
        schema: CAMPAIGN_SCHEMA_IDS.receipt,
        unitId: "u1",
        command: "npm test",
        outputSha256: "c".repeat(64),
        exitCode: 0,
        status: "attested",
      },
    }).unit;
    q = updateWorkUnitInQueue(q, u1Done);

    const pick5 = selectNextWorkUnit(q);
    expect(pick5.next?.id).toBe("u2");
    expect(pick5.counts.waitingOnDependencies).toBe(0);
  });
});
