// How a grok-zero session gets its status line: a `[ui.status_line]` block in the session's
// own throwaway config.toml, a profile file beside it, and two environment variables.

import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { FsOp, Posture } from "skill-zero";

export const PROFILE_ENV = "GROK_ZERO_PROFILE";
export const SCRIPT_ENV = "GROK_ZERO_STATUSLINE";

/** Which postures get the row.
 * - product-floor, curated: yes, these are the sessions people work in.
 * - floor: no. It is the bare benchmark arm, and a process that starts during every turn is not bare.
 * - native: no. That posture is the user's own Grok, untouched. */
export const STATUS_POSTURES = ["product-floor", "curated"] as const satisfies readonly Posture[];
type StatusPosture = (typeof STATUS_POSTURES)[number];

export interface GrokProfile {
  schema: "grok-zero/profile@1";
  posture: StatusPosture;
}

export function isGrokProfile(value: unknown): value is GrokProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Record<string, unknown>;
  return profile.schema === "grok-zero/profile@1" && (STATUS_POSTURES as readonly unknown[]).includes(profile.posture);
}

/** The command is fixed text and the script's path arrives in the environment, as a file: URL. So a
 * path with spaces, quotes or a backslash needs no quoting for sh, cmd, PowerShell or TOML, and one
 * with a `$` is safe from Grok, which fills in `$NAME` in `command` when it loads the config. */
export const STATUS_LINE_TOML = `
[ui.status_line]
type = "command"
command = 'node -e "import(process.env.${SCRIPT_ENV})"'
`;

/** On Windows Grok gives a command line to pwsh, Windows PowerShell, Git Bash or cmd.exe, and we
 * found no spelling of "this program, this argument" that works in all four. A command that is only
 * the path of a batch file is started without any of them (PROBE.md), so Windows gets that. Grok
 * fills in the path, and the file starts node by its full path, so no program is looked up by name.
 *
 * Grok runs the script when something changes, not while it waits for the person. On Windows the row
 * sometimes still said `0 skills` after the turn that summoned, until the next message (PROBE.md).
 * So there the script also runs on Grok's own timer, every 5 seconds. */
export const COMMAND_ENV = "GROK_ZERO_STATUSLINE_CMD";
export const NODE_ENV = "GROK_ZERO_STATUSLINE_NODE";
export const WINDOWS_STATUS_LINE_TOML = `
[ui.status_line]
type = "command"
command = '$${COMMAND_ENV}'
refresh_interval = 5
`;
const WINDOWS_BATCH = `@"%${NODE_ENV}%" -e "import(process.env.${SCRIPT_ENV})"\r\n`;

export const statuslineScript =(): string => join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "statusline.mjs");

export interface StatusLineParts {
  toml: string;
  env: Record<string, string>;
  fsPlan: FsOp[];
}

/** The parts to add to a launch, or null when this posture has no row. */
export function statusLineParts(
  posture: Posture,
  sessionDir: string,
  script: string = statuslineScript(),
  platform: NodeJS.Platform = process.platform,
): StatusLineParts | null {
  if (!(STATUS_POSTURES as readonly Posture[]).includes(posture)) return null;
  const path = join(sessionDir, "grok-zero-profile.json");
  const profile: GrokProfile = { schema: "grok-zero/profile@1", posture: posture as StatusPosture };
  const env = { [PROFILE_ENV]: path, [SCRIPT_ENV]: pathToFileURL(script).href };
  const fsPlan: FsOp[] = [{ kind: "write", path, contents: `${JSON.stringify(profile)}\n` }];
  if (platform !== "win32") return { toml: STATUS_LINE_TOML, env, fsPlan };
  const batch = join(sessionDir, "grok-zero-statusline.cmd");
  return {
    toml: WINDOWS_STATUS_LINE_TOML,
    env: { ...env, [COMMAND_ENV]: batch, [NODE_ENV]: process.execPath },
    fsPlan: [...fsPlan, { kind: "write", path: batch, contents: WINDOWS_BATCH }],
  };
}
