import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  AgentOps,
  UnitReportOutcomes,
  campaignSha256Hex,
  type PersistedCampaignTraceLine,
} from "skill-zero";

import { SUMMON_LOG_FILE } from "../summon/log.js";
import { assertConfinedPath } from "../summon/session.js";
import { CAMPAIGN_DIR_NAME, type CampaignStore, type PersistedReconArtifactStore } from "./store.js";

export const CAMPAIGN_RETRIEVAL_LEDGER_FILE = "retrieval-ledger.json";
const MAX_SUMMON_LOG_BYTES = 16 * 1024 * 1024;
const MAX_LEDGER_BYTES = 4 * 1024 * 1024;

export type CampaignRetrievalClaim = Readonly<{
  lineIndex: number;
  lineSha256: string;
  unitId: string;
  reportSeq: number;
}>;

export type CampaignRetrievalLedger = Readonly<{
  version: 1;
  baselineLineCount: number;
  reconLineIndices: readonly number[];
  claims: readonly CampaignRetrievalClaim[];
}>;

export type SummonLogLineRecord = Readonly<{
  lineIndex: number;
  rawLine: string;
  lineSha256: string;
  hasRefusal: boolean;
}>;

export type VerifiedRetrievalRefusalEvidence = Readonly<{
  refusedReconIds: ReadonlySet<string>;
  corroboratedReportSeqs: ReadonlySet<number>;
}>;

export const EMPTY_VERIFIED_RETRIEVAL_REFUSALS: VerifiedRetrievalRefusalEvidence = Object.freeze({
  refusedReconIds: new Set<string>(),
  corroboratedReportSeqs: new Set<number>(),
});

const EMPTY_LEDGER: CampaignRetrievalLedger = Object.freeze({
  version: 1,
  baselineLineCount: 0,
  reconLineIndices: Object.freeze([]),
  claims: Object.freeze([]),
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function assertConfinedRegularFile(
  rootDir: string,
  targetPath: string,
  label: string,
  maxBytes: number,
): Promise<boolean> {
  const rootResolved = path.resolve(rootDir);
  await assertConfinedPath(rootResolved, targetPath, label);
  let stat;
  try {
    stat = await lstat(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`${label} must be a regular file: ${targetPath}`);
  }
  if (stat.size > maxBytes) {
    throw new Error(`${label} exceeds size limit (${stat.size} > ${maxBytes} bytes).`);
  }
  return true;
}

export function extractRefusedReconIds(
  reconArtifact: PersistedReconArtifactStore | Readonly<Record<string, unknown>> | null | undefined,
): ReadonlySet<string> {
  const refusedIds = new Set<string>();
  if (!reconArtifact || !isPlainObject(reconArtifact) || !isPlainObject(reconArtifact.records)) {
    return refusedIds;
  }
  for (const [reconId, rawRecord] of Object.entries(reconArtifact.records)) {
    if (!isPlainObject(rawRecord) || !Array.isArray(rawRecord.gaps)) {
      continue;
    }
    if (
      rawRecord.gaps.some(
        (gap) =>
          isPlainObject(gap) &&
          (gap.refused === true || gap.status === "no-match" || gap.status === "refused"),
      )
    ) {
      refusedIds.add(reconId);
    }
  }
  return refusedIds;
}

export async function readSummonLogRecords(
  sessionRoot: string,
): Promise<readonly SummonLogLineRecord[]> {
  const rootResolved = path.resolve(sessionRoot);
  const logPath = path.join(rootResolved, SUMMON_LOG_FILE);
  const exists = await assertConfinedRegularFile(
    rootResolved,
    logPath,
    "Summon log",
    MAX_SUMMON_LOG_BYTES,
  );
  if (!exists) {
    return [];
  }
  const rawText = await readFile(logPath, "utf8");
  const lines = rawText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const records: SummonLogLineRecord[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex]!;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      parsed = null;
    }
    const hasRefusal =
      isPlainObject(parsed) &&
      typeof parsed.noMatch === "string" &&
      parsed.noMatch.trim().length > 0;
    records.push(
      Object.freeze({
        lineIndex,
        rawLine,
        lineSha256: campaignSha256Hex(rawLine),
        hasRefusal,
      }),
    );
  }
  return records;
}

