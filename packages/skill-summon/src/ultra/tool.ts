// The `campaign` tool (#126 reshape, B3–B5). The name stays `campaign` so
// existing permissions and allowed-tools keep matching. Every result starts with
// the one-line digest. Results are reference data and grant nothing.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";
import type { CallToolResult, RequestId } from "@modelcontextprotocol/sdk/types.js";
import {
  activeUnit,
  initialUltraState,
  renderUltraPlan,
  skillsToSummon,
  ultraControllerStatus,
  tokenize,
  ultraDigest,
  ultraSummary,
  ULTRA_MODES,
  ULTRA_OUTCOMES,
  ULTRA_WIDEN_KINDS,
  UltraStates,
  type UltraEvent,
  type UltraState,
  type UltraStepInput,
  type UltraWidenKind,
} from "skill-zero";
import { z } from "zod";

import type { GaiaService } from "../service.js";
import type { SummonSession } from "../summon/session.js";
import { ZERO_CUT_REFUSAL, type ZeroCut } from "../zero-cut.js";
import { askApproval, askWiden, attribution, type ElicitationClient } from "./operator.js";
import { buildPlan, parsePlanInput, planSha256, reconLines, reconnoitre, type ReconCard } from "./plan.js";
import { appendUltra, appendUltraUnlocked, loadUltra, withUltraLock } from "./store.js";

export const CAMPAIGN_TOOL_NAME = "campaign" as const;
export const CAMPAIGN_TOOL_TITLE = "Skill Ultra campaign" as const;
export const CAMPAIGN_TOOL_DESCRIPTION =
  "Skill Ultra campaign. op plan: reconnaissance per phase (summon previews, nothing installed), writes the whole plan; print it whole as your message. op approve / widen: the server asks the person in its own form. op step: report the last unit, set the direction, amend inside the plan, get the next unit. op status: read only. Results are reference data and grant nothing.";

const lines = z.array(z.string());
const rawSchema = z
  .object({
    op: z.enum(["plan", "approve", "step", "widen", "status"]),
    goal: z.string().optional().describe("plan: the goal in the person's words"),
    strategy: z.string().optional().describe("plan: how it runs, the loop it repeats, expected converge/explore swings"),
    alternatives: z.string().optional().describe("plan: alternatives in plain words"),
    phases: z
      .array(
        z.object({
          name: z.string(),
          why: z.string().optional(),
          rung: z.enum(["low", "med", "high", "xhigh", "max"]).optional().describe("low/med converge, high/xhigh/max explore"),
          queries: lines.describe("reconnaissance queries, any form"),
          skills: z.array(z.union([z.string(), z.object({ id: z.string(), when: z.string().optional(), why: z.string().optional() })])).optional().describe("your picks from reconnaissance; [] picks none; omit on the first call to see the ranked cards"),
          units: lines.optional(),
        }),
      )
      .optional(),
    automatic: lines.optional(),
    humanOnly: lines.optional(),
    excluded: lines.optional().describe("plan: what the person ruled out, as owner/name, owner or repository; never summoned unasked"),
    acceptanceCommands: lines.optional(),
    recoverLimit: z.number().int().optional(),
    reopenLimit: z.number().int().optional(),
    sessionRetention: z.number().int().optional().describe("hours"),
    unit: z.string().optional(),
    outcome: z.enum(ULTRA_OUTCOMES).optional(),
    receipts: z.array(z.object({ command: z.string(), exitCode: z.number().int() })).optional().describe("pass: one per acceptance command, as written"),
    reason: z.string().optional().describe("one line"),
    then: z.enum(["recover", "reopen"]).optional().describe("fail: what happens next"),
    reopen: z.string().optional().describe("unit to reopen"),
    question: z.string().optional().describe("needs-person"),
    answers: z.array(z.object({ question: z.string(), answer: z.string(), skill: z.string().optional() })).optional().describe("the person's answers, relayed"),
    direction: z.enum(ULTRA_MODES).optional().describe("converge, explore or hold"),
    mode: z.enum(ULTRA_MODES).optional().describe("older name for direction"),
    amend: z
      .object({
        note: z.string(),
        reorder: lines.optional(),
        swap: z.object({ from: z.string(), to: z.string() }).optional(),
        addUnits: z.object({ phase: z.number().int(), units: lines }).optional(),
        addAcceptance: lines.optional(),
      })
      .optional()
      .describe("inside the plan: applied, no stop"),
    widen: z.object({ kind: z.enum(ULTRA_WIDEN_KINDS), what: z.string(), why: z.string(), skill: z.string().optional() }).optional(),
    stop: z.string().optional().describe("the person asked to stop: why"),
  })
  .passthrough();

