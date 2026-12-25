// IO entry for the statusline segment. Claude Code pipes its statusline JSON on
// stdin and renders our stdout (matrix gate (b), GB-1). We read the launched
// profile manifest from $CLAUDE_ZERO_PROFILE (written by the launcher), the
// summon session from $SKILL_SUMMON_SESSION, or else the one the engine indexed for
// the session id on stdin (session.json + summon-log.jsonl, read-only), the live context-window usage from stdin, and the mode and width
// from $SKILL_HEAVEN_STATUS and $COLUMNS. Never throws: a broken manifest or
// empty stdin degrades to a minimal/no segment rather than breaking the prompt.

import { readFileSync } from "node:fs";
import {
  colorDepthFrom,
  columnsFrom,
  loadSummonSession,
  parseStatuslineInput,
  readStdin,
  statusModeFrom,
} from "@gaia-skill-heaven/status/terminal";
import { isProfileManifest, renderStatusline, type ProfileManifest } from "./statusline.js";
import { findSummonRoot } from "./summon-root.js";

const PROFILE_ENV = "CLAUDE_ZERO_PROFILE";
const SUMMON_SESSION_ENV = "SKILL_SUMMON_SESSION";
const STATUS_MODE_ENV = "SKILL_HEAVEN_STATUS";

function loadManifest(path: string | undefined): ProfileManifest | null {
  if (!path) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
    return isProfileManifest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function main(): void {
  try {
    const mode = statusModeFrom(process.env[STATUS_MODE_ENV]);
    // The user owns whether the HUD exists: `off` prints nothing at all.
    if (mode === "off") return;
    const manifest = loadManifest(process.env[PROFILE_ENV]);
    // No manifest → we are not inside a claude-zero launch (or it is malformed).
    // Emit nothing so a mis-wired statusline is silent, not noisy/misleading.
    if (!manifest) return;
    const input = parseStatuslineInput(readStdin());
    const named = process.env[SUMMON_SESSION_ENV];
    const session = loadSummonSession(named ?? findSummonRoot(input?.session_id) ?? undefined, named === undefined);
    const line = renderStatusline(manifest, input, session, {
      mode,
      columns: columnsFrom(process.env.COLUMNS),
      colorDepth: colorDepthFrom(process.env),
    });
    process.stdout.write(line);
  } catch {
    // Never break the user's prompt: any unexpected failure is a silent segment.
  }
}

main();
