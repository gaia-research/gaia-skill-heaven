#!/usr/bin/env node
// proof-check.mjs: read a Skill Ultra proof run back against plan §8 (#126, U9).
//
// usage:
//   node scripts/proof-check.mjs <session-root | campaign-dir | campaign/trace.jsonl>
//        [--harness-log <claude-session.jsonl>]... [--json]
//
// The checker fails closed. When evidence is malformed, ambiguous, duplicated,
// unjoinable or weaker than a step requires, the step is MISSING or the run is
// NOT THE PROOF; it is never a pass. MISSING is an acceptable outcome; a false
// pass is not.
//
//   1. The campaign trace is folded through the U0b CLI: `skill-zero
//      --campaign-verify` (replay against the sibling evidence.jsonl) and
//      `--campaign-explain`. A trace that does not verify is not read further.
//   2. A harness session log, when given, is read whole and strictly: one bad
//      record, a duplicated or missing tool result, or a campaign result that does
//      not join one-to-one and in order to the trace rejects the whole log.
//   3. Every operator entry, in the trace and anywhere in a session-log result or
//      hook context, must come from a non-multiplexed terminal over MCP
//      elicitation; any `multiplexed: true`, `optIn: true`, missing provenance,
//      multiplexer refusal, or operator evidence the trace does not carry makes the
//      run NOT THE PROOF.
//   4. Each §8 step prints its satisfying trace entry and evidence, or MISSING
//      with the reason.
//
// It never writes: files are opened read-only with O_NOFOLLOW, sizes, line
// lengths and JSON nesting are bounded, and the trace bytes are compared before
// and after the fold. No runtime dependencies; state and verb names come from
// packages/core/src/campaign/vocabulary.ts (Node >= 22.18 strips its types).
//
// Exit codes: 0 every step has its entry; 1 at least one step is MISSING;
// 2 invalid input, a trace that does not verify, or NOT THE PROOF.

import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @typedef {import("../packages/core/src/campaign/types.js").CampaignTraceEntry} Entry */
/** @typedef {{ pos: number, file: string, line: number }} Where */
/** @typedef {Where & { kind: "compact" | "resume", trigger: string | null }} Marker */
/** @typedef {Where & { isError: boolean, texts: string[], parsed: any }} ToolResult */
/** @typedef {Where & { id: string, tool: "campaign" | "summon", op: string | null, result: ToolResult | null, seq: number | null }} Call */
/** @typedef {Where & { summonCommand: boolean }} Prompt */
/** @typedef {Where & { kind: "hook", hook: string } | Where & { kind: "context", digest: boolean, queueNote: boolean }} HookEvent */
/** @typedef {{ files: string[], markers: Marker[], calls: Call[], prompts: Prompt[], hooks: HookEvent[], contexts: string[][] }} Harness */
/** @typedef {{ status: "ok" | "MISSING", seq: number | null, entry: Entry | null, evidence: string[], reason?: string }} StepResult */
/** @typedef {Record<string, Record<string, number>>} LensTally */
/** @typedef {{ seq: number | null, where: string, reasons: string[] }} ProofFlag */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_ZERO = join(REPO, "packages", "core", "bin", "skill-zero.mjs");
const VOCABULARY = join(REPO, "packages", "core", "src", "campaign", "vocabulary.ts");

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
const D = V.CampaignDecisions;
const W = V.WorkUnitStates;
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
const OPERATOR_OPS = /** @type {readonly string[]} */ (V.OPERATOR_VERBS);
const TERMINAL = /** @type {readonly string[]} */ (V.TERMINAL_STATES);

/**
 * Input bounds. Tests may lower any of them (never raise) through
 * PROOF_CHECK_TEST_LIMITS, a JSON object of the same keys.
 */
const LIMITS = (() => {
  const base = {
    traceBytes: 64 * 1024 * 1024,
    artifactBytes: 16 * 1024 * 1024,
    logBytes: 512 * 1024 * 1024,
    lineBytes: 16 * 1024 * 1024,
    depth: 64,
  };
  const raw = process.env.PROOF_CHECK_TEST_LIMITS;
  if (raw) {
    /** @type {any} */
    let o = null;
    try {
      o = JSON.parse(raw);
    } catch {
      o = null;
    }
    if (o && typeof o === "object") {
      for (const k of /** @type {(keyof typeof base)[]} */ (Object.keys(base))) {
        if (Number.isSafeInteger(o[k]) && o[k] > 0 && o[k] < base[k]) base[k] = o[k];
      }
    }
  }
  return Object.freeze(base);
})();

/** Lens fields every recon candidate and manifest entry carries (core/src/campaign/manifest.ts). */
const ENTRY_LENSES = Object.freeze(["retrieval", "lane", "installability", "arbor", "graph", "freshness"]);
/** Lens fields every recon gap record carries (skill-summon/src/campaign/ops/recon.ts). */
const GAP_LENSES = Object.freeze(["freshness", "installability", "arbor", "graph"]);
/** Tool names as Claude Code logs them: `mcp__<server>__<tool>`, plugin servers as `mcp__plugin_<plugin>_<server>__<tool>`. */
const CAMPAIGN_TOOL = /(?:^|_)skill-summon__campaign$/;
const SUMMON_TOOL = /(?:^|_)skill-summon__summon$/;
const SUMMON_COMMAND = "<command-name>/summon</command-name>";
const DIGEST_PREFIX = "[Campaign] state=";
const QUEUE_NOTE_PREFIX = "[Campaign queue]";
/** Text that can only come from a multiplexed or opted-in operator channel. */
const MULTIPLEXED_TEXT = /multiplexed-fail-closed|multiplexed=true|optIn=true|Multiplexed: true|Multiplexed opt-in is active/;

// ---------- small helpers ----------

const HOME = homedir();
const shown = (/** @type {string} */ p) => (HOME && (p === HOME || p.startsWith(`${HOME}/`)) ? `~${p.slice(HOME.length)}` : p);
/** @type {(v: unknown) => v is Record<string, any>} */
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Iterative nesting depth, stopping as soon as `limit` is exceeded. @param {unknown} root @param {number} limit */
function depthExceeds(root, limit) {
  /** @type {[unknown, number][]} */
  const stack = [[root, 1]];
  while (stack.length > 0) {
    const [v, d] = /** @type {[unknown, number]} */ (stack.pop());
    if (d > limit) return true;
    if (Array.isArray(v)) for (const x of v) stack.push([x, d + 1]);
    else if (isObj(v)) for (const x of Object.values(v)) stack.push([x, d + 1]);
  }
  return false;
}
/** Structural equality; callers only pass values already bounded by `depthExceeds`. @param {any} a @param {any} b @returns {boolean} */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}

