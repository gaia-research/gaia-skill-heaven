#!/usr/bin/env node
// proof-check.mjs: read a Skill Ultra proof run back against plan §8 (#126, U9).
//
// usage:
//   node scripts/proof-check.mjs <session-root | campaign-dir | trace.jsonl>
//        [--harness-log <session.jsonl>]... [--json]
//
// What it does, in order:
//   1. Folds the campaign trace through the U0b CLI: `skill-zero --campaign-verify`
//      (replay against the sibling evidence.jsonl) and `--campaign-explain`.
//      A trace that does not verify is not read any further.
//   2. Flags every operator entry that did not come from a non-multiplexed terminal:
//      `multiplexed: true`, `optIn: true`, or no MCP-elicitation provenance. Any such
//      entry means the run is NOT THE PROOF, whatever else it shows.
//   3. Prints, for each §8 step, the trace entry that satisfies it, or MISSING.
//      Compaction and resume are not written to the campaign trace, so those two
//      steps need the harness session log (--harness-log); a summon of a skill that
//      is in the approved manifest is not written to the trace either (U5), so that
//      step reads the harness log when the trace has no unplanned summon.
//
// It never writes: every file is opened for reading only, and the trace bytes are
// compared before and after the fold. It never fills in a step: a step with no
// entry prints MISSING with the reason. It has no runtime dependencies; state and
// verb names come from packages/core/src/campaign/vocabulary.ts (Node >= 22.18
// strips the types on import).
//
// Exit codes: 0 every step has its entry; 1 at least one step is MISSING;
// 2 the input is invalid, the trace does not verify, or the run is NOT THE PROOF.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_ZERO = join(REPO, "packages", "core", "bin", "skill-zero.mjs");
const VOCABULARY = join(REPO, "packages", "core", "src", "campaign", "vocabulary.ts");

/** @typedef {import("../packages/core/src/campaign/types.js").CampaignTraceEntry} Entry */
/** @typedef {{ pos: number, file: string, line: number, ts: string | null }} Where */
/** @typedef {Where & { kind: "compact" | "resume", trigger?: string | null }} Marker */
/** @typedef {Where & { isError: boolean, parsed: any }} ToolResult */
/** @typedef {Where & { id: string, tool: "campaign" | "summon", op: string | null, result: ToolResult | null, seq: number | null }} Call */
/** @typedef {Where & { summonCommand: boolean }} Prompt */
/** @typedef {Where & { hook: string }} HookRun */
/** @typedef {{ files: string[], markers: Marker[], calls: Call[], prompts: Prompt[], hookRuns: HookRun[], unreadable: number, pinned: number }} Harness */
/** @typedef {{ status: "ok" | "MISSING", seq: number | null, entry: Entry | null, evidence: string[], reason?: string }} StepResult */
/** @typedef {Record<string, Record<string, number>>} LensTally */

/** @type {typeof import("../packages/core/src/campaign/vocabulary.js")} */
let V;
try {
  V = await import(pathToFileURL(VOCABULARY).href);
} catch (error) {
  process.stderr.write(
    `proof-check: cannot load the campaign vocabulary (${error instanceof Error ? error.message : String(error)}); ` +
      "Node >= 22.18 is needed (it strips TypeScript types on import)\n",
  );
  process.exit(2);
}
const S = V.CampaignStates;
const A = V.AgentOps;
const O = V.OperatorVerbs;
const E = V.EngineOps;
/** A signal name, checked against the vocabulary so a typo here fails loudly. */
const sig = (/** @type {string} */ name) => {
  if (!(/** @type {readonly string[]} */ (V.CAMPAIGN_SIGNALS)).includes(name)) throw new Error(`proof-check: unknown campaign signal ${name}`);
  return name;
};
const SIG = Object.freeze({
  openRequest: sig("open-request"),
  reconComplete: sig("recon-complete"),
  proposal: sig("proposal"),
  decision: sig("decision"),
  amendment: sig("amendment"),
  workReady: sig("work-ready"),
  incidentReported: sig("incident-reported"),
  behavioralFailure: sig("behavioral-failure"),
  answer: V.CampaignSignals.answer,
  unplanned: V.CampaignSignals.unplanned,
});

/** Lens fields of a recon card or manifest entry (core/src/campaign/manifest.ts). */
/** @type {readonly string[]} */
const LENS_KEYS = Object.freeze(["retrieval", "lane", "installability", "arbor", "hellHeaven", "graph", "freshness"]);
/** Tool names as Claude Code logs them: `mcp__<server>__<tool>`, plugin servers as `mcp__plugin_<plugin>_<server>__<tool>`. */
const CAMPAIGN_TOOL = /(?:^|_)skill-summon__campaign$/;
const SUMMON_TOOL = /(?:^|_)skill-summon__summon$/;
const SUMMON_COMMAND = "<command-name>/summon</command-name>";
const QUEUE_NOTE_PREFIX = "[Campaign queue]";

