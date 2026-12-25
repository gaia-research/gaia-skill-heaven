// The claude-zero launch PLAN — pure enough to unit-test without spawning
// claude: it reads skill sources (census / resolveSkill) but writes nothing.
// cli.ts turns a plan into files + a process.
//
// PRODUCT-FLOOR is the default posture: the smallest launchable session that
// keeps the door. Native remains available explicitly.
//
// The non-native postures are NOT composed here. They are composed by core's
// `compile()` — the one place the empirically probed, version-pinned routes
// live — and this module only:
//   (a) resolves --skill paths into core's ResolvedSkill shape,
//   (b) resolves the DOOR's own bundled MCP declaration when a door plugin is
//       mounted at product-floor (see ./mcp.ts and #143),
//   (c) substitutes core's "$SESSION" placeholder with the real session dir,
//   (d) appends the session `--settings` file so the statusline still wires up,
//   (e) writes a manifest describing WHAT WAS ACTUALLY LAUNCHED.
// One door-side exception exists, added by issue #144: the non-native postures
// evict the user's settings entirely (`--setting-sources ''`), which silently
// deleted their permission mode — including a configured
// `dangerouslySkipPermissions`. This module therefore re-applies exactly ONE
// thing from that settings file, a default permission mode, through the probed
// `permissions.defaultMode` channel. It is permission INTENT only: no allow/deny
// rules, hooks, plugins, MCP servers, env, credentials, or additional
// directories, and no auto-acknowledged bypass. `permissions.ts` owns that
// contract; core stays permission-neutral.
// Nothing here re-derives a route, invents a flag, or edits the compiled argv.
// If a posture's composition is wrong, it is wrong in packages/core.

import { join } from "node:path";
import {
  compile,
  DOOR_MCP_CONFIG_PATH,
  DOOR_MCP_SERVER_NAME,
  DOOR_MCP_SOURCE_ENV_KEY,
  DOOR_MCP_ZERO_CUTS_ENV_KEY,
  SUMMON_ONLY_LEVELS,
  resolveSkill,
  type FsOp,
  type Posture,
  type ResolvedSkill,
  liveRungRoute,
  type LiveRungs,
} from "skill-zero";
import { censusStandingDose, nativeSkillRoots } from "./census.js";
import { resolveDoorMcpConfig } from "./mcp.js";
import { toolPolicyArgv, toolPolicyDisclosure, type ToolPolicy } from "./tools.js";
import { resolveLaunchPermissions, type ResolvedPermissions } from "./permissions.js";
import type { ProfileManifest } from "./statusline.js";

// Ultra has no ratified product meaning. Hell rungs are live summon budgets,
// not launcher postures; the CLI routes users to /skill-hell for those.
// The rungs that are armed LIVE, in-session, and have no boot-posture mapping.
// They do not refuse: ultra is ratified (N13) and nothing on the line refuses.
// They are simply a different dial from --level, and saying so is the honest
// answer — the launcher owns the subtractive boot dial, /skill-hell and
// /skill-ultra own the additive summon line.
export const SUMMON_ONLY: ReadonlySet<string> = new Set(SUMMON_ONLY_LEVELS);

/**
 * Claude Code's built-in plugins that put a skill in the listing. The session
 * settings of every non-native posture turn exactly these off.
 */
export const SKILL_LISTING_BUILTINS_OFF: Readonly<Record<string, false>> = {
  "cc-plugin-plugin-authoring@builtin": false,
};

