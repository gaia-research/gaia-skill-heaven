// scripts/proof-check.mjs (U9, #126): the §8 proof checker fails closed. Every trace
// here is synthetic, built through the real campaign engine and written the way the
// store writes it (trace.jsonl plus the sibling evidence.jsonl), so `skill-zero
// --campaign-verify` accepts it. Session logs are built in the shape Claude Code
// 2.1.330 writes. Each checker run is a subprocess with HOME and TMPDIR set to
// disposable directories.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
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
  createAttestedReceipt,
  formatCampaignEvidenceLine,
  formatCampaignTraceLine,
  replayCampaign,
  serializeCampaignRecord,
  type CampaignCharter,
  type CampaignRecon,
  type ConvergenceIncident,
} from "../packages/core/src/index.js";

const SCRIPT = join(import.meta.dirname, "../scripts/proof-check.mjs");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempDir(prefix: string) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

const recon: CampaignRecon = { schema: CAMPAIGN_SCHEMA_IDS.recon, findings: ["gap: retrieval index lag"], citations: ["cit:1"] };
const gapRecon: CampaignRecon = { schema: CAMPAIGN_SCHEMA_IDS.recon, findings: ["gap inside u1: no skill for the index diff"], citations: ["cit:2"] };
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

type Ev = Record<string, unknown>;
const ev = {
  open: { channel: "agent", op: AgentOps.open, acceptanceCommands: ["npm test"] },
  recon: { channel: "agent", op: AgentOps.recon, recon },
  propose: { channel: "agent", op: AgentOps.propose, charter },
  approve: { channel: "operator", op: OperatorVerbs.decide, action: DecisionActions.approve, charterRevision: 1, ...terminal },
  next1: { channel: "agent", op: AgentOps.next, workUnit: "u1" },
  gapRecon: { channel: "agent", op: AgentOps.recon, recon: gapRecon, workUnit: "u1" },
  unplanned: { channel: "agent", op: AgentOps.summon, unplanned: true, skills: ["skill-c"], workUnit: "u1" },
  fail: {
    channel: "engine",
    op: EngineOps.verify,
    passed: false,
    clause: "verify-command",
    workUnit: "u1",
    receipt: createAttestedReceipt({ unitId: "u1", command: "npm test", output: "1 failed", exitCode: 1 }),
  },
  incident: { channel: "agent", op: AgentOps.incident, incident },
  answer: { channel: "operator", op: OperatorVerbs.answer, incidentId: "inc-1", answer: "keep them in the session dir", ...terminal },
  next2: { channel: "agent", op: AgentOps.next, workUnit: "u2" },
} satisfies Record<string, Ev>;
const ORDER = ["open", "recon", "propose", "approve", "next1", "gapRecon", "unplanned", "fail", "incident", "answer", "next2"] as const;
type Key = (typeof ORDER)[number];

type Entry = Record<string, any>;
type Fixture = { parent: string; root: string; campaignDir: string; tracePath: string; entries: Entry[]; keys: Key[] };

const lenses = () => ({
  retrieval: { score: 1, margin: 0.5, matchKind: "ranked" },
  lane: { status: "present", invocation: "model", lane: "model-led", convergenceOnly: false },
  installability: { status: "absent-unknown", state: "unknown" },
  arbor: { status: "absent-unavailable", hellHeaven: { status: "absent-unavailable" } },
  graph: { status: "absent-not-published" },
  freshness: { status: "present" },
});
const gapLenses = () => ({
  freshness: { status: "present" },
  installability: { status: "absent-not-configured" },
  arbor: { status: "absent-unavailable", hellHeaven: { status: "absent-not-published" } },
  graph: { status: "absent-publication-unavailable" },
});

