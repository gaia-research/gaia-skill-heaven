// The grok-zero launch plan. Core owns the version-pinned Grok route; this
// module resolves --skill paths, substitutes session placeholders, and carries
// the plan to the CLI. It never writes shared Grok state.

import { readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import {
  bundledPluginDir,
  compile,
  DOOR_PLUGIN_NAME,
  GROK_DOOR_PLUGIN_PATH,
  spawnHarnessSync,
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
import { statusLineParts } from "./statusline.js";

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
  door: "grok-zero",
  harness: "Grok",
  cli: "grok",
  prefix: "/",
  // Added with the plugin, so only when its folder is beside this launcher (#375).
  adds: PLUGIN_DIR ? ["skill-hell", "skill-ultra"] : [],
  at: PLUGIN_DIR ? ["zero"] : [],
};

/** A summon-line rung is not a boot posture. This is a redirect, not a gate. */
export function assertLevelAllowed(level: string | undefined): void {
  if (level && SUMMON_ONLY.has(level)) throw new Error(liveRungRoute(LIVE_RUNGS, level));
}

export function resolveLevelAlias(level: string): Posture | undefined {
  return LEVEL_ALIASES[level];
}

export interface LaunchOptions {
  /** default "product-floor" (`--level zero`) */
  posture?: Posture;
  /** --skill <path>, repeatable. Curated copies each directory into the scoped profile. */
  skillPaths?: string[];
  model?: string;
  /** SKILL_HEAVEN_STATUS=off: do not set the session's status line at all. */
  noStatusLine?: boolean;
  /** Pass "$SESSION" for dry-run output. */
  sessionDir: string;
  /** The plugin folder to add at `zero`; left out, the launch goes without /summon. */
  doorPluginDir?: string;
  grokArgs?: string[];
}

export interface LaunchPlan {
  posture: Posture;
  command: string;
  argv: string[];
  env: Record<string, string>;
  fsPlan: FsOp[];
  notes: string[];
  skillCount: number;
  /** The resolved names copied into the session for curated readmission. */
  skillIds: string[];
  /** The cwd whose project-scope skills must be discovered. */
  workingDirectory: string;
  /** The `[ui.status_line]` block of the session config, or "" for none. */
  statusLineToml: string;
  execSupport: CompileResult["execSupport"];
}

const subst = (value: string, sessionDir: string): string =>
  value.replaceAll("$SESSION", sessionDir).replaceAll("$CWD", process.cwd());

function formatIgnoreEntries(paths: string[]): string {
  return paths.map((path) => `  ${JSON.stringify(path)},`).join("\n");
}

function discoverSymlinkIgnores(): string[] {
  const root = join(homedir(), ".agents", "skills");
  try {
    return readdirSync(root).flatMap((name) => {
      const path = join(root, name);
      try {
        const target = realpathSync(path);
        return target === path ? [] : [target];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function discoverAncestorIgnores(): string[] {
  const roots = [".grok", ".agents", ".claude", ".cursor"];
  const paths: string[] = [];
  let current = process.cwd();
  while (true) {
    for (const root of roots) paths.push(join(current, root, "skills"));
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return paths;
}

function substituteConfig(value: string, sessionDir: string): string {
  const symlinkIgnores = discoverSymlinkIgnores();
  return subst(value, sessionDir)
    .replace(
      '  "$SYMLINK_IGNORES",\n',
      formatIgnoreEntries(symlinkIgnores) + (symlinkIgnores.length ? "\n" : ""),
    )
    .replace('  "$ANCESTOR_IGNORES"\n', formatIgnoreEntries(discoverAncestorIgnores()) + "\n");
}

function parseWorkingDirectory(args: string[]): string {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--cwd") {
      const value = args[index + 1];
      if (value) return resolve(value);
    }
    if (arg.startsWith("--cwd=")) return resolve(arg.slice("--cwd=".length));
  }
  return process.cwd();
}

interface GrokSkillMetadata {
  name: string;
  source: { path: string };
}

interface GrokPluginMetadata {
  name: string;
  path?: string;
  enabled: boolean;
}

interface GrokInspectReport {
  skills: GrokSkillMetadata[];
  plugins?: GrokPluginMetadata[];
}

function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path); // also expands Windows 8.3 names (#41)
  } catch {
    return resolve(path);
  }
}

function inspectGrok(home: string, cwd: string): GrokInspectReport {
  const result = spawnHarnessSync("grok", ["inspect", "--json"], {
    cwd,
    env: { ...process.env, GROK_HOME: home },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`could not run grok inspect: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = String(result.stderr || "").trim();
    throw new Error(`grok inspect failed${detail ? `: ${detail}` : ""}`);
  }
  try {
    const report = JSON.parse(String(result.stdout || "")) as GrokInspectReport;
    if (!Array.isArray(report.skills)) throw new Error("grok inspect returned no skill data");
    return report;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`grok inspect returned invalid JSON: ${error.message}`);
    throw error;
  }
}

function writeGrokSessionConfig(
  home: string,
  ignores: Set<string>,
  disabledPlugins: Set<string>,
  doorPlugin: boolean,
  statusLineToml: string,
): void {
  let config = "[compat.claude]\nskills = false\n\n[compat.cursor]\nskills = false\n\n";
  if (doorPlugin) config += `[plugins]\nenabled = ["${DOOR_PLUGIN_NAME}"]\n\n`;
  if (disabledPlugins.size) {
    config += `[plugins]\ndisabled = [${[...disabledPlugins].sort().map((name) => JSON.stringify(name)).join(", ")}]\n\n`;
  }
  config += "[skills]\nignore = [\n";
  for (const path of [...ignores].sort()) config += `  ${JSON.stringify(path)},\n`;
  config += `]\n${statusLineToml}`;
  writeFileSync(join(home, "config.toml"), config);
}

/**
 * Complete WP14's Grok composition after the base fsPlan is materialized.
 * `grok inspect --json` is the hard disk enumerator. A few passes are needed:
 * disabling Claude compatibility can expose a second user root, and plugin
 * skills require the observed plugin names in addition to path ignores.
 *
 * Returns why the door's own plugin does not load after all, or undefined.
 */
export function prepareGrokSession(plan: LaunchPlan): string | undefined {
  if (plan.command !== "grok" || plan.posture === "native") return undefined;
  const home = plan.env.GROK_HOME;
  if (!home) throw new Error("grok session is missing GROK_HOME");

  const readmitted = new Set(
    plan.skillIds.map((id) => canonicalPath(join(home, "skills", id, "SKILL.md"))),
  );
  const ignores = new Set<string>();
  const disabledPlugins = new Set<string>();
  const doorPath = canonicalPath(sessionPath(GROK_DOOR_PLUGIN_PATH, dirname(home)));
  let doorPlugin = plan.fsPlan.some((op) => op.kind === "copyDir" && canonicalPath(op.to) === doorPath);
  let problem: string | undefined;
  for (let round = 0; round < 4; round++) {
    const before = `${[...ignores].sort().join("\n")}\0${[...disabledPlugins].sort().join("\n")}\0${doorPlugin}`;
    const report = inspectGrok(home, plan.workingDirectory);
    // Grok loads one plugin per name. A project's copy wins over ours, and enabling the name
    // would turn that copy on, which is not for a launcher to decide.
    const named = doorPlugin ? (report.plugins ?? []).filter((plugin) => plugin.name === DOOR_PLUGIN_NAME) : [];
    if (named.some((plugin) => plugin.path && canonicalPath(plugin.path) !== doorPath)) {
      doorPlugin = false;
      problem = "/summon is not added to this session: this project has its own skill-heaven plugin, and Grok loads that one once you turn it on.";
    } else if (named.some((plugin) => !plugin.enabled)) {
      problem = "/summon is not in this session: a Grok setting for this project or machine turns the skill-heaven plugin off.";
    }
    for (const skill of report.skills) {
      const path = canonicalPath(skill.source.path);
      if (readmitted.has(path) || (doorPlugin && path.startsWith(doorPath + sep))) continue;
      ignores.add(skill.source.path);
      ignores.add(dirname(skill.source.path));
    }
    if (plan.posture === "floor" || plan.posture === "curated") {
      for (const plugin of report.plugins ?? []) {
        if (plugin.enabled) disabledPlugins.add(plugin.name);
      }
    }
    writeGrokSessionConfig(home, ignores, disabledPlugins, doorPlugin, plan.statusLineToml);
    const after = `${[...ignores].sort().join("\n")}\0${[...disabledPlugins].sort().join("\n")}\0${doorPlugin}`;
    if (before === after) break;
  }
  return problem;
}

function substituteFsOp(op: FsOp, sessionDir: string): FsOp {
  if (op.kind === "write") {
    return { ...op, path: sessionPath(op.path, sessionDir), contents: substituteConfig(op.contents, sessionDir) };
  }
  return { ...op, from: sessionPath(op.from, sessionDir), to: sessionPath(op.to, sessionDir) };
}

/** Plan a Grok launch grounded in ../PROBE.md. */
export function planLaunch(opts: LaunchOptions): LaunchPlan {
  const posture: Posture = opts.posture ?? "product-floor";
  const skills: ResolvedSkill[] = (opts.skillPaths ?? []).map((path) => resolveSkill(path));

  const compiled = compile({
    posture,
    harness: "grok",
    skills,
    ...(posture === "product-floor" && opts.doorPluginDir ? { doorPluginDir: opts.doorPluginDir } : {}),
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.grokArgs?.length ? { passthrough: opts.grokArgs } : {}),
  });

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(compiled.env)) env[key] = subst(value, opts.sessionDir);
  const fsPlan = compiled.fsPlan.map((op) => substituteFsOp(op, opts.sessionDir));

  const statusLine = opts.noStatusLine ? null : statusLineParts(posture, opts.sessionDir);
  if (statusLine) {
    Object.assign(env, statusLine.env);
    const config = join(opts.sessionDir, "grok", "config.toml");
    for (const op of fsPlan) if (op.kind === "write" && resolve(op.path) === resolve(config)) op.contents += statusLine.toml;
    fsPlan.push(...statusLine.fsPlan);
  }

  return {
    posture,
    command: compiled.command,
    argv: compiled.argv.map((arg) => subst(arg, opts.sessionDir)),
    env,
    fsPlan,
    notes: compiled.notes,
    skillCount: skills.length,
    skillIds: skills.map((skill) => skill.id),
    workingDirectory: parseWorkingDirectory(opts.grokArgs ?? []),
    statusLineToml: statusLine?.toml ?? "",
    execSupport: compiled.execSupport,
  };
}
