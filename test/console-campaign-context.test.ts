import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  DecisionActions,
  EngineOps,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
  createCampaignOperatorAdapter,
  createCampaignOperatorEvent,
} from "../packages/core/src/index.js";
import { executeOpen } from "../packages/skill-summon/src/campaign/ops/open.js";
import { executePropose } from "../packages/skill-summon/src/campaign/ops/propose.js";
import { executeRecon } from "../packages/skill-summon/src/campaign/ops/recon.js";
import { readSessionCampaignDigest } from "../packages/skill-summon/src/campaign/ops/status.js";
import { CampaignStore } from "../packages/skill-summon/src/campaign/store.js";
import { InMemoryGaiaRegistrySource } from "../packages/skill-summon/src/data/source.js";
import { GaiaService } from "../packages/skill-summon/src/service.js";
import { openSession, SummonSession } from "../packages/skill-summon/src/summon/session.js";
import {
  CAMPAIGN_CONTEXT_SOURCES,
  campaignContextOutput,
  findLiveCampaignRoot,
  isDisposableSessionRoot,
} from "../plugins/skill-heaven-console/scripts/campaign-context.mjs";
import { authorityHits } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const ROOT = join(import.meta.dirname, "..");
const SCRIPT = join(ROOT, "plugins", "skill-heaven-console", "scripts", "campaign-context.mjs");

const createdDirs: string[] = [];

