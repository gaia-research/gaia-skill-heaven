// What the Codex and Grok launchers make of the skills and plugins the program reports, once
// their own plugin copy is in the session (#375). The program is a stub that prints a report.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
        // The rest is as shipped: mcp.json sets no address, and the server's own default is the same one.
        const address = file === "mcp.json" ? {} : { SKILL_SOURCE_SETTING: "https://gaiaskilltree.com" };
        expect(env).toEqual({ ...address, CLAUDE_CODE_SESSION_ID: "", SKILL_HEAVEN_ZERO_CUTS_SETTING: written });
      }
    },
  );
});

describe("placeholders in a plan's paths", () => {
  it("count only as the first part, so a folder may be called $HOME or $SESSION", () => {
    const root = mkdtempSync(join(tmpdir(), "door-plugin-"));
    try {
      const from = join(root, "a $HOME b", "$SESSION");
      mkdirSync(from, { recursive: true });
      writeFileSync(join(from, "file"), "x");
      const session = join(root, "$HOME", "session");
      materialize(
        [
          { kind: "copyDir", from, to: "$SESSION/copy" },
          { kind: "copyFileIfExists", from: join(from, "file"), to: join(session, "one") },
          { kind: "write", path: "$SESSION/two", contents: "$HOME" },
        ],
        session,
      );
      expect(readFileSync(join(session, "copy/file"), "utf8")).toBe("x");
      expect(readFileSync(join(session, "one"), "utf8")).toBe("x");
      expect(readFileSync(join(session, "two"), "utf8")).toBe("$HOME");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("compile and doorPluginDir", () => {
  const build = (harness: "codex" | "grok" | "agy" | "hermes", posture: "product-floor" | "floor", isolateHome = false) => () =>
    compile({ harness, posture, skills: [], doorPluginDir: plugin, doorPluginSource: "some-name", isolateHome });

  it("refuses it where the copy would land in the person's own profile", () => {
    expect(build("hermes", "product-floor")).toThrow(/no session-only route on hermes/);
    expect(build("agy", "product-floor")).toThrow(/no session-only route on agy without isolateHome/);
    expect(build("agy", "product-floor", true)).not.toThrow();
  });

  it("needs a source name on codex", () => {
    expect(() => compile({ harness: "codex", posture: "product-floor", skills: [], doorPluginDir: plugin })).toThrow(/needs doorPluginSource/);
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

describe("the session config after discovery", { timeout: 30_000 }, () => {
  let root: string;
  let session: string;
  const saved = process.env.PATH;

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "door-plugin-")));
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
    if (process.platform === "win32") {
      // As npm installs a CLI there: a `.cmd` file that starts a script with node.
      const script = `import { readFileSync } from "node:fs";
if (process.argv[2] === "app-server") for await (const _ of process.stdin) break;
process.stdout.write(readFileSync(${JSON.stringify(join(root, "report.json"))}));
`;
      writeFileSync(join(root, "bin", `${name}.mjs`), script);
      writeFileSync(join(root, "bin", `${name}.cmd`), `@ECHO off\r\nnode "%~dp0\\${name}.mjs" %*\r\n`);
      return;
    }
    writeFileSync(join(root, "bin", name), `#!/bin/sh\n[ "$1" = app-server ] && read -r line\ncat "${join(root, "report.json")}"\n`);
    chmodSync(join(root, "bin", name), 0o755);
  };

  it("Codex: turns the person's skills off and keeps the plugin on, with its skills typed-only", async () => {
    const plan = codex.planLaunch({ sessionDir: session, doorPluginDir: plugin });
    materialize(plan.fsPlan, session);
    const [source] = readdirSync(join(session, "codex/plugins/cache"));
    const copy = join(session, "codex/plugins/cache", source!, "skill-heaven/local");
    const own = join(copy, "skills/summon/SKILL.md");
    const personal = join(root, "home/.agents/skills/mine/SKILL.md");
    stub("codex", { id: 2, result: { data: [{ skills: [own, personal].map((path) => ({ path, enabled: true })) }] } });
    await codex.prepareCodexSession(plan);
    const config = readFileSync(join(session, "codex/config.toml"), "utf8");
    expect(config).toBe(
      `[plugins."skill-heaven@${source}"]\nenabled = true\n\n[[skills.config]]\npath = ${JSON.stringify(personal)}\nenabled = false\n`,
    );
    for (const name of ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"]) {
      expect(readFileSync(join(copy, "skills", name, "agents/openai.yaml"), "utf8")).toContain("allow_implicit_invocation: false");
    }
  });

  // Codex lets a trusted project's marketplace replace an installed plugin whose source has the
  // same name, on `/plugins` and then `/new` (0.179.0). So the name must be one nobody can know.
  it("Codex: files the plugin under a name that is new in each session", () => {
    const names = [1, 2].map((n) => {
      const plan = codex.planLaunch({ sessionDir: join(root, `s${n}`), doorPluginDir: plugin });
      materialize(plan.fsPlan, join(root, `s${n}`));
      return readdirSync(join(root, `s${n}`, "codex/plugins/cache")).join();
    });
    for (const name of names) expect(name).toMatch(/^skill-heaven-[0-9a-f]{32}$/);
    expect(names[0]).not.toBe(names[1]);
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
