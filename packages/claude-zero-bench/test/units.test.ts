import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brokerToken, keychainServiceFor } from "../src/auth.js";
import { assertEnvelope, compose, CURATED_BENCH_SETTINGS, ENVELOPE_NAMES, redactedArgv } from "../src/compose.js";
import { treeHash } from "../src/hash.js";
import { isHookEvent, observeInit, residualInvocations, verifyInventory, type ExpectedInventory } from "../src/inventory.js";
import { Refusal } from "../src/refusal.js";
import { DENIED_EXECUTABLES, deniedExecPaths, renderProfile } from "../src/seatbelt.js";
import { parseArmSpec, resolveInputs } from "../src/spec.js";
import { createTrial, scanAncestors, scanSeed } from "../src/workspace.js";
import { FAKE_TOKEN, makeFixture } from "./fixture.js";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  return "OK";
};

describe("tree-v1 hash", () => {
  it.skipIf(process.platform === "win32")("is path-independent and sees exec bits and symlinks", () => {
    const a = realpathSync(mkdtempSync(join(tmpdir(), "czb-h-")));
    const b = realpathSync(mkdtempSync(join(tmpdir(), "czb-h-")));
    for (const d of [a, b]) writeFileSync(join(d, "f.sh"), "echo hi\n");
    expect(treeHash(a)).toBe(treeHash(b));
    chmodSync(join(b, "f.sh"), 0o755);
    expect(treeHash(a)).not.toBe(treeHash(b));
    symlinkSync("f.sh", join(a, "link"));
    expect(treeHash(a)).not.toBe(treeHash(b));
  });
});

describe("workspace scans", () => {
  it("refuses seed contaminants anywhere in the tree", () => {
    const fx = makeFixture();
    for (const name of [".claude", "CLAUDE.md", "AGENTS.md", ".mcp.json", "CLAUDE.local.md"]) {
      const seed = realpathSync(mkdtempSync(join(tmpdir(), "czb-s-")));
      mkdirSync(join(seed, "ws", "sub"), { recursive: true });
      writeFileSync(join(seed, "ws", "sub", name), "x");
      expect(scanSeed(seed).contaminants).toEqual([`ws/sub/${name}`]);
    }
    const seed = realpathSync(mkdtempSync(join(tmpdir(), "czb-s-")));
    mkdirSync(join(seed, "ws", ".git", "hooks"), { recursive: true });
    writeFileSync(join(seed, "ws", ".git", "hooks", "pre-commit"), "x");
    writeFileSync(join(seed, "ws", ".git", "hooks", "pre-push.sample"), "x");
    expect(scanSeed(seed).contaminants).toEqual(["ws/.git/hooks/pre-commit"]);
    expect(scanSeed(fx.seed).contaminants).toEqual([]);
  });

  it("refuses a seed without ws/ or with reserved top-level names", () => {
    const seed = realpathSync(mkdtempSync(join(tmpdir(), "czb-s-")));
    expect(code(() => scanSeed(seed))).toBe("SEED_LAYOUT");
    mkdirSync(join(seed, "ws"));
    mkdirSync(join(seed, "cfg"));
    expect(code(() => scanSeed(seed))).toBe("SEED_LAYOUT");
  });

  it("finds ancestor contaminants and reports whether confinement masks them", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "czb-a-")));
    mkdirSync(join(root, ".claude", "agents"), { recursive: true });
    const trial = join(root, "x", "trial");
    mkdirSync(trial, { recursive: true });
    expect(scanAncestors(trial, []).find((f) => f.path === join(root, ".claude"))?.masked).toBe(false);
    expect(scanAncestors(trial, [root]).find((f) => f.path === join(root, ".claude"))?.masked).toBe(true);
  });

  it("refuses to reuse a trial dir and verifies the seed copy hash", () => {
    const fx = makeFixture();
    const t = createTrial(fx.trialRoot, fx.seed, treeHash(fx.seed), "aaaaaaaaaaaa");
    expect(t.ws).toBe(join(fx.trialRoot, "aaaaaaaaaaaa", "ws"));
    expect(code(() => createTrial(fx.trialRoot, fx.seed, treeHash(fx.seed), "aaaaaaaaaaaa"))).toBe("TRIAL_DIR_EXISTS");
    expect(code(() => createTrial(fx.trialRoot, fx.seed, "0".repeat(64), "bbbbbbbbbbbb"))).toBe("SEED_HASH_MISMATCH");
  });
});

