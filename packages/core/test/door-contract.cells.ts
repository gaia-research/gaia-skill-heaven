// Door contract (#33), second half: in-session commands, statusline, session
// isolation and degraded states. Same rules as the first half: subprocess, temp
// HOME, stubbed harness. Evidence class: stubbed launch, never a real session.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, delimiter, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "vitest";
import { SURFACES, type DoorSpec } from "./door-contract.doors.js";
import { skillSource } from "./door-contract.source.js";
import {
  HOME_SEED,
  REPO,
  SKILL_FIXTURE,
  WINDOWS,
  doorBin,
  posixShell,
  runDoor,
  sessionDirs,
  snapshot,
  type Run,
  type Sandbox,
} from "./door-contract.sandbox.js";

export const SESSION_CELLS = [
  "session-commands-mounted",
  "session-commands-mcp-tools",
  "session-commands-only-at-zero",
  "session-copy-is-real",
  "summon-missing-is-said",
  "statusline-from-receipt",
  "statusline-neutralises-untrusted",
  "concurrent-sessions-isolated",
  "signal-cleans-session",
  "signal-to-launcher-only",
  "signal-before-launch",
  "harness-missing-fails-closed",
  "harness-exit-propagates",
  "discovery-failure-refuses",
  "malformed-user-settings",
  "absent-user-config-launches",
  "unreadable-status-file",
] as const;
export type SessionCell = (typeof SESSION_CELLS)[number];

export const SESSION_CELL_DOCS: Record<SessionCell, string> = {
  "session-commands-mounted":
    "the command or extension files the default-rung plan mounts exist at that path, parse and run, and cover the five surfaces the descriptor declares (undeclared ones are asserted absent).",
  "session-commands-mcp-tools":
    "tools declared by the mounted commands equal the `tools/list` of the bundled MCP server the plan admits.",
  "session-copy-is-real":
    "with the installed plugin folder, a folder and a file inside it being links, read-only files, and `$HOME` in the install path, the session gets real, writable files, and the installed files stay as they were. On Windows no file is a link: making one needs a privilege there.",
  "session-commands-only-at-zero":
    "the plugin copy is in the `zero` plan and in no other: not at `floor` (the benchmark arm), `low` or `native`, and not without the argv it needs.",
  "summon-missing-is-said":
    "with no plugin folder beside the launcher, or no way to add it, `zero` still launches, says on stderr that /summon is not there, and `--help` sends people to the harness with the plugin installed (or, where an installed plugin also loads in the door's session, says how to install it); `floor` and `native` say nothing.",
  "statusline-from-receipt":
    "the statusline command from the session settings, run while the session is live and given only the harness session id on stdin, renders the launcher manifest plus the receipt the bundled summon engine wrote for that id.",
  "statusline-neutralises-untrusted": "ANSI, OSC, control and bidi characters in a skill name never reach the statusline.",
  "concurrent-sessions-isolated":
    "two live launches of one door get distinct session dirs, neither sees the other's sentinel, both dirs are removed (one harness exits 0, the other 7).",
  "signal-cleans-session":
    "SIGINT, SIGTERM or SIGHUP to the door's process group, with a harness that takes 0.7s to shut down, leaves no session dir.",
  "signal-to-launcher-only":
    "each of those signals, sent only to the launcher's own process, reaches the harness once; the launcher waits for it and returns its status, and leaves nothing behind.",
  "signal-before-launch":
    "each of those signals, arriving after the session dir exists and before the harness starts, ends the door with 128 + its number: no harness, no session dir.",
  "harness-missing-fails-closed": "with no harness on PATH the door exits non-zero, names it, and leaves no session dir.",
  "harness-exit-propagates": "a harness exit status is returned as is (128 + the number for a signal death), with one launch and no retry.",
  "discovery-failure-refuses": "a failing pre-launch skill enumeration refuses the launch; the harness is not started unfiltered.",
  "malformed-user-settings":
    "unparseable user settings either refuse the launch by name (the door reads them) or leave the composed argv and env unchanged.",
  "absent-user-config-launches": "an empty HOME (no settings, no credential file) launches with the same argv as a configured one.",
  "unreadable-status-file": "an absent, unreadable or malformed status file is reported as unknown, never as a posture or a zero count.",
};

type Check = (sb: Sandbox, door: DoorSpec) => Promise<void>;

const record = (sb: Sandbox, door: DoorSpec, name: string): string => join(sb.records, `${door.harness}.${name}`);
const read = (path: string): string => readFileSync(path, "utf8");
const launched = (sb: Sandbox, door: DoorSpec): boolean => existsSync(record(sb, door, "args"));
const forget = (sb: Sandbox): void => {
  for (const n of readdirSync(sb.records)) rmSync(join(sb.records, n), { force: true });
};

const curatedArgs = (door: DoorSpec): string[] => ["--level", "low", "--skill", SKILL_FIXTURE, ...(door.lowArgs ?? [])];
const sessionArgs = (door: DoorSpec): string[] =>
  door.session.args === "default" ? [] : door.session.args === "curated" ? curatedArgs(door) : door.session.args;

interface Plan {
  argv: string[];
  env: Record<string, string>;
  fsPlan: Array<{ kind: string; path?: string; contents?: string; from?: string; to?: string }>;
  settings?: Record<string, unknown>;
}

