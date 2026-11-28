import { lstat } from "node:fs/promises";

import {
  AgentOps,
  CAMPAIGN_SCHEMA_IDS,
  CampaignStates,
  campaignSha256Hex,
  canonicalCampaignJson,
  immutableSnapshot,
  isNativeGapStatus,
  toControllerStatus,
  tryBuildCampaignManifest,
  type CampaignCharter,
  type CampaignManifest,
  type CampaignQueueItem,
  type CampaignReconRecordInput,
  type CampaignState,
  type CampaignTraceEntry,
  type ControllerStatus,
  type ReconCandidateCardInput,
  type ReconGapRecordInput,
} from "skill-zero";

import { assertConfinedPath } from "../../summon/session.js";
import { inspectOperatorEnvironment } from "../operator.js";
import { renderControlStrategy } from "../render.js";
import {
  CampaignStore,
  checkNativeUnitsAgainstRecon,
  computeCharterCoreSha256,
  formatCharterSha256Clause,
  stripSelfCharterShaClause,
  type CampaignCharterArsenalItem,
  type CampaignCharterNativeUnit,
  type CampaignCharterAuthoritySplit,
  type CampaignCharterTemplate,
  type PersistedCampaignCharterStrategy,
} from "../store.js";
import {
  buildCampaignDigest,
  type CampaignDigest,
  type CampaignRefusalError,
} from "./status.js";

export const CHARTER_AUTHORITY_SPLIT_TEMPLATE = Object.freeze({
  automatic: Object.freeze([
    "local commits",
    "pushes to campaign branches",
    "draft pull requests",
  ]),
  humanOnly: Object.freeze([
    "merge",
    "close",
    "release",
    "force-push",
    "deletion",
    "anything the charter lists as irreversible",
  ]),
});

const CARD_REF_RE = /^recon:([^:]+):gap:(\d+):card:(.+)$/;
/** A native work unit cites the gap that found nothing: `recon:<reconId>:gap:<n>` (parallel to CARD_REF_RE). */
const GAP_REF_RE = /^recon:([^:]+):gap:(\d+)$/;

/**
 * One arsenal/queue entry. Exactly one of `cardRef` (a skill unit, citing a recon candidate card)
 * and `gapRef` (a native unit, citing a recon gap whose status is no-match or refused) is set.
 */
export type CharterArsenalProposalItem = Readonly<{
  cardRef?: string;
  gapRef?: string;
  id?: string;
  skill?: string;
  phase?: string;
}>;

export type CharterProposalInput = Readonly<{
  reconId?: string;
  goal?: string;
  phases?: readonly string[];
  arsenal: readonly CharterArsenalProposalItem[];
  allowedSkills?: readonly string[];
  excludedSkills?: readonly string[];
  recoverLimit: number;
  reopenLimit: number;
  sessionRetention: number;
  authority?: Partial<CampaignCharterAuthoritySplit>;
  checkpoints?: readonly string[];
  stops?: readonly string[];
  clauses?: readonly string[];
  acceptanceCommands?: readonly string[];
}>;

export type CampaignProposeResult =
  | Readonly<{
      ok: true;
      refused: false;
      op: typeof AgentOps.propose;
      charter: CampaignCharter;
      charterTemplate: CampaignCharterTemplate;
      manifest: CampaignManifest;
      charterSha256: string;
      shortDigest: string;
      rendered: string;
      state: CampaignState;
      entry: CampaignTraceEntry;
      status: ControllerStatus;
      digest: CampaignDigest;
    }>
  | Readonly<{
      ok: false;
      refused: true;
      op: typeof AgentOps.propose;
      state: CampaignState;
      status: ControllerStatus;
      digest: CampaignDigest;
      error: CampaignRefusalError;
    }>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function parseOptionalStringArray(
  v: unknown,
  fieldName: string,
  preserveWhitespace = false,
): { ok: true; value: readonly string[] | undefined } | { ok: false; error: string } {
  if (v === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(v)) {
    return { ok: false, error: `Charter field '${fieldName}' must be an array of strings.` };
  }
  const out: string[] = [];
  for (const item of v) {
    if (!isNonEmptyString(item)) {
      return { ok: false, error: `Charter field '${fieldName}' must contain non-empty strings.` };
    }
    out.push(preserveWhitespace ? item : item.trim());
  }
  return { ok: true, value: Object.freeze(out) };
}

