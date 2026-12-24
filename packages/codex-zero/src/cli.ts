// codex-zero CLI. Launches codex at a composed posture. Every write lands
// in a fresh temp dir (P3: zero shared-config mutation) — core's compiled
// fsPlan copies auth.json in and, at curated, skill dirs under
// $SESSION/codex; nothing outside the session dir is ever touched. `--print`
// shows the plan without spawning codex (and without needing codex
// installed).
//
// Non-native postures perform WP14's session-local exact-path discovery after
// materializing CODEX_HOME and before spawning codex. --print remains pure and
// shows the compiled route; a real launch asks codex app-server skills/list for
// the paths present in that disposable session, writes its skills.config there,
// and then starts the verified clean-room process.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEAVEN_LEVELS, SUMMON_ONLY_LEVELS, liveRungHelp, liveRungRoute, summonHelp, summonMissing, materialize, POSTURES, type Posture, prepareHarness, harnessStatus, holdSignals, runSteps, runStepsSync, type HarnessLaunch, type Steps } from "skill-zero";
import { LIVE_RUNGS, PLUGIN_DIR, planLaunch, prepareCodexSession, resolveLevelAlias } from "./launcher.js";

interface CliArgs {
  help: boolean;
  print: boolean;
  posture: string;
  postureProvided: boolean;
  level?: string;
  /** --skill <path>, repeatable */
  skills: string[];
  model?: string;
  codexArgs: string[];
}

export function parseArgs(argv: string[]): CliArgs {
  let help = false;
  let print = false;
  let posture = "product-floor";
  let postureProvided = false;
  let level: string | undefined;
  let model: string | undefined;
  const skills: string[] = [];
  const codexArgs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      codexArgs.push(...argv.slice(i + 1));
      break;
    } else if (a === "--help" || a === "-h") help = true;
    else if (a === "--print") print = true;
    else if (a === "--posture") {
      posture = argv[++i] ?? "";
      postureProvided = true;
    }
    else if (a === "--level") level = argv[++i];
    else if (a === "--model") model = argv[++i];
    else if (a === "--skill") {
      const p = argv[++i];
      if (p !== undefined) skills.push(p);
    } else codexArgs.push(a);
  }
  return { help, print, posture, postureProvided, level, skills, model, codexArgs };
}

function helpText(): string {
  return [
    "Usage: codex-zero [--level <level>] [options] [-- <codex args...>]",
    "",
    `  --level <level>    Heaven rung: ${HEAVEN_LEVELS.join("|")} (default: zero)`,
    ...summonHelp(LIVE_RUNGS),
    ...liveRungHelp(LIVE_RUNGS),
    "  --level native     Explicitly keep the user's native setup",
    "  --skill <path>     Skill for low/curated (repeatable)",
    "  --posture <name>   Internal/benchmark vocabulary (compatibility)",
    "  --model <model>    Select a Codex model",
    "  --print            Print the composed recipe without launching",
    "  -h, --help         Show this help",
    "",
  ].join("\n");
}

/** A step that waits for `work`. What goes wrong is thrown here, inside the steps, so that they clean up. */
function* waitFor(work: () => Promise<void>): Steps<void> {
  const nothing = { pid: 0, output: [], stdout: "", stderr: "", status: 0, signal: null };
  let failure: unknown;
  const step: HarnessLaunch = Object.assign(
    () => {
      failure = new Error("a launch waits for Codex, so it cannot run synchronously");
      return nothing;
    },
    {
      run: async () => {
        await work().catch((error: unknown) => (failure = error));
        return nothing;
      },
    },
  );
  yield step;
  if (failure) throw failure;
}

