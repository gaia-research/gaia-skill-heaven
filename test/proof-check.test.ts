// scripts/proof-check.mjs (U9, #126): the §8 proof checker reads a run back and
// never fills in a step. Every trace here is synthetic, built through the real
// campaign engine and written the way the store writes it (trace.jsonl plus the
// sibling evidence.jsonl), so `skill-zero --campaign-verify` accepts it.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CampaignStates,
  DecisionActions,
  EngineOps,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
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

const recon: CampaignRecon = { schema: CAMPAIGN_SCHEMA_IDS.recon, findings: ["gap: retrieval index lag"], citations: ["cit:1"] };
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

/** The whole §8 sequence; `omit` drops events by key, `replace` swaps one. */
function events(opts: { omit?: string[]; replace?: Record<string, Ev>; extra?: Ev[] } = {}): Ev[] {
  const order = ["open", "recon", "propose", "approve", "next1", "unplanned", "fail", "incident", "answer", "next2"] as const;
  const out: Ev[] = [];
  for (const k of order) {
    if (opts.omit?.includes(k)) continue;
    out.push(opts.replace?.[k] ?? ev[k]);
  }
  return [...out, ...(opts.extra ?? [])];
}

type Fixture = { root: string; campaignDir: string; tracePath: string; entries: Record<string, unknown>[] };

/** A disposable session root with campaign/trace.jsonl + evidence.jsonl, and lens artifacts. */
function writeSession(list: Ev[], opts: { artifacts?: boolean } = {}): Fixture {
  const parent = mkdtempSync(join(tmpdir(), "proof-check-test-"));
  dirs.push(parent);
  const root = join(parent, "skill-summon-session-fixture");
  const campaignDir = join(root, "campaign");
  mkdirSync(campaignDir, { recursive: true });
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
  if (opts.artifacts !== false) {
    const lenses = {
      retrieval: { score: 1, margin: 0.5, matchKind: "ranked" },
      lane: { status: "present", invocation: "model", lane: "model-led", convergenceOnly: false },
      installability: { status: "absent-unknown", state: "unknown" },
      arbor: { status: "absent-unavailable", hellHeaven: { status: "absent-unavailable" } },
      graph: { status: "absent-not-published" },
      freshness: { status: "present" },
    };
    writeFileSync(join(campaignDir, "recon.json"), JSON.stringify({ schema: CAMPAIGN_SCHEMA_IDS.recon, gaps: [{ gapIndex: 0, candidates: [{ id: "skill-a", ...lenses }] }] }));
    writeFileSync(join(campaignDir, "charter.json"), JSON.stringify({
      schema: CAMPAIGN_SCHEMA_IDS.charter,
      charter,
      manifest: { entries: [{ id: "skill-a", ...lenses }, { id: "skill-b", ...lenses }] },
    }));
    writeFileSync(join(campaignDir, "units.json"), JSON.stringify({ units: [{ id: "u1", state: "recovering", recoverCount: 1, reopenCount: 0 }] }));
  }
  return { root, campaignDir, tracePath, entries: replayed.trace as unknown as Record<string, unknown>[] };
}

const seqOf = (f: Fixture, pred: (e: Record<string, unknown>) => boolean) => f.entries.findIndex(pred);