function resolveRequiredBound(
  primary: unknown,
  alias: unknown,
  primaryName: string,
  aliasName: string,
): { ok: true; value: number } | { ok: false; code: string; message: string } {
  const hasPrimary = primary !== undefined;
  const hasAlias = alias !== undefined;
  if (!hasPrimary && !hasAlias) {
    return {
      ok: false,
      code: "missing-charter-bound",
      message: `Charter bound '${primaryName}' (or '${aliasName}') is required and has no compiled default.`,
    };
  }
  const checkBound = (val: unknown, name: string): number | null => {
    if (typeof val !== "number" || !Number.isSafeInteger(val) || val < 0) {
      return null;
    }
    return val;
  };

  let resolvedPrimary: number | undefined;
  if (hasPrimary) {
    const parsed = checkBound(primary, primaryName);
    if (parsed === null) {
      return {
        ok: false,
        code: "invalid-charter-bound",
        message: `Charter bound '${primaryName}' must be a non-negative integer (no compiled default).`,
      };
    }
    resolvedPrimary = parsed;
  }

  let resolvedAlias: number | undefined;
  if (hasAlias) {
    const parsed = checkBound(alias, aliasName);
    if (parsed === null) {
      return {
        ok: false,
        code: "invalid-charter-bound",
        message: `Charter bound '${aliasName}' must be a non-negative integer (no compiled default).`,
      };
    }
    resolvedAlias = parsed;
  }

  if (
    resolvedPrimary !== undefined &&
    resolvedAlias !== undefined &&
    resolvedPrimary !== resolvedAlias
  ) {
    return {
      ok: false,
      code: "conflicting-charter-bound",
      message: `Conflicting values for '${primaryName}' (${resolvedPrimary}) and '${aliasName}' (${resolvedAlias}).`,
    };
  }

  return { ok: true, value: (resolvedPrimary ?? resolvedAlias)! };
}

function normalizeArsenalItem(
  raw: unknown,
  index: number,
):
  | { ok: true; item: CharterArsenalProposalItem }
  | { ok: false; code: string; message: string } {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return {
        ok: false,
        code: "invalid-arsenal-entry",
        message: `Arsenal entry ${index} must not be empty.`,
      };
    }
    return GAP_REF_RE.test(trimmed)
      ? { ok: true, item: { gapRef: trimmed } }
      : { ok: true, item: { cardRef: trimmed } };
  }
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: "invalid-arsenal-entry",
      message: `Arsenal entry ${index} must be a cardRef/gapRef string or object.`,
    };
  }
  const rawCitation = raw.cardRef ?? raw.reconCitation;
  const rawGapRef = raw.gapRef;
  if (rawCitation !== undefined && rawGapRef !== undefined) {
    return {
      ok: false,
      code: "mixed-arsenal-citation",
      message: `Arsenal entry ${index} cites both a card and a gap; a unit cites a recon card (skill unit) or a no-match/refused gap (native unit), not both.`,
    };
  }
  if (rawGapRef !== undefined && !isNonEmptyString(rawGapRef)) {
    return {
      ok: false,
      code: "missing-recon-citation",
      message: `Arsenal entry ${index} gapRef must be a non-empty string.`,
    };
  }
  if (
    rawGapRef === undefined &&
    isNonEmptyString(rawCitation) &&
    GAP_REF_RE.test(rawCitation.trim())
  ) {
    return {
      ok: false,
      code: "gap-citation-in-card-field",
      message: `Arsenal entry ${index} puts a gap reference in cardRef/reconCitation; a native unit is proposed with gapRef.`,
    };
  }
  const rawCardRef: unknown = rawGapRef ?? rawCitation;
  if (!isNonEmptyString(rawCardRef)) {
    return {
      ok: false,
      code: "missing-recon-citation",
      message: `Arsenal entry ${index} is missing a recon cardRef / gapRef / reconCitation.`,
    };
  }
  const citesGap = rawGapRef !== undefined;
  const rawId = raw.id;
  const rawSkill = raw.skill;
  const rawPhase = raw.phase;
  if (rawId !== undefined && !isNonEmptyString(rawId)) {
    return {
      ok: false,
      code: "invalid-arsenal-entry",
      message: `Arsenal entry ${index} 'id' must be a non-empty string when provided.`,
    };
  }
  if (rawSkill !== undefined && !isNonEmptyString(rawSkill)) {
    return {
      ok: false,
      code: "invalid-arsenal-entry",
      message: `Arsenal entry ${index} 'skill' must be a non-empty string when provided.`,
    };
  }
  if (rawPhase !== undefined && !isNonEmptyString(rawPhase)) {
    return {
      ok: false,
      code: "invalid-arsenal-entry",
      message: `Arsenal entry ${index} 'phase' must be a non-empty string when provided.`,
    };
  }
  return {
    ok: true,
    item: {
      ...(citesGap ? { gapRef: rawCardRef.trim() } : { cardRef: rawCardRef.trim() }),
      ...(rawId !== undefined ? { id: rawId.trim() } : {}),
      ...(rawSkill !== undefined ? { skill: rawSkill.trim() } : {}),
      ...(rawPhase !== undefined ? { phase: rawPhase.trim() } : {}),
    },
  };
}