async function printPlan(sb: Sandbox, door: DoorSpec, args: string[] = []): Promise<Plan> {
  const r = await runDoor(sb, door, [...args, "--print"]);
  expect(r.code, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Plan;
}

const after = (argv: string[], flag: string): string => {
  const i = argv.indexOf(flag);
  expect(i, `plan has no ${flag}`).toBeGreaterThanOrEqual(0);
  return argv[i + 1]!;
};

async function until(what: string, test: () => boolean, ms = 30_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

function start(sb: Sandbox, door: DoorSpec, args: string[], env: NodeJS.ProcessEnv, detached = false, bin = doorBin(door)) {
  const child: ChildProcess = spawn(process.execPath, [bin, ...args], {
    env: { ...sb.env, ...env },
    cwd: sb.root,
    stdio: ["ignore", "ignore", "pipe"],
    detached,
  });
  let stderr = "";
  child.stderr!.on("data", (d) => (stderr += String(d)));
  const done = new Promise<Run>((resolve) =>
    child.on("close", (code) => resolve({ code: code ?? -1, stdout: "", stderr })),
  );
  return { child, done };
}

// ---------------------------------------------------------------------------
// In-session commands
// ---------------------------------------------------------------------------

function frontmatter(path: string): { fields: Record<string, string>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(path).replace(/\r\n/g, "\n"));
  expect(match, `${path} has no frontmatter`).not.toBeNull();
  const fields: Record<string, string> = {};
  for (const line of match![1]!.split("\n")) {
    const colon = line.indexOf(":");
    expect(colon, `${path}: unparsable frontmatter line ${line}`).toBeGreaterThan(0);
    fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  return { fields, body: match![2]! };
}

interface McpServer {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

function mountedServer(plan: Plan): McpServer {
  const op = plan.fsPlan.find((o) => o.kind === "write" && o.path?.endsWith("door-mcp.json"));
  expect(op?.contents, "plan writes no MCP config").toBeDefined();
  const servers = (JSON.parse(op!.contents!) as { mcpServers: Record<string, McpServer> }).mcpServers;
  expect(Object.keys(servers)).toEqual(["skill-summon"]);
  return servers["skill-summon"]!;
}

/** Speak MCP to the server the plan admits and return its replies by id. */
async function mcp(sb: Sandbox, server: McpServer, env: NodeJS.ProcessEnv, method: string, params: object): Promise<any> {
  const child = spawn(process.execPath, server.args, {
    env: { ...sb.env, ...server.env, ...env },
    cwd: sb.root,
    stdio: ["pipe", "pipe", "ignore"],
  });
  let out = "";
  child.stdout.on("data", (d) => (out += String(d)));
  const send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  send({ id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "contract", version: "0" } } });
  send({ method: "notifications/initialized" });
  send({ id: 2, method, params });
  const reply = () =>
    out
      .split("\n")
      .slice(0, -1)
      .map((l) => JSON.parse(l) as { id?: number; result?: unknown })
      .find((m) => m.id === 2);
  try {
    await until(`MCP ${method}`, () => reply() !== undefined);
    return reply()!.result;
  } finally {
    child.kill();
  }
}

type SessionCopy = Extract<DoorSpec["commands"], { kind: "session-copy" }>;

const PLUGIN = join(REPO, "plugins", "skill-heaven");

/** Launch the door, and look into its session dir while the stub harness is running. */
async function withSession<T>(sb: Sandbox, door: DoorSpec, args: string[], env: NodeJS.ProcessEnv, look: (session: string) => Promise<T>, bin?: string): Promise<T> {
  forget(sb);
  const run = start(sb, door, args, { ...env, STUB_SESSION_ENV: door.session.env, STUB_HOLD: "look" }, false, bin);
  try {
    await until("the session to be live", () => existsSync(record(sb, door, "look.ready")));
    const [session] = sessionDirs(sb, door);
    return await look(join(sb.tmp, session!));
  } finally {
    writeFileSync(record(sb, door, "release"), "");
    const r = await run.done;
    expect(r.code, r.stderr).toBe(0);
  }
}

/** Where the copy is in a running session, and the random part of its path, if it has one. */
function copyIn(spec: SessionCopy, session: string): { root: string; random: string } {
  const [before, after] = spec.to.split("$RANDOM");
  if (after === undefined) return { root: join(session, spec.to), random: "" };
  const parent = join(session, dirname(before!));
  const names = readdirSync(parent);
  expect(names, "one plugin source in the session").toHaveLength(1);
  const prefix = basename(before!);
  expect(names[0]!.startsWith(prefix), names[0]).toBe(true);
  const random = names[0]!.slice(prefix.length);
  expect(random).toMatch(/^[0-9a-f]{32}$/);
  return { root: join(parent, prefix + random + after), random };
}

/** The server in the session's plugin copy, with the environment the harness would give it. */
function copiedServer(sb: Sandbox, spec: SessionCopy, session: string, file: string, person: Record<string, string>): { server: McpServer; env: NodeJS.ProcessEnv } {
  const { root } = copyIn(spec, session);
  const servers = (JSON.parse(read(join(root, file))) as { mcpServers: Record<string, McpServer> }).mcpServers;
  expect(Object.keys(servers)).toEqual(["skill-summon"]);
  const server = servers["skill-summon"]!;
  const args = server.args.map((a) => a.replace(/\$\{(?:CLAUDE_)?PLUGIN_ROOT\}/, root)).map((a) => (a.startsWith("./") ? join(root, a) : a));
  const passed = Object.entries(person).filter(([name]) => spec.passes === "everything" || spec.passes.includes(name));
  return { server: { ...server, args }, env: { TMPDIR: sb.tmp, ...Object.fromEntries(passed), ...server.env } };
}

/** The server's answer to a summon, for each file the harness may read it from. */
export async function summonInSession(sb: Sandbox, door: DoorSpec, person: Record<string, string>): Promise<string[]> {
  const spec = door.commands as SessionCopy;
  const source = await skillSource(sb);
  return withSession(sb, door, spec.args, person, (session) =>
    Promise.all(
      spec.mcpFiles.map(async (file) => {
        const { server, env } = copiedServer(sb, spec, session, file, person);
        const result = await mcp(sb, server, { ...env, ...source.env }, "tools/call", {
          name: "summon",
          arguments: { query: "review code changes", surface: "any", preview: true },
        });
        return result.content[0].text as string;
      }),
    ),
  ).finally(source.close);
}

/** Load the mounted extension against a recording host whose session already has `present`. */
async function loadPiExtension(path: string, present: string[] = []) {
  const started: Array<(event: unknown, ctx: unknown) => void> = [];
  const commands = new Map<string, (args: string, ctx: unknown) => Promise<void>>();
  const tools: string[] = [];
  const output: string[] = [];
  const host = {
    registerCommand: (name: string, spec: { handler: (args: string, ctx: unknown) => Promise<void> }) => commands.set(name, spec.handler),
    registerTool: (spec: { name: string }) => tools.push(spec.name),
    registerEntryRenderer: () => {},
    getCommands: () => [...present, ...commands.keys()].map((name) => ({ name })),
    on: (event: string, handler: (event: unknown, ctx: unknown) => void) => {
      if (event === "session_start") started.push(handler);
    },
    appendEntry: (_type: string, data: { content: string }) => output.push(data.content),
  };
  const ctx = {
    getSystemPromptOptions: () => ({ skills: [] }),
    sessionManager: { getBranch: () => [] },
    ui: { setWidget: () => {}, notify: (message: string) => output.push(message) },
  };
  const mod = (await import(pathToFileURL(path).href)) as { default: (pi: unknown) => void };
  mod.default(host);
  for (const handler of started) handler({ reason: "startup" }, ctx);
  return {
    commands,
    tools,
    async run(name: string, args = ""): Promise<string> {
      output.length = 0;
      await commands.get(name)!(args, ctx);
      return output.join("\n");
    },
  };
}

const commandsMounted: Check = async (sb, door) => {
  const spec = door.commands;
  if (spec.kind === "none") throw new Error("not applicable");
  const plan = await printPlan(sb, door);
  const expected = SURFACES.filter((s) => !spec.absent[s]).sort();
  for (const [surface, reason] of Object.entries(spec.absent)) expect(reason.length, surface).toBeGreaterThan(20);

  if (spec.kind === "pi-extension") {
    const ext = await loadPiExtension(after(plan.argv, "--extension"));
    expect([...ext.commands.keys()].sort()).toEqual(expected);
    // With the plugin installed too, its copies win: Pi renames both when a name is taken twice.
    expect([...(await loadPiExtension(after(plan.argv, "--extension"), expected)).commands.keys()]).toEqual([]);
    for (const name of expected) expect((await ext.run(name)).length, `/${name} printed nothing`).toBeGreaterThan(0);
    return;
  }

  if (spec.kind === "session-copy") {
    const op = (await printPlan(sb, door, spec.args)).fsPlan.find((o) => o.kind === "copyDir");
    expect(op).toEqual({ kind: "copyDir", from: PLUGIN, to: `$SESSION/${spec.to}` });
    await withSession(sb, door, spec.args, {}, async (session) => {
      const { root, random } = copyIn(spec, session);
      expect(readdirSync(join(root, "skills")).sort()).toEqual(expected);
      for (const name of expected) expect(frontmatter(join(root, "skills", name, "SKILL.md")).fields.name).toBe(name);
      // the config as the harness gets it, after the door's own discovery pass has rewritten it
      if (spec.enabledBy) expect(read(join(session, spec.enabledBy.file))).toContain(spec.enabledBy.line.replace("$RANDOM", random));
    });
    return;
  }

  const root = after(plan.argv, "--plugin-dir");
  const names = readdirSync(join(root, "commands")).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3));
  expect(names.sort()).toEqual(expected);
  await Promise.all(
    expected.map(async (name) => {
      const { fields, body } = frontmatter(join(root, "commands", `${name}.md`));
      expect(fields.description, name).toBeTruthy();
      expect(fields["allowed-tools"], name).toBeTruthy();
      expect(frontmatter(join(root, "skills", name, "SKILL.md")).fields.name).toBe(name);
      // the command's own shell line, run the way the host would run it
      const shell = /!`([\s\S]*?)`/.exec(body);
      expect(shell, `/${name} has no render line`).not.toBeNull();
      const script = shell![1]!.replace("${user_config.zero_cuts}", "temporary").replace("$ARGUMENTS", "");
      const out = execFileSync(posixShell(), ["-c", script], {
        env: { ...sb.env, CLAUDE_PLUGIN_ROOT: root },
        cwd: sb.root,
        encoding: "utf8",
      });
      expect(out.length, `/${name} rendered nothing`).toBeGreaterThan(0);
    }),
  );
};

