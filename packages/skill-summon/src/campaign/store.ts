import { randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import {
  appendFile,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rm,
  writeFile,
  type FileHandle,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CAMPAIGN_SESSION_BINDING_FILE,
  CAMPAIGN_SESSION_BINDING_SCHEMA,
  CAMPAIGN_SESSION_MANIFEST_FILE,
  CampaignStates,
  EngineOps,
  INCIDENT_REASONS,
  MAX_CAMPAIGN_FILE_READ_RETRIES,
  MAX_CAMPAIGN_STORE_FILE_BYTES,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
  ReceiptStatuses,
  UnitReportOutcomes,
  WorkUnitStates,
  campaignSha256Hex,
  canonicalCampaignJson,
  computeCampaignTraceSeq0Sha256,
  createCampaignOperatorEvent,
  formatCampaignEvidenceLine,
  formatCampaignTraceLine,
  formatVerifyReceiptLine,
  immutableSnapshot,
  initialCampaignState,
  parseCampaignCharter,
  parseCampaignEvent,
  parseCampaignEvidenceLines,
  parseCampaignManifest,
  isNativeGapStatus,
  isValidManifestForRecon,
  parseGapRef,
  parseCampaignTraceLines,
  parseVerifyReceipt,
  parseVerifyReceiptLines,
  parseWorkUnitQueueState,
  replayCampaign,
  serializeCampaignRecord,
  stepCampaign,
  toControllerStatus,
  verifyCampaignTraceLines,
  type CampaignCharter,
  type CampaignEvent,
  type CampaignManifest,
  type CampaignReconRecordInput,
  type CampaignOperatorCommand,
  type CampaignQueueItem,
  type CampaignRecon,
  type CampaignSessionBinding,
  type CampaignState,
  type CampaignTraceEntry,
  type CampaignTraceRecord,
  type CampaignVerificationOptions,
  type ControllerStatus,
  type ConvergenceIncident,
  type EngineCommand,
  type IncidentReason,
  type OperatorEventCapability,
  type PersistedCampaignEvidenceLine,
  type PersistedCampaignTraceLine,
  type VerifyReceipt,
  type WorkUnitQueueState,
} from "skill-zero";

import {
  assertConfinedPath,
  assertDisposableSessionRoot,
  isSessionLayerValidatedRoot,
} from "../summon/session.js";
import {
  acquireCampaignStoreClaimForRoot,
  assertCampaignStoreClaimBorrowActive,
  assertSessionClaimActive,
  isCampaignClaimPresentReadOnly,
  isCurrentProcessUid,
  type AcquiredSessionClaim,
  type CampaignStoreClaimBorrow,
} from "../summon/session-ownership.js";

export { MAX_CAMPAIGN_FILE_READ_RETRIES, MAX_CAMPAIGN_STORE_FILE_BYTES };

const gateTransactionQueues = new Map<string, Promise<void>>();

/** Serializes concurrent gate-then-materialize calls per root within this process. */
async function runWithGateTransactionQueue<T>(
  sessionRoot: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(sessionRoot);
  const prev = gateTransactionQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const next = prev.then(() => gate);
  gateTransactionQueues.set(key, next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (gateTransactionQueues.get(key) === next) {
      gateTransactionQueues.delete(key);
    }
  }
}

async function acquireClaimWithBoundedWait(
  sessionRoot: string,
): Promise<AcquiredSessionClaim> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const claim = await acquireCampaignStoreClaimForRoot(sessionRoot);
    if (claim.status === "acquired") return claim;
    if (claim.status !== "busy") {
      throw new Error(
        `Refusing campaign gate transaction: campaign store ownership claim is ${claim.status}`,
      );
    }
    await sleep(10);
  }
  throw new Error(
    "Refusing campaign gate transaction: campaign store ownership claim remained busy.",
  );
}

export const CAMPAIGN_DIR_NAME = "campaign";
export const CAMPAIGN_TRACE_FILE = "trace.jsonl";
export const CAMPAIGN_EVIDENCE_FILE = "evidence.jsonl";
export const CAMPAIGN_STATUS_FILE = "status.json";
export const CAMPAIGN_GOAL_FILE = "goal.json";
export const CAMPAIGN_RECON_FILE = "recon.json";
export const CAMPAIGN_CHARTER_FILE = "charter.json";
export const CAMPAIGN_OPERATOR_LOG_FILE = "operator.jsonl";
export const CAMPAIGN_UNITS_FILE = "units.json";
export const CAMPAIGN_RECEIPTS_FILE = "receipts.jsonl";
export const CAMPAIGN_INCIDENTS_FILE = "incidents.json";
export const CAMPAIGN_GOAL_STAGE_FILE = ".goal.stage.json";
export const CAMPAIGN_RECON_STAGE_FILE = ".recon.stage.json";
export const CAMPAIGN_CHARTER_STAGE_FILE = ".charter.stage.json";
export const CAMPAIGN_UNITS_STAGE_FILE = ".units.stage.json";
export const CAMPAIGN_RECEIPTS_STAGE_FILE = ".receipts.stage.jsonl";
export const CAMPAIGN_INCIDENTS_STAGE_FILE = ".incidents.stage.json";
export const CAMPAIGN_TX_STAGE_FILE = ".tx.stage.json";

export type PersistedIncidentOption = Readonly<{
  option: string;
  tradeoff: string;
}>;

export type PersistedIncidentPacket = Readonly<{
  workAffected: readonly string[];
  whatWasAttempted: string;
  whyProgressStopped: string;
  branchesExplored: readonly string[];
  evidence: readonly string[];
  skillsConsulted: readonly string[];
  whatIsRuledOut: readonly string[];
  options: readonly PersistedIncidentOption[];
  reasonNeedsPerson: IncidentReason;
  questions: readonly string[];
  whatHappensAfterAnswer: string;
  humanLedSkills?: readonly string[];
}>;

export type PersistedConvergenceIncidentRecord = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.incident;
  incidentId: string;
  charterRevision: number;
  status: "open" | "answered" | "superseded-by-amendment";
  openedAtSeq: number;
  packet: PersistedIncidentPacket;
  incidentSha256: string;
  shortDigest: string;
  answeredAtSeq: number | null;
  answer: string | null;
  answerProvenance: Readonly<{
    attribution: typeof OPERATOR_ATTRIBUTION;
    operatorChannel: typeof OPERATOR_CHANNEL_MCP_ELICITATION;
    multiplexed: boolean;
    optIn: boolean;
  }> | null;
  supersededAtSeq: number | null;
  supersededByCharterRevision: number | null;
}>;

export type PersistedCampaignIncidentsStore = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.incident;
  activeIncidentId: string | null;
  incidents: readonly PersistedConvergenceIncidentRecord[];
}>;

export type CampaignCharterArsenalItem = Readonly<{
  gapIndex: number;
  gap: string;
  cardRef: string;
  skillId: string;
  name: string;
  lane: string;
  invocation: string | null;
  convergenceOnly: boolean;
  phase: string;
}>;

/** A native work unit: no skill; cites a recon gap that found no capability (no-match or refused). */
export type CampaignCharterNativeUnit = Readonly<{
  /** The queue item id this unit became. */
  id: string;
  gapIndex: number;
  gap: string;
  gapRef: string;
  gapStatus: "no-match" | "refused";
  phase: string;
}>;

export type CampaignCharterAuthoritySplit = Readonly<{
  automatic: readonly string[];
  humanOnly: readonly string[];
}>;

export type CampaignCharterTemplate = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.charter;
  revision: number;
  reconId: string;
  goal: string;
  phases: readonly string[];
  arsenal: readonly CampaignCharterArsenalItem[];
  /** Present only when the charter has native work units. */
  nativeUnits?: readonly CampaignCharterNativeUnit[];
  allowedSkills: readonly string[];
  excludedSkills?: readonly string[];
  queue: readonly CampaignQueueItem[];
  authority: CampaignCharterAuthoritySplit;
  recoverLimit: number;
  reopenLimit: number;
  sessionRetention: number;
  checkpoints: readonly string[];
  stops: readonly string[];
  clauses: readonly string[];
  acceptanceCommands?: readonly string[];
  charterSha256: string;
  shortDigest: string;
}>;

export type PersistedCampaignCharterStrategy = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.charter;
  charter: CampaignCharter;
  charterTemplate: CampaignCharterTemplate;
  manifest: CampaignManifest;
  reconId: string;
  charterSha256: string;
  shortDigest: string;
}>;

export function computeCharterStrategySha256(
  strategy: PersistedCampaignCharterStrategy,
): string {
  return campaignSha256Hex(canonicalCampaignJson(strategy));
}

export function stripSelfCharterShaClause(
  revision: number,
  clauses: readonly string[],
): string[] {
  const prefix = `charter-sha256:r${revision}:`;
  return clauses.filter((c) => !c.startsWith(prefix));
}

export function computeCharterCoreSha256(strategy: {
  schema: string;
  reconId: string;
  charter: CampaignCharter;
  charterTemplate: CampaignCharterTemplate;
  manifest: CampaignManifest;
}): string {
  return campaignSha256Hex(
    canonicalCampaignJson({
      schema: strategy.schema,
      reconId: strategy.reconId,
      charter: {
        ...strategy.charter,
        clauses: stripSelfCharterShaClause(
          strategy.charter.revision,
          strategy.charter.clauses,
        ),
      },
      charterTemplate: {
        ...strategy.charterTemplate,
        clauses: stripSelfCharterShaClause(
          strategy.charter.revision,
          strategy.charterTemplate.clauses,
        ),
      },
      manifest: strategy.manifest,
    }),
  );
}

export function formatCharterSha256Clause(
  revision: number,
  sha256: string,
): string {
  return `charter-sha256:r${revision}:${sha256}`;
}

const CHARTER_SHA256_CLAUSE_RE = /^charter-sha256:r(\d+):([0-9a-f]{64})$/;

export type CampaignGoalContract = Readonly<{
  goal: string;
  workUniverse: readonly string[];
  repositories: readonly string[];
  acceptanceCommands: readonly string[];
  humanOnlyOperations: readonly string[];
  stopConditions: readonly string[];
}>;

export type PersistedReconArtifactStore = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.recon;
  reconId: string;
  gaps: readonly unknown[];
  findings: readonly string[];
  citations: readonly string[];
  records: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}>;

export function computeGoalContractSha256(
  contract: CampaignGoalContract,
): string {
  return campaignSha256Hex(canonicalCampaignJson(contract));
}

export function stripSelfReconShaCitation(
  reconId: string,
  citations: readonly string[],
): string[] {
  const prefix = `recon-sha256:${reconId}:`;
  return citations.filter((c) => !c.startsWith(prefix));
}

export function computeReconCoreSha256(record: {
  schema: string;
  reconId: string;
  gaps: readonly unknown[];
  findings: readonly string[];
  citations: readonly string[];
}): string {
  return campaignSha256Hex(
    canonicalCampaignJson({
      schema: record.schema,
      reconId: record.reconId,
      gaps: record.gaps,
      findings: record.findings,
      citations: stripSelfReconShaCitation(record.reconId, record.citations),
    }),
  );
}

export function formatReconSha256Citation(
  reconId: string,
  sha256: string,
): string {
  return `recon-sha256:${reconId}:${sha256}`;
}

const GOAL_CONTRACT_KEYS = [
  "goal",
  "workUniverse",
  "repositories",
  "acceptanceCommands",
  "humanOnlyOperations",
  "stopConditions",
] as const;

function parseNonEmptyTrimmedStringArray(arr: unknown, preserveWhitespace = false): string[] | null {
  if (!Array.isArray(arr) || Object.getPrototypeOf(arr) !== Array.prototype) {
    return null;
  }
  if (Reflect.ownKeys(arr).length !== arr.length + 1) {
    return null;
  }
  if (arr.length === 0) {
    return null;
  }
  const result: string[] = [];
  for (let i = 0; i < arr.length; i++) {
    const d = Object.getOwnPropertyDescriptor(arr, String(i));
    if (
      !d ||
      !Object.hasOwn(d, "value") ||
      !d.enumerable ||
      typeof d.value !== "string"
    ) {
      return null;
    }
    const trimmed = d.value.trim();
    if (trimmed.length === 0) {
      return null;
    }
    result.push(preserveWhitespace ? d.value : trimmed);
  }
  return result;
}

export function parseCampaignGoalContract(
  value: unknown,
): CampaignGoalContract | null {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return null;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return null;
    }
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const allowed = new Set<string>(GOAL_CONTRACT_KEYS);
    if (
      Reflect.ownKeys(value).some(
        (k) => typeof k !== "string" || !allowed.has(k),
      )
    ) {
      return null;
    }
    for (const key of GOAL_CONTRACT_KEYS) {
      const d = descriptors[key];
      if (!d || !Object.hasOwn(d, "value") || d.enumerable !== true) {
        return null;
      }
    }
    const goalRaw = descriptors.goal!.value;
    if (typeof goalRaw !== "string" || goalRaw.trim().length === 0) {
      return null;
    }
    const workUniverse = parseNonEmptyTrimmedStringArray(
      descriptors.workUniverse!.value,
    );
    const repositories = parseNonEmptyTrimmedStringArray(
      descriptors.repositories!.value,
    );
    const acceptanceCommands = parseNonEmptyTrimmedStringArray(
      descriptors.acceptanceCommands!.value,
      true,
    );
    const humanOnlyOperations = parseNonEmptyTrimmedStringArray(
      descriptors.humanOnlyOperations!.value,
    );
    const stopConditions = parseNonEmptyTrimmedStringArray(
      descriptors.stopConditions!.value,
    );
    if (
      !workUniverse ||
      !repositories ||
      !acceptanceCommands ||
      !humanOnlyOperations ||
      !stopConditions
    ) {
      return null;
    }
    return immutableSnapshot({
      goal: goalRaw.trim(),
      workUniverse,
      repositories,
      acceptanceCommands,
      humanOnlyOperations,
      stopConditions,
    });
  } catch {
    return null;
  }
}

export type CampaignStoreAppendResult = Readonly<{
  state: CampaignState;
  entry: CampaignTraceEntry;
  status: ControllerStatus;
}>;

export type CampaignStoreAppendOptions = Readonly<{
  goalContract?: CampaignGoalContract;
  reconRecord?: Readonly<Record<string, unknown>>;
  charterStrategy?: PersistedCampaignCharterStrategy;
  requireGoalContractOnOpen?: boolean;
  unitsState?: WorkUnitQueueState;
  receipt?: VerifyReceipt;
  incidentsState?: PersistedCampaignIncidentsStore;
}>;

export type CampaignStoreLoadOptions = CampaignVerificationOptions & {
  refreshStatus?: boolean;
  claimBorrow?: CampaignStoreClaimBorrow;
};

/**
 * Persistent campaign store confined to `<sessionRoot>/campaign/`.
 *
 * Threat model for separately bound persistence evidence (`evidence.jsonl`):
 * - Serialized `operator` and `engine` events in `trace.jsonl` have NO intrinsic
 *   authority. Replay and verification NEVER authorize an event merely because
 *   of its `channel`, `accepted` flag, or any assertion inside `trace.jsonl`.
 * - In-process `append()` receives live branded `CampaignEvent` instances
 *   (`stepCampaign` checks the private engine WeakSets). For each step, the
 *   store records a separate `evidence.jsonl` entry binding `(seq,
 *   authorizedPrivileged, sha256(canonical(event)), sha256(canonicalRecord))`.
 * - Against trace-only tampering (editing/truncating/reordering `trace.jsonl`,
 *   forging `operator`/`engine` claims, flipping `accepted`, or deleting a
 *   trailing no-op), `evidence.jsonl` mismatches and load fails closed into
 *   `FAILED_SAFE` without repairing or rewriting `trace.jsonl`.
 * - Against an attacker with arbitrary write access to the entire `campaign/`
 *   directory (who could rewrite both `trace.jsonl` and `evidence.jsonl`
 *   consistently), a sibling file cannot provide cryptographic root-of-trust;
 *   callers requiring stronger guarantees must supply an out-of-band
 *   `authorize(event, index)` callback and/or `expectedRecord` commitment via
 *   `CampaignVerificationOptions`.
 */
export class CampaignStore {
  readonly sessionRoot: string;
  readonly campaignDir: string;
  readonly tracePath: string;
  readonly evidencePath: string;
  readonly statusPath: string;
  readonly goalPath: string;
  readonly reconPath: string;
  readonly charterPath: string;
  readonly operatorLogPath: string;
  readonly unitsPath: string;
  readonly receiptsPath: string;
  readonly incidentsPath: string;
  readonly goalStagePath: string;
  readonly reconStagePath: string;
  readonly charterStagePath: string;
  readonly unitsStagePath: string;
  readonly receiptsStagePath: string;
  readonly incidentsStagePath: string;
  readonly txStagePath: string;

  #initial: CampaignState;
  #state: CampaignState;
  #lines: PersistedCampaignTraceLine[];
  #hasTrace: boolean;
  #hasCompleteEvidence: boolean;
  #evidenceError: string | undefined;
  #corrupted: boolean;
  #error: string | undefined;
  #recordSha256: string | undefined;
  #options: CampaignVerificationOptions;
  #appendQueue: Promise<void> = Promise.resolve();
  #goalContract: CampaignGoalContract | null = null;
  #reconArtifact: PersistedReconArtifactStore | null = null;
  #charterStrategy: PersistedCampaignCharterStrategy | null = null;

  private constructor(
    sessionRoot: string,
    state: CampaignState,
    lines: PersistedCampaignTraceLine[],
    hasTrace: boolean,
    hasCompleteEvidence: boolean,
    corrupted: boolean,
    error?: string,
    recordSha256?: string,
    options: CampaignVerificationOptions = {},
    evidenceError?: string,
    goalContract: CampaignGoalContract | null = null,
    reconArtifact: PersistedReconArtifactStore | null = null,
    charterStrategy: PersistedCampaignCharterStrategy | null = null,
  ) {
    this.sessionRoot = sessionRoot;
    this.campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
    this.tracePath = path.join(this.campaignDir, CAMPAIGN_TRACE_FILE);
    this.evidencePath = path.join(this.campaignDir, CAMPAIGN_EVIDENCE_FILE);
    this.statusPath = path.join(this.campaignDir, CAMPAIGN_STATUS_FILE);
    this.goalPath = path.join(this.campaignDir, CAMPAIGN_GOAL_FILE);
    this.reconPath = path.join(this.campaignDir, CAMPAIGN_RECON_FILE);
    this.charterPath = path.join(this.campaignDir, CAMPAIGN_CHARTER_FILE);
    this.operatorLogPath = path.join(this.campaignDir, CAMPAIGN_OPERATOR_LOG_FILE);
    this.unitsPath = path.join(this.campaignDir, CAMPAIGN_UNITS_FILE);
    this.receiptsPath = path.join(this.campaignDir, CAMPAIGN_RECEIPTS_FILE);
    this.incidentsPath = path.join(this.campaignDir, CAMPAIGN_INCIDENTS_FILE);
    this.goalStagePath = path.join(this.campaignDir, CAMPAIGN_GOAL_STAGE_FILE);
    this.reconStagePath = path.join(this.campaignDir, CAMPAIGN_RECON_STAGE_FILE);
    this.charterStagePath = path.join(this.campaignDir, CAMPAIGN_CHARTER_STAGE_FILE);
    this.unitsStagePath = path.join(this.campaignDir, CAMPAIGN_UNITS_STAGE_FILE);
    this.receiptsStagePath = path.join(this.campaignDir, CAMPAIGN_RECEIPTS_STAGE_FILE);
    this.incidentsStagePath = path.join(this.campaignDir, CAMPAIGN_INCIDENTS_STAGE_FILE);
    this.txStagePath = path.join(this.campaignDir, CAMPAIGN_TX_STAGE_FILE);
    this.#initial = initialCampaignState();
    this.#state = state;
    this.#lines = lines;
    this.#hasTrace = hasTrace;
    this.#hasCompleteEvidence = hasCompleteEvidence;
    this.#evidenceError = evidenceError;
    this.#corrupted = corrupted;
    this.#error = error;
    this.#recordSha256 = recordSha256;
    this.#options = options;
    this.#goalContract = goalContract;
    this.#reconArtifact = reconArtifact;
    this.#charterStrategy = charterStrategy;
  }

  get state(): CampaignState {
    return this.#state;
  }

  get trace(): readonly CampaignTraceEntry[] {
    return this.#lines.map((line) => line.entry);
  }

  get traceLines(): readonly PersistedCampaignTraceLine[] {
    return Object.freeze([...this.#lines]);
  }

  get hasTrace(): boolean {
    return this.#hasTrace;
  }

  get corrupted(): boolean {
    return this.#corrupted;
  }

  get error(): string | undefined {
    return this.#error;
  }

  get recordSha256(): string | undefined {
    return this.#recordSha256;
  }

  async loadGoalContract(): Promise<CampaignGoalContract | null> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return null;
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      this.#goalContract = null;
      this.#reconArtifact = null;
      return null;
    }
    this.#goalContract = disk.goalContract;
    this.#reconArtifact = disk.reconArtifact;
    return disk.goalContract;
  }

