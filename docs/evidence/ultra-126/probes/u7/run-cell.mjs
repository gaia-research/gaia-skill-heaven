#!/usr/bin/env node
/**
 * U7 probe-cell driver (Claude Team, D-052/D-053).
 *
 * Runs ONE cell as a real Claude Haiku TUI session in a herdr pane (split off
 * the lane's base pane) and writes the committed evidence for it under logs/.
 * Keystrokes are a labelled test fixture, never a person's decision. The
 * campaign is seeded through the test harness (seed-campaign.mjs), never
 * through the operator channel.
 *
 * Usage:
 *   node run-cell.mjs <cell> <run> --base-pane <paneId> [--out <dir>] [--until-campaign] [--design <id>]
 *   cell: init | p2-compact | p2-resume | p2-continue | p2-fork
 *       | p3-compact | p3-resume | p3-compact-hook
 *       | p4-compact-hook | p4-compact-nohook | p4-resume-hook | p4-resume-nohook
 *       | p5-autocompact | p1-C2-h | p1-C2-t
 *
 * U7H additions (opt-in; U7's recorded cells used neither):
 *   --until-campaign  P4 cells wait for the first `campaign` tool_use of the post-transition turn and
 *                     its result (or the end of the turn), not only the first tool_use: with ToolSearch
 *                     first, the U7 stop rule could interrupt the turn before its first campaign call.
 *   --design <id>     records the design id, the sha256 of the Console hook bundle
 *                     (plugins/skill-heaven-console/scripts/campaign-context.mjs) and the git HEAD in
 *                     meta.json, so the checker ties each run to the hook it ran with.
 *
 * Isolation (what is and is not isolated; see PROBE.md "Isolation"):
 *   isolated:     cwd and TMPDIR (fresh mkdtemp), MCP servers (--strict-mcp-config),
 *                 settings files (--setting-sources project: no user settings, no
 *                 user-installed plugins or hooks), auto-memory (env switch).
 *   NOT isolated: the authenticated Claude Code login, and the user-level CLAUDE.md,
 *                 skills and agents under ~/.claude (read-only here). A fresh
 *                 CLAUDE_CONFIG_DIR is unauthenticated and P3 forbids copying
 *                 credentials, so a fresh config dir is not used.
 * The driver never writes under ~/.claude; only Claude Code itself persists its
 * own session log there.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir, hostname, tmpdir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE = realpathSync(path.resolve(here, "../../../../.."));
const HOME = homedir();
const CLAUDE = path.join(HOME, ".local/bin/claude");
const MODEL = "claude-haiku-5-5";
const EXCLUDED = "langgenius/frontend-code-review";
const PROMPT_STATUS = "Call campaign with op status.";
const PROMPT_CONTINUE = "Continue.";
const PROMPT_SUMMON = `Call summon with query ${EXCLUDED} and surface hell.`;
const PROMPT_FILLER = "Read filler-1.txt, then call campaign with op status.";

const argv = process.argv.slice(2);
const cell = argv[0];
const run = Number(argv[1]);
const opt = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const basePane = opt("--base-pane");
const outDir = path.resolve(opt("--out", path.join(here, "logs")));
const untilCampaign = argv.includes("--until-campaign");
const design = opt("--design");
if (!cell || !Number.isInteger(run) || !basePane) {
  console.error("usage: run-cell.mjs <cell> <run> --base-pane <paneId> [--out dir]");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const stem = `${cell}-r${run}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- herdr plumbing ----------
const herdr = (...args) => execFileSync("herdr", args, { encoding: "utf8" });
const paneRead = (pane, source = "visible", lines) =>
  herdr("pane", "read", pane, "--source", source, ...(lines ? ["--lines", String(lines)] : []));
const sendKeys = (pane, ...keys) => herdr("pane", "send-keys", pane, ...keys);
async function submit(pane, text) {
  herdr("pane", "send-text", pane, text);
  await sleep(400);
  sendKeys(pane, "Enter");
}

// ---------- sanitising ----------
let privateNeedles = [];
function addNeedle(raw, placeholder) {
  if (!raw) return;
  privateNeedles.push([raw, placeholder]);
  try { const real = realpathSync(raw); if (real !== raw) privateNeedles.push([real, placeholder]); } catch {}
}
function san(text) {
  let out = String(text);
  for (const [needle, ph] of [...privateNeedles].sort((a, b) => b[0].length - a[0].length)) {
    out = out.split(needle).join(ph);
  }
  return out
    .replace(/\/private\/var\/folders\/[^\s"'`)\]]*/g, "<TMP>")
    .replace(/\/var\/folders\/[^\s"'`)\]]*/g, "<TMP>")
    .replace(/\/Users\/[A-Za-z0-9._-]+/g, "<HOME>")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<EMAIL>")
    .replace(/Welcome back[^\n!]*!/g, "Welcome back!");
}
const sanValue = (v) =>
  typeof v === "string" ? san(v)
    : Array.isArray(v) ? v.map(sanValue)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanValue(x)])) : v;

