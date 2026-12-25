#!/usr/bin/env node
// Credential-free harness compatibility checks (#35).
//
//   node scripts/compat-check.mjs <pi|codex|grok|agy|hermes> [--pin <version>]
//     [--source <dir>]  install the plugin from another copy of this repo (negative controls)
//     [--no-typed]      skip the typed commands (pi, codex, grok)
//
// Runs against whatever `pi` / `codex` / `grok` / `agy` / `hermes` is on PATH. Every line it prints is tagged with
// the evidence level it actually reaches:
//
//   [structural] reads the installed harness binary (version / --help / a local
//                protocol call) and compares it with what the door composes.
//                No model call, no credentials. For the typed commands, the real program
//                talks to a stand-in model server in this process, which answers with a fixed
//                line or, for the zero cut (#374), with one summon call.
//   [dry-run]    runs the door's `--print` (composes a plan; never execs the harness,
//                so it does NOT vary with the installed harness version).
//
// There is deliberately no [session] level here: CI has no harness credentials, and a
// session cell must never be faked. See docs/COMPAT-MATRIX.md.
//
// Harness invocations use a throwaway HOME / config dir; nothing of the caller's is read.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { checkTypedCommands, isolatedEnv, run, TYPED_HARNESSES } from "./compat-real.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [, , harness, ...rest] = process.argv;
const pinAt = rest.indexOf("--pin");
const pin = pinAt >= 0 ? rest[pinAt + 1] : undefined;
const sourceAt = rest.indexOf("--source");
const source = sourceAt >= 0 ? resolve(rest[sourceAt + 1]) : REPO;

if (!["pi", "codex", "grok", "agy", "hermes"].includes(harness ?? "")) {
  console.error("usage: compat-check.mjs <pi|codex|grok|agy|hermes> [--pin <version>]");
  process.exit(2);
}

const sandbox = mkdtempSync(join(tmpdir(), "compat-check-"));
const env = isolatedEnv(sandbox);
mkdirSync(env.CODEX_HOME, { recursive: true });
mkdirSync(env.PI_CODING_AGENT_DIR, { recursive: true });
let failed = 0;
/** @param {string} level @param {string} name @param {boolean} ok @param {string} [detail] */
const report = (level, name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} [${level}] ${name}${detail ? ` -- ${detail}` : ""}`);
};

// 1. installed version (and equality with the pin, when pinned)
const ver = await run(harness, ["--version"], { env });
// hermes prints other numbers too (release date, update notices): anchor on its own banner.
const installed = (harness === "hermes" ? /Hermes Agent v(\d+\.\d+\.\d+(?:[-.\w]*)?)/ : /(\d+\.\d+\.\d+(?:[-.\w]*)?)/).exec(`${ver.stdout}${ver.stderr}`)?.[1];
report("structural", `${harness} --version`, ver.status === 0 && !!installed, (ver.stdout || ver.stderr).trim());
if (pin) report("structural", `installed version equals pin ${pin}`, installed === pin, `installed ${installed}`);

// 2. the door composes (dry run; does not touch the harness)
const door = join(REPO, "packages", `${harness}-zero`, "bin", `${harness}-zero.mjs`);
const printed = spawnSync(process.execPath, [door, "--print"], { env, encoding: "utf8", cwd: REPO });
/** @type {any} */
let plan;
try {
  plan = JSON.parse(printed.stdout);
} catch {
  /* reported below */
}
report("dry-run", `${harness}-zero --print exits 0 and prints a plan`, printed.status === 0 && plan?.command === harness);

// 3. every long flag the door puts on the harness argv is known to that harness's --help
const flagSet = new Set(
  (plan?.argv ?? []).filter((/** @type {string} */ a) => /^--[a-z][\w-]*$/.test(a)),
);
// agy's default product-floor composes no flags after #342, while headless floor
// still composes --disable-slash-commands; check that plan too so flag regressions
// are still caught by the blocking compat cell.
if (harness === "agy") {
  const floorPrinted = spawnSync(process.execPath, [door, "--posture", "floor", "-p", "compat-probe", "--print"], {
    env,
    encoding: "utf8",
    cwd: REPO,
  });
  let floorPlan;
  try {
    floorPlan = JSON.parse(floorPrinted.stdout);
  } catch {
    /* reported below */
  }
  report(
    "dry-run",
    "agy-zero --posture floor -p ... --print exits 0 and prints a plan",
    floorPrinted.status === 0 && floorPlan?.command === "agy",
  );
  for (const a of floorPlan?.argv ?? []) {
    if (/^--[a-z][\w-]*$/.test(a)) flagSet.add(a);
  }
}
const flags = [...flagSet];
if (flags.length) {
  const help = await run(harness, ["--help"], { env });
  const text = `${help.stdout}${help.stderr}`;
  let missing = flags.filter((/** @type {string} */ f) => !text.includes(f));
  // grok hides some accepted flags from `--help` (1.0.77: --no-memory is accepted but unlisted).
  // Its parser rejects unknown flags even alongside --version, so acceptance is checkable, with
  // a bogus-flag negative control so a parser that accepts everything cannot pass this.
  /** @type {string[]} */
  let viaParser = [];
  if (harness === "grok" && missing.length) {
    const accepts = async (/** @type {string} */ f) => (await run(harness, [f, "--version"], { env })).status === 0;
    if (!(await accepts("--compat-check-bogus-flag"))) {
      for (const f of missing) if (await accepts(f)) viaParser.push(f);
      missing = missing.filter((/** @type {string} */ f) => !viaParser.includes(f));
    }
  }
  report(
    "structural",
    `door argv flags are present in \`${harness} --help\``,
    help.status === 0 && missing.length === 0,
    `${flags.length} flag(s) checked${viaParser.length ? `; ${viaParser.join(", ")} unlisted in --help but accepted by the parser` : ""}${missing.length ? `; missing ${missing.join(", ")}` : ""}`,
  );
}

// 4. codex: the door's own question for its skills, over codex's app-server protocol (local stdio,
//    no model call, no auth). This is the one cell where a codex release can break the door.
if (harness === "codex") {
  const { listCodexSkills } = await tsImport("../packages/codex-zero/src/skills-list.ts", import.meta.url);
  const name = "codex app-server skills/list returns skill data (door discovery protocol)";
  try {
    const skills = await listCodexSkills({ home: env.CODEX_HOME, cwd: sandbox, env });
    report("structural", name, true, `${skills.length} skill(s) in a fresh CODEX_HOME`);
  } catch (error) {
    report("structural", name, false, /** @type {Error} */ (error).message);
  }
}

// 5. pi, codex, grok: install the plugin, type the Skill Heaven commands, and summon with and
//    without SKILL_HEAVEN_ZERO_CUTS=all, and with SKILL_SOURCE (compat-real.mjs).
//    Grok refuses a command whose skill says `user-invocable: false` (#366), and Codex refuses a
//    leading `/`: no manifest check can see either.
if (TYPED_HARNESSES.includes(harness)) {
  if (rest.includes("--no-typed")) console.log("SKIP [structural] typed commands -- --no-typed");
  else await checkTypedCommands({ harness, repo: REPO, source, sandbox, env, report });
}

// Cleanup is not a check (#327): `codex app-server` can leave a background writer in
// $CODEX_HOME/.tmp after it exits. The retries absorb a short-lived writer; a removal
// that still fails only warns, so the exit code is always the checks' verdict.
try {
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch (error) {
  const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? String(error);
  console.warn(`WARN could not remove ${sandbox} (${code}); a harness child may still be writing. Verdict unaffected.`);
}
process.exit(failed ? 1 : 0);