  async loadReconArtifact(
    reconId?: string,
  ): Promise<PersistedReconArtifactStore | Readonly<Record<string, unknown>> | null> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return null;
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      this.#goalContract = null;
      this.#reconArtifact = null;
      return null;
    }
    this.#goalContract = disk.goalContract;
    this.#reconArtifact = disk.reconArtifact;
    if (!disk.reconArtifact) {
      return null;
    }
    if (reconId !== undefined) {
      return disk.reconArtifact.records[reconId] ?? null;
    }
    return disk.reconArtifact;
  }

  static async load(
    sessionRoot: string,
    options: CampaignStoreLoadOptions = {},
  ): Promise<CampaignStore> {
    await assertCampaignSessionRoot(sessionRoot);
    const refreshStatus = options.refreshStatus ?? true;
    const claimBorrow = options.claimBorrow;
    const verificationOptions: CampaignVerificationOptions = {
      authorize: options.authorize,
      expectedRecord: options.expectedRecord,
    };
    const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
    const statusPath = path.join(campaignDir, CAMPAIGN_STATUS_FILE);

    await assertConfinedPath(sessionRoot, campaignDir, "Campaign directory");

    let campaignDirExists = false;
    try {
      const dirStat = await lstat(campaignDir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
        throw new Error(`Campaign directory ${campaignDir} must be a real directory.`);
      }
      campaignDirExists = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    if (!campaignDirExists) {
      if (claimBorrow !== undefined) {
        await assertCampaignStoreClaimBorrowActive(claimBorrow, sessionRoot, {
          fullConfinementCheck: false,
        });
      } else {
        const claimState = await isCampaignClaimPresentReadOnly(sessionRoot);
        if (claimState !== "absent") {
          throw new Error(
            refreshStatus
              ? `Refusing to load campaign store: campaign store ownership claim is ${claimState}`
              : `Refusing unstable read-only campaign load: campaign store ownership claim is ${claimState}`,
          );
        }
      }
      return new CampaignStore(
        sessionRoot,
        initialCampaignState(),
        [],
        false,
        true,
        false,
        undefined,
        undefined,
        verificationOptions,
      );
    }

    if (claimBorrow !== undefined) {
      await assertCampaignStoreClaimBorrowActive(claimBorrow, sessionRoot);
      const verified = await verifyOnDiskState(sessionRoot, verificationOptions);
      if (verified.kind !== "absent" && refreshStatus) {
        await assertCampaignStoreClaimBorrowActive(claimBorrow, sessionRoot);
      }
      return buildLoadedStore(
        sessionRoot,
        statusPath,
        verified,
        refreshStatus,
        verificationOptions,
      );
    }

    if (!refreshStatus) {
      const verified = await verifyReadOnlyConsistentSnapshot(
        sessionRoot,
        verificationOptions,
      );
      return buildLoadedStore(
        sessionRoot,
        statusPath,
        verified,
        false,
        verificationOptions,
      );
    }

    const claim = await acquireCampaignStoreClaimForRoot(sessionRoot);
    if (claim.status !== "acquired") {
      throw new Error(
        `Refusing to load campaign store: campaign store ownership claim is ${claim.status}`,
      );
    }

    try {
      const verified = await verifyOnDiskState(sessionRoot, verificationOptions);
      if (verified.kind !== "absent") {
        await assertSessionClaimActive(
          claim,
          sessionRoot,
          "campaign status refresh",
        );
      }
      return await buildLoadedStore(
        sessionRoot,
        statusPath,
        verified,
        true,
        verificationOptions,
      );
    } finally {
      await claim.release();
    }
  }

  /**
   * Serializes campaign gate verification, skill materialization, and resulting
   * unplanned trace appends under the cross-process campaign store ownership
   * claim (including when `campaign/` does not yet exist), revalidating fresh
   * disk state under lock.
   */
  static async withExclusiveGateTransaction<T>(
    sessionRoot: string,
    fn: (tx: {
      store: CampaignStore | null;
      appendHeld:
        | ((
            event: CampaignEvent | unknown,
            options?: CampaignStoreAppendOptions,
          ) => Promise<CampaignStoreAppendResult>)
        | null;
    }) => Promise<T>,
  ): Promise<T> {
    await assertCampaignSessionRoot(sessionRoot);
    return runWithGateTransactionQueue(sessionRoot, async () => {
      const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
      const statusPath = path.join(campaignDir, CAMPAIGN_STATUS_FILE);
      const claim = await acquireClaimWithBoundedWait(sessionRoot);
      try {
        let campaignExists = false;
        try {
          await lstat(campaignDir);
          campaignExists = true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error;
          }
        }
        if (!campaignExists) {
          return await fn({ store: null, appendHeld: null });
        }

        await assertConfinedPath(sessionRoot, campaignDir, "Campaign directory");
        const verified = await verifyOnDiskState(sessionRoot, {});
        if (verified.kind !== "absent") {
          await assertSessionClaimActive(
            claim,
            sessionRoot,
            "campaign gate transaction",
          );
        }
        const store = await buildLoadedStore(
          sessionRoot,
          statusPath,
          verified,
          true,
          {},
        );
        return await fn({
          store,
          appendHeld: (event, appendOptions) =>
            store.#appendWithClaim(claim, event, appendOptions),
        });
      } finally {
        await claim.release();
      }
    });
  }

  /**
   * Open the campaign. A session manifest that exists but is unusable refuses
   * the open before anything is appended (`SessionManifestUnavailableError`). A
   * manifest that is simply absent opens without a session id; the returned
   * `sessionId` is `null` then, and the campaign is never bound for replay.
   */
  async openCampaign(
    goalContract: CampaignGoalContract,
  ): Promise<CampaignStoreAppendResult & { readonly sessionId: string | null }> {
    const validatedGoal = parseCampaignGoalContract(goalContract);
    if (!validatedGoal) {
      throw new Error("Invalid campaign goal contract.");
    }
    const goalSha256 = computeGoalContractSha256(validatedGoal);
    const manifest = await readSessionManifestState(this.sessionRoot);
    if (manifest.kind === "unavailable") {
      throw new SessionManifestUnavailableError(manifest.reason);
    }
    const sessionId = manifest.kind === "present" ? manifest.id : undefined;
    const appended = await this.append(
      {
        channel: "agent",
        op: AgentOps.open,
        goalSha256,
        acceptanceCommands: validatedGoal.acceptanceCommands,
        ...(sessionId !== undefined ? { sessionId } : {}),
      },
      { goalContract: validatedGoal, requireGoalContractOnOpen: true },
    );
    return { ...appended, sessionId: sessionId ?? null };
  }

  async appendRecon(
    reconRecord: Readonly<Record<string, unknown>>,
    traceRecon: CampaignRecon,
    workUnit?: string,
  ): Promise<CampaignStoreAppendResult> {
    return this.append(
      {
        channel: "agent",
        op: AgentOps.recon,
        recon: traceRecon,
        ...(workUnit !== undefined ? { workUnit } : {}),
      },
      { reconRecord },
    );
  }

  async proposeCharter(
    charter: CampaignCharter,
    charterStrategy: PersistedCampaignCharterStrategy,
  ): Promise<CampaignStoreAppendResult> {
    return this.append(
      { channel: "agent", op: AgentOps.propose, charter },
      { charterStrategy },
    );
  }

  async amendCharter(
    capability: OperatorEventCapability,
    command: Extract<CampaignOperatorCommand, { op: typeof OperatorVerbs.amend }>,
    charterStrategy: PersistedCampaignCharterStrategy,
    appendOptions: Pick<
      CampaignStoreAppendOptions,
      "unitsState" | "incidentsState"
    > = {},
  ): Promise<CampaignStoreAppendResult> {
    const event = createCampaignOperatorEvent(capability, command);
    return this.append(event, { charterStrategy, ...appendOptions });
  }

  async loadCharterStrategy(): Promise<PersistedCampaignCharterStrategy | null> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return null;
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      this.#goalContract = null;
      this.#reconArtifact = null;
      this.#charterStrategy = null;
      return null;
    }
    this.#goalContract = disk.goalContract;
    this.#reconArtifact = disk.reconArtifact;
    this.#charterStrategy = disk.charterStrategy;
    return disk.charterStrategy;
  }

  async loadUnitsState(): Promise<WorkUnitQueueState | null> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return null;
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      return null;
    }
    return disk.unitsState;
  }

  async loadReceipts(): Promise<readonly VerifyReceipt[]> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return [];
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      return [];
    }
    return disk.receipts;
  }

  async loadIncidentsState(): Promise<PersistedCampaignIncidentsStore | null> {
    if (this.#corrupted) {
      throw new Error(
        this.#error ?? "Campaign store is corrupted (FAILED_SAFE).",
      );
    }
    if (!this.#hasTrace) {
      return null;
    }
    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(disk.error);
    }
    if (disk.kind === "absent") {
      return null;
    }
    return disk.incidentsState;
  }

  async appendOperatorLog(entry: Readonly<Record<string, unknown>>): Promise<void> {
    const run = this.#appendQueue.then(() =>
      this.#appendOperatorLogSerialized(entry),
    );
    this.#appendQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async #appendOperatorLogSerialized(
    entry: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    await ensureConfinedCampaignDir(this.sessionRoot, this.campaignDir);
    await assertConfinedPath(
      this.sessionRoot,
      this.operatorLogPath,
      "Campaign operator log",
    );
    await assertRegularOrMissingTarget(
      this.sessionRoot,
      this.operatorLogPath,
      "Campaign operator log",
    );
    const claim = await acquireCampaignStoreClaimForRoot(this.sessionRoot);
    if (claim.status !== "acquired") {
      throw new Error(
        `Refusing to append operator log: campaign store ownership claim is ${claim.status}`,
      );
    }
    try {
      await assertConfinedPath(
        this.sessionRoot,
        this.operatorLogPath,
        "Campaign operator log",
      );
      await assertRegularOrMissingTarget(
        this.sessionRoot,
        this.operatorLogPath,
        "Campaign operator log",
      );
      await appendFile(this.operatorLogPath, `${JSON.stringify(entry)}\n`, {
        encoding: "utf8",
        flag: "a",
      });
    } finally {
      await claim.release();
    }
  }

  async append(
    event: CampaignEvent | unknown,
    options?: CampaignStoreAppendOptions,
  ): Promise<CampaignStoreAppendResult> {
    const run = this.#appendQueue.then(() =>
      this.#appendSerialized(event, options),
    );
    this.#appendQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async #assertAppendPreconditions(): Promise<void> {
    if (this.#corrupted) {
      throw new Error(
        `Refusing to append to corrupted campaign trace (${this.#error ?? "FAILED_SAFE"})`,
      );
    }
    if (!this.#hasCompleteEvidence) {
      throw new Error(
        `Refusing to append: ${this.#evidenceError ?? "historical campaign evidence is absent"}`,
      );
    }

    await assertConfinedPath(this.sessionRoot, this.campaignDir, "Campaign directory");
    await assertConfinedPath(this.sessionRoot, this.tracePath, "Campaign trace");
    await assertConfinedPath(
      this.sessionRoot,
      this.evidencePath,
      "Campaign evidence",
    );
    await assertConfinedPath(this.sessionRoot, this.statusPath, "Campaign status");
  }

  async #appendSerialized(
    event: CampaignEvent | unknown,
    options?: CampaignStoreAppendOptions,
  ): Promise<CampaignStoreAppendResult> {
    await this.#assertAppendPreconditions();

    const claim = await acquireCampaignStoreClaimForRoot(this.sessionRoot);
    if (claim.status !== "acquired") {
      throw new Error(
        `Refusing to append: campaign store ownership claim is ${claim.status}`,
      );
    }
    try {
      return await this.#appendWithClaim(claim, event, options);
    } finally {
      await claim.release();
    }
  }

  async #appendWithClaim(
    claim: AcquiredSessionClaim,
    event: CampaignEvent | unknown,
    options?: CampaignStoreAppendOptions,
  ): Promise<CampaignStoreAppendResult> {
    await this.#assertAppendPreconditions();
    await this.#assertDiskMatchesMemory();

      const seq = this.#lines.length;
      const step = stepCampaign(this.#state, event, seq);
      const descriptor = parseCampaignEvent(event);
      const line: PersistedCampaignTraceLine = {
        seq,
        event: descriptor,
        entry: step.entry,
      };

      const nextLines = [...this.#lines, line];
      const nextRecord: CampaignTraceRecord = {
        schema: CAMPAIGN_SCHEMA_IDS.trace,
        initial: this.#initial,
        final: step.state,
        events: nextLines.map((item) => item.event),
        trace: nextLines.map((item) => item.entry),
      };

      let validatedGoal: CampaignGoalContract | undefined;
      let validatedReconRecord: ValidatedReconRecord | undefined;
      let validatedCharterStrategy: PersistedCampaignCharterStrategy | undefined;
      let validatedUnitsState: WorkUnitQueueState | undefined;
      let validatedReceipt: VerifyReceipt | undefined;
      let validatedIncidentsState: PersistedCampaignIncidentsStore | undefined;
      let artifactSha256: string | undefined;
      let unitsSha256: string | undefined;
      let incidentSha256: string | undefined;

      if (options?.goalContract !== undefined && step.entry.accepted) {
        const parsedGoal = parseCampaignGoalContract(options.goalContract);
        if (!parsedGoal) {
          throw new Error("Invalid campaign goal contract.");
        }
        validatedGoal = parsedGoal;
        artifactSha256 = computeGoalContractSha256(parsedGoal);
      }

      if (options?.reconRecord !== undefined && step.entry.accepted) {
        const parsedRecon = parseSingleReconRecord(options.reconRecord);
        if (!parsedRecon) {
          throw new Error("Invalid campaign recon record.");
        }
        validatedReconRecord = parsedRecon;
        artifactSha256 = computeReconCoreSha256(parsedRecon);
      }

      if (options?.charterStrategy !== undefined && step.entry.accepted) {
        const parsedStrategy = parsePersistedCharterStrategy(
          options.charterStrategy,
        );
        if (!parsedStrategy) {
          throw new Error("Invalid campaign charter strategy.");
        }
        validatedCharterStrategy = parsedStrategy;
        artifactSha256 = computeCharterCoreSha256(parsedStrategy);
      }

      if (options?.unitsState !== undefined && step.entry.accepted) {
        const parsedUnits = parseWorkUnitQueueState(options.unitsState);
        if (!parsedUnits) {
          throw new Error("Invalid work unit queue state.");
        }
        const unitsCheck = validateUnitsStateAgainstCampaignState(
          parsedUnits,
          step.state,
        );
        if (!unitsCheck.ok) {
          throw new Error(unitsCheck.error);
        }
        validatedUnitsState = parsedUnits;
        unitsSha256 = campaignSha256Hex(canonicalCampaignJson(parsedUnits));
        const descriptorUnitsSha256 = getDescriptorUnitsSha256(descriptor);
        if (descriptorUnitsSha256 !== unitsSha256) {
          throw new Error(
            "Event must carry matching unitsSha256 when persisting work unit queue state.",
          );
        }
      }

      if (options?.receipt !== undefined && step.entry.accepted) {
        const parsedReceipt = parseVerifyReceipt(options.receipt);
        if (!parsedReceipt) {
          throw new Error("Invalid verify receipt.");
        }
        validatedReceipt = parsedReceipt;
      }

      if (options?.incidentsState !== undefined && step.entry.accepted) {
        const parsedIncidents = parsePersistedCampaignIncidentsStore(
          options.incidentsState,
        );
        if (!parsedIncidents) {
          throw new Error("Invalid campaign incidents state.");
        }
        const incidentsCheck = validateIncidentsStateAgainstCampaignState(
          parsedIncidents,
          step.state,
          nextLines,
        );
        if (!incidentsCheck.ok) {
          throw new Error(incidentsCheck.error);
        }
        validatedIncidentsState = parsedIncidents;
        const computedIncidentSha = campaignSha256Hex(
          canonicalCampaignJson(parsedIncidents),
        );
        const descriptorIncidentSha = getDescriptorIncidentSha256(descriptor);
        if (descriptorIncidentSha !== computedIncidentSha) {
          throw new Error(
            "Event must carry matching incidentSha256 when persisting campaign incidents state.",
          );
        }
        incidentSha256 = computedIncidentSha;
      }

      const authorizedPrivileged =
        (step.entry.channel === "operator" || step.entry.channel === "engine") &&
        step.entry.accepted === true;
      const evidenceLine: PersistedCampaignEvidenceLine = {
        seq,
        authorizedPrivileged,
        eventSha256: campaignSha256Hex(canonicalCampaignJson(descriptor)),
        recordSha256: campaignSha256Hex(serializeCampaignRecord(nextRecord)),
        ...(artifactSha256 !== undefined ? { artifactSha256 } : {}),
        ...(unitsSha256 !== undefined ? { unitsSha256 } : {}),
        ...(incidentSha256 !== undefined ? { incidentSha256 } : {}),
      };

      const status = toControllerStatus(step.state, step.entry);

      await ensureConfinedCampaignDir(this.sessionRoot, this.campaignDir);
      await assertConfinedPath(this.sessionRoot, this.tracePath, "Campaign trace");
      await assertConfinedPath(
        this.sessionRoot,
        this.evidencePath,
        "Campaign evidence",
      );
      await assertConfinedPath(this.sessionRoot, this.statusPath, "Campaign status");
      await assertSessionClaimActive(claim, this.sessionRoot, "campaign append");

      let nextReconEnvelope: PersistedReconArtifactStore | undefined;

      if (validatedGoal !== undefined) {
        await assertRegularOrMissingTarget(
          this.sessionRoot,
          this.goalPath,
          "Campaign goal contract",
        );
        await writeAtomicJsonArtifact(
          this.sessionRoot,
          this.campaignDir,
          this.goalStagePath,
          `.${CAMPAIGN_GOAL_STAGE_FILE}`,
          "Campaign goal stage",
          `${JSON.stringify(validatedGoal, null, 2)}\n`,
        );
      }

      if (validatedReconRecord !== undefined) {
        const priorRecon = await capturePriorArtifactBytes(
          this.sessionRoot,
          this.reconPath,
          "Campaign recon artifact",
        );
        const existingRecords = extractExistingReconRecords(priorRecon.raw);
        const nextRecords: Record<string, Readonly<Record<string, unknown>>> = {
          ...existingRecords,
          [validatedReconRecord.reconId]: validatedReconRecord,
        };
        nextReconEnvelope = {
          schema: CAMPAIGN_SCHEMA_IDS.recon,
          reconId: validatedReconRecord.reconId,
          gaps: validatedReconRecord.gaps,
          findings: validatedReconRecord.findings,
          citations: validatedReconRecord.citations,
          records: nextRecords,
        };
        try {
          await writeAtomicJsonArtifact(
            this.sessionRoot,
            this.campaignDir,
            this.reconStagePath,
            `.${CAMPAIGN_RECON_STAGE_FILE}`,
            "Campaign recon stage",
            `${JSON.stringify(nextReconEnvelope, null, 2)}\n`,
          );
        } catch (error) {
          if (validatedGoal !== undefined) {
            await rm(this.goalStagePath, { force: true }).catch(() => {});
          }
          throw error;
        }
      }

      if (validatedCharterStrategy !== undefined) {
        await assertRegularOrMissingTarget(
          this.sessionRoot,
          this.charterPath,
          "Campaign charter strategy",
        );
        await writeAtomicJsonArtifact(
          this.sessionRoot,
          this.campaignDir,
          this.charterStagePath,
          `.${CAMPAIGN_CHARTER_STAGE_FILE}`,
          "Campaign charter stage",
          `${JSON.stringify(validatedCharterStrategy, null, 2)}\n`,
        );
      }

      if (validatedUnitsState !== undefined) {
        await assertRegularOrMissingTarget(
          this.sessionRoot,
          this.unitsPath,
          "Campaign work units",
        );
        try {
          await writeAtomicJsonArtifact(
            this.sessionRoot,
            this.campaignDir,
            this.unitsStagePath,
            `.${CAMPAIGN_UNITS_STAGE_FILE}`,
            "Campaign work units stage",
            `${JSON.stringify(validatedUnitsState, null, 2)}\n`,
          );
        } catch (error) {
          if (validatedGoal !== undefined) {
            await rm(this.goalStagePath, { force: true }).catch(() => {});
          }
          if (validatedReconRecord !== undefined) {
            await rm(this.reconStagePath, { force: true }).catch(() => {});
          }
          if (validatedCharterStrategy !== undefined) {
            await rm(this.charterStagePath, { force: true }).catch(() => {});
          }
          throw error;
        }
      }

      if (validatedReceipt !== undefined) {
        try {
          const priorReceipts = await capturePriorArtifactBytes(
            this.sessionRoot,
            this.receiptsPath,
            "Campaign receipts",
          );
          const existingReceipts = priorReceipts.existed
            ? parseVerifyReceiptLines(priorReceipts.raw)
            : ({ ok: true, lines: [] } as const);
          if (!existingReceipts.ok) {
            throw new Error(
              `Campaign receipts failed verification: ${existingReceipts.error}`,
            );
          }
          const nextReceiptLines = [
            ...existingReceipts.lines,
            validatedReceipt,
          ];
          const nextReceiptsContent = `${nextReceiptLines
            .map((r) => formatVerifyReceiptLine(r))
            .join("\n")}\n`;
          await writeAtomicJsonArtifact(
            this.sessionRoot,
            this.campaignDir,
            this.receiptsStagePath,
            `.${CAMPAIGN_RECEIPTS_STAGE_FILE}`,
            "Campaign receipts stage",
            nextReceiptsContent,
          );
        } catch (error) {
          if (validatedGoal !== undefined) {
            await rm(this.goalStagePath, { force: true }).catch(() => {});
          }
          if (validatedReconRecord !== undefined) {
            await rm(this.reconStagePath, { force: true }).catch(() => {});
          }
          if (validatedCharterStrategy !== undefined) {
            await rm(this.charterStagePath, { force: true }).catch(() => {});
          }
          if (validatedUnitsState !== undefined) {
            await rm(this.unitsStagePath, { force: true }).catch(() => {});
          }
          throw error;
        }
      }

      if (validatedIncidentsState !== undefined) {
        await assertRegularOrMissingTarget(
          this.sessionRoot,
          this.incidentsPath,
          "Campaign incidents",
        );
        try {
          await writeAtomicJsonArtifact(
            this.sessionRoot,
            this.campaignDir,
            this.incidentsStagePath,
            `.${CAMPAIGN_INCIDENTS_STAGE_FILE}`,
            "Campaign incidents stage",
            `${JSON.stringify(validatedIncidentsState, null, 2)}\n`,
          );
        } catch (error) {
          if (validatedGoal !== undefined) {
            await rm(this.goalStagePath, { force: true }).catch(() => {});
          }
          if (validatedReconRecord !== undefined) {
            await rm(this.reconStagePath, { force: true }).catch(() => {});
          }
          if (validatedCharterStrategy !== undefined) {
            await rm(this.charterStagePath, { force: true }).catch(() => {});
          }
          if (validatedUnitsState !== undefined) {
            await rm(this.unitsStagePath, { force: true }).catch(() => {});
          }
          if (validatedReceipt !== undefined) {
            await rm(this.receiptsStagePath, { force: true }).catch(() => {});
          }
          throw error;
        }
      }

      try {
        await writeAtomicJsonArtifact(
          this.sessionRoot,
          this.campaignDir,
          this.txStagePath,
          `.${CAMPAIGN_TX_STAGE_FILE}`,
          "Campaign transaction stage",
          `${JSON.stringify(evidenceLine, null, 2)}\n`,
        );
      } catch (error) {
        if (validatedGoal !== undefined) {
          await rm(this.goalStagePath, { force: true }).catch(() => {});
        }
        if (validatedReconRecord !== undefined) {
          await rm(this.reconStagePath, { force: true }).catch(() => {});
        }
        if (validatedCharterStrategy !== undefined) {
          await rm(this.charterStagePath, { force: true }).catch(() => {});
        }
        if (validatedUnitsState !== undefined) {
          await rm(this.unitsStagePath, { force: true }).catch(() => {});
        }
        if (validatedReceipt !== undefined) {
          await rm(this.receiptsStagePath, { force: true }).catch(() => {});
        }
        if (validatedIncidentsState !== undefined) {
          await rm(this.incidentsStagePath, { force: true }).catch(() => {});
        }
        throw error;
      }

      let traceMutated = false;
      try {
        await appendFile(
          this.tracePath,
          `${formatCampaignTraceLine(line)}\n`,
          { encoding: "utf8", flag: "a" },
        );
        traceMutated = true;
        await appendFile(
          this.evidencePath,
          `${formatCampaignEvidenceLine(evidenceLine)}\n`,
          { encoding: "utf8", flag: "a" },
        );
        if (validatedGoal !== undefined) {
          await rename(this.goalStagePath, this.goalPath);
        }
        if (validatedReconRecord !== undefined) {
          await rename(this.reconStagePath, this.reconPath);
        }
        if (validatedCharterStrategy !== undefined) {
          await rename(this.charterStagePath, this.charterPath);
        }
        if (validatedUnitsState !== undefined) {
          await rename(this.unitsStagePath, this.unitsPath);
        }
        if (validatedReceipt !== undefined) {
          await rename(this.receiptsStagePath, this.receiptsPath);
        }
        if (validatedIncidentsState !== undefined) {
          await rename(this.incidentsStagePath, this.incidentsPath);
        }
        await writeFile(
          this.statusPath,
          `${JSON.stringify(status, null, 2)}\n`,
          "utf8",
        );
        await rm(this.txStagePath, { force: true });
      } catch (error) {
        if (!traceMutated) {
          await rm(this.txStagePath, { force: true }).catch(() => {});
          if (validatedGoal !== undefined) {
            await rm(this.goalStagePath, { force: true }).catch(() => {});
          }
          if (validatedReconRecord !== undefined) {
            await rm(this.reconStagePath, { force: true }).catch(() => {});
          }
          if (validatedCharterStrategy !== undefined) {
            await rm(this.charterStagePath, { force: true }).catch(() => {});
          }
          if (validatedUnitsState !== undefined) {
            await rm(this.unitsStagePath, { force: true }).catch(() => {});
          }
          if (validatedReceipt !== undefined) {
            await rm(this.receiptsStagePath, { force: true }).catch(() => {});
          }
          if (validatedIncidentsState !== undefined) {
            await rm(this.incidentsStagePath, { force: true }).catch(() => {});
          }
          throw error;
        }
        this.#corrupted = true;
        this.#error = `Partial write failure during campaign append: ${error instanceof Error ? error.message : String(error)}`;
        throw error;
      }

      if (validatedGoal !== undefined) {
        this.#goalContract = validatedGoal;
      }
      if (nextReconEnvelope !== undefined) {
        this.#reconArtifact = nextReconEnvelope;
      }
      if (validatedCharterStrategy !== undefined) {
        this.#charterStrategy = validatedCharterStrategy;
      }
      this.#state = step.state;
      this.#lines = nextLines;
      this.#hasTrace = true;
      this.#hasCompleteEvidence = true;
      this.#evidenceError = undefined;
      this.#recordSha256 = evidenceLine.recordSha256;

      // The session binding is a best-effort step after the committed append: a
      // failed write must never mark a committed `open` as store corruption. A
      // missing binding is repaired on the next load.
      if (seq === 0 && step.entry.accepted) {
        await ensureCampaignSessionBindingBestEffort(
          this.sessionRoot,
          this.campaignDir,
          line,
        );
      }

      return { state: step.state, entry: step.entry, status };
  }

  async #assertDiskMatchesMemory(): Promise<void> {
    if (!this.#hasTrace) {
      for (const target of [
        this.tracePath,
        this.evidencePath,
        this.statusPath,
        this.goalPath,
        this.reconPath,
        this.charterPath,
        this.unitsPath,
        this.receiptsPath,
        this.incidentsPath,
      ]) {
        try {
          await lstat(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw error;
        }
        this.#corrupted = true;
        this.#error = "Campaign trace on disk changed since load";
        throw new Error(
          `Refusing to append: ${this.#error} (${target})`,
        );
      }
      await rm(this.goalStagePath, { force: true }).catch(() => {});
      await rm(this.reconStagePath, { force: true }).catch(() => {});
      await rm(this.charterStagePath, { force: true }).catch(() => {});
      await rm(this.unitsStagePath, { force: true }).catch(() => {});
      await rm(this.receiptsStagePath, { force: true }).catch(() => {});
      await rm(this.incidentsStagePath, { force: true }).catch(() => {});
      await rm(this.txStagePath, { force: true }).catch(() => {});
      return;
    }

    const disk = await verifyOnDiskState(this.sessionRoot, {
      authorize: this.#options.authorize,
    });
    if (disk.kind === "absent") {
      this.#corrupted = true;
      this.#error = "Campaign trace on disk was removed since load";
      throw new Error(`Refusing to append: ${this.#error}`);
    }
    if (disk.kind === "failed_safe") {
      this.#corrupted = true;
      this.#error = disk.error;
      throw new Error(
        `Refusing to append to corrupted campaign trace (${disk.error})`,
      );
    }
    if (
      disk.lines.length !== this.#lines.length ||
      canonicalCampaignJson(disk.lines) !== canonicalCampaignJson(this.#lines)
    ) {
      this.#corrupted = true;
      this.#error = "Campaign trace on disk changed since load";
      throw new Error(`Refusing to append: ${this.#error}`);
    }
    if (disk.lines.length > 0 && !disk.hasEvidence) {
      this.#hasCompleteEvidence = false;
      this.#evidenceError = disk.evidenceError;
      throw new Error(
        `Refusing to append: ${disk.evidenceError ?? "historical campaign evidence is absent"}`,
      );
    }
    await reconcileStagedArtifacts(
      this.sessionRoot,
      this.campaignDir,
      disk.promoteGoalStage,
      disk.promoteReconStage,
      disk.promoteCharterStage,
      disk.promoteUnitsStage,
      disk.promoteReceiptsStage,
      disk.promoteIncidentsStage,
      disk.recoveredTrailingEvidenceLine,
    );
  }

  private static createLoaded(
    sessionRoot: string,
    state: CampaignState,
    lines: PersistedCampaignTraceLine[],
    hasTrace: boolean,
    hasCompleteEvidence: boolean,
    corrupted: boolean,
    error?: string,
    recordSha256?: string,
    options: CampaignVerificationOptions = {},
    evidenceError?: string,
    goalContract: CampaignGoalContract | null = null,
    reconArtifact: PersistedReconArtifactStore | null = null,
    charterStrategy: PersistedCampaignCharterStrategy | null = null,
  ): CampaignStore {
    return new CampaignStore(
      sessionRoot,
      state,
      lines,
      hasTrace,
      hasCompleteEvidence,
      corrupted,
      error,
      recordSha256,
      options,
      evidenceError,
      goalContract,
      reconArtifact,
      charterStrategy,
    );
  }
}

async function buildLoadedStore(
  sessionRoot: string,
  statusPath: string,
  verified: OnDiskVerificationResult,
  refreshStatus: boolean,
  verificationOptions: CampaignVerificationOptions,
): Promise<CampaignStore> {
  const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
  if (verified.kind === "absent") {
    if (refreshStatus) {
      await rm(path.join(campaignDir, CAMPAIGN_GOAL_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_RECON_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_CHARTER_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_UNITS_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_RECEIPTS_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_INCIDENTS_STAGE_FILE), {
        force: true,
      }).catch(() => {});
      await rm(path.join(campaignDir, CAMPAIGN_TX_STAGE_FILE), {
        force: true,
      }).catch(() => {});
    }
    return CampaignStore["createLoaded"](
      sessionRoot,
      initialCampaignState(),
      [],
      false,
      true,
      false,
      undefined,
      undefined,
      verificationOptions,
    );
  }

  if (verified.kind === "failed_safe") {
    const failedState = immutableSnapshot({
      ...initialCampaignState(),
      state: CampaignStates.failedSafe,
    });
    if (refreshStatus) {
      await syncStatusIfNeeded(
        sessionRoot,
        statusPath,
        toControllerStatus(failedState),
      );
    }
    return CampaignStore["createLoaded"](
      sessionRoot,
      failedState,
      [],
      true,
      false,
      true,
      verified.error,
      undefined,
      verificationOptions,
      verified.error,
    );
  }

  if (refreshStatus) {
    await reconcileStagedArtifacts(
      sessionRoot,
      campaignDir,
      verified.promoteGoalStage,
      verified.promoteReconStage,
      verified.promoteCharterStage,
      verified.promoteUnitsStage,
      verified.promoteReceiptsStage,
      verified.promoteIncidentsStage,
      verified.recoveredTrailingEvidenceLine,
    );
    const expectedStatus = toControllerStatus(
      verified.state,
      verified.lines.at(-1)?.entry,
    );
    await syncStatusIfNeeded(sessionRoot, statusPath, expectedStatus);
    // Recovery path for seq 0: a crash after the committed `open` but before the
    // best-effort binding write leaves the campaign unbound until this load.
    const seq0 = verified.lines[0];
    if (seq0 !== undefined && seq0.entry.accepted === true && verified.hasEvidence) {
      await ensureCampaignSessionBindingBestEffort(sessionRoot, campaignDir, seq0);
    }
  }

  const hasCompleteEvidence =
    verified.lines.length === 0 || verified.hasEvidence;
  return CampaignStore["createLoaded"](
    sessionRoot,
    verified.state,
    verified.lines,
    true,
    hasCompleteEvidence,
    false,
    undefined,
    verified.recordSha256,
    verificationOptions,
    hasCompleteEvidence ? undefined : verified.evidenceError,
    verified.goalContract,
    verified.reconArtifact,
    verified.charterStrategy,
  );
}

type OnDiskVerificationResult =
  | { kind: "absent" }
  | { kind: "failed_safe"; error: string }
  | {
      kind: "valid";
      state: CampaignState;
      lines: PersistedCampaignTraceLine[];
      recordSha256: string;
      hasEvidence: boolean;
      evidenceError?: string;
      goalContract: CampaignGoalContract | null;
      reconArtifact: PersistedReconArtifactStore | null;
      charterStrategy: PersistedCampaignCharterStrategy | null;
      unitsState: WorkUnitQueueState | null;
      receipts: readonly VerifyReceipt[];
      incidentsState: PersistedCampaignIncidentsStore | null;
      promoteGoalStage: boolean;
      promoteReconStage: boolean;
      promoteCharterStage: boolean;
      promoteUnitsStage: boolean;
      promoteReceiptsStage: boolean;
      promoteIncidentsStage: boolean;
      recoveredTrailingEvidenceLine?: PersistedCampaignEvidenceLine;
    };

type FileMetaSnapshot = {
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
};

type OptionalArtifactSnapshot =
  | { exists: false }
  | { exists: true; nonRegular: true }
  | { exists: true; nonRegular: false; stat: FileMetaSnapshot; raw: string };

type CampaignRawSnapshot =
  | {
      traceExists: false;
      anyArtifactExists: boolean;
    }
  | {
      traceExists: true;
      traceStat: FileMetaSnapshot;
      traceRaw: string;
      evidenceExists: false;
      goal: OptionalArtifactSnapshot;
      recon: OptionalArtifactSnapshot;
      charter: OptionalArtifactSnapshot;
      units: OptionalArtifactSnapshot;
      receipts: OptionalArtifactSnapshot;
      incidents: OptionalArtifactSnapshot;
      goalStage: OptionalArtifactSnapshot;
      reconStage: OptionalArtifactSnapshot;
      charterStage: OptionalArtifactSnapshot;
      unitsStage: OptionalArtifactSnapshot;
      receiptsStage: OptionalArtifactSnapshot;
      incidentsStage: OptionalArtifactSnapshot;
      txStage: OptionalArtifactSnapshot;
    }
  | {
      traceExists: true;
      traceStat: FileMetaSnapshot;
      traceRaw: string;
      evidenceExists: true;
      evidenceNonRegular: true;
      goal: OptionalArtifactSnapshot;
      recon: OptionalArtifactSnapshot;
      charter: OptionalArtifactSnapshot;
      units: OptionalArtifactSnapshot;
      receipts: OptionalArtifactSnapshot;
      incidents: OptionalArtifactSnapshot;
      goalStage: OptionalArtifactSnapshot;
      reconStage: OptionalArtifactSnapshot;
      charterStage: OptionalArtifactSnapshot;
      unitsStage: OptionalArtifactSnapshot;
      receiptsStage: OptionalArtifactSnapshot;
      incidentsStage: OptionalArtifactSnapshot;
      txStage: OptionalArtifactSnapshot;
    }
  | {
      traceExists: true;
      traceStat: FileMetaSnapshot;
      traceRaw: string;
      evidenceExists: true;
      evidenceNonRegular: false;
      evidenceStat: FileMetaSnapshot;
      evidenceRaw: string;
      goal: OptionalArtifactSnapshot;
      recon: OptionalArtifactSnapshot;
      charter: OptionalArtifactSnapshot;
      units: OptionalArtifactSnapshot;
      receipts: OptionalArtifactSnapshot;
      incidents: OptionalArtifactSnapshot;
      goalStage: OptionalArtifactSnapshot;
      reconStage: OptionalArtifactSnapshot;
      charterStage: OptionalArtifactSnapshot;
      unitsStage: OptionalArtifactSnapshot;
      receiptsStage: OptionalArtifactSnapshot;
      incidentsStage: OptionalArtifactSnapshot;
      txStage: OptionalArtifactSnapshot;
    };

function metaSnapshot(stat: {
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
}): FileMetaSnapshot {
  return {
    dev: stat.dev,
    ino: stat.ino,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  };
}

function metaSnapshotsEqual(a: FileMetaSnapshot, b: FileMetaSnapshot): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs
  );
}

