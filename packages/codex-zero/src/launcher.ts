// The codex-zero launch plan resolves skill sources and carries core's
// version-pinned argv/fsPlan to the CLI. The real launcher has one additional
// session-only step: after materializing CODEX_HOME, prepareCodexSession asks
// codex app-server for exact discovered skill paths and writes the disable set
// into that disposable home. It never edits shared state or the compiled argv.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import {
  bundledPluginDir,
  compile,
  harnessInvocation,
  LEVEL_ALIASES,
  SUMMON_ONLY_LEVELS,
  resolveSkill,
  sessionPath,
  type CompileResult,
  type FsOp,
  type Posture,
  type ResolvedSkill,
  liveRungRoute,
  type LiveRungs,
} from "skill-zero";

// The rungs that are armed LIVE, in-session, and have no boot-posture mapping.
// They do not refuse: ultra is ratified (N13) and nothing on the line refuses.
// They are simply a different dial from --level, and saying so is the honest
// answer — the launcher owns the subtractive boot dial, /skill-hell and
// /skill-ultra own the additive summon line.
export const SUMMON_ONLY: ReadonlySet<string> = new Set(SUMMON_ONLY_LEVELS);

/** The plugin this launcher adds at `zero`, or undefined when its folder is not there. */
export const PLUGIN_DIR = bundledPluginDir(import.meta.url);

/** The commands behind the live rungs, as this launcher's sessions have them (#343). */
export const LIVE_RUNGS: LiveRungs = {
  door: "codex-zero",
  harness: "Codex",
  cli: "codex",
  // Codex answers `/skill-hell` with "Unrecognized command" (0.179.0, #360).
  prefix: "$skill-heaven:",
  // Added with the plugin, so only when its folder is beside this launcher (#375).
  adds: PLUGIN_DIR ? ["skill-hell", "skill-ultra"] : [],
  at: PLUGIN_DIR ? ["zero"] : [],
};

/** A summon-line rung is not a boot posture. This is a redirect, not a gate. */
export function assertLevelAllowed(level: string | undefined): void {
  if (level && SUMMON_ONLY.has(level)) throw new Error(liveRungRoute(LIVE_RUNGS, level));
}

/** Resolve a Heaven --level alias to its posture, or undefined. */
export function resolveLevelAlias(level: string): Posture | undefined {
  return LEVEL_ALIASES[level];
}

export interface LaunchOptions {
  /** default "product-floor" (`--level zero`) */
  posture?: Posture;
  /** --skill <path>, repeatable. Curated only; core rejects it elsewhere. */
  skillPaths?: string[];
  model?: string;
  /** session dir: real writes land here (auth.json copy, curated skill dirs
   * under $SESSION/codex — see core's compileCodex). Pass "$SESSION" for a
   * dry run — nothing is written, and the printed plan then carries core's
   * own placeholder rather than a fake path. */
  sessionDir: string;
  /** The plugin folder to add at `zero`; left out, the launch goes without /summon. */
  doorPluginDir?: string;
  codexArgs?: string[]; // passthrough to codex (after our flags, e.g. the prompt)
}

export interface LaunchPlan {
  posture: Posture;
  command: string;
  argv: string[];
  env: Record<string, string>; // additions only (never removals)
  /** core's fsPlan, already substituted for this session dir. cli.ts
   * materializes it before the dynamic skills/list composition; nothing outside
   * the session dir is ever touched (P3). */
  fsPlan: FsOp[];
  /** core's compile notes, carried verbatim so the evidence travels with the plan. */
  notes: string[];
  skillCount: number;
  /** The resolved names copied into the session for curated readmission. */
  skillIds: string[];
  /** The cwd used by Codex's project-scope skill discovery. */
  workingDirectory: string;
  /** WP14's exact-path discovery licenses live exec on codex-cli 0.146.0. */
  execSupport: CompileResult["execSupport"];
}

const substSession = (s: string, sessionDir: string) => s.replaceAll("$SESSION", sessionDir);

function parseWorkingDirectory(args: string[]): string {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "-C" || arg === "--cd") {
      const value = args[index + 1];
      if (value) return resolve(value);
    }
    if (arg.startsWith("--cd=")) return resolve(arg.slice("--cd=".length));
  }
  return process.cwd();
}

interface CodexSkillMetadata {
  path: string;
  enabled: boolean;
}

