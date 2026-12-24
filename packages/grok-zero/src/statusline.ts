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

export const statuslineScript = (): string => join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "statusline.mjs");

export interface StatusLineParts {
  toml: string;
  env: Record<string, string>;
  fsPlan: FsOp[];
}

/** The parts to add to a launch, or null when this posture has no row. */
export function statusLineParts(posture: Posture, sessionDir: string, script: string = statuslineScript()): StatusLineParts | null {
  if (!(STATUS_POSTURES as readonly Posture[]).includes(posture)) return null;
  const path = join(sessionDir, "grok-zero-profile.json");
  const profile: GrokProfile = { schema: "grok-zero/profile@1", posture: posture as StatusPosture };
  return {
    toml: STATUS_LINE_TOML,
    env: { [PROFILE_ENV]: path, [SCRIPT_ENV]: pathToFileURL(script).href },
    fsPlan: [{ kind: "write", path, contents: `${JSON.stringify(profile)}\n` }],
  };
}
