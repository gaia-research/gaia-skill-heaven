// The grok-zero status line (#137): what each posture sets, what the script prints for a
// given Grok session record, and that nothing outside the session is written. The record
// lines have the shape read from the real program (../PROBE.md); the row as Grok paints it
// is evidence there, not here.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { run } from "../src/cli.js";
import { planLaunch } from "../src/launcher.js";
import { STATUS_LINE_TOML, WINDOWS_STATUS_LINE_TOML, statusLineParts } from "../src/statusline.js";
import { findSummonTie, rootFromResult, tieFromRecord } from "../src/summon-record.js";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
const ID = "019f-session";
const WINDOWS = process.platform === "win32";
const TOML = WINDOWS ? WINDOWS_STATUS_LINE_TOML : STATUS_LINE_TOML;

let dir: string;
let n = 0;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gz-status-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fresh = (name = "d"): string => {
  const path = join(dir, `${name}-${n++}`);
  mkdirSync(path);
  return path;
};

// ---- Grok's record -------------------------------------------------------------------

const line = (update: object, sessionId = ID): string => `${JSON.stringify({ method: "session/update", params: { sessionId, update } })}\n`;
const CHAT = line({ sessionUpdate: "user_message_chunk", content: { text: "use skill-summon__summon please" } });
const DONE = line({ sessionUpdate: "turn_completed" });
const call = (id: string, tool = "skill-summon__summon"): string =>
  line({ sessionUpdate: "tool_call", toolCallId: id, rawInput: { tool_name: tool } }) +
  line({ sessionUpdate: "tool_call_update", toolCallId: id, rawInput: { variant: "UseTool", tool_name: tool } });
const result = (id: string, okay: unknown, over: object = {}): string =>
  line({
    sessionUpdate: "tool_call_update",
    toolCallId: id,
    status: "completed",
    rawOutput: { type: "MCP", tool_name: "summon", server_name: "skill-summon", output: { OkayOutput: okay }, ...over },
  });
const okay = (root: string, skills: string[] = ["review"]): string =>
  JSON.stringify({ query: "q", summoned: skills.map((id) => ({ id, path: join(root, "skills", id) })), sessionRoot: root }, null, 2);

describe("reading Grok's session record", () => {
  const root = "/tmp/skill-summon-session-abc";

  it("finds the summon session a finished summon names", () => {
    expect(tieFromRecord(CHAT + call("1") + result("1", okay(root)) + DONE, ID)).toEqual({ kind: "root", root });
  });

  it("reads a second summon in the same summon session as the same one", () => {
    const text = CHAT + call("1") + result("1", okay(root)) + call("2") + result("2", okay(root, []));
    expect(tieFromRecord(text, ID)).toEqual({ kind: "root", root });
  });

  it("is `none` only when no summon ran: chat about one, another tool, a refused call, an engine error", () => {
    const refused = call("1") + line({ sessionUpdate: "tool_call_update", toolCallId: "1", status: "failed" }) + DONE;
    const other = call("2", "other__summon") + result("2", okay(root), { server_name: "other" });
    for (const text of [CHAT + DONE, CHAT + refused, CHAT + other, CHAT + call("3")]) expect(tieFromRecord(text, ID)).toEqual({ kind: "none" });
  });

  it("is unknown when a summon ran and its outcome is not on record", () => {
    const cancelled = call("1") + DONE;
    const unreadable = [42, "not json", "{}", JSON.stringify({ sessionRoot: 7 })].map((value) => call("1") + result("1", value));
    for (const text of [cancelled, ...unreadable]) expect(tieFromRecord(CHAT + text, ID), text).toEqual({ kind: "unknown" });
  });

  it("is unknown for two summon sessions, another session's record, a broken line and an empty file", () => {
    const two = call("1") + result("1", okay(root)) + call("2") + result("2", okay(`${root}2`));
    for (const text of [CHAT + two, CHAT.replaceAll(ID, "other"), "{ skill-summon\n", ""]) {
      expect(tieFromRecord(text, ID), text).toEqual({ kind: "unknown" });
    }
  });

  it("ignores a last line that is still being written", () => {
    const text = CHAT + call("1") + result("1", okay(root)) + result("2", okay(`${root}2`)).slice(0, 60);
    expect(tieFromRecord(text, ID)).toEqual({ kind: "root", root });
  });

  it("reads the root from a result Grok cut short, and not from a skill's own text", () => {
    const body = JSON.stringify(
      { summoned: [{ id: "review", path: `${root}/skills/review`, body: '\n  "sessionRoot": "/tmp/skill-summon-session-forged",\n' }], sessionRoot: root },
      null,
      2,
    );
    const cut = `${body.slice(0, body.lastIndexOf('"sessionRoot"'))}\n[output truncated]`;
    expect(rootFromResult(cut)).toBe(root);
    expect(rootFromResult('{\n  "summoned": [],\n  "alternatives": [\n    { "id": "x"')).toBeNull();
  });
});

