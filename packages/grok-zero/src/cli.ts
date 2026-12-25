// grok-zero CLI. Grok's non-native routes perform WP14's session-local
// inspect/config composition after materializing GROK_HOME. --print shows the
// compiled plan without spawning Grok; a real launch discovers exact paths and
// observed plugin names before spawning the verified route.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEAVEN_LEVELS, SUMMON_ONLY_LEVELS, liveRungHelp, liveRungRoute, summonHelp, summonMissing, materialize, POSTURES, type Posture, prepareHarness, harnessStatus, holdSignals, runSteps, runStepsSync, type Steps } from "skill-zero";
import { statusModeFrom } from "@gaia-skill-heaven/status/terminal";
import { LIVE_RUNGS, PLUGIN_DIR, planLaunch, prepareGrokSession, resolveLevelAlias } from "./launcher.js";

interface CliArgs {
  help: boolean;
  print: boolean;
  posture: string;
  postureProvided: boolean;
  level?: string;
  skills: string[];
  model?: string;
  grokArgs: string[];
}

export function parseArgs(argv: string[]): CliArgs {
  let help = false;
  let print = false;
  let posture = "product-floor";
  let postureProvided = false;
  let level: string | undefined;
  let model: string | undefined;
  const skills: string[] = [];
  const grokArgs: string[] = [];

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--") {
      grokArgs.push(...argv.slice(index + 1));
      break;
    } else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--print") print = true;
    else if (arg === "--posture") {
      posture = argv[++index] ?? "";
      postureProvided = true;
    }
    else if (arg === "--level") level = argv[++index];
    else if (arg === "--model") model = argv[++index];
    else if (arg === "--skill") {
      const path = argv[++index];
      if (path !== undefined) skills.push(path);
    } else grokArgs.push(arg);
  }

  return { help, print, posture, postureProvided, level, skills, model, grokArgs };
}

function helpText(): string {
  return [
    "Usage: grok-zero [--level <level>] [options] [-- <grok args...>]",
    "",
    `  --level <level>    Heaven rung: ${HEAVEN_LEVELS.join("|")} (default: zero)`,
    ...summonHelp(LIVE_RUNGS),
    ...liveRungHelp(LIVE_RUNGS),
    "  --level native     Explicitly keep the user's native setup",
    "  --skill <path>     Skill for low/curated (repeatable)",
    "  --posture <name>   Internal/benchmark vocabulary (compatibility)",
    "  --model <model>    Select a Grok model",
    "  --print            Print the composed recipe without launching",
    "  -h, --help         Show this help",
    "",
  ].join("\n");
}

/** The launch, yielding just before the harness starts, so a pending signal can be seen, and to run it. */
function* steps(argv: string[]): Steps<number> {
  const args = parseArgs(argv);

  if (args.help) {
    process.stdout.write(helpText());
    return 0;
  }

  // Keep the refusal and uncaught-throw exit behavior identical to pi-zero.
  let posture = args.posture;
  if (args.level !== undefined) {
    const aliased = resolveLevelAlias(args.level);
    if (!aliased) {
      if ((SUMMON_ONLY_LEVELS as readonly string[]).includes(args.level)) {
        // Not a gate. The upper band is armed LIVE, in-session — a different
        // dial from the launcher's boot posture. Nothing on the line refuses (N13).
        process.stderr.write(`grok-zero: ${liveRungRoute(LIVE_RUNGS, args.level)}\n`);
      } else {
        process.stderr.write(`grok-zero: unknown --level "${args.level}" — choose ${HEAVEN_LEVELS.join("|")}, or native.\n`);
      }
      return 2;
    }
    if (args.postureProvided && posture !== aliased) {
      process.stderr.write(`grok-zero: --level ${args.level} (= ${aliased}) contradicts --posture ${posture}.\n`);
      return 2;
    }
    posture = aliased;
  }

  if (!(POSTURES as readonly string[]).includes(posture)) {
    process.stderr.write(
      `grok-zero: unknown --posture "${posture}" — not a posture core knows at all. Known: ${POSTURES.join(", ")}.\n`,
    );
    return 2;
  }

  if (posture === "product-floor" && !PLUGIN_DIR) process.stderr.write(`grok-zero: ${summonMissing(LIVE_RUNGS)}\n`);

  // `off` sets no status line at all, so the session has no row and runs no script for one.
  const noStatusLine = statusModeFrom(process.env.SKILL_HEAVEN_STATUS) === "off";

  if (args.print) {
    let plan;
    try {
      plan = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        noStatusLine,
        sessionDir: "$SESSION",
        grokArgs: args.grokArgs,
        doorPluginDir: PLUGIN_DIR,
      });
    } catch (error) {
      process.stderr.write(`grok-zero: ${(error as Error).message}\n`);
      return 2;
    }

    process.stdout.write(
      `${JSON.stringify(
        {
          posture: plan.posture,
          skillCount: plan.skillCount,
          command: plan.command,
          argv: plan.argv,
          env: plan.env,
          fsPlan: plan.fsPlan,
          notes: plan.notes,
          execSupport: plan.execSupport,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  // A signal must neither leave the session dir behind nor be followed by a launch (#33).
  const signals = holdSignals();
  const sessionDir = mkdtempSync(join(tmpdir(), "grok-zero-"));
  try {
    let live;
    try {
      live = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        noStatusLine,
        sessionDir,
        grokArgs: args.grokArgs,
        doorPluginDir: PLUGIN_DIR,
      });
      materialize(live.fsPlan, sessionDir);
      const problem = prepareGrokSession(live);
      if (problem) process.stderr.write(`grok-zero: ${problem}\n`);
    } catch (error) {
      process.stderr.write(`grok-zero: ${(error as Error).message}\n`);
      return 2;
    }

    if (live.execSupport !== "exec") {
      process.stderr.write(
        `grok-zero: ${live.posture} compiled as a recipe (cells not verified for portable live exec — see ../PROBE.md) — use --print.\n`,
      );
      return 2;
    }

    const launch = prepareHarness(live.command, live.argv, {
      stdio: "inherit",
      // Grok passes its environment on to the plugin's summon server, which would then take over the session of the
      // Claude Code conversation whose shell started this. Grok reads the server from the file that Claude Code reads
      // too, so that file cannot say it.
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: undefined, ...live.env },
    });
    yield;
    const caught = signals.caught();
    if (caught !== null) return caught;
    const result = (yield launch)!;
    if (result.error) {
      const error = result.error as NodeJS.ErrnoException;
      if (error.code === "ENOENT") {
        process.stderr.write("grok-zero: could not find the `grok` binary on PATH.\n");
        return 127;
      }
      process.stderr.write(`grok-zero: failed to launch grok: ${error.message}\n`);
      return 1;
    }
    return harnessStatus(result);
  } finally {
    rmSync(sessionDir, { recursive: true, force: true });
    signals.release();
  }
}

export function run(argv: string[]): number {
  return runStepsSync(steps(argv));
}

const isMain = process.argv[1]?.endsWith("cli.ts");
if (isMain) process.exit(await runSteps(steps(process.argv.slice(2))));