// ---------- small helpers ----------

const HOME = homedir();
const shown = (/** @type {string} */ p) => (HOME && (p === HOME || p.startsWith(`${HOME}/`)) ? `~${p.slice(HOME.length)}` : p);
/** @type {(v: unknown) => v is Record<string, any>} */
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** @param {any} a @param {any} b @returns {boolean} */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}
/** @param {string} path @returns {any} */
function readJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}
/** @param {string} p @returns {string | null} */
function realOrNull(p) {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

// ---------- arguments ----------

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ target: string | undefined, harnessLogs: string[], json: boolean, help: boolean }} */
  const out = { target: undefined, harnessLogs: [], json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--harness-log") {
      const v = argv[++i];
      if (v === undefined) throw new Error("--harness-log needs a path");
      out.harnessLogs.push(v);
    } else if (a === "--json") out.json = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a.startsWith("--")) throw new Error(`unknown flag ${a}`);
    else if (out.target === undefined) out.target = a;
    else throw new Error(`unexpected argument ${a}`);
  }
  if (!out.help && out.target === undefined) throw new Error("give a session root, a campaign directory or a trace.jsonl");
  return out;
}

/** Session root, campaign dir or trace file -> the three paths (some may be null). */
/** @param {string} target */
function locate(target) {
  const abs = resolve(target);
  if (!existsSync(abs)) throw new Error(`not found: ${shown(abs)}`);
  /** @type {string} */
  let tracePath;
  if (statSync(abs).isFile()) tracePath = abs;
  else if (existsSync(join(abs, "campaign", "trace.jsonl"))) tracePath = join(abs, "campaign", "trace.jsonl");
  else if (existsSync(join(abs, "trace.jsonl"))) tracePath = join(abs, "trace.jsonl");
  else throw new Error(`no campaign trace under ${shown(abs)} (looked for campaign/trace.jsonl and trace.jsonl)`);
  const campaignDir = dirname(tracePath);
  const sessionRoot = basename(campaignDir) === "campaign" ? dirname(campaignDir) : null;
  return { tracePath, campaignDir, sessionRoot };
}

// ---------- fold through the U0b CLI ----------

/** @param {string} flag @param {string} tracePath */
function runSkillZero(flag, tracePath) {
  const r = spawnSync(process.execPath, [SKILL_ZERO, flag, tracePath], { cwd: REPO, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: (r.stderr ?? "").trim() };
}

/**
 * @param {string} tracePath
 * @returns {{ valid: false, error: string } | { valid: true, state: string, schema: string, entries: Entry[], explanations: Map<number, string> }}
 */
function fold(tracePath) {
  const before = readFileSync(tracePath);
  const verify = runSkillZero("--campaign-verify", tracePath);
  const explain = verify.status === 0 ? runSkillZero("--campaign-explain", tracePath) : null;
  const after = readFileSync(tracePath);
  if (!before.equals(after)) return { valid: false, error: "the trace changed while it was being checked" };
  if (verify.status !== 0) {
    return { valid: false, error: verify.stderr || `--campaign-verify exited ${verify.status}` };
  }
  /** @type {any} */
  let summary;
  try {
    summary = JSON.parse(verify.stdout);
  } catch {
    return { valid: false, error: "--campaign-verify printed no JSON summary" };
  }
  if (!explain || explain.status !== 0) {
    return { valid: false, error: explain?.stderr || "--campaign-explain failed" };
  }
  /** @type {Map<number, string>} */
  const explanations = new Map();
  for (const line of explain.stdout.split("\n")) {
    const m = /^\[(\d+)\] (.*)$/.exec(line);
    if (m) explanations.set(Number(m[1]), m[2]);
  }
  const text = before.toString("utf8");
  const entries = text.length === 0 ? [] : text.replace(/\r?\n$/, "").split("\n").map((l) => /** @type {Entry} */ (JSON.parse(l).entry));
  if (summary.valid !== true || summary.traceLength !== entries.length) {
    return { valid: false, error: "--campaign-verify summary does not match the trace length" };
  }
  return { valid: true, state: summary.state, schema: summary.schema, entries, explanations };
}

// ---------- operator provenance ----------

/** @param {Entry} e */
function proofGradeOperator(e) {
  return (
    e.channel === "operator" &&
    e.operatorChannel === V.OPERATOR_CHANNEL_MCP_ELICITATION &&
    e.attribution === V.OPERATOR_ATTRIBUTION &&
    e.multiplexed === false &&
    e.optIn === false
  );
}

/** @param {Entry[]} entries */
function notTheProof(entries) {
  /** @type {{ seq: number, trigger: string, accepted: boolean, reasons: string[] }[]} */
  const flags = [];
  for (const e of entries) {
    if (e.channel !== "operator") continue;
    /** @type {string[]} */
    const reasons = [];
    if (e.multiplexed === true) reasons.push("multiplexed: true");
    if (e.optIn === true) reasons.push("optIn: true");
    if (e.operatorChannel !== V.OPERATOR_CHANNEL_MCP_ELICITATION || e.attribution !== V.OPERATOR_ATTRIBUTION) {
      reasons.push("no mcp-elicitation terminal provenance");
    }
    if (reasons.length === 0 && (e.multiplexed !== false || e.optIn !== false)) {
      reasons.push("multiplexed/optIn not recorded");
    }
    if (reasons.length > 0) flags.push({ seq: e.seq, trigger: e.trigger, accepted: e.accepted, reasons });
  }
  return flags;
}

// ---------- harness session log (Claude Code JSONL) ----------

/** @param {unknown} content @returns {string | null} */
function textOfToolResult(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const first = content.find((b) => isObj(b) && b.type === "text" && typeof b.text === "string");
    return first ? first.text : null;
  }
  return null;
}
/** @param {unknown} content @returns {string} */
function promptText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.filter((b) => isObj(b) && b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
  }
  return "";
}