/** Open a regular file without following a symlink, bounded in size. @param {string} path @param {number} maxBytes */
function openBounded(path, maxBytes) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    throw new Error(code === "ELOOP" ? `${shown(path)} is a symlink` : `cannot open ${shown(path)} (${code ?? "error"})`);
  }
  const st = fstatSync(fd);
  if (!st.isFile()) {
    closeSync(fd);
    throw new Error(`${shown(path)} is not a regular file`);
  }
  if (st.size > maxBytes) {
    closeSync(fd);
    throw new Error(`${shown(path)} is larger than ${maxBytes} bytes`);
  }
  return { fd, size: st.size };
}
/** @param {string} path @param {number} maxBytes @returns {Buffer} */
function readBounded(path, maxBytes) {
  const { fd, size } = openBounded(path, maxBytes);
  try {
    const buf = Buffer.alloc(size);
    let off = 0;
    while (off < size) {
      const n = readSync(fd, buf, off, size - off, off);
      if (n === 0) break;
      off += n;
    }
    if (off !== size) throw new Error(`${shown(path)} changed size while being read`);
    return buf;
  } finally {
    closeSync(fd);
  }
}
/** A bounded JSON artifact, or null with the reason. @param {string} path @returns {{ value: any, error: null } | { value: null, error: string }} */
function readArtifact(path) {
  try {
    const value = JSON.parse(readBounded(path, LIMITS.artifactBytes).toString("utf8"));
    if (depthExceeds(value, LIMITS.depth)) return { value: null, error: `${basename(path)} nests deeper than ${LIMITS.depth}` };
    return { value, error: null };
  } catch (error) {
    return { value: null, error: error instanceof Error ? error.message : String(error) };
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
/** @param {string} p */
function isPlainDir(p) {
  try {
    const st = lstatSync(p);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

// ---------- arguments ----------

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ target: string | undefined, harnessLogs: string[], json: boolean, help: boolean }} */
  const out = { target: undefined, harnessLogs: [], json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i]);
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
  if (!out.help && out.target === undefined) throw new Error("give a session root, a campaign directory or a campaign/trace.jsonl");
  return out;
}

/**
 * Session root, campaign dir or campaign/trace.jsonl -> the paths the checker reads.
 * No directory on the way from the given path to a file is a symlink.
 * @param {string} target
 */
function locate(target) {
  const abs = resolve(target);
  let st;
  try {
    st = lstatSync(abs);
  } catch {
    throw new Error(`not found: ${shown(abs)}`);
  }
  if (st.isSymbolicLink()) throw new Error(`${shown(abs)} is a symlink`);
  /** @type {string} */
  let campaignDir;
  if (st.isFile()) {
    if (basename(abs) !== "trace.jsonl") throw new Error(`${shown(abs)} is not a trace.jsonl`);
    campaignDir = dirname(abs);
  } else if (st.isDirectory()) {
    campaignDir = basename(abs) === "campaign" ? abs : join(abs, "campaign");
  } else {
    throw new Error(`${shown(abs)} is neither a file nor a directory`);
  }
  if (!isPlainDir(campaignDir)) throw new Error(`${shown(campaignDir)} is not a campaign directory (or is a symlink)`);
  const parent = dirname(campaignDir);
  const sessionRoot = basename(campaignDir) === "campaign" && isPlainDir(parent) ? parent : null;
  return { tracePath: join(campaignDir, "trace.jsonl"), campaignDir, sessionRoot };
}

// ---------- fold through the U0b CLI ----------

