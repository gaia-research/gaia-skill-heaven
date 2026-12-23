#!/usr/bin/env node
// Credential-free skill-loading probe for Claude Code.
//   node probe.mjs <path-to-claude> [cell ...]
// Runs the real CLI headless against a recording stub of the Messages API on
// 127.0.0.1, in a throwaway HOME with four marker skills, and reads two signals:
//   init    = `skills` in the CLI's own system:init event
//   request = the skills listing inside the request body the CLI sent
// The key is a dummy, nothing reaches a model, and the stub always answers "ok".
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [bin, ...only] = process.argv.slice(2);
if (!bin) throw new Error("usage: node probe.mjs <path-to-claude> [cell ...]");

let bodies = [];
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (!req.url.startsWith("/v1/messages")) return res.writeHead(404).end("{}");
    if (req.url.includes("count_tokens")) return res.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":1}');
    const body = JSON.parse(raw);
    bodies.push(body);
    const usage = { input_tokens: 1, output_tokens: 1 };
    const message = { id: "msg_stub", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage };
    if (!body.stream) {
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ...message, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message });
    send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "ok" } });
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage });
    send("message_stop", {});
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const skill = (dir, name) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: Marker skill ${name}.\n---\n${name}\n`);
};
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "cc-probe-"));
  const at = (p) => join(root, p);
  skill(at("home/.claude/skills"), "user-marker");
  skill(at("proj/.claude/skills"), "project-marker");
  skill(at("extra/.claude/skills"), "extra-marker");
  skill(at("plug/skills"), "plugin-marker");
  mkdirSync(at("plug/.claude-plugin"), { recursive: true });
  writeFileSync(at("plug/.claude-plugin/plugin.json"), JSON.stringify({ name: "probe-set", version: "0.0.1", description: "marker" }));
  mkdirSync(at("tmp"));
  return { root, at };
}

function run(fx, args, env = {}) {
  bodies = [];
  return new Promise((resolve) => {
    const child = spawn(bin, ["-p", "hello", "--output-format", "stream-json", "--verbose", ...args], {
      cwd: fx.at("proj"),
      env: { PATH: process.env.PATH, HOME: fx.at("home"), TMPDIR: fx.at("tmp"), ANTHROPIC_API_KEY: "sk-ant-stub", ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, DISABLE_AUTOUPDATER: "1", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "", err = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60000);
    child.on("close", (code) => {
      clearTimeout(timer);
      const events = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
      const init = events.find((e) => e.type === "system" && e.subtype === "init");
      const main = bodies.filter((b) => (b.tools ?? []).length > 0).at(-1) ?? bodies.at(-1);
      resolve({ code, err: err.slice(0, 400), init, main, session: init?.session_id });
    });
  });
}

// Every text block of the request, then the "- name: description" lines after a skills-listing heading.
const texts = (b) => [b?.system, ...(b?.messages ?? []).map((m) => m.content)].flat(2).map((x) => (typeof x === "string" ? x : x?.text ?? "")).filter(Boolean);
function listing(b) {
  const names = [];
  for (const t of texts(b)) {
    const i = t.search(/skills are available for use with the Skill tool/i);
    if (i < 0) continue;
    for (const line of t.slice(i).split("\n")) {
      const m = /^- ([\w:.@-]+)(?:: |$)/.exec(line);
      if (m) names.push(m[1]);
    }
  }
  return [...new Set(names)].sort();
}
const MARKERS = ["user-marker", "project-marker", "extra-marker", "plugin-marker"];
function report(cell, r) {
  if (process.env.PROBE_DUMP) writeFileSync(`${process.env.PROBE_DUMP}/${cell}.json`, JSON.stringify(r.main, null, 1));
  const all = JSON.stringify(r.main ?? {});
  const req = listing(r.main);
  // Which messages carry a listing: on a resumed session the first turn's stays in the history.
  const at = (r.main?.messages ?? []).flatMap((m, i) => { const n = listing({ messages: [m] }); return n.length ? [`${i}:${n.length}`] : []; });
  const other = (xs) => xs.filter((n) => !MARKERS.some((m) => n.endsWith(m)));
  const init = r.init?.skills ?? [];
  console.log(JSON.stringify({
    cell, exit: r.code, version: r.init?.claude_code_version, model: r.main?.model,
    initMarkers: MARKERS.filter((m) => init.some((n) => n.endsWith(m))), initOther: other(init).sort(),
    requestMarkers: MARKERS.filter((m) => all.includes(m)), requestOther: other(req),
    listingsAt: at, messages: r.main?.messages?.length, skillTool: (r.main?.tools ?? []).some((t) => t.name === "Skill"),
    mcp: (r.init?.mcp_servers ?? []).map((m) => m.name), plugins: (r.init?.plugins ?? []).map((p) => p.name), slashCommands: r.init?.slash_commands?.length,
    ...(r.err ? { stderr: r.err } : {}),
  }));
}

const KNOB = { CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" };
const MCP0 = ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}'];
const SCOPE = ["--setting-sources", "project"];
const EMPTY = ["--setting-sources", ""]; // what the doors ship since KC4
// 2.1.349+ loads skills from a listed directory only when the project is a git
// repository, settings.local.json is untracked, and both folders are trusted.
const list = (f, trusted) => {
  if (trusted) execFileSync("git", ["init", "-q", f.at("proj")]);
  writeFileSync(f.at("proj/.claude/settings.local.json"), JSON.stringify({ permissions: { additionalDirectories: [f.at("extra")] } }));
  if (trusted) writeFileSync(f.at("home/.claude.json"), JSON.stringify({ projects: Object.fromEntries([f.at("proj"), f.at("extra")].map((d) => [d, { hasTrustDialogAccepted: true }])) }));
};
const cells = {
  default: (f) => run(f, []),
  knob: (f) => run(f, [], KNOB),
  setting: (f) => run(f, ["--settings", '{"disableBundledSkills":true}']),
  T2: (f) => run(f, ["--disable-slash-commands"]),
  T6: (f) => run(f, ["--disable-slash-commands", "--plugin-dir", f.at("plug")]),
  "T6-pre": (f) => run(f, ["--plugin-dir", f.at("plug")]),
  T8: (f) => run(f, [...SCOPE, "--plugin-dir", f.at("plug")]),
  T9: (f) => run(f, [...SCOPE, ...MCP0, "--plugin-dir", f.at("plug")], KNOB),
  T9b: (f) => run(f, ["--disable-slash-commands", ...SCOPE, ...MCP0], KNOB),
  "T9-override": (f) => run(f, [...SCOPE, ...MCP0, "--plugin-dir", f.at("plug"), "--settings", '{"skillOverrides":{"plugin-authoring":"off"}}'], KNOB),
  "add-dir": (f) => run(f, ["--add-dir", f.at("extra")]),
  "listed-dir": (f) => (list(f, false), run(f, [])),
  "listed-dir-trusted": (f) => (list(f, true), run(f, [])),
  "listed-dir-project-only": (f) => (list(f, true), run(f, [...SCOPE, ...MCP0, "--plugin-dir", f.at("plug")], KNOB)),
  curated: (f) => (list(f, true), run(f, [...EMPTY, ...MCP0, "--plugin-dir", f.at("plug")], KNOB)),
  "curated-builtin-off": (f) => run(f, [...EMPTY, ...MCP0, "--plugin-dir", f.at("plug"), "--settings", '{"enabledPlugins":{"cc-plugin-plugin-authoring@builtin":false}}'], KNOB),
  ...(process.env.DOOR_PLUGIN ? { "product-floor": (f) => run(f, [...EMPTY, ...MCP0, "--plugin-dir", process.env.DOOR_PLUGIN], KNOB) } : {}),
  "resume-T9": async (f) => {
    const first = await run(f, []);
    return run(f, ["--resume", first.session, ...SCOPE, ...MCP0, "--plugin-dir", f.at("plug")], KNOB);
  },
  "resume-T9b": async (f) => {
    const first = await run(f, []);
    return run(f, ["--resume", first.session, "--disable-slash-commands", ...SCOPE, ...MCP0], KNOB);
  },
};
for (const [name, go] of Object.entries(cells)) {
  if (only.length && !only.includes(name)) continue;
  const fx = fixture();
  try { report(name, await go(fx)); } finally { rmSync(fx.root, { recursive: true, force: true, maxRetries: 5 }); }
}
server.close();
