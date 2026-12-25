// The status line of a grok-zero session. Grok runs this as its `[ui.status_line]` command,
// gives it JSON on stdin and paints what it prints. It is claude-zero's instrument, from the
// same renderer, without a standing-dose figure: that has not been measured for Grok.
// Never throws: a broken profile prints nothing, and what cannot be known prints as `?`.

import { readFileSync } from "node:fs";
import {
  colorDepthFrom,
  columnsFrom,
  contextSegments,
  loadSummonSession,
  parseStatuslineInput,
  readStdin,
  renderInstrument,
  statusModeFrom,
  type SummonSessionFacts,
} from "@gaia-skill-heaven/status/terminal";
import { isGrokProfile, PROFILE_ENV, type GrokProfile } from "./statusline.js";
import { findSummonTie, type SummonTie } from "./summon-record.js";

function loadProfile(path: string | undefined): GrokProfile | null {
  if (!path) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
    return isGrokProfile(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function factsFrom(tie: SummonTie): SummonSessionFacts {
  if (tie.kind === "none") return { skills: 0, summons: 0, lastArrival: null };
  return loadSummonSession(tie.kind === "root" ? tie.root : undefined, true);
}

export function main(): void {
  try {
    const mode = statusModeFrom(process.env.SKILL_HEAVEN_STATUS);
    if (mode === "off") return;
    const profile = loadProfile(process.env[PROFILE_ENV]);
    if (!profile) return;
    const input = parseStatuslineInput(readStdin());
    const line = renderInstrument(
      { kind: "boot", posture: profile.posture, source: "launcher-manifest" },
      factsFrom(findSummonTie(input)),
      [contextSegments(input), []],
      { mode, columns: columnsFrom(process.env.COLUMNS), colorDepth: colorDepthFrom(process.env) },
    );
    process.stdout.write(line);
  } catch {
    // Never put an error in the user's row.
  }
}

main();
