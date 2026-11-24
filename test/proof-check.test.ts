// scripts/proof-check.mjs (U9, #126): the §8 proof checker fails closed. Every trace
// here is synthetic, built through the real campaign engine and written the way the
// store writes it (trace.jsonl plus the sibling evidence.jsonl), so `skill-zero
// --campaign-verify` accepts it. Session logs are built in the shape Claude Code
// 2.1.330 writes. Each checker run is a subprocess with HOME and TMPDIR set to
// disposable directories.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CampaignDecisions,
  CampaignStates,
  DecisionActions,
  EngineOps,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
  WorkUnitStates,
  campaignSha256Hex,
  canonicalCampaignJson,
  computeCampaignTraceSeq0Sha256,
  createAttestedReceipt,
  formatCampaignEvidenceLine,
  formatCampaignTraceLine,
  replayCampaign,
  serializeCampaignRecord,
  type CampaignCharter,
  type CampaignRecon,
  type ConvergenceIncident,
} from "../packages/core/src/index.js";
import {
  PACKET as PRODUCT_PACKET, ProductRun, amendForm, answerWith, approve, approvedToEnd, cancelForm, captureOperatorResults, declineForm, declineInForm,
  multiplexedEnv, openToProposal,
} from "./proof-check-product-run.js";

/**
 * Operator results as the product writes them (round 13): captured once from a product run (proof-check-product-run.ts,
 * executeCampaignTool -> operator.ts -> toCampaignCallToolResult). A synthetic fixture rebinds one to its own trace
 * entry and keeps every other field as the product wrote it; nothing operator-facing is hand-written.
 */
const PRODUCT = await captureOperatorResults();
type Rec = Record<string, any>;
/**
 * A captured operator result bound to a synthetic trace entry: the entry, and the record's seq, revision and
 * accepted/refused (operator.ts sets them from the appended entry), plus overrides.
 */
function rebind(captured: Rec, e: Rec | null, top: Rec = {}, record: Rec = {}): Rec {
  const out: Rec = { ...captured, ...top };
  if (e) out.entry = e;
  else delete out.entry;
  out.operatorEntry = {
    ...captured.operatorEntry,
    ...(e ? { seq: e.seq, charterRevision: e.charterRevision, accepted: e.accepted, refused: !e.accepted } : {}),
    ...record,
  };
  return out;
}

const SCRIPT = join(import.meta.dirname, "../scripts/proof-check.mjs");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
/** Fixtures live under the real temp path: the checker refuses any symlinked path component (macOS /var is one). */
const REAL_TMP = realpathSync(tmpdir());
function tempDir(prefix: string) {
  const d = mkdtempSync(join(REAL_TMP, prefix));
  dirs.push(d);
  return d;
}

const charter: CampaignCharter = {
  schema: CAMPAIGN_SCHEMA_IDS.charter,
  revision: 1,
  goal: "synthetic proof fixture",
  allowedSkills: ["skill-a", "skill-b"],
  queue: [
    { id: "u1", skill: "skill-a", reconCitation: "cit:1" },
    { id: "u2", skill: "skill-b", reconCitation: "cit:1" },
  ],
  recoverLimit: 2,
  reopenLimit: 1,
  sessionRetention: 24,
  clauses: ["verify-command"],
  acceptanceCommands: ["npm test"],
};
const incident: ConvergenceIncident = {
  schema: CAMPAIGN_SCHEMA_IDS.incident,
  id: "inc-1",
  description: "Where shortcuts live is a product decision",
  skills: ["skill-a"],
  requiresPerson: true,
};
const terminal = {
  attribution: OPERATOR_ATTRIBUTION,
  operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
  multiplexed: false,
  optIn: false,
} as const;

const lenses = () => ({
  retrieval: { score: 1, margin: 0.5, matchKind: "ranked" },
  lane: { status: "present", invocation: "model", lane: "model-led", convergenceOnly: false },
  installability: { status: "absent-unknown", state: "unknown" },
  arbor: { status: "absent-publication-unavailable", hellHeaven: { status: "absent-not-published" } },
  graph: { status: "absent-publication-unavailable" },
  freshness: { status: "present" },
});
const gapLenses = () => ({
  freshness: { status: "present" },
  installability: { status: "absent-not-configured" },
  arbor: { status: "absent-unavailable", hellHeaven: { status: "absent-not-published" } },
  graph: { status: "absent-publication-unavailable" },
});

/**
 * Real-shaped artifacts, bound to the trace as the product binds them: a recon event's citations carry
 * `recon-sha256:<reconId>:<core sha of the recon record>`, and a charter carries
 * `charter-sha256:r<revision>:<core sha of charter.json>` (store.ts computeReconCoreSha256 / computeCharterCoreSha256).
 */
const coreSha = (v: unknown) => campaignSha256Hex(canonicalCampaignJson(v));
/** How the checker shows text from the run: its sha256 prefix and length, never the text. */
const digestOf = (t: string) => `sha256:${createHash("sha256").update(t, "utf8").digest("hex").slice(0, 12)} (${t.length} chars)`;
function boundRecon(reconId: string, gaps: unknown[], base: string[]) {
  const core = coreSha({ schema: CAMPAIGN_SCHEMA_IDS.recon, reconId, gaps, findings: [], citations: base });
  const citations = [...base, `recon-sha256:${reconId}:${core}`];
  return {
    record: { schema: CAMPAIGN_SCHEMA_IDS.recon, reconId, gaps, findings: [], citations },
    event: { schema: CAMPAIGN_SCHEMA_IDS.recon, findings: [], citations } as CampaignRecon,
  };
}
function boundCharter(manifestEntries: unknown[], base: CampaignCharter = charter) {
  const template = { clauses: [...base.clauses], charterSha256: "a".repeat(64), shortDigest: "a".repeat(12) };
  const manifest = { schema: CAMPAIGN_SCHEMA_IDS.manifest, reconId: "recon-1", gaps: [], entries: manifestEntries };
  const core = coreSha({ schema: CAMPAIGN_SCHEMA_IDS.charter, reconId: "recon-1", charter: base, charterTemplate: template, manifest });
  const clause = `charter-sha256:r${base.revision}:${core}`;
  const boundCharterValue: CampaignCharter = { ...base, clauses: [...base.clauses, clause] };
  return {
    charter: boundCharterValue,
    strategy: {
      schema: CAMPAIGN_SCHEMA_IDS.charter, reconId: "recon-1", charter: boundCharterValue,
      charterTemplate: { ...template, clauses: [...template.clauses, clause] }, manifest,
      charterSha256: template.charterSha256, shortDigest: template.shortDigest,
    },
  };
}
const defaultReconGaps = () => [{ gapIndex: 0, query: "retrieval index lag", status: "matched", ...gapLenses(), candidates: [{ id: "skill-a", ...lenses() }] }];
const defaultGapReconGaps = () => [
  { gapIndex: 0, query: "index diff", status: "matched", ...gapLenses(), candidates: [{ id: "skill-c", ...lenses() }] },
  { gapIndex: 1, query: "retrieval index refresh", status: "matched", ...gapLenses(), candidates: [{ id: "skill-a", ...lenses() }] },
];
const defaultManifest = () => [{ id: "skill-a", gap: "retrieval index lag", gapIndex: 0, ...lenses() }, { id: "skill-b", gap: "ci matrix", gapIndex: 1, ...lenses() }];
const RECON1 = boundRecon("recon-1", defaultReconGaps(), ["cit:1"]);
const RECON2 = boundRecon("recon-2", defaultGapReconGaps(), ["cit:2"]);
const CHARTER1 = boundCharter(defaultManifest());
/** The product's approve record, bound to the default fixture's decide (seq 3, r1, CHARTER1's digests). */
const PRODUCT_DECIDE_RECORD = { ...(PRODUCT.decideApprove.operatorEntry as Entry), seq: 3, charterRevision: 1, charterSha256: CHARTER1.strategy.charterSha256, shortDigest: CHARTER1.strategy.shortDigest };

/**
 * The agent's incident as the product persists it (ops/incident.ts, store.ts): a record in campaign/incidents.json
 * whose shortDigest is the first 12 hex of computeIncidentRecordSha256 over {schema, incidentId, charterRevision,
 * openedAtSeq, packet}; the incident and answer events carry the sha of the whole store as it was written.
 */
const PACKET = {
  workAffected: ["u1"],
  whatWasAttempted: "moved the shortcuts into the session dir",
  whyProgressStopped: "Where shortcuts live is a product decision",
  branchesExplored: ["session dir", "user config"],
  evidence: ["npm test: 1 failed"],
  skillsConsulted: ["skill-a"],
  whatIsRuledOut: ["writing to the user's config (P3)"],
  options: [{ option: "keep them in the session dir", tradeoff: "lost at session end" }, { option: "a project file", tradeoff: "shared state" }],
  reasonNeedsPerson: "product-decision",
  questions: ["Where should shortcuts live?"],
  whatHappensAfterAnswer: "u1 resumes with the chosen location",
};
function incidentStores(incidentId: string, openedAtSeq: number, answeredAtSeq: number, answer: string) {
  const sha = coreSha({ schema: CAMPAIGN_SCHEMA_IDS.incident, incidentId, charterRevision: 1, openedAtSeq, packet: PACKET });
  const record = {
    schema: CAMPAIGN_SCHEMA_IDS.incident, incidentId, charterRevision: 1, status: "open", openedAtSeq, packet: PACKET,
    incidentSha256: sha, shortDigest: sha.slice(0, 12), answeredAtSeq: null, answer: null, answerProvenance: null,
    supersededAtSeq: null, supersededByCharterRevision: null,
  };
  const open = { schema: CAMPAIGN_SCHEMA_IDS.incident, activeIncidentId: incidentId, incidents: [record] };
  const answered = {
    schema: CAMPAIGN_SCHEMA_IDS.incident, activeIncidentId: null,
    incidents: [{ ...record, status: "answered", answeredAtSeq, answer, answerProvenance: { attribution: OPERATOR_ATTRIBUTION, operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION, multiplexed: false, optIn: false } }],
  };
  return { record, open, answered, openSha: coreSha(open), answeredSha: coreSha(answered) };
}
const INC1 = incidentStores("inc-1", 8, 9, "keep them in the session dir");

type Ev = Record<string, unknown>;
const ev = {
  open: { channel: "agent", op: AgentOps.open, acceptanceCommands: ["npm test"], sessionId: "summon-session-fixture" },
  recon: { channel: "agent", op: AgentOps.recon, recon: RECON1.event },
  propose: { channel: "agent", op: AgentOps.propose, charter: CHARTER1.charter },
  approve: { channel: "operator", op: OperatorVerbs.decide, action: DecisionActions.approve, charterRevision: 1, ...terminal },
  next1: { channel: "agent", op: AgentOps.next, workUnit: "u1" },
  gapRecon: { channel: "agent", op: AgentOps.recon, recon: RECON2.event, workUnit: "u1" },
  unplanned: { channel: "agent", op: AgentOps.summon, unplanned: true, skills: ["skill-c"], workUnit: "u1" },
  fail: {
    channel: "engine",
    op: EngineOps.verify,
    passed: false,
    clause: "verify-command",
    workUnit: "u1",
    receipt: createAttestedReceipt({ unitId: "u1", command: "npm test", output: "1 failed", exitCode: 1 }),
  },
  incident: { channel: "agent", op: AgentOps.incident, incident, incidentSha256: INC1.openSha },
  answer: { channel: "operator", op: OperatorVerbs.answer, incidentId: "inc-1", answer: "keep them in the session dir", ...terminal, incidentSha256: INC1.answeredSha },
  next2: { channel: "agent", op: AgentOps.next, workUnit: "u2" },
} satisfies Record<string, Ev>;
const ORDER = ["open", "recon", "propose", "approve", "next1", "gapRecon", "unplanned", "fail", "incident", "answer", "next2"] as const;
type Key = (typeof ORDER)[number];

type Entry = Record<string, any>;
/** Claude Code's session id, as session.json records it and as every session-log record carries it. */
const HARNESS_SID = "3f6c2a10-1111-4222-8333-944455556666";
type Fixture = {
  parent: string; root: string; campaignDir: string; tracePath: string; entries: Entry[]; keys: Key[]; gapReconRecord: unknown;
  /** charter.json as written (its digests are what a decide or amend record carries). */
  strategy: Entry;
  /** The shortDigest of the first accepted answer's record (operator.ts): its incident record's, else the sha of the incident in force. */
  answerDigest: string | null;
};

/** A disposable session root with campaign/trace.jsonl + evidence.jsonl and the lens artifacts. */
function writeSession(
  opts: {
    omit?: Key[]; replace?: Partial<Record<Key, Ev>>; extra?: Ev[]; noRecon?: boolean; harnessSessionId?: string; binding?: false;
    /** Gaps of the gap reconnaissance (its recon record is recon.json when it is the last accepted recon). */
    gapReconGaps?: unknown[];
    /** Manifest entries of the proposed charter (bound into charter.json and the trace's charter clause). */
    manifest?: unknown[];
    /** A raw charter.json written as is (not bound). */
    charterFile?: unknown;
  } = {},
): Fixture {
  const parent = tempDir("proof-check-test-");
  const root = join(parent, "skill-summon-session-fixture");
  const campaignDir = join(root, "campaign");
  mkdirSync(campaignDir, { recursive: true });
  const keys = ORDER.filter((k) => !opts.omit?.includes(k));
  const r2 = opts.gapReconGaps ? boundRecon("recon-2", opts.gapReconGaps, ["cit:2"]) : RECON2;
  const c1 = opts.manifest ? boundCharter(opts.manifest) : CHARTER1;
  const bound: Partial<Record<Key, Ev>> = {
    ...(opts.gapReconGaps ? { gapRecon: { ...ev.gapRecon, recon: r2.event } } : {}),
    ...(opts.manifest ? { propose: { ...ev.propose, charter: c1.charter } } : {}),
  };
  const list: Ev[] = [...keys.map((k) => opts.replace?.[k] ?? bound[k] ?? ev[k]), ...(opts.extra ?? [])];
  /** The recon record behind each recon event object in the list. */
  const reconRecords = new Map<unknown, unknown>([[RECON1.event, RECON1.record], [RECON2.event, RECON2.record], [r2.event, r2.record]]);
  const authorize = (e: { channel: string }) => e.channel === "operator" || e.channel === "engine";
  const replayed = replayCampaign(list, { authorize });
  const traceLines: string[] = [];
  const evidenceLines: string[] = [];
  replayed.trace.forEach((entry, i) => {
    const descriptor = replayed.record.events[i]!;
    traceLines.push(formatCampaignTraceLine({ seq: i, event: descriptor, entry }));
    const partial = replayCampaign(list.slice(0, i + 1), { authorize }).record;
    evidenceLines.push(formatCampaignEvidenceLine({
      seq: i,
      authorizedPrivileged: (entry.channel === "operator" || entry.channel === "engine") && entry.accepted,
      eventSha256: campaignSha256Hex(canonicalCampaignJson(descriptor)),
      recordSha256: campaignSha256Hex(serializeCampaignRecord(partial)),
    }));
  });
  const tracePath = join(campaignDir, "trace.jsonl");
  writeFileSync(tracePath, `${traceLines.join("\n")}\n`);
  // The session identity the product records: session.json and the campaign's session binding.
  writeFileSync(join(root, "session.json"), JSON.stringify({ id: "summon-session-fixture", harnessSessionId: opts.harnessSessionId ?? HARNESS_SID, createdAt: "2026-11-23T00:00:00.000Z", pid: 1, skills: [] }));
  if (replayed.trace.length > 0 && opts.binding !== false) {
    writeFileSync(join(campaignDir, "session-binding.json"), JSON.stringify({
      schema: "skill-heaven/campaign-session-binding/v1",
      sessionId: "summon-session-fixture",
      harnessSessionId: opts.harnessSessionId ?? HARNESS_SID,
      traceSeq0Sha256: computeCampaignTraceSeq0Sha256({ seq: 0, event: replayed.record.events[0]!, entry: replayed.trace[0]! }),
    }));
  }
  writeFileSync(join(campaignDir, "evidence.jsonl"), `${evidenceLines.join("\n")}\n`);
  // recon.json is the record of the last accepted recon (the product rewrites it on each reconnaissance).
  const lastRecon = [...replayed.trace].reverse().find((e) => e.trigger === AgentOps.recon && e.accepted);
  const lastReconEvent = lastRecon ? (list[lastRecon.seq] as Ev | undefined)?.recon : undefined;
  if (!opts.noRecon) writeFileSync(join(campaignDir, "recon.json"), JSON.stringify(reconRecords.get(lastReconEvent) ?? RECON1.record));
  writeFileSync(join(campaignDir, "charter.json"), JSON.stringify(opts.charterFile ?? c1.strategy));
  // incidents.json is the store the last accepted event carrying incidentSha256 wrote.
  const stores = new Map<unknown, unknown>([[INC1.openSha, INC1.open], [INC1.answeredSha, INC1.answered]]);
  const lastIncidentWrite = [...replayed.trace].reverse().find((e) => e.accepted && typeof (list[e.seq] as Ev)?.incidentSha256 === "string");
  const store = lastIncidentWrite ? stores.get((list[lastIncidentWrite.seq] as Ev).incidentSha256) : undefined;
  if (store) writeFileSync(join(campaignDir, "incidents.json"), JSON.stringify(store));
  // The answer record's digest, as operator.ts computes it.
  const firstAnswer = replayed.trace.find((e) => e.trigger === OperatorVerbs.answer && e.accepted);
  let answerDigest: string | null = null;
  if (firstAnswer) {
    const id = (list[firstAnswer.seq] as Ev).incidentId;
    const record = (store as { incidents?: { incidentId: string; shortDigest: string }[] } | undefined)?.incidents?.find((r) => r.incidentId === id);
    const inForce = replayed.trace.filter((e) => e.seq < firstAnswer.seq && e.accepted)
      .flatMap((e) => { const x = list[e.seq] as Ev; return [x.incident, x.convergenceIncident, x.nextIncident]; })
      .filter((x): x is Ev => typeof x === "object" && x !== null && (x as Ev).id === id).at(-1);
    answerDigest = record ? record.shortDigest : inForce ? coreSha(inForce).slice(0, 12) : null;
  }
  return {
    parent, root, campaignDir, tracePath, entries: replayed.trace as unknown as Entry[], keys, gapReconRecord: r2.record,
    strategy: (opts.charterFile ?? c1.strategy) as Entry, answerDigest,
  };
}

