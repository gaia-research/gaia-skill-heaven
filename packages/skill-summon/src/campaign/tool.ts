import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  AgentOps,
  ElicitationActions,
  OperatorVerbs,
  tokenize,
} from "skill-zero";
import { z } from "zod";

import type { GaiaService } from "../service.js";
import type { SummonSession } from "../summon/session.js";
import { ZERO_CUT_REFUSAL, type ZeroCut } from "../zero-cut.js";
import {
  executeOperatorAmend,
  executeOperatorAnswer,
  executeOperatorDecide,
  type ElicitationClient,
} from "./operator.js";
import { executeCheckpoint } from "./ops/checkpoint.js";
import { executeIncident } from "./ops/incident.js";
import { executeNext } from "./ops/next.js";
import { executeOpen } from "./ops/open.js";
import { executePropose } from "./ops/propose.js";
import { executeRecon } from "./ops/recon.js";
import { executeReport } from "./ops/report.js";
import {
  executeStatus,
  readSafeCampaignStateAndDigest,
} from "./ops/status.js";

export const CAMPAIGN_TOOL_NAME = "campaign" as const;
export const CAMPAIGN_TOOL_TITLE = "Campaign control plane" as const;
export const CAMPAIGN_TOOL_DESCRIPTION =
  "Campaign control plane (op: \"open\" | \"recon\" | \"propose\" | \"decide\" | \"amend\" | \"next\" | \"report\" | \"checkpoint\" | \"incident\" | \"answer\" | \"status\"). Opens contracts, previews skills, proposes charters, prompts operators via MCP elicitation (decide/amend/answer), schedules units, reports verification, opens incidents, or reads status. Reference output authorizes nothing.";

