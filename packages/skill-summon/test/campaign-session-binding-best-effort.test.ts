import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import {
  AgentOps,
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

const canChmodBlock = process.getuid?.() !== 0;

describe("session binding is a best-effort step after the committed open (review 2)", () => {
  it.skipIf(!canChmodBlock)(
    "a failed binding write leaves the store healthy and the open committed, and the next load binds the campaign",
    async () => {
      const session = await makeSession();
      const manifestPath = path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE);
      const bindingPath = path.join(session.root, CAMPAIGN_DIR_NAME, CAMPAIGN_SESSION_BINDING_FILE);
      chmodSync(manifestPath, 0o000);

      const store = await CampaignStore.load(session.root);
      const result = await store.append({ channel: "agent", op: AgentOps.open });
      expect(result.entry.accepted).toBe(true);
      expect(store.corrupted).toBe(false);
      expect(store.error).toBeUndefined();
      expect(existsSync(bindingPath)).toBe(false);

      // The open is committed: the trace holds it and a fresh load is healthy.
      const traceRaw = readFileSync(path.join(session.root, CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE), "utf8");
      expect(traceRaw.trim().split("\n")).toHaveLength(1);
      const stillBlocked = await CampaignStore.load(session.root);
      expect(stillBlocked.corrupted).toBe(false);
      expect(stillBlocked.state.state).toBe(CampaignStates.recon);
      expect(existsSync(bindingPath)).toBe(false);

      // Once the manifest is readable again, the next load repairs the missing binding.
      chmodSync(manifestPath, 0o600);
      const recovered = await CampaignStore.load(session.root);
      expect(recovered.corrupted).toBe(false);
      expect(existsSync(bindingPath)).toBe(true);
    },
  );

  it("a crash between the committed open and the binding write is repaired on load and binds to trace line 0", async () => {
    const session = await makeSession();
    const campaignDir = path.join(session.root, CAMPAIGN_DIR_NAME);
    const bindingPath = path.join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE);

    const store = await CampaignStore.load(session.root);
    await store.append({ channel: "agent", op: AgentOps.open });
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
});
