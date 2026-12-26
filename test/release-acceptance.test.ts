import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EXPECTED_LIVE_MCP_TOOLS,
  EXPECTED_MCP_TOOLS,
  arborPublicationCounts,
  authorityHits,
  bundledTreeEnv,
  diffHashes,
  initEvent,
  isolatedEnvironment,
  matchesExactToolList,
  matchesToolAllowlist,
  parseStreamJson,
  siteRecord,
  toolCalls,
} from "../scripts/release-acceptance.mjs";

// The acceptance script itself needs network and a logged-in claude, so CI cannot run it.
// What CI can pin is the pure parsing it relies on: a mis-parse here would silently turn a
// failed live check into a pass.
describe("release-acceptance helpers", () => {
  it("does not lead to the session of the conversation that runs it", () => {
    const env = { PATH: "/bin", HOME: "/me", CLAUDE_CODE_SESSION_ID: "conversation", SKILL_SUMMON_SESSION: "/tmp/skill-summon-session-x", SKILL_SOURCE: "/mine" };
    expect(isolatedEnvironment(env, "/fresh", "/fresh/config")).toEqual({ PATH: "/bin", HOME: "/fresh", CLAUDE_CONFIG_DIR: "/fresh/config" });
  });

  it("writes a record for the site only from a full run in which every check passed", () => {
    const run = {
      when: "2026-12-26T12:03:01.422Z", commit: "a".repeat(40), claude: "9.8.7 (Claude Code)", node: "v22.0.0", failed: 0,
      checks: [{}, {}, {}], skipped: [] as string[], facts: { "plugin version": "1.2.3", platform: "linux x64", "live: model": "some-model" },
    };
    expect(siteRecord(run)).toEqual({
      pluginVersion: "1.2.3", commit: "a".repeat(40), date: "2026-12-26", claude: "9.8.7", node: "v22.0.0", platform: "linux x64", model: "some-model", passed: 3, total: 3,
    });
    expect(siteRecord({ ...run, failed: 1 })).toBeNull();
    expect(siteRecord({ ...run, skipped: ["phase 5"] })).toBeNull();
  });

  const ndjson = [
    "not json noise",
    JSON.stringify({ type: "system", subtype: "init", permissionMode: "auto", tools: ["mcp__skill-summon__summon"] }),
    JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "t1", name: "mcp__skill-summon__summon", input: { query: "x" } }] },
    }),
    JSON.stringify({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "[Summoned] card" }] }] },
    }),
    '{"type":"assistant","message":{"content":[{"type":"tool_u', // truncated last line
  ].join("\n");

  it("parses NDJSON tolerantly and finds the init event", () => {
    const events = parseStreamJson(ndjson);
    expect(events).toHaveLength(3);
    expect(initEvent(events)).toMatchObject({ permissionMode: "auto" });
    expect(initEvent([])).toBeUndefined();
  });

  it("pairs a tool_use with its tool_result and keeps the error flag", () => {
    const calls = toolCalls(parseStreamJson(ndjson));
    expect(calls).toEqual([
      { id: "t1", name: "mcp__skill-summon__summon", input: { query: "x" }, isError: false, text: "[Summoned] card" },
    ]);
    const errored = toolCalls(
      parseStreamJson(
        [
          JSON.stringify({ message: { content: [{ type: "tool_use", id: "e", name: "n", input: {} }] } }),
          JSON.stringify({ message: { content: [{ type: "tool_result", tool_use_id: "e", is_error: true, content: "denied" }] } }),
        ].join("\n"),
      ),
    );
    expect(errored[0]).toMatchObject({ isError: true, text: "denied" });
  });

  it("finds authority phrases case-insensitively and reports only the hits", () => {
    expect(authorityHits("The lane stays ARMED for the rest of this session", ["armed", "preauthorize", "rest of this session"])).toEqual([
      "armed",
      "rest of this session",
    ]);
    expect(authorityHits("neutral reference data", ["armed"])).toEqual([]);
  });

  it("diffs tree hashes in both directions", () => {
    expect(diffHashes({ a: "1", b: "2" }, { a: "1", b: "3", c: "4" })).toEqual(["b", "c"]);
    expect(diffHashes({ a: "1" }, {})).toEqual(["a"]);
    expect(diffHashes({}, {})).toEqual([]);
  });

  it("enforces exact MCP tool allowlists for summon and campaign (F7)", () => {
    expect(EXPECTED_MCP_TOOLS).toEqual(["summon", "campaign"]);
    expect(EXPECTED_LIVE_MCP_TOOLS).toEqual([
      "mcp__skill-summon__summon",
      "mcp__skill-summon__campaign",
    ]);

    expect(matchesExactToolList(["summon", "campaign"])).toBe(true);
    expect(matchesExactToolList(["summon"])).toBe(false);
    expect(matchesExactToolList(["campaign", "summon"])).toBe(false);
    expect(matchesExactToolList(["summon", "campaign", "extra"])).toBe(false);
    expect(matchesExactToolList(["summon", "summon"])).toBe(false);

    expect(
      matchesToolAllowlist(["mcp__skill-summon__summon", "mcp__skill-summon__campaign"]),
    ).toBe(true);
    expect(
      matchesToolAllowlist(["mcp__skill-summon__campaign", "mcp__skill-summon__summon"]),
    ).toBe(true);
    expect(matchesToolAllowlist(["mcp__skill-summon__summon"])).toBe(false);
    expect(
      matchesToolAllowlist(["mcp__skill-summon__summon", "mcp__skill-summon__summon"]),
    ).toBe(false);
    expect(
      matchesToolAllowlist([
        "mcp__skill-summon__summon",
        "mcp__skill-summon__campaign",
        "mcp__skill-summon__extra",
      ]),
    ).toBe(false);
  });
});

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(REPO, "plugins", "skill-heaven");

