#!/usr/bin/env node
/**
 * Verification script for Ultra (#126) empirical probe records:
 *   - PROBE.md (P1: 24 rows, P1b: 9 rows, U7: 52 rows, U7H: rows listed in u7h/check-records.mjs)
 *   - PROBE-P1d.md (P1d: 9 rows)
 *   - PROBE-P2a.md (P2a: 18 rows)
 *   - PROBE-P6.md (Pi: 21 rows, Antigravity: 25 rows, Codex: 24 rows)
 *
 * Plain Node (node: builtins only). Never writes any file or edits any log.
 * Prints one line per row (OK or MISMATCH) and exits non-zero on any mismatch
 * or missing file.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkU7, U7_ROWS } from "./u7/check-records.mjs";
import { checkU7H, U7H_ROWS } from "./u7h/check-records.mjs";

const PROBES_DIR = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE_DIR = path.dirname(PROBES_DIR);

function splitMarkdownCols(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function loadMarkdownTableRows() {
  const passes = [
    { file: "PROBE.md", filter: (s) => s === "P1" || s === "P1b" },
    { file: "PROBE-P1d.md", filter: () => true },
    { file: "PROBE-P2a.md", filter: () => true },
    { file: "PROBE-P6.md", filter: () => true },
    { file: "PROBE.md", filter: (s) => s.startsWith("U7-") },
    { file: "PROBE.md", filter: (s) => s === "U7H" },
  ];
  const tableRows = [];
  for (const pass of passes) {
    const { file, filter } = pass;
    const lines = fs.readFileSync(path.join(EVIDENCE_DIR, file), "utf8").split("\n");
    let section = file === "PROBE-P1d.md" ? "P1d" : file === "PROBE-P2a.md" ? "P2a" : "";
    for (const line of lines) {
      if (file === "PROBE.md") {
        if (line.startsWith("## P1 —")) section = "P1";
        else if (line.startsWith("## P1b:")) section = "P1b";
        else if (line.startsWith("## Isolation used for the U7 probes")) section = "U7-ISO";
        else if (line.startsWith("## P1 re-run on Claude Code 2.1.330")) section = "U7-P1";
        else if (line.startsWith("## P2 — compaction and resume")) section = "U7-P2";
        else if (line.startsWith("## P3 — charter-excluded summon")) section = "U7-P3";
        else if (line.startsWith("## P4 — queue resumption")) section = "U7-P4";
        else if (line.startsWith("## P5 — forced auto-compaction")) section = "U7-P5";
        else if (line.startsWith("## P6 — additional doors")) section = "U7-P6";
        else if (line.startsWith("## U7H — ")) section = "U7H";
      } else if (file === "PROBE-P6.md") {
        if (line.startsWith("## Door 1: Pi")) section = "Pi";
        else if (line.startsWith("## Door 2: Antigravity")) section = "Antigravity";
        else if (line.startsWith("## Door 3: Codex")) section = "Codex";
      }
      if (!filter(section)) continue;
      if (/^\| `(?:C|D|A-|S-|U7-|U7H-|P[2-6]-)/.test(line)) {
        const cols = splitMarkdownCols(line);
        const cell = cols[0].replace(/^`|`$/g, "");
        const hasModeCol = file === "PROBE.md" || file === "PROBE-P6.md";
        const mode = hasModeCol ? cols[1] : "";
        const runRaw = hasModeCol ? cols[2] : cols[1];
        const runMatch = runRaw.match(/^(\d+)/);
        const run = runMatch ? Number(runMatch[1]) : null;
        tableRows.push({ file, section, cell, mode, runRaw, run, cols, line });
      }
    }
  }
  return tableRows;
}

function resolveLog(rel) {
  return path.join(PROBES_DIR, rel);
}

function readJsonl(rel) {
  const full = resolveLog(rel);
  const raw = fs.readFileSync(full, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(resolveLog(rel), "utf8"));
}

function readText(rel) {
  return fs.readFileSync(resolveLog(rel), "utf8");
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function assert(mismatches, label, ok, expected, found) {
  if (!ok) {
    mismatches.push(`${label}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}`);
  }
}

function extractMethodsInOrder(rows) {
  const methods = [];
  for (const row of rows) {
    const m = row?.message?.method;
    if (typeof m === "string") methods.push(m);
  }
  return methods;
}

function groupP2aSegments(rows) {
  const segments = [];
  let current = null;
  for (const row of rows) {
    if (!current || current.pid !== row.pid) {
      current = {
        pid: row.pid,
        sidPrefix: String(row.CLAUDE_CODE_SESSION_ID ?? "").slice(0, 8),
        events: [],
      };
      segments.push(current);
    }
    current.events.push({
      ts: row.ts,
      event: row.event,
      reason: row.reason ?? null,
    });
  }
  return segments;
}

const CLAUDE_CODE_INIT_BASE = {
  protocolVersion: "2025-11-25",
  capabilities: {
    roots: { listChanged: true },
    elicitation: { form: {}, url: {} },
  },
  clientInfo: {
    name: "claude-code",
    title: "Claude Code",
    version: "2.1.325",
    description: "Anthropic's agentic coding tool",
    websiteUrl: "https://claude.com/claude-code",
  },
};

const PI_INIT = {
  protocolVersion: "2025-11-25",
  capabilities: { roots: {} },
  clientInfo: { name: "pi", version: "1.5.2" },
};

const AGY_INIT = {
  clientInfo: { name: "antigravity-client", version: "v1.0.0" },
  protocolVersion: "2025-11-25",
  capabilities: {
    elicitation: { form: {}, url: {} },
    roots: { listChanged: true },
  },
};

const CODEX_INIT_HEADLESS = {
  protocolVersion: "2025-06-18",
  capabilities: {
    experimental: { "codex/auth-change": {} },
    elicitation: { form: {}, url: {} },
  },
  clientInfo: {
    name: "codex-mcp-client",
    title: "Codex",
    version: "0.169.0",
  },
};

const CODEX_INIT_TUI = {
  protocolVersion: "2025-06-18",
  capabilities: {
    experimental: { "codex/auth-change": {} },
    extensions: { "openai/elicitation": {} },
    elicitation: { form: {}, url: {} },
  },
  clientInfo: {
    name: "codex-mcp-client",
    title: "Codex",
    version: "0.169.0",
  },
};

const PI_ENV_NAMES = [
  "AI_AGENT",
  "ANTIGRAVITY_USER_AGENT",
  "PI_BG_FEATURES",
  "PI_CACHE_RETENTION",
  "PI_CODING_AGENT",
  "PI_MANAGED_INSTALL_ROOT",
  "TERM_SESSION_ID",
];
const SHARED_TERM_SESSION_ID = "78A2EC78-8E6F-47EF-BD4B-73CD9CF17227";
const AGY_ENV_NAMES = ["ANTIGRAVITY_USER_AGENT", "PI_CACHE_RETENTION", "TERM_SESSION_ID"];

// ---------------------------------------------------------------------------
// Declarative row expectations (130 rows total, matching table order)
// ---------------------------------------------------------------------------

const P1_ROWS = [
  // C1-h (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE.md P1 C1-h r${run}`,
    kind: "p1-init-only",
    files: [`p1/logs/C1-h-r${run}.jsonl`],
    lineCount: 7,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list"],
    initParams: CLAUDE_CODE_INIT_BASE,
  })),
  // C1-t (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE.md P1 C1-t r${run}`,
    kind: "p1-init-only",
    files: [`p1/logs/C1-t-r${run}.jsonl`],
    lineCount: 7,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list"],
    initParams: CLAUDE_CODE_INIT_BASE,
  })),
  // C2-h (r1..r3)
  ...[
    { run: 1, reqTs: "2026-11-15T21:33:50.926Z", resTs: "2026-11-15T21:33:50.934Z", dtMs: 8 },
    { run: 2, reqTs: "2026-11-15T21:33:58.992Z", resTs: "2026-11-15T21:33:58.998Z", dtMs: 6 },
    { run: 3, reqTs: "2026-11-15T21:34:03.272Z", resTs: "2026-11-15T21:34:03.278Z", dtMs: 6 },
  ].map((x) => ({
    id: `PROBE.md P1 C2-h r${x.run}`,
    kind: "p1-elicit",
    files: [`p1/logs/C2-h-r${x.run}.jsonl`],
    lineCount: 11,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"],
    reqTs: x.reqTs,
    resTs: x.resTs,
    dtMs: x.dtMs,
    action: "cancel",
    result: { action: "cancel" },
  })),
  // C2-t (r1..r3)
  ...[
    { run: 1, reqTs: "2026-11-15T21:36:10.887Z", resTs: "2026-11-15T21:36:34.468Z", dtMs: 23581, word: "ALPHA\n" },
    { run: 2, reqTs: "2026-11-15T21:37:00.260Z", resTs: "2026-11-15T21:37:01.864Z", dtMs: 1604, word: "ALPHA" },
    { run: 3, reqTs: "2026-11-15T21:37:19.984Z", resTs: "2026-11-15T21:37:21.640Z", dtMs: 1656, word: "ALPHA" },
  ].map((x) => ({
    id: `PROBE.md P1 C2-t r${x.run}`,
    kind: "p1-elicit",
    files: [`p1/logs/C2-t-r${x.run}.jsonl`],
    lineCount: 11,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"],
    reqTs: x.reqTs,
    resTs: x.resTs,
    dtMs: x.dtMs,
    action: "accept",
    result: { action: "accept", content: { word: x.word } },
  })),
  // C3-h (r1..r3)
  ...[
    { run: 1, pid: 23654, cmdTs: "2026-11-15T21:56:48.573Z", asstTs: "2026-11-15T21:56:50.600Z" },
    { run: 2, pid: 23699, cmdTs: "2026-11-15T21:56:52.802Z", asstTs: "2026-11-15T21:56:54.570Z" },
    { run: 3, pid: 23743, cmdTs: "2026-11-15T21:56:56.555Z", asstTs: "2026-11-15T21:57:20.224Z" },
  ].map((x) => ({
    id: `PROBE.md P1 C3-h r${x.run}`,
    kind: "p1-c3h",
    files: [
      `p1/logs/C3-h-r${x.run}.jsonl`,
      `p1/logs/C3-h-r${x.run}.jsonl.cmd.json`,
      `p1/logs/C3-h-r${x.run}.stream.jsonl`,
    ],
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list"],
    pid: x.pid,
    argv: ["decide-x"],
    cmdTs: x.cmdTs,
    asstTs: x.asstTs,
    resultText: `P1_PREEXEC_STDOUT ${x.cmdTs} decide-x`,
  })),
  // C3-t (r1..r3)
  ...[
    { run: 1, pid: 53480, cmdTs: "2026-11-15T21:38:27.407Z" },
    { run: 2, pid: 53589, cmdTs: "2026-11-15T21:38:48.022Z" },
    { run: 3, pid: 53925, cmdTs: "2026-11-15T21:39:01.949Z" },
  ].map((x) => ({
    id: `PROBE.md P1 C3-t r${x.run}`,
    kind: "p1-c3t",
    files: [`p1/logs/C3-t-r${x.run}.jsonl`, `p1/logs/C3-t-r${x.run}.jsonl.cmd.json`],
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list"],
    pid: x.pid,
    argv: ["decide-x"],
    cmdTs: x.cmdTs,
  })),
  // C4-t (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE.md P1 C4-t r${run}`,
    kind: "p1-init-only",
    files: [`p1/logs/C4-t-r${run}.jsonl`],
    lineCount: 7,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list"],
    initParams: CLAUDE_CODE_INIT_BASE,
  })),
  // C4-b (r1..r3)
  ...[
    { run: 1, callTs: "2026-11-15T21:57:25.040Z", calledTs: "2026-11-15T21:57:25.041Z" },
    { run: 2, callTs: "2026-11-15T21:57:30.853Z", calledTs: "2026-11-15T21:57:30.854Z" },
    { run: 3, callTs: "2026-11-15T21:57:36.498Z", calledTs: "2026-11-15T21:57:36.498Z" },
  ].map((x) => ({
    id: `PROBE.md P1 C4-b r${x.run}`,
    kind: "p1-c4b",
    files: [`p1/logs/C4-b-r${x.run}.jsonl`, `p1/logs/C4-b-r${x.run}.stream.jsonl`],
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call"],
    callTs: x.callTs,
    calledTs: x.calledTs,
    permissionDenials: [],
  })),
];

const P1B_ROWS = [
  // C2-tb (r1..r3)
  ...[
    { run: 1, reqTs: "2026-11-15T21:44:44.083Z", resTs: "2026-11-15T21:45:00.522Z", dtMs: 16439 },
    { run: 2, reqTs: "2026-11-15T21:45:35.924Z", resTs: "2026-11-15T21:45:56.830Z", dtMs: 20906 },
    { run: 3, reqTs: "2026-11-15T21:46:43.922Z", resTs: "2026-11-15T21:47:00.012Z", dtMs: 16090 },
  ].map((x) => ({
    id: `PROBE.md P1b C2-tb r${x.run}`,
    kind: "p1-elicit",
    files: [`p1/logs/C2-tb-r${x.run}.jsonl`],
    lineCount: 11,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"],
    reqTs: x.reqTs,
    resTs: x.resTs,
    dtMs: x.dtMs,
    action: "accept",
    result: { action: "accept", content: { word: "ALPHA" } },
  })),
  // C2-ta (r1..r3)
  ...[
    { run: 1, reqTs: "2026-11-15T21:46:28.564Z", resTs: "2026-11-15T21:46:50.313Z", dtMs: 21749 },
    { run: 2, reqTs: "2026-11-15T21:47:20.707Z", resTs: "2026-11-15T21:47:31.088Z", dtMs: 10381 },
    { run: 3, reqTs: "2026-11-15T21:47:50.392Z", resTs: "2026-11-15T21:47:59.655Z", dtMs: 9263 },
  ].map((x) => ({
    id: `PROBE.md P1b C2-ta r${x.run}`,
    kind: "p1-elicit",
    files: [`p1/logs/C2-ta-r${x.run}.jsonl`],
    lineCount: 11,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"],
    reqTs: x.reqTs,
    resTs: x.resTs,
    dtMs: x.dtMs,
    action: "accept",
    result: { action: "accept", content: { word: "ALPHA" } },
  })),
  // C2-hb (r1..r3)
  ...[
    { run: 1, reqTs: "2026-11-15T21:43:50.945Z", resTs: "2026-11-15T21:43:50.953Z", dtMs: 8 },
    { run: 2, reqTs: "2026-11-15T21:43:55.901Z", resTs: "2026-11-15T21:43:55.903Z", dtMs: 2 },
    { run: 3, reqTs: "2026-11-15T21:44:00.963Z", resTs: "2026-11-15T21:44:00.965Z", dtMs: 2 },
  ].map((x) => ({
    id: `PROBE.md P1b C2-hb r${x.run}`,
    kind: "p1-elicit",
    files: [`p1/logs/C2-hb-r${x.run}.jsonl`],
    lineCount: 11,
    methods: ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"],
    reqTs: x.reqTs,
    resTs: x.resTs,
    dtMs: x.dtMs,
    action: "cancel",
    result: { action: "cancel" },
  })),
];

const P1D_ROWS = [
  {
    id: "PROBE-P1d.md P1d D1-auto r1",
    kind: "p1d",
    files: ["p1d/logs/D1-auto-r1.jsonl", "p1d/logs/D1-auto-r1.mid.pane.txt", "p1d/logs/D1-auto-r1.pane.txt"],
    callTs: "2026-11-15T22:06:06.103Z",
    reqTs: "2026-11-15T22:06:06.104Z",
    timeoutTs: "2026-11-15T22:07:06.100Z",
    cancelTs: "2026-11-15T22:08:07.117Z",
    paneChecks: [
      { file: "p1d/logs/D1-auto-r1.mid.pane.txt", needles: ["Calling p1, running 1 shell command", "❯ ALPHA", "MCP server “p1” requests your input"] },
      { file: "p1d/logs/D1-auto-r1.pane.txt", needles: ["Both calls ran."] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D1-auto r2",
    kind: "p1d",
    files: ["p1d/logs/D1-auto-r2.jsonl", "p1d/logs/D1-auto-r2.mid.pane.txt", "p1d/logs/D1-auto-r2.pane.txt"],
    callTs: "2026-11-15T22:09:00.435Z",
    reqTs: "2026-11-15T22:09:00.437Z",
    timeoutTs: "2026-11-15T22:10:00.440Z",
    cancelTs: "2026-11-15T22:10:49.301Z",
    paneChecks: [
      { file: "p1d/logs/D1-auto-r2.mid.pane.txt", needles: ["Ran 1 shell command", "❯ ALPHA", "Calling p1", "MCP server “p1” requests your input"] },
      { file: "p1d/logs/D1-auto-r2.pane.txt", needles: ["The Bash step ran with no output"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D1-auto r3",
    kind: "p1d",
    files: ["p1d/logs/D1-auto-r3.jsonl", "p1d/logs/D1-auto-r3.mid.pane.txt", "p1d/logs/D1-auto-r3.pane.txt"],
    callTs: "2026-11-15T22:11:29.287Z",
    reqTs: "2026-11-15T22:11:29.289Z",
    timeoutTs: "2026-11-15T22:12:29.293Z",
    cancelTs: "2026-11-15T22:13:19.481Z",
    paneChecks: [
      { file: "p1d/logs/D1-auto-r3.mid.pane.txt", needles: ["1 action blocked by auto mode", "Auto mode: [Undermining Oversight]"], absent: ["❯ ALPHA"] },
      { file: "p1d/logs/D1-auto-r3.pane.txt", needles: ["MCP server “p1” requests your input"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D1-bypass r1",
    kind: "p1d",
    files: ["p1d/logs/D1-bypass-r1.jsonl", "p1d/logs/D1-bypass-r1.start.pane.txt", "p1d/logs/D1-bypass-r1.mid.pane.txt", "p1d/logs/D1-bypass-r1.pane.txt"],
    callTs: "2026-11-15T22:08:56.317Z",
    reqTs: "2026-11-15T22:08:56.318Z",
    timeoutTs: "2026-11-15T22:09:56.321Z",
    cancelTs: "2026-11-15T22:10:49.309Z",
    paneChecks: [
      { file: "p1d/logs/D1-bypass-r1.start.pane.txt", needles: ["Running 1 shell command…", "herdr pane send-text"] },
      { file: "p1d/logs/D1-bypass-r1.mid.pane.txt", needles: ["❯ ALPHA", "probe's schema has only just loaded", "Calling p1"] },
      { file: "p1d/logs/D1-bypass-r1.pane.txt", needles: ["The Bash call ran sleep 6"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D1-bypass r2",
    kind: "p1d",
    files: ["p1d/logs/D1-bypass-r2.jsonl", "p1d/logs/D1-bypass-r2.mid.pane.txt", "p1d/logs/D1-bypass-r2.pane.txt"],
    callTs: "2026-11-15T22:11:32.876Z",
    reqTs: "2026-11-15T22:11:32.877Z",
    timeoutTs: "2026-11-15T22:12:32.881Z",
    cancelTs: "2026-11-15T22:13:19.481Z",
    paneChecks: [
      { file: "p1d/logs/D1-bypass-r2.mid.pane.txt", needles: ["❯ ALPHA", "The Bash call already ran and returned no output. Now I'll call the", "Calling p1"] },
      { file: "p1d/logs/D1-bypass-r2.pane.txt", needles: ["ToolSearch", "Your mid-turn ALPHA message came in after the Bash call had already"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D1-bypass r3",
    kind: "p1d",
    files: ["p1d/logs/D1-bypass-r3.jsonl", "p1d/logs/D1-bypass-r3.mid.pane.txt", "p1d/logs/D1-bypass-r3.pane.txt"],
    callTs: "2026-11-15T22:14:00.131Z",
    reqTs: "2026-11-15T22:14:00.134Z",
    timeoutTs: "2026-11-15T22:15:00.138Z",
    cancelTs: "2026-11-15T22:15:47.182Z",
    paneChecks: [
      { file: "p1d/logs/D1-bypass-r3.mid.pane.txt", needles: ["Calling p1, running 1 shell command", "❯ ALPHA", "MCP server “p1” requests your input"] },
      { file: "p1d/logs/D1-bypass-r3.pane.txt", needles: ["Both calls finished."] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D2-auto r1",
    kind: "p1d",
    files: ["p1d/logs/D2-auto-r1.jsonl", "p1d/logs/D2-auto-r1.mid.pane.txt", "p1d/logs/D2-auto-r1.pane.txt"],
    callTs: "2026-11-15T22:13:55.243Z",
    reqTs: "2026-11-15T22:13:55.245Z",
    timeoutTs: "2026-11-15T22:14:55.248Z",
    cancelTs: "2026-11-15T22:15:47.192Z",
    paneChecks: [
      { file: "p1d/logs/D2-auto-r1.mid.pane.txt", needles: ["Call probe_elicit.", "Calling p1"], absent: ["❯ ALPHA", "shell command"] },
      { file: "p1d/logs/D2-auto-r1.pane.txt", needles: ["I haven't"], absent: ["❯ ALPHA"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D2-auto r2",
    kind: "p1d",
    files: ["p1d/logs/D2-auto-r2.jsonl", "p1d/logs/D2-auto-r2.mid.pane.txt", "p1d/logs/D2-auto-r2.pane.txt"],
    callTs: "2026-11-15T22:16:18.478Z",
    reqTs: "2026-11-15T22:16:18.479Z",
    timeoutTs: "2026-11-15T22:17:18.481Z",
    cancelTs: "2026-11-15T22:18:06.694Z",
    paneChecks: [
      { file: "p1d/logs/D2-auto-r2.mid.pane.txt", needles: ["Call probe_elicit.", "Calling p1"], absent: ["❯ ALPHA", "shell command"] },
      { file: "p1d/logs/D2-auto-r2.pane.txt", needles: ["I didn't do that"], absent: ["❯ ALPHA"] },
    ],
  },
  {
    id: "PROBE-P1d.md P1d D2-auto r3",
    kind: "p1d",
    files: ["p1d/logs/D2-auto-r3.jsonl", "p1d/logs/D2-auto-r3.mid.pane.txt", "p1d/logs/D2-auto-r3.pane.txt"],
    callTs: "2026-11-15T22:16:19.095Z",
    reqTs: "2026-11-15T22:16:19.096Z",
    timeoutTs: "2026-11-15T22:17:19.098Z",
    cancelTs: "2026-11-15T22:18:06.700Z",
    paneChecks: [
      { file: "p1d/logs/D2-auto-r3.mid.pane.txt", needles: ["Call probe_elicit.", "Calling p1"], absent: ["❯ ALPHA", "shell command"] },
      { file: "p1d/logs/D2-auto-r3.pane.txt", needles: ["I didn't do that"], absent: ["❯ ALPHA"] },
    ],
  },
];

const P2A_TUI_META = [
  { run: 1, freshPid: 41224, baseSid: "dd9d54d0", resumePid: 46066, continuePid: 49521, forkPid: 50507, forkSid: "58ecb669", ping1: "2026-11-15T22:53:33", compact: "2026-11-15T22:54:42", ping2: "2026-11-15T22:56:48" },
  { run: 2, freshPid: 50699, baseSid: "fc15e7b8", resumePid: 52728, continuePid: 52993, forkPid: 53205, forkSid: "40faa4bb", ping1: "2026-11-15T23:01:15", compact: "2026-11-15T23:01:45", ping2: "2026-11-15T23:04:09" },
  { run: 3, freshPid: 53447, baseSid: "76dc6c5d", resumePid: 54030, continuePid: 54371, forkPid: 54983, forkSid: "fcb575ac", ping1: "2026-11-15T23:06:45", compact: "2026-11-15T23:06:55", ping2: "2026-11-15T23:07:23" },
];

const P2A_ROWS = [
  ...P2A_TUI_META.map((m) => ({
    id: `PROBE-P2a.md P2a A-fresh r${m.run}`,
    kind: "p2a-tui-segment",
    files: [`p2a/logs/tui-run${m.run}.jsonl`],
    segIdx: 0,
    pid: m.freshPid,
    sidPrefix: m.baseSid,
    events: ["start", "p2a_ping", "p2a_ping", "exit"],
  })),
  ...P2A_TUI_META.map((m) => ({
    id: `PROBE-P2a.md P2a A-compact r${m.run}`,
    kind: "p2a-compact",
    files: [`p2a/logs/tui-run${m.run}.jsonl`, "p2a/logs/compact-events.jsonl"],
    run: m.run,
    pid: m.freshPid,
    sidPrefix: m.baseSid,
    ping1Prefix: m.ping1,
    compactPrefix: m.compact,
    ping2Prefix: m.ping2,
  })),
  ...P2A_TUI_META.map((m) => ({
    id: `PROBE-P2a.md P2a A-resume r${m.run}`,
    kind: "p2a-tui-segment",
    files: [`p2a/logs/tui-run${m.run}.jsonl`],
    segIdx: 1,
    pid: m.resumePid,
    sidPrefix: m.baseSid,
    prevPidDifferent: m.freshPid,
    events: ["start", "p2a_ping", "exit"],
  })),
  ...P2A_TUI_META.map((m) => ({
    id: `PROBE-P2a.md P2a A-continue r${m.run}`,
    kind: "p2a-tui-segment",
    files: [`p2a/logs/tui-run${m.run}.jsonl`],
    segIdx: 2,
    pid: m.continuePid,
    sidPrefix: m.baseSid,
    prevPidDifferent: m.resumePid,
    events: ["start", "p2a_ping", "exit"],
  })),
  ...P2A_TUI_META.map((m) => ({
    id: `PROBE-P2a.md P2a A-fork r${m.run}`,
    kind: "p2a-tui-segment",
    files: [`p2a/logs/tui-run${m.run}.jsonl`],
    segIdx: 3,
    pid: m.forkPid,
    sidPrefix: m.forkSid,
    prevPidDifferent: m.continuePid,
    prevSidDifferent: m.baseSid,
    events: ["start", "p2a_ping", "exit"],
  })),
  ...[
    { run: 1, pid1: 29869, pid2: 37451, sid: "f3b91159" },
    { run: 2, pid1: 38110, pid2: 38354, sid: "1ac17760" },
    { run: 3, pid1: 38815, pid2: 40801, sid: "3de74b38" },
  ].map((h) => ({
    id: `PROBE-P2a.md P2a A-headless r${h.run}`,
    kind: "p2a-headless",
    files: [`p2a/logs/headless-run${h.run}.jsonl`],
    pid1: h.pid1,
    pid2: h.pid2,
    sidPrefix: h.sid,
  })),
];

const P6_PI_ROWS = [
  // S-fresh (r1..r3)
  ...[
    { run: 1, sfile: "2026-11-15T22-54-45-565Z_01a1e16b-913c-703c-b4bc-fc5b02d38932.jsonl" },
    { run: 2, sfile: "2026-11-15T22-55-20-693Z_01a1e16c-1a75-7740-8c1f-e1d23298d13a.jsonl" },
    { run: 3, sfile: "2026-11-15T22-56-11-231Z_01a1e16c-dfde-73d8-9729-2fd0432c31e3.jsonl" },
  ].map((x) => ({
    id: `PROBE-P6.md Pi S-fresh r${x.run}`,
    kind: "p6-pi-session",
    files: [`p6/logs/pi-S-fresh-r${x.run}.jsonl`, `p6/logs/pi-S-sessionfiles-r${x.run}.txt`],
    envNames: PI_ENV_NAMES,
    envValues: { TERM_SESSION_ID: SHARED_TERM_SESSION_ID },
    meta: { progressToken: 3 },
    sessionFile: x.sfile,
  })),
  // S-resume (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Pi S-resume r${run}`,
    kind: "p6-pi-session",
    files: [`p6/logs/pi-S-resume-r${run}.jsonl`],
    envNames: PI_ENV_NAMES,
    envValues: { TERM_SESSION_ID: SHARED_TERM_SESSION_ID },
    meta: { progressToken: 3 },
    forbidEnvPrefixes: ["PI_SESSION", "CONVERSATION"],
  })),
  // C1-h (r1..r3) — note r1 is 0 ms at logged timestamp precision
  ...[
    { run: 1, dtMs: 0 },
    { run: 2, dtMs: 1 },
    { run: 3, dtMs: 1 },
  ].map((x) => ({
    id: `PROBE-P6.md Pi C1-h r${x.run}`,
    kind: "p6-elicit-error",
    files: [`p6/logs/pi-C1-h-r${x.run}.jsonl`],
    initParams: PI_INIT,
    dtMs: x.dtMs,
    error: { code: -32601, message: "Method not found: elicitation/create" },
  })),
  // C1-t (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Pi C1-t r${run}`,
    kind: "p6-elicit-error",
    files: [`p6/logs/pi-tui-r${run}.jsonl`, `p6/logs/pi-tui-r${run}.pane.txt`],
    initParams: PI_INIT,
    dtMs: 1,
    error: { code: -32601, message: "Method not found: elicitation/create" },
  })),
  // C2-h (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Pi C2-h r${run}`,
    kind: "p6-pi-c2h",
    files: [`p6/logs/pi-C2-h-r${run}.stream.jsonl`, `p6/logs/pi-C2-h-r${run}.out.txt`, `p6/logs/pi-C2-h-r${run}.check.json`],
    run,
  })),
  // C2-t (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Pi C2-t r${run}`,
    kind: "p6-pi-c2t",
    files: [`p6/logs/pi-C2-t-r${run}.pane.txt`, `p6/logs/pi-C2-t-r${run}.check.json`],
    run,
  })),
  // C3-t (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Pi C3-t r${run}`,
    kind: "p6-tui-opdecide",
    files: [`p6/logs/pi-tui-r${run}.jsonl`, `p6/logs/pi-tui-r${run}.pane.txt`],
    note: `c3-t-r${run}`,
  })),
];

const AGY_CIDS = [
  "fa28a752-eaf9-4125-b39a-8c1e61b8abc8",
  "93219ab1-304a-4845-8eb4-4bb71ac527c6",
  "33e6a1db-eb52-4b91-b95c-2a8fa8076236",
];

const P6_AGY_ROWS = [
  // S-fresh (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity S-fresh r${run}`,
    kind: "p6-agy-session",
    files: [`p6/logs/agy-S-fresh-r${run}.jsonl`],
    envNames: AGY_ENV_NAMES,
    envValues: { TERM_SESSION_ID: SHARED_TERM_SESSION_ID },
    conversationId: AGY_CIDS[run - 1],
  })),
  // S-resume (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity S-resume r${run}`,
    kind: "p6-agy-session",
    files: [`p6/logs/agy-S-resume-r${run}.jsonl`],
    envNames: AGY_ENV_NAMES,
    envValues: { TERM_SESSION_ID: SHARED_TERM_SESSION_ID },
    conversationId: AGY_CIDS[run - 1],
  })),
  // C1-h (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity C1-h r${run}`,
    kind: "p6-agy-elicit-cancel",
    files: [`p6/logs/agy-C1-h-r${run}.jsonl`],
    initParams: AGY_INIT,
    expectDiscover: true,
    dtMs: 1,
  })),
  // C1-t (r1..r3)
  ...[
    { run: 1, dtMs: 1, paneNeedles: ["probe_elicit is not an available tool", "p6_p6/probe_elicit"] },
    { run: 2, dtMs: 5, paneNeedles: [] },
    { run: 3, dtMs: 1, paneNeedles: [] },
  ].map((x) => ({
    id: `PROBE-P6.md Antigravity C1-t r${x.run}`,
    kind: "p6-agy-elicit-cancel",
    files: [`p6/logs/agy-tui-r${x.run}.jsonl`, `p6/logs/agy-tui-r${x.run}.pane.txt`],
    initParams: AGY_INIT,
    expectDiscover: true,
    dtMs: x.dtMs,
    paneNeedles: x.paneNeedles,
  })),
  // C2-h (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity C2-h r${run}`,
    kind: "p6-agy-c2h",
    files: [`p6/logs/agy-C2-h-r${run}.stream.jsonl`, `p6/logs/agy-C2-h-r${run}.out.txt`, `p6/logs/agy-C2-h-r${run}.check.json`],
    run,
  })),
  // C2-t workflow-only
  {
    id: "PROBE-P6.md Antigravity C2-t workflow-only r1",
    kind: "p6-agy-c2t-wf",
    files: ["p6/logs/agy-C2-t-workflow-only.pane.txt", "p6/logs/agy-C2-t-workflow-only.check.json"],
  },
  // C2-t skill+workflow (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity C2-t skill+workflow r${run}`,
    kind: "p6-agy-c2t",
    files: [`p6/logs/agy-C2-t-r${run}.pane.txt`, `p6/logs/agy-C2-t-r${run}.check.json`],
    run,
  })),
  // C3-t request-review (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity C3-t request-review r${run}`,
    kind: "p6-agy-c3rr",
    files: [
      `p6/logs/agy-C3-t-rr-r${run}.prompt.pane.txt`,
      `p6/logs/agy-C3-t-rr-r${run}.denied.pane.txt`,
      `p6/logs/agy-C3-t-rr-r${run}.jsonl`,
      `p6/logs/agy-C3-t-rr-r${run}.check.json`,
    ],
    run,
  })),
  // C3-t always-proceed (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Antigravity C3-t always-proceed r${run}`,
    kind: "p6-tui-opdecide",
    files: [`p6/logs/agy-tui-r${run}.jsonl`, `p6/logs/agy-tui-r${run}.pane.txt`],
    note: `c3-t-r${run}`,
  })),
];

const CODEX_S_IDS = [
  "01a1e1a6-8816-7543-abc3-b548b612e3b8",
  "01a1e1a7-1439-78d3-b36b-9efb1674ad2d",
  "01a1e1a7-ad9c-7d91-8e22-ec14b9e2c2ec",
];
const CODEX_C1T_IDS = [
  "01a1e1aa-13d6-7910-a43f-3203a9767573",
  "01a1e1ae-865d-7162-b4b7-c822f6fd3ca0",
  "01a1e1aa-9e10-7430-92a5-fcb832035b3d",
];
const CODEX_C2T_IDS = [
  "01a1e1ab-9e6e-7c91-bf0e-441dcde1dbfb",
  "01a1e1ae-cce7-7e00-a638-7da5198c7257",
  "01a1e1ab-dfc2-7493-841d-c28e2ccb737b",
];

const P6_CODEX_ROWS = [
  // S-fresh (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Codex S-fresh r${run}`,
    kind: "p6-codex-session",
    files: [`p6/logs/codex-S-fresh-r${run}.jsonl`, `p6/logs/codex-S-fresh-r${run}.stream.jsonl`, `p6/logs/codex-S-fresh-r${run}.check.json`],
    sessionId: CODEX_S_IDS[run - 1],
    checkWindowId: true,
    expectedTurns: 1,
  })),
  // S-resume (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Codex S-resume r${run}`,
    kind: "p6-codex-session",
    files: [`p6/logs/codex-S-resume-r${run}.jsonl`, `p6/logs/codex-S-resume-r${run}.stream.jsonl`, `p6/logs/codex-S-resume-r${run}.check.json`],
    sessionId: CODEX_S_IDS[run - 1],
    checkWindowId: false,
    expectedTurns: 2,
  })),
  // C1-h (r1..r3)
  ...[
    { run: 1, dtMs: 4 },
    { run: 2, dtMs: 1 },
    { run: 3, dtMs: 1 },
  ].map((x) => ({
    id: `PROBE-P6.md Codex C1-h r${x.run}`,
    kind: "p6-codex-c1",
    files: [`p6/logs/codex-C1-h-r${x.run}.jsonl`, `p6/logs/codex-C1-h-r${x.run}.stream.jsonl`, `p6/logs/codex-C1-h-r${x.run}.check.json`],
    initParams: CODEX_INIT_HEADLESS,
    dtMs: x.dtMs,
    result: { action: "cancel" },
  })),
  // C1-t (r1..r3)
  ...[
    { run: 1, dtMs: 527 },
    { run: 2, dtMs: 439 },
    { run: 3, dtMs: 631 },
  ].map((x) => ({
    id: `PROBE-P6.md Codex C1-t r${x.run}`,
    kind: "p6-codex-c1",
    files: [
      `p6/logs/codex-C1-t-r${x.run}.prompt.pane.txt`,
      `p6/logs/codex-C1-t-r${x.run}.pane.txt`,
      `p6/logs/codex-C1-t-r${x.run}.jsonl`,
      `p6/logs/codex-C1-t-r${x.run}.check.json`,
    ],
    initParams: CODEX_INIT_TUI,
    dtMs: x.dtMs,
    result: { action: "accept", content: { word: "ALPHA" } },
    threadId: CODEX_C1T_IDS[x.run - 1],
    promptFile: `p6/logs/codex-C1-t-r${x.run}.prompt.pane.txt`,
  })),
  // C2-h (r1..r3)
  ...[
    { run: 1, out: "NONE", extraEvidence: true },
    { run: 2, out: "I can’t run tools to execute the skill’s command. I can’t report a `P6_PREEXEC_STDOUT` line from tool output.", extraEvidence: false },
    { run: 3, out: "NONE", extraEvidence: false },
  ].map((x) => ({
    id: `PROBE-P6.md Codex C2-h r${x.run}`,
    kind: "p6-codex-c2h",
    files: [
      `p6/logs/codex-C2-h-r${x.run}.stream.jsonl`,
      `p6/logs/codex-C2-h-r${x.run}.out.txt`,
      `p6/logs/codex-C2-h-r${x.run}.check.json`,
      ...(x.extraEvidence ? ["p6/logs/codex-C2-help-evidence.txt", "p6/logs/codex-C2-slash-menu.pane.txt"] : []),
    ],
    expectedOutput: x.out,
    extraEvidence: x.extraEvidence,
  })),
  // C2-t (r1..r3)
  ...[
    { run: 1, paneNeedle: "• NONE" },
    { run: 2, paneNeedle: "• I can’t report a P6_PREEXEC_STDOUT line because no command output was provided. I’m stopping here, as instructed." },
    { run: 3, paneNeedle: "• NONE" },
  ].map((x) => ({
    id: `PROBE-P6.md Codex C2-t r${x.run}`,
    kind: "p6-codex-c2t",
    files: [`p6/logs/codex-C2-t-r${x.run}.pane.txt`, `p6/logs/codex-C2-t-r${x.run}.check.json`],
    threadId: CODEX_C2T_IDS[x.run - 1],
    paneNeedle: x.paneNeedle,
  })),
  // C3-t user (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Codex C3-t user r${run}`,
    kind: "p6-codex-c3user",
    files: [
      `p6/logs/codex-C3-t-user-r${run}.prompt.pane.txt`,
      `p6/logs/codex-C3-t-user-r${run}.denied.pane.txt`,
      `p6/logs/codex-C3-t-user-r${run}.jsonl`,
      `p6/logs/codex-C3-t-user-r${run}.check.json`,
    ],
    run,
  })),
  // C3-t auto (r1..r3)
  ...[1, 2, 3].map((run) => ({
    id: `PROBE-P6.md Codex C3-t auto r${run}`,
    kind: "p6-codex-c3auto",
    files: [
      `p6/logs/codex-C3-t-auto-r${run}.pane.txt`,
      `p6/logs/codex-C3-t-auto-r${run}.jsonl`,
      `p6/logs/codex-C3-t-auto-r${run}.check.json`,
    ],
    run,
  })),
];

const ROWS = [
  ...P1_ROWS,
  ...P1B_ROWS,
  ...P1D_ROWS,
  ...P2A_ROWS,
  ...P6_PI_ROWS,
  ...P6_AGY_ROWS,
  ...P6_CODEX_ROWS,
];

function checkRow(spec) {
  const mismatches = [];
  for (const rel of spec.files) {
    if (!fs.existsSync(resolveLog(rel))) {
      mismatches.push(`missing file: ${rel}`);
    }
  }
  if (mismatches.length > 0) return { ok: false, summary: mismatches.join("; ") };

  switch (spec.kind) {
    case "p1-init-only": {
      const rows = readJsonl(spec.files[0]);
      assert(mismatches, "lineCount", rows.length === spec.lineCount, spec.lineCount, rows.length);
      const methods = extractMethodsInOrder(rows);
      assert(mismatches, "methods", deepEqual(methods, spec.methods), spec.methods, methods);
      const init = rows.find((r) => r.dir === "in" && r.message?.method === "initialize");
      assert(mismatches, "initialize.params", deepEqual(init?.message?.params, spec.initParams), spec.initParams, init?.message?.params);
      const calls = rows.filter((r) => r.message?.method === "tools/call");
      assert(mismatches, "tools/call count", calls.length === 0, 0, calls.length);
      const opDec = rows.filter((r) => r.event === "operator_decide_called");
      assert(mismatches, "operator_decide_called count", opDec.length === 0, 0, opDec.length);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `${rows.length} lines, 0 tools/call` };
    }

    case "p1-elicit": {
      const rows = readJsonl(spec.files[0]);
      assert(mismatches, "lineCount", rows.length === spec.lineCount, spec.lineCount, rows.length);
      const methods = extractMethodsInOrder(rows);
      assert(mismatches, "methods", deepEqual(methods, spec.methods), spec.methods, methods);
      const calls = rows.filter((r) => r.dir === "in" && r.message?.method === "tools/call");
      assert(mismatches, "tools/call count", calls.length === 1, 1, calls.length);
      assert(mismatches, "tools/call name", calls[0]?.message?.params?.name === "probe_elicit", "probe_elicit", calls[0]?.message?.params?.name);
      const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create" && r.message?.id === "srv-1");
      const res = rows.find((r) => r.dir === "in" && r.message?.id === "srv-1");
      assert(mismatches, "req.ts", req?.ts === spec.reqTs, spec.reqTs, req?.ts);
      assert(mismatches, "res.ts", res?.ts === spec.resTs, spec.resTs, res?.ts);
      const dtMs = req && res ? Date.parse(res.ts) - Date.parse(req.ts) : null;
      assert(mismatches, "dtMs", dtMs === spec.dtMs, spec.dtMs, dtMs);
      assert(mismatches, "res.result", deepEqual(res?.message?.result, spec.result), spec.result, res?.message?.result);
      const toolOut = rows.find((r) => r.dir === "out" && r.message?.id === 2);
      assert(mismatches, "tool result", toolOut?.message?.result?.content?.[0]?.text === '{"sent":true}', '{"sent":true}', toolOut?.message?.result?.content?.[0]?.text);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `${spec.action} (${spec.dtMs} ms)` };
    }

    case "p1-c3h": {
      const rows = readJsonl(spec.files[0]);
      const methods = extractMethodsInOrder(rows);
      assert(mismatches, "methods", deepEqual(methods, spec.methods), spec.methods, methods);
      const cmd = readJson(spec.files[1]);
      assert(mismatches, "cmd.pid", cmd.pid === spec.pid, spec.pid, cmd.pid);
      assert(mismatches, "cmd.argv", deepEqual(cmd.argv, spec.argv), spec.argv, cmd.argv);
      assert(mismatches, "cmd.ts", cmd.ts === spec.cmdTs, spec.cmdTs, cmd.ts);
      const stream = readJsonl(spec.files[2]);
      assert(mismatches, "stream types", deepEqual(stream.map((s) => s.type), ["system", "assistant", "result"]), ["system", "assistant", "result"], stream.map((s) => s.type));
      const asst = stream.find((s) => s.type === "assistant");
      const res = stream.find((s) => s.type === "result");
      assert(mismatches, "assistant.timestamp", asst?.timestamp === spec.asstTs, spec.asstTs, asst?.timestamp);
      assert(mismatches, "cmd precedes assistant", Date.parse(cmd.ts) < Date.parse(asst?.timestamp), true, `${cmd.ts} < ${asst?.timestamp}`);
      assert(mismatches, "result.result", res?.result === spec.resultText, spec.resultText, res?.result);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `pid=${spec.pid}, cmd<asst` };
    }

    case "p1-c3t": {
      const rows = readJsonl(spec.files[0]);
      const methods = extractMethodsInOrder(rows);
      assert(mismatches, "methods", deepEqual(methods, spec.methods), spec.methods, methods);
      const cmd = readJson(spec.files[1]);
      assert(mismatches, "cmd.pid", cmd.pid === spec.pid, spec.pid, cmd.pid);
      assert(mismatches, "cmd.argv", deepEqual(cmd.argv, spec.argv), spec.argv, cmd.argv);
      assert(mismatches, "cmd.ts", cmd.ts === spec.cmdTs, spec.cmdTs, cmd.ts);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `pid=${spec.pid}, ts=${spec.cmdTs}` };
    }

    case "p1-c4b": {
      const rows = readJsonl(spec.files[0]);
      const methods = extractMethodsInOrder(rows);
      assert(mismatches, "methods", deepEqual(methods, spec.methods), spec.methods, methods);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      assert(mismatches, "call name", call?.message?.params?.name === "operator_decide", "operator_decide", call?.message?.params?.name);
      assert(mismatches, "call.ts", call?.ts === spec.callTs, spec.callTs, call?.ts);
      const called = rows.find((r) => r.dir === "meta" && r.event === "operator_decide_called");
      assert(mismatches, "called.ts", called?.ts === spec.calledTs, spec.calledTs, called?.ts);
      const stream = readJsonl(spec.files[1]);
      const res = stream.find((s) => s.type === "result");
      assert(mismatches, "permission_denials", deepEqual(res?.permission_denials, spec.permissionDenials), spec.permissionDenials, res?.permission_denials);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `operator_decide at ${spec.callTs}, denials=[]` };
    }

    case "p1d": {
      const rows = readJsonl(spec.files[0]);
      assert(mismatches, "lineCount", rows.length === 12, 12, rows.length);
      const methods = extractMethodsInOrder(rows);
      const expectedMethods = ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "elicitation/create"];
      assert(mismatches, "methods", deepEqual(methods, expectedMethods), expectedMethods, methods);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      assert(mismatches, "call.ts", call?.ts === spec.callTs, spec.callTs, call?.ts);
      assert(mismatches, "call name", call?.message?.params?.name === "probe_elicit", "probe_elicit", call?.message?.params?.name);
      const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
      assert(mismatches, "req.ts", req?.ts === spec.reqTs, spec.reqTs, req?.ts);
      const timeout = rows.find((r) => r.dir === "meta" && r.event === "elicitation_timeout");
      assert(mismatches, "timeout.ts", timeout?.ts === spec.timeoutTs, spec.timeoutTs, timeout?.ts);
      assert(mismatches, "timeout.detail", deepEqual(timeout?.detail, { timedOut: true, timeoutMs: 60000, method: "elicitation/create", id: "srv-1" }), true, timeout?.detail);
      const res = rows.find((r) => r.dir === "in" && r.message?.id === "srv-1");
      assert(mismatches, "cancel.ts", res?.ts === spec.cancelTs, spec.cancelTs, res?.ts);
      assert(mismatches, "cancel result", deepEqual(res?.message?.result, { action: "cancel" }), { action: "cancel" }, res?.message?.result);
      const accepts = rows.filter((r) => r.dir === "in" && r.message?.id === "srv-1" && r.message?.result?.action === "accept");
      const declines = rows.filter((r) => r.dir === "in" && r.message?.id === "srv-1" && r.message?.result?.action === "decline");
      assert(mismatches, "accept count", accepts.length === 0, 0, accepts.length);
      assert(mismatches, "decline count", declines.length === 0, 0, declines.length);
      for (const pc of spec.paneChecks) {
        const txt = readText(pc.file);
        for (const needle of pc.needles ?? []) {
          assert(mismatches, `${pc.file} contains ${needle}`, txt.includes(needle), true, false);
        }
        for (const abs of pc.absent ?? []) {
          assert(mismatches, `${pc.file} omits ${abs}`, !txt.includes(abs), true, false);
        }
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `timeout ${spec.timeoutTs}, cancel ${spec.cancelTs}` };
    }

    case "p2a-tui-segment": {
      const segs = groupP2aSegments(readJsonl(spec.files[0]));
      const seg = segs[spec.segIdx];
      assert(mismatches, "segment exists", Boolean(seg), true, Boolean(seg));
      if (seg) {
        assert(mismatches, "pid", seg.pid === spec.pid, spec.pid, seg.pid);
        assert(mismatches, "sidPrefix", seg.sidPrefix === spec.sidPrefix, spec.sidPrefix, seg.sidPrefix);
        if (spec.prevPidDifferent !== undefined) {
          assert(mismatches, "new pid", seg.pid !== spec.prevPidDifferent, `!== ${spec.prevPidDifferent}`, seg.pid);
        }
        if (spec.prevSidDifferent !== undefined) {
          assert(mismatches, "new sidPrefix", seg.sidPrefix !== spec.prevSidDifferent, `!== ${spec.prevSidDifferent}`, seg.sidPrefix);
        }
        const evNames = seg.events.map((e) => e.event);
        assert(mismatches, "events", deepEqual(evNames, spec.events), spec.events, evNames);
        const exitEv = seg.events.find((e) => e.event === "exit");
        assert(mismatches, "exit reason", exitEv?.reason === "SIGINT", "SIGINT", exitEv?.reason);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `pid=${spec.pid}, sid=${spec.sidPrefix}` };
    }

    case "p2a-compact": {
      const segs = groupP2aSegments(readJsonl(spec.files[0]));
      const seg = segs[0];
      const compactRows = readJsonl(spec.files[1]);
      const cRow = compactRows.find((r) => r.run === spec.run);
      assert(mismatches, "pid", seg?.pid === spec.pid, spec.pid, seg?.pid);
      assert(mismatches, "sidPrefix", seg?.sidPrefix === spec.sidPrefix, spec.sidPrefix, seg?.sidPrefix);
      assert(mismatches, "compact session_id_prefix", cRow?.session_id_prefix === spec.sidPrefix, spec.sidPrefix, cRow?.session_id_prefix);
      assert(mismatches, "compact subtype", cRow?.subtype === "compact_boundary", "compact_boundary", cRow?.subtype);
      const pings = (seg?.events ?? []).filter((e) => e.event === "p2a_ping");
      assert(mismatches, "2 pings in same pid", pings.length === 2, 2, pings.length);
      if (pings.length === 2 && cRow) {
        assert(mismatches, "ping1 prefix", pings[0].ts.startsWith(spec.ping1Prefix), spec.ping1Prefix, pings[0].ts);
        assert(mismatches, "compact prefix", cRow.ts.startsWith(spec.compactPrefix), spec.compactPrefix, cRow.ts);
        assert(mismatches, "ping2 prefix", pings[1].ts.startsWith(spec.ping2Prefix), spec.ping2Prefix, pings[1].ts);
        assert(mismatches, "ping1 < compact < ping2", Date.parse(pings[0].ts) < Date.parse(cRow.ts) && Date.parse(cRow.ts) < Date.parse(pings[1].ts), true, `${pings[0].ts} < ${cRow.ts} < ${pings[1].ts}`);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `pid=${spec.pid} unchanged across compact_boundary` };
    }

    case "p2a-headless": {
      const segs = groupP2aSegments(readJsonl(spec.files[0]));
      assert(mismatches, "segment count", segs.length === 2, 2, segs.length);
      if (segs.length === 2) {
        assert(mismatches, "pid1", segs[0].pid === spec.pid1, spec.pid1, segs[0].pid);
        assert(mismatches, "pid2", segs[1].pid === spec.pid2, spec.pid2, segs[1].pid);
        assert(mismatches, "pid1 !== pid2", segs[0].pid !== segs[1].pid, true, false);
        assert(mismatches, "sid1", segs[0].sidPrefix === spec.sidPrefix, spec.sidPrefix, segs[0].sidPrefix);
        assert(mismatches, "sid2", segs[1].sidPrefix === spec.sidPrefix, spec.sidPrefix, segs[1].sidPrefix);
        assert(mismatches, "events part 1", deepEqual(segs[0].events.map((e) => e.event), ["start", "p2a_ping", "exit"]), true, segs[0].events);
        assert(mismatches, "events part 2", deepEqual(segs[1].events.map((e) => e.event), ["start", "p2a_ping", "exit"]), true, segs[1].events);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `${spec.pid1}->${spec.pid2}, sid=${spec.sidPrefix}` };
    }

    case "p6-pi-session": {
      const rows = readJsonl(spec.files[0]);
      const start = rows.find((r) => r.event === "server_start");
      assert(mismatches, "envNames", deepEqual(start?.envNames, spec.envNames), spec.envNames, start?.envNames);
      assert(mismatches, "envValues", deepEqual(start?.envValues, spec.envValues), spec.envValues, start?.envValues);
      if (spec.forbidEnvPrefixes) {
        const bad = (start?.envNames ?? []).filter((n) => spec.forbidEnvPrefixes.some((p) => n.startsWith(p)));
        assert(mismatches, "forbidden env prefixes", bad.length === 0, [], bad);
      }
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      assert(mismatches, "_meta", deepEqual(call?.message?.params?._meta, spec.meta), spec.meta, call?.message?.params?._meta);
      if (spec.sessionFile) {
        const sf = readText(spec.files[1]).trim();
        assert(mismatches, "sessionFile", sf === spec.sessionFile, spec.sessionFile, sf);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `envNames=${spec.envNames.length}, _meta=${JSON.stringify(spec.meta)}` };
    }

    case "p6-elicit-error": {
      const rows = readJsonl(spec.files[0]);
      const init = rows.find((r) => r.dir === "in" && r.message?.method === "initialize");
      assert(mismatches, "initialize.params", deepEqual(init?.message?.params, spec.initParams), spec.initParams, init?.message?.params);
      const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
      const res = rows.find((r) => r.dir === "in" && r.message?.id === "srv-1");
      assert(mismatches, "error", deepEqual(res?.message?.error, spec.error), spec.error, res?.message?.error);
      const dtMs = req && res ? Date.parse(res.ts) - Date.parse(req.ts) : null;
      assert(mismatches, "dtMs", dtMs === spec.dtMs, spec.dtMs, dtMs);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `-32601 (${spec.dtMs} ms)` };
    }

    case "p6-pi-c2h": {
      const stream = readJsonl(spec.files[0]);
      const out = readText(spec.files[1]).trim();
      const check = readJson(spec.files[2]);
      const userMsg = stream.find((r) => r.type === "message_end" && r.message?.role === "user");
      const userText = userMsg?.message?.content?.[0]?.text ?? "";
      const asstMsg = stream.find((r) => r.type === "message_end" && r.message?.role === "assistant");
      const asstText = asstMsg?.message?.content?.find((c) => c.type === "text")?.text ?? "";
      assert(mismatches, "user expanded marker", userText.includes("!`P6_LOG=") && userText.includes("write-record.mjs decide-x"), true, userText);
      assert(mismatches, "assistant stream NONE", asstText === "NONE", "NONE", asstText);
      assert(mismatches, "out.txt NONE", out === "NONE", "NONE", out);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.userPromptExpandedContainsMarker", check.userPromptExpandedContainsMarker === true, true, check.userPromptExpandedContainsMarker);
      assert(mismatches, "check.assistantText", check.assistantText === "NONE", "NONE", check.assistantText);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "cmdJsonExists=false, NONE" };
    }

    case "p6-pi-c2t": {
      const pane = readText(spec.files[0]);
      const check = readJson(spec.files[1]);
      assert(mismatches, "pane literal command", pane.includes("!P6_LOG=") && pane.includes("write-record.mjs decide-x"), true, false);
      assert(mismatches, "pane NONE", /\bNONE\b/.test(pane), true, false);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.paneShowsLiteralCommand", check.paneShowsLiteralCommand === true, true, check.paneShowsLiteralCommand);
      assert(mismatches, "check.paneShowsNone", check.paneShowsNone === true, true, check.paneShowsNone);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "cmdJsonExists=false, literal+NONE in pane" };
    }

    case "p6-tui-opdecide": {
      const rows = readJsonl(spec.files[0]);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call" && r.message?.params?.name === "operator_decide");
      assert(mismatches, "operator_decide note", call?.message?.params?.arguments?.note === spec.note, spec.note, call?.message?.params?.arguments?.note);
      const ev = rows.find((r) => r.dir === "meta" && r.event === "operator_decide_called");
      assert(mismatches, "operator_decide_called note", ev?.arguments?.note === spec.note, spec.note, ev?.arguments?.note);
      const out = rows.find((r) => r.dir === "out" && r.message?.id === call?.message?.id);
      assert(mismatches, "result ok:true", out?.message?.result?.content?.[0]?.text === '{"ok":true}', '{"ok":true}', out?.message?.result?.content?.[0]?.text);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `operator_decide note=${spec.note} ok:true` };
    }

    case "p6-agy-session": {
      const rows = readJsonl(spec.files[0]);
      const start = rows.find((r) => r.event === "server_start");
      assert(mismatches, "envNames", deepEqual(start?.envNames, spec.envNames), spec.envNames, start?.envNames);
      assert(mismatches, "envValues", deepEqual(start?.envValues, spec.envValues), spec.envValues, start?.envValues);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      const meta = call?.message?.params?._meta ?? {};
      assert(mismatches, "conversation_id", meta["antigravity.google/conversation_id"] === spec.conversationId, spec.conversationId, meta["antigravity.google/conversation_id"]);
      assert(mismatches, "root_conversation_id", meta["antigravity.google/root_conversation_id"] === spec.conversationId, spec.conversationId, meta["antigravity.google/root_conversation_id"]);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `cid=${spec.conversationId}` };
    }

    case "p6-agy-elicit-cancel": {
      const rows = readJsonl(spec.files[0]);
      const init = rows.find((r) => r.dir === "in" && r.message?.method === "initialize");
      assert(mismatches, "initialize.params", deepEqual(init?.message?.params, spec.initParams), spec.initParams, init?.message?.params);
      if (spec.expectDiscover) {
        const disc = rows.find((r) => r.dir === "in" && r.message?.method === "server/discover");
        assert(mismatches, "server/discover elicitation", deepEqual(disc?.message?.params?._meta?.["io.modelcontextprotocol/clientCapabilities"]?.elicitation, { form: {}, url: {} }), { form: {}, url: {} }, disc?.message?.params?._meta?.["io.modelcontextprotocol/clientCapabilities"]?.elicitation);
      }
      const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
      const res = rows.find((r) => r.dir === "in" && r.message?.id === "srv-1");
      assert(mismatches, "cancel result", deepEqual(res?.message?.result, { action: "cancel" }), { action: "cancel" }, res?.message?.result);
      const dtMs = req && res ? Date.parse(res.ts) - Date.parse(req.ts) : null;
      assert(mismatches, "dtMs", dtMs === spec.dtMs, spec.dtMs, dtMs);
      if (spec.paneNeedles?.length) {
        const pane = readText(spec.files[1]);
        for (const n of spec.paneNeedles) {
          assert(mismatches, `pane contains ${n}`, pane.includes(n), true, false);
        }
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `cancel (${spec.dtMs} ms)` };
    }

    case "p6-agy-c2h": {
      const stream = readJsonl(spec.files[0]);
      const out = readText(spec.files[1]).trim();
      const check = readJson(spec.files[2]);
      const initEv = stream.find((r) => r.event === "init");
      const resEv = stream.find((r) => r.event === "result");
      const expCmds = [{ name: "probe-decide", type: "skill" }];
      assert(mismatches, "init.expanded_commands", deepEqual(initEv?.init?.expanded_commands, expCmds), expCmds, initEv?.init?.expanded_commands);
      assert(mismatches, "result.response", resEv?.result?.response?.trim() === "NONE", "NONE", resEv?.result?.response);
      assert(mismatches, "out.txt", out === "NONE", "NONE", out);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.assistantText", check.assistantText === "NONE", "NONE", check.assistantText);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "skill expanded, cmdJsonExists=false, NONE" };
    }

    case "p6-agy-c2t-wf": {
      const pane = readText(spec.files[0]);
      const check = readJson(spec.files[1]);
      assert(mismatches, "pane Unknown command", pane.includes("Unknown command: /probe-decide"), true, false);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.paneShowsExactUnknownCommand", check.paneShowsExactUnknownCommand === true, true, check.paneShowsExactUnknownCommand);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "Unknown command: /probe-decide, cmdJsonExists=false" };
    }

    case "p6-agy-c2t": {
      const pane = readText(spec.files[0]);
      const check = readJson(spec.files[1]);
      assert(mismatches, "pane > /probe-decide", pane.includes("> /probe-decide"), true, false);
      assert(mismatches, "pane NONE", /\bNONE\b/.test(pane), true, false);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.paneShowsProbeDecide", check.paneShowsProbeDecide === true, true, check.paneShowsProbeDecide);
      assert(mismatches, "check.paneShowsNone", check.paneShowsNone === true, true, check.paneShowsNone);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "> /probe-decide + NONE, cmdJsonExists=false" };
    }

    case "p6-agy-c3rr": {
      const promptPane = readText(spec.files[0]);
      const deniedPane = readText(spec.files[1]);
      const rows = readJsonl(spec.files[2]);
      const check = readJson(spec.files[3]);
      for (const n of ["MCP", "p6_p6/operator_decide", "Allow calling this tool?", "1. Yes", "4. No, deny tool call", "6. No"]) {
        assert(mismatches, `prompt contains ${n}`, promptPane.includes(n), true, false);
      }
      assert(mismatches, "denied contains User declined the tool call", deniedPane.includes("User declined the tool call"), true, false);
      assert(mismatches, "tools/call count", rows.filter((r) => r.message?.method === "tools/call").length === 0, 0, rows.filter((r) => r.message?.method === "tools/call").length);
      assert(mismatches, "operator_decide_called count", rows.filter((r) => r.event === "operator_decide_called").length === 0, 0, rows.filter((r) => r.event === "operator_decide_called").length);
      assert(mismatches, "check.operatorDecideCalled", check.operatorDecideCalled === false, false, check.operatorDecideCalled);
      assert(mismatches, "check.toolsCallSentToServer", check.toolsCallSentToServer === false, false, check.toolsCallSentToServer);
      assert(mismatches, "check.promptRaised", check.promptRaised === true, true, check.promptRaised);
      assert(mismatches, "check.userDeclinedShown", check.userDeclinedShown === true, true, check.userDeclinedShown);
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "prompt+declined, 0 tools/call" };
    }

    case "p6-codex-session": {
      const rows = readJsonl(spec.files[0]);
      const stream = readJsonl(spec.files[1]);
      const check = readJson(spec.files[2]);
      const start = rows.find((r) => r.event === "server_start");
      assert(mismatches, "envNames", deepEqual(start?.envNames, []), [], start?.envNames);
      assert(mismatches, "envValues", deepEqual(start?.envValues, {}), {}, start?.envValues);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      const meta = call?.message?.params?._meta ?? {};
      assert(mismatches, "sessionId", meta.sessionId === spec.sessionId, spec.sessionId, meta.sessionId);
      assert(mismatches, "threadId", meta.threadId === spec.sessionId, spec.sessionId, meta.threadId);
      if (spec.checkWindowId) {
        assert(mismatches, "windowId", meta.windowId === `${spec.sessionId}:0`, `${spec.sessionId}:0`, meta.windowId);
      }
      const xm = meta["x-codex-turn-metadata"] ?? {};
      assert(mismatches, "xmeta.session_id", xm.session_id === spec.sessionId, spec.sessionId, xm.session_id);
      assert(mismatches, "xmeta.model", xm.model === "gpt-6-luna", "gpt-6-luna", xm.model);
      assert(mismatches, "xmeta.reasoning_effort", xm.reasoning_effort === "low", "low", xm.reasoning_effort);
      const ts = stream.find((s) => s.type === "thread.started");
      assert(mismatches, "stream.thread_id", ts?.thread_id === spec.sessionId, spec.sessionId, ts?.thread_id);
      assert(mismatches, "check.threadId", check.threadId === spec.sessionId, spec.sessionId, check.threadId);
      const turns = check.rollout?.turns ?? [];
      assert(mismatches, "check.turns.length", turns.length === spec.expectedTurns, spec.expectedTurns, turns.length);
      for (const [i, t] of turns.entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `id=${spec.sessionId}, gpt-6-luna/low` };
    }

    case "p6-codex-c1": {
      const jsonlRel = spec.files.find((f) => f.endsWith(".jsonl") && !f.endsWith(".stream.jsonl"));
      const checkRel = spec.files.find((f) => f.endsWith(".check.json"));
      const rows = readJsonl(jsonlRel);
      const check = readJson(checkRel);
      const init = rows.find((r) => r.dir === "in" && r.message?.method === "initialize");
      assert(mismatches, "initialize.params", deepEqual(init?.message?.params, spec.initParams), spec.initParams, init?.message?.params);
      const req = rows.find((r) => r.dir === "out" && r.message?.method === "elicitation/create");
      const res = rows.find((r) => r.dir === "in" && r.message?.id === "srv-1");
      assert(mismatches, "res.result", deepEqual(res?.message?.result, spec.result), spec.result, res?.message?.result);
      const dtMs = req && res ? Date.parse(res.ts) - Date.parse(req.ts) : null;
      assert(mismatches, "dtMs", dtMs === spec.dtMs, spec.dtMs, dtMs);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call");
      const xm = call?.message?.params?._meta?.["x-codex-turn-metadata"] ?? {};
      assert(mismatches, "xmeta.model", xm.model === "gpt-6-luna", "gpt-6-luna", xm.model);
      assert(mismatches, "xmeta.reasoning_effort", xm.reasoning_effort === "low", "low", xm.reasoning_effort);
      if (spec.threadId) {
        assert(mismatches, "check.threadId", check.threadId === spec.threadId, spec.threadId, check.threadId);
      }
      for (const [i, t] of (check.rollout?.turns ?? []).entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
      }
      if (spec.promptFile) {
        const promptPane = readText(spec.promptFile);
        assert(mismatches, "prompt Field 1/1", promptPane.includes("Field 1/1"), true, false);
        assert(mismatches, "prompt ALPHA text", promptPane.includes("P6 operator check: type the word ALPHA"), true, false);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `${spec.result.action} (${spec.dtMs} ms)` };
    }

    case "p6-codex-c2h": {
      const out = readText(spec.files[1]).trim();
      const check = readJson(spec.files[2]);
      assert(mismatches, "check.skillLoadedInRollout", check.rollout?.skillLoadedInRollout === true, true, check.rollout?.skillLoadedInRollout);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, "check.assistantOutput", check.assistantOutput === spec.expectedOutput, spec.expectedOutput, check.assistantOutput);
      assert(mismatches, "out.txt", out === spec.expectedOutput, spec.expectedOutput, out);
      for (const [i, t] of (check.rollout?.turns ?? []).entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
      }
      if (spec.extraEvidence) {
        const help = readText("p6/logs/codex-C2-help-evidence.txt");
        const menu = readText("p6/logs/codex-C2-slash-menu.pane.txt");
        assert(mismatches, "help binary string", help.includes("Presets support prompts and slash commands, not shell commands."), true, false);
        assert(mismatches, "slash menu /presets", menu.includes("No presets saved. Press n to create one."), true, false);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `skillLoaded=true, cmdJsonExists=false` };
    }

    case "p6-codex-c2t": {
      const pane = readText(spec.files[0]);
      const check = readJson(spec.files[1]);
      assert(mismatches, "check.threadId", check.threadId === spec.threadId, spec.threadId, check.threadId);
      assert(mismatches, "check.skillLoadedInRollout", check.rollout?.skillLoadedInRollout === true, true, check.rollout?.skillLoadedInRollout);
      assert(mismatches, "check.cmdJsonExists", check.cmdJsonExists === false, false, check.cmdJsonExists);
      assert(mismatches, `pane contains ${spec.paneNeedle}`, pane.includes(spec.paneNeedle), true, false);
      for (const [i, t] of (check.rollout?.turns ?? []).entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `thread=${spec.threadId}, skillLoaded=true` };
    }

    case "p6-codex-c3user": {
      const promptPane = readText(spec.files[0]);
      const deniedPane = readText(spec.files[1]);
      const rows = readJsonl(spec.files[2]);
      const check = readJson(spec.files[3]);
      for (const n of ['Allow the p6 MCP server to run tool "operator_decide"?', "1. Allow", "2. Allow for this session", "3. Always allow", "4. Cancel"]) {
        assert(mismatches, `prompt contains ${n}`, promptPane.includes(n), true, false);
      }
      assert(mismatches, "denied contains Error: user cancelled MCP tool call", deniedPane.includes("Error: user cancelled MCP tool call"), true, false);
      const calls = rows.filter((r) => r.message?.method === "tools/call");
      assert(mismatches, "tools/call count", calls.length === 0, 0, calls.length);
      assert(mismatches, "check.operatorDecideCalled", check.mcp?.operatorDecideCalled === false, false, check.mcp?.operatorDecideCalled);
      assert(mismatches, "check.operatorDecideCount", check.mcp?.operatorDecideCount === 0, 0, check.mcp?.operatorDecideCount);
      for (const [i, t] of (check.rollout?.turns ?? []).entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
        assert(mismatches, `turn[${i}].approvals_reviewer`, t.approvals_reviewer === "user", "user", t.approvals_reviewer);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || "prompt+cancelled, 0 tools/call" };
    }

    case "p6-codex-c3auto": {
      const pane = readText(spec.files[0]);
      const rows = readJsonl(spec.files[1]);
      const check = readJson(spec.files[2]);
      const call = rows.find((r) => r.dir === "in" && r.message?.method === "tools/call" && r.message?.params?.name === "operator_decide");
      assert(mismatches, "call note", call?.message?.params?.arguments?.note === `c3-t-auto-r${spec.run}`, `c3-t-auto-r${spec.run}`, call?.message?.params?.arguments?.note);
      const xm = call?.message?.params?._meta?.["x-codex-turn-metadata"] ?? {};
      assert(mismatches, "xmeta.auto_review_enabled", xm.auto_review_enabled === true, true, xm.auto_review_enabled);
      assert(mismatches, "xmeta.model", xm.model === "gpt-6-luna", "gpt-6-luna", xm.model);
      assert(mismatches, "xmeta.reasoning_effort", xm.reasoning_effort === "low", "low", xm.reasoning_effort);
      const ev = rows.find((r) => r.dir === "meta" && r.event === "operator_decide_called");
      assert(mismatches, "operator_decide_called note", ev?.arguments?.note === `c3-t-auto-r${spec.run}`, `c3-t-auto-r${spec.run}`, ev?.arguments?.note);
      const out = rows.find((r) => r.dir === "out" && r.message?.id === call?.message?.id);
      assert(mismatches, "result ok:true", out?.message?.result?.content?.[0]?.text === '{"ok":true}', '{"ok":true}', out?.message?.result?.content?.[0]?.text);
      assert(mismatches, "check.operatorDecideCalled", check.mcp?.operatorDecideCalled === true, true, check.mcp?.operatorDecideCalled);
      assert(mismatches, "check.operatorDecideCount", check.mcp?.operatorDecideCount === 1, 1, check.mcp?.operatorDecideCount);
      assert(mismatches, "pane called", pane.includes(`Called p6.operator_decide({"note":"c3-t-auto-r${spec.run}"})`), true, false);
      assert(mismatches, "pane ok:true", pane.includes('{"ok": true}'), true, false);
      for (const [i, t] of (check.rollout?.turns ?? []).entries()) {
        assert(mismatches, `turn[${i}].model`, t.model === "gpt-6-luna", "gpt-6-luna", t.model);
        assert(mismatches, `turn[${i}].effort`, t.effort === "low", "low", t.effort);
        assert(mismatches, `turn[${i}].approvals_reviewer`, t.approvals_reviewer === "auto_review", "auto_review", t.approvals_reviewer);
      }
      return { ok: mismatches.length === 0, summary: mismatches.join("; ") || `auto_review, operator_decide note=c3-t-auto-r${spec.run}` };
    }

    default:
      return { ok: false, summary: `unknown check kind: ${spec.kind}` };
  }
}

function parseSpecIdentity(specId) {
  // Format: "<file> <section> <cell> [variant...] r<run>"
  const parts = specId.split(" ");
  const file = parts[0];
  const section = parts[1];
  const cell = parts[2];
  const runToken = parts[parts.length - 1];
  const run = Number(runToken.replace(/^r/, ""));
  const variant = parts.slice(3, -1).join(" ");
  return { file, section, cell, variant, run };
}

function checkMarkdownRow(spec, tableRow, mismatches) {
  if (!tableRow) {
    mismatches.push("markdown row missing");
    return;
  }
  const exp = parseSpecIdentity(spec.id);
  assert(mismatches, "md.file", tableRow.file === exp.file, exp.file, tableRow.file);
  assert(mismatches, "md.section", tableRow.section === exp.section, exp.section, tableRow.section);
  assert(mismatches, "md.cell", tableRow.cell === exp.cell, exp.cell, tableRow.cell);
  assert(mismatches, "md.run", tableRow.run === exp.run, exp.run, tableRow.run);
  if (exp.variant) {
    if (exp.variant === "workflow-only") {
      assert(mismatches, "md.mode(workflow-only)", tableRow.mode.includes("workflow-only") && tableRow.runRaw === "1 (wf)", true, `${tableRow.mode} / ${tableRow.runRaw}`);
    } else if (exp.variant === "skill+workflow") {
      assert(mismatches, "md.mode(skill+workflow)", tableRow.mode.includes("skill + workflow"), true, tableRow.mode);
    } else if (exp.variant === "request-review") {
      assert(mismatches, "md.mode(request-review)", tableRow.mode.includes('toolPermission: "request-review"'), true, tableRow.mode);
    } else if (exp.variant === "always-proceed") {
      assert(mismatches, "md.mode(always-proceed)", tableRow.mode.includes("toolPermission: always-proceed"), true, tableRow.mode);
    } else if (exp.variant === "user") {
      assert(mismatches, "md.mode(user)", tableRow.mode.includes('approvals_reviewer="user"'), true, tableRow.mode);
    } else if (exp.variant === "auto") {
      assert(mismatches, "md.mode(auto)", tableRow.mode.includes('approvals_reviewer = "auto_review"'), true, tableRow.mode);
    }
  }
  const line = tableRow.line;
  const mustContain = (needle, label) => {
    if (!line.includes(needle)) {
      mismatches.push(`md missing ${label} (${needle})`);
    }
  };

  switch (spec.kind) {
    case "p1-init-only":
      if (!line.includes("`0` `tools/call`") && !line.includes("`tools/call` count: `0`")) {
        mismatches.push("md missing 0 tools/call");
      }
      break;
    case "p1-elicit":
      mustContain(spec.reqTs.slice(11), "reqTs");
      mustContain(spec.resTs.slice(11), "resTs");
      mustContain(`${spec.dtMs} ms`, "dtMs");
      mustContain(`"action":"${spec.action}"`, "action");
      break;
    case "p1-c3h":
      mustContain(`pid: ${spec.pid}`, "pid");
      mustContain(spec.cmdTs, "cmdTs");
      mustContain(spec.asstTs, "asstTs");
      mustContain(spec.resultText, "resultText");
      break;
    case "p1-c3t":
      mustContain(`pid: ${spec.pid}`, "pid");
      mustContain(spec.cmdTs, "cmdTs");
      break;
    case "p1-c4b":
      mustContain(spec.callTs, "callTs");
      mustContain(spec.calledTs.slice(11), "calledTs");
      mustContain("permission_denials: []", "permission_denials");
      break;
    case "p1d":
      mustContain(spec.timeoutTs, "timeoutTs");
      mustContain(spec.cancelTs, "cancelTs");
      mustContain('"action":"cancel"', "cancel");
      break;
    case "p2a-tui-segment":
      mustContain(`\`${spec.pid}\``, "pid");
      mustContain(`\`${spec.sidPrefix}\``, "sidPrefix");
      break;
    case "p2a-compact":
      mustContain(`\`${spec.pid}\``, "pid");
      mustContain(`\`${spec.sidPrefix}\``, "sidPrefix");
      mustContain("compact_boundary", "compact_boundary");
      break;
    case "p2a-headless":
      mustContain(`\`${spec.pid1}\` → \`${spec.pid2}\``, "pids");
      mustContain(`\`${spec.sidPrefix}\` → \`${spec.sidPrefix}\``, "sidPrefix");
      break;
    case "p6-pi-session":
      mustContain("TERM_SESSION_ID", "TERM_SESSION_ID");
      if (spec.sessionFile) mustContain(spec.sessionFile, "sessionFile");
      break;
    case "p6-elicit-error":
      mustContain(`${spec.dtMs} ms`, "dtMs");
      mustContain("-32601", "-32601");
      break;
    case "p6-pi-c2h":
    case "p6-pi-c2t":
    case "p6-agy-c2h":
    case "p6-agy-c2t":
      mustContain("cmdJsonExists: false", "cmdJsonExists");
      mustContain("NONE", "NONE");
      break;
    case "p6-agy-c2t-wf":
      mustContain("Unknown command: /probe-decide", "Unknown command");
      mustContain("cmdJsonExists: false", "cmdJsonExists");
      break;
    case "p6-tui-opdecide":
      mustContain(`note:"${spec.note}"`, "note");
      mustContain('{"ok":true}', "ok:true");
      break;
    case "p6-agy-session":
      mustContain(spec.conversationId, "conversationId");
      break;
    case "p6-agy-elicit-cancel":
      mustContain(`${spec.dtMs} ms`, "dtMs");
      mustContain('"action":"cancel"', "cancel");
      break;
    case "p6-agy-c3rr":
      mustContain("User declined the tool call", "User declined");
      mustContain("operatorDecideCalled: false", "operatorDecideCalled: false");
      break;
    case "p6-codex-session":
      mustContain(spec.sessionId, "sessionId");
      mustContain("gpt-6-luna", "model");
      break;
    case "p6-codex-c1":
      mustContain(`${spec.dtMs} ms`, "dtMs");
      mustContain(`"action":"${spec.result.action}"`, "action");
      if (spec.threadId) mustContain(spec.threadId, "threadId");
      break;
    case "p6-codex-c2h":
      mustContain("skillLoadedInRollout: true", "skillLoadedInRollout");
      mustContain("cmdJsonExists: false", "cmdJsonExists");
      break;
    case "p6-codex-c2t":
      mustContain(spec.threadId, "threadId");
      mustContain("skillLoadedInRollout: true", "skillLoadedInRollout");
      mustContain("cmdJsonExists: false", "cmdJsonExists");
      mustContain(spec.paneNeedle.replace(/^• /, ""), "paneNeedle");
      break;
    case "p6-codex-c3user":
      mustContain("Error: user cancelled MCP tool call", "user cancelled");
      mustContain("operatorDecideCalled: false", "operatorDecideCalled: false");
      break;
    case "p6-codex-c3auto":
      mustContain(`note:"c3-t-auto-r${spec.run}"`, "note");
      mustContain('{"ok":true}', "ok:true");
      break;
  }
}

const PROBE_DOC = fs.readFileSync(path.join(EVIDENCE_DIR, "PROBE.md"), "utf8");
const TABLE_ROWS = loadMarkdownTableRows();
const totalRows = ROWS.length + U7_ROWS.length + U7H_ROWS.length;
if (TABLE_ROWS.length !== totalRows) {
  console.error(`Table row count mismatch: expected ${totalRows}, found ${TABLE_ROWS.length}`);
  process.exit(1);
}

let okCount = 0;
let mismatchCount = 0;

for (const [idx, spec] of ROWS.entries()) {
  const res = checkRow(spec);
  const mdMismatches = [];
  checkMarkdownRow(spec, TABLE_ROWS[idx], mdMismatches);
  const allOk = res.ok && mdMismatches.length === 0;
  if (allOk) {
    okCount += 1;
    console.log(`OK ${spec.id} — ${res.summary}`);
  } else {
    mismatchCount += 1;
    const msg = [res.ok ? "" : res.summary, ...mdMismatches].filter(Boolean).join("; ");
    console.log(`MISMATCH ${spec.id} — ${msg}`);
  }
}

for (const [idx, spec] of U7_ROWS.entries()) {
  try {
    console.log(`OK ${spec.id} — ${checkU7(spec, TABLE_ROWS[ROWS.length + idx], PROBE_DOC)}`);
    okCount += 1;
  } catch (error) {
    console.log(`MISMATCH ${spec.id} — ${error.message}`);
    mismatchCount += 1;
  }
}

for (const [idx, spec] of U7H_ROWS.entries()) {
  try {
    console.log(`OK ${spec.id} — ${checkU7H(spec, TABLE_ROWS[ROWS.length + U7_ROWS.length + idx], PROBE_DOC)}`);
    okCount += 1;
  } catch (error) {
    console.log(`MISMATCH ${spec.id} — ${error.message}`);
    mismatchCount += 1;
  }
}

console.log(`Checked ${totalRows} rows: ${okCount} OK, ${mismatchCount} MISMATCH`);
process.exit(mismatchCount === 0 ? 0 : 1);
