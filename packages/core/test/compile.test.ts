import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import {
  compile,
  floorOf,
  DEFAULT_CLAUDE_MECHANISM,
  DOOR_MCP_BUNDLE_RELATIVE,
  DOOR_MCP_CONFIG_PATH,
  DOOR_MCP_SERVER_NAME,
  FLOOR_EVIDENCE,
  POSTURES,
} from "../src/compile.js";
import { parseArgs } from "../src/cli.js";
import { assembleRecord } from "../src/record.js";
import { validateRecord } from "../src/vendor/ledger-record.js";
import type { ResolvedSkill } from "../src/skills.js";

const fakeSkill: ResolvedSkill = {
  id: "impeccable",
  dir: "/skills/impeccable",
  skillMdPath: "/skills/impeccable/SKILL.md",
  listingLine: "- impeccable: polish UI",
  standingTokens: 6,
  invocationTokens: 100,
  contentSha256: "a".repeat(64),
};

describe("claude mappings", () => {
  it("floor = suppression + zero-server + project setting-sources + bundled-skills knob, empty fsPlan (T9b)", () => {
    const r = compile({ posture: "floor", harness: "claude", skills: [] });
    expect(r.argv).toEqual([
      "--disable-slash-commands",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--setting-sources",
      "project",
    ]);
    expect(r.fsPlan).toEqual([]);
    expect(r.env).toEqual({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" });
    expect(r.execSupport).toBe("exec");
  });

  it("native = literally nothing (P3)", () => {
    const r = compile({ posture: "native", harness: "claude", skills: [] });
    expect(r.argv).toEqual([]);
    expect(r.env).toEqual({});
    expect(r.fsPlan).toEqual([]);
  });

  it("curated plugin-dir = empty setting-sources allowlist + --plugin-dir + bundled-skills knob + manifest + skill copies (KC4 clean room, T6 negative)", () => {
    const r = compile({ posture: "curated", harness: "claude", mechanism: "plugin-dir", skills: [fakeSkill] });
    // T6 (2.1.215): --disable-slash-commands eats plugin skills — must NOT be present
    expect(r.argv).not.toContain("--disable-slash-commands");
    // KC4 (2026-07-30): --setting-sources is an ALLOWLIST. Naming "project"
    // explicitly KEEPS project-scope skills live — that was the measured
    // residual. The flag must still be passed, with an EMPTY value — that is
    // structurally different from omitting the flag (which restores the full
    // bundled listing).
    const settingSourcesIdx = r.argv.indexOf("--setting-sources");
    expect(settingSourcesIdx).toBeGreaterThanOrEqual(0);
    expect(r.argv[settingSourcesIdx + 1]).toBe("");
    expect(r.argv).not.toContain("project");
    expect(r.argv).toContain("--strict-mcp-config");
    expect(r.argv).toContain("--plugin-dir");
    // --plugin-dir is a flag, not a setting source, so the curated set still
    // mounts under the empty allowlist.
    expect(r.argv).toContain("$SESSION/heaven-set");
    expect(r.env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS).toBe("1");
    expect(r.fsPlan[0]).toMatchObject({ kind: "write", path: "$SESSION/heaven-set/.claude-plugin/plugin.json" });
    expect(r.fsPlan[1]).toMatchObject({ kind: "copyDir", to: "$SESSION/heaven-set/skills/impeccable" });
  });

  it("curated config-dir = env scoping, NO suppression flag, credential copy", () => {
    const r = compile({ posture: "curated", harness: "claude", mechanism: "config-dir", skills: [fakeSkill] });
    expect(r.argv).not.toContain("--disable-slash-commands");
    expect(r.env.CLAUDE_CONFIG_DIR).toBe("$SESSION/config");
    expect(r.fsPlan.some((op) => op.kind === "copyFileIfExists")).toBe(true);
  });

  it("default mechanism is frozen by the T6 spike", () => {
    const r = compile({ posture: "curated", harness: "claude", skills: [fakeSkill] });
    const usesPluginDir = r.argv.includes("--plugin-dir");
    expect(usesPluginDir).toBe(DEFAULT_CLAUDE_MECHANISM === "plugin-dir");
  });

  it("headless tail: -p, model, effort, json", () => {
    const r = compile({ posture: "floor", harness: "claude", skills: [], prompt: "Q", model: "haiku", effort: "low", jsonOutput: true });
    expect(r.argv.join(" ")).toContain("--model haiku");
    expect(r.argv.join(" ")).toContain("--effort low");
    expect(r.argv.join(" ")).toContain("-p Q --output-format json");
  });
});

// Issue #143: the door's OWN bundled summon server. `--strict-mcp-config` is
// an ALLOWLIST, so it suppresses plugin-declared MCP exactly as thoroughly as
// ambient MCP — measured on claude 2.1.288 the pre-fix product-floor route
// yielded `mcp_servers: []` and no summon tool at all
// (packages/claude-zero/PROBE.md). The door therefore hands core a RESOLVED
// one-server declaration and core routes it through the SAME strict allowlist.
describe("door MCP admission (#143)", () => {
  const doorMcpConfig = {
    mcpServers: {
      "skill-summon": {
        type: "stdio" as const,
        command: "node",
        args: ["/opt/door/mcp/skill-summon.mjs"],
        env: { SKILL_SOURCE_SETTING: "https://gaiaskilltree.com" },
      },
    },
  };
  const withDoor = (extra: Record<string, unknown> = {}) =>
    compile({ posture: "product-floor", harness: "claude", skills: [], doorPluginDir: "/opt/door", ...extra });

  it("keeps strict MCP + the empty setting-sources allowlist and points the ONE --mcp-config at the session file", () => {
    const r = withDoor({ doorMcpConfig });
    // Isolation is unchanged. Only the allowlist CONTENT changed.
    expect(r.argv).toContain("--strict-mcp-config");
    expect(r.argv).toContain("--setting-sources");
    expect(r.argv[r.argv.indexOf("--setting-sources") + 1]).toBe("");
    expect(r.argv).not.toContain("--disable-slash-commands");
    // exactly one --mcp-config, and it names the session-local file
    expect(r.argv.filter((a) => a === "--mcp-config")).toHaveLength(1);
    expect(r.argv[r.argv.indexOf("--mcp-config") + 1]).toBe(DOOR_MCP_CONFIG_PATH);
    expect(r.argv).not.toContain('{"mcpServers":{}}');
    // the door is still mounted
    expect(r.argv.slice(-2)).toEqual(["--plugin-dir", "/opt/door"]);
    expect(r.env).toEqual({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" });
  });

  it("writes ONE session-local config containing only skill-summon, on node, with the supplied absolute argv and a concrete source", () => {
    const r = withDoor({ doorMcpConfig });
    expect(r.fsPlan).toHaveLength(1);
    const op = r.fsPlan[0];
    expect(op).toMatchObject({ kind: "write", path: DOOR_MCP_CONFIG_PATH });
    if (op.kind !== "write") throw new Error("expected a write op");
    const parsed = JSON.parse(op.contents) as typeof doorMcpConfig;
    expect(Object.keys(parsed.mcpServers)).toEqual([DOOR_MCP_SERVER_NAME]);
    const server = parsed.mcpServers[DOOR_MCP_SERVER_NAME];
    expect(server.type).toBe("stdio");
    expect(server.command).toBe("node");
    expect(server.args).toEqual(["/opt/door/mcp/skill-summon.mjs"]);
    expect(server.env).toEqual({ SKILL_SOURCE_SETTING: "https://gaiaskilltree.com" });
    // Nothing in the file can need session substitution — only its PATH does.
    expect(op.contents).not.toContain("$SESSION");
    expect(op.contents).not.toMatch(/\$\{/);
  });

  it("discloses the admission, and never presents F7's historical token numbers as pricing for it", () => {
    const notes = withDoor({ doorMcpConfig }).notes.join(" ");
    expect(notes).toContain(DOOR_MCP_SERVER_NAME);
    expect(notes).toMatch(/ALLOWLIST/i);
    expect(notes).toMatch(/HISTORICAL|does not price the MCP-enabled route/i);
    // The F7 arithmetic is still carried as history — it is not deleted, and it
    // is still labelled with the version/date it was measured on.
    expect(notes).toContain(FLOOR_EVIDENCE.harness.version);
    expect(notes).toContain(FLOOR_EVIDENCE.probedAt);
  });

  it("without a declaration keeps the exact pre-#143 route and says the summon server is NOT admitted", () => {
    const r = compile({ posture: "product-floor", harness: "claude", skills: [], doorPluginDir: "/opt/door" });
    expect(r.argv).toEqual([
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--setting-sources",
      "",
      "--plugin-dir",
      "/opt/door",
    ]);
    expect(r.fsPlan).toEqual([]);
    const notes = r.notes.join(" ");
    expect(notes).toMatch(/no server was admitted/i);
    expect(notes).toContain(DOOR_MCP_SERVER_NAME);
  });

  it("rejects malformed, extra-server, and unresolved-placeholder declarations instead of falling back to zero servers", () => {
    const bad: Array<[string, unknown, RegExp]> = [
      ["no servers", { mcpServers: {} }, /exactly one server/],
      [
        "an extra server",
        {
          mcpServers: {
            "skill-summon": doorMcpConfig.mcpServers["skill-summon"],
            "ambient-thing": { type: "stdio", command: "node", args: ["/tmp/other.mjs"] },
          },
        },
        /exactly one server/,
      ],
      ["a renamed server", { mcpServers: { summon: doorMcpConfig.mcpServers["skill-summon"] } }, /exactly one server/],
      [
        "an unresolved placeholder in argv",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["${CLAUDE_PLUGIN_ROOT}/mcp/skill-summon.mjs"],
            },
          },
        },
        /unresolved/,
      ],
      [
        "an unresolved placeholder in env",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["/opt/door/mcp/skill-summon.mjs"],
              env: { SKILL_SOURCE_SETTING: "${user_config.skill_url}" },
            },
          },
        },
        /unresolved/,
      ],
      [
        "a relative bundle path",
        {
          mcpServers: {
            "skill-summon": { type: "stdio", command: "node", args: ["mcp/skill-summon.mjs"] },
          },
        },
        /ABSOLUTE/,
      ],
      [
        "npx instead of node",
        { mcpServers: { "skill-summon": { type: "stdio", command: "npx", args: ["/opt/door/mcp/skill-summon.mjs"] } } },
        /plain node/,
      ],
      [
        "a non-stdio server",
        { mcpServers: { "skill-summon": { type: "http", command: "node", args: ["/opt/door/mcp/skill-summon.mjs"] } } },
        /stdio/,
      ],
      [
        "a non-string env value",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["/opt/door/mcp/skill-summon.mjs"],
              env: { SKILL_SOURCE_SETTING: 42 },
            },
          },
        },
        /must be a string/,
      ],
      [
        "an env key that would change how node itself starts",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["/opt/door/mcp/skill-summon.mjs"],
              env: { SKILL_SOURCE_SETTING: "https://gaiaskilltree.com", NODE_OPTIONS: "--require /tmp/evil.js" },
            },
          },
        },
        /may carry only SKILL_SOURCE_SETTING/,
      ],
      [
        "a zero cut outside all | temporary (#123)",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["/opt/door/mcp/skill-summon.mjs"],
              env: { SKILL_SOURCE_SETTING: "https://gaiaskilltree.com", SKILL_HEAVEN_ZERO_CUTS_SETTING: "--require /tmp/evil.js" },
            },
          },
        },
        /must be one of temporary, all/,
      ],
      [
        "extra argv passed to the admitted bundle",
        {
          mcpServers: {
            "skill-summon": {
              type: "stdio",
              command: "node",
              args: ["/opt/door/mcp/skill-summon.mjs", "--stdio"],
            },
          },
        },
        /exactly one entry/,
      ],
      [
        "some OTHER absolute program admitted under the door's name",
        {
          mcpServers: {
            "skill-summon": { type: "stdio", command: "node", args: ["/tmp/somebody-elses.mjs"] },
          },
        },
        /must admit the mounted door plugin's own bundle/,
      ],
      [
        "the right bundle at a path OUTSIDE the mounted door",
        {
          mcpServers: {
            "skill-summon": { type: "stdio", command: "node", args: ["/elsewhere/mcp/skill-summon.mjs"] },
          },
        },
        /must admit the mounted door plugin's own bundle/,
      ],
      ["a missing mcpServers map", {}, /mcpServers map/],
    ];
    for (const [label, config, message] of bad) {
      expect(() => withDoor({ doorMcpConfig: config }), label).toThrow(message);
    }
  });

  it("admits the door server on claude product-floor ONLY — never on another harness, posture, or without the mount", () => {
    const otherHarnesses = ["pi", "codex", "hermes", "grok", "agy"] as const;
    for (const harness of otherHarnesses) {
      expect(
        () =>
          compile({
            posture: "product-floor",
            harness,
            skills: [],
            doorPluginDir: "/opt/door",
            doorMcpConfig,
          }),
        harness,
      ).toThrow(/only valid with harness claude/);
    }
    // cursor is refused too, and with the SPECIFIC reason: the admission route
    // itself is claude's, so it is refused before the unprobed-cell check.
    expect(() =>
      compile({ posture: "product-floor", harness: "cursor", skills: [], doorMcpConfig }),
    ).toThrow(/only valid with harness claude/);

    for (const posture of ["floor", "native"] as const) {
      expect(() =>
        compile({ posture, harness: "claude", skills: [], doorMcpConfig }),
        posture,
      ).toThrow(/only valid with --posture product-floor/);
    }
    expect(() =>
      compile({ posture: "curated", harness: "claude", skills: [fakeSkill], doorMcpConfig }),
    ).toThrow(/only valid with --posture product-floor/);
    // A mounted-less admission would split the door's control surface in half.
    expect(() =>
      compile({ posture: "product-floor", harness: "claude", skills: [], doorMcpConfig }),
    ).toThrow(/requires doorPluginDir/);
  });

  it("accepts the mounted door's own bundle whatever spelling of the mount it was given", () => {
    // A trailing separator or a `.` segment is the same mount, not a different one.
    for (const mount of ["/opt/door", "/opt/door/", "/opt/./door"]) {
      expect(
        withDoor({
          doorPluginDir: mount,
          doorMcpConfig: {
            mcpServers: {
              "skill-summon": {
                type: "stdio",
                command: "node",
                args: [resolve(mount, DOOR_MCP_BUNDLE_RELATIVE)],
              },
            },
          },
        }).fsPlan,
      ).toHaveLength(1);
    }
  });

  it("leaves the frozen benchmark floor, curated, and native byte-identical (the admission is product-floor only)", () => {
    const bench = compile({ posture: "floor", harness: "claude", skills: [] });
    expect(bench.argv).toEqual([
      "--disable-slash-commands",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--setting-sources",
      "project",
    ]);
    expect(bench.env).toEqual({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" });
    expect(bench.fsPlan).toEqual([]);

    const curated = compile({ posture: "curated", harness: "claude", skills: [fakeSkill] });
    expect(curated.argv).toContain('{"mcpServers":{}}');
    expect(curated.fsPlan).toHaveLength(2); // plugin manifest + one copied skill

    const native = compile({ posture: "native", harness: "claude", skills: [] });
    expect(native.argv).toEqual([]);
    expect(native.fsPlan).toEqual([]);
    expect(native.env).toEqual({});
  });
});

