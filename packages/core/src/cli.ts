// skill-zero CLI (working name — OPEN item 8; flag vocabulary provisional
// pending N4/N5). See README for the full surface.

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { compile, DEFAULT_CLAUDE_MECHANISM, HARNESSES, LEVEL_ALIASES, MECHANISMS, POSTURE_ALIASES, POSTURES, SUMMON_ONLY_LEVELS, floorOf, type CompileInput, type Harness, type Mechanism, type Posture } from "./compile.js";
import { exec, harnessVersion } from "./exec.js";
import { assembleRecord, type RecordOpts } from "./record.js";
import { resolveSkill, type ResolvedSkill } from "./skills.js";
import { contentSha256 } from "./vendor/census-pure.js";
import { applyAdvisory, claudeHaikuRunner, stampTranscript, validateUltraStamp } from "./ultra-stamp/index.js";
import {
  assembleRuntimeObservation,
  newSessionPseudonym,
  serializeRuntimeObservation,
  validateRuntimeObservation,
  type AvailableTokenUsage,
} from "./telemetry.js";
import type { Arm } from "./vendor/ledger-record.js";
import {
  DEFAULT_STEERING_POLICY,
  createOperatorEvent,
  initialSteeringState,
  parseOperatorCommand,
  parseSteeringPolicy,
  parseSteeringState,
  stepSteering,
  verifySteeringRecord,
} from "./steering.js";
import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CampaignStates,
  DecisionActions,
  EngineOps,
  OperatorVerbs,
  ReceiptStatuses,
  campaignSha256Hex,
  canonicalCampaignJson,
  computeOutputDigest,
  explainCampaignTransition,
  formatVerifyReceiptLine,
  isCharterNamedVerifyCommand,
  parseCampaignEvidenceLines,
  parseCampaignTraceInput,
  parseVerifyReceipt,
  parseVerifyReceiptLines,
  serializeCampaignRecord,
  upgradeReceiptOnReplay,
  verifyCampaignRecord,
  verifyCampaignTraceLines,
  type CampaignCharter,
  type CampaignOperatorCommand,
  type CampaignTraceRecord,
  type EngineCommand,
  type VerifyReceipt,
} from "./campaign/index.js";

interface CliArgs {
  posture: Posture;
  harness: Harness;
  mechanism?: Mechanism;
  skillPaths: string[];
  doorPluginDir?: string;
  print: boolean;
  prompt?: string;
  model?: string;
  effort?: string;
  keepTemp: boolean;
  passthrough: string[];
  record?: RecordOpts;
  telemetry?: {
    out: string;
    taskFamily?: string;
    invokedSkillIds: string[];
    modelVersion?: string;
    retryCount?: number;
    recoveryObserved?: boolean;
    churnCount?: number;
  };
  telemetryValidate?: string;
  ultraStamp?: { file: string; saltEnv: string; skills: string[]; out?: string; advisory?: { runner: string; maxChars?: number; timeoutMs?: number; only: string[] } };
  ultraStampValidate?: string;
  steeringEvent?: string;
  steeringState?: string;
  steeringPolicy?: string;
  steeringVerify?: string;
  campaignVerify?: string;
  campaignExplain?: string;
  campaignReplayReceipts?: string;
}

