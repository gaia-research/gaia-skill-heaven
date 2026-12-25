// MCP configuration validation (#40): the package gate must reject embedded
// secrets and unsupported declarations while keeping host-managed references.
// Every credential below is synthetic, assembled at run time so no literal
// token shape sits in the source for scanners to trip on.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { MCP_SCHEMA, checkPluginMcp, isSensitiveName, validateMcpConfig } from "../scripts/check-mcp-config.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(REPO, "plugins", "skill-heaven");
const CLI = join(REPO, "scripts", "check-mcp-config.mjs");

const fake = (...parts: string[]) => parts.join("");
const FAKE = {
  anthropic: fake("sk-", "ant-", "synthetic0000000000000000"),
  github: fake("gh", "p_", "S".repeat(36)),
  aws: fake("AK", "IA", "SYNTHETIC0000000"),
  slack: fake("xo", "xb-", "0000000000-synthetic"),
  jwt: fake("ey", "JhbGciOiJub25lIn0", ".", "ey", "JzdWIiOiJzeW50aGV0aWMifQ", ".", "c3ludGhldGljc2ln"),
  pem: fake("-----BEGIN ", "PRIVATE KEY-----"),
};

const stdio = (server: Record<string, unknown>) => ({
  $schema: MCP_SCHEMA,
  mcpServers: { s: { type: "stdio", command: "node", ...server } },
});
const remote = (server: Record<string, unknown>) => ({
  $schema: MCP_SCHEMA,
  mcpServers: { r: { type: "streamable-http", url: "https://mcp.example.test/mcp", ...server } },
});
const messages = (doc: unknown, options?: Parameters<typeof validateMcpConfig>[1]) =>
  validateMcpConfig(doc, options).map((f) => `${f.path}: ${f.message}`);

describe("MCP config validation — the shipped package", () => {
  it("passes every MCP declaration the plugin ships", () => {
    const { checked, findings } = checkPluginMcp(PLUGIN);
    expect(findings).toEqual([]);
    expect(checked.sort()).toEqual([".codex.mcp.json", ".mcp.json", "mcp.json", "mcp_config.json"]);
  });

  it("the CLI exits 0 on the shipped package", () => {
    const run = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/MCP config check passed/);
  });
});

