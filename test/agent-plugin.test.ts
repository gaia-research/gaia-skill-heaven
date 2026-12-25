import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildPiSkills } from "../scripts/build-pi-skills.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(REPO, "plugins", "skill-heaven");
const PLUGIN_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
const MCP_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json";
const SURFACES = ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"] as const;

function json(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

describe("Agent Plugins 1.0.0 package", () => {
  const manifest = json(join(PLUGIN, "plugin.json"));
  const mcp = json(join(PLUGIN, "mcp.json"));

  it("ships the closed portable manifest at the plugin root", () => {
    expect(manifest.$schema).toBe(PLUGIN_SCHEMA);
    expect(manifest.name).toBe("skill-heaven");
    expect(Object.keys(manifest).sort()).toEqual(
      [
        "$schema",
        "author",
        "description",
        "extensions",
        "homepage",
        "keywords",
        "license",
        "name",
        "repository",
        "version",
      ].sort(),
    );
    expect(manifest).not.toHaveProperty("displayName");
    expect(manifest).not.toHaveProperty("userConfig");
  });

  it("ships the portable MCP declaration with matching schema version", () => {
    expect(mcp.$schema).toBe(MCP_SCHEMA);
    expect(Object.keys(mcp).sort()).toEqual(["$schema", "mcpServers"].sort());
    const servers = mcp.mcpServers as Record<string, Record<string, unknown>>;
    expect(Object.keys(servers)).toEqual(["skill-summon"]);
    expect(servers["skill-summon"]).toMatchObject({
      type: "stdio",
      command: "node",
      args: ["${PLUGIN_ROOT}/mcp/skill-summon.mjs"],
    });
    expect(existsSync(join(PLUGIN, "mcp", "skill-summon.mjs"))).toBe(true);
  });

  it.each(SURFACES)("discovers the immediate portable skill %s", (surface) => {
    const path = join(PLUGIN, "skills", surface, "SKILL.md");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf8");
    expect(source).toMatch(new RegExp(`^---\\nname: ${surface}\\n`));
    expect(source).toMatch(/\ndescription: .+\ndisable-model-invocation: true\n---\n/);
  });

  // Pi 1.0.4 parses frontmatter as strict YAML and silently drops a skill whose
  // frontmatter does not parse: an unquoted `description: a: b` left
  // /skill:skill-zero unregistered there while Claude's lenient reader loaded it.
  it.each(SURFACES)("keeps strict-YAML frontmatter for %s (skill and command)", (surface) => {
    for (const path of [join(PLUGIN, "skills", surface, "SKILL.md"), join(PLUGIN, "commands", `${surface}.md`)]) {
      const frontmatter = readFileSync(path, "utf8").split("\n---\n")[0].replace(/^---\n/, "");
      for (const line of frontmatter.split("\n")) {
        const value = /^[\w-]+: (.*)$/.exec(line)?.[1];
        if (value === undefined || /^"(?:[^"\\]|\\.)*"$|^'(?:[^']|'')*'$/.test(value)) continue;
        // a plain scalar: no `: ` or ` #` inside, no indicator first, no trailing colon
        expect(value, `${path}: ${line}`).not.toMatch(/: | #|:$|^[\[\]{}>|*&!%@`'"#,?-]/);
      }
    }
  });

  // Grok refuses a typed command whose skill says `user-invocable: false`, even
  // with commands/<x>.md beside it (#366). Claude Code needed the key against
  // doubled menu rows; 2.1.352 and later list each surface once without it.
  it.each(SURFACES)("leaves %s typeable on Grok, and shipped as a Claude command", (surface) => {
    expect(existsSync(join(PLUGIN, "commands", `${surface}.md`))).toBe(true);
    const source = readFileSync(join(PLUGIN, "skills", surface, "SKILL.md"), "utf8");
    expect(source).not.toMatch(/user-invocable/);
  });

  it("keeps Codex compatibility thin and rooted in the same bundled server", () => {
    const codexManifest = json(join(PLUGIN, ".codex-plugin", "plugin.json"));
    expect(codexManifest.name).toBe("skill-heaven");
    expect(codexManifest.skills).toBe("./skills/");
    expect(codexManifest.mcpServers).toBe("./.codex.mcp.json");

    const codexMcp = json(join(PLUGIN, ".codex.mcp.json"));
    const servers = codexMcp.mcpServers as Record<string, Record<string, unknown>>;
    expect(servers["skill-summon"]).toMatchObject({
      command: "node",
      args: ["./mcp/skill-summon.mjs"],
      cwd: ".",
      // Codex passes a plugin's server only the variables named here (#374, #378).
      env_vars: ["SKILL_SOURCE", "TREE_URL", "TREE_NAMED_URL", "SKILL_HEAVEN_ZERO_CUTS"],
    });
  });

  // Antigravity 1.3.1 reads plugin MCP servers only from `mcp_config.json`;
  // without it `agy plugin validate` reports `mcpServers: skipped (not found)`
  // and /skill-heaven:summon has no tool. It expands ${PLUGIN_ROOT} itself.
  // No summon was ever run there (it needs a login), so nobody knows whether a project can set
  // a variable for the server. The address stays fixed, under the name the server reads first (#378).
  it("keeps Antigravity's MCP shim the portable server with a fixed address", () => {
    const agyMcp = json(join(PLUGIN, "mcp_config.json"));
    expect(Object.keys(agyMcp)).toEqual(["mcpServers"]);
    const servers = agyMcp.mcpServers as Record<string, Record<string, unknown>>;
    expect(Object.keys(servers)).toEqual(["skill-summon"]);
    const { type: _type, ...portable } = (mcp.mcpServers as Record<string, Record<string, unknown>>)["skill-summon"];
    expect(servers["skill-summon"]).toEqual({ ...portable, env: { SKILL_SOURCE_SETTING: "https://gaiaskilltree.com", CLAUDE_CODE_SESSION_ID: "" } });
  });

  it("keeps Pi compatibility namespaced and pointed at the portable components", () => {
    const extensions = manifest.extensions as Record<string, Record<string, unknown>>;
    expect(extensions["dev.skill-heaven.pi"]).toEqual({
      packageManifest: "./package.json",
      extension: "./dev.skill-heaven.pi/skill-heaven.ts",
      minimumClientVersion: "0.84.2",
    });

    const packageJson = json(join(PLUGIN, "package.json"));
    const pi = packageJson.pi as Record<string, string[]>;
    expect(pi.extensions).toEqual(["./dev.skill-heaven.pi/skill-heaven.ts"]);
    expect(pi.skills).toEqual(["./dev.skill-heaven.pi/skills"]);
    expect(Object.keys(pi).sort()).toEqual(["extensions", "skills"]);

    const adapter = readFileSync(join(PLUGIN, "dev.skill-heaven.pi", "skill-heaven.ts"), "utf8");
    expect(adapter).toContain('name: "summon"');
    expect(adapter).toContain('join(PLUGIN_ROOT, "mcp.json")');
    const aliases = adapter.match(/const commandAliases = \[([\s\S]*?)\] as const;/)![1];
    const targets = [...aliases.matchAll(/\["([^"]+)", "([^"]+)"/g)].map(match => [match[1], match[2]]);
    expect(targets).toEqual(SURFACES.map(surface => [surface, `skill-heaven-runtime-${surface}`]));
    expect(adapter).not.toContain('/skill:summon');
    expect(adapter).not.toMatch(/setStatus|setWidget|registerCommand\("(?:heaven|lens)"/);
    const consolePackage = json(join(REPO, "plugins", "skill-heaven-console-pi", "package.json"));
    expect((consolePackage.pi as Record<string, unknown>).extensions).toEqual(["./extensions/console.mjs"]);
  });

  it.each(SURFACES)("ships a generated Pi-only metadata name with byte-identical semantics for %s", (surface) => {
    const canonical = readFileSync(join(PLUGIN, "skills", surface, "SKILL.md"), "utf8");
    const copy = readFileSync(join(PLUGIN, "dev.skill-heaven.pi", "skills", surface, "SKILL.md"), "utf8");
    expect(copy).toBe(canonical.replace(`---\nname: ${surface}\n`, `---\nname: skill-heaven-runtime-${surface}\n`));
    expect(copy.split("\n---\n").slice(1).join("\n---\n")).toBe(canonical.split("\n---\n").slice(1).join("\n---\n"));
    expect(copy).toContain("\ndisable-model-invocation: true\n---\n");
    expect(readdirSync(join(PLUGIN, "dev.skill-heaven.pi", "skills", surface))).toEqual(["SKILL.md"]);
  });

  it("checks the committed Pi resources via the public builder without native clients", () => {
    expect(readdirSync(join(PLUGIN, "dev.skill-heaven.pi", "skills")).sort()).toEqual([...SURFACES].sort());
    const run = spawnSync(process.execPath, [join(REPO, "scripts", "build-pi-skills.mjs"), "--check"], { cwd: tmpdir(), encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
  });

  it("rebuilds deterministic Pi resources and fails closed on missing, stale or extra output", () => {
    const root = mkdtempSync(join(tmpdir(), "sh-pi-generated-skills-"));
    try {
      cpSync(join(PLUGIN, "skills"), join(root, "skills"), { recursive: true });
      const canonical = join(root, "skills", "summon", "SKILL.md");
      const original = readFileSync(canonical, "utf8");
      const generated = join(root, "dev.skill-heaven.pi", "skills", "summon", "SKILL.md");
      expect(() => buildPiSkills({ pluginRoot: root, check: true })).toThrow(/drift/);
      buildPiSkills({ pluginRoot: root });
      buildPiSkills({ pluginRoot: root, check: true });
      const first = readFileSync(generated, "utf8");
      buildPiSkills({ pluginRoot: root });
      expect(readFileSync(generated, "utf8")).toBe(first);
      writeFileSync(generated, first + "\nmanual drift\n");
      expect(() => buildPiSkills({ pluginRoot: root, check: true })).toThrow(/drift/);
      expect(readFileSync(generated, "utf8")).toContain("manual drift"); // --check never repairs
      buildPiSkills({ pluginRoot: root });
      mkdirSync(join(root, "dev.skill-heaven.pi", "skills", "unowned-extra"));
      expect(() => buildPiSkills({ pluginRoot: root, check: true })).toThrow(/drift/);
      buildPiSkills({ pluginRoot: root });
      writeFileSync(canonical, original + "\ncanonical update\n");
      expect(() => buildPiSkills({ pluginRoot: root, check: true })).toThrow(/drift/);
      buildPiSkills({ pluginRoot: root });
      expect(readFileSync(generated, "utf8")).toContain("canonical update");
      buildPiSkills({ pluginRoot: root, check: true });
      expect(readFileSync(canonical, "utf8")).toBe(original + "\ncanonical update\n");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