const seqOf = (f: Fixture, pred: (e: Entry) => boolean) => f.entries.findIndex(pred);
const DIGEST = "[Campaign] state=EXECUTING · effective=med · charter=r1 (approved) · progress=0/2 · multiplexed=false · reference data, authorizes nothing";
/** Replace what every Console hook run injected: the run's stdout and its context record, as the hook would. */
const injectEverywhere = (r: Entry[], text: string) => r.map((x) => {
  if (x.attachment?.type === "hook_success" && String(x.attachment.command ?? "").includes("campaign-context.mjs")) return { ...x, attachment: ourHook(x.attachment.hookName, text) };
  if (x.attachment?.type === "hook_additional_context") return { ...x, attachment: { ...x.attachment, content: [text] } };
  return x;
});
/** A hook_success record of the Console's campaign hook, as Claude Code 2.1.330 logs it. */
const OUR_COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/campaign-context.mjs"';
const ourHook = (hookName: string, additionalContext: string) => ({
  type: "hook_success", hookName, hookEvent: "SessionStart", command: OUR_COMMAND, exitCode: 0, stderr: "",
  stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }),
});
const NOTE = (event: string, seq = 3, revision = 1) =>
  `[Campaign queue] This conversation was just ${event}. The campaign above is EXECUTING under charter r${revision}. Its approval record, from the verified campaign trace: entry ${seq} moved it DECISIONS->EXECUTING for charter r${revision}, channel operator, via mcp-elicitation, attribution "terminal-input, unauthenticated", multiplexed=false. Queue: 2 of 2 units remain (0 completed).`;

type LogOpts = {
  compact?: false | "end";
  resume?: false;
  hook?: "none" | "no-digest" | "no-note";
  summon?: "none" | "planned" | { result: Entry; query?: string };
  report?: Entry;
  decideExtra?: Entry;
  answerExtra?: Entry;
  sessionId?: string;
};

/** A Claude Code session log for the fixture: records in log order, ready to mutate before writing. */
function harnessRecords(f: Fixture, o: LogOpts = {}): Entry[] {
  const out: Entry[] = [];
  let n = 0;
  const has = (k: Key) => f.keys.includes(k);
  const entry = (pred: (e: Entry) => boolean) => f.entries[seqOf(f, pred)];
  const tool = (name: string, input: Entry, result: unknown, isError = false) => {
    const id = `toolu_${++n}`;
    out.push({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `mcp__plugin_skill-heaven_skill-summon__${name}`, input }] } });
    out.push({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result) }] }] } });
  };
  const prompt = (text: string) => out.push({ type: "user", message: { content: text } });
  const transition = (kind: "compact" | "resume") => {
    if (kind === "compact") out.push({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual" } });
    if (o.hook === "none") return;
    const content = [o.hook === "no-digest" ? "[other] context" : DIGEST, ...(o.hook === "no-note" ? [] : ["", NOTE(kind === "compact" ? "compacted" : "resumed")])];
    // As 2.1.330 logs it: the run (stdout carries additionalContext), then the context, whose content is [additionalContext].
    out.push({ type: "attachment", attachment: ourHook(`SessionStart:${kind}`, content.join("\n")) });
    out.push({ type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", toolUseID: "SessionStart", hookEvent: "SessionStart", content: [content.join("\n")] } });
  };
  /** A successful result in the op's schema (ok, refused: false, op, entry, state, and the op's own fields). */
  const joined = (op: string, pred: (e: Entry) => boolean, extra: Entry = {}) => {
    const e = entry(pred);
    if (e) tool("campaign", { op }, { ok: true, refused: false, op, entry: e, state: {}, ...extra });
  };
  prompt("/skill-ultra close the retrieval-lag issue");
  if (has("open")) joined(AgentOps.open, (e) => e.trigger === AgentOps.open);
  if (has("recon")) joined(AgentOps.recon, (e) => e.trigger === AgentOps.recon, { recon: { gaps: [] } });
  if (has("propose")) joined(AgentOps.propose, (e) => e.trigger === AgentOps.propose, { charter });
  prompt("/skill-ultra decide");
  const decide = entry((e) => e.trigger === OperatorVerbs.decide);
  if (decide) {
    // The product's approve result, bound to this trace; the charter's digests ride on a decide record.
    tool("campaign", { op: OperatorVerbs.decide }, {
      ...rebind(
        PRODUCT.decideApprove, decide,
        { charter: f.strategy.charter, charterTemplate: f.strategy.charterTemplate, charterSha256: f.strategy.charterSha256, shortDigest: f.strategy.shortDigest },
        { charterSha256: f.strategy.charterSha256, shortDigest: f.strategy.shortDigest },
      ),
      ...(o.decideExtra ?? {}),
    });
  }
  if (o.compact !== false && o.compact !== "end") transition("compact");
  prompt("Continue.");
  // The server reports a unit only when the trace accepted that next.
  const acceptedNext = (unit: string) => f.entries.some((e) => e.trigger === AgentOps.next && e.workUnit === unit && e.accepted);
  if (has("next1") && acceptedNext("u1")) tool("campaign", { op: AgentOps.next }, { ok: true, refused: false, op: AgentOps.next, unit: { id: "u1", state: "active" }, state: {} });
  if (has("gapRecon")) {
    joined(AgentOps.recon, (e) => e.trigger === AgentOps.recon && e.workUnit === "u1", {
      recon: f.gapReconRecord,
    });
  }
  const summonResult = (id: string) => ({
    summoned: [{ id }],
    digest: { state: CampaignStates.executing, multiplexed: false, text: DIGEST },
    sessionRoot: f.root,
    arbor: { publicationState: "unavailable", note: "Arbor publication unavailable; nothing was consulted." },
  });
  if (typeof o.summon === "object") tool("summon", { query: o.summon.query ?? "index diff" }, o.summon.result);
  else if (o.summon === "planned") tool("summon", { query: "retrieval index refresh" }, summonResult("skill-a"));
  else if (o.summon !== "none" && has("unplanned")) tool("summon", { query: "index diff" }, summonResult("skill-c"));
  if (o.resume !== false) transition("resume");
  prompt("Continue.");
  if (has("fail")) {
    joined(AgentOps.report, (e) => e.trigger === EngineOps.verify, o.report ?? {
      decision: CampaignDecisions.recover,
      receipt: ev.fail.receipt,
      unit: { id: "u1", state: WorkUnitStates.recovering, recoverCount: 1, reopenCount: 0 },
    });
  }
  if (has("incident")) joined(AgentOps.incident, (e) => e.trigger === AgentOps.incident);
  prompt("/skill-ultra answer");
  const answerEntry = entry((e) => e.trigger === OperatorVerbs.answer);
  if (has("answer") && answerEntry) {
    // The product's accepted answer result, bound to this trace: its incident, answer and the incident's digest.
    const ae = f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.answer)]!;
    const digest = f.answerDigest === null ? {} : { shortDigest: f.answerDigest };
    tool("campaign", { op: OperatorVerbs.answer }, {
      ...rebind(PRODUCT.answerAccept, ae, { incidentId: "inc-1", answer: ev.answer.answer, ...digest }, digest),
      ...(o.answerExtra ?? {}),
    });
  }
  if (has("next2") && acceptedNext("u2")) tool("campaign", { op: AgentOps.next }, { ok: true, refused: false, op: AgentOps.next, unit: { id: "u2", state: "active" }, state: {} });
  if (o.compact === "end") transition("compact");
  return out.map((r) => ({ ...r, sessionId: o.sessionId ?? HARNESS_SID }));
}
function writeLog(f: Fixture, records: unknown[] | string, name = "harness-session.jsonl") {
  const path = join(f.parent, name);
  writeFileSync(path, typeof records === "string" ? records : `${records.map((r) => JSON.stringify(r)).join("\n")}\n`);
  return path;
}

type Result = {
  verdict: string;
  exitCode: number;
  harnessError: string | null;
  notTheProof: { seq: number | null; where: string; reasons: string[] }[];
  steps: { id: string; status: string; seq: number | null; reason?: string; evidence: string[] }[];
};
function run(args: string[], env: Record<string, string> = {}) {
  const home = tempDir("proof-check-home-");
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    // VITEST marks the test runner: only there does the checker honour PROOF_CHECK_TEST_LIMITS.
    env: { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: home, VITEST: "true", ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
function runJson(args: string[], env: Record<string, string> = {}) {
  const r = run([...args, "--json"], env);
  if (r.status === null || r.out === "") throw new Error(`checker failed: ${r.err}`);
  return { status: r.status, json: JSON.parse(r.out) as Result };
}
const step = (j: Result, id: string) => j.steps.find((s) => s.id === id)!;
const missingIds = (j: Result) => j.steps.filter((s) => s.status === "MISSING").map((s) => s.id);
/** Check a complete fixture with one change to its session log. */
function withLog(mutate: (records: Entry[], f: Fixture) => unknown[] | string, o: LogOpts = {}, session: Parameters<typeof writeSession>[0] = {}) {
  const f = writeSession(session);
  const records = harnessRecords(f, o);
  return { f, ...runJson([f.root, "--harness-log", writeLog(f, mutate(records, f))]) };
}

function snapshot(dir: string): unknown {
  const meta = (p: string) => {
    const st = lstatSync(p);
    return [st.ino, st.size, st.mode, st.mtimeMs, st.ctimeMs];
  };
  return [meta(dir), ...readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map((d) => {
    const p = join(dir, d.name);
    return [d.name, d.isDirectory() ? snapshot(p) : [meta(p), readFileSync(p).toString("base64")]];
  })];
}

const STEP_IDS = [
  "invoke", "recon", "manifest", "decisions", "envelope", "jit-summon", "recover-reopen",
  "incident", "answer", "resume-queue", "compaction", "resume", "lenses",
];

describe("proof-check.mjs: a complete run", () => {
  it("prints the satisfying entry for every §8 step and exits 0", () => {
    const f = writeSession();
    const log = writeLog(f, harnessRecords(f));
    const { status, json } = runJson([f.root, "--harness-log", log]);
    expect(json.harnessError).toBeNull();
    expect(missingIds(json)).toEqual([]);
    expect(json.steps.map((s) => s.id)).toEqual(STEP_IDS);
    expect(status).toBe(0);
    expect(json.notTheProof).toEqual([]);
    expect(step(json, "decisions").seq).toBe(seqOf(f, (e) => e.trigger === OperatorVerbs.decide));
    expect(step(json, "jit-summon").seq).toBe(seqOf(f, (e) => e.trigger === AgentOps.summon));
    expect(step(json, "jit-summon").evidence.join(" ")).toContain(`recorded gap ${digestOf("index diff")} with candidate skill-c`);
    expect(step(json, "recover-reopen").evidence.join(" ")).toContain(`why: the charter acceptance command ${digestOf("npm test")} exited 1 for unit u1`);
    expect(step(json, "recover-reopen").evidence.join(" ")).toContain("decision RECOVER: recoverCount 1 of 2 (charter bound)");
    expect(step(json, "resume-queue").seq).toBe(f.entries.length - 1);
    expect(step(json, "compaction").seq).toBe(seqOf(f, (e) => e.trigger === AgentOps.next && e.workUnit === "u1"));
    expect(step(json, "compaction").evidence.join(" ")).toContain("first campaign call after it: op next");
    expect(step(json, "resume").seq).toBe(seqOf(f, (e) => e.trigger === EngineOps.verify));
    expect(step(json, "lenses").evidence.join(" ")).toMatch(/recon stage .*absent: .*arbor absent-unavailable/);
    expect(step(json, "lenses").evidence.join(" ")).toMatch(/execution stage \(summon at [^)]*\): absent: arbor publication unavailable/);

    const text = run([f.root, "--harness-log", log]).out;
    expect(text).not.toContain("MISSING");
    expect(text).toContain("explain:");
    expect(text).toMatch(/Verdict: every §8 step has its entry \(13 of 13\)/);
  });

  it("accepts a planned summon from the session log when it is tied to this session, a unit and a manifest gap", () => {
    const { status, json } = withLog((r) => r, { summon: "planned" }, { omit: ["unplanned"] });
    expect(missingIds(json)).toEqual([]);
    expect(status).toBe(0);
    expect(step(json, "jit-summon").evidence.join(" ")).toContain(`recorded gap ${digestOf("retrieval index refresh")} with candidate skill-a`);
    expect(step(json, "jit-summon").evidence.join(" ")).toContain("is in the approved manifest of r1 (charter.json, verified against the trace), so the summon itself is not a trace entry");
  });
});

describe("proof-check.mjs: every §8 step can be MISSING", () => {
  const cases: [string, Parameters<typeof writeSession>[0], LogOpts][] = [
    ["invoke", { omit: ["open"] }, {}],
    ["recon", { omit: ["recon"] }, {}],
    ["manifest", { omit: ["propose"] }, {}],
    ["decisions", { omit: ["approve"] }, {}],
    ["envelope", { omit: ["next1", "next2"] }, {}],
    ["jit-summon", { omit: ["unplanned"] }, {}],
    ["recover-reopen", { omit: ["fail"] }, {}],
    ["incident", { omit: ["incident"] }, {}],
    ["answer", { omit: ["answer"] }, {}],
    ["resume-queue", { omit: ["next2"] }, {}],
    ["compaction", {}, { compact: false }],
    ["resume", {}, { resume: false }],
    ["lenses", { noRecon: true }, {}],
  ];
  it.each(cases)("%s", (id, session, o) => {
    const f = writeSession(session);
    const { status, json } = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f, o))]);
    expect(json.harnessError).toBeNull();
    expect(json.notTheProof).toEqual([]);
    expect(missingIds(json)).toContain(id);
    expect(status).toBe(1);
    const text = run([f.root, "--harness-log", writeLog(f, harnessRecords(f, o), "again.jsonl")]).out;
    expect(text).toMatch(new RegExp(`${id}: [^\\n]*\\n\\s+MISSING: `));
    expect(text).toMatch(/INCOMPLETE \(\d+ of 13 §8 steps MISSING\)/);
  });

  it("a trace missing only its failure is MISSING exactly that step", () => {
    const f = writeSession({ omit: ["fail"] });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]);
    expect(missingIds(json)).toEqual(["recover-reopen"]);
  });
});

describe("proof-check.mjs: operator provenance (NOT THE PROOF)", () => {
  it("rejects a multiplexed approval, even with the opt-in", () => {
    const f = writeSession({ replace: { approve: { ...ev.approve, multiplexed: true, optIn: true } } });
    const { status, json } = runJson([f.root]);
    expect(status).toBe(2);
    expect(json.verdict).toMatch(/^NOT THE PROOF/);
    const seq = seqOf(f, (e) => e.trigger === OperatorVerbs.decide);
    expect(json.notTheProof).toEqual([expect.objectContaining({ seq, reasons: ["multiplexed: true", "optIn: true"] })]);
    expect(step(json, "decisions").status).toBe("MISSING");
    expect(run([f.root]).out).toContain("NOT THE PROOF");
  });

  it("rejects a refused multiplexed decide even when a later approval is clean", () => {
    const refused = { ...ev.approve, multiplexed: true, optIn: false };
    const h = writeSessionWith([refused, ev.approve]);
    const { status, json } = runJson([h.root]);
    expect(status).toBe(2);
    expect(json.notTheProof).toEqual([expect.objectContaining({ reasons: ["multiplexed: true"] })]);
    expect(step(json, "decisions").status).toBe("ok");
  });

  it("rejects an opt-in operator entry alone alongside a valid approval", () => {
    const f = writeSession({ replace: { answer: { ...ev.answer, optIn: true } } });
    const { status, json } = runJson([f.root]);
    expect(status).toBe(2);
    expect(step(json, "decisions").status).toBe("ok");
    expect(json.notTheProof).toEqual([expect.objectContaining({ seq: seqOf(f, (e) => e.trigger === OperatorVerbs.answer), reasons: ["optIn: true"] })]);
  });

  it("rejects an operator entry with no terminal provenance", () => {
    const bare = { channel: "operator", op: OperatorVerbs.decide, action: DecisionActions.approve, charterRevision: 1 };
    const { status, json } = runJson([writeSession({ replace: { approve: bare } }).root]);
    expect(status).toBe(2);
    expect(json.notTheProof[0]!.reasons).toContain("no mcp-elicitation terminal provenance");
  });

  it("rejects a multiplexed operator record found only in a session-log result", () => {
    const { status, json } = withLog((r) => r, { decideExtra: { operatorEntry: { ...PRODUCT_DECIDE_RECORD, multiplexed: true } } });
    expect(status).toBe(2);
    expect(json.notTheProof.some((x) => x.where.startsWith("session log") && x.reasons.includes("multiplexed: true"))).toBe(true);
  });

  it("rejects a multiplexer refusal in an error result and a multiplexed digest in a hook context", () => {
    const refusal = withLog((r) => {
      r.splice(2, 0,
        { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_x", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: "open" } }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_x", is_error: true, content: [{ type: "text", text: "Campaign open refused (multiplexed-fail-closed)." }] }] } });
      return r;
    });
    expect(refusal.status).toBe(2);
    const digest = withLog((r) => injectEverywhere(r, DIGEST.replace("multiplexed=false", "multiplexed=true")));
    expect(digest.status).toBe(2);
    expect(digest.json.notTheProof[0]!.reasons).toContain("multiplexed or opt-in operator channel named in the text");
  });

  it("rejects operator evidence in a session-log result that the trace does not carry", () => {
    const { status, json } = withLog((r, f) => {
      const forged = { ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.answer)], from: CampaignStates.decisions };
      r.splice(2, 0,
        { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_f", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: "answer" } }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_f", is_error: true, content: [{ type: "text", text: JSON.stringify({ ok: false, entry: forged }) }] }] } });
      return r;
    });
    expect(status).toBe(2);
    expect(json.notTheProof.some((x) => x.reasons.includes("operator entry that is not a proof-grade entry of this trace"))).toBe(true);
  });
});