/** A Claude Code session log, in the shape 2.1.330 writes: tool_use / tool_result pairs, compact_boundary, hook attachments. */
function writeHarnessLog(f: Fixture, opts: { plannedSummon?: boolean; tamper?: boolean } = {}): string {
  const lines: unknown[] = [];
  let n = 0;
  const tool = (name: string, input: unknown, result: unknown) => {
    const id = `toolu_${++n}`;
    lines.push({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `mcp__plugin_skill-heaven_skill-summon__${name}`, input }] } });
    lines.push({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: JSON.stringify(result) }] }] } });
  };
  const prompt = (text: string) => lines.push({ type: "user", message: { content: text } });
  const entry = (pred: (e: Record<string, unknown>) => boolean) => {
    const e = f.entries[seqOf(f, pred)]!;
    return opts.tamper && e.trigger === OperatorVerbs.decide ? { ...e, workUnit: "forged" } : e;
  };
  prompt("/skill-ultra close the retrieval-lag issue");
  tool("campaign", { op: AgentOps.open }, { ok: true, entry: entry((e) => e.trigger === AgentOps.open) });
  prompt("/skill-ultra decide");
  tool("campaign", { op: OperatorVerbs.decide }, { ok: true, entry: entry((e) => e.trigger === OperatorVerbs.decide && e.accepted === true) });
  lines.push({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual" } });
  lines.push({ type: "attachment", attachment: { type: "hook_success", hookName: "SessionStart:compact" } });
  lines.push({ type: "attachment", attachment: { type: "hook_additional_context", hookName: "SessionStart", content: ["[Campaign] state=EXECUTING", "", "[Campaign queue] This conversation was just compacted."] } });
  prompt("Continue.");
  tool("campaign", { op: AgentOps.next }, { ok: true, op: AgentOps.next, unit: { id: "u1" } });
  if (opts.plannedSummon) {
    tool("summon", { query: "retrieval index refresh" }, { summoned: [{ id: "skill-a" }], digest: { state: CampaignStates.executing }, sessionRoot: f.root });
  }
  lines.push({ type: "attachment", attachment: { type: "hook_success", hookName: "SessionStart:resume" } });
  prompt("Continue.");
  if (seqOf(f, (e) => e.trigger === EngineOps.verify) >= 0) {
    tool("campaign", { op: AgentOps.report, workUnit: "u1", outcome: "fail" }, { ok: true, decision: "RECOVER", entry: entry((e) => e.trigger === EngineOps.verify) });
  }
  tool("campaign", { op: AgentOps.next }, { ok: true, op: AgentOps.next, unit: { id: "u2" } });
  const path = join(f.root, "..", "harness-session.jsonl");
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

function run(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
function runJson(args: string[]) {
  const r = run([...args, "--json"]);
  return { status: r.status, json: JSON.parse(r.out) as { verdict: string; exitCode: number; notTheProof: { seq: number; reasons: string[] }[]; steps: { id: string; status: string; seq: number | null; reason?: string; evidence: string[] }[] } };
}
const step = (j: ReturnType<typeof runJson>["json"], id: string) => j.steps.find((s) => s.id === id)!;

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

describe("proof-check.mjs", () => {
  it("prints the satisfying entry for every §8 step of a complete synthetic run and exits 0", () => {
    const f = writeSession(events());
    const log = writeHarnessLog(f);
    const { status, json } = runJson([f.root, "--harness-log", log]);
    expect(json.steps.filter((s) => s.status !== "ok")).toEqual([]);
    expect(json.steps.map((s) => s.id)).toEqual([
      "invoke", "recon", "manifest", "decisions", "envelope", "jit-summon", "recover-reopen",
      "incident", "answer", "resume-queue", "compaction", "resume", "lenses",
    ]);
    expect(status).toBe(0);
    expect(json.notTheProof).toEqual([]);
    expect(step(json, "invoke").seq).toBe(seqOf(f, (e) => e.trigger === AgentOps.open));
    expect(step(json, "decisions").seq).toBe(seqOf(f, (e) => e.trigger === OperatorVerbs.decide));
    expect(step(json, "jit-summon").seq).toBe(seqOf(f, (e) => e.trigger === AgentOps.summon));
    expect(step(json, "recover-reopen").evidence.join(" ")).toContain("decision RECOVER");
    expect(step(json, "resume-queue").seq).toBe(f.entries.length - 1);
    // after the compaction, the first campaign call was next, pinned to its trace entry
    expect(step(json, "compaction").evidence.join(" ")).toContain("first campaign call after it: op next");
    expect(step(json, "compaction").evidence.join(" ")).toContain("queue note injected: yes");
    expect(step(json, "lenses").evidence.join(" ")).toContain("arbor absent-unavailable");

    const text = run([f.root, "--harness-log", log]).out;
    expect(text).not.toContain("MISSING");
    expect(text).toContain("explain:");
    expect(text).toMatch(/Verdict: every §8 step has its entry \(13 of 13\)/);
  });

  it("prints MISSING for the one step a synthetic trace lacks and exits 1", () => {
    const f = writeSession(events({ omit: ["fail"] }));
    const log = writeHarnessLog(f, { plannedSummon: true });
    const { status, json } = runJson([f.root, "--harness-log", log]);
    expect(status).toBe(1);
    expect(json.steps.filter((s) => s.status === "MISSING").map((s) => s.id)).toEqual(["recover-reopen"]);
    const text = run([f.root, "--harness-log", log]).out;
    expect(text).toMatch(/recover-reopen: a failure produces an explained recover or reopen\n\s+MISSING: /);
    expect(text).toContain("INCOMPLETE (1 of 13 §8 steps MISSING)");
  });

  it("rejects a run whose approval came from a multiplexed operator entry, even with the opt-in", () => {
    const f = writeSession(events({ replace: { approve: { ...ev.approve, multiplexed: true, optIn: true } } }));
    const { status, json } = runJson([f.root]);
    expect(status).toBe(2);
    expect(json.verdict).toMatch(/^NOT THE PROOF/);
    const seq = seqOf(f, (e) => e.trigger === OperatorVerbs.decide);
    expect(json.notTheProof).toEqual([expect.objectContaining({ seq, reasons: ["multiplexed: true", "optIn: true"] })]);
    expect(step(json, "decisions").status).toBe("MISSING");
    const text = run([f.root]).out;
    expect(text).toContain("NOT THE PROOF");
    expect(text).toContain(`seq ${seq} decide (accepted=true): multiplexed: true, optIn: true`);
  });

  it("rejects a run with a refused multiplexed operator entry even when a later approval is clean", () => {
    const refused = { ...ev.approve, multiplexed: true, optIn: false };
    const f = writeSession(events({ replace: { approve: refused }, extra: [] }).flatMap((e) => (e === refused ? [refused, ev.approve] : [e])));
    const { status, json } = runJson([f.root]);
    expect(status).toBe(2);
    expect(json.notTheProof).toEqual([expect.objectContaining({ reasons: ["multiplexed: true"] })]);
    expect(step(json, "decisions").status).toBe("ok");
  });

  it("rejects an operator entry with no terminal provenance", () => {
    const bare = { channel: "operator", op: OperatorVerbs.decide, action: DecisionActions.approve, charterRevision: 1 };
    const f = writeSession(events({ replace: { approve: bare } }));
    const { status, json } = runJson([f.root]);
    expect(status).toBe(2);
    expect(json.notTheProof[0]!.reasons).toContain("no mcp-elicitation terminal provenance");
  });

  it("reports compaction and resume as MISSING without a harness log, and reads a planned summon only from one", () => {
    const f = writeSession(events({ omit: ["unplanned"] }));
    const { status, json } = runJson([f.root]);
    expect(status).toBe(1);
    expect(json.steps.filter((s) => s.status === "MISSING").map((s) => s.id)).toEqual(["jit-summon", "compaction", "resume"]);
    expect(step(json, "compaction").reason).toContain("pass --harness-log");

    const log = writeHarnessLog(f, { plannedSummon: true });
    const withLog = runJson([f.root, "--harness-log", log]);
    expect(withLog.status).toBe(0);
    expect(step(withLog.json, "jit-summon").evidence.join(" ")).toContain("skill-a (in the approved manifest)");
    expect(step(withLog.json, "jit-summon").evidence.join(" ")).toContain("not a trace entry");
  });

  it("does not count a person's own /summon as the model-led summon", () => {
    const f = writeSession(events({ omit: ["unplanned"] }));
    const log = writeHarnessLog(f, { plannedSummon: true });
    const lines = readFileSync(log, "utf8").trimEnd().split("\n");
    const at = lines.findIndex((l) => l.includes("skill-summon__summon"));
    lines.splice(at, 0, JSON.stringify({ type: "user", message: { content: "<command-name>/summon</command-name> retrieval" } }));
    writeFileSync(log, `${lines.join("\n")}\n`);
    expect(step(runJson([f.root, "--harness-log", log]).json, "jit-summon").status).toBe("MISSING");
  });

  it("refuses a harness log whose campaign results do not match the trace", () => {
    const f = writeSession(events());
    const log = writeHarnessLog(f, { tamper: true });
    const { status, json } = runJson([f.root, "--harness-log", log]);
    expect(status).toBe(1);
    expect(step(json, "compaction").reason).toMatch(/harness log not usable: it does not match this trace/);
  });

  it("stops at a trace that does not verify", () => {
    const f = writeSession(events());
    const lines = readFileSync(f.tracePath, "utf8").trimEnd().split("\n");
    const forged = JSON.parse(lines[3]!);
    forged.entry.to = CampaignStates.completed;
    lines[3] = JSON.stringify(forged);
    writeFileSync(f.tracePath, `${lines.join("\n")}\n`);
    const r = run([f.root]);
    expect(r.status).toBe(2);
    expect(r.out).toContain("INVALID: the trace does not verify");
    expect(r.out).not.toContain("§8 steps");
  });

  it("never writes: the session root and harness log are byte- and metadata-identical after a check", async () => {
    const f = writeSession(events());
    const log = writeHarnessLog(f);
    const parent = join(f.root, "..");
    const before = snapshot(parent);
    await new Promise((r) => setTimeout(r, 25)); // a rewrite would move mtime/ctime
    expect(run([f.root, "--harness-log", log]).status).toBe(0);
    expect(run([f.tracePath]).status).toBe(1); // the trace path alone: no harness log, so compaction and resume are MISSING
    expect(run([f.campaignDir, "--json"]).status).toBe(1);
    expect(snapshot(parent)).toEqual(before);
  });

  it("has no runtime dependency outside Node built-ins and the repo's own vocabulary and CLI", () => {
    const src = readFileSync(SCRIPT, "utf8");
    const imports = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imports.every((s) => s!.startsWith("node:"))).toBe(true);
    expect(src).toContain("packages\", \"core\", \"src\", \"campaign\", \"vocabulary.ts\"");
    expect(src).not.toMatch(/writeFile|appendFile|rmSync|unlink|rename|mkdir/);
  });
});
