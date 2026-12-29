// The door table for the behavioural contract (#33): the single place a door
// declares what it exposes. Where doors legitimately differ, the difference is
// data here, with a reason, and the matching cell asserts it. A cell never
// branches on a door's id.
//
// Adding a door: packages/core/skills/harness-door-pattern/SKILL.md, "Register
// the door in the contract".

export const SURFACES = ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"] as const;
export type Surface = (typeof SURFACES)[number];

/** How the composed default-rung plan mounts in-session commands. */
export type SessionCommands =
  | {
      /** `--plugin-dir <dir>`: commands/*.md, skills/<name>/SKILL.md, one MCP server */
      kind: "claude-plugin";
      absent: Partial<Record<Surface, string>>;
    }
  | {
      /** `--extension <file>`: the module registers its commands with the host */
      kind: "pi-extension";
      absent: Partial<Record<Surface, string>>;
    }
  | {
      /** The plugin folder is copied into the session's own profile, where the harness finds installed plugins (#375) */
      kind: "session-copy";
      absent: Partial<Record<Surface, string>>;
      /** the copy's place inside the session dir; `$RANDOM` stands for 32 hex digits, new in each session */
      to: string;
      /** extra argv the zero rung needs before the door may copy it */
      args: string[];
      /** the files the harness reads the server from; each has to work */
      mcpFiles: string[];
      /** what the harness passes to that server from its own environment, as probed */
      passes: "everything" | string[];
      /** the config file that turns the plugin on, and a line it must keep, or null when none is needed */
      enabledBy: { file: string; line: string } | null;
    }
  | { kind: "none"; reason: string };

export interface DoorSpec {
  /** package dir name and bin: packages/<id>/bin/<id>.mjs */
  id: string;
  /** the harness binary the door execs (stubbed on PATH here) */
  harness: string;
  /** env var naming the in-session manifest, or null when the door writes none */
  manifestEnv: string | null;
  /** manifest file basename inside the session dir */
  manifestFile: string | null;
  /** what the door says on stderr at zero when /summon is not there (no plugin folder, or never), or why it is not checked */
  saysNoSummon: RegExp | string;
  /** true when a plugin installed in the harness also loads in the door's own session, so the door sends
   *  people to install it rather than to the plain harness (pi-zero: --no-skills leaves extensions on, #443) */
  pluginLoadsBeside?: boolean;
  /** true when the door mounts the summon MCP itself and honours SKILL_HEAVEN_ZERO_CUTS */
  zeroCutEnv: boolean;
  /** extra argv the curated (`low`) rung needs beyond --skill (agy refuses without it) */
  lowArgs?: string[];
  commands: SessionCommands;
  /** how this harness spells a plugin command: "/", or "/skill-heaven:" where a probe saw the bare name refused */
  commandPrefix: string;
  /** null when the door has a statusline; otherwise why it has none */
  noStatusline: string | null;
  /** where the session says what to run for it, and the door facts it adds after the instrument */
  statusline?: { from: "settings-flag" | "grok-config"; shows: string[] };
  /** How the harness is pointed into the session dir: the env var to read, and
   * the argv needed for the door to set it (empty = the default launch does). */
  session: { env: string; args: "default" | "curated" | string[] };
  /** user-owned settings files under HOME this harness (or its door) may read */
  userSettings: string[];
  /** null when the door never reads them; otherwise what its refusal must name */
  settingsRefusal: RegExp | null;
  /** exit status when the harness binary is not on PATH, at the default rung */
  missingExit: number;
  /** true when the door runs the harness once before launch to enumerate skills */
  discoveryProbe: boolean;
}

const noDoorSurface = (host: string): SessionCommands => ({
  kind: "none",
  reason:
    `the door mounts no command, extension or plugin into the ${host} session it composes (its plan ` +
    "carries only flags, env and session config), so the door itself provides none of the five " +
    "surfaces; whether a separately installed plugin loads there is not covered by this contract",
});

const NO_FOLDER = /\/summon is not in this session: there is no plugins\/skill-heaven folder/;

const NO_STATUSLINE = "the door wires no statusline: its plan has no settings file or statusline hook for this host";

const PI_ABSENT =
  "packages/pi-zero/extension/pi-zero.ts is the superseded prototype adapter: it registers only " +
  "/skill-zero and /skill-hell, and does not mount the portable plugin that carries this surface";

