// What a console saw, as `skill-heaven.observation/v0`: the one envelope the
// Living Tree reads (gaia-research docs/plans/living-desktop/CONTRACT.md §4).
//
// Each function describes one thing at the moment it was seen, because the
// console's own state keeps neither the time of a read nor the reader's id.
// Pure, no I/O. Text is passed on as received: whoever paints it sanitizes it.

import type { SkillReceipt, SummonEvent } from "./model.js";

export const OBSERVATION_SCHEMA = "skill-heaven.observation/v0" as const;

export interface SkillIdentity {
  id?: string;
  name: string;
  /** sha256 of the SKILL.md bytes. */
  sha256?: string;
  sourceUrl?: string;
  repoUrl?: string;
  ref?: string;
  subpath?: string;
  /** The Tree revision of the summon corpus, when the engine reported it. */
  corpusRevision?: string;
}

export interface SkillObservation {
  schemaVersion: typeof OBSERVATION_SCHEMA;
  eventId: string;
  timestamp: string;
  harness: string;
  hostVersion?: string;
  sessionId?: string;
  /** null is the main conversation. Absent means the host did not say. */
  agentId?: string | null;
  skillIdentity?: SkillIdentity;
  source: "skill-heaven-summon" | "skill-heaven-preview" | "host-skill-expansion" | "session-lifecycle";
  phase: "previewed" | "materialized" | "body-read" | "ended" | "unknown";
  observationKind: "observed" | "reported" | "inferred" | "unknown";
  via?: "summon-result" | "read-tool" | "skill-prompt" | "session-end";
  /** Points at the console's receipt. Never the receipt's text. */
  receiptRef?: string;
}

/** Who is watching, and when it happened. */
export interface Sighting {
  harness: string;
  hostVersion?: string;
  sessionId?: string;
  /** ISO 8601. */
  at: string;
  /** Leave it out when the host does not report agents; null is the main conversation. */
  agentId?: string | null;
}

/**
 * One observation per skill a summon returned or a preview named. A no-match, an
 * unavailable source and an error put no skill anywhere, so they give none.
 *
 * `how` is "observed" when the host showed the call's result, and "reported" when
 * it was read back from the engine's ledger. Design data is refused.
 */
export function observeSummon(
  event: SummonEvent,
  sighting: Sighting,
  call: { entryId: number; corpusRevision?: string | null; how?: "observed" | "reported" },
): SkillObservation[] {
  if (event.evidence === "fixture") throw new Error("a fixture is not an observation");
  if (event.kind !== "summoned" && event.kind !== "previewed") return [];
  const preview = event.kind === "previewed";
  return event.skills.map((skill, index) => ({
    ...base(sighting, `${call.entryId}.${index}.${event.kind}`),
    skillIdentity: identityOf(skill, call.corpusRevision),
    source: preview ? "skill-heaven-preview" : "skill-heaven-summon",
    phase: preview ? "previewed" : "materialized",
    observationKind: call.how ?? "observed",
    via: "summon-result",
    receiptRef: `entry:${call.entryId}`,
  }));
}

/** A whole read of a summoned skill's own SKILL.md. The caller has checked both. */
export function observeRead(
  skill: SkillReceipt,
  sighting: Sighting,
  call: { entryId: number; index: number; corpusRevision?: string | null },
): SkillObservation {
  return {
    ...base(sighting, `${call.entryId}.${call.index}.read.${sighting.at}`),
    skillIdentity: identityOf(skill, call.corpusRevision),
    source: "skill-heaven-summon",
    phase: "body-read",
    observationKind: "observed",
    via: "read-tool",
    receiptRef: `entry:${call.entryId}`,
  };
}

/** The host put a skill's text in front of the model itself. It gives a name and no more. */
export function observeExpansion(skill: string, sighting: Sighting): SkillObservation {
  return {
    ...base(sighting, `expanded.${sighting.at}.${skill}`),
    skillIdentity: { name: skill },
    source: "host-skill-expansion",
    phase: "body-read",
    observationKind: "observed",
    via: "skill-prompt",
  };
}

/** The session ended or was cleared: everything in it is over. */
export function observeEnd(sighting: Sighting): SkillObservation {
  return {
    ...base(sighting, `ended.${sighting.at}`),
    source: "session-lifecycle",
    phase: "ended",
    observationKind: "observed",
    via: "session-end",
  };
}

/** The Tree revision a summon result says its catalog was built from, or null. */
export function corpusRevisionOf(structured: unknown): string | null {
  const ranking = typeof structured === "object" && structured !== null ? (structured as { ranking?: unknown }).ranking : null;
  const revision = typeof ranking === "object" && ranking !== null ? (ranking as { sourceRevision?: unknown }).sourceRevision : null;
  return typeof revision === "string" && revision !== "" ? revision : null;
}

function base(s: Sighting, event: string) {
  return {
    schemaVersion: OBSERVATION_SCHEMA,
    eventId: `${s.sessionId ?? "session"}:${event}`,
    timestamp: s.at,
    harness: s.harness,
    ...(s.hostVersion === undefined ? {} : { hostVersion: s.hostVersion }),
    ...(s.sessionId === undefined ? {} : { sessionId: s.sessionId }),
    ...(s.agentId === undefined ? {} : { agentId: s.agentId }),
  };
}

function identityOf(skill: SkillReceipt, corpusRevision?: string | null): SkillIdentity {
  return {
    // A receipt without an id says "unknown", which must not become an identity.
    ...(skill.id === "unknown" ? {} : { id: skill.id }),
    name: skill.name,
    ...(skill.sha256 === null ? {} : { sha256: skill.sha256 }),
    ...(skill.sourceUrl === null ? {} : { sourceUrl: skill.sourceUrl }),
    ...(skill.repoUrl === null ? {} : { repoUrl: skill.repoUrl }),
    ...(skill.ref === null ? {} : { ref: skill.ref }),
    ...(skill.subpath === null ? {} : { subpath: skill.subpath }),
    ...(corpusRevision ? { corpusRevision } : {}),
  };
}
