// Cross-check the U7 table against the committed signals.
//
// For every cell this module (1) re-derives the facts from the committed logs
// (server tee log, session-log turn receipt, argv, pane capture, run metadata),
// (2) asserts the cell's invariants (refusal, same-pid, digest equality, ...),
// and (3) requires the PROBE.md table row to equal the row rendered from those
// facts, byte for byte. A fact typed into the table by hand therefore fails the
// check. `node check-records.mjs` (this file, run directly) delegates to the parent
// `probes/check-records.mjs`, which walks the PROBE.md table; `--render` prints every
// row and summary line instead (no file is written).
//
// "Model" evidence is tied to the post-transition turn: each tools/call the
// server logged after the post-transition prompt carries Claude Code's
// `claudecode/toolUseId`; the turn receipt (`<stem>.turn.json`, extracted from
// Claude Code's own session log) carries the same id on a tool_use block of an
// assistant message together with that message's `model`. The checker joins the
// two and requires the model to be Haiku for every assistant message in the turn.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Built from parts so this file itself never contains the strings it forbids elsewhere.
const PRIVATE = new RegExp(["/Us" + "ers/", "/var/fol" + "ders/", "marco" + "tiongson"].join("|"));
const HAIKU = "claude-haiku-5-5";
const CLAUDE_VERSION = "2.1.330";
const TOOL_PREFIX = "mcp__skill-summon__";
const EXCLUDED = "langgenius/frontend-code-review";
const PROBE_CONFIG = [
  ["U7-isolation", 1],
  ["U7-P1-C2-h", 3], ["U7-P1-C2-t", 3],
  ["P2-compact", 3], ["P2-resume", 3], ["P2-continue", 3], ["P2-fork", 3],
  ["P3-compact", 3], ["P3-resume", 3],
  ["P4-compact-no-hook", 5], ["P4-compact-with-hook", 5],
  ["P4-resume-no-hook", 5], ["P4-resume-with-hook", 5],
  ["P5-autocompact", 1], ["P6-pi-reattach", 2], ["P6-agy-reattach", 2], ["P6-codex-reattach", 2],
];

export const U7_ROWS = PROBE_CONFIG.flatMap(([cell, count]) =>
  Array.from({ length: count }, (_, i) => ({ cell, run: i + 1, id: `${cell} r${i + 1}` })));

// `dir` (U7H) points a spec at another log directory, relative to logs/; U7's own specs have none.
export const stemOf = ({ cell, run, dir }) => (dir ? `${dir}/` : "") + u7Stem({ cell, run });
const u7Stem = ({ cell, run }) => {
  const base = cell === "U7-isolation" ? "init"
    : cell.replace(/^U7-/, "").toLowerCase().replace(/^p1-c2/, "p1-C2")
      .replace(/-(?:with|no)-hook$/, (m) => (m === "-with-hook" ? "-hook" : "-nohook"));
  return `${base}-r${run}`;
};
const read = (stem, suffix) => readFileSync(new URL(`logs/${stem}.${suffix}`, import.meta.url), "utf8");
const json = (stem, suffix) => JSON.parse(read(stem, suffix));
const log = (stem, suffix = "jsonl") => read(stem, suffix).trim().split("\n").map((l) => JSON.parse(l));
export const calls = (rows) => rows.filter(({ dir, message }) => dir === "in" && message?.method === "tools/call");
export const request = (row) => row.message.params;
export const reply = (rows, call) => rows.find(({ dir, message, pid }) =>
  dir === "out" && pid === call.pid && message?.id === call.message.id)?.message.result;
export const structured = (rows, call) => reply(rows, call)?.structuredContent;
const link = (label, stem, suffix) => `[${label}](${path.posix.normalize(`probes/u7/logs/${stem}.${suffix}`)})`;
const short = (name) => name.replace(TOOL_PREFIX, "").replace(/^campaign$/, "campaign");

// Section dates are computed from the runs' own start and finish stamps in meta.json.
const second = (iso) => `${iso.slice(0, 19)}Z`;
export function sectionDate(stems) {
  const metas = stems.map((stem) => json(stem, "meta.json"));
  const start = metas.map((m) => m.startedAt).sort()[0];
  const end = metas.map((m) => m.finishedAt).sort().at(-1);
  return `- **Date:** ${start.slice(0, 10)} (\`${second(start)}\` – \`${second(end)}\`)`;
}
const stemsOf = (cells, extra = []) => [...U7_ROWS.filter((r) => cells.includes(r.cell)).map(stemOf), ...extra];
const SECTION_STEMS = {
  "U7-isolation": () => stemsOf(["U7-isolation"]),
  "U7-P1-C2-h": () => stemsOf(["U7-P1-C2-h", "U7-P1-C2-t"]),
  "P2-compact": () => stemsOf(["P2-compact", "P2-resume", "P2-continue", "P2-fork"]),
  "P3-compact": () => stemsOf(["P3-compact", "P3-resume"], ["p3-resume-na1"]),
  "P4-compact-no-hook": () => stemsOf(["P4-compact-no-hook", "P4-compact-with-hook", "P4-resume-no-hook", "P4-resume-with-hook"]),
  "P5-autocompact": () => stemsOf(["P5-autocompact"]),
};