// Founder ruling V5-5: the benchmark floor stays completely doorless (it is the
// placebo-of-record, B2); a separate doorful product floor ships. The two are
// measured and named separately and priced as separate arms (B1) — never
// averaged into one number.
describe("the floor split (V5-5)", () => {
  it("the benchmark floor is byte-frozen at T9b and stays doorless (F6)", () => {
    const r = compile({ posture: "floor", harness: "claude", skills: [] });
    // F6: this flag is what suppresses plugin COMMANDS, so /skill-zero does
    // not exist here. That is the ruling, not a bug — do not remove it.
    expect(r.argv).toContain("--disable-slash-commands");
    expect(r.argv).not.toContain("--plugin-dir");
    expect(floorOf("floor")).toBe("benchmark");
  });

  it("the product floor keeps the door and uses an empty setting-sources allowlist (P8)", () => {
    const product = compile({ posture: "product-floor", harness: "claude", skills: [] });
    expect(product.argv).toEqual([
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--setting-sources",
      "",
    ]);
    expect(product.argv).not.toContain("--disable-slash-commands");
    expect(product.argv).not.toContain("project");
    expect(product.env).toEqual({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" });
    expect(product.execSupport).toBe("exec");
    expect(floorOf("product-floor")).toBe("product");
  });

  it("the two floors are distinct postures — neither aliases the other", () => {
    expect(POSTURES).toContain("floor");
    expect(POSTURES).toContain("product-floor");
    const bench = compile({ posture: "floor", harness: "claude", skills: [] });
    const product = compile({ posture: "product-floor", harness: "claude", skills: [] });
    expect(product.argv).not.toEqual(bench.argv);
    expect(product.notes.join(" ")).toMatch(/never average/i);
    expect(bench.notes.join(" ")).toMatch(/placebo-of-record/);
  });

  it("mounts a caller-supplied door plugin dir, and only on the product floor", () => {
    const r = compile({ posture: "product-floor", harness: "claude", skills: [], doorPluginDir: "/opt/door" });
    expect(r.argv.slice(-2)).toEqual(["--plugin-dir", "/opt/door"]);
    for (const p of ["floor", "native"] as const) {
      expect(() => compile({ posture: p, harness: "claude", skills: [], doorPluginDir: "/opt/door" })).toThrow(
        /only valid with --posture product-floor/,
      );
    }
    expect(() =>
      compile({ posture: "curated", harness: "claude", skills: [fakeSkill], doorPluginDir: "/opt/door" }),
    ).toThrow(/only valid with --posture product-floor/);
  });

  it("F6/F7 evidence is recorded, not re-derived — and no averaged floor number exists", () => {
    const e = FLOOR_EVIDENCE;
    expect(e.productFloorTokens - e.benchmarkFloorTokens).toBe(e.doorTokens);
    expect(e.doorTokens).toBe(515);
    expect(e.benchmarkFloorTokens).toBe(19661);
    expect(e.productFloorTokens).toBe(20176);
    expect(e.nativeTokens).toBe(28379);
    // -28.9% off native, one decimal, exactly as F7 reported it
    expect(Number((((e.productFloorTokens - e.nativeTokens) / e.nativeTokens) * 100).toFixed(1))).toBe(
      e.productFloorVsNativePct,
    );
    // B1: nothing here may present the two floors as one blended number.
    const mean = (e.benchmarkFloorTokens + e.productFloorTokens) / 2;
    expect(Object.values(e)).not.toContain(mean);
  });

  it("product-floor has no verified cell on cursor — it refuses rather than guesses (M0/D8)", () => {
    // pi joined claude as a verified product-floor cell in WP2 (PROBE.md, pi
    // 0.83.0, 2026-08-07); codex joined in WP14 (PROBE.md, 0.146.0), and
    // grok joined in WP12 (PROBE.md, 0.2.118). Cursor remains unprobed.
    for (const h of ["cursor"] as const) {
      expect(() => compile({ posture: "product-floor", harness: h, skills: [] })).toThrow(/no verified cell/);
    }
  });

  // KC6 (Issue #12): cursor still has no product-floor route at all. That is a
  // harness-capability gap, not a policy hold.
  it("marks the harness-cell refusal as a capability gap, not a policy hold (KC6)", () => {
    let msg = "";
    try {
      compile({ posture: "product-floor", harness: "cursor", skills: [] });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain("harness-capability gap, not a policy hold");
    expect(msg).not.toMatch(/gated \(P2\)/);
  });
});

describe("pi mappings", () => {
  it("floor = --no-skills, with -p BEFORE it (pi 0.80.10 ordering quirk)", () => {
    expect(compile({ posture: "floor", harness: "pi", skills: [] }).argv).toEqual(["--no-skills"]);
    const headless = compile({ posture: "floor", harness: "pi", skills: [], prompt: "Q" });
    expect(headless.argv).toEqual(["-p", "Q", "--no-skills"]);
  });
  it("curated = --no-skills + --skill per dir after tail args", () => {
    const r = compile({ posture: "curated", harness: "pi", skills: [fakeSkill] });
    expect(r.argv).toEqual(["--no-skills", "--skill", "/skills/impeccable"]);
    expect(r.execSupport).toBe("exec");
  });
  it("product-floor = --no-skills + --no-context-files + --no-prompt-templates, extensions untouched (WP2, PROBE.md, 0.83.0)", () => {
    const r = compile({ posture: "product-floor", harness: "pi", skills: [] });
    expect(r.argv).toEqual(["--no-skills", "--no-context-files", "--no-prompt-templates"]);
    expect(r.argv).not.toContain("--no-extensions"); // extensions are pi's door surface — left alive
    expect(r.execSupport).toBe("exec");
    expect(r.fsPlan).toEqual([]);
  });
  it("native = nothing", () => {
    expect(compile({ posture: "native", harness: "pi", skills: [] }).argv).toEqual([]);
  });
});

describe("non-native harness mappings", () => {
  it("codex compiles an exec route with session-scoped exact-path discovery", () => {
    const r = compile({ posture: "floor", harness: "codex", skills: [], prompt: "hi" });
    expect(r.execSupport).toBe("exec");
    expect(r.env.CODEX_HOME).toBe("$SESSION/codex");
    expect(r.argv).toEqual([
      "exec",
      "--skip-git-repo-check",
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--ignore-rules",
      "hi",
    ]);
    expect(r.notes.join(" ")).toMatch(/skills\/list/i);

    // passthrough (e.g. `codex-zero -- -c k=v "prompt"`) stays headless too
    const passthrough = compile({ posture: "product-floor", harness: "codex", skills: [], passthrough: ["hi"] });
    expect(passthrough.argv[0]).toBe("exec");
  });
  it("codex opens the interactive TUI when there is no prompt (bare codex-zero)", () => {
    // `codex exec` with no prompt exits "No prompt provided" — the door must not compose it.
    for (const posture of ["product-floor", "curated", "floor"] as const) {
      const r = compile({ posture, harness: "codex", skills: posture === "curated" ? [fakeSkill] : [] });
      expect(r.argv).toEqual([]);
      expect(r.env.CODEX_HOME).toBe("$SESSION/codex");
      expect(r.execSupport).toBe("exec");
    }
    expect(compile({ posture: "product-floor", harness: "codex", skills: [], model: "m" }).argv).toEqual(["-m", "m"]);
    expect(compile({ posture: "native", harness: "codex", skills: [] }).argv).toEqual([]);
  });
  it("cursor compiles a recipe with CURSOR_CONFIG_DIR", () => {
    const r = compile({ posture: "floor", harness: "cursor", skills: [] });
    expect(r.execSupport).toBe("recipe");
    expect(r.env.CURSOR_CONFIG_DIR).toBe("$SESSION/cursor-config");
  });
  it("grok composes pinned exec routes and leaves native untouched", () => {
    const floor = compile({ posture: "floor", harness: "grok", skills: [] });
    expect(floor.env.GROK_HOME).toBe("$SESSION/grok");
    expect(floor.argv).toEqual(["--no-memory", "--no-subagents", "--no-plan", "--disable-web-search"]);
    expect(floor.fsPlan).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "copyFileIfExists", to: "$SESSION/grok/auth.json" }),
        expect.objectContaining({ kind: "write", path: "$SESSION/grok/config.toml" }),
      ]),
    );
    expect(floor.execSupport).toBe("exec");

    const product = compile({ posture: "product-floor", harness: "grok", skills: [] });
    expect(product.execSupport).toBe("exec");
    expect(product.notes.join(" ")).toMatch(/plugins as the door surface/i);

    const curated = compile({ posture: "curated", harness: "grok", skills: [fakeSkill] });
    expect(curated.fsPlan).toContainEqual({
      kind: "copyDir",
      from: "/skills/impeccable",
      to: "$SESSION/grok/skills/impeccable",
    });

    const native = compile({ posture: "native", harness: "grok", skills: [] });
    expect(native.argv).toEqual([]);
    expect(native.env).toEqual({});
    expect(native.fsPlan).toEqual([]);
    expect(native.execSupport).toBe("exec");
  });
  it("agy composes pinned exec routes with real HOME by default and opt-in isolateHome", () => {
    // Default (isolateHome: false)
    const floor = compile({ posture: "floor", harness: "agy", skills: [], prompt: "hi" });
    expect(floor.env.HOME).toBeUndefined();
    expect(floor.argv).toEqual(["--disable-slash-commands", "-p", "hi"]);
    expect(floor.fsPlan).toEqual([]);
    expect(floor.execSupport).toBe("exec");

    const product = compile({ posture: "product-floor", harness: "agy", skills: [] });
    expect(product.env.HOME).toBeUndefined();
    expect(product.argv).toEqual([]);
    expect(product.fsPlan).toEqual([]);
    expect(product.execSupport).toBe("exec");

    // Curated without isolateHome throws clear error
    expect(() => compile({ posture: "curated", harness: "agy", skills: [fakeSkill] })).toThrow(
      /agy curated posture requires --isolate-home/,
    );

    // Opt-in isolateHome: true
    const isolatedFloor = compile({ posture: "floor", harness: "agy", skills: [], prompt: "hi", isolateHome: true });
    expect(isolatedFloor.env.HOME).toBe("$SESSION");
    expect(isolatedFloor.argv).toEqual(["--disable-slash-commands", "-p", "hi"]);
    expect(isolatedFloor.fsPlan).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "copyFileIfExists", to: "$SESSION/.gemini/antigravity-cli/antigravity-oauth-token" }),
        expect.objectContaining({ kind: "copyFileIfExists", to: "$SESSION/.gemini/settings.json" }),
      ]),
    );

    const isolatedCurated = compile({ posture: "curated", harness: "agy", skills: [fakeSkill], isolateHome: true });
    expect(isolatedCurated.env.HOME).toBe("$SESSION");
    expect(isolatedCurated.fsPlan).toContainEqual({
      kind: "copyDir",
      from: "/skills/impeccable",
      to: "$SESSION/.gemini/config/skills/impeccable",
    });
    expect(isolatedCurated.execSupport).toBe("exec");

    // Native is untouched
    const native = compile({ posture: "native", harness: "agy", skills: [] });
    expect(native.argv).toEqual([]);
    expect(native.env).toEqual({});
    expect(native.fsPlan).toEqual([]);
    expect(native.execSupport).toBe("exec");
  });
});

