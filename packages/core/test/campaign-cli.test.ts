import { spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import {
  CAMPAIGN_DECISIONS,
  CAMPAIGN_SCHEMA_IDS,
  CAMPAIGN_SESSION_BINDING_FILE,
  CAMPAIGN_SESSION_BINDING_SCHEMA,
  CAMPAIGN_SESSION_MANIFEST_FILE,
  CampaignDecisions,
  CampaignStates,
  ReceiptStatuses,
  campaignSha256Hex,
  canonicalCampaignJson,
  commitReplayedReceiptsAtomically,
  computeCampaignTraceSeq0Sha256,
  createAttestedReceipt,
  createCampaignEngineAdapter,
  createCampaignEngineEvent,
  createCampaignOperatorAdapter,
  createCampaignOperatorEvent,
  explainCampaignTransition,
  formatCampaignEvidenceLine,
  formatCampaignTraceLine,
  formatVerifyReceiptLine,
  parseCampaignTraceLines,
  parseVerifyReceiptLines,
  replayCampaign,
  serializeCampaignRecord,
  validateCampaignSessionLink,
  type CampaignCharter,
  type CampaignRecon,
  type ConvergenceIncident,
} from "../src/index.js";

const bin = resolve(import.meta.dirname, "../bin/skill-zero.mjs");
const cleanupDirs: string[] = [];

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "skill-zero-campaign-cli-"));
  cleanupDirs.push(dir);
  return dir;
}

function envWithoutClaudeSession(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CLAUDE_CODE_SESSION_ID;
  return env;
}

function makeDisposableSessionCampaignDir(options?: {
  sessionId?: string;
  harnessSessionId?: string;
}): { sessionRoot: string; campaignDir: string; sessionId: string } {
  const sessionRoot = mkdtempSync(join(tmpdir(), "skill-summon-session-"));
  cleanupDirs.push(sessionRoot);
  const campaignDir = join(sessionRoot, "campaign");
  mkdirSync(campaignDir, { recursive: true });
  const sessionId = options?.sessionId ?? `session-${Math.random().toString(36).slice(2)}`;
  writeFileSync(
    join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE),
    JSON.stringify({
      id: sessionId,
      ...(options?.harnessSessionId !== undefined ? { harnessSessionId: options.harnessSessionId } : {}),
      createdAt: "2026-11-22T00:00:00.000Z",
      pid: process.pid,
      skills: [],
    }),
    "utf8",
  );
  return { sessionRoot, campaignDir, sessionId };
}

function writeSessionBindingForTrace(
  campaignDir: string,
  tracePath: string,
  sessionId: string,
  harnessSessionId?: string,
): void {
  const parsed = parseCampaignTraceLines(readFileSync(tracePath, "utf8"));
  if (!parsed.ok || parsed.lines.length === 0) {
    throw new Error("Expected non-empty trace lines for session binding");
  }
  writeFileSync(
    join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE),
    JSON.stringify({
      schema: CAMPAIGN_SESSION_BINDING_SCHEMA,
      sessionId,
      ...(harnessSessionId !== undefined ? { harnessSessionId } : {}),
      traceSeq0Sha256: computeCampaignTraceSeq0Sha256(parsed.lines[0]!),
    }),
    "utf8",
  );
}

const recon: CampaignRecon = {
  schema: CAMPAIGN_SCHEMA_IDS.recon,
  findings: ["Finding 1"],
  citations: ["cit:1"],
};

const charter: CampaignCharter = {
  schema: CAMPAIGN_SCHEMA_IDS.charter,
  revision: 1,
  goal: "Verify CLI campaign flags",
  allowedSkills: ["skill-a"],
  queue: [{ id: "u1", skill: "skill-a", reconCitation: "cit:1" }],
  recoverLimit: 2,
  reopenLimit: 2,
  sessionRetention: 12,
  clauses: ["verify-command", "termination"],
};

const personIncident: ConvergenceIncident = {
  schema: CAMPAIGN_SCHEMA_IDS.incident,
  id: "inc-person",
  description: "Need operator input",
  skills: ["skill-a"],
  requiresPerson: true,
};

function writePersistedTrace(dir: string, events: readonly unknown[]): {
  tracePath: string;
  evidencePath: string;
} {
  let effectiveEvents = events;
  const manifestPath = join(dirname(dir), CAMPAIGN_SESSION_MANIFEST_FILE);
  if (
    existsSync(manifestPath) &&
    events.length > 0 &&
    events[0] !== null &&
    typeof events[0] === "object" &&
    !Array.isArray(events[0]) &&
    (events[0] as Record<string, unknown>).channel === "agent" &&
    (events[0] as Record<string, unknown>).op === "open" &&
    (events[0] as Record<string, unknown>).sessionId === undefined
  ) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as { id?: unknown };
      if (typeof parsed.id === "string" && parsed.id.length > 0) {
        effectiveEvents = [
          { ...(events[0] as Record<string, unknown>), sessionId: parsed.id },
          ...events.slice(1),
        ];
      }
    } catch {
      // leave events untouched for malformed manifest tests
    }
  }
  const opCap = createCampaignOperatorAdapter();
  const engCap = createCampaignEngineAdapter();
  const replayed = replayCampaign(effectiveEvents, {
    authorize: (ev) => ev.channel === "operator" || ev.channel === "engine",
  });
  void opCap;
  void engCap;

  const traceLines: string[] = [];
  const evidenceLines: string[] = [];
  for (let i = 0; i < replayed.trace.length; i++) {
    const entry = replayed.trace[i]!;
    const descriptor = replayed.record.events[i]!;
    traceLines.push(formatCampaignTraceLine({ seq: i, event: descriptor, entry }));
    const partial = replayCampaign(effectiveEvents.slice(0, i + 1), {
      authorize: (ev) => ev.channel === "operator" || ev.channel === "engine",
    }).record;
    evidenceLines.push(
      formatCampaignEvidenceLine({
        seq: i,
        authorizedPrivileged:
          (entry.channel === "operator" || entry.channel === "engine") && entry.accepted,
        eventSha256: campaignSha256Hex(canonicalCampaignJson(descriptor)),
        recordSha256: campaignSha256Hex(serializeCampaignRecord(partial)),
      }),
    );
  }

  const tracePath = join(dir, "trace.jsonl");
  const evidencePath = join(dir, "evidence.jsonl");
  writeFileSync(tracePath, `${traceLines.join("\n")}\n`, "utf8");
  writeFileSync(evidencePath, `${evidenceLines.join("\n")}\n`, "utf8");
  return { tracePath, evidencePath };
}

