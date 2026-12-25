// The one status line, shared by the launchers that have a place to draw it: the
// instrument (docs/CONTROL-PLANE.md §3) followed by the door's own facts. Pure.

import {
  paintAnsi,
  renderStatusSegments,
  segmentsWidth,
  statusLevels,
  toPlain,
  type ColorDepth,
  type Controller,
  type EntropyReading,
  type Segment,
  type SkillHeavenStatus,
  type StatusMode,
} from "../src/index.js";

/** The subset of the host's statusline stdin JSON the doors read. Claude Code and
 * Grok use the same names (Claude Code: matrix gate (b), GB-2, 2.1.216 binary probe;
 * Grok: its status-line guide, seen on 1.0.116). `transcript_path` is Grok's use only. */
export interface StatuslineInput {
  session_id?: string;
  transcript_path?: string;
  context_window?: {
    used_percentage?: number;
    total_input_tokens?: number;
    context_window_size?: number;
  };
}

export function parseStatuslineInput(raw: string): StatuslineInput | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const parsed: unknown = JSON.parse(s);
    return parsed && typeof parsed === "object" ? (parsed as StatuslineInput) : null;
  } catch {
    return null;
  }
}

/** The summon session facts the instrument shows (§2.2). `null` is unknown and
 * renders as unknown (`? skills`), never as 0. */
export interface SummonSessionFacts {
  /** skills materialized in this session */
  skills: number | null;
  /** summon calls recorded this session (full mode only) */
  summons: number | null;
  /** the most recent materialized skill's name */
  lastArrival: string | null;
  /** a running Skill Ultra campaign's reported status (its direction shows as a word); absent = none */
  controller?: Controller | null;
}

export interface StatuslineOptions {
  /** SKILL_HEAVEN_STATUS. Default `compact`. `off` renders nothing at all. */
  mode?: StatusMode;
  /** Terminal width in cells, when known. Absent = no budget. */
  columns?: number;
  /** Paint depth. Default `none` (plain text, every word and glyph present). */
  colorDepth?: ColorDepth;
}

export const SEP: Segment = { text: " · ", role: "dim" };

/** The host's own live context-window figure, or nothing when it sends none. */
export function contextSegments(input: StatuslineInput | null | undefined): Segment[] {
  const pct = input?.context_window?.used_percentage;
  return typeof pct === "number" && Number.isFinite(pct) ? [SEP, { text: `${Math.round(pct)}% ctx`, role: "dim" }] : [];
}

/** The richest instrument level, then the door facts that fit beside it. With
 * no budget everything is shown. Otherwise door facts are dropped first (ctx,
 * then standing); only when not even the richest level fits beside no door
 * facts does the instrument step down to a narrower level. */
function composeSegments(status: SkillHeavenStatus, mode: StatusMode, tiers: Segment[][], columns: number | undefined): Segment[] {
  const levels = statusLevels(status, mode);
  const richest = levels[0];
  if (!richest) return [];
  if (columns === undefined) return [...richest, ...tiers[0]!];
  // claude-zero's standing dose is its N8 "pain moment": it outlives the
  // instrument's full-mode extras (summons, last arrival). So for each suffix
  // tier (standing + ctx%, then standing alone) try every instrument level
  // that still names skills; only then drop the suffix and let the model
  // degrade, the reading last.
  const withSkills = levels.filter((level) => / skills?\b|\? skills/.test(toPlain(level)));
  for (const tier of tiers) {
    if (tier.length === 0) continue;
    for (const level of withSkills) {
      if (segmentsWidth(level) + segmentsWidth(tier) <= columns) return [...level, ...tier];
    }
  }
  return renderStatusSegments(status, mode, columns);
}

/** `tiers` are the door's own facts, richest first, ending with none (`[]`). */
export function renderInstrument(
  reading: EntropyReading,
  session: SummonSessionFacts | null | undefined,
  tiers: Segment[][],
  options: StatuslineOptions = {},
): string {
  const mode = options.mode ?? "compact";
  if (mode === "off") return "";
  const status: SkillHeavenStatus = {
    reading,
    skills: session?.skills ?? null,
    summons: session?.summons ?? null,
    lastArrival: session?.lastArrival ?? null,
    controller: session?.controller ?? { kind: "not-selected" },
    summonTool: "unknown",
  };
  const columns = options.columns !== undefined && options.columns > 0 ? options.columns : undefined;
  return paintAnsi(composeSegments(status, mode, tiers, columns), options.colorDepth ?? "none");
}