function optionalArtifactSnapshotsEqual(
  a: OptionalArtifactSnapshot,
  b: OptionalArtifactSnapshot,
): boolean {
  if (!a.exists || !b.exists) {
    return a.exists === b.exists;
  }
  if (a.nonRegular || b.nonRegular) {
    return a.nonRegular === b.nonRegular;
  }
  return metaSnapshotsEqual(a.stat, b.stat) && a.raw === b.raw;
}

function snapshotsEqual(
  a: CampaignRawSnapshot,
  b: CampaignRawSnapshot,
): boolean {
  if (!a.traceExists || !b.traceExists) {
    return (
      a.traceExists === b.traceExists &&
      !a.traceExists &&
      !b.traceExists &&
      a.anyArtifactExists === b.anyArtifactExists
    );
  }
  if (!metaSnapshotsEqual(a.traceStat, b.traceStat) || a.traceRaw !== b.traceRaw) {
    return false;
  }
  if (
    !optionalArtifactSnapshotsEqual(a.goal, b.goal) ||
    !optionalArtifactSnapshotsEqual(a.recon, b.recon) ||
    !optionalArtifactSnapshotsEqual(a.charter, b.charter) ||
    !optionalArtifactSnapshotsEqual(a.units, b.units) ||
    !optionalArtifactSnapshotsEqual(a.receipts, b.receipts) ||
    !optionalArtifactSnapshotsEqual(a.incidents, b.incidents) ||
    !optionalArtifactSnapshotsEqual(a.goalStage, b.goalStage) ||
    !optionalArtifactSnapshotsEqual(a.reconStage, b.reconStage) ||
    !optionalArtifactSnapshotsEqual(a.charterStage, b.charterStage) ||
    !optionalArtifactSnapshotsEqual(a.unitsStage, b.unitsStage) ||
    !optionalArtifactSnapshotsEqual(a.receiptsStage, b.receiptsStage) ||
    !optionalArtifactSnapshotsEqual(a.incidentsStage, b.incidentsStage) ||
    !optionalArtifactSnapshotsEqual(a.txStage, b.txStage)
  ) {
    return false;
  }
  if (a.evidenceExists !== b.evidenceExists) {
    return false;
  }
  if (!a.evidenceExists || !b.evidenceExists) {
    return true;
  }
  if (a.evidenceNonRegular || b.evidenceNonRegular) {
    return a.evidenceNonRegular === b.evidenceNonRegular;
  }
  return (
    metaSnapshotsEqual(a.evidenceStat, b.evidenceStat) &&
    a.evidenceRaw === b.evidenceRaw
  );
}

const CAMPAIGN_FILE_READ_CHUNK_BYTES = 64 * 1024;

class CampaignFileNonRegularError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CampaignFileNonRegularError";
  }
}

async function readBoundedCampaignFile(
  sessionRoot: string,
  targetPath: string,
  label: string,
  maxBytes: number = MAX_CAMPAIGN_STORE_FILE_BYTES,
): Promise<{ raw: string; stat: FileMetaSnapshot }> {
  if (
    typeof maxBytes !== "number" ||
    !Number.isFinite(maxBytes) ||
    maxBytes < 0
  ) {
    throw new Error(`Invalid maxBytes bound for ${label}: ${maxBytes}`);
  }
  const resolvedTarget = path.resolve(targetPath);
  for (let attempt = 0; attempt <= MAX_CAMPAIGN_FILE_READ_RETRIES; attempt++) {
    try {
      await assertConfinedPath(sessionRoot, targetPath, label);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === `${label} traverses a symlink: ${resolvedTarget}`
      ) {
        throw new CampaignFileNonRegularError(
          `${label} must be a regular file (symlink refused): ${targetPath}`,
        );
      }
      throw error;
    }

    let lst;
    try {
      lst = await lstat(targetPath);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code === "ENOENT" &&
        attempt > 0
      ) {
        throw new Error(
          `${label} disappeared concurrently during bounded read retry: ${targetPath}`,
        );
      }
      throw error;
    }
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new CampaignFileNonRegularError(
        `${label} must be a regular file: ${targetPath}`,
      );
    }
    if (!isCurrentProcessUid(lst.uid)) {
      throw new Error(
        `${label} has unexpected owner (uid ${lst.uid}): ${targetPath}`,
      );
    }
    if (lst.size > maxBytes) {
      throw new Error(
        `${label} exceeds maximum allowed size (${lst.size} > ${maxBytes} bytes): ${targetPath}`,
      );
    }

    let handle: FileHandle;
    try {
      handle = await open(
        targetPath,
        fsConstants.O_RDONLY |
          (fsConstants.O_NOFOLLOW ?? 0) |
          (fsConstants.O_NONBLOCK ?? 0),
      );
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        throw new Error(
          `${label} disappeared concurrently between lstat and open: ${targetPath}`,
        );
      }
      if (code === "ELOOP" || code === "EISDIR" || code === "ENXIO") {
        throw new CampaignFileNonRegularError(
          `${label} must be a regular file (symlink or non-regular file refused): ${targetPath}`,
        );
      }
      throw error;
    }

    let retryNeeded = false;
    try {
      const fst = await handle.stat();
      if (!fst.isFile()) {
        throw new CampaignFileNonRegularError(
          `${label} must be a regular file: ${targetPath}`,
        );
      }
      if (!isCurrentProcessUid(fst.uid)) {
        throw new Error(
          `${label} has unexpected owner (uid ${fst.uid}): ${targetPath}`,
        );
      }
      if (fst.dev !== lst.dev || fst.ino !== lst.ino) {
        if (attempt < MAX_CAMPAIGN_FILE_READ_RETRIES) {
          retryNeeded = true;
        } else {
          throw new Error(
            `${label} changed inode concurrently across ${MAX_CAMPAIGN_FILE_READ_RETRIES + 1} read attempts: ${targetPath}`,
          );
        }
      }
      if (!retryNeeded) {
        if (fst.size > maxBytes) {
          throw new Error(
            `${label} exceeds maximum allowed size (${fst.size} > ${maxBytes} bytes): ${targetPath}`,
          );
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const chunkBuf = Buffer.allocUnsafe(CAMPAIGN_FILE_READ_CHUNK_BYTES);
        while (true) {
          const toRead = Math.min(chunkBuf.length, maxBytes - totalBytes + 1);
          const { bytesRead } = await handle.read(chunkBuf, 0, toRead, null);
          if (bytesRead === 0) {
            break;
          }
          totalBytes += bytesRead;
          if (totalBytes > maxBytes) {
            throw new Error(
              `${label} grew beyond maximum allowed size (${totalBytes} > ${maxBytes} bytes) during read: ${targetPath}`,
            );
          }
          chunks.push(Buffer.from(chunkBuf.subarray(0, bytesRead)));
        }
        return {
          raw: Buffer.concat(chunks, totalBytes).toString("utf8"),
          stat: metaSnapshot(fst),
        };
      }
    } finally {
      await handle.close();
    }
  }
  throw new Error(
    `${label} changed inode concurrently across ${MAX_CAMPAIGN_FILE_READ_RETRIES + 1} read attempts: ${targetPath}`,
  );
}