describe("campaign CLI flags (--campaign-verify, --campaign-explain)", () => {
  it("enforces standalone flag discipline against unrelated flags", () => {
    const dir = makeTempDir();
    const { tracePath } = writePersistedTrace(dir, [{ channel: "agent", op: "open" }]);

    for (const extra of [["--print"], ["--posture", "floor"], ["--steering-verify", tracePath], ["--campaign-explain", tracePath]]) {
      const res = spawnSync(
        process.execPath,
        [bin, "--campaign-verify", tracePath, ...extra],
        { encoding: "utf8" },
      );
      expect(res.status, extra.join(" ")).toBe(2);
      expect(res.stderr).toMatch(/standalone|cannot be combined/u);
    }
  });

  it("verifies valid persisted trace.jsonl and agent-only traces with exit 0", () => {
    const dir = makeTempDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "complete",
        clause: "termination",
      }),
    ]);

    const res = spawnSync(process.execPath, [bin, "--campaign-verify", tracePath], {
      encoding: "utf8",
    });
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout)).toMatchObject({
      valid: true,
      schema: CAMPAIGN_SCHEMA_IDS.trace,
      state: CampaignStates.completed,
      traceLength: 5,
    });

    // Agent-only trace.jsonl without sibling evidence.jsonl also verifies cleanly.
    const agentDir = makeTempDir();
    const agentReplayed = replayCampaign([
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
    ]);
    const agentTrace = join(agentDir, "trace.jsonl");
    writeFileSync(
      agentTrace,
      agentReplayed.trace
        .map((entry, i) =>
          formatCampaignTraceLine({
            seq: i,
            event: agentReplayed.record.events[i]!,
            entry,
          }),
        )
        .join("\n") + "\n",
      "utf8",
    );
    const agentRes = spawnSync(process.execPath, [bin, "--campaign-verify", agentTrace], {
      encoding: "utf8",
    });
    expect(agentRes.status).toBe(0);
    expect(JSON.parse(agentRes.stdout)).toMatchObject({
      valid: true,
      state: CampaignStates.recon,
      traceLength: 2,
    });
  });

  it("exits non-zero on tampered, truncated, or un-evidenced privileged traces", () => {
    const dir = makeTempDir();
    const opCap = createCampaignOperatorAdapter();
    const { tracePath, evidencePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
    ]);

    // 1. Tamper with an entry field in trace.jsonl
    const original = spawnSync("cat", [tracePath], { encoding: "utf8" }).stdout;
    const tamperedField = original.replace('"goal":"Verify CLI campaign flags"', '"goal":"Tampered"');
    const tamperedPath = join(dir, "tampered.jsonl");
    writeFileSync(tamperedPath, tamperedField, "utf8");
    const r1 = spawnSync(process.execPath, [bin, "--campaign-verify", tamperedPath], {
      encoding: "utf8",
    });
    expect(r1.status).toBe(2);

    // 2. Truncated trace.jsonl
    const truncatedPath = join(dir, "truncated.jsonl");
    writeFileSync(truncatedPath, `${original}{"seq":4,"event":`, "utf8");
    const r2 = spawnSync(process.execPath, [bin, "--campaign-verify", truncatedPath], {
      encoding: "utf8",
    });
    expect(r2.status).toBe(2);

    // 3. Remove evidence.jsonl so operator approval has no independent evidence -> fails
    rmSync(evidencePath);
    const r3 = spawnSync(process.execPath, [bin, "--campaign-verify", tracePath], {
      encoding: "utf8",
    });
    expect(r3.status).toBe(2);
    expect(r3.stderr).toContain("invalid campaign trace");
  });

  it("explains every campaign transition kind via --campaign-explain", () => {
    const dir = makeTempDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();

    const explainCharter: CampaignCharter = { ...charter, acceptanceCommands: ["npm test"] };
    const explainFailReceipt = createAttestedReceipt({ unitId: "u1", command: "npm test", output: "fail", exitCode: 1 });
    const explainPassReceipt = createAttestedReceipt({ unitId: "u1", command: "npm test", output: "ok", exitCode: 0 });
    // Sequence covering RECON, DECISIONS, EXPLORE, CONVERGENCE, HOLD (person-required),
    // CHECKPOINT, RECOVER, CLOSE.
    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" }, // RECON
      { channel: "agent", op: "recon", recon }, // RECON
      { channel: "agent", op: "propose", charter: explainCharter }, // DECISIONS
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }), // EXPLORE
      { channel: "agent", op: "incident", incident: personIncident }, // CONVERGENCE
      { channel: "agent", op: "next" }, // HOLD (person-required)
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "answer",
        incidentId: "inc-person",
        answer: "ok",
      }), // EXPLORE
      { channel: "agent", op: "checkpoint" }, // CHECKPOINT
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: false,
        clause: "verify-command",
        receipt: explainFailReceipt,
      }), // EXPLORE
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        receipt: explainPassReceipt,
      }), // RECOVER
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "complete",
        clause: "termination",
      }), // CLOSE
    ]);

    const res1 = spawnSync(process.execPath, [bin, "--campaign-explain", tracePath], {
      encoding: "utf8",
    });
    expect(res1.status).toBe(0);
    expect(res1.stdout).toContain("The campaign gathered reconnaissance.");
    expect(res1.stdout).toContain("The campaign awaits an operator decision.");
    expect(res1.stdout).toContain("The campaign continued execution or exploration.");
    expect(res1.stdout).toContain("The campaign entered convergence.");
    expect(res1.stdout).toContain("Automatic continuation was refused; an operator answer is required.");
    expect(res1.stdout).toContain("The operator recorded a checkpoint.");
    expect(res1.stdout).toContain("The working rung converged after a verification pass.");
    expect(res1.stdout).toContain("The runtime reported campaign completion.");

    // Also cover STOP and REOPEN via persisted JSONL trace entries in --campaign-explain.
    const extraDir = makeTempDir();
    const stopTrace = replayCampaign([
      { channel: "agent", op: "open" },
      createCampaignOperatorEvent(opCap, { channel: "operator", op: "stop" }),
    ]);
    const reopenEntry = {
      ...stopTrace.trace[0]!,
      seq: 2,
      from: CampaignStates.executing,
      to: CampaignStates.executing,
      decision: CampaignDecisions.reopen,
      signal: "work-ready" as const,
      phase: "execution" as const,
    };
    const extraPath = join(extraDir, "extra.jsonl");
    writeFileSync(
      extraPath,
      [
        formatCampaignTraceLine({
          seq: 0,
          event: stopTrace.record.events[0]!,
          entry: stopTrace.trace[0]!,
        }),
        formatCampaignTraceLine({
          seq: 1,
          event: stopTrace.record.events[1]!,
          entry: stopTrace.trace[1]!,
        }),
        formatCampaignTraceLine({
          seq: 2,
          event: null,
          entry: reopenEntry,
        }),
      ].join("\n") + "\n",
      "utf8",
    );

    const res2 = spawnSync(process.execPath, [bin, "--campaign-explain", extraPath], {
      encoding: "utf8",
    });
    expect(res2.status).toBe(0);
    expect(res2.stdout).toContain("The campaign ended.");
    expect(res2.stdout).toContain("The campaign reopened a path.");

    // Verify every CAMPAIGN_DECISIONS member produces a non-empty explanation.
    for (const decision of CAMPAIGN_DECISIONS) {
      const text = explainCampaignTransition(
        CampaignStates.executing,
        CampaignStates.executing,
        decision,
        "work-ready",
      );
      expect(text.length).toBeGreaterThan(10);
    }
  });
});