export function parseCharterProposalInput(
  rawArgs: unknown,
):
  | { ok: true; value: CharterProposalInput }
  | { ok: false; code: string; message: string } {
  if (!isPlainObject(rawArgs)) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Proposal input must be a plain object.",
    };
  }

  const nestedCharter = isPlainObject(rawArgs.charter) ? rawArgs.charter : undefined;
  const source = nestedCharter ? { ...nestedCharter, ...rawArgs } : rawArgs;

  // Reject explicit empty/null reconId immediately.
  if (
    Object.hasOwn(rawArgs, "reconId") &&
    (rawArgs.reconId === null || rawArgs.reconId === "")
  ) {
    return {
      ok: false,
      code: "missing-recon-citation",
      message: "Proposal must cite a valid non-empty reconId.",
    };
  }
  if (
    nestedCharter &&
    Object.hasOwn(nestedCharter, "reconId") &&
    (nestedCharter.reconId === null || nestedCharter.reconId === "")
  ) {
    return {
      ok: false,
      code: "missing-recon-citation",
      message: "Proposal charter must cite a valid non-empty reconId.",
    };
  }

  let explicitReconId: string | undefined;
  if (rawArgs.reconId !== undefined) {
    if (!isNonEmptyString(rawArgs.reconId)) {
      return {
        ok: false,
        code: "missing-recon-citation",
        message: "Proposal reconId must be a non-empty string.",
      };
    }
    explicitReconId = rawArgs.reconId.trim();
  } else if (nestedCharter?.reconId !== undefined) {
    if (!isNonEmptyString(nestedCharter.reconId)) {
      return {
        ok: false,
        code: "missing-recon-citation",
        message: "Proposal charter.reconId must be a non-empty string.",
      };
    }
    explicitReconId = nestedCharter.reconId.trim();
  }

  const recover = resolveRequiredBound(
    source.recoverLimit,
    source.recoverBound,
    "recoverLimit",
    "recoverBound",
  );
  if (!recover.ok) return recover;

  const reopen = resolveRequiredBound(
    source.reopenLimit,
    source.reopenBound,
    "reopenLimit",
    "reopenBound",
  );
  if (!reopen.ok) return reopen;

  const retention = resolveRequiredBound(
    source.sessionRetention,
    source.pauseWindow,
    "sessionRetention",
    "pauseWindow",
  );
  if (!retention.ok) return retention;

  const rawArsenal = source.arsenal ?? source.queue;
  if (!Array.isArray(rawArsenal) || rawArsenal.length === 0) {
    return {
      ok: false,
      code: "empty-arsenal",
      message:
        "Proposal must include a non-empty arsenal or queue; each entry cites a recon card (a skill unit) or a no-match/refused recon gap (a native unit).",
    };
  }

  const arsenal: CharterArsenalProposalItem[] = [];
  for (let i = 0; i < rawArsenal.length; i++) {
    const normalized = normalizeArsenalItem(rawArsenal[i], i);
    if (!normalized.ok) return normalized;
    arsenal.push(normalized.item);
  }

  let inferredReconId = explicitReconId;
  if (inferredReconId === undefined) {
    const citedIds = new Set<string>();
    for (const entry of arsenal) {
      const match = CARD_REF_RE.exec(entry.cardRef ?? "") ?? GAP_REF_RE.exec(entry.gapRef ?? "");
      if (match) citedIds.add(match[1]!);
    }
    if (citedIds.size === 1) {
      inferredReconId = [...citedIds][0]!;
    } else if (citedIds.size > 1) {
      return {
        ok: false,
        code: "ambiguous-recon-citation",
        message: "Proposal arsenal cites multiple recon records; specify reconId explicitly.",
      };
    } else {
      return {
        ok: false,
        code: "missing-recon-citation",
        message: "Proposal must cite a reconId or valid recon cardRef/gapRef citations.",
      };
    }
  }

  const phases = parseOptionalStringArray(source.phases, "phases");
  if (!phases.ok) {
    return { ok: false, code: "invalid-proposal-input", message: phases.error };
  }
  if (phases.value !== undefined && phases.value.length === 0) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Charter 'phases' cannot be empty when provided.",
    };
  }

  const allowedSkills = parseOptionalStringArray(
    source.allowedSkills,
    "allowedSkills",
  );
  if (!allowedSkills.ok) {
    return { ok: false, code: "invalid-proposal-input", message: allowedSkills.error };
  }

  const excludedSkills = parseOptionalStringArray(
    source.excludedSkills,
    "excludedSkills",
  );
  if (!excludedSkills.ok) {
    return { ok: false, code: "invalid-proposal-input", message: excludedSkills.error };
  }

  const checkpoints = parseOptionalStringArray(source.checkpoints, "checkpoints");
  if (!checkpoints.ok) {
    return { ok: false, code: "invalid-proposal-input", message: checkpoints.error };
  }

  const stops = parseOptionalStringArray(source.stops, "stops");
  if (!stops.ok) {
    return { ok: false, code: "invalid-proposal-input", message: stops.error };
  }

  const clauses = parseOptionalStringArray(source.clauses, "clauses");
  if (!clauses.ok) {
    return { ok: false, code: "invalid-proposal-input", message: clauses.error };
  }
  if (clauses.value !== undefined && clauses.value.length === 0) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Charter 'clauses' cannot be empty when provided.",
    };
  }

  const rawAcceptanceCamel = source.acceptanceCommands;
  const rawAcceptanceSnake = source.acceptance_commands;
  if (
    rawAcceptanceCamel !== undefined &&
    rawAcceptanceSnake !== undefined &&
    JSON.stringify(rawAcceptanceCamel) !== JSON.stringify(rawAcceptanceSnake)
  ) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Conflicting values provided for 'acceptanceCommands' and 'acceptance_commands'.",
    };
  }
  const acceptanceCommands = parseOptionalStringArray(
    rawAcceptanceCamel ?? rawAcceptanceSnake,
    "acceptanceCommands",
    true,
  );
  if (!acceptanceCommands.ok) {
    return { ok: false, code: "invalid-proposal-input", message: acceptanceCommands.error };
  }
  if (acceptanceCommands.value !== undefined && acceptanceCommands.value.length === 0) {
    return {
      ok: false,
      code: "missing-acceptance-commands",
      message: "Charter 'acceptanceCommands' cannot be empty when provided.",
    };
  }

  let authority: Partial<CampaignCharterAuthoritySplit> | undefined;
  if (source.authority !== undefined) {
    if (!isPlainObject(source.authority)) {
      return {
        ok: false,
        code: "invalid-proposal-input",
        message: "Charter 'authority' must be a plain object.",
      };
    }
    const auto = parseOptionalStringArray(source.authority.automatic, "authority.automatic");
    if (!auto.ok) {
      return { ok: false, code: "invalid-proposal-input", message: auto.error };
    }
    const humanOnly = parseOptionalStringArray(
      source.authority.humanOnly,
      "authority.humanOnly",
    );
    if (!humanOnly.ok) {
      return { ok: false, code: "invalid-proposal-input", message: humanOnly.error };
    }
    if (humanOnly.value !== undefined && humanOnly.value.length === 0) {
      return {
        ok: false,
        code: "invalid-proposal-input",
        message: "Charter 'authority.humanOnly' cannot be empty when provided.",
      };
    }
    authority = {
      ...(auto.value !== undefined ? { automatic: auto.value } : {}),
      ...(humanOnly.value !== undefined ? { humanOnly: humanOnly.value } : {}),
    };
  }

  if (source.goal !== undefined && !isNonEmptyString(source.goal)) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Charter 'goal' must be a non-empty string when provided.",
    };
  }

  return {
    ok: true,
    value: Object.freeze({
      reconId: inferredReconId,
      ...(source.goal !== undefined ? { goal: (source.goal as string).trim() } : {}),
      ...(phases.value !== undefined ? { phases: phases.value } : {}),
      arsenal: Object.freeze(arsenal),
      ...(allowedSkills.value !== undefined ? { allowedSkills: allowedSkills.value } : {}),
      ...(excludedSkills.value !== undefined ? { excludedSkills: excludedSkills.value } : {}),
      recoverLimit: recover.value,
      reopenLimit: reopen.value,
      sessionRetention: retention.value,
      ...(authority !== undefined ? { authority } : {}),
      ...(checkpoints.value !== undefined ? { checkpoints: checkpoints.value } : {}),
      ...(stops.value !== undefined ? { stops: stops.value } : {}),
      ...(clauses.value !== undefined ? { clauses: clauses.value } : {}),
      ...(acceptanceCommands.value !== undefined
        ? { acceptanceCommands: acceptanceCommands.value }
        : {}),
    }),
  };
}