const commandsMcpTools: Check = async (sb, door) => {
  const spec = door.commands;
  if (spec.kind === "none") throw new Error("not applicable");
  const plan = await printPlan(sb, door);

  if (spec.kind === "pi-extension") {
    // no MCP server is admitted and no tool is registered, so none can be declared
    const ext = await loadPiExtension(after(plan.argv, "--extension"));
    expect(ext.tools).toEqual([]);
    expect(plan.argv).not.toContain("--mcp-config");
    return;
  }

  type Tools = { tools: Array<{ name: string }> };
  const names = (listed: Tools): string[] => listed.tools.map((t) => t.name).sort();
  let real: string[];
  if (spec.kind === "session-copy") {
    const lists = await withSession(sb, door, spec.args, {}, (session) =>
      Promise.all(
        spec.mcpFiles.map(async (file) => {
          const { server, env } = copiedServer(sb, spec, session, file, {});
          return names((await mcp(sb, server, env, "tools/list", {})) as Tools);
        }),
      ),
    );
    real = lists[0]!;
    for (const list of lists) expect(list).toEqual(real);
  } else real = names((await mcp(sb, mountedServer(plan), {}, "tools/list", {})) as Tools);
  const root = spec.kind === "session-copy" ? PLUGIN : after(plan.argv, "--plugin-dir");
  const declared = new Set<string>();
  for (const file of readdirSync(join(root, "commands"))) {
    const tools = frontmatter(join(root, "commands", file)).fields["allowed-tools"]!.split(",").map((t) => t.trim());
    for (const tool of tools.filter((t) => t.startsWith("mcp__"))) {
      const match = /^mcp__(?:plugin_skill-heaven_)?skill-summon__(.+)$/.exec(tool);
      expect(match, `${file} declares ${tool}, which is not the bundled server`).not.toBeNull();
      expect(real, `${file} declares ${tool}`).toContain(match![1]);
      declared.add(match![1]!);
    }
  }
  expect([...declared].sort(), "a bundled tool no command declares").toEqual(real);
};

