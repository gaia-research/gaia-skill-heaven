// Finds this Grok session's summon session for the status line, read-only.
//
// Grok gives the status line its session id and the path of the session's own record
// (`transcript_path`, updates.jsonl), where every finished tool call is one JSON line.
// A summon's result names the summon engine's session dir, so the record ties the two
// exactly, also after `/new` or with two tabs, when each Grok session has its own summon
// server. The engine's own index cannot do it: it does not know Grok's session id.
//
// The record's format is Grok's own and was read on the versions in ../PROBE.md, so
// anything unexpected is "unknown". "none" (0 skills) is said in two cases only: the record is
// this session's and no summon in it finished or was cut off (one still running is not counted
// yet), or there is no record because Grok says that no model has been called.

import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, basename, isAbsolute } from "node:path";
import { isSummonRoot, readFileOrReason, type StatuslineInput } from "@gaia-skill-heaven/status/terminal";

/** Read on every status-line run, so bounded. A longer record is unknown, not half-counted. */
const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const SERVER = "skill-summon";
const TOOL = "summon";

export type SummonTie = { kind: "none" } | { kind: "root"; root: string } | { kind: "unknown" };
const UNKNOWN: SummonTie = { kind: "unknown" };

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === "object" ? (value as Rec) : {});

/** The summon session dir named by a summon result. Grok cuts a long result short; then it is no
 * longer JSON, and the dir is read from the key itself or from the first skill's path. Those keys are
 * looked for at the start of a line, where text from a skill cannot be: a newline in it is escaped. */
export function rootFromResult(text: string): string | null {
  try {
    const root = rec(JSON.parse(text)).sessionRoot;
    return typeof root === "string" ? root : null;
  } catch {
    // cut short
  }
  const field = (name: string): string | null => {
    const match = new RegExp(`^\\s*"${name}": ("(?:[^"\\\\\\n]|\\\\.)*")`, "m").exec(text);
    try {
      return match ? (JSON.parse(match[1]!) as string) : null;
    } catch {
      return null;
    }
  };
  const root = field("sessionRoot");
  if (root !== null) return root;
  const path = field("path");
  return path !== null && basename(dirname(path)) === "skills" ? dirname(dirname(path)) : null;
}

/** What a session record says. Pure. */
export function tieFromRecord(text: string, sessionId: string): SummonTie {
  const lines = text.split("\n");
  const partial = lines.pop(); // no newline yet: still being written
  if (partial === undefined || lines.length === 0) return UNKNOWN;

  const roots = new Set<string>();
  const running = new Set<unknown>();
  let lost = false; // a summon ran, and the record does not say where
  for (const [index, line] of lines.entries()) {
    // Most lines are chat text. Parse the first, to know whose record this is, and the ones that matter.
    if (index > 0 && !line.includes(SERVER) && !line.includes("turn_completed") && !line.includes('"failed"')) continue;
    let params: Rec;
    try {
      params = rec(rec(JSON.parse(line)).params);
    } catch {
      return UNKNOWN;
    }
    // A forked session can start with lines of the session it came from.
    if (params.sessionId !== sessionId) return UNKNOWN;
    const update = rec(params.update);
    if (update.sessionUpdate === "turn_completed") {
      if (running.size > 0) lost = true; // cancelled while the summon ran
      running.clear();
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      if (rec(update.rawInput).tool_name === `${SERVER}__${TOOL}`) running.add(update.toolCallId);
      if (update.status === "failed") {
        running.delete(update.toolCallId); // refused, or the engine reported an error: nothing entered
      } else if (update.status === "completed" && running.delete(update.toolCallId)) {
        const result = rec(update.rawOutput);
        const okay = rec(result.output).OkayOutput;
        const root = result.server_name === SERVER && result.tool_name === TOOL && typeof okay === "string" ? rootFromResult(okay) : null;
        if (root === null) lost = true;
        else roots.add(root);
      }
    }
  }
  if (roots.size > 1) return UNKNOWN; // the summon server restarted: no one place has the whole count
  const [root] = roots;
  if (root !== undefined) return { kind: "root", root };
  return lost ? UNKNOWN : { kind: "none" };
}

/** The summon session of the Grok session on stdin, checked to be a real one of ours. */
export function findSummonTie(input: StatuslineInput | null, tempRoot: string = tmpdir()): SummonTie {
  const id = input?.session_id;
  const path = input?.transcript_path;
  if (typeof id !== "string" || !id) return UNKNOWN;
  // Until the first message Grok has no record and names none, and it says that no model has been
  // called. A summon is a model's tool call, so nothing can have been summoned.
  const usage = rec(input?.context_window);
  const nothingRun = usage.session_input_tokens === 0 && usage.session_output_tokens === 0 && usage.session_usage === undefined;
  if (path === undefined && nothingRun) return { kind: "none" };
  if (typeof path !== "string" || !isAbsolute(path)) return UNKNOWN;
  const file = readFileOrReason(path, MAX_RECORD_BYTES);
  if (typeof file !== "object") return UNKNOWN;
  const tie = tieFromRecord(file.text, id);
  if (tie.kind !== "root") return tie;
  try {
    return isSummonRoot(tie.root, realpathSync(tempRoot)) ? tie : UNKNOWN;
  } catch {
    return UNKNOWN;
  }
}
