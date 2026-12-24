// Typed commands against the REAL Pi, Codex and Grok programs (#41, #35). Used by
// compat-check.mjs. Each one installs the plugin, types the five Skill Heaven commands, and
// reads what the program sent to a stand-in model server in this process.
//
// This is "real program, stand-in model": no login, no real model, so never a session. A
// command passes only when the skill's own text, read from this checkout, is in the request.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { tsImport } from "tsx/esm/api";

/** The launch helper the doors use: finds an npm `.cmd` shim on Windows without cmd.exe (#41). */
const { harnessInvocation } = await tsImport("../packages/core/src/spawn.ts", import.meta.url);

export const TYPED_HARNESSES = ["pi", "codex", "grok"];

/** What is typed after the command name, so the person's own words are checked too. */
const COMMANDS = [
  ["summon", "rust review"],
  ["skill-zero", ""],
  ["skill-heaven", "low"],
  ["skill-hell", "high"],
  ["skill-ultra", ""],
];

/** Variables a program needs to start. Keys, tokens and proxy settings are never passed on. */
const KEEP = new Set(["PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "TERM", "CI"]);

/** An environment that points every harness at a throwaway home. */
export function isolatedEnv(/** @type {string} */ sandbox, /** @type {NodeJS.ProcessEnv} */ from = process.env) {
  const env = /** @type {Record<string, string>} */ (Object.fromEntries(Object.entries(from).filter(([key]) => KEEP.has(key.toUpperCase()))));
  Object.assign(env, {
    HOME: sandbox,
    USERPROFILE: sandbox,
    APPDATA: join(sandbox, "appdata"),
    LOCALAPPDATA: join(sandbox, "localappdata"),
    XDG_CONFIG_HOME: join(sandbox, "xdg"),
    CODEX_HOME: join(sandbox, "codex"),
    PI_CODING_AGENT_DIR: join(sandbox, "pi"),
    PI_OFFLINE: "1",
    GROK_HOME: join(sandbox, "grok"),
    HERMES_HOME: join(sandbox, "hermes"),
    NO_PROXY: "127.0.0.1,localhost",
  });
  // On Windows Node gives a child these two from its own environment when they are missing, and git
  // looks for its settings there before it looks in USERPROFILE.
  if (/^[a-z]:/i.test(sandbox)) Object.assign(env, { HOMEDRIVE: sandbox.slice(0, 2), HOMEPATH: sandbox.slice(2) });
  return env;
}

/**
 * Runs a program found on PATH. It never hangs: at the timeout, and when `until` resolves, the
 * running program is killed with its children (Linux and macOS: its process group, SIGKILL;
 * Windows: `taskkill /t /f`). `endInputAfter` keeps stdin open that long.
 *
 * What a program leaves behind when it exits by itself is only partly cleared. On Linux and
 * macOS, what is still in its group is killed; a child that started its own session survives.
 * On Windows nothing can be found once the parent is gone, so a leftover child survives and can
 * keep files in the sandbox open (a cleanup warning, not a failed check).
 *
 * @param {string} command
 * @param {string[]} args
 * @param {{ env: Record<string, string>, cwd?: string, timeout?: number, input?: string, endInputAfter?: number, until?: Promise<unknown> }} options
 * @returns {Promise<{ status: number | null, stdout: string, stderr: string, timedOut: boolean }>}
 */
export function run(command, args, { env, cwd, timeout = 60_000, input, endInputAfter = 0, until }) {
  return new Promise((done) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    /** @type {import("node:child_process").ChildProcessWithoutNullStreams} */
    let child;
    try {
      const call = harnessInvocation(command, args, { env });
      child = spawn(call.command, call.args, { env, cwd, detached: process.platform !== "win32", stdio: "pipe" });
    } catch (error) {
      done({ status: null, stdout, stderr: String(error), timedOut });
      return;
    }
    const killTree = () => {
      if (child.pid === undefined) return;
      try {
        if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        // After the exit Windows may have given the id to another program: leave it alone.
        else if (child.exitCode === null && child.signalCode === null) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { timeout: 10_000 });
      } catch {
        /* already gone */
      }
    };
    const finish = (/** @type {number | null} */ status) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      clearTimeout(closeInput);
      killTree();
      for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
      done({ status, stdout, stderr, timedOut });
    };
    const limit = setTimeout(() => {
      timedOut = true;
      killTree();
      setTimeout(() => finish(null), 5_000).unref();
    }, timeout);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.stdin.on("error", () => {});
    if (input) child.stdin.write(input);
    const closeInput = until ? undefined : setTimeout(() => child.stdin.end(), endInputAfter);
    until?.then(() => {
      if (settled) return;
      killTree();
    });
    child.on("error", (error) => {
      stderr += String(error);
      finish(null);
    });
    // `close` waits for the pipes, which a left-behind child can hold open.
    child.on("exit", (status) => setTimeout(() => finish(status), 2_000).unref());
    child.on("close", (status) => finish(status));
  });
}