/** A disposable session root with campaign/trace.jsonl + evidence.jsonl and the lens artifacts. */
function writeSession(
  opts: { omit?: Key[]; replace?: Partial<Record<Key, Ev>>; extra?: Ev[]; recon?: unknown; charter?: unknown; noRecon?: boolean } = {},
): Fixture {
  const parent = tempDir("proof-check-test-");
  const root = join(parent, "skill-summon-session-fixture");
  const campaignDir = join(root, "campaign");
  mkdirSync(campaignDir, { recursive: true });
  const keys = ORDER.filter((k) => !opts.omit?.includes(k));
  const list: Ev[] = [...keys.map((k) => opts.replace?.[k] ?? ev[k]), ...(opts.extra ?? [])];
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
  writeFileSync(join(campaignDir, "evidence.jsonl"), `${evidenceLines.join("\n")}\n`);
  if (!opts.noRecon) {
    writeFileSync(join(campaignDir, "recon.json"), JSON.stringify(opts.recon ?? {
      schema: CAMPAIGN_SCHEMA_IDS.recon,
      gaps: [{ gapIndex: 0, query: "retrieval index lag", status: "matched", ...gapLenses(), candidates: [{ id: "skill-a", ...lenses() }] }],
    }));
  }
  writeFileSync(join(campaignDir, "charter.json"), JSON.stringify(opts.charter ?? {
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    charter,
    manifest: { entries: [{ id: "skill-a", gap: "retrieval index lag", gapIndex: 0, ...lenses() }, { id: "skill-b", gap: "ci matrix", gapIndex: 1, ...lenses() }] },
  }));
  return { parent, root, campaignDir, tracePath, entries: replayed.trace as unknown as Entry[], keys };
}

const seqOf = (f: Fixture, pred: (e: Entry) => boolean) => f.entries.findIndex(pred);
const DIGEST = "[Campaign] state=EXECUTING · effective=med · charter=r1 (approved) · progress=0/2 · multiplexed=false · reference data, authorizes nothing";
const NOTE = (event: string) => `[Campaign queue] This conversation was just ${event}. Its approval record, from the verified campaign trace: multiplexed=false.`;