async function readOptionalArtifactSnapshot(
  sessionRoot: string,
  targetPath: string,
  label: string,
): Promise<OptionalArtifactSnapshot> {
  try {
    const { raw, stat } = await readBoundedCampaignFile(
      sessionRoot,
      targetPath,
      label,
    );
    return {
      exists: true,
      nonRegular: false,
      stat,
      raw,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { exists: false };
    }
    if (error instanceof CampaignFileNonRegularError) {
      return { exists: true, nonRegular: true };
    }
    throw error;
  }
}

async function readCampaignRawSnapshot(
  sessionRoot: string,
): Promise<CampaignRawSnapshot> {
  const campaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
  const tracePath = path.join(campaignDir, CAMPAIGN_TRACE_FILE);
  const evidencePath = path.join(campaignDir, CAMPAIGN_EVIDENCE_FILE);
  const statusPath = path.join(campaignDir, CAMPAIGN_STATUS_FILE);
  const goalPath = path.join(campaignDir, CAMPAIGN_GOAL_FILE);
  const reconPath = path.join(campaignDir, CAMPAIGN_RECON_FILE);
  const charterPath = path.join(campaignDir, CAMPAIGN_CHARTER_FILE);
  const unitsPath = path.join(campaignDir, CAMPAIGN_UNITS_FILE);
  const receiptsPath = path.join(campaignDir, CAMPAIGN_RECEIPTS_FILE);
  const incidentsPath = path.join(campaignDir, CAMPAIGN_INCIDENTS_FILE);
  const goalStagePath = path.join(campaignDir, CAMPAIGN_GOAL_STAGE_FILE);
  const reconStagePath = path.join(campaignDir, CAMPAIGN_RECON_STAGE_FILE);
  const charterStagePath = path.join(campaignDir, CAMPAIGN_CHARTER_STAGE_FILE);
  const unitsStagePath = path.join(campaignDir, CAMPAIGN_UNITS_STAGE_FILE);
  const receiptsStagePath = path.join(campaignDir, CAMPAIGN_RECEIPTS_STAGE_FILE);
  const incidentsStagePath = path.join(campaignDir, CAMPAIGN_INCIDENTS_STAGE_FILE);
  const txStagePath = path.join(campaignDir, CAMPAIGN_TX_STAGE_FILE);

  let traceFile: { raw: string; stat: FileMetaSnapshot };
  try {
    traceFile = await readBoundedCampaignFile(
      sessionRoot,
      tracePath,
      "Campaign trace",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        traceExists: false,
        anyArtifactExists: await anyCampaignArtifactExists([
          evidencePath,
          statusPath,
          goalPath,
          reconPath,
          charterPath,
          unitsPath,
          receiptsPath,
          incidentsPath,
        ]),
      };
    }
    throw error;
  }

  const traceRaw = traceFile.raw;
  const traceStat = traceFile.stat;
  const goal = await readOptionalArtifactSnapshot(
    sessionRoot,
    goalPath,
    "Campaign goal contract",
  );
  const recon = await readOptionalArtifactSnapshot(
    sessionRoot,
    reconPath,
    "Campaign recon artifact",
  );
  const charter = await readOptionalArtifactSnapshot(
    sessionRoot,
    charterPath,
    "Campaign charter strategy",
  );
  const units = await readOptionalArtifactSnapshot(
    sessionRoot,
    unitsPath,
    "Campaign work units",
  );
  const receipts = await readOptionalArtifactSnapshot(
    sessionRoot,
    receiptsPath,
    "Campaign receipts",
  );
  const incidents = await readOptionalArtifactSnapshot(
    sessionRoot,
    incidentsPath,
    "Campaign incidents",
  );
  const goalStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    goalStagePath,
    "Campaign goal stage",
  );
  const reconStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    reconStagePath,
    "Campaign recon stage",
  );
  const charterStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    charterStagePath,
    "Campaign charter stage",
  );
  const unitsStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    unitsStagePath,
    "Campaign work units stage",
  );
  const receiptsStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    receiptsStagePath,
    "Campaign receipts stage",
  );
  const incidentsStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    incidentsStagePath,
    "Campaign incidents stage",
  );
  const txStage = await readOptionalArtifactSnapshot(
    sessionRoot,
    txStagePath,
    "Campaign transaction stage",
  );

  let evidenceFile: { raw: string; stat: FileMetaSnapshot };
  try {
    evidenceFile = await readBoundedCampaignFile(
      sessionRoot,
      evidencePath,
      "Campaign evidence",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        traceExists: true,
        traceStat,
        traceRaw,
        evidenceExists: false,
        goal,
        recon,
        charter,
        units,
        receipts,
        incidents,
        goalStage,
        reconStage,
        charterStage,
        unitsStage,
        receiptsStage,
        incidentsStage,
        txStage,
      };
    }
    if (error instanceof CampaignFileNonRegularError) {
      return {
        traceExists: true,
        traceStat,
        traceRaw,
        evidenceExists: true,
        evidenceNonRegular: true,
        goal,
        recon,
        charter,
        units,
        receipts,
        incidents,
        goalStage,
        reconStage,
        charterStage,
        unitsStage,
        receiptsStage,
        incidentsStage,
        txStage,
      };
    }
    throw error;
  }

  return {
    traceExists: true,
    traceStat,
    traceRaw,
    evidenceExists: true,
    evidenceNonRegular: false,
    evidenceStat: evidenceFile.stat,
    evidenceRaw: evidenceFile.raw,
    goal,
    recon,
    charter,
    units,
    receipts,
    incidents,
    goalStage,
    reconStage,
    charterStage,
    unitsStage,
    receiptsStage,
    incidentsStage,
    txStage,
  };
}

async function verifyReadOnlyConsistentSnapshot(
  sessionRoot: string,
  options: CampaignVerificationOptions = {},
): Promise<OnDiskVerificationResult> {
  const claimBefore = await isCampaignClaimPresentReadOnly(sessionRoot);
  if (claimBefore !== "absent") {
    throw new Error(
      `Refusing unstable read-only campaign load: campaign store ownership claim is ${claimBefore}`,
    );
  }

  const snap1 = await readCampaignRawSnapshot(sessionRoot);

  const claimMid = await isCampaignClaimPresentReadOnly(sessionRoot);
  if (claimMid !== "absent") {
    throw new Error(
      `Refusing unstable read-only campaign load: campaign store ownership claim is ${claimMid}`,
    );
  }

  const snap2 = await readCampaignRawSnapshot(sessionRoot);
  if (!snapshotsEqual(snap1, snap2)) {
    throw new Error(
      "Refusing unstable read-only campaign load: campaign files changed during read",
    );
  }

  const claimAfter = await isCampaignClaimPresentReadOnly(sessionRoot);
  if (claimAfter !== "absent") {
    throw new Error(
      `Refusing unstable read-only campaign load: campaign store ownership claim is ${claimAfter}`,
    );
  }

  return verifyCampaignRawSnapshot(snap1, options);
}

type StandaloneEvidenceCheck =
  | { ok: true }
  | { ok: false; kind: "absent" | "inconsistent"; error: string };

function validateStandaloneEvidence(
  lines: readonly PersistedCampaignTraceLine[],
  evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
): StandaloneEvidenceCheck {
  if (lines.length === 0) {
    if (evidenceLines && evidenceLines.length > 0) {
      return {
        ok: false,
        kind: "inconsistent",
        error: `Campaign evidence length (${evidenceLines.length}) does not match trace length (0)`,
      };
    }
    return { ok: true };
  }

  if (!evidenceLines) {
    return {
      ok: false,
      kind: "absent",
      error: "historical campaign evidence is absent",
    };
  }

  if (evidenceLines.length !== lines.length) {
    return {
      ok: false,
      kind: "inconsistent",
      error: `Campaign evidence length (${evidenceLines.length}) does not match trace length (${lines.length})`,
    };
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ev = evidenceLines[i]!;
    if (ev.seq !== i) {
      return {
        ok: false,
        kind: "inconsistent",
        error: `Campaign evidence sequence mismatch at ${i}`,
      };
    }
    const expectedEventSha = campaignSha256Hex(
      canonicalCampaignJson(line.event),
    );
    if (ev.eventSha256 !== expectedEventSha) {
      return {
        ok: false,
        kind: "inconsistent",
        error: `Campaign evidence event hash mismatch at ${i}`,
      };
    }
    const expectedAuthorizedPrivileged =
      (line.entry.channel === "operator" || line.entry.channel === "engine") &&
      line.entry.accepted === true;
    if (ev.authorizedPrivileged !== expectedAuthorizedPrivileged) {
      return {
        ok: false,
        kind: "inconsistent",
        error: `Campaign evidence authorization flag mismatch at ${i}`,
      };
    }
  }

  const sidecarAuthorize = (
    event: CampaignOperatorCommand | EngineCommand,
    index: number,
  ): boolean => {
    const ev = evidenceLines[index];
    if (!ev || ev.seq !== index || !ev.authorizedPrivileged) return false;
    return ev.eventSha256 === campaignSha256Hex(canonicalCampaignJson(event));
  };

  const standaloneVerification = verifyCampaignTraceLines(lines, {
    authorize: sidecarAuthorize,
  });
  if (!standaloneVerification.valid) {
    return {
      ok: false,
      kind: "inconsistent",
      error: standaloneVerification.error,
    };
  }

  const events = lines.map((line) => line.event);
  for (let i = 0; i < lines.length; i++) {
    const prefixReplay = replayCampaign(events.slice(0, i + 1), {
      authorize: sidecarAuthorize,
    });
    const expectedRecordSha = campaignSha256Hex(
      serializeCampaignRecord(prefixReplay.record),
    );
    if (evidenceLines[i]!.recordSha256 !== expectedRecordSha) {
      return {
        ok: false,
        kind: "inconsistent",
        error: `Campaign evidence record commitment mismatch at ${i}`,
      };
    }
  }

  return { ok: true };
}

function getDescriptorUnitsSha256(
  descriptor: ReturnType<typeof parseCampaignEvent>,
): string | undefined {
  if (!descriptor) {
    return undefined;
  }
  if (
    descriptor.channel === "agent" &&
    (descriptor.op === AgentOps.next ||
      descriptor.op === AgentOps.checkpoint ||
      descriptor.op === AgentOps.report ||
      descriptor.op === AgentOps.incident)
  ) {
    return descriptor.unitsSha256;
  }
  if (
    descriptor.channel === "operator" &&
    (descriptor.op === OperatorVerbs.answer ||
      descriptor.op === OperatorVerbs.amend)
  ) {
    return descriptor.unitsSha256;
  }
  if (
    descriptor.channel === "engine" &&
    descriptor.op === EngineOps.verify
  ) {
    return descriptor.unitsSha256;
  }
  return undefined;
}

function getTraceEventUnitsSha256(
  line: PersistedCampaignTraceLine,
): string | undefined {
  if (line.entry.accepted !== true) {
    return undefined;
  }
  return getDescriptorUnitsSha256(line.event);
}

function getDescriptorIncidentSha256(
  descriptor: ReturnType<typeof parseCampaignEvent>,
): string | undefined {
  if (!descriptor) {
    return undefined;
  }
  if (
    descriptor.channel === "agent" &&
    descriptor.op === AgentOps.incident
  ) {
    return descriptor.incidentSha256;
  }
  if (
    descriptor.channel === "operator" &&
    (descriptor.op === OperatorVerbs.answer ||
      descriptor.op === OperatorVerbs.amend)
  ) {
    return descriptor.incidentSha256;
  }
  return undefined;
}

function getTraceEventIncidentSha256(
  line: PersistedCampaignTraceLine,
): string | undefined {
  if (line.entry.accepted !== true) {
    return undefined;
  }
  return getDescriptorIncidentSha256(line.event);
}

const TX_STAGE_SHA256_RE = /^[0-9a-f]{64}$/;

type ParsedTxStage = Readonly<{
  seq: number;
  authorizedPrivileged: boolean;
  eventSha256: string;
  recordSha256: string;
  artifactSha256?: string;
  unitsSha256?: string;
  incidentSha256?: string;
}>;

function parseTxStageSnapshot(
  snap: OptionalArtifactSnapshot,
): ParsedTxStage | null {
  if (!snap.exists || snap.nonRegular) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(snap.raw) as unknown;
  } catch {
    return null;
  }
  if (!isPlainRecordObject(raw)) {
    return null;
  }
  const allowed = new Set([
    "seq",
    "authorizedPrivileged",
    "eventSha256",
    "recordSha256",
    "artifactSha256",
    "unitsSha256",
    "incidentSha256",
  ]);
  if (
    Reflect.ownKeys(raw).some((k) => typeof k !== "string" || !allowed.has(k))
  ) {
    return null;
  }
  if (
    typeof raw.seq !== "number" ||
    !Number.isSafeInteger(raw.seq) ||
    raw.seq < 0 ||
    typeof raw.authorizedPrivileged !== "boolean" ||
    typeof raw.eventSha256 !== "string" ||
    !TX_STAGE_SHA256_RE.test(raw.eventSha256) ||
    typeof raw.recordSha256 !== "string" ||
    !TX_STAGE_SHA256_RE.test(raw.recordSha256)
  ) {
    return null;
  }
  if (
    raw.artifactSha256 !== undefined &&
    (typeof raw.artifactSha256 !== "string" ||
      !TX_STAGE_SHA256_RE.test(raw.artifactSha256))
  ) {
    return null;
  }
  if (
    raw.unitsSha256 !== undefined &&
    (typeof raw.unitsSha256 !== "string" ||
      !TX_STAGE_SHA256_RE.test(raw.unitsSha256))
  ) {
    return null;
  }
  if (
    raw.incidentSha256 !== undefined &&
    (typeof raw.incidentSha256 !== "string" ||
      !TX_STAGE_SHA256_RE.test(raw.incidentSha256))
  ) {
    return null;
  }
  return {
    seq: raw.seq,
    authorizedPrivileged: raw.authorizedPrivileged,
    eventSha256: raw.eventSha256,
    recordSha256: raw.recordSha256,
    ...(raw.artifactSha256 !== undefined
      ? { artifactSha256: raw.artifactSha256 }
      : {}),
    ...(raw.unitsSha256 !== undefined ? { unitsSha256: raw.unitsSha256 } : {}),
    ...(raw.incidentSha256 !== undefined
      ? { incidentSha256: raw.incidentSha256 }
      : {}),
  };
}

function tryRecoverPendingStagedEvidenceLine(
  snap: Extract<CampaignRawSnapshot, { traceExists: true }>,
  parsedLines: readonly PersistedCampaignTraceLine[],
  existingEvidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
): PersistedCampaignEvidenceLine | undefined {
  if (parsedLines.length === 0) {
    return undefined;
  }
  const seq = parsedLines.length - 1;
  if (seq === 0) {
    if (existingEvidenceLines !== undefined && existingEvidenceLines.length > 0) {
      return undefined;
    }
  } else {
    if (
      existingEvidenceLines === undefined ||
      existingEvidenceLines.length !== seq
    ) {
      return undefined;
    }
    const prefixStandalone = validateStandaloneEvidence(
      parsedLines.slice(0, seq),
      existingEvidenceLines,
    );
    if (!prefixStandalone.ok) {
      return undefined;
    }
  }

  const lastLine = parsedLines[seq]!;
  if (
    lastLine.seq !== seq ||
    lastLine.entry.accepted !== true ||
    lastLine.event === null ||
    lastLine.event.channel !== lastLine.entry.channel
  ) {
    return undefined;
  }

  const isTxStageRecoverableOp =
    (lastLine.event.channel === "agent" &&
      (lastLine.event.op === AgentOps.next ||
        lastLine.event.op === AgentOps.checkpoint ||
        lastLine.event.op === AgentOps.report ||
        lastLine.event.op === AgentOps.incident)) ||
    (lastLine.event.channel === "operator" &&
      (lastLine.event.op === OperatorVerbs.answer ||
        lastLine.event.op === OperatorVerbs.amend)) ||
    (lastLine.event.channel === "engine" &&
      lastLine.event.op === EngineOps.verify);

  if (isTxStageRecoverableOp) {
    const txStage = parseTxStageSnapshot(snap.txStage);
    if (!txStage) {
      return undefined;
    }
    const expectedAuthorizedPrivileged =
      (lastLine.entry.channel === "operator" ||
        lastLine.entry.channel === "engine") &&
      lastLine.entry.accepted === true;
    const expectedEventSha256 = campaignSha256Hex(
      canonicalCampaignJson(lastLine.event),
    );
    const traceIncidentSha256 = getTraceEventIncidentSha256(lastLine);
    const isAmendOp =
      lastLine.event.channel === "operator" &&
      lastLine.event.op === OperatorVerbs.amend;
    if (
      txStage.seq !== seq ||
      txStage.authorizedPrivileged !== expectedAuthorizedPrivileged ||
      txStage.eventSha256 !== expectedEventSha256 ||
      txStage.incidentSha256 !== traceIncidentSha256 ||
      (!isAmendOp && txStage.artifactSha256 !== undefined) ||
      (isAmendOp && txStage.artifactSha256 === undefined)
    ) {
      return undefined;
    }

    const recoverAuthorize = (
      event: CampaignOperatorCommand | EngineCommand,
      index: number,
    ): boolean => {
      if (index === seq) {
        return (
          txStage.authorizedPrivileged === true &&
          txStage.eventSha256 ===
            campaignSha256Hex(canonicalCampaignJson(event))
        );
      }
      const ev = existingEvidenceLines?.[index];
      if (!ev || ev.seq !== index || !ev.authorizedPrivileged) return false;
      return ev.eventSha256 === campaignSha256Hex(canonicalCampaignJson(event));
    };

    const verification = verifyCampaignTraceLines(parsedLines, {
      authorize: recoverAuthorize,
    });
    if (!verification.valid) {
      return undefined;
    }
    const expectedRecordSha256 = campaignSha256Hex(
      serializeCampaignRecord(verification.record),
    );
    if (txStage.recordSha256 !== expectedRecordSha256) {
      return undefined;
    }

    let charterArtifactSha256: string | undefined;
    if (
      lastLine.event.channel === "operator" &&
      lastLine.event.op === OperatorVerbs.amend
    ) {
      if (!snap.charterStage.exists || snap.charterStage.nonRegular) {
        return undefined;
      }
      const checkedCharter = parseCharterStrategySnapshotForCommitments(
        snap.charterStage,
        lastLine.event.charter,
        txStage.artifactSha256,
      );
      if (!checkedCharter.ok) {
        return undefined;
      }
      charterArtifactSha256 = txStage.artifactSha256;
    }

    const traceUnitsSha256 = getTraceEventUnitsSha256(lastLine);
    if (txStage.unitsSha256 !== traceUnitsSha256) {
      return undefined;
    }
    if (traceUnitsSha256 !== undefined) {
      const checkedUnits = parseAndVerifyUnitsSnapshot(
        snap.unitsStage,
        traceUnitsSha256,
        verification.record.final,
      );
      if (!checkedUnits.ok) {
        return undefined;
      }
    } else if (snap.unitsStage.exists) {
      return undefined;
    }

    if (traceIncidentSha256 !== undefined) {
      const checkedIncidents = parseAndVerifyIncidentsSnapshot(
        snap.incidentsStage,
        traceIncidentSha256,
        verification.record.final,
        parsedLines,
      );
      if (!checkedIncidents.ok) {
        return undefined;
      }
    } else if (snap.incidentsStage.exists) {
      return undefined;
    }

    const hasReceiptOnLastLine =
      lastLine.event.channel === "engine" &&
      lastLine.event.op === EngineOps.verify &&
      lastLine.event.receipt !== undefined;
    if (hasReceiptOnLastLine) {
      const expectedTraceReceipts: VerifyReceipt[] = [];
      for (const line of parsedLines) {
        if (
          line.entry.accepted === true &&
          line.event?.channel === "engine" &&
          line.event.op === EngineOps.verify &&
          line.event.receipt !== undefined
        ) {
          const parsedReceipt = parseVerifyReceipt(line.event.receipt);
          if (!parsedReceipt) {
            return undefined;
          }
          expectedTraceReceipts.push(parsedReceipt);
        }
      }
      const checkedReceipts = verifyReceiptsSnapshot(
        snap.receiptsStage,
        expectedTraceReceipts,
      );
      if (!checkedReceipts.ok) {
        return undefined;
      }
    } else if (snap.receiptsStage.exists) {
      return undefined;
    }

    return Object.freeze({
      seq,
      authorizedPrivileged: expectedAuthorizedPrivileged,
      eventSha256: expectedEventSha256,
      recordSha256: expectedRecordSha256,
      ...(charterArtifactSha256 !== undefined
        ? { artifactSha256: charterArtifactSha256 }
        : {}),
      ...(traceUnitsSha256 !== undefined
        ? { unitsSha256: traceUnitsSha256 }
        : {}),
      ...(traceIncidentSha256 !== undefined
        ? { incidentSha256: traceIncidentSha256 }
        : {}),
    });
  }

  if (
    lastLine.entry.channel !== "agent" ||
    lastLine.event?.channel !== "agent"
  ) {
    return undefined;
  }

  let artifactSha256: string | undefined;
  if (lastLine.event.op === AgentOps.open) {
    if (
      typeof lastLine.event.goalSha256 !== "string" ||
      lastLine.event.goalSha256.length === 0 ||
      snap.goal.exists ||
      !snap.goalStage.exists ||
      snap.goalStage.nonRegular
    ) {
      return undefined;
    }
    const checkedStage = parseGoalSnapshotForCommitments(
      snap.goalStage,
      lastLine.event.goalSha256,
      undefined,
    );
    if (!checkedStage.ok) {
      return undefined;
    }
    artifactSha256 = lastLine.event.goalSha256;
  } else if (lastLine.event.op === AgentOps.recon) {
    if (!snap.reconStage.exists || snap.reconStage.nonRegular) {
      return undefined;
    }
    let parsedStageJson: unknown;
    try {
      parsedStageJson = JSON.parse(snap.reconStage.raw) as unknown;
    } catch {
      return undefined;
    }
    const parsedStageEnvelope =
      parsePersistedReconArtifactStore(parsedStageJson);
    if (!parsedStageEnvelope) {
      return undefined;
    }
    if (
      canonicalCampaignJson(parsedStageEnvelope.citations) !==
      canonicalCampaignJson(lastLine.event.recon.citations)
    ) {
      return undefined;
    }
    const selfShaPrefix = `recon-sha256:${parsedStageEnvelope.reconId}:`;
    const selfShaCitations = lastLine.event.recon.citations.filter((c) =>
      c.startsWith(selfShaPrefix),
    );
    const stageSha = computeReconCoreSha256(parsedStageEnvelope);
    if (
      selfShaCitations.length !== 1 ||
      selfShaCitations[0] !==
        formatReconSha256Citation(parsedStageEnvelope.reconId, stageSha)
    ) {
      return undefined;
    }
    artifactSha256 = stageSha;
  } else if (lastLine.event.op === AgentOps.propose) {
    if (
      snap.charter.exists ||
      !snap.charterStage.exists ||
      snap.charterStage.nonRegular
    ) {
      return undefined;
    }
    let parsedStageJson: unknown;
    try {
      parsedStageJson = JSON.parse(snap.charterStage.raw) as unknown;
    } catch {
      return undefined;
    }
    const parsedStage = parsePersistedCharterStrategy(parsedStageJson);
    if (!parsedStage) {
      return undefined;
    }
    if (
      canonicalCampaignJson(parsedStage.charter) !==
      canonicalCampaignJson(lastLine.event.charter)
    ) {
      return undefined;
    }
    const selfShaPrefix = `charter-sha256:r${parsedStage.charter.revision}:`;
    const selfShaClauses = lastLine.event.charter.clauses.filter((c) =>
      c.startsWith(selfShaPrefix),
    );
    const stageSha = computeCharterCoreSha256(parsedStage);
    if (
      selfShaClauses.length !== 1 ||
      selfShaClauses[0] !==
        formatCharterSha256Clause(parsedStage.charter.revision, stageSha)
    ) {
      return undefined;
    }
    artifactSha256 = stageSha;
  } else {
    return undefined;
  }

  const sidecarAuthorize = (
    event: CampaignOperatorCommand | EngineCommand,
    index: number,
  ): boolean => {
    const ev = existingEvidenceLines?.[index];
    if (!ev || ev.seq !== index || !ev.authorizedPrivileged) return false;
    return ev.eventSha256 === campaignSha256Hex(canonicalCampaignJson(event));
  };

  const verification = verifyCampaignTraceLines(parsedLines, {
    authorize: sidecarAuthorize,
  });
  if (!verification.valid) {
    return undefined;
  }

  return Object.freeze({
    seq,
    authorizedPrivileged: false,
    eventSha256: campaignSha256Hex(canonicalCampaignJson(lastLine.event)),
    recordSha256: campaignSha256Hex(
      serializeCampaignRecord(verification.record),
    ),
    artifactSha256,
  });
}

