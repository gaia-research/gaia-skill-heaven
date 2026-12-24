// #378: which address the summon server reads in each program. The address decides
// where skills come from, so SKILL_SOURCE counts only where no project can set it
// (plugins/skill-heaven/PROBE.md has the runs). No model and no network.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDoorMcpConfig } from "../packages/claude-zero/src/mcp.js";
import { DEFAULT_SKILL_SOURCE, resolveSkillSource, sourceNote } from "../packages/skill-summon/src/data/configured-source.js";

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