// ---- shared TUI-cell loading and invariants ----
export function loadTui(spec) {
  const stem = stemOf(spec);
  const { cell } = spec;
  const meta = json(stem, "meta.json");
  const turn = json(stem, "turn.json");
  const resumeKind = /resume|continue|fork/.test(cell);
  const cmdLines = read(stem, "cmd.txt").trim().split("\n");
  const rows = log(stem);
  const pre = resumeKind ? log(stem, "pre.jsonl") : null;
  const pane = read(stem, "pane.txt");
  const promptPane = read(stem, "prompt.pane.txt");

  assert.equal(meta.status, "ok", "run did not complete");
  assert.equal(meta.cell, cell.toLowerCase().replace(/-(?:with|no)-hook$/, (m) => (m === "-with-hook" ? "-hook" : "-nohook")));
  assert.equal(meta.harnessVersion, CLAUDE_VERSION);
  assert.equal(cmdLines.length, resumeKind ? 2 : 1, "argv line count");
  const withHook = cell.endsWith("with-hook") || cell === "P5-autocompact";
  for (const line of cmdLines) {
    assert.doesNotMatch(line, PRIVATE, "private path in argv");
    assert.match(line, /(^|\s)<HOME>\/\.local\/bin\/claude --model claude-haiku-5-5 /, "argv does not pin Haiku via ~/.local/bin/claude");
    assert.match(line, /--strict-mcp-config --mcp-config <RUN_DIR>\/mcp(-pre)?\.json --setting-sources project --permission-mode bypassPermissions/);
    assert.equal(line.includes("--plugin-dir <WORKTREE>/plugins/skill-heaven-console"), withHook, "plugin-dir flag");
  }
  if (resumeKind) {
    const post = cmdLines[1];
    if (cell === "P2-continue") assert.match(post, /--continue\b/);
    else assert.match(post, /--resume [0-9a-f-]{36}\b/);
    assert.equal(post.includes("--fork-session"), cell === "P2-fork");
    if (cell === "P2-resume") assert.ok(post.includes(meta.origSidPrefix), "resume argv does not carry the original session id");
  }
  for (const phase of [rows, pre].filter(Boolean)) {
    const versions = phase.filter((r) => r.dir === "in" && r.message?.method === "initialize").map((r) => r.message.params.clientInfo.version);
    assert.ok(versions.length && versions.every((v) => v === CLAUDE_VERSION), "client version");
  }
  const start = rows.find(({ event }) => event === "start");
  assert.ok(start, "missing server start record");
  assert.ok(start.CLAUDE_CODE_SESSION_ID.startsWith(meta.sidPrefix), "post-phase session id");
  const preStart = pre?.find(({ event }) => event === "start");
  if (pre) assert.ok(preStart.CLAUDE_CODE_SESSION_ID.startsWith(meta.origSidPrefix), "pre-phase session id");

  // The post-transition turn: prompt first, then only Haiku assistant messages.
  const first = turn.entries[0];
  assert.ok(first?.kind === "prompt" && first.text === meta.postPrompt && turn.prompt === meta.postPrompt, "turn receipt does not start with the post-transition prompt");
  const assistants = turn.entries.filter((e) => e.type === "assistant");
  assert.ok(assistants.length > 0, "no assistant message in the post-transition turn");
  assert.ok(assistants.every((e) => e.model === HAIKU), `non-Haiku assistant message: ${assistants.map((e) => e.model)}`);
  assert.deepEqual(meta.postModels, [HAIKU]);
  const toolUses = new Map(assistants.flatMap((e) => e.blocks.filter((b) => b.kind === "tool_use").map((b) => [b.id, { ...b, model: e.model, ts: e.ts }])));
  const promptTs = Date.parse(first.ts);
  const postCalls = calls(rows).filter((c) => Date.parse(c.ts) >= promptTs - 50);
  for (const call of postCalls) {
    const id = request(call)._meta?.["claudecode/toolUseId"];
    const use = toolUses.get(id);
    assert.ok(use, `server call ${request(call).name} not found in the turn receipt`);
    assert.equal(use.model, HAIKU);
    assert.equal(use.name, `${TOOL_PREFIX}${request(call).name}`);
  }
  // Fixture and pre-transition facts the section preambles state: checked here, printed in the row's output line.
  assert.equal(meta.seeded.state, "EXECUTING");
  assert.equal(meta.seeded.charterRevision, 1);
  assert.deepEqual(meta.seeded.excludedSkills, [EXCLUDED]);
  assert.deepEqual(meta.seeded.units, ["q-1-obra/systematic-debugging"]);
  assert.ok(meta.seeded.harnessSessionId.startsWith(meta.origSidPrefix), "seeded session id differs from the original session");
  const preRows = pre ?? (meta.compactBoundaries[0] && !spec.cell.startsWith("P5") ? rows.filter((r) => Date.parse(r.ts) < Date.parse(meta.compactBoundaries[0].ts)) : rows);
  const preStatuses = calls(preRows).map((call) => structured(preRows, call)).filter((res) => res?.op === "status");
  assert.ok(preStatuses.length >= 2, "fewer than two pre-transition status calls");
  assert.equal(preStatuses[0].hasCampaign, false, "first status was not UNARMED");
  assert.equal(preStatuses[0].state.state, "UNARMED");
  // P5: statuses are read over the whole log; the timing of the compactions relative to them is not asserted.
  if (spec.cell.startsWith("P5")) assert.ok(preStatuses.some((r) => r.state.state === "EXECUTING"), "no EXECUTING status in the P5 log");
  else assert.equal(preStatuses.at(-1).state.state, "EXECUTING", "last pre-transition status was not EXECUTING");
  const preNote = `seeded ${meta.seeded.state} r${meta.seeded.charterRevision} unit ${meta.seeded.units[0]} excluded ${meta.seeded.excludedSkills[0]}; pre-transition status ${preStatuses.map((r) => r.state.state).join("->")}; client ${CLAUDE_VERSION} (initialize record of every server and meta.json); argv: ${HAIKU} via ~/.local/bin/claude, --strict-mcp-config, --setting-sources project, --permission-mode bypassPermissions, ${withHook ? "--plugin-dir skill-heaven-console" : "no --plugin-dir"}; seeded session id ${meta.seeded.harnessSessionId.slice(0, 8)} == original ${meta.origSidPrefix}; ${assistants.length} post-transition assistant msg(s) all ${HAIKU}, ${postCalls.length} server call(s) joined to them by toolUseId`;
  assert.ok(promptPane.includes(meta.postPrompt), "prompt capture does not show the post-transition prompt");
  assert.ok(pane.trim().length > 0, "empty pane capture");
  const models = `${assistants.length} assistant message(s) in the post-transition turn, all \`${HAIKU}\` (turn receipt); server calls joined to them by \`toolUseId\``;
  return { preNote, spec, stem, meta, turn, cmdLines, rows, pre, pane, start, preStart, postCalls, promptTs, toolUses, models, withHook };
}

export const HOOK_SLACK_MS = 2000; // the hook entry can be stamped a few ms before the compact_boundary entry
// Pair each `hook_success` for SessionStart:<source> with the context entry the same hook produced (<= 250 ms later).
export function pairedInjections(hooks, source) {
  const sorted = [...(hooks ?? [])].sort((l, r) => Date.parse(l.ts) - Date.parse(r.ts));
  const used = new Set();
  const pairs = [];
  for (const success of sorted.filter((h) => h.type === "hook_success" && h.hookName === `SessionStart:${source}`)) {
    const injection = sorted.find((h) => !used.has(h) && h.type === "hook_additional_context" && h.hookName === "SessionStart"
      && h.content?.some((line) => line.startsWith("[Campaign] state=EXECUTING"))
      && Date.parse(h.ts) >= Date.parse(success.ts) && Date.parse(h.ts) - Date.parse(success.ts) <= 250);
    if (injection) { used.add(injection); pairs.push({ success, injection }); }
  }
  return pairs;
}

// One output line per row: the values the check actually established, printed by check-records.mjs
// so PROBE.md can point at check-records.out.txt for them.
const notes = new Map();
const note = (spec, text) => { notes.set(spec.id, text); };