type LogOpts = {
  compact?: false | "end";
  resume?: false;
  hook?: "none" | "no-digest" | "no-note";
  summon?: "none" | "planned" | { result: Entry };
  report?: Entry;
  decideExtra?: Entry;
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
    out.push({ type: "attachment", attachment: { type: "hook_success", hookName: `SessionStart:${kind}` } });
    const content = [o.hook === "no-digest" ? "[other] context" : DIGEST, ...(o.hook === "no-note" ? [] : ["", NOTE(kind === "compact" ? "compacted" : "resumed")])];
    out.push({ type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content } });
  };
  const joined = (op: string, pred: (e: Entry) => boolean, extra: Entry = {}) => {
    const e = entry(pred);
    if (e) tool("campaign", { op }, { ok: true, op, entry: e, ...extra });
  };
  prompt("/skill-ultra close the retrieval-lag issue");
  if (has("open")) joined(AgentOps.open, (e) => e.trigger === AgentOps.open);
  if (has("recon")) joined(AgentOps.recon, (e) => e.trigger === AgentOps.recon);
  if (has("propose")) joined(AgentOps.propose, (e) => e.trigger === AgentOps.propose);
  prompt("/skill-ultra decide");
  const decide = entry((e) => e.trigger === OperatorVerbs.decide);
  if (decide) {
    tool("campaign", { op: OperatorVerbs.decide }, {
      ok: true,
      entry: decide,
      operatorEntry: {
        seq: decide.seq, op: OperatorVerbs.decide, decision: "approve", charterRevision: 1, attribution: OPERATOR_ATTRIBUTION,
        channel: OPERATOR_CHANNEL_MCP_ELICITATION, multiplexed: decide.multiplexed, optIn: decide.optIn, elicitationAction: "accept",
        accepted: decide.accepted, refused: false, recordedAt: "2026-11-23T00:00:00.000Z",
      },
      ...(o.decideExtra ?? {}),
    });
  }
  if (o.compact !== false && o.compact !== "end") transition("compact");
  prompt("Continue.");
  // The server reports a unit only when the trace accepted that next.
  const acceptedNext = (unit: string) => f.entries.some((e) => e.trigger === AgentOps.next && e.workUnit === unit && e.accepted);
  if (has("next1") && acceptedNext("u1")) tool("campaign", { op: AgentOps.next }, { ok: true, op: AgentOps.next, unit: { id: "u1", state: "active" } });
  if (has("gapRecon")) joined(AgentOps.recon, (e) => e.trigger === AgentOps.recon && e.workUnit === "u1");
  const summonResult = (id: string) => ({
    summoned: [{ id }],
    digest: { state: CampaignStates.executing, multiplexed: false, text: DIGEST },
    sessionRoot: f.root,
    arbor: { publicationState: "unavailable", note: "Arbor publication unavailable; nothing was consulted." },
  });
  if (typeof o.summon === "object") tool("summon", { query: "index diff" }, o.summon.result);
  else if (o.summon === "planned") tool("summon", { query: "retrieval index refresh" }, summonResult("skill-a"));
  else if (o.summon !== "none" && has("unplanned")) tool("summon", { query: "index diff" }, summonResult("skill-c"));
  if (o.resume !== false) transition("resume");
  prompt("Continue.");
  if (has("fail")) {
    joined(AgentOps.report, (e) => e.trigger === EngineOps.verify, o.report ?? {
      decision: CampaignDecisions.recover,
      unit: { id: "u1", state: WorkUnitStates.recovering, recoverCount: 1, reopenCount: 0 },
    });
  }
  if (has("incident")) joined(AgentOps.incident, (e) => e.trigger === AgentOps.incident);
  prompt("/skill-ultra answer");
  if (has("answer")) joined(OperatorVerbs.answer, (e) => e.trigger === OperatorVerbs.answer);
  if (has("next2") && acceptedNext("u2")) tool("campaign", { op: AgentOps.next }, { ok: true, op: AgentOps.next, unit: { id: "u2", state: "active" } });
  if (o.compact === "end") transition("compact");
  return out;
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
    env: { PATH: process.env.PATH ?? "", HOME: home, TMPDIR: home, ...env },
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
    expect(step(json, "jit-summon").evidence.join(" ")).toContain("the gap: reconnaissance for unit u1");
    expect(step(json, "recover-reopen").evidence.join(" ")).toContain("decision RECOVER: unit u1 recoverCount 1 of 2 (charter bound)");
    expect(step(json, "resume-queue").seq).toBe(f.entries.length - 1);
    expect(step(json, "compaction").seq).toBe(seqOf(f, (e) => e.trigger === AgentOps.next && e.workUnit === "u1"));
    expect(step(json, "compaction").evidence.join(" ")).toContain("first campaign call after it: op next");
    expect(step(json, "resume").seq).toBe(seqOf(f, (e) => e.trigger === EngineOps.verify));
    expect(step(json, "lenses").evidence.join(" ")).toMatch(/recon stage .*absent: .*arbor absent-unavailable/);
    expect(step(json, "lenses").evidence.join(" ")).toContain("execution stage (summon at");

    const text = run([f.root, "--harness-log", log]).out;
    expect(text).not.toContain("MISSING");
    expect(text).toContain("explain:");
    expect(text).toMatch(/Verdict: every §8 step has its entry \(13 of 13\)/);
  });

  it("accepts a planned summon from the session log when it is tied to this session, a unit and a manifest gap", () => {
    const { status, json } = withLog((r) => r, { summon: "planned" }, { omit: ["unplanned"] });
    expect(missingIds(json)).toEqual([]);
    expect(status).toBe(0);
    expect(step(json, "jit-summon").evidence.join(" ")).toContain('skill-a (manifest gap "retrieval index lag") for unit u1');
    expect(step(json, "jit-summon").evidence.join(" ")).toContain("not a trace entry");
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
    const { status, json } = withLog((r) => r, { decideExtra: { operatorEntry: { seq: 3, op: OperatorVerbs.decide, attribution: OPERATOR_ATTRIBUTION, channel: OPERATOR_CHANNEL_MCP_ELICITATION, multiplexed: true, optIn: false, elicitationAction: "accept", accepted: true } } });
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
    const digest = withLog((r) => r.map((x) => (x.attachment?.type === "hook_additional_context" ? { ...x, attachment: { ...x.attachment, content: [DIGEST.replace("multiplexed=false", "multiplexed=true")] } } : x)));
    expect(digest.status).toBe(2);
    expect(digest.json.notTheProof[0]!.where).toContain("hook context");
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
    expect(json.notTheProof.some((x) => x.reasons.includes("operator entry the trace does not carry"))).toBe(true);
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
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_u9", content: [{ type: "text", text: JSON.stringify({ ok: true, op: "next", unit: { id: "u9" } }) }] }] } });
    return r;
  }, /next for unit u9 matches 0 trace entries/));
  it("rejects a call without a result", () => rejected((r) => {
    r.splice(resultIndex(r, AgentOps.incident), 1);
    return r;
  }, /has no result/));
  it("rejects a repeated tool_use id", () => rejected((r) => {
    const i = resultIndex(r, AgentOps.incident) - 1;
    r.splice(i + 2, 0, r[i]);
    return r;
  }, /repeats tool_use id/));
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
  it("jit-summon: an unplanned summon needs a gap reconnaissance for its unit", () => {
    const f = writeSession({ omit: ["gapRecon"] });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, harnessRecords(f))]);
    expect(step(json, "jit-summon").reason).toMatch(/has no gap reconnaissance for unit u1/);
  });
  const planned = (summon: Entry, session: Parameters<typeof writeSession>[0] = { omit: ["unplanned"] }) =>
    withLog((r) => r, { summon: { result: summon } }, session).json;
  const base = (f?: Partial<Entry>) => ({
    summoned: [{ id: "skill-a" }], digest: { state: CampaignStates.executing }, arbor: { publicationState: "unavailable", note: "n" }, ...f,
  });
  it("jit-summon: a session-log summon must name this session root", () => {
    expect(step(planned(base()), "jit-summon").reason).toMatch(/does not name this session root/);
    expect(step(planned(base({ sessionRoot: tmpdir() })), "jit-summon").reason).toMatch(/does not name this session root/);
  });
  it("jit-summon: a session-log summon of a skill outside the manifest is MISSING", () => {
    const f = writeSession({ omit: ["unplanned"] });
    const records = harnessRecords(f, { summon: { result: { summoned: [{ id: "skill-x" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root } } });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, records)]);
    expect(step(json, "jit-summon").reason).toMatch(/materialized skill-x, not all in the approved manifest/);
  });
  it("jit-summon: a session-log summon needs a work unit handed out before it", () => {
    const f = writeSession({ omit: ["unplanned", "next1"] });
    const records = harnessRecords(f, { summon: { result: { summoned: [{ id: "skill-a" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root } } });
    const { json } = runJson([f.root, "--harness-log", writeLog(f, records)]);
    expect(step(json, "jit-summon").reason).toMatch(/has no work unit handed out before it/);
  });

  it("recover-reopen: the trace alone does not say RECOVER or REOPEN", () => {
    expect(step(runJson([writeSession().root]).json, "recover-reopen").reason).toMatch(/does not say RECOVER or REOPEN/);
  });
  it("recover-reopen: the decision must be RECOVER or REOPEN, consistent with its unit and inside the charter bound", () => {
    const reason = (report: Entry) => step(withLog((r) => r, { report }).json, "recover-reopen").reason;
    expect(reason({ decision: CampaignDecisions.convergence, unit: { id: "u1", state: WorkUnitStates.needsHuman } })).toMatch(/not RECOVER or REOPEN/);
    expect(reason({ decision: CampaignDecisions.recover, unit: { id: "u1", state: WorkUnitStates.reopened, recoverCount: 1 } })).toMatch(/not u1 in state recovering/);
    expect(reason({ decision: CampaignDecisions.reopen, unit: { id: "u1", state: WorkUnitStates.reopened, reopenCount: 2 } })).toMatch(/reopenCount=2 outside 1\.\.1/);
    expect(reason({ unit: { id: "u1" } })).toMatch(/decided undefined/);
  });

  it("lenses: every recon gap and candidate, every manifest entry, and an execution disclosure are required", () => {
    const noGraph = { schema: CAMPAIGN_SCHEMA_IDS.recon, gaps: [{ gapIndex: 0, ...gapLenses(), candidates: [{ id: "skill-a", ...lenses(), graph: undefined }] }] };
    expect(step(withLog((r) => r, {}, { recon: noGraph }).json, "lenses").reason).toMatch(/candidate 0 has no graph lens/);
    const noHH = { schema: CAMPAIGN_SCHEMA_IDS.charter, charter, manifest: { entries: [{ id: "skill-a", gap: "g", ...lenses(), arbor: { status: "absent-unavailable" } }] } };
    expect(step(withLog((r) => r, {}, { charter: noHH }).json, "lenses").reason).toMatch(/manifest entry 0 arbor lens has no hellHeaven status/);
    const f = writeSession();
    const records = harnessRecords(f, { summon: { result: { summoned: [{ id: "skill-c" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root } } });
    expect(step(runJson([f.root, "--harness-log", writeLog(f, records)]).json, "lenses").reason).toMatch(/carries its Arbor lens disclosure/);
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
  const logRejected = (content: (r: Entry[]) => string, why: RegExp, env: Record<string, string> = {}) => {
    const f = writeSession();
    const { status, json } = runJson([f.root, "--harness-log", writeLog(f, content(harnessRecords(f)))], env);
    expect(json.harnessError).toMatch(why);
    expect(status).toBe(1);
  };
  const lines = (r: Entry[]) => r.map((x) => JSON.stringify(x));
  it("rejects a null record, a non-object record, a blank line and a missing final newline", () => {
    logRejected((r) => `${[...lines(r).slice(0, 3), "null", ...lines(r).slice(3)].join("\n")}\n`, /is not a session-log record/);
    logRejected((r) => `${[...lines(r).slice(0, 3), "[1,2]", ...lines(r).slice(3)].join("\n")}\n`, /is not a session-log record/);
    logRejected((r) => `${[...lines(r).slice(0, 3), "", ...lines(r).slice(3)].join("\n")}\n`, /is blank/);
    logRejected((r) => `${[...lines(r).slice(0, 3), "{not json", ...lines(r).slice(3)].join("\n")}\n`, /is not JSON/);
    logRejected((r) => lines(r).join("\n"), /has no final newline/);
  });
  it("rejects deep nesting, an over-long line and an oversized log", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = { d: deep };
    logRejected((r) => `${[...lines(r), JSON.stringify({ type: "progress", deep })].join("\n")}\n`, /nests deeper than 64/);
    logRejected((r) => `${lines(r).join("\n")}\n`, /is longer than 300 bytes/, { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ lineBytes: 300 }) });
    logRejected((r) => `${lines(r).join("\n")}\n`, /is larger than 1000 bytes/, { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ logBytes: 1000 }) });
  });
  it("ignores a test limit that would raise a bound", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = { d: deep };
    const f = writeSession();
    const log = writeLog(f, `${[...lines(harnessRecords(f)), JSON.stringify({ type: "progress", deep })].join("\n")}\n`);
    expect(runJson([f.root, "--harness-log", log], { PROOF_CHECK_TEST_LIMITS: JSON.stringify({ depth: 1000 }) }).json.harnessError).toMatch(/nests deeper than 64/);
  });
  it("rejects a symlinked or non-.jsonl session log", () => {
    const f = writeSession();
    const real = writeLog(f, harnessRecords(f));
    const link = join(f.parent, "link.jsonl");
    symlinkSync(real, link);
    expect(runJson([f.root, "--harness-log", link]).json.harnessError).toMatch(/is a symlink/);
    const txt = writeLog(f, harnessRecords(f), "log.txt");
    expect(runJson([f.root, "--harness-log", txt]).json.harnessError).toMatch(/is not a \.jsonl session log/);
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