export const DOORS: DoorSpec[] = [
  {
    id: "claude-zero",
    harness: "claude",
    manifestEnv: "CLAUDE_ZERO_PROFILE",
    manifestFile: "profile.json",
    saysNoSummon: "claude-zero has always added the plugin; without its folder it starts without a word (#143)",
    zeroCutEnv: true,
    commands: { kind: "claude-plugin", absent: {} },
    commandPrefix: "/skill-heaven:",
    noStatusline: null,
    statusline: { from: "settings-flag", shows: ["standing", "12% ctx"] },
    session: { env: "CLAUDE_ZERO_PROFILE", args: "default" },
    userSettings: [".claude/settings.json"],
    settingsRefusal: /settings\.json/,
    missingExit: 127,
    discoveryProbe: false,
  },
  {
    id: "pi-zero",
    harness: "pi",
    manifestEnv: "PI_ZERO_PROFILE",
    manifestFile: "pi-zero-profile.json",
    saysNoSummon: /\/summon is not added by this launcher: its own Pi extension adds only \/skill-zero and \/skill-hell/,
    pluginLoadsBeside: true,
    zeroCutEnv: false,
    commands: { kind: "pi-extension", absent: { summon: PI_ABSENT, "skill-heaven": PI_ABSENT, "skill-ultra": PI_ABSENT } },
    commandPrefix: "/",
    noStatusline: NO_STATUSLINE,
    session: { env: "PI_ZERO_PROFILE", args: "default" },
    userSettings: [".pi/agent/settings.json"],
    settingsRefusal: null,
    missingExit: 127,
    discoveryProbe: false,
  },
  {
    id: "codex-zero",
    harness: "codex",
    manifestEnv: null,
    manifestFile: null,
    saysNoSummon: NO_FOLDER,
    zeroCutEnv: true,
    commands: {
      kind: "session-copy",
      absent: {},
      to: "codex/plugins/cache/skill-heaven-$RANDOM/skill-heaven/local",
      args: [],
      mcpFiles: [".codex.mcp.json"],
      passes: ["SKILL_SOURCE", "TREE_URL", "TREE_NAMED_URL", "SKILL_HEAVEN_ZERO_CUTS"], // its env_vars, and no others (#374, #378)
      enabledBy: { file: "codex/config.toml", line: '[plugins."skill-heaven@skill-heaven-$RANDOM"]\nenabled = true' },
    },
    commandPrefix: "$skill-heaven:",
    noStatusline: NO_STATUSLINE,
    session: { env: "CODEX_HOME", args: "default" },
    userSettings: [".codex/config.toml"],
    settingsRefusal: null,
    // the pre-launch skills/list probe fails first, so this is the door's own refusal
    missingExit: 2,
    discoveryProbe: true,
  },
  {
    id: "hermes-zero",
    harness: "hermes",
    manifestEnv: null,
    manifestFile: null,
    saysNoSummon: /\/summon is not in this session: Hermes cannot load a plugin for one session/,
    zeroCutEnv: false,
    commands: noDoorSurface("Hermes"),
    commandPrefix: "/skill-heaven:",
    noStatusline: NO_STATUSLINE,
    // only the curated rung scopes HERMES_HOME; the floors are flags only
    session: { env: "HERMES_HOME", args: "curated" },
    userSettings: [".hermes/config.yaml"],
    settingsRefusal: null,
    missingExit: 127,
    discoveryProbe: false,
  },
  {
    id: "grok-zero",
    harness: "grok",
    manifestEnv: "GROK_ZERO_PROFILE",
    manifestFile: "grok-zero-profile.json",
    saysNoSummon: NO_FOLDER,
    zeroCutEnv: true,
    commands: {
      kind: "session-copy",
      absent: {},
      to: "grok/plugins/skill-heaven",
      args: [],
      mcpFiles: [".mcp.json"],
      passes: "everything", // and it leaves the `${user_config.zero_cuts}` placeholder as it is (#374)
      enabledBy: { file: "grok/config.toml", line: '[plugins]\nenabled = ["skill-heaven"]' },
    },
    commandPrefix: "/",
    noStatusline: null,
    // no standing dose: it has not been measured for Grok
    statusline: { from: "grok-config", shows: ["12% ctx"] },
    session: { env: "GROK_HOME", args: "default" },
    userSettings: [".grok/config.toml"],
    settingsRefusal: null,
    missingExit: 2,
    discoveryProbe: true,
  },
  {
    id: "agy-zero",
    harness: "agy",
    manifestEnv: null,
    manifestFile: null,
    saysNoSummon: NO_FOLDER,
    zeroCutEnv: true,
    lowArgs: ["--isolate-home"],
    commands: {
      kind: "session-copy",
      absent: {},
      to: ".gemini/config/plugins/skill-heaven",
      args: ["--isolate-home"],
      mcpFiles: ["mcp_config.json", "mcp.json"], // which one depends on a flag inside agy 1.5.2
      passes: [], // not known without a login, so nothing is relied on
      enabledBy: null,
    },
    commandPrefix: "/skill-heaven:",
    noStatusline: NO_STATUSLINE,
    // without --isolate-home the harness is never pointed at the session dir
    session: { env: "HOME", args: ["--isolate-home"] },
    userSettings: [".gemini/settings.json", ".config/agy/settings.json"],
    settingsRefusal: null,
    missingExit: 127,
    discoveryProbe: false,
  },
];
