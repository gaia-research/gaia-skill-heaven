// Product-driven fixtures for scripts/proof-check.mjs (U9, round 13). Every campaign result in these session
// logs is produced by the product itself, in-process: `executeCampaignTool` (packages/skill-summon/src/campaign/
// tool.ts), which dispatches to the ops and to operator.ts (executeOperatorDecide / executeOperatorAmend /
// executeOperatorAnswer) and wraps each result with toCampaignCallToolResult, against a disposable session store.
// The trace, evidence, charter.json, recon.json and incidents.json are the store's own files. The person's form
// answers are scripted elicitation responses; the Console hook's injected context comes from the Console's
// readCampaignFacts + composeCampaignContext. Only the Claude Code log envelope (record types, tool_use ids, the
// compaction marker) and the summon tool's result are built here: a summon materializes a skill from a remote
// source, so its trace entry is appended through the store exactly as the summon server appends it
// (mcp/server.ts onAfterMaterialize), and its result carries the fields the checker reads.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AgentOps,
  ElicitationActions,
  MULTIPLEXER_ENV_VARS,
  OPERATOR_MULTIPLEXED_OPT_IN_ENV,
  OPERATOR_MULTIPLEXED_OPT_IN_VALUE,
  OperatorDecisionChoices,
} from "../packages/core/src/index.js";
import {
  CampaignStore,
  GaiaService,
  InMemoryGaiaRegistrySource,
  executeCampaignTool,
  executeOperatorDecide,
  type GaiaRegistryDocuments,
} from "../packages/skill-summon/src/index.js";
import { openSession, type SummonSession } from "../packages/skill-summon/src/summon/session.js";
import { composeCampaignContext, readCampaignFacts } from "../packages/console/src/campaign-context.js";

export const PRODUCT_HARNESS_SID = "7d1e9a20-2222-4333-8444-a55566677788";
const CAMPAIGN_TOOL = "mcp__plugin_skill-heaven_skill-summon__campaign";
const SUMMON_TOOL = "mcp__plugin_skill-heaven_skill-summon__summon";
const CONSOLE_COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/campaign-context.mjs"';

function skill(id: string, generic: string, name: string, description: string, invocation: "model" | "human" = "model") {
  return {
    id, name, contributor: id.split("/")[0]!, genericSkillRef: generic, status: "named", description,
    catalogRef: id.replace("/", "-"), tags: [generic], links: { github: `https://github.com/gaia-research/skill-${generic}/blob/main/SKILL.md` },
    evidence: [], invocation,
  };
}
function documents(): GaiaRegistryDocuments {
  const generic = (id: string, name: string, description: string) => ({ id, name, type: "basic", description, prerequisites: [], derivatives: [], evidence: [], status: "active" });
  return {
    generic: {
      generatedAt: "2026-11-15T00:00:00.000Z",
      skills: [
        generic("security-audit", "Security Audit", "Audit code for security vulnerabilities and injection."),
        generic("typecheck-guard", "Typecheck Guard", "Verify TypeScript compilation and static invariants."),
        generic("index-diff", "Index Diff", "Diff a retrieval index against its source to find lag."),
      ],
    },
    named: {
      generatedAt: "2026-11-15",
      buckets: {
        "security-audit": [skill("audit/security-review", "security-audit", "Security Review", "Audit code for security vulnerabilities and injection.")],
        "typecheck-guard": [skill("qa/typecheck-guard", "typecheck-guard", "Typecheck Guard", "Verify TypeScript compilation and static invariants.")],
        "index-diff": [skill("ops/index-diff", "index-diff", "Index Diff", "Diff a retrieval index against its source to find lag.")],
      },
    },
  } as unknown as GaiaRegistryDocuments;
}

/** A form response the person gives; a function sees the form the product shows (to type a digest it displays). */
export type Form = { action: "accept" | "cancel" | "decline"; content?: Record<string, unknown> };
export type FormScript = Form | ((request: { message: string }, index: number) => Form);
export const approve: Form = { action: ElicitationActions.accept, content: { decision: OperatorDecisionChoices.approve } };
export const declineInForm: Form = { action: ElicitationActions.accept, content: { decision: OperatorDecisionChoices.decline } };
export const cancelForm: Form = { action: ElicitationActions.cancel };
export const declineForm: Form = { action: ElicitationActions.decline };
export const answerWith = (answer: string): Form => ({ action: ElicitationActions.accept, content: { answer } });