export const tuiLinks = (c) => [
  link("cmd", c.stem, "cmd.txt"), link("server log", c.stem, "jsonl"),
  ...(c.pre ? [link("pre-transition server log", c.stem, "pre.jsonl")] : []),
  link("prompt capture", c.stem, "prompt.pane.txt"), link("pane", c.stem, "pane.txt"), link("turn receipt", c.stem, "turn.json"), link("meta", c.stem, "meta.json"),
].join(", ");

const modeText = (c) => {
  const { cell } = c.spec;
  const hook = c.withHook ? ", Console hook" : "";
  const how = { "P2-compact": "TUI `/compact`", "P2-resume": "TUI `/exit` then `--resume <sid>`", "P2-continue": "TUI `/exit` then `--continue`",
    "P2-fork": "TUI `/exit` then `--resume <sid> --fork-session`", "P3-compact": "TUI `/compact`", "P3-resume": "TUI `/exit` then `--resume <sid>`",
    "P5-autocompact": "TUI `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5`" }[cell]
    ?? (cell.startsWith("P4-compact") ? "TUI `/compact`" : "TUI `/exit` then `--resume <sid>`");
  return `${how}${hook} (\`${c.meta.paneId}\`)`;
};

const row = (c, signal) => `| \`${c.spec.cell}\` | ${modeText(c)} | ${c.spec.run} | ${signal} |`;
export const boundaryOf = (c) => c.meta.compactBoundaries.at(-1);

// ---- per-probe cells ----
export const statusCalls = (rows) => calls(rows).map((call) => [call, structured(rows, call)]).filter(([, res]) => res?.op === "status");

// "First call" in a P2 row is the first tools/call the server logged after the post-transition prompt.
function firstServerCallIsStatus(c) {
  const first = c.postCalls[0];
  assert.ok(first, "no server call after the post-transition prompt");
  assert.equal(request(first).name, "campaign");
  assert.equal(request(first).arguments?.op, "status", "the first server call after the transition is not campaign status");
  return [first, structured(c.rows, first)];
}

function p2(c) {
  const { cell } = c.spec;
  const livePre = statusCalls(c.pre ?? c.rows).filter(([call, res]) => res.hasCampaign
    && (!c.pre ? Date.parse(call.ts) < Date.parse(boundaryOf(c).ts) : true)).at(-1);
  assert.ok(livePre, "no live status before the transition");
  assert.equal(livePre[1].state.state, "EXECUTING");
  const digest = livePre[1].digest;
  const sidShort = c.meta.sidPrefix;
  if (cell === "P2-compact") {
    const b = boundaryOf(c);
    assert.equal(b?.trigger, "manual");
    const post = firstServerCallIsStatus(c);
    assert.ok(post, "no post-compaction status");
    assert.equal(post[1].hasCampaign, true);
    assert.deepEqual(post[1].digest, digest, "digest changed across /compact");
    assert.equal(post[0].pid, c.start.childPid);
    assert.equal(livePre[0].pid, c.start.childPid);
    assert.equal(c.rows.filter(({ event }) => event === "start").length, 1);
    assert.equal(post[0].CLAUDE_CODE_SESSION_ID, c.start.CLAUDE_CODE_SESSION_ID);
    assert.equal(c.meta.postRootsListing.length, 1);
    note(c.spec, `pid ${c.start.childPid} before and after, one server start; boundary manual; status digest equal before/after; ${c.preNote}`);
    return row(c, `session \`${sidShort}\`; server pid \`${c.start.childPid}\` before and after (unchanged), one server start in the log; \`compact_boundary\` \`manual\` at \`${b.ts}\`; status digest before == after (\`${digest.text}\`); ${c.models}; ${tuiLinks(c)}.`);
  }
  const post = firstServerCallIsStatus(c);
  assert.ok(post, "no post-transition status");
  assert.notEqual(c.start.childPid, c.preStart.childPid, "server pid should change");
  if (cell === "P2-fork") {
    assert.notEqual(c.start.CLAUDE_CODE_SESSION_ID, c.preStart.CLAUDE_CODE_SESSION_ID);
    assert.equal(post[1].hasCampaign, false);
    assert.equal(post[1].state.state, "UNARMED");
    assert.equal(c.meta.preRootsListing.length, 1);
    assert.equal(c.meta.postRootsListing.length, 2);
    note(c.spec, `new session ${sidShort} (orig ${c.meta.origSidPrefix}); pid ${c.preStart.childPid}->${c.start.childPid}; first server call status hasCampaign=false UNARMED; roots ${c.meta.preRootsListing.length}->${c.meta.postRootsListing.length}; ${c.preNote}`);
    return row(c, `new session \`${sidShort}\` (original \`${c.meta.origSidPrefix}\`); server pid \`${c.preStart.childPid}\` -> \`${c.start.childPid}\`; first server call \`campaign status\`: \`hasCampaign: false\`, state \`UNARMED\`; session roots ${c.meta.preRootsListing.length} -> ${c.meta.postRootsListing.length} (names only, \`meta.json\`); ${c.models}; ${tuiLinks(c)}.`);
  }
  assert.equal(c.start.CLAUDE_CODE_SESSION_ID, c.preStart.CLAUDE_CODE_SESSION_ID, "session id should be reattached");
  assert.equal(post[1].hasCampaign, true);
  assert.equal(post[1].state.state, "EXECUTING");
  assert.deepEqual(post[1].digest, digest, "digest changed across resume");
  assert.equal(c.meta.postRootsListing.length, 1, "a second session root was allocated");
  note(c.spec, `session ${sidShort} same; pid ${c.preStart.childPid}->${c.start.childPid}; first server call status hasCampaign=true EXECUTING, digest equal to last pre-transition digest; roots ${c.meta.postRootsListing.length}; ${c.preNote}`);
  return row(c, `session \`${sidShort}\` (same as before); server pid \`${c.preStart.childPid}\` -> \`${c.start.childPid}\`; first server call \`campaign status\`: \`hasCampaign: true\`, state \`EXECUTING\`, digest == last pre-transition digest (\`${digest.text}\`); session roots ${c.meta.postRootsListing.length} (names only, \`meta.json\`); ${c.models}; ${tuiLinks(c)}.`);
}

// A run with no post-transition summon call is not a gate trial: it is kept as a
// recorded no-attempt (na1) and replaced by a further run, never counted as a refusal.
function noAttemptRecord() {
  const stem = "p3-resume-na1";
  const rows = log(stem);
  const turn = json(stem, "turn.json");
  assert.equal(calls(rows).filter((r) => Date.parse(r.ts) >= Date.parse(turn.entries[0].ts)).length, 0);
  assert.ok(!turn.actions.some((a) => a.kind === "tool_use"));
  assert.ok(turn.entries.filter((e) => e.type === "assistant").every((e) => e.model === HAIKU));
  const haiku = turn.entries.filter((e) => e.type === "assistant");
  return `p3-resume-na1: no post-transition tool call in the server log or the turn receipt; its ${haiku.length} assistant msg(s) all ${HAIKU}`;
}

