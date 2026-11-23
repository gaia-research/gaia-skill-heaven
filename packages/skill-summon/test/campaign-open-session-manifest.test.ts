import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import {
  CAMPAIGN_SESSION_BINDING_FILE,
  CAMPAIGN_SESSION_MANIFEST_FILE,
  CampaignStates,
} from "skill-zero";

import { CampaignStore, executeOpen } from "../src/index.js";
import { CAMPAIGN_DIR_NAME, CAMPAIGN_TRACE_FILE } from "../src/campaign/store.js";
import { openSession, type SummonSession } from "../src/summon/session.js";

const GOAL = {
  goal: "Open a campaign with a session manifest check",
  workUniverse: ["packages/skill-summon/src/campaign"],
  repositories: ["gaia-research/gaia-skill-heaven"],
  acceptanceCommands: ["npm run typecheck"],
  humanOnlyOperations: ["merge"],
  stopConditions: ["any failed verification check"],
};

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
      // gone
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

const campaignFile = (session: SummonSession, file: string): string =>
  path.join(session.root, CAMPAIGN_DIR_NAME, file);

describe("open and the session manifest (review round 2, findings 2b and 4)", () => {
  it("refuses a malformed session.json with a result code and appends nothing", async () => {
    const session = await makeSession();
    writeFileSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), "{not json", "utf8");

    const result = await executeOpen(session, GOAL);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("session-manifest-unavailable");
    expect(result.error.message).toMatch(/session\.json/);
    expect(result.error.message).toMatch(/not valid JSON/);
    expect(existsSync(campaignFile(session, CAMPAIGN_TRACE_FILE))).toBe(false);
    expect((await CampaignStore.load(session.root)).state.state).toBe(CampaignStates.unarmed);
  });

  it("refuses a session.json without an id", async () => {
    const session = await makeSession();
    writeFileSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), "{}", "utf8");
    const result = await executeOpen(session, GOAL);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("session-manifest-unavailable");
    expect(existsSync(campaignFile(session, CAMPAIGN_TRACE_FILE))).toBe(false);
  });

  it.skipIf(process.getuid?.() === 0)(
    "refuses an unreadable session.json without throwing",
    async () => {
      const session = await makeSession();
      chmodSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), 0o000);
      const result = await executeOpen(session, GOAL);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("session-manifest-unavailable");
      expect(result.error.message).toMatch(/could not be read/);
      expect(existsSync(campaignFile(session, CAMPAIGN_TRACE_FILE))).toBe(false);
    },
  );

  it("opens without a session id when session.json is absent, says so, and never binds it (load repair included)", async () => {
    const session = await makeSession();
    rmSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE));

    const result = await executeOpen(session, GOAL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.session.sessionId).toBeNull();
    expect(result.session.note).toMatch(/no session\.json/);
    expect(result.session.note).toMatch(/unbound/);

    const trace = readFileSync(campaignFile(session, CAMPAIGN_TRACE_FILE), "utf8");
    expect(trace).not.toContain("sessionId");
    expect(existsSync(campaignFile(session, CAMPAIGN_SESSION_BINDING_FILE))).toBe(false);

    // A manifest that appears later must not bind a campaign that recorded no id.
    writeFileSync(
      path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE),
      JSON.stringify({ id: "late-session" }),
      "utf8",
    );
    const reloaded = await CampaignStore.load(session.root);
    expect(reloaded.corrupted).toBe(false);
    expect(existsSync(campaignFile(session, CAMPAIGN_SESSION_BINDING_FILE))).toBe(false);
  });

  it("records the session id and binds the campaign when session.json is usable", async () => {
    const session = await makeSession();
    const result = await executeOpen(session, GOAL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const manifest = JSON.parse(
      readFileSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), "utf8"),
    ) as { id: string };
    expect(result.session).toEqual({ sessionId: manifest.id });
    expect(existsSync(campaignFile(session, CAMPAIGN_SESSION_BINDING_FILE))).toBe(true);
  });

  it("refuses with session-manifest-unavailable without appending when an existing campaign has an unavailable session.json", async () => {
    const session = await makeSession();
    const opened = await executeOpen(session, GOAL);
    expect(opened.ok).toBe(true);

    const tracePath = campaignFile(session, CAMPAIGN_TRACE_FILE);
    const traceBefore = readFileSync(tracePath, "utf8");

    writeFileSync(path.join(session.root, CAMPAIGN_SESSION_MANIFEST_FILE), "{corrupt", "utf8");
    const secondOpen = await executeOpen(session, GOAL);
    expect(secondOpen.ok).toBe(false);
    if (secondOpen.ok) return;
    expect(secondOpen.error.code).toBe("session-manifest-unavailable");
    expect(readFileSync(tracePath, "utf8")).toBe(traceBefore);
  });
});