type Rec = Record<string, unknown>;
const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(MULTIPLEXER_ENV_VARS.map((k) => [k, undefined]));
export const multiplexedEnv = (optIn: boolean): NodeJS.ProcessEnv => ({
  ...cleanEnv(), TMUX: "/tmp/tmux-1/default,1,0", ...(optIn ? { [OPERATOR_MULTIPLEXED_OPT_IN_ENV]: OPERATOR_MULTIPLEXED_OPT_IN_VALUE } : {}),
});

/** One product-driven campaign session and the Claude Code log of it. */
export class ProductRun {
  readonly records: Rec[] = [];
  readonly results: { op: string; result: Rec; isError: boolean }[] = [];
  private n = 0;
  private constructor(readonly parent: string, readonly session: SummonSession, private readonly service: GaiaService) {}

  static async start(): Promise<ProductRun> {
    const parent = mkdtempSync(join(realpathSync(tmpdir()), "proof-check-product-"));
    const tempRoot = join(parent, "tmp");
    mkdirSync(tempRoot);
    const session = await openSession({ tempRoot, harnessSessionId: PRODUCT_HARNESS_SID, id: "product-session-fixture" });
    return new ProductRun(parent, session, new GaiaService(new InMemoryGaiaRegistrySource(documents()), { now: () => new Date("2026-11-18T12:00:00Z") }));
  }

  get root(): string {
    return this.session.root;
  }