// KC6 (Issue #12): a refusal must say WHICH of two unlike things it is —
// withheld by policy (a key exists, and could turn) or incapable in the
// harness (no key exists at all, the surface would be lying if it acted
// otherwise). Conflating them tells a "locked" story where the truth is
// "impossible", which implies a way in that does not exist.
//
// KC6 honesty disclosure (flagged, not improvised around, in PR #18's "Known
// gap"), UPDATED for the KC4 clean-room fix (2026-07-30, dev/kc4-clean-room):
// a curated launch now composes `--setting-sources ''` (an intentionally
// EMPTY allowlist — the fix for KC4's project-scope leak; supersedes T9's
// `--setting-sources project`). An empty allowlist drops EVERY
// setting-sourced install, user scope included, so the conclusion below is
// unchanged (if anything, more firmly true than under the old flag value):
// core mounts ONLY $SESSION/heaven-set as the sole --plugin-dir — the door's
// own plugin is never re-admitted. So `/skill-zero`, this door's own
// posture control, does not exist inside a curated session. This is neither
// of the two refusal classes: it is not withheld by policy (Hell is a live
// additive lane, and nothing here is a trust-coverage decision), and it is
// not proven harness-incapable either — `--plugin-dir` is documented as
// repeatable, so mounting the door alongside the curated set would likely
// work. Core rejects a second `doorPluginDir` for anything but
// `product-floor` (the doorful composition), so it is left undone rather
// than guessed (M0 discipline) — same restraint as the rest of this door.
// Disclosed HERE, at compose time, because this is the last surface where
// the door still exists to say so: once the session is running, there is
// nothing inside it that can print this for itself.
export const CURATED_DOOR_ABSENCE_NOTE =
  "claude-zero: /skill-zero does not exist inside this curated session — " +
  "--setting-sources '' (an intentionally empty allowlist) drops every " +
  "setting-sourced install, user scope included, and only $SESSION/heaven-set " +
  "(the curated set) is mounted via --plugin-dir, so the door itself is " +
  "never re-admitted. Not withheld by policy, and not proven impossible " +
  "either: mounting the door alongside the curated set is an unprobed " +
  "composition (core rejects a second --plugin-dir for anything but " +
  "product-floor), so it is left undone rather than guessed. Use --posture " +
  "product-floor if you need /skill-zero to survive in-session.";

export interface LaunchOptions {
  /** default "product-floor" (`--level zero`) */
  posture?: Posture;
  /** --skill <path>, repeatable. Curated only; core rejects it elsewhere. */
  skillPaths?: string[];
  home?: string;
  projectDir?: string;
  /** session dir for manifest + settings + the materialized set (P3: never
   * shared config). Pass "$SESSION" for a dry run — nothing is written, and the
   * printed plan then carries core's own placeholder rather than a fake path. */
  sessionDir: string;
  statuslineBin: string; // absolute path to the statusline bin Claude will run
  /** the door's own plugin dir, so `/skill-zero` survives at product-floor.
   * Core takes this for product-floor only (it does not assume a package
   * topology); passing it anywhere else is a compile-time error upstream. */
  doorPluginDir?: string;
  /** Explicit summon source URL for this launch (the CLI passes SKILL_SOURCE
   * from the environment). Precedence: this override, then the plugin
   * manifest's `userConfig.skill_url.default`. No ambient settings file and no
   * installed-plugin preference file is ever read — the door resolves the
   * source from the plugin dir it was given, or from what the caller passed. */
  skillSource?: string;
  /** Explicit zero cut for this launch (the CLI passes SKILL_HEAVEN_ZERO_CUTS).
   * Resolved by the door into its literal door-mcp.json (#123). */
  zeroCuts?: string;
  /** Issue #144: `CLAUDE_CONFIG_DIR` when the caller runs under one, else
   * omitted and `<home>/.claude/settings.json` is read. The ONLY user file this
   * door reads (read-only, P3), and only for a default permission mode. */
  configDir?: string;
  createdAt?: string;
  claudeArgs?: string[]; // passthrough to claude (after our flags)
  /** #147: session-scoped reduced-tool policy (flags only, P3). */
  toolPolicy?: ToolPolicy;
}

export interface LaunchPlan {
  posture: Posture;
  manifest: ProfileManifest;
  manifestPath: string;
  settingsPath: string;
  settings: unknown;
  command: string;
  argv: string[];
  env: Record<string, string>; // additions only (never removals)
  /** core's fsPlan, already substituted for this session dir. Empty for native.
   * cli.ts materializes it; nothing outside the session dir is ever touched (P3). */
  fsPlan: FsOp[];
  /** core's compile notes, carried verbatim so the evidence travels with the plan. */
  notes: string[];
  /** Issue #144: one line describing any permission intent carried out of the
   * user's own settings, for the terminal BEFORE claude spawns (cli.ts). Absent
   * when nothing was inherited. Never contains settings content or paths. */
  permissionDisclosure?: string;
}

/** The commands behind the live rungs, as this launcher's sessions have them (#343). */
export const LIVE_RUNGS: LiveRungs = {
  door: "claude-zero",
  harness: "Claude Code",
  cli: "claude",
  // A bare name runs the portable skill, not the command (plugins/skill-heaven/PROBE.md).
  prefix: "/skill-heaven:",
  adds: ["skill-hell", "skill-ultra"],
  at: ["zero"], // low and med do not mount the plugin
};

