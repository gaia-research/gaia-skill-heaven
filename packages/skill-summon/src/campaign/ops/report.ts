import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CampaignDecisions,
  CampaignStates,
  EngineOps,
  UnitReportOutcomes,
  WorkUnitStates,
  activateWorkUnit,
  blockWorkUnit,
  campaignSha256Hex,
  canReceiptCloseUnit,
  canonicalCampaignJson,
  createAttestedReceipt,
  createCampaignEngineAdapter,
  createCampaignEngineEvent,
  immutableSnapshot,
  isCharterNamedVerifyCommand,
  markWorkUnitNeedsHuman,
  recordRetrievalRefusal,
  reportUnitVerification,
  toControllerStatus,
  unblockWorkUnit,
  updateWorkUnitInQueue,
  type CampaignState,
  type CampaignTraceEntry,
  type ControllerStatus,
  type ConvergenceIncident,
  type SteeringState,
  type UnitReportOutcome,
  type VerifyReceipt,
  type WorkUnitRecord,
} from "skill-zero";

import {
  CampaignStore,
  findQueuedConvergenceVerifyUnitIds,
  getActiveIncidentCoveredUnitIds,
} from "../store.js";
import {
  extractRefusedReconIds,
  hasPostResetRefusedReconForUnit,
} from "./incident.js";
import { renderCampaignFinalReport } from "../render.js";
import {
  buildCampaignDigest,
  collectAllUnplannedSummons,
  collectUnshownUnplannedSummons,
  type CampaignDigest,
  type CampaignRefusalError,
} from "./status.js";

const engineAdapter = createCampaignEngineAdapter();

const FORBIDDEN_RETRIEVAL_KEYS = new Set([
  "score",
  "margin",
  "noMatch",
  "matchKind",
  "retrieval",
  "ranking",
  "classified",
  "nameMatchesQuery",
  "filtered",
  "cards",
  "previewed",
]);

export type CampaignReportResult =
  | Readonly<{
      ok: true;
      refused: false;
      op: typeof AgentOps.report;
      outcome: UnitReportOutcome;
      decision: (typeof CampaignDecisions)[keyof typeof CampaignDecisions];
      unit?: WorkUnitRecord;
      receipt?: VerifyReceipt;
      steering: SteeringState;
      state: CampaignState;
      entry?: CampaignTraceEntry;
      serverObservedRefusal?: boolean;
      finalReport?: string;
      status: ControllerStatus;
      digest: CampaignDigest;
    }>
  | Readonly<{
      ok: false;
      refused: true;
      op: typeof AgentOps.report;
      state: CampaignState;
      status: ControllerStatus;
      digest: CampaignDigest;
      error: CampaignRefusalError;
    }>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function findForbiddenRetrievalKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbiddenRetrievalKey(item);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object") {
    return null;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_RETRIEVAL_KEYS.has(key)) {
      return key;
    }
    const found = findForbiddenRetrievalKey(nested);
    if (found) return found;
  }
  return null;
}

function getLatestAcceptedOperator(
  trace: readonly CampaignTraceEntry[],
): CampaignTraceEntry | undefined {
  return [...trace]
    .reverse()
    .find((entry) => entry.channel === "operator" && entry.accepted);
}

function refuseReport(
  state: CampaignState,
  status: ControllerStatus,
  digest: CampaignDigest,
  code: string,
  message: string,
): CampaignReportResult {
  return immutableSnapshot({
    ok: false,
    refused: true,
    op: AgentOps.report,
    state,
    status,
    digest,
    error: {
      code,
      message,
      retryable: false,
    },
  });
}