/** Structural read of the harness log: markers, campaign/summon calls and their results. Never keeps message text. */
/** @param {string[]} files @returns {Harness} */
export function readHarness(files) {
  /** @type {Marker[]} */
  const markers = [];
  /** @type {Call[]} */
  const calls = [];
  /** @type {Map<string, ToolResult>} */
  const results = new Map();
  /** @type {Prompt[]} */
  const prompts = [];
  /** @type {HookRun[]} */
  const hookRuns = [];
  let pos = 0;
  let unreadable = 0;
  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    const lines = raw.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      if (lineText.trim() === "") continue;
      /** @type {any} */
      let e;
      try {
        e = JSON.parse(lineText);
      } catch {
        unreadable++;
        continue;
      }
      pos++;
      const where = { pos, file: shown(file), line: i + 1, ts: typeof e.timestamp === "string" ? e.timestamp : null };
      if (e.type === "system" && e.subtype === "compact_boundary") {
        markers.push({ ...where, kind: "compact", trigger: e.compactMetadata?.trigger ?? null });
      } else if (e.type === "attachment" && isObj(e.attachment)) {
        const a = e.attachment;
        if (a.type === "hook_success" && a.hookName === "SessionStart:resume") markers.push({ ...where, kind: "resume" });
        if (a.type === "hook_success" && typeof a.hookName === "string" && a.hookName.startsWith("SessionStart:")) {
          hookRuns.push({ ...where, hook: a.hookName });
        }
        if (a.type === "hook_additional_context") {
          /** @type {unknown[]} */
          const lines2 = Array.isArray(a.content) ? a.content : typeof a.content === "string" ? a.content.split("\n") : [];
          if (lines2.some((l) => typeof l === "string" && l.split("\n").some((/** @type {string} */ x) => x.startsWith(QUEUE_NOTE_PREFIX)))) {
            hookRuns.push({ ...where, hook: "queue-note" });
          }
        }
      } else if (e.type === "assistant" && Array.isArray(e.message?.content)) {
        for (const b of e.message.content) {
          if (!isObj(b) || b.type !== "tool_use" || typeof b.name !== "string") continue;
          const tool = CAMPAIGN_TOOL.test(b.name) ? "campaign" : SUMMON_TOOL.test(b.name) ? "summon" : null;
          if (tool) {
            calls.push({ ...where, id: b.id, tool, op: isObj(b.input) && typeof b.input.op === "string" ? b.input.op : null, result: null, seq: null });
          }
        }
      } else if (e.type === "user" && e.message) {
        const c = e.message.content;
        const toolResults = Array.isArray(c) ? c.filter((b) => isObj(b) && b.type === "tool_result") : [];
        if (toolResults.length > 0) {
          for (const r of toolResults) {
            const t = textOfToolResult(r.content);
            /** @type {any} */
            let parsed = null;
            if (t !== null) {
              try {
                parsed = JSON.parse(t);
              } catch {
                parsed = null;
              }
            }
            results.set(r.tool_use_id, { ...where, isError: r.is_error === true, parsed });
          }
        } else {
          prompts.push({ ...where, summonCommand: promptText(c).includes(SUMMON_COMMAND) });
        }
      }
    }
  }
  for (const call of calls) call.result = results.get(call.id) ?? null;
  return { files: files.map(shown), markers, calls, prompts, hookRuns, unreadable, pinned: 0 };
}

