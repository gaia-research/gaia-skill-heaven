#!/usr/bin/env node
// proof-check.mjs: read a Skill Ultra proof run back against plan §8 (#126, U9).
//
// usage:
//   node scripts/proof-check.mjs <session-root | campaign-dir | campaign/trace.jsonl>
//        [--harness-log <claude-session.jsonl>]... [--json]
//   Several logs may be given in any order: they are read oldest first by their
//   first record's timestamp (in the given order when a log has none).
//
// The checker fails closed. When evidence is malformed, ambiguous, duplicated,
// unjoinable or weaker than a step requires, the step is MISSING or the run is
// NOT THE PROOF; it is never a pass. MISSING is an acceptable outcome; a false
// pass is not.
//
//   1. Inputs. No component of any path read, from the filesystem root down, may
//      be a symlink; files open read-only with O_NOFOLLOW; sizes, line lengths,
//      JSON nesting and the number of JSON nodes walked are bounded. The trace and
//      evidence are read and bounded record by record before anything parses them.
//   2. Fold. The trace goes through the U0b CLI: `skill-zero --campaign-verify`
//      (replay against evidence.jsonl) and `--campaign-explain`. A trace that does
//      not verify is not read further.
//   3. Provenance, from its real sources (threat model below). An operator entry
//      there must equal a proof-grade trace entry (or trace event); an operator
//      record must carry non-multiplexed MCP-elicitation provenance and, when
//      accepted, agree with its trace entry; any `multiplexed: true`, `optIn: true`,
//      multiplexer refusal, or operator text that does not parse makes the run
//      NOT THE PROOF. The pass runs whatever happens to the join, and a log it
//      cannot read whole is itself NOT THE PROOF.
//   4. Join. Every campaign call needs one result whose shape matches its op, and
//      every trace-producing result joins exactly one trace entry whose op matches
//      the call, in order. Anything else rejects the log, and every step that needs
//      it is MISSING.
//   5. Steps. Each §8 step prints its satisfying trace entry and evidence, or
//      MISSING with the reason.
//
// Threat model (founder ruling D-070). What the proof has to establish is that
// every operator decision came from a person at a non-multiplexed terminal over
// MCP elicitation. Operator evidence has exactly three sources, and only these are
// scanned:
//   (1) the campaign trace: the verified fold; every operator entry in it must be
//       proof-grade;
//   (2) every result of the campaign and summon tools, under any of their names
//       (`mcp__skill-summon__*`, `mcp__plugin_skill-heaven_skill-summon__*`), whether
//       or not its call is in the log (a result whose call is missing cannot be
//       ruled out, so it counts as a source), every text block, parsed and raw, and
//       the record's `toolUseResult` copy;
//   (3) the output of Skill Heaven's own hooks, identified by the full command
//       plugins/skill-heaven-console/hooks/hooks.json declares, not by a text
//       prefix: the hook record's stdout and the context it injected.
// Inside a source that parses, operator evidence is structured (D-075, the
// orchestrator's ruling within founder ruling D-070): operator entries and records (`entry`, `operatorEntry`),
// refusal codes (`error.code`, a record's `reason`), provenance fields
// (`attribution`, `operatorChannel`, `multiplexed`, `optIn`, `answerProvenance`)
// and the digest (`digest.text`, `digest.multiplexed`). Every object is checked
// structurally wherever it sits. The text patterns (multiplexed or opt-in wording,
// operator-looking text that does not parse) apply to strings outside the
// free-text fields and to any source or remainder that does not parse. They do
// not apply to strings under these fields of a parsed result, which the agent or
// the person wrote (or a third-party skill's text): packet, description,
// whatWasAttempted, whyProgressStopped, branchesExplored, evidence,
// whatIsRuledOut, options, option, tradeoff, questions, whatHappensAfterAnswer,
// humanReason, blockedReason, answer, goal, rendered, renderedGroup,
// nextRendered, query, findings, message, summoned, previewed, filtered,
// skipped, suites, noMatch (FREE_TEXT_FIELDS). So the campaign may work on the
// multiplexer code itself and say so.
// Everything else (results of Read, Grep, Bash and every other tool, assistant
// text, the person's text, other plugins' hooks) is content the agent saw, not
// evidence. It is not scanned and never makes the run NOT THE PROOF. The reason:
// no tool outside Skill Heaven can write an operator entry into the trace, and the
// trace is verified by replay against its evidence, so text anywhere else cannot
// change what the trace says the person decided. A record that cannot be read, or
// cannot be told apart from a source (a line that is not JSON, or too long), is
// treated as a source and fails closed.
//
// It never writes. No runtime dependencies; state and verb names come from
// packages/core/src/campaign/vocabulary.ts (Node >= 22.18 strips its types).
//
// Exit codes: 0 every step has its entry; 1 at least one step is MISSING;
// 2 invalid input, a trace that does not verify, or NOT THE PROOF.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, parse as parsePath, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @typedef {import("../packages/core/src/campaign/types.js").CampaignTraceEntry} Entry */
/** @typedef {{ pos: number, file: string, line: number, sid: string | null }} Where */
/** @typedef {Where & { kind: "compact" | "resume", trigger: string | null }} Marker */
/** @typedef {Where & { isError: boolean, parsed: any }} ToolResult */
/** @typedef {Where & { id: string, tool: "campaign" | "summon", op: string | null, query: string | null, result: ToolResult | null, seq: number | null, extraSeqs: number[] }} Call */
/** @typedef {Where & { summonCommand: boolean, genuine: boolean }} Prompt */
/** @typedef {Where & { kind: "hook", hook: string, ours: boolean, outputKey: string | null } | Where & { kind: "context", hook: string, contentKey: string, digest: boolean, queueNote: boolean, digestLines: string[], noteLines: string[] }} HookEvent */
/** @typedef {{ files: string[], markers: Marker[], calls: Call[], prompts: Prompt[], hooks: HookEvent[] }} Harness */
/** @typedef {{ status: "ok" | "MISSING", seq: number | null, entry: Entry | null, evidence: string[], reason?: string }} StepResult */
/** @typedef {Record<string, Record<string, number>>} LensTally */
/** @typedef {{ seq: number | null, where: string, reasons: string[] }} ProofFlag */
/** @typedef {{ entries: Entry[], events: any[], charter?: any, charterRevision?: number | null, charterProblem?: string | null, incidents?: { ok: true, records: any[] } | { ok: false, reason: string } }} Trace */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_ZERO = join(REPO, "packages", "core", "bin", "skill-zero.mjs");
const VOCABULARY = join(REPO, "packages", "core", "src", "campaign", "vocabulary.ts");

/**
 * Whether this Node strips TypeScript types on import without a flag (22.18+ on the 22 line, 23.6+, 24+): the
 * checker loads the campaign vocabulary from its TypeScript source. The repo's minimum stays Node 22; the checker
 * says so and stops on an older 22.x rather than failing on the import.
 * @param {string} version e.g. process.versions.node
 */
export function nodeStripsTypes(version) {
  const [major, minor] = version.split(".").map((x) => Number.parseInt(x, 10));
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor)) return false;
  return (major === 22 && minor >= 18) || (major === 23 && minor >= 6) || major >= 24;
}
if (!nodeStripsTypes(process.versions.node)) {
  process.stderr.write(
    `proof-check: Node ${process.versions.node} cannot load the campaign vocabulary from its TypeScript source; ` +
      "run the checker with Node 22.18 or later (or 23.6+, 24+)\n",
  );
  process.exit(2);
}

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
const RETRIEVAL_REFUSAL = V.UnitReportOutcomes.retrievalRefusal;
/** Every op name the vocabulary knows (agent ops, operator verbs, engine ops). */
const KNOWN_OPS = new Set(/** @type {string[]} */ ([...Object.values(A), ...Object.values(O), ...Object.values(E)]));

/**
 * Input bounds. Under the test runner (VITEST set) tests may lower any of them (never raise) through
 * PROOF_CHECK_TEST_LIMITS, a JSON object of the same keys; outside it the variable is ignored, and the output
 * says so. When lowered limits are in effect the output names them.
 */