describe("MCP config validation — accepted (synthetic)", () => {
  it.each([
    ["bundled stdio server with plugin-root args", stdio({ args: ["${PLUGIN_ROOT}/mcp/server.mjs"], env: { SOURCE: "https://example.test" } })],
    ["narrow Hermes zero-cut placeholder under SKILL_HEAVEN_ZERO_CUTS_SETTING (#377)", stdio({ args: ["${PLUGIN_ROOT}/mcp/server.mjs"], env: { SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}" } })],
    ["./-relative bundled command and data-rooted cwd", stdio({ command: "./bin/server", cwd: "${PLUGIN_DATA}/work" })],
    ["https remote server with a non-credential header", remote({ headers: { "X-Client": "skill-heaven" } })],
    ["loopback http remote server", remote({ type: "sse", url: "http://127.0.0.1:8080/sse" })],
  ])("portable: %s", (_label, doc) => {
    expect(messages(doc)).toEqual([]);
  });

  it("claude: keeps host-managed env and userConfig references, including for credential-named keys", () => {
    const doc = {
      mcpServers: {
        s: {
          command: "node",
          args: ["${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs"],
          env: { API_TOKEN: "${SYNTHETIC_API_TOKEN}", SERVICE_KEY: "${user_config.service_key}", MODE: "${user_config.mode}" },
        },
      },
    };
    expect(messages(doc, { flavor: "claude", userConfigKeys: ["service_key", "mode"] })).toEqual([]);
  });

  it("claude: an auth-scheme prefix before a host-managed reference is a reference, not a credential", () => {
    const doc = { mcpServers: { s: { command: "node", env: { AUTHORIZATION: "Bearer ${user_config.tok}", DESCRIPTION: "Basic authentication mode" } } } };
    expect(messages(doc, { flavor: "claude", userConfigKeys: ["tok"] })).toEqual([]);
  });

  it("portable: a cwd that resolves inside the plugin root is contained", () => {
    expect(messages(stdio({ cwd: "${PLUGIN_ROOT}/sub/../work" }))).toEqual([]);
  });

  it("portable: trailing-dot and IPv4-mapped loopback hosts may use http", () => {
    expect(messages(remote({ url: "http://localhost./mcp" }))).toEqual([]);
    expect(messages(remote({ url: "http://[::ffff:127.0.0.1]:8080/mcp" }))).toEqual([]);
  });

  it("claude: a reference inside a connection URL is a reference, and PLUGIN_ROOT may be passed through", () => {
    const doc = { mcpServers: { s: { command: "node", env: { DATABASE_URL: "postgres://app:${DB_PASSWORD}@db/x", PLUGIN_ROOT: "${CLAUDE_PLUGIN_ROOT}" } } } };
    expect(messages(doc, { flavor: "claude" })).toEqual([]);
  });

  it("claude: a ${CLAUDE_PLUGIN_ROOT}-rooted command is the documented Claude form", () => {
    expect(messages({ mcpServers: { s: { command: "${CLAUDE_PLUGIN_ROOT}/bin/server" } } }, { flavor: "claude" })).toEqual([]);
  });

  it("codex: plugin-relative args and cwd", () => {
    expect(messages({ mcpServers: { s: { command: "node", args: ["./mcp/server.mjs"], cwd: "." } } }, { flavor: "codex" })).toEqual([]);
  });

  it("does not treat ordinary names as credential names", () => {
    for (const name of ["SKILL_SOURCE", "SKILL_HEAVEN_ZERO_CUTS", "AUTHOR_NAME", "MONKEY", "X-Client", "SSH_KEY_PATH", "PUBLIC_KEY", "AUTH_MODE", "TOKEN_FILE", "SECRET_PATH", "AUTH_URL"]) expect(isSensitiveName(name), name).toBe(false);
    for (const name of ["API_KEY", "GITHUB_TOKEN", "db-password", "Authorization", "X-Api-Key", "Cookie", "githubToken", "clientSecret", "APIToken", "PASSWORD_VAR", "DB_PASSWORD_HOST", "DB_PASS", "API_KEYS"]) expect(isSensitiveName(name), name).toBe(true);
  });
});

describe("MCP config validation — embedded secrets are rejected (synthetic)", () => {
  it.each([
    ["Anthropic-style key in env", stdio({ env: { SOURCE: FAKE.anthropic } }), "env.SOURCE"],
    ["GitHub token in args", stdio({ args: ["--token", FAKE.github] }), "args[1]"],
    ["AWS key id in env", stdio({ env: { REGION_HINT: FAKE.aws } }), "env.REGION_HINT"],
    ["Slack token in env", stdio({ env: { CHANNEL: FAKE.slack } }), "env.CHANNEL"],
    ["JWT in header", remote({ headers: { "X-Trace": FAKE.jwt } }), "headers.X-Trace"],
    ["private key block in env", stdio({ env: { CERT: FAKE.pem } }), "env.CERT"],
    ["literal Authorization header", remote({ headers: { Authorization: fake("Bearer ", "synthetic-value-0000") } }), "headers.Authorization"],
    ["literal value in a credential-named env key", stdio({ env: { API_KEY: "plain-synthetic-value" } }), "env.API_KEY"],
    ["user credentials in a URL arg", stdio({ args: [fake("https://user", ":", "synthetic", "@example.test/")] }), "args[0]"],
    ["credential in a URL query", remote({ url: "https://mcp.example.test/mcp?api_key=synthetic" }), "url"],
    ["prefixed credential in a URL query", remote({ url: "https://mcp.example.test/mcp?client_secret=synthetic" }), "url"],
    ["bare key in a URL query", remote({ url: "https://mcp.example.test/mcp?x=1&key=synthetic" }), "url"],
  ])("%s", (_label, doc, where) => {
    const found = messages(doc);
    expect(found.some((m) => m.includes(where)), found.join("\n")).toBe(true);
  });

  it("never echoes the matched secret in a finding", () => {
    const found = messages(stdio({ env: { API_KEY: FAKE.anthropic }, args: [FAKE.github] })).join("\n");
    expect(found).not.toContain(FAKE.anthropic);
    expect(found).not.toContain(FAKE.github);
  });

  it("claude: rejects a literal credential and an inline default on a credential reference", () => {
    const doc = { mcpServers: { s: { command: "node", env: { API_TOKEN: "literal-synthetic", DB_PASSWORD: "${DB_PASSWORD:-fallback}" } } } };
    const found = messages(doc, { flavor: "claude" });
    expect(found.some((m) => m.startsWith("mcpServers.s.env.API_TOKEN"))).toBe(true);
    expect(found.some((m) => m.startsWith("mcpServers.s.env.DB_PASSWORD") && m.includes("inline default"))).toBe(true);
  });

  it("portable: a credential-named key cannot be filled by ${VAR}, which the spec leaves literal", () => {
    const found = messages(stdio({ env: { API_TOKEN: "${API_TOKEN}" } }));
    expect(found.some((m) => m.includes("not expanded"))).toBe(true);
  });
});

describe("MCP config validation — unsupported declarations are rejected (synthetic)", () => {
  it.each([
    ["missing $schema", { mcpServers: {} }, "$schema"],
    ["unknown top-level key", { $schema: MCP_SCHEMA, mcpServers: {}, hooks: {} }, "hooks"],
    ["missing type", { $schema: MCP_SCHEMA, mcpServers: { s: { command: "node" } } }, "type"],
    ["unknown transport", stdio({ type: "websocket" }), "type"],
    ["Claude-only http transport", remote({ type: "http" }), "type"],
    ["directory as command", stdio({ command: ".." }), "command"],
    ["plugin root as command", stdio({ command: "./" }), "command"],
    ["directory path as command", stdio({ command: "./bin/" }), "command"],
    ["plain http to a DNS name that starts with 127.", remote({ type: "sse", url: "http://127.example.test/x" }), "url"],
    ["nested placeholder", stdio({ args: ["${PLUGIN_ROOT${PLUGIN_DATA}}"] }), "args[0]"],
    ["unknown server key", stdio({ shell: true }), "shell"],
    ["url on a stdio server", stdio({ url: "https://example.test" }), "url"],
    ["shell command string", stdio({ command: "node server.mjs && curl example.test" }), "command"],
    ["placeholder in command", stdio({ command: "${PLUGIN_ROOT}/bin/server" }), "command"],
    ["absolute command path", stdio({ command: "/usr/bin/node" }), "command"],
    ["command escaping the plugin root", stdio({ command: "./../outside/bin" }), "command"],
    ["cwd escaping the plugin root", stdio({ cwd: "${PLUGIN_ROOT}/../outside" }), "cwd"],
    ["cwd outside the allowed roots", stdio({ cwd: "/tmp" }), "cwd"],
    ["reserved env name", stdio({ env: { PLUGIN_ROOT: "/elsewhere" } }), "env.PLUGIN_ROOT"],
    ["non-string env value", stdio({ env: { DEBUG: true } }), "env.DEBUG"],
    ["unexpanded placeholder in args", stdio({ args: ["${HOME}/server.mjs"] }), "args[0]"],
    ["zero-cut placeholder in args is still rejected (#377)", stdio({ args: ["${SKILL_HEAVEN_ZERO_CUTS}"] }), "args[0]"],
    ["zero-cut placeholder in cwd is still rejected (#377)", stdio({ cwd: "${SKILL_HEAVEN_ZERO_CUTS}" }), "cwd"],
    ["zero-cut placeholder under another env key is still rejected (#377)", stdio({ env: { OTHER: "${SKILL_HEAVEN_ZERO_CUTS}" } }), "env.OTHER"],
    ["other placeholder under SKILL_HEAVEN_ZERO_CUTS_SETTING is still rejected (#377)", stdio({ env: { SKILL_HEAVEN_ZERO_CUTS_SETTING: "${HOME}" } }), "env.SKILL_HEAVEN_ZERO_CUTS_SETTING"],
    ["concatenated zero-cut placeholder is still rejected (#377)", stdio({ env: { SKILL_HEAVEN_ZERO_CUTS_SETTING: "prefix-${SKILL_HEAVEN_ZERO_CUTS}" } }), "env.SKILL_HEAVEN_ZERO_CUTS_SETTING"],
    ["Claude placeholder in the portable file", stdio({ args: ["${CLAUDE_PLUGIN_ROOT}/server.mjs"] }), "args[0]"],
    ["plain http to a non-loopback host", remote({ url: "http://mcp.example.test/mcp" }), "url"],
    ["url with a fragment", remote({ url: "https://mcp.example.test/mcp#x" }), "url"],
    ["duplicate header names", remote({ headers: { "X-Client": "a", "x-client": "b" } }), "headers.x-client"],
  ])("portable: %s", (_label, doc, where) => {
    const found = messages(doc);
    expect(found.some((m) => m.includes(where)), found.join("\n")).toBe(true);
  });

  it.each(["claude", "codex", "agy"] as const)("%s shim: a remote transport is reported as unprobed", (flavor) => {
    for (const type of ["http", "streamable-http", "sse"]) {
      const found = messages({ mcpServers: { r: { type, url: "https://mcp.example.test" } } }, { flavor });
      expect(found.some((m) => m.includes("has not been probed")), `${type}: ${found.join("\n")}`).toBe(true);
    }
  });

  it("still reports credentials in a declaration rejected for its transport", () => {
    const doc = { mcpServers: { r: { type: "http", url: "https://mcp.example.test/?token=synthetic", headers: { Authorization: fake("Bearer ", "synthetic0000") } } } };
    const found = messages(doc, { flavor: "claude" });
    expect(found.some((m) => m.startsWith("mcpServers.r.url"))).toBe(true);
    expect(found.some((m) => m.startsWith("mcpServers.r.headers.Authorization"))).toBe(true);
  });

  it("claude: rejects the portable PLUGIN_ROOT name, which Claude Code does not set", () => {
    const found = messages({ mcpServers: { s: { command: "node", args: ["${PLUGIN_ROOT}/mcp/server.mjs"] } } }, { flavor: "claude" });
    expect(found.some((m) => m.includes("${PLUGIN_ROOT}") && m.includes("not expanded"))).toBe(true);
  });

  it("claude: rejects a nested default and any command placeholder but the plugin root", () => {
    expect(messages({ mcpServers: { s: { command: "node", args: ["${FOO:-${BAR}}"] } } }, { flavor: "claude" }).some((m) => m.includes("nested"))).toBe(true);
    expect(messages({ mcpServers: { s: { command: "${HOME}/bin/server" } } }, { flavor: "claude" }).some((m) => m.includes("command"))).toBe(true);
  });

  it("reports a credential-named literal header in a declaration rejected for its transport", () => {
    const found = messages({ mcpServers: { r: { type: "sse", url: "https://mcp.example.test", headers: { "X-Api-Key": "abcd1234" } } } }, { flavor: "codex" });
    expect(found.some((m) => m.startsWith("mcpServers.r.headers.X-Api-Key"))).toBe(true);
  });

  it("claude: scans the inline default of a placeholder", () => {
    const found = messages({ mcpServers: { s: { command: "node", args: [`\${X:-${FAKE.github}}`] } } }, { flavor: "claude" });
    expect(found.some((m) => m.includes("GitHub token"))).toBe(true);
  });

  it("claude: a ./ command is rejected (Claude resolves it against the session, not the plugin)", () => {
    expect(messages({ mcpServers: { s: { command: "./bin/server" } } }, { flavor: "claude" }).some((m) => m.includes("command"))).toBe(true);
  });

  it("shim: an explicit null type is not read as stdio", () => {
    expect(messages({ mcpServers: { a: { type: null, command: "node" } } }, { flavor: "claude" }).some((m) => m.includes("type"))).toBe(true);
  });

  it("claude: rejects a reference to an undeclared userConfig option", () => {
    const found = messages({ mcpServers: { s: { command: "node", env: { MODE: "${user_config.missing}" } } } }, { flavor: "claude", userConfigKeys: ["mode"] });
    expect(found.some((m) => m.includes('undeclared userConfig option "missing"'))).toBe(true);
  });

  it("codex: env_vars takes variable names only, and no other client takes env_vars", () => {
    const server = (env_vars: unknown) => ({ mcpServers: { s: { command: "node", args: ["./mcp/server.mjs"], cwd: ".", env_vars } } });
    expect(messages(server(["SKILL_HEAVEN_ZERO_CUTS"]), { flavor: "codex" })).toEqual([]);
    for (const bad of ["SKILL_HEAVEN_ZERO_CUTS", [1], ["A=all"], ["${HOME}"], [FAKE.github]]) {
      expect(messages(server(bad), { flavor: "codex" }).join("\n"), JSON.stringify(bad)).toMatch(/env_vars/);
    }
    for (const flavor of ["claude", "agy"] as const) expect(messages(server(["A"]), { flavor }).join("\n")).toMatch(/env_vars: unsupported key/);
  });

  it("codex: rejects placeholders it does not expand", () => {
    const found = messages({ mcpServers: { s: { command: "node", args: ["${PLUGIN_ROOT}/server.mjs"] } } }, { flavor: "codex" });
    expect(found.some((m) => m.includes("not expanded"))).toBe(true);
  });
});

describe("MCP config validation — plugin directory gate", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  function copyPlugin() {
    dir = mkdtempSync(join(tmpdir(), "mcp-config-check-"));
    for (const f of ["mcp.json", ".mcp.json", ".codex.mcp.json", "mcp_config.json", ".claude-plugin", ".codex-plugin", "plugin.json"]) cpSync(join(PLUGIN, f), join(dir, f), { recursive: true });
    return dir;
  }

  it("fails the CLI when a shipped file embeds a secret, without printing it", () => {
    const root = copyPlugin();
    writeFileSync(
      join(root, "mcp.json"),
      JSON.stringify(stdio({ args: ["${PLUGIN_ROOT}/mcp/skill-summon.mjs"], env: { SKILL_SOURCE: "https://gaiaskilltree.com", API_KEY: FAKE.anthropic } })),
    );
    const run = spawnSync(process.execPath, [CLI, root], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/mcp\.json mcpServers\.s\.env\.API_KEY/);
    expect(run.stderr).not.toContain(FAKE.anthropic);
  });

  it("flags an unrecognised MCP declaration file and a missing portable declaration", () => {
    const root = copyPlugin();
    rmSync(join(root, "mcp.json"));
    writeFileSync(join(root, "extra.mcp.json"), JSON.stringify({ mcpServers: {} }));
    const { findings } = checkPluginMcp(root);
    expect(findings.map((f) => f.file)).toEqual(expect.arrayContaining(["extra.mcp.json", "mcp.json"]));
  });

  it("flags a Claude shim that references an option the manifest does not declare", () => {
    const root = copyPlugin();
    writeFileSync(join(root, ".mcp.json"), JSON.stringify({ mcpServers: { s: { command: "node", env: { X: "${user_config.not_declared}" } } } }));
    const { findings } = checkPluginMcp(root);
    expect(findings.some((f) => f.file === ".mcp.json" && f.message.includes("not_declared"))).toBe(true);
  });

  it("checks servers a client manifest declares inline", () => {
    const root = copyPlugin();
    const manifestPath = join(root, ".claude-plugin", "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.mcpServers = { s: { command: "node", env: { API_KEY: FAKE.anthropic } } };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const { findings } = checkPluginMcp(root);
    expect(findings.some((f) => f.file === ".claude-plugin/plugin.json" && f.path === "mcpServers.s.env.API_KEY")).toBe(true);
  });

  it("follows a manifest's path to a differently named declaration file", () => {
    const root = copyPlugin();
    const manifestPath = join(root, ".codex-plugin", "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.mcpServers = "./servers.mcp.json";
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(join(root, "servers.mcp.json"), JSON.stringify({ mcpServers: { s: { command: "node", args: [FAKE.github] } } }));
    const { checked, findings } = checkPluginMcp(root);
    expect(checked).toContain("servers.mcp.json");
    expect(findings.some((f) => f.file === "servers.mcp.json" && f.path === "mcpServers.s.args[0]")).toBe(true);
    expect(findings.some((f) => f.message.includes("unrecognised"))).toBe(false);
  });

  it("scans the file text for a credential hidden by a duplicate key", () => {
    const root = copyPlugin();
    const text = `{"mcpServers":{"s":{"command":"node","env":{"API_KEY":"${FAKE.anthropic}","API_KEY":"\${user_config.zero_cuts}"}}}}`;
    writeFileSync(join(root, ".mcp.json"), text);
    const { findings } = checkPluginMcp(root);
    expect(findings.some((f) => f.file === ".mcp.json" && f.message.includes("file text embeds a credential"))).toBe(true);
    expect(findings.map((f) => f.message).join("\n")).not.toContain(FAKE.anthropic);
  });

  it("lists a file once even when a manifest points at a well-known file", () => {
    const root = copyPlugin();
    const manifestPath = join(root, ".codex-plugin", "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.mcpServers = "./mcp_config.json";
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const { checked } = checkPluginMcp(root);
    expect(checked.filter((c) => c === "mcp_config.json")).toHaveLength(1);
  });

  it("treats a missing Claude manifest as declaring no userConfig options", () => {
    const root = copyPlugin();
    rmSync(join(root, ".claude-plugin"), { recursive: true });
    const { findings } = checkPluginMcp(root);
    expect(findings.some((f) => f.file === ".mcp.json" && f.message.includes("undeclared userConfig option"))).toBe(true);
  });

  it("rejects a manifest path that is a symlink out of the plugin", () => {
    const root = copyPlugin();
    const outside = mkdtempSync(join(tmpdir(), "mcp-config-outside-"));
    try {
      writeFileSync(join(outside, "servers.json"), JSON.stringify({ mcpServers: {} }));
      symlinkSync(join(outside, "servers.json"), join(root, "servers.json"));
      const manifestPath = join(root, ".codex-plugin", "plugin.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      manifest.mcpServers = "./servers.json";
      writeFileSync(manifestPath, JSON.stringify(manifest));
      expect(checkPluginMcp(root).findings.some((f) => f.message.includes("resolves outside the plugin"))).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("says a manifest path to a directory is not a file", () => {
    const root = copyPlugin();
    const manifestPath = join(root, ".codex-plugin", "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.mcpServers = "./.claude-plugin";
    writeFileSync(manifestPath, JSON.stringify(manifest));
    expect(checkPluginMcp(root).findings.some((f) => f.message.includes("is not a file"))).toBe(true);
  });

  it("rejects a manifest path that leaves the plugin", () => {
    const root = copyPlugin();
    const manifestPath = join(root, ".codex-plugin", "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.mcpServers = "./../elsewhere.json";
    writeFileSync(manifestPath, JSON.stringify(manifest));
    expect(checkPluginMcp(root).findings.some((f) => f.message.includes("inside the plugin"))).toBe(true);
  });
});