/** Pin each campaign call to its trace seq; refuse a log whose entries disagree with the trace. */
/** @param {Harness} h @param {Entry[]} entries @returns {string[]} */
function pinHarness(h, entries) {
  /** @type {string[]} */
  const mismatches = [];
  /** @type {Set<number>} */
  const taken = new Set();
  let lastSeq = -1;
  for (const call of h.calls) {
    call.seq = null;
    if (call.tool !== "campaign" || !call.result?.parsed) continue;
    const res = call.result.parsed;
    if (isObj(res.entry) && Number.isInteger(res.entry.seq)) {
      const t = entries[res.entry.seq];
      if (!t || !deepEqual(t, res.entry)) {
        mismatches.push(`${call.file}:${call.line} returned seq ${res.entry.seq}, which is not that entry of this trace`);
        continue;
      }
      call.seq = res.entry.seq;
    } else if (call.op === A.next && res.ok === true && isObj(res.unit) && typeof res.unit.id === "string") {
      const t = entries.find(
        (e) => e.seq > lastSeq && !taken.has(e.seq) && e.trigger === A.next && e.accepted && e.workUnit === res.unit.id,
      );
      if (t) call.seq = t.seq;
    }
    if (call.seq !== null) {
      taken.add(call.seq);
      lastSeq = Math.max(lastSeq, call.seq);
    }
  }
  return mismatches;
}

/** @param {Harness} h @param {number} pos @returns {number} */
const lastPinnedBefore = (h, pos) =>
  h.calls.reduce((m, c) => (c.pos < pos && c.seq !== null ? Math.max(m, c.seq) : m), -1);
/** @param {Harness} h @param {number} pos @param {Entry[]} entries @returns {Call | null} */
const firstAcceptedAfter = (h, pos, entries) =>
  h.calls.find((c) => c.pos > pos && c.seq !== null && entries[c.seq]?.accepted === true) ?? null;
/** @param {Harness} h @param {number} pos @returns {Call | null} */
const firstCampaignCallAfter = (h, pos) => h.calls.find((c) => c.pos > pos && c.tool === "campaign") ?? null;

// ---------- lenses ----------

/** @param {unknown} value @param {LensTally} [tally] @param {string | null} [key] @returns {LensTally} */
function tallyLenses(value, tally = {}, key = null) {
  if (Array.isArray(value)) {
    for (const v of value) tallyLenses(v, tally, null);
    return tally;
  }
  if (!isObj(value)) return tally;
  if (key !== null && LENS_KEYS.includes(key) && typeof value.status === "string") {
    tally[key] ??= {};
    tally[key][value.status] = (tally[key][value.status] ?? 0) + 1;
  }
  for (const [k, v] of Object.entries(value)) tallyLenses(v, tally, k);
  return tally;
}
/** @param {LensTally} tally */
function absentText(tally) {
  /** @type {string[]} */
  const parts = [];
  for (const lens of LENS_KEYS) {
    for (const [status, n] of Object.entries(tally[lens] ?? {})) {
      if (status.startsWith("absent")) parts.push(`${lens} ${status} x${n}`);
    }
  }
  return parts.length > 0 ? parts.join(", ") : "no lens absent";
}

// ---------- the §8 steps ----------

export const STEPS = Object.freeze([
  ["invoke", "the person invokes /skill-ultra with a real goal"],
  ["recon", "reconnaissance precedes the proposal"],
  ["manifest", "a manifest and control strategy are shown"],
  ["decisions", "the person approves or edits in the decisions step"],
  ["envelope", "work runs inside the envelope"],
  ["jit-summon", "a real gap triggers a just-in-time model-led summon"],
  ["recover-reopen", "a failure produces an explained recover or reopen"],
  ["incident", "a real human decision produces a prepared incident"],
  ["answer", "the person answers a small batch"],
  ["resume-queue", "the campaign resumes without replanning"],
  ["compaction", "it survives the compaction the harness has been measured to survive"],
  ["resume", "it survives the resume the harness has been measured to survive"],
  ["lenses", "each stage says which lenses were absent"],
]);

/**
 * @param {{ entries: Entry[], harness: Harness | null, harnessError: string | null, campaignDir: string | null, sessionRoot: string | null }} ctx
 * @returns {({ id: string, title: string } & StepResult)[]}
 */
