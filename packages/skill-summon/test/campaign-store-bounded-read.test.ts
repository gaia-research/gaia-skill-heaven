import { execFileSync } from "node:child_process";
import { constants as fsConstants, truncateSync } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

type OpenHook = (targetPath: string, flags: number | string | undefined) => Promise<void> | void;
type ReadHook = (
  targetPath: string,
  buffer: NodeJS.ArrayBufferView,
  offset: number,
  length: number,
  position: number | bigint | null | undefined,
  actual: () => Promise<{ bytesRead: number; buffer: NodeJS.ArrayBufferView }>,
) => Promise<{ bytesRead: number; buffer: NodeJS.ArrayBufferView }>;

const hooks = vi.hoisted(() => ({
  beforeOpen: undefined as OpenHook | undefined,
  onHandleRead: undefined as ReadHook | undefined,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    async open(
      targetPath: Parameters<typeof actual.open>[0],
      flags?: Parameters<typeof actual.open>[1],
      mode?: Parameters<typeof actual.open>[2],
    ) {
      if (hooks.beforeOpen) {
        await hooks.beforeOpen(String(targetPath), flags);
      }
      const handle = await actual.open(targetPath, flags, mode);
      const origRead = handle.read.bind(handle);
      const wrappedHandle: FileHandle = new Proxy(handle, {
        get(target, prop, receiver) {
          if (prop === "read") {
            return async (
              buffer: NodeJS.ArrayBufferView,
              offset?: number,
              length?: number,
              position?: number | bigint | null,
            ) => {
              const callActual = () =>
                origRead(
                  buffer as Uint8Array,
                  offset ?? 0,
                  length ?? buffer.byteLength,
                  position ?? null,
                ) as Promise<{ bytesRead: number; buffer: NodeJS.ArrayBufferView }>;
              if (hooks.onHandleRead) {
                return await hooks.onHandleRead(
                  String(targetPath),
                  buffer,
                  offset ?? 0,
                  length ?? buffer.byteLength,
                  position,
                  callActual,
                );
              }
              return await callActual();
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      return wrappedHandle;
    },
  };
});

import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CAMPAIGN_SESSION_MANIFEST_FILE,
  CampaignStates,
} from "skill-zero";

import {
  CAMPAIGN_DIR_NAME,
  CAMPAIGN_EVIDENCE_FILE,
  CAMPAIGN_RECEIPTS_FILE,
  CAMPAIGN_STATUS_FILE,
  CAMPAIGN_TRACE_FILE,
  CampaignStore,
} from "../src/campaign/store.js";
import * as storeMod from "../src/campaign/store.js";
import { readSessionCampaignDigest } from "../src/campaign/ops/status.js";

const EXPECTED_MAX_BYTES = 16 * 1024 * 1024;
const EXPECTED_MAX_RETRIES = 3;

const GOAL = {
  goal: "Verify bounded store reads",
  workUniverse: ["packages/skill-summon/src/campaign"],
  repositories: ["gaia-research/gaia-skill-heaven"],
  acceptanceCommands: ["npm run typecheck"],
  humanOnlyOperations: ["merge"],
  stopConditions: ["any failed verification check"],
};

describe("CampaignStore bounded regular-file reader (U7-Y1)", () => {
  const cleanupRoots: string[] = [];

  afterEach(async () => {
    hooks.beforeOpen = undefined;
    hooks.onHandleRead = undefined;
    vi.restoreAllMocks();
    while (cleanupRoots.length > 0) {
      const root = cleanupRoots.pop()!;
      await rm(root, { recursive: true, force: true });
    }
  });

  async function createOpenedCampaignRoot(): Promise<{
    root: string;
    campaignDir: string;
    tracePath: string;
    evidencePath: string;
    receiptsPath: string;
    statusPath: string;
  }> {
    const root = await mkdtemp(path.join(tmpdir(), "skill-summon-session-"));
    cleanupRoots.push(root);
    await writeFile(
      path.join(root, CAMPAIGN_SESSION_MANIFEST_FILE),
      JSON.stringify({
        id: "sess-bounded-read",
        harnessSessionId: "harness-bounded-read",
        createdAt: new Date().toISOString(),
        pid: process.pid,
      }),
      "utf8",
    );
    const store = await CampaignStore.load(root);
    await store.openCampaign(GOAL);
    const campaignDir = path.join(root, CAMPAIGN_DIR_NAME);
    return {
      root,
      campaignDir,
      tracePath: path.join(campaignDir, CAMPAIGN_TRACE_FILE),
      evidencePath: path.join(campaignDir, CAMPAIGN_EVIDENCE_FILE),
      receiptsPath: path.join(campaignDir, CAMPAIGN_RECEIPTS_FILE),
      statusPath: path.join(campaignDir, CAMPAIGN_STATUS_FILE),
    };
  }

  it("exports MAX_CAMPAIGN_STORE_FILE_BYTES (16 MiB) and MAX_CAMPAIGN_FILE_READ_RETRIES (3) and eliminates direct readFile calls in store.ts", async () => {
    const mod = storeMod as Record<string, unknown>;
    expect(mod.MAX_CAMPAIGN_STORE_FILE_BYTES).toBe(EXPECTED_MAX_BYTES);
    expect(mod.MAX_CAMPAIGN_FILE_READ_RETRIES).toBe(EXPECTED_MAX_RETRIES);

    const storeSource = await readFile(
      new URL("../src/campaign/store.ts", import.meta.url),
      "utf8",
    );
    expect(storeSource).not.toMatch(/\breadFile\s*\(/u);
  });

  it("refuses symlinks and non-regular directories for trace.jsonl, evidence.jsonl, receipts.jsonl, and status.json", async () => {
    const outsideDir = await mkdtemp(path.join(tmpdir(), "skill-summon-outside-"));
    cleanupRoots.push(outsideDir);
    const outsideTarget = path.join(outsideDir, "outside.txt");
    await writeFile(outsideTarget, "{}\n", "utf8");

    // 1. trace.jsonl replaced by symlink & directory -> throws
    const cTraceSym = await createOpenedCampaignRoot();
    await rm(cTraceSym.tracePath);
    await symlink(outsideTarget, cTraceSym.tracePath, "file");
    await expect(CampaignStore.load(cTraceSym.root)).rejects.toThrow(/symlink|regular file/u);
    await expect(readSessionCampaignDigest(cTraceSym.root)).rejects.toThrow(/symlink|regular file/u);

    const cTraceDir = await createOpenedCampaignRoot();
    await rm(cTraceDir.tracePath);
    await mkdir(cTraceDir.tracePath);
    await expect(CampaignStore.load(cTraceDir.root)).rejects.toThrow(/regular file/u);
    await expect(readSessionCampaignDigest(cTraceDir.root)).rejects.toThrow(/regular file/u);

    // 1b. trace.jsonl swapped for a FIFO between lstat and open -> fails closed without blocking
    if (process.platform !== "win32") {
      const cFifo = await createOpenedCampaignRoot();
      const fifoStaging = path.join(cFifo.campaignDir, ".trace.fifo");
      execFileSync("mkfifo", [fifoStaging]);
      let swappedFifo = false;
      hooks.beforeOpen = async (targetPath) => {
        if (targetPath === cFifo.tracePath && !swappedFifo) {
          swappedFifo = true;
          await rename(fifoStaging, cFifo.tracePath);
        }
      };
      await expect(
        CampaignStore.load(cFifo.root, { refreshStatus: false }),
      ).rejects.toThrow(/regular file/u);
      expect(swappedFifo).toBe(true);
      hooks.beforeOpen = undefined;
    }

    // 1c. File disappearing between lstat and open (trace, evidence, optional receipts) -> propagates error, not treated as absent
    for (const which of ["trace", "evidence", "receipts"] as const) {
      const cGone = await createOpenedCampaignRoot();
      if (which === "receipts") {
        await writeFile(cGone.receiptsPath, "", "utf8");
      }
      const target =
        which === "trace"
          ? cGone.tracePath
          : which === "evidence"
            ? cGone.evidencePath
            : cGone.receiptsPath;
      let removedOnce = false;
      hooks.beforeOpen = async (targetPath) => {
        if (targetPath === target && !removedOnce) {
          removedOnce = true;
          await rm(target);
        }
      };
      await expect(
        CampaignStore.load(cGone.root, { refreshStatus: false }),
      ).rejects.toThrow(/disappeared concurrently/u);
      expect(removedOnce).toBe(true);
      hooks.beforeOpen = undefined;
    }

    // 2. evidence.jsonl replaced by symlink & directory -> FAILED_SAFE
    const cEvSym = await createOpenedCampaignRoot();
    await rm(cEvSym.evidencePath);
    await symlink(outsideTarget, cEvSym.evidencePath, "file");
    const evSymStore = await CampaignStore.load(cEvSym.root, { refreshStatus: false });
    expect(evSymStore.corrupted).toBe(true);
    expect(evSymStore.state.state).toBe(CampaignStates.failedSafe);
    expect((await readSessionCampaignDigest(cEvSym.root))?.state).toBe(
      CampaignStates.failedSafe,
    );

    const cEvDir = await createOpenedCampaignRoot();
    await rm(cEvDir.evidencePath);
    await mkdir(cEvDir.evidencePath);
    const evDirStore = await CampaignStore.load(cEvDir.root, { refreshStatus: false });
    expect(evDirStore.corrupted).toBe(true);
    expect(evDirStore.state.state).toBe(CampaignStates.failedSafe);

    // 3. receipts.jsonl replaced by symlink & directory -> FAILED_SAFE + loadReceipts rejects
    const cRecSym = await createOpenedCampaignRoot();
    await symlink(outsideTarget, cRecSym.receiptsPath, "file");
    const recSymStore = await CampaignStore.load(cRecSym.root);
    expect(recSymStore.corrupted).toBe(true);
    expect(recSymStore.state.state).toBe(CampaignStates.failedSafe);
    await expect(recSymStore.loadReceipts()).rejects.toThrow();

    const cRecDir = await createOpenedCampaignRoot();
    await mkdir(cRecDir.receiptsPath);
    const recDirStore = await CampaignStore.load(cRecDir.root);
    expect(recDirStore.corrupted).toBe(true);
    expect(recDirStore.state.state).toBe(CampaignStates.failedSafe);
    await expect(recDirStore.loadReceipts()).rejects.toThrow();
    expect((await readSessionCampaignDigest(cRecDir.root))?.state).toBe(
      CampaignStates.failedSafe,
    );

    // 4. status.json replaced by symlink & directory -> CampaignStore.load rejects on refreshStatus
    const cStSym = await createOpenedCampaignRoot();
    await rm(cStSym.statusPath);
    await symlink(outsideTarget, cStSym.statusPath, "file");
    await expect(CampaignStore.load(cStSym.root)).rejects.toThrow(/symlink|regular file/u);

    const cStDir = await createOpenedCampaignRoot();
    await rm(cStDir.statusPath);
    await mkdir(cStDir.statusPath);
    await expect(CampaignStore.load(cStDir.root)).rejects.toThrow(/regular file/u);
  });

  it("refuses files owned by a different uid, including through readSessionCampaignDigest", async () => {
    if (typeof process.getuid !== "function") {
      return;
    }
    const { root, tracePath } = await createOpenedCampaignRoot();
    const realUid = process.getuid();
    let spoofOnTrace = false;
    hooks.beforeOpen = (targetPath) => {
      if (targetPath === tracePath) {
        spoofOnTrace = true;
      }
    };
    const origGetuid = process.getuid.bind(process);
    vi.spyOn(process, "getuid").mockImplementation(() =>
      spoofOnTrace ? realUid + 1 : origGetuid(),
    );

    await expect(CampaignStore.load(root, { refreshStatus: false })).rejects.toThrow(
      /owner|uid/iu,
    );
    spoofOnTrace = false;
    await expect(readSessionCampaignDigest(root)).rejects.toThrow(/owner|uid/iu);
  });

  it("refuses sparse oversized files exceeding MAX_CAMPAIGN_STORE_FILE_BYTES (via CampaignStore.load and readSessionCampaignDigest) and concurrent growth past the limit", async () => {
    // 1. Oversized trace.jsonl detected before/on stat
    const cBigTrace = await createOpenedCampaignRoot();
    truncateSync(cBigTrace.tracePath, EXPECTED_MAX_BYTES + 1);
    await expect(CampaignStore.load(cBigTrace.root, { refreshStatus: false })).rejects.toThrow(
      /maximum allowed size|exceeds/iu,
    );
    await expect(readSessionCampaignDigest(cBigTrace.root)).rejects.toThrow(
      /maximum allowed size|exceeds/iu,
    );

    // 2. Oversized receipts.jsonl (non-trace artifact) also refused fail-closed
    const cBigReceipts = await createOpenedCampaignRoot();
    await writeFile(cBigReceipts.receiptsPath, "", "utf8");
    truncateSync(cBigReceipts.receiptsPath, EXPECTED_MAX_BYTES + 1);
    await expect(CampaignStore.load(cBigReceipts.root, { refreshStatus: false })).rejects.toThrow(
      /maximum allowed size|exceeds/iu,
    );
    await expect(readSessionCampaignDigest(cBigReceipts.root)).rejects.toThrow(
      /maximum allowed size|exceeds/iu,
    );

    // 3. File grows past MAX_CAMPAIGN_STORE_FILE_BYTES between fstat and real chunked handle.read
    const cGrow = await createOpenedCampaignRoot();
    let grewOnFirstRead = false;
    let totalBytesObserved = 0;
    hooks.onHandleRead = async (targetPath, _buffer, _offset, _length, _position, actual) => {
      if (targetPath === cGrow.tracePath) {
        if (!grewOnFirstRead) {
          grewOnFirstRead = true;
          truncateSync(cGrow.tracePath, EXPECTED_MAX_BYTES + 1);
        }
        const res = await actual();
        totalBytesObserved += res.bytesRead;
        return res;
      }
      return await actual();
    };
    await expect(CampaignStore.load(cGrow.root, { refreshStatus: false })).rejects.toThrow(
      /grew beyond maximum allowed size/u,
    );
    expect(grewOnFirstRead).toBe(true);
    expect(totalBytesObserved).toBe(EXPECTED_MAX_BYTES + 1);
    expect(fsConstants.O_RDONLY).toBeDefined();
  });

  it("retries up to MAX_CAMPAIGN_FILE_READ_RETRIES (1, 2, and 3) on dev/ino mismatch from atomic rename, and fails closed if mismatch persists past 3 retries", async () => {
    // (a) 1, 2, and 3 atomic renames on trace.jsonl all succeed
    for (const retries of [1, 2, 3] as const) {
      const cRetryOk = await createOpenedCampaignRoot();
      const traceBytes = await readFile(cRetryOk.tracePath, "utf8");
      let opensRemainingToRename = retries;
      let renameCounter = 0;
      hooks.beforeOpen = async (targetPath) => {
        if (targetPath === cRetryOk.tracePath && opensRemainingToRename > 0) {
          opensRemainingToRename--;
          renameCounter++;
          const tmp = path.join(cRetryOk.campaignDir, `.tmp-trace-rename-${renameCounter}`);
          await writeFile(tmp, traceBytes, "utf8");
          await rename(tmp, cRetryOk.tracePath);
        }
      };

      const loaded = await CampaignStore.load(cRetryOk.root, { refreshStatus: false });
      expect(loaded.corrupted).toBe(false);
      expect(loaded.trace).toHaveLength(1);
      expect(opensRemainingToRename).toBe(0);
      expect(renameCounter).toBe(retries);
      hooks.beforeOpen = undefined;
    }

    // (b) 4 consecutive dev/ino mismatches (initial + 3 retries all mismatch) -> fails closed
    const cRetryFail = await createOpenedCampaignRoot();
    const traceBytesFail = await readFile(cRetryFail.tracePath, "utf8");
    let failRenames = 0;
    hooks.beforeOpen = async (targetPath) => {
      if (targetPath === cRetryFail.tracePath) {
        failRenames++;
        const tmp = path.join(cRetryFail.campaignDir, `.tmp-trace-fail-${failRenames}`);
        await writeFile(tmp, traceBytesFail, "utf8");
        await rename(tmp, cRetryFail.tracePath);
      }
    };

    await expect(
      CampaignStore.load(cRetryFail.root, { refreshStatus: false }),
    ).rejects.toThrow(/changed inode|retry|retries/iu);
    expect(failRenames).toBe(EXPECTED_MAX_RETRIES + 1);
  });
});