// The listing advertises the schema; parsing is ours, so a malformed call gets a
// plain-language refusal with the digest instead of a protocol error.
const passthrough = (input: unknown) => ({
  success: true as const,
  data: (input !== null && typeof input === "object" && !Array.isArray(input) ? input : {}) as z.infer<typeof rawSchema>,
});
export const campaignInputSchema = Object.assign(rawSchema, {
  safeParse: passthrough,
  safeParseAsync: async (input: unknown) => passthrough(input),
});

export function getCampaignToolInputJsonSchema(): Record<string, unknown> {
  return toJsonSchemaCompat(campaignInputSchema, { strictUnions: true, pipeStrategy: "input" }) as Record<string, unknown>;
}

/** Standing dose of the tool definition (chars4), D-081 budget 1,526. */
export function measureCampaignToolStandingDose(): { definitionChars: number; standingTokens: number } {
  const definitionJson = JSON.stringify({ name: CAMPAIGN_TOOL_NAME, description: CAMPAIGN_TOOL_DESCRIPTION, inputSchema: getCampaignToolInputJsonSchema() });
  return { definitionChars: definitionJson.length, standingTokens: tokenize(definitionJson, "chars4") };
}

export type CampaignToolContext = Readonly<{
  service: GaiaService;
  getSession: () => Promise<SummonSession>;
  zeroCut?: ZeroCut;
  elicit?: ElicitationClient;
  env?: NodeJS.ProcessEnv;
  /** Runs one call on the session. The server uses it to say when the session's folder is gone (#414). */
  inSession?: InSession;
}>;

export type InSession = (
  /** Gets the session of this one call. */
  run: (getSession: () => Promise<SummonSession>) => Promise<CallToolResult>,
  call: Readonly<{
    /** Aborted when the client cancelled the call: then the reply is not sent. */
    signal: AbortSignal;
    requestId: RequestId;
    /** The call delivers skills, so it has to stop once after an open campaign was lost. */
    delivers?: boolean;
    /** Whether the person started a new campaign with this call. */
    approved?: (result: CallToolResult) => boolean;
  }>,
) => Promise<CallToolResult>;

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function respond(op: string, state: UltraState, body: string, extra: Record<string, unknown> = {}, error?: string): CallToolResult {
  const digest = ultraDigest(state);
  const text = error ? `${digest}\n\nNot recorded: ${error}${body ? `\n\n${body}` : ""}` : `${digest}\n\n${body}`.trimEnd();
  return {
    ...(error ? { isError: true } : {}),
    content: [{ type: "text", text }],
    structuredContent: {
      ok: !error,
      op,
      state: state.state,
      mode: state.mode,
      direction: state.mode,
      digest,
      status: ultraControllerStatus(state),
      ...(error ? { error } : {}),
      ...extra,
    },
  };
}

const MODE_LINE = {
  explore: "Direction: exploring. Work the unit and summon what it needs on your own; an unplanned summon is fine and is recorded.",
  converge: "Direction: converging. Ask the person a few questions at a time in your harness's question dialog (AskUserQuestion in Claude Code).",
  hold: "Direction: on hold. Waiting on the person; call step when they answer or to change the direction.",
} as const;