function verifyCampaignRawSnapshot(
  snap: CampaignRawSnapshot,
  options: CampaignVerificationOptions = {},
): OnDiskVerificationResult {
  if (!snap.traceExists) {
    if (snap.anyArtifactExists) {
      return {
        kind: "failed_safe",
        error: "Campaign trace is missing while campaign artifacts survive",
      };
    }
    return { kind: "absent" };
  }

  const parsedTrace = parseCampaignTraceLines(snap.traceRaw);
  if (!parsedTrace.ok) {
    return { kind: "failed_safe", error: parsedTrace.error };
  }

  let evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined;
  if (snap.evidenceExists) {
    if (snap.evidenceNonRegular) {
      return {
        kind: "failed_safe",
        error: "Campaign evidence must be a regular file",
      };
    }
    const parsedEvidence = parseCampaignEvidenceLines(snap.evidenceRaw);
    if (!parsedEvidence.ok) {
      return { kind: "failed_safe", error: parsedEvidence.error };
    }
    evidenceLines = parsedEvidence.lines;
  }

  const recoveredTrailingEvidenceLine = tryRecoverPendingStagedEvidenceLine(
    snap,
    parsedTrace.lines,
    evidenceLines,
  );
  if (recoveredTrailingEvidenceLine !== undefined) {
    evidenceLines = [...(evidenceLines ?? []), recoveredTrailingEvidenceLine];
  }

  if (evidenceLines && evidenceLines.length !== parsedTrace.lines.length) {
    return {
      kind: "failed_safe",
      error: `Campaign evidence length (${evidenceLines.length}) does not match trace length (${parsedTrace.lines.length})`,
    };
  }

  const standalone = validateStandaloneEvidence(
    parsedTrace.lines,
    evidenceLines,
  );

  if (!options.authorize && evidenceLines !== undefined && !standalone.ok) {
    return { kind: "failed_safe", error: standalone.error };
  }

  const authorize = (
    event: CampaignOperatorCommand | EngineCommand,
    index: number,
  ): boolean => {
    if (options.authorize) {
      return options.authorize(event, index) === true;
    }
    if (!evidenceLines) return false;
    const ev = evidenceLines[index];
    if (!ev || ev.seq !== index || !ev.authorizedPrivileged) return false;
    return ev.eventSha256 === campaignSha256Hex(canonicalCampaignJson(event));
  };

  const verification = verifyCampaignTraceLines(parsedTrace.lines, {
    authorize,
    expectedRecord: options.expectedRecord,
  });
  if (!verification.valid) {
    return { kind: "failed_safe", error: verification.error };
  }

  const actualRecordSha = campaignSha256Hex(
    serializeCampaignRecord(verification.record),
  );
  if (evidenceLines && parsedTrace.lines.length > 0) {
    const lastEvidence = evidenceLines[parsedTrace.lines.length - 1]!;
    if (lastEvidence.recordSha256 !== actualRecordSha) {
      return {
        kind: "failed_safe",
        error: "Campaign record commitment mismatch",
      };
    }
  }

  const artifactCheck = verifyBoundArtifacts(
    parsedTrace.lines,
    evidenceLines,
    snap.goal,
    snap.recon,
    snap.charter,
    snap.goalStage,
    snap.reconStage,
    snap.charterStage,
  );
  if (!artifactCheck.ok) {
    return { kind: "failed_safe", error: artifactCheck.error };
  }
  const unitsAndReceiptsCheck = verifyBoundUnitsAndReceipts(
    parsedTrace.lines,
    evidenceLines,
    verification.record.final,
    snap.units,
    snap.receipts,
    snap.unitsStage,
    snap.receiptsStage,
  );
  if (!unitsAndReceiptsCheck.ok) {
    return { kind: "failed_safe", error: unitsAndReceiptsCheck.error };
  }
  const incidentsCheck = verifyBoundIncidents(
    parsedTrace.lines,
    evidenceLines,
    verification.record.final,
    snap.incidents,
    snap.incidentsStage,
  );
  if (!incidentsCheck.ok) {
    return { kind: "failed_safe", error: incidentsCheck.error };
  }

  const hasPendingStageForRecovery =
    artifactCheck.promoteGoalStage ||
    artifactCheck.promoteReconStage ||
    artifactCheck.promoteCharterStage ||
    unitsAndReceiptsCheck.promoteUnitsStage ||
    unitsAndReceiptsCheck.promoteReceiptsStage ||
    incidentsCheck.promoteIncidentsStage ||
    (snap.txStage.exists && !snap.txStage.nonRegular);
  if (
    recoveredTrailingEvidenceLine !== undefined &&
    !hasPendingStageForRecovery
  ) {
    return {
      kind: "failed_safe",
      error: "Campaign trailing evidence recovery requires an unpromoted stage artifact",
    };
  }

  return {
    kind: "valid",
    state: verification.record.final,
    lines: [...parsedTrace.lines],
    recordSha256: actualRecordSha,
    hasEvidence: standalone.ok,
    goalContract: artifactCheck.goalContract,
    reconArtifact: artifactCheck.reconArtifact,
    charterStrategy: artifactCheck.charterStrategy,
    unitsState: unitsAndReceiptsCheck.unitsState,
    receipts: unitsAndReceiptsCheck.receipts,
    incidentsState: incidentsCheck.incidentsState,
    promoteGoalStage: artifactCheck.promoteGoalStage,
    promoteReconStage: artifactCheck.promoteReconStage,
    promoteCharterStage: artifactCheck.promoteCharterStage,
    promoteUnitsStage: unitsAndReceiptsCheck.promoteUnitsStage,
    promoteReceiptsStage: unitsAndReceiptsCheck.promoteReceiptsStage,
    promoteIncidentsStage: incidentsCheck.promoteIncidentsStage,
    ...(recoveredTrailingEvidenceLine !== undefined
      ? { recoveredTrailingEvidenceLine }
      : {}),
    ...(standalone.ok
      ? {}
      : {
          evidenceError:
            standalone.kind === "absent"
              ? "historical campaign evidence is absent"
              : `historical campaign evidence is inconsistent (${standalone.error})`,
        }),
  };
}

async function verifyOnDiskState(
  sessionRoot: string,
  options: CampaignVerificationOptions = {},
): Promise<OnDiskVerificationResult> {
  const snap = await readCampaignRawSnapshot(sessionRoot);
  return verifyCampaignRawSnapshot(snap, options);
}