export function parseArgs(argv: string[]): CliArgs {
  let posture: Posture | undefined;
  let level: string | undefined;
  let harness: Harness = "claude";
  let mechanism: Mechanism | undefined;
  const skillPaths: string[] = [];
  let doorPluginDir: string | undefined;
  let print = false;
  let prompt: string | undefined;
  let model: string | undefined;
  let effort: string | undefined;
  let keepTemp = false;
  const passthrough: string[] = [];
  let record = false;
  let benchmarkId: string | undefined;
  let task: string | undefined;
  let arm: Arm = "heaven";
  let repeat = 0;
  let endpointRegex: string | undefined;
  let recordOut: string | undefined;
  let note: string | undefined;
  let telemetryOut: string | undefined;
  let telemetryTaskFamily: string | undefined;
  const telemetryInvokedSkillIds: string[] = [];
  let telemetryModelVersion: string | undefined;
  let telemetryRetryCount: number | undefined;
  let telemetryRecoveryObserved: boolean | undefined;
  let telemetryChurnCount: number | undefined;
  let telemetryValidate: string | undefined;
  let ultraStampFile: string | undefined;
  let ultraStampSaltEnv: string | undefined;
  let ultraStampOut: string | undefined;
  let ultraStampValidate: string | undefined;
  const ultraStampSkills: string[] = [];
  let advisoryOn = false;
  let advisoryRunner: string | undefined;
  let advisoryMaxChars: number | undefined;
  let advisoryTimeoutMs: number | undefined;
  const advisorySkills: string[] = [];
  let steeringEvent: string | undefined;
  let steeringState: string | undefined;
  let steeringPolicy: string | undefined;
  let steeringVerify: string | undefined;
  let campaignVerify: string | undefined;
  let campaignExplain: string | undefined;
  let campaignReplayReceipts: string | undefined;
  const suppliedFlags = new Set<string>();

  const need = (flag: string, i: number): string => {
    const v = argv[i];
    if (v === undefined) throw new Error(`${flag} requires a value`);
    return v;
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    suppliedFlags.add(a);
    if (a === "--") { passthrough.push(...argv.slice(i + 1)); break; }
    else if (a === "--posture") {
      const raw = need(a, ++i);
      // "benchmark-floor" is the unambiguous spelling of the doorless floor;
      // "floor" remains its canonical value (V5-5 floor split).
      const v = POSTURE_ALIASES[raw] ?? raw;
      if (!POSTURES.includes(v as Posture)) {
        throw new Error(`--posture must be one of ${POSTURES.join("|")} (alias: benchmark-floor = floor)`);
      }
      posture = v as Posture;
    } else if (a === "--door-plugin-dir") doorPluginDir = need(a, ++i);
    else if (a === "--level") level = need(a, ++i);
    else if (a === "--harness") {
      const v = need(a, ++i);
      if (!HARNESSES.includes(v as Harness)) throw new Error(`--harness must be one of ${HARNESSES.join("|")}`);
      harness = v as Harness;
    } else if (a === "--mechanism") {
      const v = need(a, ++i);
      if (!MECHANISMS.includes(v as Mechanism)) throw new Error(`--mechanism must be one of ${MECHANISMS.join("|")}`);
      mechanism = v as Mechanism;
    } else if (a === "--skill") skillPaths.push(need(a, ++i));
    else if (a === "--print") print = true;
    else if (a === "-p") prompt = need(a, ++i);
    else if (a === "--model") model = need(a, ++i);
    else if (a === "--effort") effort = need(a, ++i);
    else if (a === "--keep-temp") keepTemp = true;
    else if (a === "--record") record = true;
    else if (a === "--benchmark-id") benchmarkId = need(a, ++i);
    else if (a === "--task") task = need(a, ++i);
    else if (a === "--arm") {
      const v = need(a, ++i);
      if (v !== "heaven" && v !== "placebo") throw new Error("--arm must be heaven or placebo");
      arm = v;
    } else if (a === "--repeat") repeat = Number(need(a, ++i));
    else if (a === "--endpoint-regex") endpointRegex = need(a, ++i);
    else if (a === "--record-out") recordOut = need(a, ++i);
    else if (a === "--note") note = need(a, ++i);
    else if (a === "--telemetry-out") telemetryOut = need(a, ++i);
    else if (a === "--telemetry-task-family") telemetryTaskFamily = need(a, ++i);
    else if (a === "--telemetry-invoked-skill") telemetryInvokedSkillIds.push(need(a, ++i));
    else if (a === "--telemetry-model-version") telemetryModelVersion = need(a, ++i);
    else if (a === "--telemetry-retry-count") telemetryRetryCount = Number(need(a, ++i));
    else if (a === "--telemetry-recovery") {
      const value = need(a, ++i);
      if (value !== "observed" && value !== "not-observed") {
        throw new Error("--telemetry-recovery must be observed or not-observed");
      }
      telemetryRecoveryObserved = value === "observed";
    } else if (a === "--telemetry-churn-count") telemetryChurnCount = Number(need(a, ++i));
    else if (a === "--telemetry-validate") telemetryValidate = need(a, ++i);
    else if (a === "--ultra-stamp") ultraStampFile = need(a, ++i);
    else if (a === "--ultra-stamp-salt-env") ultraStampSaltEnv = need(a, ++i);
    else if (a === "--ultra-stamp-skill") ultraStampSkills.push(need(a, ++i));
    else if (a === "--ultra-stamp-out") ultraStampOut = need(a, ++i);
    else if (a === "--ultra-stamp-validate") ultraStampValidate = need(a, ++i);
    else if (a === "--advisory") advisoryOn = true;
    else if (a === "--advisory-runner") advisoryRunner = need(a, ++i);
    else if (a === "--advisory-max-chars") advisoryMaxChars = Number(need(a, ++i));
    else if (a === "--advisory-timeout-ms") advisoryTimeoutMs = Number(need(a, ++i));
    else if (a === "--advisory-skill") advisorySkills.push(need(a, ++i));
    else if (a === "--steering-event" || a === "--steer-event") steeringEvent = need(a, ++i);
    else if (a === "--steering-state") steeringState = need(a, ++i);
    else if (a === "--steering-policy") steeringPolicy = need(a, ++i);
    else if (a === "--steering-verify") steeringVerify = need(a, ++i);
    else if (a === "--campaign-verify") campaignVerify = need(a, ++i);
    else if (a === "--campaign-explain") campaignExplain = need(a, ++i);
    else if (a === "--campaign-replay-receipts") campaignReplayReceipts = need(a, ++i);
    else throw new Error(`unknown arg: ${a}`);
  }

  const ultraFlags = new Set(["--ultra-stamp", "--ultra-stamp-salt-env", "--ultra-stamp-skill", "--ultra-stamp-out", "--ultra-stamp-validate", "--advisory", "--advisory-runner", "--advisory-max-chars", "--advisory-timeout-ms", "--advisory-skill"]);
  if ([...suppliedFlags].some((f) => ultraFlags.has(f))) {
    if ([...suppliedFlags].some((f) => !ultraFlags.has(f))) throw new Error("ultra-stamp flags are standalone and cannot be combined with launch, record, telemetry, or steering flags");
    if (ultraStampValidate !== undefined && ultraStampFile !== undefined) throw new Error("--ultra-stamp-validate cannot be combined with --ultra-stamp");
    const advisoryFlags = ["--advisory-runner", "--advisory-max-chars", "--advisory-timeout-ms", "--advisory-skill"];
    if (!advisoryOn && advisoryFlags.some((f) => suppliedFlags.has(f))) throw new Error("--advisory-* options require --advisory");
    if (advisoryOn && ultraStampFile === undefined) throw new Error("--advisory requires --ultra-stamp");
    if (advisoryOn && advisoryRunner !== "claude-haiku") throw new Error("--advisory requires an explicit --advisory-runner claude-haiku (the only built-in runner; it makes a model call)");
    for (const [n, v] of [["--advisory-max-chars", advisoryMaxChars], ["--advisory-timeout-ms", advisoryTimeoutMs]] as const) {
      if (v !== undefined && (!Number.isSafeInteger(v) || v < 1)) throw new Error(`${n} must be a positive integer`);
    }
    if (ultraStampValidate === undefined && (ultraStampFile === undefined || ultraStampSaltEnv === undefined)) {
      throw new Error("--ultra-stamp <transcript.jsonl> requires --ultra-stamp-salt-env <ENV_VAR_NAME> (the salt is read from the environment, never argv)");
    }
  }

  const steeringRequested = steeringEvent !== undefined || steeringState !== undefined || steeringPolicy !== undefined || steeringVerify !== undefined;
  if (steeringRequested) {
    const steeringFlags = new Set(["--steering-event", "--steer-event", "--steering-state", "--steering-policy", "--steering-verify"]);
    const unrelated = [...suppliedFlags].filter((flag) => !steeringFlags.has(flag));
    if (unrelated.length > 0) {
      throw new Error("steering flags are standalone; do not combine them with launch, record, or telemetry flags");
    }
    if (steeringVerify !== undefined && (steeringEvent !== undefined || steeringState !== undefined || steeringPolicy !== undefined)) {
      throw new Error("--steering-verify cannot be combined with steering event, state, or policy flags");
    }
    if (steeringVerify === undefined && steeringEvent === undefined) {
      throw new Error("--steering-state and --steering-policy require --steering-event");
    }
  }

  const campaignRequested = campaignVerify !== undefined || campaignExplain !== undefined || campaignReplayReceipts !== undefined;
  if (campaignRequested) {
    const campaignFlags = new Set(["--campaign-verify", "--campaign-explain", "--campaign-replay-receipts"]);
    const unrelated = [...suppliedFlags].filter((flag) => !campaignFlags.has(flag));
    if (unrelated.length > 0) {
      throw new Error("campaign flags are standalone; do not combine them with launch, record, telemetry, or steering flags");
    }
    const activeCampaignFlags = [
      campaignVerify !== undefined ? "--campaign-verify" : null,
      campaignExplain !== undefined ? "--campaign-explain" : null,
      campaignReplayReceipts !== undefined ? "--campaign-replay-receipts" : null,
    ].filter((x): x is string => x !== null);
    if (activeCampaignFlags.length > 1) {
      throw new Error(`${activeCampaignFlags.join(" and ")} cannot be combined`);
    }
  }

  // Heaven levels select boot postures. The upper band — high · xhigh · max ·
  // ultra — is armed live, in-session, and deliberately has no posture mapping.
  // This is a redirect, not a gate: nothing on the line refuses (N13).
  if (level !== undefined) {
    if ((SUMMON_ONLY_LEVELS as readonly string[]).includes(level)) {
      const arm = level === "ultra" ? "/skill-ultra" : `/skill-hell ${level}`;
      throw new Error(
        `--level ${level} is a live summon rung, not a boot posture — launch a Heaven rung (zero|low|med), then arm ${arm}`,
      );
    }
    const aliased = LEVEL_ALIASES[level];
    if (!aliased) throw new Error(`--level must be one of zero|low|med (or native)`);
    if (posture !== undefined && posture !== aliased) {
      throw new Error(`--level ${level} (= ${aliased}) contradicts --posture ${posture}`);
    }
    posture = aliased;
  }
  posture ??= "floor";

  let recordOpts: RecordOpts | undefined;
  if (record) {
    if (prompt === undefined) throw new Error("--record is headless-only: -p <text> is required");
    if (!benchmarkId || !task) throw new Error("--record requires --benchmark-id and --task");
    if (!Number.isInteger(repeat) || repeat < 0) throw new Error("--repeat must be a non-negative integer");
    // B2/V5-5: the placebo-of-record is the DOORLESS floor and only the doorless
    // floor. The product floor keeps a control surface, so it can never stand in
    // as the placebo — and the two floors are never averaged into one arm (B1).
    if (arm === "placebo" && posture !== "floor") {
      throw new Error(
        `--arm placebo is only valid with --posture floor, the doorless benchmark floor (got ${posture}). ` +
          "The product floor is a separate arm (B1) and is recorded as --arm heaven.",
      );
    }
    recordOpts = { benchmarkId, task, arm, repeatIndex: repeat, endpointRegex, recordOut, note };
  }

  const telemetryDetailUsed = telemetryTaskFamily !== undefined || telemetryInvokedSkillIds.length > 0 ||
    telemetryModelVersion !== undefined || telemetryRetryCount !== undefined ||
    telemetryRecoveryObserved !== undefined || telemetryChurnCount !== undefined;
  if (telemetryDetailUsed && telemetryOut === undefined) {
    throw new Error("telemetry detail flags require --telemetry-out <local-file>");
  }
  if (telemetryOut !== undefined) {
    if (telemetryModelVersion !== undefined && model === undefined) {
      throw new Error("--telemetry-model-version requires --model");
    }
    if (record) throw new Error("--telemetry-out cannot be combined with --record; runtime observations are not benchmark arms");
    if (print) throw new Error("--telemetry-out records an execution and cannot be combined with --print");
    for (const [flag, value] of [
      ["--telemetry-retry-count", telemetryRetryCount],
      ["--telemetry-churn-count", telemetryChurnCount],
    ] as const) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
        throw new Error(`${flag} must be a non-negative integer`);
      }
    }
  }
  if (telemetryValidate !== undefined && (telemetryOut !== undefined || telemetryDetailUsed || record)) {
    throw new Error("--telemetry-validate is standalone and cannot be combined with export or benchmark flags");
  }

  return {
    posture,
    harness,
    mechanism,
    skillPaths,
    doorPluginDir,
    print,
    prompt,
    model,
    effort,
    keepTemp,
    passthrough,
    record: recordOpts,
    ...(telemetryOut === undefined ? {} : {
      telemetry: {
        out: telemetryOut,
        ...(telemetryTaskFamily === undefined ? {} : { taskFamily: telemetryTaskFamily }),
        invokedSkillIds: telemetryInvokedSkillIds,
        ...(telemetryModelVersion === undefined ? {} : { modelVersion: telemetryModelVersion }),
        ...(telemetryRetryCount === undefined ? {} : { retryCount: telemetryRetryCount }),
        ...(telemetryRecoveryObserved === undefined ? {} : { recoveryObserved: telemetryRecoveryObserved }),
        ...(telemetryChurnCount === undefined ? {} : { churnCount: telemetryChurnCount }),
      },
    }),
    ...(telemetryValidate === undefined ? {} : { telemetryValidate }),
    ...(ultraStampFile === undefined ? {} : { ultraStamp: { file: ultraStampFile, saltEnv: ultraStampSaltEnv!, skills: ultraStampSkills, ...(ultraStampOut === undefined ? {} : { out: ultraStampOut }), ...(advisoryOn ? { advisory: { runner: advisoryRunner!, ...(advisoryMaxChars === undefined ? {} : { maxChars: advisoryMaxChars }), ...(advisoryTimeoutMs === undefined ? {} : { timeoutMs: advisoryTimeoutMs }), only: advisorySkills } } : {}) } }),
    ...(ultraStampValidate === undefined ? {} : { ultraStampValidate }),
    ...(steeringEvent === undefined ? {} : { steeringEvent }),
    ...(steeringState === undefined ? {} : { steeringState }),
    ...(steeringPolicy === undefined ? {} : { steeringPolicy }),
    ...(steeringVerify === undefined ? {} : { steeringVerify }),
    ...(campaignVerify === undefined ? {} : { campaignVerify }),
    ...(campaignExplain === undefined ? {} : { campaignExplain }),
    ...(campaignReplayReceipts === undefined ? {} : { campaignReplayReceipts }),
  };
}

