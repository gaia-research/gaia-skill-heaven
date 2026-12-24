// What the Codex and Grok launchers make of the skills and plugins the program reports, once
// their own plugin copy is in the session (#375). The program is a stub that prints a report.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as codex from "../../codex-zero/src/launcher.js";
import * as grok from "../../grok-zero/src/launcher.js";
import { compile } from "../src/compile.js";
import { bundledPluginDir, mcpConfigWithCut } from "../src/door-plugin.js";
import { materialize } from "../src/exec.js";

const plugin = bundledPluginDir(import.meta.url.replace("/test/", "/src/"))!;

describe("the plugin folder beside a launcher", () => {
  it("is found from a door's own module, and is undefined when it is not there", () => {
    expect(existsSync(join(plugin, "plugin.json"))).toBe(true);
    expect(bundledPluginDir(pathToFileURL(join(tmpdir(), "nowhere/packages/codex-zero/src/launcher.ts")).href)).toBeUndefined();
  });

  it.each([["all", "all"], [" ALL ", "all"], ["temporary", "temporary"], [undefined, "temporary"], ["${x}", "temporary"]])(
    "writes the cut %j into the server's file as %j",
    (given, written) => {
      for (const file of ["mcp_config.json", "mcp.json"]) {
        const env = JSON.parse(mcpConfigWithCut(plugin, file, given)).mcpServers["skill-summon"].env;
        expect(env.SKILL_HEAVEN_ZERO_CUTS_SETTING).toBe(written);
        expect(env.SKILL_SOURCE).toBe("https://gaiaskilltree.com");
      }
    },
  );
});

describe("compile and doorPluginDir", () => {
  const build = (harness: "codex" | "grok" | "agy" | "hermes", posture: "product-floor" | "floor", isolateHome = false) => () =>
    compile({ harness, posture, skills: [], doorPluginDir: plugin, isolateHome });

  it("refuses it where the copy would land in the person's own profile", () => {
    expect(build("hermes", "product-floor")).toThrow(/no session-only route on hermes/);
    expect(build("agy", "product-floor")).toThrow(/no session-only route on agy without isolateHome/);
    expect(build("agy", "product-floor", true)).not.toThrow();
  });

  it("refuses it at the benchmark floor", () => {
    for (const harness of ["codex", "grok", "agy"] as const) expect(build(harness, "floor", true)).toThrow(/only valid with --posture product-floor/);
  });

  it("writes only inside the session dir", () => {
    for (const harness of ["codex", "grok", "agy"] as const) {
      for (const op of build(harness, "product-floor", true)().fsPlan) expect(op.kind === "write" ? op.path : op.to).toMatch(/^\$SESSION\//);
    }
  });
});

describe.skipIf(process.platform === "win32")("the session config after discovery (not on Windows: POSIX sh stubs)", () => {
  let root: string;
  let session: string;
  const saved = process.env.PATH;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "door-plugin-")));
    session = join(root, "session");
    mkdirSync(join(root, "bin"), { recursive: true });
    process.env.PATH = `${join(root, "bin")}${delimiter}${saved}`;
  });
  afterEach(() => {
    process.env.PATH = saved;
    rmSync(root, { recursive: true, force: true });
  });

  const stub = (name: string, report: object): void => {
    writeFileSync(join(root, "report.json"), `${JSON.stringify(report)}\n`);
    writeFileSync(join(root, "bin", name), `#!/bin/sh\n[ "$1" = app-server ] && cat > /dev/null\ncat "${join(root, "report.json")}"\n`);
    chmodSync(join(root, "bin", name), 0o755);
  };

  it("Codex: turns the person's skills off and keeps the plugin on, with its skills typed-only", () => {
    const plan = codex.planLaunch({ sessionDir: session, doorPluginDir: plugin });
    materialize(plan.fsPlan, session);
    const copy = join(session, "codex/plugins/cache/gaia-skill-heaven/skill-heaven/local");
    const own = join(copy, "skills/summon/SKILL.md");
    const personal = join(root, "home/.agents/skills/mine/SKILL.md");
    stub("codex", { id: 2, result: { data: [{ skills: [own, personal].map((path) => ({ path, enabled: true })) }] } });
    codex.prepareCodexSession(plan);
    const config = readFileSync(join(session, "codex/config.toml"), "utf8");
    expect(config).toBe(
      `[plugins."skill-heaven@gaia-skill-heaven"]\nenabled = true\n\n[[skills.config]]\npath = ${JSON.stringify(personal)}\nenabled = false\n`,
    );
    for (const name of ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"]) {
      expect(readFileSync(join(copy, "skills", name, "agents/openai.yaml"), "utf8")).toContain("allow_implicit_invocation: false");
    }
  });

  const grokSession = (plugins: object[], skills: string[] = []) => {
    const plan = grok.planLaunch({ sessionDir: session, doorPluginDir: plugin });
    materialize(plan.fsPlan, session);
    stub("grok", { plugins, skills: skills.map((path) => ({ name: "x", source: { path } })) });
    const problem = grok.prepareGrokSession(plan);
    return { problem, config: readFileSync(join(session, "grok/config.toml"), "utf8") };
  };
  const ours = () => ({ name: "skill-heaven", path: join(session, "grok/plugins/skill-heaven"), enabled: true });
  const ENABLED = '[plugins]\nenabled = ["skill-heaven"]';

  it("Grok: ignores the person's skills, not the plugin's, and leaves other plugins alone", () => {
    const personal = join(root, "home/.agents/skills/mine/SKILL.md");
    const own = join(session, "grok/plugins/skill-heaven/skills/summon/SKILL.md");
    const { problem, config } = grokSession([ours(), { name: "other", path: join(root, "other"), enabled: true }], [own, personal]);
    expect(problem).toBeUndefined();
    expect(config).toContain(ENABLED);
    expect(config).toContain(JSON.stringify(personal));
    expect(config).not.toContain(JSON.stringify(own));
    expect(config).not.toContain("disabled");
  });

  it("Grok: never turns on a project's own plugin of that name", () => {
    const { problem, config } = grokSession([{ name: "skill-heaven", path: join(root, "project/.grok/plugins/skill-heaven"), enabled: true }]);
    expect(problem).toMatch(/this project has its own skill-heaven plugin/);
    expect(config).not.toContain("[plugins]");
  });

  it("Grok: says so when a setting turns the plugin off", () => {
    expect(grokSession([{ ...ours(), enabled: false }]).problem).toMatch(/turns the skill-heaven plugin off/);
  });
});