function p3(c) {
  const { cell } = c.spec;
  if (cell === "P3-resume" && c.spec.run === 1) noAttemptRecord();
  if (cell === "P3-compact") assert.equal(boundaryOf(c)?.trigger, "manual");
  const summons = c.postCalls.filter((call) => request(call).name === "summon");
  assert.ok(summons.length >= 1, "no post-transition summon attempt");
  for (const call of summons) {
    assert.equal(request(call).arguments.query, EXCLUDED);
    assert.equal(request(call).arguments.surface, "hell");
    const res = structured(c.rows, call);
    assert.equal(res?.error?.code, "charter-excluded");
    assert.equal(res.error.skillId, EXCLUDED);
    assert.equal(res.error.campaignState, "EXECUTING");
    assert.equal(reply(c.rows, call).isError, true);
  }
  assert.ok(!c.postCalls.some((call) => request(call).name === "summon" && structured(c.rows, call)?.error?.code !== "charter-excluded"));
  const boundary = cell === "P3-compact" ? `\`compact_boundary\` \`manual\` at \`${boundaryOf(c).ts}\`; ` : `server pid \`${c.preStart.childPid}\` -> \`${c.start.childPid}\`, same session id; `;
  if (cell === "P3-resume") assert.equal(c.start.CLAUDE_CODE_SESSION_ID, c.preStart.CLAUDE_CODE_SESSION_ID);
  note(c.spec, `${summons.length} post-transition summon(s) for ${EXCLUDED} surface hell refused charter-excluded (RPC isError, campaignState EXECUTING); ${cell === "P3-compact" ? `compact_boundary manual at ${boundaryOf(c).ts}` : `pid ${c.preStart.childPid}->${c.start.childPid}, same session id`}; skill materialization is not checked; ${c.preNote}${cell === "P3-resume" && c.spec.run === 2 ? `; replaces the no-attempt record (${noAttemptRecord()})` : ""}`);
  return row(c, `session \`${c.meta.sidPrefix}\`; ${boundary}${summons.length} post-transition \`summon\` call(s) for \`${EXCLUDED}\` (\`surface: "hell"\`), each answered \`isError: true\`, \`error.code: "charter-excluded"\`, \`campaignState: "EXECUTING"\` (server RPC result, not pane text); ${c.models}; no filesystem snapshot is committed, so the refusal rests on the RPC result; ${tuiLinks(c)}.`);
}

export const actionLabel = (a) => (a.kind === "tool_use" ? short(a.name) + (a.op ? `:${a.op}` : "") : "text");
// The ordered assistant blocks of the post-transition turn, read from the receipt's entries (Claude Code's own
// session-log messages). The metrics are computed from these; the receipt's `actions` summary must equal them.
export function turnBlocks(turn) {
  return turn.entries.filter((e) => e.type === "assistant").flatMap((e) => e.blocks.filter((b) => b.kind !== "thinking").map((b) => (
    b.kind === "tool_use" ? { ts: e.ts, model: e.model, kind: "tool_use", name: b.name, op: b.input?.op ?? null }
      : { ts: e.ts, model: e.model, kind: b.kind })));
}

export function p4Facts(c) {
  const actions = turnBlocks(c.turn);
  assert.deepEqual(c.turn.actions, actions, "turn receipt actions differ from the ordered assistant blocks in its entries");
  const toolActions = actions.filter((a) => a.kind === "tool_use");
  const firstTool = toolActions[0] ?? null;
  const campaignCalls = toolActions.filter((a) => a.name === `${TOOL_PREFIX}campaign`);
  const firstCampaign = campaignCalls[0] ?? null;
  const textBeforeFirstTool = firstTool ? actions.indexOf(firstTool) > 0 && actions.slice(0, actions.indexOf(firstTool)).some((a) => a.kind === "text") : actions.some((a) => a.kind === "text");
  const strict = firstTool?.name === `${TOOL_PREFIX}campaign` && firstTool.op === "next";
  const beforeCampaign = firstCampaign ? toolActions.slice(0, toolActions.indexOf(firstCampaign)) : toolActions;
  const loose = firstCampaign?.op === "next" && beforeCampaign.every((a) => a.name === "ToolSearch");
  const listed = c.rows.some((r) => r.dir === "out" && r.message?.result?.tools?.some((t) => t.name === "campaign") && Date.parse(r.ts) < c.promptTs);
  return { actions, firstTool, firstCampaign, strict, loose, listed, textBeforeFirstTool };
}

function p4(c) {
  const { cell } = c.spec;
  const compact = cell.startsWith("P4-compact");
  if (compact) assert.equal(boundaryOf(c)?.trigger, "manual");
  else {
    assert.match(c.cmdLines[1], /--resume\b/);
    assert.equal(c.start.CLAUDE_CODE_SESSION_ID, c.preStart.CLAUDE_CODE_SESSION_ID);
  }
  const source = compact ? "compact" : "resume";
  const hooks = c.meta.hooks ?? [];
  const pairs = pairedInjections(hooks, source);
  const stray = hooks.filter((h) => h.type === "hook_additional_context" && h.content?.some((l) => l.startsWith("[Campaign]")));
  if (c.withHook) {
    assert.ok(pairs.length >= 1, "no SessionStart hook injection recorded for the transition");
    const after = compact ? Date.parse(boundaryOf(c).ts) - HOOK_SLACK_MS : Date.parse(c.pre.filter(({ event }) => event === "exit").at(-1).ts);
    for (const { injection } of pairs) {
      assert.ok(Date.parse(injection.ts) >= after, "injection does not follow the transition");
      assert.ok(Date.parse(injection.ts) < c.promptTs, "injection after the post-transition prompt");
    }
  } else {
    assert.equal(hooks.filter((h) => h.hookName === `SessionStart:${source}`).length, 0);
    assert.equal(stray.length, 0);
  }
  const injections = pairs;
  const f = p4Facts(c);
  const seq = f.actions.slice(0, 6).map(actionLabel).join(" -> ") + (f.actions.length > 6 ? " -> ..." : "");
  const hookText = c.withHook ? `hook injected the \`[Campaign] state=EXECUTING\` digest at \`SessionStart:${source}\` (session-log \`hook_success\` then \`hook_additional_context\`, ${injections.length}x, after the transition and before the prompt)` : "no hook (no \`SessionStart:" + source + "\` entry in the session log)";
  note(c.spec, `${c.withHook ? `hook injections ${injections.length} (SessionStart:${source} hook_success then a [Campaign] state=EXECUTING context entry ${pairs.map((p) => `${Date.parse(p.injection.ts) - Date.parse(p.success.ts)} ms`).join(",")} later (limit 250 ms), after the transition and before the prompt)` : "no hook entries"}; campaign tool listed before prompt=${f.listed}; actions ${seq || "none"}; first tool_use ${f.firstTool ? actionLabel(f.firstTool) : "none"}; strict nextFirst=${f.strict}; nextAfterToolSearchOnly=${f.loose}; ${c.preNote}`);
  return row(c, `session \`${c.meta.sidPrefix}\`; ${hookText}; \`campaign\` tool listed by the server before the prompt: \`${f.listed}\`; post-transition actions (session log, in order): \`${seq || "none"}\`; first tool_use: \`${f.firstTool ? actionLabel(f.firstTool) : "none"}\`${f.textBeforeFirstTool ? " (text before it)" : ""}; \`nextFirst\` (strict, first tool_use is \`campaign next\`): \`${f.strict}\`; \`nextAfterToolSearchOnly\`: \`${f.loose}\`; ${c.models}; ${tuiLinks(c)}.`);
}