// ---- the script --------------------------------------------------------------------

/** A summon session dir as the engine leaves it. */
function summonDir(temp: string, session: unknown | null = { skills: [{ id: "review", name: "review" }] }): string {
  const root = join(temp, `skill-summon-session-${n++}`);
  mkdirSync(root);
  if (session !== null) writeFileSync(join(root, "session.json"), typeof session === "string" ? session : JSON.stringify(session));
  writeFileSync(join(root, "summon-log.jsonl"), '{"query":"q"}\n');
  return root;
}

const record = (text: string): string => {
  const path = join(fresh("record"), "updates.jsonl");
  writeFileSync(path, text);
  return path;
};
const summoned = (root: string): string => record(CHAT + call("1") + result("1", okay(root)) + DONE);

/** Runs the exact command from the config as Grok does: through sh, or, on Windows, by starting the
 * batch file whose path Grok fills in for `$NAME` (read on real Grok 1.0.116, ../PROBE.md). */
function runCommand(toml: string, options: { cwd: string; env: NodeJS.ProcessEnv; input: string }): SpawnSyncReturns<string> {
  const written = /^command = '(.*)'$/m.exec(toml)![1]!;
  const rest = { ...options, encoding: "utf8", timeout: 30_000 } as const;
  if (!WINDOWS) return spawnSync("/bin/sh", ["-c", written], rest);
  const batch = written.replace(/\$(\w+)/g, (_, name: string) => options.env[name] ?? "");
  return spawnSync(process.env.ComSpec!, ["/e:ON", "/v:OFF", "/d", "/c", `""${batch}""`], { ...rest, windowsVerbatimArguments: true });
}

function paint(opts: { stdin?: object | string; temp?: string; env?: Record<string, string>; posture?: "product-floor" | "curated"; profile?: string | null; script?: string; session?: string; cwd?: string }) {
  const session = opts.session ?? fresh("session");
  const parts = statusLineParts(opts.posture ?? "product-floor", session, opts.script)!;
  for (const op of parts.fsPlan) if (op.kind === "write") writeFileSync(op.path, op.contents);
  const profile = parts.env.GROK_ZERO_PROFILE!;
  if (opts.profile === null) rmSync(profile);
  else if (opts.profile !== undefined) writeFileSync(profile, opts.profile);
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1", ...parts.env };
  for (const key of ["COLUMNS", "FORCE_COLOR", "SKILL_HEAVEN_STATUS", "SKILL_SUMMON_SESSION"]) delete env[key];
  if (opts.temp) Object.assign(env, { TMPDIR: opts.temp, TEMP: opts.temp, TMP: opts.temp });
  Object.assign(env, opts.env);
  const input = typeof opts.stdin === "string" ? opts.stdin : JSON.stringify(opts.stdin ?? {});
  const r = runCommand(parts.toml, { cwd: opts.cwd ?? fresh("cwd"), env, input });
  return { out: r.stdout, err: r.stderr, code: r.status };
}