function evaluate(ctx) {
  const { entries, harness, harnessError, campaignDir, sessionRoot } = ctx;
  /** @type {Map<string, StepResult>} */
  const out = new Map();
  /** @param {string} id @param {Entry} e @param {string[]} [evidence] */
  const ok = (id, e, evidence = []) => out.set(id, { status: "ok", seq: e.seq, entry: e, evidence });
  /** @param {string} id @param {string} reason @param {string[]} [evidence] */
  const missing = (id, reason, evidence = []) => out.set(id, { status: "MISSING", seq: null, entry: null, reason, evidence });
  /** @param {number | null} seq @returns {(e: Entry) => boolean} */
  const after = (seq) => (e) => seq !== null && e.seq > seq;
  const acc = entries.filter((e) => e.accepted === true);

  // 3 manifest: the first accepted proposal (RECON -> DECISIONS).
  const propose = acc.find((e) => e.trigger === A.propose && e.signal === SIG.proposal && e.to === S.decisions) ?? null;
  // 2 recon: the last accepted reconnaissance before that proposal.
  const reconAll = acc.filter((e) => e.trigger === A.recon && e.signal === SIG.reconComplete && e.from === S.recon);
  const recon = propose ? reconAll.filter((e) => e.seq < propose.seq).at(-1) ?? null : reconAll[0] ?? null;
  // 1 invoke: the accepted open before the reconnaissance.
  const open = acc.find((e) => e.trigger === A.open && e.signal === SIG.openRequest && e.from === S.unarmed && e.to === S.recon) ?? null;

  if (open && (!recon || open.seq < recon.seq)) ok("invoke", open);
  else missing("invoke", "no accepted campaign open (UNARMED -> RECON) before the reconnaissance");

  if (recon && propose && open && recon.seq > open.seq) ok("recon", recon, [`proposal follows at seq ${propose.seq}`]);
  else if (!recon) missing("recon", "no accepted reconnaissance in RECON");
  else missing("recon", "no accepted proposal after the reconnaissance, so nothing shows it came first");

  if (propose && recon) ok("manifest", propose, [`skills in the proposed queue: ${propose.skills.length}`]);
  else missing("manifest", "no accepted proposal (RECON -> DECISIONS) citing a reconnaissance");

  // 4 decisions: the approval that starts execution, from a non-multiplexed terminal.
  const approvals = acc.filter((e) => e.trigger === O.decide && e.signal === SIG.decision && e.from === S.decisions && e.to === S.executing);
  const approve = approvals.find((e) => propose && e.seq > propose.seq && proofGradeOperator(e)) ?? null;
  const edits = acc.filter((e) => e.trigger === O.amend && e.signal === SIG.amendment && (!approve || e.seq < approve.seq));
  if (approve) {
    ok("decisions", approve, [
      `operator channel ${approve.operatorChannel}, multiplexed=${approve.multiplexed}, optIn=${approve.optIn}`,
      edits.length > 0 ? `edits before approval: seq ${edits.map((e) => e.seq).join(", ")}` : "approved without an edit",
    ]);
  } else if (approvals.length > 0) {
    missing("decisions", "an approval exists but not from a non-multiplexed terminal (see NOT THE PROOF)");
  } else missing("decisions", "no accepted operator decide (DECISIONS -> EXECUTING) after the proposal");
  const approved = approve ? approve.seq : null;

  // 5 envelope: the queue hands out a unit after the approval.
  const work = acc.find((e) => after(approved)(e) && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null) ?? null;
  if (work) ok("envelope", work, [`work unit ${work.workUnit}`]);
  else missing("envelope", "no accepted campaign next that returned a work unit after the approval");

  // 6 jit-summon: an unplanned summon is in the trace; a planned one only in the harness log.
  const unplanned = acc.find((e) => after(approved)(e) && e.trigger === A.summon && e.signal === SIG.unplanned) ?? null;
  if (unplanned) {
    ok("jit-summon", unplanned, [`unplanned model-led summon of ${unplanned.skills.join(", ")} (outside the manifest)`]);
  } else if (approved === null) {
    missing("jit-summon", "no approval, so no summon can be inside the campaign");
  } else if (!harness) {
    missing("jit-summon", "no unplanned summon in the trace; a summon of a manifest skill is not written to the trace (U5), so pass --harness-log");
  } else if (harnessError) {
    missing("jit-summon", `harness log not usable: ${harnessError}`);
  } else {
    const charter = campaignDir ? readJsonFile(join(campaignDir, "charter.json")) : null;
    const manifestIds = new Set((charter?.manifest?.entries ?? []).map((/** @type {any} */ m) => m?.id).filter((/** @type {unknown} */ x) => typeof x === "string"));
    const root = sessionRoot ? realOrNull(sessionRoot) : null;
    const found = harness.calls.find((c) => {
      if (c.tool !== "summon" || lastPinnedBefore(harness, c.pos) < approved) return false;
      const r = c.result;
      if (!r || r.isError || !isObj(r.parsed)) return false;
      const p = r.parsed;
      if (!Array.isArray(p.summoned) || p.summoned.length === 0) return false;
      if (p.digest?.state !== S.executing) return false;
      if (root && typeof p.sessionRoot === "string" && realOrNull(p.sessionRoot) !== root) return false;
      const prompt = harness.prompts.filter((q) => q.pos < c.pos).at(-1);
      return !(prompt && prompt.summonCommand);
    });
    if (found) {
      const seq = lastPinnedBefore(harness, found.pos);
      /** @type {string[]} */
      const ids = (found.result?.parsed?.summoned ?? []).map((/** @type {any} */ s) => s?.id).filter(Boolean);
      const where = ids.map((id) => `${id} (${manifestIds.size === 0 ? "manifest unread" : manifestIds.has(id) ? "in the approved manifest" : "not in the manifest"})`);
      out.set("jit-summon", {
        status: "ok",
        seq,
        entry: entries[seq],
        evidence: [
          `harness log ${found.file}:${found.line}: summon materialized ${where.join(", ")} while EXECUTING`,
          `not a trace entry: a planned summon is not written to the trace (U5); the seq shown is the last trace entry before it`,
        ],
      });
    } else {
      missing("jit-summon", "no unplanned summon in the trace and no agent summon in the harness log that materialized a skill while EXECUTING");
    }
  }

  // 7 recover-reopen: a verify failure that leaves the campaign where it was (bounds not exhausted).
  const failure = acc.find(
    (e) => after(approved)(e) && e.trigger === E.verify && e.channel === "engine" && e.signal === SIG.behavioralFailure && e.workUnit !== null && e.to === e.from,
  ) ?? null;
  if (failure) {
    const evidence = [];
    const reportCall = harness && !harnessError ? harness.calls.find((c) => c.seq === failure.seq) : null;
    const decision = reportCall?.result?.parsed?.decision;
    if (reportCall && typeof decision === "string") evidence.push(`decision ${decision} (campaign report result, ${reportCall.file}:${reportCall.line})`);
    const units = campaignDir ? readJsonFile(join(campaignDir, "units.json")) : null;
    const unit = Array.isArray(units?.units) ? units.units.find((/** @type {any} */ u) => u?.id === failure.workUnit) : null;
    if (unit) evidence.push(`units.json at the end of the run: ${failure.workUnit} recoverCount=${unit.recoverCount} reopenCount=${unit.reopenCount}`);
    if (evidence.length === 0) evidence.push("the trace does not name which of the two; the report result or units.json does");
    ok("recover-reopen", failure, evidence);
  } else {
    missing("recover-reopen", "no accepted verify failure on a work unit that stayed inside its recover/reopen bounds");
  }

  // 8 incident: a prepared packet the server accepted, which needs a person.
  const incident = acc.find(
    (e) => after(approved)(e) && e.trigger === A.incident && e.signal === SIG.incidentReported && e.to === S.convergence && e.personRequired === true,
  ) ?? null;
  if (incident) ok("incident", incident, [`skills named in the packet: ${incident.skills.join(", ") || "none"}`]);
  else missing("incident", "no accepted convergence incident (EXECUTING -> CONVERGENCE) that needs a person");

  // 9 answer: the person's answers, from a non-multiplexed terminal.
  const answers = incident
    ? acc.filter((e) => e.seq > incident.seq && e.trigger === O.answer && e.signal === SIG.answer && proofGradeOperator(e))
    : [];
  if (answers.length > 0) ok("answer", answers[0], [`answers in the trace: ${answers.length} (seq ${answers.map((e) => e.seq).join(", ")})`]);
  else missing("answer", "no accepted operator answer after the incident from a non-multiplexed terminal");

  // 10 resume-queue: after the answer that returns to EXECUTING, the queue continues on the same charter.
  const back = answers.find((e) => e.to === S.executing) ?? null;
  const resumed = back
    ? acc.find((e) => e.seq > back.seq && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null) ?? null
    : null;
  if (resumed && incident) {
    const replans = acc.filter(
      (e) => e.seq > incident.seq && e.seq < resumed.seq && (e.trigger === A.propose || e.trigger === O.amend || e.trigger === A.open),
    );
    if (replans.length === 0 && resumed.charterRevision === incident.charterRevision) {
      ok("resume-queue", resumed, [`same charter revision r${resumed.charterRevision}; no proposal or amendment since the incident`]);
    } else {
      missing("resume-queue", `the campaign was replanned between the incident and the next unit (seq ${replans.map((e) => e.seq).join(", ") || "charter revision changed"})`);
    }
  } else {
    missing("resume-queue", back ? "no accepted campaign next with a work unit after the answer" : "no answer returned the campaign to EXECUTING");
  }

  // 11, 12 compaction and resume: harness markers, then the trace continuing after them.
  for (const [id, kind, name] of [["compaction", "compact", "compact_boundary"], ["resume", "resume", "SessionStart:resume hook"]]) {
    if (!harness) {
      missing(id, `${kind === "compact" ? "compaction" : "a resume"} is not written to the campaign trace; pass --harness-log`);
      continue;
    }
    if (harnessError) {
      missing(id, `harness log not usable: ${harnessError}`);
      continue;
    }
    const ms = harness.markers.filter((m) => m.kind === kind);
    if (ms.length === 0) {
      missing(id, `no ${name} in the harness log${kind === "resume" ? " (the Console plugin's SessionStart hook records it)" : ""}`);
      continue;
    }
    if (approved === null) {
      missing(id, `${ms.length} ${name} marker(s), but no approval before any of them`);
      continue;
    }
    const hit = ms
      .map((m) => ({ m, before: lastPinnedBefore(harness, m.pos), next: firstAcceptedAfter(harness, m.pos, entries) }))
      .find((x) => x.before >= approved && x.next !== null && x.next.seq !== null);
    const nextSeq = hit?.next?.seq ?? null;
    if (!hit || nextSeq === null) {
      missing(id, `${ms.length} ${name} marker(s), none after the approval with an accepted campaign entry following it`);
      continue;
    }
    const first = firstCampaignCallAfter(harness, hit.m.pos);
    // The hook's entries sit next to the marker (a compact hook can be logged just before the boundary).
    const near = (/** @type {HookRun} */ r) => r.pos >= hit.m.pos - 3 && r.pos < (first?.pos ?? Infinity);
    const hook = harness.hookRuns.find((r) => near(r) && r.hook === `SessionStart:${kind}`);
    const note = harness.hookRuns.find((r) => near(r) && r.hook === "queue-note");
    out.set(id, {
      status: "ok",
      seq: nextSeq,
      entry: entries[nextSeq],
      evidence: [
        `${name} at ${hit.m.file}:${hit.m.line}${hit.m.trigger ? ` (${hit.m.trigger})` : ""}; last trace entry before it: seq ${hit.before}`,
        `first campaign call after it: op ${first?.op ?? "none"}${first?.seq !== null && first?.seq !== undefined ? ` (seq ${first.seq})` : ""}`,
        `Console SessionStart:${kind} hook ran: ${hook ? "yes" : "no"}; queue note injected: ${note ? "yes" : "no"}`,
      ],
    });
  }

  // 13 lenses: the recon and decisions stages each carry lens statuses.
  if (!campaignDir) {
    missing("lenses", "no campaign directory to read recon.json and charter.json from");
  } else {
    const reconArtifact = readJsonFile(join(campaignDir, "recon.json"));
    const charter = readJsonFile(join(campaignDir, "charter.json"));
    const reconTally = reconArtifact ? tallyLenses(reconArtifact) : null;
    const manifestTally = charter?.manifest ? tallyLenses(charter.manifest) : null;
    if (recon && propose && reconTally && manifestTally && Object.keys(reconTally).length > 0 && Object.keys(manifestTally).length > 0) {
      const evidence = [
        `recon stage (recon.json): ${absentText(reconTally)}`,
        `decisions stage (charter.json manifest, seq ${propose.seq}): ${absentText(manifestTally)}`,
      ];
      if (harness && !harnessError) {
        /** @type {LensTally} */
        const execTally = {};
        for (const c of harness.calls) {
          if (c.tool === "summon" && c.result?.parsed?.digest?.state === S.executing) tallyLenses(c.result.parsed, execTally);
        }
        if (Object.keys(execTally).length > 0) evidence.push(`execution stage (summon results in the harness log): ${absentText(execTally)}`);
      }
      ok("lenses", recon, evidence);
    } else {
      missing("lenses", "recon.json or the charter.json manifest is missing, unreadable or carries no lens status");
    }
  }
  return STEPS.map(([id, title]) => {
    const r = out.get(id);
    if (!r) throw new Error(`proof-check: step ${id} was not evaluated`);
    return { id, title, ...r };
  });
}

