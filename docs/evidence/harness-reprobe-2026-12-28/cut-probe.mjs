// Usage: node cut-probe.mjs <path-to-claude-zero.mjs> <dir-holding-the-claude-binary>   (stub API on 127.0.0.1, dummy key, throwaway HOME; no login, no model call)
#!/usr/bin/env node
// Credential-free #123 S6/S6b cell: claude-zero launcher against a stub Messages API that
// answers its first turn with a tool_use for `summon`, then reads the tool_result the CLI produced.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [launcher, claudeDir] = process.argv.slice(2);
let ToolSearchSeen = null, tool = null, results = [], hookEvents = [];
const server = createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (!req.url.startsWith("/v1/messages")) return res.writeHead(404).end("{}");
    if (req.url.includes("count_tokens")) return res.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":1}');
    const b = JSON.parse(raw);
    const last = b.messages.at(-1);
    const tr = Array.isArray(last.content) ? last.content.filter((c) => c.type === "tool_result") : [];
    const usage = { input_tokens: 1, output_tokens: 1 };
    const msg = { id: "msg_stub", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
    send("message_start", { message: msg });
    const toolUse = (name, input, id) => { send("content_block_start", { index: 0, content_block: { type: "tool_use", id, name, input: {} } }); send("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } }); send("content_block_stop", { index: 0 }); send("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage }); };
    const text = (t) => { send("content_block_start", { index: 0, content_block: { type: "text", text: "" } }); send("content_block_delta", { index: 0, delta: { type: "text_delta", text: t } }); send("content_block_stop", { index: 0 }); send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage }); };
    const names = (b.tools ?? []).map((x) => x.name);
    const sum = names.find((n) => /summon$/.test(n));
    const called = JSON.stringify(b.messages).includes("toolu_stub2");
    if (called) { results = tr.filter((r) => r.tool_use_id === "toolu_stub2"); text("done"); }
    else if (sum) { tool = sum; toolUse(sum, { query: "Frontend Code Review", preview: true }, "toolu_stub2"); }
    else if (!JSON.stringify(b.messages).includes("toolu_stub1")) { toolUse("ToolSearch", { query: "select:mcp__skill-summon__summon" }, "toolu_stub1"); }
    else { ToolSearchSeen = JSON.stringify(tr).slice(0, 300); text("no summon tool after ToolSearch"); }
    send("message_stop", {}); res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
async function cell(name, extraEnv) {
  tool = null; results = []; hookEvents = [];
  const root = mkdtempSync(join(tmpdir(), "cut-probe-"));
  const out = await new Promise((resolve) => {
    const child = spawn("node", [launcher, "-p", "summon", "--output-format", "stream-json", "--verbose", "--allowedTools", "mcp__skill-summon__summon"], {
      cwd: root,
      env: { PATH: `${claudeDir}:${process.env.PATH}`, HOME: join(root, "home"), CLAUDE_CONFIG_DIR: join(root, "cfg"), TMPDIR: root, ANTHROPIC_API_KEY: "sk-ant-stub", ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, DISABLE_AUTOUPDATER: "1", ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let o = "", e = ""; child.stdout.on("data", (c) => (o += c)); child.stderr.on("data", (c) => (e += c));
    const t = setTimeout(() => child.kill("SIGKILL"), 90000);
    child.on("close", (code) => { clearTimeout(t); resolve({ code, o, e }); });
  });
  const ev = out.o.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  const init = ev.find((e) => e.type === "system" && e.subtype === "init");
  const hooks = ev.filter((e) => e.type === "system" && /^hook_/.test(e.subtype ?? ""));
  const txt = results.map((r) => ({ is_error: !!r.is_error, text: (Array.isArray(r.content) ? r.content.map((c) => c.text ?? "").join("") : String(r.content)).slice(0, 160) }));
  console.log(JSON.stringify({ cell: name, exit: out.code, version: init?.claude_code_version, tool, hookEvents: hooks.length, results: txt, toolSearch: ToolSearchSeen, stderr: out.e.slice(0, 200) }));
}
await cell("S6-cut-on", { SKILL_HEAVEN_ZERO_CUTS: "all" });
await cell("S6b-cut-unset", {});
server.close();
