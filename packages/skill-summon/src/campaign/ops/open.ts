import { lstat } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

import {
  AgentOps,
  CampaignStates,
  immutableSnapshot,
  toControllerStatus,
  type CampaignState,
  type CampaignTraceEntry,
  type ControllerStatus,
} from "skill-zero";

import { assertConfinedPath } from "../../summon/session.js";

import {
  CampaignStore,
  SessionManifestUnavailableError,
  parseCampaignGoalContract,
  readSessionManifestState,
  type CampaignGoalContract,
} from "../store.js";
import { inspectOperatorEnvironment } from "../operator.js";
import {
  buildCampaignDigest,
  readSafeCampaignStateAndDigest,
  type CampaignDigest,
  type CampaignRefusalError,
} from "./status.js";

export type CampaignOpenResult =
  | Readonly<{
      ok: true;
      refused: false;
      op: typeof AgentOps.open;
      state: CampaignState;
      entry: CampaignTraceEntry;
      status: ControllerStatus;
      goalContract: CampaignGoalContract;
      digest: CampaignDigest;
      /**
       * `sessionId` is the session this open recorded, or `null` when the session
       * has no session.json: the campaign then opens unbound and its receipts
       * can never be replayed (`note` says so).
       */
      session: Readonly<{ sessionId: string | null; note?: string }>;
    }>
  | Readonly<{
      ok: false;
      refused: true;
      op: typeof AgentOps.open;
      state: CampaignState;
      entry?: CampaignTraceEntry;
      status: ControllerStatus;
      goalContract: CampaignGoalContract | null;
      digest: CampaignDigest;
      error: CampaignRefusalError;
    }>;

const ALIASED_FIELDS = [
  ["workUniverse", "work_universe"],
  ["acceptanceCommands", "acceptance_commands"],
  ["humanOnlyOperations", "human_only_operations"],
  ["stopConditions", "stop_conditions"],
] as const;

export function normalizeGoalContractInput(
  raw: unknown,
): { ok: true; contract: CampaignGoalContract } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      message:
        "Invalid goal contract: goal must be a non-empty string and workUniverse, repositories, acceptanceCommands, humanOnlyOperations, and stopConditions must be non-empty string arrays.",
    };
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) {
    return {
      ok: false,
      message:
        "Invalid goal contract: goal must be a non-empty string and workUniverse, repositories, acceptanceCommands, humanOnlyOperations, and stopConditions must be non-empty string arrays.",
    };
  }

  const record = raw as Record<string, unknown>;
  for (const [camel, snake] of ALIASED_FIELDS) {
    const hasCamel =
      Object.hasOwn(record, camel) && record[camel] !== undefined;
    const hasSnake =
      Object.hasOwn(record, snake) && record[snake] !== undefined;
    if (hasCamel && hasSnake && !isDeepStrictEqual(record[camel], record[snake])) {
      return {
        ok: false,
        message: `Invalid goal contract: conflicting values provided for ${camel} and ${snake}.`,
      };
    }
  }

  const candidate = {
    goal: record.goal,
    workUniverse: record.workUniverse ?? record.work_universe,
    repositories: record.repositories,
    acceptanceCommands: record.acceptanceCommands ?? record.acceptance_commands,
    humanOnlyOperations:
      record.humanOnlyOperations ?? record.human_only_operations,
    stopConditions: record.stopConditions ?? record.stop_conditions,
  };

  const contract = parseCampaignGoalContract(candidate);
  if (!contract) {
    return {
      ok: false,
      message:
        "Invalid goal contract: goal must be a non-empty string and workUniverse, repositories, acceptanceCommands, humanOnlyOperations, and stopConditions must be non-empty string arrays.",
    };
  }

  return { ok: true, contract };
}

