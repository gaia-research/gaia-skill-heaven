import {
  AgentOps,
  CampaignStates,
  CAMPAIGN_SCHEMA_IDS,
  EngineOps,
  OperatorVerbs,
  UnitReportOutcomes,
  WorkUnitStates,
  campaignSha256Hex,
  canonicalCampaignJson,
  immutableSnapshot,
  markWorkUnitNeedsHuman,
  toControllerStatus,
  updateWorkUnitInQueue,
  type CampaignState,
  type CampaignTraceEntry,
  type CampaignVerificationOptions,
  type ControllerStatus,
  type ConvergenceIncident,
  type PersistedCampaignTraceLine,
  type WorkUnitQueueState,
} from "skill-zero";

import {
  renderIncidentPacket,
  buildIncidentPacketGroup,
  type ManifestRenderGroup,
} from "../render.js";
import {
  CampaignStore,
  computeIncidentRecordSha256,
  computeIncidentsStoreSha256,
  getCoveredUnitIdsForIncidentId,
  parsePersistedIncidentPacket,
  type PersistedCampaignIncidentsStore,
  type PersistedConvergenceIncidentRecord,
  type PersistedIncidentPacket,
  type PersistedReconArtifactStore,
} from "../store.js";
import { loadOrInitializeWorkUnitQueue } from "./checkpoint.js";
import {
  buildCampaignDigest,
  collectUnshownUnplannedSummons,
  type CampaignDigest,
  type CampaignRefusalError,
} from "./status.js";