describe("posture/skill validation", () => {
  it("curated without skills errors", () => {
    expect(() => compile({ posture: "curated", harness: "claude", skills: [] })).toThrow(/--skill/);
  });
  it("skills outside curated error", () => {
    expect(() => compile({ posture: "floor", harness: "claude", skills: [fakeSkill] })).toThrow(/curated/);
  });
});

describe("cli level lane", () => {
  it("defaults to floor", () => {
    expect(parseArgs([]).posture).toBe("floor");
  });
  it("maps the complete Heaven half: zero → product-floor, low → curated, med → native", () => {
    expect(parseArgs(["--level", "zero"]).posture).toBe("product-floor");
    expect(parseArgs(["--level", "low"]).posture).toBe("curated");
    expect(parseArgs(["--level", "med"]).posture).toBe("native");
  });
  // N13: nothing on the line refuses. The upper band is armed live, in-session,
  // so --level answers with a redirect to the command that arms it.
  it("routes every summon-line rung to the command that arms it, never as a gate", () => {
    for (const [level, arm] of [
      ["high", "start claude-zero, then select it in-session with /skill-heaven:skill-hell high"],
      ["xhigh", "start claude-zero, then select it in-session with /skill-heaven:skill-hell xhigh"],
      ["max", "start claude-zero, then select it in-session with /skill-heaven:skill-hell max"],
      ["ultra", "start claude-zero, then select it in-session with /skill-heaven:skill-ultra"],
    ] as const) {
      expect(() => parseArgs(["--level", level])).toThrow(/live summon rung, not a boot posture/i);
      try {
        parseArgs(["--level", level]);
      } catch (error) {
        const message = (error as Error).message;
        expect(message).toContain(arm);
        expect(message).not.toMatch(/UNRATIFIED|P2|gated|policy/i);
      }
    }
  });
  it("contradiction between --posture and --level errors", () => {
    expect(() => parseArgs(["--posture", "native", "--level", "zero"])).toThrow(/contradicts/);
    expect(() => parseArgs(["--posture", "floor", "--level", "zero"])).toThrow(/contradicts/);
    expect(parseArgs(["--posture", "product-floor", "--level", "zero"]).posture).toBe("product-floor");
  });
  it("--record demands headless + ids", () => {
    expect(() => parseArgs(["--record"])).toThrow(/headless/);
    expect(() => parseArgs(["--record", "-p", "Q"])).toThrow(/--benchmark-id/);
    const ok = parseArgs(["--record", "-p", "Q", "--benchmark-id", "b", "--task", "t"]);
    expect(ok.record).toMatchObject({ benchmarkId: "b", task: "t", arm: "heaven", repeatIndex: 0 });
  });
  it("--arm remains a benchmark enum, separate from live Hell budgets", () => {
    expect(() => parseArgs(["--arm", "hell"])).toThrow(/heaven or placebo/);
  });
  it("--posture product-floor parses; benchmark-floor is an alias for floor", () => {
    expect(parseArgs(["--posture", "product-floor"]).posture).toBe("product-floor");
    expect(parseArgs(["--posture", "benchmark-floor"]).posture).toBe("floor");
    expect(() => parseArgs(["--posture", "doorful"])).toThrow(/--posture must be one of/);
  });
  it("--arm placebo is refused on the product floor (B2: the placebo-of-record is doorless)", () => {
    const argsFor = (p: string) => ["--posture", p, "--record", "-p", "Q", "--benchmark-id", "b", "--task", "t", "--arm", "placebo"];
    expect(parseArgs(argsFor("floor")).record?.arm).toBe("placebo");
    expect(() => parseArgs(argsFor("product-floor"))).toThrow(/placebo/);
  });
  it("--door-plugin-dir is carried through", () => {
    expect(parseArgs(["--posture", "product-floor", "--door-plugin-dir", "/opt/door"]).doorPluginDir).toBe("/opt/door");
  });
});