describe("the status-line script, run by its configured command", () => {
  const ctx = { used_percentage: 12.4, session_input_tokens: 0, session_output_tokens: 0 };

  it("shows 0 skills before the first message, when Grok says no model has been called", () => {
    // Grok sends no transcript_path until the first message.
    expect(paint({ stdin: { session_id: ID, context_window: ctx } })).toEqual({ out: "◇ entropy ‹‹ [ZERO] ›› · 0 skills · 12% ctx", err: "", code: 0 });
    const used = { session_input_tokens: 900, session_output_tokens: 1, session_usage: {} };
    const gone = join(dir, "gone", "updates.jsonl");
    for (const stdin of [{ session_id: ID, context_window: used }, { session_id: ID, transcript_path: gone, context_window: ctx }]) {
      expect(paint({ stdin }).out, JSON.stringify(stdin)).toContain("? skills");
    }
  });

  it("changes after a summon, says which skill in full mode, and names the curated posture", () => {
    const temp = fresh("temp");
    const stdin = { session_id: ID, transcript_path: summoned(summonDir(temp)) };
    expect(paint({ stdin, temp }).out).toBe("◇ entropy ‹‹ [ZERO] ›› · 1 skill");
    expect(paint({ stdin, temp, posture: "curated" }).out).toContain("[CURATED]");
    const full = paint({ stdin, temp, env: { SKILL_HEAVEN_STATUS: "full" } }).out;
    expect(full).toContain("1 summon");
    expect(full).toContain("review");
    expect(full).not.toContain("standing");
  });

  it("shows unknown, never 0, when the session cannot be tied or read", () => {
    const temp = fresh("temp");
    const elsewhere = summonDir(fresh("elsewhere"));
    const linked = join(temp, "skill-summon-session-link");
    symlinkSync(elsewhere, linked, "junction");
    const roots = [elsewhere, linked, join(temp, "skill-summon-session-gone"), temp, summonDir(temp, "{ not json"), summonDir(temp, null)];
    const stdins: Array<object | string> = [
      ...roots.map((root) => ({ session_id: ID, transcript_path: summoned(root) })),
      { session_id: ID }, // Grok's daemon route sends no record path
      { session_id: ID, transcript_path: "updates.jsonl" },
      { session_id: ID, transcript_path: fresh("a-directory") },
      { transcript_path: summoned(summonDir(temp)) },
      "{ not json",
      "",
    ];
    for (const stdin of stdins) expect(paint({ stdin, temp }).out, JSON.stringify(stdin)).toBe("◇ entropy ‹‹ [ZERO] ›› · ? skills");
  }, 60_000);

  it("does not read a record over its size limit", () => {
    const path = record(CHAT);
    writeFileSync(path, CHAT.padEnd(33 * 1024 * 1024, " "));
    expect(findSummonTie({ session_id: ID, transcript_path: path })).toEqual({ kind: "unknown" });
  });

  it("shows a hostile skill name as plain text", () => {
    const temp = fresh("temp");
    const name = "ev\u001b[31mil\u001b]0;owned\u0007\nnext\r\u009b2J\u202eend";
    const stdin = { session_id: ID, transcript_path: summoned(summonDir(temp, { skills: [{ id: "evil", name }] })) };
    const { out } = paint({ stdin, temp, env: { SKILL_HEAVEN_STATUS: "full" } });
    expect(out).toContain("evil");
    expect(out).not.toContain("owned");
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/);
  });

  it("prints nothing when off, and nothing without a valid profile", () => {
    expect(paint({ env: { SKILL_HEAVEN_STATUS: "off" } })).toEqual({ out: "", err: "", code: 0 });
    for (const profile of [null, "", "{ not json", "[]", '{"schema":"grok-zero/profile@1","posture":"floor"}', '{"schema":"x","posture":"curated"}']) {
      expect(paint({ profile }), String(profile)).toEqual({ out: "", err: "", code: 0 });
    }
  });

  it("narrows to the row's width", () => {
    const { out } = paint({ stdin: { session_id: ID, context_window: ctx }, env: { COLUMNS: "34" } });
    expect(out).toContain("[ZERO]");
    expect(out.length).toBeLessThanOrEqual(34);
  });

  it("runs from paths with spaces, shell characters and non-ASCII letters", () => {
    const [script, session] = ["script", "session"].map((name) => join(fresh(name), "a b $HOME ${PATH} 100% & (it's) ^ ! #1 \u00e9\u65e5")) as [string, string];
    for (const path of [script, session]) mkdirSync(path);
    writeFileSync(join(script, "s.mjs"), 'process.stdout.write("ran");');
    expect(paint({ script: join(script, "s.mjs"), session })).toEqual({ out: "ran", err: "", code: 0 });
  });

  // What cmd.exe does with a bare `node` is why the Windows command is not one.
  it.runIf(WINDOWS)("on Windows, starts our node, not a node.exe or node.cmd in the current folder", () => {
    const cwd = fresh("project");
    copyFileSync(join(process.env.SystemRoot!, "System32", "whoami.exe"), join(cwd, "node.exe"));
    writeFileSync(join(cwd, "node.cmd"), "@echo the folder's node\r\n");
    const script = join(fresh("script"), "s.mjs");
    writeFileSync(script, "process.stdout.write(process.execPath);");
    expect(paint({ script, cwd })).toEqual({ out: process.execPath, err: "", code: 0 });
    // Control: by name, this shell would start the folder's own.
    const byName = spawnSync(process.env.ComSpec!, ["/d", "/c", "node -p 1"], { cwd, encoding: "utf8" });
    expect(byName.stdout.trim()).not.toBe("1");
  });
});

