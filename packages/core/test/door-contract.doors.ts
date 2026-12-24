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
    zeroCutEnv: false,
    commands: noDoorSurface("Codex"),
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
    zeroCutEnv: false,
    commands: noDoorSurface("Grok"),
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
    zeroCutEnv: false,
    lowArgs: ["--isolate-home"],
    commands: noDoorSurface("Antigravity"),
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