describe("composition", () => {
  const fx = makeFixture();
  const paths = { opaqueId: "o", root: "/r", dir: "/r/o", ws: "/r/o/ws", shimbin: "/r/o/shimbin", home: "/r/o/home", cfg: "/r/o/cfg", tmp: "/r/o/tmp", sess: "/r/o/sess", out: "/r/o.out" };
  const build = (overrides: Record<string, unknown> = {}, mode: "run" | "interactive" | "probe" = "run") => {
    const spec = parseArmSpec(fx.spec(overrides));
    const inputs = resolveInputs(spec);
    return compose({ spec, skills: inputs.skills, paths, mode, promptText: inputs.promptText, harnessBinary: "/bin/claude", proxyPort: 4321, parentEnv: { ANTHROPIC_API_KEY: "should-not-leak", TERM: "xterm", PWD: "/x" }, username: "u" });
  };

  it("placebo uses core's doorless floor route verbatim (T9b)", () => {
    const c = build();
    expect(c.argv.slice(0, 6)).toEqual(["--disable-slash-commands", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "project"]);
    expect(c.env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS).toBe("1");
    expect(c.posture).toBe("floor");
  });

  it("skill arms use core's curated plugin-dir route with the session set", () => {
    const c = build({ kind: "single-skill", skills: [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }] });
    expect(c.argv.slice(0, 7)).toEqual(["--setting-sources", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--plugin-dir", "/r/o/sess/heaven-set"]);
    expect(c.compiled.fsPlan.some((op) => op.kind === "copyDir" && op.to === "$SESSION/heaven-set/skills/canary")).toBe(true);
  });

  it("the route-matched placebo is the curated route with an EMPTY heaven-set (argv/env identical to a skill arm)", () => {
    const pl = build({ kind: "route-matched-placebo" });
    const sk = build({ kind: "single-skill", skills: [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }] });
    expect(pl.posture).toBe("curated");
    expect(pl.routeKey).toBe("curated");
    expect(pl.argv).toEqual(sk.argv);
    expect(pl.env).toEqual(sk.env);
    expect(pl.compiled.fsPlan.filter((op) => op.kind === "copyDir")).toEqual([]);
    expect(pl.compiled.fsPlan.some((op) => op.kind === "write" && op.path === "$SESSION/heaven-set/.claude-plugin/plugin.json")).toBe(true);
    expect(JSON.stringify(pl)).not.toContain("sentinel");
  });

  it("curated-route arms carry the builtin-plugin --settings; the floor and product floor do not", () => {
    const sk = build({ kind: "single-skill", skills: [{ dir: fx.skillDir, sha256: treeHash(fx.skillDir) }] });
    const i = sk.argv.indexOf("--settings");
    expect(i).toBeGreaterThan(0);
    expect(JSON.parse(sk.argv[i + 1]).enabledPlugins["cc-plugin-plugin-authoring@builtin"]).toBe(false);
    expect(sk.benchSettings).toBe(CURATED_BENCH_SETTINGS);
    expect(build().argv).not.toContain("--settings");
    expect(build({ kind: "product-floor" }).argv).not.toContain("--settings");
  });

  it("interactive ends option parsing before the prompt (variadic --allowedTools)", () => {
    const c = build({}, "interactive");
    expect(c.argv[c.argv.length - 2]).toBe("--");
    expect(c.promptArgIndex).toBe(c.argv.length - 1);
    expect(c.argv).not.toContain("-p");
  });

  it("builds the env from the envelope only: no operator values, auth on fd 3", () => {
    const c = build();
    expect(Object.keys(c.env).sort()).toEqual([...ENVELOPE_NAMES, "CLAUDE_CODE_DISABLE_BUNDLED_SKILLS"].sort());
    expect(c.env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(c.env.CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR).toBe("3");
    expect(Object.values(c.env).join("\n")).not.toContain("should-not-leak");
    expect(c.env.HOME).toBe("/r/o/home");
    expect(c.env.CLAUDE_CONFIG_DIR).toBe("/r/o/cfg");
    expect(c.env.PATH.startsWith("/r/o/shimbin:")).toBe(true);
    expect(build({}, "interactive").env.TERM).toBe("xterm");
  });

  it("assertEnvelope refuses an unreviewed inherited name", () => {
    const env = { ...build().env, ANTHROPIC_BASE_URL: "http://evil" };
    expect(code(() => assertEnvelope(env, [], false))).toBe("ENV_ENVELOPE_VIOLATION");
  });

  it("maps the approved permission variants and redacts the prompt", () => {
    expect(build().expectedPermissionMode).toBe("dontAsk");
    expect(build({ permission: { posture: "bypass-confined" } }).argv).toContain("--dangerously-skip-permissions");
    expect(build({ permission: { posture: "default-headless" } }).expectedPermissionMode).toBe("default");
    const c = build();
    const red = redactedArgv(c, "abc", "run");
    expect(red).not.toContain("Reply with OK\n");
    expect(red).toContain("<prompt sha256:abc>");
  });
});

describe("inventory verification", () => {
  const exp: ExpectedInventory = {
    route: "curated",
    model: "m",
    permissionMode: "dontAsk",
    cwd: "/w",
    tools: ["Read", "Skill"],
    skills: ["heaven-set:canary"],
    plugins: [{ name: "heaven-set", path: "/s/heaven-set" }],
    mcpServers: [],
    harnessVersion: "1.0.0",
  };
  const init = (o: Record<string, unknown> = {}) =>
    observeInit({
      type: "system", subtype: "init", cwd: "/w", tools: ["Read", "Skill"], mcp_servers: [], model: "m", permissionMode: "dontAsk",
      slash_commands: ["heaven-set:canary", "doctor", "compact"], apiKeySource: "none", claude_code_version: "1.0.0", output_style: "default",
      agents: ["claude", "Explore"], skills: ["heaven-set:canary", "doctor"],
      plugins: [{ name: "heaven-set", path: "/s/heaven-set" }], additional_directories: [],
      ...o,
    });

  it("matches a clean session and names the residuals it tolerated", () => {
    const v = verifyInventory(exp, init());
    expect(v.mismatches).toEqual([]);
    expect(v.allowlistedResiduals.map((r) => r.name)).toEqual(expect.arrayContaining(["doctor", "claude"]));
  });

  it("tolerates builtin plugins at the floor but refuses them on curated (the --settings knob must hold)", () => {
    const builtin = { plugins: [{ name: "heaven-set", path: "/s/heaven-set" }, { name: "cc-plugin-verbs", path: "builtin" }] };
    expect(verifyInventory(exp, init(builtin)).mismatches.join("\n")).toMatch(/plugin not expected for this arm: cc-plugin-verbs/);
    expect(verifyInventory(exp, init({ skills: ["heaven-set:canary", "doctor", "plugin-authoring"] })).mismatches.join("\n")).toMatch(/skill not admitted by this arm: plugin-authoring/);
    const floorExp = { ...exp, route: "floor" as const, skills: [], plugins: [], tools: ["Read"] };
    const floorInit = init({ tools: ["Read"], skills: [], slash_commands: [], plugins: [{ name: "cc-plugin-verbs", path: "builtin" }] });
    expect(verifyInventory(floorExp, floorInit).mismatches).toEqual([]);
  });

  it.each([
    ["planted user skill", { skills: ["heaven-set:canary", "doctor", "my-user-skill"] }, /skill not admitted/],
    ["missing admitted skill", { skills: ["doctor"] }, /admitted skill missing/],
    ["planted plugin", { plugins: [{ name: "heaven-set", path: "/s/heaven-set" }, { name: "evil", path: "/x" }] }, /plugin not expected/],
    ["builtin-named plugin from disk", { plugins: [{ name: "heaven-set", path: "/s/heaven-set" }, { name: "cc-plugin-verbs", path: "/x" }] }, /plugin not expected/],
    ["MCP server", { mcp_servers: [{ name: "planted", status: "connected" }] }, /MCP server not admitted/],
    ["planted agent", { agents: ["claude", "impeccable-documenter"] }, /subagent not expected/],
    ["planted command", { slash_commands: ["heaven-set:canary", "deploy-prod"] }, /slash command not expected/],
    ["other model", { model: "x" }, /model/],
    ["api key source", { apiKeySource: "ANTHROPIC_API_KEY" }, /apiKeySource/],
    ["version drift", { claude_code_version: "1.0.1" }, /claude_code_version/],
    ["extra tool", { tools: ["Read", "Skill", "Bash"] }, /tools/],
    ["other cwd", { cwd: "/elsewhere" }, /cwd/],
  ])("refuses: %s", (_name, o, re) => {
    const v = verifyInventory(exp, init(o as Record<string, unknown>));
    expect(v.verdict).toBe("mismatch");
    expect(v.mismatches.join("\n")).toMatch(re);
  });

  it("a floor residual is not allowed on the floor route, and the floor drops Skill", () => {
    const floor = { ...exp, route: "floor" as const, skills: [], plugins: [] };
    const v = verifyInventory(floor, init({ tools: ["Read"], skills: ["doctor"], slash_commands: [], plugins: [] }));
    expect(v.mismatches).toEqual(["skill not admitted by this arm: doctor"]);
  });

  it("detects hook events and residual skill invocations", () => {
    expect(isHookEvent({ type: "system", subtype: "hook_started" })).toBe(true);
    expect(isHookEvent({ type: "system", subtype: "init" })).toBe(false);
    const line = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "doctor" } }] } });
    const ok = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "heaven-set:canary" } }] } });
    expect(residualInvocations([line, ok], ["doctor", "design"])).toEqual(["doctor"]);
  });
});