const SESSION_DIR_PREFIX = "skill-summon-session-";

type DisposableCampaignTraceDir =
  | { ok: true; realCampaignDir: string; realSessionRoot: string }
  | { ok: false };

function validateDisposableCampaignTraceDir(
  tracePath: string,
  tempRoot: string = tmpdir(),
): DisposableCampaignTraceDir {
  if (!tracePath || tracePath.includes("\0")) return { ok: false };
  try {
    const resolvedTrace = resolve(tracePath);
    const campaignDir = dirname(resolvedTrace);
    const sessionRoot = dirname(campaignDir);
    if (basename(campaignDir) !== "campaign") return { ok: false };
    if (!basename(sessionRoot).startsWith(SESSION_DIR_PREFIX)) return { ok: false };

    const rootStat = lstatSync(sessionRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return { ok: false };

    const realTempRoot = realpathSync(tempRoot);
    const realSessionRoot = realpathSync(sessionRoot);
    if (
      dirname(realSessionRoot) !== realTempRoot ||
      !basename(realSessionRoot).startsWith(SESSION_DIR_PREFIX)
    ) {
      return { ok: false };
    }

    const campaignStat = lstatSync(campaignDir);
    if (campaignStat.isSymbolicLink() || !campaignStat.isDirectory()) return { ok: false };
    const realCampaignDir = realpathSync(campaignDir);
    if (realCampaignDir !== join(realSessionRoot, "campaign")) return { ok: false };

    const traceStat = lstatSync(resolvedTrace);
    if (traceStat.isSymbolicLink() || !traceStat.isFile()) return { ok: false };
    const realTracePath = realpathSync(resolvedTrace);
    if (realTracePath !== join(realCampaignDir, basename(resolvedTrace))) {
      return { ok: false };
    }

    return { ok: true, realCampaignDir, realSessionRoot };
  } catch {
    return { ok: false };
  }
}

function writeAllSync(fd: number, content: string): void {
  const buf = Buffer.from(content, "utf8");
  let offset = 0;
  while (offset < buf.length) {
    offset += writeSync(fd, buf, offset, buf.length - offset);
  }
}

function verifyCampaignTraceFile(tracePath: string): CampaignTraceRecord {
  const raw = readFileSync(tracePath, "utf8");
  const parsed = parseCampaignTraceInput(raw);
  if (!parsed.ok) throw new Error(`invalid campaign trace: ${parsed.error}`);
  if (parsed.kind === "record") {
    const verification = verifyCampaignRecord(parsed.record);
    if (!verification.valid) throw new Error(`invalid campaign trace: ${verification.error}`);
    return verification.record;
  }

  const evidencePath = join(dirname(tracePath), "evidence.jsonl");
  let authorize: ((event: CampaignOperatorCommand | EngineCommand, index: number) => boolean) | undefined;
  let expectedLastRecordSha: string | undefined;
  try {
    const stat = lstatSync(evidencePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error("invalid campaign trace: sibling evidence.jsonl must be a regular file");
    }
    const parsedEvidence = parseCampaignEvidenceLines(readFileSync(evidencePath, "utf8"));
    if (!parsedEvidence.ok) throw new Error(`invalid campaign trace: ${parsedEvidence.error}`);
    if (parsedEvidence.lines.length !== parsed.lines.length) {
      throw new Error(`invalid campaign trace: evidence length (${parsedEvidence.lines.length}) does not match trace length (${parsed.lines.length})`);
    }
    authorize = (event, index) => {
      const ev = parsedEvidence.lines[index];
      if (!ev || ev.seq !== index || !ev.authorizedPrivileged) return false;
      return ev.eventSha256 === campaignSha256Hex(canonicalCampaignJson(event));
    };
    if (parsed.lines.length > 0) {
      expectedLastRecordSha = parsedEvidence.lines[parsed.lines.length - 1]!.recordSha256;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const verification = verifyCampaignTraceLines(parsed.lines, { authorize });
  if (!verification.valid) throw new Error(`invalid campaign trace: ${verification.error}`);
  if (expectedLastRecordSha !== undefined) {
    const actualSha = campaignSha256Hex(serializeCampaignRecord(verification.record));
    if (actualSha !== expectedLastRecordSha) {
      throw new Error("invalid campaign trace: record commitment mismatch");
    }
  }
  return verification.record;
}

export function main(argv: string[]): number {
  const args = parseArgs(argv);
  if (args.campaignVerify !== undefined) {
    const record = verifyCampaignTraceFile(args.campaignVerify);
    console.log(JSON.stringify({
      valid: true,
      schema: record.schema,
      state: record.final.state,
      traceLength: record.trace.length,
    }, null, 2));
    return 0;
  }
  if (args.campaignReplayReceipts !== undefined) {
    const record = verifyCampaignTraceFile(args.campaignReplayReceipts);
    const receiptsPath = join(dirname(args.campaignReplayReceipts), "receipts.jsonl");
    let hasSiblingReceipts = false;
    let receipts: VerifyReceipt[] = [];
    let readStat: ReturnType<typeof fstatSync> | null = null;
    try {
      const lstat = lstatSync(receiptsPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        throw new Error("invalid campaign receipts: sibling receipts.jsonl must be a regular file");
      }
      const readFd = openSync(receiptsPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let rawReceipts: string;
      try {
        readStat = fstatSync(readFd);
        if (!readStat.isFile()) {
          throw new Error("invalid campaign receipts: sibling receipts.jsonl must be a regular file");
        }
        rawReceipts = readFileSync(readFd, "utf8");
      } finally {
        closeSync(readFd);
      }
      hasSiblingReceipts = true;
      const parsedReceipts = parseVerifyReceiptLines(rawReceipts);
      if (!parsedReceipts.ok) {
        throw new Error(`invalid campaign receipts: ${parsedReceipts.error}`);
      }
      receipts = [...parsedReceipts.lines];
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ELOOP") {
        throw new Error("invalid campaign receipts: sibling receipts.jsonl must be a regular file");
      }
      if (code !== "ENOENT") throw error;
    }

    type TraceVerifyItem = {
      receipt: VerifyReceipt;
      allowedCommands: readonly string[];
      charterRevision: number | null;
    };
    const traceVerifyItems: TraceVerifyItem[] = [];
    let openAcceptanceCommands: readonly string[] | undefined;
    let pendingCharter: CampaignCharter | null = null;
    let approvedCharter: CampaignCharter | null = null;
    for (let i = 0; i < record.events.length; i++) {
      const event = record.events[i];
      if (record.trace[i]?.accepted !== true || !event) {
        continue;
      }
      if (event.channel === "agent") {
        if (event.op === AgentOps.open && event.acceptanceCommands !== undefined) {
          openAcceptanceCommands = event.acceptanceCommands;
        } else if (event.op === AgentOps.propose) {
          pendingCharter = event.charter;
          approvedCharter = null;
        }
      } else if (event.channel === "operator") {
        if (event.op === OperatorVerbs.amend) {
          pendingCharter = event.charter;
          approvedCharter = null;
        } else if (
          event.op === OperatorVerbs.decide &&
          event.action === DecisionActions.approve &&
          pendingCharter !== null &&
          pendingCharter.revision === event.charterRevision
        ) {
          approvedCharter = pendingCharter;
        }
      } else if (
        event.channel === "engine" &&
        event.op === EngineOps.verify &&
        event.receipt !== undefined
      ) {
        const parsedReceipt = parseVerifyReceipt(event.receipt);
        if (!parsedReceipt) {
          throw new Error("invalid campaign receipts: malformed receipt in verify event");
        }
        const allowedCommands =
          approvedCharter !== null
            ? (approvedCharter.acceptanceCommands ?? openAcceptanceCommands ?? [])
            : [];
        traceVerifyItems.push({
          receipt: parsedReceipt,
          allowedCommands,
          charterRevision: approvedCharter?.revision ?? null,
        });
      }
    }

    if (hasSiblingReceipts) {
      if (receipts.length !== traceVerifyItems.length) {
        throw new Error(
          `invalid campaign receipts: count (${receipts.length}) does not match accepted verify events (${traceVerifyItems.length})`,
        );
      }
      for (let i = 0; i < traceVerifyItems.length; i++) {
        const r = receipts[i]!;
        const tr = traceVerifyItems[i]!.receipt;
        const matchesBase =
          r.schema === tr.schema &&
          r.unitId === tr.unitId &&
          r.command === tr.command &&
          r.outputSha256 === tr.outputSha256 &&
          r.exitCode === tr.exitCode;
        const matchesReplayed =
          r.status !== ReceiptStatuses.replayed ||
          (r.replayedExitCode === tr.exitCode && r.replayedOutputSha256 === tr.outputSha256);
        if (!matchesBase || !matchesReplayed) {
          throw new Error(`invalid campaign receipts: receipt at ${i} does not match verified trace event`);
        }
      }
    } else if (traceVerifyItems.length > 0) {
      throw new Error(
        "invalid campaign receipts: missing sibling receipts.jsonl for verified trace with receipts",
      );
    }

    let upgraded = 0;
    let unchanged = 0;
    let refused = 0;
    const refusedReceipts: Array<{
      index: number;
      unitId: string;
      command: string;
      charterRevision: number | null;
      reason: string;
    }> = [];
    const updatedReceipts: VerifyReceipt[] = [];
    for (let i = 0; i < receipts.length; i++) {
      const receipt = receipts[i]!;
      const item = traceVerifyItems[i]!;
      if (!isCharterNamedVerifyCommand(receipt.command, item.allowedCommands)) {
        refused++;
        unchanged++;
        refusedReceipts.push({
          index: i,
          unitId: receipt.unitId,
          command: receipt.command,
          charterRevision: item.charterRevision,
          reason: "command is not authorized by the applicable approved charter revision",
        });
        updatedReceipts.push(
          Object.freeze({
            schema: receipt.schema,
            unitId: receipt.unitId,
            command: receipt.command,
            outputSha256: receipt.outputSha256,
            exitCode: receipt.exitCode,
            status: ReceiptStatuses.attested,
          }),
        );
        continue;
      }

      const run = spawnSync("/bin/sh", ["-c", receipt.command], { encoding: "utf8" });
      const output = (run.stdout ?? "") + (run.stderr ?? "");
      const outputSha256 = computeOutputDigest(output);
      const exitCode = typeof run.status === "number" ? run.status : 1;
      const result = upgradeReceiptOnReplay(receipt, {
        command: receipt.command,
        outputSha256,
        exitCode,
      });
      if (result.upgraded) {
        upgraded++;
      } else {
        unchanged++;
      }
      updatedReceipts.push(result.receipt);
    }

    let persisted = false;
    const initialDirCheck = validateDisposableCampaignTraceDir(args.campaignReplayReceipts);
    if (hasSiblingReceipts && readStat !== null && initialDirCheck.ok) {
      if (readStat.nlink !== 1) {
        throw new Error("invalid campaign receipts: refusing to overwrite hard-linked receipts.jsonl");
      }
      const recheck = validateDisposableCampaignTraceDir(args.campaignReplayReceipts);
      if (!recheck.ok || recheck.realCampaignDir !== initialDirCheck.realCampaignDir) {
        throw new Error("invalid campaign receipts: session directory changed during replay");
      }
      const targetPath = join(recheck.realCampaignDir, "receipts.jsonl");
      const assertUnlinkedTarget = () => {
        const targetStat = lstatSync(targetPath);
        if (targetStat.nlink !== 1) {
          throw new Error("invalid campaign receipts: refusing to overwrite hard-linked receipts.jsonl");
        }
        if (
          targetStat.isSymbolicLink() ||
          !targetStat.isFile() ||
          targetStat.dev !== readStat.dev ||
          targetStat.ino !== readStat.ino
        ) {
          throw new Error("invalid campaign receipts: sibling receipts.jsonl was replaced during replay");
        }
      };
      assertUnlinkedTarget();

      const content = updatedReceipts.length === 0
        ? ""
        : `${updatedReceipts.map((r) => formatVerifyReceiptLine(r)).join("\n")}\n`;
      const tmpPath = join(recheck.realCampaignDir, `.receipts.jsonl.tmp-${process.pid}-${randomUUID()}`);
      let renamed = false;
      try {
        const tmpFd = openSync(
          tmpPath,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
          0o600,
        );
        try {
          writeAllSync(tmpFd, content);
        } finally {
          closeSync(tmpFd);
        }
        assertUnlinkedTarget();
        renameSync(tmpPath, targetPath);
        renamed = true;
      } finally {
        if (!renamed) {
          try {
            unlinkSync(tmpPath);
          } catch (unlinkErr) {
            if ((unlinkErr as NodeJS.ErrnoException).code !== "ENOENT") {
              // ignore cleanup errors
            }
          }
        }
      }
      persisted = true;
    }

    console.log(JSON.stringify({
      valid: true,
      schema: CAMPAIGN_SCHEMA_IDS.receipt,
      total: updatedReceipts.length,
      upgraded,
      unchanged,
      refused,
      refusedReceipts,
      persisted,
      receipts: updatedReceipts,
    }, null, 2));
    return 0;
  }
  if (args.campaignExplain !== undefined) {
    const raw = readFileSync(args.campaignExplain, "utf8");
    const parsed = parseCampaignTraceInput(raw);
    if (!parsed.ok) throw new Error(`invalid campaign trace: ${parsed.error}`);
    const entries = parsed.kind === "record" ? parsed.record.trace : parsed.lines.map((line) => line.entry);
    for (const entry of entries) {
      const personPending =
        entry.to === CampaignStates.decisions ||
        (entry.to === CampaignStates.convergence && entry.personRequired);
      const explanation = explainCampaignTransition(
        entry.from,
        entry.to,
        entry.decision,
        entry.signal,
        personPending,
      );
      console.log(`[${entry.seq}] ${explanation}`);
    }
    return 0;
  }
  if (args.steeringVerify !== undefined) {
    const verification = verifySteeringRecord(JSON.parse(readFileSync(args.steeringVerify, "utf8")) as unknown);
    if (!verification.valid) throw new Error(`invalid steering record: ${verification.error}`);
    console.log(JSON.stringify({
      valid: true,
      schema: verification.record.schema,
      initial: verification.record.initial,
      final: verification.record.final,
      traceLength: verification.record.trace.length,
    }, null, 2));
    return 0;
  }
  if (args.steeringEvent !== undefined) {
    const command = parseOperatorCommand(JSON.parse(args.steeringEvent) as unknown);
    if (command === null) {
      throw new Error("--steering-event accepts only an explicit operator control; runtime behavioral events are host-adapter-only");
    }
    const state = args.steeringState === undefined
      ? initialSteeringState()
      : parseSteeringState(JSON.parse(args.steeringState) as unknown);
    if (state === null) throw new Error("--steering-state must be JSON with rung and search from the steering state contract");
    const policy = args.steeringPolicy === undefined
      ? DEFAULT_STEERING_POLICY
      : parseSteeringPolicy(JSON.parse(args.steeringPolicy) as unknown);
    if (policy === null) throw new Error("--steering-policy must be JSON with version, floor, and ceiling from the steering policy contract");
    const event = createOperatorEvent(command.type, command.eventId);
    console.log(JSON.stringify(stepSteering(state, event, policy), null, 2));
    return 0;
  }
  if (args.ultraStampValidate !== undefined) {
    const value: unknown = JSON.parse(readFileSync(args.ultraStampValidate, "utf8"));
    validateUltraStamp(value);
    console.error(`[skill-zero] valid ${String((value as { schema?: unknown }).schema)}`);
    return 0;
  }
  if (args.ultraStamp !== undefined) {
    if (args.ultraStamp.advisory) throw new Error("--advisory runs through the async entry point (mainAsync)");
    const salt = process.env[args.ultraStamp.saltEnv];
    if (!salt) throw new Error(`environment variable ${args.ultraStamp.saltEnv} is unset or empty; supply a salt (it is never stored)`);
    const skills = args.ultraStamp.skills.map((spec) => {
      const eq = spec.indexOf("=");
      if (eq < 1) throw new Error("--ultra-stamp-skill must be ID=PATH/to/SKILL.md");
      return { id: spec.slice(0, eq), sha256: contentSha256(readFileSync(spec.slice(eq + 1), "utf8")) };
    });
    const doc = stampTranscript(readFileSync(args.ultraStamp.file, "utf8"), { salt, skills });
    const out = JSON.stringify(doc, null, 2) + "\n";
    if (args.ultraStamp.out) writeFileSync(args.ultraStamp.out, out);
    else process.stdout.write(out);
    return 0;
  }
  if (args.telemetryValidate) {
    const value: unknown = JSON.parse(readFileSync(args.telemetryValidate, "utf8"));
    validateRuntimeObservation(value);
    console.error(`[skill-zero] valid ${String((value as { schema?: unknown }).schema)}`);
    return 0;
  }
  const skills: ResolvedSkill[] = args.skillPaths.map(resolveSkill);

  const input: CompileInput = {
    posture: args.posture,
    harness: args.harness,
    mechanism: args.mechanism,
    skills,
    model: args.model,
    effort: args.effort,
    prompt: args.prompt,
    jsonOutput: !!args.record || !!args.telemetry,
    passthrough: args.passthrough,
    doorPluginDir: args.doorPluginDir,
  };
  const compiled = compile(input);

  // The two floors are named separately on every surface that reports them
  // (V5-5/B1) — a reader must never have to guess which floor a run was.
  const kind = floorOf(args.posture);
  if (kind === "benchmark") {
    console.error("[skill-zero] benchmark floor (doorless) — the placebo-of-record. Not the product floor; never average the two.");
  } else if (kind === "product") {
    console.error("[skill-zero] product floor (doorful) — retains the minimum control surface. Its own arm, priced separately from the benchmark floor.");
  }

  if (args.posture === "curated") {
    const d = compiled.doseSummary;
    console.error(
      `[skill-zero] curated loadout dose (${d.tokenizer}): standing=${d.standingTotal} invocation=${d.invocationTotal} ` +
        `(${d.skills.map((s) => `${s.id}: ${s.standingTokens}/${s.invocationTokens}`).join(", ")})`,
    );
  }

  if (args.telemetry && compiled.execSupport === "recipe") {
    throw new Error(`--telemetry-out requires a verified execution route; ${args.harness} compiled as recipe-only`);
  }
  if (args.print || compiled.execSupport === "recipe") {
    if (!args.print) {
      console.error(
        `[skill-zero] ${args.harness}: verified cells allow recipe only — printing the compiled profile (as if --print)`,
      );
    }
    console.log(JSON.stringify({ ...compiled, execSupport: undefined, recipe: compiled.execSupport === "recipe" }, null, 2));
    return 0;
  }

  const result = exec(compiled, { keepTemp: args.keepTemp });
  if (result.keptTemp) console.error(`[skill-zero] kept temp dir: ${result.sessionDir}`);

  let usage: AvailableTokenUsage | undefined;
  let resultText: string | undefined;
  if (result.stdout !== null) {
    try {
      // Known JSON headless shapes expose usage on the final result object.
      // Result text is retained only for the legacy explicit benchmark export;
      // runtime telemetry never receives or serializes it.
      let parsed = JSON.parse(result.stdout);
      if (Array.isArray(parsed)) parsed = parsed.find((x) => x?.type === "result") ?? parsed[parsed.length - 1];
      usage = parsed?.usage;
      resultText = typeof parsed?.result === "string" ? parsed.result : undefined;
    } catch {
      // Non-JSON output has no already-available token fields.
    }
  }

  if (args.record) {
    if (result.stdout === null) throw new Error("--record requires headless output");
    const record = assembleRecord({
      opts: args.record,
      posture: args.posture,
      skills,
      model: args.model ?? "unknown",
      harness: { name: args.harness, version: harnessVersion(compiled.command) },
      usage,
      resultText,
      wallClockMs: result.wallClockMs,
      recordedAt: new Date().toISOString(),
      notes: args.record.note,
    });
    const json = JSON.stringify(record);
    if (args.record.recordOut) writeFileSync(args.record.recordOut, json + "\n");
    console.log(json);
    if (resultText !== undefined) console.error(`[skill-zero] result: ${resultText.trim()}`);
  } else {
    if (args.telemetry) {
      const version = harnessVersion(compiled.command);
      const selectedMechanism = args.mechanism ??
        (args.harness === "claude" && args.posture === "curated" ? DEFAULT_CLAUDE_MECHANISM : undefined);
      const observation = assembleRuntimeObservation({
        sessionPseudonym: newSessionPseudonym(),
        observedAt: new Date().toISOString(),
        harness: { name: args.harness, ...(version === "unknown" ? {} : { version }) },
        ...(args.model ? { model: { id: args.model, ...(args.telemetry.modelVersion ? { version: args.telemetry.modelVersion } : {}) } } : {}),
        posture: args.posture,
        ...(selectedMechanism ? { mechanism: selectedMechanism } : {}),
        skills,
        invokedSkillIds: args.telemetry.invokedSkillIds,
        ...(args.telemetry.taskFamily === undefined ? {} : { taskFamily: args.telemetry.taskFamily }),
        exitCode: result.status,
        ...(args.telemetry.retryCount === undefined ? {} : { retryCount: args.telemetry.retryCount }),
        ...(args.telemetry.recoveryObserved === undefined ? {} : { recoveryObserved: args.telemetry.recoveryObserved }),
        ...(args.telemetry.churnCount === undefined ? {} : { churnCount: args.telemetry.churnCount }),
        wallClockMs: result.wallClockMs,
        usage,
      });
      writeFileSync(args.telemetry.out, serializeRuntimeObservation(observation));
      console.error(`[skill-zero] wrote local telemetry: ${args.telemetry.out}`);
    }
    if (result.stdout !== null) process.stdout.write(result.stdout);
  }
  return result.status;
}

/** Async entry: handles --advisory (one opt-in model call per eligible skill); everything else is main(). */
export async function mainAsync(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const adv = args.ultraStamp?.advisory;
  if (!args.ultraStamp || !adv) return main(argv);
  const salt = process.env[args.ultraStamp.saltEnv];
  if (!salt) throw new Error(`environment variable ${args.ultraStamp.saltEnv} is unset or empty; supply a salt (it is never stored)`);
  const skills = args.ultraStamp.skills.map((spec) => {
    const eq = spec.indexOf("=");
    if (eq < 1) throw new Error("--ultra-stamp-skill must be ID=PATH/to/SKILL.md");
    return { id: spec.slice(0, eq), sha256: contentSha256(readFileSync(spec.slice(eq + 1), "utf8")) };
  });
  const jsonl = readFileSync(args.ultraStamp.file, "utf8");
  const base = stampTranscript(jsonl, { salt, skills });
  let usage: Record<string, unknown> | undefined;
  const real = claudeHaikuRunner();
  const doc = await applyAdvisory(base, jsonl, {
    runner: async (i) => { const o = await real(i); usage = o.usage; return o; },
    maxExcerptChars: adv.maxChars, timeoutMs: adv.timeoutMs, only: adv.only.length ? adv.only : undefined,
  });
  const out = JSON.stringify(doc, null, 2) + "\n";
  if (args.ultraStamp.out) writeFileSync(args.ultraStamp.out, out);
  else process.stdout.write(out);
  // Usage from the model's own JSON result goes to stderr only; it is not a cost basis (skill-cost is).
  if (usage) console.error(`[skill-zero] advisory usage (model-reported, not a cost basis): ${JSON.stringify(usage)}`);
  return 0;
}

const isMain = process.argv[1]?.endsWith("cli.ts") || process.argv[1]?.endsWith("skill-zero.mjs");
if (isMain) {
  mainAsync(process.argv.slice(2)).then((code) => process.exit(code), (e: unknown) => {
    console.error(`skill-zero: ${(e as Error).message}`);
    process.exit(2);
  });
}