/** A session whose events are the given list, verbatim (no ORDER). */
function writeSessionWith(list: Ev[]): Fixture {
  const f = writeSession({ omit: [...ORDER], extra: [ev.open, ev.recon, ev.propose, ...list, ev.next1] });
  return f;
}

describe("proof-check.mjs: the session-log join is strict", () => {
  const rejected = (mutate: (r: Entry[], f: Fixture) => unknown[] | string, why: RegExp) => {
    const { status, json } = withLog(mutate);
    expect(json.harnessError).toMatch(why);
    for (const id of ["compaction", "resume", "recover-reopen"]) expect(step(json, id).reason).toMatch(/session log not usable/);
    expect(status).toBe(1);
  };
  const resultIndex = (r: Entry[], op: string) => r.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === op) + 1;

  it("rejects a repeated tool result", () => rejected((r) => {
    const i = resultIndex(r, OperatorVerbs.decide);
    r.splice(i + 1, 0, r[i]);
    return r;
  }, /repeats the result of tool_use/));
  it("rejects a campaign result that is not JSON", () => rejected((r) => {
    const i = resultIndex(r, AgentOps.propose);
    r[i] = { ...r[i], message: { content: [{ ...r[i]!.message.content[0], content: [{ type: "text", text: "<persisted-output>" }] }] } };
    return r;
  }, /result is not a JSON object/));
  it("rejects calls whose entries are out of trace order", () => rejected((r) => {
    const a = resultIndex(r, AgentOps.recon) - 1;
    const b = resultIndex(r, AgentOps.propose) - 1;
    const recon = r.slice(a, a + 2);
    r.splice(a, 2);
    r.splice(b, 0, ...recon);
    return r;
  }, /comes after seq .* in the log but before it in the trace/));
  it("rejects one trace entry joined twice", () => rejected((r) => {
    const i = resultIndex(r, AgentOps.recon);
    r.splice(i + 1, 0,
      { ...r[i - 1], message: { content: [{ ...r[i - 1]!.message.content[0], id: "toolu_dup" }] } },
      { ...r[i], message: { content: [{ ...r[i]!.message.content[0], tool_use_id: "toolu_dup" }] } });
    return r;
  }, /joined twice/));
  it("rejects a next result with no trace entry for its unit", () => rejected((r) => {
    r.splice(r.length - 1, 0,
      { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_u9", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: "next" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_u9", content: [{ type: "text", text: JSON.stringify({ ok: true, refused: false, op: "next", unit: { id: "u9" }, state: {} }) }] }] } });
    return r;
  }, /next for unit u9 matches no trace entry/));
  it("rejects a call without a result", () => rejected((r) => {
    r.splice(resultIndex(r, AgentOps.incident), 1);
    return r;
  }, /has no result/));
  it("rejects a repeated tool_use id, and the provenance pass treats it as NOT THE PROOF", () => {
    const { status, json } = withLog((r) => {
      const i = resultIndex(r, AgentOps.incident) - 1;
      r.splice(i + 2, 0, r[i]);
      return r;
    });
    expect(json.harnessError).toMatch(/repeats tool_use id/);
    expect(status).toBe(2);
    expect(json.notTheProof.some((x) => x.reasons.some((y) => /appears more than once, so its results cannot be attributed/.test(y)))).toBe(true);
  });
  it("a repeated id shared with another tool keeps its results as sources", () => {
    // A Bash call reusing a campaign call's id must not hide that campaign result from the provenance pass.
    const { status, json } = withLog((r, f) => {
      const forged = JSON.stringify({ ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.decide)], multiplexed: true });
      return [...r.slice(0, 2),
        { type: "assistant", message: { content: [{ type: "tool_use", id: "dup1", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: AgentOps.status } }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "dup1", content: forged }] } },
        { type: "assistant", message: { content: [{ type: "tool_use", id: "dup1", name: "Bash", input: { command: "true" } }] } },
        ...r.slice(2)];
    });
    expect(status).toBe(2);
    expect(json.notTheProof.some((x) => x.reasons.includes("multiplexed: true"))).toBe(true);
  });
  it("rejects a result that comes before its call", () => rejected((r) => {
    const i = resultIndex(r, AgentOps.incident);
    const [call, result] = [r[i - 1], r[i]];
    r.splice(i - 1, 2, result!, call!);
    return r;
  }, /came before the call/));
  it("rejects a result whose entry differs from the trace", () => rejected((r) => {
    const i = resultIndex(r, AgentOps.incident);
    const res = JSON.parse(r[i]!.message.content[0].content[0].text);
    res.entry.skills = ["skill-z"];
    r[i] = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: r[i]!.message.content[0].tool_use_id, content: [{ type: "text", text: JSON.stringify(res) }] }] } };
    return r;
  }, /is not that entry of this trace/));
  it("rejects a log with no campaign call that joins the trace", () => rejected((r) => r.filter((x) => !(x.type === "assistant" || (x.type === "user" && Array.isArray(x.message.content)))), /no campaign call in the log joins this trace/));
});

describe("proof-check.mjs: step evidence must be as strong as the step", () => {
  const NO_LINK = /the trace does not record which gap triggered the summon/;
  it("jit-summon: without a gap reconnaissance there is no recorded gap, so it is MISSING", () => {
    const f = writeSession({ omit: ["gapRecon"] });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]);
    expect(step(json, "jit-summon").reason).toMatch(NO_LINK);
    expect(step(runJson([writeSession().root]).json, "jit-summon").reason).toMatch(NO_LINK);
  });
  const summonOf = (id: string, f?: Partial<Entry>) => ({
    summoned: [{ id }], digest: { state: CampaignStates.executing }, arbor: { publicationState: "unavailable", note: "n" }, ...f,
  });
  it("jit-summon: a session-log summon must name this session root", () => {
    expect(step(withLog((r) => r, { summon: { result: summonOf("skill-c") } }).json, "jit-summon").reason).toMatch(/does not name this session root/);
    expect(step(withLog((r) => r, { summon: { result: summonOf("skill-c", { sessionRoot: tmpdir() }) } }).json, "jit-summon").reason).toMatch(/does not name this session root/);
  });
  it("jit-summon: a skill outside the manifest needs the trace's unplanned summon for that unit", () => {
    const f = writeSession({ omit: ["unplanned"] });
    const records = harnessRecords(f, { summon: { result: summonOf("skill-c", { sessionRoot: f.root }) } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "jit-summon").reason).toMatch(/0 unplanned trace entries and 1 summon calls of skill-c lie between the joined entries .*; the association is not unambiguous/);
  });
  it("jit-summon: a summon whose query is no recorded gap is MISSING, whatever its order", () => {
    const f = writeSession();
    const records = harnessRecords(f, { summon: { query: "something nearby", result: summonOf("skill-c", { sessionRoot: f.root }) } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "jit-summon").reason).toMatch(NO_LINK);
  });
  it("recover-reopen: the trace alone does not say RECOVER or REOPEN", () => {
    expect(step(runJson([writeSession().root]).json, "recover-reopen").reason).toMatch(/does not say RECOVER or REOPEN/);
  });
  it("recover-reopen: the decision must be RECOVER or REOPEN, consistent with its unit and inside the charter bound", () => {
    const reason = (report: Entry) => step(withLog((r) => r, { report }).json, "recover-reopen").reason;
    const receipt = ev.fail.receipt;
    expect(reason({ receipt, decision: CampaignDecisions.convergence, unit: { id: "u1", state: WorkUnitStates.needsHuman } })).toMatch(/not RECOVER or REOPEN/);
    expect(reason({ receipt, decision: CampaignDecisions.recover, unit: { id: "u1", state: WorkUnitStates.reopened, recoverCount: 1 } })).toMatch(/not u1 in state recovering/);
    expect(reason({ receipt, decision: CampaignDecisions.reopen, unit: { id: "u1", state: WorkUnitStates.reopened, reopenCount: 2 } })).toMatch(/reopenCount=2 outside 1\.\.1/);
    expect(reason({ receipt, unit: { id: "u1" } })).toMatch(/decided undefined/);
  });

  it("lenses: every recon gap and candidate, every manifest entry, and an execution disclosure are required", () => {
    const noGraph = [{ gapIndex: 0, query: "index diff", ...gapLenses(), candidates: [{ id: "skill-c", ...lenses(), graph: undefined }] }];
    expect(step(withLog((r) => r, {}, { gapReconGaps: noGraph }).json, "lenses").reason).toMatch(/candidate 0 has no graph lens/);
    const noHH = [{ id: "skill-a", gap: "g", ...lenses(), arbor: { status: "absent-publication-unavailable" } }];
    expect(step(withLog((r) => r, {}, { manifest: noHH }).json, "lenses").reason).toMatch(/manifest entry 0 arbor lens has no hellHeaven lens/);
    const f = writeSession();
    const records = harnessRecords(f, { summon: { result: { summoned: [{ id: "skill-c" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root } } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "lenses").reason).toMatch(/has no Arbor disclosure with a publication state the vocabulary allows/);
  });

  it("compaction and resume: the Console hook, its digest and (while EXECUTING) the queue note are required", () => {
    expect(step(withLog((r) => r, { hook: "none" }).json, "compaction").reason).toMatch(/hook did not run/);
    expect(step(withLog((r) => r, { hook: "none" }).json, "resume").reason).toMatch(/no SessionStart:resume hook/);
    expect(step(withLog((r) => r, { hook: "no-digest" }).json, "compaction").reason).toMatch(/injected no campaign digest/);
    expect(step(withLog((r) => r, { hook: "no-note" }).json, "resume").reason).toMatch(/no queue note .* EXECUTING/);
  });
  it("compaction: a marker with no joined campaign entry after it is MISSING", () => {
    expect(step(withLog((r) => r, { compact: "end" }).json, "compaction").reason).toMatch(/no joined campaign entry follows the compact_boundary/);
  });
});

describe("proof-check.mjs: inputs are bounded and confined", () => {
  /**
   * The strict reader rejects the log (steps that need it go MISSING). When the generic provenance pass cannot
   * read the log whole either, the run is NOT THE PROOF (exit 2): an unscanned log could hide operator evidence.
   */
  const logRejected = (content: (r: Entry[]) => string, why: RegExp, status: 1 | 2, env: Record<string, string> = {}) => {
    const f = writeSession();
    const r = runJson([f.root, "--harness-log", writeLog(f, content(harnessRecords(f)))], env);
    expect(r.json.harnessError).toMatch(why);
    expect(r.status).toBe(status);
    if (status === 2) expect(r.json.notTheProof.some((x) => x.reasons.some((y) => /scan|tell whether|told apart/.test(y)))).toBe(true);
  };
  const lines = (r: Entry[]) => r.map((x) => JSON.stringify(x));
  it("rejects a null record, a non-object record, a blank line, a non-JSON line and a missing final newline", () => {
    // The strict reader rejects each; the provenance pass flags each as a line it cannot tell apart from a source.
    logRejected((r) => `${[...lines(r).slice(0, 3), "null", ...lines(r).slice(3)].join("\n")}\n`, /is not a session-log record/, 2);
    logRejected((r) => `${[...lines(r).slice(0, 3), "[1,2]", ...lines(r).slice(3)].join("\n")}\n`, /is not a session-log record/, 2);
    logRejected((r) => `${[...lines(r).slice(0, 3), "", ...lines(r).slice(3)].join("\n")}\n`, /is blank/, 2);
    logRejected((r) => `${[...lines(r).slice(0, 3), "{not json", ...lines(r).slice(3)].join("\n")}\n`, /is not JSON/, 2);
    logRejected((r) => lines(r).join("\n"), /has no final newline/, 2);
  });
  it("rejects deep nesting, an over-long line and an oversized log", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = { d: deep };
    logRejected((r) => `${[...lines(r), JSON.stringify({ type: "progress", deep })].join("\n")}\n`, /nests deeper than 64/, 1);
    const pad = JSON.stringify({ type: "progress", pad: "x".repeat(9000) });
    logRejected((r) => `${[...lines(r), pad].join("\n")}\n`, /is longer than 8000 bytes/, 2, { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ lineBytes: 8000 }) });
    logRejected((r) => `${lines(r).join("\n")}\n`, /is larger than 1000 bytes/, 2, { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ logBytes: 1000 }) });
  });
  it("ignores a test limit that would raise a bound", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = { d: deep };
    const f = writeSession();
    const log = writeLog(f, `${[...lines(harnessRecords(f)), JSON.stringify({ type: "progress", deep })].join("\n")}\n`);
    expect(runJson([f.root, "--harness-log", log], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ depth: 1000 }) }).json.harnessError).toMatch(/nests deeper than 64/);
  });
  it("treats a symlinked or non-.jsonl session log as unscannable: NOT THE PROOF", () => {
    const f = writeSession();
    const real = writeLog(f, harnessRecords(f));
    const link = join(f.parent, "link.jsonl");
    symlinkSync(real, link);
    const a = runJson([f.root, "--harness-log", link]);
    expect(a.json.harnessError).toMatch(/is a symlink/);
    expect(a.status).toBe(2);
    const txt = writeLog(f, harnessRecords(f), "log.txt");
    const b = runJson([f.root, "--harness-log", txt]);
    expect(b.json.harnessError).toMatch(/is not a \.jsonl file/);
    expect(b.status).toBe(2);
  });
  it("refuses a symlinked ancestor of the session root and of the session log", () => {
    const f = writeSession();
    const alias = join(f.parent, "alias");
    symlinkSync(f.parent, alias);
    const r = run([join(alias, "skill-summon-session-fixture")]);
    expect(r.status).toBe(2);
    expect(r.err).toMatch(/alias is a symlink/);
    const log = writeLog(f, harnessRecords(f));
    const viaAlias = runJson([f.root, "--harness-log", join(alias, "harness-session.jsonl")]);
    expect(viaAlias.json.harnessError).toMatch(/alias is a symlink/);
    expect(viaAlias.status).toBe(2);
    expect(runJson([f.root, "--harness-log", log]).status).toBe(0);
  });
  it("bounds the trace and evidence record by record before the fold", () => {
    const long = run([writeSession().root], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ lineBytes: 200 }) });
    expect(long.status).toBe(2);
    expect(long.out).toMatch(/INVALID: .*trace\.jsonl:1 is longer than 200 bytes/);
    const g = writeSession();
    writeFileSync(join(g.campaignDir, "evidence.jsonl"), `${readFileSync(join(g.campaignDir, "evidence.jsonl"), "utf8")}{not json\n`);
    expect(run([g.root]).out).toMatch(/INVALID: .*evidence\.jsonl:\d+ is not JSON/);
    const h = writeSession();
    const tl = readFileSync(h.tracePath, "utf8").trimEnd().split("\n");
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = [deep];
    const first = JSON.parse(tl[0]!);
    first.event.deep = deep;
    tl[0] = JSON.stringify(first);
    writeFileSync(h.tracePath, `${tl.join("\n")}\n`);
    expect(run([h.root]).out).toMatch(/INVALID: .*trace\.jsonl:1 nests deeper than 64/);
  });
  it("refuses a symlinked session root, and treats a symlinked trace or an oversized trace as invalid", () => {
    const f = writeSession();
    const link = join(f.parent, "skill-summon-session-link");
    symlinkSync(f.root, link);
    const r = run([link]);
    expect(r.status).toBe(2);
    expect(r.err).toMatch(/is a symlink/);

    const g = writeSession();
    const moved = join(g.parent, "trace-elsewhere.jsonl");
    writeFileSync(moved, readFileSync(g.tracePath));
    unlinkSync(g.tracePath);
    symlinkSync(moved, g.tracePath);
    const s = run([g.root]);
    expect(s.status).toBe(2);
    expect(s.out).toMatch(/INVALID: .*is a symlink/);

    const big = run([writeSession().root], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ traceBytes: 10 }) });
    expect(big.status).toBe(2);
    expect(big.out).toMatch(/INVALID: .*is larger than 10 bytes/);
  });
  it("treats an oversized or symlinked artifact as unreadable", () => {
    const f = writeSession();
    const log = writeLog(f, harnessRecords(f));
    const small = runJson([f.root, "--harness-log", log], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ artifactBytes: 10 }) }).json;
    expect(step(small, "lenses").reason).toMatch(/larger than 10 bytes/);
    const recon = join(f.campaignDir, "recon.json");
    const elsewhere = join(f.parent, "recon-elsewhere.json");
    writeFileSync(elsewhere, readFileSync(recon));
    unlinkSync(recon);
    symlinkSync(elsewhere, recon);
    expect(step(runJson([f.root, "--harness-log", log]).json, "lenses").reason).toMatch(/is a symlink/);
  });
  it("stops at a trace that does not verify", () => {
    const f = writeSession();
    const tl = readFileSync(f.tracePath, "utf8").trimEnd().split("\n");
    const forged = JSON.parse(tl[3]!);
    forged.entry.to = CampaignStates.completed;
    tl[3] = JSON.stringify(forged);
    writeFileSync(f.tracePath, `${tl.join("\n")}\n`);
    const r = run([f.root]);
    expect(r.status).toBe(2);
    expect(r.out).toContain("INVALID: the trace does not verify");
    expect(r.out).not.toContain("§8 steps");
  });
});