/** The launch, yielding just before the harness starts, so a pending signal can be seen, and to run it. */
function* steps(argv: string[]): Steps<number> {
  const args = parseArgs(argv);

  if (args.help) {
    process.stdout.write(helpText());
    return 0;
  }

  // The upper band (high · xhigh · max · ultra) is armed live, in-session.
  // It routes below to
  // the live /skill-hell surface instead of being treated as postures.
  let posture = args.posture;
  if (args.level !== undefined) {
    // Like pi-zero (and unlike claude-zero, whose --posture is its sole
    // ratified selector), codex-zero implements off/low as working
    // aliases. Gated levels never reach here (refused above).
    const aliased = resolveLevelAlias(args.level);
    if (!aliased) {
      if ((SUMMON_ONLY_LEVELS as readonly string[]).includes(args.level)) {
        // Not a gate. The upper band is armed LIVE, in-session — a different
        // dial from the launcher's boot posture. Nothing on the line refuses (N13).
        process.stderr.write(`codex-zero: ${liveRungRoute(LIVE_RUNGS, args.level)}\n`);
      } else {
        process.stderr.write(`codex-zero: unknown --level "${args.level}" — choose ${HEAVEN_LEVELS.join("|")}, or native.\n`);
      }
      return 2;
    }
    if (args.postureProvided && posture !== aliased) {
      process.stderr.write(`codex-zero: --level ${args.level} (= ${aliased}) contradicts --posture ${posture}.\n`);
      return 2;
    }
    posture = aliased;
  }

  if (!(POSTURES as readonly string[]).includes(posture)) {
    process.stderr.write(
      `codex-zero: unknown --posture "${posture}" — not a posture core knows at all. Known: ${POSTURES.join(", ")}.\n`,
    );
    return 2;
  }

  if (posture === "product-floor" && !PLUGIN_DIR) process.stderr.write(`codex-zero: ${summonMissing(LIVE_RUNGS)}\n`);

  if (args.print) {
    // Dry run: show the plan without touching disk — no temp dir to leak. The
    // session dir stays core's own "$SESSION" placeholder so the printed
    // paths say what they are instead of pretending to be real.
    let plan;
    try {
      plan = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        sessionDir: "$SESSION",
        codexArgs: args.codexArgs,
        doorPluginDir: PLUGIN_DIR,
      });
    } catch (e) {
      process.stderr.write(`codex-zero: ${(e as Error).message}\n`);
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

  // Real launch: materialize the fsPlan (auth.json copy, curated skill dirs)
  // into a fresh temp dir, spawn codex, then remove it once codex exits
  // (the launch step waits for it). Nothing touches the user's real ~/.codex
  // (P3) — codex reads its scoped $CODEX_HOME from the session dir only.
  // A signal must neither leave the session dir behind nor be followed by a launch (#33).
  const signals = holdSignals();
  const sessionDir = mkdtempSync(join(tmpdir(), "codex-zero-"));
  try {
    let live;
    try {
      live = planLaunch({
        posture: posture as Posture,
        skillPaths: args.skills,
        model: args.model,
        sessionDir,
        codexArgs: args.codexArgs,
        doorPluginDir: PLUGIN_DIR,
      });
      materialize(live.fsPlan, sessionDir);
      const plan = live;
      yield* waitFor(() =>
        prepareCodexSession(plan, {
          stopped: () => signals.caught() !== null,
          onSlow: (limitMs) => process.stderr.write(`codex-zero: waiting for Codex to list its skills, for up to ${limitMs / 1000} seconds. A first start can be slow.\n`),
        }),
      );
    } catch (e) {
      const caught = signals.caught();
      if (caught !== null) return caught;
      process.stderr.write(`codex-zero: ${(e as Error).message}\n`);
      return 2;
    }

    if (live.execSupport !== "exec") {
      process.stderr.write(
        `codex-zero: ${live.posture} compiled as a recipe (cells not verified for live exec — see ../PROBE.md) — use --print.\n`,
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
    const r = (yield launch)!;
    if (r.error) {
      const err = r.error as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        process.stderr.write(`codex-zero: could not find the \`codex\` binary on PATH.\n`);
        return 127;
      }
      process.stderr.write(`codex-zero: failed to launch codex: ${err.message}\n`);
      return 1;
    }
    return harnessStatus(r);
  } finally {
    rmSync(sessionDir, { recursive: true, force: true });
    signals.release();
  }
}

/** Without a launch: `--help`, `--print` and refusals. A launch waits for Codex, so it needs `runSteps`. */
export function run(argv: string[]): number {
  return runStepsSync(steps(argv));
}

const isMain = process.argv[1]?.endsWith("cli.ts");
if (isMain) process.exit(await runSteps(steps(process.argv.slice(2))));
