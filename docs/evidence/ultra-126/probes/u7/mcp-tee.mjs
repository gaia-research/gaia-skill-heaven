#!/usr/bin/env node
/**
 * Transparent stdio JSON-RPC tee wrapper around plugins/skill-heaven/mcp/skill-summon.mjs
 * for U7 empirical probes. Logs sanitized JSON-RPC traffic and child PID/env metadata
 * to $U7_LOG without modifying skill-summon.mjs.
 */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const targetMcp =
  process.env.U7_TARGET_MCP ||
  resolve(here, "../../../../../plugins/skill-heaven/mcp/skill-summon.mjs");
const logPath = process.env.U7_LOG;

if (logPath) {
  mkdirSync(dirname(logPath), { recursive: true });
}

const replacements = [];
function addReplacement(raw, placeholder) {
  if (!raw) return;
  replacements.push([raw, placeholder]);
  try {
    const real = realpathSync(raw);
    if (real !== raw) replacements.push([real, placeholder]);
  } catch {
    // ignore if path doesn't exist
  }
}

addReplacement(process.env.U7_TMP_DIR, "<TMP_DIR>");
addReplacement(process.env.TMPDIR, "<TMP_DIR>");
addReplacement(process.env.U7_RUN_DIR, "<RUN_DIR>");
addReplacement(process.env.U7_WORKTREE, "<WORKTREE>");
addReplacement(process.env.HOME, "<HOME>");
// Sort longest first so specific subpaths replace before $HOME
replacements.sort((a, b) => b[0].length - a[0].length);

function sanitizeString(s) {
  let out = s;
  for (const [needle, placeholder] of replacements) {
    if (needle && out.includes(needle)) {
      out = out.split(needle).join(placeholder);
    }
  }
  return out;
}

function sanitizeValue(v) {
  if (typeof v === "string") return sanitizeString(v);
  if (Array.isArray(v)) return v.map(sanitizeValue);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      out[k] = sanitizeValue(val);
    }
    return out;
  }
  return v;
}

function appendLog(entry) {
  if (!logPath) return;
  appendFileSync(logPath, `${JSON.stringify(entry)}\n`, "utf8");
}

const child = spawn(process.execPath, [targetMcp], {
  stdio: ["pipe", "pipe", "pipe"],
  env: process.env,
});

appendLog({
  ts: new Date().toISOString(),
  event: "start",
  wrapperPid: process.pid,
  childPid: child.pid ?? null,
  CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
});

let exitLogged = false;
function logExit(reason) {
  if (exitLogged) return;
  exitLogged = true;
  appendLog({
    ts: new Date().toISOString(),
    event: "exit",
    reason,
    wrapperPid: process.pid,
    childPid: child.pid ?? null,
    CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
  });
}

const inRl = createInterface({ input: process.stdin, crlfDelay: Infinity });
inRl.on("line", (line) => {
  child.stdin.write(`${line}\n`);
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    appendLog({
      ts: new Date().toISOString(),
      pid: child.pid ?? null,
      CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
      dir: "in",
      message: sanitizeValue(msg),
    });
  } catch {
    appendLog({
      ts: new Date().toISOString(),
      pid: child.pid ?? null,
      CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
      dir: "in",
      raw: sanitizeString(line),
    });
  }
});

const outRl = createInterface({ input: child.stdout, crlfDelay: Infinity });
outRl.on("line", (line) => {
  process.stdout.write(`${line}\n`);
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    appendLog({
      ts: new Date().toISOString(),
      pid: child.pid ?? null,
      CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
      dir: "out",
      message: sanitizeValue(msg),
    });
  } catch {
    appendLog({
      ts: new Date().toISOString(),
      pid: child.pid ?? null,
      CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID ?? null,
      dir: "out",
      raw: sanitizeString(line),
    });
  }
});

child.stderr.on("data", (chunk) => {
  process.stderr.write(chunk);
});

process.stdin.on("end", () => {
  logExit("stdin_end");
  child.stdin.end();
});

process.on("SIGINT", () => {
  logExit("SIGINT");
  if (!child.killed) child.kill("SIGINT");
});

process.on("SIGTERM", () => {
  logExit("SIGTERM");
  if (!child.killed) child.kill("SIGTERM");
});

child.on("exit", (code, signal) => {
  logExit(signal ? `child_${signal}` : `child_exit_${code ?? 0}`);
  process.exit(code ?? 0);
});