describe("proof-check.mjs: one generic provenance pass over the whole session log", () => {
  const notProof = (mutate: (r: Entry[], f: Fixture) => unknown[] | string) => {
    const r = withLog(mutate);
    expect(r.status).toBe(2);
    expect(r.json.verdict).toMatch(/^NOT THE PROOF/);
    return r.json;
  };
  const bashResult = (id: string, content: unknown) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: "cat x" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } },
  ];
  /** A campaign tool call (plugin install name) and its result. */
  const campaignResult = (id: string, op: string, text: string, isError = false) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id, name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content: [{ type: "text", text }] }] } },
  ];
  const forgedDecide = (f: Fixture) => ({ ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.decide)], multiplexed: true, optIn: true });

  it("ignores operator text the agent only saw: other tools' results, assistant and person text, other plugins' hooks (D-070)", () => {
    const seen = (f: Fixture) => [
      JSON.stringify(forgedDecide(f)),
      "Campaign open refused (multiplexed-fail-closed). multiplexed=true optIn=true Multiplexed: true",
      '{"channel":"operator","op":"decide" broken json',
    ].join("\n");
    const { status, json } = withLog((r, f) => [
      ...r.slice(0, 2),
      ...bashResult("b1", [{ type: "text", text: seen(f) }]),
      { type: "assistant", message: { content: [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "x" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "r1", content: seen(f) }] }, toolUseResult: { file: { content: seen(f) } } },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "g1", name: "Grep", input: { pattern: "multiplexed" } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "g1", content: seen(f) }] } },
      { type: "assistant", message: { content: [{ type: "text", text: seen(f) }] } },
      { type: "user", message: { content: `please look at this: ${seen(f)}` } },
      { type: "attachment", attachment: { type: "hook_success", hookName: "SessionStart:compact", command: 'node "/opt/other-plugin/hook.cjs"', stdout: seen(f) } },
      { type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content: [seen(f)] } },
      ...r.slice(2),
    ]);
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(0);
  });
  it("finds the same text inside a campaign tool result and inside the Console hook's output", () => {
    const text = (f: Fixture) => JSON.stringify(forgedDecide(f));
    notProof((r, f) => [...r.slice(0, 2), ...campaignResult("c1", AgentOps.status, text(f)), ...r.slice(2)]);
    notProof((r) => [...r.slice(0, 2), ...campaignResult("c2", AgentOps.status, "Campaign open refused (multiplexed-fail-closed).", true), ...r.slice(2)]);
    notProof((r) => [...r.slice(0, 2), { type: "attachment", attachment: ourHook("SessionStart:resume", DIGEST.replace("multiplexed=false", "multiplexed=true")) }, ...r.slice(2)]);
    notProof((r, f) => [...r.slice(0, 2), { type: "attachment", attachment: ourHook("SessionStart:startup", text(f)) }, { type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content: [text(f)] } }, ...r.slice(2)]);
  });
  it("compaction and resume do not count another plugin's SessionStart hook as the Console's", () => {
    const other = (name: string) => withLog((r) => r.map((x) => (x.attachment?.type === "hook_success" && x.attachment.hookName === name ? { ...x, attachment: { ...x.attachment, command: 'node "/opt/other-plugin/hook.cjs"' } } : x))).json;
    expect(step(other("SessionStart:compact"), "compaction").reason).toMatch(/hook did not run/);
    expect(step(other("SessionStart:resume"), "resume").reason).toMatch(/no SessionStart:resume hook/);
  });
  it("scans the toolUseResult copy of a campaign result", () => {
    notProof((r) => {
      const i = r.findIndex((x) => x.type === "user" && Array.isArray(x.message.content) && x.message.content[0].content?.[0]?.text?.includes('"op":"incident"'));
      r[i] = { ...r[i], toolUseResult: [{ type: "text", text: JSON.stringify({ digest: { optIn: true } }) }] };
      return r;
    });
  });
  it("finds an operator entry in a later text block of a campaign result", () => {
    notProof((r, f) => {
      const i = r.findIndex((x) => x.type === "user" && Array.isArray(x.message.content) && x.message.content[0].content?.[0]?.text?.includes('"op":"incident"'));
      r[i] = { type: "user", message: { content: [{ ...r[i]!.message.content[0], content: [...r[i]!.message.content[0].content, { type: "text", text: JSON.stringify({ ...forgedDecide(f), multiplexed: false, optIn: false, from: CampaignStates.recon }) }] }] } };
      return r;
    });
  });
  it("finds operator evidence in the Console hook's context with any prefix", () => {
    const injected = `[other] ${JSON.stringify({ op: OperatorVerbs.answer, attribution: OPERATOR_ATTRIBUTION, channel: OPERATOR_CHANNEL_MCP_ELICITATION, multiplexed: false, optIn: false, accepted: true, seq: 1 })}`;
    const json = notProof((r) => [...r.slice(0, 2), { type: "attachment", attachment: ourHook("SessionStart:startup", injected) }, { type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content: [injected] } }, ...r.slice(2)]);
    expect(json.notTheProof.some((x) => x.reasons.some((y) => /^(?:accepted )?operator record/.test(y)))).toBe(true);
  });
  it("finds a multiplexed flag in a result that matches no call", () => {
    notProof((r) => [...r.slice(0, 2), { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_orphan", content: [{ type: "text", text: JSON.stringify({ digest: { multiplexed: true } }) }] }] } }, ...r.slice(2)]);
  });
  it("keeps NOT THE PROOF when the log is also rejected for its join", () => {
    const json = notProof((r, f) => {
      const out = [...r.slice(0, 2), { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_nocall", content: JSON.stringify(forgedDecide(f)) }] } }, ...r.slice(2)];
      out.splice(out.length - 1, 1); // the last call now has no result: the join rejects the log
      return out;
    });
    expect(json.harnessError).toMatch(/has no result/);
  });
  it("walks a very wide value without crashing, within a node budget", () => {
    // A wide value inside a source (a campaign result) is walked; outside the sources it is not scanned at all.
    const wideResult = [
      { type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: AgentOps.status } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "w1", content: [{ type: "text", text: JSON.stringify({ ok: true, refused: false, op: AgentOps.status, state: {}, wide: new Array(300_000).fill(0) }) }] }] } },
    ];
    const ok = withLog((r) => [...r.slice(0, 2), ...wideResult, ...r.slice(2)]);
    expect(ok.status).toBe(0);
    const f = writeSession();
    const recs = harnessRecords(f);
    const log = writeLog(f, [...recs.slice(0, 2), ...wideResult, ...recs.slice(2)]);
    const capped = runJson([f.root, "--harness-log", log], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ nodes: 1000 }) });
    expect(capped.status).toBe(2);
    expect(capped.json.notTheProof[0]!.reasons[0]).toMatch(/could not be scanned whole/);
  });
  it("accepts, inside campaign results, the trace's own operator evidence and a cancelled form record", () => {
    const { status, json } = withLog((r, f) => [
      ...r.slice(0, 2),
      ...campaignResult("c3", AgentOps.status, readFileSync(f.tracePath, "utf8"), true),
      // The product's cancelled-answer result (no op, as operator.ts sends it), its record at seq 4.
      ...campaignResult("c4", OperatorVerbs.answer, JSON.stringify(rebind(PRODUCT.answerCancel, null, {}, { seq: 4 }))),
      ...r.slice(2),
    ]);
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(0);
  });
});

describe("proof-check.mjs: the total join", () => {
  const rejected = (mutate: (r: Entry[]) => unknown[], why: RegExp) => {
    const { json } = withLog(mutate);
    expect(json.harnessError).toMatch(why);
  };
  const callIndex = (r: Entry[], op: string) => r.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === op);
  const result = (r: Entry[], i: number) => JSON.parse(r[i + 1]!.message.content[0].content[0].text);
  const setResult = (r: Entry[], i: number, v: unknown) => {
    r[i + 1] = { type: "user", message: { content: [{ ...r[i + 1]!.message.content[0], content: [{ type: "text", text: JSON.stringify(v) }] }] } };
  };
  it("rejects a successful trace-producing result that joins nothing", () => rejected((r) => {
    const i = callIndex(r, AgentOps.report);
    const { entry, ...rest } = result(r, i);
    void entry;
    setResult(r, i, rest);
    return r;
  }, /a successful report result joins no trace entry/));
  it("rejects results outside the success and refusal schemas", () => {
    const set = (v: (old: Entry) => unknown) => (r: Entry[]) => {
      const i = callIndex(r, AgentOps.incident);
      setResult(r, i, v(result(r, i)));
      return r;
    };
    rejected(set(() => ({})), /incident result has no boolean ok/);
    rejected(set(() => ({ ok: false })), /incident refusal has no boolean refused/);
    rejected(set(() => ({ ok: false, refused: true })), /incident refusal has neither an error code nor a recorded no-decision/);
    rejected(set((old) => ({ ...old, refused: undefined })), /successful incident result is not marked refused: false/);
    rejected(set((old) => { const { entry, ...rest } = old; void entry; return rest; }), /successful incident result lacks entry/);
    rejected(set((old) => { const { state, ...rest } = old; void state; return rest; }), /successful incident result lacks state/);
  });
  it("rejects a result whose entry belongs to another op", () => rejected((r) => {
    const i = callIndex(r, AgentOps.propose);
    r[i] = { type: "assistant", message: { content: [{ ...r[i]!.message.content[0], input: { op: AgentOps.recon } }] } };
    setResult(r, i, { ...result(r, i), op: AgentOps.recon, recon: { gaps: [] } });
    return r;
  }, /a recon result returned a propose entry/));
  it("rejects a result whose op differs from the call", () => rejected((r) => {
    const i = callIndex(r, AgentOps.incident);
    setResult(r, i, { ...result(r, i), op: AgentOps.report });
    return r;
  }, /a successful incident result names op report/));
  it("rejects a successful call with an unknown op, and a status result that carries an entry", () => {
    rejected((r) => {
      const i = callIndex(r, AgentOps.incident);
      r[i] = { type: "assistant", message: { content: [{ ...r[i]!.message.content[0], input: { op: "frobnicate" } }] } };
      return r;
    }, /a campaign call with op sha256:[0-9a-f]{12} \(10 chars\) succeeded/);
    rejected((r) => {
      const i = callIndex(r, AgentOps.incident);
      r[i] = { type: "assistant", message: { content: [{ ...r[i]!.message.content[0], input: { op: AgentOps.status } }] } };
      setResult(r, i, { ...result(r, i), op: AgentOps.status });
      return r;
    }, /a status result returned a incident entry/);
  });
});

describe("proof-check.mjs: step evidence (round 3)", () => {
  it("recover-reopen: the report must carry the trace's failing receipt (the why)", () => {
    const reason = step(withLog((r) => r, { report: { decision: CampaignDecisions.recover, unit: { id: "u1", state: WorkUnitStates.recovering, recoverCount: 1 } } }).json, "recover-reopen").reason;
    expect(reason).toMatch(/does not carry the trace's receipt/);
  });
  it("lenses: a status outside the vocabulary, or an empty one, is MISSING", () => {
    const bad = (status: unknown) => [{ gapIndex: 0, query: "index diff", ...gapLenses(), candidates: [{ id: "skill-c", ...lenses(), lane: { status } }] }];
    expect(step(withLog((r) => r, {}, { gapReconGaps: bad("absent-made-up") }).json, "lenses").reason).toContain(`lane lens has status ${digestOf("absent-made-up")}, not one the vocabulary allows`);
    expect(step(withLog((r) => r, {}, { gapReconGaps: bad("") }).json, "lenses").reason).toContain(`lane lens has status ${digestOf("")}, not one`);
    const f = writeSession();
    const records = harnessRecords(f, { summon: { result: { summoned: [{ id: "skill-c" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root, arbor: { publicationState: "", note: "n" } } } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "lenses").reason).toMatch(/no Arbor disclosure with a publication state the vocabulary allows/);
  });
  it("compaction: hook evidence from before the boundary does not count", () => {
    const { json } = withLog((r) => {
      const b = r.findIndex((x) => x.subtype === "compact_boundary");
      const [boundary] = r.splice(b, 1);
      r.splice(b + 2, 0, boundary!); // the hook run and its context now precede the boundary
      return r;
    });
    expect(step(json, "compaction").reason).toMatch(/hook did not run after the compact_boundary/);
  });
  it("compaction: the digest and the queue note must come from the same hook run", () => {
    const { json } = withLog((r) => {
      // The compact run injected the digest alone; another run's context carries the note.
      const h = r.findIndex((x) => x.attachment?.type === "hook_success" && x.attachment.hookName === "SessionStart:compact");
      r[h] = { ...r[h], attachment: ourHook("SessionStart:compact", DIGEST) };
      r[h + 1] = { ...r[h + 1], attachment: { ...r[h + 1]!.attachment, content: [DIGEST] } };
      r.splice(h + 2, 0, { type: "attachment", attachment: ourHook("SessionStart:startup", NOTE("compacted")) }, { type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content: [NOTE("compacted")] } });
      return r;
    });
    expect(step(json, "compaction").reason).toMatch(/injected no queue note although the campaign was EXECUTING/);
  });
  it("compaction: a context counts for a run only when its content is that run's output, wherever it sits", () => {
    // Another hook's run between the Console's run and its context does not matter: the content ties them.
    const between = withLog((r) => {
      const h = r.findIndex((x) => x.attachment?.type === "hook_success" && x.attachment.hookName === "SessionStart:compact");
      r.splice(h + 1, 0, { type: "attachment", attachment: { type: "hook_success", hookName: "SessionStart:compact", command: 'node "/opt/other-plugin/hook.cjs"', stdout: "" } });
      return r;
    });
    expect(step(between.json, "compaction").status).toBe("ok");
    // A context whose content is not the run's output (here: another hook's) does not count.
    const foreign = withLog((r) => r.map((x) => (x.attachment?.type === "hook_additional_context" ? { ...x, attachment: { ...x.attachment, content: [`${DIGEST}\n\n${NOTE("compacted")} (another hook)`] } } : x)));
    expect(step(foreign.json, "compaction").reason).toMatch(/hook run at .* injected no campaign digest/);
  });
  it("compaction: a person's prompt closes the hook window; command echoes and the compact summary do not", () => {
    const ok = withLog((r) => {
      const b = r.findIndex((x) => x.subtype === "compact_boundary");
      r.splice(b + 1, 0, { type: "user", isCompactSummary: true, message: { content: "This session is being continued" } }, { type: "user", message: { content: "<local-command-stdout>Compacted</local-command-stdout>" } });
      return r;
    });
    expect(step(ok.json, "compaction").status).toBe("ok");
    const closed = withLog((r) => {
      const b = r.findIndex((x) => x.subtype === "compact_boundary");
      r.splice(b + 1, 0, { type: "user", message: { content: "what happened?" } });
      return r;
    });
    expect(step(closed.json, "compaction").reason).toMatch(/hook did not run/);
  });
  it("jit-summon: the summoned skill must be among the recorded gap's candidates", () => {
    const f = writeSession({ omit: ["unplanned"] });
    const records = harnessRecords(f, { summon: { query: "retrieval index refresh", result: { summoned: [{ id: "skill-b" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root } } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "jit-summon").reason).toMatch(/materialized skill-b, which is not among that gap's candidates/);
  });
  it("the chain open < recon < propose < approval must be ordered", async () => {
    const { evaluate } = await import("../scripts/proof-check.mjs");
    const f = writeSession();
    const events = readFileSync(f.tracePath, "utf8").trimEnd().split("\n").map((l) => JSON.parse(l).event);
    const entries = f.entries.map((e) => ({ ...e }));
    entries[0]!.seq = 1; // the open now claims to come after the reconnaissance
    entries[1]!.seq = 0;
    const steps = evaluate({ trace: { entries: entries as never, events }, harness: null, harnessError: null, campaignDir: f.campaignDir, sessionRoot: f.root });
    const byId = Object.fromEntries(steps.map((s: { id: string; status: string }) => [s.id, s.status]));
    expect([byId.invoke, byId.recon, byId.manifest, byId.decisions]).toEqual(["MISSING", "MISSING", "MISSING", "MISSING"]);
  });
  it("the lens vocabulary matches the product's sources", async () => {
    const { LENS_VOCABULARY } = await import("../scripts/proof-check.mjs");
    const src = ["packages/core/src/campaign/manifest.ts", "packages/core/src/arbor/contract.ts", "packages/core/src/arbor/publication.ts", "packages/skill-summon/src/campaign/ops/recon.ts"]
      .map((p) => readFileSync(join(import.meta.dirname, "..", p), "utf8")).join("\n");
    const values = new Set<string>([...Object.values(LENS_VOCABULARY.ENTRY_LENS_STATUS).flat(), ...Object.values(LENS_VOCABULARY.GAP_LENS_STATUS).flat(), ...LENS_VOCABULARY.PUBLICATION_STATES]);
    const composed = new Set(LENS_VOCABULARY.ARBOR_JOINS.map((j: string) => `absent-${j}`));
    for (const v of values) {
      if (composed.has(v)) continue;
      expect(src.includes(`"${v}"`), v).toBe(true);
    }
    for (const j of LENS_VOCABULARY.ARBOR_JOINS) expect(src.includes(`"${j}"`), j).toBe(true);
    expect(src).toContain("`absent-${arbor.join}`");
  });
});

describe("proof-check.mjs: round 5 (Terra round 4)", () => {
  const notProof = (r: ReturnType<typeof withLog>) => {
    expect(r.status).toBe(2);
    expect(r.json.verdict).toMatch(/^NOT THE PROOF/);
    return r.json.notTheProof.flatMap((x) => x.reasons);
  };
  const campaignResult = (id: string, op: string, value: unknown) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id, name: "mcp__skill-summon__campaign", input: { op } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: JSON.stringify(value) }] }] } },
  ];
  it("identifies an operator record by its op, not by its provenance fields", () => {
    const reasons = notProof(withLog((r) => [...r.slice(0, 2), ...campaignResult("x1", AgentOps.status, { ok: true, refused: false, op: AgentOps.status, state: {}, note: { op: OperatorVerbs.decide, accepted: true, seq: 3 } }), ...r.slice(2)]));
    expect(reasons).toContain("operator record without complete non-multiplexed mcp-elicitation provenance");
  });
  it("an accepted operator record must agree with its trace entry and event on every mapped field", () => {
    // The product's approve record (bound to the fixture's decide at seq 3, r1), with one field changed.
    const record = (extra: Entry) => ({ decideExtra: { operatorEntry: { ...PRODUCT_DECIDE_RECORD, ...extra } } });
    expect(notProof(withLog((r) => r, record({ decision: "decline" })))).toContain("accepted operator record decision decline disagrees with the trace (approve)");
    expect(notProof(withLog((r) => r, record({ charterRevision: 2 })))).toContain("accepted operator record charterRevision disagrees with the trace");
    expect(notProof(withLog((r) => r, record({ note: "x" })))).toContain(`operator record field ${digestOf("note")} is not in the mapping`);
    expect(notProof(withLog((r) => r, record({ charterSha256: "0".repeat(64) })))).toContain("accepted operator record charterSha256 disagrees with charter.json");
    expect(notProof(withLog((r) => r, record({ elicitationAction: "decline" })))).toContain("accepted operator record whose form was not accepted");
    expect(notProof(withLog((r) => r, { decideExtra: { decision: "decline" } }))).toContain("operator result decision disagrees with its record");
    expect(notProof(withLog((r) => r, { answerExtra: { answer: "a different answer" } }))).toContain("answer result whose incident or answer disagrees with the trace event");
  });
  it("rejects the log for a tool result whose call never appears (and still scans it)", () => {
    const { json } = withLog((r) => [...r.slice(0, 2), { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_never", content: "ok" }] } }, ...r.slice(2)]);
    expect(json.harnessError).toMatch(/tool_use toolu_never\) has no call anywhere in the log/);
    expect(json.notTheProof).toEqual([]);
  });
  it("enforces the trace order on result positions as well as call positions", () => {
    const { json } = withLog((r) => {
      const at = (op: string) => r.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === op);
      const i = at(AgentOps.incident);
      const [incCall, incResult] = [r[i]!, r[i + 1]!];
      r.splice(i, 2);
      const j = at(OperatorVerbs.answer);
      const [ansCall, ansResult] = [r[j]!, r[j + 1]!];
      r.splice(j, 2, incCall, ansCall, ansResult, incResult);
      return r;
    });
    expect(json.harnessError).toMatch(/the result joined to seq \d+ comes after the result joined to seq \d+/);
  });
  it("execution-stage lenses come only from a successful summon that materialized a skill", () => {
    const summonResultIndex = (r: Entry[]) => r.findIndex((x) => x.type === "user" && Array.isArray(x.message.content) && x.message.content[0].content?.[0]?.text?.includes('"summoned"'));
    const failed = withLog((r) => {
      const i = summonResultIndex(r);
      r[i] = { type: "user", message: { content: [{ ...r[i]!.message.content[0], is_error: true }] } };
      return r;
    });
    expect(step(failed.json, "lenses").reason).toMatch(/no successful summon that materialized a skill/);
    const empty = withLog((r) => {
      const i = summonResultIndex(r);
      const v = JSON.parse(r[i]!.message.content[0].content[0].text);
      r[i] = { type: "user", message: { content: [{ ...r[i]!.message.content[0], content: [{ type: "text", text: JSON.stringify({ ...v, summoned: [] }) }] }] } };
      return r;
    });
    expect(step(empty.json, "lenses").reason).toMatch(/no successful summon that materialized a skill/);
  });
});

