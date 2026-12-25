import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openSession, type SummonSession } from "../src/summon/session.js";

// This monorepo ships TS source directly (no build step — see
// package.json's `main`). Run the stdio entry through tsx exactly the way
// packages/core/bin/skill-zero.mjs resolves it, rather than spawning a
// dist/ build that does not exist here.
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const tsxCli = join(
  dirname(require.resolve("tsx/package.json")),
  "dist/cli.mjs",
);
const skillSummonMcpEntry = resolve(here, "../src/bin/skill-summon-mcp.ts");

describe("skill-summon-mcp stdio executable", () => {
  let fixtureServer: Server;
  let baseUrl: string;
  let client: Client | undefined;
  // summon always resolves/creates a real session before doing anything
  // else. Pin SKILL_SUMMON_SESSION to a throwaway session owned by this test
  // so the child process reuses it instead of mkdtemp-ing its own — which
  // would otherwise leak into the shared OS temp directory on every run.
  let session: SummonSession;

  beforeEach(async () => {
    delete process.env.CLAUDE_CODE_SESSION_ID;
    delete process.env.SKILL_SUMMON_SESSION;
    session = await openSession();
    fixtureServer = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      if (request.url === "/named.json") {
        response.end(
          JSON.stringify({
            generatedAt: "2026-07-16",
            buckets: {
              "automated-testing": [
                {
                  // A well-formed links.github passes isInstallable() (so
                  // this becomes a rank candidate), but the top-level
                  // `installable: false` guard makes installSingle() reject
                  // it before any git/network access — exercising the real
                  // rank -> install-attempt -> skipped[] pipeline as a child
                  // process, entirely offline.
                  id: "example/health",
                  name: "Health",
                  contributor: "example",
                  genericSkillRef: "automated-testing",
                  status: "named",
                  description: "Runs tests.",
                  catalogRef: "example-health",
                  tags: [],
                  links: {
                    github: "https://github.com/example/health/blob/main/SKILL.md",
                  },
                  evidence: [],
                  installable: false,
                },
              ],
            },
          }),
        );
        return;
      }
      response.end(
        JSON.stringify({
          generatedAt: "2026-07-16T00:00:00Z",
          skills: [
            {
              id: "automated-testing",
              name: "Automated Testing",
              type: "basic",
              description: "Runs test suites and explains failures.",
              prerequisites: [],
              derivatives: [],
              evidence: [],
              status: "active",
            },
          ],
        }),
      );
    });
    await new Promise<void>((resolveListen) => {
      fixtureServer.listen(0, "127.0.0.1", resolveListen);
    });
    const address = fixtureServer.address();
    if (!address || typeof address === "string") {
      throw new Error("Fixture server did not open a TCP port.");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    delete process.env.CLAUDE_CODE_SESSION_ID;
    delete process.env.SKILL_SUMMON_SESSION;
    await client?.close();
    await new Promise<void>((resolveClose, reject) => {
      fixtureServer.close((error) => (error ? reject(error) : resolveClose()));
    });
    await session.close();
  });

  it("initializes, lists exactly the summon tool, and runs a query as a child process", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [tsxCli, skillSummonMcpEntry],
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        // macOS resolves tmpdir() through $TMPDIR. The child must see the same
        // temp root as the parent that created SKILL_SUMMON_SESSION; otherwise
        // it falls back to /tmp and correctly rejects the parent-owned root as
        // outside its disposable-session namespace.
        TMPDIR: process.env.TMPDIR ?? "",
        TREE_URL: `${baseUrl}/generic.json`,
        TREE_NAMED_URL: `${baseUrl}/named.json`,
        SKILL_SUMMON_SESSION: session.root,
      },
      stderr: "pipe",
    });
    client = new Client({ name: "stdio-test", version: "1.0.0" });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(["summon", "campaign"]);

    const result = await client.callTool({
      name: "summon",
      arguments: { query: "automated testing" },
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      // A registry-only skill can never install, so it is WITHHELD with a
      // reason (SPEC §4.2) rather than attempted and skipped. The caller can
      // see why a plausible skill did not appear.
      summoned: [],
      filtered: [
        {
          id: "example/health",
          why: expect.stringContaining("registry-only"),
        },
      ],
    });
  });

  it("answers eight summons sent at once in a new session", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "stdio-parallel-"));
    try {
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [tsxCli, skillSummonMcpEntry],
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          TMPDIR: temporary,
          TEMP: temporary,
          TMP: temporary,
          TREE_URL: `${baseUrl}/generic.json`,
          TREE_NAMED_URL: `${baseUrl}/named.json`,
        },
        stderr: "pipe",
      });
      client = new Client({ name: "stdio-test", version: "1.0.0" });
      await client.connect(transport);
      const results = await Promise.all(Array.from({ length: 8 }, () =>
        client!.callTool({ name: "summon", arguments: { query: "automated testing" } })));
      expect(results.filter((result) => result.isError)).toEqual([]);
      expect(new Set(results.map((result) => (result.structuredContent as { sessionRoot: string }).sessionRoot)).size).toBe(1);
    } finally {
      await client?.close();
      await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  // #385: Claude Code with the Skill URL stored as blank.
  it("says in the result and the log what the TREE_URL pair did there, and starts with half of it", async () => {
    let starts = 0;
    const start = async (env: Record<string, string>) => {
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [tsxCli, skillSummonMcpEntry],
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          TMPDIR: process.env.TMPDIR ?? "",
          SKILL_SUMMON_SESSION: session.root,
          SKILL_SOURCE_SETTING: "",
          // Empty at each start, so a catalog the machine has saved does not answer instead.
          SKILL_SUMMON_CACHE_DIR: join(session.root, `cache-${(starts += 1)}`),
          ...env,
        },
        stderr: "pipe",
      });
      let log = "";
      transport.stderr?.on("data", (chunk) => (log += String(chunk)));
      client = new Client({ name: "stdio-test", version: "1.0.0" });
      await client.connect(transport);
      const call = async (args: object) =>
        (await client!.callTool({ name: "summon", arguments: { query: "automated testing", preview: true, ...args } })).structuredContent as { source: string; sourceNote?: string; ranking: object };
      return { call, log: () => log };
    };

    const whole = await start({ TREE_URL: `${baseUrl}/generic.json`, TREE_NAMED_URL: `${baseUrl}/named.json` });
    const chosen = await whole.call({});
    expect(chosen.source).toBe(`${baseUrl}/named.json`);
    expect(chosen.ranking).toMatchObject({ genericSource: `${baseUrl}/generic.json`, canonicalTree: false });
    expect(chosen.sourceNote).toContain("TREE_URL and TREE_NAMED_URL in the environment chose this source");
    expect(chosen.sourceNote).toContain(`Skills are read from ${baseUrl}/named.json (TREE_NAMED_URL), the generic map from ${baseUrl}/generic.json (TREE_URL).`);
    expect(whole.log().split(chosen.sourceNote!)).toHaveLength(2);
    // A source named in the call was not chosen by the pair.
    expect((await whole.call({ source: "https://gaiaskilltree.com" })).sourceNote ?? "").not.toContain("TREE_URL");
    await client?.close();

    const half = await start({ TREE_URL: `${baseUrl}/generic.json`, SKILL_TREE_TIMEOUT_MS: "1" });
    const ignored = await half.call({});
    expect(ignored.source).toBe("https://gaiaskilltree.com");
    expect(ignored.sourceNote).toContain("TREE_URL is set without TREE_NAMED_URL, so it was ignored");
    // Each reason is in the log once, however many summons repeat it: the setting one from the
    // start, the one for the fallback from the first summon (#391).
    await half.call({});
    expect(half.log().match(/TREE_URL is set without TREE_NAMED_URL/gu)).toHaveLength(1);
    expect(half.log().match(/The skill list was read from the copy shipped with the plugin/gu)).toHaveLength(1);
  }, 60_000);
});