const rawCampaignInputSchema = z
  .object({
    op: z
      .string()
      .describe(
        "Campaign op (open, recon, propose, decide, amend, next, report, checkpoint, incident, answer, status).",
      ),
    goal: z
      .string()
      .optional()
      .describe("Campaign goal string for op=open, op=propose, or op=amend."),
    workUniverse: z
      .array(z.string())
      .optional()
      .describe("In-scope paths or surfaces for op=open."),
    repositories: z
      .array(z.string())
      .optional()
      .describe("Target repositories for op=open."),
    acceptanceCommands: z
      .array(z.string())
      .optional()
      .describe("Verification commands for op=open."),
    humanOnlyOperations: z
      .array(z.string())
      .optional()
      .describe("Operations requiring a person for op=open."),
    stopConditions: z
      .array(z.string())
      .optional()
      .describe("Conditions that stop the campaign for op=open."),
    gaps: z
      .array(z.string())
      .optional()
      .describe("Capability gap queries to preview for op=recon."),
    surface: z
      .enum(["any", "heaven", "hell"])
      .optional()
      .describe("Optional lane filter for op=recon previews."),
    source: z
      .string()
      .optional()
      .describe("Optional skill source override for op=recon previews."),
    limit: z
      .number()
      .int()
      .optional()
      .describe("Optional candidate depth per gap for op=recon previews."),
    workUnit: z
      .string()
      .optional()
      .describe("Work unit ID for post-instability op=recon preview."),
    reconId: z
      .string()
      .optional()
      .describe("Recon ID cited by op=propose."),
    arsenal: z
      .array(
        z.union([
          z.string(),
          z.object({
            cardRef: z.string().optional(),
            gapRef: z.string().optional(),
            phase: z.string().optional(),
            id: z.string().optional(),
            skill: z.string().optional(),
          }),
        ]),
      )
      .optional()
      .describe("Recon-cited cardRefs, or gapRefs (native unit: a no-match/refused gap) for op=propose."),
    phases: z
      .array(z.string())
      .optional()
      .describe("Campaign phases for op=propose."),
    allowedSkills: z
      .array(z.string())
      .optional()
      .describe("Allowed skill IDs for op=propose or op=amend."),
    recoverLimit: z
      .number()
      .int()
      .optional()
      .describe("Max recovery attempts for op=propose or op=amend."),
    reopenLimit: z
      .number()
      .int()
      .optional()
      .describe("Max reopen attempts for op=propose or op=amend."),
    sessionRetention: z
      .number()
      .int()
      .optional()
      .describe("Pause window session retention for op=propose or op=amend."),
    authority: z
      .object({
        automatic: z.array(z.string()).optional(),
        humanOnly: z.array(z.string()).optional(),
      })
      .optional()
      .describe("Automatic vs human-only operations for op=propose or op=amend."),
    checkpoints: z
      .array(z.string())
      .optional()
      .describe("Charter checkpoints for op=propose or op=amend."),
    stops: z
      .array(z.string())
      .optional()
      .describe("Charter stop conditions for op=propose or op=amend."),
    clauses: z
      .array(z.string())
      .optional()
      .describe("Charter clauses for op=propose or op=amend."),
    unitId: z
      .string()
      .optional()
      .describe("Work unit ID for op=report."),
    outcome: z
      .enum([
        "pass",
        "fail",
        "block",
        "unblock",
        "needs-human",
        "resume",
        "retrieval-refusal",
      ])
      .optional()
      .describe("Outcome for op=report."),
    passed: z
      .boolean()
      .optional()
      .describe("Verification pass/fail shorthand for op=report."),
    command: z
      .string()
      .optional()
      .describe("Verify command executed for op=report."),
    output: z
      .string()
      .optional()
      .describe("Command output for op=report."),
    outputSha256: z
      .string()
      .optional()
      .describe("SHA-256 hex digest of command output for op=report."),
    exitCode: z
      .number()
      .int()
      .optional()
      .describe("Command exit code for op=report."),
    reason: z
      .string()
      .optional()
      .describe("Reason for block or needs-human in op=report."),
    batches: z
      .array(
        z.object({
          id: z.string(),
          unitIds: z.array(z.string()),
        }),
      )
      .optional()
      .describe("Work unit batches for op=next or op=checkpoint."),
    packet: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Closed incident packet wrapper for op=incident."),
    workAffected: z
      .array(z.string())
      .optional()
      .describe("Affected work unit IDs for op=incident."),
    whatWasAttempted: z
      .string()
      .optional()
      .describe("Attempt summary for op=incident."),
    whyProgressStopped: z
      .string()
      .optional()
      .describe("Reason progress stopped for op=incident."),
    branchesExplored: z
      .array(z.string())
      .optional()
      .describe("Explored branches for op=incident."),
    evidence: z
      .array(z.string())
      .optional()
      .describe("Verified trace/test evidence for op=incident."),
    skillsConsulted: z
      .array(z.string())
      .optional()
      .describe("Consulted skills for op=incident."),
    whatIsRuledOut: z
      .array(z.string())
      .optional()
      .describe("Approaches ruled out for op=incident."),
    options: z
      .array(
        z.object({
          option: z.string(),
          tradeoff: z.string(),
        }),
      )
      .optional()
      .describe("At least two options with tradeoffs for op=incident."),
    reasonNeedsPerson: z
      .enum(["product-intent", "irreversible", "authority-boundary", "charter-gap"])
      .optional()
      .describe("Reason needing a person for op=incident."),
    questions: z
      .array(z.string())
      .optional()
      .describe("Questions for the operator for op=incident."),
    whatHappensAfterAnswer: z
      .string()
      .optional()
      .describe("Next step after answer for op=incident."),
    humanLedSkills: z
      .array(z.string())
      .optional()
      .describe("Optional person-invoked skills for op=incident."),
  })
  .passthrough();

const passthroughCampaignParse = (input: unknown) => ({
  success: true as const,
  data:
    input !== null && typeof input === "object" && !Array.isArray(input)
      ? (input as z.infer<typeof rawCampaignInputSchema>)
      : ({} as z.infer<typeof rawCampaignInputSchema>),
});

export const campaignInputSchema = Object.assign(rawCampaignInputSchema, {
  safeParse: passthroughCampaignParse,
  safeParseAsync: async (input: unknown) => passthroughCampaignParse(input),
});

export type CampaignToolStandingDose = Readonly<{
  tokenizer: "chars4";
  nameChars: number;
  nameTokens: number;
  descriptionChars: number;
  descriptionTokens: number;
  inputSchemaJson: string;
  inputSchemaChars: number;
  inputSchemaTokens: number;
  definitionJson: string;
  definitionChars: number;
  standingTokens: number;
}>;

export function getCampaignToolInputJsonSchema(): Record<string, unknown> {
  return toJsonSchemaCompat(campaignInputSchema, {
    strictUnions: true,
    pipeStrategy: "input",
  }) as Record<string, unknown>;
}

