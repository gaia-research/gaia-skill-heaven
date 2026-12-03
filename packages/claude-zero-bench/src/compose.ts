// Arm -> launch composition. The ROUTES are core's (packages/core compile.ts):
//   placebo               -> posture "floor"          (T9b, doorless, the placebo-of-record, B2)
//   route-matched-placebo -> posture "curated"        (same as the skill arms, heaven-set mounted EMPTY)
//   skill kinds           -> posture "curated"        (KC4: --setting-sources '' + --plugin-dir heaven-set)
//   product-floor         -> posture "product-floor"  (F7 + P8; door optional)
// This module never re-derives a route. It adds only what a RESEARCH launch
// needs on top: the trial envelope (fresh HOME/config/TMPDIR, proxy, git
// hardening, fd-brokered auth), the headless stream, the explicit tool list
// and an approved permission variant.

import { compile, doseSummary, type CompileResult, type DoorMcpConfig, type Posture } from "skill-zero";
import { refuse } from "./refusal.js";
import { routeForKind, type AdmittedSkill, type ArmSpec, type PermissionPosture, type Route } from "./spec.js";
import type { TrialPaths } from "./workspace.js";

export type LaunchMode = "run" | "interactive" | "probe";

export const PROBE_PROMPT = "Reply with exactly: OK";

export function postureFor(kind: ArmSpec["kind"]): Posture {
  return routeForKind(kind);
}

export function routeId(posture: Posture): string {
  return posture === "floor"
    ? "core:floor (T9b doorless benchmark floor)"
    : posture === "curated"
      ? "core:curated (KC4 plugin-dir clean room)"
      : "core:product-floor (F7/P8 doorful product floor)";
}

/** Built-in plugins Claude Code 2.1.335 enables in a fresh config. On the
 * curated route the bench disables them with a session-only `--settings`
 * value (probed 2026-12-03: removes `plugin-authoring` from the skill listing
 * and every builtin plugin from system:init; heaven-set is unaffected). It is
 * a research-launch addition, applied identically to every curated-route arm
 * (skill arms AND the route-matched placebo), never to the doorless floor
 * (core's placebo-of-record composition stays exactly as ruled) or to the
 * product floor (which must stay the product as shipped). */
export const BUILTIN_PLUGINS_2_1_335 = ["cc-plugin-agents-md", "cc-plugin-telemetry", "cc-plugin-privacy", "cc-plugin-plugin-authoring", "cc-plugin-verbs"] as const;
export const CURATED_BENCH_SETTINGS = JSON.stringify({ enabledPlugins: Object.fromEntries(BUILTIN_PLUGINS_2_1_335.map((p) => [`${p}@builtin`, false])) });

/** Placeholder used ONLY to satisfy core's "curated needs >= 1 skill" guard for
 * the route-matched placebo; its copyDir is stripped and the result asserted
 * free of it, so core stays untouched and the argv/env are core's own. */
const EMPTY_SET_SENTINEL = "czb-route-matched-placebo-sentinel";

export function compileCuratedEmpty(base: Parameters<typeof compile>[0]): CompileResult {
  const sentinel = { id: EMPTY_SET_SENTINEL, dir: `/${EMPTY_SET_SENTINEL}`, skillMdPath: `/${EMPTY_SET_SENTINEL}/SKILL.md`, listingLine: "", standingTokens: 0, invocationTokens: 0, contentSha256: "0".repeat(64) };
  const c = compile({ ...base, skills: [sentinel] });
  const fsPlan = c.fsPlan.filter((op) => !(op.kind === "copyDir" && op.from === sentinel.dir));
  const out = { ...c, fsPlan, doseSummary: doseSummary([]) };
  if (JSON.stringify(out).includes(EMPTY_SET_SENTINEL)) refuse("SPEC_INVALID", "core's curated route references admitted skills outside fsPlan copyDir; the empty-set composition is no longer valid — re-review compose.ts");
  return out;
}

export function permissionArgv(posture: PermissionPosture, tools: string[]): { argv: string[]; expectedMode: string } {
  switch (posture) {
    case "dontAsk-allowlist":
      return { argv: ["--permission-mode", "dontAsk", "--allowedTools", tools.join(",")], expectedMode: "dontAsk" };
    case "bypass-confined":
      return { argv: ["--dangerously-skip-permissions"], expectedMode: "bypassPermissions" };
    case "default-headless":
      return { argv: [], expectedMode: "default" };
  }
}