/** JSON writes a Windows separator as two backslashes. */
const pluginInPlan = (plan: Plan): boolean => JSON.stringify([plan.argv, plan.fsPlan]).replaceAll("\\\\", "/").includes("plugins/skill-heaven");

const onlyAtZero: Check = async (sb, door) => {
  const spec = door.commands;
  if (spec.kind !== "session-copy") throw new Error("not applicable");
  expect(pluginInPlan(await printPlan(sb, door, spec.args))).toBe(true);
  const others = [["--posture", "floor", ...spec.args], curatedArgs(door), ["--level", "native", ...spec.args]];
  if (spec.args.length) others.push([]);
  for (const args of others) expect(pluginInPlan(await printPlan(sb, door, args)), args.join(" ")).toBe(false);
};

/** Link to a folder. Windows lets anyone make a junction; any other link there needs a privilege. */
const linkFolder = (to: string, at: string): void => symlinkSync(to, at, "junction");

/** The door and core alone, as a bare `npm i <door>` has them: no plugins/ folder beside them. */
function withoutPluginFolder(sb: Sandbox, door: DoorSpec, folder = "npm"): string {
  const root = join(sb.root, folder);
  for (const id of ["core", "status", door.id]) cpSync(join(REPO, "packages", id), join(root, "packages", id), { recursive: true });
  mkdirSync(join(root, "node_modules", "@gaia-skill-heaven"), { recursive: true });
  linkFolder(join(root, "packages", "status"), join(root, "node_modules", "@gaia-skill-heaven", "status"));
  linkFolder(join(root, "packages", "core"), join(root, "node_modules", "skill-zero"));
  linkFolder(join(REPO, "node_modules", "tsx"), join(root, "node_modules", "tsx"));
  return join(root, "packages", door.id, "bin", `${door.id}.mjs`);
}

/** Every entry below `dir` without following links: is it a link, and can its owner write to it? */
function entries(dir: string, at = ""): Array<{ path: string; link: boolean; writable: boolean }> {
  return readdirSync(join(dir, at)).flatMap((name) => {
    const path = join(at, name);
    const stat = lstatSync(join(dir, path));
    const entry = { path, link: stat.isSymbolicLink(), writable: (stat.mode & 0o200) !== 0 };
    return stat.isDirectory() ? [entry, ...entries(dir, path)] : [entry];
  });
}

const copyIsReal: Check = async (sb, door) => {
  const spec = door.commands as SessionCopy;
  const real = join(sb.root, "real");
  cpSync(PLUGIN, join(real, "plugin"), { recursive: true });
  renameSync(join(real, "plugin", "skills", "summon"), join(real, "summon"));
  linkFolder(join(real, "summon"), join(real, "plugin", "skills", "summon"));
  for (const file of ["mcp.json", "mcp_config.json"]) {
    if (!WINDOWS) {
      renameSync(join(real, "plugin", file), join(real, file));
      symlinkSync(join(real, file), join(real, "plugin", file));
    }
    chmodSync(join(real, "plugin", file), 0o444); // through the link, if it is one
  }
  linkFolder(real, join(real, "plugin", "back")); // a loop
  linkFolder(join(real, "gone"), join(real, "plugin", "dangling"));
  const bin = withoutPluginFolder(sb, door, "an $HOME and $SESSION folder");
  mkdirSync(join(bin, "..", "..", "..", "..", "plugins"));
  linkFolder(join(real, "plugin"), join(bin, "..", "..", "..", "..", "plugins", "skill-heaven"));
  const state = () => Object.fromEntries(entries(real).map((e) => [e.path, e.link ? "link" : lstatSync(join(real, e.path)).isDirectory() ? "dir" : read(join(real, e.path))]));
  const before = state();

  await withSession(
    sb,
    door,
    spec.args,
    { SKILL_HEAVEN_ZERO_CUTS: "all" },
    async (session) => {
      const { root } = copyIn(spec, session);
      expect(lstatSync(root).isSymbolicLink()).toBe(false);
      const copied = entries(root);
      expect(copied.map((e) => e.path)).toContain(join("skills", "summon", "SKILL.md"));
      expect(copied.filter((e) => e.link || !e.writable)).toEqual([]);
    },
    bin,
  );
  expect(state()).toEqual(before);
};