async function anyCampaignArtifactExists(
  paths: readonly string[],
): Promise<boolean> {
  for (const target of paths) {
    try {
      await lstat(target);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
  return false;
}

async function syncStatusIfNeeded(
  sessionRoot: string,
  statusPath: string,
  expectedStatus: ControllerStatus,
): Promise<void> {
  const expectedText = `${JSON.stringify(expectedStatus, null, 2)}\n`;
  try {
    const { raw: existingText } = await readBoundedCampaignFile(
      sessionRoot,
      statusPath,
      "Campaign status",
    );
    if (existingText === expectedText) return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  await assertConfinedPath(sessionRoot, statusPath, "Campaign status");
  await writeFile(statusPath, expectedText, "utf8");
}

async function assertCampaignSessionRoot(sessionRoot: string): Promise<void> {
  if (typeof sessionRoot !== "string" || sessionRoot.includes("\0")) {
    throw new Error("Campaign store requires a valid disposable session root.");
  }
  // Production shape: a direct child of the OS temp directory.
  if (path.dirname(path.resolve(sessionRoot)) === path.resolve(tmpdir())) {
    await assertDisposableSessionRoot(sessionRoot);
    return;
  }

  // Any other location is valid only if this process's session layer validated
  // it (the session API's explicit `tempRoot` namespace). A directory that is
  // merely named like a session and carries a manifest, at any depth under the
  // temp directory, is not.
  let rootStat;
  try {
    rootStat = await lstat(path.resolve(sessionRoot));
  } catch {
    throw new Error(
      `Campaign store session root ${sessionRoot} is not an existing disposable session directory.`,
    );
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(
      `Campaign store session root ${sessionRoot} must be a real disposable session directory.`,
    );
  }
  const rootReal = await realpath(path.resolve(sessionRoot));
  if (!isSessionLayerValidatedRoot(rootReal)) {
    throw new Error(
      `Campaign store session root ${sessionRoot} was not validated by the session layer.`,
    );
  }
  await assertConfinedPath(
    await realpath(tmpdir()),
    rootReal,
    "Campaign session root",
  );
}

async function ensureConfinedCampaignDir(
  sessionRoot: string,
  campaignDir: string,
): Promise<void> {
  await assertConfinedPath(sessionRoot, campaignDir, "Campaign directory");
  try {
    const stat = await lstat(campaignDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(`Campaign directory ${campaignDir} must be a real directory.`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(campaignDir);
  }
  await assertConfinedPath(sessionRoot, campaignDir, "Campaign directory");
}

type ValidatedReconRecord = Readonly<{
  schema: typeof CAMPAIGN_SCHEMA_IDS.recon;
  reconId: string;
  gaps: readonly unknown[];
  findings: readonly string[];
  citations: readonly string[];
}> &
  Readonly<Record<string, unknown>>;

function isPlainRecordObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isStringArray(v: unknown): v is readonly string[] {
  return Array.isArray(v) && v.every((item) => typeof item === "string");
}

function parseSingleReconRecord(v: unknown): ValidatedReconRecord | null {
  if (!isPlainRecordObject(v)) return null;
  if (
    v.schema !== CAMPAIGN_SCHEMA_IDS.recon ||
    typeof v.reconId !== "string" ||
    v.reconId.length === 0 ||
    !Array.isArray(v.gaps) ||
    !isStringArray(v.findings) ||
    !isStringArray(v.citations)
  ) {
    return null;
  }
  return v as ValidatedReconRecord;
}

function parsePersistedReconArtifactStore(
  v: unknown,
): PersistedReconArtifactStore | null {
  if (!isPlainRecordObject(v)) return null;
  if (
    v.schema !== CAMPAIGN_SCHEMA_IDS.recon ||
    typeof v.reconId !== "string" ||
    v.reconId.length === 0 ||
    !Array.isArray(v.gaps) ||
    !isStringArray(v.findings) ||
    !isStringArray(v.citations) ||
    !isPlainRecordObject(v.records)
  ) {
    return null;
  }
  const records: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const [key, entry] of Object.entries(v.records)) {
    const parsedEntry = parseSingleReconRecord(entry);
    if (!parsedEntry || parsedEntry.reconId !== key) {
      return null;
    }
    records[key] = parsedEntry;
  }
  return {
    schema: CAMPAIGN_SCHEMA_IDS.recon,
    reconId: v.reconId,
    gaps: v.gaps,
    findings: v.findings,
    citations: v.citations,
    records,
  };
}

function extractExistingReconRecords(
  raw: string | null,
): Record<string, Readonly<Record<string, unknown>>> {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    const store = parsePersistedReconArtifactStore(parsed);
    if (store) {
      return { ...store.records };
    }
    const single = parseSingleReconRecord(parsed);
    if (single) {
      return { [single.reconId]: single };
    }
  } catch {
    // Ignore unparseable prior file; caller will overwrite or fail verification on load.
  }
  return {};
}

const RECON_SHA256_CITATION_RE = /^recon-sha256:([^:]+):([0-9a-f]{64})$/;

function parseGoalSnapshotForCommitments(
  snap: OptionalArtifactSnapshot,
  openEventGoalSha: string | undefined,
  openEvidenceGoalSha: string | undefined,
): { ok: true; goalContract: CampaignGoalContract } | { ok: false; error: string } {
  if (!snap.exists || snap.nonRegular) {
    return {
      ok: false,
      error: "Campaign goal contract is missing or invalid",
    };
  }
  let parsedGoalJson: unknown;
  try {
    parsedGoalJson = JSON.parse(snap.raw) as unknown;
  } catch {
    return {
      ok: false,
      error: "Campaign goal contract shape is invalid",
    };
  }
  const parsedGoal = parseCampaignGoalContract(parsedGoalJson);
  if (!parsedGoal) {
    return {
      ok: false,
      error: "Campaign goal contract shape is invalid",
    };
  }
  const actualSha = computeGoalContractSha256(parsedGoal);
  if (
    (openEventGoalSha === undefined && openEvidenceGoalSha === undefined) ||
    (openEventGoalSha !== undefined && actualSha !== openEventGoalSha) ||
    (openEvidenceGoalSha !== undefined && actualSha !== openEvidenceGoalSha)
  ) {
    return {
      ok: false,
      error: "Campaign goal contract commitment mismatch",
    };
  }
  return { ok: true, goalContract: parsedGoal };
}

function validateReconEnvelopeSnapshot(
  reconSnap: OptionalArtifactSnapshot,
  committedById: ReadonlyMap<string, string>,
  traceCitationsById: ReadonlyMap<string, readonly string[]>,
  evidenceReconHashes: readonly { seq: number; sha256: string }[],
  reconLines: readonly PersistedCampaignTraceLine[],
  evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
  latestCommittedReconId: string | undefined,
  latestCommittedReconSha256: string | undefined,
):
  | { ok: true; reconArtifact: PersistedReconArtifactStore }
  | { ok: false; error: string } {
  if (!reconSnap.exists || reconSnap.nonRegular) {
    return {
      ok: false,
      error: "Campaign recon artifact is missing or invalid",
    };
  }
  let parsedReconJson: unknown;
  try {
    parsedReconJson = JSON.parse(reconSnap.raw) as unknown;
  } catch {
    return {
      ok: false,
      error: "Campaign recon artifact shape is invalid",
    };
  }
  const parsedEnvelope = parsePersistedReconArtifactStore(parsedReconJson);
  if (!parsedEnvelope) {
    return {
      ok: false,
      error: "Campaign recon artifact shape is invalid",
    };
  }

  for (const [reconId, expectedSha256] of committedById.entries()) {
    const rec = parsedEnvelope.records[reconId];
    const validated = rec ? parseSingleReconRecord(rec) : null;
    if (!validated) {
      return {
        ok: false,
        error: `Campaign recon artifact commitment mismatch for ${reconId}`,
      };
    }
    const selfShaPrefix = `recon-sha256:${reconId}:`;
    const selfShaCitations = validated.citations.filter((c) =>
      c.startsWith(selfShaPrefix),
    );
    if (
      selfShaCitations.length !== 1 ||
      !validated.citations.includes(
        formatReconSha256Citation(reconId, expectedSha256),
      ) ||
      computeReconCoreSha256(validated) !== expectedSha256
    ) {
      return {
        ok: false,
        error: `Campaign recon artifact commitment mismatch for ${reconId}`,
      };
    }
    const expectedTraceCitations = traceCitationsById.get(reconId);
    if (
      expectedTraceCitations !== undefined &&
      canonicalCampaignJson(validated.citations) !==
        canonicalCampaignJson(expectedTraceCitations)
    ) {
      return {
        ok: false,
        error: `Campaign recon citations mismatch for ${reconId}`,
      };
    }
  }

  const recordHashes = new Set<string>();
  for (const key of Object.keys(parsedEnvelope.records)) {
    if (!committedById.has(key)) {
      return {
        ok: false,
        error: `Uncommitted recon record ${key} in recon.json`,
      };
    }
    const validated = parseSingleReconRecord(parsedEnvelope.records[key]);
    if (validated) {
      recordHashes.add(computeReconCoreSha256(validated));
    }
  }

  for (const item of evidenceReconHashes) {
    if (!recordHashes.has(item.sha256)) {
      return {
        ok: false,
        error: "Campaign recon evidence commitment mismatch",
      };
    }
  }

  const latestReconLine = reconLines.at(-1);
  const latestEvSha = latestReconLine
    ? evidenceLines?.[latestReconLine.seq]?.artifactSha256
    : undefined;
  const topRecord = parsedEnvelope.records[parsedEnvelope.reconId];
  const validatedTop = topRecord ? parseSingleReconRecord(topRecord) : null;
  if (
    !validatedTop ||
    canonicalCampaignJson({
      schema: parsedEnvelope.schema,
      reconId: parsedEnvelope.reconId,
      gaps: parsedEnvelope.gaps,
      findings: parsedEnvelope.findings,
      citations: parsedEnvelope.citations,
    }) !==
      canonicalCampaignJson({
        schema: validatedTop.schema,
        reconId: validatedTop.reconId,
        gaps: validatedTop.gaps,
        findings: validatedTop.findings,
        citations: validatedTop.citations,
      })
  ) {
    return {
      ok: false,
      error: "Campaign recon top-level envelope does not match latest record",
    };
  }
  if (
    latestCommittedReconId !== undefined &&
    parsedEnvelope.reconId !== latestCommittedReconId
  ) {
    return {
      ok: false,
      error: "Campaign recon top-level envelope does not match latest trace recon record",
    };
  }
  if (
    latestCommittedReconSha256 !== undefined &&
    computeReconCoreSha256(validatedTop) !== latestCommittedReconSha256
  ) {
    return {
      ok: false,
      error: "Campaign recon top-level envelope does not match latest trace recon commitment",
    };
  }
  if (
    latestReconLine?.event?.channel === "agent" &&
    latestReconLine.event.op === AgentOps.recon &&
    canonicalCampaignJson(parsedEnvelope.citations) !==
      canonicalCampaignJson(latestReconLine.event.recon.citations)
  ) {
    return {
      ok: false,
      error: "Campaign recon top-level envelope does not match latest trace recon payload",
    };
  }
  if (
    latestEvSha !== undefined &&
    computeReconCoreSha256(validatedTop) !== latestEvSha
  ) {
    return {
      ok: false,
      error: "Campaign recon evidence commitment mismatch",
    };
  }

  return { ok: true, reconArtifact: parsedEnvelope };
}

function parsePersistedCharterStrategy(
  v: unknown,
): PersistedCampaignCharterStrategy | null {
  if (!isPlainRecordObject(v)) return null;
  if (v.schema !== CAMPAIGN_SCHEMA_IDS.charter) return null;
  const charter = parseCampaignCharter(v.charter);
  if (!charter) return null;
  const manifest = parseCampaignManifest(v.manifest);
  if (!manifest) return null;
  if (
    typeof v.reconId !== "string" ||
    v.reconId.length === 0 ||
    manifest.reconId !== v.reconId ||
    typeof v.charterSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(v.charterSha256) ||
    typeof v.shortDigest !== "string" ||
    v.shortDigest !== v.charterSha256.slice(0, 12)
  ) {
    return null;
  }
  if (!isPlainRecordObject(v.charterTemplate)) return null;
  const tmpl = v.charterTemplate;
  if (
    tmpl.acceptanceCommands !== undefined &&
    (!Array.isArray(tmpl.acceptanceCommands) ||
      tmpl.acceptanceCommands.some(
        (item) => typeof item !== "string" || item.trim().length === 0,
      ))
  ) {
    return null;
  }
  if (
    tmpl.schema !== CAMPAIGN_SCHEMA_IDS.charter ||
    tmpl.revision !== charter.revision ||
    tmpl.reconId !== v.reconId ||
    tmpl.charterSha256 !== v.charterSha256 ||
    tmpl.shortDigest !== v.shortDigest ||
    canonicalCampaignJson(tmpl.excludedSkills ?? null) !==
      canonicalCampaignJson(charter.excludedSkills ?? null) ||
    canonicalCampaignJson(tmpl.acceptanceCommands ?? null) !==
      canonicalCampaignJson(charter.acceptanceCommands ?? null)
  ) {
    return null;
  }
  return v as PersistedCampaignCharterStrategy;
}

function parseCharterStrategySnapshotForCommitments(
  snap: OptionalArtifactSnapshot,
  expectedCharter: CampaignCharter,
  expectedArtifactSha: string | undefined,
):
  | { ok: true; charterStrategy: PersistedCampaignCharterStrategy }
  | { ok: false; error: string } {
  if (!snap.exists || snap.nonRegular) {
    return {
      ok: false,
      error: "Campaign charter strategy is missing or invalid",
    };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(snap.raw) as unknown;
  } catch {
    return {
      ok: false,
      error: "Campaign charter strategy shape is invalid",
    };
  }
  const parsed = parsePersistedCharterStrategy(parsedJson);
  if (!parsed) {
    return {
      ok: false,
      error: "Campaign charter strategy shape is invalid",
    };
  }
  if (
    canonicalCampaignJson(parsed.charter) !==
    canonicalCampaignJson(expectedCharter)
  ) {
    return {
      ok: false,
      error: "Campaign charter strategy does not match trace charter",
    };
  }
  if (
    expectedArtifactSha !== undefined &&
    computeCharterCoreSha256(parsed) !== expectedArtifactSha
  ) {
    return {
      ok: false,
      error: "Campaign charter strategy evidence commitment mismatch",
    };
  }
  return { ok: true, charterStrategy: parsed };
}

/**
 * Native work units (no skill) cite a recon gap that found nothing. The trace carries only the citation
 * (INV-U3: no no-match outcome lives in trace citations or findings), so the gap's status can be checked only
 * against the hash-verified recon.json record the charter cites. This is that check, used wherever a
 * charter strategy meets its recon artifact (every store load, propose, amend, checkpoint reload).
 * Fails closed: a missing, unverifiable or mismatched record is an error. Returns null when consistent.
 */
export function checkNativeUnitsAgainstRecon(
  strategy: Readonly<{
    reconId: string;
    charter: CampaignCharter;
    charterTemplate: CampaignCharterTemplate;
    manifest: CampaignManifest;
  }>,
  recordFor: (reconId: string) => unknown,
): string | null {
  const nativeQueue = strategy.charter.queue.filter((q) => q.skill === undefined);
  const nativeUnits = strategy.charterTemplate.nativeUnits ?? [];
  const nativeEntries = strategy.manifest.nativeEntries ?? [];
  // Both directions: every skill-less queue item has exactly one native unit and the reverse.
  if (nativeUnits.length !== nativeQueue.length) {
    return "Campaign charter native units do not match the skill-less queue items";
  }
  const unitById = new Map(nativeUnits.map((u) => [u.id, u]));
  if (unitById.size !== nativeUnits.length) {
    return "Campaign charter native units repeat an id";
  }
  const gapIndexes = new Set<number>();
  for (const q of nativeQueue) {
    const unit = unitById.get(q.id);
    const ref = parseGapRef(q.reconCitation);
    if (!unit || !ref || unit.gapRef !== q.reconCitation || unit.gapIndex !== ref.gapIndex) {
      return "Campaign charter native units do not match the skill-less queue items";
    }
    if (ref.reconId !== strategy.reconId) {
      return `Campaign native unit "${q.id}" cites a recon record other than the charter's`;
    }
    gapIndexes.add(ref.gapIndex);
  }
  if (nativeQueue.length === 0) {
    return nativeEntries.length === 0
      ? null
      : "Campaign manifest native entries have no native queue items";
  }
  if (nativeEntries.length !== gapIndexes.size || nativeEntries.some((e) => !gapIndexes.has(e.gapIndex))) {
    return "Campaign manifest native entries do not match the native queue items";
  }
  const record = recordFor(strategy.reconId) as CampaignReconRecordInput | null | undefined;
  if (!record || !Array.isArray(record.gaps)) {
    return "Campaign native units cite a recon record that is missing from recon.json";
  }
  for (const unit of nativeUnits) {
    const gap = record.gaps[unit.gapIndex];
    if (!gap || gap.gapIndex !== unit.gapIndex || !isNativeGapStatus(gap.status) || !gap.refused) {
      return `Campaign native unit "${unit.id}" does not cite a no-match or refused gap of recon "${strategy.reconId}"`;
    }
    if (gap.status !== unit.gapStatus || gap.query !== unit.gap) {
      return `Campaign native unit "${unit.id}" disagrees with its recon gap`;
    }
  }
  if (!isValidManifestForRecon(record, strategy.manifest)) {
    return "Campaign manifest does not match the recon record it cites";
  }
  return null;
}

function verifyBoundArtifacts(
  lines: readonly PersistedCampaignTraceLine[],
  evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
  goalSnap: OptionalArtifactSnapshot,
  reconSnap: OptionalArtifactSnapshot,
  charterSnap: OptionalArtifactSnapshot,
  goalStageSnap: OptionalArtifactSnapshot = { exists: false },
  reconStageSnap: OptionalArtifactSnapshot = { exists: false },
  charterStageSnap: OptionalArtifactSnapshot = { exists: false },
):
  | {
      ok: true;
      goalContract: CampaignGoalContract | null;
      reconArtifact: PersistedReconArtifactStore | null;
      charterStrategy: PersistedCampaignCharterStrategy | null;
      promoteGoalStage: boolean;
      promoteReconStage: boolean;
      promoteCharterStage: boolean;
    }
  | { ok: false; error: string } {
  let goalContract: CampaignGoalContract | null = null;
  let promoteGoalStage = false;
  let promoteReconStage = false;
  let promoteCharterStage = false;

  const openLine = lines.find(
    (line) =>
      line.event?.channel === "agent" &&
      line.event.op === AgentOps.open &&
      line.entry.accepted === true,
  );
  const openEv =
    openLine && evidenceLines ? evidenceLines[openLine.seq] : undefined;
  const openEventGoalSha =
    openLine?.event?.channel === "agent" && openLine.event.op === AgentOps.open
      ? openLine.event.goalSha256
      : undefined;
  const openEvidenceGoalSha = openEv?.artifactSha256;

  if (
    openEventGoalSha !== undefined &&
    openEvidenceGoalSha !== undefined &&
    openEventGoalSha !== openEvidenceGoalSha
  ) {
    return {
      ok: false,
      error:
        "Campaign goal contract commitment mismatch between trace and evidence",
    };
  }

  if (
    openEventGoalSha !== undefined ||
    openEvidenceGoalSha !== undefined ||
    goalSnap.exists
  ) {
    if (!openLine) {
      return {
        ok: false,
        error: "Campaign goal contract is missing or invalid",
      };
    }
    if (goalSnap.exists) {
      const checked = parseGoalSnapshotForCommitments(
        goalSnap,
        openEventGoalSha,
        openEvidenceGoalSha,
      );
      if (!checked.ok) {
        return checked;
      }
      goalContract = checked.goalContract;
    } else if (goalStageSnap.exists) {
      const checkedStage = parseGoalSnapshotForCommitments(
        goalStageSnap,
        openEventGoalSha,
        openEvidenceGoalSha,
      );
      if (!checkedStage.ok) {
        return checkedStage;
      }
      goalContract = checkedStage.goalContract;
      promoteGoalStage = true;
    } else {
      return {
        ok: false,
        error: "Campaign goal contract is missing or invalid",
      };
    }
  }

  const reconLines = lines.filter(
    (line) =>
      line.event?.channel === "agent" &&
      line.event.op === AgentOps.recon &&
      line.entry.accepted === true,
  );

  const committedById = new Map<string, string>();
  const traceCitationsById = new Map<string, readonly string[]>();
  const evidenceReconHashes: Array<{ seq: number; sha256: string }> = [];
  let latestCommittedReconId: string | undefined;
  let latestCommittedReconSha256: string | undefined;

  for (const line of reconLines) {
    const ev = evidenceLines?.[line.seq];
    if (ev?.artifactSha256 !== undefined) {
      evidenceReconHashes.push({ seq: line.seq, sha256: ev.artifactSha256 });
    }
    if (line.event?.channel === "agent" && line.event.op === AgentOps.recon) {
      const newIdsForLine: string[] = [];
      let lastMatchedIdInLine: string | undefined;
      for (const citation of line.event.recon.citations) {
        const match = RECON_SHA256_CITATION_RE.exec(citation);
        if (match) {
          const id = match[1]!;
          const sha = match[2]!;
          lastMatchedIdInLine = id;
          const prev = committedById.get(id);
          if (prev !== undefined && prev !== sha) {
            return {
              ok: false,
              error: `Conflicting recon commitments for ${id}`,
            };
          }
          if (prev === undefined) {
            committedById.set(id, sha);
            newIdsForLine.push(id);
          }
        }
      }
      if (newIdsForLine.length === 1) {
        const lineId = newIdsForLine[0]!;
        traceCitationsById.set(lineId, line.event.recon.citations);
        latestCommittedReconId = lineId;
        latestCommittedReconSha256 = committedById.get(lineId);
      } else {
        const seqId = `recon-${line.seq}`;
        for (const id of newIdsForLine) {
          if (id === seqId) {
            traceCitationsById.set(id, line.event.recon.citations);
          }
        }
        const chosenId = newIdsForLine.includes(seqId)
          ? seqId
          : committedById.has(seqId)
            ? seqId
            : lastMatchedIdInLine;
        if (chosenId !== undefined) {
          latestCommittedReconId = chosenId;
          latestCommittedReconSha256 = committedById.get(chosenId);
        }
      }
    }
  }

  let reconArtifact: PersistedReconArtifactStore | null = null;
  if (
    committedById.size > 0 ||
    evidenceReconHashes.length > 0 ||
    (reconSnap.exists && !reconSnap.nonRegular)
  ) {
    const primary = validateReconEnvelopeSnapshot(
      reconSnap,
      committedById,
      traceCitationsById,
      evidenceReconHashes,
      reconLines,
      evidenceLines,
      latestCommittedReconId,
      latestCommittedReconSha256,
    );
    if (primary.ok) {
      reconArtifact = primary.reconArtifact;
    } else if (reconStageSnap.exists && !reconStageSnap.nonRegular) {
      const staged = validateReconEnvelopeSnapshot(
        reconStageSnap,
        committedById,
        traceCitationsById,
        evidenceReconHashes,
        reconLines,
        evidenceLines,
        latestCommittedReconId,
        latestCommittedReconSha256,
      );
      if (staged.ok) {
        reconArtifact = staged.reconArtifact;
        promoteReconStage = true;
      } else {
        return primary;
      }
    } else {
      return primary;
    }
  }

  const charterLines = lines.filter(
    (line) =>
      line.entry.accepted === true &&
      ((line.event?.channel === "agent" && line.event.op === AgentOps.propose) ||
        (line.event?.channel === "operator" &&
          line.event.op === OperatorVerbs.amend)),
  );
  const latestCharterLine = charterLines.at(-1);
  let charterStrategy: PersistedCampaignCharterStrategy | null = null;
  if (latestCharterLine) {
    const ev = evidenceLines?.[latestCharterLine.seq];
    const expectedEvidenceSha = ev?.artifactSha256;
    const expectedCharter =
      latestCharterLine.event?.channel === "agent" &&
      latestCharterLine.event.op === AgentOps.propose
        ? latestCharterLine.event.charter
        : latestCharterLine.event?.channel === "operator" &&
            latestCharterLine.event.op === OperatorVerbs.amend
          ? latestCharterLine.event.charter
          : undefined;

    let expectedTraceSha: string | undefined;
    if (expectedCharter) {
      for (const clause of expectedCharter.clauses) {
        const match = CHARTER_SHA256_CLAUSE_RE.exec(clause);
        if (match) {
          const rev = Number(match[1]);
          const sha = match[2]!;
          if (rev === expectedCharter.revision) {
            if (expectedTraceSha !== undefined && expectedTraceSha !== sha) {
              return {
                ok: false,
                error: `Conflicting charter commitments for r${rev}`,
              };
            }
            expectedTraceSha = sha;
          }
        }
      }
    }

    if (
      expectedTraceSha !== undefined &&
      expectedEvidenceSha !== undefined &&
      expectedTraceSha !== expectedEvidenceSha
    ) {
      return {
        ok: false,
        error:
          "Campaign charter commitment mismatch between trace and evidence",
      };
    }

    const expectedArtifactSha = expectedTraceSha ?? expectedEvidenceSha;

    if (
      expectedCharter &&
      (expectedTraceSha !== undefined ||
        expectedEvidenceSha !== undefined ||
        charterSnap.exists ||
        charterStageSnap.exists)
    ) {
      if (charterSnap.exists) {
        const checked = parseCharterStrategySnapshotForCommitments(
          charterSnap,
          expectedCharter,
          expectedArtifactSha,
        );
        if (!checked.ok) {
          if (charterStageSnap.exists) {
            const staged = parseCharterStrategySnapshotForCommitments(
              charterStageSnap,
              expectedCharter,
              expectedArtifactSha,
            );
            if (staged.ok) {
              charterStrategy = staged.charterStrategy;
              promoteCharterStage = true;
            } else {
              return checked;
            }
          } else {
            return checked;
          }
        } else {
          charterStrategy = checked.charterStrategy;
        }
      } else if (charterStageSnap.exists) {
        const staged = parseCharterStrategySnapshotForCommitments(
          charterStageSnap,
          expectedCharter,
          expectedArtifactSha,
        );
        if (!staged.ok) {
          return staged;
        }
        charterStrategy = staged.charterStrategy;
        promoteCharterStage = true;
      } else {
        return {
          ok: false,
          error: "Campaign charter strategy is missing or invalid",
        };
      }
    }
  } else if (charterSnap.exists) {
    return {
      ok: false,
      error: "Campaign charter strategy exists without a trace charter event",
    };
  }

  if (charterStrategy !== null) {
    const nativeProblem = checkNativeUnitsAgainstRecon(charterStrategy, (id) =>
      reconArtifact?.records[id] ?? null,
    );
    if (nativeProblem !== null) return { ok: false, error: nativeProblem };
  }

  return {
    ok: true,
    goalContract,
    reconArtifact,
    charterStrategy,
    promoteGoalStage,
    promoteReconStage,
    promoteCharterStage,
  };
}

type PriorArtifactBytes =
  | { existed: false; raw: null }
  | { existed: true; raw: string };

async function capturePriorArtifactBytes(
  sessionRoot: string,
  targetPath: string,
  label: string,
): Promise<PriorArtifactBytes> {
  try {
    const { raw } = await readBoundedCampaignFile(
      sessionRoot,
      targetPath,
      label,
    );
    return { existed: true, raw };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { existed: false, raw: null };
    }
    throw error;
  }
}

async function assertRegularOrMissingTarget(
  sessionRoot: string,
  targetPath: string,
  label: string,
): Promise<void> {
  await assertConfinedPath(sessionRoot, targetPath, label);
  try {
    const stat = await lstat(targetPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`${label} must be a regular file: ${targetPath}`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
}

async function reconcileStagedArtifacts(
  sessionRoot: string,
  campaignDir: string,
  promoteGoalStage: boolean,
  promoteReconStage: boolean,
  promoteCharterStage: boolean,
  promoteUnitsStage: boolean,
  promoteReceiptsStage: boolean,
  promoteIncidentsStage: boolean,
  recoveredTrailingEvidenceLine?: PersistedCampaignEvidenceLine,
): Promise<void> {
  const evidencePath = path.join(campaignDir, CAMPAIGN_EVIDENCE_FILE);
  const goalStagePath = path.join(campaignDir, CAMPAIGN_GOAL_STAGE_FILE);
  const goalPath = path.join(campaignDir, CAMPAIGN_GOAL_FILE);
  const reconStagePath = path.join(campaignDir, CAMPAIGN_RECON_STAGE_FILE);
  const reconPath = path.join(campaignDir, CAMPAIGN_RECON_FILE);
  const charterStagePath = path.join(campaignDir, CAMPAIGN_CHARTER_STAGE_FILE);
  const charterPath = path.join(campaignDir, CAMPAIGN_CHARTER_FILE);
  const unitsStagePath = path.join(campaignDir, CAMPAIGN_UNITS_STAGE_FILE);
  const unitsPath = path.join(campaignDir, CAMPAIGN_UNITS_FILE);
  const receiptsStagePath = path.join(campaignDir, CAMPAIGN_RECEIPTS_STAGE_FILE);
  const receiptsPath = path.join(campaignDir, CAMPAIGN_RECEIPTS_FILE);
  const incidentsStagePath = path.join(campaignDir, CAMPAIGN_INCIDENTS_STAGE_FILE);
  const incidentsPath = path.join(campaignDir, CAMPAIGN_INCIDENTS_FILE);
  const txStagePath = path.join(campaignDir, CAMPAIGN_TX_STAGE_FILE);

  if (recoveredTrailingEvidenceLine !== undefined) {
    let existingCount = 0;
    try {
      const { raw } = await readBoundedCampaignFile(
        sessionRoot,
        evidencePath,
        "Campaign evidence",
      );
      const parsed = parseCampaignEvidenceLines(raw);
      if (!parsed.ok) {
        throw new Error(parsed.error);
      }
      existingCount = parsed.lines.length;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    if (existingCount === recoveredTrailingEvidenceLine.seq) {
      await assertRegularOrMissingTarget(
        sessionRoot,
        evidencePath,
        "Campaign evidence",
      );
      await appendFile(
        evidencePath,
        `${formatCampaignEvidenceLine(recoveredTrailingEvidenceLine)}\n`,
        { encoding: "utf8", flag: "a" },
      );
    }
  }

  if (promoteGoalStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      goalPath,
      "Campaign goal contract",
    );
    await rename(goalStagePath, goalPath);
  } else {
    await rm(goalStagePath, { force: true }).catch(() => {});
  }

  if (promoteReconStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      reconPath,
      "Campaign recon artifact",
    );
    await rename(reconStagePath, reconPath);
  } else {
    await rm(reconStagePath, { force: true }).catch(() => {});
  }

  if (promoteCharterStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      charterPath,
      "Campaign charter strategy",
    );
    await rename(charterStagePath, charterPath);
  } else {
    await rm(charterStagePath, { force: true }).catch(() => {});
  }

  if (promoteUnitsStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      unitsPath,
      "Campaign work units",
    );
    await rename(unitsStagePath, unitsPath);
  } else {
    await rm(unitsStagePath, { force: true }).catch(() => {});
  }

  if (promoteReceiptsStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      receiptsPath,
      "Campaign receipts",
    );
    await rename(receiptsStagePath, receiptsPath);
  } else {
    await rm(receiptsStagePath, { force: true }).catch(() => {});
  }

  if (promoteIncidentsStage) {
    await assertRegularOrMissingTarget(
      sessionRoot,
      incidentsPath,
      "Campaign incidents",
    );
    await rename(incidentsStagePath, incidentsPath);
  } else {
    await rm(incidentsStagePath, { force: true }).catch(() => {});
  }

  await rm(txStagePath, { force: true }).catch(() => {});
}

function validateUnitsStateAgainstCampaignState(
  units: WorkUnitQueueState,
  state: CampaignState,
): { ok: true } | { ok: false; error: string } {
  if (state.charter === null) {
    return {
      ok: false,
      error: "Campaign work units cannot exist without a charter",
    };
  }
  if (
    units.bounds.recoverLimit !== state.charter.recoverLimit ||
    units.bounds.reopenLimit !== state.charter.reopenLimit
  ) {
    return {
      ok: false,
      error: "Campaign work units bounds do not match charter",
    };
  }
  if (units.units.length !== state.charter.queue.length) {
    return {
      ok: false,
      error: "Campaign work units length does not match charter queue",
    };
  }
  for (let i = 0; i < state.charter.queue.length; i++) {
    const qItem = state.charter.queue[i]!;
    const unit = units.units[i]!;
    if (
      unit.id !== qItem.id ||
      unit.skill !== (qItem.skill ?? null) ||
      unit.reconCitation !== qItem.reconCitation
    ) {
      return {
        ok: false,
        error: `Campaign work unit at ${i} does not match charter queue`,
      };
    }
  }
  const doneCount = units.units.filter(
    (u) => u.state === WorkUnitStates.done,
  ).length;
  if (doneCount !== state.completed) {
    return {
      ok: false,
      error: `Campaign work units done count (${doneCount}) does not match verified completed count (${state.completed})`,
    };
  }
  return { ok: true };
}