// ---------- main ----------

/** @param {any} r */
function render(r) {
  /** @type {string[]} */
  const lines = [];
  lines.push("proof-check: Skill Ultra proof run against plan §8 (#126)");
  lines.push(`trace: ${r.trace.path} (read only)`);
  if (!r.trace.valid) {
    lines.push(`INVALID: the trace does not verify: ${r.trace.error}`);
    lines.push("Verdict: NOT THE PROOF (no step is read from a trace that does not verify)");
    return lines.join("\n");
  }
  lines.push(`fold: skill-zero --campaign-verify valid, final state ${r.trace.state}, ${r.trace.length} entries; --campaign-explain read`);
  if (r.harness) {
    const h = r.harness;
    lines.push(
      `harness log: ${h.files.join(", ")}: ${h.markers.filter((/** @type {Marker} */ m) => m.kind === "compact").length} compact boundary, ` +
        `${h.markers.filter((/** @type {Marker} */ m) => m.kind === "resume").length} resume, ${h.calls} campaign/summon calls, ${h.pinned} pinned to trace entries` +
        (h.unreadable ? `, ${h.unreadable} unreadable line(s) skipped` : ""),
    );
    if (r.harnessError) lines.push(`harness log NOT USED: ${r.harnessError}`);
  } else {
    lines.push("harness log: none given (compaction and resume cannot be read without it)");
  }
  lines.push("");
  if (r.notTheProof.length > 0) {
    lines.push("NOT THE PROOF: operator entries that did not come from a non-multiplexed terminal:");
    for (const f of r.notTheProof) lines.push(`  seq ${f.seq} ${f.trigger} (accepted=${f.accepted}): ${f.reasons.join(", ")}`);
    lines.push("");
  }
  lines.push("§8 steps");
  r.steps.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
    const n = String(i + 1).padStart(2, " ");
    if (s.status === "ok") {
      const e = s.entry;
      lines.push(`${n} ${s.id}: ${s.title}`);
      lines.push(`     seq ${e.seq}: ${e.channel} ${e.trigger}, ${e.from} -> ${e.to}, ${e.decision} (${e.signal})${e.workUnit ? `, unit ${e.workUnit}` : ""}`);
      if (r.explanations[e.seq]) lines.push(`     explain: ${r.explanations[e.seq]}`);
      for (const ev of s.evidence) lines.push(`     ${ev}`);
    } else {
      lines.push(`${n} ${s.id}: ${s.title}`);
      lines.push(`     MISSING: ${s.reason}`);
    }
  });
  lines.push("");
  lines.push(`Verdict: ${r.verdict}`);
  return lines.join("\n");
}