/** @param {string} flag @param {string} tracePath */
function runSkillZero(flag, tracePath) {
  const r = spawnSync(process.execPath, [SKILL_ZERO, flag, tracePath], { cwd: REPO, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: (r.stderr ?? "").trim() };
}

/**
 * @param {string} tracePath
 * @returns {{ valid: false, error: string } | { valid: true, state: string, entries: Entry[], explanations: Map<number, string> }}
 */
function fold(tracePath) {
  let before;
  try {
    before = readBounded(tracePath, LIMITS.traceBytes);
    readBounded(join(dirname(tracePath), "evidence.jsonl"), LIMITS.traceBytes);
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
  const verify = runSkillZero("--campaign-verify", tracePath);
  const explain = verify.status === 0 ? runSkillZero("--campaign-explain", tracePath) : null;
  let after;
  try {
    after = readBounded(tracePath, LIMITS.traceBytes);
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!before.equals(after)) return { valid: false, error: "the trace changed while it was being checked" };
  if (verify.status !== 0) return { valid: false, error: verify.stderr || `--campaign-verify exited ${verify.status}` };
  /** @type {any} */
  let summary;
  try {
    summary = JSON.parse(verify.stdout);
  } catch {
    return { valid: false, error: "--campaign-verify printed no JSON summary" };
  }
  if (!explain || explain.status !== 0) return { valid: false, error: explain?.stderr || "--campaign-explain failed" };
  /** @type {Map<number, string>} */
  const explanations = new Map();
  for (const line of explain.stdout.split("\n")) {
    const m = /^\[(\d+)\] (.*)$/.exec(line);
    if (m) explanations.set(Number(m[1]), /** @type {string} */ (m[2]));
  }
  const text = before.toString("utf8");
  const entries = text.length === 0 ? [] : text.replace(/\r?\n$/, "").split("\n").map((l) => /** @type {Entry} */ (JSON.parse(l).entry));
  if (summary.valid !== true || summary.traceLength !== entries.length || entries.some((e, i) => e.seq !== i)) {
    return { valid: false, error: "--campaign-verify summary does not match the trace" };
  }
  if (explanations.size !== entries.length) return { valid: false, error: "--campaign-explain did not explain every entry" };
  return { valid: true, state: summary.state, entries, explanations };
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

/** Every trace operator entry that is not proof-grade. @param {Entry[]} entries @returns {ProofFlag[]} */
function traceFlags(entries) {
  /** @type {ProofFlag[]} */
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
    if (reasons.length === 0 && (e.multiplexed !== false || e.optIn !== false)) reasons.push("multiplexed/optIn not recorded");
    if (reasons.length > 0) flags.push({ seq: e.seq, where: `trace ${e.trigger} (accepted=${e.accepted})`, reasons });
  }
  return flags;
}

/**
 * Operator evidence inside session-log results and hook contexts. Every object
 * or string is inspected; anything multiplexed, opted in, or operator-shaped
 * without a matching trace entry is flagged.
 * @param {Harness} h @param {Entry[]} entries @returns {ProofFlag[]}
 */
function harnessFlags(h, entries) {
  /** @type {ProofFlag[]} */
  const flags = [];
  /** @param {string} where @param {unknown} root */
  const scan = (where, root) => {
    /** @type {unknown[]} */
    const stack = [root];
    while (stack.length > 0) {
      const v = stack.pop();
      if (typeof v === "string") {
        if (MULTIPLEXED_TEXT.test(v)) flags.push({ seq: null, where, reasons: ["multiplexed or opt-in operator channel named in the text"] });
        continue;
      }
      if (Array.isArray(v)) {
        stack.push(...v);
        continue;
      }
      if (!isObj(v)) continue;
      /** @type {string[]} */
      const reasons = [];
      if (v.multiplexed === true) reasons.push("multiplexed: true");
      if (v.optIn === true) reasons.push("optIn: true");
      const seq = Number.isSafeInteger(v.seq) ? /** @type {number} */ (v.seq) : null;
      // A trace-entry-shaped operator record must be the trace's own entry.
      if (v.channel === "operator") {
        const t = seq === null ? undefined : entries[seq];
        if (!t || !deepEqual(t, v)) reasons.push("operator entry the trace does not carry");
      }
      // An operator-log record (decide/amend/answer/stop with attribution) must carry terminal
      // provenance, and when it says it was accepted, agree with its trace entry.
      if (typeof v.op === "string" && OPERATOR_OPS.includes(v.op) && ("attribution" in v || "elicitationAction" in v)) {
        if (v.channel !== V.OPERATOR_CHANNEL_MCP_ELICITATION || v.attribution !== V.OPERATOR_ATTRIBUTION || v.multiplexed !== false || v.optIn !== false) {
          reasons.push("operator record without non-multiplexed mcp-elicitation provenance");
        }
        if (v.accepted === true) {
          const t = seq === null ? undefined : entries[seq];
          if (!t || t.channel !== "operator" || !t.accepted || t.trigger !== v.op || v.multiplexed !== t.multiplexed || v.optIn !== t.optIn) {
            reasons.push("accepted operator record that does not match its trace entry");
          }
        }
      }
      if (reasons.length > 0) flags.push({ seq, where, reasons });
      stack.push(...Object.values(v));
    }
  };
  for (const c of h.calls) {
    if (!c.result) continue;
    const where = `session log ${c.result.file}:${c.result.line} (${c.tool}${c.op ? ` ${c.op}` : ""} result)`;
    scan(where, c.result.parsed);
    scan(where, c.result.texts);
  }
  h.contexts.forEach((lines, i) => scan(`session log hook context #${i + 1}`, lines));
  // De-duplicate by place and reasons.
  const seen = new Set();
  return flags.filter((f) => {
    const k = `${f.where}|${f.seq}|${f.reasons.join(",")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------- harness session log (Claude Code JSONL) ----------

/** @param {unknown} content @returns {string | null} */
function firstText(content) {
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

/**
 * Stream one JSONL file line by line within the byte and line limits.
 * @param {string} path @param {number} budget @param {(text: string, line: number) => void} onLine @returns {number} bytes read
 */
function streamLines(path, budget, onLine) {
  if (!path.endsWith(".jsonl")) throw new Error(`${shown(path)} is not a .jsonl session log`);
  const { fd, size } = openBounded(path, budget);
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    /** @type {Buffer[]} */
    let parts = [];
    let partBytes = 0;
    let line = 0;
    let offset = 0;
    for (;;) {
      const n = readSync(fd, chunk, 0, chunk.length, offset);
      if (n === 0) break;
      offset += n;
      let start = 0;
      for (let i = 0; i < n; i++) {
        if (chunk[i] !== 0x0a) continue;
        parts.push(Buffer.from(chunk.subarray(start, i)));
        partBytes += i - start;
        if (partBytes > LIMITS.lineBytes) throw new Error(`${shown(path)}:${line + 1} is longer than ${LIMITS.lineBytes} bytes`);
        line++;
        onLine(Buffer.concat(parts).toString("utf8"), line);
        parts = [];
        partBytes = 0;
        start = i + 1;
      }
      if (start < n) {
        parts.push(Buffer.from(chunk.subarray(start, n)));
        partBytes += n - start;
        if (partBytes > LIMITS.lineBytes) throw new Error(`${shown(path)}:${line + 1} is longer than ${LIMITS.lineBytes} bytes`);
      }
    }
    if (offset !== size) throw new Error(`${shown(path)} changed size while being read`);
    if (partBytes > 0) throw new Error(`${shown(path)}:${line + 1} has no final newline (the log may still be being written)`);
    return size;
  } finally {
    closeSync(fd);
  }
}

/**
 * Strict structural read of the harness log(s). Never keeps message text other
 * than campaign/summon results and the Console hook's context lines.
 * Throws on the first problem: an unusable log is rejected, not partly read.
 * @param {string[]} files @returns {Harness}
 */
export function readHarness(files) {
  /** @type {Marker[]} */
  const markers = [];
  /** @type {Call[]} */
  const calls = [];
  /** @type {Map<string, Call>} */
  const callById = new Map();
  /** @type {Set<string>} */
  const otherToolUses = new Set();
  /** @type {Set<string>} */
  const earlyResults = new Set();
  /** @type {Prompt[]} */
  const prompts = [];
  /** @type {HookEvent[]} */
  const hooks = [];
  /** @type {string[][]} */
  const contexts = [];
  let pos = 0;
  let budget = LIMITS.logBytes;
  for (const file of files) {
    const shownFile = shown(file);
    budget -= streamLines(file, budget, (text, line) => {
      const at = `${shownFile}:${line}`;
      if (text.trim() === "") throw new Error(`${at} is blank`);
      /** @type {unknown} */
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error(`${at} is not JSON`);
      }
      if (!isObj(raw) || typeof raw.type !== "string") throw new Error(`${at} is not a session-log record`);
      if (depthExceeds(raw, LIMITS.depth)) throw new Error(`${at} nests deeper than ${LIMITS.depth}`);
      const e = raw;
      pos++;
      /** @type {Where} */
      const where = { pos, file: shownFile, line };
      if (e.type === "system" && e.subtype === "compact_boundary") {
        const trigger = isObj(e.compactMetadata) && typeof e.compactMetadata.trigger === "string" ? e.compactMetadata.trigger : null;
        markers.push({ ...where, kind: "compact", trigger });
      } else if (e.type === "attachment" && isObj(e.attachment)) {
        const a = e.attachment;
        if (a.type === "hook_success" && typeof a.hookName === "string" && a.hookName.startsWith("SessionStart:")) {
          hooks.push({ ...where, kind: "hook", hook: a.hookName });
          if (a.hookName === "SessionStart:resume") markers.push({ ...where, kind: "resume", trigger: null });
        }
        if (a.type === "hook_additional_context") {
          const lines = (Array.isArray(a.content) ? a.content : [a.content])
            .filter((/** @type {unknown} */ l) => typeof l === "string")
            .flatMap((/** @type {string} */ l) => l.split("\n"));
          const digest = lines.some((/** @type {string} */ l) => l.startsWith(DIGEST_PREFIX));
          const queueNote = lines.some((/** @type {string} */ l) => l.startsWith(QUEUE_NOTE_PREFIX));
          if (digest || queueNote) contexts.push(lines);
          hooks.push({ ...where, kind: "context", digest, queueNote });
        }
      } else if (e.type === "assistant" && isObj(e.message) && Array.isArray(e.message.content)) {
        for (const b of e.message.content) {
          if (!isObj(b) || b.type !== "tool_use") continue;
          if (typeof b.id !== "string" || b.id === "") throw new Error(`${at} has a tool_use without an id`);
          const tool = typeof b.name !== "string" ? null : CAMPAIGN_TOOL.test(b.name) ? "campaign" : SUMMON_TOOL.test(b.name) ? "summon" : null;
          if (callById.has(b.id) || (tool && otherToolUses.has(b.id))) throw new Error(`${at} repeats tool_use id ${b.id}`);
          if (!tool) {
            otherToolUses.add(b.id);
            continue;
          }
          if (earlyResults.has(b.id)) throw new Error(`${at}: the result of tool_use ${b.id} came before the call`);
          /** @type {Call} */
          const call = { ...where, id: b.id, tool, op: isObj(b.input) && typeof b.input.op === "string" ? b.input.op : null, result: null, seq: null };
          calls.push(call);
          callById.set(b.id, call);
        }
      } else if (e.type === "user" && isObj(e.message)) {
        const c = e.message.content;
        const results = Array.isArray(c) ? c.filter((b) => isObj(b) && b.type === "tool_result") : [];
        if (results.length === 0) {
          prompts.push({ ...where, summonCommand: promptText(c).includes(SUMMON_COMMAND) });
          return;
        }
        for (const r of results) {
          if (typeof r.tool_use_id !== "string") throw new Error(`${at} has a tool_result without a tool_use_id`);
          const call = callById.get(r.tool_use_id);
          if (!call) {
            if (!otherToolUses.has(r.tool_use_id)) earlyResults.add(r.tool_use_id);
            continue;
          }
          if (call.result) throw new Error(`${at} repeats the result of tool_use ${r.tool_use_id}`);
          const isError = r.is_error === true;
          const text = firstText(r.content);
          const texts = typeof r.content === "string" ? [r.content]
            : Array.isArray(r.content) ? r.content.filter((/** @type {unknown} */ b) => isObj(b) && typeof b.text === "string").map((/** @type {any} */ b) => /** @type {string} */ (b.text)) : [];
          /** @type {any} */
          let parsed = null;
          if (text !== null) {
            try {
              parsed = JSON.parse(text);
            } catch {
              parsed = null;
            }
          }
          if (!isError && !isObj(parsed)) throw new Error(`${at}: the ${call.tool} result is not a JSON object`);
          if (parsed !== null && depthExceeds(parsed, LIMITS.depth)) throw new Error(`${at}: the ${call.tool} result nests deeper than ${LIMITS.depth}`);
          call.result = { ...where, isError, texts, parsed: isObj(parsed) ? parsed : null };
        }
      }
    });
  }
  const unanswered = calls.find((c) => c.result === null);
  if (unanswered) throw new Error(`${unanswered.file}:${unanswered.line}: ${unanswered.tool} call ${unanswered.id} has no result`);
  return { files: files.map(shown), markers, calls, prompts, hooks, contexts };
}

/**
 * Join campaign calls to trace entries one to one and in order. A call joins
 * when its result returns an `entry` (which must equal the trace's entry at that
 * seq) or, for `next`, when its unit has exactly one unjoined accepted `next`
 * entry between its neighbours. Throws on any disagreement.
 * @param {Harness} h @param {Entry[]} entries
 */
function joinHarness(h, entries) {
  /** @type {Set<number>} */
  const taken = new Set();
  /** @param {Call} c @param {unknown} v @param {string} label */
  const pinEntry = (c, v, label) => {
    if (!isObj(v) || !Number.isSafeInteger(v.seq)) throw new Error(`${c.file}:${c.line}: ${label} has no valid seq`);
    const t = entries[v.seq];
    if (!t || !deepEqual(t, v)) throw new Error(`${c.file}:${c.line}: ${label} seq ${v.seq} is not that entry of this trace`);
    if (taken.has(v.seq)) throw new Error(`${c.file}:${c.line}: seq ${v.seq} is joined twice`);
    taken.add(v.seq);
    return /** @type {number} */ (v.seq);
  };
  /** @type {Call[]} */
  const byUnit = [];
  for (const c of h.calls) {
    if (c.tool !== "campaign" || !c.result || c.result.isError || !c.result.parsed) continue;
    const res = c.result.parsed;
    if ("checkpointEntry" in res) pinEntry(c, res.checkpointEntry, "checkpointEntry");
    if ("entry" in res) c.seq = pinEntry(c, res.entry, "entry");
    else if (c.op === A.next && res.ok === true && isObj(res.unit)) {
      if (typeof res.unit.id !== "string") throw new Error(`${c.file}:${c.line}: next returned a unit without an id`);
      byUnit.push(c);
    }
  }
  for (const c of byUnit) {
    const unit = /** @type {string} */ (c.result?.parsed.unit.id);
    const lo = h.calls.filter((x) => x.pos < c.pos && x.seq !== null).reduce((m, x) => Math.max(m, /** @type {number} */ (x.seq)), -1);
    const hiCall = h.calls.find((x) => x.pos > c.pos && x.seq !== null);
    const hi = hiCall ? /** @type {number} */ (hiCall.seq) : entries.length;
    const candidates = entries.filter(
      (e) => e.seq > lo && e.seq < hi && !taken.has(e.seq) && e.trigger === A.next && e.accepted && e.workUnit === unit,
    );
    if (candidates.length !== 1) {
      throw new Error(`${c.file}:${c.line}: next for unit ${unit} matches ${candidates.length} trace entries between seq ${lo} and ${hi}`);
    }
    c.seq = /** @type {Entry} */ (candidates[0]).seq;
    taken.add(c.seq);
  }
  let last = -1;
  for (const c of h.calls) {
    if (c.seq === null) continue;
    if (c.seq <= last) throw new Error(`${c.file}:${c.line}: seq ${c.seq} comes after seq ${last} in the log but before it in the trace`);
    last = c.seq;
  }
  if (taken.size === 0) throw new Error("no campaign call in the log joins this trace");
}

/** @param {Harness} h @param {number} pos @returns {number} */
const lastPinnedBefore = (h, pos) => h.calls.reduce((m, c) => (c.pos < pos && c.seq !== null ? Math.max(m, c.seq) : m), -1);
/** @param {Harness} h @param {number} pos @returns {Call | null} */
const firstPinnedAfter = (h, pos) => h.calls.find((c) => c.pos > pos && c.seq !== null) ?? null;
/** @param {Harness} h @param {number} pos @returns {Call | null} */
const firstCampaignCallAfter = (h, pos) => h.calls.find((c) => c.pos > pos && c.tool === "campaign") ?? null;

// ---------- lenses ----------

/**
 * Check that `record` carries every lens in `keys` and tally the statuses.
 * @param {unknown} record @param {readonly string[]} keys @param {LensTally} tally @param {string} label @returns {string | null} problem
 */
function lensCoverage(record, keys, tally, label) {
  if (!isObj(record)) return `${label} is not an object`;
  for (const k of keys) {
    const lens = record[k];
    if (!isObj(lens)) return `${label} has no ${k} lens`;
    if (k === "retrieval" && typeof lens.status !== "string") {
      if (typeof lens.score !== "number") return `${label} retrieval lens has neither a status nor a score`;
      (tally[k] ??= {}).present = (tally[k]?.present ?? 0) + 1;
      continue;
    }
    if (typeof lens.status !== "string") return `${label} ${k} lens has no status`;
    (tally[k] ??= {})[lens.status] = (tally[k]?.[lens.status] ?? 0) + 1;
    if (k === "arbor") {
      const hh = lens.hellHeaven;
      if (!isObj(hh) || typeof hh.status !== "string") return `${label} arbor lens has no hellHeaven status`;
      (tally.hellHeaven ??= {})[hh.status] = (tally.hellHeaven?.[hh.status] ?? 0) + 1;
    }
  }
  return null;
}
/** @param {LensTally} tally */
function absentText(tally) {
  /** @type {string[]} */
  const parts = [];
  for (const [lens, statuses] of Object.entries(tally)) {
    for (const [status, n] of Object.entries(statuses)) if (status.startsWith("absent")) parts.push(`${lens} ${status} x${n}`);
  }
  return parts.length > 0 ? `absent: ${parts.join(", ")}` : "no lens absent";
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
 * @param {{ entries: Entry[], harness: Harness | null, harnessError: string | null, campaignDir: string, sessionRoot: string | null }} ctx
 * @returns {({ id: string, title: string } & StepResult)[]}
 */
function evaluate(ctx) {
  const { entries, harnessError, campaignDir, sessionRoot } = ctx;
  const harness = harnessError ? null : ctx.harness;
  const noLog = harnessError ? `session log not usable: ${harnessError}` : "no session log given (--harness-log)";
  /** @type {Map<string, StepResult>} */
  const out = new Map();
  /** @param {string} id @param {Entry} e @param {string[]} [evidence] */
  const ok = (id, e, evidence = []) => out.set(id, { status: "ok", seq: e.seq, entry: e, evidence });
  /** @param {string} id @param {string} reason */
  const missing = (id, reason) => out.set(id, { status: "MISSING", seq: null, entry: null, reason, evidence: [] });
  const acc = entries.filter((e) => e.accepted === true);
  const charterArtifact = readArtifact(join(campaignDir, "charter.json"));
  const charter = charterArtifact.value;
  const root = sessionRoot ? realOrNull(sessionRoot) : null;

  // 3 manifest: the first accepted proposal (RECON -> DECISIONS).
  const propose = acc.find((e) => e.trigger === A.propose && e.signal === SIG.proposal && e.to === S.decisions) ?? null;
  // 2 recon: the last accepted reconnaissance in RECON before that proposal.
  const reconAll = acc.filter((e) => e.trigger === A.recon && e.signal === SIG.reconComplete && e.from === S.recon);
  const recon = propose ? reconAll.filter((e) => e.seq < propose.seq).at(-1) ?? null : reconAll[0] ?? null;
  // 1 invoke: the accepted open before the reconnaissance.
  const open = acc.find((e) => e.trigger === A.open && e.signal === SIG.openRequest && e.from === S.unarmed && e.to === S.recon) ?? null;

  if (open && recon && open.seq < recon.seq) ok("invoke", open);
  else missing("invoke", open ? "the open is not followed by a reconnaissance" : "no accepted campaign open (UNARMED -> RECON)");

  if (open && recon && propose && recon.seq > open.seq) ok("recon", recon, [`proposal follows at seq ${propose.seq}`]);
  else if (!recon) missing("recon", "no accepted reconnaissance in RECON");
  else missing("recon", "no accepted proposal after the reconnaissance, so nothing shows it came first");

  if (open && recon && propose) ok("manifest", propose, [`work units in the proposed queue: ${entries.length > 0 ? propose.skills.length : 0}`]);
  else missing("manifest", "no accepted proposal (RECON -> DECISIONS) after a reconnaissance");

  // 4 decisions: the approval that starts execution, from a non-multiplexed terminal.
  const approvals = acc.filter((e) => e.trigger === O.decide && e.signal === SIG.decision && e.from === S.decisions && e.to === S.executing);
  const approve = approvals.find((e) => propose && recon && open && e.seq > propose.seq && proofGradeOperator(e)) ?? null;
  const edits = acc.filter((e) => e.trigger === O.amend && e.signal === SIG.amendment && (!approve || e.seq < approve.seq));
  if (approve) {
    ok("decisions", approve, [
      `operator channel ${approve.operatorChannel}, attribution "${approve.attribution}", multiplexed=${approve.multiplexed}, optIn=${approve.optIn}`,
      edits.length > 0 ? `edits before approval: seq ${edits.map((e) => e.seq).join(", ")}` : "approved without an edit",
    ]);
  } else if (approvals.length > 0) {
    missing("decisions", "an approval exists but not after the proposal from a non-multiplexed terminal");
  } else missing("decisions", "no accepted operator decide (DECISIONS -> EXECUTING) after the proposal");
  const approved = approve ? approve.seq : null;
  /** @param {Entry} e */
  const afterApproval = (e) => approved !== null && e.seq > approved;

  // 5 envelope: the queue hands out a unit after the approval.
  const work = acc.find((e) => afterApproval(e) && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null) ?? null;
  if (work) ok("envelope", work, [`work unit ${work.workUnit}`]);
  else missing("envelope", "no accepted campaign next that returned a work unit after the approval");

  // 6 jit-summon: tied to this session, a gap and the manifest (or to a gap reconnaissance when outside it).
  (() => {
    if (approved === null) return missing("jit-summon", "no approval, so no summon can be inside the campaign");
    /** @type {string[]} */
    const reasons = [];
    // A. An unplanned summon in the trace: it needs a gap reconnaissance for the same unit before it.
    for (const u of acc.filter((e) => afterApproval(e) && e.trigger === A.summon && e.signal === SIG.unplanned)) {
      if (u.workUnit === null) {
        reasons.push(`unplanned summon at seq ${u.seq} names no work unit`);
        continue;
      }
      const gap = acc.find(
        (e) => afterApproval(e) && e.seq < u.seq && e.trigger === A.recon && e.signal === SIG.reconComplete && e.workUnit === u.workUnit,
      );
      if (!gap) {
        reasons.push(`unplanned summon at seq ${u.seq} has no gap reconnaissance for unit ${u.workUnit} before it`);
        continue;
      }
      return ok("jit-summon", u, [
        `unplanned model-led summon of ${u.skills.join(", ")} for unit ${u.workUnit} (outside the manifest)`,
        `the gap: reconnaissance for unit ${u.workUnit} at seq ${gap.seq}`,
      ]);
    }
    // B. A summon of a manifest skill: not in the trace (U5), so it comes from the session log.
    if (!harness) return missing("jit-summon", [...reasons, `no unplanned summon with its gap in the trace, and ${noLog}`].join("; "));
    if (!root) return missing("jit-summon", [...reasons, "no session root to tie a session-log summon to"].join("; "));
    if (!charter || !isObj(charter.manifest) || !Array.isArray(charter.manifest.entries)) {
      return missing("jit-summon", [...reasons, `the approved manifest is unreadable (${charterArtifact.error ?? "no manifest entries"})`].join("; "));
    }
    /** @type {Map<string, any>} */
    const manifest = new Map();
    for (const m of charter.manifest.entries) if (isObj(m) && typeof m.id === "string") manifest.set(m.id, m);
    for (const c of harness.calls) {
      if (c.tool !== "summon") continue;
      const at = `${c.result?.file}:${c.result?.line}`;
      const before = lastPinnedBefore(harness, c.pos);
      if (before < approved) continue;
      const p = c.result?.parsed;
      if (!c.result || c.result.isError || !isObj(p) || !Array.isArray(p.summoned) || p.summoned.length === 0) continue;
      if (!isObj(p.digest) || p.digest.state !== S.executing) {
        reasons.push(`summon at ${at} was not made while EXECUTING`);
        continue;
      }
      if (typeof p.sessionRoot !== "string" || realOrNull(p.sessionRoot) !== root) {
        reasons.push(`summon at ${at} does not name this session root`);
        continue;
      }
      const prompt = harness.prompts.filter((q) => q.pos < c.pos).at(-1);
      if (prompt?.summonCommand) {
        reasons.push(`summon at ${at} followed the person's own /summon`);
        continue;
      }
      /** @type {(string | null)[]} */
      const maybeIds = p.summoned.map((/** @type {any} */ s) => (isObj(s) && typeof s.id === "string" ? s.id : null));
      if (maybeIds.some((id) => id === null || !manifest.has(id))) {
        reasons.push(`summon at ${at} materialized ${maybeIds.join(", ")}, not all in the approved manifest`);
        continue;
      }
      const ids = /** @type {string[]} */ (maybeIds);
      const unitCall = harness.calls.filter((x) => x.pos < c.pos && x.seq !== null && x.seq > approved && entries[x.seq]?.trigger === A.next && entries[x.seq]?.workUnit).at(-1);
      if (!unitCall || unitCall.seq === null) {
        reasons.push(`summon at ${at} has no work unit handed out before it`);
        continue;
      }
      const unitEntry = /** @type {Entry} */ (entries[unitCall.seq]);
      const gaps = ids.map((id) => `${id} (manifest gap ${JSON.stringify(manifest.get(id).gap ?? null)})`);
      if (ids.some((id) => typeof manifest.get(id).gap !== "string" || manifest.get(id).gap === "")) {
        reasons.push(`summon at ${at}: a manifest entry names no gap`);
        continue;
      }
      return out.set("jit-summon", {
        status: "ok",
        seq: unitEntry.seq,
        entry: unitEntry,
        evidence: [
          `session log ${at}: summon materialized ${gaps.join(", ")} for unit ${unitEntry.workUnit} while EXECUTING in this session root`,
          `not a trace entry: a summon of a manifest skill is not written to the trace (U5); the entry shown is the unit's next at seq ${unitEntry.seq}`,
        ],
      });
    }
    return missing("jit-summon", reasons.length > 0 ? reasons.join("; ") : "no unplanned summon with its gap in the trace and no qualifying summon in the session log");
  })();

  // 7 recover-reopen: the failure, and the RECOVER or REOPEN decision with its bound, from the report result.
  (() => {
    const failures = acc.filter(
      (e) => afterApproval(e) && e.trigger === E.verify && e.channel === "engine" && e.signal === SIG.behavioralFailure && e.workUnit !== null && e.to === e.from,
    );
    if (failures.length === 0) return missing("recover-reopen", "no accepted verify failure on a work unit that stayed inside its bounds");
    if (!harness) return missing("recover-reopen", `the trace does not say RECOVER or REOPEN; ${noLog}`);
    const limits = isObj(charter?.charter) ? charter.charter : null;
    if (!limits || !Number.isSafeInteger(limits.recoverLimit) || !Number.isSafeInteger(limits.reopenLimit)) {
      return missing("recover-reopen", `the charter's recover and reopen limits are unreadable (${charterArtifact.error ?? "charter.json has no limits"})`);
    }
    /** @type {string[]} */
    const reasons = [];
    for (const f of failures) {
      const call = harness.calls.find((c) => c.seq === f.seq);
      const r = call?.result?.parsed;
      if (!call || call.op !== A.report || !isObj(r)) {
        reasons.push(`no report result in the session log joins the failure at seq ${f.seq}`);
        continue;
      }
      const decision = r.decision;
      const unit = r.unit;
      const want = decision === D.recover ? { state: W.recovering, count: "recoverCount", limit: limits.recoverLimit }
        : decision === D.reopen ? { state: W.reopened, count: "reopenCount", limit: limits.reopenLimit } : null;
      if (!want) {
        reasons.push(`the report at seq ${f.seq} decided ${String(decision)}, not RECOVER or REOPEN`);
        continue;
      }
      if (!isObj(unit) || unit.id !== f.workUnit || unit.state !== want.state) {
        reasons.push(`the report at seq ${f.seq} decided ${decision} but its unit is not ${f.workUnit} in state ${want.state}`);
        continue;
      }
      const n = unit[want.count];
      if (!Number.isSafeInteger(n) || n < 1 || n > want.limit) {
        reasons.push(`the report at seq ${f.seq} decided ${decision} with ${want.count}=${String(n)} outside 1..${want.limit}`);
        continue;
      }
      return ok("recover-reopen", f, [
        `decision ${decision}: unit ${f.workUnit} ${want.count} ${n} of ${want.limit} (charter bound), now ${unit.state}`,
        `from the campaign report result at ${call.result?.file}:${call.result?.line}`,
      ]);
    }
    return missing("recover-reopen", reasons.join("; "));
  })();

  // 8 incident: a prepared packet the server accepted, which needs a person.
  const incident = acc.find(
    (e) => afterApproval(e) && e.trigger === A.incident && e.signal === SIG.incidentReported && e.to === S.convergence && e.personRequired === true,
  ) ?? null;
  if (incident) ok("incident", incident, [`skills named in the packet: ${incident.skills.join(", ") || "none"}`]);
  else missing("incident", "no accepted convergence incident (EXECUTING -> CONVERGENCE) that needs a person");

  // 9 answer: the person's answers, from a non-multiplexed terminal.
  const answers = incident ? acc.filter((e) => e.seq > incident.seq && e.trigger === O.answer && e.signal === SIG.answer) : [];
  if (answers.length > 0 && answers.every(proofGradeOperator)) {
    ok("answer", /** @type {Entry} */ (answers[0]), [`answers in the trace: ${answers.length} (seq ${answers.map((e) => e.seq).join(", ")})`]);
  } else {
    missing("answer", answers.length > 0 ? "an answer did not come from a non-multiplexed terminal" : "no accepted operator answer after the incident");
  }

  // 10 resume-queue: after the answer that returns to EXECUTING, the queue continues on the same charter.
  (() => {
    const back = answers.every(proofGradeOperator) ? answers.find((e) => e.to === S.executing) ?? null : null;
    if (!back || !incident) return missing("resume-queue", "no proof-grade answer returned the campaign to EXECUTING");
    const resumed = acc.find((e) => e.seq > back.seq && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null);
    if (!resumed) return missing("resume-queue", "no accepted campaign next with a work unit after the answer");
    const replans = entries.filter(
      (e) => e.seq > incident.seq && e.seq < resumed.seq && e.accepted && (e.trigger === A.propose || e.trigger === O.amend || e.trigger === A.open),
    );
    if (replans.length > 0 || resumed.charterRevision !== incident.charterRevision) {
      return missing("resume-queue", `the campaign was replanned between the incident and the next unit (${replans.length > 0 ? `seq ${replans.map((e) => e.seq).join(", ")}` : "charter revision changed"})`);
    }
    return ok("resume-queue", resumed, [`same charter revision r${resumed.charterRevision}; no proposal, amendment or open since the incident`]);
  })();

  // 11, 12 compaction and resume. Required, after the approval: the marker; the Console hook's
  // SessionStart:<kind> run and its campaign digest; the queue note when the campaign was
  // EXECUTING at the marker; then a joined, accepted campaign entry later in the trace than the
  // last joined entry before the marker, with no open and no terminal state in between.
  for (const [id, kind] of /** @type {const} */ ([["compaction", "compact"], ["resume", "resume"]])) {
    (() => {
      const name = kind === "compact" ? "compact_boundary" : "SessionStart:resume hook";
      if (!harness) return missing(id, `${kind === "compact" ? "compaction" : "a resume"} is not written to the campaign trace; ${noLog}`);
      if (approved === null) return missing(id, "no approval before it");
      const ms = harness.markers.filter((m) => m.kind === kind);
      if (ms.length === 0) return missing(id, `no ${name} in the session log${kind === "resume" ? " (the Console plugin's SessionStart hook records it)" : ""}`);
      /** @type {string[]} */
      const reasons = [];
      for (const m of ms) {
        const at = `${m.file}:${m.line}`;
        const before = lastPinnedBefore(harness, m.pos);
        if (before < approved) {
          reasons.push(`${name} at ${at} comes before the approval`);
          continue;
        }
        const cont = firstPinnedAfter(harness, m.pos);
        if (!cont || cont.seq === null || cont.seq <= before) {
          reasons.push(`no joined campaign entry follows the ${name} at ${at}`);
          continue;
        }
        const contEntry = /** @type {Entry} */ (entries[cont.seq]);
        const stateAt = /** @type {Entry} */ (entries[before]).to;
        const between = entries.slice(before + 1, cont.seq + 1);
        if (!contEntry.accepted || between.some((e) => e.trigger === A.open || TERMINAL.includes(e.to)) || (stateAt !== S.executing && stateAt !== S.convergence)) {
          reasons.push(`the campaign did not continue live after the ${name} at ${at}`);
          continue;
        }
        const window = harness.hooks.filter((x) => x.pos >= m.pos - 3 && x.pos < cont.pos);
        const ran = window.some((x) => x.kind === "hook" && x.hook === `SessionStart:${kind}`);
        const context = window.find((x) => x.kind === "context" && x.digest);
        const note = window.some((x) => x.kind === "context" && x.queueNote);
        if (!ran || !context) {
          reasons.push(`the Console SessionStart:${kind} hook ${ran ? "injected no campaign digest" : "did not run"} after the ${name} at ${at}`);
          continue;
        }
        if (stateAt === S.executing && !note) {
          reasons.push(`no queue note after the ${name} at ${at} although the campaign was EXECUTING`);
          continue;
        }
        const first = firstCampaignCallAfter(harness, m.pos);
        return out.set(id, {
          status: "ok",
          seq: cont.seq,
          entry: contEntry,
          evidence: [
            `${name} at ${at}${m.trigger ? ` (${m.trigger})` : ""}; last joined trace entry before it: seq ${before} (${stateAt})`,
            `Console SessionStart:${kind} hook ran and injected the campaign digest${stateAt === S.executing ? " and the queue note" : ""}`,
            `first campaign call after it: op ${first?.op ?? "none"}${first && first.seq !== null ? ` (seq ${first.seq})` : " (not joined)"}`,
          ],
        });
      }
      return missing(id, reasons.join("; "));
    })();
  }

  // 13 lenses: recon (every gap and candidate), decisions (every manifest entry) and execution (a summon disclosure).
  (() => {
    if (!recon || !propose) return missing("lenses", "no reconnaissance and proposal to attach lens reports to");
    const reconArtifact = readArtifact(join(campaignDir, "recon.json"));
    const r = reconArtifact.value;
    if (!isObj(r) || !Array.isArray(r.gaps) || r.gaps.length === 0) {
      return missing("lenses", `recon.json carries no gaps (${reconArtifact.error ?? "no gaps array"})`);
    }
    /** @type {LensTally} */
    const reconTally = {};
    for (const [gi, g] of r.gaps.entries()) {
      const p = lensCoverage(g, GAP_LENSES, reconTally, `recon gap ${gi}`);
      if (p) return missing("lenses", p);
      if (!Array.isArray(g.candidates)) return missing("lenses", `recon gap ${gi} has no candidates array`);
      for (const [ci, card] of g.candidates.entries()) {
        const q = lensCoverage(card, ENTRY_LENSES, reconTally, `recon gap ${gi} candidate ${ci}`);
        if (q) return missing("lenses", q);
      }
    }
    if (!isObj(charter?.manifest) || !Array.isArray(charter.manifest.entries) || charter.manifest.entries.length === 0) {
      return missing("lenses", `the charter.json manifest has no entries (${charterArtifact.error ?? "none"})`);
    }
    /** @type {LensTally} */
    const manifestTally = {};
    for (const [i, m] of charter.manifest.entries.entries()) {
      const p = lensCoverage(m, ENTRY_LENSES, manifestTally, `manifest entry ${i}`);
      if (p) return missing("lenses", p);
    }
    if (!harness) return missing("lenses", `the execution stage's disclosure is in summon results; ${noLog}`);
    const exec = harness.calls.find((c) => {
      const p = c.result?.parsed;
      return c.tool === "summon" && approved !== null && lastPinnedBefore(harness, c.pos) >= approved && isObj(p) &&
        isObj(p.digest) && p.digest.state === S.executing && root !== null && typeof p.sessionRoot === "string" &&
        realOrNull(p.sessionRoot) === root && isObj(p.arbor) && typeof p.arbor.publicationState === "string" && typeof p.arbor.note === "string";
    });
    if (!exec) return missing("lenses", "no summon result while EXECUTING in this session root carries its Arbor lens disclosure");
    const arbor = exec.result?.parsed.arbor;
    return ok("lenses", recon, [
      `recon stage (recon.json, ${r.gaps.length} gap(s)): ${absentText(reconTally)}`,
      `decisions stage (charter.json manifest, ${charter.manifest.entries.length} entr${charter.manifest.entries.length === 1 ? "y" : "ies"}, seq ${propose.seq}): ${absentText(manifestTally)}`,
      `execution stage (summon at ${exec.result?.file}:${exec.result?.line}): Arbor publication ${arbor.publicationState}`,
    ]);
  })();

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
    lines.push(`Verdict: ${r.verdict}`);
    return lines.join("\n");
  }
  lines.push(`fold: skill-zero --campaign-verify valid, final state ${r.trace.state}, ${r.trace.length} entries; --campaign-explain read`);
  if (r.harness) {
    const h = r.harness;
    lines.push(`session log: ${h.files.join(", ")}: ${h.compact} compact boundary, ${h.resume} resume, ${h.calls} campaign/summon calls, ${h.joined} joined to trace entries`);
  } else if (r.harnessError) {
    lines.push(`session log REJECTED: ${r.harnessError}`);
  } else {
    lines.push("session log: none given (compaction and resume cannot be read without it)");
  }
  lines.push("");
  if (r.notTheProof.length > 0) {
    lines.push("NOT THE PROOF: operator evidence that did not come from a non-multiplexed terminal:");
    for (const f of r.notTheProof) lines.push(`  ${f.seq === null ? "" : `seq ${f.seq} `}${f.where}: ${f.reasons.join(", ")}`);
    lines.push("");
  }
  lines.push("§8 steps");
  r.steps.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
    const n = String(i + 1).padStart(2, " ");
    lines.push(`${n} ${s.id}: ${s.title}`);
    if (s.status === "ok") {
      const e = s.entry;
      lines.push(`     seq ${e.seq}: ${e.channel} ${e.trigger}, ${e.from} -> ${e.to}, ${e.decision} (${e.signal})${e.workUnit ? `, unit ${e.workUnit}` : ""}`);
      if (r.explanations[e.seq]) lines.push(`     explain: ${r.explanations[e.seq]}`);
      for (const ev of s.evidence) lines.push(`     ${ev}`);
    } else {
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
    schema: "skill-heaven/proof-check/v2",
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
  /** @type {ProofFlag[]} */
  const flags = traceFlags(folded.entries);

  /** @type {Harness | null} */
  let harness = null;
  /** @type {string | null} */
  let harnessError = null;
  if (harnessLogs.length > 0) {
    try {
      harness = readHarness(harnessLogs.map((p) => resolve(p)));
    } catch (error) {
      harnessError = error instanceof Error ? error.message : String(error);
    }
    if (harness) {
      // Operator evidence is checked before (and whatever the outcome of) the join.
      flags.push(...harnessFlags(harness, folded.entries));
      try {
        joinHarness(harness, folded.entries);
      } catch (error) {
        harnessError = error instanceof Error ? error.message : String(error);
      }
    }
  }
  result.notTheProof = flags;
  result.harness = harness && !harnessError
    ? {
        files: harness.files,
        compact: harness.markers.filter((m) => m.kind === "compact").length,
        resume: harness.markers.filter((m) => m.kind === "resume").length,
        calls: harness.calls.length,
        joined: harness.calls.filter((c) => c.seq !== null).length,
      }
    : null;
  result.harnessError = harnessError;
  result.steps = evaluate({ entries: folded.entries, harness, harnessError, campaignDir, sessionRoot });
  const missingCount = result.steps.filter((/** @type {StepResult} */ s) => s.status !== "ok").length;
  if (flags.length > 0) {
    result.verdict = `NOT THE PROOF (${flags.length} piece${flags.length === 1 ? "" : "s"} of operator evidence not from a non-multiplexed terminal)`;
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
      "usage: node scripts/proof-check.mjs <session-root | campaign-dir | campaign/trace.jsonl> [--harness-log <session.jsonl>]... [--json]\n",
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
