// PR4: the summon MCP server is bundled INTO the plugin
// (plugins/skill-heaven/mcp/skill-summon.mjs, committed to git) so an
// installed user needs no npx, no sibling gaia-skill-heaven checkout, and no
// external binary. This is the unit-level coverage: cheap, static checks on
// the shape of .mcp.json, plugin.json's userConfig, and the committed bundle
// itself. scripts/verify-marketplace-install.mjs (test/verify-marketplace-install.test.ts)
// carries the heavier functional proof — actually booting the bundle over
// stdio on plain node with no node_modules reachable.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_SKILL_SOURCE } from "skill-summon";
import { readHarnessSessionId } from "../packages/skill-summon/src/summon/session.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(REPO, "plugins", "skill-heaven");

describe(".mcp.json — the summon MCP server declaration", () => {
  const mcpConfig = JSON.parse(readFileSync(join(PLUGIN, ".mcp.json"), "utf-8"));

  it("declares exactly one server, skill-summon", () => {
    expect(Object.keys(mcpConfig.mcpServers)).toEqual(["skill-summon"]);
  });

  it("runs on plain node — no npx, no external binary", () => {
    expect(mcpConfig.mcpServers["skill-summon"].command).toBe("node");
  });

  it("points at the bundle committed inside the plugin, via ${CLAUDE_PLUGIN_ROOT}", () => {
    expect(mcpConfig.mcpServers["skill-summon"].args).toEqual([
      "${CLAUDE_PLUGIN_ROOT}/mcp/skill-summon.mjs",
    ]);
  });

  it("wires the Skill URL and the zero cut to their userConfig values, and nothing else", () => {
    expect(mcpConfig.mcpServers["skill-summon"].env).toEqual({
      // #123: the server enforces the stored cut itself, so no hook is needed.
      // #374, #378: each setting has its own name. Grok leaves the placeholders as they are,
      // and under the user's own names that text would replace the user's values.
      SKILL_SOURCE_SETTING: "${user_config.skill_url}",
      SKILL_HEAVEN_ZERO_CUTS_SETTING: "${user_config.zero_cuts}",
    });
  });
});

describe("plugin.json — userConfig", () => {
  const pluginJson = JSON.parse(
    readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf-8"),
  );

  it("declares exactly skill_url and zero_cuts", () => {
    expect(Object.keys(pluginJson.userConfig).sort()).toEqual(
      ["skill_url", "zero_cuts"].sort(),
    );
  });

  // Claude Code's userConfig schema (docs.claude.com/en/docs/claude-code/plugins-reference)
  // supports only type: string | number | boolean | directory | file — there
  // is no enum type. Every option here must be type "string" with `type`,
  // `title`, and `description` all present (title/description are required).
  for (const key of ["skill_url", "zero_cuts"]) {
    it(`${key} is a well-formed string option (type, title, description all present)`, () => {
      const option = pluginJson.userConfig[key];
      expect(option.type).toBe("string");
      expect(typeof option.title).toBe("string");
      expect(option.title.length).toBeGreaterThan(0);
      expect(typeof option.description).toBe("string");
      expect(option.description.length).toBeGreaterThan(0);
    });
  }

  it("skill_url defaults to the public Skill Tree website root", () => {
    expect(pluginJson.userConfig.skill_url.default).toBe(DEFAULT_SKILL_SOURCE);
  });

  it('zero_cuts defaults to "temporary"', () => {
    expect(pluginJson.userConfig.zero_cuts.default).toBe("temporary");
  });
});