describe("proof-check.mjs: round 6 (Terra round 5)", () => {
  it("streamLines stops as soon as a file grows past the size it had when opened", async () => {
    const { streamLines } = await import("../scripts/proof-check.mjs");
    const f = writeSession();
    const path = writeLog(f, [{ type: "progress" }]);
    const size = readFileSync(path).length;
    let reads = 0;
    // A read that keeps returning data, as a file still being written would.
    const growing = (_fd: number, buf: Buffer, off: number, len: number) => {
      reads++;
      if (reads > 50) return 0;
      const n = Math.min(len, size);
      buf.fill(0x20, off, off + n);
      buf[off + n - 1] = 0x0a;
      return n;
    };
    expect(() => streamLines(path, 1 << 30, () => {}, null, growing)).toThrow(/grew while being read/);
    expect(reads).toBe(2);
  });
  it("jit-summon: two summon calls of the same skill between the same joined entries are ambiguous", () => {
    const { json } = withLog((r) => {
      const i = r.findIndex((x) => x.type === "assistant" && x.message.content[0].name?.endsWith("__summon"));
      const call = { type: "assistant", message: { content: [{ ...r[i]!.message.content[0], id: "toolu_again" }] } };
      const res = { type: "user", message: { content: [{ ...r[i + 1]!.message.content[0], tool_use_id: "toolu_again" }] } };
      r.splice(i + 2, 0, call, res);
      return r;
    });
    expect(step(json, "jit-summon").reason).toMatch(/1 unplanned trace entries and 2 summon calls of skill-c .* the association is not unambiguous/);
  });
  it("compaction and resume: the injected digest and note must describe this campaign at the marker", () => {
    const withContext = (lines: string[]) => withLog((r) => injectEverywhere(r, lines.join("\n"))).json;
    const other = withContext([DIGEST.replace("charter=r1", "charter=r2"), "", NOTE("compacted")]);
    expect(step(other, "compaction").reason).toMatch(/a digest that does not describe this campaign at the marker \(EXECUTING, charter r1, approved\)/);
    const state = withContext([DIGEST.replace("state=EXECUTING", "state=CONVERGENCE"), "", NOTE("compacted")]);
    expect(step(state, "compaction").reason).toMatch(/does not describe this campaign/);
    const unapproved = withContext([DIGEST.replace("(approved)", "(unapproved)"), "", NOTE("compacted")]);
    expect(step(unapproved, "compaction").reason).toMatch(/does not describe this campaign/);
    const note = withContext([DIGEST, "", NOTE("compacted", 7)]);
    expect(step(note, "compaction").reason).toMatch(/a queue note whose approval record is not this trace's \(entry 3, charter r1\)/);
    const two = withContext([DIGEST, DIGEST, "", NOTE("compacted")]);
    expect(step(two, "compaction").reason).toMatch(/2 campaign digest lines/);
  });
});

describe("proof-check.mjs: round 7, campaign identity through the session (Terra round 6)", () => {
  it("the same digest text from another session does not count; the matching session does", () => {
    const f = writeSession();
    const ours = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]).json;
    expect(step(ours, "compaction").status).toBe("ok");
    expect(step(ours, "compaction").evidence.join(" ")).toContain(`session ${HARNESS_SID}`);
    const other = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f, { sessionId: "9a9a9a9a-0000-4000-8000-000000000000" }), "other.jsonl")]).json;
    for (const id of ["compaction", "resume"]) expect(step(other, id).reason).toMatch(/do not carry this campaign's session id/);
  });
  it("one record of another session (the marker alone) is enough to fail", () => {
    const { json } = withLog((r) => r.map((x) => (x.subtype === "compact_boundary" ? { ...x, sessionId: "another" } : x)));
    expect(step(json, "compaction").reason).toMatch(/the marker after the compact_boundary .* does not carry this campaign's session id/);
    expect(step(json, "resume").status).toBe("ok");
  });
  it("the identity must be established from session.json, the session binding and the open event", () => {
    const reason = (session: Parameters<typeof writeSession>[0], edit?: (f: Fixture) => void) => {
      const f = writeSession(session);
      edit?.(f);
      return step(runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]).json, "compaction").reason;
    };
    expect(reason({ binding: false })).toMatch(/no campaign session binding/);
    expect(reason({}, (f) => writeFileSync(join(f.root, "session.json"), JSON.stringify({ id: "summon-session-fixture", createdAt: "x", pid: 1, skills: [] })))).toMatch(/session.json records no harness session id/);
    expect(reason({}, (f) => {
      const p = join(f.campaignDir, "session-binding.json");
      writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), harnessSessionId: "someone-else" }));
    })).toMatch(/names another session than session.json/);
    expect(reason({}, (f) => {
      const p = join(f.campaignDir, "session-binding.json");
      writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), traceSeq0Sha256: "0".repeat(64) }));
    })).toMatch(/not bound to this trace/);
    expect(reason({ replace: { open: { ...ev.open, sessionId: "another-summon-session" } } })).toMatch(/open event names another session/);
  });
});

describe("proof-check.mjs: round 8 (Terra round 7)", () => {
  const summonIndex = (r: Entry[]) => r.findIndex((x) => x.type === "assistant" && x.message.content[0].name?.endsWith("__summon"));
  it("jit-summon and the execution lens: same root and gap query from another harness session fail", () => {
    const other = "77777777-0000-4000-8000-000000000000";
    const callElsewhere = withLog((r) => {
      const i = summonIndex(r);
      r[i] = { ...r[i], sessionId: other };
      r[i + 1] = { ...r[i + 1], sessionId: other };
      return r;
    }).json;
    expect(step(callElsewhere, "jit-summon").reason).toMatch(/does not carry this campaign's harness session id/);
    expect(step(callElsewhere, "lenses").reason).toMatch(/no successful summon that materialized a skill/);
    const resultNamesOther = withLog((r) => {
      const i = summonIndex(r) + 1;
      const v = JSON.parse(r[i]!.message.content[0].content[0].text);
      r[i] = { ...r[i], message: { content: [{ ...r[i]!.message.content[0], content: [{ type: "text", text: JSON.stringify({ ...v, harnessSessionId: other }) }] }] } };
      return r;
    }).json;
    expect(step(resultNamesOther, "jit-summon").reason).toMatch(/does not carry this campaign's harness session id/);
  });

  it("one campaign per session root: the engine refuses a second open, even after a terminal state", () => {
    // The product enforces it: packages/core/src/campaign/engine.ts accepts open only from UNARMED and nothing
    // after a terminal state; packages/skill-summon/src/campaign/ops/open.ts refuses open unless the state is UNARMED.
    const engineFail = { channel: "engine", op: EngineOps.fail, clause: "verify-command" };
    const list = [ev.open, ev.recon, ev.propose, ev.approve, engineFail, ev.open];
    const replayed = replayCampaign(list, { authorize: (e: { channel: string }) => e.channel === "operator" || e.channel === "engine" });
    const last = replayed.trace.at(-1)!;
    expect(replayed.trace.filter((e) => e.trigger === AgentOps.open && e.accepted).length).toBe(1);
    expect([last.trigger, last.accepted, last.to]).toEqual([AgentOps.open, false, CampaignStates.failedSafe]);
    const src = readFileSync(join(import.meta.dirname, "../packages/skill-summon/src/campaign/ops/open.ts"), "utf8");
    expect(src).toContain("if (store.state.state !== CampaignStates.unarmed) {");
    expect(src).toContain("Campaign open is refused because a campaign is already active or terminated in this session.");
  });

  it("a session log carrying a second campaign's open is rejected", () => {
    const { json } = withLog((r) => {
      const i = r.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === AgentOps.open);
      const again = [
        { ...r[i], message: { content: [{ ...r[i]!.message.content[0], id: "toolu_second_open" }] } },
        { ...r[i + 1], message: { content: [{ ...r[i + 1]!.message.content[0], tool_use_id: "toolu_second_open" }] } },
      ];
      return [...r, ...again];
    });
    expect(json.harnessError).toMatch(/seq 0 is joined twice|comes after seq/);
  });
});

describe("proof-check.mjs: round 9 (/code-review of 3aae4bf, D-073)", () => {
  const callIdx = (r: Entry[], op: string) => r.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === op);
  it("two next calls in a row, each with its own trace entry, join in order", () => {
    // The trace has next(u1) twice (e.g. the queue note's next after a compaction); the log calls next twice in a row.
    const f = writeSession({ replace: { gapRecon: ev.next1 } });
    const r = harnessRecords(f);
    const i = callIdx(r, AgentOps.next);
    r.splice(i + 2, 0,
      { ...r[i], message: { content: [{ ...r[i]!.message.content[0], id: "toolu_next_again" }] } },
      { ...r[i + 1], message: { content: [{ ...r[i + 1]!.message.content[0], tool_use_id: "toolu_next_again" }] } });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, r)]);
    expect(json.harnessError).toBeNull();
    expect(step(json, "compaction").status).toBe("ok");
  });
  it("the person's /summon counts as theirs through the isMeta expansion, including /skill-heaven:summon", () => {
    for (const command of ["/summon", "/skill-heaven:summon"]) {
      const { json } = withLog((r) => {
        const i = r.findIndex((x) => x.type === "assistant" && x.message.content[0].name?.endsWith("__summon"));
        r.splice(i, 0,
          { type: "user", message: { content: `<command-name>${command}</command-name>\n<command-message>summon</command-message>\n<command-args>index diff</command-args>` } },
          { type: "user", isMeta: true, message: { content: [{ type: "text", text: "Summon one skill for: index diff" }] } });
        return r;
      });
      expect(step(json, "jit-summon").reason, command).toMatch(/followed the person's own \/summon/);
    }
  });
  it("a resumed log that replays history, or the same log passed twice, is read as one; a repeat with other content is not", () => {
    const f = writeSession();
    const recs: Entry[] = harnessRecords(f).map((x, k) => ({ ...x, uuid: `uuid-${k}` }));
    const half = Math.floor(recs.length / 2);
    const first = writeLog(f, recs.slice(0, half), "first.jsonl");
    const resumed = writeLog(f, recs, "resumed.jsonl"); // replays the first half, then continues
    const ok = runJson([f.root, "--harness-log", first, "--harness-log", resumed]);
    expect(ok.json.harnessError).toBeNull();
    expect(ok.json.notTheProof).toEqual([]);
    expect(ok.status).toBe(0);
    // The same uuid and tool_use id with different content stays NOT THE PROOF.
    const i = recs.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === AgentOps.incident);
    const changed = recs.map((x, k) => (k === i ? { ...x, message: { content: [{ ...x.message.content[0], input: { op: AgentOps.incident, note: "edited" } }] } } : x));
    const other = writeLog(f, changed, "changed.jsonl");
    const bad = runJson([f.root, "--harness-log", first.replace("first", "resumed"), "--harness-log", other]);
    expect(bad.status).toBe(2);
    expect(bad.json.notTheProof.some((x) => x.reasons.some((y) => /appears more than once/.test(y)))).toBe(true);
  });
});

