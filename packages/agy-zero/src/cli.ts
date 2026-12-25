// agy-zero CLI. Launches Antigravity CLI (agy) at a composed posture.
// Every write lands in a fresh temp dir (P3: zero shared-config mutation).
// --print shows the plan without spawning agy.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEAVEN_LEVELS, SUMMON_ONLY_LEVELS, liveRungHelp, liveRungRoute, summonHelp, summonMissing, materialize, POSTURES, type Posture, prepareHarness, harnessStatus, holdSignals, runSteps, runStepsSync, type Steps } from "skill-zero";
import { LIVE_RUNGS, PLUGIN_DIR, planLaunch, resolveLevelAlias } from "./launcher.js";

interface CliArgs {
  help: boolean;
  print: boolean;
  posture: string;
  postureProvided: boolean;
  level?: string;
  skills: string[];
  model?: string;
  prompt?: string;
  isolateHome: boolean;
  agyArgs: string[];
}

export function parseArgs(argv: string[]): CliArgs {
  let help = false;
  let print = false;
  let posture = "product-floor";
  let postureProvided = false;
  let level: string | undefined;
  let model: string | undefined;
  let prompt: string | undefined;
  let isolateHome = false;
  const skills: string[] = [];
  const agyArgs: string[] = [];

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--") {
      agyArgs.push(...argv.slice(index + 1));
      break;
    } else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--print") print = true;
    else if (arg === "--isolate-home") isolateHome = true;
    else if (arg === "--posture") {
      posture = argv[++index] ?? "";
      postureProvided = true;
    } else if (arg === "--level") {
      level = argv[++index];
    } else if (arg === "--model") {
      model = argv[++index];
    } else if (arg === "-p" || arg === "--print-prompt" || arg === "--prompt") {
      prompt = argv[++index];
    } else if (arg === "--skill") {
      const path = argv[++index];
      if (path !== undefined) skills.push(path);
    } else {
      agyArgs.push(arg);
    }
  }

  return { help, print, posture, postureProvided, level, skills, model, prompt, isolateHome, agyArgs };
}

function helpText(): string {
  return [
    "Usage: agy-zero [--level <level>] [options] [-- <agy args...>]",
    "",
    `  --level <level>    Heaven rung: ${HEAVEN_LEVELS.join("|")} (default: zero)`,
    ...summonHelp(LIVE_RUNGS),
    ...liveRungHelp(LIVE_RUNGS),
    "  --level native     Explicitly keep the user's native setup",
    "  --skill <path>     Skill for low/curated (repeatable; requires --isolate-home)",
    "  --isolate-home     Isolate HOME to a session directory. On macOS, this makes the",
    "                     login keychain unreachable, falling back to file tokens and a",
    "                     distinct session account.",
    "  --posture <name>   Internal/benchmark vocabulary (compatibility)",
    "  --model <model>    Select an Antigravity model",
    "  -p, --prompt <msg> Run non-interactively with prompt",
    "  --print            Print the composed plan without launching",
    "  -h, --help         Show this help",
    "",
    "Permissions: native Antigravity permission prompts are preserved by default.",
    "Pass -- --dangerously-skip-permissions explicitly to opt into permission bypass.",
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

  if (args.isolateHome && process.platform === "darwin") {
    process.stderr.write(
      "agy-zero: warning: --isolate-home makes macOS login keychain unreachable; agy will fall back to file tokens and run as a distinct account.\n",
    );
  }

  let posture = args.posture;
  if (args.level !== undefined) {
    const aliased = resolveLevelAlias(args.level);
    if (!aliased) {
      if ((SUMMON_ONLY_LEVELS as readonly string[]).includes(args.level)) {
        process.stderr.write(`agy-zero: ${liveRungRoute(LIVE_RUNGS, args.level)}\n`);
      } else {
        process.stderr.write(`agy-zero: unknown --level "${args.level}" — choose ${HEAVEN_LEVELS.join("|")}, or native.\n`);
      }
      return 2;
    }
    if (args.postureProvided && posture !== aliased) {
      process.stderr.write(`agy-zero: --level ${args.level} (= ${aliased}) contradicts --posture ${posture}.\n`);
      return 2;
    }
    posture = aliased;
  }

  if (!(POSTURES as readonly string[]).includes(posture)) {
    process.stderr.write(
      `agy-zero: unknown --posture "${posture}" — not a posture core knows at all. Known: ${POSTURES.join(", ")}.\n`,
    );
    return 2;
  }

  // Without --isolate-home the door runs under the real HOME: the vanilla login
  // and the macOS login keychain stay reachable, which is the whole point. The
  // cost is that agy 1.2.13 exposes no skills-off switch (probed: two runs with
  // `--disable-slash-commands` still saw the ambient set), so ~/.gemini skills
  // and plugins ARE still loaded. Say that out loud rather than let the door
  // claim a clean room it did not build.
  if (!args.isolateHome && posture !== "native") {
    process.stderr.write(
      "agy-zero: no --isolate-home: your vanilla login and macOS keychain are kept, " +
        "but ambient ~/.gemini skills are NOT suppressed on agy 1.2.13. " +
        "Pass --isolate-home for a clean room.\n",
    );
  }

  if (posture === "product-floor") {
    if (!PLUGIN_DIR) process.stderr.write(`agy-zero: ${summonMissing(LIVE_RUNGS)}\n`);
    else if (!args.isolateHome) {
      process.stderr.write(
        "agy-zero: /summon is not added without --isolate-home: agy reads plugins only from your profile or the project. " +
          "A Skill Heaven plugin you installed still works.\n",
      );
    }
  }

  if (args.print) {
    let plan;
    try {
      plan = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        prompt: args.prompt,
        sessionDir: "$SESSION",
        agyArgs: args.agyArgs,
        doorPluginDir: PLUGIN_DIR,
        zeroCuts: process.env.SKILL_HEAVEN_ZERO_CUTS,
        isolateHome: args.isolateHome,
      });
    } catch (error) {
      process.stderr.write(`agy-zero: ${(error as Error).message}\n`);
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
  const sessionDir = mkdtempSync(join(tmpdir(), "agy-zero-"));
  try {
    let live;
    try {
      live = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        prompt: args.prompt,
        sessionDir,
        agyArgs: args.agyArgs,
        doorPluginDir: PLUGIN_DIR,
        zeroCuts: process.env.SKILL_HEAVEN_ZERO_CUTS,
        isolateHome: args.isolateHome,
      });
      materialize(live.fsPlan, sessionDir);
    } catch (error) {
      process.stderr.write(`agy-zero: ${(error as Error).message}\n`);
      return 2;
    }

    if (live.execSupport !== "exec") {
      process.stderr.write(
        `agy-zero: ${live.posture} compiled as a recipe (cells not verified for clean live exec — see ../PROBE.md) — use --print.\n`,
      );
      return 2;
    }

    const launch = prepareHarness(live.command, live.argv, {
      stdio: "inherit",
      env: { ...process.env, ...live.env },
    });
    yield;
    const caught = signals.caught();
    if (caught !== null) return caught;
    const result = (yield launch)!;
    if (result.error) {
      const error = result.error as NodeJS.ErrnoException;
      if (error.code === "ENOENT") {
        process.stderr.write("agy-zero: could not find the `agy` binary on PATH.\n");
        return 127;
      }
      process.stderr.write(`agy-zero: failed to launch agy: ${error.message}\n`);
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

const isMain = process.argv[1]?.endsWith("cli.ts") || process.argv[1]?.endsWith("cli.js");
if (isMain) process.exit(await runSteps(steps(process.argv.slice(2))));