const missingIsSaid: Check = async (sb, door) => {
  const { commands, saysNoSummon } = door;
  const bin = commands.kind === "none" ? doorBin(door) : withoutPluginFolder(sb, door);
  const args = commands.kind === "session-copy" ? commands.args : [];
  const run = (more: string[]) => runDoor(sb, door, more, {}, bin);
  for (const more of [args, [...args, "--print"]]) {
    const r = await run(more);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toMatch(saysNoSummon as RegExp);
    expect(r.stderr).toContain(door.pluginLoadsBeside ? `\`${door.harness} install ` : `\`${door.harness}\``);
  }
  expect(launched(sb, door), "the door did not launch without the plugin").toBe(true);
  for (const quiet of [["--posture", "floor"], ["--level", "native"]]) {
    expect((await run([...quiet, ...args, "--print"])).stderr).not.toContain("/summon");
  }
  const help = (await run(["--help"])).stdout;
  expect(help).toContain(`${door.commandPrefix}summon <what you need>. ${door.id} cannot add it`);
  expect(help).toContain(
    door.pluginLoadsBeside ? `(\`${door.harness} install <plugin folder> --approve\`); it then loads in ${door.id} too` : `start plain \`${door.harness}\` with the plugin installed`,
  );
};

// ---------------------------------------------------------------------------
// Statusline
// ---------------------------------------------------------------------------

const SESSION_ID = "door-contract-session";

/** A receipt written by the bundled engine itself, from a skill source on this machine. */
async function summonReceipt(sb: Sandbox, door: DoorSpec): Promise<string> {
  const source = await skillSource(sb);
  // The bundle is the same file in a session copy, so it can run from here.
  const server = door.commands.kind === "claude-plugin" ? mountedServer(await printPlan(sb, door)) : { command: process.execPath, args: [PLUGIN_SERVER] };
  const id = door.statusline!.from === "grok-config" ? { GROK_SESSION_ID: SESSION_ID } : { CLAUDE_CODE_SESSION_ID: SESSION_ID };
  const result = await mcp(sb, server, { ...source.env, ...id }, "tools/call", {
    name: "summon",
    arguments: { query: "review code changes", surface: "any" },
  }).finally(source.close);
  expect(result.isError ?? false, result.content[0].text).toBe(false);
  const body = JSON.parse(result.content[0].text) as { summoned: Array<{ path: string }> };
  const root = dirname(dirname(body.summoned[0]!.path));
  expect(root.startsWith(sb.tmp), "the engine wrote outside the sandbox").toBe(true);
  writeFileSync(join(sb.root, GROK_RECORD), grokRecord(result.content[0].text));
  return root;
}

const PLUGIN_SERVER = join(REPO, "plugins", "skill-heaven", "mcp", "skill-summon.mjs");
const GROK_RECORD = "updates.jsonl";

/** Grok's own session record after one summon, in the shape read on the real program (packages/grok-zero/PROBE.md). */
function grokRecord(okay: string): string {
  const update = (body: object) => JSON.stringify({ method: "session/update", params: { sessionId: SESSION_ID, update: body } });
  return `${[
    update({ sessionUpdate: "user_message_chunk" }),
    update({ sessionUpdate: "tool_call", toolCallId: "1", rawInput: { tool_name: "skill-summon__summon" } }),
    update({
      sessionUpdate: "tool_call_update",
      toolCallId: "1",
      status: "completed",
      rawOutput: { type: "MCP", server_name: "skill-summon", tool_name: "summon", output: { OkayOutput: okay } },
    }),
  ].join("\n")}\n`;
}

/** What the host writes to the status line's stdin. */
const statusStdin = (sb: Sandbox, door: DoorSpec): string =>
  JSON.stringify({
    session_id: SESSION_ID,
    ...(door.statusline!.from === "grok-config" ? { transcript_path: join(sb.root, GROK_RECORD) } : {}),
    context_window: { used_percentage: 12 },
  });

const statuslineRender = async (sb: Sandbox, door: DoorSpec, env: NodeJS.ProcessEnv): Promise<string> => {
  const r = await runDoor(sb, door, [], { STUB_STATUSLINE: statusStdin(sb, door), STUB_NODE: process.execPath, ...env });
  expect(r.code, r.stderr).toBe(0);
  return read(record(sb, door, "statusline"));
};

const statuslineFromReceipt: Check = async (sb, door) => {
  await summonReceipt(sb, door);
  const line = await statuslineRender(sb, door, { NO_COLOR: "1", SKILL_HEAVEN_STATUS: "full" });
  expect(line).toContain("[ZERO]");
  expect(line).toContain("1 skill");
  expect(line).toContain("review");
  for (const fact of door.statusline!.shows) expect(line).toContain(fact);
  if (!door.statusline!.shows.includes("standing")) expect(line).not.toContain("standing");
};

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