describe("proof-check.mjs: round 10 (/code-review of 1e89c0c)", () => {
  /** The engine's verify when a unit exhausts its bounds, as report.ts builds it (skill-summon/src/campaign/ops/report.ts). */
  const convergenceVerify = (seq: number): Ev => ({
    channel: "engine",
    op: EngineOps.verify,
    passed: false,
    clause: "verify-command",
    workUnit: "u1",
    receipt: createAttestedReceipt({ unitId: "u1", command: "npm test", output: "1 failed", exitCode: 1 }),
    convergenceIncident: {
      schema: CAMPAIGN_SCHEMA_IDS.incident,
      id: `convergence-u1-r1-s${seq}`,
      description: 'Work unit "u1" exhausted recover (2/2) and reopen (1/1) bounds.',
      skills: ["skill-a"],
      requiresPerson: true,
    },
    unitsSha256: "b".repeat(64),
  });
  const INC_SEQ = ORDER.indexOf("incident");
  const CONV_ID = `convergence-u1-r1-s${INC_SEQ}`;

  it("accepts the engine's convergence incident and chains the answer and the resumed queue from it", () => {
    // A convergence incident has no incidents.json record, so its answer writes no incident store (no incidentSha256).
    const { incidentSha256: _noStore, ...answerEvent } = ev.answer;
    const f = writeSession({ replace: { incident: convergenceVerify(INC_SEQ), answer: { ...answerEvent, incidentId: CONV_ID } } });
    const conv = f.entries[INC_SEQ]!;
    expect(conv).toMatchObject({ trigger: EngineOps.verify, channel: "engine", from: CampaignStates.executing, to: CampaignStates.convergence, decision: CampaignDecisions.convergence, personRequired: true });
    const records = harnessRecords(f, { answerExtra: { incidentId: CONV_ID } });
    // The report call that produced the convergence, right after the first report's result.
    const at = records.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === AgentOps.report) + 2;
    records.splice(at, 0,
      { type: "assistant", sessionId: HARNESS_SID, message: { content: [{ type: "tool_use", id: "toolu_conv", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: AgentOps.report } }] } },
      { type: "user", sessionId: HARNESS_SID, message: { content: [{ type: "tool_result", tool_use_id: "toolu_conv", is_error: false, content: [{ type: "text", text: JSON.stringify({
        ok: true, refused: false, op: AgentOps.report, outcome: "fail", decision: CampaignDecisions.convergence, entry: conv, receipt: convergenceVerify(INC_SEQ).receipt,
        unit: { id: "u1", state: WorkUnitStates.needsHuman, recoverCount: 2, reopenCount: 1 }, state: {},
      }) }] }] } },
    );
    const { status, json } = runJson([f.root, "--harness-log", writeLog(f, records)]);
    expect(json.harnessError).toBeNull();
    expect(missingIds(json)).toEqual([]);
    expect(step(json, "incident").seq).toBe(INC_SEQ);
    expect(step(json, "incident").evidence.join(" ")).toContain(`the engine's convergence incident (recover and reopen bounds exhausted), id ${CONV_ID}`);
    expect(step(json, "answer").seq).toBe(seqOf(f, (e) => e.trigger === OperatorVerbs.answer));
    expect(step(json, "resume-queue").seq).toBe(f.entries.length - 1);
    expect(status).toBe(0);
    // An answer that names another incident is no answer to it.
    const other = writeSession({ replace: { incident: convergenceVerify(INC_SEQ), answer: { ...ev.answer, incidentId: "inc-1" } } });
    const j = runJson([other.root]).json;
    expect(step(j, "incident").status).toBe("ok");
    expect(step(j, "answer").reason).toMatch(new RegExp(`no accepted operator answer names incident ${CONV_ID}`));
  });

  it("walks incidents in order and reports the first with a proof-grade answer and a resumed queue", () => {
    const inc = (id: string) => ({ channel: "agent", op: AgentOps.incident, incident: { ...incident, id } });
    const f = writeSession({
      omit: ["incident", "answer", "next2"],
      extra: [inc("inc-0"), { ...ev.answer, incidentId: "inc-0", optIn: true }, inc("inc-1"), ev.answer, ev.next2],
    });
    const { json } = runJson([f.root]);
    const second = seqOf(f, (e) => e.trigger === AgentOps.incident && e.seq > seqOf(f, (x) => x.trigger === AgentOps.incident));
    expect(step(json, "incident").seq).toBe(second);
    expect(step(json, "incident").evidence.join(" ")).toContain(`other incidents: seq ${second - 2} (no proof-grade answer to it)`);
    expect(step(json, "answer").seq).toBe(second + 1);
    expect(step(json, "resume-queue").seq).toBe(f.entries.length - 1);
    expect(json.notTheProof).toEqual([expect.objectContaining({ seq: second - 1, reasons: ["optIn: true"] })]);
  });

  it("reports an approval that is not proof-grade on its own and takes the proof-grade one", () => {
    const r2 = boundCharter(defaultManifest(), { ...charter, revision: 2 });
    const amend = { channel: "operator", op: OperatorVerbs.amend, charter: r2.charter, ...terminal };
    const f = writeSession({
      omit: ["approve", "next1", "gapRecon", "unplanned", "fail", "incident", "answer", "next2"],
      extra: [{ ...ev.approve, optIn: true }, amend, { ...ev.approve, charterRevision: 2 }],
      charterFile: r2.strategy,
    });
    const { json } = runJson([f.root]);
    expect(step(json, "decisions").seq).toBe(f.entries.length - 1);
    expect(step(json, "decisions").evidence.join(" ")).toContain(`approvals that are not proof-grade, reported on their own: seq ${f.entries.length - 3}`);
  });

  it("judges exactly the trace bytes skill-zero verified: one read before the verification, one after (and the same for evidence.jsonl)", async () => {
    const { fold } = await import("../scripts/proof-check.mjs");
    const f = writeSession();
    const g = writeSession({ omit: ["next2"] });
    let reads = 0;
    // The trace is replaced just as it is first read: the entries judged must be those of the bytes read and verified.
    const swapOnFirstRead = (path: string, max: number) => {
      if (reads++ === 0) {
        writeFileSync(f.tracePath, readFileSync(g.tracePath));
        writeFileSync(join(f.campaignDir, "evidence.jsonl"), readFileSync(join(g.campaignDir, "evidence.jsonl")));
      }
      return readFileSync(path).subarray(0, max);
    };
    const r = fold(f.tracePath, { read: swapOnFirstRead });
    expect(r.valid).toBe(true);
    expect(r.valid && r.trace.entries.length).toBe(g.entries.length);
    expect(reads).toBe(4); // the trace and evidence.jsonl, each once before and once after the verification
    // A trace that changes while skill-zero verifies it is not judged at all.
    const h = writeSession();
    const racing = fold(h.tracePath, {
      run: (flag: string, path: string) => {
        if (flag === "--campaign-verify") writeFileSync(path, readFileSync(g.tracePath));
        return { status: 1, stdout: "", stderr: "raced" };
      },
    });
    expect(racing).toEqual({ valid: false, error: "the trace changed while it was being checked" });
  });

  it("checks charter.json against the trace: an edited charter.json fails closed, and the bounds come from the trace", () => {
    const edited = { ...CHARTER1.strategy, manifest: { ...CHARTER1.strategy.manifest, entries: [...defaultManifest(), { id: "skill-c", gap: "index diff", gapIndex: 2, ...lenses() }] } };
    const { json } = withLog((r) => r, {}, { charterFile: edited });
    expect(step(json, "lenses").reason).toMatch(/charter\.json does not hash to the charter-sha256 clause of r1 in the trace/);
    // The recover and reopen bounds are the trace's charter's, whatever charter.json says.
    expect(step(json, "recover-reopen").status).toBe("ok");
    expect(step(json, "recover-reopen").evidence.join(" ")).toContain("decision RECOVER: recoverCount 1 of 2 (charter bound)");
    const looser = { ...CHARTER1.strategy, charter: { ...CHARTER1.strategy.charter, recoverLimit: 9 } };
    expect(step(withLog((r) => r, {}, { charterFile: looser }).json, "lenses").reason).toMatch(/charter\.json's charter r1 is not the charter the trace records for that revision/);
    // A planned summon cannot lean on an edited manifest.
    const planned = withLog((r) => r, { summon: "planned" }, { omit: ["unplanned"], charterFile: edited }).json;
    expect(step(planned, "jit-summon").reason).toMatch(/whether skill-a is in the manifest in force \(r1\) cannot be told: charter\.json does not hash/);
  });

  it("uses the manifest of the revision in force at the summon, not a later one", () => {
    const r2 = boundCharter(defaultManifest(), { ...charter, revision: 2 });
    const amend = { channel: "operator", op: OperatorVerbs.amend, charter: r2.charter, ...terminal };
    const { json } = withLog((r) => r, { summon: "planned" }, { omit: ["unplanned"], extra: [amend], charterFile: r2.strategy });
    expect(step(json, "jit-summon").reason).toMatch(/whether skill-a is in the manifest in force \(r1\) cannot be told: charter\.json holds r2/);
    // The recover bound is the one in force at the failure (r1: 2), not a later revision's (r2: 5).
    const looser = boundCharter(defaultManifest(), { ...charter, revision: 2, recoverLimit: 5 });
    const report = { decision: CampaignDecisions.recover, receipt: ev.fail.receipt, unit: { id: "u1", state: WorkUnitStates.recovering, recoverCount: 3, reopenCount: 0 } };
    const later = withLog((r) => r, { report }, { extra: [{ ...amend, charter: looser.charter }], charterFile: looser.strategy }).json;
    expect(step(later, "recover-reopen").reason).toMatch(/recoverCount=3 outside 1\.\.2/);
  });

  it("checks the gap reconnaissance's recon record and recon.json against the trace's recon events", () => {
    const { json } = withLog((r) => r.map((x) => {
      const t = x.type === "user" && Array.isArray(x.message.content) ? x.message.content[0]?.content?.[0]?.text : undefined;
      if (typeof t !== "string" || !t.includes('"reconId":"recon-2"')) return x;
      const planted = t.replace('"findings":[]', '"findings":["planted"]');
      return { ...x, message: { content: [{ ...x.message.content[0], content: [{ type: "text", text: planted }] }] } };
    }));
    expect(step(json, "jit-summon").reason).toMatch(/does not hash to the recon the trace records/);
    const f = writeSession();
    writeFileSync(join(f.campaignDir, "recon.json"), JSON.stringify({ ...RECON2.record, gaps: defaultReconGaps() }));
    expect(step(runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]).json, "lenses").reason).toMatch(/recon\.json does not hash to the recon the trace records/);
  });

  it("recognises the Console hook by the full command hooks.json declares, not by a file name", async () => {
    const { ourHookCommandsForTest } = await import("../scripts/proof-check.mjs");
    const hooksJson = JSON.parse(readFileSync(join(import.meta.dirname, "../plugins/skill-heaven-console/hooks/hooks.json"), "utf8"));
    const declared = hooksJson.hooks.SessionStart.flatMap((m: { hooks: { command: string }[] }) => m.hooks.map((h) => h.command));
    expect(ourHookCommandsForTest().sort()).toEqual([...declared].sort());
    expect(declared).toContain(OUR_COMMAND);
    const elsewhere = 'node "/opt/other-plugin/scripts/campaign-context.mjs"';
    const { json } = withLog((r) => r.map((x) => (x.attachment?.type === "hook_success" ? { ...x, attachment: { ...x.attachment, command: elsewhere } } : x)));
    expect(step(json, "compaction").status).toBe("MISSING");
    expect(step(json, "resume").status).toBe("MISSING");
  });
});

describe("proof-check.mjs: round 11 (/code-review of 233fcbd)", () => {
  it("runs, prints and exits with the verdict's code when started through a symlinked path", () => {
    const dir = tempDir("proof-check-link-");
    const link = join(dir, "proof-check.mjs");
    symlinkSync(SCRIPT, link);
    const go = (args: string[]) => {
      const home = tempDir("proof-check-home-");
      return spawnSync(process.execPath, [link, ...args], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: home } });
    };
    const f = writeSession();
    const done = go([f.root, "--harness-log", writeLog(f, harnessRecords(f))]);
    expect(done.stdout).toMatch(/^Verdict: every §8 step has its entry \(13 of 13\)$/m);
    expect(done.status).toBe(0);
    const partial = go([writeSession().root]);
    expect(partial.stdout).toContain("MISSING");
    expect(partial.status).toBe(1);
  });

  it("bounds a deferred next by a refused call's checkpoint entry, whose own entry is null", () => {
    const nextU2 = { channel: "agent", op: AgentOps.next, workUnit: "u2" };
    const f = writeSession({
      omit: ["gapRecon", "unplanned", "fail", "incident", "answer", "next2"],
      extra: [nextU2, { channel: "agent", op: AgentOps.checkpoint }, nextU2],
    });
    const cp = seqOf(f, (e) => e.trigger === AgentOps.checkpoint);
    expect(f.entries[cp + 1]).toMatchObject({ trigger: AgentOps.next, workUnit: "u2", accepted: true });
    // The compaction falls just before the refused call, so the checkpoint entry is the first joined entry after it.
    const records = harnessRecords(f, { summon: "none", compact: "end" });
    const call = (id: string, input: Entry, result: Entry) => [
      { type: "assistant", sessionId: HARNESS_SID, message: { content: [{ type: "tool_use", id, name: "mcp__plugin_skill-heaven_skill-summon__campaign", input }] } },
      { type: "user", sessionId: HARNESS_SID, message: { content: [{ type: "tool_result", tool_use_id: id, is_error: false, content: [{ type: "text", text: JSON.stringify(result) }] }] } },
    ];
    // A next with batches that was refused but wrote its checkpoint (ops/next.ts), then a next that got u2.
    records.push(
      ...call("toolu_refused", { op: AgentOps.next, batches: [] }, {
        ok: false, refused: true, op: AgentOps.next, unit: null, checkpointWritten: true, checkpointEntry: f.entries[cp], state: {},
        error: { code: "person-required", message: "awaits person answer", retryable: false },
      }),
      ...call("toolu_next_u2", { op: AgentOps.next }, { ok: true, refused: false, op: AgentOps.next, unit: { id: "u2", state: "active" }, state: {} }),
    );
    const { json } = runJson([f.root, "--harness-log", writeLog(f, records)]);
    expect(json.harnessError).toBeNull();
    expect(step(json, "compaction").seq).toBe(cp);
  });

  it("names the reconnaissance recon.json is, in the recon-stage lens line", () => {
    const { f, json } = withLog((r) => r);
    const gap = seqOf(f, (e) => e.trigger === AgentOps.recon && e.workUnit === "u1");
    expect(step(json, "lenses").evidence.join(" ")).toContain(`recon stage (recon.json, which is the reconnaissance at seq ${gap} for unit u1, 2 gap(s))`);
  });

  it("does not credit a next to an answer when another incident came between them", () => {
    const inc = (id: string) => ({ channel: "agent", op: AgentOps.incident, incident: { ...incident, id } });
    const f = writeSession({
      omit: ["incident", "answer", "next2"],
      extra: [inc("inc-0"), { ...ev.answer, incidentId: "inc-0" }, inc("inc-1"), ev.answer, ev.next2],
    });
    const { json } = runJson([f.root]);
    const first = seqOf(f, (e) => e.trigger === AgentOps.incident);
    expect(step(json, "incident").seq).toBe(first + 2);
    expect(step(json, "incident").evidence.join(" ")).toContain(`other incidents: seq ${first} (another incident or convergence (seq ${first + 2}) came between the answer at seq ${first + 1} and the next unit)`);
    expect(step(json, "answer").seq).toBe(first + 3);
    expect(step(json, "resume-queue").evidence.join(" ")).toContain(`after the answer at seq ${first + 3}`);
  });

  it("a missing or unusable charter.json is MISSING on the manifest steps, never NOT THE PROOF", () => {
    const sha = { charterSha256: CHARTER1.strategy.charterSha256, shortDigest: CHARTER1.strategy.shortDigest };
    const withSha = (r: Entry[], digest: Entry = sha) => r.map((x) => {
      const t = x.type === "user" && Array.isArray(x.message.content) ? x.message.content[0]?.content?.[0]?.text : undefined;
      if (typeof t !== "string" || !t.includes('"op":"decide"') || !t.includes("operatorEntry")) return x;
      const res = JSON.parse(t);
      res.operatorEntry = { ...res.operatorEntry, ...digest };
      return { ...x, message: { content: [{ ...x.message.content[0], content: [{ type: "text", text: JSON.stringify(res) }] }] } };
    });
    // With a verified charter.json the digests are compared and agree.
    expect(withLog((r) => withSha(r)).json.notTheProof).toEqual([]);
    for (const charterFile of ["not a charter", { ...CHARTER1.strategy, charter: { ...CHARTER1.strategy.charter, revision: 9 } }]) {
      const { status, json } = withLog((r) => withSha(r), {}, { charterFile });
      expect(json.notTheProof).toEqual([]);
      expect(step(json, "lenses").status).toBe("MISSING");
      expect(status).toBe(1);
    }
    const f = writeSession();
    unlinkSync(join(f.campaignDir, "charter.json"));
    const gone = runJson([f.root, "--harness-log", writeLog(f, withSha(harnessRecords(f)))]);
    expect(gone.json.notTheProof).toEqual([]);
    expect(step(gone.json, "lenses").reason).toMatch(/charter\.json is unreadable/);
    // A verified charter.json whose digest disagrees is still NOT THE PROOF.
    const wrong = withLog((r) => withSha(r, { ...sha, shortDigest: "b".repeat(12) }));
    expect(wrong.json.notTheProof.flatMap((x) => x.reasons)).toEqual(["accepted operator record shortDigest disagrees with charter.json"]);
  });

  it("compares evidence.jsonl's bytes before and after skill-zero, as the trace's", async () => {
    const { fold } = await import("../scripts/proof-check.mjs");
    const f = writeSession();
    const g = writeSession({ omit: ["next2"] });
    const evidence = join(f.campaignDir, "evidence.jsonl");
    const changed = fold(f.tracePath, {
      run: (flag: string) => {
        if (flag === "--campaign-verify") writeFileSync(evidence, readFileSync(join(g.campaignDir, "evidence.jsonl")));
        return { status: 0, stdout: JSON.stringify({ valid: true, traceLength: f.entries.length }), stderr: "" };
      },
    });
    expect(changed).toEqual({ valid: false, error: "evidence.jsonl changed while it was being checked" });
    const h = writeSession();
    const hEvidence = join(h.campaignDir, "evidence.jsonl");
    const linked = fold(h.tracePath, {
      run: (flag: string) => {
        if (flag === "--campaign-verify") {
          renameSync(hEvidence, `${hEvidence}.real`);
          symlinkSync(`${hEvidence}.real`, hEvidence);
        }
        return { status: 0, stdout: "{}", stderr: "" };
      },
    });
    expect(linked.valid).toBe(false);
    expect(!linked.valid && linked.error).toMatch(/symlink/);
  });

  it("reads pretty-printed JSON with a note around it, and flags an unreadable result once", () => {
    const addBlock = (r: Entry[], f: Fixture, text: (rec: Entry) => string) => {
      const i = r.findIndex((x) => x.type === "user" && Array.isArray(x.message.content) && x.message.content[0].content?.[0]?.text?.includes('"op":"decide"'));
      const res = JSON.parse(r[i]!.message.content[0].content[0].text);
      r[i] = { ...r[i], message: { content: [{ ...r[i]!.message.content[0], content: [...r[i]!.message.content[0].content, { type: "text", text: text(res.operatorEntry) }] }] } };
      return r;
    };
    const pretty = withLog((r, f) => addBlock(r, f, (rec) => `The form was answered:\n${JSON.stringify(rec, null, 2)}\n\n(recorded; reference only)`));
    expect(pretty.json.harnessError).toBeNull();
    expect(pretty.json.notTheProof).toEqual([]);
    expect(pretty.status).toBe(0);
    // A truncated pretty-printed record: operator-looking text that cannot be read is one item, not one per line.
    const cut = withLog((r, f) => addBlock(r, f, (rec) => JSON.stringify({ a: rec, b: rec }, null, 2).slice(0, -40)));
    expect(cut.json.notTheProof).toHaveLength(1);
    expect(cut.json.notTheProof[0]!.reasons).toEqual(["operator evidence in text that does not parse, so it cannot be joined to the trace"]);
    expect(cut.status).toBe(2);
  });

  it("honours PROOF_CHECK_TEST_LIMITS only under the test runner, and says which limits took effect", () => {
    const f = writeSession();
    const limits = { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ traceBytes: 10 }) };
    const outside = run([f.root], { ...limits, VITEST: "" });
    expect(outside.out).toContain("limits: PROOF_CHECK_TEST_LIMITS is set but ignored: it applies only under the test runner");
    expect(outside.out).not.toContain("INVALID");
    const inside = run([f.root], limits);
    expect(inside.out).toContain("limits: test limits in effect (PROOF_CHECK_TEST_LIMITS, test runner): traceBytes=10");
    expect(inside.out).toContain("INVALID");
    expect(run([f.root]).out).not.toContain("limits:");
  });

  it("reports a charter.json clause that is not a string as a charter problem, not a crash", () => {
    const bad = { ...CHARTER1.strategy, charterTemplate: { ...CHARTER1.strategy.charterTemplate, clauses: [...CHARTER1.strategy.charterTemplate.clauses, 7] } };
    const { status, json } = withLog((r) => r, {}, { charterFile: bad });
    expect(step(json, "lenses").reason).toMatch(/charter\.json is not a charter strategy: a clause is not a string/);
    expect(status).toBe(1);
  });

  it("checks the Node version before it loads the TypeScript vocabulary", async () => {
    const { nodeStripsTypes } = await import("../scripts/proof-check.mjs");
    expect(["22.0.0", "22.17.1", "23.5.0", "20.19.0", "x"].map(nodeStripsTypes)).toEqual([false, false, false, false, false]);
    expect(["22.18.0", "22.23.1", "23.6.0", "24.0.0", "25.1.0"].map(nodeStripsTypes)).toEqual([true, true, true, true, true]);
    expect(nodeStripsTypes(process.versions.node)).toBe(true);
    const src = readFileSync(SCRIPT, "utf8");
    const check = src.indexOf("if (!nodeStripsTypes(process.versions.node)) {");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(src.indexOf("await import(pathToFileURL(VOCABULARY).href)"));
    expect(src.slice(check, check + 400)).toContain("Node 22.18 or later");
  });
});