function parseAndVerifyUnitsSnapshot(
  snap: OptionalArtifactSnapshot,
  expectedSha256: string,
  finalState: CampaignState,
): { ok: true; unitsState: WorkUnitQueueState } | { ok: false; error: string } {
  if (!snap.exists || snap.nonRegular) {
    return {
      ok: false,
      error: "Campaign work units file is missing or invalid",
    };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(snap.raw) as unknown;
  } catch {
    return {
      ok: false,
      error: "Campaign work units failed verification: invalid JSON",
    };
  }
  const parsedUnits = parseWorkUnitQueueState(parsedJson);
  if (!parsedUnits) {
    return {
      ok: false,
      error: "Campaign work units failed verification: invalid work unit queue state",
    };
  }
  const actualSha = campaignSha256Hex(canonicalCampaignJson(parsedUnits));
  if (actualSha !== expectedSha256) {
    return {
      ok: false,
      error: "Campaign work units commitment mismatch",
    };
  }
  const stateCheck = validateUnitsStateAgainstCampaignState(
    parsedUnits,
    finalState,
  );
  if (!stateCheck.ok) {
    return stateCheck;
  }
  return { ok: true, unitsState: parsedUnits };
}

function verifyReceiptsSnapshot(
  snap: OptionalArtifactSnapshot,
  expectedTraceReceipts: readonly VerifyReceipt[],
): { ok: true; receipts: readonly VerifyReceipt[] } | { ok: false; error: string } {
  if (!snap.exists || snap.nonRegular) {
    return {
      ok: false,
      error: "Campaign receipts file is missing or invalid",
    };
  }
  const parsed = parseVerifyReceiptLines(snap.raw);
  if (!parsed.ok) {
    return {
      ok: false,
      error: `Campaign receipts failed verification: ${parsed.error}`,
    };
  }
  if (parsed.lines.length !== expectedTraceReceipts.length) {
    return {
      ok: false,
      error: `Campaign receipts count (${parsed.lines.length}) does not match verified trace (${expectedTraceReceipts.length})`,
    };
  }
  for (let i = 0; i < expectedTraceReceipts.length; i++) {
    const r = parsed.lines[i]!;
    const tr = expectedTraceReceipts[i]!;
    const matchesBase =
      r.schema === tr.schema &&
      r.unitId === tr.unitId &&
      r.command === tr.command &&
      r.outputSha256 === tr.outputSha256 &&
      r.exitCode === tr.exitCode;
    // D-043: verify full receipt structure matching `--campaign-replay-receipts`
    // (`packages/core/src/cli.ts`). Stored `replayed` status is a CLI record
    // only and never authoritative evidence.
    // One rule for both branches: the trace keeps the receipt as attested (an
    // honest replay upgrades only receipts.jsonl), so a trace receipt that is
    // not attested matches neither stored status.
    let matchesStatusAndReplay = false;
    if (tr.status === ReceiptStatuses.attested) {
      if (r.status === ReceiptStatuses.attested) {
        matchesStatusAndReplay =
          r.replayedExitCode === undefined &&
          r.replayedOutputSha256 === undefined;
      } else if (r.status === ReceiptStatuses.replayed) {
        matchesStatusAndReplay =
          typeof r.replayedExitCode === "number" &&
          Number.isSafeInteger(r.replayedExitCode) &&
          r.replayedExitCode >= 0 &&
          r.replayedExitCode === tr.exitCode &&
          typeof r.replayedOutputSha256 === "string" &&
          /^[0-9a-f]{64}$/.test(r.replayedOutputSha256) &&
          r.replayedOutputSha256 === tr.outputSha256;
      }
    }
    if (!matchesBase || !matchesStatusAndReplay) {
      return {
        ok: false,
        error: `Campaign receipt at ${i} does not match verified trace event`,
      };
    }
  }
  return { ok: true, receipts: parsed.lines };
}

function verifyBoundUnitsAndReceipts(
  lines: readonly PersistedCampaignTraceLine[],
  evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
  finalState: CampaignState,
  unitsSnap: OptionalArtifactSnapshot,
  receiptsSnap: OptionalArtifactSnapshot,
  unitsStageSnap: OptionalArtifactSnapshot,
  receiptsStageSnap: OptionalArtifactSnapshot,
):
  | {
      ok: true;
      unitsState: WorkUnitQueueState | null;
      receipts: readonly VerifyReceipt[];
      promoteUnitsStage: boolean;
      promoteReceiptsStage: boolean;
    }
  | { ok: false; error: string } {
  let latestTraceUnitsSha256: string | undefined;
  for (const line of lines) {
    const traceUnitsSha = getTraceEventUnitsSha256(line);
    if (traceUnitsSha !== undefined) {
      const evUnitsSha = evidenceLines?.[line.seq]?.unitsSha256;
      if (evUnitsSha !== traceUnitsSha) {
        return {
          ok: false,
          error: `Campaign work units commitment mismatch between trace and evidence at ${line.seq}`,
        };
      }
      latestTraceUnitsSha256 = traceUnitsSha;
    }
  }

  if (evidenceLines) {
    for (let i = 0; i < evidenceLines.length; i++) {
      const evUnitsSha = evidenceLines[i]!.unitsSha256;
      if (evUnitsSha !== undefined) {
        const line = lines[i];
        const traceUnitsSha = line ? getTraceEventUnitsSha256(line) : undefined;
        if (traceUnitsSha !== evUnitsSha) {
          return {
            ok: false,
            error: `Campaign work units commitment mismatch between evidence and trace at ${i}`,
          };
        }
      }
    }
  }

  const latestUnitsSha256 = latestTraceUnitsSha256;

  let unitsState: WorkUnitQueueState | null = null;
  let promoteUnitsStage = false;

  if (latestUnitsSha256 !== undefined) {
    if (!unitsSnap.exists) {
      if (unitsStageSnap.exists && !unitsStageSnap.nonRegular) {
        const staged = parseAndVerifyUnitsSnapshot(
          unitsStageSnap,
          latestUnitsSha256,
          finalState,
        );
        if (!staged.ok) {
          return {
            ok: false,
            error: "Campaign work units missing after initialization",
          };
        }
        unitsState = staged.unitsState;
        promoteUnitsStage = true;
      } else {
        return {
          ok: false,
          error: "Campaign work units missing after initialization",
        };
      }
    } else {
      const primary = parseAndVerifyUnitsSnapshot(
        unitsSnap,
        latestUnitsSha256,
        finalState,
      );
      if (primary.ok) {
        unitsState = primary.unitsState;
      } else if (unitsStageSnap.exists && !unitsStageSnap.nonRegular) {
        const staged = parseAndVerifyUnitsSnapshot(
          unitsStageSnap,
          latestUnitsSha256,
          finalState,
        );
        if (staged.ok) {
          unitsState = staged.unitsState;
          promoteUnitsStage = true;
        } else {
          return primary;
        }
      } else {
        return primary;
      }
    }
  } else if (unitsSnap.exists) {
    return {
      ok: false,
      error: "Campaign work units exist without trace commitment",
    };
  }

  const expectedTraceReceipts: VerifyReceipt[] = [];
  for (const line of lines) {
    if (
      line.entry.accepted === true &&
      line.event?.channel === "engine" &&
      line.event.op === EngineOps.verify &&
      line.event.receipt !== undefined
    ) {
      const parsedReceipt = parseVerifyReceipt(line.event.receipt);
      if (!parsedReceipt) {
        return {
          ok: false,
          error: `Malformed receipt in trace at ${line.seq}`,
        };
      }
      expectedTraceReceipts.push(parsedReceipt);
    }
  }

  let receipts: readonly VerifyReceipt[] = [];
  let promoteReceiptsStage = false;

  if (expectedTraceReceipts.length === 0) {
    if (receiptsSnap.exists) {
      if (receiptsSnap.nonRegular) {
        return {
          ok: false,
          error: "Campaign receipts must be a regular file",
        };
      }
      const parsed = parseVerifyReceiptLines(receiptsSnap.raw);
      if (!parsed.ok) {
        return {
          ok: false,
          error: `Campaign receipts failed verification: ${parsed.error}`,
        };
      }
      if (parsed.lines.length > 0) {
        return {
          ok: false,
          error: "Campaign receipts exist without verified trace events",
        };
      }
    }
  } else {
    if (!receiptsSnap.exists) {
      if (receiptsStageSnap.exists && !receiptsStageSnap.nonRegular) {
        const staged = verifyReceiptsSnapshot(
          receiptsStageSnap,
          expectedTraceReceipts,
        );
        if (!staged.ok) {
          return {
            ok: false,
            error: "Campaign receipts missing after verification",
          };
        }
        receipts = staged.receipts;
        promoteReceiptsStage = true;
      } else {
        return {
          ok: false,
          error: "Campaign receipts missing after verification",
        };
      }
    } else {
      const primary = verifyReceiptsSnapshot(
        receiptsSnap,
        expectedTraceReceipts,
      );
      if (primary.ok) {
        receipts = primary.receipts;
      } else if (receiptsStageSnap.exists && !receiptsStageSnap.nonRegular) {
        const staged = verifyReceiptsSnapshot(
          receiptsStageSnap,
          expectedTraceReceipts,
        );
        if (staged.ok) {
          receipts = staged.receipts;
          promoteReceiptsStage = true;
        } else {
          return primary;
        }
      } else {
        return primary;
      }
    }
  }

  return {
    ok: true,
    unitsState,
    receipts,
    promoteUnitsStage,
    promoteReceiptsStage,
  };
}

const INCIDENT_PACKET_REQUIRED_KEYS = [
  "workAffected",
  "whatWasAttempted",
  "whyProgressStopped",
  "branchesExplored",
  "evidence",
  "skillsConsulted",
  "whatIsRuledOut",
  "options",
  "reasonNeedsPerson",
  "questions",
  "whatHappensAfterAnswer",
] as const;

const INCIDENT_PACKET_ALLOWED_KEYS = new Set<string>([
  ...INCIDENT_PACKET_REQUIRED_KEYS,
  "humanLedSkills",
]);

const INCIDENT_OPTION_ALLOWED_KEYS = new Set<string>(["option", "tradeoff"]);

const INCIDENT_RECORD_KEYS = new Set<string>([
  "schema",
  "incidentId",
  "charterRevision",
  "status",
  "openedAtSeq",
  "packet",
  "incidentSha256",
  "shortDigest",
  "answeredAtSeq",
  "answer",
  "answerProvenance",
  "supersededAtSeq",
  "supersededByCharterRevision",
]);

const INCIDENT_PROVENANCE_KEYS = new Set<string>([
  "attribution",
  "operatorChannel",
  "multiplexed",
  "optIn",
]);

const INCIDENTS_STORE_KEYS = new Set<string>([
  "schema",
  "activeIncidentId",
  "incidents",
]);

function isNonBlankExactString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonEmptyExactStringArray(
  value: unknown,
  requireUnique = false,
): value is readonly string[] {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const desc = Object.getOwnPropertyDescriptor(value, String(i));
    if (
      !desc ||
      !Object.hasOwn(desc, "value") ||
      !desc.enumerable ||
      !isNonBlankExactString(desc.value)
    ) {
      return false;
    }
    if (requireUnique) {
      if (seen.has(desc.value)) return false;
      seen.add(desc.value);
    }
  }
  return Reflect.ownKeys(value).length === value.length + 1;
}

export function computeIncidentRecordSha256(record: {
  schema: typeof CAMPAIGN_SCHEMA_IDS.incident;
  incidentId: string;
  charterRevision: number;
  openedAtSeq: number;
  packet: PersistedIncidentPacket;
}): string {
  return campaignSha256Hex(
    canonicalCampaignJson({
      schema: record.schema,
      incidentId: record.incidentId,
      charterRevision: record.charterRevision,
      openedAtSeq: record.openedAtSeq,
      packet: record.packet,
    }),
  );
}

export function computeIncidentsStoreSha256(
  store: PersistedCampaignIncidentsStore,
): string {
  return campaignSha256Hex(canonicalCampaignJson(store));
}

export function parsePersistedIncidentPacket(
  value: unknown,
): PersistedIncidentPacket | null {
  if (!isPlainRecordObject(value)) {
    return null;
  }
  if (
    Reflect.ownKeys(value).some(
      (k) => typeof k !== "string" || !INCIDENT_PACKET_ALLOWED_KEYS.has(k),
    )
  ) {
    return null;
  }
  for (const key of INCIDENT_PACKET_REQUIRED_KEYS) {
    if (!Object.hasOwn(value, key)) {
      return null;
    }
  }
  if (
    !isNonEmptyExactStringArray(value.workAffected, true) ||
    !isNonBlankExactString(value.whatWasAttempted) ||
    !isNonBlankExactString(value.whyProgressStopped) ||
    !isNonEmptyExactStringArray(value.branchesExplored) ||
    !isNonEmptyExactStringArray(value.evidence) ||
    !isNonEmptyExactStringArray(value.skillsConsulted) ||
    !isNonEmptyExactStringArray(value.whatIsRuledOut) ||
    !isNonEmptyExactStringArray(value.questions) ||
    !isNonBlankExactString(value.whatHappensAfterAnswer) ||
    typeof value.reasonNeedsPerson !== "string" ||
    !INCIDENT_REASONS.includes(value.reasonNeedsPerson as IncidentReason)
  ) {
    return null;
  }
  if (!Array.isArray(value.options) || value.options.length < 2) {
    return null;
  }
  const options: PersistedIncidentOption[] = [];
  for (let i = 0; i < value.options.length; i++) {
    const desc = Object.getOwnPropertyDescriptor(value.options, String(i));
    if (!desc || !Object.hasOwn(desc, "value") || !desc.enumerable) {
      return null;
    }
    const opt = desc.value;
    if (!isPlainRecordObject(opt)) {
      return null;
    }
    if (
      Reflect.ownKeys(opt).some(
        (k) => typeof k !== "string" || !INCIDENT_OPTION_ALLOWED_KEYS.has(k),
      ) ||
      !isNonBlankExactString(opt.option) ||
      !isNonBlankExactString(opt.tradeoff)
    ) {
      return null;
    }
    options.push({ option: opt.option, tradeoff: opt.tradeoff });
  }
  if (Reflect.ownKeys(value.options).length !== value.options.length + 1) {
    return null;
  }

  let humanLedSkills: readonly string[] | undefined;
  if (Object.hasOwn(value, "humanLedSkills")) {
    if (!isNonEmptyExactStringArray(value.humanLedSkills, true)) {
      return null;
    }
    humanLedSkills = [...value.humanLedSkills];
  }

  return {
    workAffected: [...value.workAffected],
    whatWasAttempted: value.whatWasAttempted,
    whyProgressStopped: value.whyProgressStopped,
    branchesExplored: [...value.branchesExplored],
    evidence: [...value.evidence],
    skillsConsulted: [...value.skillsConsulted],
    whatIsRuledOut: [...value.whatIsRuledOut],
    options,
    reasonNeedsPerson: value.reasonNeedsPerson as IncidentReason,
    questions: [...value.questions],
    whatHappensAfterAnswer: value.whatHappensAfterAnswer,
    ...(humanLedSkills !== undefined ? { humanLedSkills } : {}),
  };
}

function parsePersistedConvergenceIncidentRecord(
  value: unknown,
): PersistedConvergenceIncidentRecord | null {
  if (!isPlainRecordObject(value)) {
    return null;
  }
  if (
    Reflect.ownKeys(value).some(
      (k) => typeof k !== "string" || !INCIDENT_RECORD_KEYS.has(k),
    ) ||
    Reflect.ownKeys(value).length !== INCIDENT_RECORD_KEYS.size
  ) {
    return null;
  }
  if (
    value.schema !== CAMPAIGN_SCHEMA_IDS.incident ||
    !isNonBlankExactString(value.incidentId) ||
    typeof value.charterRevision !== "number" ||
    !Number.isSafeInteger(value.charterRevision) ||
    value.charterRevision < 1 ||
    (value.status !== "open" &&
      value.status !== "answered" &&
      value.status !== "superseded-by-amendment") ||
    typeof value.openedAtSeq !== "number" ||
    !Number.isSafeInteger(value.openedAtSeq) ||
    value.openedAtSeq < 0 ||
    typeof value.incidentSha256 !== "string" ||
    !TX_STAGE_SHA256_RE.test(value.incidentSha256) ||
    typeof value.shortDigest !== "string"
  ) {
    return null;
  }
  const packet = parsePersistedIncidentPacket(value.packet);
  if (!packet) {
    return null;
  }
  const expectedSha = computeIncidentRecordSha256({
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    incidentId: value.incidentId,
    charterRevision: value.charterRevision,
    openedAtSeq: value.openedAtSeq,
    packet,
  });
  if (
    value.incidentSha256 !== expectedSha ||
    value.shortDigest !== expectedSha.slice(0, 12)
  ) {
    return null;
  }

  if (value.status === "open") {
    if (
      value.answeredAtSeq !== null ||
      value.answer !== null ||
      value.answerProvenance !== null ||
      value.supersededAtSeq !== null ||
      value.supersededByCharterRevision !== null
    ) {
      return null;
    }
    return {
      schema: CAMPAIGN_SCHEMA_IDS.incident,
      incidentId: value.incidentId,
      charterRevision: value.charterRevision,
      status: "open",
      openedAtSeq: value.openedAtSeq,
      packet,
      incidentSha256: value.incidentSha256,
      shortDigest: value.shortDigest,
      answeredAtSeq: null,
      answer: null,
      answerProvenance: null,
      supersededAtSeq: null,
      supersededByCharterRevision: null,
    };
  }

  if (value.status === "superseded-by-amendment") {
    if (
      value.answeredAtSeq !== null ||
      value.answer !== null ||
      value.answerProvenance !== null ||
      typeof value.supersededAtSeq !== "number" ||
      !Number.isSafeInteger(value.supersededAtSeq) ||
      value.supersededAtSeq <= value.openedAtSeq ||
      typeof value.supersededByCharterRevision !== "number" ||
      !Number.isSafeInteger(value.supersededByCharterRevision) ||
      value.supersededByCharterRevision < value.charterRevision
    ) {
      return null;
    }
    return {
      schema: CAMPAIGN_SCHEMA_IDS.incident,
      incidentId: value.incidentId,
      charterRevision: value.charterRevision,
      status: "superseded-by-amendment",
      openedAtSeq: value.openedAtSeq,
      packet,
      incidentSha256: value.incidentSha256,
      shortDigest: value.shortDigest,
      answeredAtSeq: null,
      answer: null,
      answerProvenance: null,
      supersededAtSeq: value.supersededAtSeq,
      supersededByCharterRevision: value.supersededByCharterRevision,
    };
  }

  if (
    value.supersededAtSeq !== null ||
    value.supersededByCharterRevision !== null ||
    typeof value.answeredAtSeq !== "number" ||
    !Number.isSafeInteger(value.answeredAtSeq) ||
    value.answeredAtSeq <= value.openedAtSeq ||
    !isNonBlankExactString(value.answer) ||
    !isPlainRecordObject(value.answerProvenance) ||
    Reflect.ownKeys(value.answerProvenance).some(
      (k) => typeof k !== "string" || !INCIDENT_PROVENANCE_KEYS.has(k),
    ) ||
    Reflect.ownKeys(value.answerProvenance).length !==
      INCIDENT_PROVENANCE_KEYS.size ||
    value.answerProvenance.attribution !== OPERATOR_ATTRIBUTION ||
    value.answerProvenance.operatorChannel !==
      OPERATOR_CHANNEL_MCP_ELICITATION ||
    typeof value.answerProvenance.multiplexed !== "boolean" ||
    typeof value.answerProvenance.optIn !== "boolean"
  ) {
    return null;
  }

  return {
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    incidentId: value.incidentId,
    charterRevision: value.charterRevision,
    status: "answered",
    openedAtSeq: value.openedAtSeq,
    packet,
    incidentSha256: value.incidentSha256,
    shortDigest: value.shortDigest,
    answeredAtSeq: value.answeredAtSeq,
    answer: value.answer,
    answerProvenance: {
      attribution: OPERATOR_ATTRIBUTION,
      operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
      multiplexed: value.answerProvenance.multiplexed,
      optIn: value.answerProvenance.optIn,
    },
    supersededAtSeq: null,
    supersededByCharterRevision: null,
  };
}

export function parsePersistedCampaignIncidentsStore(
  value: unknown,
): PersistedCampaignIncidentsStore | null {
  if (!isPlainRecordObject(value)) {
    return null;
  }
  if (
    Reflect.ownKeys(value).some(
      (k) => typeof k !== "string" || !INCIDENTS_STORE_KEYS.has(k),
    ) ||
    Reflect.ownKeys(value).length !== INCIDENTS_STORE_KEYS.size
  ) {
    return null;
  }
  if (
    value.schema !== CAMPAIGN_SCHEMA_IDS.incident ||
    !(
      value.activeIncidentId === null ||
      isNonBlankExactString(value.activeIncidentId)
    ) ||
    !Array.isArray(value.incidents)
  ) {
    return null;
  }
  if (Reflect.ownKeys(value.incidents).length !== value.incidents.length + 1) {
    return null;
  }
  const incidents: PersistedConvergenceIncidentRecord[] = [];
  const seenIds = new Set<string>();
  const openIds: string[] = [];
  for (let i = 0; i < value.incidents.length; i++) {
    const desc = Object.getOwnPropertyDescriptor(value.incidents, String(i));
    if (!desc || !Object.hasOwn(desc, "value") || !desc.enumerable) {
      return null;
    }
    const parsed = parsePersistedConvergenceIncidentRecord(desc.value);
    if (!parsed || seenIds.has(parsed.incidentId)) {
      return null;
    }
    seenIds.add(parsed.incidentId);
    if (parsed.status === "open") {
      openIds.push(parsed.incidentId);
    }
    incidents.push(parsed);
  }

  if (value.activeIncidentId !== null) {
    if (
      openIds.length !== 1 ||
      openIds[0] !== value.activeIncidentId
    ) {
      return null;
    }
  } else if (openIds.length !== 0) {
    return null;
  }

  return {
    schema: CAMPAIGN_SCHEMA_IDS.incident,
    activeIncidentId: value.activeIncidentId,
    incidents,
  };
}