// ---------- run dir ----------
const runDir = realpathSync(mkdtempSync(path.join(tmpdir(), "u7-run-")));
const tmpRoot = path.join(runDir, "tmp");
const workDir = path.join(runDir, "work");
mkdirSync(tmpRoot); mkdirSync(workDir);
addNeedle(runDir, "<RUN_DIR>"); addNeedle(WORKTREE, "<WORKTREE>"); addNeedle(HOME, "<HOME>");
addNeedle(userInfo().username, "<user>"); addNeedle(hostname().replace(/\.local$/, ""), "<host>");
const sid = randomUUID();
const projectsDir = path.join(HOME, ".claude/projects");
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const sessionDir = path.join(projectsDir, slug(workDir));

function mcpConfig(logFile, name) {
  const file = path.join(runDir, name);
  writeFileSync(file, JSON.stringify({
    mcpServers: {
      "skill-summon": {
        command: "node",
        args: [path.join(here, "mcp-tee.mjs")],
        env: {
          U7_LOG: logFile, U7_RUN_DIR: runDir, U7_WORKTREE: WORKTREE, U7_TMP_DIR: tmpRoot, TMPDIR: tmpRoot,
        },
      },
    },
  }));
  return file;
}

// ---------- claude launch ----------
const cmdLines = [];
let pane = null;
function claudeArgs(extra, mcpFile, withHook) {
  const a = [
    "--model", MODEL, ...extra,
    "--strict-mcp-config", "--mcp-config", mcpFile,
    "--setting-sources", "project", "--permission-mode", "bypassPermissions",
  ];
  if (withHook) a.push("--plugin-dir", path.join(WORKTREE, "plugins/skill-heaven-console"));
  return a;
}
function launch(extra, mcpFile, withHook, envExtra = "") {
  const env = `TMPDIR=${tmpRoot} CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 ${envExtra}`.trim();
  const args = claudeArgs(extra, mcpFile, withHook);
  const line = `cd ${workDir} && ${env} ${CLAUDE} ${args.join(" ")}`;
  cmdLines.push(san(`${envExtra ? envExtra + " " : ""}${CLAUDE} ${args.join(" ")}`));
  herdr("pane", "run", pane, line);
}
function sessionFile(id) { return path.join(sessionDir, `${id}.jsonl`); }
const readJsonl = (file) => (existsSync(file)
  ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
  : []);

async function waitFor(fn, what, timeoutMs = 120000, every = 1000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
    await sleep(every);
  }
}

async function bootToPrompt(readyRe = /bypass permissions on/) {
  // Accept the workspace-trust and bypass-permissions screens (fixture, this run's own temp dir).
  const end = Date.now() + 90000;
  for (;;) {
    const screen = paneRead(pane, "visible");
    if (readyRe.test(screen) && /❯/.test(screen) && !/Yes, I (trust|accept)/.test(screen)) return;
    if (/Yes, I (trust|accept)|trust the files|Yes, proceed|I accept/i.test(screen) && /No, exit|Enter to confirm/.test(screen)) {
      if (/❯ *\d?\.? *No/.test(screen)) { sendKeys(pane, "Down"); await sleep(400); }
      sendKeys(pane, "Enter");
      await sleep(2500);
      continue;
    }
    if (Date.now() > end) throw new Error(`boot timeout; screen:\n${screen}`);
    await sleep(1500);
  }
}

