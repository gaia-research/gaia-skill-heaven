// The agy-zero launch plan. Core owns every posture composition; this
// module resolves --skill paths, substitutes $SESSION, and carries core's
// verified plan back to the CLI. It never writes shared Antigravity state.

import {
  AGY_DOOR_PLUGIN_PATH,
  bundledPluginDir,
  compile,
  mcpConfigWithCut,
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
  door: "agy-zero",
  harness: "Antigravity",
  cli: "agy",
  prefix: "/skill-heaven:",
  // Added with the plugin, so only when its folder is beside this launcher (#375).
  adds: PLUGIN_DIR ? ["skill-hell", "skill-ultra"] : [],
  at: PLUGIN_DIR ? ["zero --isolate-home"] : [],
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
  prompt?: string;
  /** Pass "$SESSION" for dry-run output. Curated fsPlan writes only below it. */
  sessionDir: string;
  agyArgs?: string[];
  isolateHome?: boolean;
  /** The plugin folder to add at `zero` with isolateHome; left out, the launch goes without /summon. */
  doorPluginDir?: string;
  /** SKILL_HEAVEN_ZERO_CUTS as the launcher has it, for the server of that plugin. */
  zeroCuts?: string;
}

export interface LaunchPlan {
  posture: Posture;
  command: string;
  argv: string[];
  env: Record<string, string>;
  fsPlan: FsOp[];
  notes: string[];
  skillCount: number;
  execSupport: CompileResult["execSupport"];
}

const substSession = (value: string, sessionDir: string) => value.replaceAll("$SESSION", sessionDir);

/** Plan a verified Antigravity launch grounded in ../PROBE.md. */
export function planLaunch(opts: LaunchOptions): LaunchPlan {
  const posture: Posture = opts.posture ?? "product-floor";
  const skills: ResolvedSkill[] = (opts.skillPaths ?? []).map((path) => resolveSkill(path));

  // The real HOME keeps its own plugins, so only an isolated one gets a copy.
  const doorPluginDir = posture === "product-floor" && opts.isolateHome ? opts.doorPluginDir : undefined;

  const compiled = compile({
    posture,
    harness: "agy",
    skills,
    isolateHome: opts.isolateHome,
    ...(doorPluginDir ? { doorPluginDir } : {}),
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.prompt !== undefined ? { prompt: opts.prompt } : {}),
    ...(opts.agyArgs?.length ? { passthrough: opts.agyArgs } : {}),
  });

  // Whether agy hands its environment to a plugin's server is not known, so the cut goes in the file.
  // agy 1.5.2 reads one of two files, depending on a flag of its own (`agy plugin validate`).
  const fsPlan: FsOp[] = doorPluginDir
    ? [
        ...compiled.fsPlan,
        ...["mcp_config.json", "mcp.json"].map(
          (file): FsOp => ({ kind: "write", path: `${AGY_DOOR_PLUGIN_PATH}/${file}`, contents: mcpConfigWithCut(doorPluginDir, file, opts.zeroCuts) }),
        ),
      ]
    : compiled.fsPlan;

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(compiled.env)) {
    env[key] = substSession(value, opts.sessionDir);
  }

  return {
    posture,
    command: compiled.command,
    argv: compiled.argv.map((arg) => substSession(arg, opts.sessionDir)),
    env,
    fsPlan: fsPlan.map((op) =>
      op.kind === "write"
        ? { ...op, path: sessionPath(op.path, opts.sessionDir) }
        : {
            ...op,
            from: sessionPath(op.from, opts.sessionDir),
            to: sessionPath(op.to, opts.sessionDir),
          },
    ),
    notes: compiled.notes,
    skillCount: skills.length,
    execSupport: compiled.execSupport,
  };
}