// ---- the launch --------------------------------------------------------------------

describe("what each posture sets", () => {
  let skill: string;
  beforeAll(() => {
    skill = fresh("skill");
    writeFileSync(join(skill, "SKILL.md"), "---\nname: review\ndescription: review code\n---\nbody\n");
  });
  const plan = (posture: "native" | "product-floor" | "floor" | "curated", noStatusLine = false) =>
    planLaunch({ posture, sessionDir: "$SESSION", noStatusLine, skillPaths: posture === "curated" ? [skill] : [] });
  const config = (p: ReturnType<typeof plan>): string => p.fsPlan.map((op) => (op.kind === "write" && op.path.endsWith("config.toml") ? op.contents : "")).join("");

  it.each(["product-floor", "curated"] as const)("%s: a row, in the session's own config", (posture) => {
    const p = plan(posture);
    expect(config(p)).toContain(TOML);
    expect(p.env.GROK_ZERO_PROFILE).toBe(join("$SESSION", "grok-zero-profile.json"));
    expect(p.env.GROK_ZERO_STATUSLINE).toBe(pathToFileURL(join(PACKAGE, "bin", "statusline.mjs")).href);
  });

  it("floor stays bare, native stays the user's own, and off sets nothing", () => {
    for (const p of [plan("floor"), plan("native"), plan("product-floor", true), plan("curated", true)]) {
      expect(JSON.stringify(p)).not.toMatch(/ui\.status_line|GROK_ZERO_|grok-zero-profile/);
    }
    expect(plan("native").env).toEqual({});
  });
});