describe("proof-check.mjs: round 12 (/code-review of b38ceb5)", () => {
  const reasons = (j: Result) => j.notTheProof.flatMap((x) => x.reasons);
  /** Replace the JSON result of the first campaign call whose result text contains `marker`. */
  const editResult = (r: Entry[], marker: string, edit: (res: Entry) => Entry) => r.map((x) => {
    const t = x.type === "user" && Array.isArray(x.message.content) ? x.message.content[0]?.content?.[0]?.text : undefined;
    if (typeof t !== "string" || !t.includes(marker)) return x;
    return { ...x, message: { content: [{ ...x.message.content[0], content: [{ type: "text", text: JSON.stringify(edit(JSON.parse(t))) }] }] } };
  });

  it("an answer record carries its incident's digest, not the charter's, and that passes", () => {
    const { f, status, json } = withLog((r) => r);
    expect(f.answerDigest).toBe(INC1.record.shortDigest);
    expect(f.answerDigest).not.toBe(f.strategy.shortDigest);
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(0);
    // A digest that is neither is NOT THE PROOF; so is a charterSha256 on an answer record.
    const wrong = withLog((r) => editResult(r, '"op":"answer"', (res) => ({ ...res, operatorEntry: { ...res.operatorEntry, shortDigest: f.strategy.shortDigest } })));
    expect(reasons(wrong.json)).toEqual(["accepted answer record shortDigest disagrees with its incident's digest"]);
    const withCharter = withLog((r) => editResult(r, '"op":"answer"', (res) => ({ ...res, operatorEntry: { ...res.operatorEntry, charterSha256: f.strategy.charterSha256 } })));
    expect(reasons(withCharter.json)).toEqual(["accepted answer record with a charterSha256"]);
  });

  it("an answer to the engine's convergence incident carries the sha of that incident", () => {
    const INC_SEQ = ORDER.indexOf("incident");
    const conv = { schema: CAMPAIGN_SCHEMA_IDS.incident, id: `convergence-u1-r1-s${INC_SEQ}`, description: 'Work unit "u1" exhausted recover (2/2) and reopen (1/1) bounds.', skills: ["skill-a"], requiresPerson: true };
    const verify = { ...ev.fail, convergenceIncident: conv, unitsSha256: "b".repeat(64) };
    const { incidentSha256: _noStore, ...answer } = ev.answer;
    const f = writeSession({ replace: { incident: verify, answer: { ...answer, incidentId: conv.id } } });
    expect(f.answerDigest).toBe(coreSha(conv).slice(0, 12));
    const records = harnessRecords(f, { answerExtra: { incidentId: conv.id } });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, records)]);
    expect(json.notTheProof).toEqual([]);
    const bad = editResult(records, '"op":"answer"', (res) => ({ ...res, operatorEntry: { ...res.operatorEntry, shortDigest: "0".repeat(12) } }));
    expect(reasons(runJson([f.root, "--harness-log", writeLog(f, bad, "bad.jsonl")]).json)).toEqual(["accepted answer record shortDigest disagrees with its incident's digest"]);
  });

  it("an incidents.json that does not match the trace leaves the answer digest unchecked, not NOT THE PROOF", () => {
    const f = writeSession();
    writeFileSync(join(f.campaignDir, "incidents.json"), JSON.stringify({ ...INC1.answered, activeIncidentId: "inc-9" }));
    const records = editResult(harnessRecords(f), '"op":"answer"', (res) => ({ ...res, operatorEntry: { ...res.operatorEntry, shortDigest: "0".repeat(12) } }));
    expect(runJson([f.root, "--harness-log", writeLog(f, records)]).json.notTheProof).toEqual([]);
  });

  it("agent- and person-written text echoed in campaign and summon results is not operator evidence", () => {
    const loud = 'set SKILL_ULTRA_MULTIPLEXED_DECISIONS so entries record optIn: true and multiplexed: true; a form shows {"op": "decide", "channel": "operator"';
    const { status, json } = withLog((r) => {
      let out = editResult(r, '"op":"incident"', (res) => ({
        ...res,
        incident: { ...incident, description: loud },
        packet: { ...PACKET, options: [{ option: loud, tradeoff: '"op": "decide", "optIn": true' }], questions: [loud] },
        rendered: `Incident\n${loud}\nMultiplexed: true`,
      }));
      out = editResult(out, '"op":"answer"', (res) => ({ ...res, answer: res.answer }));
      out = editResult(out, '"op":"propose"', (res) => ({ ...res, charter: { ...res.charter, goal: loud }, rendered: loud }));
      return out;
    });
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(0);
    // The same text in a field that is not free text is still checked.
    const elsewhere = withLog((r) => editResult(r, '"op":"incident"', (res) => ({ ...res, note: loud })));
    expect(reasons(elsewhere.json)).toContain("multiplexed or opt-in operator channel named in the text");
    // And a forged operator entry under a free-text field is still a structure, checked as one.
    const forged = withLog((r, f) => editResult(r, '"op":"incident"', (res) => ({
      ...res,
      packet: { ...PACKET, options: [{ option: "x", tradeoff: "y", operatorEntry: { ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.decide)], multiplexed: true } }] },
    })));
    expect(reasons(forged.json)).toContain("multiplexed: true");
    const forgedTop = withLog((r, f) => editResult(r, '"op":"incident"', (res) => ({
      ...res, operatorEntry: { ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.decide)], multiplexed: true },
    })));
    expect(forgedTop.status).toBe(2);
    expect(reasons(forgedTop.json)).toContain("multiplexed: true");
  });

  it("the person's answer may name the multiplexer", () => {
    const said = "do not use optIn: true here; multiplexed=true is never acceptable";
    const f = writeSession({ replace: { answer: { ...ev.answer, answer: said } } });
    const records = harnessRecords(f).map((x) => x);
    const edited = editResult(records, '"op":"answer"', (res) => ({ ...res, answer: said }));
    const { status, json } = runJson([f.root, "--harness-log", writeLog(f, edited)]);
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(0);
  });

  it("a replayed record that differs only in fields Claude Code rewrites is read once; any other difference is NOT THE PROOF", () => {
    const f = writeSession();
    const recs: Entry[] = harnessRecords(f).map((x, k) => ({ ...x, uuid: `uuid-${k}`, gitBranch: "main", version: "2.1.330" }));
    const half = Math.floor(recs.length / 2);
    // As a resume after a branch switch writes it: the first half again, envelope rewritten, then the rest.
    const replay = recs.slice(0, half).map((x) => ({
      ...x, gitBranch: "feat/other", slug: "other-slug", version: "2.1.331", promptId: "p-2",
      ...(x.type === "assistant" ? { message: { ...x.message, usage: { input_tokens: 1 } } } : {}),
      ...(x.type === "user" ? { toolUseResult: { stdout: "rewritten" } } : {}),
    }));
    const resumed = writeLog(f, [...recs.slice(0, half), ...replay, ...recs.slice(half)], "resumed.jsonl");
    const ok = runJson([f.root, "--harness-log", resumed]);
    expect(ok.json.harnessError).toBeNull();
    expect(ok.json.notTheProof).toEqual([]);
    expect(ok.status).toBe(0);
    // The same uuid with a different compaction marker, or a different prompt, is not a replay.
    const i = recs.findIndex((x) => x.type === "system");
    const j = recs.findIndex((x) => x.type === "user" && typeof x.message.content === "string");
    for (const k of [i, j]) {
      const changed = { ...recs[k], ...(k === i ? { compactMetadata: { trigger: "auto" } } : { message: { content: "/skill-ultra something else" } }) };
      const log = writeLog(f, [...recs, changed], `conflict-${k}.jsonl`);
      const bad = runJson([f.root, "--harness-log", log]);
      expect(bad.status).toBe(2);
      expect(reasons(bad.json)).toContain(`record uuid uuid-${k} appears again with different content`);
    }
  });

  it("another tool's result read before its call (logs given newest first) is not reported as having no call", () => {
    const f = writeSession();
    const recs = harnessRecords(f);
    const call = { type: "assistant", sessionId: HARNESS_SID, message: { content: [{ type: "tool_use", id: "toolu_bash_x", name: "Bash", input: { command: "ls" } }] } };
    const result = { type: "user", sessionId: HARNESS_SID, message: { content: [{ type: "tool_result", tool_use_id: "toolu_bash_x", content: "ok" }] } };
    const older = writeLog(f, [...recs, call], "older.jsonl");
    const newer = writeLog(f, [result], "newer.jsonl");
    const { json } = runJson([f.root, "--harness-log", newer, "--harness-log", older]);
    expect(json.harnessError).toBeNull();
    // A campaign result read before its call is still refused, by name.
    const campaignCall = recs.findIndex((x) => x.type === "assistant" && x.message.content[0].input?.op === AgentOps.incident);
    const swapped = writeLog(f, [recs[campaignCall + 1]], "newer-campaign.jsonl");
    const rest = writeLog(f, recs.filter((_, k) => k !== campaignCall + 1), "older-campaign.jsonl");
    expect(runJson([f.root, "--harness-log", swapped, "--harness-log", rest]).json.harnessError).toMatch(/came before the call/);
  });
});

describe("proof-check.mjs: round 13 (/code-review of 8758210): product-driven runs", () => {
  /** A product-driven run from open to the end, with `decisions` doing the person's decision step. */
  async function productRun(decisions: (run: ProductRun) => Promise<void>, end: Parameters<typeof approvedToEnd>[1] = {}) {
    const run = await ProductRun.start();
    dirs.push(run.parent);
    await openToProposal(run);
    run.prompt("/skill-ultra decide");
    await decisions(run);
    await approvedToEnd(run, end);
    return run;
  }
  const checkRun = (run: ProductRun, logs: string[] = [run.writeLog()]) => runJson([run.root, ...logs.flatMap((l) => ["--harness-log", l])]);
  const proofGrade = (r: { status: number; json: Result }) => {
    expect(r.json.harnessError).toBeNull();
    expect(r.json.notTheProof).toEqual([]);
    expect(missingIds(r.json)).toEqual([]);
    expect(r.status).toBe(0);
  };
  const resultsOf = (run: ProductRun, op: string) => run.results.filter((x) => x.op === op).map((x) => x.result);

  it("a run the product drives end to end is proof-grade", async () => {
    const run = await productRun(async (r) => { await r.campaign({ op: "decide" }, approve); });
    proofGrade(checkRun(run));
  });

  it("cancel the decision form, then approve: proof-grade (the no-decision result has no op)", async () => {
    const run = await productRun(async (r) => {
      await r.campaign({ op: "decide" }, cancelForm);
      await r.campaign({ op: "decide" }, approve);
    });
    const [cancelled] = resultsOf(run, "decide");
    expect(cancelled).toMatchObject({ ok: false, refused: false, noDecision: true, elicitationAction: "cancel", decision: "cancel" });
    expect(cancelled).not.toHaveProperty("op");
    proofGrade(checkRun(run));
  });

  it("decline the form, then approve: proof-grade", async () => {
    proofGrade(checkRun(await productRun(async (r) => {
      await r.campaign({ op: "decide" }, declineForm);
      await r.campaign({ op: "decide" }, approve);
    })));
  });

  it("decline the proposal inside the form, re-propose, then approve: proof-grade", async () => {
    const run = await productRun(async (r) => {
      await r.campaign({ op: "decide" }, declineInForm);
      // The product refuses a second proposal in DECISIONS; the new proposal goes through an amendment.
      await r.campaign({ op: "propose" });
      await r.campaign({ op: "amend", recoverLimit: 3 }, amendForm);
      await r.campaign({ op: "decide" }, approve);
    });
    const [declined] = resultsOf(run, "decide");
    expect(declined).toMatchObject({ noDecision: true, elicitationAction: "accept", decision: "decline", operatorEntry: { accepted: false, reason: "operator-declined-approval" } });
    expect(resultsOf(run, "propose")[1]).toMatchObject({ ok: false, refused: true });
    // The declined record's seq is where the amendment's entry then lands; it is not tied to it.
    expect((declined!.operatorEntry as Entry).seq).toBe((resultsOf(run, "amend")[0]!.entry as Entry).seq);
    proofGrade(checkRun(run));
  });

  it("amend accepted, amend declined (form or in the form), amend cancelled, then approve: proof-grade", async () => {
    for (const amendStep of [amendForm, declineForm, declineInForm, cancelForm]) {
      proofGrade(checkRun(await productRun(async (r) => {
        await r.campaign({ op: "amend", recoverLimit: 3 }, amendStep);
        await r.campaign({ op: "decide" }, approve);
      })));
    }
  });

  it("an answer cancelled once (or declined), then given: proof-grade", async () => {
    for (const first of [cancelForm, declineForm]) {
      const run = await ProductRun.start();
      dirs.push(run.parent);
      await openToProposal(run);
      await run.campaign({ op: "decide" }, approve);
      await approvedToEnd(run, { beforeAnswer: async () => { await run.campaign({ op: "answer" }, first); } });
      const [notGiven] = resultsOf(run, "answer");
      expect(notGiven).toMatchObject({ noDecision: true, elicitationAction: first.action });
      expect(notGiven).not.toHaveProperty("op");
      proofGrade(checkRun(run));
    }
  });

  it("a multiplexed terminal, refused or opted in, is NOT THE PROOF", async () => {
    const refused = await productRun(async (r) => {
      await r.campaign({ op: "decide" }, approve, multiplexedEnv(false));
      await r.campaign({ op: "decide" }, approve);
    });
    const a = checkRun(refused);
    expect(a.status).toBe(2);
    expect(a.json.notTheProof.flatMap((x) => x.reasons)).toContain("multiplexed: true");
    const optedIn = await productRun(async (r) => {
      await r.campaign({ op: "decide" }, (req) => ({ action: "accept", content: { decision: "approve", digest: /([0-9a-f]{12})/.exec(req.message)?.[1] } }), multiplexedEnv(true));
    });
    const b = checkRun(optedIn);
    expect(b.status).toBe(2);
    expect(b.json.notTheProof.flatMap((x) => x.reasons)).toContain("optIn: true");
  });

  it("the stopOnContentDecline variant (not reachable from the campaign tool) ends the campaign with no provenance flag", async () => {
    const run = await ProductRun.start();
    dirs.push(run.parent);
    await openToProposal(run);
    const stopped = await run.decideStoppingOnDecline(declineInForm);
    expect(stopped).toMatchObject({ ok: true, op: "decide", decision: "decline", entry: { to: CampaignStates.stoppedByUser } });
    const { status, json } = checkRun(run);
    expect(json.notTheProof).toEqual([]);
    expect(status).toBe(1);
  });

  it("reads several logs oldest first by their first timestamp, whatever order they are given in", async () => {
    const run = await productRun(async (r) => { await r.campaign({ op: "decide" }, approve); });
    const start = Date.parse("2026-11-24T00:00:00.000Z");
    const stamped = run.records.map((x, k) => ({ ...x, timestamp: new Date(start + k * 1000).toISOString() }));
    const half = Math.floor(stamped.length / 2);
    const older = run.writeLog("older.jsonl", stamped.slice(0, half));
    const newer = run.writeLog("newer.jsonl", stamped.slice(half));
    const given = checkRun(run, [newer, older]);
    proofGrade(given);
    expect((given.json as Result & { logOrder: string }).logOrder).toBe("read oldest first by their first timestamp (not the order given)");
    // Without timestamps the given order stands, and the output says so.
    const bare = runJson([run.root, "--harness-log", run.writeLog("a.jsonl", run.records.slice(0, half)), "--harness-log", run.writeLog("b.jsonl", run.records.slice(half))]).json as Result & { logOrder: string };
    expect(bare.logOrder).toBe("read in the order given: not every log has a timestamped record");
  });
});