export async function countSummonLogLines(sessionRoot: string): Promise<number> {
  const records = await readSummonLogRecords(sessionRoot);
  return records.length;
}

function parseRetrievalLedger(raw: unknown): CampaignRetrievalLedger {
  if (!isPlainObject(raw)) {
    throw new Error("Campaign retrieval ledger must be a JSON object.");
  }
  const keys = Object.keys(raw);
  for (const key of keys) {
    if (
      key !== "version" &&
      key !== "baselineLineCount" &&
      key !== "reconLineIndices" &&
      key !== "claims"
    ) {
      throw new Error(`Unknown key "${key}" in campaign retrieval ledger.`);
    }
  }
  if (raw.version !== 1) {
    throw new Error(`Unsupported retrieval ledger version: ${String(raw.version)}.`);
  }
  if (!isNonNegativeSafeInt(raw.baselineLineCount)) {
    throw new Error("Campaign retrieval ledger baselineLineCount must be a non-negative integer.");
  }
  if (!Array.isArray(raw.reconLineIndices) || !raw.reconLineIndices.every(isNonNegativeSafeInt)) {
    throw new Error("Campaign retrieval ledger reconLineIndices must be an array of integers.");
  }
  if (!Array.isArray(raw.claims)) {
    throw new Error("Campaign retrieval ledger claims must be an array.");
  }
  const claims: CampaignRetrievalClaim[] = [];
  for (const item of raw.claims) {
    if (!isPlainObject(item)) {
      throw new Error("Campaign retrieval ledger claim must be an object.");
    }
    for (const key of Object.keys(item)) {
      if (key !== "lineIndex" && key !== "lineSha256" && key !== "unitId" && key !== "reportSeq") {
        throw new Error(`Unknown key "${key}" in campaign retrieval claim.`);
      }
    }
    if (
      !isNonNegativeSafeInt(item.lineIndex) ||
      typeof item.lineSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.lineSha256) ||
      typeof item.unitId !== "string" ||
      item.unitId.trim().length === 0 ||
      !isNonNegativeSafeInt(item.reportSeq)
    ) {
      throw new Error("Campaign retrieval ledger claim has invalid fields.");
    }
    claims.push(
      Object.freeze({
        lineIndex: item.lineIndex,
        lineSha256: item.lineSha256,
        unitId: item.unitId,
        reportSeq: item.reportSeq,
      }),
    );
  }
  return Object.freeze({
    version: 1,
    baselineLineCount: raw.baselineLineCount,
    reconLineIndices: Object.freeze([...new Set(raw.reconLineIndices)].sort((a, b) => a - b)),
    claims: Object.freeze(claims),
  });
}