/** Env names the trial envelope owns (values are set here, never inherited). */
export const ENVELOPE_NAMES = [
  "PATH", "HOME", "TMPDIR", "CLAUDE_CODE_TMPDIR", "CLAUDE_CONFIG_DIR", "SHELL", "LANG", "USER", "LOGNAME",
  "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR", "CLAUDE_CODE_DISABLE_CLAUDE_MDS", "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
  "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy",
  "GIT_CONFIG_NOSYSTEM", "GIT_TERMINAL_PROMPT", "GIT_SSH_COMMAND", "GH_CONFIG_DIR",
  "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "GIT_CONFIG_KEY_1", "GIT_CONFIG_VALUE_1",
  "CZB_TRIAL_ID",
] as const;
/** Env names core's routes may add (compile().env). Anything else is refused. */
export const ROUTE_ENV_NAMES = ["CLAUDE_CODE_DISABLE_BUNDLED_SKILLS"] as const;
/** Inherited from the operator's terminal for interactive sessions only. */
export const INTERACTIVE_TERMINAL_NAMES = ["TERM", "COLORTERM"] as const;

export const AUTH_FD = 3;
export const GIT_SSH_COMMAND = "ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityFile=/dev/null";

export interface Composition {
  posture: Posture;
  routeKey: Route;
  benchSettings: string | null; // the --settings value added on the curated route
  route: string;
  command: string; // the harness binary (realpath)
  argv: string[]; // harness argv (no sandbox-exec prefix)
  env: Record<string, string>;
  compiled: CompileResult;
  expectedPermissionMode: string;
  promptArgIndex: number | null;
  notes: string[];
}

export interface ComposeInput {
  spec: ArmSpec;
  skills: AdmittedSkill[];
  paths: TrialPaths;
  mode: LaunchMode;
  promptText: string;
  harnessBinary: string;
  proxyPort: number;
  parentEnv: NodeJS.ProcessEnv;
  username: string;
  doorMcpConfig?: DoorMcpConfig;
}