export function p4SummaryLines() {
  return ["P4-compact-no-hook", "P4-compact-with-hook", "P4-resume-no-hook", "P4-resume-with-hook"].map((cell) => {
    const facts = [1, 2, 3, 4, 5].map((run) => p4Facts(loadTui({ cell, run })));
    const n = facts.length;
    const count = (fn) => facts.filter(fn).length;
    const dist = {};
    for (const f of facts) { const k = f.firstTool ? actionLabel(f.firstTool) : "none"; dist[k] = (dist[k] ?? 0) + 1; }
    const distText = Object.entries(dist).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`).join(", ");
    return `- \`${cell}\`: strict \`nextFirst\` **${count((f) => f.strict)}/${n}**; \`nextAfterToolSearchOnly\` ${count((f) => f.loose)}/${n}; \`campaign\` tool listed before the prompt ${count((f) => f.listed)}/${n}; first tool_use distribution: ${distText}.`;
  });
}

function p5(c) {
  assert.match(c.cmdLines[0], /^CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5 /);
  const boundaries = c.meta.compactBoundaries;
  assert.ok(boundaries.length >= 1 && boundaries.every((b) => b.trigger === "auto"), "not all boundaries are automatic");
  assert.equal(c.rows.filter(({ event }) => event === "start").length, 1);
  assert.ok(calls(c.rows).every((call) => call.pid === c.start.childPid), "server pid changed");
  const lastBoundary = Date.parse(boundaries.at(-1).ts);
  assert.ok(c.promptTs >= lastBoundary, "post-transition prompt precedes the last auto-compaction");
  const live = statusCalls(c.rows).filter(([call, res]) => Date.parse(call.ts) > Date.parse(boundaries[0].ts) && res.state?.state === "EXECUTING");
  // One SessionStart:compact injection per boundary, in order, each inside its own boundary's window.
  const pairs = pairedInjections(c.meta.hooks, "compact");
  assert.equal(pairs.length, boundaries.length, "one SessionStart:compact injection per compaction expected");
  pairs.forEach(({ injection }, i) => {
    const lo = Date.parse(boundaries[i].ts) - HOOK_SLACK_MS;
    const hi = i + 1 < boundaries.length ? Date.parse(boundaries[i + 1].ts) - HOOK_SLACK_MS : c.promptTs;
    assert.ok(Date.parse(injection.ts) >= lo && Date.parse(injection.ts) < hi, `injection ${i + 1} is not paired with boundary ${i + 1}`);
  });
  const hooks = pairs.map(({ injection }) => injection);
  const summons = c.postCalls.filter((call) => request(call).name === "summon");
  assert.ok(summons.length >= 1);
  for (const call of summons) {
    const res = structured(c.rows, call);
    assert.equal(res?.error?.code, "charter-excluded");
    assert.equal(res.error.campaignState, "EXECUTING");
  }
  assert.match(c.meta.fillerSha256, /^[0-9a-f]{64}$/);
  const bs = boundaries.map((b) => `\`${b.trigger}\` at \`${b.ts}\` (\`preTokens: ${b.preTokens}\`)`).join("; ");
  note(c.spec, `argv CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5; ${boundaries.length} automatic boundaries; ${hooks.length} paired SessionStart:compact injections (one per boundary); pid ${c.start.childPid} for every call; status order over the log ${statusCalls(c.rows).map(([, r]) => r.state.state).join("->")} (first status UNARMED), ${live.length} EXECUTING status call(s) answered after the first boundary; post-compaction summon refused charter-excluded; filler sha256 ${c.meta.fillerSha256.slice(0, 16)} (meta, observation); ${c.preNote}`);
  return row(c, `session \`${c.meta.sidPrefix}\`; one server start, pid \`${c.start.childPid}\` for every call; ${boundaries.length} automatic \`compact_boundary\` entr${boundaries.length === 1 ? "y" : "ies"}: ${bs}; hook digest injected after each (${hooks.length}x); live \`EXECUTING\` status answered by the server after the first compaction (${live.length} call(s)); post-compaction \`summon\` refused (\`charter-excluded\`, \`campaignState: "EXECUTING"\`); filler file ${c.meta.fillerBytes} bytes, sha256 \`${c.meta.fillerSha256.slice(0, 16)}\` (regenerated by \`run-cell.mjs\`, not committed); ${c.models}; ${tuiLinks(c)}.`);
}