export function measureCampaignToolStandingDose(
  inputSchemaJsonOverride?: Record<string, unknown>,
): CampaignToolStandingDose {
  const inputSchema =
    inputSchemaJsonOverride ?? getCampaignToolInputJsonSchema();
  const inputSchemaJson = JSON.stringify(inputSchema);
  const definitionJson = JSON.stringify({
    name: CAMPAIGN_TOOL_NAME,
    description: CAMPAIGN_TOOL_DESCRIPTION,
    inputSchema,
  });

  return Object.freeze({
    tokenizer: "chars4" as const,
    nameChars: CAMPAIGN_TOOL_NAME.length,
    nameTokens: tokenize(CAMPAIGN_TOOL_NAME, "chars4"),
    descriptionChars: CAMPAIGN_TOOL_DESCRIPTION.length,
    descriptionTokens: tokenize(CAMPAIGN_TOOL_DESCRIPTION, "chars4"),
    inputSchemaJson,
    inputSchemaChars: inputSchemaJson.length,
    inputSchemaTokens: tokenize(inputSchemaJson, "chars4"),
    definitionJson,
    definitionChars: definitionJson.length,
    standingTokens: tokenize(definitionJson, "chars4"),
  });
}

export type CampaignToolContext = Readonly<{
  service: GaiaService;
  getSession: () => Promise<SummonSession>;
  zeroCut?: ZeroCut;
  elicit?: ElicitationClient;
  env?: NodeJS.ProcessEnv;
}>;

export async function executeCampaignTool(
  context: CampaignToolContext,
  rawArgs: unknown,
): Promise<CallToolResult> {
  const op =
    isPlainObject(rawArgs) && typeof rawArgs.op === "string"
      ? rawArgs.op.trim()
      : "";

  let sessionRoot: string | undefined;

  try {
    if (op === AgentOps.recon && context.zeroCut === "all") {
      try {
        sessionRoot = (await context.getSession()).root;
      } catch {
        sessionRoot = undefined;
      }
      const safe = await readSafeCampaignStateAndDigest(sessionRoot);
      return {
        isError: true,
        content: [{ type: "text", text: ZERO_CUT_REFUSAL }],
        structuredContent: {
          ok: false,
          refused: true,
          op: AgentOps.recon,
          state: safe.state,
          status: safe.status,
          digest: safe.digest,
          error: {
            name: "ZeroCutError",
            code: "zero-cut",
            message: ZERO_CUT_REFUSAL,
            retryable: false,
          },
        },
      };
    }

    if (op === AgentOps.open) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeOpen(session, rawArgs);
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.recon) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeRecon(context.service, session, rawArgs, {
        zeroCut: context.zeroCut,
      });
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.status) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeStatus(session);
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.propose) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executePropose(session, rawArgs, {
        env: context.env,
      });
      return toCampaignCallToolResult(result);
    }

    if (op === OperatorVerbs.decide) {
      const session = await context.getSession();
      sessionRoot = session.root;
      if (hasForbiddenOperatorDecisionArg(rawArgs)) {
        const statusResult = await executeStatus(session);
        return toCampaignCallToolResult({
          ok: false,
          refused: true,
          noDecision: true,
          op: OperatorVerbs.decide,
          state: statusResult.state,
          status: statusResult.status,
          digest: statusResult.digest,
          error: {
            code: "operator-channel-required",
            message:
              "Agent tool arguments cannot supply a charter decision or confirmation digest; decisions must arrive directly from the operator via MCP elicitation.",
            retryable: false,
          },
        });
      }
      const elicit: ElicitationClient =
        context.elicit ?? (async () => ({ action: ElicitationActions.cancel }));
      const result = await executeOperatorDecide(session, {
        elicit,
        env: context.env,
      });
      return toCampaignCallToolResult(result);
    }

    if (op === OperatorVerbs.amend) {
      const session = await context.getSession();
      sessionRoot = session.root;
      if (hasForbiddenOperatorDecisionArg(rawArgs)) {
        const statusResult = await executeStatus(session);
        return toCampaignCallToolResult({
          ok: false,
          refused: true,
          noDecision: true,
          op: OperatorVerbs.amend,
          state: statusResult.state,
          status: statusResult.status,
          digest: statusResult.digest,
          error: {
            code: "operator-channel-required",
            message:
              "Agent tool arguments cannot supply an amendment decision or confirmation digest; amendments must be decided directly by the operator via MCP elicitation.",
            retryable: false,
          },
        });
      }
      const elicit: ElicitationClient =
        context.elicit ?? (async () => ({ action: ElicitationActions.cancel }));
      const amendment = isPlainObject(rawArgs) ? rawArgs : undefined;
      const result = await executeOperatorAmend(session, {
        elicit,
        env: context.env,
        amendment,
      });
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.next) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeNext(session, rawArgs);
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.report) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeReport(session, rawArgs);
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.checkpoint) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeCheckpoint(session, rawArgs);
      return toCampaignCallToolResult(result);
    }

    if (op === AgentOps.incident) {
      const session = await context.getSession();
      sessionRoot = session.root;
      const result = await executeIncident(session, rawArgs);
      return toCampaignCallToolResult(result);
    }

    if (op === OperatorVerbs.answer) {
      const session = await context.getSession();
      sessionRoot = session.root;
      if (
        isPlainObject(rawArgs) &&
        Object.hasOwn(rawArgs, "answer") &&
        rawArgs.answer !== undefined
      ) {
        const statusResult = await executeStatus(session);
        return toCampaignCallToolResult({
          ok: false,
          refused: true,
          noDecision: true,
          op: OperatorVerbs.answer,
          state: statusResult.state,
          status: statusResult.status,
          digest: statusResult.digest,
          error: {
            code: "operator-channel-required",
            message:
              "Agent tool arguments cannot supply a convergence answer; answers must arrive directly from the operator via MCP elicitation.",
            retryable: false,
          },
        });
      }
      const elicit: ElicitationClient =
        context.elicit ?? (async () => ({ action: ElicitationActions.cancel }));
      const result = await executeOperatorAnswer(session, {
        elicit,
        env: context.env,
      });
      return toCampaignCallToolResult(result);
    }

    const session = await context.getSession();
    sessionRoot = session.root;
    const statusResult = await executeStatus(session);
    const structuredContent = {
      ok: false,
      refused: true,
      op: op || "unknown",
      state: statusResult.state,
      status: statusResult.status,
      digest: statusResult.digest,
      error: {
        code: "unknown-op",
        message: `Unsupported or unknown campaign op: ${JSON.stringify(op)}. Supported ops: open, recon, propose, decide, amend, next, report, checkpoint, incident, answer, status.`,
        retryable: false,
      },
    };
    return {
      isError: true,
      content: [
        { type: "text", text: JSON.stringify(structuredContent, null, 2) },
      ],
      structuredContent,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!sessionRoot) {
      try {
        sessionRoot = (await context.getSession()).root;
      } catch {
        sessionRoot = undefined;
      }
    }
    const safe = await readSafeCampaignStateAndDigest(sessionRoot);
    const structuredContent = {
      ok: false,
      refused: true,
      op: op || "unknown",
      state: safe.state,
      status: safe.status,
      digest: safe.digest,
      error: {
        name: error instanceof Error ? error.name : "Error",
        code: "campaign-tool-error",
        message,
        retryable: false,
      },
    };
    return {
      isError: true,
      content: [
        { type: "text", text: JSON.stringify(structuredContent, null, 2) },
      ],
      structuredContent,
    };
  }
}

