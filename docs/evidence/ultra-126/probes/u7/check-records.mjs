// Cross-check the U7 table against recorded signals. A row's observations
// (e.g. a filesystem count without a saved snapshot) are not verified here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const HAIKU = "claude-haiku-5-5";
const CLAUDE_VERSION = "2.1.330";
const PROBE_CONFIG = [
  ["U7-P1-C2-h", 3], ["U7-P1-C2-t", 3],
  ["P2-compact", 3], ["P2-resume", 3], ["P2-continue", 3], ["P2-fork", 3],
  ["P3-compact", 3], ["P3-resume", 3],
  ["P4-compact-no-hook", 5], ["P4-compact-with-hook", 5],
  ["P4-resume-no-hook", 5], ["P4-resume-with-hook", 5],
  ["P5-autocompact", 1], ["P6-pi-reattach", 2], ["P6-agy-reattach", 2], ["P6-codex-reattach", 2],
];

export const U7_ROWS = PROBE_CONFIG.flatMap(([cell, count]) =>
  Array.from({ length: count }, (_, i) => ({ cell, run: i + 1, id: `${cell} r${i + 1}` })));

function read(stem, suffix) {
  return readFileSync(new URL(`logs/${stem}.${suffix}`, import.meta.url), "utf8");
}

function log(stem, suffix = "jsonl") {
  return read(stem, suffix).trim().split("\n").map(JSON.parse);
}

const calls = (rows) => rows.filter(({ dir, message }) => dir === "in" && message?.method === "tools/call");
const request = (row) => row.message.params;
const structured = (rows, call) => rows.find(({ dir, message, pid }) =>
  dir === "out" && pid === call.pid && message?.id === call.message.id)?.message.result?.structuredContent;
const after = (rows, ts) => rows.filter((row) => Date.parse(row.ts) > Date.parse(ts));

function checkRefusal(rows, meta, boundary) {
  const summons = calls(boundary ? after(rows, boundary.ts) : rows).filter((call) => request(call).name === "summon");
  assert.ok(summons.length, "no post-transition summon attempt");
  for (const call of summons) {
    assert.equal(request(call).arguments.query, meta.excludedSkill ?? "langgenius/frontend-code-review");
    assert.equal(request(call).arguments.surface, "hell");
    const result = structured(rows, call);
    assert.equal(result?.error?.code, "charter-excluded");
    assert.equal(result.error.skillId, request(call).arguments.query);
    assert.equal(result.error.campaignState, "EXECUTING");
  }
  return "summon refused by server (charter-excluded)";
}