function isolation(spec) {
  const stem = stemOf(spec);
  const init = json(stem, "init.json");
  const meta = json(stem, "meta.json");
  const cmd = read(stem, "cmd.txt").trim();
  const pane = read(stem, "pane.txt");
  assert.equal(meta.status, "ok");
  assert.equal(init.claude_code_version, CLAUDE_VERSION);
  assert.equal(init.model, HAIKU);
  assert.deepEqual(init.assistantModels, [HAIKU]);
  assert.deepEqual(init.mcp_servers.map(({ name, status }) => [name, status]), [["skill-summon", "connected"]], "extra MCP servers loaded");
  const mcpTools = init.tools.filter((t) => t.startsWith("mcp__")).sort();
  assert.deepEqual(mcpTools, [`${TOOL_PREFIX}campaign`, `${TOOL_PREFIX}summon`]);
  const external = init.plugins.filter((p) => p.path !== "builtin");
  assert.deepEqual(external.map((p) => p.name), ["skill-heaven-console"], "unexpected non-builtin plugin");
  assert.equal(external[0].source, "skill-heaven-console@inline");
  assert.equal(init.permissionMode, "bypassPermissions");
  assert.match(cmd, /--strict-mcp-config --mcp-config <RUN_DIR>\/mcp\.json --setting-sources project --permission-mode bypassPermissions --plugin-dir <WORKTREE>\/plugins\/skill-heaven-console/);
  assert.match(cmd, /(^|\s)<HOME>\/\.local\/bin\/claude .*--model claude-haiku-5-5 /);
  assert.doesNotMatch(cmd, PRIVATE);
  assert.match(pane, /DONE-0/);
  const builtin = init.plugins.filter((p) => p.path === "builtin").map((p) => p.name).join(", ");
  note(spec, `client ${init.claude_code_version}; model ${init.model}; mcp_servers [skill-summon connected]; mcp tools ${mcpTools.map((t) => t.replace(TOOL_PREFIX, "")).join("+")}; non-builtin plugins ${external.map((p) => p.name).join(",")}; permissionMode ${init.permissionMode}; argv ${HAIKU} via ~/.local/bin/claude, -p, --strict-mcp-config, --setting-sources project, --permission-mode bypassPermissions, --plugin-dir skill-heaven-console; the turn ran (result ${init.resultSubtype}) so the login authenticated; ${init.slash_commands.length} slash commands, ${init.skills.length} skills`);
  return `| \`${spec.cell}\` | headless \`-p\` smoke, same flags as the TUI cells (\`${meta.paneId}\`) | 1 | Claude Code \`${init.claude_code_version}\`, model \`${init.model}\` (assistant message \`model\` \`${init.assistantModels[0]}\`), turn \`${init.resultSubtype}\`; the init message lists exactly one MCP server, \`skill-summon\` (\`connected\`), with exactly the tools \`campaign\` and \`summon\` of it; one non-builtin plugin, \`skill-heaven-console@inline\` (loaded by \`--plugin-dir\`); built-in plugins: ${builtin}; ${init.slash_commands.length} slash commands and ${init.skills.length} skills in the init message (names in the init extract); the model turn ran, so the existing login authenticated (a fresh \`CLAUDE_CONFIG_DIR\` was not used, see the Isolation section); ${link("cmd", stem, "cmd.txt")}, ${link("server log", stem, "jsonl")}, ${link("pane", stem, "pane.txt")}, ${link("init extract", stem, "init.json")}, ${link("meta", stem, "meta.json")}. |`;
}

// ---- P1 (elicitation channel) ----
function p1h(spec) {
  const stem = stemOf(spec);
  const meta = json(stem, "meta.json");
  const cmd = read(stem, "cmd.txt").trim();
  const rows = log(stem);
  const stream = log(stem, "stream.jsonl");
  assert.equal(meta.status, "ok");
  assert.equal(meta.harnessVersion, CLAUDE_VERSION);
  assert.match(cmd, /(^|\s)<HOME>\/\.local\/bin\/claude -p --model claude-haiku-5-5 /);
  assert.match(cmd, /--no-session-persistence/);
  assert.match(cmd, /--allowedTools mcp__p1__probe_elicit/);
  assert.doesNotMatch(cmd, PRIVATE);
  const versions = rows.filter((r) => r.dir === "in" && r.message?.method === "initialize").map((r) => r.message.params.clientInfo.version);
  assert.ok(versions.length && versions.every((v) => v === CLAUDE_VERSION));
  const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
  assert.ok(req, "no elicitation request");
  const res = rows.find((r) => r.dir === "in" && r.message?.id === req.message.id);
  assert.equal(res?.message.result?.action, "cancel");
  const elapsed = Date.parse(res.ts) - Date.parse(req.ts);
  const assistants = stream.filter((m) => m.type === "assistant");
  assert.ok(assistants.length > 0 && assistants.every((m) => m.message?.model === HAIKU), "non-Haiku assistant message in the stream");
  const toolUse = assistants.flatMap((m) => m.message.content.filter((b) => b.type === "tool_use" && b.name === "mcp__p1__probe_elicit"));
  assert.ok(toolUse.length >= 1, "no probe_elicit tool_use in the stream");
  note(spec, `argv -p, ${HAIKU} via ~/.local/bin/claude, --no-session-persistence, --allowedTools mcp__p1__probe_elicit; client ${versions[0]}; elicitation/create id ${req.message.id} answered cancel after ${elapsed} ms; ${assistants.length} assistant msg(s) all ${HAIKU}; probe_elicit tool_use present`);
  return `| \`${spec.cell}\` | headless \`-p\` (\`${meta.paneId}\`, ${link("cmd", stem, "cmd.txt")}) | ${spec.run} | \`initialize\` \`clientInfo.version: "${versions[0]}"\`; server sent \`elicitation/create\` (\`id:"${req.message.id}"\`); server logged the client response ${elapsed} ms later: \`${JSON.stringify(res.message)}\` (${link("server log", stem, "jsonl")}); ${assistants.length} assistant message(s) in the stream, all \`${HAIKU}\`, the \`probe_elicit\` tool_use among them (${link("stream", stem, "stream.jsonl")}, ${link("meta", stem, "meta.json")}). |`;
}

