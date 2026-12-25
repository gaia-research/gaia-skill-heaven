import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ZERO_CUT_REFUSAL } from "../packages/skill-summon/src/zero-cut.js";
import { isolatedEnv, missing, nextSummonCall, PERSONS_SOURCE, REFUSED, run, skillBody, sourceProblem, summonedFolders, summonProblem, summonServerIn, toolResults, typedLine, userText } from "../scripts/compat-real.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const body = skillBody("---\r\nname: summon\r\n---\r\n\r\n# Summon\r\nEvery line of it.\r\n");

// #41: the typed-command check must fail when the skill's text does not arrive.
describe("compat-check typed commands (#41)", () => {
  it("reads the body without frontmatter, whatever the line endings", () => {
    expect(body).toBe("# Summon\nEvery line of it.");
  });

  it("reads user text from both wire formats and nothing else", () => {
    expect(userText({ messages: [{ role: "system", content: "no" }, { role: "user", content: "a" }] })).toBe("a");
    expect(userText({ input: [{ role: "developer", content: [{ text: "no" }] }, { role: "user", content: [{ text: "b" }] }] })).toBe("b");
    expect(userText({})).toBe("");
  });

  const delivered = {
    pi: `<skill name="skill-heaven-runtime-summon" location="x">\n${body}\n</skill>\n\nrust review`,
    codex: `$skill-heaven:summon rust review\n<skill>\n<name>skill-heaven:summon</name>\n${body}`,
    claude: `<command-name>/skill-heaven:summon</command-name>\n<command-args>rust review</command-args>\n${body}`,
    grok: `/summon rust review\n<skill path="C:\\\\g\\skills\\summon\\SKILL.md"/>\n${body}`,
  };

  for (const [harness, text] of Object.entries(delivered)) {
    const check = (t: string) => missing(harness, "summon", "rust review", body, t);
    it(`${harness}: needs the marker, the whole text and the typed words`, () => {
      expect(check(text)).toBe("");
      expect(check(text.replace("Every line of it.", "Every line."))).toMatch(/own text/);
      expect(check(text.replaceAll("rust review", ""))).toMatch(/typed words/);
      expect(check(`${typedLine(harness, "summon", "rust review")}`)).toMatch(/in the request/);
    });
  }

  it("sees the summon server only when the request shows it running", () => {
    const grok = (text: string) => summonServerIn("grok", { messages: [{ role: "user", content: text }] });
    expect(summonServerIn("codex", { tools: [{ name: "mcp__skill_summon" }] })).toBe(true);
    expect(summonServerIn("codex", { tools: [{ name: "exec_command" }] })).toBe(false);
    expect(grok("MCP server connected:\n- skill-summon (2 tools): x")).toBe(true);
    expect(grok("MCP servers connected:\n- other (1 tool): x\n- skill-summon (2 tools): x")).toBe(true);
    expect(grok('MCP servers that failed to connect:\n- skill-summon ("handshake failed")')).toBe(false);
  });

  // #374: the variable must reach the server, and a missing answer must not pass for either case.
  it("tells a refusal by the zero cut from any other tool result", () => {
    expect(ZERO_CUT_REFUSAL).toContain(REFUSED);
    const answered = '{"query":"rust review","summoned":[],"previewed":[]}';
    expect(summonProblem("all", ["searching", `Failed to call summon: ${ZERO_CUT_REFUSAL}`])).toBe("");
    expect(summonProblem("all", [answered])).toMatch(/did not refuse/);
    expect(summonProblem("all", [])).toMatch(/did not refuse/);
    expect(summonProblem(undefined, [answered])).toBe("");
    expect(summonProblem(undefined, ['{ "error": { "name": "FetchError" } }'])).toBe("");
    expect(summonProblem(undefined, ["Failed to call summon: Could not fetch Gaia projection https://gaiaskilltree.com/graph/gaia.json: fetch failed"])).toBe("");
    expect(summonProblem(undefined, [ZERO_CUT_REFUSAL])).toMatch(/without the cut/);
    expect(summonProblem(undefined, ["user denied the tool call"])).toMatch(/no answer/);
  });

  // #378
  it("sees whether the server used the person's address", () => {
    expect(sourceProblem(["searching", `Could not fetch Gaia projection ${PERSONS_SOURCE}/graph/gaia.json`])).toBe("");
    expect(sourceProblem(['{"source":"https://gaiaskilltree.com","summoned":[]}'])).toMatch(/did not use it/);
    expect(sourceProblem([])).toMatch(/nothing/);
  });

  it("reads tool results from every wire format", () => {
    expect(toolResults({ messages: [{ role: "user", content: "no" }, { role: "tool", content: "a" }] })).toEqual(["a"]);
    expect(toolResults({ input: [{ type: "function_call_output", output: "b" }, { type: "function_call_output", output: [{ text: "c" }] }] })).toEqual(["b", "c"]);
    const claude = [{ role: "user", content: "no" }, { role: "assistant", content: [{ type: "tool_use" }] }, { role: "user", content: [{ type: "tool_result", content: "d" }, { type: "tool_result", content: [{ text: "e" }] }, { type: "text", text: "no" }] }];
    expect(toolResults({ messages: claude })).toEqual(["d", "e"]);
    expect(toolResults({})).toEqual([]);
  });

  it("has the stand-in make one summon call, after Grok's search shows the tool", () => {
    const tools = [{ function: { name: "search_tool" } }];
    const called = (name: string, content: string) => [{ role: "assistant", tool_calls: [{ function: { name } }] }, { role: "tool", content }];
    const grok = (...messages: object[]) => nextSummonCall("grok", { tools, messages });
    expect(grok()?.name).toBe("search_tool");
    expect(grok(...called("search_tool", "partial"))?.name).toBe("search_tool");
    expect(grok(...called("search_tool", '"skill-summon__summon"'))?.name).toBe("use_tool");
    expect(grok(...called("search_tool", '"skill-summon__summon"'), ...called("use_tool", "done"))).toBeUndefined();
    expect(nextSummonCall("grok", { messages: [] })).toBeUndefined();

    const codex = { tools: [{ name: "mcp__skill_summon" }] };
    expect(nextSummonCall("codex", codex)).toMatchObject({ namespace: "mcp__skill_summon", name: "summon" });
    expect(nextSummonCall("codex", { ...codex, input: [{ type: "function_call_output", output: "done" }] })).toBeUndefined();
    expect(nextSummonCall("codex", { tools: [] })).toBeUndefined();

    const summon = "mcp__skill-summon__summon";
    const claude = (names: string[], ...used: string[]) => nextSummonCall("claude", { tools: names.map((name) => ({ name })), messages: used.map((name) => ({ role: "assistant", content: [{ type: "tool_use", name }] })) }, { query: "x" });
    expect(claude(["ToolSearch"])).toMatchObject({ name: "ToolSearch", args: { query: `select:${summon}` } });
    expect(claude(["ToolSearch", summon], "ToolSearch")).toEqual({ name: summon, args: { query: "x" } });
    expect(claude(["ToolSearch", summon], "ToolSearch", summon)).toBeUndefined();
    expect(claude([])).toBeUndefined();
  });

  it("finds the summoned folders in a result, also when the program escaped or cut it", () => {
    const folder = "C:\\Users\\José 日本\\skill-summon-session-a\\skills\\x";
    const result = JSON.stringify({ summoned: [{ path: folder }], arbor: { path: "docs/graph" } }, null, 2);
    expect(summonedFolders(result)).toEqual([folder]);
    expect(summonedFolders(`Output:\n${result.slice(0, -30)}…9 tokens truncated…`)).toEqual([folder]);
    expect(summonedFolders('{"summoned":[],"previewed":[{"name":"x"}]}')).toEqual([]);
  });

  it("types codex commands the only way codex accepts", () => {
    expect(typedLine("codex", "skill-hell", "high")).toBe("$skill-heaven:skill-hell high");
    expect(typedLine("grok", "skill-zero", "")).toBe("/skill-zero");
    expect(typedLine("claude", "summon", "x")).toBe("/skill-heaven:summon x");
  });

  it("passes on no key, token or proxy, and points every home at the sandbox", () => {
    const env = isolatedEnv("/sandbox", { Path: "p", OPENAI_API_KEY: "k", GITHUB_TOKEN: "t", HTTPS_PROXY: "u", HOME: "/real", CODEX_HOME: "/real" });
    expect(env.Path).toBe("p");
    for (const name of ["OPENAI_API_KEY", "GITHUB_TOKEN", "HTTPS_PROXY"]) expect(env[name]).toBeUndefined();
    for (const name of ["HOME", "USERPROFILE", "APPDATA", "CODEX_HOME", "PI_CODING_AGENT_DIR", "GROK_HOME"]) expect(env[name]).toContain("sandbox");
    expect(env.HOMEDRIVE).toBeUndefined();
    expect(isolatedEnv("D:\\a b", {})).toMatchObject({ HOMEDRIVE: "D:", HOMEPATH: "\\a b" });
  });

  it("kills a program that hangs", async () => {
    const env = isolatedEnv("/sandbox");
    const r = await run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { env, timeout: 500 });
    expect(r.timedOut).toBe(true);
    expect(r.status).not.toBe(0);
  });

  it("the Windows and macOS job installs the same pins the Linux jobs block on", () => {
    const wf = readFileSync(resolve(REPO, ".github/workflows/harness-compat.yml"), "utf8");
    const job = wf.slice(wf.indexOf("\n  platforms:\n"));
    expect(job).toContain("os: [windows-latest, macos-latest]");
    for (const [harness, pkg] of [["pi", "@earendil-works/pi-coding-agent"], ["codex", "@openai/codex"], ["grok", "@xai-official/grok"]]) {
      const pin = new RegExp(`\\n  ${harness}:\\n[\\s\\S]*?version: '([\\d.]+)'[^\\n]*\\n\\s+pinned: true`).exec(wf)?.[1];
      expect(job).toContain(`npm install -g ${pkg}@${pin}\n`);
      expect(job).toContain(`node scripts/compat-check.mjs ${harness} --pin ${pin}\n`);
    }
    const claude = /\n  claude-code:\n[\s\S]*?version: '([\d.]+)'[^\n]*\n\s+pinned: true/.exec(wf)?.[1];
    expect(job).toContain(`npm install -g @anthropic-ai/claude-code@${claude}\n`);
    expect(job).toContain("run: node scripts/compat-launchers.mjs\n");
    expect(job).not.toContain("continue-on-error");
  });
});