const statuslineNeutralises: Check = async (sb, door) => {
  const root = await summonReceipt(sb, door);
  const path = join(root, "session.json");
  const session = JSON.parse(read(path)) as { skills: Array<{ name: string }> };
  session.skills[0]!.name = "ev\u001b[31mil\u001b]0;owned\u0007\nnext\r\u009b2J‮end";
  writeFileSync(path, JSON.stringify(session));

  const plain = await statuslineRender(sb, door, { NO_COLOR: "1", SKILL_HEAVEN_STATUS: "full" });
  expect(plain).toContain("evil"); // the name is shown, as inert text
  expect(plain).not.toMatch(CONTROL);
  expect(plain).not.toContain("owned");
  forget(sb);
  // with colour on, the only escapes left are the renderer's own SGR codes
  const colour = await statuslineRender(sb, door, { SKILL_HEAVEN_STATUS: "full" });
  // eslint-disable-next-line no-control-regex
  expect(colour.replace(/\u001b\[[0-9;]*m/g, "")).not.toMatch(CONTROL);
  expect(colour).not.toContain("\u001b[31mil");
};

// ---------------------------------------------------------------------------
// Isolation and lifecycle
// ---------------------------------------------------------------------------

const isolated: Check = async (sb, door) => {
  const before = snapshot(sb.home);
  const args = sessionArgs(door);
  const env = { STUB_SESSION_ENV: door.session.env };
  const a = start(sb, door, args, { ...env, STUB_HOLD: "a" });
  const b = start(sb, door, args, { ...env, STUB_HOLD: "b", STUB_EXIT: "7" });
  try {
    await until("both sessions to be live", () => ["a", "b"].every((id) => existsSync(record(sb, door, `${id}.ready`))));
    const homes = ["a", "b"].map((id) => read(record(sb, door, `${id}.home`)));
    for (const h of homes) expect(h.startsWith(sb.tmp), `${door.session.env} is outside the sandbox TMPDIR: ${h}`).toBe(true);
    expect(homes[0]).not.toBe(homes[1]);
    expect(sessionDirs(sb, door)).toHaveLength(2);
  } finally {
    writeFileSync(record(sb, door, "release"), "");
  }
  const [ra, rb] = await Promise.all([a.done, b.done]);
  expect(ra.code, ra.stderr).toBe(0);
  expect(rb.code, rb.stderr).toBe(7);
  for (const [own, other] of [["a", "b"], ["b", "a"]]) {
    const seen = read(record(sb, door, `${own}.peek`)).split("\n");
    expect(seen).toContain(`sentinel-${own}`);
    expect(seen).not.toContain(`sentinel-${other}`);
  }
  expect(sessionDirs(sb, door), "session dir leaked").toEqual([]);
  expect(snapshot(sb.home)).toEqual(before);
};

const NO_SIGNALS =
  "Windows has no signals. Node's `kill` ends a program there at once, or refuses (SIGHUP), so nothing can be passed on or cleaned up; " +
  "Ctrl-C and closing the window are console events, which this contract does not send (read by hand: docs/evidence/platforms-41/PROBE.md)";
export const WINDOWS_NOT_APPLICABLE: Partial<Record<string, string>> = {
  "signal-cleans-session": NO_SIGNALS,
  "signal-to-launcher-only": NO_SIGNALS,
  "signal-before-launch": NO_SIGNALS,
};

/** Keeps that reason true: a program that listens for a signal ends without hearing it. */
export async function noSignalsOnWindows(sb: Sandbox): Promise<void> {
  const [ready, heard] = [join(sb.root, "ready"), join(sb.root, "heard")];
  const script = `const { writeFileSync } = require("node:fs");
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(name, () => writeFileSync(${JSON.stringify(heard)}, name));
writeFileSync(${JSON.stringify(ready)}, "");
setInterval(() => {}, 1000);`;
  for (const [signal] of SIGNALS) {
    rmSync(ready, { force: true });
    const child = spawn(process.execPath, ["-e", script], { env: sb.env, cwd: sb.root, stdio: "ignore" });
    const ended = new Promise((resolve) => child.on("exit", (code, name) => resolve([code, name])));
    await until("the listener", () => existsSync(ready));
    if (signal === "SIGHUP") {
      expect(() => process.kill(child.pid!, signal)).toThrow("ENOSYS");
      process.kill(child.pid!, "SIGKILL");
    } else process.kill(child.pid!, signal);
    expect(await ended, `${signal} no longer ends a Windows program at once: promote the signal cells`).toEqual([1, null]);
    expect(existsSync(heard), `${signal} was heard on Windows: promote the signal cells`).toBe(false);
  }
}

const SIGNALS = [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const;

const signalCleans: Check = async (sb, door) => {
  for (const [signal] of SIGNALS) {
    forget(sb);
    const run = start(sb, door, [], { STUB_TERM: "1" }, true);
    const pid = run.child.pid!;
    try {
      await until(`the harness to start (${signal})`, () => existsSync(record(sb, door, "ready")));
      expect(sessionDirs(sb, door)).toHaveLength(1);
      process.kill(-pid, signal);
      await run.done;
      await until(`the harness to finish shutting down (${signal})`, () => existsSync(record(sb, door, "termed")));
      await until(`the session dir to be removed (${signal})`, () => sessionDirs(sb, door).length === 0, 10_000);
      expect(readFileSync(record(sb, door, "signals"), "utf8"), `${signal} reached the harness`).toBe("x\n");
    } finally {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // the group has already exited
      }
    }
  }
};

const signalLauncherOnly: Check = async (sb, door) => {
  for (const [signal] of SIGNALS) {
    forget(sb);
    const run = start(sb, door, [], { STUB_TERM: "1" }, true);
    const pid = run.child.pid!;
    try {
      await until(`the harness to start (${signal})`, () => existsSync(record(sb, door, "ready")));
      process.kill(pid, signal);
      const r = await run.done;
      // The launcher ended last, so all of this must already be true.
      expect(r.code, r.stderr).toBe(0);
      expect(existsSync(record(sb, door, "termed")), `the harness shut down first (${signal})`).toBe(true);
      expect(readFileSync(record(sb, door, "signals"), "utf8"), `${signal} reached the harness`).toBe("x\n");
      expect(sessionDirs(sb, door)).toEqual([]);
    } finally {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // the group has already exited
      }
    }
  }
};

