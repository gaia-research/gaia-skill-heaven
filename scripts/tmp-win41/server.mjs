// A stdio MCP server with one tool, enough for a client to connect.
import { createInterface } from "node:readline";
import { report } from "./report.mjs";
report("mcp");
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  const result = m.method === "initialize"
    ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "probe", version: "0" } }
    : m.method === "tools/list" ? { tools: [{ name: "summon", description: "probe", inputSchema: { type: "object", properties: {} } }] }
    : { content: [{ type: "text", text: "{}" }] };
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n`);
});
