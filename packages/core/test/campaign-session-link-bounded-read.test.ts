import { truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const fsHooks = vi.hoisted(() => ({
  beforeOpenSync: undefined as ((targetPath: string) => void) | undefined,
  onReadSync: undefined as
    | ((
        fd: number,
        actual: () => number,
      ) => number)
    | undefined,
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync(
      targetPath: Parameters<typeof actual.openSync>[0],
      flags: Parameters<typeof actual.openSync>[1],
      mode?: Parameters<typeof actual.openSync>[2],
    ) {
      if (fsHooks.beforeOpenSync) {
        fsHooks.beforeOpenSync(String(targetPath));
      }
      return actual.openSync(targetPath, flags, mode);
    },
    readSync(
      fd: number,
      buffer: NodeJS.ArrayBufferView,
      offsetOrOpts?: number | Record<string, unknown>,
      length?: number,
      position?: number | bigint | null,
    ) {
      const actualCall = () =>
        typeof offsetOrOpts === "object" && offsetOrOpts !== null
          ? actual.readSync(fd, buffer, offsetOrOpts)
          : actual.readSync(
              fd,
              buffer,
              offsetOrOpts ?? 0,
              length ?? buffer.byteLength,
              position ?? null,
            );
      if (fsHooks.onReadSync) {
        return fsHooks.onReadSync(fd, actualCall);
      }
      return actualCall();
    },
  };
});

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentOps,
  CAMPAIGN_SESSION_BINDING_FILE,
  CAMPAIGN_SESSION_BINDING_SCHEMA,
  CAMPAIGN_SESSION_MANIFEST_FILE,
  computeCampaignTraceSeq0Sha256,
  formatCampaignTraceLine,
  initialCampaignState,
  stepCampaign,
  validateCampaignSessionLink,
} from "../src/index.js";
import * as sessionLinkMod from "../src/campaign/session-link.js";

const EXPECTED_MAX_BYTES = 16 * 1024 * 1024;
const EXPECTED_MAX_RETRIES = 3;