export function buildCharterTemplate(
  reconRecord: CampaignReconRecordInput,
  input: CharterProposalInput,
  fallbackGoal?: string,
  fallbackStops?: readonly string[],
  fallbackHumanOnly?: readonly string[],
  goalAcceptanceCommands?: readonly string[],
):
  | {
      ok: true;
      charter: CampaignCharter;
      charterTemplate: CampaignCharterTemplate;
      manifest: CampaignManifest;
      charterSha256: string;
      shortDigest: string;
    }
  | { ok: false; code: string; message: string } {
  const reconId = reconRecord.reconId;
  if (input.reconId !== undefined && input.reconId !== reconId) {
    return {
      ok: false,
      code: "unknown-recon-record",
      message: `Proposal reconId "${input.reconId}" does not match recon record "${reconId}".`,
    };
  }

  const candidateByRef = new Map<
    string,
    { gap: ReconGapRecordInput; candidate: ReconCandidateCardInput }
  >();
  for (const gap of reconRecord.gaps) {
    for (const candidate of gap.candidates) {
      candidateByRef.set(candidate.cardRef, { gap, candidate });
    }
  }

  const phases = input.phases ?? ["recon", "decisions", "execution", "convergence"];
  const defaultPhase = phases.includes("execution") ? "execution" : phases[0]!;

  const selectedCardRefs: string[] = [];
  const nativeGapIndexes: number[] = [];
  const nativeUnits: CampaignCharterNativeUnit[] = [];
  const queueItems: CampaignQueueItem[] = [];
  const arsenalItems: CampaignCharterArsenalItem[] = [];
  const selectedSkillIds = new Set<string>();
  const usedQueueIds = new Set<string>();

  for (let i = 0; i < input.arsenal.length; i++) {
    const item = input.arsenal[i]!;
    if (item.gapRef !== undefined) {
      if (item.cardRef !== undefined) {
        return {
          ok: false,
          code: "mixed-arsenal-citation",
          message: `Arsenal entry ${i} cites both a card and a gap; cite one.`,
        };
      }
      if (item.skill !== undefined) {
        return {
          ok: false,
          code: "native-unit-skill-conflict",
          message: `Arsenal entry "${item.gapRef}" is a native unit (no skill) but names skill "${item.skill}"; cite a recon card for a skill unit.`,
        };
      }
      const gapMatch = GAP_REF_RE.exec(item.gapRef);
      if (!gapMatch) {
        return {
          ok: false,
          code: "untraced-arsenal-entry",
          message: `Arsenal entry "${item.gapRef}" is not a valid recon gapRef citation.`,
        };
      }
      if (gapMatch[1] !== reconId) {
        return {
          ok: false,
          code: "native-gap-wrong-recon",
          message: `Native unit "${item.gapRef}" cites recon "${gapMatch[1]}" instead of "${reconId}".`,
        };
      }
      const gapIndex = Number(gapMatch[2]);
      const nativeGap = reconRecord.gaps.find((g) => g.gapIndex === gapIndex);
      if (!nativeGap || String(nativeGap.gapIndex) !== gapMatch[2]) {
        return {
          ok: false,
          code: "native-gap-unknown",
          message: `Native unit "${item.gapRef}" cites gap ${gapMatch[2]}, which is not in recon "${reconId}".`,
        };
      }
      if (!isNativeGapStatus(nativeGap.status) || !nativeGap.refused) {
        return {
          ok: false,
          code: "native-gap-matched",
          message: `Native unit "${item.gapRef}" cites gap ${gapIndex}, which matched; a native unit may cite only a no-match or refused gap (cite a card to use a matched gap's skill).`,
        };
      }
      const nativePhase = item.phase ?? defaultPhase;
      if (!phases.includes(nativePhase)) {
        return {
          ok: false,
          code: "invalid-proposal-input",
          message: `Arsenal entry phase "${nativePhase}" is not in charter phases.`,
        };
      }
      if (nativeGapIndexes.includes(gapIndex)) {
        return {
          ok: false,
          code: "duplicate-native-unit",
          message: `Native unit "${item.gapRef}" repeats gap ${gapIndex}; one gap has one native unit.`,
        };
      }
      let nativeQueueId = item.id ?? `q-${i + 1}-native-gap${gapIndex}`;
      for (let n = 2; usedQueueIds.has(nativeQueueId); n++) {
        nativeQueueId = `${item.id ?? `q-${i + 1}-native-gap${gapIndex}`}-${n}`;
      }
      usedQueueIds.add(nativeQueueId);
      nativeGapIndexes.push(gapIndex);
      queueItems.push({ id: nativeQueueId, reconCitation: item.gapRef });
      nativeUnits.push({
        id: nativeQueueId,
        gapIndex,
        gap: nativeGap.query,
        gapRef: item.gapRef,
        gapStatus: nativeGap.status,
        phase: nativePhase,
      });
      continue;
    }
    if (item.cardRef === undefined) {
      return {
        ok: false,
        code: "missing-recon-citation",
        message: `Arsenal entry ${i} is missing a recon cardRef / gapRef.`,
      };
    }
    const match = CARD_REF_RE.exec(item.cardRef);
    if (!match) {
      return {
        ok: false,
        code: "untraced-arsenal-entry",
        message: `Arsenal entry "${item.cardRef}" is not a valid recon cardRef citation.`,
      };
    }
    const [, refReconId, refGapIdxStr, refSkillId] = match;
    if (refReconId !== reconId) {
      return {
        ok: false,
        code: "untraced-arsenal-entry",
        message: `Arsenal entry "${item.cardRef}" cites recon "${refReconId}" instead of "${reconId}".`,
      };
    }

    const found = candidateByRef.get(item.cardRef);
    if (!found) {
      return {
        ok: false,
        code: "untraced-arsenal-entry",
        message: `Arsenal entry "${item.cardRef}" does not trace to any candidate card in recon "${reconId}".`,
      };
    }

    const { gap, candidate } = found;
    if (gap.status !== "matched" || gap.refused) {
      return {
        ok: false,
        code: "unmatched-recon-gap",
        message: `Arsenal entry "${item.cardRef}" references gap ${gap.gapIndex} with status "${gap.status}".`,
      };
    }
    if (String(gap.gapIndex) !== refGapIdxStr || candidate.id !== refSkillId) {
      return {
        ok: false,
        code: "untraced-arsenal-entry",
        message: `Arsenal entry "${item.cardRef}" does not match candidate "${candidate.id}" at gap ${gap.gapIndex}.`,
      };
    }
    if (item.skill !== undefined && item.skill !== candidate.id) {
      return {
        ok: false,
        code: "untraced-arsenal-entry",
        message: `Arsenal entry skill "${item.skill}" does not match cited candidate "${candidate.id}".`,
      };
    }

    const convergenceOnly =
      candidate.lane.lane === "human-led" || candidate.lane.invocation === "human";
    const itemPhase =
      item.phase ??
      (convergenceOnly && phases.includes("convergence") ? "convergence" : defaultPhase);

    if (!phases.includes(itemPhase)) {
      return {
        ok: false,
        code: "invalid-proposal-input",
        message: `Arsenal entry phase "${itemPhase}" is not in charter phases.`,
      };
    }

    let queueId = item.id ?? `q-${i + 1}-${candidate.id}`;
    if (usedQueueIds.has(queueId)) {
      queueId = `${queueId}-${i + 1}`;
    }
    usedQueueIds.add(queueId);

    selectedCardRefs.push(candidate.cardRef);
    selectedSkillIds.add(candidate.id);
    queueItems.push({
      id: queueId,
      skill: candidate.id,
      reconCitation: candidate.cardRef,
    });
    arsenalItems.push({
      gapIndex: gap.gapIndex,
      gap: gap.query,
      cardRef: candidate.cardRef,
      skillId: candidate.id,
      name: candidate.name,
      lane: candidate.lane.lane,
      invocation: candidate.lane.invocation,
      convergenceOnly,
      phase: itemPhase,
    });
  }

  const allowedSkills = input.allowedSkills
    ? [...new Set(input.allowedSkills)]
    : [...selectedSkillIds];

  for (const skill of allowedSkills) {
    if (!selectedSkillIds.has(skill)) {
      return {
        ok: false,
        code: "untraced-allowed-skill",
        message: `allowedSkills entry "${skill}" does not trace to any selected recon card.`,
      };
    }
  }
  for (const q of queueItems) {
    if (q.skill !== undefined && !allowedSkills.includes(q.skill)) {
      return {
        ok: false,
        code: "invalid-proposal-input",
        message: `Queue skill "${q.skill}" must be included in allowedSkills.`,
      };
    }
  }

  const excludedSkills = input.excludedSkills
    ? [...new Set(input.excludedSkills)]
    : [];
  for (const skill of excludedSkills) {
    if (selectedSkillIds.has(skill) || allowedSkills.includes(skill)) {
      return {
        ok: false,
        code: "charter-exclusion-conflict",
        message: `Excluded skill "${skill}" cannot also appear in allowedSkills or queue.`,
      };
    }
  }

  const manifestResult = tryBuildCampaignManifest(
    reconRecord,
    selectedCardRefs,
    nativeGapIndexes,
  );
  if (!manifestResult.ok) {
    return {
      ok: false,
      code: "invalid-manifest",
      message: manifestResult.error,
    };
  }

  const goal = input.goal ?? fallbackGoal;
  if (!goal || goal.trim().length === 0) {
    return {
      ok: false,
      code: "missing-goal",
      message: "Proposal must include a non-empty goal or an open campaign goal contract.",
    };
  }

  const clauses = stripSelfCharterShaClause(
    1,
    input.clauses ?? [
      "authority-split-enforced",
      "bounds-enforced",
      "recon-cited",
    ],
  );

  const acceptanceCommands = goalAcceptanceCommands ?? [];
  if (acceptanceCommands.length === 0) {
    return {
      ok: false,
      code: "missing-acceptance-commands",
      message: "Proposal requires acceptanceCommands from the goal contract.",
    };
  }
  if (input.acceptanceCommands !== undefined &&
      (input.acceptanceCommands.length !== acceptanceCommands.length ||
        input.acceptanceCommands.some((command, index) => command !== acceptanceCommands[index]))) {
    return {
      ok: false,
      code: "invalid-proposal-input",
      message: "Proposal commands must match the goal contract; change them on the operator channel.",
    };
  }

  const baseCharter: CampaignCharter = {
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    revision: 1,
    goal: goal.trim(),
    allowedSkills,
    ...(excludedSkills.length > 0 ? { excludedSkills } : {}),
    queue: queueItems,
    recoverLimit: input.recoverLimit,
    reopenLimit: input.reopenLimit,
    sessionRetention: input.sessionRetention,
    clauses: [...clauses],
    acceptanceCommands: [...acceptanceCommands],
  };

  const authority: CampaignCharterAuthoritySplit = {
    automatic: input.authority?.automatic ?? [...CHARTER_AUTHORITY_SPLIT_TEMPLATE.automatic],
    humanOnly:
      input.authority?.humanOnly !== undefined
        ? [...new Set(input.authority.humanOnly)]
        : [
            ...new Set([
              ...CHARTER_AUTHORITY_SPLIT_TEMPLATE.humanOnly,
              ...(fallbackHumanOnly ?? []),
            ]),
          ],
  };

  const checkpoints = input.checkpoints ?? [];
  const stops = input.stops ?? fallbackStops ?? [];

  const templateBase = {
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    revision: 1,
    reconId,
    goal: baseCharter.goal,
    phases: [...phases],
    arsenal: arsenalItems,
    ...(nativeUnits.length > 0 ? { nativeUnits } : {}),
    allowedSkills: [...baseCharter.allowedSkills],
    ...(excludedSkills.length > 0 ? { excludedSkills: [...excludedSkills] } : {}),
    queue: [...baseCharter.queue],
    authority,
    recoverLimit: baseCharter.recoverLimit,
    reopenLimit: baseCharter.reopenLimit,
    sessionRetention: baseCharter.sessionRetention,
    checkpoints: [...checkpoints],
    stops: [...stops],
    clauses: [...baseCharter.clauses],
    acceptanceCommands: [...acceptanceCommands],
  };

  const charterSha256 = campaignSha256Hex(
    canonicalCampaignJson({
      charter: baseCharter,
      templateBase,
      manifest: manifestResult.manifest,
    }),
  );
  const shortDigest = charterSha256.slice(0, 12);

  const baseCharterTemplate: CampaignCharterTemplate = {
    ...templateBase,
    charterSha256,
    shortDigest,
  };

  const coreSha256 = computeCharterCoreSha256({
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    reconId,
    charter: baseCharter,
    charterTemplate: baseCharterTemplate,
    manifest: manifestResult.manifest,
  });
  const shaClause = formatCharterSha256Clause(1, coreSha256);

  const charter: CampaignCharter = immutableSnapshot({
    ...baseCharter,
    clauses: [...baseCharter.clauses, shaClause],
  });

  const charterTemplate: CampaignCharterTemplate = immutableSnapshot({
    ...baseCharterTemplate,
    clauses: [...baseCharterTemplate.clauses, shaClause],
  });

  return {
    ok: true,
    charter,
    charterTemplate,
    manifest: manifestResult.manifest,
    charterSha256,
    shortDigest,
  };
}