// The door signals itself as soon as its session dir exists, which is always before
// the harness starts, so this does not depend on timing.
const signalBeforeLaunch: Check = async (sb, door) => {
  const hook = join(sb.root, "signal-hook.mjs");
  writeFileSync(
    hook,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const real = fs.mkdtempSync;
fs.mkdtempSync = (prefix, ...rest) => {
  const dir = real(prefix, ...rest);
  if (String(prefix).endsWith("/${door.id}-")) {
    fs.writeFileSync(process.env.STUB_SIGNALLED, dir);
    process.kill(process.pid, process.env.STUB_SIGNAL);
  }
  return dir;
};
syncBuiltinESMExports();
`,
  );
  for (const [signal, code] of SIGNALS) {
    forget(sb);
    const signalled = record(sb, door, "signalled");
    const r = await runDoor(sb, door, [], { NODE_OPTIONS: `--import ${hook}`, STUB_SIGNAL: signal, STUB_SIGNALLED: signalled });
    expect(existsSync(signalled), `${signal} was never sent: ${r.stderr}`).toBe(true);
    expect(launched(sb, door), `harness started after ${signal}`).toBe(false);
    expect(r.code, r.stderr).toBe(code);
    expect(sessionDirs(sb, door)).toEqual([]);
  }
};

// ---------------------------------------------------------------------------
// Degraded states
// ---------------------------------------------------------------------------

const harnessMissing: Check = async (sb, door) => {
  // PATH holds node and the POSIX tools the codex probe shells out to, nothing else,
  // so a real harness installed on this machine cannot be picked up. On Windows the probe needs none.
  const bare = join(sb.root, "bare");
  mkdirSync(bare);
  for (const tool of WINDOWS ? [] : ["sh", "cat", "sleep"]) {
    const found = (process.env.PATH ?? "").split(delimiter).map((d) => join(d, tool)).find((p) => existsSync(p));
    symlinkSync(found!, join(bare, tool));
  }
  const before = snapshot(sb.home);
  for (const [args, code] of [[[], door.missingExit], [["--level", "native"], 127]] as const) {
    const r = await runDoor(sb, door, [...args], { PATH: bare });
    expect(r.code, `${door.id} ${args.join(" ")}: ${r.stderr}`).toBe(code);
    expect(r.stderr).toContain(door.harness);
    expect(r.stderr).not.toMatch(/\n\s+at /); // a message, not a stack trace
    expect(sessionDirs(sb, door)).toEqual([]);
  }
  expect(snapshot(sb.home)).toEqual(before);
};

const exitPropagates: Check = async (sb, door) => {
  for (const [env, check] of [
    [{ STUB_EXIT: "7" }, (c: number) => expect(c).toBe(7)],
    // Windows has no signal deaths: a killed program ends with exit code 1.
    [{ STUB_KILL_SELF: "1" }, (c: number) => expect(c).toBe(WINDOWS ? 1 : 137)],
  ] as const) {
    forget(sb);
    const r = await runDoor(sb, door, [], env);
    check(r.code);
    const launches = read(record(sb, door, "invocations")).trim().split("\n").filter((a) => a !== "app-server" && a !== "inspect");
    expect(launches, "the door launched the harness more than once").toHaveLength(1);
    expect(sessionDirs(sb, door)).toEqual([]);
  }
};

const discoveryRefuses: Check = async (sb, door) => {
  const r = await runDoor(sb, door, [], { STUB_PROBE_FAIL: "1" });
  expect(r.code, r.stderr).toBe(2);
  expect(r.stderr).toContain(door.harness);
  expect(launched(sb, door), "harness started although skill discovery failed").toBe(false);
  expect(sessionDirs(sb, door)).toEqual([]);
};

/** argv and door-set env the stub received, with per-run paths removed. */
function received(sb: Sandbox, door: DoorSpec): string {
  const env = read(record(sb, door, "env"))
    .split("\n")
    .filter((l) => /^(CLAUDE_|PI_|CODEX_|HERMES_|GROK_|HOME=)/.test(l))
    .join("\n");
  return `${read(record(sb, door, "args"))}\n${env}`
    .replaceAll(sb.root, "$ROOT")
    .replace(new RegExp(`${door.id}-[A-Za-z0-9]+`, "g"), "$SESSION");
}

async function launchAndReceive(sb: Sandbox, door: DoorSpec): Promise<string> {
  forget(sb);
  const r = await runDoor(sb, door, []);
  expect(r.code, r.stderr).toBe(0);
  return received(sb, door);
}

const malformedSettings: Check = async (sb, door) => {
  const configured = await launchAndReceive(sb, door);
  for (const rel of door.userSettings) writeFileSync(join(sb.home, rel), "{ not json [[[ = \n");
  const before = snapshot(sb.home);
  if (door.settingsRefusal) {
    for (const args of [[], ["--print"]]) {
      forget(sb);
      const r = await runDoor(sb, door, args);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toMatch(door.settingsRefusal);
      expect(launched(sb, door), "launched in a guessed permission posture").toBe(false);
      expect(sessionDirs(sb, door)).toEqual([]);
    }
  } else {
    expect(await launchAndReceive(sb, door)).toBe(configured);
  }
  expect(snapshot(sb.home)).toEqual(before);
};

const absentConfig: Check = async (sb, door) => {
  const configured = await launchAndReceive(sb, door);
  for (const top of new Set(Object.keys(HOME_SEED).map((p) => p.split("/")[0]!))) {
    rmSync(join(sb.home, top), { recursive: true, force: true });
  }
  expect(readdirSync(sb.home)).toEqual([]);
  expect(await launchAndReceive(sb, door)).toBe(configured);
  expect(readdirSync(sb.home)).toEqual([]);
};

const unreadableStatus: Check = async (sb, door) => {
  // a directory at the path is unreadable for root and non-root alike
  const directory = join(sb.root, "a-directory");
  mkdirSync(directory);
  const garbage = join(sb.root, "garbage.json");
  writeFileSync(garbage, "{ not json");
  const bad = [join(sb.root, "absent.json"), directory, garbage];

  if (door.commands.kind === "pi-extension") {
    const ext = await loadPiExtension(after((await printPlan(sb, door)).argv, "--extension"));
    const saved = process.env[door.manifestEnv!];
    try {
      for (const path of bad) {
        process.env[door.manifestEnv!] = path;
        const out = await ext.run("skill-zero");
        expect(out, path).toContain("manifest error");
        expect(out, path).not.toContain("launched at");
      }
    } finally {
      if (saved === undefined) delete process.env[door.manifestEnv!];
      else process.env[door.manifestEnv!] = saved;
    }
    return;
  }

  const bin = join(REPO, "packages", door.id, "bin", "statusline.mjs");
  const line = (env: NodeJS.ProcessEnv): string =>
    execFileSync(process.execPath, [bin], { env: { ...sb.env, NO_COLOR: "1", ...env }, input: "{}", encoding: "utf8" });
  for (const path of bad) expect(line({ [door.manifestEnv!]: path }), path).toBe("");

  await runDoor(sb, door, []);
  const session = join(sb.root, "summon");
  mkdirSync(join(session, "session.json"), { recursive: true });
  const out = line({ [door.manifestEnv!]: record(sb, door, "manifest"), SKILL_SUMMON_SESSION: session });
  expect(out).toContain("? skills");
  expect(out).not.toContain("0 skills");
};

export const sessionChecks: Record<SessionCell, Check> = {
  "session-commands-mounted": commandsMounted,
  "session-commands-mcp-tools": commandsMcpTools,
  "session-commands-only-at-zero": onlyAtZero,
  "session-copy-is-real": copyIsReal,
  "summon-missing-is-said": missingIsSaid,
  "statusline-from-receipt": statuslineFromReceipt,
  "statusline-neutralises-untrusted": statuslineNeutralises,
  "concurrent-sessions-isolated": isolated,
  "signal-cleans-session": signalCleans,
  "signal-to-launcher-only": signalLauncherOnly,
  "signal-before-launch": signalBeforeLaunch,
  "harness-missing-fails-closed": harnessMissing,
  "harness-exit-propagates": exitPropagates,
  "discovery-failure-refuses": discoveryRefuses,
  "malformed-user-settings": malformedSettings,
  "absent-user-config-launches": absentConfig,
  "unreadable-status-file": unreadableStatus,
};

export function sessionNotApplicable(door: DoorSpec, cell: string): string | null {
  if (cell === "session-commands-only-at-zero" && door.commands.kind !== "none" && door.commands.kind !== "session-copy") {
    return "the door mounts its commands by argv and names the rungs that have them; `upper-rungs-route-live` checks that";
  }
  if (cell === "session-copy-is-real") return door.commands.kind === "session-copy" ? null : "the door does not copy the plugin folder into the session";
  if (cell === "summon-missing-is-said") return typeof door.saysNoSummon === "string" ? door.saysNoSummon : null;
  if (cell.startsWith("session-commands-")) return door.commands.kind === "none" ? door.commands.reason : null;
  if (cell.startsWith("statusline-")) return door.noStatusline;
  if (cell === "discovery-failure-refuses" && !door.discoveryProbe) {
    return "the door runs no pre-launch skill enumeration, so there is no probe that could fail (verified: one harness invocation per launch)";
  }
  if (cell === "unreadable-status-file" && !door.manifestEnv) {
    return "the door reads no status file: it writes no manifest and wires no statusline";
  }
  return null;
}

const noSurfaceMounted: Check = async (sb, door) => {
  for (const args of [[], curatedArgs(door)]) {
    const plan = await printPlan(sb, door, args);
    for (const flag of ["--plugin-dir", "--extension", "--mcp-config", "--settings"]) {
      expect(plan.argv, `${door.id} now mounts ${flag}: promote this cell from n/a`).not.toContain(flag);
    }
    const written = plan.fsPlan.map((o) => o.path ?? o.to ?? "").filter((p) => /commands|plugins|extensions/.test(p));
    expect(written).toEqual([]);
  }
};

const noStatusline: Check = async (sb, door) => {
  const plan = await printPlan(sb, door);
  expect(JSON.stringify(plan), `${door.id} now mentions a statusline: promote this cell from n/a`).not.toMatch(/status[_-]?line/i);
  expect(plan.argv).not.toContain("--settings");
  expect(existsSync(join(REPO, "packages", door.id, "bin", "statusline.mjs"))).toBe(false);
};

export const SESSION_ABSENCE_GUARDS: Partial<Record<SessionCell, Check>> = {
  "session-commands-mounted": noSurfaceMounted,
  "session-commands-mcp-tools": noSurfaceMounted,
  "session-copy-is-real": async (sb, door) => {
    const { fsPlan } = await printPlan(sb, door);
    expect(fsPlan.filter((op) => op.kind === "copyDir")).toEqual([]);
  },
  "session-commands-only-at-zero": async (sb, door) => {
    if (door.commands.kind === "none") await noSurfaceMounted(sb, door);
  },
  "statusline-from-receipt": noStatusline,
  "statusline-neutralises-untrusted": noStatusline,
  "discovery-failure-refuses": async (sb, door) => {
    const r = await runDoor(sb, door, []);
    expect(r.code, r.stderr).toBe(0);
    expect(read(record(sb, door, "invocations")).trim().split("\n")).toHaveLength(1);
  },
  "unreadable-status-file": async (sb, door) => {
    await noStatusline(sb, door);
    expect(door.manifestEnv).toBeNull();
  },
};