describe("session-link bounded regular-file reader (U7-Y1)", () => {
  const cleanupDirs: string[] = [];

  afterEach(() => {
    fsHooks.beforeOpenSync = undefined;
    fsHooks.onReadSync = undefined;
    vi.restoreAllMocks();
    while (cleanupDirs.length > 0) {
      const dir = cleanupDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupBoundSession(): {
    tempRoot: string;
    sessionRoot: string;
    campaignDir: string;
    tracePath: string;
    bindingPath: string;
    bindingContent: string;
  } {
    const tempRoot = realpathSync(mkdtempSync(path.join(tmpdir(), "core-sl-tmp-")));
    cleanupDirs.push(tempRoot);
    const sessionRoot = mkdtempSync(path.join(tempRoot, "skill-summon-session-"));
    const campaignDir = path.join(sessionRoot, "campaign");
    mkdirSync(campaignDir, { recursive: true });

    const sessionId = "sess-link-bounded";
    const harnessSessionId = "harness-link-bounded";
    writeFileSync(
      path.join(sessionRoot, CAMPAIGN_SESSION_MANIFEST_FILE),
      JSON.stringify({
        id: sessionId,
        harnessSessionId,
        createdAt: new Date().toISOString(),
        pid: process.pid,
        skills: [],
      }),
      "utf8",
    );

    const openEvent = {
      channel: "agent" as const,
      op: AgentOps.open,
      goalSha256: "0".repeat(64),
      acceptanceCommands: ["npm test"],
      sessionId,
    };
    const stepped = stepCampaign(initialCampaignState(), openEvent);
    const tracePath = path.join(campaignDir, "trace.jsonl");
    const serialized = formatCampaignTraceLine({
      seq: 0,
      entry: stepped.entry,
      event: openEvent,
    });
    writeFileSync(tracePath, `${serialized}\n`, "utf8");
    const seq0Line = JSON.parse(serialized);
    const traceSeq0Sha256 = computeCampaignTraceSeq0Sha256(seq0Line);

    const bindingContent = `${JSON.stringify(
      {
        schema: CAMPAIGN_SESSION_BINDING_SCHEMA,
        sessionId,
        harnessSessionId,
        traceSeq0Sha256,
      },
      null,
      2,
    )}\n`;
    const bindingPath = path.join(campaignDir, CAMPAIGN_SESSION_BINDING_FILE);
    writeFileSync(bindingPath, bindingContent, "utf8");

    return {
      tempRoot,
      sessionRoot,
      campaignDir,
      tracePath,
      bindingPath,
      bindingContent,
    };
  }

  it("exports bounds and eliminates raw readFileSync in session-link.ts", () => {
    const mod = sessionLinkMod as Record<string, unknown>;
    expect(mod.MAX_CAMPAIGN_STORE_FILE_BYTES).toBe(EXPECTED_MAX_BYTES);
    expect(mod.MAX_CAMPAIGN_FILE_READ_RETRIES).toBe(EXPECTED_MAX_RETRIES);

    const src = readFileSync(
      new URL("../src/campaign/session-link.ts", import.meta.url),
      "utf8",
    );
    expect(src).not.toMatch(/\breadFileSync\s*\(/u);
  });

  it("refuses symlinked and directory session-binding.json", () => {
    const outsideDir = mkdtempSync(path.join(tmpdir(), "core-sl-outside-"));
    cleanupDirs.push(outsideDir);

    const f1 = setupBoundSession();
    expect(validateCampaignSessionLink(f1.tracePath, { tempRoot: f1.tempRoot, env: {} }).ok).toBe(true);
    const outsideBinding = path.join(outsideDir, "binding.json");
    writeFileSync(outsideBinding, f1.bindingContent, "utf8");
    rmSync(f1.bindingPath);
    symlinkSync(outsideBinding, f1.bindingPath, "file");
    const resSym = validateCampaignSessionLink(f1.tracePath, {
      tempRoot: f1.tempRoot,
      env: {},
    });
    expect(resSym.ok).toBe(false);

    const f2 = setupBoundSession();
    rmSync(f2.bindingPath);
    mkdirSync(f2.bindingPath);
    const resDir = validateCampaignSessionLink(f2.tracePath, {
      tempRoot: f2.tempRoot,
      env: {},
    });
    expect(resDir.ok).toBe(false);
  });

  it("refuses oversized session-binding.json (> 16 MiB) without reading and refuses concurrent growth beyond 16 MiB", () => {
    const f1 = setupBoundSession();
    truncateSync(f1.bindingPath, EXPECTED_MAX_BYTES + 1);
    let openedOversized = false;
    fsHooks.beforeOpenSync = (targetPath) => {
      if (targetPath === f1.bindingPath) {
        openedOversized = true;
      }
    };
    const resBig = validateCampaignSessionLink(f1.tracePath, {
      tempRoot: f1.tempRoot,
      env: {},
    });
    expect(resBig.ok).toBe(false);
    expect(openedOversized).toBe(false);

    const f2 = setupBoundSession();
    let hijackNextRead = false;
    fsHooks.beforeOpenSync = (targetPath) => {
      if (targetPath === f2.bindingPath) {
        hijackNextRead = true;
      }
    };
    fsHooks.onReadSync = (_fd, actual) => {
      if (hijackNextRead) {
        hijackNextRead = false;
        return EXPECTED_MAX_BYTES + 1;
      }
      return actual();
    };
    const resGrow = validateCampaignSessionLink(f2.tracePath, {
      tempRoot: f2.tempRoot,
      env: {},
    });
    expect(resGrow.ok).toBe(false);
  });

  it("refuses wrong uid when process.getuid mismatches during session-binding.json read", () => {
    if (typeof process.getuid !== "function") {
      return;
    }
    const f = setupBoundSession();
    const realUid = process.getuid();
    let spoofNow = false;
    fsHooks.beforeOpenSync = (targetPath) => {
      if (targetPath === f.bindingPath) {
        spoofNow = true;
      }
    };
    const origGetuid = process.getuid.bind(process);
    vi.spyOn(process, "getuid").mockImplementation(() =>
      spoofNow ? realUid + 1 : origGetuid(),
    );
    const res = validateCampaignSessionLink(f.tracePath, {
      tempRoot: f.tempRoot,
      env: {},
    });
    expect(res.ok).toBe(false);
  });

  it("retries up to 3 times on dev/ino mismatch from atomic rename on session-binding.json and fails closed after 3 retries", () => {
    // (a) 3 atomic renames -> 4th attempt succeeds
    const fOk = setupBoundSession();
    let remainingRenames = 3;
    let counter = 0;
    fsHooks.beforeOpenSync = (targetPath) => {
      if (targetPath === fOk.bindingPath && remainingRenames > 0) {
        remainingRenames--;
        counter++;
        const tmp = path.join(fOk.campaignDir, `.tmp-binding-${counter}`);
        writeFileSync(tmp, fOk.bindingContent, "utf8");
        renameSync(tmp, fOk.bindingPath);
      }
    };
    const okRes = validateCampaignSessionLink(fOk.tracePath, {
      tempRoot: fOk.tempRoot,
      env: {},
    });
    expect(okRes.ok).toBe(true);
    expect(remainingRenames).toBe(0);

    // (b) Continuous atomic renames past 3 retries -> fails closed
    const fFail = setupBoundSession();
    let failCount = 0;
    fsHooks.beforeOpenSync = (targetPath) => {
      if (targetPath === fFail.bindingPath) {
        failCount++;
        const tmp = path.join(fFail.campaignDir, `.tmp-binding-fail-${failCount}`);
        writeFileSync(tmp, fFail.bindingContent, "utf8");
        renameSync(tmp, fFail.bindingPath);
      }
    };
    const failRes = validateCampaignSessionLink(fFail.tracePath, {
      tempRoot: fFail.tempRoot,
      env: {},
    });
    expect(failRes.ok).toBe(false);
    expect(failCount).toBe(EXPECTED_MAX_RETRIES + 1);
  });
});
