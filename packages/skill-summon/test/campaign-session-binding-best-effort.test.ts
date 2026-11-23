import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

// Fault injection: while `failBindingRename.on` is set, renaming onto session-binding.json fails.
const failBindingRename = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    default: actual,
    rename: async (from: string, to: string) => {
      if (failBindingRename.on && String(to).endsWith("session-binding.json")) {
        throw new Error("injected binding rename failure");
      }
      return actual.rename(from, to);
    },
  };
});
import {
  CampaignStates,
  CAMPAIGN_SESSION_BINDING_FILE,
  CAMPAIGN_SESSION_MANIFEST_FILE,
  computeCampaignTraceSeq0Sha256,
  parseCampaignSessionBinding,
  parseCampaignTraceLines,
} from "skill-zero";

import { CampaignStore } from "../src/index.js";
import { CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE } from "../src/campaign/store.js";
import { openSession, type SummonSession } from "../src/summon/session.js";

const tempDirs: string[] = [];

async function makeSession(): Promise<SummonSession> {
  const session = await openSession();
  tempDirs.push(session.root);
  return session;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      chmodSync(path.join(dir, CAMPAIGN_SESSION_MANIFEST_FILE), 0o600);
    } catch {
      // already gone
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

const GOAL = {
  goal: "Bind a campaign to its session",
  workUniverse: ["packages/skill-summon/src/campaign"],
  repositories: ["gaia-research/gaia-skill-heaven"],
  acceptanceCommands: ["npm run typecheck"],
  humanOnlyOperations: ["merge"],
  stopConditions: ["any failed verification check"],
};

describe("session binding is a best-effort step after the committed open (review 2)", () => {
  it("a failed binding write leaves the store healthy and the open committed, and the next load binds the campaign", async () => {
    const session = await makeSession();
    const bindingPath = path.join(session.root, CAMPAIGN_DIR_NAME, CAMPAIGN_SESSION_BINDING_FILE);

    const store = await CampaignStore.load(session.root);
    failBindingRename.on = true;
    let result;
    try {
      result = await store.openCampaign(GOAL);
    } finally {
      failBindingRename.on = false;
    }
    expect(result.entry.accepted).toBe(true);
    expect(store.corrupted).toBe(false);
    expect(store.error).toBeUndefined();
    expect(existsSync(bindingPath)).toBe(false);

    // The open is committed: the trace holds it and a fresh load is healthy.
    const traceRaw = readFileSync(path.join(session.root, CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE), "utf8");
    expect(traceRaw.trim().split("\n")).toHaveLength(1);
    failBindingRename.on = true;
    let stillFailing;
    try {
      stillFailing = await CampaignStore.load(session.root);
    } finally {
      failBindingRename.on = false;
    }
    expect(stillFailing.corrupted).toBe(false);
    expect(stillFailing.state.state).toBe(CampaignStates.recon);
    expect(existsSync(bindingPath)).toBe(false);

    // Once writes work again, the next load repairs the missing binding.
    const recovered = await CampaignStore.load(session.root);
    expect(recovered.corrupted).toBe(false);
    expect(existsSync(bindingPath)).toBe(true);
  });

  it("a crash between the committed open and the binding write is repaired on load and binds to trace line 0", async () => {
    const session = await makeSession();
    const campaignDir = path.join(session.root, CAMPAIGN_DIR_NAME);
    const bindingPath = path.join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE);

    const store = await CampaignStore.load(session.root);
    await store.openCampaign(GOAL);
    expect(existsSync(bindingPath)).toBe(true);

    // Simulate the crash: everything committed, binding never written.
    rmSync(bindingPath);
    expect(existsSync(bindingPath)).toBe(false);

    const reloaded = await CampaignStore.load(session.root);
    expect(reloaded.corrupted).toBe(false);
    expect(existsSync(bindingPath)).toBe(true);

    const manifest = JSON.parse(
      readFileSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), "utf8"),
    ) as { id: string };
    const parsedTrace = parseCampaignTraceLines(
      readFileSync(path.join(campaignDir, CAMPAIGN_TRACE_FILE), "utf8"),
    );
    expect(parsedTrace.ok).toBe(true);
    if (!parsedTrace.ok) return;
    const binding = JSON.parse(readFileSync(bindingPath, "utf8")) as unknown;
    const parsedBinding = parseCampaignSessionBinding(binding);
    expect(parsedBinding).not.toBeNull();
    if (parsedBinding === null) return;
    expect(parsedBinding.sessionId).toBe(manifest.id);
    expect(parsedBinding.traceSeq0Sha256).toBe(
      computeCampaignTraceSeq0Sha256(parsedTrace.lines[0]!),
    );

    // Loading again never rewrites an existing binding.
    const before = readFileSync(bindingPath, "utf8");
    await CampaignStore.load(session.root);
    expect(readFileSync(bindingPath, "utf8")).toBe(before);
  });

  it("T4 (F23): binding helpers are private to store.ts and CampaignStore refuses unvalidated roots before any binding write", async () => {
    const storeModule = (await import("../src/campaign/store.js")) as Record<string, unknown>;
    expect(storeModule.ensureCampaignSessionBindingBestEffort).toBeUndefined();
    expect(storeModule.writeCampaignSessionBindingIfPresent).toBeUndefined();

    const unvalidatedDir = await mkdtemp(path.join(tmpdir(), "not-a-session-root-"));
    tempDirs.push(unvalidatedDir);
    await expect(CampaignStore.load(unvalidatedDir)).rejects.toThrow(
      /not a direct child of the OS temp directory|not a disposable session directory|not an existing disposable session directory/u,
    );
    expect(
      existsSync(path.join(unvalidatedDir, CAMPAIGN_DIR_NAME, CAMPAIGN_SESSION_BINDING_FILE)),
    ).toBe(false);
  });
});