describe("proof-check.mjs: round 13: no-decision results and in-form declines, as the product writes them", () => {
  const extraResult = (value: unknown) => (r: Entry[]) => [
    ...r.slice(0, 2),
    { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_nd", name: "mcp__plugin_skill-heaven_skill-summon__campaign", input: { op: "decide" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_nd", is_error: true, content: [{ type: "text", text: JSON.stringify(value, null, 2) }] }] } },
    ...r.slice(2),
  ];
  const flags = (value: unknown) => withLog(extraResult(value)).json.notTheProof.flatMap((x) => x.reasons);
  it("a captured no-decision result or in-form decline is clean; one that disagrees with its record is not", () => {
    for (const captured of [PRODUCT.decideCancel, PRODUCT.decideFormDecline, PRODUCT.decideDeclineInForm, PRODUCT.answerCancel, PRODUCT.answerDecline]) {
      expect(captured).not.toHaveProperty("op");
      expect(flags(captured)).toEqual([]);
    }
    expect(flags({ ...PRODUCT.decideCancel, decision: "approve" })).toContain("operator result decision disagrees with its record");
    expect(flags({ ...PRODUCT.decideCancel, elicitationAction: "accept" })).toContain("operator result elicitation action disagrees with its record");
    expect(flags({ ...PRODUCT.answerCancel, reason: "elicitation-decline" })).toContain("operator result reason disagrees with its record");
    // An accept-and-decline record without the product's reason is not the in-form decline.
    const { reason: _reason, ...noReason } = PRODUCT.decideDeclineInForm.operatorEntry as Entry;
    expect(flags({ ...PRODUCT.decideDeclineInForm, operatorEntry: noReason })).toContain("unaccepted operator record that is neither a cancelled or declined form, a decline chosen in the form, nor a refused trace row");
  });
});

describe("proof-check.mjs: round 13: the limits note", () => {
  it("says test limits are in effect only when a key was lowered", () => {
    const f = writeSession();
    for (const raw of ["{bad", JSON.stringify({ traceBytes: 1e15 }), JSON.stringify({ unknown: 1 })]) {
      const out = run([f.root], { PROOF_CHECK_TEST_LIMITS: raw }).out;
      expect(out).toContain("limits: PROOF_CHECK_TEST_LIMITS is set but lowers no limit; the default limits are in effect");
      expect(out).not.toContain("test limits in effect");
    }
    expect(run([f.root], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ depth: 63, nodes: 1e12 }) }).out).toContain("limits: test limits in effect (PROOF_CHECK_TEST_LIMITS, test runner): depth=63");
  });
});

describe("proof-check.mjs: round 14 (/code-review of aa47673)", () => {
  const reasons = (j: Result) => j.notTheProof.flatMap((x) => x.reasons);
  /** Replace the JSON result of the first campaign call whose result text contains `marker`. */
  const editResult = (r: Entry[], marker: string, edit: (res: Entry) => Entry) => r.map((x) => {
    const t = x.type === "user" && Array.isArray(x.message.content) ? x.message.content[0]?.content?.[0]?.text : undefined;
    if (typeof t !== "string" || !t.includes(marker)) return x;
    return { ...x, message: { content: [{ ...x.message.content[0], content: [{ type: "text", text: JSON.stringify(edit(JSON.parse(t))) }] }] } };
  });

  it("an unreadable or empty hooks.json stops the check (exit 2) instead of skipping the Console's output", () => {
    const repo = tempDir("proof-check-repo-");
    mkdirSync(join(repo, "scripts"));
    writeFileSync(join(repo, "scripts", "proof-check.mjs"), readFileSync(SCRIPT));
    symlinkSync(join(import.meta.dirname, "..", "packages"), join(repo, "packages"));
    mkdirSync(join(repo, "plugins", "skill-heaven-console", "hooks"), { recursive: true });
    const hooks = join(repo, "plugins", "skill-heaven-console", "hooks", "hooks.json");
    const f = writeSession();
    const log = writeLog(f, harnessRecords(f));
    const go = (args: string[]) => {
      const home = tempDir("proof-check-home-");
      return spawnSync(process.execPath, [join(repo, "scripts", "proof-check.mjs"), ...args], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: home, VITEST: "true" } });
    };
    writeFileSync(hooks, readFileSync(join(import.meta.dirname, "..", "plugins", "skill-heaven-console", "hooks", "hooks.json")));
    expect(go([f.root, "--harness-log", log]).status).toBe(0);
    for (const [content, why] of [["{", /cannot read the Console's hooks\.json/], ["{}", /declares no hook command/]] as const) {
      writeFileSync(hooks, content);
      const r = go([f.root, "--harness-log", log]);
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toMatch(why);
    }
    unlinkSync(hooks);
    expect(go([f.root, "--harness-log", log]).stderr).toMatch(/cannot read the Console's hooks\.json/);
    // Without a session log there is no hook output to recognise, so the check runs.
    expect(go([f.root]).status).toBe(1);
  });

  it("an incidents.json that exists but cannot be read is not 'no incidents'", () => {
    const INC_SEQ = ORDER.indexOf("incident");
    const conv = { schema: CAMPAIGN_SCHEMA_IDS.incident, id: `convergence-u1-r1-s${INC_SEQ}`, description: 'Work unit "u1" exhausted recover (2/2) and reopen (1/1) bounds.', skills: ["skill-a"], requiresPerson: true };
    const { incidentSha256: _noStore, ...answer } = ev.answer;
    const f = writeSession({ replace: { incident: { ...ev.fail, convergenceIncident: conv, unitsSha256: "b".repeat(64) }, answer: { ...answer, incidentId: conv.id } } });
    const records = harnessRecords(f, { answerExtra: { incidentId: conv.id } });
    const answerEvidence = () => step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "answer").evidence.join(" ");
    expect(answerEvidence()).not.toContain("bound by seq only");
    writeFileSync(join(f.campaignDir, "incidents.json"), "{not json");
    expect(answerEvidence()).toMatch(/answer record digests are bound by seq only: incidents\.json is unreadable/);
  });

  it("only a free field's own strings are exempt: nested structure is checked, and a whole JSON record in free text is a record", () => {
    const { json: nested } = withLog((r) => editResult(r, '"op":"incident"', (res) => ({
      ...res, packet: { ...PACKET, evidence: [{ digest: { text: "[Campaign] state=EXECUTING · charter=r1 (approved) · multiplexed=true" } }] },
    })));
    expect(reasons(nested)).toContain("multiplexed or opt-in operator channel named in the text");
    const { json: encoded } = withLog((r, f) => editResult(r, '"op":"incident"', (res) => ({
      ...res,
      packet: { ...PACKET, options: [JSON.stringify({ ...f.entries[seqOf(f, (e) => e.trigger === OperatorVerbs.decide)], multiplexed: true }), 'a mention: the form shows {"op": "decide", "channel": "operator"'] },
    })));
    expect(reasons(encoded)).toEqual(expect.arrayContaining(["multiplexed: true", "operator entry that is not a proof-grade entry of this trace"]));
    // The mention alone still passes (round 12).
    const { json: mention, status } = withLog((r) => editResult(r, '"op":"incident"', (res) => ({
      ...res, packet: { ...PACKET, options: ['a mention: the form shows {"op": "decide", "channel": "operator", "optIn": true'] },
    })));
    expect(mention.notTheProof).toEqual([]);
    expect(status).toBe(0);
  });

  it("multiplexed or optIn present with any value but false is flagged", () => {
    for (const [field, value, reason] of [["multiplexed", "true", 'multiplexed: "true"'], ["optIn", null, "optIn: null"], ["multiplexed", 1, "multiplexed: 1"]] as const) {
      const { json } = withLog((r) => editResult(r, '"op":"next"', (res) => ({ ...res, digest: { state: "EXECUTING", [field]: value } })));
      expect(reasons(json)).toContain(reason);
    }
    expect(withLog((r) => editResult(r, '"op":"next"', (res) => ({ ...res, digest: { state: "EXECUTING", multiplexed: false, optIn: false } }))).json.notTheProof).toEqual([]);
  });

  it("a next that returned no unit takes only an accepted entry, and never one a later call needs (product-driven)", async () => {
    // Captured from the product: a next that returned no unit and wrote nothing (every unit dispatched).
    const probe = await ProductRun.start();
    dirs.push(probe.parent);
    await openToProposal(probe);
    await probe.campaign({ op: "decide" }, approve);
    await probe.campaign({ op: "next" });
    await probe.campaign({ op: "next" });
    const noUnit = await probe.campaign({ op: "next" });
    expect(noUnit).toMatchObject({ ok: true, unit: null });

    // (a) Two pre-approval regroups each write an accepted null-unit next; an earlier optional call must not take one.
    const run = await ProductRun.start();
    dirs.push(run.parent);
    await openToProposal(run);
    run.logCaptured({ op: "next" }, noUnit);
    await run.campaign({ op: "checkpoint", batches: [{ id: "b1", unitIds: ["u1", "u2"] }] });
    await run.campaign({ op: "checkpoint", batches: [{ id: "b2", unitIds: ["u2", "u1"] }] });
    await run.campaign({ op: "decide" }, approve);
    await approvedToEnd(run);
    expect(runJson([run.root, "--harness-log", run.writeLog()]).json.harnessError).toBeNull();

    // (b) A refused null-unit entry (next.ts's person-required path) belongs to no successful call.
    const joinedWith = async (insertOptional: boolean) => {
      const r = await ProductRun.start();
      dirs.push(r.parent);
      await openToProposal(r);
      await r.campaign({ op: "decide" }, approve);
      await approvedToEnd(r, {
        beforeAnswer: async () => {
          const units = await r.unitsState();
          const appended = await r.append({ channel: "agent", op: AgentOps.next, unitsSha256: campaignSha256Hex(canonicalCampaignJson(units)) }, { unitsState: units });
          expect(appended.entry).toMatchObject({ trigger: AgentOps.next, workUnit: null, accepted: false });
          // Right after it, a "no unit" result; then the product's next, which hands out the independent unit u2.
          if (insertOptional) r.logCaptured({ op: "next" }, noUnit);
          await r.campaign({ op: "next" });
        },
      });
      const j = runJson([r.root, "--harness-log", r.writeLog()]).json as Result & { harness: { joined: number } };
      expect(j.harnessError).toBeNull();
      return j.harness.joined;
    };
    expect(await joinedWith(true)).toBe(await joinedWith(false));
  });

  it("the explanations must be exactly entries 0..n-1", async () => {
    const { fold } = await import("../scripts/proof-check.mjs");
    const f = writeSession();
    const real = (flag: string, path: string) => spawnSync(process.execPath, [join(import.meta.dirname, "..", "packages", "core", "bin", "skill-zero.mjs"), flag, path], { encoding: "utf8" });
    const shifted = fold(f.tracePath, {
      run: (flag: string, path: string) => {
        const r = real(flag, path);
        const out = flag === "--campaign-explain" ? r.stdout.replace(/^\[(\d+)\]/gm, (_m, n) => `[${Number(n) + 1}]`) : r.stdout;
        return { status: r.status, stdout: out, stderr: r.stderr };
      },
    });
    expect(shifted).toEqual({ valid: false, error: "--campaign-explain did not explain exactly entries 0..n-1" });
    expect(fold(f.tracePath, { run: (flag: string, path: string) => { const r = real(flag, path); return { status: r.status, stdout: r.stdout, stderr: r.stderr }; } }).valid).toBe(true);
  });
});

describe("proof-check.mjs: round 15 (/code-review of 112093e): the output carries no text from the run", () => {
  it("a product run whose goal, gaps, acceptance command, packet, answer and summon query carry a marker: the marker is in no output", async () => {
    const M = "PRIVATE-MARKER-7f3a";
    const pr = await ProductRun.start();
    dirs.push(pr.parent);
    pr.prompt(`/skill-ultra ${M}`);
    await pr.campaign({ op: "open", goal: `Close ${M}`, workUniverse: [`packages/${M}`], repositories: ["gaia-research/gaia-skill-heaven"], acceptanceCommands: [`npm test -- ${M}`], humanOnlyOperations: ["merge"], stopConditions: [`${M} boundary`] });
    const recon = await pr.campaign({ op: "recon", gaps: [`security audit ${M}`, "typescript verify"] });
    const g = recon.recon as { reconId: string; gaps: { candidates: { cardRef: string }[] }[] };
    await pr.campaign({ op: "propose", reconId: g.reconId, arsenal: [{ id: "u1", cardRef: g.gaps[0]!.candidates[0]!.cardRef }, { id: "u2", cardRef: g.gaps[1]!.candidates[0]!.cardRef }], recoverLimit: 2, reopenLimit: 1, sessionRetention: 3 });
    await pr.campaign({ op: "decide" }, approve);
    pr.prompt("Continue.");
    await pr.transition("compact");
    await pr.campaign({ op: "next" });
    await pr.campaign({ op: "report", unitId: "u1", outcome: "fail", command: `npm test -- ${M}`, exitCode: 1, output: `1 failed ${M}` });
    await pr.campaign({ op: "recon", gaps: [`index diff ${M}`], workUnit: "u1" });
    await pr.summonUnplanned(`index diff ${M}`, "ops/index-diff", "u1");
    await pr.transition("resume");
    await pr.campaign({ op: "incident", packet: { ...PRODUCT_PACKET, whatWasAttempted: `tried ${M}` } });
    await pr.campaign({ op: "answer" }, answerWith(`answer ${M}`));
    await pr.campaign({ op: "next" });
    const log = pr.writeLog();
    const text = run([pr.root, "--harness-log", log]);
    expect(text.status).toBe(0);
    expect(text.out).toMatch(/^Verdict: every §8 step has its entry \(13 of 13\)$/m);
    expect(text.out).not.toContain(M);
    expect(text.out).toContain(`recorded gap ${digestOf(`index diff ${M}`)}`);
    expect(text.out).toContain(`query ${digestOf(`index diff ${M}`)}`);
    expect(text.out).toContain(`acceptance command ${digestOf(`npm test -- ${M}`)} exited 1`);
    expect(text.out).toMatch(/explain: sha256:[0-9a-f]{12} \(\d+ chars\)/);
    expect(run([pr.root, "--harness-log", log, "--json"]).out).not.toContain(M);
    // An unknown op a call names is shown as a digest in the rejection.
    const renamed = pr.records.map((x) => {
      const c = x.type === "assistant" ? (x.message as { content: Entry[] }).content[0] : undefined;
      return c?.input?.op === "incident" ? { ...x, message: { content: [{ ...c, input: { op: `op-${M}` } }] } } : x;
    });
    const rejected = run([pr.root, "--harness-log", pr.writeLog("renamed.jsonl", renamed), "--json"]);
    expect(JSON.parse(rejected.out).harnessError).toMatch(/a campaign call with op sha256:[0-9a-f]{12} \(\d+ chars\) succeeded/);
    expect(rejected.out).not.toContain(M);
  });
});

describe("proof-check.mjs: read only, no dependencies", () => {
  it("never writes: the session root and log are byte- and metadata-identical after a check", async () => {
    const f = writeSession();
    const log = writeLog(f, harnessRecords(f));
    const before = snapshot(f.parent);
    await new Promise((r) => setTimeout(r, 25)); // a rewrite would move mtime/ctime
    expect(run([f.root, "--harness-log", log]).status).toBe(0);
    expect(run([f.tracePath]).status).toBe(1);
    expect(run([f.campaignDir, "--json"]).status).toBe(1);
    expect(snapshot(f.parent)).toEqual(before);
  });

  it("imports only Node built-ins and has no write calls", () => {
    const src = readFileSync(SCRIPT, "utf8");
    const imports = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imports.every((s) => s!.startsWith("node:"))).toBe(true);
    expect(src).toContain("packages\", \"core\", \"src\", \"campaign\", \"vocabulary.ts\"");
    expect(src).not.toMatch(/writeFile|appendFile|writeSync|rmSync|unlink|rename|mkdir|O_WRONLY|O_RDWR|O_CREAT/);
  });
});