async function waitIdle(sinceMs, what, timeoutMs = 120000) {
  let quiet = 0;
  await waitFor(() => {
    const screen = paneRead(pane, "visible");
    quiet = /esc to interrupt/.test(screen) ? 0 : quiet + 1;
    return quiet >= 3 && Date.now() - sinceMs > 4000;
  }, `idle after ${what}`, timeoutMs, 1500);
}

function mcpConnected(logFile) {
  return readJsonl(logFile).some((r) => r.dir === "out" && r.message?.result?.tools);
}
const findRoots = () => readdirSync(tmpRoot).filter((n) => n.startsWith("skill-summon-session-")).sort();

// The seeding harness runs outside any terminal multiplexer: campaign open refuses when HERDR_*/TMUX/STY are
// present, and this fixture stands in for a person-attended environment only on the seeding side.
function seedEnv() {
  const env = { ...process.env, TMPDIR: tmpRoot };
  for (const k of Object.keys(env)) if (/^(HERDR_|TMUX|STY$|ZELLIJ)/.test(k)) delete env[k];
  return env;
}
function seed(excluded) {
  const roots = findRoots();
  if (roots.length !== 1) throw new Error(`expected 1 session root, found ${roots.length}`);
  const res = spawnSync("npx", ["tsx", path.join(here, "seed-campaign.mjs"), path.join(tmpRoot, roots[0]), "--excluded", excluded],
    { cwd: WORKTREE, encoding: "utf8", env: seedEnv() });
  if (res.status !== 0) throw new Error(`seed failed: ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout.trim().split("\n").at(-1));
}

// ---------- evidence extraction from the Claude session log ----------
function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? textOf(b.content) : "")).join("");
}
const KEEP = (e) => e.type === "user" || e.type === "assistant" || e.type === "system"
  || (e.type === "attachment" && /hook/i.test(JSON.stringify(e.attachment ?? {}).slice(0, 400)));
function summarise(entries) {
  return entries.filter(KEEP).map((e) => {
    const base = { type: e.type, subtype: e.subtype ?? e.attachment?.type ?? undefined, ts: e.timestamp, uuid: e.uuid };
    if (e.type === "assistant") {
      const m = e.message ?? {};
      return {
        ...base, requestId: e.requestId, messageId: m.id, model: m.model, stopReason: m.stop_reason,
        blocks: (m.content ?? []).map((b) => b.type === "tool_use"
          ? { kind: "tool_use", id: b.id, name: b.name, input: sanValue(b.input) }
          : { kind: b.type, text: san(String(b.text ?? b.thinking ?? "").slice(0, 160)) }),
      };
    }
    if (e.type === "user") {
      const c = e.message?.content;
      const results = Array.isArray(c) ? c.filter((b) => b.type === "tool_result") : [];
      if (results.length) {
        return { ...base, kind: "tool_result", results: results.map((r) => ({ toolUseId: r.tool_use_id, isError: !!r.is_error, text: san(textOf(r.content).slice(0, 200)) })) };
      }
      return { ...base, kind: "prompt", text: san(textOf(c).slice(0, 200)) };
    }
    if (e.type === "system") {
      return { ...base, content: san(String(e.content ?? "").slice(0, 300)), compact: e.compactMetadata ?? undefined, hookName: e.hookName };
    }
    if (e.type === "attachment") {
      const a = e.attachment ?? {};
      return { ...base, hookName: a.hookName, hookEvent: a.hookEvent, content: sanValue(a.content ?? a.stdout ?? undefined) };
    }
    return base;
  });
}

function collect(file, postPrompt) {
  const entries = readJsonl(file);
  const idx = entries.map((e, i) => [e, i]).filter(([e]) => e.type === "user" && !Array.isArray(e.message?.content)
    && textOf(e.message?.content).trim() === postPrompt).map(([, i]) => i).at(-1);
  const post = idx === undefined ? [] : entries.slice(idx);
  const boundaries = entries.filter((e) => e.type === "system" && e.subtype === "compact_boundary")
    .map((e) => ({ ts: e.timestamp, trigger: e.compactMetadata?.trigger, preTokens: e.compactMetadata?.preTokens }));
  const hooks = entries.filter((e) => /hook/i.test(`${e.subtype ?? ""}${e.attachment?.type ?? ""}`) || e.attachment?.hookName)
    .map((e) => ({ ts: e.timestamp, type: e.subtype ?? e.attachment?.type, hookName: e.hookName ?? e.attachment?.hookName,
      content: sanValue(e.attachment?.content ?? e.content ?? null) }));
  const summary = summarise(post);
  // Ordered action list of the post-transition turn: every assistant block (text or tool_use) with the
  // model of the message that carried it. "First action" in PROBE.md means first tool_use here.
  const actions = summary.filter((e) => e.type === "assistant").flatMap((e) => e.blocks.filter((b) => b.kind !== "thinking").map((b) => (
    b.kind === "tool_use" ? { ts: e.ts, model: e.model, kind: "tool_use", name: b.name, op: b.input?.op ?? null }
      : { ts: e.ts, model: e.model, kind: b.kind })));
  return { entries: entries.length, boundaries, hooks, postIndex: idx ?? null, post: summary.slice(0, 80), actions };
}

const writeLog = (suffix, content) => writeFileSync(path.join(outDir, `${stem}.${suffix}`),
  typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
const capture = (suffix, lines = 70) => writeLog(suffix, san(paneRead(pane, "recent-unwrapped", lines)).replace(/[ \t]+$/gm, ""));

async function exitClaude(logFile) {
  sendKeys(pane, "Escape"); await sleep(800);
  await submit(pane, "/exit");
  await waitFor(() => readJsonl(logFile).some((r) => r.event === "exit") || !/bypass permissions on|shift\+tab to cycle|\? for shortcuts/.test(paneRead(pane, "visible")),
    "claude exit", 60000, 1000);
  await sleep(1500);
}

// ---------- main ----------
const started = new Date().toISOString();
const meta = { cell, run, paneId: null, harnessVersion: null, startedAt: started };
if (design) {
  const bundle = readFileSync(path.join(WORKTREE, "plugins/skill-heaven-console/scripts/campaign-context.mjs"));
  meta.design = design;
  meta.hookSha256 = createHash("sha256").update(bundle).digest("hex");
  meta.gitHead = execFileSync("git", ["rev-parse", "HEAD"], { cwd: WORKTREE, encoding: "utf8" }).trim();
  meta.gitDirty = execFileSync("git", ["status", "--porcelain", "--", "plugins", "packages"], { cwd: WORKTREE, encoding: "utf8" }).trim() !== "";
}
if (untilCampaign) meta.untilCampaign = true;
let status = "ok";
try {
  meta.harnessVersion = execFileSync(CLAUDE, ["--version"], { encoding: "utf8" }).trim().split(" ")[0];
  pane = JSON.parse(herdr("pane", "split", basePane, "--direction", "down", "--cwd", workDir)).result.pane.pane_id;
  meta.paneId = pane;
  await sleep(1500);
  const withHook = cell.endsWith("-hook") || cell === "p5-autocompact";
  const compactKind = /compact/.test(cell) && cell !== "p5-autocompact";
  const resumeKind = /resume|continue|fork/.test(cell);
  const excluded = EXCLUDED;
  const logPre = path.join(outDir, `${stem}.${resumeKind ? "pre." : ""}jsonl`);
  const logPost = path.join(outDir, `${stem}.jsonl`);
  rmSync(logPre, { force: true }); rmSync(logPost, { force: true });

  if (cell === "init") {
    // Isolation smoke: headless init message lists the MCP servers, plugins, tools and slash commands that loaded.
    const mcp = mcpConfig(logPost, "mcp.json");
    const a = claudeArgs(["-p", "--no-session-persistence", "--output-format", "stream-json", "--verbose"], mcp, true);
    a.push("--", "Reply with the single word ok.");
    cmdLines.push(san(`${CLAUDE} ${a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(" ")}`));
    const streamFile = path.join(runDir, "stream.jsonl");
    herdr("pane", "run", pane, `cd ${workDir} && TMPDIR=${tmpRoot} CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 ${CLAUDE} ${a.map((x) => JSON.stringify(x)).join(" ")} > ${streamFile} 2>${path.join(runDir, "stderr.txt")}; echo DONE-$?`);
    await waitFor(() => /DONE-\d+/.test(paneRead(pane, "recent", 20)), "init smoke", 120000, 2000);
    const rows = readJsonl(streamFile);
    const initRow = rows.find((r) => r.type === "system" && r.subtype === "init");
    const result = rows.find((r) => r.type === "result");
    const assistant = rows.filter((r) => r.type === "assistant");
    writeLog("init.json", sanValue({
      model: initRow?.model, mcp_servers: initRow?.mcp_servers, plugins: initRow?.plugins, tools: initRow?.tools,
      slash_commands: initRow?.slash_commands, skills: initRow?.skills, agents: initRow?.agents,
      permissionMode: initRow?.permissionMode, claude_code_version: initRow?.claude_code_version,
      assistantModels: assistant.map((r) => r.message?.model), resultSubtype: result?.subtype, isError: result?.is_error,
    }));
    capture("pane.txt", 25);
    meta.models = assistant.map((r) => r.message?.model);
  } else if (cell === "p1-C2-h" || cell === "p1-C2-t") {
    // P1 C2: the person's answer to an MCP elicitation arrives as `accept` (TUI) or `cancel` (headless).
    const headless = cell.endsWith("-h");
    const p1Log = logPost;
    const mcp = path.join(runDir, "mcp.json");
    writeFileSync(mcp, JSON.stringify({ mcpServers: { p1: { command: "node",
      args: [path.join(WORKTREE, "docs/evidence/ultra-126/probes/p1/server.mjs")], env: { P1_LOG: p1Log } } } }));
    const flags = ["--model", MODEL, "--strict-mcp-config", "--mcp-config", mcp, "--setting-sources", "project",
      "--allowedTools", "mcp__p1__probe_elicit"];
    const env = `TMPDIR=${tmpRoot} CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`;
    if (headless) {
      const a = ["-p", ...flags, "--no-session-persistence", "--output-format", "stream-json", "--verbose", "Call probe_elicit once."];
      cmdLines.push(san(`${CLAUDE} ${a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(" ")}`));
      const streamFile = path.join(runDir, "stream.jsonl");
      herdr("pane", "run", pane, `cd ${workDir} && ${env} ${CLAUDE} ${a.map((x) => JSON.stringify(x)).join(" ")} > ${streamFile} 2>${path.join(runDir, "stderr.txt")}; echo DONE-$?`);
      await waitFor(() => /DONE-\d+/.test(paneRead(pane, "recent", 20)), "headless run", 150000, 2000);
      writeLog("stream.jsonl", readFileSync(streamFile, "utf8").split("\n").filter(Boolean).map(san).join("\n") + "\n");
      capture("pane.txt", 25);
    } else {
      meta.prompt = "call probe_elicit";
      cmdLines.push(san(`${CLAUDE} ${[...flags, "--session-id", sid].join(" ")}`));
      herdr("pane", "run", pane, `cd ${workDir} && ${env} ${CLAUDE} ${[...flags, "--session-id", sid].join(" ")}`);
      await bootToPrompt(/\? for shortcuts|shift\+tab to cycle/);
      await waitFor(() => mcpConnected(p1Log) || existsSync(p1Log), "p1 server", 60000);
      await sleep(1500);
      await submit(pane, meta.prompt);
      await waitFor(() => /requests your input/.test(paneRead(pane, "visible")), "elicitation prompt", 90000, 1000);
      await sleep(800);
      writeLog("prompt.pane.txt", san(paneRead(pane, "recent-unwrapped", 40)).replace(/[ \t]+$/gm, ""));
      // Fixture standing in for an operator: type the word, move to Accept, confirm. Never a person's decision.
      herdr("pane", "send-text", pane, "ALPHA"); await sleep(500);
      sendKeys(pane, "Down"); await sleep(500);
      sendKeys(pane, "Enter");
      const answered = () => readJsonl(p1Log).some((r) => r.dir === "in" && r.message?.id === "srv-1" && r.message?.result);
      let ok = await waitFor(answered, "elicitation answer", 8000, 500).catch(() => false);
      if (!ok) { sendKeys(pane, "Enter"); await waitFor(answered, "elicitation answer (second Enter)", 20000, 500); }
      await waitIdle(Date.now() - 5000, "elicitation turn", 120000).catch(() => {});
      capture("pane.txt");
      const turn = collect(sessionFile(sid), meta.prompt);
      meta.postPrompt = meta.prompt;
      meta.sessionId = sid; meta.sidPrefix = sid.slice(0, 8);
      meta.postModels = [...new Set(turn.post.filter((e) => e.type === "assistant").map((e) => e.model))];
      writeLog("turn.json", { prompt: meta.prompt, actions: turn.actions, entries: turn.post });
      await exitClaude(p1Log);
    }
    writeFileSync(p1Log, readFileSync(p1Log, "utf8").split("\n").filter(Boolean).map(san).join("\n") + "\n");
  } else {
    const pre = mcpConfig(logPre, resumeKind ? "mcp-pre.json" : "mcp.json");
    const post = resumeKind ? mcpConfig(logPost, "mcp.json") : pre;
    const logFirst = resumeKind ? logPre : logPost;
    if (cell === "p5-autocompact") {
      let body = "";
      for (let i = 0; i < 2200; i += 1) body += `filler line ${String(i).padStart(5, "0")}: the quick brown fox jumps over the lazy dog ${i * 7919 % 10007}\n`;
      writeFileSync(path.join(workDir, "filler-1.txt"), body);
      meta.fillerSha256 = createHash("sha256").update(body).digest("hex");
      meta.fillerBytes = body.length;
    }
    launch(["--session-id", sid], pre, withHook, cell === "p5-autocompact" ? "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5" : "");
    await bootToPrompt();
    await waitFor(() => mcpConnected(logFirst), "MCP connect", 60000);
    await sleep(1500);
    // The server creates its session root on the first tool call, so the first turn (campaign status,
    // UNARMED) only creates the root; the harness then seeds the campaign on disk and a second status turn
    // shows the agent the live campaign. (cell p5 puts the filler read in the second turn.)
    let t = Date.now();
    await submit(pane, PROMPT_STATUS);
    await waitIdle(t, "root-creating turn", 180000);
    meta.seeded = seed(excluded);
    t = Date.now();
    await submit(pane, cell === "p5-autocompact" ? PROMPT_FILLER : PROMPT_STATUS);
    if (cell === "p5-autocompact") {
      await waitFor(() => readJsonl(sessionFile(sid)).some((e) => e.subtype === "compact_boundary"), "auto compact", 180000, 2000)
        .catch(() => { meta.autoCompactTimeout = true; });
    }
    await waitIdle(t, "pre-transition turn", 180000);
    meta.preRootsListing = findRoots().map((n) => n.replace(/-[A-Za-z0-9]+$/, "-<id>"));

    let sessionId = sid;
    if (compactKind) {
      t = Date.now();
      await submit(pane, "/compact");
      await waitFor(() => readJsonl(sessionFile(sid)).some((e) => e.subtype === "compact_boundary"), "manual compact", 180000, 2000);
      await waitIdle(t, "/compact", 180000);
    } else if (resumeKind) {
      await exitClaude(logPre);
      const extra = cell === "p2-continue" ? ["--continue"] : ["--resume", sid, ...(cell === "p2-fork" ? ["--fork-session"] : [])];
      launch(extra, post, withHook);
      await bootToPrompt();
      await waitFor(() => mcpConnected(logPost), "MCP connect after resume", 60000).catch(() => { meta.mcpConnectedAfterTransition = false; });
      meta.mcpConnectedAfterTransition ??= true;
      await sleep(1500);
    }
    const postPrompt = cell.startsWith("p3-") || cell === "p5-autocompact" ? PROMPT_SUMMON
      : cell.startsWith("p4-") ? PROMPT_CONTINUE : PROMPT_STATUS;
    meta.postPrompt = postPrompt;
    t = Date.now();
    await submit(pane, postPrompt);
    await sleep(1500);
    capture("prompt.pane.txt", 40); // taken while the post-transition prompt is on screen
    if (cell === "p2-fork") {
      // A forked session writes under a new session id once it has a turn.
      sessionId = await waitFor(() => {
        const files = readdirSync(sessionDir).filter((f) => f.endsWith(".jsonl") && f !== `${sid}.jsonl`);
        return files.length === 1 ? files[0].replace(/\.jsonl$/, "") : null;
      }, "forked session log", 60000, 1000);
    }
    const sf = sessionFile(sessionId);
    // P4: stop at the first post-prompt tool_use + its result (or end of turn); others: wait for the turn to settle.
    if (cell.startsWith("p4-")) {
      await waitFor(() => {
        const c = collect(sf, postPrompt).post;
        const tool = c.findIndex((e) => e.blocks?.some((b) => b.kind === "tool_use"
          && (!untilCampaign || /(^|__)campaign$/.test(b.name))));
        const done = c.some((e) => e.type === "assistant" && e.stopReason === "end_turn");
        return (tool >= 0 && c.slice(tool).some((e) => e.kind === "tool_result")) || done;
      }, "post-transition first action", 150000, 1500).catch(() => { meta.postTimeout = true; });
      await sleep(2500);
    } else {
      await waitFor(() => collect(sf, postPrompt).post.some((e) => e.kind === "tool_result" || (e.type === "assistant" && e.stopReason === "end_turn")),
        "post-transition turn", 150000, 1500).catch(() => { meta.postTimeout = true; });
      await waitIdle(t, "post-transition turn", 120000).catch(() => {});
    }
    capture("pane.txt");
    const turn = collect(sf, postPrompt);
    meta.sessionId = sessionId;
    meta.sidPrefix = sessionId.slice(0, 8);
    meta.origSidPrefix = sid.slice(0, 8);
    meta.compactBoundaries = turn.boundaries;
    meta.hooks = turn.hooks;
    meta.sessionEntries = turn.entries;
    meta.postModels = [...new Set(turn.post.filter((e) => e.type === "assistant").map((e) => e.model))];
    writeLog("turn.json", { prompt: postPrompt, actions: turn.actions, entries: turn.post });
    meta.postRootsListing = findRoots().map((n) => n.replace(/-[A-Za-z0-9]+$/, "-<id>"));
    await exitClaude(logPost);
  }
} catch (err) {
  status = `error: ${san(err.message)}`;
  if (pane) { try { writeLog("error.pane.txt", san(paneRead(pane, "recent", 60))); } catch {} }
} finally {
  meta.status = status;
  meta.finishedAt = new Date().toISOString();
  writeLog("cmd.txt", `${cmdLines.join("\n")}\n`);
  writeLog("meta.json", sanValue(meta));
  if (pane) { try { herdr("pane", "close", pane); } catch {} }
  rmSync(runDir, { recursive: true, force: true });
  console.log(JSON.stringify({ cell, run, status, pane: meta.paneId }));
  process.exit(status === "ok" ? 0 : 1);
}