const TEST_LIMITS_RAW = process.env.PROOF_CHECK_TEST_LIMITS;
const UNDER_TEST_RUNNER = Boolean(process.env.VITEST);
const DEFAULT_LIMITS = Object.freeze({
  traceBytes: 64 * 1024 * 1024,
  artifactBytes: 16 * 1024 * 1024,
  logBytes: 512 * 1024 * 1024,
  lineBytes: 16 * 1024 * 1024,
  depth: 64,
  nodes: 40_000_000,
});
const LIMITS = (() => {
  /** @type {Record<keyof typeof DEFAULT_LIMITS, number>} */
  const base = { ...DEFAULT_LIMITS };
  const raw = UNDER_TEST_RUNNER ? TEST_LIMITS_RAW : undefined;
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
/** The keys a test lowered. @type {string[]} */
const LOWERED = Object.keys(LIMITS).filter((k) => LIMITS[/** @type {keyof typeof LIMITS} */ (k)] !== DEFAULT_LIMITS[/** @type {keyof typeof LIMITS} */ (k)]);
/** What the output says about PROOF_CHECK_TEST_LIMITS: null when it is unset. @type {string | null} */
const LIMITS_NOTE = !TEST_LIMITS_RAW
  ? null
  : !UNDER_TEST_RUNNER
    ? "PROOF_CHECK_TEST_LIMITS is set but ignored: it applies only under the test runner; the default limits are in effect"
    : LOWERED.length > 0
      ? `test limits in effect (PROOF_CHECK_TEST_LIMITS, test runner): ${LOWERED.map((k) => `${k}=${LIMITS[/** @type {keyof typeof LIMITS} */ (k)]}`).join(", ")}`
      : "PROOF_CHECK_TEST_LIMITS is set but lowers no limit; the default limits are in effect";

// ---- lens vocabulary (copied from core/src/campaign/manifest.ts, core/src/arbor/contract.ts and
// skill-summon/src/campaign/ops/recon.ts; test/proof-check.test.ts checks each value against them) ----
const ARBOR_LENS_STATUS = ["present", "absent-no-accepted-record", "absent-subject-version-mismatch", "absent-superseded", "unavailable-unsupported-payload"];
const ARBOR_JOINS = ["content-pinned", "identity-unproven", "subject-version-unmatched", "no-published-subject", "source-not-canonical", "publication-unavailable"];
const JOIN_ABSENT = ARBOR_JOINS.map((j) => `absent-${j}`);
/** @type {Readonly<Record<string, readonly string[]>>} */
const ENTRY_LENS_STATUS = Object.freeze({
  retrieval: ["absent-not-measured", "absent-unavailable"],
  lane: ["present", "absent-not-declared", "absent-not-published", "absent-unknown"],
  installability: ["present", "absent-unknown", "absent-not-configured", "absent-not-applicable", "absent-unavailable"],
  arbor: [...ARBOR_LENS_STATUS, ...JOIN_ABSENT],
  hellHeaven: [...ARBOR_LENS_STATUS, "absent-not-published"],
  graph: [...ARBOR_LENS_STATUS, ...JOIN_ABSENT, "absent-no-edges"],
  freshness: ["present", "absent-unavailable"],
});
/** @type {Readonly<Record<string, readonly string[]>>} */
const GAP_LENS_STATUS = Object.freeze({
  freshness: ["present", "absent-unavailable"],
  installability: ["applied", "absent-not-configured", "absent-not-applicable", "absent-unavailable"],
  arbor: ["present", "absent-empty-publication", "absent-unavailable", "absent-unreadable"],
  hellHeaven: [...ARBOR_LENS_STATUS, "absent-not-published"],
  graph: ["present", "absent-no-matched-edges", "absent-no-edges-published", "absent-publication-unavailable", "absent-publication-unreadable"],
});
/** The gaps a native work unit may cite (copied from core/src/campaign/manifest.ts isNativeGapStatus). */
const isNativeGap = (/** @type {unknown} */ status) => status === "no-match" || status === "refused";
const PUBLICATION_STATES = ["loaded", "unavailable", "unreadable"];
const PRESENT = new Set(["present", "applied", "loaded"]);
/** For the vocabulary drift test only. */
export const LENS_VOCABULARY = Object.freeze({ ENTRY_LENS_STATUS, GAP_LENS_STATUS, PUBLICATION_STATES, ARBOR_JOINS });
const ENTRY_LENSES = Object.freeze(["retrieval", "lane", "installability", "arbor", "graph", "freshness"]);
const GAP_LENSES = Object.freeze(["freshness", "installability", "arbor", "graph"]);

/** Tool names as Claude Code logs them: `mcp__<server>__<tool>`, plugin servers as `mcp__plugin_<plugin>_<server>__<tool>`. */
const CAMPAIGN_TOOL = /(?:^|_)skill-summon__campaign$/;
const SUMMON_TOOL = /(?:^|_)skill-summon__summon$/;
/**
 * Claude Code 2.1.330 logs a hook run as a `hook_success` attachment (hookName "SessionStart:<source>", a per-run
 * toolUseID, the command, and stdout carrying hookSpecificOutput.additionalContext) and the context it injected as
 * a separate `hook_additional_context` attachment whose toolUseID is the literal "SessionStart" and whose content is
 * [additionalContext]. The only field that ties the two is that content, so a context belongs to a run when its
 * content equals the run's [additionalContext] (`outputKey`), never by its position in the log.
 * @param {Record<string, any>} a a hook_success attachment @returns {string | null}
 */
function hookOutputKey(a) {
  if (typeof a.stdout !== "string" || a.stdout === "") return null;
  const r = tryJson(a.stdout);
  const ac = r.ok && isObj(r.value) && isObj(r.value.hookSpecificOutput) ? r.value.hookSpecificOutput.additionalContext : undefined;
  return typeof ac === "string" ? JSON.stringify([ac]) : null;
}
/**
 * Fields Claude Code rewrites when it writes a record again under the same uuid (a resumed session replays its
 * history into the log; the same log may also be passed twice). Seen on this machine's 2.1.x logs: 4,283 repeated
 * uuids, every difference in one of these (top-level `gitBranch`, `slug`, `version`, `promptId`, `sessionId`, the
 * `toolUseResult` copy's stdout/stderr, `message.usage`, `attachment.displayPath`). None carries a decision.
 */
const REWRITTEN_FIELDS = ["gitBranch", "slug", "version", "promptId", "sessionId", "toolUseResult"];
/** A record's content without the fields Claude Code rewrites on a replay. @param {Record<string, any>} v */
function replayKey(v) {
  /** @type {Record<string, any>} */
  const o = { ...v };
  for (const k of REWRITTEN_FIELDS) delete o[k];
  if (isObj(o.message)) {
    const { usage: _usage, ...message } = o.message;
    o.message = message;
  }
  if (isObj(o.attachment)) {
    const { displayPath: _displayPath, ...attachment } = o.attachment;
    o.attachment = attachment;
  }
  return createHash("sha256").update(canonicalJson(o), "utf8").digest("hex");
}
/**
 * Records by uuid across the given logs, in reading order. A record whose uuid was seen before is a replay when it
 * differs from the first copy only in the rewritten fields: it is read once (the first copy). Any other difference
 * under the same uuid is a conflict: both copies are kept and the provenance pass makes the run NOT THE PROOF.
 * @returns {(value: unknown) => "first" | "replay" | "conflict"}
 */
function makeDedup() {
  /** @type {Map<string, string>} */
  const byUuid = new Map();
  return (value) => {
    if (!isObj(value) || typeof value.uuid !== "string" || value.uuid === "") return "first";
    const key = replayKey(value);
    const prev = byUuid.get(value.uuid);
    if (prev === undefined) {
      byUuid.set(value.uuid, key);
      return "first";
    }
    return prev === key ? "replay" : "conflict";
  };
}

/**
 * Skill Heaven's own hooks: the exact command strings Skill Heaven's Console plugin registers (plugins/skill-heaven-console/hooks/hooks.json),
 * which Claude Code logs verbatim (unexpanded `${CLAUDE_PLUGIN_ROOT}`) on each hook record. The log carries no
 * plugin identity, so the full command is the identification; a script of the same name elsewhere does not match.
 */
/** @type {Set<string> | null} */
let ourHookCommands = null;
/** @returns {Set<string>} */
function ourHookCommandSet() {
  if (ourHookCommands) return ourHookCommands;
  /** @type {Set<string>} */
  const out = new Set();
  // The checker's own file, not a run input: read within the default bound, not a test-lowered one.
  const file = readArtifact(join(REPO, "plugins", "skill-heaven-console", "hooks", "hooks.json"), DEFAULT_LIMITS.artifactBytes);
  // The checker's own input, like the vocabulary: without it source 3 cannot be told apart, so the check stops.
  if (file.error !== null) throw new Error(`cannot read the Console's hooks.json, so its hook output cannot be recognised: ${file.error}`);
  const hooks = file.value;
  /** @type {unknown[]} */
  const stack = [hooks];
  while (stack.length > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (isObj(v)) {
      if (v.type === "command" && typeof v.command === "string") out.add(v.command);
      for (const k in v) if (Object.hasOwn(v, k)) stack.push(v[k]);
    }
  }
  if (out.size === 0) throw new Error("the Console's hooks.json declares no hook command, so its hook output cannot be recognised");
  ourHookCommands = out;
  return out;
}
/** For the test that pins the set to hooks.json. */
export const ourHookCommandsForTest = () => [...ourHookCommandSet()];
const OUR_HOOK_COMMAND = { test: (/** @type {string} */ command) => ourHookCommandSet().has(command) };
const isOurTool = (/** @type {unknown} */ name) => typeof name === "string" && (CAMPAIGN_TOOL.test(name) || SUMMON_TOOL.test(name));
/** A person's summon command as Claude Code logs it: `/summon`, or a plugin-namespaced one such as `/skill-heaven:summon`. */
const SUMMON_COMMAND = /<command-name>\/?[\w.:-]*summon<\/command-name>/;
const DIGEST_PREFIX = "[Campaign] state=";
const QUEUE_NOTE_PREFIX = "[Campaign queue]";
/** Text that can only come from a multiplexed or opted-in operator channel. */
const MULTIPLEXED_TEXT =
  /multiplexed-fail-closed|multiplexed=true|optIn=true|Multiplexed: true|Multiplexed opt-in is active|"multiplexed"\s*:\s*true|"optIn"\s*:\s*true|\bmultiplexed:\s*true|\boptIn:\s*true/;
/**
 * Fields of a parsed campaign or summon result whose strings are written by the agent or the person, or are a
 * third-party skill's text, and are echoed back (skill-summon/src/campaign/ops/*.ts, operator.ts, store.ts,
 * summon.ts). Their strings are not operator evidence (D-075, within founder ruling D-070): the text patterns and the
 * JSON parse are not applied under them. The operator evidence in a result is structured and is still checked
 * everywhere: operator entries and records (`entry`, `operatorEntry`), refusal codes (`error.code`, a record's
 * `reason`), provenance fields (`attribution`, `operatorChannel`, `multiplexed`, `optIn`, `answerProvenance`) and
 * the digest (`digest.text`, `digest.multiplexed`).
 *   incident packet: packet, description, whatWasAttempted, whyProgressStopped, branchesExplored, evidence,
 *     whatIsRuledOut, options, option, tradeoff, questions, whatHappensAfterAnswer, humanReason, blockedReason
 *   the person's answer: answer
 *   charter and its renderings: goal, rendered, renderedGroup, nextRendered
 *   reconnaissance: query, findings
 *   refusal and gate prose: message (the structured `code` stays checked)
 *   summon: summoned, previewed, filtered, skipped, suites, noMatch (skill cards and third-party skill text)
 */
const FREE_TEXT_FIELDS = new Set([
  "packet", "description", "whatWasAttempted", "whyProgressStopped", "branchesExplored", "evidence", "whatIsRuledOut",
  "options", "option", "tradeoff", "questions", "whatHappensAfterAnswer", "humanReason", "blockedReason",
  "answer",
  "goal", "rendered", "renderedGroup", "nextRendered",
  "query", "findings",
  "message",
  "summoned", "previewed", "filtered", "skipped", "suites", "noMatch",
]);
/** Text that carries an operator entry or record; in text that does not parse, it cannot be joined. */
const OPERATOR_TEXT = /"channel"\s*:\s*"operator"|"elicitationAction"\s*:|"operatorChannel"\s*:|"attribution"\s*:|"op"\s*:\s*"(?:decide|amend|answer|stop)"/;

/**
 * Which trace triggers a successful result of each campaign op may carry, and
 * which success shapes produce no entry. Anything else rejects the log.
 */
/** @type {Readonly<Record<string, readonly string[]>>} */
const ENTRY_TRIGGERS = Object.freeze({
  [A.open]: [A.open],
  [A.recon]: [A.recon],
  [A.propose]: [A.propose],
  [O.decide]: [O.decide, O.amend],
  [O.amend]: [O.amend],
  [O.answer]: [O.answer],
  [A.report]: [A.report, E.verify],
  [A.incident]: [A.incident],
  [A.checkpoint]: [A.checkpoint],
  [A.next]: [A.next],
  [A.status]: [],
});

/** Fields every successful result of each op carries (besides ok, refused, op). */
/** @type {Readonly<Record<string, readonly string[]>>} */
const SUCCESS_FIELDS = Object.freeze({
  [A.open]: ["entry", "state"],
  [A.recon]: ["entry", "recon", "state"],
  [A.propose]: ["entry", "charter", "state"],
  [O.decide]: ["entry", "operatorEntry", "decision", "state"],
  [O.amend]: ["entry", "operatorEntry", "state"],
  [O.answer]: ["entry", "operatorEntry", "incidentId", "answer", "state"],
  [A.incident]: ["entry", "state"],
  [A.report]: ["state"],
  [A.checkpoint]: ["state"],
  [A.next]: ["unit", "state"],
  [A.status]: ["state"],
});

// ---------- small helpers ----------

/**
 * Text from the run (a gap query, an acceptance command, skill-zero's explanation or error text) is never printed:
 * the output shows its sha256 prefix and length instead, so equal texts can still be matched by eye.
 * @param {unknown} s
 */
const textDigest = (s) => {
  const t = String(s);
  return `sha256:${createHash("sha256").update(t, "utf8").digest("hex").slice(0, 12)} (${t.length} chars)`;
};
/** An op named by a call or a result: printed when it is one of the vocabulary's, else as a digest. @param {unknown} op */
const opLabel = (op) => (typeof op === "string" && KNOWN_OPS.has(op) ? op : textDigest(op));

const HOME = homedir();
const shown = (/** @type {string} */ p) => (HOME && (p === HOME || p.startsWith(`${HOME}/`)) ? `~${p.slice(HOME.length)}` : p);
/** @type {(v: unknown) => v is Record<string, any>} */
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const errText = (/** @type {unknown} */ e) => (e instanceof Error ? e.message : String(e));

/** Iterative nesting depth, stopping as soon as `limit` is exceeded. @param {unknown} root @param {number} limit */
function depthExceeds(root, limit) {
  /** @type {[unknown, number][]} */
  const stack = [[root, 1]];
  while (stack.length > 0) {
    const [v, d] = /** @type {[unknown, number]} */ (stack.pop());
    if (d > limit) return true;
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) stack.push([v[i], d + 1]);
    else if (isObj(v)) for (const k in v) if (Object.hasOwn(v, k)) stack.push([v[k], d + 1]);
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

/** Refuse a path any component of which, from the filesystem root down, is a symlink. @param {string} abs */
function assertNoSymlink(abs) {
  const { root } = parsePath(abs);
  let cur = root;
  for (const part of abs.slice(root.length).split(sep).filter(Boolean)) {
    cur = join(cur, part);
    let st;
    try {
      st = lstatSync(cur);
    } catch {
      throw new Error(`not found: ${shown(cur)}`);
    }
    if (st.isSymbolicLink()) throw new Error(`${shown(cur)} is a symlink`);
  }
}
/** Open a regular file (no symlink anywhere on its path), bounded in size. @param {string} path @param {number} maxBytes */
function openBounded(path, maxBytes) {
  assertNoSymlink(path);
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
function readArtifact(path, maxBytes = LIMITS.artifactBytes) {
  try {
    const value = JSON.parse(readBounded(path, maxBytes).toString("utf8"));
    if (depthExceeds(value, LIMITS.depth)) return { value: null, error: `${basename(path)} nests deeper than ${LIMITS.depth}` };
    return { value, error: null };
  } catch (error) {
    return { value: null, error: errText(error) };
  }
}

/**
 * Stream one JSONL file line by line within the byte and line limits. Each
 * line goes to `onLine` as text; an over-long line goes to `onLong` (or throws).
 * @param {string} path @param {number} budget @param {(text: string, line: number) => void} onLine
 * @param {((line: number) => void) | null} [onLong]
 * @param {(fd: number, buf: Buffer, off: number, len: number, pos: number) => number} [read] the read call (a test seam)
 * @returns {number} bytes read
 */
export function streamLines(path, budget, onLine, onLong = null, read = readSync) {
  if (!path.endsWith(".jsonl")) throw new Error(`${shown(path)} is not a .jsonl file`);
  const { fd, size } = openBounded(path, budget);
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    /** @type {Buffer[]} */
    let parts = [];
    let partBytes = 0;
    let tooLong = false;
    let line = 0;
    let offset = 0;
    const tooLongAt = () => {
      if (!onLong) throw new Error(`${shown(path)}:${line + 1} is longer than ${LIMITS.lineBytes} bytes`);
      tooLong = true;
      parts = [];
    };
    for (;;) {
      const n = read(fd, chunk, 0, chunk.length, offset);
      if (n === 0) break;
      offset += n;
      if (offset > size) throw new Error(`${shown(path)} grew while being read`);
      let start = 0;
      for (let i = 0; i < n; i++) {
        if (chunk[i] !== 0x0a) continue;
        partBytes += i - start;
        if (partBytes > LIMITS.lineBytes && !tooLong) tooLongAt();
        if (!tooLong) parts.push(Buffer.from(chunk.subarray(start, i)));
        line++;
        if (tooLong) onLong?.(line);
        else onLine(Buffer.concat(parts).toString("utf8"), line);
        parts = [];
        partBytes = 0;
        tooLong = false;
        start = i + 1;
      }
      if (start < n) {
        partBytes += n - start;
        if (partBytes > LIMITS.lineBytes && !tooLong) tooLongAt();
        if (!tooLong) parts.push(Buffer.from(chunk.subarray(start, n)));
      }
    }
    if (offset !== size) throw new Error(`${shown(path)} changed size while being read`);
    if (partBytes > 0) throw new Error(`${shown(path)}:${line + 1} has no final newline`);
    return size;
  } finally {
    closeSync(fd);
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

/** Session root, campaign dir or campaign/trace.jsonl -> the paths the checker reads. @param {string} target */
function locate(target) {
  const abs = resolve(target);
  assertNoSymlink(abs);
  const st = lstatSync(abs);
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
  assertNoSymlink(campaignDir);
  if (!lstatSync(campaignDir).isDirectory()) throw new Error(`${shown(campaignDir)} is not a campaign directory`);
  const sessionRoot = basename(campaignDir) === "campaign" ? dirname(campaignDir) : null;
  return { tracePath: join(campaignDir, "trace.jsonl"), campaignDir, sessionRoot };
}

// ---------- fold through the U0b CLI ----------

/**
 * Parse a campaign-store JSONL buffer record by record within the bounds (line length, JSON, record, nesting).
 * @param {Buffer} buf @param {string} name @param {(o: Record<string, any>, line: number) => void} each
 */
function parseStoreBuffer(buf, name, each) {
  if (buf.length === 0) return;
  if (buf[buf.length - 1] !== 0x0a) throw new Error(`${name} has no final newline`);
  let start = 0;
  let line = 0;
  while (start < buf.length) {
    const end = buf.indexOf(0x0a, start);
    line++;
    if (end - start > LIMITS.lineBytes) throw new Error(`${name}:${line} is longer than ${LIMITS.lineBytes} bytes`);
    const text = buf.subarray(start, end).toString("utf8");
    start = end + 1;
    /** @type {unknown} */
    let o;
    try {
      o = JSON.parse(text);
    } catch {
      throw new Error(`${name}:${line} is not JSON`);
    }
    if (!isObj(o)) throw new Error(`${name}:${line} is not a record`);
    if (depthExceeds(o, LIMITS.depth)) throw new Error(`${name}:${line} nests deeper than ${LIMITS.depth}`);
    each(o, line);
  }
}

/** @param {string} flag @param {string} tracePath */
function runSkillZero(flag, tracePath) {
  const r = spawnSync(process.execPath, [SKILL_ZERO, flag, tracePath], { cwd: REPO, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: (r.stderr ?? "").trim() };
}

/**
 * Fold the trace: read it once, parse the entries judged from those bytes, verify and explain the file with
 * skill-zero, and require the file to hold the same bytes afterwards. `io` exists for tests (a read or a run that
 * races the file); the checker always uses the defaults.
 * @param {string} tracePath
 * @param {{ read?: (path: string, maxBytes: number) => Buffer, run?: typeof runSkillZero }} [io]
 * @returns {{ valid: false, error: string } | { valid: true, state: string, trace: Trace, explanations: Map<number, string> }}
 */
export function fold(tracePath, io = {}) {
  const read = io.read ?? readBounded;
  const run = io.run ?? runSkillZero;
  /** @type {Entry[]} */
  const entries = [];
  /** @type {unknown[]} */
  const events = [];
  const evidencePath = join(dirname(tracePath), "evidence.jsonl");
  let before;
  let evidenceBefore;
  try {
    // One read of the trace: the entries judged below are parsed from exactly these bytes, which are the bytes
    // compared after skill-zero has verified the file. evidence.jsonl, which skill-zero reads too, is read and
    // compared the same way (each read refuses a symlink anywhere on the path).
    before = read(tracePath, LIMITS.traceBytes);
    parseStoreBuffer(before, "trace.jsonl", (o, line) => {
      if (o.seq !== line - 1 || !isObj(o.entry) || o.entry.seq !== line - 1) throw new Error(`trace.jsonl:${line} is out of sequence`);
      entries.push(/** @type {Entry} */ (o.entry));
      events.push(o.event);
    });
    evidenceBefore = read(evidencePath, LIMITS.traceBytes);
    parseStoreBuffer(evidenceBefore, "evidence.jsonl", () => {});
  } catch (error) {
    return { valid: false, error: errText(error) };
  }
  const verify = run("--campaign-verify", tracePath);
  const explain = verify.status === 0 ? run("--campaign-explain", tracePath) : null;
  try {
    if (!before.equals(read(tracePath, LIMITS.traceBytes))) return { valid: false, error: "the trace changed while it was being checked" };
    if (!evidenceBefore.equals(read(evidencePath, LIMITS.traceBytes))) return { valid: false, error: "evidence.jsonl changed while it was being checked" };
  } catch (error) {
    return { valid: false, error: errText(error) };
  }
  if (verify.status !== 0) return { valid: false, error: verify.stderr ? `--campaign-verify exited ${verify.status} (stderr ${textDigest(verify.stderr)}; run it to read it)` : `--campaign-verify exited ${verify.status}` };
  /** @type {any} */
  let summary;
  try {
    summary = JSON.parse(verify.stdout);
  } catch {
    return { valid: false, error: "--campaign-verify printed no JSON summary" };
  }
  if (!explain || explain.status !== 0) return { valid: false, error: explain?.stderr ? `--campaign-explain failed (stderr ${textDigest(explain.stderr)})` : "--campaign-explain failed" };
  /** @type {Map<number, string>} */
  const explanations = new Map();
  for (const line of explain.stdout.split("\n")) {
    const m = /^\[(\d+)\] (.*)$/.exec(line);
    if (m) explanations.set(Number(m[1]), textDigest(m[2]));
  }
  if (!isObj(summary) || summary.valid !== true || summary.traceLength !== entries.length) {
    return { valid: false, error: "--campaign-verify summary does not match the trace" };
  }
  if (explanations.size !== entries.length || entries.some((_, i) => !explanations.has(i))) return { valid: false, error: "--campaign-explain did not explain exactly entries 0..n-1" };
  return { valid: true, state: summary.state, trace: { entries, events }, explanations };
}

// ---------- operator provenance ----------

/** @param {Entry | undefined} e */
function proofGradeOperator(e) {
  return (
    e !== undefined &&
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
 * Operator records (the operator log's shape, `OperatorLogEntry` in
 * skill-summon/src/campaign/operator.ts) are identified by what they are: an op
 * from the operator vocabulary, or an elicitation action. An accepted record
 * must agree with its trace entry and event on every decision-bearing field:
 *
 *   record field        trace source (entry = entries[seq], event = events[seq])
 *   seq                 entry exists, channel operator, accepted, proof-grade
 *   op                  event.op and entry.trigger
 *   charterRevision     entry.charterRevision
 *   decision            decide: event.action (approve | decline); amend: "amend"; answer: absent
 *   attribution         entry.attribution
 *   channel             entry.operatorChannel
 *   multiplexed, optIn  entry.multiplexed, entry.optIn (both false)
 *   elicitationAction   "accept"
 *   refused             false
 *   reason              absent (it explains refusals)
 *   charterSha256,      decide and amend: when charter.json is verified against the trace and holds
 *   shortDigest         charterRevision, its charterSha256 / shortDigest; otherwise bound by charterRevision
 *                       only (an unusable charter.json is MISSING on the manifest steps, not NOT THE PROOF).
 *                       answer: no charterSha256; shortDigest is the incident's (its incidents.json record's
 *                       digest, else the sha of the incident in force), when incidents.json verifies
 *                       (operator.ts executeOperatorAnswer)
 *   recordedAt          not decision-bearing (a clock reading)
 *
 * Any other field fails closed as unmapped. A record that was not accepted must
 * be a cancelled or declined form, or the record of a refused trace row of the
 * same op; it changes no state.
 */
const RECORD_FIELDS = new Set(["seq", "op", "decision", "charterRevision", "charterSha256", "shortDigest", "attribution", "channel", "multiplexed", "optIn", "elicitationAction", "accepted", "refused", "reason", "recordedAt"]);
/** @param {Record<string, any>} r @param {Trace} trace @returns {string[]} */
function checkOperatorRecord(r, trace) {
  /** @type {string[]} */
  const out = [];
  if (r.channel !== V.OPERATOR_CHANNEL_MCP_ELICITATION || r.attribution !== V.OPERATOR_ATTRIBUTION || r.multiplexed !== false || r.optIn !== false) {
    out.push("operator record without complete non-multiplexed mcp-elicitation provenance");
  }
  if (typeof r.op !== "string" || !OPERATOR_OPS.includes(r.op)) out.push("operator record without an operator op");
  if (!Number.isSafeInteger(r.seq)) out.push("operator record without a seq");
  if (typeof r.elicitationAction !== "string" || !(/** @type {string[]} */ (Object.values(V.ElicitationActions))).includes(r.elicitationAction)) out.push("operator record without a valid elicitation action");
  for (const k of Object.keys(r)) if (!RECORD_FIELDS.has(k)) out.push(`operator record field ${textDigest(k)} is not in the mapping`);
  if (out.length > 0) return out;
  const t = trace.entries[r.seq];
  const ev = trace.events[r.seq];
  if (r.accepted === true) {
    if (!t || !proofGradeOperator(t) || t.accepted !== true || !isObj(ev)) return ["accepted operator record without a proof-grade accepted trace entry at its seq"];
    if (ev.op !== r.op || t.trigger !== r.op) out.push(`accepted operator record op ${r.op} disagrees with the trace (${opLabel(ev.op)} / ${t.trigger})`);
    if (r.charterRevision !== t.charterRevision) out.push("accepted operator record charterRevision disagrees with the trace");
    const decision = r.op === O.decide ? ev.action : r.op === O.amend ? O.amend : undefined;
    if (r.decision !== decision) out.push(`accepted operator record decision ${String(r.decision)} disagrees with the trace (${String(decision)})`);
    if (r.attribution !== t.attribution || r.channel !== t.operatorChannel || r.multiplexed !== t.multiplexed || r.optIn !== t.optIn) out.push("accepted operator record provenance disagrees with the trace entry");
    if (r.elicitationAction !== V.ElicitationActions.accept) out.push("accepted operator record whose form was not accepted");
    if (r.refused !== false) out.push("accepted operator record marked refused");
    if ("reason" in r) out.push("accepted operator record with a refusal reason");
    if (r.op === O.answer) {
      // An answer's shortDigest is its incident's (operator.ts), and it carries no charterSha256.
      if ("charterSha256" in r) out.push("accepted answer record with a charterSha256");
      const expected = answerDigestAt(trace, r.seq);
      if ("shortDigest" in r && expected !== null && r.shortDigest !== expected) out.push("accepted answer record shortDigest disagrees with its incident's digest");
      return out;
    }
    // decide and amend carry the charter's digests: compared only with a charter.json verified against the trace and
    // of the record's revision. A missing, unreadable or stale charter.json is an artifact problem, reported as
    // MISSING on the steps that use the manifest, not a provenance disagreement.
    const c = trace.charter;
    if (isObj(c) && trace.charterRevision === r.charterRevision) {
      if ("charterSha256" in r && r.charterSha256 !== c.charterSha256) out.push("accepted operator record charterSha256 disagrees with charter.json");
      if ("shortDigest" in r && r.shortDigest !== c.shortDigest) out.push("accepted operator record shortDigest disagrees with charter.json");
    }
    return out;
  }
  if (r.accepted !== false) return ["operator record that does not say whether it was accepted"];
  // What changed no state (operator.ts): a cancelled or declined form; a decline the person chose inside an accepted
  // decide or amend form (`operator-declined-approval`, no trace entry, so its seq names no entry of its own); or
  // the record of a refused trace row of the same op.
  const cancelled = r.elicitationAction === V.ElicitationActions.cancel || r.elicitationAction === V.ElicitationActions.decline;
  const declinedInForm = r.elicitationAction === V.ElicitationActions.accept && r.decision === V.OperatorDecisionChoices.decline &&
    r.reason === "operator-declined-approval" && r.refused === false && (r.op === O.decide || r.op === O.amend);
  const refusedRow = t !== undefined && t.channel === "operator" && t.accepted === false && t.trigger === r.op && proofGradeOperator(t);
  if (!cancelled && !declinedInForm && !refusedRow) out.push("unaccepted operator record that is neither a cancelled or declined form, a decline chosen in the form, nor a refused trace row");
  return out;
}

/**
 * An operator tool result (op from the operator vocabulary, `ok` boolean). Its
 * decision-bearing fields map to the trace: `entry` (an operator entry, checked as
 * itself) of a trigger the op allows; `operatorEntry` (checked as a record) with
 * the same seq; `decision` and `elicitationAction` equal to the record's; for
 * answer, `incidentId` and `answer` equal to the event's; for an amendment,
 * `charter` equal to the event's. A result without an entry must be a refusal
 * whose record, if any, was not accepted, and reports no decision otherwise.
 * @param {Record<string, any>} v @param {Trace} trace @returns {string[]}
 */
function checkOperatorResult(v, trace) {
  /** @type {string[]} */
  const out = [];
  const r = v.operatorEntry;
  if ("entry" in v) {
    const e = v.entry;
    if (!isObj(e) || e.channel !== "operator" || !Number.isSafeInteger(e.seq)) return ["operator result whose entry is not an operator entry"];
    const triggers = v.op === O.decide ? [O.decide, O.amend] : [v.op];
    if (!triggers.includes(e.trigger)) out.push(`operator ${v.op} result with a ${e.trigger} entry`);
    if (!isObj(r) || r.seq !== e.seq) out.push("operator result without its operator record");
    if (isObj(r)) {
      if ("decision" in v && v.decision !== r.decision) out.push("operator result decision disagrees with its record");
      if ("elicitationAction" in v && v.elicitationAction !== r.elicitationAction) out.push("operator result elicitation action disagrees with its record");
    }
    const ev = trace.events[e.seq];
    if (v.op === O.answer && (!isObj(ev) || v.incidentId !== ev.incidentId || v.answer !== ev.answer)) out.push("answer result whose incident or answer disagrees with the trace event");
    if (e.trigger === O.amend && "charter" in v && (!isObj(ev) || !deepEqual(v.charter, ev.charter))) out.push("amendment result whose charter disagrees with the trace event");
    return out;
  }
  if (v.ok === true) out.push("successful operator result without a trace entry");
  if (isObj(r) && r.accepted !== false) out.push("operator result with an accepted record but no trace entry");
  if (!isObj(r) && ("decision" in v || "elicitationAction" in v || "answer" in v)) out.push("operator result that reports a decision without a record");
  // A no-decision result (operator.ts: a cancelled or declined form, a decline chosen in the form; it carries no
  // op) says what its record says.
  if (isObj(r) && "decision" in v && v.decision !== r.decision) out.push("operator result decision disagrees with its record");
  if (isObj(r) && "elicitationAction" in v && v.elicitationAction !== r.elicitationAction) out.push("operator result elicitation action disagrees with its record");
  if (isObj(r) && "reason" in v && v.reason !== r.reason) out.push("operator result reason disagrees with its record");
  return out;
}

/**
 * The generic provenance pass over every value of one value tree. Strings are
 * scanned as text, and parsed as JSON (whole, then line by line) where they
 * parse; parsed values are walked like the rest. The walk is iterative and
 * shares one node budget.
 * @param {unknown} root @param {string} where @param {Trace} trace @param {ProofFlag[]} flags @param {{ nodes: number }} budget
 */
function scanValue(root, where, trace, flags, budget) {
  const { entries, events } = trace;
  /** @param {string[]} reasons @param {number | null} seq */
  const flag = (reasons, seq = null) => flags.push({ seq, where, reasons });
  /** Values to walk, each with whether it sits under a free-text field of a parsed result. @type {[unknown, boolean][]} */
  const stack = [[root, false]];
  while (stack.length > 0) {
    if (++budget.nodes > LIMITS.nodes) {
      flag([`more than ${LIMITS.nodes} JSON values; the log could not be scanned whole for operator evidence`]);
      return;
    }
    const [v, free] = /** @type {[unknown, boolean]} */ (stack.pop());
    // Text the agent or the person wrote, echoed inside a parsed result, is not operator evidence (D-075): the text
    // patterns do not apply to a free field's own strings. A free string that parses whole as JSON is a structure,
    // not a mention, and is walked with every check; objects below a free field are never free themselves.
    if (typeof v === "string" && free) {
      const whole = tryJson(v);
      if (whole.ok && (isObj(whole.value) || Array.isArray(whole.value))) stack.push([whole.value, false]);
      continue;
    }
    if (typeof v === "string") {
      // The text patterns apply to text that is not JSON: a plain string, or what is left of a string once the JSON
      // in it is parsed. Parsed JSON is walked as values (with the free-text fields above exempt).
      if (!OPERATOR_TEXT.test(v) && !/[{[]/.test(v)) {
        if (MULTIPLEXED_TEXT.test(v)) flag(["multiplexed or opt-in operator channel named in the text"]);
        continue;
      }
      // Parse the string whole; else every balanced JSON value in it, across lines (pretty-printed JSON with a note
      // around it); else what is left, line by line. Operator-looking text left over that does not parse cannot be
      // joined: one flag for the whole string, however many lines it spans.
      const whole = tryJson(v);
      if (whole.ok) {
        stack.push([whole.value, false]);
        continue;
      }
      const { values, rest } = jsonValuesIn(v);
      for (const x of values) stack.push([x, false]);
      let unreadable = false;
      let unparsedText = false;
      for (const piece of rest.split("\n")) {
        const p = piece.trim();
        // A JSON value may follow a prefix on the line ("[note] {...}"): try from the first brace too.
        /** @type {{ ok: boolean, value: unknown }} */
        let parsed = { ok: false, value: null };
        let from = 0;
        for (const start of new Set([0, p.indexOf("{"), p.indexOf("[")])) {
          if (start < 0 || !"{[".includes(p.charAt(start))) continue;
          parsed = tryJson(p.slice(start));
          from = start;
          if (parsed.ok) break;
        }
        if (parsed.ok) {
          stack.push([parsed.value, false]);
          if (MULTIPLEXED_TEXT.test(p.slice(0, from))) unparsedText = true; // the prefix is text
          continue;
        }
        if (OPERATOR_TEXT.test(p)) unreadable = true;
        if (MULTIPLEXED_TEXT.test(p)) unparsedText = true;
      }
      if (unparsedText) flag(["multiplexed or opt-in operator channel named in the text"]);
      if (unreadable) flag(["operator evidence in text that does not parse, so it cannot be joined to the trace"]);
      continue;
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) stack.push([v[i], free]);
      continue;
    }
    if (!isObj(v)) continue;
    /** @type {string[]} */
    const reasons = [];
    // Present with any value but exactly false: true, "true", null or anything else is not a clean channel.
    if ("multiplexed" in v && v.multiplexed !== false) reasons.push(`multiplexed: ${JSON.stringify(v.multiplexed)}`);
    if ("optIn" in v && v.optIn !== false) reasons.push(`optIn: ${JSON.stringify(v.optIn)}`);
    const seq = Number.isSafeInteger(v.seq) ? /** @type {number} */ (v.seq) : null;
    const verb = typeof v.op === "string" && OPERATOR_OPS.includes(v.op);
    if (v.channel === "operator") {
      // E1 / E2: an operator trace entry (it has a trigger) or event descriptor must be the trace's own, and proof-grade.
      const asEntry = "trigger" in v && seq !== null && entries[seq] !== undefined && deepEqual(entries[seq], v) && proofGradeOperator(entries[seq]);
      const asEvent = !("trigger" in v) && events.some((ev, i) => deepEqual(ev, v) && proofGradeOperator(entries[i]));
      if (!asEntry && !asEvent) reasons.push("operator entry that is not a proof-grade entry of this trace");
    } else if (typeof v.ok === "boolean" && (verb || "noDecision" in v || "operatorEntry" in v)) {
      // An operator result: with its op, or a no-decision result, which the product sends without one.
      reasons.push(...checkOperatorResult(v, trace));
    } else if (verb || "elicitationAction" in v) {
      reasons.push(...checkOperatorRecord(v, trace));
    } else if ("attribution" in v || "operatorChannel" in v) {
      // A provenance block (e.g. an answered incident's answerProvenance): what it says must be clean.
      if (
        ("attribution" in v && v.attribution !== V.OPERATOR_ATTRIBUTION) ||
        ("operatorChannel" in v && v.operatorChannel !== V.OPERATOR_CHANNEL_MCP_ELICITATION) ||
        ("multiplexed" in v && v.multiplexed !== false) || ("optIn" in v && v.optIn !== false)
      ) {
        reasons.push("operator provenance that is not non-multiplexed mcp-elicitation");
      }
    }
    if (reasons.length > 0) flag(reasons, seq);
    for (const k in v) if (Object.hasOwn(v, k)) stack.push([v[k], FREE_TEXT_FIELDS.has(k)]);
  }
}
/**
 * The balanced top-level JSON objects and arrays in a string, found in one pass (strings and escapes respected
 * inside a value), and the text outside the ones that parse. A value that never closes (a truncated result) is
 * left in the rest, whole.
 * @param {string} s @returns {{ values: unknown[], rest: string }}
 */
function jsonValuesIn(s) {
  /** @type {unknown[]} */
  const values = [];
  /** @type {string[]} */
  const rest = [];
  let from = 0;
  let start = -1;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (depth > 0 && inString) {
      if (ch === 0x5c) i++;
      else if (ch === 0x22) inString = false;
      continue;
    }
    if (ch === 0x7b || ch === 0x5b) {
      if (depth === 0) start = i;
      depth++;
    } else if (depth > 0 && ch === 0x22) {
      inString = true;
    } else if (depth > 0 && (ch === 0x7d || ch === 0x5d)) {
      depth--;
      if (depth === 0) {
        const t = tryJson(s.slice(start, i + 1));
        if (t.ok) {
          values.push(t.value);
          rest.push(s.slice(from, start));
          from = i + 1;
        }
      }
    }
  }
  rest.push(s.slice(from));
  return { values, rest: rest.join("\n") };
}
/** @param {string} s @returns {{ ok: true, value: unknown } | { ok: false, value: null }} */
function tryJson(s) {
  if (s.length > LIMITS.lineBytes) return { ok: false, value: null };
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false, value: null };
  }
}

/**
 * Walk the operator-evidence sources of every session log (threat model above):
 * results of the campaign and summon tools (and results whose call is missing),
 * and Skill Heaven's own hook output. Two passes over the files: the first learns
 * which tool each tool_use id belongs to, the second scans the sources. Runs on its
 * own, whatever the strict reader and the join decide; a log it cannot read whole
 * is itself a flag. @param {string[]} files @param {Trace} trace @returns {ProofFlag[]}
 */
export function provenancePass(files, trace) {
  /** @type {ProofFlag[]} */
  const flags = [];
  const budget = { nodes: 0 };
  /** tool_use id -> whether that tool is a source. @type {Map<string, boolean>} */
  const toolOf = new Map();
  /** tool_use ids that appear more than once: their results cannot be attributed, so they are sources. @type {Set<string>} */
  const ambiguous = new Set();
  /** @param {string} at @param {string} file @param {(text: string, line: number) => void} each */
  const readAll = (at, file, each) => {
    try {
      streamLines(file, LIMITS.logBytes, each, (line) =>
        flags.push({ seq: null, where: `session log ${at}:${line}`, reasons: ["a line too long to tell whether it carries operator evidence"] }));
    } catch (error) {
      flags.push({ seq: null, where: `session log ${at}`, reasons: [`could not be read whole to scan it for operator evidence: ${errText(error)}`] });
    }
  };
  let total = 0;
  for (const file of files) {
    try {
      total += openBoundedSize(file);
    } catch {
      // reported by readAll below
    }
  }
  if (total > LIMITS.logBytes) {
    flags.push({ seq: null, where: "session logs", reasons: [`larger than ${LIMITS.logBytes} bytes together; could not be scanned whole for operator evidence`] });
    return flags;
  }
  /** Our hook runs' injected context, by output key. @type {Set<string>} */
  const ourOutputs = new Set();
  const seenFirst = makeDedup();
  for (const file of files) {
    readAll(shown(file), file, (text) => {
      const r = tryJson(text);
      // A replay registers nothing again (its tool_use ids are the first copy's); a conflict is kept and flagged.
      const copy = r.ok ? seenFirst(r.value) : "first";
      if (copy === "replay") return;
      if (copy === "conflict") {
        flags.push({ seq: null, where: `session log ${shown(file)}`, reasons: [`record uuid ${/** @type {any} */ (r.value).uuid} appears again with different content`] });
      }
      if (r.ok && isObj(r.value) && r.value.type === "attachment" && isObj(r.value.attachment) && typeof r.value.attachment.command === "string" &&
        OUR_HOOK_COMMAND.test(r.value.attachment.command)) {
        const key = hookOutputKey(r.value.attachment);
        if (key !== null) ourOutputs.add(key);
      }
      if (!r.ok || !isObj(r.value) || r.value.type !== "assistant" || !isObj(r.value.message) || !Array.isArray(r.value.message.content)) return;
      for (const b of r.value.message.content) {
        if (!isObj(b) || b.type !== "tool_use" || typeof b.id !== "string") continue;
        if (toolOf.has(b.id)) ambiguous.add(b.id);
        toolOf.set(b.id, toolOf.get(b.id) === true || isOurTool(b.name));
      }
    });
  }
  for (const id of ambiguous) {
    flags.push({ seq: null, where: "session log", reasons: [`tool_use id ${id} appears more than once, so its results cannot be attributed to one tool`] });
  }
  const seenSecond = makeDedup();
  for (const file of files) {
    const at = shown(file);
    readAll(at, file, (text, line) => {
      const where = `session log ${at}:${line}`;
      const r = tryJson(text);
      // A replay's sources are scanned too: its rewritten toolUseResult copy may differ from the first copy's.
      if (r.ok && seenSecond(r.value) === "replay" && !(isObj(r.value) && "toolUseResult" in r.value)) return;
      if (!r.ok || !isObj(r.value)) {
        // Not a record: it cannot be told apart from a source. It fails closed, and its text is scanned too.
        flags.push({ seq: null, where, reasons: ["a line that is not a JSON record cannot be told apart from a source"] });
        scanValue(text, where, trace, flags, budget);
        return;
      }
      const e = r.value;
      if (e.type === "attachment" && isObj(e.attachment)) {
        const a = e.attachment;
        const ourRun = typeof a.command === "string" && OUR_HOOK_COMMAND.test(a.command);
        const ourContext = a.type === "hook_additional_context" && ourOutputs.has(JSON.stringify(a.content));
        if (ourRun || ourContext) scanValue(a, `${where} (Skill Heaven hook output)`, trace, flags, budget);
        return;
      }
      if (e.type !== "user" || !isObj(e.message) || !Array.isArray(e.message.content)) return;
      let source = false;
      for (const b of e.message.content) {
        if (!isObj(b) || b.type !== "tool_result") continue;
        const ours = typeof b.tool_use_id !== "string" || !toolOf.has(b.tool_use_id) || toolOf.get(b.tool_use_id) === true || ambiguous.has(b.tool_use_id);
        if (!ours) continue;
        source = true;
        scanValue(b.content, `${where} (campaign/summon tool result)`, trace, flags, budget);
      }
      if (source && "toolUseResult" in e) scanValue(e.toolUseResult, `${where} (campaign/summon tool result copy)`, trace, flags, budget);
    });
  }
  // One flag per place and reason.
  const seen = new Set();
  return flags.filter((f) => {
    const k = `${f.where}|${f.seq}|${f.reasons.join(",")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
/** The size of a log file, through the same path checks as reading it. @param {string} path */
function openBoundedSize(path) {
  const { fd, size } = openBounded(path, Number.MAX_SAFE_INTEGER);
  closeSync(fd);
  return size;
}

// ---------- harness session log: strict structural read ----------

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
 * Strict structural read of the harness log(s). Throws on the first problem:
 * an unusable log is rejected, not partly read.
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
  let pos = 0;
  let budget = LIMITS.logBytes;
  const seen = makeDedup();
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
      if (seen(raw) === "replay") return;
      const e = raw;
      pos++;
      /** @type {Where} */
      const where = { pos, file: shownFile, line, sid: typeof e.sessionId === "string" ? e.sessionId : null };
      if (e.type === "system" && e.subtype === "compact_boundary") {
        const trigger = isObj(e.compactMetadata) && typeof e.compactMetadata.trigger === "string" ? e.compactMetadata.trigger : null;
        markers.push({ ...where, kind: "compact", trigger });
      } else if (e.type === "attachment" && isObj(e.attachment)) {
        const a = e.attachment;
        if (a.type === "hook_success" && typeof a.hookName === "string" && a.hookName.startsWith("SessionStart:")) {
          const ours = typeof a.command === "string" && OUR_HOOK_COMMAND.test(a.command);
          hooks.push({ ...where, kind: "hook", hook: a.hookName, ours, outputKey: hookOutputKey(a) });
          if (ours && a.hookName === "SessionStart:resume") markers.push({ ...where, kind: "resume", trigger: null });
        }
        if (a.type === "hook_additional_context") {
          /** @type {string[]} */
          const lines = [];
          for (const l of Array.isArray(a.content) ? a.content : [a.content]) if (typeof l === "string") lines.push(...l.split("\n"));
          const digestLines = lines.filter((l) => l.startsWith(DIGEST_PREFIX));
          const noteLines = lines.filter((l) => l.startsWith(QUEUE_NOTE_PREFIX));
          hooks.push({
            ...where,
            kind: "context",
            hook: typeof a.hookName === "string" ? a.hookName : "",
            contentKey: JSON.stringify(a.content),
            digest: digestLines.length > 0,
            queueNote: noteLines.length > 0,
            digestLines,
            noteLines,
          });
        }
      } else if (e.type === "assistant" && isObj(e.message) && Array.isArray(e.message.content)) {
        for (const b of e.message.content) {
          if (!isObj(b) || b.type !== "tool_use") continue;
          if (typeof b.id !== "string" || b.id === "") throw new Error(`${at} has a tool_use without an id`);
          const tool = typeof b.name !== "string" ? null : CAMPAIGN_TOOL.test(b.name) ? "campaign" : SUMMON_TOOL.test(b.name) ? "summon" : null;
          if (callById.has(b.id) || otherToolUses.has(b.id)) throw new Error(`${at} repeats tool_use id ${b.id}`);
          if (!tool) {
            // Another tool's call; its result may have been read first (a call and its result split across logs).
            otherToolUses.add(b.id);
            earlyResults.delete(b.id);
            continue;
          }
          if (earlyResults.has(b.id)) throw new Error(`${at}: the result of tool_use ${b.id} came before the call`);
          /** @type {Call} */
          const call = {
            ...where, id: b.id, tool,
            op: isObj(b.input) && typeof b.input.op === "string" ? b.input.op : null,
            query: isObj(b.input) && typeof b.input.query === "string" ? b.input.query : null,
            result: null, seq: null, extraSeqs: [],
          };
          calls.push(call);
          callById.set(b.id, call);
        }
      } else if (e.type === "user" && isObj(e.message)) {
        const c = e.message.content;
        const results = Array.isArray(c) ? c.filter((b) => isObj(b) && b.type === "tool_result") : [];
        if (results.length === 0) {
          const text = promptText(c);
          // A person's own message, not a command echo, command output, compact summary or meta record.
          const genuine = e.isMeta !== true && e.isCompactSummary !== true && !/^\s*<(?:command-|local-command-)/.test(text);
          prompts.push({ ...where, summonCommand: SUMMON_COMMAND.test(text), genuine });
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
          const parsed = tryJson(firstText(r.content) ?? "");
          if (!isError && !(parsed.ok && isObj(parsed.value))) throw new Error(`${at}: the ${call.tool} result is not a JSON object`);
          call.result = { ...where, isError, parsed: parsed.ok && isObj(parsed.value) ? parsed.value : null };
        }
      }
    });
  }
  const unanswered = calls.find((c) => c.result === null);
  if (unanswered) throw new Error(`${unanswered.file}:${unanswered.line}: ${unanswered.tool} call ${unanswered.id} has no result`);
  const orphan = [...earlyResults][0];
  if (orphan !== undefined) throw new Error(`a tool result (tool_use ${orphan}) has no call anywhere in the log`);
  return { files: files.map(shown), markers, calls, prompts, hooks };
}

/**
 * The total join. Every campaign call's result must match its op; every
 * trace-producing result joins exactly one trace entry whose trigger the op
 * allows, one to one and in order. Throws on anything else.
 * @param {Harness} h @param {Entry[]} entries
 */
function joinHarness(h, entries) {
  /** @type {Set<number>} */
  const taken = new Set();
  /** @param {Call} c @param {unknown} v @param {readonly string[]} triggers @param {string} label */
  const pinEntry = (c, v, triggers, label) => {
    const at = `${c.file}:${c.line}`;
    if (!isObj(v) || !Number.isSafeInteger(v.seq)) throw new Error(`${at}: ${label} has no valid seq`);
    const t = entries[v.seq];
    if (!t || !deepEqual(t, v)) throw new Error(`${at}: ${label} seq ${v.seq} is not that entry of this trace`);
    if (!triggers.includes(t.trigger)) throw new Error(`${at}: a ${c.op} result returned a ${t.trigger} entry (seq ${v.seq})`);
    if (taken.has(v.seq)) throw new Error(`${at}: seq ${v.seq} is joined twice`);
    taken.add(v.seq);
    return /** @type {number} */ (v.seq);
  };
  /** Joins left for a second pass: next by unit, and the no-entry next shapes. @type {{ call: Call, unit: string | null, optional: boolean }[]} */
  const deferred = [];
  for (const c of h.calls) {
    if (c.tool !== "campaign" || !c.result) continue;
    const at = `${c.file}:${c.line}`;
    if (c.op === null || !Object.hasOwn(ENTRY_TRIGGERS, c.op)) {
      if (!c.result.isError && c.result.parsed?.ok !== false) throw new Error(`${at}: a campaign call with op ${opLabel(c.op)} succeeded`);
      continue;
    }
    const triggers = /** @type {readonly string[]} */ (ENTRY_TRIGGERS[c.op]);
    const res = c.result.parsed;
    if (res === null) continue; // an error result that is not JSON: no shape, nothing to join
    checkResultSchema(c, res);
    if ("op" in res && res.op !== c.op && !(c.op === O.decide && res.op === O.amend)) throw new Error(`${at}: a ${c.op} call returned a ${opLabel(res.op)} result`);
    if ("checkpointEntry" in res) c.extraSeqs.push(pinEntry(c, res.checkpointEntry, [A.checkpoint], "checkpointEntry"));
    if ("entry" in res) {
      c.seq = pinEntry(c, res.entry, triggers, "entry");
      continue;
    }
    if (c.result.isError || res.ok !== true) continue; // a refusal with no entry produced nothing
    // A success without an entry: only these shapes produce no entry, or are joined below.
    if (c.op === A.status) continue;
    if (c.op === A.next) {
      if (isObj(res.unit)) {
        if (typeof res.unit.id !== "string") throw new Error(`${at}: next returned a unit without an id`);
        deferred.push({ call: c, unit: res.unit.id, optional: false });
      } else if (res.unit === null) {
        deferred.push({ call: c, unit: null, optional: true });
      } else throw new Error(`${at}: next succeeded without a unit field`);
      continue;
    }
    if (c.op === A.checkpoint && res.checkpointWritten === false && isObj(res.queue)) {
      deferred.push({ call: c, unit: null, optional: false }); // the pre-decision regroup appends a next entry
      continue;
    }
    if (c.op === A.report && res.outcome === RETRIEVAL_REFUSAL && !("unit" in res)) continue; // no unit, nothing appended
    throw new Error(`${at}: a successful ${c.op} result joins no trace entry`);
  }
  // Calls that must join go first, in log order; then the optional ones (a next that returned no unit and may have
  // written nothing), so an optional call never takes an entry a later call needs.
  for (const { call: c, unit, optional } of [...deferred.filter((d) => !d.optional), ...deferred.filter((d) => d.optional)]) {
    // Every earlier call's entries bound the window, including the checkpoint entry of a call whose own entry is
    // null (a refused next that still wrote a checkpoint), and so do this call's own checkpoint entries.
    let lo = lastPinnedBefore(h, c.pos);
    for (const s of c.extraSeqs) lo = Math.max(lo, s);
    const hiCall = firstPinnedAfter(h, c.pos);
    const hi = hiCall ? firstSeq(hiCall) : entries.length;
    const candidates = entries.filter(
      // A successful next writes only accepted entries (ops/next.ts); its refused person-required entry belongs to a
      // refusal result, which is never deferred.
      (e) => e.seq > lo && e.seq < hi && !taken.has(e.seq) && e.trigger === A.next && e.accepted && (unit === null ? e.workUnit === null : e.workUnit === unit),
    );
    if (candidates.length === 0 && optional) continue;
    if (candidates.length === 0) {
      throw new Error(`${c.file}:${c.line}: ${c.op} ${unit === null ? "without a unit" : `for unit ${unit}`} matches no trace entry between seq ${lo} and ${hi}`);
    }
    // Deferred calls are assigned in log order, each taking the earliest unassigned candidate after every call
    // before it (assigned or not): two next calls in a row each get their own entry, in order.
    c.seq = /** @type {Entry} */ (candidates[0]).seq;
    taken.add(c.seq);
  }
  let last = -1;
  for (const c of h.calls) {
    for (const s of [...c.extraSeqs, ...(c.seq === null ? [] : [c.seq])]) {
      if (s <= last) throw new Error(`${c.file}:${c.line}: seq ${s} comes after seq ${last} in the log but before it in the trace`);
      last = s;
    }
  }
  // The same order must hold for the results' positions.
  let lastByResult = -1;
  for (const c of [...h.calls].sort((x, y) => (x.result?.pos ?? 0) - (y.result?.pos ?? 0))) {
    for (const s of [...c.extraSeqs, ...(c.seq === null ? [] : [c.seq])]) {
      if (s <= lastByResult) throw new Error(`${c.result?.file}:${c.result?.line}: the result joined to seq ${s} comes after the result joined to seq ${lastByResult}`);
      lastByResult = s;
    }
  }
  if (taken.size === 0) throw new Error("no campaign call in the log joins this trace");
}

/**
 * Success and refusal schemas of campaign results (skill-summon/src/campaign/ops/*.ts,
 * operator.ts). A success has `ok: true`, `refused: false`, the call's `op` and the
 * op's required fields; a refusal has `ok: false`, a boolean `refused`, and either
 * an error with a string code or a recorded no-decision (a cancelled or declined
 * form). Anything else rejects the log.
 * @param {Call} c @param {Record<string, any>} res
 */
function checkResultSchema(c, res) {
  const at = `${c.result?.file}:${c.result?.line}`;
  if (typeof res.ok !== "boolean") throw new Error(`${at}: a ${c.op} result has no boolean ok`);
  if (res.ok) {
    if (res.refused !== false) throw new Error(`${at}: a successful ${c.op} result is not marked refused: false`);
    if (res.op !== c.op && !(c.op === O.decide && res.op === O.amend)) throw new Error(`${at}: a successful ${c.op} result names op ${opLabel(res.op)}`);
    const required = /** @type {readonly string[]} */ (SUCCESS_FIELDS[/** @type {string} */ (c.op)] ?? []);
    const absent = required.filter((k) => !(k in res));
    if (absent.length > 0) throw new Error(`${at}: a successful ${c.op} result lacks ${absent.join(", ")}`);
    return;
  }
  if (typeof res.refused !== "boolean") throw new Error(`${at}: a ${c.op} refusal has no boolean refused`);
  const refusal = isObj(res.error) && typeof res.error.code === "string" && res.error.code !== "";
  const noDecision = res.noDecision === true && typeof res.elicitationAction === "string";
  if (!refusal && !noDecision) throw new Error(`${at}: a ${c.op} refusal has neither an error code nor a recorded no-decision`);
}

/** Every trace entry a call is joined to: its checkpoint entries (they come first), then its own entry. @param {Call} c @returns {number[]} */
const pinnedSeqs = (c) => [...c.extraSeqs, ...(c.seq === null ? [] : [c.seq])];
/** @param {Call} c @returns {number} */
const firstSeq = (c) => Math.min(...pinnedSeqs(c));
/** The last trace entry joined to any call before pos. @param {Harness} h @param {number} pos @returns {number} */
const lastPinnedBefore = (h, pos) => h.calls.reduce((m, c) => (c.pos < pos ? Math.max(m, ...pinnedSeqs(c)) : m), -1);
/** The first call after pos joined to any trace entry. @param {Harness} h @param {number} pos @returns {Call | null} */
const firstPinnedAfter = (h, pos) => h.calls.find((c) => c.pos > pos && pinnedSeqs(c).length > 0) ?? null;
/** @param {Harness} h @param {number} pos @returns {Call | null} */
const firstCampaignCallAfter = (h, pos) => h.calls.find((c) => c.pos > pos && c.tool === "campaign") ?? null;

// ---------- lenses ----------

/**
 * Check that `record` carries every lens in `keys` with a status from the
 * vocabulary, and tally the statuses.
 * @param {unknown} record @param {readonly string[]} keys @param {Readonly<Record<string, readonly string[]>>} allowed
 * @param {LensTally} tally @param {string} label @returns {string | null} problem
 */
function lensCoverage(record, keys, allowed, tally, label) {
  if (!isObj(record)) return `${label} is not an object`;
  /** @param {string} name @param {unknown} status */
  const count = (name, status) => {
    if (typeof status !== "string" || !(allowed[name] ?? []).includes(status)) return `${label} ${name} lens has status ${typeof status === "string" ? textDigest(status) : String(status)}, not one the vocabulary allows`;
    (tally[name] ??= {})[status] = (tally[name]?.[status] ?? 0) + 1;
    return null;
  };
  for (const k of keys) {
    const lens = record[k];
    if (!isObj(lens)) return `${label} has no ${k} lens`;
    if (k === "retrieval" && !("status" in lens)) {
      if (typeof lens.score !== "number") return `${label} retrieval lens has neither a status nor a score`;
      (tally.retrieval ??= {}).present = (tally.retrieval?.present ?? 0) + 1;
      continue;
    }
    const p = count(k, lens.status);
    if (p) return p;
    if (k === "arbor") {
      if (!isObj(lens.hellHeaven)) return `${label} arbor lens has no hellHeaven lens`;
      const q = count("hellHeaven", lens.hellHeaven.status);
      if (q) return q;
    }
  }
  return null;
}
/** @param {LensTally} tally */
function absentText(tally) {
  /** @type {string[]} */
  const parts = [];
  for (const [lens, statuses] of Object.entries(tally)) {
    for (const [status, n] of Object.entries(statuses)) if (!PRESENT.has(status)) parts.push(`${lens} ${status} x${n}`);
  }
  return parts.length > 0 ? `absent: ${parts.join(", ")}` : "no lens absent";
}

// ---------- the §8 steps ----------

/**
 * The campaign's artifacts are bound to the verified trace by the product itself: the trace's charter (propose or
 * amend event) carries the clause `charter-sha256:r<revision>:<core sha of charter.json>`, and a recon event's
 * citations carry `recon-sha256:<reconId>:<core sha of the recon record>` (skill-summon/src/campaign/store.ts
 * computeCharterCoreSha256 / computeReconCoreSha256, with the self clause or citation stripped before hashing).
 * A charter.json or recon record that does not hash to what the trace names fails closed.
 * @param {any} record @returns {string}
 */
function reconCoreSha(record) {
  const prefix = `recon-sha256:${record.reconId}:`;
  return createHash("sha256").update(canonicalJson({
    schema: record.schema, reconId: record.reconId, gaps: record.gaps, findings: record.findings,
    citations: record.citations.filter((/** @type {string} */ c) => !c.startsWith(prefix)),
  }), "utf8").digest("hex");
}
/** @param {unknown} record @param {unknown} traceRecon the recon of a trace event @returns {string | null} what is wrong */
function reconMismatch(record, traceRecon) {
  if (!isObj(record) || typeof record.reconId !== "string" || !Array.isArray(record.gaps) || !Array.isArray(record.findings) || !Array.isArray(record.citations) ||
    !record.citations.every((/** @type {unknown} */ c) => typeof c === "string")) return "is not a recon record";
  if (!isObj(traceRecon) || !Array.isArray(traceRecon.citations)) return "has no recon event in the trace to be checked against";
  if (!traceRecon.citations.includes(`recon-sha256:${record.reconId}:${reconCoreSha(record)}`)) return "does not hash to the recon the trace records";
  return null;
}
/** @param {any} strategy @returns {string} */
function charterCoreSha(strategy) {
  const prefix = `charter-sha256:r${strategy.charter.revision}:`;
  /** @param {any} x */
  const strip = (x) => ({ ...x, clauses: x.clauses.filter((/** @type {string} */ c) => !c.startsWith(prefix)) });
  return createHash("sha256").update(canonicalJson({
    schema: strategy.schema, reconId: strategy.reconId, charter: strip(strategy.charter), charterTemplate: strip(strategy.charterTemplate), manifest: strategy.manifest,
  }), "utf8").digest("hex");
}
/**
 * charter.json, checked against the trace: its charter must equal the charter of the accepted propose or amend
 * event of the same revision, and hash to the `charter-sha256` clause that charter carries.
 * @param {unknown} strategy @param {Trace} trace @param {string | null} readError
 * @returns {{ ok: true, strategy: any, revision: number } | { ok: false, reason: string }}
 */
function verifyCharterJson(strategy, trace, readError) {
  if (!isObj(strategy)) return { ok: false, reason: `charter.json is unreadable (${readError ?? "not an object"})` };
  if (!isObj(strategy.charter) || !Number.isSafeInteger(strategy.charter.revision) || !Array.isArray(strategy.charter.clauses) ||
    !isObj(strategy.charterTemplate) || !Array.isArray(strategy.charterTemplate.clauses) || !isObj(strategy.manifest)) {
    return { ok: false, reason: "charter.json is not a charter strategy" };
  }
  if (![...strategy.charter.clauses, ...strategy.charterTemplate.clauses].every((c) => typeof c === "string")) {
    return { ok: false, reason: "charter.json is not a charter strategy: a clause is not a string" };
  }
  const rev = strategy.charter.revision;
  const source = [...trace.entries].reverse().find((e) => e.accepted && (e.trigger === A.propose || e.trigger === O.amend) && e.charterRevision === rev);
  const traceCharter = source ? trace.events[source.seq]?.charter : undefined;
  if (!isObj(traceCharter) || !deepEqual(traceCharter, strategy.charter)) return { ok: false, reason: `charter.json's charter r${rev} is not the charter the trace records for that revision` };
  if (!traceCharter.clauses.includes(`charter-sha256:r${rev}:${charterCoreSha(strategy)}`)) return { ok: false, reason: `charter.json does not hash to the charter-sha256 clause of r${rev} in the trace` };
  if (strategy.charterSha256 !== strategy.charterTemplate.charterSha256 || strategy.shortDigest !== strategy.charterTemplate.shortDigest) {
    return { ok: false, reason: "charter.json's charterSha256 or shortDigest disagrees with its own charter template" };
  }
  return { ok: true, strategy, revision: rev };
}
/**
 * campaign/incidents.json, checked against the trace. The product persists it only on an accepted event that
 * carries `incidentSha256` (the agent's incident, an answer that updates it), and that sha is of the whole store
 * (store.ts computeIncidentsStoreSha256), so the file must hash to the last such event's. No such event and no
 * file: there are no incident records. Each record's `shortDigest` must be the first 12 hex of its own
 * `incidentSha256`, which must be computeIncidentRecordSha256 of it.
 * @param {{ value: any, error: string | null }} file @param {Trace} trace
 * @returns {{ ok: true, records: any[] } | { ok: false, reason: string }}
 */
function verifyIncidentsJson(file, trace) {
  const last = trace.entries.filter((e) => e.accepted && typeof trace.events[e.seq]?.incidentSha256 === "string").at(-1);
  if (!last) {
    // Only a file that is not there means "no incident records"; one that exists but cannot be read is not that.
    if (file.value === null && file.error !== null && (/^not found: /.test(file.error) || /\(ENOENT\)$/.test(file.error))) return { ok: true, records: [] };
    if (file.value === null) return { ok: false, reason: `incidents.json is unreadable (${file.error ?? "null"})` };
    return { ok: false, reason: "incidents.json exists but no accepted trace event records its sha" };
  }
  if (!isObj(file.value) || !Array.isArray(file.value.incidents)) return { ok: false, reason: `incidents.json is unreadable (${file.error ?? "no incidents array"})` };
  const sha = createHash("sha256").update(canonicalJson(file.value), "utf8").digest("hex");
  if (sha !== trace.events[last.seq].incidentSha256) return { ok: false, reason: `incidents.json does not hash to the incidentSha256 of seq ${last.seq}` };
  for (const r of file.value.incidents) {
    if (!isObj(r) || typeof r.incidentId !== "string" || typeof r.shortDigest !== "string") return { ok: false, reason: "incidents.json holds a record without an id or digest" };
    const own = createHash("sha256").update(canonicalJson({ schema: r.schema, incidentId: r.incidentId, charterRevision: r.charterRevision, openedAtSeq: r.openedAtSeq, packet: r.packet }), "utf8").digest("hex");
    if (r.incidentSha256 !== own || r.shortDigest !== own.slice(0, 12)) return { ok: false, reason: `incidents.json record ${r.incidentId} does not hash to its own digest` };
  }
  return { ok: true, records: file.value.incidents };
}
/**
 * The digest an answer record carries (operator.ts executeOperatorAnswer): the incident record's `shortDigest`
 * when incidents.json holds a record for the incident answered, else the first 12 hex of the sha of the incident
 * in force (the agent's packet, the engine's convergence incident, or one an earlier answer promoted).
 * @param {Trace} trace @param {number} seq the answer's seq @returns {string | null} null when it cannot be told
 */
function answerDigestAt(trace, seq) {
  const id = trace.events[seq]?.incidentId;
  if (typeof id !== "string") return null;
  /** @type {unknown} */
  let inForce = null;
  for (const e of trace.entries) {
    if (e.seq >= seq || !e.accepted) continue;
    const ev = trace.events[e.seq];
    for (const x of [ev?.incident, ev?.convergenceIncident, ev?.nextIncident]) if (isObj(x) && x.id === id) inForce = x;
  }
  if (inForce === null || !trace.incidents?.ok) return null;
  const record = trace.incidents.records.find((r) => r.incidentId === id);
  if (record) return record.shortDigest;
  return createHash("sha256").update(canonicalJson(inForce), "utf8").digest("hex").slice(0, 12);
}
/** The charter in force at a seq: the last accepted propose or amend before it, as the trace records it. @param {Trace} trace @param {number} seq @returns {any} */
function charterAt(trace, seq) {
  const source = trace.entries.filter((e) => e.seq < seq && e.accepted && (e.trigger === A.propose || e.trigger === O.amend)).at(-1);
  return source ? trace.events[source.seq]?.charter ?? null : null;
}

/**
 * The campaign's identity, through the session (how the Console hook finds the
 * campaign: the U0b index keyed by the harness session id). From what the product
 * records: session.json in the session root (`id`, `harnessSessionId`) and
 * campaign/session-binding.json, whose `sessionId` and `harnessSessionId` must equal
 * session.json's and whose `traceSeq0Sha256` must be this trace's first line, so the
 * trace being checked is the one under that session root; the trace's open event
 * must name the same session `id`. Returns the harness session id, or why not.
 * @param {string | null} sessionRoot @param {string} campaignDir @param {Trace} trace
 * @returns {{ ok: true, harnessSessionId: string } | { ok: false, reason: string }}
 */
export function campaignIdentity(sessionRoot, campaignDir, trace) {
  if (!sessionRoot) return { ok: false, reason: "no session root, so the campaign's session cannot be established" };
  const manifest = readArtifact(join(sessionRoot, "session.json"));
  const m = manifest.value;
  if (!isObj(m) || typeof m.id !== "string" || m.id === "") return { ok: false, reason: `session.json names no session id (${manifest.error ?? "no id"})` };
  if (typeof m.harnessSessionId !== "string" || m.harnessSessionId === "") return { ok: false, reason: "session.json records no harness session id" };
  const bindingArtifact = readArtifact(join(campaignDir, "session-binding.json"));
  const b = bindingArtifact.value;
  if (!isObj(b) || b.schema !== "skill-heaven/campaign-session-binding/v1") return { ok: false, reason: `no campaign session binding (${bindingArtifact.error ?? "wrong schema"})` };
  if (b.sessionId !== m.id || b.harnessSessionId !== m.harnessSessionId) return { ok: false, reason: "the campaign session binding names another session than session.json" };
  const line0 = trace.entries.length > 0 ? { seq: 0, event: trace.events[0], entry: trace.entries[0] } : null;
  if (!line0 || b.traceSeq0Sha256 !== createHash("sha256").update(canonicalJson(line0), "utf8").digest("hex")) {
    return { ok: false, reason: "the campaign session binding is not bound to this trace" };
  }
  const open = trace.events[0];
  if (!isObj(open) || open.sessionId !== m.id) return { ok: false, reason: "the trace's open event names another session" };
  return { ok: true, harnessSessionId: m.harnessSessionId };
}
/** Key-sorted JSON, as core/src/campaign/trace-format.ts `canonicalCampaignJson` writes it (inputs are depth-bounded). @param {unknown} v @returns {string} */
function canonicalJson(v) {
  /** @param {unknown} x @returns {unknown} */
  const sort = (x) => (Array.isArray(x) ? x.map(sort) : isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x);
  return JSON.stringify(sort(v));
}

/**
 * Bind an injected Console context to this campaign at the marker. The state at
 * the marker is the last joined entry's `to` and charter revision, and it must be
 * unambiguous (no entry between that one and the continuation changes either).
 * The digest line must name that state, that revision and "(approved)"; when the
 * note is present it must name, as its approval record, this trace's last accepted
 * decide DECISIONS -> EXECUTING entry for that revision, and that revision. Returns
 * null when bound, else what was wrong.
 * @param {HookEvent & { kind: "context" }} context @param {Entry[]} entries @param {number} before @param {number} contSeq
 * @returns {string | null}
 */
function bindContext(context, entries, before, contSeq) {
  const at = /** @type {Entry} */ (entries[before]);
  const between = entries.slice(before + 1, contSeq);
  if (between.some((e) => e.to !== at.to || e.charterRevision !== at.charterRevision)) return "a digest, but the campaign's state at the marker is ambiguous";
  if (context.digestLines.length !== 1) return `${context.digestLines.length} campaign digest lines`;
  const d = /^\[Campaign\] state=(\S+) · .*?charter=r(\d+) \((approved|unapproved)\)/.exec(/** @type {string} */ (context.digestLines[0]));
  if (!d || d[1] !== at.to || Number(d[2]) !== at.charterRevision || d[3] !== "approved") {
    return `a digest that does not describe this campaign at the marker (${at.to}, charter r${at.charterRevision}, approved)`;
  }
  if (context.noteLines.length === 0) return null;
  if (context.noteLines.length !== 1) return `${context.noteLines.length} queue notes`;
  const approval = entries.slice(0, before + 1).reverse().find((e) => e.channel === "operator" && e.accepted && e.trigger === O.decide &&
    e.from === S.decisions && e.to === S.executing && e.charterRevision === at.charterRevision);
  const n = new RegExp(`under charter r(\\d+)\\. Its approval record, from the verified campaign trace: entry (\\d+) moved it ${S.decisions}->${S.executing} for charter r(\\d+)`)
    .exec(/** @type {string} */ (context.noteLines[0]));
  if (!n || !approval || Number(n[1]) !== at.charterRevision || Number(n[2]) !== approval.seq || Number(n[3]) !== at.charterRevision) {
    return `a queue note whose approval record is not this trace's (entry ${approval?.seq ?? "none"}, charter r${at.charterRevision})`;
  }
  return null;
}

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
 * @param {{ trace: Trace, harness: Harness | null, harnessError: string | null, campaignDir: string, sessionRoot: string | null }} ctx
 * @returns {({ id: string, title: string } & StepResult)[]}
 */
export function evaluate(ctx) {
  const { trace, harnessError, campaignDir, sessionRoot } = ctx;
  const { entries, events } = trace;
  const harness = harnessError ? null : ctx.harness;
  const noLog = harnessError ? `session log not usable: ${harnessError}` : "no session log given (--harness-log)";
  /** @type {Map<string, StepResult>} */
  const out = new Map();
  /** @param {string} id @param {Entry} e @param {string[]} [evidence] */
  const ok = (id, e, evidence = []) => out.set(id, { status: "ok", seq: e.seq, entry: e, evidence });
  /** @param {string} id @param {string} reason */
  const missing = (id, reason) => out.set(id, { status: "MISSING", seq: null, entry: null, reason, evidence: [] });
  const acc = entries.filter((e) => e.accepted === true);
  // charter.json only as verified against the trace (trace.charter is null otherwise; trace.charterProblem says why).
  const charter = trace.charter ?? null;
  const charterProblem = trace.charterProblem ?? "charter.json was not checked";
  const identity = campaignIdentity(sessionRoot, campaignDir, trace);

  // 1-4: the ordered chain open < recon < propose < approval.
  const open = acc.find((e) => e.trigger === A.open && e.signal === SIG.openRequest && e.from === S.unarmed && e.to === S.recon) ?? null;
  const propose = open ? acc.find((e) => e.seq > open.seq && e.trigger === A.propose && e.signal === SIG.proposal && e.to === S.decisions) ?? null : null;
  const recon = open && propose
    ? acc.filter((e) => e.seq > open.seq && e.seq < propose.seq && e.trigger === A.recon && e.signal === SIG.reconComplete && e.from === S.recon).at(-1) ?? null
    : null;
  const chain = open !== null && recon !== null && propose !== null && open.seq < recon.seq && recon.seq < propose.seq;

  if (open && chain) ok("invoke", open, [`reconnaissance follows at seq ${recon?.seq}`]);
  else missing("invoke", open ? "the open is not followed by a reconnaissance and a proposal, in that order" : "no accepted campaign open (UNARMED -> RECON)");

  if (chain && recon && propose) ok("recon", recon, [`after the open at seq ${open?.seq}; the proposal follows at seq ${propose.seq}`]);
  else missing("recon", "no accepted reconnaissance in RECON between the open and the proposal");

  // The proposed charter: the accepted propose entry's own event (looked up by the entry's position, which
  // is its event's), else the verified charter.json; native units are the queue items that name no skill.
  /** @type {any[] | null} */
  const proposedQueue = (() => {
    if (!propose) return null;
    const ev = events[entries.indexOf(propose)];
    if (isObj(ev) && isObj(ev.charter) && Array.isArray(ev.charter.queue)) return ev.charter.queue;
    return isObj(trace.charter) && isObj(trace.charter.charter) && Array.isArray(trace.charter.charter.queue) ? trace.charter.charter.queue : null;
  })();
  const unitsText = proposedQueue ? `${proposedQueue.length} (${proposedQueue.filter((q) => isObj(q) && q.skill === undefined).length} native, no skill)` : "not countable here";
  if (chain && propose) ok("manifest", propose, [`after the reconnaissance at seq ${recon?.seq}; work units proposed: ${unitsText}`]);
  else missing("manifest", "no accepted proposal (RECON -> DECISIONS) after an open and a reconnaissance, in that order");

  const approvals = acc.filter((e) => e.trigger === O.decide && e.signal === SIG.decision && e.from === S.decisions && e.to === S.executing);
  const approve = chain && propose ? approvals.find((e) => e.seq > propose.seq && proofGradeOperator(e)) ?? null : null;
  const edits = approve ? acc.filter((e) => e.trigger === O.amend && e.signal === SIG.amendment && propose !== null && e.seq > propose.seq && e.seq < approve.seq) : [];
  if (approve) {
    ok("decisions", approve, [
      `after the proposal at seq ${propose?.seq}; operator channel ${approve.operatorChannel}, attribution "${approve.attribution}", multiplexed=${approve.multiplexed}, optIn=${approve.optIn}`,
      edits.length > 0 ? `edits before approval: seq ${edits.map((e) => e.seq).join(", ")}` : "approved without an edit",
      ...(approvals.filter((e) => !proofGradeOperator(e)).length > 0
        ? [`approvals that are not proof-grade, reported on their own: seq ${approvals.filter((e) => !proofGradeOperator(e)).map((e) => e.seq).join(", ")}`] : []),
    ]);
  } else {
    missing("decisions", approvals.length > 0 ? "no approval after an ordered open, reconnaissance and proposal from a non-multiplexed terminal" : "no accepted operator decide (DECISIONS -> EXECUTING)");
  }
  const approved = approve ? approve.seq : null;
  /** @param {Entry} e */
  const afterApproval = (e) => approved !== null && e.seq > approved;

  // 5 envelope.
  const work = acc.find((e) => afterApproval(e) && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null) ?? null;
  if (work) ok("envelope", work, [`work unit ${work.workUnit}`]);
  else missing("envelope", "no accepted campaign next that returned a work unit after the approval");

  // 6 jit-summon. The trace does not record which gap triggered a summon (an
  // unplanned summon names its unit, a manifest summon writes nothing), and order or
  // proximity is not evidence. So the gap is joined only through what the product
  // records in the session log: a reconnaissance for a work unit after the approval
  // (joined to its trace entry) recorded a gap with query Q and a candidate X; a later
  // agent summon call was made with query Q and materialized exactly X, while
  // EXECUTING, in this session root. X outside the manifest must also be the trace's
  // unplanned summon of X for that unit; X in the manifest writes nothing to the trace.
  (() => {
    const NO_LINK = "the trace does not record which gap triggered the summon";
    if (approved === null) return missing("jit-summon", "no approval, so no summon can be inside the campaign");
    if (!harness) return missing("jit-summon", `${NO_LINK}; ${noLog}`);
    if (!sessionRoot) return missing("jit-summon", `${NO_LINK}; no session root to tie a session-log summon to`);
    if (!identity.ok) return missing("jit-summon", `the campaign's identity cannot be established: ${identity.reason}`);
    const sid = identity.harnessSessionId;
    /** @type {Set<string>} */
    const manifestIds = new Set();
    for (const m of isObj(charter?.manifest) && Array.isArray(charter.manifest.entries) ? charter.manifest.entries : []) if (isObj(m) && typeof m.id === "string") manifestIds.add(m.id);
    /** @type {string[]} */
    const reasons = [];
    const gapRecons = harness.calls.filter((c) => c.op === A.recon && c.seq !== null && c.seq > approved && entries[c.seq]?.accepted && entries[c.seq]?.workUnit);
    for (const gr of gapRecons) {
      const reconEntry = /** @type {Entry} */ (entries[/** @type {number} */ (gr.seq)]);
      const unit = reconEntry.workUnit;
      // The gaps as the product recorded them: the result's recon record must hash to what the trace's recon event names.
      const reconRecord = gr.result?.parsed?.recon;
      const reconProblem = reconMismatch(reconRecord, events[reconEntry.seq]?.recon);
      if (reconProblem) {
        reasons.push(`the reconnaissance result at seq ${reconEntry.seq} ${reconProblem}`);
        continue;
      }
      const gaps = reconRecord.gaps;
      for (const c of harness.calls) {
        if (c.tool !== "summon" || c.pos <= (gr.result?.pos ?? Infinity)) continue;
        const at = `${c.result?.file}:${c.result?.line}`;
        const p = c.result?.parsed;
        if (!c.result || c.result.isError || !isObj(p) || !Array.isArray(p.summoned) || p.summoned.length !== 1 || !isObj(p.summoned[0]) || typeof p.summoned[0].id !== "string") continue;
        const x = /** @type {string} */ (p.summoned[0].id);
        const gap = gaps.find((/** @type {unknown} */ g) => isObj(g) && typeof g.query === "string" && g.query === c.query);
        if (!gap) continue;
        if (!Array.isArray(gap.candidates) || !gap.candidates.some((/** @type {any} */ k) => isObj(k) && k.id === x)) {
          reasons.push(`summon at ${at} used the query of a recorded gap but materialized ${x}, which is not among that gap's candidates`);
          continue;
        }
        if (!isObj(p.digest) || p.digest.state !== S.executing) {
          reasons.push(`summon at ${at} was not made while EXECUTING`);
          continue;
        }
        if (typeof p.sessionRoot !== "string" || resolve(p.sessionRoot) !== sessionRoot) {
          reasons.push(`summon at ${at} does not name this session root`);
          continue;
        }
        // The harness session: the gap reconnaissance, the summon call and its result belong to this campaign's session,
        // and any session id the result names is that one.
        const named = ["harnessSessionId", "sessionId"].filter((k) => k in p).map((k) => p[k]);
        if (gr.sid !== sid || c.sid !== sid || c.result?.sid !== sid || gr.result?.sid !== sid || named.some((v) => v !== sid)) {
          reasons.push(`summon at ${at} (or its gap reconnaissance) does not carry this campaign's harness session id`);
          continue;
        }
        // Every user record from the last genuine person prompt to the call: a summon command anywhere there
        // (the command record comes before its isMeta expansion) makes the summon the person's.
        const lastGenuine = harness.prompts.filter((q) => q.pos < c.pos && q.genuine).at(-1)?.pos ?? 0;
        if (harness.prompts.some((q) => q.pos >= lastGenuine && q.pos < c.pos && q.summonCommand)) {
          reasons.push(`summon at ${at} followed the person's own /summon`);
          continue;
        }
        const before = lastPinnedBefore(harness, c.pos);
        const closed = entries.some((e) => e.seq > reconEntry.seq && e.seq <= before && e.trigger === E.verify && e.workUnit === unit && e.signal === sig("behavioral-recovery"));
        if (closed) {
          reasons.push(`summon at ${at} came after unit ${unit} passed its verification`);
          continue;
        }
        const evidence = [
          `the gap: the reconnaissance for unit ${unit} at seq ${reconEntry.seq} recorded gap ${textDigest(gap.query)} with candidate ${x}`,
          `the summon: session log ${at}, query ${textDigest(c.query)}, materialized ${x} while EXECUTING in this session root`,
        ];
        // The manifest in force at the summon: charter.json, verified against the trace, and of the revision then in force.
        const revisionAtSummon = entries[before]?.charterRevision;
        const inForce = charter !== null && trace.charterRevision === revisionAtSummon;
        if (inForce && manifestIds.has(x)) {
          return ok("jit-summon", reconEntry, [...evidence, `${x} is in the approved manifest of r${revisionAtSummon} (charter.json, verified against the trace), so the summon itself is not a trace entry (U5); the entry shown is the gap's reconnaissance`]);
        }
        if (!inForce && !acc.some((e) => e.trigger === A.summon && e.signal === SIG.unplanned && e.skills.includes(x))) {
          reasons.push(`summon at ${at}: whether ${x} is in the manifest in force (r${String(revisionAtSummon)}) cannot be told: ${charter === null ? charterProblem : `charter.json holds r${trace.charterRevision}`}`);
          continue;
        }
        // The summon result carries no trace entry (the product records none on it), so the unplanned entry is
        // joined to this call by the neighbouring joined campaign calls: it must be the only unplanned summon of
        // x for this unit between them, and this the only call that materialized x between them.
        const lo = lastPinnedBefore(harness, c.pos);
        const hiCall = firstPinnedAfter(harness, c.pos);
        const hi = hiCall ? firstSeq(hiCall) : entries.length;
        const inWindow = acc.filter((e) => e.seq > lo && e.seq < hi && e.trigger === A.summon && e.signal === SIG.unplanned && e.skills.includes(x));
        const sameCalls = harness.calls.filter((k) => k.tool === "summon" && k.pos > (harness.calls.find((q) => pinnedSeqs(q).includes(lo))?.pos ?? -1) &&
          k.pos < (hiCall?.pos ?? Infinity) && !k.result?.isError && Array.isArray(k.result?.parsed?.summoned) &&
          k.result.parsed.summoned.some((/** @type {any} */ y) => isObj(y) && y.id === x));
        if (inWindow.length !== 1 || sameCalls.length !== 1) {
          reasons.push(`summon at ${at} materialized ${x} outside the manifest, but ${inWindow.length} unplanned trace entries and ${sameCalls.length} summon calls of ${x} lie between the joined entries ${lo} and ${hi}; the association is not unambiguous`);
          continue;
        }
        const u = /** @type {Entry} */ (inWindow[0]);
        if (u.workUnit !== unit || u.skills.length !== 1 || u.seq <= reconEntry.seq) {
          reasons.push(`summon at ${at}: the unplanned trace entry at seq ${u.seq} is not a summon of ${x} alone for unit ${unit} after the gap reconnaissance`);
          continue;
        }
        return ok("jit-summon", u, [...evidence, `unplanned model-led summon of ${x} for unit ${unit} (outside the manifest), seq ${u.seq}`]);
      }
    }
    return missing("jit-summon", [`${NO_LINK}, and the session log shows no summon whose query is a gap a reconnaissance recorded for a work unit (with the summoned skill among that gap's candidates)`, ...reasons].join("; "));
  })();

  // 7 recover-reopen: the failure, its receipt (why), and the RECOVER or REOPEN decision with its bound.
  (() => {
    const failures = acc.filter(
      (e) => afterApproval(e) && e.trigger === E.verify && e.channel === "engine" && e.signal === SIG.behavioralFailure && e.workUnit !== null && e.to === e.from,
    );
    if (failures.length === 0) return missing("recover-reopen", "no accepted verify failure on a work unit that stayed inside its bounds");
    if (!harness) return missing("recover-reopen", `the trace does not say RECOVER or REOPEN; ${noLog}`);
    /** @type {string[]} */
    const reasons = [];
    for (const f of failures) {
      // The limits and acceptance commands in force at the failure, from the trace's own charter (not charter.json).
      const c0 = charterAt(trace, f.seq);
      if (!isObj(c0) || !Number.isSafeInteger(c0.recoverLimit) || !Number.isSafeInteger(c0.reopenLimit) || !Array.isArray(c0.acceptanceCommands)) {
        reasons.push(`the trace records no charter with limits and acceptance commands in force at seq ${f.seq}`);
        continue;
      }
      const ev = events[f.seq];
      const receipt = isObj(ev) && isObj(ev.receipt) ? ev.receipt : null;
      if (!receipt || receipt.unitId !== f.workUnit || typeof receipt.command !== "string" || !c0.acceptanceCommands.includes(receipt.command) ||
        !Number.isSafeInteger(receipt.exitCode) || receipt.exitCode === 0) {
        reasons.push(`the failure at seq ${f.seq} carries no failing receipt of a charter acceptance command for unit ${f.workUnit}`);
        continue;
      }
      const call = harness.calls.find((c) => c.seq === f.seq);
      const r = call?.result?.parsed;
      if (!call || call.op !== A.report || !isObj(r)) {
        reasons.push(`no report result in the session log joins the failure at seq ${f.seq}`);
        continue;
      }
      if (!deepEqual(r.receipt, receipt)) {
        reasons.push(`the report at seq ${f.seq} does not carry the trace's receipt`);
        continue;
      }
      const decision = r.decision;
      const unit = r.unit;
      const want = decision === D.recover ? { state: W.recovering, count: "recoverCount", limit: c0.recoverLimit }
        : decision === D.reopen ? { state: W.reopened, count: "reopenCount", limit: c0.reopenLimit } : null;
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
        `why: the charter acceptance command ${textDigest(receipt.command)} exited ${receipt.exitCode} for unit ${f.workUnit} (receipt in the trace event, repeated in the report result)`,
        `decision ${decision}: ${want.count} ${n} of ${want.limit} (charter bound); the unit is now ${unit.state}`,
        `from the campaign report result at ${call.result?.file}:${call.result?.line}`,
      ]);
    }
    return missing("recover-reopen", reasons.join("; "));
  })();

  // 8-10 incident, answer, resume-queue. A person-required incident is either the agent's prepared packet
  // (`incident`, EXECUTING -> CONVERGENCE) or the engine's convergence when a unit exhausts its recover and reopen
  // bounds (`verify` with a convergence incident, EXECUTING -> CONVERGENCE, decision CONVERGENCE). Answers are
  // chained to an incident by the incident id their events name; incidents are walked in order, and the first one
  // with a proof-grade answer back to EXECUTING and a resumed queue on the same charter is the one reported.
  (() => {
    /** @param {Entry} e @returns {string | null} */
    const incidentIdOf = (e) => {
      const ev = events[e.seq];
      const packet = e.trigger === A.incident ? ev?.incident : ev?.convergenceIncident;
      return isObj(packet) && typeof packet.id === "string" ? packet.id : null;
    };
    const incidents = acc.filter((e) => afterApproval(e) && e.from === S.executing && e.to === S.convergence && e.personRequired === true && (
      (e.trigger === A.incident && e.channel === "agent" && e.signal === SIG.incidentReported) ||
      (e.trigger === E.verify && e.channel === "engine" && e.signal === SIG.behavioralFailure && e.decision === D.convergence)
    ));
    if (incidents.length === 0) {
      missing("incident", "no accepted convergence incident (EXECUTING -> CONVERGENCE) that needs a person, from the agent's incident or the engine's exhausted bounds");
      missing("answer", "no incident to answer");
      missing("resume-queue", "no incident to resume from");
      return;
    }
    /** @type {{ inc: Entry, id: string | null, answers: Entry[], nonProof: Entry[], back: Entry | null, resumed: Entry | null, why: string }[]} */
    const chains = incidents.map((inc) => {
      const id = incidentIdOf(inc);
      const all = id === null ? [] : acc.filter((e) => e.seq > inc.seq && e.trigger === O.answer && e.signal === SIG.answer && events[e.seq]?.incidentId === id);
      const answers = all.filter(proofGradeOperator);
      const nonProof = all.filter((e) => !proofGradeOperator(e));
      const back = answers.find((e) => e.to === S.executing) ?? null;
      /** @type {Entry | null} */
      let resumed = null;
      let why = id === null ? "the incident names no id" : answers.length === 0 ? "no proof-grade answer to it" : !back ? "no answer returned the campaign to EXECUTING" : "";
      if (back) {
        resumed = acc.find((e) => e.seq > back.seq && e.trigger === A.next && e.signal === SIG.workReady && e.workUnit !== null) ?? null;
        // Another incident or convergence between the answer and the next unit: that next resumed from it, not from this answer.
        const between = resumed ? acc.filter((e) => e.seq > /** @type {Entry} */ (back).seq && e.seq < /** @type {Entry} */ (resumed).seq && e.to === S.convergence) : [];
        const replans = resumed ? entries.filter((e) => e.seq > inc.seq && e.seq < /** @type {Entry} */ (resumed).seq && e.accepted && (e.trigger === A.propose || e.trigger === O.amend || e.trigger === A.open)) : [];
        if (!resumed) why = "no accepted next with a work unit after the answer";
        else if (between.length > 0) {
          why = `another incident or convergence (seq ${between.map((e) => e.seq).join(", ")}) came between the answer at seq ${back.seq} and the next unit`;
          resumed = null;
        } else if (replans.length > 0 || resumed.charterRevision !== inc.charterRevision) {
          why = `the campaign was replanned between the incident and the next unit (${replans.length > 0 ? `seq ${replans.map((e) => e.seq).join(", ")}` : "charter revision changed"})`;
          resumed = null;
        }
      }
      return { inc, id, answers, nonProof, back, resumed, why };
    });
    const chosen = chains.find((c) => c.resumed !== null) ?? chains.find((c) => c.answers.length > 0) ?? /** @type {typeof chains[number]} */ (chains[0]);
    const kind = chosen.inc.trigger === A.incident ? "the agent's prepared incident packet" : "the engine's convergence incident (recover and reopen bounds exhausted)";
    const others = chains.filter((c) => c !== chosen).map((c) => `seq ${c.inc.seq} (${c.why || "complete"})`);
    ok("incident", chosen.inc, [
      `${kind}, id ${String(chosen.id)}; skills named: ${chosen.inc.skills.join(", ") || "none"}`,
      ...(others.length > 0 ? [`other incidents: ${others.join("; ")}`] : []),
    ]);
    if (chosen.answers.length > 0) {
      ok("answer", /** @type {Entry} */ (chosen.answers[0]), [
        `proof-grade answers to incident ${String(chosen.id)}: ${chosen.answers.length} (seq ${chosen.answers.map((e) => e.seq).join(", ")})`,
        ...(chosen.nonProof.length > 0 ? [`answers that are not proof-grade, reported on their own: seq ${chosen.nonProof.map((e) => e.seq).join(", ")}`] : []),
        ...(trace.incidents && !trace.incidents.ok ? [`answer record digests are bound by seq only: ${trace.incidents.reason}`] : []),
      ]);
    } else {
      missing("answer", chosen.nonProof.length > 0 ? `the answers to incident ${String(chosen.id)} did not come from a non-multiplexed terminal (seq ${chosen.nonProof.map((e) => e.seq).join(", ")})` : `no accepted operator answer names incident ${String(chosen.id)}`);
    }
    if (chosen.resumed) {
      ok("resume-queue", chosen.resumed, [`after the answer at seq ${chosen.back?.seq}; same charter revision r${chosen.resumed.charterRevision}; no proposal, amendment or open since the incident`]);
    } else {
      missing("resume-queue", chosen.why || "no resumed queue after the answer");
    }
  })();

  // 11, 12 compaction and resume. Required, after the approval and after the marker:
  // one Console hook run (hook_success SessionStart:<kind>) and the context that run
  // injected (the next hook context, before any other hook run or prompt), carrying the
  // campaign digest and, when the campaign was EXECUTING at the marker, the queue note;
  // then the first joined campaign call, later in the trace than the last joined entry
  // before the marker, accepted, live, with no open or terminal state in between.
  for (const [id, kind] of /** @type {const} */ ([["compaction", "compact"], ["resume", "resume"]])) {
    (() => {
      const name = kind === "compact" ? "compact_boundary" : "SessionStart:resume hook";
      if (!harness) return missing(id, `${kind === "compact" ? "compaction" : "a resume"} is not written to the campaign trace; ${noLog}`);
      if (approved === null) return missing(id, "no approval before it");
      if (!identity.ok) return missing(id, `the campaign's identity cannot be established: ${identity.reason}`);
      const sid = identity.harnessSessionId;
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
        const contSeq = cont ? firstSeq(cont) : -1;
        if (!cont || contSeq <= before) {
          reasons.push(`no joined campaign entry follows the ${name} at ${at}`);
          continue;
        }
        const contEntry = /** @type {Entry} */ (entries[contSeq]);
        const stateAt = /** @type {Entry} */ (entries[before]).to;
        const between = entries.slice(before + 1, contSeq + 1);
        if (!contEntry.accepted || between.some((e) => e.trigger === A.open || TERMINAL.includes(e.to)) || (stateAt !== S.executing && stateAt !== S.convergence)) {
          reasons.push(`the campaign did not continue live after the ${name} at ${at}`);
          continue;
        }
        // The hook run: for a resume it is the marker; for a compaction, the first SessionStart:compact run after the boundary.
        const promptAfter = harness.prompts.find((q) => q.pos > m.pos && q.genuine)?.pos ?? Infinity;
        const windowEnd = Math.min(cont.pos, promptAfter, harness.markers.find((x) => x.pos > m.pos)?.pos ?? Infinity);
        const run = kind === "resume"
          ? harness.hooks.find((x) => x.pos === m.pos && x.kind === "hook")
          : harness.hooks.find((x) => x.pos > m.pos && x.pos < windowEnd && x.kind === "hook" && x.ours && x.hook === "SessionStart:compact");
        if (!run) {
          reasons.push(`the Console SessionStart:${kind} hook did not run after the ${name} at ${at}`);
          continue;
        }
        // The context this run injected: matched by content (the run's stdout additionalContext), not by position.
        const runKey = run.kind === "hook" ? run.outputKey : null;
        const context = runKey === null ? undefined
          : harness.hooks.find((x) => x.pos > run.pos && x.pos < windowEnd && x.kind === "context" && x.hook === "SessionStart" && x.contentKey === runKey);
        if (!context || context.kind !== "context" || !context.digest) {
          reasons.push(`the SessionStart:${kind} hook run at ${run.file}:${run.line} injected no campaign digest`);
          continue;
        }
        if (stateAt === S.executing && !context.queueNote) {
          reasons.push(`the SessionStart:${kind} hook run at ${run.file}:${run.line} injected no queue note although the campaign was EXECUTING`);
          continue;
        }
        // Bind what was injected to this campaign at the marker: the digest's state and charter revision, and,
        // when executing, the note's approval entry and revision, against this trace.
        const binding = bindContext(context, entries, before, contSeq);
        if (binding !== null) {
          reasons.push(`the SessionStart:${kind} hook run at ${run.file}:${run.line} injected ${binding}`);
          continue;
        }
        // Identity: the marker, the hook run, its context and the continuation call all belong to this campaign's session.
        const off = [["marker", m], ["hook run", run], ["hook context", context], ["continuation call", cont]].filter(([, w]) => /** @type {Where} */ (w).sid !== sid);
        if (off.length > 0) {
          reasons.push(`the ${off.map(([n]) => n).join(", ")} after the ${name} at ${at} ${off.length === 1 ? "does" : "do"} not carry this campaign's session id`);
          continue;
        }
        const first = firstCampaignCallAfter(harness, m.pos);
        return out.set(id, {
          status: "ok",
          seq: contSeq,
          entry: contEntry,
          evidence: [
            `${name} at ${at}${m.trigger ? ` (${m.trigger})` : ""}; last joined trace entry before it: seq ${before} (${stateAt}); session ${sid} (session.json, session binding and open event agree)`,
            `Console SessionStart:${kind} hook run at ${run.file}:${run.line} injected the campaign digest${context.queueNote ? " and the queue note" : ""} at ${context.file}:${context.line}`,
            `first campaign call after it: op ${first?.op ?? "none"}${first && pinnedSeqs(first).length > 0 ? ` (seq ${pinnedSeqs(first).join(", ")})` : " (not joined)"}`,
          ],
        });
      }
      return missing(id, reasons.join("; "));
    })();
  }

  // 13 lenses.
  (() => {
    if (!chain || !recon || !propose) return missing("lenses", "no ordered reconnaissance and proposal to attach lens reports to");
    const reconArtifact = readArtifact(join(campaignDir, "recon.json"));
    const r = reconArtifact.value;
    if (!isObj(r) || !Array.isArray(r.gaps) || r.gaps.length === 0) {
      return missing("lenses", `recon.json carries no gaps (${reconArtifact.error ?? "no gaps array"})`);
    }
    // recon.json is the latest reconnaissance record: it must hash to what the trace's last accepted recon event names.
    const lastRecon = acc.filter((e) => e.trigger === A.recon && e.signal === SIG.reconComplete).at(-1);
    const reconFileProblem = lastRecon ? reconMismatch(r, events[lastRecon.seq]?.recon) : "has no accepted recon in the trace";
    if (reconFileProblem) return missing("lenses", `recon.json ${reconFileProblem}`);
    /** @type {LensTally} */
    const reconTally = {};
    for (const [gi, g] of r.gaps.entries()) {
      const p = lensCoverage(g, GAP_LENSES, GAP_LENS_STATUS, reconTally, `recon gap ${gi}`);
      if (p) return missing("lenses", p);
      if (!Array.isArray(g.candidates)) return missing("lenses", `recon gap ${gi} has no candidates array`);
      for (const [ci, card] of g.candidates.entries()) {
        const q = lensCoverage(card, ENTRY_LENSES, ENTRY_LENS_STATUS, reconTally, `recon gap ${gi} candidate ${ci}`);
        if (q) return missing("lenses", q);
      }
    }
    // A native work unit (no skill) is a manifest entry of its own kind: `nativeEntries`, each citing a recon gap.
    const nativeEntries = isObj(charter?.manifest) && Array.isArray(charter.manifest.nativeEntries) ? charter.manifest.nativeEntries : [];
    const entryCount = isObj(charter?.manifest) && Array.isArray(charter.manifest.entries) ? charter.manifest.entries.length : 0;
    if (!isObj(charter?.manifest) || !Array.isArray(charter.manifest.entries) || entryCount + nativeEntries.length === 0) {
      return missing("lenses", charter ? "the charter.json manifest has no entries" : `the manifest cannot be used: ${charterProblem}`);
    }
    /** @type {LensTally} */
    const manifestTally = {};
    for (const [i, m] of charter.manifest.entries.entries()) {
      const p = lensCoverage(m, ENTRY_LENSES, ENTRY_LENS_STATUS, manifestTally, `manifest entry ${i}`);
      if (p) return missing("lenses", p);
    }
    // Native units are checked against the hash-verified recon records, not the trace (a no-match is never a trace fact).
    /** The record a native unit cites: recon.json itself or a record it keeps, pinned by a recon-sha256 citation of an accepted recon event. */
    const citedRecord = (/** @type {string} */ id) => {
      const rec = r.reconId === id ? r : isObj(r.records) ? r.records[id] : undefined;
      if (!isObj(rec) || !Array.isArray(rec.gaps) || !Array.isArray(rec.citations) || !Array.isArray(rec.findings)) return null;
      const pin = `recon-sha256:${id}:${reconCoreSha(rec)}`;
      return acc.some((e) => e.trigger === A.recon && e.signal === SIG.reconComplete && Array.isArray(events[entries.indexOf(e)]?.recon?.citations) && events[entries.indexOf(e)].recon.citations.includes(pin)) ? rec : null;
    };
    const nativeQueue = isObj(charter?.charter) && Array.isArray(charter.charter.queue) ? charter.charter.queue.filter((/** @type {any} */ q) => isObj(q) && q.skill === undefined) : [];
    if (nativeQueue.length !== nativeEntries.length) return missing("lenses", "the charter's native work units and the manifest's native entries do not match");
    for (const [i, m] of nativeEntries.entries()) {
      const p = lensCoverage(m, ENTRY_LENSES, ENTRY_LENS_STATUS, manifestTally, `manifest native entry ${i}`);
      if (p) return missing("lenses", p);
      // It must cite a gap of a pinned reconnaissance record that found nothing, never a matched one.
      const cited = isObj(m) ? citedRecord(m.reconId) : null;
      const g = isObj(m) && cited && Number.isSafeInteger(m.gapIndex) ? cited.gaps[m.gapIndex] : undefined;
      if (!isObj(m) || !isObj(g) || !isNativeGap(g.status) || g.refused !== true || m.gapStatus !== g.status || m.gap !== g.query || m.gapRef !== `recon:${m.reconId}:gap:${m.gapIndex}` || !nativeQueue.some((/** @type {any} */ q) => q.reconCitation === m.gapRef)) {
        return missing("lenses", `manifest native entry ${i} does not cite a no-match or refused gap of a reconnaissance record pinned by the trace`);
      }
    }
    for (const [qi, q] of nativeQueue.entries()) {
      if (!nativeEntries.some((/** @type {any} */ m) => isObj(m) && m.gapRef === q.reconCitation)) return missing("lenses", `native work unit ${qi} cites a gap the manifest has no native entry for`);
    }
    if (!harness) return missing("lenses", `the execution stage's disclosure is in summon results; ${noLog}`);
    /** @type {string[]} */
    const execProblems = [];
    const exec = harness.calls.find((c) => {
      const p = c.result?.parsed;
      if (c.tool !== "summon" || c.result?.isError !== false || approved === null || lastPinnedBefore(harness, c.pos) < approved || !isObj(p) || !isObj(p.digest) || p.digest.state !== S.executing) return false;
      if (!Array.isArray(p.summoned) || p.summoned.length === 0 || !p.summoned.every((/** @type {any} */ x) => isObj(x) && typeof x.id === "string")) return false;
      if (sessionRoot === null || typeof p.sessionRoot !== "string" || resolve(p.sessionRoot) !== sessionRoot) return false;
      if (!identity.ok || c.sid !== identity.harnessSessionId || c.result?.sid !== identity.harnessSessionId) return false;
      if (["harnessSessionId", "sessionId"].some((k) => k in p && p[k] !== identity.harnessSessionId)) return false;
      if (!isObj(p.arbor) || !PUBLICATION_STATES.includes(p.arbor.publicationState) || typeof p.arbor.note !== "string" || p.arbor.note === "") {
        execProblems.push(`the summon at ${c.result?.file}:${c.result?.line} has no Arbor disclosure with a publication state the vocabulary allows`);
        return false;
      }
      return true;
    });
    if (!exec) return missing("lenses", execProblems[0] ?? "no successful summon that materialized a skill while EXECUTING in this session root carries its Arbor lens disclosure");
    const state = exec.result?.parsed.arbor.publicationState;
    return ok("lenses", recon, [
      `recon stage (recon.json, which is the reconnaissance at seq ${lastRecon?.seq}${lastRecon?.workUnit ? ` for unit ${lastRecon.workUnit}` : ""}, ${r.gaps.length} gap(s)): ${absentText(reconTally)}`,
      `decisions stage (charter.json manifest, ${entryCount + nativeEntries.length} entr${entryCount + nativeEntries.length === 1 ? "y" : "ies"}${nativeEntries.length > 0 ? `, ${nativeEntries.length} native` : ""}, seq ${propose.seq}): ${absentText(manifestTally)}`,
      `execution stage (summon at ${exec.result?.file}:${exec.result?.line}): ${PRESENT.has(state) ? "no lens absent (Arbor publication loaded)" : `absent: arbor publication ${state}`}`,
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
  if (r.limitsNote) lines.push(`limits: ${r.limitsNote}`);
  if (!r.trace.valid) {
    lines.push(`INVALID: the trace does not verify: ${r.trace.error}`);
    lines.push(`Verdict: ${r.verdict}`);
    return lines.join("\n");
  }
  lines.push(`fold: skill-zero --campaign-verify valid, final state ${r.trace.state}, ${r.trace.length} entries; --campaign-explain read`);
  if (r.harness) {
    const h = r.harness;
    lines.push(`session log: ${h.files.join(", ")}: ${h.compact} compact boundary, ${h.resume} resume, ${h.calls} campaign/summon calls, ${h.joined} joined to trace entries`);
    if (r.logOrder) lines.push(`session logs ${r.logOrder}`);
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
      if (r.explanations[e.seq]) lines.push(`     explain: ${r.explanations[e.seq]} (skill-zero --campaign-explain prints it)`);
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
    schema: "skill-heaven/proof-check/v3",
    trace: { path: shown(tracePath), valid: folded.valid },
    notTheProof: [],
    harness: null,
    harnessError: null,
    logOrder: null,
    limitsNote: LIMITS_NOTE,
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
  const { trace } = folded;
  const charterFile = readArtifact(join(campaignDir, "charter.json"));
  const charterCheck = verifyCharterJson(charterFile.value, trace, charterFile.error);
  trace.charter = charterCheck.ok ? charterCheck.strategy : null;
  trace.charterRevision = charterCheck.ok ? charterCheck.revision : null;
  trace.charterProblem = charterCheck.ok ? null : charterCheck.reason;
  trace.incidents = verifyIncidentsJson(readArtifact(join(campaignDir, "incidents.json")), trace);
  result.trace.state = folded.state;
  result.trace.length = trace.entries.length;
  result.explanations = Object.fromEntries(folded.explanations);
  const ordered = orderLogs(harnessLogs.map((p) => resolve(p)));
  const logs = ordered.files;
  result.logOrder = ordered.note;
  /** @type {ProofFlag[]} */
  // Source 3 needs the Console's hook commands: an unreadable hooks.json stops the check (exit 2) before any log is read.
  if (logs.length > 0) ourHookCommandSet();
  const flags = [...traceFlags(trace.entries), ...provenancePass(logs, trace)];

  /** @type {Harness | null} */
  let harness = null;
  /** @type {string | null} */
  let harnessError = null;
  if (logs.length > 0) {
    try {
      harness = readHarness(logs);
      joinHarness(harness, trace.entries);
    } catch (error) {
      harnessError = errText(error);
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
  result.steps = evaluate({ trace, harness, harnessError, campaignDir, sessionRoot });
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

/**
 * The session logs in the order they were written, whatever order they were given in: oldest first by the first
 * record that carries a `timestamp` (Claude Code writes one on its records). When a log has none, the given order
 * stands, and the output says so. A log that cannot be read is left where it was given; the readers report it.
 * @param {string[]} files @returns {{ files: string[], note: string | null }}
 */
function orderLogs(files) {
  if (files.length < 2) return { files, note: null };
  const STOP = new Error("first timestamp found");
  /** @type {(number | null)[]} */
  const firsts = files.map((file) => {
    const found = { t: /** @type {number | null} */ (null) };
    try {
      streamLines(file, LIMITS.logBytes, (text) => {
        const r = tryJson(text);
        const t = r.ok && isObj(r.value) && typeof r.value.timestamp === "string" ? Date.parse(r.value.timestamp) : Number.NaN;
        if (Number.isFinite(t)) {
          found.t = t;
          throw STOP;
        }
      });
    } catch (error) {
      if (error !== STOP) found.t = null;
    }
    return found.t;
  });
  if (firsts.some((t) => t === null)) return { files, note: "read in the order given: not every log has a timestamped record" };
  const order = files.map((f, i) => ({ f, t: Number(firsts[i]), i })).sort((a, b) => a.t - b.t || a.i - b.i);
  const sorted = order.map((x) => x.f);
  return { files: sorted, note: `read oldest first by their first timestamp${sorted.some((f, i) => f !== files[i]) ? " (not the order given)" : ""}` };
}

/** Run as the main script, also through a symlinked path (Node resolves the main module's symlinks, argv[1] keeps them). */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`proof-check: ${errText(error)}\n`);
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(
      "usage: node scripts/proof-check.mjs <session-root | campaign-dir | campaign/trace.jsonl> [--harness-log <session.jsonl>]... [--json]\n" +
        "Several session logs may be given in any order: they are read oldest first by their first record's timestamp.\n",
    );
    process.exit(0);
  }
  let r;
  try {
    r = check(/** @type {string} */ (args.target), args.harnessLogs);
  } catch (error) {
    process.stderr.write(`proof-check: ${errText(error)}\n`);
    process.exit(2);
  }
  process.stdout.write(`${args.json ? JSON.stringify(r, null, 2) : render(r)}\n`);
  process.exit(r.exitCode);
}
