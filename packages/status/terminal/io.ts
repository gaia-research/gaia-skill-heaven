// File and environment reads shared by the launchers' status lines (claude-zero,
// grok-zero). Everything here is read-only and bounded, and says "unknown" (null)
// instead of guessing or throwing: a status line runs on every prompt render.
//
// This folder is a separate entry (`@gaia-skill-heaven/status/terminal`). The package
// root stays free of Node and of I/O, because the console mod has neither.

import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import {
  controllerFromCampaignStatus,
  resolveColorDepth,
  skillsFromSessionManifest,
  type ColorDepth,
  type Controller,
  type StatusMode,
} from "../src/index.js";
import type { SummonSessionFacts } from "./compose.js";

const HELL_MANIFEST_FILE = "session.json";
const SUMMON_LOG_FILE = "summon-log.jsonl";
/** The campaign projection the Skill Ultra controller writes (campaign/status.json), read-only. */
const CAMPAIGN_STATUS_FILE = join("campaign", "status.json");
const CAMPAIGN_STATUS_CAP_BYTES = 16 * 1024;
/** The summon log is only counted up to this size. Beyond it the count is
 * unknown (rendered `? summons`), never a partial count presented as exact. */
const SUMMON_LOG_CAP_BYTES = 1024 * 1024;

export const owned = (uid: number): boolean => process.getuid === undefined || uid === process.getuid();

/** Is `root` a real summon session dir of ours, directly under `temp` (a real path)? May throw. */
export function isSummonRoot(root: unknown, temp: string): root is string {
  if (typeof root !== "string" || !isAbsolute(root) || !basename(root).startsWith("skill-summon-session-")) return false;
  // Exact, so neither a symlink nor a trailing slash that would follow one gets through.
  if (realpathSync(root) !== join(temp, basename(root))) return false;
  const stat = lstatSync(root);
  return stat.isDirectory() && owned(stat.uid);
}

/** A skill materialized into this session's summon root (session.json). Only the
 * fields the statusline segment needs. */
export interface HellSummonedSkill {
  id: string;
}

/** The subset of the summon engine's session.json a door reads. */
export interface HellSessionManifest {
  skills: HellSummonedSkill[];
}

/** Validate just enough to render safely. */
export function isHellSessionManifest(value: unknown): value is HellSessionManifest {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return Array.isArray(m.skills) && m.skills.every((s) => s && typeof s === "object" && typeof (s as { id?: unknown }).id === "string");
}

export type FileRead = { text: string } | "missing" | "unreadable" | "too-large";

/** Reads a whole file, or says why it cannot be read. Never throws. */
export function readFileOrReason(path: string, maxBytes?: number): FileRead {
  try {
    if (maxBytes !== undefined && statSync(path).size > maxBytes) return "too-large";
    return { text: readFileSync(path, "utf-8") };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
  }
}

// Reads the summon engine's own files directly off disk — no subprocess, no
// network (the statusline runs on every prompt render, so this must stay
// cheap), and no session is ever created here: unlike the engine's own session
// resolution, resolveSession() would materialize a fresh session root as a side
// effect of merely asking, which a passive statusline read must never do.
//
// Skills (§2.2): with SKILL_SUMMON_SESSION set but no session.json yet, nothing
// has been materialized, so 0. No session found, or a session.json that is unreadable or
// malformed, is unknown (`? skills`).
//
// Summons: summon-log.jsonl entries that were real summon calls — a `preview`
// materializes nothing and is not a summon (the model's reduceStatus agrees).
// A line that does not parse makes the count unknown rather than wrong. A missing log is 0 only when no skill was materialized
// either; otherwise, and when the log is unreadable or over the size cap, the
// count is unknown.
//
// That "0" is only for a root named by SKILL_SUMMON_SESSION. One found another way (`indexed`)
// had a session.json a moment ago, so a missing one means it is being removed: unknown.
export function loadSummonSession(root: string | undefined, indexed: boolean): SummonSessionFacts {
  if (!root) return { skills: null, summons: null, lastArrival: null };

  let skills: number | null = null;
  let lastArrival: string | null = null;
  const manifest = readFileOrReason(join(root, HELL_MANIFEST_FILE));
  if (manifest === "missing") {
    skills = indexed ? null : 0;
  } else if (typeof manifest === "object") {
    try {
      const parsed: unknown = JSON.parse(manifest.text);
      if (isHellSessionManifest(parsed)) {
        const facts = skillsFromSessionManifest(parsed);
        skills = facts.skills;
        lastArrival = facts.last;
      }
    } catch {
      // malformed session.json: skills stays unknown
    }
  }

  const log = readFileOrReason(join(root, SUMMON_LOG_FILE), SUMMON_LOG_CAP_BYTES);
  let summons: number | null = null;
  if (typeof log === "object") summons = countSummons(log.text);
  else if (log === "missing" && skills === 0) summons = 0;

  return { skills, summons, lastArrival, controller: loadCampaign(root) };
}

// A running campaign's reported status, so the line can say its direction. Only a RUNNING campaign
// shows: planning, done and stopped add nothing the person needs on every prompt. Anything missing,
// unreadable, over the cap or malformed is no campaign, never an error.
function loadCampaign(root: string | undefined): Controller | null {
  if (!root) return null;
  const file = readFileOrReason(join(root, CAMPAIGN_STATUS_FILE), CAMPAIGN_STATUS_CAP_BYTES);
  if (typeof file !== "object") return null;
  try {
    const controller = controllerFromCampaignStatus(JSON.parse(file.text));
    return controller && controller.kind === "reported" && controller.state === "RUNNING" ? controller : null;
  } catch {
    return null;
  }
}

function countSummons(text: string): number | null {
  let count = 0;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const entry: unknown = JSON.parse(line);
      if (!entry || typeof entry !== "object") return null;
      if ((entry as { preview?: unknown }).preview !== true) count += 1;
    } catch {
      return null;
    }
  }
  return count;
}

export function readStdin(): string {
  // The host writes stdin and closes it (Claude Code: matrix gate (b), GB-1; Grok:
  // packages/grok-zero/PROBE.md), so a blocking read is safe there. Guard the other
  // cases: an interactive TTY (manual testing, a future interactive invocation)
  // would never close fd 0 and a synchronous read would hang the render tick.
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf-8"); // fd 0; empty string if nothing piped
  } catch {
    return "";
  }
}

/** SKILL_HEAVEN_STATUS=off|compact|full. Unset or unrecognized is compact. */
export function statusModeFrom(raw: string | undefined): StatusMode {
  const value = raw?.trim().toLowerCase();
  return value === "off" || value === "full" ? value : "compact";
}

/** A positive integer COLUMNS is the width budget; anything else is no budget. */
export function columnsFrom(raw: string | undefined): number | undefined {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n > 0 ? n : undefined;
}

/** The host pipes the statusline and renders ANSI, so stdout is not a TTY by
 * design. Colour is therefore on unless NO_COLOR (or a dumb TERM) turns it off. */
export function colorDepthFrom(env: NodeJS.ProcessEnv): ColorDepth {
  return resolveColorDepth({ ...env, FORCE_COLOR: env.FORCE_COLOR ?? "1" }, false);
}