export async function loadRetrievalLedger(sessionRoot: string): Promise<CampaignRetrievalLedger> {
  const rootResolved = path.resolve(sessionRoot);
  const campaignDir = path.join(rootResolved, CAMPAIGN_DIR_NAME);
  const ledgerPath = path.join(campaignDir, CAMPAIGN_RETRIEVAL_LEDGER_FILE);
  const exists = await assertConfinedRegularFile(
    rootResolved,
    ledgerPath,
    "Campaign retrieval ledger",
    MAX_LEDGER_BYTES,
  );
  if (!exists) {
    return EMPTY_LEDGER;
  }
  const rawText = await readFile(ledgerPath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Campaign retrieval ledger is corrupt: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return parseRetrievalLedger(parsed);
}

async function writeRetrievalLedger(
  sessionRoot: string,
  ledger: CampaignRetrievalLedger,
): Promise<void> {
  const rootResolved = path.resolve(sessionRoot);
  const campaignDir = path.join(rootResolved, CAMPAIGN_DIR_NAME);
  const ledgerPath = path.join(campaignDir, CAMPAIGN_RETRIEVAL_LEDGER_FILE);
  const tmpPath = path.join(
    campaignDir,
    `.${CAMPAIGN_RETRIEVAL_LEDGER_FILE}.tmp-${process.pid}-${randomUUID()}`,
  );
  await assertConfinedPath(rootResolved, campaignDir, "Campaign directory");
  await mkdir(campaignDir, { recursive: true });
  await assertConfinedPath(rootResolved, ledgerPath, "Campaign retrieval ledger");
  await assertConfinedPath(rootResolved, tmpPath, "Campaign retrieval ledger staging file");
  const normalized = parseRetrievalLedger(ledger);
  try {
    await writeFile(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
    await rename(tmpPath, ledgerPath);
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * Advances the summon-log refusal baseline past all pre-existing entries on
 * operator approval, charter amendment, or incident resolution so old log
 * entries cannot satisfy subsequent incident preparation gates.
 */
export async function advanceRetrievalBaseline(
  sessionRoot: string,
  options: {
    resetAllClaims?: boolean;
    resetUnitIds?: Iterable<string>;
  } = {},
): Promise<void> {
  const [ledger, summonRecords] = await Promise.all([
    loadRetrievalLedger(sessionRoot),
    readSummonLogRecords(sessionRoot),
  ]);
  const nextBaseline = Math.max(ledger.baselineLineCount, summonRecords.length);
  const reconLineIndices = ledger.reconLineIndices.filter((idx) => idx >= nextBaseline);
  let claims = ledger.claims;
  if (options.resetAllClaims) {
    claims = [];
  } else if (options.resetUnitIds) {
    const resetSet = new Set(options.resetUnitIds);
    claims = claims.filter((claim) => !resetSet.has(claim.unitId));
  }
  await writeRetrievalLedger(sessionRoot, {
    version: 1,
    baselineLineCount: nextBaseline,
    reconLineIndices,
    claims,
  });
}

/**
 * Records summon-log line indices emitted internally by unit-scoped `executeRecon`
 * calls so they are bound exclusively through the hash-verified `recon.json` record
 * and cannot be claimed independently by a different work unit.
 */
export async function recordReconSummonLogLines(
  sessionRoot: string,
  fromLineIndex: number,
  toLineIndexExclusive: number,
): Promise<void> {
  if (toLineIndexExclusive <= fromLineIndex) {
    return;
  }
  const ledger = await loadRetrievalLedger(sessionRoot);
  const indexSet = new Set(ledger.reconLineIndices);
  for (let idx = fromLineIndex; idx < toLineIndexExclusive; idx++) {
    if (idx >= ledger.baselineLineCount) {
      indexSet.add(idx);
    }
  }
  await writeRetrievalLedger(sessionRoot, {
    version: 1,
    baselineLineCount: ledger.baselineLineCount,
    reconLineIndices: [...indexSet].sort((a, b) => a - b),
    claims: ledger.claims,
  });
}

function isCommittedClaim(
  claim: CampaignRetrievalClaim,
  traceLines: readonly PersistedCampaignTraceLine[],
): boolean {
  return traceLines.some(
    (line) =>
      line.seq === claim.reportSeq &&
      line.entry.accepted === true &&
      line.event?.channel === "agent" &&
      line.event.op === AgentOps.report &&
      line.event.workUnit === claim.unitId &&
      line.event.outcome === UnitReportOutcomes.retrievalRefusal,
  );
}

/**
 * Claims at most one unclaimed server-observed `summon-log.jsonl` refusal entry
 * on behalf of `unitId` at trace sequence `reportSeq`.
 */
export async function claimSummonLogRefusal(
  sessionRoot: string,
  unitId: string,
  reportSeq: number,
  traceLines: readonly PersistedCampaignTraceLine[],
): Promise<Readonly<{ claimed: boolean; lineIndex?: number; lineSha256?: string }>> {
  const [ledger, summonRecords] = await Promise.all([
    loadRetrievalLedger(sessionRoot),
    readSummonLogRecords(sessionRoot),
  ]);

  const reconSet = new Set(ledger.reconLineIndices);
  const unavailableIndices = new Set<number>(ledger.reconLineIndices);
  let retryableClaim: CampaignRetrievalClaim | undefined;

  for (const claim of ledger.claims) {
    const committed = isCommittedClaim(claim, traceLines);
    if (!committed && claim.unitId === unitId && retryableClaim === undefined) {
      retryableClaim = claim;
      continue;
    }
    unavailableIndices.add(claim.lineIndex);
  }

  if (retryableClaim !== undefined) {
    const record = summonRecords[retryableClaim.lineIndex];
    if (
      record &&
      record.lineIndex >= ledger.baselineLineCount &&
      record.hasRefusal &&
      record.lineSha256 === retryableClaim.lineSha256 &&
      !reconSet.has(record.lineIndex)
    ) {
      const updatedClaims = ledger.claims.map((claim) =>
        claim === retryableClaim
          ? Object.freeze({ ...claim, reportSeq })
          : claim,
      );
      await writeRetrievalLedger(sessionRoot, {
        version: 1,
        baselineLineCount: ledger.baselineLineCount,
        reconLineIndices: ledger.reconLineIndices,
        claims: updatedClaims,
      });
      return Object.freeze({
        claimed: true,
        lineIndex: record.lineIndex,
        lineSha256: record.lineSha256,
      });
    }
  }

  const candidate = summonRecords.find(
    (record) =>
      record.lineIndex >= ledger.baselineLineCount &&
      record.hasRefusal &&
      !unavailableIndices.has(record.lineIndex),
  );
  if (!candidate) {
    return Object.freeze({ claimed: false });
  }

  const nextClaims = [
    ...ledger.claims.filter((claim) => claim !== retryableClaim),
    Object.freeze({
      lineIndex: candidate.lineIndex,
      lineSha256: candidate.lineSha256,
      unitId,
      reportSeq,
    }),
  ];
  await writeRetrievalLedger(sessionRoot, {
    version: 1,
    baselineLineCount: ledger.baselineLineCount,
    reconLineIndices: ledger.reconLineIndices,
    claims: nextClaims,
  });
  return Object.freeze({
    claimed: true,
    lineIndex: candidate.lineIndex,
    lineSha256: candidate.lineSha256,
  });
}

/**
 * Computes the server-verified retrieval refusal evidence used by `incident`
 * preparation checks: both refused hash-bound `recon.json` records and
 * `A.report(outcome: "retrieval-refusal")` events cryptographically pinned to a
 * real refusal line in `summon-log.jsonl`.
 */
export async function buildVerifiedRetrievalRefusalEvidence(
  store: CampaignStore,
): Promise<VerifiedRetrievalRefusalEvidence> {
  const [reconArtifact, ledger, summonRecords] = await Promise.all([
    store.loadReconArtifact(),
    loadRetrievalLedger(store.sessionRoot),
    readSummonLogRecords(store.sessionRoot),
  ]);
  const refusedReconIds = extractRefusedReconIds(reconArtifact);
  const corroboratedReportSeqs = new Set<number>();

  for (const claim of ledger.claims) {
    const record = summonRecords[claim.lineIndex];
    if (!record || !record.hasRefusal || record.lineSha256 !== claim.lineSha256) {
      continue;
    }
    if (isCommittedClaim(claim, store.traceLines)) {
      corroboratedReportSeqs.add(claim.reportSeq);
    }
  }

  return Object.freeze({
    refusedReconIds,
    corroboratedReportSeqs,
  });
}