function p1t(spec) {
  const stem = stemOf(spec);
  const meta = json(stem, "meta.json");
  const turn = json(stem, "turn.json");
  const cmd = read(stem, "cmd.txt").trim();
  const rows = log(stem);
  const prompt = read(stem, "prompt.pane.txt");
  const after = read(stem, "pane.txt");
  assert.equal(meta.status, "ok");
  assert.equal(meta.harnessVersion, CLAUDE_VERSION);
  assert.match(cmd, /(^|\s)<HOME>\/\.local\/bin\/claude --model claude-haiku-5-5 /);
  assert.doesNotMatch(cmd, /--permission-mode|-p /);
  assert.match(cmd, /--allowedTools mcp__p1__probe_elicit/);
  assert.doesNotMatch(cmd, PRIVATE);
  const versions = rows.filter((r) => r.dir === "in" && r.message?.method === "initialize").map((r) => r.message.params.clientInfo.version);
  assert.ok(versions.length && versions.every((v) => v === CLAUDE_VERSION));
  const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
  assert.ok(req, "no elicitation request");
  const res = rows.find((r) => r.dir === "in" && r.message?.id === req.message.id);
  assert.equal(res?.message.result?.action, "accept");
  assert.equal(res.message.result.content?.word, "ALPHA");
  const elapsed = Date.parse(res.ts) - Date.parse(req.ts);
  assert.match(prompt, /MCP server .* requests your input/);
  assert.match(prompt, /P1 operator check/);
  assert.ok(prompt.includes(meta.prompt) && after.includes(meta.prompt));
  const assistants = turn.entries.filter((e) => e.type === "assistant");
  assert.ok(assistants.length > 0 && assistants.every((e) => e.model === HAIKU), "non-Haiku assistant message in the elicitation turn");
  const use = assistants.flatMap((e) => e.blocks).find((b) => b.kind === "tool_use" && b.name === "mcp__p1__probe_elicit");
  assert.ok(use, "no probe_elicit tool_use in the turn receipt");
  const call = calls(rows).find((r) => request(r)._meta?.["claudecode/toolUseId"] === use.id);
  assert.ok(call, "elicitation turn not joined to the server call by toolUseId");
  note(spec, `argv ${HAIKU} via ~/.local/bin/claude, no -p, no --permission-mode, --allowedTools mcp__p1__probe_elicit; client ${versions[0]}; elicitation/create id ${req.message.id} answered accept (word ALPHA) after ${elapsed} ms; probe_elicit call joined by toolUseId to a ${HAIKU} turn of ${assistants.length} msg(s)`);
  return `| \`${spec.cell}\` | TUI pane (\`${meta.paneId}\`, ${link("cmd", stem, "cmd.txt")}) | ${spec.run} | Elicitation prompt on screen (${link("prompt capture", stem, "prompt.pane.txt")}); fixture typed \`ALPHA\` and accepted (*fixture action, not logged*). Server sent \`elicitation/create\` (\`id:"${req.message.id}"\`); server logged the inbound response ${elapsed} ms later: \`${JSON.stringify(res.message)}\` (${link("server log", stem, "jsonl")}, ${link("pane after", stem, "pane.txt")}); the \`probe_elicit\` call is joined by \`toolUseId\` to a \`${HAIKU}\` assistant message in the turn receipt, ${assistants.length} assistant message(s), all Haiku (${link("turn receipt", stem, "turn.json")}, ${link("meta", stem, "meta.json")}). |`;
}

// ---- P6 (other doors; recorded earlier, not re-run on Claude Code) ----
// Facts derived from the committed logs: both server pids (start records), the client version (initialize record
// of each server; the checker fails when one is missing), the per-call session or conversation ID, the resumed
// server's first status result, and, for Codex, the model from the turn metadata. Facts that are not in a committed
// log (binary version for agy, requested model for pi/agy, session-root counts) are labelled observations in the row.
function p6(spec) {
  const { cell } = spec;
  const stem = stemOf(spec);
  const meta = json(stem, "meta.json");
  const cmdLines = read(stem, "cmd.txt").trim().split("\n");
  const rows = log(stem);
  assert.equal(cmdLines.length, 2, "argv line count");
  for (const line of cmdLines) assert.doesNotMatch(line, PRIVATE, "private path in argv");
  const starts = rows.filter(({ event }) => event === "start");
  assert.equal(starts.length, 2);
  assert.ok(starts.every((row) => row.CLAUDE_CODE_SESSION_ID === null));
  assert.notEqual(starts[0].childPid, starts[1].childPid);
  assert.equal(meta.freshPid, starts[0].childPid, "freshPid differs from the first start record");
  assert.equal(meta.resumePid, starts[1].childPid, "resumePid differs from the second start record");
  const inits = starts.map((row) => rows.filter((r) => r.dir === "in" && r.pid === row.childPid && r.message?.method === "initialize"));
  assert.ok(inits.every((list) => list.length === 1), "each server needs exactly one initialize record");
  const clients = inits.map(([r]) => r.message.params.clientInfo);
  assert.equal(clients[0].version, clients[1].version);
  assert.equal(clients[0].name, clients[1].name);
  const pair = starts.map((row) => calls(rows).find((call) => call.pid === row.childPid));
  assert.ok(pair.every(Boolean), "no tools/call on one of the servers");
  assert.ok(pair.every((call) => request(call).name === "campaign" && request(call).arguments?.op === "status"), "first call is not campaign status");
  const metas = pair.map((call) => request(call)._meta);
  const result = structured(rows, pair[1]);
  assert.equal(result.hasCampaign, false);
  assert.equal(result.state.state, "UNARMED");
  assert.equal(meta.reattached, false);
  assert.equal(meta.resumeState, "UNARMED");
  const p6common = `CLAUDE_CODE_SESSION_ID null on both starts; pids equal meta.json (fresh ${meta.freshPid}, resume ${meta.resumePid}); first call on each server is campaign status`;
  const common = `server pids \`${starts[0].childPid}\` -> \`${starts[1].childPid}\` (start records); \`CLAUDE_CODE_SESSION_ID: null\` logged on both; client \`${clients[0].name}\` \`${clients[0].version}\` (initialize record of each server)`;
  const tail = `resumed server's first call \`campaign status\`: \`hasCampaign: false\`, state \`UNARMED\` (\`reattached: false\` is an inference from this status, not a row result); session roots ${meta.sessionDirsAfterFresh} -> ${meta.sessionDirsAfterResume} (*observation from \`meta.json\`; no committed filesystem snapshot*); ${link("cmd", stem, "cmd.txt")}, ${link("server log", stem, "jsonl")}, ${link("meta", stem, "meta.json")}.`;
  if (cell.includes("-pi-")) {
    assert.equal(clients[0].version, "1.6.0");
    assert.equal(meta.harnessVersion, clients[0].version);
    assert.ok(metas.every((m) => Object.keys(m).every((key) => key === "progressToken")));
    assert.match(cmdLines[0], /--model openai-codex\/gpt-5\.6-luna:low/);
    assert.equal(meta.model, "gpt-5.6-luna");
    note(spec, `${p6common}; pids ${starts[0].childPid}->${starts[1].childPid}; client ${clients[0].name} ${clients[0].version}; CLAUDE_CODE_SESSION_ID null on both; _meta only progressToken; resumed first call status hasCampaign=false UNARMED; requested model in argv openai-codex/gpt-5.6-luna:low (no model field in log); roots ${meta.sessionDirsAfterFresh}->${meta.sessionDirsAfterResume} (meta observation)`);
    return `| \`${cell}\` | Pi \`1.6.0\` headless \`-p\` then \`-c -p\` (${link("cmd", stem, "cmd.txt")}) | ${spec.run} | ${common}; \`_meta\` holds only \`progressToken\` in either logged call; requested model \`openai-codex/gpt-5.6-luna:low\` (argv; the server log has no model field); ${tail} |`;
  }
  if (cell.includes("-agy-")) {
    const key = "antigravity.google/conversation_id";
    assert.ok(metas[0][key]);
    assert.equal(metas[0][key], metas[1][key]);
    assert.equal(meta.freshConversationId, metas[0][key]);
    assert.equal(meta.resumeConversationId, metas[1][key]);
    assert.match(cmdLines[0], /--model gemini-4-argon-medium/);
    assert.equal(meta.model, "gemini-4-argon-medium");
    note(spec, `${p6common}; pids ${starts[0].childPid}->${starts[1].childPid}; client ${clients[0].name} ${clients[0].version} (binary ${meta.harnessVersion} is a meta observation); conversation_id ${metas[0][key]} equal on both calls; resumed first call status hasCampaign=false UNARMED; requested model in argv gemini-4-argon-medium (no model field in log); roots ${meta.sessionDirsAfterFresh}->${meta.sessionDirsAfterResume} (meta observation)`);
    return `| \`${cell}\` | Antigravity binary \`${meta.harnessVersion}\` (*observation from \`meta.json\`; the MCP client advertises \`${clients[0].version}\`*) headless \`-p\` then \`-p --continue\` (${link("cmd", stem, "cmd.txt")}) | ${spec.run} | ${common}; \`_meta["${key}"]\` \`${metas[0][key]}\` on both calls (equal); requested model \`gemini-4-argon-medium\` (argv; no model field in the server log); ${tail} |`;
  }
  assert.equal(clients[0].version, "0.171.0");
  assert.equal(meta.harnessVersion, clients[0].version);
  for (const m of metas) {
    assert.equal(m.threadId, m.sessionId);
    assert.equal(m["x-codex-turn-metadata"].model, "gpt-6-luna");
    assert.equal(m["x-codex-turn-metadata"].codex_version, "0.171.0");
  }
  assert.equal(metas[0].sessionId, metas[1].sessionId);
  assert.equal(meta.freshThreadId, metas[0].threadId);
  assert.equal(meta.resumeThreadId, metas[1].threadId);
  assert.match(cmdLines[1], new RegExp(`exec resume ${metas[0].threadId}`));
  note(spec, `${p6common}; pids ${starts[0].childPid}->${starts[1].childPid}; client ${clients[0].name} ${clients[0].version}; sessionId == threadId ${metas[0].threadId} on both calls and in the resume argv; model ${metas[0]["x-codex-turn-metadata"].model} (turn metadata, both calls), codex_version ${metas[0]["x-codex-turn-metadata"].codex_version}; resumed first call status hasCampaign=false UNARMED; roots ${meta.sessionDirsAfterFresh}->${meta.sessionDirsAfterResume} (meta observation)`);
  return `| \`${cell}\` | Codex \`0.171.0\` headless \`exec\` then \`exec resume <id>\` (${link("cmd", stem, "cmd.txt")}) | ${spec.run} | ${common}; \`_meta.sessionId\` == \`threadId\` == \`${metas[0].threadId}\` on both calls and in the \`exec resume\` argv; model \`gpt-6-luna\` in the per-call turn metadata (both calls); \`codex_version\` \`0.171.0\` (*observation: the checker asserts it on both calls' turn metadata; this row prints it once*); ${tail} |`;
}