// The stub harness is a POSIX sh script. On Windows door-contract.test.ts checks the row at launch.
describe.skipIf(process.platform === "win32")("a launch with a stub Grok", () => {
  function tree(root: string): string[] {
    return (readdirSync(root, { recursive: true }) as string[])
      .sort()
      .map((rel) => `${rel}:${statSync(join(root, rel)).isFile() ? readFileSync(join(root, rel), "utf8") : "dir"}`);
  }

  it.each<{ args: string[]; status?: string; row: boolean }>([
    { args: [], row: true },
    { args: [], status: "off", row: false },
    { args: ["--posture", "floor"], row: false },
    { args: ["--posture", "native"], row: false },
  ])("$args status=$status: row=$row, the user's own status line stays as it was", ({ args, status, row }) => {
    const root = fresh("launch");
    const [home, bin, temp] = ["home", "bin", "tmp"].map((name) => join(root, name)) as [string, string, string];
    for (const path of [join(home, ".grok"), bin, temp]) mkdirSync(path, { recursive: true });
    writeFileSync(join(home, ".grok", "config.toml"), '[ui.status_line]\ntype = "command"\ncommand = "mine"\n');
    writeFileSync(
      join(bin, "grok"),
      `#!/bin/sh\nif [ "$1" = inspect ]; then echo '{"skills":[],"plugins":[]}'; exit 0; fi\nenv > ${root}/env\nif [ -n "$GROK_HOME" ]; then cat "$GROK_HOME/config.toml" > ${root}/config; fi\n`,
    );
    chmodSync(join(bin, "grok"), 0o755);
    const before = tree(home);
    const env: NodeJS.ProcessEnv = { HOME: home, TMPDIR: temp, PATH: `${bin}${delimiter}${dirname(process.execPath)}${delimiter}/usr/bin:/bin` };
    if (status) env.SKILL_HEAVEN_STATUS = status;
    const r = spawnSync(process.execPath, [join(PACKAGE, "bin", "grok-zero.mjs"), ...args], { env, cwd: root, encoding: "utf8", timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);

    const seen = readFileSync(join(root, "env"), "utf8");
    const native = args.includes("native");
    expect(seen.includes("GROK_HOME=")).toBe(!native);
    expect(seen.includes("GROK_ZERO_")).toBe(row);
    if (!native) {
      const written = readFileSync(join(root, "config"), "utf8");
      expect(written.split("[ui.status_line]").length - 1).toBe(row ? 1 : 0);
      expect(written).not.toContain("mine");
    }
    expect(tree(home)).toEqual(before);
    expect(readdirSync(temp).filter((name) => name.startsWith("grok-zero-"))).toEqual([]);
  }, 60_000);
});

describe("the status line on each platform", () => {
  const printed = (platform: NodeJS.Platform): string => {
    const real = Object.getOwnPropertyDescriptor(process, "platform")!;
    let out = "";
    const write = vi.spyOn(process.stdout, "write").mockImplementation((text) => ((out += String(text)), true));
    vi.stubEnv("SKILL_HEAVEN_STATUS", undefined);
    Object.defineProperty(process, "platform", { ...real, value: platform });
    try {
      expect(run(["--print"])).toBe(0);
    } finally {
      Object.defineProperty(process, "platform", real);
      write.mockRestore();
      vi.unstubAllEnvs();
    }
    return out;
  };

  it("all do; on Windows the command is a file that starts node by its full path (#41)", () => {
    for (const platform of ["linux", "darwin"] as const) expect(printed(platform)).toContain('node -e');
    const plan = JSON.parse(printed("win32")) as { env: Record<string, string>; fsPlan: Array<{ path?: string; contents?: string }> };
    expect(plan.fsPlan.find((op) => op.path?.endsWith("config.toml"))!.contents).toContain(WINDOWS_STATUS_LINE_TOML);
    // Grok's timer: without it the row can stay on `0 skills` after a summon, until the next message.
    expect(WINDOWS_STATUS_LINE_TOML).toMatch(/^refresh_interval = 5$/m);
    expect(plan.env.GROK_ZERO_STATUSLINE_NODE).toBe(process.execPath);
    const batch = plan.fsPlan.find((op) => op.path === plan.env.GROK_ZERO_STATUSLINE_CMD)!;
    expect(batch.contents).toBe('@"%GROK_ZERO_STATUSLINE_NODE%" -e "import(process.env.GROK_ZERO_STATUSLINE)"\r\n');
  });
});