function makeTempDir(prefix = "u7-hook-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

function makeRegistryService(): GaiaService {
  return new GaiaService(
    new InMemoryGaiaRegistrySource({
      generic: { generatedAt: "2026-09-08T00:00:00Z", skills: [] },
      named: { generatedAt: "2026-09-08T00:00:00Z", buckets: {} },
    }),
    { sourceUrl: "https://gaiaskilltree.com", now: () => new Date("2026-11-22T00:00:00Z") },
  );
}

async function seedExecutingCampaign(tempRoot: string, harnessSessionId: string) {
  const session = await openSession({ tempRoot, harnessSessionId });
  const openRes = await executeOpen(session, {
    goal: "U7 hook parity test",
    workUniverse: ["plugins/skill-heaven-console"],
    repositories: ["gaia-research/gaia-skill-heaven"],
    acceptanceCommands: ["npm test"],
    humanOnlyOperations: ["merge"],
    stopConditions: ["all tests pass"],
  });
  expect(openRes.ok).toBe(true);

  const service = makeRegistryService();
  const reconRes = await executeRecon(service, session, {
    gaps: ["obra/systematic-debugging"],
    surface: "any",
    limit: 1,
  });
  expect(reconRes.ok).toBe(true);
  if (!reconRes.ok) throw new Error("recon failed");

  const cardRef = reconRes.recon.gaps[0]!.candidates[0]!.cardRef;
  const proposeRes = await executePropose(session, {
    reconId: reconRes.recon.reconId,
    phases: ["execution"],
    arsenal: [{ cardRef, phase: "execution" }],
    recoverLimit: 1,
    reopenLimit: 1,
    sessionRetention: 24,
    queue: [
      { id: "u-1", skill: "obra/systematic-debugging", reconCitation: cardRef, phase: "execution" },
    ],
  });
  expect(proposeRes.ok).toBe(true);
  if (!proposeRes.ok) throw new Error("propose failed");

  const cap = createCampaignOperatorAdapter();
  const store = await CampaignStore.load(session.root, {
    authorize: (ev) => ev.op === OperatorVerbs.decide,
  });
  const decideEvent = {
    channel: "operator" as const,
    op: OperatorVerbs.decide,
    action: DecisionActions.approve,
    charterRevision: store.state.charterRevision,
    attribution: OPERATOR_ATTRIBUTION,
    operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
    multiplexed: false,
    optIn: false,
  };
  const stepRes = await store.append(createCampaignOperatorEvent(cap, decideEvent));
  expect(stepRes.entry.accepted).toBe(true);
  expect(store.state.state).toBe("EXECUTING");
  return { session, store };
}

function snapshotTree(dir: string): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (cur: string) => {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      const st = statSync(full);
      out.set(full, st.mtimeMs);
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return out;
}

afterEach(() => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Console SessionStart (resume|compact) campaign-context hook", () => {
  test("source check: strictly read-only, uses only node:* built-ins", () => {
    const src = readFileSync(SCRIPT, "utf8");
    expect(src).not.toMatch(/\b(writeFile|appendFile|mkdir|rm|unlink|rename|child_process|fetch\(|https?:\/\/|\.claude)\b/);
    expect(src).not.toMatch(/from\s+["'](?!node:)[^"']+["']/);
  });

  test("emits nothing on startup/clear or when session has no campaign", async () => {
    const tempRoot = makeTempDir();
    const session = await openSession({ tempRoot, harnessSessionId: "sid-no-campaign" });

    for (const source of ["startup", "clear", undefined, "unknown"]) {
      expect(
        await campaignContextOutput({
          env: { CLAUDE_CODE_SESSION_ID: "sid-no-campaign", SKILL_SUMMON_SESSION: session.root },
          source,
          tempRoot,
        }),
      ).toBe("");
    }

    for (const source of CAMPAIGN_CONTEXT_SOURCES) {
      expect(
        await campaignContextOutput({
          env: { CLAUDE_CODE_SESSION_ID: "sid-no-campaign", SKILL_SUMMON_SESSION: session.root },
          source,
          tempRoot,
        }),
      ).toBe("");
      expect(
        await campaignContextOutput({
          env: { CLAUDE_CODE_SESSION_ID: "sid-missing-index" },
          source,
          tempRoot,
        }),
      ).toBe("");
    }
  });

  test("emits nothing for another session id (both SKILL_SUMMON_SESSION and U0b index)", async () => {
    const tempRoot = makeTempDir();
    const { session } = await seedExecutingCampaign(tempRoot, "sid-owner");

    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-other", SKILL_SUMMON_SESSION: session.root },
        source: "compact",
        tempRoot,
      }),
    ).toBe("");
    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-other" },
        source: "resume",
        tempRoot,
      }),
    ).toBe("");
    // Mismatched env vs stdin session_id fails closed
    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-owner" },
        sessionId: "sid-other",
        source: "resume",
        tempRoot,
      }),
    ).toBe("");
    // Missing both env and stdin session_id fails closed
    expect(
      await campaignContextOutput({
        env: { SKILL_SUMMON_SESSION: session.root },
        source: "compact",
        tempRoot,
      }),
    ).toBe("");
  });

  test("emits nothing when root fails disposable-root, symlink, or integrity checks", async () => {
    const tempRoot = makeTempDir();
    const { session } = await seedExecutingCampaign(tempRoot, "sid-sec");

    // 1. Wrong prefix / outside tempRoot
    const badPrefix = join(tempRoot, "not-a-session-dir");
    mkdirSync(badPrefix);
    expect(isDisposableSessionRoot(badPrefix, tempRoot)).toBe(false);
    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-sec", SKILL_SUMMON_SESSION: badPrefix },
        source: "compact",
        tempRoot,
      }),
    ).toBe("");

    // 2. Symlinked session root
    const symlinkRoot = join(tempRoot, "skill-summon-session-symlink");
    symlinkSync(session.root, symlinkRoot);
    expect(
      await findLiveCampaignRoot({
        env: { CLAUDE_CODE_SESSION_ID: "sid-sec", SKILL_SUMMON_SESSION: symlinkRoot },
        tempRoot,
      }),
    ).toBeNull();

    // 3. Tampered trace.jsonl
    const { session: tamperedSession } = await seedExecutingCampaign(tempRoot, "sid-tamper");
    const tracePath = join(tamperedSession.root, "campaign", "trace.jsonl");
    writeFileSync(tracePath, `${readFileSync(tracePath, "utf8").trimEnd()} \n`, "utf8");
    // Corrupt last line JSON
    writeFileSync(tracePath, "{corrupt}\n", "utf8");
    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-tamper", SKILL_SUMMON_SESSION: tamperedSession.root },
        source: "compact",
        tempRoot,
      }),
    ).toBe("");

    // 4. Symlinked status.json
    const { session: symStatusSession } = await seedExecutingCampaign(tempRoot, "sid-sym-status");
    const statusPath = join(symStatusSession.root, "campaign", "status.json");
    const outsideStatus = join(tempRoot, "outside-status.json");
    writeFileSync(outsideStatus, readFileSync(statusPath, "utf8"), "utf8");
    rmSync(statusPath);
    symlinkSync(outsideStatus, statusPath);
    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-sym-status", SKILL_SUMMON_SESSION: symStatusSession.root },
        source: "resume",
        tempRoot,
      }),
    ).toBe("");
  });

  test("emits nothing when campaign is in a terminal state (STOPPED_BY_USER)", async () => {
    const tempRoot = makeTempDir();
    const { session } = await seedExecutingCampaign(tempRoot, "sid-terminal");
    const store = await CampaignStore.load(session.root, {
      authorize: (ev) => ev.op === OperatorVerbs.decide || ev.op === OperatorVerbs.stop,
    });
    const cap = createCampaignOperatorAdapter();
    await store.append(
      createCampaignOperatorEvent(cap, { channel: "operator", op: OperatorVerbs.stop }),
    );
    expect(store.state.state).toBe("STOPPED_BY_USER");

    expect(
      await campaignContextOutput({
        env: { CLAUDE_CODE_SESSION_ID: "sid-terminal", SKILL_SUMMON_SESSION: session.root },
        source: "resume",
        tempRoot,
      }),
    ).toBe("");
  });

  test("prints exact L1 digest on live campaign for compact (live PID) and resume (dead PID) via U0b index, without mutating disk", async () => {
    const tempRoot = makeTempDir();
    const sid = "sid-live-parity";
    const { session } = await seedExecutingCampaign(tempRoot, sid);
    const expected = await readSessionCampaignDigest(session.root);
    expect(expected).not.toBeNull();

    // Authority / copy checks on the digest itself
    expect(authorityHits(expected!.text)).toEqual([]);
    expect(expected!.text.toLowerCase()).not.toContain("ratify");
    expect(expected!.text.toLowerCase()).not.toContain("armed");

    const beforeTree = snapshotTree(tempRoot);

    // Compact with live PID (via U0b index, no SKILL_SUMMON_SESSION)
    const compactRaw = await campaignContextOutput({
      env: { CLAUDE_CODE_SESSION_ID: sid },
      source: "compact",
      tempRoot,
    });
    expect(JSON.parse(compactRaw)).toEqual({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: expected!.text,
      },
    });

    // Simulate dead PID in session.json for resume
    const manifestPath = join(session.root, "session.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.pid = 99999999;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    const resumeRaw = await campaignContextOutput({
      env: {},
      sessionId: sid,
      source: "resume",
      tempRoot,
    });
    expect(JSON.parse(resumeRaw)).toEqual({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: expected!.text,
      },
    });

    // Confirm no extra files were created (read-only proof)
    const afterTree = snapshotTree(tempRoot);
    // Only manifestPath was touched by our test's dead-PID simulation
    afterTree.delete(manifestPath);
    beforeTree.delete(manifestPath);
    expect([...afterTree.keys()].sort()).toEqual([...beforeTree.keys()].sort());
  });

  test("real child-process execution via stdin JSON", async () => {
    const sid = "sid-cli-exec";
    // Use real os.tmpdir() since CLI entrypoint uses default tmpdir()
    const { session } = await seedExecutingCampaign(tmpdir(), sid);
    createdDirs.push(session.root);
    const expected = await readSessionCampaignDigest(session.root);

    const out = execFileSync(process.execPath, [SCRIPT], {
      input: JSON.stringify({ hook_event_name: "SessionStart", source: "compact", session_id: sid }),
      env: { PATH: process.env.PATH ?? "", TMPDIR: tmpdir(), SKILL_SUMMON_SESSION: session.root },
    }).toString();
    expect(JSON.parse(out)).toEqual({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: expected!.text,
      },
    });

    const startupOut = execFileSync(process.execPath, [SCRIPT], {
      input: JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: sid }),
      env: { PATH: process.env.PATH ?? "", TMPDIR: tmpdir(), SKILL_SUMMON_SESSION: session.root },
    }).toString();
    expect(startupOut).toBe("");
  });
});