/** @param {string} target @param {string[]} [harnessLogs] */
export function check(target, harnessLogs = []) {
  const { tracePath, campaignDir, sessionRoot } = locate(target);
  const folded = fold(tracePath);
  /** @type {any} */
  const result = {
    schema: "skill-heaven/proof-check/v1",
    trace: { path: shown(tracePath), valid: folded.valid },
    notTheProof: [],
    harness: null,
    harnessError: null,
    steps: [],
    explanations: {},
    verdict: "",
    exitCode: 2,
  };
  if (!folded.valid) {
    result.trace.error = folded.error;
    result.verdict = "NOT THE PROOF (the trace does not verify)";
    return result;
  }
  result.trace.state = folded.state;
  result.trace.length = folded.entries.length;
  result.explanations = Object.fromEntries(folded.explanations);
  result.notTheProof = notTheProof(folded.entries);

  /** @type {Harness | null} */
  let harness = null;
  /** @type {string | null} */
  let harnessError = null;
  if (harnessLogs.length > 0) {
    harness = readHarness(harnessLogs.map((p) => resolve(p)));
    const mismatches = pinHarness(harness, folded.entries);
    if (mismatches.length > 0) harnessError = `it does not match this trace (${mismatches[0]})`;
    harness.pinned = harness.calls.filter((c) => c.seq !== null && c.seq !== undefined).length;
  }
  result.harness = harness
    ? { files: harness.files, markers: harness.markers, calls: harness.calls.length, pinned: harness.pinned, unreadable: harness.unreadable }
    : null;
  result.harnessError = harnessError;
  result.steps = evaluate({ entries: folded.entries, harness, harnessError, campaignDir, sessionRoot });
  const missingCount = result.steps.filter((/** @type {StepResult} */ s) => s.status !== "ok").length;
  if (result.notTheProof.length > 0) {
    result.verdict = `NOT THE PROOF (${result.notTheProof.length} operator entr${result.notTheProof.length === 1 ? "y" : "ies"} not from a non-multiplexed terminal)`;
    result.exitCode = 2;
  } else if (missingCount > 0) {
    result.verdict = `INCOMPLETE (${missingCount} of ${STEPS.length} §8 steps MISSING)`;
    result.exitCode = 1;
  } else {
    result.verdict = `every §8 step has its entry (${STEPS.length} of ${STEPS.length})`;
    result.exitCode = 0;
  }
  return result;
}

function isMain() {
  return process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isMain()) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`proof-check: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(
      "usage: node scripts/proof-check.mjs <session-root | campaign-dir | trace.jsonl> [--harness-log <session.jsonl>]... [--json]\n",
    );
    process.exit(0);
  }
  let r;
  try {
    r = check(/** @type {string} */ (args.target), args.harnessLogs);
  } catch (error) {
    process.stderr.write(`proof-check: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
  process.stdout.write(`${args.json ? JSON.stringify(r, null, 2) : render(r)}\n`);
  process.exit(r.exitCode);
}