export type CampaignIncidentResult =
  | Readonly<{
      ok: true;
      refused: false;
      op: typeof AgentOps.incident;
      incidentId: string;
      shortDigest: string;
      packet: PersistedIncidentPacket;
      incident: ConvergenceIncident;
      incidentsStore: PersistedCampaignIncidentsStore;
      queue: WorkUnitQueueState;
      rendered: string;
      renderedGroup: ManifestRenderGroup;
      state: CampaignState;
      entry: CampaignTraceEntry;
      status: ControllerStatus;
      digest: CampaignDigest;
    }>
  | Readonly<{
      ok: false;
      refused: true;
      op: typeof AgentOps.incident;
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

function getLatestAcceptedOperator(
  trace: readonly CampaignTraceEntry[],
): CampaignTraceEntry | undefined {
  return [...trace]
    .reverse()
    .find((entry) => entry.channel === "operator" && entry.accepted);
}

function refuseIncident(
  state: CampaignState,
  status: ControllerStatus,
  digest: CampaignDigest,
  code: string,
  message: string,
): CampaignIncidentResult {
  return immutableSnapshot({
    ok: false,
    refused: true,
    op: AgentOps.incident,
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

export function parseConvergenceIncidentPacket(
  rawArgs: unknown,
):
  | { ok: true; packet: PersistedIncidentPacket }
  | { ok: false; message: string } {
  if (!isPlainObject(rawArgs)) {
    return {
      ok: false,
      message: "Incident input must be a plain object.",
    };
  }
  const ownKeys = Reflect.ownKeys(rawArgs);
  if (ownKeys.some((k) => typeof k !== "string")) {
    return {
      ok: false,
      message: "Incident input cannot contain symbol keys.",
    };
  }
  const stringKeys = ownKeys as string[];
  if (Object.hasOwn(rawArgs, "op") && rawArgs.op !== AgentOps.incident) {
    return {
      ok: false,
      message: "Incident input op must be 'incident' when supplied.",
    };
  }

  let candidate: Record<string, unknown>;
  if (Object.hasOwn(rawArgs, "packet")) {
    const allowedOuter = new Set(["op", "packet"]);
    if (stringKeys.some((k) => !allowedOuter.has(k))) {
      return {
        ok: false,
        message:
          "Incident call cannot mix packet wrapper with extra or unknown outer keys.",
      };
    }
    if (!isPlainObject(rawArgs.packet)) {
      return {
        ok: false,
        message: "Incident packet must be a plain object.",
      };
    }
    candidate = rawArgs.packet;
  } else {
    candidate = {};
    for (const key of stringKeys) {
      if (key === "op") continue;
      candidate[key] = rawArgs[key];
    }
  }

  const parsed = parsePersistedIncidentPacket(candidate);
  if (!parsed) {
    return {
      ok: false,
      message:
        "Incident packet failed closed schema validation: all 11 required fields must be non-empty, options must contain >= 2 { option, tradeoff } objects, reasonNeedsPerson must be one of product-intent | irreversible | authority-boundary | charter-gap, and unknown keys are rejected.",
    };
  }

  return { ok: true, packet: parsed };
}

export type IncidentPreparationCheck =
  | Readonly<{ ok: true; qualifiedUnits: readonly string[] }>
  | Readonly<{ ok: false; message: string }>;

const EMPTY_REFUSED_RECON_IDS: ReadonlySet<string> = new Set<string>();
const RECON_SHA256_CITATION_RE = /^recon-sha256:([^:]+):([0-9a-f]{64})$/;

export type ReconPreparationEvidence = Readonly<{
  refusedReconIds: ReadonlySet<string>;
  previewedReconIds: ReadonlySet<string>;
}>;

const EMPTY_RECON_PREPARATION_EVIDENCE: ReconPreparationEvidence = Object.freeze({
  refusedReconIds: EMPTY_REFUSED_RECON_IDS,
  previewedReconIds: EMPTY_REFUSED_RECON_IDS,
});

function collectMatchingReconIds(
  reconArtifact:
    | PersistedReconArtifactStore
    | Readonly<Record<string, unknown>>
    | null
    | undefined,
  gapPredicate: (gap: Record<string, unknown>) => boolean,
): ReadonlySet<string> {
  const matchedIds = new Set<string>();
  if (
    !reconArtifact ||
    !isPlainObject(reconArtifact) ||
    !isPlainObject(reconArtifact.records)
  ) {
    return matchedIds;
  }
  for (const [reconId, rawRecord] of Object.entries(reconArtifact.records)) {
    if (!isPlainObject(rawRecord) || !Array.isArray(rawRecord.gaps)) {
      continue;
    }
    if (
      rawRecord.gaps.some((gap) => isPlainObject(gap) && gapPredicate(gap))
    ) {
      matchedIds.add(reconId);
    }
  }
  return matchedIds;
}

export function extractRefusedReconIds(
  reconArtifact:
    | PersistedReconArtifactStore
    | Readonly<Record<string, unknown>>
    | null
    | undefined,
): ReadonlySet<string> {
  return collectMatchingReconIds(
    reconArtifact,
    (gap) =>
      gap.status === "refused" &&
      gap.noMatch === null &&
      isPlainObject(gap.refusal) &&
      gap.refusal.kind === "refused",
  );
}

export function extractPreviewedReconIds(
  reconArtifact:
    | PersistedReconArtifactStore
    | Readonly<Record<string, unknown>>
    | null
    | undefined,
): ReadonlySet<string> {
  return collectMatchingReconIds(
    reconArtifact,
    (gap) =>
      gap.status === "matched" &&
      gap.noMatch === null &&
      Array.isArray(gap.candidates) &&
      gap.candidates.length > 0,
  );
}

type TracePreparationAnalysis = Readonly<{
  prepAfterInstability: ReadonlyMap<string, boolean>;
  explicitRefusal: ReadonlyMap<string, boolean>;
}>;

function analyzeTracePreparation(
  traceLines: readonly PersistedCampaignTraceLine[],
  workAffected: readonly string[],
  existingIncidents: PersistedCampaignIncidentsStore | null = null,
  reconEvidence: ReconPreparationEvidence = EMPTY_RECON_PREPARATION_EVIDENCE,
): TracePreparationAnalysis {
  const affectedSet = new Set(workAffected);
  const firstInstabilitySeq = new Map<string, number>();
  const prepAfterInstability = new Map<string, boolean>();
  const explicitRefusal = new Map<string, boolean>();
  const seenReconIds = new Set<string>();

  const resetUnit = (unitId: string): void => {
    firstInstabilitySeq.delete(unitId);
    prepAfterInstability.delete(unitId);
    explicitRefusal.delete(unitId);
  };

  for (const line of traceLines) {
    if (line.entry.accepted !== true) {
      continue;
    }

    const ev = line.event;

    // Extract only the newly introduced reconId(s) for this A.recon event so
    // inherited citations from pre-approval or other-unit recon records never bleed over.
    let ownReconIds: string[] = [];
    if (ev?.channel === "agent" && ev.op === AgentOps.recon) {
      const citedIds: string[] = [];
      for (const citation of ev.recon.citations) {
        const match = RECON_SHA256_CITATION_RE.exec(citation);
        if (match !== null) {
          citedIds.push(match[1]!);
        }
      }
      ownReconIds = citedIds.filter((id) => !seenReconIds.has(id));
      for (const id of citedIds) {
        seenReconIds.add(id);
      }
    }

    if (
      ev?.channel === "operator" &&
      (ev.op === OperatorVerbs.decide || ev.op === OperatorVerbs.amend)
    ) {
      firstInstabilitySeq.clear();
      prepAfterInstability.clear();
      explicitRefusal.clear();
      continue;
    }

    if (ev?.channel === "operator" && ev.op === OperatorVerbs.answer) {
      for (const u of getCoveredUnitIdsForIncidentId(
        ev.incidentId,
        traceLines,
        existingIncidents,
      )) {
        resetUnit(u);
      }
      continue;
    }

    const unitId =
      ev?.channel === "engine" && ev.op === EngineOps.verify
        ? ev.workUnit
        : ev?.channel === "agent" &&
            (ev.op === AgentOps.report || ev.op === AgentOps.recon)
          ? ev.workUnit
          : line.entry.workUnit ?? undefined;

    if (!unitId || !affectedSet.has(unitId)) {
      continue;
    }

    if (ev?.channel === "engine" && ev.op === EngineOps.verify) {
      if (ev.passed === false) {
        if (!firstInstabilitySeq.has(unitId)) {
          firstInstabilitySeq.set(unitId, line.seq);
        }
      } else if (ev.passed === true && ev.closesUnit === true) {
        resetUnit(unitId);
      }
      continue;
    }

    if (ev?.channel === "agent" && ev.op === AgentOps.report) {
      // Agent-reported retrieval-refusal never grants preparation on its own;
      // server-observed unit-scoped A.recon refusal records are checked directly below.
      continue;
    }

    const triggerName = line.entry.trigger as string;
    const isReconPreview =
      ev?.channel === "agent" &&
      ev.op === AgentOps.recon &&
      ev.workUnit === unitId;
    const isFutureSummonOrPreview =
      triggerName === "summon" || triggerName === "preview";
    if (isReconPreview || isFutureSummonOrPreview) {
      if (isReconPreview) {
        if (ownReconIds.some((reconId) => reconEvidence.refusedReconIds.has(reconId))) {
          explicitRefusal.set(unitId, true);
        }
        const instabSeq = firstInstabilitySeq.get(unitId);
        if (
          instabSeq !== undefined &&
          line.seq > instabSeq &&
          ownReconIds.some((reconId) => reconEvidence.previewedReconIds.has(reconId))
        ) {
          prepAfterInstability.set(unitId, true);
        }
      } else {
        const instabSeq = firstInstabilitySeq.get(unitId);
        if (instabSeq !== undefined && line.seq > instabSeq) {
          prepAfterInstability.set(unitId, true);
        }
      }
      continue;
    }

    if (
      ev?.channel === "engine" &&
      (line.entry.signal as string) === "policy-refusal"
    ) {
      explicitRefusal.set(unitId, true);
    }
  }

  return { prepAfterInstability, explicitRefusal };
}

/**
 * Checks whether `unitId` has an active, post-reset `A.recon(workUnit)` entry
 * whose hash-verified `recon.json` record observed a server refusal (`status: "refused"`, not `no-match`).
 */
export function hasPostResetRefusedReconForUnit(
  traceLines: readonly PersistedCampaignTraceLine[],
  unitId: string,
  existingIncidents: PersistedCampaignIncidentsStore | null,
  refusedReconIds: ReadonlySet<string>,
): boolean {
  if (refusedReconIds.size === 0) {
    return false;
  }
  const { explicitRefusal } = analyzeTracePreparation(
    traceLines,
    [unitId],
    existingIncidents,
    { refusedReconIds, previewedReconIds: EMPTY_REFUSED_RECON_IDS },
  );
  return explicitRefusal.get(unitId) === true;
}

export function checkIncidentPreparationInTrace(
  traceLines: readonly PersistedCampaignTraceLine[],
  workAffected: readonly string[],
  existingIncidents: PersistedCampaignIncidentsStore | null = null,
  reconEvidence: ReconPreparationEvidence | ReadonlySet<string> = EMPTY_RECON_PREPARATION_EVIDENCE,
): IncidentPreparationCheck {
  const normalizedEvidence: ReconPreparationEvidence =
    reconEvidence instanceof Set
      ? {
          refusedReconIds: reconEvidence,
          previewedReconIds: EMPTY_REFUSED_RECON_IDS,
        }
      : (reconEvidence as ReconPreparationEvidence);
  const { prepAfterInstability, explicitRefusal } = analyzeTracePreparation(
    traceLines,
    workAffected,
    existingIncidents,
    normalizedEvidence,
  );

  const qualifiedUnits = workAffected.filter(
    (unitId) =>
      explicitRefusal.get(unitId) === true ||
      prepAfterInstability.get(unitId) === true,
  );
  if (qualifiedUnits.length === 0) {
    return {
      ok: false,
      message:
        "Refusing convergence incident: verified trace holds neither a post-instability skill preview/summon nor a server-observed unit-scoped refusal record for any affected work unit.",
    };
  }
  return { ok: true, qualifiedUnits };
}

export async function executeIncident(
  session: { readonly root: string },
  rawArgs: unknown,
  storeOptions: CampaignVerificationOptions = {},
): Promise<CampaignIncidentResult> {
  const store = await CampaignStore.load(session.root, storeOptions);
  const status = toControllerStatus(store.state, store.trace.at(-1));
  const latestAcceptedOperator = getLatestAcceptedOperator(store.trace);
  const digest = buildCampaignDigest(
    store.state,
    status,
    latestAcceptedOperator,
    collectUnshownUnplannedSummons(store.trace),
  );

  if (store.corrupted) {
    return refuseIncident(
      store.state,
      status,
      digest,
      "campaign-corrupted",
      store.error ?? "Campaign trace failed verification (FAILED_SAFE).",
    );
  }

  const parsedPacket = parseConvergenceIncidentPacket(rawArgs);
  if (!parsedPacket.ok) {
    return refuseIncident(
      store.state,
      status,
      digest,
      "invalid-incident-packet",
      parsedPacket.message,
    );
  }

  if (
    store.state.state !== CampaignStates.executing ||
    !store.state.approved ||
    store.state.charter === null
  ) {
    return refuseIncident(
      store.state,
      status,
      digest,
      "invalid-campaign-state",
      `Cannot open convergence incident in state ${store.state.state} (approved=${store.state.approved}).`,
    );
  }

  const { packet } = parsedPacket;
  const loadedQueue = await loadOrInitializeWorkUnitQueue(store);
  const queue = loadedQueue.queue;
  const unitsById = new Map(queue.units.map((u) => [u.id, u]));

  for (const unitId of packet.workAffected) {
    const unit = unitsById.get(unitId);
    if (!unit) {
      return refuseIncident(
        store.state,
        status,
        digest,
        "unknown-work-unit",
        `Affected work unit "${unitId}" does not exist in the charter queue.`,
      );
    }
    if (unit.state === WorkUnitStates.done) {
      return refuseIncident(
        store.state,
        status,
        digest,
        "invalid-work-unit-state",
        `Work unit "${unitId}" is already done and cannot be marked needs-human by a convergence incident.`,
      );
    }
  }

  const existingIncidents = await store.loadIncidentsState();
  let reconEvidence: ReconPreparationEvidence;
  try {
    const reconArtifact = await store.loadReconArtifact();
    reconEvidence = {
      refusedReconIds: extractRefusedReconIds(reconArtifact),
      previewedReconIds: extractPreviewedReconIds(reconArtifact),
    };
  } catch (error) {
    return refuseIncident(
      store.state,
      status,
      digest,
      "campaign-corrupted",
      error instanceof Error
        ? error.message
        : "Failed to verify server retrieval refusal evidence (FAILED_SAFE).",
    );
  }
  const prepCheck = checkIncidentPreparationInTrace(
    store.traceLines,
    packet.workAffected,
    existingIncidents,
    reconEvidence,
  );
  if (!prepCheck.ok) {
    return refuseIncident(
      store.state,
      status,
      digest,
      "incident-preparation-required",
      prepCheck.message,
    );
  }

  const allowedSet = new Set(store.state.charter.allowedSkills);
  const affectedSkills = packet.workAffected
    .map((id) => unitsById.get(id)!.skill)
    .filter((s): s is string => s !== null && allowedSet.has(s));
  const consultedAllowedSkills = packet.skillsConsulted.filter((s) =>
    allowedSet.has(s),
  );
  const incidentSkills = Array.from(
    new Set([...affectedSkills, ...consultedAllowedSkills]),
  );

  let updatedQueue = queue;
  for (const unitId of packet.workAffected) {
    const current = unitsById.get(unitId)!;
    const blockedUnit =
      current.state === WorkUnitStates.needsHuman
        ? current
        : markWorkUnitNeedsHuman(current, packet.whyProgressStopped);
    updatedQueue = updateWorkUnitInQueue(updatedQueue, blockedUnit);
  }

  const seq = store.trace.length;
  const incidentId = `incident-r${store.state.charterRevision}-s${seq}`;
  const recordSha256 = computeIncidentRecordSha256({
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    incidentId,
    charterRevision: store.state.charterRevision,
    openedAtSeq: seq,
    packet,
  });
  const shortDigest = recordSha256.slice(0, 12);

  const newRecord: PersistedConvergenceIncidentRecord = {
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    incidentId,
    charterRevision: store.state.charterRevision,
    status: "open",
    openedAtSeq: seq,
    packet,
    incidentSha256: recordSha256,
    shortDigest,
    answeredAtSeq: null,
    answer: null,
    answerProvenance: null,
    supersededAtSeq: null,
    supersededByCharterRevision: null,
  };

  const nextIncidentsStore: PersistedCampaignIncidentsStore = {
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    activeIncidentId: incidentId,
    incidents: [...(existingIncidents?.incidents ?? []), newRecord],
  };

  const unitsSha256 = campaignSha256Hex(canonicalCampaignJson(updatedQueue));
  const incidentSha256 = computeIncidentsStoreSha256(nextIncidentsStore);

  const incident: ConvergenceIncident = immutableSnapshot({
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    id: incidentId,
    description: packet.whyProgressStopped,
    skills: incidentSkills,
    requiresPerson: true,
  });

  const appended = await store.append(
    {
      channel: "agent",
      op: AgentOps.incident,
      incident,
      unitsSha256,
      incidentSha256,
    },
    {
      unitsState: updatedQueue,
      incidentsState: nextIncidentsStore,
    },
  );

  const nextDigest = buildCampaignDigest(
    appended.state,
    appended.status,
    latestAcceptedOperator,
    collectUnshownUnplannedSummons(store.trace),
  );
  const rendered = renderIncidentPacket({
    record: newRecord,
    stateIncident: incident,
  });
  const renderedGroup = buildIncidentPacketGroup({
    record: newRecord,
    stateIncident: incident,
  });

  return immutableSnapshot({
    ok: true,
    refused: false,
    op: AgentOps.incident,
    incidentId,
    shortDigest,
    packet,
    incident,
    incidentsStore: nextIncidentsStore,
    queue: updatedQueue,
    rendered,
    renderedGroup,
    state: appended.state,
    entry: appended.entry,
    status: appended.status,
    digest: nextDigest,
  });
}