function validateIncidentsStateAgainstCampaignState(
  incidentsStore: PersistedCampaignIncidentsStore,
  state: CampaignState,
  lines: readonly PersistedCampaignTraceLine[],
): { ok: true } | { ok: false; error: string } {
  if (state.charter === null) {
    return {
      ok: false,
      error: "Campaign incidents cannot exist without a charter",
    };
  }
  const queueIds = new Set(state.queue.map((q) => q.id));

  const traceIncidents: Array<{
    seq: number;
    incidentId: string;
    charterRevision: number;
  }> = [];
  const traceAnswersByIncidentId = new Map<
    string,
    {
      seq: number;
      answer: string;
      attribution: typeof OPERATOR_ATTRIBUTION;
      operatorChannel: typeof OPERATOR_CHANNEL_MCP_ELICITATION;
      multiplexed: boolean;
      optIn: boolean;
    }
  >();
  const traceSupersedesByIncidentId = new Map<
    string,
    {
      seq: number;
      charterRevision: number;
    }
  >();
  let expectedActiveFromAIncident: string | null = null;

  for (const line of lines) {
    if (line.entry.accepted !== true || !line.event) {
      continue;
    }
    if (
      line.event.channel === "agent" &&
      line.event.op === AgentOps.incident
    ) {
      traceIncidents.push({
        seq: line.seq,
        incidentId: line.event.incident.id,
        charterRevision: line.entry.charterRevision,
      });
      expectedActiveFromAIncident = line.event.incident.id;
    } else if (
      line.event.channel === "operator" &&
      line.event.op === OperatorVerbs.answer
    ) {
      const answerEv = line.event;
      if (traceIncidents.some((ti) => ti.incidentId === answerEv.incidentId)) {
        traceAnswersByIncidentId.set(answerEv.incidentId, {
          seq: line.seq,
          answer: answerEv.answer,
          attribution:
            answerEv.attribution ?? OPERATOR_ATTRIBUTION,
          operatorChannel:
            answerEv.operatorChannel ?? OPERATOR_CHANNEL_MCP_ELICITATION,
          multiplexed: answerEv.multiplexed ?? false,
          optIn: answerEv.optIn ?? false,
        });
      }
      if (expectedActiveFromAIncident === answerEv.incidentId) {
        expectedActiveFromAIncident = null;
      }
    } else if (
      line.event.channel === "operator" &&
      line.event.op === OperatorVerbs.amend
    ) {
      if (expectedActiveFromAIncident !== null) {
        traceSupersedesByIncidentId.set(expectedActiveFromAIncident, {
          seq: line.seq,
          charterRevision: line.event.charter.revision,
        });
        expectedActiveFromAIncident = null;
      }
    }
  }

  if (incidentsStore.incidents.length !== traceIncidents.length) {
    return {
      ok: false,
      error: `Campaign incidents count (${incidentsStore.incidents.length}) does not match verified trace (${traceIncidents.length})`,
    };
  }
  if (incidentsStore.activeIncidentId !== expectedActiveFromAIncident) {
    return {
      ok: false,
      error: "Campaign activeIncidentId does not match verified trace",
    };
  }
  if (
    expectedActiveFromAIncident !== null &&
    state.state === CampaignStates.convergence &&
    state.incident?.id !== expectedActiveFromAIncident
  ) {
    return {
      ok: false,
      error: "Campaign activeIncidentId does not match state.incident",
    };
  }

  for (let i = 0; i < traceIncidents.length; i++) {
    const tr = traceIncidents[i]!;
    const rec = incidentsStore.incidents[i]!;
    if (
      rec.incidentId !== tr.incidentId ||
      rec.openedAtSeq !== tr.seq ||
      rec.charterRevision !== tr.charterRevision
    ) {
      return {
        ok: false,
        error: `Campaign incident record at ${i} does not match verified trace`,
      };
    }
    if (!rec.packet.workAffected.every((unitId) => queueIds.has(unitId))) {
      return {
        ok: false,
        error: `Campaign incident ${rec.incidentId} references unknown work unit`,
      };
    }
    const trAnswer = traceAnswersByIncidentId.get(rec.incidentId);
    const trSupersede = traceSupersedesByIncidentId.get(rec.incidentId);
    if (trAnswer) {
      if (
        rec.status !== "answered" ||
        rec.answeredAtSeq !== trAnswer.seq ||
        rec.answer !== trAnswer.answer ||
        rec.answerProvenance?.attribution !== trAnswer.attribution ||
        rec.answerProvenance?.operatorChannel !== trAnswer.operatorChannel ||
        rec.answerProvenance?.multiplexed !== trAnswer.multiplexed ||
        rec.answerProvenance?.optIn !== trAnswer.optIn ||
        rec.supersededAtSeq !== null ||
        rec.supersededByCharterRevision !== null
      ) {
        return {
          ok: false,
          error: `Campaign incident answer for ${rec.incidentId} does not match verified trace`,
        };
      }
    } else if (trSupersede) {
      if (
        rec.status !== "superseded-by-amendment" ||
        rec.supersededAtSeq !== trSupersede.seq ||
        rec.supersededByCharterRevision !== trSupersede.charterRevision ||
        rec.answeredAtSeq !== null ||
        rec.answer !== null ||
        rec.answerProvenance !== null
      ) {
        return {
          ok: false,
          error: `Campaign incident amendment disposition for ${rec.incidentId} does not match verified trace`,
        };
      }
    } else if (rec.status !== "open") {
      return {
        ok: false,
        error: `Campaign incident ${rec.incidentId} is not open despite lacking verified trace resolution`,
      };
    }
  }

  return { ok: true };
}

function parseAndVerifyIncidentsSnapshot(
  snap: OptionalArtifactSnapshot,
  expectedSha256: string,
  state: CampaignState,
  lines: readonly PersistedCampaignTraceLine[],
):
  | { ok: true; incidentsState: PersistedCampaignIncidentsStore }
  | { ok: false; error: string } {
  if (!snap.exists || snap.nonRegular) {
    return {
      ok: false,
      error: "Campaign incidents file is missing or invalid",
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(snap.raw) as unknown;
  } catch {
    return { ok: false, error: "Campaign incidents JSON is malformed" };
  }
  const parsed = parsePersistedCampaignIncidentsStore(raw);
  if (!parsed) {
    return { ok: false, error: "Campaign incidents shape is invalid" };
  }
  const actualSha256 = campaignSha256Hex(canonicalCampaignJson(parsed));
  if (actualSha256 !== expectedSha256) {
    return {
      ok: false,
      error: "Campaign incidents commitment mismatch",
    };
  }
  const semantic = validateIncidentsStateAgainstCampaignState(
    parsed,
    state,
    lines,
  );
  if (!semantic.ok) {
    return semantic;
  }
  return { ok: true, incidentsState: parsed };
}

function verifyBoundIncidents(
  lines: readonly PersistedCampaignTraceLine[],
  evidenceLines: readonly PersistedCampaignEvidenceLine[] | undefined,
  finalState: CampaignState,
  incidentsSnap: OptionalArtifactSnapshot,
  incidentsStageSnap: OptionalArtifactSnapshot,
):
  | {
      ok: true;
      incidentsState: PersistedCampaignIncidentsStore | null;
      promoteIncidentsStage: boolean;
    }
  | { ok: false; error: string } {
  const boundAgentIncidentIds = new Set<string>();
  let activeBoundIncidentId: string | null = null;
  let latestTraceIncidentSha256: string | undefined;

  for (const line of lines) {
    const traceIncidentSha = getTraceEventIncidentSha256(line);
    if (
      line.entry.accepted === true &&
      line.event?.channel === "agent" &&
      line.event.op === AgentOps.incident
    ) {
      if (traceIncidentSha !== undefined) {
        boundAgentIncidentIds.add(line.event.incident.id);
        activeBoundIncidentId = line.event.incident.id;
      } else if (latestTraceIncidentSha256 !== undefined) {
        return {
          ok: false,
          error: `Campaign incident event at ${line.seq} is missing incidentSha256 commitment`,
        };
      }
    }
    const isAcceptedAnswerForBoundIncident =
      line.entry.accepted === true &&
      line.event?.channel === "operator" &&
      line.event.op === OperatorVerbs.answer &&
      boundAgentIncidentIds.has(line.event.incidentId);
    const isAcceptedAmendWhileBoundIncidentOpen =
      line.entry.accepted === true &&
      line.event?.channel === "operator" &&
      line.event.op === OperatorVerbs.amend &&
      activeBoundIncidentId !== null;

    if (
      (isAcceptedAnswerForBoundIncident || isAcceptedAmendWhileBoundIncidentOpen) &&
      traceIncidentSha === undefined
    ) {
      return {
        ok: false,
        error: `Campaign incident event at ${line.seq} is missing incidentSha256 commitment`,
      };
    }
    if (isAcceptedAnswerForBoundIncident && line.event?.channel === "operator" && line.event.op === OperatorVerbs.answer) {
      if (activeBoundIncidentId === line.event.incidentId) {
        activeBoundIncidentId = null;
      }
    } else if (isAcceptedAmendWhileBoundIncidentOpen) {
      activeBoundIncidentId = null;
    }

    if (traceIncidentSha !== undefined) {
      const evIncidentSha = evidenceLines?.[line.seq]?.incidentSha256;
      if (evIncidentSha !== traceIncidentSha) {
        return {
          ok: false,
          error: `Campaign incidents commitment mismatch between trace and evidence at ${line.seq}`,
        };
      }
      latestTraceIncidentSha256 = traceIncidentSha;
    }
  }

  if (evidenceLines) {
    for (let i = 0; i < evidenceLines.length; i++) {
      const evIncidentSha = evidenceLines[i]!.incidentSha256;
      const line = lines[i];
      if (evIncidentSha !== undefined) {
        const traceIncidentSha = line ? getTraceEventIncidentSha256(line) : undefined;
        if (traceIncidentSha !== evIncidentSha) {
          return {
            ok: false,
            error: `Campaign incidents commitment mismatch between evidence and trace at ${i}`,
          };
        }
      }
    }
  }

  let incidentsState: PersistedCampaignIncidentsStore | null = null;
  let promoteIncidentsStage = false;

  if (latestTraceIncidentSha256 !== undefined) {
    if (!incidentsSnap.exists) {
      if (incidentsStageSnap.exists && !incidentsStageSnap.nonRegular) {
        const staged = parseAndVerifyIncidentsSnapshot(
          incidentsStageSnap,
          latestTraceIncidentSha256,
          finalState,
          lines,
        );
        if (!staged.ok) {
          return staged;
        }
        incidentsState = staged.incidentsState;
        promoteIncidentsStage = true;
      } else {
        return {
          ok: false,
          error: "Campaign incidents file missing after verified incident event",
        };
      }
    } else {
      const primary = parseAndVerifyIncidentsSnapshot(
        incidentsSnap,
        latestTraceIncidentSha256,
        finalState,
        lines,
      );
      if (primary.ok) {
        incidentsState = primary.incidentsState;
      } else if (incidentsStageSnap.exists && !incidentsStageSnap.nonRegular) {
        const staged = parseAndVerifyIncidentsSnapshot(
          incidentsStageSnap,
          latestTraceIncidentSha256,
          finalState,
          lines,
        );
        if (staged.ok) {
          incidentsState = staged.incidentsState;
          promoteIncidentsStage = true;
        } else {
          return primary;
        }
      } else {
        return primary;
      }
    }
  } else if (incidentsSnap.exists) {
    return {
      ok: false,
      error: "Campaign incidents exist without a trace incident event",
    };
  }

  return {
    ok: true,
    incidentsState,
    promoteIncidentsStage,
  };
}

export function getCoveredUnitIdsForIncidentId(
  incidentId: string,
  traceLines: readonly PersistedCampaignTraceLine[],
  incidentsStore: PersistedCampaignIncidentsStore | null,
): string[] {
  const rec = incidentsStore?.incidents.find(
    (entry) => entry.incidentId === incidentId,
  );
  if (rec) {
    return [...rec.packet.workAffected];
  }
  const verifyUnits: string[] = [];
  for (const line of traceLines) {
    if (line.entry.accepted !== true || !line.event) {
      continue;
    }
    if (
      line.event.channel === "engine" &&
      line.event.op === EngineOps.verify &&
      line.event.convergenceIncident?.id === incidentId &&
      line.event.workUnit !== undefined
    ) {
      verifyUnits.push(line.event.workUnit);
    } else if (
      line.event.channel === "operator" &&
      line.event.op === OperatorVerbs.answer &&
      line.event.nextIncident?.id === incidentId &&
      line.event.nextIncidentWorkUnit !== undefined
    ) {
      verifyUnits.push(line.event.nextIncidentWorkUnit);
    }
  }
  return verifyUnits;
}

export function getActiveIncidentCoveredUnitIds(
  traceLines: readonly PersistedCampaignTraceLine[],
  activeIncident: ConvergenceIncident | null,
  incidentsStore: PersistedCampaignIncidentsStore | null,
): readonly string[] {
  if (!activeIncident) {
    return [];
  }
  return getCoveredUnitIdsForIncidentId(
    activeIncident.id,
    traceLines,
    incidentsStore,
  );
}

export function findQueuedConvergenceVerifyUnitIds(
  traceLines: readonly PersistedCampaignTraceLine[],
  queueState: WorkUnitQueueState | null,
  activeIncident: ConvergenceIncident | null,
  incidentsStore: PersistedCampaignIncidentsStore | null,
): readonly string[] {
  if (!queueState) {
    return [];
  }
  const activeCovered = new Set(
    getActiveIncidentCoveredUnitIds(traceLines, activeIncident, incidentsStore),
  );
  const sawFailedVerify = new Set<string>();
  const lastIsReportNeedsHuman = new Set<string>();

  for (const line of traceLines) {
    if (line.entry.accepted !== true || !line.event) {
      continue;
    }
    const ev = line.event;
    if (
      ev.channel === "operator" &&
      (ev.op === OperatorVerbs.decide || ev.op === OperatorVerbs.amend)
    ) {
      sawFailedVerify.clear();
      lastIsReportNeedsHuman.clear();
      continue;
    }
    if (ev.channel === "operator" && ev.op === OperatorVerbs.answer) {
      for (const uId of getCoveredUnitIdsForIncidentId(
        ev.incidentId,
        traceLines,
        incidentsStore,
      )) {
        sawFailedVerify.delete(uId);
        lastIsReportNeedsHuman.delete(uId);
      }
      continue;
    }
    if (
      ev.channel === "engine" &&
      ev.op === EngineOps.verify &&
      ev.workUnit !== undefined
    ) {
      if (ev.passed === false) {
        sawFailedVerify.add(ev.workUnit);
        lastIsReportNeedsHuman.delete(ev.workUnit);
      } else if (ev.passed === true && ev.closesUnit === true) {
        sawFailedVerify.delete(ev.workUnit);
        lastIsReportNeedsHuman.delete(ev.workUnit);
      }
      continue;
    }
    if (
      ev.channel === "agent" &&
      ev.op === AgentOps.report &&
      ev.workUnit !== undefined
    ) {
      if (ev.outcome === UnitReportOutcomes.needsHuman) {
        lastIsReportNeedsHuman.add(ev.workUnit);
      } else if (
        ev.outcome === UnitReportOutcomes.resume ||
        ev.outcome === UnitReportOutcomes.unblock
      ) {
        lastIsReportNeedsHuman.delete(ev.workUnit);
      }
    }
  }

  const queued: string[] = [];
  for (const unit of queueState.units) {
    if (
      unit.state === WorkUnitStates.needsHuman &&
      !activeCovered.has(unit.id) &&
      unit.recoverCount >= queueState.bounds.recoverLimit &&
      unit.reopenCount >= queueState.bounds.reopenLimit &&
      sawFailedVerify.has(unit.id) &&
      !lastIsReportNeedsHuman.has(unit.id) &&
      unit.humanReason === "Verification bounds exhausted"
    ) {
      queued.push(unit.id);
    }
  }
  return queued;
}

async function writeAtomicJsonArtifact(
  sessionRoot: string,
  campaignDir: string,
  targetPath: string,
  tmpPrefix: string,
  label: string,
  content: string,
): Promise<void> {
  await assertConfinedPath(sessionRoot, targetPath, label);
  const tmpPath = path.join(
    campaignDir,
    `${tmpPrefix}.tmp-${process.pid}-${randomUUID()}`,
  );
  let renamed = false;
  try {
    await writeFile(tmpPath, content, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    try {
      const targetStat = await lstat(targetPath);
      if (targetStat.isSymbolicLink() || !targetStat.isFile()) {
        throw new Error(`${label} must be a regular file: ${targetPath}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    await rename(tmpPath, targetPath);
    renamed = true;
  } finally {
    if (!renamed) {
      await rm(tmpPath, { force: true }).catch(() => {});
    }
  }
}

export type SessionManifestState =
  | Readonly<{ kind: "present"; id: string }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "unavailable"; reason: string }>;

/**
 * Read the session manifest id without ever throwing. `absent` means
 * `session.json` does not exist (ENOENT); anything else that stops a usable id
 * (unreadable, a symlink or non-file, malformed, no id, failed confinement) is
 * `unavailable`, with a person-readable reason.
 */
export async function readSessionManifestState(
  sessionRoot: string,
): Promise<SessionManifestState> {
  const manifestPath = path.join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE);
  try {
    const { raw } = await readBoundedCampaignFile(
      sessionRoot,
      manifestPath,
      "Session manifest",
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return {
        kind: "unavailable",
        reason: "the session manifest (session.json) is not valid JSON",
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        kind: "unavailable",
        reason: "the session manifest (session.json) is not a JSON object",
      };
    }
    const id = (parsed as Record<string, unknown>).id;
    if (typeof id !== "string" || id.trim().length === 0) {
      return {
        kind: "unavailable",
        reason: "the session manifest (session.json) has no session id",
      };
    }
    return { kind: "present", id };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "absent" };
    }
    if (error instanceof CampaignFileNonRegularError) {
      return {
        kind: "unavailable",
        reason: "the session manifest (session.json) is not a regular file",
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return {
      kind: "unavailable",
      reason: `the session manifest (session.json) could not be read: ${detail}`,
    };
  }
}

export class SessionManifestUnavailableError extends Error {
  readonly code = "session-manifest-unavailable";
  constructor(reason: string) {
    super(`Campaign open refused: ${reason}.`);
    this.name = "SessionManifestUnavailableError";
  }
}

/**
 * Write the session binding only when it is missing, and never throw: a binding
 * failure leaves the campaign unbound (replay then refuses and says why), it does
 * not corrupt the store.
 */
async function ensureCampaignSessionBindingBestEffort(
  sessionRoot: string,
  campaignDir: string,
  seq0Line: PersistedCampaignTraceLine,
): Promise<boolean> {
  try {
    const bindingPath = path.join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE);
    try {
      await lstat(bindingPath);
      return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    await writeCampaignSessionBindingIfPresent(sessionRoot, campaignDir, seq0Line);
    return true;
  } catch {
    return false;
  }
}

async function writeCampaignSessionBindingIfPresent(
  sessionRoot: string,
  campaignDir: string,
  seq0Line: PersistedCampaignTraceLine,
): Promise<void> {
  await assertCampaignSessionRoot(sessionRoot);
  const expectedCampaignDir = path.join(sessionRoot, CAMPAIGN_DIR_NAME);
  if (path.resolve(campaignDir) !== path.resolve(expectedCampaignDir)) {
    throw new Error(
      `Campaign directory ${campaignDir} does not match ${expectedCampaignDir}.`,
    );
  }
  await assertConfinedPath(sessionRoot, campaignDir, "Campaign directory");
  const manifestPath = path.join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE);
  let rawManifest: string;
  try {
    rawManifest = (
      await readBoundedCampaignFile(
        sessionRoot,
        manifestPath,
        "Session manifest",
      )
    ).raw;
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code === "ENOENT" ||
      error instanceof CampaignFileNonRegularError
    ) {
      return;
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawManifest) as unknown;
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return;
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.id !== "string" || obj.id.trim().length === 0) {
    return;
  }
  // Only a campaign whose `open` recorded this very session id is ever bound.
  const event0 = seq0Line.event;
  if (
    event0 === null ||
    event0.channel !== "agent" ||
    event0.op !== AgentOps.open ||
    event0.sessionId !== obj.id
  ) {
    return;
  }
  const harnessSessionId =
    typeof obj.harnessSessionId === "string" &&
    obj.harnessSessionId.trim().length > 0
      ? obj.harnessSessionId.trim()
      : undefined;

  const binding: CampaignSessionBinding = {
    schema: CAMPAIGN_SESSION_BINDING_SCHEMA,
    sessionId: obj.id,
    ...(harnessSessionId !== undefined ? { harnessSessionId } : {}),
    traceSeq0Sha256: computeCampaignTraceSeq0Sha256(seq0Line),
  };

  await writeAtomicJsonArtifact(
    sessionRoot,
    campaignDir,
    path.join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE),
    `.${CAMPAIGN_SESSION_BINDING_FILE}`,
    "Campaign session binding",
    `${JSON.stringify(binding, null, 2)}\n`,
  );
}