/** A summon-line rung is not a boot posture. This is a redirect, not a gate. */
export function assertLevelAllowed(level: string | undefined): void {
  if (level && SUMMON_ONLY.has(level)) throw new Error(liveRungRoute(LIVE_RUNGS, level));
}

const toolsField = (p: ToolPolicy | undefined) => {
  const d = toolPolicyDisclosure(p);
  return d ? { toolPolicy: d } : {};
};

const toolNotes = (p: ToolPolicy | undefined): string[] =>
  p
    ? [
        "reduced tools (session-scoped, flags only): --tools restricts BUILT-IN tools only and leaves MCP tools alone; " +
          "--disallowedTools removes named built-in or mcp__ tools. Verified on claude 2.1.318 (docs/evidence/tools-147/PROBE.md).",
        ...p.warnings.map((w) => `WARNING: ${w}`),
      ]
    : [];

const substSession = (s: string, sessionDir: string) => s.replaceAll("$SESSION", sessionDir);

/**
 * Plan a launch at any posture this door composes.
 *
 * MANIFEST HONESTY. `posture`, `standingTokens`, `skillCount` and `scope` describe
 * the session that is actually being launched — never what native would have
 * been. Both the statusline and the `/skill-zero` session line read this one
 * file; a manifest that lied would make both surfaces lie at once.
 */