export function registerCampaignTool(
  server: McpServer,
  context: CampaignToolContext,
): void {
  const elicit: ElicitationClient =
    context.elicit ??
    (async (request) => {
      const res = await server.server.elicitInput({
        mode: "form",
        message: request.message,
        requestedSchema: request.requestedSchema as {
          type: "object";
          properties: Record<string, never>;
        },
      });
      return {
        action: res.action,
        ...(res.content ? { content: res.content as Record<string, unknown> } : {}),
      };
    });

  server.registerTool(
    CAMPAIGN_TOOL_NAME,
    {
      title: CAMPAIGN_TOOL_TITLE,
      description: CAMPAIGN_TOOL_DESCRIPTION,
      inputSchema: campaignInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => executeCampaignTool({ ...context, elicit }, args),
  );
}

function toCampaignCallToolResult(
  result: Readonly<{ ok: boolean; refused?: boolean } & Record<string, unknown>>,
): CallToolResult {
  const isError = result.ok === false || result.refused === true;
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    structuredContent: { ...result },
  };
}

const FORBIDDEN_OPERATOR_DECISION_KEYS = [
  "decision",
  "action",
  "choice",
  "answer",
  "digest",
  "amendmentDigest",
  "charterDigest",
  "shortDigest",
] as const;

function hasForbiddenOperatorDecisionArg(rawArgs: unknown): boolean {
  if (!isPlainObject(rawArgs)) return false;
  return FORBIDDEN_OPERATOR_DECISION_KEYS.some(
    (key) => Object.hasOwn(rawArgs, key) && rawArgs[key] !== undefined,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