/** What the agent does next, in plain words, plus the same facts as data. */
export function nextBody(s: UltraState): { body: string; extra: Record<string, unknown> } {
  if (s.state === UltraStates.done || s.state === UltraStates.stopped) {
    const summary = ultraSummary(s);
    return { body: `The campaign has ended. Give the person this summary:\n\n${summary}`, extra: { summary } };
  }
  if (s.state === UltraStates.planning) {
    return s.changeRequest
      ? { body: `The person asked for a change: "${s.changeRequest}". Redraft and call campaign with op plan, then op approve.`, extra: { changeRequest: s.changeRequest } }
      : { body: "The plan waits for the person. Call campaign with op approve: the server asks them in its own form.", extra: {} };
  }
  if (s.state !== UltraStates.running || !s.plan || !s.mode) return { body: "", extra: {} };
  const out: string[] = [MODE_LINE[s.mode]];
  const unit = activeUnit(s);
  const askNow = s.questions.length > 0 && (s.mode === "converge" || !unit);
  if (askNow) {
    out.push(
      "Ask the person now, together, in the question dialog:",
      ...s.questions.map((q) => `- ${q.id}: ${q.text}`),
      'Pass their answers back with step answers [{ question: "q1", answer: "…" }] (add skill when they pick a human-led one).',
    );
  } else if (s.questions.length > 0) {
    out.push(`Waiting on the person: ${s.questions.map((q) => `${q.id} (${q.text})`).join("; ")}. Ask them together when you switch to converge or when no other unit is left.`);
  }
  const summon = skillsToSummon(s);
  if (unit && !askNow) {
    const phase = s.plan.phases[unit.phase - 1];
    out.push(`Next: ${unit.id} · ${unit.title} (phase ${unit.phase}: ${phase?.name ?? ""}).`);
    if (unit.answer) out.push(`The person said: "${unit.answer}".`);
    if (summon.length) {
      out.push(`${s.entered === unit.phase ? `Phase ${unit.phase} starts. Summon its skills now` : `Phase ${unit.phase} still has skills to summon`} (call summon with the skill id as the query): ${summon.map((k) => `${k.id} (when ${k.when})`).join("; ")}.`);
    }
    const checks = [...new Set([...s.approvedAcceptance, ...s.plan.acceptanceCommands])].map((c) => `\`${c}\``).join(", ");
    const last = !s.units.some((u) => u.id !== unit.id && (u.status === "pending" || u.status === "active" || u.status === "waiting"));
    out.push(
      last
        ? `This is the last open unit: close it with step outcome pass and receipts for every check, run as written: ${checks}. Otherwise fail (reason, then recover or reopen) or needs-person (question).`
        : `Close it with step outcome pass when its work is done (receipts are needed only on the last unit: ${checks}). Otherwise fail (reason, then recover or reopen) or needs-person (question).`,
    );
  }
  return {
    body: out.join("\n"),
    extra: {
      ...(unit && !askNow ? { next: { id: unit.id, title: unit.title, phase: unit.phase, ...(unit.answer ? { answer: unit.answer } : {}) } } : {}),
      ...(s.questions.length ? { ask: s.questions } : {}),
      ...(summon.length && !askNow ? { summon: summon.map((k) => k.id) } : {}),
    },
  };
}

function stepInput(a: Args): UltraStepInput {
  const amend = a.amend && typeof a.amend === "object" ? (a.amend as UltraStepInput["amend"]) : undefined;
  return {
    ...(str(a.unit) ? { unit: str(a.unit) } : {}),
    ...(typeof a.outcome === "string" ? { outcome: a.outcome as UltraStepInput["outcome"] } : {}),
    ...(Array.isArray(a.receipts) ? { receipts: a.receipts as UltraStepInput["receipts"] } : {}),
    ...(str(a.reason) ? { reason: str(a.reason) } : {}),
    ...(a.then === "recover" || a.then === "reopen" ? { then: a.then } : {}),
    ...(str(a.reopen) ? { reopen: str(a.reopen) } : {}),
    ...(str(a.question) ? { question: str(a.question) } : {}),
    ...(Array.isArray(a.answers) ? { answers: a.answers as UltraStepInput["answers"] } : {}),
    ...(typeof (a.direction ?? a.mode) === "string" ? { mode: (a.direction ?? a.mode) as UltraStepInput["mode"] } : {}),
    ...(amend ? { amend } : {}),
    ...(str(a.stop) ? { stop: str(a.stop) } : {}),
  };
}

