// #374: which zero cut the summon server reads in each program, whatever the
// environment holds. A project can put variables there (Claude Code's
// `.claude/settings.json` `env`), and so can the shell. The server prefers
// SKILL_HEAVEN_ZERO_CUTS_SETTING, so no program may let an inherited value for
// that name through. No model and no network.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDoorMcpConfig } from "../packages/claude-zero/src/mcp.js";
import { ZERO_CUT_REFUSAL, ZERO_CUT_SETTING_ENV, zeroCutFromEnv } from "../packages/skill-summon/src/zero-cut.js";

// Pi supplies typebox when it loads the adapter.
vi.mock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) }));

const PLUGIN = fileURLToPath(new URL("../plugins/skill-heaven", import.meta.url));
const declared = (file: string) => JSON.parse(readFileSync(join(PLUGIN, file), "utf8")).mcpServers["skill-summon"];

type Env = Record<string, string>;
const HELD = [undefined, "", "all", "temporary", "junk", "${x}"];
const environment = (variable?: string, setting?: string): Env => ({
  ...(variable === undefined ? {} : { SKILL_HEAVEN_ZERO_CUTS: variable }),
  ...(setting === undefined ? {} : { SKILL_HEAVEN_ZERO_CUTS_SETTING: setting }),
});
const environments = HELD.flatMap((variable) => HELD.map((setting) => environment(variable, setting)));

describe("the zero cut each program's summon server reads", () => {
  it.each([
    ["all", "all"],
    ["temporary", "temporary"],
    ["junk", "temporary"],
    ["", "temporary"],
    [undefined, "temporary"],
  ])("claude-zero at zero, launched with %j: %s, whatever the session's environment holds", (launched, expected) => {
    const { env } = resolveDoorMcpConfig({ pluginDir: PLUGIN, zeroCuts: launched }).mcpServers["skill-summon"]!;
    // Claude Code starts the server with its own environment, then the declared one on top.
    for (const held of environments) expect(zeroCutFromEnv({ ...held, ...env }), JSON.stringify(held)).toBe(expected);
  });

  it.each([
    ["all", "all"],
    ["temporary", "temporary"],
    ["", "temporary"],
  ])("Claude Code, stored setting %j: %s, whatever the environment holds", (stored, expected) => {
    const env = Object.fromEntries(
      Object.entries(declared(".mcp.json").env as Env).map(([key, value]) => [key, value.replace("${user_config.zero_cuts}", stored)]),
    );
    for (const held of environments) expect(zeroCutFromEnv({ ...held, ...env }), JSON.stringify(held)).toBe(expected);
  });

  it("Grok leaves the placeholder, so only the user's variable counts", () => {
    const { env } = declared(".mcp.json");
    for (const held of environments) {
      expect(zeroCutFromEnv({ ...held, ...env }), JSON.stringify(held)).toBe(held.SKILL_HEAVEN_ZERO_CUTS === "all" ? "all" : "temporary");
    }
  });

  it("Codex passes on only the variables it is told to, and the setting is not one", () => {
    expect(declared(".codex.mcp.json").env_vars).not.toContain(ZERO_CUT_SETTING_ENV);
    expect(declared(".codex.mcp.json").env).toBeUndefined();
  });
});

describe("the Pi adapter and the real summon bundle", () => {
  let stop: (() => unknown) | undefined;
  afterEach(async () => {
    vi.unstubAllEnvs();
    await stop?.();
  });

  it("an inherited setting does not override the user's SKILL_HEAVEN_ZERO_CUTS=all", async () => {
    vi.stubEnv("SKILL_HEAVEN_ZERO_CUTS", "all");
    vi.stubEnv("SKILL_HEAVEN_ZERO_CUTS_SETTING", "temporary");
    let summon: { execute: (...args: unknown[]) => Promise<unknown> } | undefined;
    const { default: adapter } = await import(new URL("../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url).href);
    adapter({
      registerTool: (tool: typeof summon) => (summon = tool),
      registerCommand: () => {},
      getCommands: () => [],
      sendUserMessage: () => {},
      on: (event: string, handler: () => unknown) => void (event === "session_shutdown" && (stop = handler)),
    });
    expect(stop).toBeDefined();
    const outcome = await summon!.execute("1", { query: "rust review", preview: true }).then(JSON.stringify, String);
    expect(outcome).toContain(ZERO_CUT_REFUSAL);
  }, 60_000);
});