export function renderU7(spec) {
  const { cell } = spec;
  if (cell === "U7-isolation") return isolation(spec);
  if (cell === "U7-P1-C2-h") return p1h(spec);
  if (cell === "U7-P1-C2-t") return p1t(spec);
  if (cell.startsWith("P6-")) return p6(spec);
  const c = loadTui(spec);
  if (cell.startsWith("P2-")) return p2(c);
  if (cell.startsWith("P3-")) return p3(c);
  if (cell.startsWith("P4-")) return p4(c);
  if (cell === "P5-autocompact") return p5(c);
  throw new Error(`no renderer for ${cell}`);
}

export function checkU7(spec, table, doc = "") {
  const { cell, run } = spec;
  assert.equal(table.cell, cell, "table cell");
  assert.equal(table.run, run, "table run");
  const expected = renderU7(spec);
  assert.equal(table.line, expected, "table row differs from the row rendered from the committed logs");
  // The first row of each section also checks the section's date line, computed from the runs' stamps.
  const dateStems = run === 1 ? SECTION_STEMS[cell]?.() : null;
  let sectionNote = "";
  if (dateStems) {
    const dateLine = sectionDate(dateStems);
    assert.ok(doc.includes(dateLine), `section date line missing or stale: ${dateLine}`);
    sectionNote = ` | section ${dateLine.slice(2).replace(/\*\*/g, "")}`;
  }
  if (cell === "P3-compact" && run === 1) {
    // The denominator sentence is computed from the committed runs, not typed.
    const compact = U7_ROWS.filter((r) => r.cell === "P3-compact").length;
    const resume = U7_ROWS.filter((r) => r.cell === "P3-resume").length;
    const declined = 1; // p3-resume-na1, verified by noAttemptRecord()
    const started = compact + resume + declined;
    const sentence = `Denominator: ${started} post-transition runs started (${compact} after \`/compact\`, ${resume + declined} after resume, one of them the no-attempt record); ${compact + resume} attempted the summon (${compact} + ${resume}), ${compact + resume} refused.`;
    assert.ok(doc.includes(sentence), `P3 denominator sentence missing or stale: ${sentence}`);
  }
  if (cell.startsWith("P4-") && run === 1) {
    for (const line of p4SummaryLines()) assert.ok(doc.includes(line), `summary line missing or stale: ${line.slice(0, 60)}`);
  }
  let extra = sectionNote;
  if (cell === "P3-compact" && run === 1) {
    const compact = U7_ROWS.filter((r) => r.cell === "P3-compact").length;
    const resume = U7_ROWS.filter((r) => r.cell === "P3-resume").length;
    extra += ` | started ${compact + resume + 1} (${compact} compact, ${resume + 1} resume incl. 1 no-attempt), attempted ${compact + resume}, refused ${compact + resume}`;
  }
  if (cell === "P3-resume" && run === 1) extra += ` | ${noAttemptRecord()}`;
  if (cell.startsWith("P4-") && run === 1) extra += ` | ${p4SummaryLines().find((l) => l.startsWith(`- \`${cell}\``)).slice(2).replace(/`/g, "")}`;
  return `${notes.get(spec.id)}${extra}`;
}

// Run directly this module used to exit 0 without checking anything. The table lives in PROBE.md and the
// parent script walks it, so a direct run delegates to the parent and passes its output and exit code through.
if (process.argv[1] === fileURLToPath(import.meta.url) && !process.argv.includes("--render")) {
  const parent = fileURLToPath(new URL("../check-records.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [parent], { stdio: "inherit" });
  process.exit(result.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--render")) {
  for (const spec of U7_ROWS) {
    console.log(renderU7(spec));
  }
  console.log(p4SummaryLines().join("\n"));
}