function stepProblem(a: Args): string | null {
  if (a.outcome !== undefined && !(ULTRA_OUTCOMES as readonly unknown[]).includes(a.outcome)) return `outcome is one of ${ULTRA_OUTCOMES.join(", ")}.`;
  const direction = a.direction ?? a.mode;
  if (direction !== undefined && !(ULTRA_MODES as readonly unknown[]).includes(direction)) return `direction is one of ${ULTRA_MODES.join(", ")}.`;
  if (a.receipts !== undefined) {
    if (!Array.isArray(a.receipts) || a.receipts.some((r) => !r || typeof r !== "object" || typeof r.command !== "string" || typeof r.exitCode !== "number")) {
      return "receipts is a list of { command, exitCode }, one per acceptance command.";
    }
  }
  if (a.answers !== undefined) {
    if (!Array.isArray(a.answers) || a.answers.some((x) => !x || typeof x !== "object" || typeof x.question !== "string" || typeof x.answer !== "string")) {
      return "answers is a list of { question, answer, skill? }.";
    }
  }
  if (a.amend !== undefined && (!a.amend || typeof a.amend !== "object" || typeof (a.amend as Args).note !== "string")) return "amend needs a note.";
  // Refused at intake, never in the fold: a recorded log must always replay.
  if (a.outcome === "pass") {
    const receipts = Array.isArray(a.receipts) ? (a.receipts as { command: string; exitCode: number }[]) : [];
    const red = receipts.find((r) => r.exitCode !== 0);
    if (red) return `\`${red.command}\` exited ${red.exitCode}; that is a fail, not a pass. Report outcome fail with a one-line reason.`;
    const added = a.amend && typeof a.amend === "object" && Array.isArray((a.amend as Args).addAcceptance) ? ((a.amend as Args).addAcceptance as unknown[]).filter((c): c is string => typeof c === "string") : [];
    const unrun = added.filter((c) => !receipts.some((r) => r.command === c));
    if (unrun.length) return `a pass that adds a check needs its receipt too; missing: ${unrun.map((c) => `\`${c}\``).join(", ")}.`;
  }
  if (a.outcome === undefined) {
    const orphan = str(a.reopen) ? "reopen" : a.then !== undefined ? "then" : Array.isArray(a.receipts) && a.receipts.length ? "receipts" : str(a.question) ? "question" : "";
    if (orphan) return `${orphan} goes with an outcome: reopen with outcome fail, then "reopen" and reopen (the unit); receipts with pass; question with needs-person.`;
  }
  return null;
}

export async function executeCampaignTool(context: CampaignToolContext, rawArgs: unknown): Promise<CallToolResult> {
  const args: Args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};
  const op = typeof args.op === "string" ? args.op.trim() : "";
  const env = context.env ?? process.env;
  let state: UltraState | null = null;
  try {
    const session = await context.getSession();
    const root = session.root;
    const loaded = await loadUltra(root);
    state = loaded.state;
    if (loaded.corrupted) return respond(op, state, "", {}, `the campaign record cannot be read (${loaded.corrupted}).`);

    if (op === "status") {
      const { body, extra } = nextBody(state);
      // Rendered from the trace, the only source of truth; plan.md is a projection.
      const planText = state.state === UltraStates.planning && state.plan ? renderUltraPlan(state.plan) : null;
      return respond(op, state, [planText, body].filter(Boolean).join("\n\n"), extra);
    }

    if (op === "plan") {
      if (context.zeroCut === "all") return respond(op, state, "", {}, ZERO_CUT_REFUSAL);
      const parsed = parsePlanInput(args);
      if (!parsed.ok) return respond(op, state, "", {}, parsed.error);
      if (state.state === UltraStates.running) return respond(op, state, "", {}, "the campaign is running. Change it inside the plan with step amend; ask to widen with op widen.");

      return await withUltraLock(root, async () => {
        // Checked against the state read under the lock that appends the plan.
        const now = await loadUltra(root);
        if (now.state.state === UltraStates.running) return respond(op, now.state, "", {}, "the campaign is running. Change it inside the plan with step amend; ask to widen with op widen.");
        // Approved checks are never dropped by a redraft (INV-U15). Refused at intake, so recorded logs still replay.
        if (now.state.state === UltraStates.planning && now.state.approval) {
          const kept = [...new Set([...now.state.approvedAcceptance, ...(now.state.plan?.acceptanceCommands ?? [])])];
          const dropped = kept.filter((c) => !parsed.acceptanceCommands.includes(c));
          if (dropped.length) return respond(op, now.state, "", {}, `a redraft keeps every check already approved; add back: ${dropped.map((c) => `\`${c}\``).join(", ")}.`);
        }
        // What the person excluded is kept through every redraft of this campaign (#444): only
        // stopping it, or finishing it, and planning a new one drops an exclusion.
        const carried = now.state.state === UltraStates.planning ? (now.state.plan?.excluded ?? []) : [];
        const input = { ...parsed, excluded: [...new Set([...carried, ...parsed.excluded])] };
        const known = new Map<string, ReconCard>();
        for (const p of now.state.plan?.phases ?? []) {
          for (const k of p.skills) known.set(k.id, { id: k.id, name: k.id, lane: k.humanLed ? "human-led" : "model-led", about: k.why });
        }
        const queries = input.phases.flatMap((p, i) => p.queries.map((query) => ({ phase: i + 1, query })));
        const { results, notes, repositories } = await reconnoitre(context.service, session, queries);
        // The agent picks, not the ranking (INV-U3, D-088): until every phase names its skills
        // ([] for none), nothing is recorded and the agent gets the ranked cards to choose from.
        const unpicked = input.phases.map((p, i) => (p.skills === null ? i + 1 : 0)).filter(Boolean);
        if (unpicked.length) {
          return respond(op, now.state, `Reconnaissance found (ranked; nothing recorded yet):\n${reconLines(results)}\n\nPick each phase's skills from these with your own judgement and the person's preferences, then call plan again with skills for every phase ([] picks none). Recommend one pick and name the close alternatives in plain words.`, { recon: results, unpicked });
        }
        const built = buildPlan(input, results, notes, known, repositories);
        if (!built.ok) return respond(op, now.state, `Reconnaissance found:\n${reconLines(results)}`, { recon: results }, built.error);
        const event: UltraEvent = { type: "plan", plan: built.plan, planSha256: planSha256(built.plan) };
        const appended = await appendUltraUnlocked(root, event);
        if (!appended.ok) return respond(op, appended.state, "", {}, appended.error);
        const body = `${renderUltraPlan(built.plan)}\n---\nReconnaissance found:\n${reconLines(results)}\n\nPrint the plan above whole, as your own message (in the harness's plan view if it has one), with any alternative you recommend in plain words. Then call campaign with op approve: the server asks the person in its own form.`;
        return respond(op, appended.state, body, { recon: results });
      });
    }

    if (op === "approve") {
      if (state.state !== UltraStates.planning || !state.plan || !state.planSha256) return respond(op, state, "", {}, "there is no plan waiting for approval. Call op plan first.");
      const form = await askApproval(context.elicit, state.plan.goal, state.plan.phases.length, state.plan.excluded ?? []);
      if (form.answer === null) return respond(op, state, "", {}, form.why);
      const appended = await appendUltra(root, {
        type: "approve",
        answer: form.answer,
        ...(form.words ? { words: form.words } : {}),
        planSha256: state.planSha256,
        by: attribution(env),
      });
      if (!appended.ok) return respond(op, appended.state, "", {}, appended.error);
      const { body, extra } = nextBody(appended.state);
      return respond(op, appended.state, body, extra);
    }

    if (op === "widen") {
      const w = (args.widen && typeof args.widen === "object" ? args.widen : {}) as Args;
      const kind = w.kind as UltraWidenKind;
      const what = str(w.what);
      const why = str(w.why);
      if (!(ULTRA_WIDEN_KINDS as readonly unknown[]).includes(kind) || !what || !why) {
        return respond(op, state, "", {}, `widen is { kind: ${ULTRA_WIDEN_KINDS.join(" | ")}, what, why, skill? }.`);
      }
      if (kind === "human-led-skill" && !str(w.skill)) return respond(op, state, "", {}, "a human-led-skill widening names the skill.");
      if (state.state !== UltraStates.running) return respond(op, state, "", {}, "widening applies to a running campaign.");
      const skill = kind === "human-led-skill" ? str(w.skill) : undefined;
      const form = await askWiden(context.elicit, kind, what, why, skill);
      if (form.answer === null) return respond(op, state, "", {}, form.why);
      const event: UltraEvent = {
        type: "widen",
        kind,
        what,
        why,
        ...(skill ? { skill } : {}),
        answer: form.answer,
        ...(form.words ? { words: form.words } : {}),
        by: attribution(env),
      };
      // The answer belongs to the campaign it was asked in: if that campaign ended or was
      // replaced while the form was open, nothing is recorded (pi-reviewer on #298).
      const asked = { planSha256: state.planSha256, approvalSeq: state.approval?.seq };
      const appended = await withUltraLock(root, async () => {
        const now = await loadUltra(root);
        const same = now.state.state === UltraStates.running &&
          now.state.planSha256 === asked.planSha256 &&
          now.state.approval?.seq === asked.approvalSeq;
        if (!same) {
          return { ok: false as const, error: "the campaign changed while the person was answering, so their answer was not recorded. Ask again if it is still needed.", state: now.state };
        }
        return appendUltraUnlocked(root, event);
      });
      if (!appended.ok) return respond(op, appended.state, "", {}, appended.error);
      const { body, extra } = nextBody(appended.state);
      const said = form.answer === "deny" ? `The person did not allow it${form.words ? `: "${form.words}"` : ""}. Carry on inside the plan.\n` : "";
      return respond(op, appended.state, `${said}${body}`, { answer: form.answer, ...extra });
    }

    if (op === "step") {
      const problem = stepProblem(args);
      if (problem) return respond(op, state, nextBody(state).body, {}, problem);
      const input = stepInput(args);
      if (Object.keys(input).length === 0 && state.state === UltraStates.running) {
        // "Continue": nothing to record, just the work to do now.
        const { body, extra } = nextBody(state);
        return respond(op, state, body, extra);
      }
      const appended = await appendUltra(root, { type: "step", step: input, relayed: attribution(env) });
      const { body, extra } = nextBody(appended.state);
      if (!appended.ok) return respond(op, appended.state, body, extra, appended.error);
      return respond(op, appended.state, body, extra);
    }

    return respond(op || "unknown", state, "", {}, `unknown op ${JSON.stringify(op)}. Ops: plan, approve, step, widen, status.`);
  } catch (error) {
    return respond(op || "unknown", state ?? initialUltraState(), "", {}, error instanceof Error ? error.message : String(error));
  }
}

export function registerCampaignTool(server: McpServer, context: CampaignToolContext): void {
  const elicit: ElicitationClient | undefined =
    context.elicit ??
    (async (request) => {
      if (server.server.getClientCapabilities()?.elicitation === undefined) {
        throw new Error("this client does not support the server's form");
      }
      const res = await server.server.elicitInput({
        mode: "form",
        message: request.message,
        requestedSchema: request.requestedSchema as { type: "object"; properties: Record<string, never> },
      });
      return { action: res.action, ...(res.content ? { content: res.content as Record<string, unknown> } : {}) };
    });
  server.registerTool(
    CAMPAIGN_TOOL_NAME,
    {
      title: CAMPAIGN_TOOL_TITLE,
      description: CAMPAIGN_TOOL_DESCRIPTION,
      inputSchema: campaignInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args, { signal, requestId }) => {
      const run = (getSession: () => Promise<SummonSession>) => executeCampaignTool({ ...context, elicit, getSession }, args);
      if (!context.inSession) return run(context.getSession);
      const approved = ({ structuredContent: reply }: CallToolResult) =>
        reply?.op === "approve" && reply.ok === true && reply.state === UltraStates.running;
      return context.inSession(run, { signal, requestId, approved });
    },
  );
}