export async function executeOpen(
  session: { readonly root: string },
  rawInput: unknown,
): Promise<CampaignOpenResult> {
  const store = await CampaignStore.load(session.root);

  if (store.corrupted) {
    const status = toControllerStatus(store.state, store.trace.at(-1));
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state: store.state,
      status,
      goalContract: null,
      digest: buildCampaignDigest(store.state, status),
      error: {
        code: "campaign-corrupted",
        message: store.error ?? "Campaign trace is in FAILED_SAFE state.",
        retryable: false,
      },
    });
  }

  if (store.state.state !== CampaignStates.unarmed) {
    const existingGoal = store.hasTrace
      ? await store.loadGoalContract().catch(() => null)
      : null;
    if (store.hasTrace && existingGoal === null) {
      const failedState = immutableSnapshot({
        ...store.state,
        state: CampaignStates.failedSafe,
      });
      const failedStatus = toControllerStatus(failedState);
      return immutableSnapshot({
        ok: false,
        refused: true,
        op: AgentOps.open,
        state: failedState,
        status: failedStatus,
        goalContract: null,
        digest: buildCampaignDigest(failedState, failedStatus),
        error: {
          code: "campaign-corrupted",
          message:
            "Campaign trace is in RECON/active state without a committed goal contract (FAILED_SAFE).",
          retryable: false,
        },
      });
    }
    const manifest = await readSessionManifestState(session.root);
    if (manifest.kind === "unavailable") {
      const status = toControllerStatus(store.state, store.trace.at(-1));
      return immutableSnapshot({
        ok: false,
        refused: true,
        op: AgentOps.open,
        state: store.state,
        status,
        goalContract: existingGoal,
        digest: buildCampaignDigest(store.state, status),
        error: {
          code: "session-manifest-unavailable",
          message: new SessionManifestUnavailableError(manifest.reason).message,
          retryable: false,
        },
      });
    }
    const appended = await store.append({ channel: "agent", op: AgentOps.open });
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state: appended.state,
      entry: appended.entry,
      status: appended.status,
      goalContract: existingGoal,
      digest: buildCampaignDigest(appended.state, appended.status),
      error: {
        code: "invalid-campaign-state",
        message:
          "Campaign open is refused because a campaign is already active or terminated in this session.",
        retryable: false,
      },
    });
  }

  // F32: a campaign needs an environment where the person can decide. Checked
  // only for a session with no campaign: an existing or terminated campaign
  // keeps its own refusal above (and its traced open attempt), and re-attach is
  // never changed here.
  const opEnv = inspectOperatorEnvironment();
  if (opEnv.multiplexed && !opEnv.optIn) {
    const status = toControllerStatus(store.state, store.trace.at(-1));
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state: store.state,
      status,
      goalContract: null,
      digest: buildCampaignDigest(store.state, status),
      error: {
        code: "multiplexed-fail-closed",
        message:
          `Campaign open refused: a terminal multiplexer (${opEnv.detectedMultiplexerVars.join(", ")}) was detected in the server environment. ` +
          `A campaign needs an environment where the person can decide.`,
        retryable: false,
      },
    });
  }

  const normalized = normalizeGoalContractInput(rawInput);
  if (!normalized.ok) {
    const status = toControllerStatus(store.state, store.trace.at(-1));
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state: store.state,
      status,
      goalContract: null,
      digest: buildCampaignDigest(store.state, status),
      error: {
        code: "invalid-goal-contract",
        message: normalized.message,
        retryable: false,
      },
    });
  }

  try {
    await assertConfinedPath(
      session.root,
      store.goalPath,
      "Campaign goal contract",
    );
    try {
      const goalStat = await lstat(store.goalPath);
      if (goalStat.isSymbolicLink() || !goalStat.isFile()) {
        throw new Error(
          `Campaign goal contract must be a regular file: ${store.goalPath}`,
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  } catch (error) {
    const status = toControllerStatus(store.state, store.trace.at(-1));
    const message = error instanceof Error ? error.message : String(error);
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state: store.state,
      status,
      goalContract: null,
      digest: buildCampaignDigest(store.state, status),
      error: {
        code: "invalid-goal-artifact",
        message,
        retryable: false,
      },
    });
  }

  try {
    const appended = await store.openCampaign(normalized.contract);
    return immutableSnapshot({
      ok: true,
      refused: false,
      op: AgentOps.open,
      state: appended.state,
      entry: appended.entry,
      status: appended.status,
      goalContract: normalized.contract,
      digest: buildCampaignDigest(appended.state, appended.status),
      session:
        appended.sessionId === null
          ? {
              sessionId: null,
              note: "This session has no session.json, so the open recorded no session id: the campaign is unbound and --campaign-replay-receipts will refuse to replay its receipts.",
            }
          : { sessionId: appended.sessionId },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const current = await readSafeCampaignStateAndDigest(session.root);
    const state = current.state ?? store.state;
    const status = current.status ?? toControllerStatus(state, store.trace.at(-1));
    const digest = buildCampaignDigest(state, status);
    return immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.open,
      state,
      status,
      goalContract: null,
      digest,
      error: {
        code:
          error instanceof SessionManifestUnavailableError
            ? error.code
            : "invalid-goal-artifact",
        message,
        retryable: false,
      },
    });
  }
}