export function compose(i: ComposeInput): Composition {
  const { spec, paths, mode } = i;
  const posture = postureFor(spec.kind);
  const headless = mode !== "interactive";
  const perm = permissionArgv(spec.permission.posture, spec.tools);
  const passthrough: string[] = [];
  if (headless) {
    passthrough.push(
      "--output-format", "stream-json", "--verbose",
      "--max-turns", String(mode === "probe" ? 1 : spec.maxTurns),
      "--no-session-persistence",
    );
  }
  passthrough.push("--tools", spec.tools.join(","), ...perm.argv);
  const benchSettings = posture === "curated" ? CURATED_BENCH_SETTINGS : null;
  if (benchSettings) passthrough.push("--settings", benchSettings);

  const compileFn = posture === "curated" && i.skills.length === 0 ? compileCuratedEmpty : compile;
  const compiled = compileFn({
    posture,
    harness: "claude",
    skills: i.skills,
    model: spec.model,
    effort: spec.effort,
    ...(headless ? { prompt: mode === "probe" ? PROBE_PROMPT : i.promptText } : {}),
    passthrough,
    ...(posture === "product-floor" && spec.door ? { doorPluginDir: spec.door.pluginDir } : {}),
    ...(i.doorMcpConfig ? { doorMcpConfig: i.doorMcpConfig } : {}),
  });
  if (compiled.execSupport !== "exec") refuse("SPEC_INVALID", `core compiled ${posture} as a recipe only; refusing to launch`);
  for (const k of Object.keys(compiled.env)) {
    if (!(ROUTE_ENV_NAMES as readonly string[]).includes(k)) {
      refuse("ENV_ENVELOPE_VIOLATION", `core route ${posture} set env ${k}, which this launcher has not reviewed`);
    }
  }

  const subst = (s: string) => s.replaceAll("$SESSION", paths.sess);
  const argv = compiled.argv.map(subst);
  // `--` ends option parsing: --allowedTools/--tools are variadic, so a bare
  // trailing prompt would otherwise be read as one more tool name.
  if (!headless) argv.push("--", i.promptText);
  const promptArgIndex = headless ? argv.indexOf("-p") + 1 : argv.length - 1;

  const proxyUrl = `http://127.0.0.1:${i.proxyPort}`;
  const env: Record<string, string> = {
    PATH: [paths.shimbin, "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).join(":"),
    HOME: paths.home,
    TMPDIR: `${paths.tmp}/`,
    CLAUDE_CODE_TMPDIR: paths.tmp,
    CLAUDE_CONFIG_DIR: paths.cfg,
    SHELL: "/bin/bash",
    LANG: "en_US.UTF-8",
    USER: i.username,
    LOGNAME: i.username,
    CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: String(AUTH_FD),
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    HTTPS_PROXY: proxyUrl,
    HTTP_PROXY: proxyUrl,
    https_proxy: proxyUrl,
    http_proxy: proxyUrl,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_SSH_COMMAND,
    GH_CONFIG_DIR: `${paths.home}/.config/gh`,
    // Command-line-scope git config outranks a repo-local .git/config, so a
    // seeded or agent-written core.hooksPath / fsmonitor cannot run code.
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "core.hooksPath",
    GIT_CONFIG_VALUE_0: "/dev/null",
    GIT_CONFIG_KEY_1: "core.fsmonitor",
    GIT_CONFIG_VALUE_1: "false",
    // Per-trial marker the post-run process sweep enumerates (ps -E). It is
    // the opaque trial id: random, not derived from the arm, not a secret.
    CZB_TRIAL_ID: paths.opaqueId,
  };
  for (const [k, v] of Object.entries(compiled.env)) env[k] = subst(v);
  if (!headless) for (const k of INTERACTIVE_TERMINAL_NAMES) if (i.parentEnv[k]) env[k] = i.parentEnv[k] as string;
  for (const [k, v] of Object.entries(spec.env)) env[k] = v;
  assertEnvelope(env, Object.keys(spec.env), !headless);

  const notes = [
    ...compiled.notes,
    "claude-zero-bench envelope: fresh HOME, CLAUDE_CONFIG_DIR, TMPDIR and CLAUDE_CODE_TMPDIR inside the trial; env built from an allowlist (names in the receipt, never values); auth brokered on fd 3; CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 and CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 (no instruction files, no memory writes); HTTPS through the launcher's allowlisting proxy.",
  ];
  if (benchSettings) notes.push(`curated route: --settings ${benchSettings} (session-only; disables the built-in plugins so plugin-authoring is not listed). Applied identically to every curated-route arm.`);
  if (spec.kind === "route-matched-placebo") notes.push("route-matched placebo: the curated route with the heaven-set plugin mounted EMPTY (core's argv/env, zero admitted skills). Use it as the placebo for skill-arm (treatment) contrasts; the doorless floor (kind placebo) remains the B2/P8 placebo-of-record for product-level comparisons.");
  if (!headless) notes.push("interactive: --max-turns and --no-session-persistence are print-mode flags and are not passed; the session transcript stays in the trial's cfg/projects/.");
  return {
    posture,
    routeKey: posture as Route,
    benchSettings,
    route: routeId(posture),
    command: i.harnessBinary,
    argv,
    env,
    compiled,
    expectedPermissionMode: perm.expectedMode,
    promptArgIndex,
    notes,
  };
}

export function assertEnvelope(env: Record<string, string>, specNames: string[], interactive: boolean): void {
  const allowed = new Set<string>([...ENVELOPE_NAMES, ...ROUTE_ENV_NAMES, ...specNames, ...(interactive ? INTERACTIVE_TERMINAL_NAMES : [])]);
  const extra = Object.keys(env).filter((k) => !allowed.has(k));
  if (extra.length) refuse("ENV_ENVELOPE_VIOLATION", `child environment carries unreviewed names: ${extra.sort().join(", ")}`);
  for (const k of ENVELOPE_NAMES) {
    if (!(k in env)) refuse("ENV_ENVELOPE_VIOLATION", `child environment is missing envelope name ${k}`);
  }
}

/** The argv as recorded: the prompt is replaced by its hash. */
export function redactedArgv(c: Composition, promptSha256: string, mode: LaunchMode): string[] {
  return c.argv.map((a, idx) => (idx === c.promptArgIndex ? (mode === "probe" ? `<probe prompt: ${PROBE_PROMPT}>` : `<prompt sha256:${promptSha256}>`) : a));
}