function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path); // also expands Windows 8.3 names (#41)
  } catch {
    return resolve(path);
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

// Windows has no `sh` pipeline to hold app-server's stdin open, so a child Node
// does the same thing: send the request, wait, close.
const PIPE_HELPER = `
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const [call, requestPath] = [JSON.parse(process.argv[1]), process.argv[2]];
const child = spawn(call.command, call.args, {
  stdio: ["pipe", "inherit", "inherit"],
});
child.on("error", (e) => { process.stderr.write(e.message); process.exit(127); });
child.on("exit", (code) => process.exit(code ?? 1));
child.stdin.write(readFileSync(requestPath));
setTimeout(() => child.stdin.end(), 3000);
`;

function discoverCodexSkills(home: string, cwd: string): CodexSkillMetadata[] {
  const requestPath = join(home, ".skill-list-request.jsonl");
  const request = [
    {
      method: "initialize",
      id: 1,
      params: {
        clientInfo: { name: "codex-zero", version: "0.0.0" },
        capabilities: { experimentalApi: true },
      },
    },
    { method: "initialized" },
    { method: "skills/list", id: 2, params: { cwds: [cwd], forceReload: true } },
  ]
    .map((message) => JSON.stringify(message))
    .join("\n");
  writeFileSync(requestPath, `${request}\n`);

  try {
    // app-server performs the disk scan asynchronously. Keep stdin open long
    // enough for the response, while keeping every write under CODEX_HOME.
    const options = {
      cwd,
      env: { ...process.env, CODEX_HOME: home },
      encoding: "utf8" as const,
      maxBuffer: 64 * 1024 * 1024,
    };
    const shell = `{ cat ${shellQuote(requestPath)}; sleep 3; } | codex app-server --stdio`;
    const result =
      process.platform === "win32"
        ? spawnSync(
            process.execPath,
            ["-e", PIPE_HELPER, JSON.stringify(harnessInvocation("codex", ["app-server", "--stdio"])), requestPath],
            options,
          )
        : spawnSync("sh", ["-c", shell], options);
    if (result.error) throw new Error(`could not run codex skills/list: ${result.error.message}`);
    if (result.status !== 0) {
      const detail = String(result.stderr || "").trim();
      throw new Error(`codex skills/list failed${detail ? `: ${detail}` : ""}`);
    }

    const rows = String(result.stdout || "")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as { id?: number; result?: { data?: Array<{ skills?: CodexSkillMetadata[] }> } });
    const response = rows.find((row) => row.id === 2)?.result;
    const skills = response?.data?.flatMap((entry) => entry.skills ?? []);
    if (!skills) throw new Error("codex skills/list returned no skill data");
    return skills;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`could not run codex skills/list: ${(error as Error).message}`);
    }
    if (error instanceof SyntaxError) throw new Error(`codex skills/list returned invalid JSON: ${error.message}`);
    throw error;
  } finally {
    rmSync(requestPath, { force: true });
  }
}

/**
 * Complete WP14's dynamic Codex composition after the base fsPlan is materialized.
 * The app-server scan is intentionally outside core's pure compile() function:
 * --print remains a dry plan, while a real door launch discovers the exact roots
 * present in this session and writes only the disposable CODEX_HOME config.
 */
export function prepareCodexSession(plan: LaunchPlan): void {
  if (plan.command !== "codex" || plan.posture === "native") return;
  const home = plan.env.CODEX_HOME;
  if (!home) throw new Error("codex session is missing CODEX_HOME");
  // The plan only creates this dir as a side effect of copying auth.json (or
  // curated skills). A user who signs in without that file must still launch.
  mkdirSync(home, { recursive: true });

  const readmitted = new Set(
    plan.skillIds.map((id) => canonicalPath(join(home, "skills", id, "SKILL.md"))),
  );
  // The plan's own config turns the door's plugin on; its skills are the only others kept.
  const configPath = join(home, "config.toml");
  const base = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
  const plugins = canonicalPath(join(home, "plugins")) + sep;
  const discovered = discoverCodexSkills(home, plan.workingDirectory);
  const config = discovered
    .filter((skill) => {
      const path = canonicalPath(skill.path);
      return !readmitted.has(path) && !path.startsWith(plugins);
    })
    .map(
      (skill) =>
        `[[skills.config]]\npath = ${JSON.stringify(skill.path)}\nenabled = false\n`,
    )
    .join("\n");
  writeFileSync(configPath, base && config ? `${base}\n${config}` : base + config);
}

/** Plan a launch at any posture core composes for codex (see ../PROBE.md for what was verified). */
export function planLaunch(opts: LaunchOptions): LaunchPlan {
  const posture: Posture = opts.posture ?? "product-floor";
  const skills: ResolvedSkill[] = (opts.skillPaths ?? []).map((p) => resolveSkill(p));

  const compiled = compile({
    posture,
    harness: "codex",
    skills,
    ...(posture === "product-floor" && opts.doorPluginDir
      ? {
          doorPluginDir: opts.doorPluginDir,
          // `--print` shows the placeholder, as it does for the session dir.
          doorPluginSource: `skill-heaven-${opts.sessionDir === "$SESSION" ? "$RANDOM" : randomBytes(16).toString("hex")}`,
        }
      : {}),
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.codexArgs?.length ? { passthrough: opts.codexArgs } : {}),
  });

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(compiled.env)) env[k] = substSession(v, opts.sessionDir);

  return {
    posture,
    command: compiled.command,
    argv: compiled.argv.map((a) => substSession(a, opts.sessionDir)),
    env,
    fsPlan: compiled.fsPlan.map((op) =>
      op.kind === "write"
        ? { ...op, path: sessionPath(op.path, opts.sessionDir) }
        : { ...op, from: sessionPath(op.from, opts.sessionDir), to: sessionPath(op.to, opts.sessionDir) },
    ),
    notes: compiled.notes,
    skillCount: skills.length,
    skillIds: skills.map((skill) => skill.id),
    workingDirectory: parseWorkingDirectory(opts.codexArgs ?? []),
    execSupport: compiled.execSupport,
  };
}