export function planLaunch(opts: LaunchOptions): LaunchPlan {
  const posture: Posture = opts.posture ?? "product-floor";
  const manifestPath = join(opts.sessionDir, "profile.json");
  const settingsPath = join(opts.sessionDir, "settings.json");

  // Issue #144: permissions, resolved BEFORE the settings object is built, because
  // an inherited mode lands in that object. Deliberately narrow — see
  // permissions.ts for the probed contract and the three things this never
  // does (no allow/deny rules, no skipDangerousModePermissionPrompt, no
  // managed-policy override).
  //
  // `native` short-circuits inside the resolver without reading any user file:
  // native is claude untouched (P3), and claude's own settings precedence is
  // exactly right there.
  const permissions: ResolvedPermissions = resolveLaunchPermissions({
    posture,
    claudeArgs: opts.claudeArgs ?? [],
    ...(opts.configDir !== undefined ? { configDir: opts.configDir } : {}),
    ...(opts.home !== undefined ? { home: opts.home } : {}),
  });

  // Session-scoped settings: the statusline command, — only when a mode was
  // inherited — `permissions.defaultMode`, and — never for native — the one
  // built-in plugin turned off below. Loaded via `--settings <file>`, so
  // ~/.claude is never mutated (P3). `--settings` is an explicit-provision
  // channel, separate from `--setting-sources` (which selects among
  // user/project/local) — so it survives the eviction flags core composes for
  // the non-native postures. Probed on 2.1.288: a defaultMode delivered this
  // way is honored under the full `--setting-sources ''` isolation (cells A/D),
  // and an explicit `--permission-mode` on the command line still overrides it
  // (cell C).
  const settings: Record<string, unknown> = {
    statusLine: { type: "command", command: opts.statuslineBin },
  };
  if (permissions.settingsMode) {
    settings.permissions = { defaultMode: permissions.settingsMode };
  }

  if (posture === "native") {
    // Mirrors core's `--skill is only valid with --posture curated` guard, which
    // native alone never reaches because native never calls compile(). Silently
    // dropping the flag would hand the user a session missing the skills they
    // asked for, and no error saying so.
    if (opts.skillPaths?.length) {
      throw new Error("--skill is only valid with --posture curated (got posture native)");
    }
    const census = censusStandingDose(
      nativeSkillRoots({ home: opts.home, projectDir: opts.projectDir }),
    );
    const manifest: ProfileManifest = {
      schema: "claude-zero/profile@1",
      posture: "native",
      standingTokens: census.standingTotal,
      skillCount: census.skillCount,
      scope: census.scope,
      ...(census.incomplete ? { incomplete: true } : {}),
      launcherLocked: true, // launched via claude-zero → a subtractive posture is reachable
      ...toolsField(opts.toolPolicy),
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
    };
    return {
      posture: "native",
      manifest,
      manifestPath,
      settingsPath,
      settings,
      command: "claude",
      // No eviction / suppression flags — native is claude untouched (P1).
      argv: ["--settings", settingsPath, ...permissions.argv, ...toolPolicyArgv(opts.toolPolicy), ...(opts.claudeArgs ?? [])],
      env: { CLAUDE_ZERO_PROFILE: manifestPath },
      fsPlan: [],
      notes: [...permissions.notes, ...toolNotes(opts.toolPolicy)],
      ...(permissions.disclosure ? { permissionDisclosure: permissions.disclosure } : {}),
    };
  }

  // `plugin-authoring` is a skill of a plugin built into Claude Code, so neither
  // CLAUDE_CODE_DISABLE_BUNDLED_SKILLS nor `--setting-sources ''` removes it from
  // the listing. Turning that one plugin off in the session settings does (#326,
  // docs/evidence/claude-live-2026-12-23/PROBE.md). The other built-in plugins
  // list no skill and stay as Claude Code ships them.
  settings.enabledPlugins = { ...SKILL_LISTING_BUILTINS_OFF };

  // Non-native: core composes it. Skill ids come from frontmatter `name`,
  // falling back to the directory name (core's resolveSkill).
  const skills: ResolvedSkill[] = (opts.skillPaths ?? []).map((p) => resolveSkill(p));

  // #143: product-floor keeps slash commands under an ALLOWLISTED mcp route,
  // and `--strict-mcp-config` suppresses plugin-declared MCP as thoroughly as
  // ambient MCP — so the door's own bundled summon server has to be admitted
  // explicitly or /summon resolves to a command whose tool does not exist.
  //
  // This resolution FAILING IS A LAUNCH ERROR on purpose: silently degrading to
  // a doorless product floor is the exact defect #143 reports, and the fix must
  // not be "carry on without the summon tool". Resolution reads only the plugin
  // dir the caller supplied and performs no network request.
  const doorMcpConfig =
    posture === "product-floor" && opts.doorPluginDir
      ? resolveDoorMcpConfig({
          pluginDir: opts.doorPluginDir,
          ...(opts.skillSource !== undefined ? { skillSource: opts.skillSource } : {}),
          ...(opts.zeroCuts !== undefined ? { zeroCuts: opts.zeroCuts } : {}),
        })
      : undefined;

  // `/skill-zero` and `/summon` print the plugin's `zero_cuts`, so for this session it is the cut
  // the server above enforces (#379). `@inline` is how Claude Code names a `--plugin-dir` plugin
  // (2.1.318 to 2.1.357). A `claude` started inside the session does not get this file.
  const doorZeroCuts = doorMcpConfig?.mcpServers[DOOR_MCP_SERVER_NAME]?.env?.[DOOR_MCP_ZERO_CUTS_ENV_KEY];
  if (doorZeroCuts !== undefined) {
    settings.pluginConfigs = { "skill-heaven@inline": { options: { zero_cuts: doorZeroCuts } } };
  }

  const compiled = compile({
    posture,
    harness: "claude",
    skills,
    // Product-floor keeps slash commands, which is only worth anything if the
    // door is actually mounted: its empty `--setting-sources` allowlist drops
    // setting-sourced installs, so the caller-supplied door plugin is mounted
    // explicitly. Core rejects this field for every other posture, so it is
    // passed for product-floor and nowhere else.
    ...(posture === "product-floor" && opts.doorPluginDir
      ? { doorPluginDir: opts.doorPluginDir }
      : {}),
    ...(doorMcpConfig ? { doorMcpConfig } : {}),
  });

  const env: Record<string, string> = { CLAUDE_ZERO_PROFILE: manifestPath };
  for (const [k, v] of Object.entries(compiled.env)) env[k] = substSession(v, opts.sessionDir);

  const manifest: ProfileManifest = {
    schema: "claude-zero/profile@1",
    posture,
    // The composed session's real standing dose: compile()'s dose summary
    // covers the explicitly submitted skill set (zero skills at product-floor,
    // which takes no --skill). It is not a native census.
    //
    // KC4 CORRECTION (2026-07-29/30, packages/claude-zero/scripts/
    // probe-kc4-listing-residual.sh, 2/2 live runs, claude 2.1.220): the T9
    // route this comment used to call "zero listing residual" was NOT zero —
    // a project-scope skill (<cwd>/.claude/skills, kept live by
    // `--setting-sources project`) and a bundled skill named `doctor`
    // (unaffected by CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1) both showed up
    // alongside the curated set in a real session's skill listing. See
    // compile.ts's curated note for the full finding.
    //
    // CURATED — RESOLVED (dev/kc4-clean-room, 2026-07-30, verified by a
    // second probe run + full suite green): curated composes
    // `--setting-sources ''` (an intentionally empty allowlist), so the
    // project-scope leak is gone. Re-probed 2/2:
    // `skills = ["heaven-set:<id>", "doctor"]` — `doctor` is the one
    // remaining, founder-ruled-permanent residual. `scopeCaveat`/`scopeNote`
    // disclose it for `scope: "session"` below (A3).
    //
    // PRODUCT-FLOOR — P8: this route now uses the same
    // `--setting-sources ''` empty allowlist as curated, so project-scope
    // skills are not admitted. The zero submitted skills are therefore exact
    // for this posture's selected set; the `scope: "session"` disclosures
    // below still call out the measured bundled `doctor` residual.
    standingTokens: compiled.doseSummary.standingTotal,
    skillCount: skills.length,
    // "session" — the profile is the session's explicitly selected skill SET,
    // enumerated exactly rather than censused. The session listing can still
    // include the bundled `doctor` residual; src/statusline.ts `scopeCaveat`
    // and render-posture.mjs `scopeNote` disclose it for both curated and
    // product-floor.
    scope: "session",
    launcherLocked: true,
    ...toolsField(opts.toolPolicy),
    ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
  };

  return {
    posture,
    manifest,
    manifestPath,
    settingsPath,
    settings,
    command: compiled.command,
    argv: [
      ...compiled.argv.map((a) => substSession(a, opts.sessionDir)),
      "--settings",
      settingsPath,
      // A settings-derived BYPASS flag goes here: after our own flags, before
      // the caller's untouched tail, so nothing the user passed is rebuilt,
      // deduped, or reordered. An inherited MODE does not appear here at all —
      // it rides the session settings file (probed cell D), which keeps a
      // single source of truth instead of two channels saying the same thing.
      ...permissions.argv,
      // #147: reduced-tool flags (verified --tools / --disallowedTools only).
      ...toolPolicyArgv(opts.toolPolicy),
      ...(opts.claudeArgs ?? []),
    ],
    env,
    fsPlan: compiled.fsPlan.map((op) =>
      op.kind === "write"
        ? { ...op, path: substSession(op.path, opts.sessionDir) }
        : { ...op, from: substSession(op.from, opts.sessionDir), to: substSession(op.to, opts.sessionDir) },
    ),
    // KC6: the curated door-absence disclosure travels with the plan itself
    // (surfaced by --print's JSON and printed to stderr by a real launch in
    // cli.ts), same as every other compose-time note core hands back.
    notes: [
      ...compiled.notes,
      ...permissions.notes,
      ...toolNotes(opts.toolPolicy),
      ...(posture === "curated" ? [CURATED_DOOR_ABSENCE_NOTE] : []),
      // #143: say WHICH source the admitted summon server will use, and where
      // that answer came from. The precedence is explicit override (SKILL_SOURCE
      // / the caller) first, then the mounted plugin's own manifest default —
      // nothing else is consulted, and no ambient plugin preference file is read.
      ...(doorMcpConfig
        ? [
            `the door's bundled "${DOOR_MCP_SERVER_NAME}" MCP server is admitted explicitly through a ` +
              `session-local ${DOOR_MCP_CONFIG_PATH.replace("$SESSION", opts.sessionDir)} while ` +
              `--strict-mcp-config stays on, so ambient user/project MCP servers remain suppressed. Summon ` +
              `source resolved to ${JSON.stringify(doorMcpConfig.mcpServers[DOOR_MCP_SERVER_NAME]?.env?.[DOOR_MCP_SOURCE_ENV_KEY])} ` +
              `from ${opts.skillSource?.trim() ? "the explicit SKILL_SOURCE override" : "the mounted plugin's userConfig.skill_url.default"}.`,
          ]
        : []),
    ],
    ...(permissions.disclosure ? { permissionDisclosure: permissions.disclosure } : {}),
  };
}

/** Back-compat alias for the native path (the door's default posture). */
export function planNativeLaunch(opts: Omit<LaunchOptions, "posture" | "skillPaths">): LaunchPlan {
  return planLaunch({ ...opts, posture: "native" });
}