export async function executeReport(
  session: { readonly root: string },
  rawArgs: unknown,
): Promise<CampaignReportResult> {
  const store = await CampaignStore.load(session.root);
  const status = toControllerStatus(store.state, store.trace.at(-1));
  const latestAcceptedOperator = getLatestAcceptedOperator(store.trace);
  const unshownUnplanned = collectUnshownUnplannedSummons(store.trace);
  const digest = buildCampaignDigest(
    store.state,
    status,
    latestAcceptedOperator,
    unshownUnplanned,
  );

  if (store.corrupted) {
    return refuseReport(
      store.state,
      status,
      digest,
      "campaign-corrupted",
      store.error ?? "Campaign trace failed verification (FAILED_SAFE).",
    );
  }

  const forbiddenKey = findForbiddenRetrievalKey(rawArgs);
  if (forbiddenKey !== null) {
    return refuseReport(
      store.state,
      status,
      digest,
      "retrieval-signal-rejected",
      `Refusing report: retrieval-derived signal "${forbiddenKey}" cannot drive campaign steering or work-unit state.`,
    );
  }

  const inExecutionOrConvergence =
    store.state.state === CampaignStates.executing ||
    (store.state.state === CampaignStates.convergence &&
      store.state.incident !== null);
  if (
    !inExecutionOrConvergence ||
    !store.state.approved ||
    store.state.charter === null
  ) {
    return refuseReport(
      store.state,
      status,
      digest,
      "campaign-not-executing",
      `Cannot report work unit in state ${store.state.state} (approved=${store.state.approved}).`,
    );
  }

  if (!isPlainObject(rawArgs)) {
    return refuseReport(
      store.state,
      status,
      digest,
      "invalid-report-args",
      "Report arguments must be a plain object.",
    );
  }

  const unitId =
    typeof rawArgs.unitId === "string" && rawArgs.unitId.trim().length > 0
      ? rawArgs.unitId.trim()
      : undefined;

  if (
    rawArgs.outcome === UnitReportOutcomes.retrievalRefusal ||
    rawArgs.retrievalRefusal === true
  ) {
    let updatedUnit: WorkUnitRecord | undefined;
    let currentState = store.state;
    let currentStatus = status;
    let currentDigest = digest;
    let latestEntry: CampaignTraceEntry | undefined;
    let serverObservedRefusal = false;
    if (unitId) {
      const queue = await store.loadUnitsState();
      if (queue) {
        const target = queue.units.find((u) => u.id === unitId);
        if (target) {
          // Retain U4 HOLD semantics (incrementing retrievalRefusalCount without burning bounds),
          // while emitting `outcome: "retrieval-refusal"` onto the durable trace event ONLY when
          // backed by an active, post-reset, unit-scoped server refusal in hash-verified recon.json.
          try {
            const [existingIncidents, reconArtifact] = await Promise.all([
              store.loadIncidentsState(),
              store.loadReconArtifact(),
            ]);
            const refusedReconIds = extractRefusedReconIds(reconArtifact);
            serverObservedRefusal = hasPostResetRefusedReconForUnit(
              store.traceLines,
              unitId,
              existingIncidents,
              refusedReconIds,
            );
          } catch (error) {
            return refuseReport(
              store.state,
              status,
              digest,
              "campaign-corrupted",
              error instanceof Error
                ? error.message
                : "Failed to verify server retrieval refusal evidence (FAILED_SAFE).",
            );
          }

          const refused = recordRetrievalRefusal(target);
          updatedUnit = refused.unit;
          const updatedQueue = updateWorkUnitInQueue(queue, refused.unit);
          const unitsSha256 = campaignSha256Hex(
            canonicalCampaignJson(updatedQueue),
          );
          const appended = await store.append(
            {
              channel: "agent",
              op: AgentOps.report,
              ...(serverObservedRefusal
                ? { outcome: UnitReportOutcomes.retrievalRefusal }
                : {}),
              workUnit: unitId,
              unitsSha256,
            },
            { unitsState: updatedQueue },
          );
          currentState = appended.state;
          currentStatus = appended.status;
          latestEntry = appended.entry;
          currentDigest = buildCampaignDigest(
            appended.state,
            appended.status,
            latestAcceptedOperator,
            collectUnshownUnplannedSummons(store.trace),
          );
        }
      }
    }

    return immutableSnapshot({
      ok: true,
      refused: false,
      op: AgentOps.report,
      outcome: UnitReportOutcomes.retrievalRefusal,
      decision: CampaignDecisions.hold,
      ...(updatedUnit ? { unit: updatedUnit } : {}),
      ...(latestEntry ? { entry: latestEntry } : {}),
      serverObservedRefusal,
      steering: currentState.steering,
      state: currentState,
      status: currentStatus,
      digest: currentDigest,
    });
  }

  let outcome: UnitReportOutcome | undefined;
  if (typeof rawArgs.outcome === "string") {
    outcome = rawArgs.outcome as UnitReportOutcome;
  } else if (typeof rawArgs.passed === "boolean") {
    outcome = rawArgs.passed
      ? UnitReportOutcomes.pass
      : UnitReportOutcomes.fail;
  }

  if (!outcome) {
    return refuseReport(
      store.state,
      status,
      digest,
      "invalid-report-outcome",
      "Report requires outcome or boolean passed.",
    );
  }

  if (!unitId) {
    return refuseReport(
      store.state,
      status,
      digest,
      "missing-unit-id",
      "Report requires a non-empty unitId.",
    );
  }

  const queue = await store.loadUnitsState();
  if (!queue) {
    return refuseReport(
      store.state,
      status,
      digest,
      "work-unit-not-found",
      `Work unit "${unitId}" not found: units.json has not been initialized.`,
    );
  }

  const unit = queue.units.find((u) => u.id === unitId);
  if (!unit) {
    return refuseReport(
      store.state,
      status,
      digest,
      "work-unit-not-found",
      `Work unit "${unitId}" not found in queue.`,
    );
  }

  if (
    outcome === UnitReportOutcomes.pass ||
    outcome === UnitReportOutcomes.fail
  ) {
    if (
      unit.state !== WorkUnitStates.active &&
      unit.state !== WorkUnitStates.verifying
    ) {
      return refuseReport(
        store.state,
        status,
        digest,
        "invalid-work-unit-state",
        `Cannot report verification for work unit "${unitId}" in state ${unit.state}.`,
      );
    }

    const command =
      typeof rawArgs.command === "string" ? rawArgs.command : "";
    if (command.trim().length === 0) {
      return refuseReport(
        store.state,
        status,
        digest,
        "invalid-verify-command",
        "Verification report requires a non-empty command string.",
      );
    }

    let exitCode: number;
    if (outcome === UnitReportOutcomes.pass) {
      if (rawArgs.exitCode !== undefined && rawArgs.exitCode !== 0) {
        return refuseReport(
          store.state,
          status,
          digest,
          "invalid-exit-code",
          "Passing verification report requires exitCode === 0.",
        );
      }
      exitCode = 0;
    } else {
      exitCode = rawArgs.exitCode === undefined ? 1 : Number(rawArgs.exitCode);
      if (!Number.isSafeInteger(exitCode) || exitCode < 1) {
        return refuseReport(
          store.state,
          status,
          digest,
          "invalid-exit-code",
          "Failing verification report requires a positive integer exitCode.",
        );
      }
    }

    let receipt: VerifyReceipt;
    try {
      receipt = createAttestedReceipt({
        unitId,
        command,
        ...(typeof rawArgs.output === "string"
          ? { output: rawArgs.output }
          : {}),
        ...(typeof rawArgs.outputSha256 === "string"
          ? { outputSha256: rawArgs.outputSha256 }
          : {}),
        exitCode,
      });
    } catch (error) {
      return refuseReport(
        store.state,
        status,
        digest,
        "invalid-receipt",
        error instanceof Error ? error.message : "Invalid verification receipt.",
      );
    }

    const charterCommands = store.state.charter.acceptanceCommands ?? [];

    if (!isCharterNamedVerifyCommand(command, charterCommands)) {
      return refuseReport(
        store.state,
        status,
        digest,
        "unlisted-verify-command",
        outcome === UnitReportOutcomes.pass
          ? `Refusing to close work unit "${unitId}": command ${JSON.stringify(command)} is not in the charter's acceptanceCommands.`
          : `Refusing verification report for work unit "${unitId}": command ${JSON.stringify(command)} is not in the charter's acceptanceCommands.`,
      );
    }

    if (
      outcome === UnitReportOutcomes.pass &&
      !canReceiptCloseUnit(receipt, unitId, charterCommands)
    ) {
      return refuseReport(
        store.state,
        status,
        digest,
        "unlisted-verify-command",
        `Refusing to close work unit "${unitId}": command ${JSON.stringify(command)} is not in the charter's acceptanceCommands.`,
      );
    }

    const unitResult = reportUnitVerification(unit, {
      outcome,
      bounds: queue.bounds,
      charterCommands,
      receipt,
    });

    const clause = store.state.charter.clauses.includes("verify-command")
      ? "verify-command"
      : store.state.charter.clauses[0]!;

    const updatedQueue = updateWorkUnitInQueue(queue, unitResult.unit);

    const convergenceIncident: ConvergenceIncident | undefined =
      store.state.state === CampaignStates.executing &&
      outcome === UnitReportOutcomes.fail &&
      unitResult.decision === CampaignDecisions.convergence
        ? {
            schema: CAMPAIGN_SCHEMA_IDS.incident,
            id: `convergence-${unitId}-r${store.state.charterRevision}-s${store.trace.length}`,
            description: `Work unit "${unitId}" exhausted recover (${unitResult.unit.recoverCount}/${queue.bounds.recoverLimit}) and reopen (${unitResult.unit.reopenCount}/${queue.bounds.reopenLimit}) bounds.`,
            skills: unit.skill === null ? [] : [unit.skill],
            requiresPerson: true,
          }
        : undefined;

    const unitsSha256 = campaignSha256Hex(canonicalCampaignJson(updatedQueue));
    const event = createCampaignEngineEvent(engineAdapter, {
      channel: "engine",
      op: EngineOps.verify,
      passed: outcome === UnitReportOutcomes.pass,
      clause,
      workUnit: unitId,
      receipt,
      ...(outcome === UnitReportOutcomes.pass ? { closesUnit: true } : {}),
      ...(convergenceIncident !== undefined ? { convergenceIncident } : {}),
      unitsSha256,
    });

    const appended = await store.append(event, {
      unitsState: updatedQueue,
      receipt,
    });

    const nextDigest = buildCampaignDigest(
      appended.state,
      appended.status,
      latestAcceptedOperator,
      collectUnshownUnplannedSummons(store.trace),
    );

    const allUnitsDone =
      updatedQueue.units.length > 0 &&
      updatedQueue.units.every((u) => u.state === WorkUnitStates.done);
    const finalReport =
      appended.state.state === CampaignStates.completed || allUnitsDone
        ? renderCampaignFinalReport({
            state: appended.state,
            allUnplannedSummons: collectAllUnplannedSummons(store.trace),
          })
        : undefined;

    return immutableSnapshot({
      ok: true,
      refused: false,
      op: AgentOps.report,
      outcome,
      decision: unitResult.decision,
      unit: unitResult.unit,
      receipt,
      steering: appended.state.steering,
      state: appended.state,
      entry: appended.entry,
      ...(finalReport !== undefined ? { finalReport } : {}),
      status: appended.status,
      digest: nextDigest,
    });
  }

  const isConvergenceProtectedUnit = async (): Promise<boolean> => {
    const incidentsStore = await store.loadIncidentsState();
    const activeCovered = new Set(
      getActiveIncidentCoveredUnitIds(
        store.traceLines,
        store.state.incident,
        incidentsStore,
      ),
    );
    const queuedVerify = new Set(
      findQueuedConvergenceVerifyUnitIds(
        store.traceLines,
        queue,
        store.state.incident,
        incidentsStore,
      ),
    );
    return activeCovered.has(unitId) || queuedVerify.has(unitId);
  };

  // Strict operator-only needs-human gate (docs/plans/2026-11-15-skill-ultra-campaign-126.md
  // §5.2 lines 251-253, §5.3 lines 282-286, §5.5 lines 336-337, §5.6 lines 360-361):
  // the plan defines no agent-initiated transition out of `needs-human` (neither resume nor
  // block/unblock), so only a person on the operator channel (O.answer or O.amend) may clear it.
  let nextUnit: WorkUnitRecord;
  try {
    if (outcome === UnitReportOutcomes.block) {
      if (unit.state === WorkUnitStates.needsHuman) {
        if (await isConvergenceProtectedUnit()) {
          return refuseReport(
            store.state,
            status,
            digest,
            "incident-open",
            `Cannot block work unit "${unitId}" out of needs-human while awaiting operator convergence resolution.`,
          );
        }
        return refuseReport(
          store.state,
          status,
          digest,
          "operator-channel-required",
          `Cannot block work unit "${unitId}" out of needs-human via agent report; only an operator-channel decision may clear a needs-human gate.`,
        );
      }
      const reason = typeof rawArgs.reason === "string" ? rawArgs.reason : "";
      nextUnit = blockWorkUnit(unit, reason);
    } else if (outcome === UnitReportOutcomes.unblock) {
      if (await isConvergenceProtectedUnit()) {
        return refuseReport(
          store.state,
          status,
          digest,
          "incident-open",
          `Cannot unblock work unit "${unitId}" while awaiting operator convergence resolution.`,
        );
      }
      if (
        unit.state === WorkUnitStates.needsHuman ||
        (unit.state === WorkUnitStates.blocked && unit.humanReason !== null)
      ) {
        return refuseReport(
          store.state,
          status,
          digest,
          "operator-channel-required",
          `Cannot unblock work unit "${unitId}" via agent report while awaiting a person decision; only an operator-channel decision may clear a needs-human gate.`,
        );
      }
      nextUnit = unblockWorkUnit(unit);
    } else if (outcome === UnitReportOutcomes.needsHuman) {
      const reason = typeof rawArgs.reason === "string" ? rawArgs.reason : "";
      nextUnit = markWorkUnitNeedsHuman(unit, reason);
    } else if (outcome === UnitReportOutcomes.resume) {
      if (
        unit.state === WorkUnitStates.recovering ||
        unit.state === WorkUnitStates.reopened
      ) {
        nextUnit = activateWorkUnit(unit);
      } else if (unit.state === WorkUnitStates.needsHuman) {
        if (await isConvergenceProtectedUnit()) {
          return refuseReport(
            store.state,
            status,
            digest,
            "incident-open",
            `Cannot resume work unit "${unitId}" via agent report while awaiting operator convergence resolution.`,
          );
        }
        return refuseReport(
          store.state,
          status,
          digest,
          "operator-channel-required",
          `Cannot resume work unit "${unitId}" from needs-human via agent report; only an operator-channel decision may clear a needs-human gate.`,
        );
      } else {
        return refuseReport(
          store.state,
          status,
          digest,
          "invalid-work-unit-state",
          `Cannot resume work unit "${unitId}" from state ${unit.state}.`,
        );
      }
    } else {
      return refuseReport(
        store.state,
        status,
        digest,
        "invalid-report-outcome",
        `Unsupported report outcome: ${String(outcome)}.`,
      );
    }
  } catch (error) {
    return refuseReport(
      store.state,
      status,
      digest,
      "invalid-work-unit-transition",
      error instanceof Error
        ? error.message
        : "Invalid work unit state transition.",
    );
  }

  const updatedQueue = updateWorkUnitInQueue(queue, nextUnit);
  const unitsSha256 = campaignSha256Hex(canonicalCampaignJson(updatedQueue));
  const appended = await store.append(
    {
      channel: "agent",
      op: AgentOps.report,
      ...(outcome === UnitReportOutcomes.needsHuman
        ? { outcome: UnitReportOutcomes.needsHuman }
        : {}),
      workUnit: unitId,
      unitsSha256,
    },
    { unitsState: updatedQueue },
  );
  const nextDigest = buildCampaignDigest(
    appended.state,
    appended.status,
    latestAcceptedOperator,
    collectUnshownUnplannedSummons(store.trace),
  );
  return immutableSnapshot({
    ok: true,
    refused: false,
    op: AgentOps.report,
    outcome,
    decision: CampaignDecisions.hold,
    unit: nextUnit,
    steering: appended.state.steering,
    state: appended.state,
    entry: appended.entry,
    status: appended.status,
    digest: nextDigest,
  });
}