  private push(r: Rec) {
    this.records.push({ ...r, sessionId: PRODUCT_HARNESS_SID });
  }
  prompt(text: string) {
    this.push({ type: "user", message: { content: text } });
  }
  private log(tool: string, input: Rec, content: unknown, isError: boolean) {
    const id = `toolu_p${++this.n}`;
    this.push({ type: "assistant", message: { content: [{ type: "tool_use", id, name: tool, input }] } });
    this.push({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content }] } });
  }

  /** One campaign tool call through the product, with the person's form response if it asks for one. */
  async campaign(args: Rec, form?: FormScript, env: NodeJS.ProcessEnv = cleanEnv()): Promise<Rec> {
    let asked = 0;
    const out = await executeCampaignTool(
      {
        service: this.service,
        getSession: async () => this.session,
        elicit: async (request) => {
          const f = typeof form === "function" ? form(request as { message: string }, asked) : form;
          asked++;
          return (f ?? { action: ElicitationActions.cancel }) as never;
        },
        env,
      },
      args,
    );
    const result = out.structuredContent as Rec;
    this.results.push({ op: String(args.op), result, isError: out.isError === true });
    this.log(CAMPAIGN_TOOL, args, out.content, out.isError === true);
    return result;
  }

  /** Log a result captured earlier from the product as one more campaign call (a test arranging the log). */
  logCaptured(args: Rec, result: Rec) {
    const isError = result.ok === false || result.refused === true;
    this.log(CAMPAIGN_TOOL, args, [{ type: "text", text: JSON.stringify(result, null, 2) }], isError);
  }

  /** Append an event through the store, exactly as the product op that writes it does. */
  async append(event: Rec, options?: Rec) {
    const store = await CampaignStore.load(this.root);
    return (await store.append(event as never, options as never)) as unknown as Rec;
  }

  /** The work-unit queue as the store holds it (what next.ts hashes into unitsSha256). */
  async unitsState(): Promise<Rec | null> {
    const store = await CampaignStore.load(this.root);
    return (await store.loadUnitsState()) as unknown as Rec | null;
  }

  /**
   * The stopOnContentDecline variant: tool.ts never sets it, so the campaign tool cannot reach it. Driven through
   * executeOperatorDecide directly and wrapped as toCampaignCallToolResult wraps every result.
   */
  async decideStoppingOnDecline(form: Form): Promise<Rec> {
    const result = (await executeOperatorDecide(this.session, { elicit: async () => form as never, env: cleanEnv(), stopOnContentDecline: true })) as unknown as Rec;
    const isError = result.ok === false || result.refused === true;
    this.results.push({ op: "decide", result, isError });
    this.log(CAMPAIGN_TOOL, { op: "decide" }, [{ type: "text", text: JSON.stringify(result, null, 2) }], isError);
    return result;
  }

  /**
   * A model-led summon of a skill outside the manifest for the unit in progress: the trace entry is appended
   * through the store as the summon server appends it; the result carries what the summon tool returns.
   */
  async summonUnplanned(query: string, skillId: string, unit: string) {
    const store = await CampaignStore.load(this.root);
    await store.append({ channel: "agent", op: AgentOps.summon, unplanned: true, skills: [skillId], workUnit: unit } as never);
    const status = await this.statusDigest();
    const payload = {
      query, surface: "any", source: "fixture", summoned: [{ id: skillId, name: skillId }], previewed: [], noMatch: null, filtered: [], margin: 0.5,
      skipped: [], suites: [], sessionRoot: this.root,
      arbor: { publicationState: "unavailable", note: "Arbor publication unavailable; nothing was consulted." },
      digest: status,
    };
    this.log(SUMMON_TOOL, { query }, [{ type: "text", text: JSON.stringify(payload, null, 2) }, { type: "text", text: String((status as Rec).text) }], false);
  }

  private async statusDigest(): Promise<Rec> {
    const out = await executeCampaignTool({ service: this.service, getSession: async () => this.session, env: cleanEnv() }, { op: "status" });
    return (out.structuredContent as Rec).digest as Rec;
  }

  /** A compaction (or a resume) and the Console hook's run and context, composed by the Console's own code. */
  async transition(kind: "compact" | "resume") {
    if (kind === "compact") this.push({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual" } });
    const facts = await readCampaignFacts(this.root);
    const context = composeCampaignContext(kind, facts.digest, facts.approval);
    this.push({
      type: "attachment",
      attachment: {
        type: "hook_success", hookName: `SessionStart:${kind}`, hookEvent: "SessionStart", command: CONSOLE_COMMAND, exitCode: 0, stderr: "",
        stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } }),
      },
    });
    this.push({ type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", toolUseID: "SessionStart", hookEvent: "SessionStart", content: [context] } });
  }

  writeLog(name = "product-session.jsonl", records: Rec[] = this.records): string {
    const path = join(this.parent, name);
    writeFileSync(path, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`);
    return path;
  }
}

export const PACKET = {
  workAffected: ["u1"],
  whatWasAttempted: "Ran npm test on u1 and diffed the index.",
  whyProgressStopped: "Where the refreshed index lives is a product decision.",
  branchesExplored: ["session dir", "project file"],
  evidence: ["verify fail on u1", "unplanned summon of ops/index-diff for u1"],
  skillsConsulted: ["audit/security-review"],
  whatIsRuledOut: ["writing to the user's config (P3)"],
  options: [
    { option: "Keep it in the session dir", tradeoff: "lost at session end" },
    { option: "A project file", tradeoff: "shared state" },
  ],
  reasonNeedsPerson: "product-intent",
  questions: ["Where should the refreshed index live?"],
  whatHappensAfterAnswer: "Resume u1 and run npm test.",
};

/** The steps of a run up to the proposal; returns what the later steps need. */
export async function openToProposal(run: ProductRun) {
  run.prompt("/skill-ultra close the retrieval-lag issue");
  await run.campaign({ op: "open", goal: "Close the retrieval-lag issue", workUniverse: ["packages/core"], repositories: ["gaia-research/gaia-skill-heaven"], acceptanceCommands: ["npm test"], humanOnlyOperations: ["merge"], stopConditions: ["authority boundary"] });
  const recon = await run.campaign({ op: "recon", gaps: ["security audit", "typescript verify"] });
  const gaps = (recon.recon as { gaps: { candidates: { cardRef: string }[] }[]; reconId: string });
  const proposal = { op: "propose", reconId: gaps.reconId, arsenal: [{ id: "u1", cardRef: gaps.gaps[0]!.candidates[0]!.cardRef }, { id: "u2", cardRef: gaps.gaps[1]!.candidates[0]!.cardRef }], recoverLimit: 2, reopenLimit: 1, sessionRetention: 3 };
  await run.campaign(proposal);
  return { proposal };
}

/**
 * From an approved campaign to the end: the first unit, a compaction, a failing verification, the gap
 * reconnaissance and an unplanned summon for it, a resume, the incident, the person's answer and the next unit.
 * `beforeAnswer` lets a test put other legitimate person actions in front of the answer.
 */
export async function approvedToEnd(run: ProductRun, opts: { beforeAnswer?: () => Promise<void> } = {}) {
  run.prompt("Continue.");
  await run.transition("compact");
  await run.campaign({ op: "next" });
  await run.campaign({ op: "report", unitId: "u1", outcome: "fail", command: "npm test", exitCode: 1, output: "1 failed" });
  await run.campaign({ op: "recon", gaps: ["index diff"], workUnit: "u1" });
  await run.summonUnplanned("index diff", "ops/index-diff", "u1");
  await run.transition("resume");
  run.prompt("Continue.");
  await run.campaign({ op: "incident", packet: PACKET });
  run.prompt("/skill-ultra answer");
  if (opts.beforeAnswer) await opts.beforeAnswer();
  await run.campaign({ op: "answer" }, answerWith("Keep it in the session dir"));
  await run.campaign({ op: "next" });
}

/** The amendment form: the person types the resulting short digest the product shows. */
export const amendForm = (request: { message: string }): Form => {
  const m = /resulting shortDigest: ([0-9a-f]{12})/.exec(request.message) ?? /short digest \(([0-9a-f]{12})\)/.exec(request.message);
  return { action: ElicitationActions.accept, content: { decision: OperatorDecisionChoices.amend, digest: m?.[1] ?? "" } };
};

/**
 * Operator results captured from one product run, for fixtures whose trace is synthetic: a test rebinds a captured
 * result to its own trace entry (entry, the record's seq, revision and digests) and keeps every other field as the
 * product wrote it. Kinds: decide approved, cancelled, form-declined and declined in the form; amend accepted;
 * answer accepted, cancelled and declined.
 */
export async function captureOperatorResults() {
  const run = await ProductRun.start();
  await openToProposal(run);
  const decideCancel = await run.campaign({ op: "decide" }, cancelForm);
  const decideFormDecline = await run.campaign({ op: "decide" }, declineForm);
  const decideDeclineInForm = await run.campaign({ op: "decide" }, declineInForm);
  const amendAccept = await run.campaign({ op: "amend", recoverLimit: 3 }, amendForm);
  const decideApprove = await run.campaign({ op: "decide" }, approve);
  let answerCancel: Rec = {};
  let answerDecline: Rec = {};
  await approvedToEnd(run, {
    beforeAnswer: async () => {
      answerCancel = await run.campaign({ op: "answer" }, cancelForm);
      answerDecline = await run.campaign({ op: "answer" }, declineForm);
    },
  });
  const answerAccept = run.results.filter((r) => r.op === "answer").at(-1)!.result;
  return { decideCancel, decideFormDecline, decideDeclineInForm, amendAccept, decideApprove, answerCancel, answerDecline, answerAccept };
}

/**
 * The steps up to the proposal when reconnaissance found no capability for a gap: the proposal cites a recon gap
 * (a native unit, no skill) instead of a card. `mixed` keeps the first gap matched, so u1 is a skill unit and u2 a
 * native unit; otherwise every gap is a no-match and both units are native.
 */
export async function openToNativeProposal(run: ProductRun, opts: { mixed?: boolean } = {}) {
  run.prompt("/skill-ultra close the retrieval-lag issue");
  await run.campaign({ op: "open", goal: "Close the retrieval-lag issue", workUniverse: ["packages/core"], repositories: ["gaia-research/gaia-skill-heaven"], acceptanceCommands: ["npm test"], humanOnlyOperations: ["merge"], stopConditions: ["authority boundary"] });
  const recon = await run.campaign({ op: "recon", gaps: [opts.mixed ? "security audit" : "zxqv nothing alpha", "zxqv nothing beta"] });
  const r = recon.recon as { gaps: { status: string; candidates: { cardRef: string }[] }[]; reconId: string };
  const first = opts.mixed ? { id: "u1", cardRef: r.gaps[0]!.candidates[0]!.cardRef } : { id: "u1", gapRef: `recon:${r.reconId}:gap:0` };
  const proposal = { op: "propose", reconId: r.reconId, arsenal: [first, { id: "u2", gapRef: `recon:${r.reconId}:gap:1` }], recoverLimit: 2, reopenLimit: 1, sessionRetention: 3 };
  await run.campaign(proposal);
  return { proposal, recon: r };
}