describe("campaign CLI --campaign-replay-receipts", () => {
  it("enforces standalone flag discipline for --campaign-replay-receipts", () => {
    const dir = makeTempDir();
    const { tracePath } = writePersistedTrace(dir, [{ channel: "agent", op: "open" }]);

    for (const extra of [
      ["--print"],
      ["--posture", "floor"],
      ["--steering-verify", tracePath],
      ["--campaign-verify", tracePath],
      ["--campaign-explain", tracePath],
    ]) {
      const res = spawnSync(
        process.execPath,
        [bin, "--campaign-replay-receipts", tracePath, ...extra],
        { encoding: "utf8" },
      );
      expect(res.status, extra.join(" ")).toBe(2);
      expect(res.stderr).toMatch(/standalone|cannot be combined/u);
    }
  });

  it("refuses tampered or unverified traces without running any commands", () => {
    const dir = makeTempDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const sentinel = join(dir, "ran.txt");
    const cmd = `printf 'ran' > ${JSON.stringify(sentinel)}`;
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };
    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "",
      exitCode: 0,
    });

    const { tracePath, evidencePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);

    const receiptsPath = join(dir, "receipts.jsonl");
    writeFileSync(receiptsPath, `${formatVerifyReceiptLine(receipt)}\n`, "utf8");

    // 1. Tampered trace.jsonl
    const originalTrace = readFileSync(tracePath, "utf8");
    const tamperedPath = join(dir, "tampered.jsonl");
    writeFileSync(tamperedPath, originalTrace.replace('"goal":"Verify CLI campaign flags"', '"goal":"Tampered"'), "utf8");
    const r1 = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tamperedPath], {
      encoding: "utf8",
    });
    expect(r1.status).toBe(2);
    expect(r1.stderr).toContain("invalid campaign trace");
    expect(existsSync(sentinel)).toBe(false);

    // 2. Missing evidence.jsonl -> unverified privileged trace
    rmSync(evidencePath);
    const r2 = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
    });
    expect(r2.status).toBe(2);
    expect(r2.stderr).toContain("invalid campaign trace");
    expect(existsSync(sentinel)).toBe(false);
  });

  it("upgrades matching receipts in receipts.jsonl, leaves mismatched ones attested, and keeps --campaign-verify valid", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();

    const matchingCmd = "printf 'ok-match\\n'";
    const mismatchedDigestCmd = "printf 'actual-output\\n'";
    const mismatchedExitCmd = "exit 3";
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [matchingCmd, mismatchedDigestCmd, mismatchedExitCmd],
    };

    const rMatch = createAttestedReceipt({
      unitId: "u1",
      command: matchingCmd,
      output: "ok-match\n",
      exitCode: 0,
    });
    const rMismatchDigest = createAttestedReceipt({
      unitId: "u1",
      command: mismatchedDigestCmd,
      output: "stale-expected-output\n",
      exitCode: 0,
    });
    const rMismatchExit = createAttestedReceipt({
      unitId: "u1",
      command: mismatchedExitCmd,
      output: "",
      exitCode: 0,
    });

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: rMatch,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: false,
        clause: "verify-command",
        workUnit: "u1",
        receipt: rMismatchDigest,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: false,
        clause: "verify-command",
        workUnit: "u1",
        receipt: rMismatchExit,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const receiptsPath = join(dir, "receipts.jsonl");
    writeFileSync(
      receiptsPath,
      [
        formatVerifyReceiptLine(rMatch),
        formatVerifyReceiptLine(rMismatchDigest),
        formatVerifyReceiptLine(rMismatchExit),
      ].join("\n") + "\n",
      "utf8",
    );

    const replayRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(replayRes.status).toBe(0);
    const parsedStdout = JSON.parse(replayRes.stdout);
    expect(parsedStdout).toMatchObject({
      valid: true,
      schema: CAMPAIGN_SCHEMA_IDS.receipt,
      total: 3,
      upgraded: 1,
      unchanged: 2,
    });
    expect(parsedStdout.receipts).toHaveLength(3);
    expect(parsedStdout.receipts[0]).toMatchObject({
      status: ReceiptStatuses.replayed,
      replayedExitCode: 0,
      replayedOutputSha256: rMatch.outputSha256,
    });
    expect(parsedStdout.receipts[1].status).toBe(ReceiptStatuses.attested);
    expect(parsedStdout.receipts[1].replayedExitCode).toBeUndefined();
    expect(parsedStdout.receipts[2].status).toBe(ReceiptStatuses.attested);
    expect(parsedStdout.receipts[2].replayedExitCode).toBeUndefined();

    // Verify receipts.jsonl on disk was updated accordingly.
    const persistedReceipts = parseVerifyReceiptLines(readFileSync(receiptsPath, "utf8"));
    expect(persistedReceipts.ok).toBe(true);
    if (persistedReceipts.ok) {
      expect(persistedReceipts.lines[0]?.status).toBe(ReceiptStatuses.replayed);
      expect(persistedReceipts.lines[1]?.status).toBe(ReceiptStatuses.attested);
      expect(persistedReceipts.lines[2]?.status).toBe(ReceiptStatuses.attested);
    }

    // Verify trace.jsonl and evidence.jsonl were not modified so --campaign-verify still passes.
    const verifyRes = spawnSync(process.execPath, [bin, "--campaign-verify", tracePath], {
      encoding: "utf8",
    });
    expect(verifyRes.status).toBe(0);
    expect(JSON.parse(verifyRes.stdout)).toMatchObject({
      valid: true,
      state: CampaignStates.executing,
    });
  });

  it("returns empty replay summary when trace has 0 E.verify receipts and sibling receipts.jsonl does not exist", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out).toMatchObject({
      valid: true,
      schema: CAMPAIGN_SCHEMA_IDS.receipt,
      total: 0,
      upgraded: 0,
      unchanged: 0,
      receipts: [],
    });
    expect(existsSync(join(dir, "receipts.jsonl"))).toBe(false);
  });

  it("rejects missing sibling receipts.jsonl when verified trace contains E.verify receipts without running any command", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const sentinel = join(dir, "missing-receipts-ran.txt");
    const cmd = `printf 'ran' > ${JSON.stringify(sentinel)}`;
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };

    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "",
      exitCode: 0,
    });

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    expect(existsSync(join(dir, "receipts.jsonl"))).toBe(false);
    const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("invalid campaign receipts: missing sibling receipts.jsonl for verified trace with receipts");
    expect(existsSync(sentinel)).toBe(false);
  });

  it("rejects mismatched, extra, missing, or unaccepted-event sidecar receipts.jsonl before running any command", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const sentinel = join(dir, "injected-ran.txt");
    const safeCmd = "printf 'safe'";
    const injectedCmd = `printf 'injected' > ${JSON.stringify(sentinel)}`;
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [safeCmd],
    };

    const acceptedReceipt = createAttestedReceipt({
      unitId: "u1",
      command: safeCmd,
      output: "safe",
      exitCode: 0,
    });
    const injectedReceipt = createAttestedReceipt({
      unitId: "u1",
      command: injectedCmd,
      output: "",
      exitCode: 0,
    });

    // Include one accepted E.verify and one refused (unaccepted) E.verify with injectedReceipt
    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: acceptedReceipt,
      }),
      // Unaccepted E.verify (closesUnit: true with unnamed command)
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: injectedReceipt,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const receiptsPath = join(dir, "receipts.jsonl");

    // 1. Modified command in receipts.jsonl
    writeFileSync(receiptsPath, `${formatVerifyReceiptLine(injectedReceipt)}\n`, "utf8");
    const rModified = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(rModified.status).toBe(2);
    expect(rModified.stderr).toContain("invalid campaign receipts");
    expect(existsSync(sentinel)).toBe(false);

    // 2. Extra receipt in receipts.jsonl (including one matching an unaccepted trace event)
    writeFileSync(
      receiptsPath,
      `${formatVerifyReceiptLine(acceptedReceipt)}\n${formatVerifyReceiptLine(injectedReceipt)}\n`,
      "utf8",
    );
    const rExtra = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(rExtra.status).toBe(2);
    expect(rExtra.stderr).toContain("invalid campaign receipts");
    expect(existsSync(sentinel)).toBe(false);

    // 3. Missing receipt (empty receipts.jsonl when trace has 1 accepted verify receipt)
    writeFileSync(receiptsPath, "", "utf8");
    const rMissing = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(rMissing.status).toBe(2);
    expect(rMissing.stderr).toContain("invalid campaign receipts");
    expect(existsSync(sentinel)).toBe(false);
  });

  it("refuses to execute unlisted commands on non-closing verify events and never creates sentinel (F5, F5b)", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const sentinel = join(dir, "unlisted-sentinel.txt");
    const authorizedCmd = "printf 'authorized-ok\\n'";
    const unlistedCmd = `printf 'pwned' > ${JSON.stringify(sentinel)}`;
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [authorizedCmd],
    };

    const authorizedReceipt = createAttestedReceipt({
      unitId: "u1",
      command: authorizedCmd,
      output: "authorized-ok\n",
      exitCode: 0,
    });
    const unlistedReceipt = createAttestedReceipt({
      unitId: "u1",
      command: unlistedCmd,
      output: "",
      exitCode: 0,
    });

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: authorizedReceipt,
      }),
      // Non-closing E.verify with a command absent from charter.acceptanceCommands (refused by engine + replay)
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: false,
        clause: "verify-command",
        workUnit: "u1",
        receipt: unlistedReceipt,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const receiptsPath = join(dir, "receipts.jsonl");
    writeFileSync(
      receiptsPath,
      `${formatVerifyReceiptLine(authorizedReceipt)}\n`,
      "utf8",
    );

    const replayRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(replayRes.status).toBe(0);
    expect(existsSync(sentinel)).toBe(false);
    const out = JSON.parse(replayRes.stdout);
    expect(out).toMatchObject({
      valid: true,
      total: 1,
      upgraded: 1,
      unchanged: 0,
      refused: 1,
      persisted: true,
    });
    expect(out.refusedReceipts).toHaveLength(1);
    expect(out.refusedReceipts[0]).toMatchObject({
      traceSeq: 5,
      unitId: "u1",
      command: unlistedCmd,
      charterRevision: 1,
    });
    // Trace-derived refusals carry traceSeq; `index` is only a receipts.jsonl position.
    expect(out.refusedReceipts[0]).not.toHaveProperty("index");
    expect(out.receipts[0].status).toBe(ReceiptStatuses.replayed);
  });

  it("scopes replay command allowlist to the applicable approved charter revision after amendment (F5, F5b)", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const rev2Sentinel = join(dir, "rev2-removed-cmd.txt");
    const rev1OnlyCmd = `printf 'rev1-only' > ${JSON.stringify(rev2Sentinel)}`;
    const rev2Cmd = "printf 'rev2-ok\\n'";

    const charterRev1: CampaignCharter = {
      ...charter,
      revision: 1,
      acceptanceCommands: [rev1OnlyCmd],
    };
    const charterRev2: CampaignCharter = {
      ...charter,
      revision: 2,
      goal: "Amended charter removes rev1OnlyCmd",
      acceptanceCommands: [rev2Cmd],
    };

    const rRev1Removed = createAttestedReceipt({
      unitId: "u1",
      command: rev1OnlyCmd,
      output: "",
      exitCode: 0,
    });
    const rRev2Allowed = createAttestedReceipt({
      unitId: "u1",
      command: rev2Cmd,
      output: "rev2-ok\n",
      exitCode: 0,
    });

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: charterRev1 },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "amend",
        charter: charterRev2,
      }),
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 2,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: false,
        clause: "verify-command",
        workUnit: "u1",
        receipt: rRev1Removed,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: rRev2Allowed,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const receiptsPath = join(dir, "receipts.jsonl");
    writeFileSync(
      receiptsPath,
      `${formatVerifyReceiptLine(rRev2Allowed)}\n`,
      "utf8",
    );

    const replayRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(replayRes.status).toBe(0);
    expect(existsSync(rev2Sentinel)).toBe(false);
    const out = JSON.parse(replayRes.stdout);
    expect(out).toMatchObject({
      valid: true,
      total: 1,
      upgraded: 1,
      unchanged: 0,
      refused: 1,
    });
    expect(out.refusedReceipts[0]).toMatchObject({
      traceSeq: 6,
      charterRevision: 2,
      command: rev1OnlyCmd,
    });
  });

  it("never falls back to A.open acceptanceCommands when charter omits them, refuses marker command, and reports refusal (F5c)", () => {
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const marker = join(dir, "open-fallback-marker.txt");
    const markerCmd = `printf 'pwned' > ${JSON.stringify(marker)}`;
    const charterNoCmds: CampaignCharter = { ...charter };
    delete (charterNoCmds as Record<string, unknown>).acceptanceCommands;

    const openReceipt = createAttestedReceipt({
      unitId: "u1",
      command: markerCmd,
      output: "",
      exitCode: 0,
    });

    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open", acceptanceCommands: [markerCmd] },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: charterNoCmds },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt: openReceipt,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);

    const replayRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(replayRes.status).toBe(0);
    expect(existsSync(marker)).toBe(false);
    const out = JSON.parse(replayRes.stdout);
    expect(out).toMatchObject({
      valid: true,
      total: 0,
      upgraded: 0,
      refused: 1,
    });
    expect(out.refusedReceipts).toHaveLength(1);
    expect(out.refusedReceipts[0]).toMatchObject({
      traceSeq: 4,
      unitId: "u1",
      command: markerCmd,
      charterRevision: 1,
      reason: "command is not authorized by the applicable approved charter revision",
    });
  });

  it("names the charter in a refusal reason only when an approved charter existed at that seq (review round 2, 6)", () => {
    const engCap = createCampaignEngineAdapter();
    const { campaignDir: dir, sessionId } = makeDisposableSessionCampaignDir();
    const cmd = "printf 'ok\\n'";
    const localCharter: CampaignCharter = { ...charter, acceptanceCommands: [cmd] };
    const receipt = createAttestedReceipt({ unitId: "u1", command: cmd, output: "ok\n", exitCode: 0 });
    // The verify arrives while the charter is proposed but not yet approved (DECISIONS).
    const { tracePath } = writePersistedTrace(dir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    writeSessionBindingForTrace(dir, tracePath, sessionId);
    const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.refusedReceipts).toHaveLength(1);
    const entry = out.refusedReceipts[0];
    expect(entry).toMatchObject({ traceSeq: 3, charterRevision: null });
    expect(entry.reason).toMatch(/no approved charter in effect \(campaign state [A-Z_]+\)/);
    expect(entry.reason).not.toMatch(/approved charter revision/);
  });

  it("emits replay on stdout without overwriting receipts.jsonl outside a disposable session dir, and rejects symlinks (F6)", () => {
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const cmd = "printf 'ok\\n'";
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };
    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "ok\n",
      exitCode: 0,
    });

    // 1. Non-session directory (e.g. skill-zero-campaign-cli-*): stdout succeeds, sidecar untouched (persisted: false)
    const nonSessionDir = makeTempDir();
    const { tracePath: nonSessionTrace } = writePersistedTrace(nonSessionDir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    const nonSessionReceiptsPath = join(nonSessionDir, "receipts.jsonl");
    const originalContent = `${formatVerifyReceiptLine(receipt)}\n`;
    writeFileSync(nonSessionReceiptsPath, originalContent, "utf8");

    const nonSessionRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", nonSessionTrace], {
      encoding: "utf8",
    });
    expect(nonSessionRes.status).toBe(1);
    const nonSessionOut = JSON.parse(nonSessionRes.stdout);
    // The session link is validated before any command runs: nothing is replayed.
    expect(nonSessionOut).toMatchObject({
      valid: false,
      status: "refused-session-link",
      upgraded: 0,
      unchanged: 0,
      replayed: false,
      persisted: false,
      sessionLink: { ok: false },
    });
    expect(typeof nonSessionOut.sessionLink.reason).toBe("string");
    expect(readFileSync(nonSessionReceiptsPath, "utf8")).toBe(originalContent);

    // 2. Symlinked campaign directory inside skill-summon-session-* -> persisted: false, target untouched
    const outsideDir = makeTempDir();
    const { tracePath: outsideTrace } = writePersistedTrace(outsideDir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    void outsideTrace;
    const outsideReceipts = join(outsideDir, "receipts.jsonl");
    writeFileSync(outsideReceipts, originalContent, "utf8");

    const fakeSession = mkdtempSync(join(tmpdir(), "skill-summon-session-"));
    cleanupDirs.push(fakeSession);
    const symlinkCampaignDir = join(fakeSession, "campaign");
    symlinkSync(outsideDir, symlinkCampaignDir);

    const symDirRes = spawnSync(
      process.execPath,
      [bin, "--campaign-replay-receipts", join(symlinkCampaignDir, "trace.jsonl")],
      { encoding: "utf8" },
    );
    expect(symDirRes.status).toBe(1);
    expect(JSON.parse(symDirRes.stdout)).toMatchObject({ valid: false, persisted: false });
    expect(readFileSync(outsideReceipts, "utf8")).toBe(originalContent);

    // 3. Symlinked receipts.jsonl inside a valid disposable session dir -> fails closed with exit 2
    const { campaignDir: validCampaignDir, sessionId: validSessionId } = makeDisposableSessionCampaignDir();
    const { tracePath: validTrace } = writePersistedTrace(validCampaignDir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    writeSessionBindingForTrace(validCampaignDir, validTrace, validSessionId);
    const symlinkTarget = join(makeTempDir(), "target-receipts.jsonl");
    writeFileSync(symlinkTarget, originalContent, "utf8");
    symlinkSync(symlinkTarget, join(validCampaignDir, "receipts.jsonl"));

    const symFileRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", validTrace], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(symFileRes.status).toBe(2);
    expect(symFileRes.stderr).toContain("regular file");
    expect(readFileSync(symlinkTarget, "utf8")).toBe(originalContent);

    // 4. Hard-linked receipts.jsonl inside a valid disposable session dir -> refuses without modifying external file (F6)
    const { campaignDir: hardLinkCampaignDir, sessionId: hardLinkSessionId } = makeDisposableSessionCampaignDir();
    const { tracePath: hardLinkTrace } = writePersistedTrace(hardLinkCampaignDir, [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ]);
    writeSessionBindingForTrace(hardLinkCampaignDir, hardLinkTrace, hardLinkSessionId);
    const externalFile = join(makeTempDir(), "external-receipts.jsonl");
    writeFileSync(externalFile, originalContent, "utf8");
    const hardLinkedReceipts = join(hardLinkCampaignDir, "receipts.jsonl");
    linkSync(externalFile, hardLinkedReceipts);

    const hardLinkRes = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", hardLinkTrace], {
      encoding: "utf8",
      env: envWithoutClaudeSession(),
    });
    expect(hardLinkRes.status).toBe(2);
    expect(hardLinkRes.stderr).toContain("hard-linked");
    expect(readFileSync(externalFile, "utf8")).toBe(originalContent);
    expect(readFileSync(hardLinkedReceipts, "utf8")).toBe(originalContent);
  });

  it("refuses to persist when session.json or session-binding.json is missing, mismatched, or bound to another session (F6b)", () => {
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const cmd = "printf 'ok\\n'";
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };
    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "ok\n",
      exitCode: 0,
    });
    const originalContent = `${formatVerifyReceiptLine(receipt)}\n`;
    const events = [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ];

    // 1. Missing session.json -> persisted: false, sidecar untouched
    {
      const { sessionRoot, campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");
      rmSync(join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE));

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }

    // 2. Missing session-binding.json -> persisted: false, sidecar untouched
    {
      const { campaignDir } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }

    // 3. Mismatched sessionId in session-binding.json -> persisted: false
    {
      const { campaignDir } = makeDisposableSessionCampaignDir({ sessionId: "session-real" });
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, "session-other");
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }

    // 4. Mismatched harnessSessionId between session.json and session-binding.json -> persisted: false
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir({
        harnessSessionId: "harness-a",
      });
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId, "harness-b");
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }

    // 5. Transplanted trace (traceSeq0Sha256 mismatch) -> persisted: false
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeFileSync(
        join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE),
        JSON.stringify({
          schema: CAMPAIGN_SESSION_BINDING_SCHEMA,
          sessionId,
          traceSeq0Sha256: "f".repeat(64),
        }),
        "utf8",
      );
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }

    // 6. Active CLAUDE_CODE_SESSION_ID does not match bound harnessSessionId -> persisted: false
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir({
        harnessSessionId: "owner-session",
      });
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId, "owner-session");
      writeFileSync(join(campaignDir, "receipts.jsonl"), originalContent, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_CODE_SESSION_ID: "other-session" },
      });
      expect(res.status).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ valid: false, status: "refused-session-link", persisted: false });
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(originalContent);
    }
  });

  it("runs no acceptance command and prints the reason when the session link is invalid (review 1)", () => {
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const buildEvents = (cmd: string) => {
      const localCharter: CampaignCharter = { ...charter, acceptanceCommands: [cmd] };
      const receipt = createAttestedReceipt({ unitId: "u1", command: cmd, output: "", exitCode: 0 });
      return {
        receipt,
        events: [
          { channel: "agent", op: "open" },
          { channel: "agent", op: "recon", recon },
          { channel: "agent", op: "propose", charter: localCharter },
          createCampaignOperatorEvent(opCap, {
            channel: "operator",
            op: "decide",
            action: "approve",
            charterRevision: 1,
          }),
          createCampaignEngineEvent(engCap, {
            channel: "engine",
            op: "verify",
            passed: true,
            clause: "verify-command",
            workUnit: "u1",
            closesUnit: true,
            receipt,
          }),
        ],
      };
    };

    // 1. Unbound session (no session-binding.json): the charter-named command must not run.
    {
      const { campaignDir } = makeDisposableSessionCampaignDir();
      const marker = join(campaignDir, "unbound-marker");
      const { receipt, events } = buildEvents(`touch '${marker}'`);
      const { tracePath } = writePersistedTrace(campaignDir, events);
      const original = `${formatVerifyReceiptLine(receipt)}\n`;
      writeFileSync(join(campaignDir, "receipts.jsonl"), original, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      const out = JSON.parse(res.stdout);
      expect(existsSync(marker)).toBe(false);
      expect(out).toMatchObject({
        valid: false,
        status: "refused-session-link",
        replayed: false,
        upgraded: 0,
        unchanged: 0,
        notReplayed: 1,
        persisted: false,
        sessionLink: { ok: false },
      });
      expect(out.sessionLink.reason).toMatch(/session-binding\.json/);
      expect(res.stderr).toContain(out.sessionLink.reason);
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(original);
    }

    // 2. Bound session, but CLAUDE_CODE_SESSION_ID differs from the bound harness id.
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir({ harnessSessionId: "owner-session" });
      const marker = join(campaignDir, "mismatch-marker");
      const { receipt, events } = buildEvents(`touch '${marker}'`);
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId, "owner-session");
      const original = `${formatVerifyReceiptLine(receipt)}\n`;
      writeFileSync(join(campaignDir, "receipts.jsonl"), original, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_CODE_SESSION_ID: "other-session" },
      });
      expect(res.status).toBe(1);
      const out = JSON.parse(res.stdout);
      expect(existsSync(marker)).toBe(false);
      expect(out).toMatchObject({
        valid: false,
        status: "refused-session-link",
        replayed: false,
        upgraded: 0,
        unchanged: 0,
        persisted: false,
        sessionLink: { ok: false },
      });
      expect(out.sessionLink.reason).toMatch(/harnessSessionId/);
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(original);

      // Control: with the matching id the same command runs and persists.
      const ok = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_CODE_SESSION_ID: "owner-session" },
      });
      expect(ok.status).toBe(0);
      const okOut = JSON.parse(ok.stdout);
      expect(okOut).toMatchObject({ valid: true, status: "replayed", replayed: true, persisted: true, sessionLink: { ok: true } });
      expect(existsSync(marker)).toBe(true);
    }

    // 3. The open recorded no session id (the session had no session.json then): the reason says so.
    {
      const { campaignDir, sessionRoot, sessionId } = makeDisposableSessionCampaignDir();
      const marker = join(campaignDir, "no-id-marker");
      const { receipt, events } = buildEvents(`touch '${marker}'`);
      const manifestFile = join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE);
      const manifestText = readFileSync(manifestFile, "utf8");
      rmSync(manifestFile);
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeFileSync(manifestFile, manifestText, "utf8");
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      writeFileSync(join(campaignDir, "receipts.jsonl"), `${formatVerifyReceiptLine(receipt)}\n`, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      const out = JSON.parse(res.stdout);
      expect(existsSync(marker)).toBe(false);
      expect(out.sessionLink.ok).toBe(false);
      expect(out.sessionLink.reason).toMatch(/recorded no session id/);
      expect(out.sessionLink.reason).not.toMatch(/not an accepted open/);
    }

    // 4. T5: CLAUDE_CODE_SESSION_ID is set, but session.json has no harnessSessionId -> refuses without running command.
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const marker = join(campaignDir, "missing-harness-id-marker");
      const { receipt, events } = buildEvents(`touch '${marker}'`);
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      const original = `${formatVerifyReceiptLine(receipt)}\n`;
      writeFileSync(join(campaignDir, "receipts.jsonl"), original, "utf8");

      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_CODE_SESSION_ID: "test-fixed" },
      });
      expect(res.status).toBe(1);
      const out = JSON.parse(res.stdout);
      expect(existsSync(marker)).toBe(false);
      expect(out).toMatchObject({
        valid: false,
        status: "refused-session-link",
        replayed: false,
        persisted: false,
        sessionLink: { ok: false },
      });
      expect(out.sessionLink.reason).toMatch(/harnessSessionId/);
      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe(original);
    }

    // 5. T6 (a): Invalid session link with NO sibling receipts.jsonl and 0 verify events -> exit 1, refused-session-link.
    {
      const dir = makeTempDir();
      const { tracePath } = writePersistedTrace(dir, [
        { channel: "agent", op: "open" },
        { channel: "agent", op: "recon", recon },
        { channel: "agent", op: "propose", charter },
        createCampaignOperatorEvent(opCap, {
          channel: "operator",
          op: "decide",
          action: "approve",
          charterRevision: 1,
        }),
      ]);
      const res = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", tracePath], {
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
      const out = JSON.parse(res.stdout);
      expect(out).toMatchObject({
        valid: false,
        status: "refused-session-link",
        schema: CAMPAIGN_SCHEMA_IDS.receipt,
        total: 0,
        replayed: false,
        upgraded: 0,
        unchanged: 0,
        notReplayed: 0,
        refused: 0,
        refusedReceipts: [],
        persisted: false,
        sessionLink: { ok: false },
      });
      expect(existsSync(join(dir, "receipts.jsonl"))).toBe(false);
    }

    // 6. T6 (b): Invalid session link with malformed AND mismatched sibling receipts.jsonl -> exit 1, refused-session-link (no throw).
    {
      const dirMalformed = makeTempDir();
      const { tracePath: malformedTrace } = writePersistedTrace(dirMalformed, [
        { channel: "agent", op: "open" },
      ]);
      writeFileSync(join(dirMalformed, "receipts.jsonl"), "not-valid-json\n", "utf8");
      const rMalformed = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", malformedTrace], {
        encoding: "utf8",
      });
      expect(rMalformed.status).toBe(1);
      expect(JSON.parse(rMalformed.stdout)).toMatchObject({
        valid: false,
        status: "refused-session-link",
        replayed: false,
        persisted: false,
        sessionLink: { ok: false },
      });

      const dirMismatch = makeTempDir();
      const { receipt, events } = buildEvents("printf 'ok\\n'");
      const { tracePath: mismatchTrace } = writePersistedTrace(dirMismatch, events);
      writeFileSync(
        join(dirMismatch, "receipts.jsonl"),
        `${formatVerifyReceiptLine({ ...receipt, unitId: "wrong-unit" })}\n`,
        "utf8",
      );
      const rMismatch = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", mismatchTrace], {
        encoding: "utf8",
      });
      expect(rMismatch.status).toBe(1);
      expect(JSON.parse(rMismatch.stdout)).toMatchObject({
        valid: false,
        status: "refused-session-link",
        replayed: false,
        persisted: false,
        sessionLink: { ok: false },
      });
    }
  });

  it("fails closed and cleans temp file when campaign directory dev/ino changes before rename (F6c)", () => {
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const cmd = "printf 'ok\\n'";
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };
    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "ok\n",
      exitCode: 0,
    });
    const originalContent = `${formatVerifyReceiptLine(receipt)}\n`;
    const events = [
      { channel: "agent", op: "open" },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ];

    // 1. Directory replaced by a new directory (different inode) before rename
    {
      const { sessionRoot, campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      const receiptsPath = join(campaignDir, "receipts.jsonl");
      writeFileSync(receiptsPath, originalContent, "utf8");

      const parsedTrace = parseCampaignTraceLines(readFileSync(tracePath, "utf8"));
      const seq0Sha = parsedTrace.ok ? computeCampaignTraceSeq0Sha256(parsedTrace.lines[0]!) : undefined;
      const initialLink = validateCampaignSessionLink(tracePath, {
        expectedTraceSeq0Sha256: seq0Sha,
        env: envWithoutClaudeSession(),
      });
      expect(initialLink.ok).toBe(true);
      if (!initialLink.ok) throw new Error(initialLink.reason);

      const fd = openSync(receiptsPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const readStat = fstatSync(fd);
      closeSync(fd);

      const swappedDir = join(sessionRoot, "campaign-moved");
      const replacementDir = join(sessionRoot, "campaign-replacement");
      mkdirSync(replacementDir, { recursive: true });
      writeFileSync(join(replacementDir, "receipts.jsonl"), "untouched\n", "utf8");

      expect(() =>
        commitReplayedReceiptsAtomically({
          tracePath,
          initialLink,
          readStat,
          content: "updated\n",
          expectedTraceSeq0Sha256: seq0Sha,
          beforeRenameHook: () => {
            renameSync(campaignDir, swappedDir);
            renameSync(replacementDir, campaignDir);
          },
        }),
      ).toThrow(/campaign directory identity changed/u);

      expect(readFileSync(join(campaignDir, "receipts.jsonl"), "utf8")).toBe("untouched\n");
      expect(readdirSync(campaignDir).filter((f) => f.startsWith(".receipts.jsonl.tmp-"))).toEqual([]);
      expect(readdirSync(swappedDir).filter((f) => f.startsWith(".receipts.jsonl.tmp-"))).toEqual([]);
    }

    // 2. Directory replaced by a symlink to an external directory before rename
    {
      const { sessionRoot, campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      const receiptsPath = join(campaignDir, "receipts.jsonl");
      writeFileSync(receiptsPath, originalContent, "utf8");

      const parsedTrace = parseCampaignTraceLines(readFileSync(tracePath, "utf8"));
      const seq0Sha = parsedTrace.ok ? computeCampaignTraceSeq0Sha256(parsedTrace.lines[0]!) : undefined;
      const initialLink = validateCampaignSessionLink(tracePath, {
        expectedTraceSeq0Sha256: seq0Sha,
        env: envWithoutClaudeSession(),
      });
      expect(initialLink.ok).toBe(true);
      if (!initialLink.ok) throw new Error(initialLink.reason);

      const fd = openSync(receiptsPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const readStat = fstatSync(fd);
      closeSync(fd);

      const externalDir = makeTempDir();
      writeFileSync(join(externalDir, "receipts.jsonl"), "external-untouched\n", "utf8");
      const movedAway = join(sessionRoot, "campaign-original");

      expect(() =>
        commitReplayedReceiptsAtomically({
          tracePath,
          initialLink,
          readStat,
          content: "updated\n",
          expectedTraceSeq0Sha256: seq0Sha,
          beforeRenameHook: () => {
            renameSync(campaignDir, movedAway);
            symlinkSync(externalDir, campaignDir);
          },
        }),
      ).toThrow(/campaign directory identity changed/u);

      expect(readFileSync(join(externalDir, "receipts.jsonl"), "utf8")).toBe("external-untouched\n");
      expect(readdirSync(externalDir).filter((f) => f.startsWith(".receipts.jsonl.tmp-"))).toEqual([]);
      expect(readdirSync(movedAway).filter((f) => f.startsWith(".receipts.jsonl.tmp-"))).toEqual([]);
    }

    // 3. Write failure after opening temp file still cleans up the partial temp file
    {
      const { campaignDir, sessionId } = makeDisposableSessionCampaignDir();
      const { tracePath } = writePersistedTrace(campaignDir, events);
      writeSessionBindingForTrace(campaignDir, tracePath, sessionId);
      const receiptsPath = join(campaignDir, "receipts.jsonl");
      writeFileSync(receiptsPath, originalContent, "utf8");

      const parsedTrace = parseCampaignTraceLines(readFileSync(tracePath, "utf8"));
      const seq0Sha = parsedTrace.ok ? computeCampaignTraceSeq0Sha256(parsedTrace.lines[0]!) : undefined;
      const initialLink = validateCampaignSessionLink(tracePath, {
        expectedTraceSeq0Sha256: seq0Sha,
        env: envWithoutClaudeSession(),
      });
      expect(initialLink.ok).toBe(true);
      if (!initialLink.ok) throw new Error(initialLink.reason);

      const fd = openSync(receiptsPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const readStat = fstatSync(fd);
      closeSync(fd);

      const throwingContent = {
        [Symbol.toPrimitive]() {
          throw new Error("simulated disk-full write failure");
        },
      } as unknown as string;

      expect(() =>
        commitReplayedReceiptsAtomically({
          tracePath,
          initialLink,
          readStat,
          content: throwingContent,
          expectedTraceSeq0Sha256: seq0Sha,
        }),
      ).toThrow();

      expect(readFileSync(receiptsPath, "utf8")).toBe(originalContent);
      expect(readdirSync(campaignDir).filter((f) => f.startsWith(".receipts.jsonl.tmp-"))).toEqual([]);
    }
  });

  it("refuses cross-session trace transplant even when both sessions share identical goal/open payload (F6b)", () => {
    const opCap = createCampaignOperatorAdapter();
    const engCap = createCampaignEngineAdapter();
    const cmd = "printf 'ok\\n'";
    const localCharter: CampaignCharter = {
      ...charter,
      acceptanceCommands: [cmd],
    };
    const receipt = createAttestedReceipt({
      unitId: "u1",
      command: cmd,
      output: "ok\n",
      exitCode: 0,
    });

    const sessionA = makeDisposableSessionCampaignDir();
    const eventsA = [
      { channel: "agent", op: "open", sessionId: sessionA.sessionId },
      { channel: "agent", op: "recon", recon },
      { channel: "agent", op: "propose", charter: localCharter },
      createCampaignOperatorEvent(opCap, {
        channel: "operator",
        op: "decide",
        action: "approve",
        charterRevision: 1,
      }),
      createCampaignEngineEvent(engCap, {
        channel: "engine",
        op: "verify",
        passed: true,
        clause: "verify-command",
        workUnit: "u1",
        closesUnit: true,
        receipt,
      }),
    ];
    const { tracePath: traceA, evidencePath: evidenceA } = writePersistedTrace(
      sessionA.campaignDir,
      eventsA,
    );
    writeSessionBindingForTrace(sessionA.campaignDir, traceA, sessionA.sessionId);
    const receiptsA = join(sessionA.campaignDir, "receipts.jsonl");
    writeFileSync(receiptsA, `${formatVerifyReceiptLine(receipt)}\n`, "utf8");

    const sessionB = makeDisposableSessionCampaignDir();
    const { tracePath: traceB } = writePersistedTrace(sessionB.campaignDir, [
      { channel: "agent", op: "open", sessionId: sessionB.sessionId },
    ]);
    writeSessionBindingForTrace(sessionB.campaignDir, traceB, sessionB.sessionId);
    expect(validateCampaignSessionLink(traceB, { env: envWithoutClaudeSession() })).toMatchObject({ ok: true, sessionId: sessionB.sessionId });

    // Transplant sessionA's trace, evidence, and receipts into sessionB (keeping sessionB's binding)
    writeFileSync(traceB, readFileSync(traceA, "utf8"), "utf8");
    writeFileSync(join(sessionB.campaignDir, "evidence.jsonl"), readFileSync(evidenceA, "utf8"), "utf8");
    const receiptsB = join(sessionB.campaignDir, "receipts.jsonl");
    const transplantedReceiptsRaw = readFileSync(receiptsA, "utf8");
    writeFileSync(receiptsB, transplantedReceiptsRaw, "utf8");

    expect(validateCampaignSessionLink(traceB)).toMatchObject({ ok: false });
    const resWithB = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", traceB], {
      encoding: "utf8",
    });
    expect(resWithB.status).toBe(1);
    expect(JSON.parse(resWithB.stdout)).toMatchObject({ valid: false, persisted: false });
    expect(readFileSync(receiptsB, "utf8")).toBe(transplantedReceiptsRaw);

    // Also transplant sessionA's session-binding.json into sessionB -> still refused
    writeFileSync(
      join(sessionB.campaignDir, CAMPAIGN_SESSION_BINDING_FILE),
      readFileSync(join(sessionA.campaignDir, CAMPAIGN_SESSION_BINDING_FILE), "utf8"),
      "utf8",
    );
    const resWithABinding = spawnSync(process.execPath, [bin, "--campaign-replay-receipts", traceB], {
      encoding: "utf8",
    });
    expect(resWithABinding.status).toBe(1);
    expect(JSON.parse(resWithABinding.stdout)).toMatchObject({ valid: false, persisted: false });
    expect(readFileSync(receiptsB, "utf8")).toBe(transplantedReceiptsRaw);
  });
});