describe("plugins/skill-heaven/mcp.json — the cross-harness manifest", () => {
  const generic = JSON.parse(readFileSync(join(PLUGIN, "mcp.json"), "utf-8"));

  it("declares the same single server, on node, at its own bundle", () => {
    expect(Object.keys(generic.mcpServers)).toEqual(["skill-summon"]);
    expect(generic.mcpServers["skill-summon"].type).toBe("stdio");
    expect(generic.mcpServers["skill-summon"].command).toBe("node");
    expect(generic.mcpServers["skill-summon"].args).toEqual(["${PLUGIN_ROOT}/mcp/skill-summon.mjs"]);
  });

  // Codex merges this file into its own `.codex.mcp.json`, and the Pi adapter puts it over the
  // user's environment: an address here would win over SKILL_SOURCE in both (#378). The server
  // has the same default itself.
  // The two entries it sets are:
  // - empty CLAUDE_CODE_SESSION_ID so a client started from a Claude Code shell never takes over its session (#414);
  // - SKILL_HEAVEN_ZERO_CUTS_SETTING="${SKILL_HEAVEN_ZERO_CUTS}" so Hermes honours SKILL_HEAVEN_ZERO_CUTS=all (#377),
  //   while clients that leave the placeholder literal (Codex, Pi) ignore it in favour of SKILL_HEAVEN_ZERO_CUTS.
  it("sets no address, clears any outer conversation id, and forwards only the narrow zero-cut placeholder", () => {
    expect(generic.mcpServers["skill-summon"].env).toEqual({
      CLAUDE_CODE_SESSION_ID: "",
      SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}",
    });
    expect(readHarnessSessionId({ CLAUDE_CODE_SESSION_ID: "another-conversation", ...generic.mcpServers["skill-summon"].env })).toBeUndefined();
  });
});

describe("plugins/skill-heaven/mcp/skill-summon.mjs — the committed bundle", () => {
  const bundlePath = join(PLUGIN, "mcp", "skill-summon.mjs");
  const bundle = existsSync(bundlePath) ? readFileSync(bundlePath, "utf-8") : "";

  it("exists and is non-trivial (esbuild actually bundled something in)", () => {
    expect(existsSync(bundlePath)).toBe(true);
    expect(bundle.length).toBeGreaterThan(100_000); // @modelcontextprotocol/sdk + zod inlined
  });

  it("carries the generated-file header naming its source and rebuild command", () => {
    expect(bundle).toContain("packages/skill-summon/src/bin/skill-summon-mcp.ts");
    expect(bundle).toContain("npm run build:mcp");
  });

  it("has no live require( of a bare package name — zero runtime deps by construction", () => {
    // Strip string/template literal CONTENTS first. @modelcontextprotocol/sdk
    // pulls in ajv, whose runtime code-generator embeds strings like
    // `require("ajv/dist/runtime/uri").default` as inert source-code text (it
    // builds validator functions via `new Function`, not real requires) — a
    // naive scan over the raw bundle text flags those as false positives.
    // Stripping quoted/backtick literal contents before scanning removes them
    // without needing a real JS parser.
    const stripped = bundle
      .replace(/`(?:[^`\\]|\\.)*`/g, "``")
      .replace(/"(?:[^"\\]|\\.)*"/g, '""')
      .replace(/'(?:[^'\\]|\\.)*'/g, "''");
    const bareRequire = /\brequire\(\s*["'][a-zA-Z@][^"']*["']/;
    const match = stripped.match(bareRequire);
    expect(match, `found what looks like a live require() of a bare package: ${match?.[0]}`).toBeNull();
  });

  it("ships hardened URI-template marker handling", () => {
    // SDK 1.32.0 is pinned for this lane. The build boundary hardens its two
    // uncontrolled-marker removals without editing node_modules or the output
    // by hand; this regression keeps the committed artifact honest.
    expect(bundle).not.toMatch(/name\.replace\(["']\*["'],\s*["']["']\)/);
    expect(bundle).toMatch(/name\.replaceAll\(["']\*["'],\s*["']["']\)/);
  });

  it("has no relative import reaching outside the bundle (e.g. back into packages/)", () => {
    // A path traversal like `../../../packages/skill-summon/...` surviving
    // into the output would mean esbuild left something unbundled instead of
    // inlining it — this is the same "no runtime deps by construction" claim
    // from a different angle.
    expect(bundle).not.toMatch(/from\s+["']\.\.\/\.\.\//);
  });
});