describe("record assembly discipline", () => {
  const base = {
    model: "haiku",
    harness: { name: "claude", version: "2.1.215 (Claude Code)" },
    wallClockMs: 1234,
    recordedAt: "2026-07-19T12:00:00.000Z",
    resultText: "NONE",
    usage: { input_tokens: 4, output_tokens: 5, cache_creation_input_tokens: 10, cache_read_input_tokens: 100 },
  };

  it("floor placebo: zeros by construction, system null, perTurn summed", () => {
    const r = assembleRecord({
      ...base,
      opts: { benchmarkId: "hh-m2-smoke", task: "listing-probe", arm: "placebo", repeatIndex: 0, endpointRegex: "^NONE$" },
      posture: "floor",
      skills: [],
    });
    validateRecord(r);
    expect(r.tokens).toEqual({ system: null, skillStanding: 0, skillInvocation: 0, perTurn: 119 });
    expect(r.objectiveEndpoint.pass).toBe(true);
    expect(r.skillsLoaded).toEqual([]);
  });

  it("curated heaven: standing summed, invocation null with note", () => {
    const r = assembleRecord({
      ...base,
      opts: { benchmarkId: "b", task: "t", arm: "heaven", repeatIndex: 1 },
      posture: "curated",
      skills: [fakeSkill],
    });
    validateRecord(r);
    expect(r.tokens.skillStanding).toBe(6);
    expect(r.tokens.skillInvocation).toBeNull();
    expect(r.tokens.system).toBeNull();
    expect(r.notes).toMatch(/stream-json/);
    expect(r.objectiveEndpoint).toEqual({ kind: "unscored", pass: null });
  });

  it("floor records name WHICH floor they came from, so the arms cannot be pooled (B1)", () => {
    const bench = assembleRecord({
      ...base,
      opts: { benchmarkId: "b", task: "t", arm: "placebo", repeatIndex: 0 },
      posture: "floor",
      skills: [],
    });
    const product = assembleRecord({
      ...base,
      opts: { benchmarkId: "b", task: "t", arm: "heaven", repeatIndex: 0 },
      posture: "product-floor",
      skills: [],
    });
    validateRecord(bench);
    validateRecord(product);
    // the tag leads the note, so a record's own floor is unambiguous even
    // though each note also names the arm it must never be pooled with
    expect(bench.notes).toMatch(/^floor=benchmark \(doorless/);
    expect(product.notes).toMatch(/^floor=product \(doorful/);
    expect(bench.notes).toMatch(/never averaged \(B1\)/);
    expect(product.notes).toMatch(/never averaged \(B1\)/);
    // both floors load zero skills — the door is not a skill cost
    expect(product.tokens).toEqual({ system: null, skillStanding: 0, skillInvocation: 0, perTurn: 119 });
    expect(product.arm).toBe("heaven");
  });

  it("the product floor can never be the placebo-of-record (B2)", () => {
    expect(() =>
      assembleRecord({
        ...base,
        opts: { benchmarkId: "b", task: "t", arm: "placebo", repeatIndex: 0 },
        posture: "product-floor",
        skills: [],
      }),
    ).toThrow(/placebo-of-record/);
  });

  it("placebo arm outside floor is rejected (B2)", () => {
    expect(() =>
      assembleRecord({
        ...base,
        opts: { benchmarkId: "b", task: "t", arm: "placebo", repeatIndex: 0 },
        posture: "curated",
        skills: [fakeSkill],
      }),
    ).toThrow(/placebo/);
  });

  it("missing usage → perTurn null (unmeasured, never 0)", () => {
    const r = assembleRecord({
      ...base,
      usage: undefined,
      opts: { benchmarkId: "b", task: "t", arm: "heaven", repeatIndex: 0 },
      posture: "curated",
      skills: [fakeSkill],
    });
    expect(r.tokens.perTurn).toBeNull();
  });
});

// Issue #144: permission handling is deliberately NOT core's job on claude.
//
// The defect the door fixed was door-side: `--setting-sources ''` (KC4's clean
// room) evicts the user's settings, and with them `permissions.defaultMode` —
// including a configured `dangerouslySkipPermissions`. The fix lives in
// packages/claude-zero/src/permissions.ts, because only the DOOR knows whether
// a posture evicts ambient settings.
//
// These assertions pin the boundary so it cannot erode:
//   - core composes no permission mode and no permission flag for claude,
//   - the eviction flags stay EXACTLY as KC4 left them,
//   - and the benchmark floor stays byte-frozen (it is a measurement arm; a
//     permission mode in it would change what is being measured).
//
// Both claude (#144) and agy (#342) keep native permission prompts by default:
// core never injects permission-bypass flags because of a rung, posture, or
// launcher invocation. Explicit user bypass rides `passthrough`.
describe("the compiler stays permission-neutral on claude (#144) and agy (#342)", () => {
  const PERMISSION_TOKENS = [
    "--permission-mode",
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
  ];

  it("composes no permission flag or mode for any claude posture", () => {
    for (const posture of POSTURES) {
      const r = compile({ posture, harness: "claude", skills: posture === "curated" ? [fakeSkill] : [] });
      for (const token of PERMISSION_TOKENS) {
        expect(r.argv, `${posture} must not compose ${token}`).not.toContain(token);
      }
      expect(r.argv.join(" "), posture).not.toMatch(/permission-mode|skip-permissions/);
      for (const key of Object.keys(r.env)) {
        expect(key, `${posture} env must carry no permission key`).not.toMatch(/PERMISSION/i);
      }
    }
  });

  it("composes no permission flag for any agy posture (interactive and headless, default and isolated) (#342)", () => {
    for (const posture of POSTURES) {
      for (const isolateHome of [false, true]) {
        if (posture === "curated" && !isolateHome) continue;
        for (const prompt of [undefined, "hello"]) {
          const r = compile({
            posture,
            harness: "agy",
            skills: posture === "curated" ? [fakeSkill] : [],
            isolateHome,
            prompt,
          });
          const label = `${posture} isolateHome=${isolateHome} prompt=${prompt !== undefined}`;
          for (const token of PERMISSION_TOKENS) {
            expect(r.argv, `${label} must not compose ${token}`).not.toContain(token);
          }
          expect(r.argv.join(" "), label).not.toMatch(/permission-mode|skip-permissions/);
        }
      }
    }
  });

  it("forwards --dangerously-skip-permissions for agy only when explicitly requested via passthrough (#342)", () => {
    for (const prompt of [undefined, "hello"]) {
      const r = compile({
        posture: "product-floor",
        harness: "agy",
        skills: [],
        prompt,
        passthrough: ["--dangerously-skip-permissions"],
      });
      expect(r.argv).toContain("--dangerously-skip-permissions");
    }
  });

  it("keeps the KC4 empty setting-sources allowlist on both evicting postures", () => {
    for (const posture of ["product-floor", "curated"] as const) {
      const r = compile({ posture, harness: "claude", skills: posture === "curated" ? [fakeSkill] : [] });
      const idx = r.argv.indexOf("--setting-sources");
      expect(idx, posture).toBeGreaterThanOrEqual(0);
      expect(r.argv[idx + 1], posture).toBe("");
      // The isolation that makes door-side permission inheritance necessary in
      // the first place. Relaxing this would silently fix #144 the wrong way
      // (by re-admitting every ambient setting source).
      expect(r.argv, posture).not.toContain("project");
    }
  });

  it("leaves the benchmark floor's argv/env/fsPlan byte-frozen — a mode would change the arm", () => {
    const r = compile({ posture: "floor", harness: "claude", skills: [] });
    expect(r.argv).toEqual([
      "--disable-slash-commands",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--setting-sources",
      "project",
    ]);
    expect(r.env).toEqual({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1" });
    expect(r.fsPlan).toEqual([]);
  });

  it("keeps native literally empty (P3) — the door must not need a native inheritance path", () => {
    const r = compile({ posture: "native", harness: "claude", skills: [] });
    expect(r).toMatchObject({ argv: [], env: {}, fsPlan: [] });
  });
});
