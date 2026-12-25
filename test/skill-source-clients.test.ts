// #378: which address the summon server reads in each program. The address decides
// where skills come from, so SKILL_SOURCE counts only where no project can set it
// (plugins/skill-heaven/PROBE.md has the runs). No model and no network.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDoorMcpConfig } from "../packages/claude-zero/src/mcp.js";
import { DEFAULT_SKILL_SOURCE, resolveSkillSource, sourceNote } from "../packages/skill-summon/src/data/configured-source.js";
import { resolveIndex } from "../packages/skill-summon/src/data/skill-index-source.js";

// Pi supplies typebox when it loads the adapter.
vi.mock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) }));

const PLUGIN = fileURLToPath(new URL("../plugins/skill-heaven", import.meta.url));
const declared = (file: string) => JSON.parse(readFileSync(join(PLUGIN, file), "utf8")).mcpServers["skill-summon"];

type Env = Record<string, string>;
const STORED = "https://stored.example";
const PERSON = "https://person.example";
const TREE: Record<"TREE_URL" | "TREE_NAMED_URL", string> = { TREE_URL: "https://tree.example/a.json", TREE_NAMED_URL: "https://tree.example/b.json" };
const HELD = [undefined, "", PERSON, "${x}"];
/** What a shell can hold, and in Claude Code a project too. */
const environments: Env[] = HELD.flatMap((variable) =>
  HELD.map((setting) => ({
    ...(variable === undefined ? {} : { SKILL_SOURCE: variable }),
    ...(setting === undefined ? {} : { SKILL_SOURCE_SETTING: setting }),
  })),
);
const address = (env: Env) => resolveSkillSource({ env }).sourceUrl;
const variableOr = (held: Env, otherwise: string) => (held.SKILL_SOURCE === PERSON ? PERSON : otherwise);