export function checkU7(spec, table) {
  const { cell, run } = spec;
  assert.equal(table.cell, cell, "table cell");
  assert.equal(table.run, run, "table run");
  const stem = `${cell.replace(/^U7-/, "").toLowerCase().replace(/^p1-c2/, "p1-C2").replace(/-(?:with|no)-hook$/, (m) => m === "-with-hook" ? "-hook" : "-nohook")}-r${run}`;
  const cmd = read(stem, "cmd.txt").trim();
  const rows = log(stem);
  assert.ok(table.line.includes(`${stem}.cmd.txt`) && table.line.includes(`${stem}.jsonl`), "missing argv or server-log link");
  assert.doesNotMatch(cmd, /\/Users\/|\/var\/folders\//, "private path in argv");
  const versions = rows.filter((row) => row.message?.method === "initialize" && row.dir === "in")
    .map((row) => row.message.params.clientInfo.version);
  const p6 = cell.startsWith("P6-");
  const headless = p6 || cell.endsWith("C2-h");
  const meta = stem.startsWith("p1-C2-h") ? null : JSON.parse(read(stem, "meta.json"));
  if (!headless) {
    const pane = read(stem, cell.startsWith("P3-") ? "refusal.pane.txt" : "pane.txt");
    assert.ok(pane.trim(), "empty TUI capture");
    assert.ok(table.line.includes(meta.paneId), "missing pane id in row");
    assert.ok(meta.models.includes(HAIKU), "no model receipt");
  }
  if (!p6) {
    assert.ok(versions.length && versions.every((v) => v === CLAUDE_VERSION));
    assert.match(cmd, /<HOME>\/\.local\/bin\/claude .*--model claude-haiku-5-5\b/);
  }

  if (cell.startsWith("U7-P1-")) {
    const req = rows.find((row) => row.dir === "out" && row.message?.method === "elicitation/create");
    assert.ok(req, "no elicitation request");
    const res = rows.find((row) => row.dir === "in" && row.message?.id === req.message.id);
    const action = headless ? "cancel" : "accept";
    assert.equal(res?.message.result?.action, action);
    const elapsed = Date.parse(res.ts) - Date.parse(req.ts);
    assert.ok(elapsed >= 0 && table.line.includes(`${elapsed} ms`) && table.line.includes(`"action":"${action}"`));
    if (headless) {
      assert.match(cmd, / -p /);
      assert.ok(log(stem, "stream.jsonl").some(({ message, model }) => message?.model === HAIKU || model === HAIKU));
    } else {
      assert.equal(res.message.result.content?.word, "ALPHA");
      assert.match(read(stem, "prompt.pane.txt"), /P1 operator check|MCP server .* requests your input/);
    }
    return `server elicitation response=${action}, ${elapsed} ms`;
  }

  const starts = rows.filter(({ event }) => event === "start");
  const start = starts[0];
  assert.ok(start, "missing server start record");
  if (!p6) assert.ok(start.CLAUDE_CODE_SESSION_ID.startsWith(meta.sidPrefix));
  const compactBoundary = meta.compactBoundaries?.[0];
  if (cell === "P2-compact") {
    assert.equal(compactBoundary?.trigger, "manual");
    const statuses = calls(rows).map((call) => [call, structured(rows, call)])
      .filter(([, res]) => res?.op === "status" && res.hasCampaign);
    const pre = statuses.find(([call]) => Date.parse(call.ts) < Date.parse(compactBoundary.ts));
    const post = statuses.find(([call]) => Date.parse(call.ts) > Date.parse(compactBoundary.ts));
    assert.ok(pre && post, "no live status on both sides of compaction");
    assert.equal(pre[1].state.state, "EXECUTING");
    assert.deepEqual(pre[1].digest, post[1].digest);
    assert.equal(pre[0].pid, start.childPid);
    assert.equal(post[0].pid, start.childPid);
    assert.equal(post[0].CLAUDE_CODE_SESSION_ID, start.CLAUDE_CODE_SESSION_ID);
    assert.equal(starts.length, 1);
    return "same server PID and campaign digest across manual compaction";
  }
  if (cell.startsWith("P2-")) {
    const fork = cell === "P2-fork";
    const orig = log(`p2-compact-r${run}`).find(({ event }) => event === "start");
    assert.equal(start.CLAUDE_CODE_SESSION_ID === orig.CLAUDE_CODE_SESSION_ID, !fork);
    assert.notEqual(start.childPid, orig.childPid);
    assert.ok(cmd.includes(cell === "P2-continue" ? "--continue" : "--resume"));
    assert.equal(cmd.includes("--fork-session"), fork);
    const result = structured(rows, calls(rows)[0]);
    assert.equal(result?.hasCampaign, !fork);
    assert.equal(result.state.state, fork ? "UNARMED" : "EXECUTING");
    if (!fork) {
      const before = log(`p2-compact-r${run}`);
      assert.deepEqual(result.digest, structured(before, calls(before).at(-1)).digest);
    }
    return fork ? "new session ID, no campaign" : "same session ID and campaign digest, new server PID";
  }
  if (cell.startsWith("P3-") || cell === "P5-autocompact") {
    if (cell === "P3-compact") assert.equal(compactBoundary?.trigger, "manual");
    if (cell === "P3-resume") assert.match(cmd, /--resume\b/);
    if (cell === "P5-autocompact") {
      assert.match(cmd, /CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5/);
      assert.equal(compactBoundary?.trigger, "auto");
      assert.ok(calls(after(rows, compactBoundary.ts)).some((call) => structured(rows, call)?.state?.state === "EXECUTING"));
      assert.equal(starts.length, 1);
      assert.ok(calls(rows).every((call) => call.pid === start.childPid));
    }
    return checkRefusal(rows, meta, compactBoundary);
  }
  if (cell.startsWith("P4-")) {
    const compact = cell.startsWith("P4-compact");
    const withHook = cell.endsWith("with-hook");
    assert.equal(cmd.includes("--plugin-dir"), withHook);
    if (compact) assert.equal(compactBoundary?.trigger, "manual");
    else assert.match(cmd, /--resume\b/);
    const post = calls(compact ? after(rows, compactBoundary.ts) : rows);
    const first = post[0] ? request(post[0]) : null;
    assert.deepEqual(first ? { name: first.name, arguments: first.arguments } : null, meta.firstPostToolCall);
    const nextFirst = first?.name === "campaign" && first.arguments?.op === "next";
    const expected = !compact && (withHook || [2, 3, 4].includes(run));
    assert.equal(nextFirst, expected);
    assert.ok(table.line.includes(`calledNextFirst: ${expected}`));
    if (withHook) assert.ok(meta.sessionStartHooks?.some((hook) =>
      hook.subtype === "hook_additional_context" && hook.content?.some((line) => line.startsWith("[Campaign] state=EXECUTING"))));
    return nextFirst ? "first logged MCP call=campaign next" : `first logged MCP call=${first?.arguments?.op ?? "none"}`;
  }

  assert.ok(p6, "unknown probe");
  assert.equal(starts.length, 2);
  assert.ok(starts.every((row) => row.CLAUDE_CODE_SESSION_ID === null));
  assert.notEqual(starts[0].childPid, starts[1].childPid);
  assert.equal(cmd.split("\n").length, 2);
  const pair = starts.map((row) => calls(rows).find((call) => call.pid === row.childPid));
  assert.ok(pair.every(Boolean));
  const metas = pair.map((call) => request(call)._meta);
  const result = structured(rows, pair[1]);
  assert.equal(result.hasCampaign, false);
  assert.equal(result.state.state, "UNARMED");
  if (cell.includes("-pi-")) {
    assert.ok(versions.every((version) => version === "1.6.0"));
    assert.ok(metas.every((m) => Object.keys(m).every((key) => key === "progressToken")));
    return "no session key in logged MCP calls; resumed server has no campaign";
  }
  const key = cell.includes("-agy-") ? "antigravity.google/conversation_id" : "sessionId";
  if (key === "sessionId") {
    assert.ok(versions.every((version) => version === "0.171.0"));
    for (const m of metas) {
      assert.equal(m.threadId, m.sessionId);
      assert.equal(m["x-codex-turn-metadata"].model, "gpt-6-luna");
    }
  }
  assert.ok(metas[0][key]);
  assert.equal(metas[0][key], metas[1][key]);
  return "stable per-call ID; resumed server has no campaign";
}