/** One preview summon against the plugin's MCP bundle; returns its structuredContent. */
async function previewSummon(env: Record<string, string>): Promise<any> {
  const child = spawn(process.execPath, [join(PLUGIN, "mcp", "skill-summon.mjs")], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "ignore"],
  });
  let buffer = "";
  const waiting = new Map<number, (message: any) => void>();
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      try {
        const message = JSON.parse(line);
        waiting.get(message.id)?.(message);
      } catch {
        /* log noise */
      }
    }
  });
  let nextId = 0;
  const rpc = (method: string, params: unknown) =>
    new Promise<any>((resolve) => {
      const id = ++nextId;
      waiting.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  try {
    await rpc("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "release-acceptance-test", version: "1" },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const reply = await rpc("tools/call", {
      name: "summon",
      arguments: { query: "receiving code review", surface: "any", preview: true },
    });
    return reply.result?.structuredContent;
  } finally {
    child.kill();
  }
}

// #318: phase 4 asserted facts about the installed Arbor cache while the server read the
// live Tree first, so it saw today's gaiaskilltree.com publication and ignored the
// empty-publication control. These pin the read path the acceptance script now relies on.
describe("release-acceptance phase-4 read path (#318)", () => {
  it("bundledTreeEnv only accepts a loopback Tree and a cache directory", () => {
    expect(bundledTreeEnv("http://127.0.0.1:4321", "/tmp/cache")).toEqual({
      SKILL_SOURCE: "http://127.0.0.1:4321",
      GAIASKILLTREE_BASE_URL: "http://127.0.0.1:4321",
      SKILL_SUMMON_CACHE_DIR: "/tmp/cache",
      SKILL_TREE_LOCAL_PATH: "",
    });
    expect(() => bundledTreeEnv("https://gaiaskilltree.com", "/tmp/cache")).toThrow(/loopback/);
    expect(() => bundledTreeEnv("http://127.0.0.1:4321", "")).toThrow(/cache directory/);
  });

  it("arborPublicationCounts reads the plugin's own publication files", () => {
    const counts = arborPublicationCounts(join(PLUGIN, "data", "arbor"));
    expect(counts.subjects).toBeGreaterThan(0);
    expect(counts.edges).toBeGreaterThanOrEqual(0);
  });

  it.skipIf(process.platform === "win32")(
    "with a Tree that publishes nothing, the bundle reads its snapshot and honours an empty publication",
    async () => {
      const work = mkdtempSync(join(tmpdir(), "release-acceptance-test-"));
      const nullTree = createServer((_request, response) => {
        response.writeHead(404);
        response.end();
      });
      await new Promise<void>((resolve) => nullTree.listen(0, "127.0.0.1", resolve));
      const address = nullTree.address();
      const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
      try {
        const pinned = bundledTreeEnv(url, join(work, "cache"));
        const installed = arborPublicationCounts(join(PLUGIN, "data", "arbor"));

        const withRecord = await previewSummon({ ...pinned, ARBOR_PUBLICATION_PATH: "" });
        expect(withRecord?.ranking?.readPath).toBe("bundled-last-resort");
        expect(withRecord?.arbor?.subjectsPublished).toBe(installed.subjects);
        expect(withRecord?.composition?.publication?.edgesPublished).toBe(installed.edges);

        const empty = join(work, "arbor-empty");
        mkdirSync(join(empty, "runtime"), { recursive: true });
        writeFileSync(
          join(empty, "edges.json"),
          JSON.stringify({
            schema: "gaia.arbor-edge-index/v1",
            edgeSetVersion: "gaia.arbor-edge/v1",
            coverage: { pairsEvaluated: 0, absenceMeaning: "not-evaluated" },
            edges: [],
          }),
        );
        writeFileSync(
          join(empty, "runtime", "index.json"),
          JSON.stringify({
            runtimeVersion: "gaia.arbor-runtime/v1",
            schema: "gaia.arbor-runtime-index/v1",
            subjects: [],
          }),
        );
        const control = await previewSummon({ ...pinned, ARBOR_PUBLICATION_PATH: empty });
        expect(control?.ranking?.readPath).toBe("bundled-last-resort");
        expect(control?.arbor?.subjectsPublished).toBe(0);
      } finally {
        nullTree.close();
        rmSync(work, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
