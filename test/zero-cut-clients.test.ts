// #374: which zero cut the summon server reads in each program, whatever the
// environment holds. A project can put variables there (Claude Code's
// `.claude/settings.json` `env`), and so can the shell. The server prefers
// SKILL_HEAVEN_ZERO_CUTS_SETTING, so no program may let an inherited value for
// that name through. No model and no network.
// #379: `/skill-zero` and `/summon` print the cut, so the renderer must read the
// same one in every case.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planLaunch } from "../packages/claude-zero/src/launcher.js";
import { resolveDoorMcpConfig } from "../packages/claude-zero/src/mcp.js";
import { ZERO_CUT_REFUSAL, ZERO_CUT_SETTING_ENV, zeroCutFromEnv } from "../packages/skill-summon/src/zero-cut.js";
import { STORED_CUT_PLACEHOLDER, zeroCuts as printedCut } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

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

  const claudeCode = (stored: string): Env =>
    Object.fromEntries(Object.entries(declared(".mcp.json").env as Env).map(([key, value]) => [key, value.replace(STORED_CUT_PLACEHOLDER, stored)]));

  it.each([
    ["all", "all"],
    ["temporary", "temporary"],
    ["junk", "temporary"],
  ])("Claude Code, stored setting %j: %s, whatever the environment holds", (stored, expected) => {
    for (const held of environments) expect(zeroCutFromEnv({ ...held, ...claudeCode(stored) }), JSON.stringify(held)).toBe(expected);
  });

  it.each(["", " "])("Claude Code, setting stored as blank (%j): the user's variable decides, never an inherited setting", (stored) => {
    for (const held of environments) {
      expect(zeroCutFromEnv({ ...held, ...claudeCode(stored) }), JSON.stringify(held)).toBe(held.SKILL_HEAVEN_ZERO_CUTS === "all" ? "all" : "temporary");
    }
  });

  it("Grok leaves the placeholder, so only the user's variable counts", () => {
    const { env } = declared(".mcp.json");
    for (const held of environments) {
      expect(zeroCutFromEnv({ ...held, ...env }), JSON.stringify(held)).toBe(held.SKILL_HEAVEN_ZERO_CUTS === "all" ? "all" : "temporary");
    }
  });

  it("Codex passes on only the variables it is told to, and merging mcp.json's placeholder never breaks it (#374, #377)", () => {
    const codex = declared(".codex.mcp.json");
    const portableEnv = declared("mcp.json").env as Env;
    expect(codex.env_vars).not.toContain(ZERO_CUT_SETTING_ENV);
    expect(codex.env).toBeUndefined();
    // Codex merges mcp.json's unexpanded env with .codex.mcp.json's env_vars (probed 0.179.0).
    for (const held of environments) {
      const forwarded = Object.fromEntries(
        Object.entries(held).filter(([key]) => (codex.env_vars as string[]).includes(key)),
      );
      expect(zeroCutFromEnv({ ...forwarded, ...portableEnv }), JSON.stringify(held)).toBe(
        held.SKILL_HEAVEN_ZERO_CUTS === "all" ? "all" : "temporary",
      );
    }
  });

  it("Hermes expands ${SKILL_HEAVEN_ZERO_CUTS} in mcp.json so SKILL_HEAVEN_ZERO_CUTS=all is enforced (#377)", () => {
    const portableEnv = declared("mcp.json").env as Env;
    expect(portableEnv[ZERO_CUT_SETTING_ENV]).toBe("${SKILL_HEAVEN_ZERO_CUTS}");
    // Hermes starts the MCP server with only mcp.json's env (no ambient user env),
    // expanding ${SKILL_HEAVEN_ZERO_CUTS} when set and leaving "" or the placeholder otherwise.
    for (const held of environments) {
      for (const whenUnset of ["", "${SKILL_HEAVEN_ZERO_CUTS}"]) {
        const expanded = Object.fromEntries(
          Object.entries(portableEnv).map(([key, value]) => [
            key,
            value.replace(
              "${SKILL_HEAVEN_ZERO_CUTS}",
              held.SKILL_HEAVEN_ZERO_CUTS !== undefined ? held.SKILL_HEAVEN_ZERO_CUTS : whenUnset,
            ),
          ]),
        );
        expect(zeroCutFromEnv(expanded), `${JSON.stringify(held)} unset=${whenUnset}`).toBe(
          held.SKILL_HEAVEN_ZERO_CUTS === "all" ? "all" : "temporary",
        );
      }
    }
  });
});

describe("the cut that /skill-zero and /summon print", () => {
  // What Claude Code puts in the command and what it passes to the server, for one stored value.
  const settings = ["all", " ALL ", "temporary", "junk", "", " ", STORED_CUT_PLACEHOLDER, "${other}"];

  it.each(settings)("is the server's own, stored setting %j", (setting) => {
    for (const held of environments) {
      const server = zeroCutFromEnv({ ...held, SKILL_HEAVEN_ZERO_CUTS_SETTING: setting });
      expect(printedCut(held, setting), JSON.stringify(held)).toBe(server);
      // CLAUDE_PLUGIN_OPTION_* reaches hooks only; the server never reads it.
      expect(printedCut({ ...held, CLAUDE_PLUGIN_OPTION_ZERO_CUTS: "all" }, setting)).toBe(server);
    }
  });

  it.each(["all", "temporary", "junk", "", undefined])("is the server's own under claude-zero at zero, launched with %j", (launched) => {
    const plan = planLaunch({
      posture: "product-floor", sessionDir: "/s", home: "/h", projectDir: "/p", statuslineBin: "/b", doorPluginDir: PLUGIN,
      ...(launched === undefined ? {} : { zeroCuts: launched }),
    } as Parameters<typeof planLaunch>[0]);
    const { env } = resolveDoorMcpConfig({ pluginDir: PLUGIN, zeroCuts: launched }).mcpServers["skill-summon"]!;
    // Claude Code fills the command's placeholder from the session's settings file.
    const { pluginConfigs } = plan.settings as { pluginConfigs: Record<string, { options: { zero_cuts: string } }> };
    const stored = pluginConfigs["skill-heaven@inline"]!.options.zero_cuts;
    for (const held of environments) {
      expect(printedCut(held, stored), JSON.stringify(held)).toBe(zeroCutFromEnv({ ...held, ...env }));
    }
  });

  it("leaves claude-zero at native to the installed plugin's setting", () => {
    const { settings: session } = planLaunch({ posture: "native", sessionDir: "/s", home: "/h", projectDir: "/p", statuslineBin: "/b", zeroCuts: "all" } as Parameters<typeof planLaunch>[0]);
    expect(session).not.toHaveProperty("pluginConfigs");
  });
});

describe("the rule before #379", () => {
  // A blank setting used to decide, as temporary.
  const before = (env: Env) => {
    const setting = env.SKILL_HEAVEN_ZERO_CUTS_SETTING;
    const raw = setting !== undefined && !setting.includes("${") ? setting : env.SKILL_HEAVEN_ZERO_CUTS;
    return raw?.trim().toLowerCase() === "all" ? "all" : "temporary";
  };

  it("never cut where the rule now does not, and differs only for a blank setting", () => {
    for (const env of environments) {
      if (before(env) === "all") expect(zeroCutFromEnv(env), JSON.stringify(env)).toBe("all");
      if (env.SKILL_HEAVEN_ZERO_CUTS_SETTING !== "") expect(zeroCutFromEnv(env), JSON.stringify(env)).toBe(before(env));
    }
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