export async function executePropose(
  session: { readonly root: string },
  rawArgs: unknown,
  options?: { env?: NodeJS.ProcessEnv },
): Promise<CampaignProposeResult> {
  const store = await CampaignStore.load(session.root);
  const currentStatus = toControllerStatus(store.state, store.trace.at(-1));
  const currentDigest = buildCampaignDigest(store.state, currentStatus);
  const opEnv = inspectOperatorEnvironment(options?.env);

  const refuse = (code: string, message: string): CampaignProposeResult =>
    immutableSnapshot({
      ok: false,
      refused: true,
      op: AgentOps.propose,
      state: store.state,
      status: currentStatus,
      digest: currentDigest,
      error: { code, message, retryable: false },
    });

  try {
    await assertConfinedPath(
      session.root,
      store.charterPath,
      "Campaign charter strategy",
    );
    const stat = await lstat(store.charterPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return refuse(
        "invalid-charter-artifact",
        `Campaign charter strategy must be a regular file: ${store.charterPath}`,
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return refuse(
        "invalid-charter-artifact",
        error instanceof Error
          ? error.message
          : "Campaign charter strategy path failed confinement check.",
      );
    }
  }

  if (store.corrupted) {
    return refuse(
      "campaign-corrupted",
      store.error ?? "Campaign trace failed verification (FAILED_SAFE).",
    );
  }

  if (store.state.state !== CampaignStates.recon || store.state.recon === null) {
    return refuse(
      "invalid-campaign-state",
      `Campaign must be in RECON with a committed recon record before proposing a charter (current state: ${store.state.state}).`,
    );
  }

  const parsedInput = parseCharterProposalInput(rawArgs);
  if (!parsedInput.ok) {
    return refuse(parsedInput.code, parsedInput.message);
  }

  const reconId = parsedInput.value.reconId!;
  const reconRecordRaw = await store.loadReconArtifact(reconId);
  if (!reconRecordRaw) {
    return refuse(
      "unknown-recon-record",
      `No committed recon record found for reconId "${reconId}".`,
    );
  }

  const goalContract = await store.loadGoalContract();
  const built = buildCharterTemplate(
    reconRecordRaw as unknown as CampaignReconRecordInput,
    parsedInput.value,
    goalContract?.goal,
    goalContract?.stopConditions,
    goalContract?.humanOnlyOperations,
    goalContract?.acceptanceCommands,
  );
  if (!built.ok) {
    return refuse(built.code, built.message);
  }

  try {
    await assertConfinedPath(
      session.root,
      store.charterPath,
      "Campaign charter strategy",
    );
    const stat = await lstat(store.charterPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return refuse(
        "invalid-charter-artifact",
        `Campaign charter strategy must be a regular file: ${store.charterPath}`,
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return refuse(
        "invalid-charter-artifact",
        error instanceof Error
          ? error.message
          : "Campaign charter strategy path failed confinement check.",
      );
    }
  }

  const nativeProblem = checkNativeUnitsAgainstRecon(
    {
      reconId,
      charter: built.charter,
      charterTemplate: built.charterTemplate,
      manifest: built.manifest,
    },
    () => reconRecordRaw,
  );
  if (nativeProblem !== null) {
    return refuse("native-unit-recon-mismatch", nativeProblem);
  }

  const strategy: PersistedCampaignCharterStrategy = immutableSnapshot({
    schema: CAMPAIGN_SCHEMA_IDS.charter,
    charter: built.charter,
    charterTemplate: built.charterTemplate,
    manifest: built.manifest,
    reconId,
    charterSha256: built.charterSha256,
    shortDigest: built.shortDigest,
  });

  const appended = await store.proposeCharter(built.charter, strategy);
  if (!appended.entry.accepted) {
    return refuse(
      "propose-rejected",
      "Campaign engine rejected the charter proposal.",
    );
  }

  const rendered = renderControlStrategy({
    charterTemplate: built.charterTemplate,
    manifest: built.manifest,
    multiplexed: opEnv.multiplexed,
    optIn: opEnv.optIn,
  });

  return immutableSnapshot({
    ok: true,
    refused: false,
    op: AgentOps.propose,
    charter: built.charter,
    charterTemplate: built.charterTemplate,
    manifest: built.manifest,
    charterSha256: built.charterSha256,
    shortDigest: built.shortDigest,
    rendered,
    state: appended.state,
    entry: appended.entry,
    status: appended.status,
    digest: buildCampaignDigest(appended.state, appended.status, appended.entry),
  });
}