/** The last line a program printed, for a failure message. */
export const lastLine = (/** @type {{ stdout: string, stderr: string, timedOut: boolean }} */ r) =>
  r.timedOut ? "timed out" : (`${r.stdout}\n${r.stderr}`.trim().split("\n").at(-1) ?? "").slice(0, 300);

/** A SKILL.md without its frontmatter: the text every harness must deliver. */
export function skillBody(/** @type {string} */ text) {
  return text.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

/** The user-role text in one model request, in either wire format. */
export function userText(/** @type {any} */ request) {
  return [...(request?.messages ?? []), ...(request?.input ?? [])]
    .filter((message) => message?.role === "user")
    .flatMap((message) => (typeof message.content === "string" ? [message.content] : (message.content ?? []).map((/** @type {any} */ part) => part?.text ?? "")))
    .join("\n")
    .replace(/\r\n/g, "\n");
}

/** What is wrong with a request for one typed command, or "" when the command arrived. */
export function missing(/** @type {string} */ harness, /** @type {string} */ name, /** @type {string} */ args, /** @type {string} */ body, /** @type {string} */ text) {
  const marker = {
    pi: `<skill name="skill-heaven-runtime-${name}"`,
    codex: `<name>skill-heaven:${name}</name>`,
    grok: `/skills/${name}/SKILL.md`,
    claude: `<command-name>${typedLine("claude", name, "")}</command-name>`,
  }[harness];
  if (!(harness === "grok" ? text.replace(/\\+/g, "/") : text).includes(/** @type {string} */ (marker))) return `no ${marker} in the request`;
  if (!body || !text.includes(body)) return "the skill's own text did not arrive";
  // Pi puts the arguments after the skill block; Codex and Grok also send the typed line.
  const typed = { pi: args && `</skill>\n\n${args}`, codex: typedLine("codex", name, args), grok: typedLine("grok", name, args), claude: args && `<command-args>${args}</command-args>` }[harness];
  if (typed && !text.includes(typed)) return "the typed words did not arrive";
  return "";
}

/**
 * Whether a request shows the plugin's summon server running: Codex lists its tools, Grok says
 * it connected. Pi's adapter lists its `summon` tool without starting the server, so a missing
 * server cannot be seen there.
 */
export function summonServerIn(/** @type {string} */ harness, /** @type {any} */ request) {
  if (harness === "codex") return (request?.tools ?? []).some((/** @type {any} */ tool) => tool?.name === "mcp__skill_summon");
  return /MCP servers? connected:\n(?:- [^\n]*\n)*?- skill-summon \(/.test(userText(request));
}

/** Part of the server's constant refusal (ZERO_CUT_REFUSAL), in every release that has one. */
export const REFUSED = "nothing was summoned. zero_cuts = all is configured";

/** What is wrong with the tool results of one summon run, or "" when the zero cut did its job. */
export function summonProblem(/** @type {string | undefined} */ cut, /** @type {string[]} */ results) {
  const refused = results.some((text) => text.includes(REFUSED));
  if (cut === "all") return refused ? "" : `the server did not refuse; it answered: ${(results.at(-1) ?? "nothing").replace(/\s+/g, " ").slice(0, 160)}`;
  if (refused) return "the server refused without the cut";
  // Its own result or its own error (a source it cannot reach): either way it got past the cut.
  return results.some((text) => /"previewed"\s*:|"error"\s*:\s*\{\s*"name"/.test(text)) ? "" : "no answer from the summon server";
}

/** An address nothing listens on: the server names it when it cannot be reached. */
export const PERSONS_SOURCE = "http://127.0.0.1:9";

/** What is wrong with one summon run whose person had set SKILL_SOURCE, or "" when the server used it. */
export function sourceProblem(/** @type {string[]} */ results) {
  return results.some((text) => text.includes(PERSONS_SOURCE)) ? "" : `the server did not use it; it answered: ${(results.at(-1) ?? "nothing").replace(/\s+/g, " ").slice(0, 160)}`;
}

/** How a person types a command in each harness. Codex refuses a leading `/`. */
export function typedLine(/** @type {string} */ harness, /** @type {string} */ name, /** @type {string} */ args) {
  return `${{ codex: "$skill-heaven:", claude: "/skill-heaven:" }[harness] ?? "/"}${name}${args ? ` ${args}` : ""}`;
}

/** What the stand-in model answers, so print mode can be checked for the reply. */
const REPLY = "STAND-IN-OK";

/** @typedef {{ name: string, namespace?: string, args: object }} ToolCall */

/** The tool results in one model request, oldest first, in every wire format. */
export function toolResults(/** @type {any} */ request) {
  const results = [
    ...(request?.messages ?? []).filter((/** @type {any} */ m) => m?.role === "tool").map((/** @type {any} */ m) => m.content),
    ...(request?.input ?? []).filter((/** @type {any} */ i) => i?.type === "function_call_output").map((/** @type {any} */ i) => i.output),
    ...(request?.messages ?? []).flatMap((/** @type {any} */ m) => (Array.isArray(m?.content) ? m.content : [])).filter((/** @type {any} */ part) => part?.type === "tool_result").map((/** @type {any} */ part) => part.content),
  ];
  return results.map((content) => (typeof content === "string" ? content : (content ?? []).map((/** @type {any} */ part) => part?.text ?? "").join("\n")));
}

/** The folders of the skills that one summon result delivered. Codex cuts the middle out of a long result, so it is not read as one JSON text. */
export function summonedFolders(/** @type {string} */ text) {
  return [...text.matchAll(/"path"\s*:\s*("(?:[^"\\]|\\.)*")/g)].map((match) => String(JSON.parse(match[1]))).filter((path) => path.includes("skill-summon-session-"));
}

/**
 * The tool call the stand-in makes next to get one summon out of the program, or undefined when
 * it is done. By default it asks for a preview, so nothing is written even when the server answers.
 * @returns {ToolCall | undefined}
 */
export function nextSummonCall(/** @type {string} */ harness, /** @type {any} */ request, /** @type {object} */ args = { query: "rust review", preview: true }) {
  const results = toolResults(request);
  if (harness === "pi") return results.length === 0 ? { name: "summon", args } : undefined;
  if (harness === "codex") {
    return results.length === 0 && summonServerIn("codex", request) ? { name: "summon", namespace: "mcp__skill_summon", args } : undefined;
  }
  if (harness === "claude") {
    // Claude Code shows a server's tool only after ToolSearch, and not before the server has connected.
    const name = "mcp__skill-summon__summon";
    const called = (request?.messages ?? []).flatMap((/** @type {any} */ m) => (Array.isArray(m?.content) ? m.content : [])).filter((/** @type {any} */ part) => part?.type === "tool_use").map((/** @type {any} */ part) => part.name);
    if (called.includes(name)) return undefined;
    if ((request?.tools ?? []).some((/** @type {any} */ tool) => tool?.name === name)) return { name, args };
    const offered = (request?.tools ?? []).some((/** @type {any} */ tool) => tool?.name === "ToolSearch");
    return offered && called.length < 40 ? { name: "ToolSearch", args: { query: `select:${name}`, max_results: 1 } } : undefined;
  }
  // Grok calls a plugin's tool through `use_tool`, once `search_tool` shows it. Its first request
  // can go out before the server has connected, so an empty search is repeated for a while.
  const calls = (request?.messages ?? []).flatMap((/** @type {any} */ m) => m?.tool_calls ?? []).map((/** @type {any} */ call) => call?.function?.name);
  if (calls.at(-1) === "use_tool") return undefined;
  if (results.at(-1)?.includes("skill-summon__summon")) return { name: "use_tool", args: { tool_name: "skill-summon__summon", tool_input: args } };
  const offered = (request?.tools ?? []).some((/** @type {any} */ tool) => tool?.function?.name === "search_tool");
  return offered && calls.length < 40 ? { name: "search_tool", args: { query: "skill-summon summon" } } : undefined;
}

/**
 * A model that answers REPLY, for Grok and Pi (chat completions), Codex (responses) and Claude
 * Code (messages). While
 * `script` is set, it makes the tool calls that function returns first.
 */
export async function standInModel() {
  /** @type {any[]} */
  const requests = [];
  /** @type {((request: any) => ToolCall | undefined) | undefined} */
  let script;
  let calls = 0;
  let heard = () => {};
  const server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (req.method !== "POST") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"data":[],"models":[]}');
        return;
      }
      let request;
      try {
        request = JSON.parse(body);
        requests.push(request);
      } catch {
        /* not a model request */
      }
      const call = script?.(request);
      const id = `call_${++calls}`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (req.url?.endsWith("/responses")) {
        const item = call
          ? { type: "function_call", id: `f${id}`, call_id: id, name: call.name, namespace: call.namespace, arguments: JSON.stringify(call.args) }
          : { type: "message", role: "assistant", id: "m", content: [{ type: "output_text", text: REPLY }] };
        const events = [
          { type: "response.created", response: { id: "r" } },
          { type: "response.output_item.done", item },
          { type: "response.completed", response: { id: "r", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: null, output_tokens_details: null } } },
        ];
        res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
      } else if (req.url?.includes("/messages")) {
        const message = { id: "m", type: "message", role: "assistant", model: "standin", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
        const events = [
          { type: "message_start", message },
          { type: "content_block_start", index: 0, content_block: call ? { type: "tool_use", id: `tool${id}`, name: call.name, input: {} } : { type: "text", text: "" } },
          { type: "content_block_delta", index: 0, delta: call ? { type: "input_json_delta", partial_json: JSON.stringify(call.args) } : { type: "text_delta", text: REPLY } },
          { type: "content_block_stop", index: 0 },
          { type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
          { type: "message_stop" },
        ];
        res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
      } else {
        const chunk = (/** @type {object} */ choice) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`;
        const delta = call ? { tool_calls: [{ index: 0, id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { content: REPLY };
        const answer = `${chunk({ delta: { role: "assistant", ...delta } })}${chunk({ delta: {}, finish_reason: call ? "tool_calls" : "stop" })}data: [DONE]\n\n`;
        // Half a second between searches gives the summon server time to connect.
        setTimeout(() => res.end(answer), call?.name === "search_tool" ? 500 : 0);
      }
      heard();
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    use: (/** @type {typeof script} */ next) => (script = next),
    /** Forgets earlier requests; resolves at the next one. */
    next: () => {
      requests.length = 0;
      return new Promise((done) => (heard = () => done(undefined)));
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/**
 * How each harness is pointed at the stand-in, given the plugin, and typed into.
 * @type {Record<string, {
 *   configure: (env: Record<string, string>, url: string) => void,
 *   installs: (source: string) => string[][],
 *   modes: [string, string[], ("print" | "json")?][],
 *   warmUp?: string[],
 *   callTools?: string[],
 * }>}
 */
const HARNESS = {
  pi: {
    configure: (env, url) => {
      const model = { id: "standin", name: "standin", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000 };
      mkdirSync(env.PI_CODING_AGENT_DIR, { recursive: true });
      writeFileSync(join(env.PI_CODING_AGENT_DIR, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: url, api: "openai-completions", apiKey: "stand-in", models: [model] } } }));
    },
    installs: (source) => [["install", join(source, "plugins", "skill-heaven"), "--approve"]],
    modes: [
      ["--mode rpc, skills on", []],
      ["--mode rpc, --no-skills", ["--no-skills"]],
      // The process exits by itself here: the command has to hold it until the turn ends (#371).
      ["pi -p, skills on", [], "print"],
      ["pi -p, --no-skills", ["--no-skills"], "print"],
      ["--mode json, skills on", [], "json"],
      ["--mode json, --no-skills", ["--no-skills"], "json"],
    ],
    callTools: ["--no-session", "--approve", "--provider", "standin", "--model", "standin", "-p", "summon a skill"],
  },
  codex: {
    configure: (env, url) => {
      mkdirSync(env.CODEX_HOME, { recursive: true });
      writeFileSync(join(env.CODEX_HOME, "config.toml"), `model = "standin"\nmodel_provider = "standin"\n[analytics]\nenabled = false\n[model_providers.standin]\nname = "standin"\nbase_url = "${url}"\nwire_api = "responses"\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
    },
    installs: (source) => [["plugin", "marketplace", "add", source], ["plugin", "add", "skill-heaven@gaia-skill-heaven"]],
    modes: [["codex exec", []]],
    callTools: ["exec", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox", "summon a skill"],
  },
  grok: {
    configure: (env, url) => {
      mkdirSync(env.GROK_HOME, { recursive: true });
      writeFileSync(join(env.GROK_HOME, "config.toml"), `[models]\ndefault = "standin"\n[model.standin]\nmodel = "standin"\nbase_url = "${url}"\napi_key = "stand-in"\ncontext_window = 128000\n`);
    },
    installs: (source) => [["plugin", "install", join(source, "plugins", "skill-heaven"), "--trust"]],
    modes: [["grok -p", []]],
    // Grok's first headless run on a Windows CI runner took 34 to 41 s of a command's 90 s, and
    // later ones under 1 s. One unscored run takes that cost, with more room of its own.
    warmUp: ["-p", "warm up", "-m", "standin"],
    callTools: ["-p", "summon a skill", "-m", "standin", "--always-approve"],
  },
};

/**
 * @param {{ harness: string, repo: string, source: string, sandbox: string, env: Record<string, string>,
 *   report: (level: string, name: string, ok: boolean, detail?: string) => void }} options
 * `source` is what gets installed (this checkout, or a broken copy of it); the text that must
 * arrive is always read from `repo`.
 */
export async function checkTypedCommands({ harness, repo, source, sandbox, env, report }) {
  const spec = HARNESS[harness];
  const model = await standInModel();
  const cwd = join(sandbox, "work");
  mkdirSync(cwd, { recursive: true });
  try {
    spec.configure(env, model.url);
    for (const args of spec.installs(source)) {
      const r = await run(harness, args, { env, cwd, timeout: 120_000 });
      report("structural", `real ${harness}: \`${harness} ${args.slice(0, 3).filter((a) => a !== source && !a.startsWith(source)).join(" ")}\` accepts the plugin`, r.status === 0, r.status === 0 ? "" : lastLine(r));
    }
    if (spec.warmUp) await run(harness, spec.warmUp, { env, cwd, timeout: 180_000 });
    const skills = harness === "pi" ? join("dev.skill-heaven.pi", "skills") : "skills";
    let server = false;
    for (const [mode, flags, print] of spec.modes) {
      for (const [name, args] of COMMANDS) {
        const body = skillBody(readFileSync(join(repo, "plugins", "skill-heaven", skills, name, "SKILL.md"), "utf8"));
        const line = typedLine(harness, name, args);
        const heard = model.next();
        const options = { env, cwd, timeout: 90_000 };
        // Over RPC, Pi stays up, so it is stopped once the stand-in has the request.
        const pi = ["--no-session", "--approve", "--provider", "standin", "--model", "standin", ...(flags ?? [])];
        const r =
          harness === "pi"
            ? print
              ? await run("pi", [...pi, ...(print === "print" ? ["-p", line] : ["--mode", "json", line])], options)
              : await run("pi", ["--mode", "rpc", ...pi], { ...options, input: `${JSON.stringify({ id: "1", type: "prompt", message: line })}\n`, until: heard })
            : harness === "codex"
              ? await run("codex", ["exec", "--skip-git-repo-check", line], options)
              : await run("grok", ["-p", line, "-m", "standin"], options);
        server ||= harness !== "pi" && model.requests.some((request) => summonServerIn(harness, request));
        const problems = model.requests.map((request) => missing(harness, name, args, body, userText(request)));
        const sent = problems.includes("");
        const printed = !print || (r.status === 0 && r.stdout.includes(REPLY));
        report("structural", `real ${harness}, stand-in model, ${mode}: typed ${line} sends the skill's text${print ? " and prints the reply" : ""}`, sent && printed, sent ? (printed ? "" : `no reply printed; exit ${r.status}; ${lastLine(r)}`) : (problems.find((p) => !p.startsWith("no ")) ?? problems[0] ?? `no model request; ${lastLine(r)}`));
      }
    }
    // Any request counts: Grok can send its first one before the server has connected.
    if (harness !== "pi") report("structural", `real ${harness}, stand-in model: the plugin's summon server starts`, server, server ? "" : "no request showed it");
    if (spec.callTools) {
      // The zero cut (#374): `all` in the person's environment must reach the plugin's server.
      model.use((request) => nextSummonCall(harness, request));
      for (const cut of ["all", undefined]) {
        model.next();
        const r = await run(harness, spec.callTools, { env: { ...env, ...(cut ? { SKILL_HEAVEN_ZERO_CUTS: cut } : {}) }, cwd, timeout: 90_000 });
        const problem = summonProblem(cut, model.requests.flatMap(toolResults));
        report("structural", `real ${harness}, stand-in model: SKILL_HEAVEN_ZERO_CUTS ${cut ? `= ${cut}: the server refuses` : "unset: the server answers"} a summon`, !problem, problem && `${problem}; ${lastLine(r)}`);
      }
      // The same for the address it reads skills from (#378).
      model.next();
      const r = await run(harness, spec.callTools, { env: { ...env, SKILL_SOURCE: PERSONS_SOURCE }, cwd, timeout: 90_000 });
      const problem = sourceProblem(model.requests.flatMap(toolResults));
      report("structural", `real ${harness}, stand-in model: SKILL_SOURCE is the address the server reads`, !problem, problem && `${problem}; ${lastLine(r)}`);
    }
  } finally {
    model.close();
  }
}