describe("seatbelt profile", () => {
  const p = renderProfile({ trialDir: "/r/t", trialRoot: "/r", home: "/Users/u", harnessBinary: "/Users/u/.local/share/claude/versions/1", proxyPort: 4321 });
  it("is deny-by-default and allows only the trial, system trees, the harness and the proxy", () => {
    expect(p).toContain("(deny default)");
    expect(p).toContain('(import "system.sb")');
    expect(p).toContain('(allow file-write* (subpath "/r/t")');
    expect(p).not.toMatch(/\(allow file-read\*[^\n]*\(subpath "\/Users\/u"\)/); // HOME is never readable
    expect(p).not.toMatch(/\(allow process-exec\*[^\n]*\(subpath "\/Users\/u"\)/); // nor executable from
    expect(p).toContain('(literal "/Users/u/.local/share/claude/versions/1")');
    expect(p).toContain('(global-name "com.apple.SecurityServer")');
    for (const n of ["com.apple.cfprefsd.agent", "com.apple.pasteboard.1", "com.apple.mDNSResponder"]) expect(p).toContain(`(global-name "${n}")`);
    for (const n of ["com.apple.windowserver", "com.apple.coreservices.launchservices", "com.apple.screencapture"]) expect(p).toContain(`(global-name-prefix "${n}")`);
    for (const op of ["(deny user-preference-read user-preference-write)", "(deny appleevent-send)", "(deny lsopen)", "ipc-posix-sem*"]) expect(p).toContain(op);
    for (const x of DENIED_EXECUTABLES) expect(p).toContain(`(literal "${x}")`);
    for (const x of deniedExecPaths()) expect(p).toContain(`(literal "${x}")`); // resolved real paths too
    expect(p).toContain('(remote ip "localhost:4321")');
    expect(p).not.toContain("(allow network-outbound)");
    // case-insensitive write denial of harness-meaningful names in ws/
    expect(p).toContain("[cC][lL][aA][uU][dD][eE]");
  });
  it("refuses paths it cannot embed safely and bad ports", () => {
    expect(() => renderProfile({ trialDir: '/r/"t', trialRoot: "/r", home: "/h", harnessBinary: "/b", proxyPort: 1 })).toThrow();
    expect(() => renderProfile({ trialDir: "/r/t", trialRoot: "/r", home: "/h", harnessBinary: "/b", proxyPort: 0 })).toThrow();
  });
});

describe("auth broker", () => {
  it("derives Claude Code's keychain service name from the config dir", () => {
    expect(keychainServiceFor(undefined)).toBe("Claude Code-credentials");
    expect(keychainServiceFor("/Users/x/.cswap/favor")).toMatch(/^Claude Code-credentials-[0-9a-f]{8}$/);
  });
  it("refuses when no login exists, when it would expire mid-trial, or when malformed", () => {
    expect(code(() => brokerToken({ mustLastSeconds: 60, keychainRead: () => null }))).toBe("AUTH_UNAVAILABLE");
    expect(code(() => brokerToken({ mustLastSeconds: 3600, keychainRead: () => JSON.stringify({ claudeAiOauth: { accessToken: FAKE_TOKEN, expiresAt: Date.now() + 10 * 60_000 } }) }))).toBe("AUTH_UNAVAILABLE");
    expect(code(() => brokerToken({ mustLastSeconds: 60, keychainRead: () => "not json" }))).toBe("AUTH_UNAVAILABLE");
  });
  it("returns the access token only, never the refresh token", () => {
    const t = brokerToken({ mustLastSeconds: 60, keychainRead: makeFixture().keychainRead });
    expect(t.value).toBe(FAKE_TOKEN);
    expect(t.source).toBe("operator-login");
  });
  it.skipIf(process.platform === "win32")("requires a 0600 token file", () => {
    const d = realpathSync(mkdtempSync(join(tmpdir(), "czb-t-")));
    const f = join(d, "tok");
    writeFileSync(f, `${FAKE_TOKEN}\n`, { mode: 0o644 });
    chmodSync(f, 0o644);
    expect(code(() => brokerToken({ mustLastSeconds: 60, tokenFile: f }))).toBe("AUTH_UNAVAILABLE");
    chmodSync(f, 0o600);
    expect(brokerToken({ mustLastSeconds: 60, tokenFile: f }).source).toBe("token-file");
  });
});