describe("the address each program's summon server reads", () => {
  it.each([
    [STORED, STORED],
    [DEFAULT_SKILL_SOURCE, DEFAULT_SKILL_SOURCE],
    // Not the variable: a project can set it there.
    ["", DEFAULT_SKILL_SOURCE],
    [" ", DEFAULT_SKILL_SOURCE],
  ])("Claude Code, stored setting %j: %s, whatever the environment holds", (stored, expected) => {
    const env = Object.fromEntries(Object.entries(declared(".mcp.json").env as Env).map(([key, value]) => [key, value.replace("${user_config.skill_url}", stored)]));
    for (const held of environments) expect(address({ ...held, ...env }), JSON.stringify(held)).toBe(expected);
  });

  // #385: the pair does what one Skill URL cannot, so it stays, and the result says who chose.
  it("Claude Code, setting stored as blank: the whole TREE_URL pair still counts, half of it does not", () => {
    const { TREE_URL, TREE_NAMED_URL } = TREE;
    const start = (stored: string, held: Env) => {
      const env = { ...held, ...declared(".mcp.json").env, SKILL_SOURCE_SETTING: stored };
      return [address(env), sourceNote(env)];
    };
    for (const blank of ["", " "]) {
      expect(start(blank, { ...TREE, SKILL_SOURCE: PERSON })).toEqual([TREE_NAMED_URL, expect.stringMatching(/^TREE_URL and TREE_NAMED_URL .* chose this source.*b\.json \(TREE_NAMED_URL\).*a\.json \(TREE_URL\)/)]);
      expect(start(blank, { TREE_URL })).toEqual([DEFAULT_SKILL_SOURCE, expect.stringMatching(/^TREE_URL is set without TREE_NAMED_URL, so it was ignored/)]);
      expect(start(blank, { TREE_NAMED_URL, TREE_URL: " " })).toEqual([DEFAULT_SKILL_SOURCE, expect.stringMatching(/^TREE_NAMED_URL is set without TREE_URL, so it was ignored/)]);
      expect(start(blank, {})).toEqual([DEFAULT_SKILL_SOURCE, undefined]);
    }
    for (const held of [TREE, { TREE_URL }, { TREE_NAMED_URL }] as Env[]) expect(start(STORED, held)).toEqual([STORED, undefined]);
  });

  it("without a setting only the person can set the pair, and half of it stops the server", () => {
    for (const setting of [{}, { SKILL_SOURCE_SETTING: "${user_config.skill_url}" }] as Env[]) {
      expect([address({ ...TREE, ...setting }), sourceNote({ ...TREE, ...setting })]).toEqual([TREE.TREE_NAMED_URL, undefined]);
      for (const [name, value] of Object.entries(TREE)) expect(() => address({ [name]: value, ...setting })).toThrow(/must be configured together/);
    }
  });

  it("legacy TREE_URL and TREE_NAMED_URL scrub credentials and query strings and compare before redaction (#385)", () => {
    const sensitive = {
      TREE_URL: "https://alice:topsecret@tree.example/a.json?token=secret-a#fragA",
      TREE_NAMED_URL: "https://bob:othersecret@tree.example/b.json?token=secret-b#fragB",
    };
    const res = resolveSkillSource({ env: { ...sensitive, SKILL_SOURCE_SETTING: "" } });
    const note = sourceNote({ ...sensitive, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(res.sourceUrl).toBe("https://[REDACTED]@tree.example/b.json");
    expect(res.genericUrl).toBe("https://[REDACTED]@tree.example/a.json");
    expect(note).toContain("https://[REDACTED]@tree.example/b.json (TREE_NAMED_URL)");
    expect(note).toContain("https://[REDACTED]@tree.example/a.json (TREE_URL)");
    for (const secret of ["alice", "bob", "topsecret", "othersecret", "secret-a", "secret-b", "fragA", "fragB"]) {
      expect(res.sourceUrl).not.toContain(secret);
      expect(res.genericUrl).not.toContain(secret);
      expect(note).not.toContain(secret);
    }

    // Distinct URLs differing only in redacted credentials/query do not collapse to "Both name".
    const sameEndpoint = {
      TREE_URL: "https://alice:pw1@tree.example/shared.json?k=1",
      TREE_NAMED_URL: "https://bob:pw2@tree.example/shared.json?k=2",
    };
    const sameRes = resolveSkillSource({ env: { ...sameEndpoint, SKILL_SOURCE_SETTING: "" } });
    const sameNote = sourceNote({ ...sameEndpoint, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(sameRes.sourceUrl).toBe("https://[REDACTED]@tree.example/shared.json");
    expect(sameRes.genericUrl).toBe("https://[REDACTED]@tree.example/shared.json");
    expect(sameNote).not.toContain("Both name");
    expect(sameNote).toContain("differ only in redacted parts");
    for (const secret of ["alice", "bob", "pw1", "pw2", "k=1", "k=2"]) {
      expect(sameNote).not.toContain(secret);
    }
  });

  it("scrubs credentials and query strings from loadResolvedSource errors (#385)", async () => {
    const leakyUrl = "https://alice:topsecret@tree.example/named.json?token=secret-query#frag";
    await expect(
      resolveIndex({
        source: "https://tree.example",
        env: { SKILL_SOURCE: "https://tree.example" },
        fetchFn: (async () => {
          throw new Error(`network error reaching ${leakyUrl}`);
        }) as typeof fetch,
      }),
    ).rejects.toThrow(/https:\/\/\[REDACTED\]@tree\.example\/named\.json/);
    try {
      await resolveIndex({
        source: "https://tree.example",
        env: { SKILL_SOURCE: "https://tree.example" },
        fetchFn: (async () => {
          throw new Error(`network error reaching ${leakyUrl}`);
        }) as typeof fetch,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const secret of ["alice", "topsecret", "secret-query", "frag"]) {
        expect(msg).not.toContain(secret);
      }
    }
  });

  it("rejects non-http(s) and malformed legacy TREE_URL values without echoing credentials or queries (#385)", async () => {
    const badScheme = {
      TREE_URL: "ftp://alice:secretpw@tree.example/a.json?token=tok1",
      TREE_NAMED_URL: "https://tree.example/b.json",
    };
    try {
      resolveSkillSource({ env: badScheme });
      expect.unreachable("should reject ftp://");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).toMatch(/Legacy TREE_URL must use http:\/\/ or https:\/\//);
      for (const secret of ["alice", "secretpw", "tok1", "tree.example"]) expect(msg).not.toContain(secret);
    }

    const malformed = {
      TREE_URL: "https://tree.example/a.json",
      TREE_NAMED_URL: "not a url ?secret=tok2",
    };
    try {
      resolveSkillSource({ env: malformed });
      expect.unreachable("should reject malformed URL");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).toMatch(/Legacy TREE_NAMED_URL must be a valid http\(s\) URL/);
      expect(msg).not.toContain("tok2");
    }

    const note = sourceNote({ ...badScheme, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(note).toContain("[invalid URL]");
    for (const secret of ["alice", "secretpw", "tok1"]) expect(note).not.toContain(secret);

    // Distinct URLs differing only in redacted query parts must not claim "Both name" the same URL.
    const queryOnlyDiff = {
      TREE_URL: "https://tree.example/shared?projection=generic&token=tokA",
      TREE_NAMED_URL: "https://tree.example/shared?projection=named&token=tokB",
    };
    const queryDiffRes = resolveSkillSource({ env: { ...queryOnlyDiff, SKILL_SOURCE_SETTING: "" } });
    const queryDiffNote = sourceNote({ ...queryOnlyDiff, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(queryDiffRes.sourceUrl).toBe("https://tree.example/shared");
    expect(queryDiffRes.genericUrl).toBe("https://tree.example/shared");
    expect(queryDiffNote).not.toContain("Both name");
    expect(queryDiffNote).toContain("differ only in redacted parts");
    for (const secret of ["projection=generic", "projection=named", "tokA", "tokB"]) {
      expect(queryDiffNote).not.toContain(secret);
    }

    // Identical URLs (same parsed href before redaction) still collapse cleanly to "Both name".
    const sameWithQuery = {
      TREE_URL: "https://tree.example/shared?projection=same&token=tokC",
      TREE_NAMED_URL: "https://tree.example/shared?projection=same&token=tokC",
    };
    const sameRes = resolveSkillSource({ env: { ...sameWithQuery, SKILL_SOURCE_SETTING: "" } });
    const sameNote = sourceNote({ ...sameWithQuery, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(sameRes.sourceUrl).toBe("https://tree.example/shared");
    expect(sameRes.genericUrl).toBeUndefined();
    expect(sameNote).toContain("Both name https://tree.example/shared.");
    expect(sameNote).not.toContain("tokC");

    // Noncanonical WHATWG-accepted HTTP URL without `//` must still scrub credentials and query.
    const noSlashes = {
      TREE_URL: "https:alice:secretpw@tree.example/a.json?token=tok3#frag3",
      TREE_NAMED_URL: "https:bob:otherpw@tree.example/b.json?token=tok4#frag4",
    };
    const noSlashRes = resolveSkillSource({ env: { ...noSlashes, SKILL_SOURCE_SETTING: "" } });
    const noSlashNote = sourceNote({ ...noSlashes, SKILL_SOURCE_SETTING: "" }) ?? "";
    expect(noSlashRes.sourceUrl).toBe("https://[REDACTED]@tree.example/b.json");
    expect(noSlashRes.genericUrl).toBe("https://[REDACTED]@tree.example/a.json");
    for (const secret of ["alice", "bob", "secretpw", "otherpw", "tok3", "tok4", "frag3", "frag4"]) {
      expect(noSlashRes.sourceUrl).not.toContain(secret);
      expect(noSlashRes.genericUrl).not.toContain(secret);
      expect(noSlashNote).not.toContain(secret);
    }
    // Fetch errors from HttpGaiaRegistrySource on noncanonical URLs must also scrub credentials and query.
    const failingSource = resolveSkillSource({
      env: noSlashes,
      fetchFn: (async () => {
        throw new Error("connection refused");
      }) as typeof fetch,
    });
    await expect(failingSource.source.load()).rejects.toThrow(/https:\/\/\[REDACTED\]@tree\.example\/[ab]\.json/);
    try {
      await failingSource.source.load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const secret of ["alice", "bob", "secretpw", "otherpw", "tok3", "tok4", "frag3", "frag4"]) {
        expect(msg).not.toContain(secret);
      }
    }
  });

  it("enforces documented precedence: invalid lower-priority GAIASKILLTREE_BASE_URL never blocks higher-priority sources (#385)", async () => {
    const badBase = "https://bad.example/?token=leak";
    const okFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const isGeneric = url.endsWith("gaia.json") || url.endsWith("/a.json");
      return {
        ok: true,
        status: 200,
        json: async () =>
          isGeneric
            ? {
                generatedAt: "2026-12-25T00:00:00Z",
                skills: [{ id: "coding", name: "coding", type: "generic", status: "active", description: "write code" }],
              }
            : {
                generatedAt: "2026-12-25T00:00:00Z",
                buckets: {
                  coding: [
                    {
                      id: "acme/x",
                      name: "x",
                      contributor: "acme",
                      genericSkillRef: "coding",
                      status: "named",
                      description: "sample skill",
                      links: { github: "https://github.com/acme/x/blob/main/SKILL.md" },
                    },
                  ],
                },
              },
      };
    }) as unknown as typeof fetch;

    // 1. Per-call source wins over invalid GAIASKILLTREE_BASE_URL.
    const fromCall = await resolveIndex({
      source: "https://caller.example",
      env: { GAIASKILLTREE_BASE_URL: badBase },
      fetchFn: okFetch,
    });
    expect(fromCall.source).toBe("https://caller.example");

    // 2. SKILL_SOURCE wins over invalid GAIASKILLTREE_BASE_URL.
    const fromSkillSource = await resolveIndex({
      env: { SKILL_SOURCE: "https://person.example", GAIASKILLTREE_BASE_URL: badBase },
      fetchFn: okFetch,
    });
    expect(fromSkillSource.source).toBe("https://person.example");

    // 3. Complete legacy TREE_URL pair wins over invalid GAIASKILLTREE_BASE_URL.
    const fromLegacy = await resolveIndex({
      env: { ...TREE, GAIASKILLTREE_BASE_URL: badBase },
      fetchFn: okFetch,
    });
    expect(fromLegacy.source).toBe(TREE.TREE_NAMED_URL);

    // 4. When no higher-priority source is set (including placeholder legacy vars), invalid GAIASKILLTREE_BASE_URL IS rejected.
    await expect(
      resolveIndex({ env: { GAIASKILLTREE_BASE_URL: badBase }, fetchFn: okFetch }),
    ).rejects.toThrow(/must not include query or fragment/);
    await expect(
      resolveIndex({
        env: { TREE_URL: "${TREE_URL}", TREE_NAMED_URL: "${TREE_NAMED_URL}", GAIASKILLTREE_BASE_URL: badBase },
        fetchFn: okFetch,
      }),
    ).rejects.toThrow(/must not include query or fragment/);
  });

  it.each([
    [PERSON, PERSON],
    ["", DEFAULT_SKILL_SOURCE],
    [undefined, DEFAULT_SKILL_SOURCE],
  ])("claude-zero at zero, launched with %j: %s, whatever the session's environment holds", (launched, expected) => {
    const { env } = resolveDoorMcpConfig({ pluginDir: PLUGIN, skillSource: launched }).mcpServers["skill-summon"]!;
    for (const held of [...environments, { SKILL_SOURCE: STORED, SKILL_SOURCE_SETTING: STORED }]) {
      expect(address({ ...held, ...env }), JSON.stringify(held)).toBe(expected);
    }
  });

  it("Grok leaves the placeholder, so the person's variable decides", () => {
    const { env } = declared(".mcp.json");
    for (const held of environments) expect(address({ ...held, ...env }), JSON.stringify(held)).toBe(variableOr(held, DEFAULT_SKILL_SOURCE));
    expect(address({ ...TREE, ...env })).toBe(TREE.TREE_NAMED_URL);
  });

  it("Codex passes on the person's variables, and nothing there or in mcp.json hides them", () => {
    // Codex merges both files into one server (`codex mcp list --json`, 0.179.0).
    const { env_vars: names, env } = declared(".codex.mcp.json");
    const passed = (held: Env) => ({ ...Object.fromEntries(Object.entries(held).filter(([key]) => names.includes(key))), ...declared("mcp.json").env, ...env });
    for (const held of environments) expect(address(passed(held)), JSON.stringify(held)).toBe(variableOr(held, DEFAULT_SKILL_SOURCE));
    expect(address(passed(TREE))).toBe(TREE.TREE_NAMED_URL);
  });

  it("Hermes passes on only mcp.json's own values, so the address is the default", () => {
    expect(address({ ...declared("mcp.json").env })).toBe(DEFAULT_SKILL_SOURCE);
  });

  it("Antigravity: a fixed address, whatever the environment holds", () => {
    for (const held of environments) expect(address({ ...held, ...declared("mcp_config.json").env }), JSON.stringify(held)).toBe(DEFAULT_SKILL_SOURCE);
  });
});

describe("the Pi adapter and the real summon bundle", () => {
  let stop: (() => unknown) | undefined;
  afterEach(async () => {
    vi.unstubAllEnvs();
    await stop?.();
  });

  it("reads the person's SKILL_SOURCE, not an inherited setting", async () => {
    // Nothing listens on either: the server names the address it could not reach.
    const person = "http://127.0.0.1:9";
    vi.stubEnv("SKILL_SOURCE", person);
    vi.stubEnv("SKILL_SOURCE_SETTING", "http://127.0.0.2:9");
    let summon: { execute: (...args: unknown[]) => Promise<unknown> } | undefined;
    const { default: adapter } = await import(new URL("../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url).href);
    adapter({
      registerTool: (tool: typeof summon) => (summon = tool),
      registerCommand: () => {},
      getCommands: () => [],
      sendUserMessage: () => {},
      on: (event: string, handler: () => unknown) => void (event === "session_shutdown" && (stop = handler)),
    });
    const outcome = await summon!.execute("1", { query: "review rust code", surface: "any", preview: true }).then(JSON.stringify, String);
    expect(outcome).toContain(`${person}/`);
  }, 60_000);
});
