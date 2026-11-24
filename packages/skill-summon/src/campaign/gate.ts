import {
  CAMPAIGN_GATE_REFUSAL_TEXT,
  CampaignGateDecisions,
  CampaignGateRefusalCodes,
  CampaignStates,
  WorkUnitStates,
  type ArborSubjectReport,
  type CampaignGateRefusalCode,
  type CampaignManifest,
  type CampaignManifestEntry,
  type CampaignState,
  type CampaignTraceEntry,
  type IndexedSkill,
  type WorkUnitQueueState,
  type WorkUnitRecord,
  type WorkUnitState,
} from "skill-zero";

import { DEFAULT_SKILL_SOURCE } from "../data/configured-source.js";
import type { NamedSkill } from "../domain/types.js";

export type GateRequestPath = "automatic" | "person-requested";
export type GateCardLane = "human-led" | "model-led" | "unclassified";

export type SummonGateCard = Readonly<{
  skillId: string;
  lane: GateCardLane;
  /** True when retrieved from an unreviewed external source outside the canonical Skill Tree. */
  externalUnreviewedSource?: boolean;
  /**
   * Set when the skill's own SKILL.md had to be read for the automatic path and
   * could not be: a short, path-free reason. The skill is then not delivered.
   */
  payloadUninspectable?: string;
}>;

export type SummonGateUnit = Readonly<{
  id: string;
  state: WorkUnitState;
}>;

export type SummonGateInput = Readonly<{
  hasCampaign: boolean;
  campaignState: CampaignState | null;
  unit: SummonGateUnit | null;
  card: SummonGateCard;
  requestPath: GateRequestPath;
  /** The approved charter's manifest only; pass null or omit it before approval. */
  manifest?: CampaignManifest | null;
}>;

export type SummonGateDecision =
  | Readonly<{
      decision: typeof CampaignGateDecisions.allow;
      allowed: true;
      unplanned: false;
      passthrough: boolean;
      code: "no-live-campaign" | "person-requested" | "in-manifest";
      reason: null;
    }>
  | Readonly<{
      decision: typeof CampaignGateDecisions.allowUnplanned;
      allowed: true;
      unplanned: true;
      passthrough: false;
      code: "unplanned-model-led";
      reason: null;
    }>
  | Readonly<{
      decision: typeof CampaignGateDecisions.refuse;
      allowed: false;
      unplanned: false;
      passthrough: false;
      code: CampaignGateRefusalCode;
      reason: string;
    }>;

function refuseGate(code: CampaignGateRefusalCode, detail?: string): SummonGateDecision {
  return Object.freeze({
    decision: CampaignGateDecisions.refuse,
    allowed: false,
    unplanned: false,
    passthrough: false,
    code,
    reason:
      detail === undefined
        ? CAMPAIGN_GATE_REFUSAL_TEXT[code]
        : `${CAMPAIGN_GATE_REFUSAL_TEXT[code]} (${detail})`,
  });
}

function isSkillInManifest(
  skillId: string,
  campaignState: CampaignState,
  manifest: CampaignManifest | null | undefined,
): boolean {
  if (campaignState.charter) {
    return campaignState.charter.allowedSkills.includes(skillId);
  }
  return manifest?.entries.some((entry) => entry.id === skillId) ?? false;
}

/**
 * Pure campaign summon gate (U5, amended by D-047).
 *
 * Evaluates rules in strict order before any skill materialization:
 * 1. No live campaign -> pass through unchanged.
 * 2. Human-led skill on the automatic path -> refuse in every state.
 * 3. External unreviewed source outside the canonical Skill Tree on the automatic path -> refuse in every state.
 * 4. Charter exclusion -> refuse in every state.
 * 5. Automatic summon outside EXECUTING, or for a unit waiting on a person -> refuse.
 * 6. Model-led skill in manifest -> allow; not in manifest -> allow-unplanned.
 */
export function evaluateSummonGate(
  input: SummonGateInput,
): SummonGateDecision {
  // Rule 1: No live campaign -> today's behaviour unchanged.
  if (!input.hasCampaign || input.campaignState === null) {
    return Object.freeze({
      decision: CampaignGateDecisions.allow,
      allowed: true,
      unplanned: false,
      passthrough: true,
      code: "no-live-campaign",
      reason: null,
    });
  }

  // Rule 2: Human-led skill on the automatic path -> refuse in every state (FD-3, INV-U6, D-047).
  // The approved charter's human-led and convergence-only marks are enforced here
  // too, so a card built without `resolveGateCard(approvedManifest)` cannot lose them.
  const charterEntry = input.manifest?.entries.find(
    (entry) => entry.id === input.card.skillId,
  );
  const charterHumanLed =
    charterEntry?.convergenceOnly === true ||
    charterEntry?.lane.lane === "human-led";
  if (
    input.requestPath === "automatic" &&
    (input.card.lane === "human-led" || charterHumanLed)
  ) {
    return refuseGate(CampaignGateRefusalCodes.humanLedAutomatic);
  }

  // Rule 2b: a payload that could not be read cannot be cleared, so it is not delivered
  // on the automatic path (the person can still request it by name).
  if (
    input.requestPath === "automatic" &&
    input.card.payloadUninspectable !== undefined
  ) {
    return refuseGate(
      CampaignGateRefusalCodes.payloadUninspectable,
      input.card.payloadUninspectable,
    );
  }

  // Rule 3: Non-canonical source outside the Skill Tree on the automatic path -> refuse (D-047).
  if (
    input.requestPath === "automatic" &&
    input.card.externalUnreviewedSource === true
  ) {
    return refuseGate(CampaignGateRefusalCodes.externalUnreviewedSource);
  }

  // Rule 4: Charter exclusion -> refuse in every state (INV-U8).
  const excludedSkills = input.campaignState.charter?.excludedSkills ?? [];
  if (excludedSkills.includes(input.card.skillId)) {
    return refuseGate(CampaignGateRefusalCodes.charterExcluded);
  }

  // Rule 5: Automatic summon outside EXECUTING, or for a unit waiting on a person -> refuse.
  if (input.requestPath === "automatic") {
    if (
      input.campaignState.state !== CampaignStates.executing ||
      !input.campaignState.approved
    ) {
      return refuseGate(CampaignGateRefusalCodes.notExecuting);
    }
    if (input.unit?.state === WorkUnitStates.needsHuman) {
      return refuseGate(CampaignGateRefusalCodes.unitWaitingOnPerson);
    }
  }

  // Explicit user invocation (/summon) is unchanged after Rules 1-4.
  if (input.requestPath === "person-requested") {
    return Object.freeze({
      decision: CampaignGateDecisions.allow,
      allowed: true,
      unplanned: false,
      passthrough: false,
      code: "person-requested",
      reason: null,
    });
  }

  // Rule 6: In manifest -> allow; outside manifest -> allow-unplanned.
  if (isSkillInManifest(input.card.skillId, input.campaignState, input.manifest)) {
    return Object.freeze({
      decision: CampaignGateDecisions.allow,
      allowed: true,
      unplanned: false,
      passthrough: false,
      code: "in-manifest",
      reason: null,
    });
  }

  return Object.freeze({
    decision: CampaignGateDecisions.allowUnplanned,
    allowed: true,
    unplanned: true,
    passthrough: false,
    code: "unplanned-model-led",
    reason: null,
  });
}

type GateArborReport = Readonly<{
  lenses: { claims: Pick<ArborSubjectReport["lenses"]["claims"], "availability"> };
  claims: readonly Pick<ArborSubjectReport["claims"][number], "facet">[];
}>;

/**
 * A skill's own `disable-model-invocation` flag, read as YAML would read a
 * boolean: true or the YAML 1.1 spellings yes/on/y, any case, quoted or not,
 * with an optional trailing comment. Anything else (false, no, off, n, empty,
 * prose) is not set. `readSkillFrontmatter` hands back raw strings.
 */
function isYamlTrue(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== "string") return false;
  const unquoted = stripYamlQuotes(stripYamlComment(value).trim());
  const bare = unquoted.trim().toLowerCase();
  return bare === "true" || bare === "yes" || bare === "on" || bare === "y";
}

function isLineTerminator(char: string): boolean {
  return char === "\n" || char === "\r" || char === "\u2028" || char === "\u2029";
}

/**
 * Drops a trailing ` # comment`: the first `#` that follows whitespace on the
 * last line. One linear pass over the frontmatter string, which is skill-author
 * input — a backtracking regex here was polynomial on long runs of spaces.
 */
function stripYamlComment(text: string): string {
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (isLineTerminator(text[i]!)) lastLineStart = i + 1;
  }
  for (let i = Math.max(lastLineStart, 1); i < text.length; i += 1) {
    if (text[i] === "#" && /\s/u.test(text[i - 1]!)) return text.slice(0, i);
  }
  return text;
}

/** `"yes"` or `'yes'` → `yes`; a single-line value only, as YAML reads it. */
function stripYamlQuotes(text: string): string {
  if (text.length < 2) return text;
  const quote = text[0];
  if ((quote !== '"' && quote !== "'") || text[text.length - 1] !== quote) return text;
  const inner = text.slice(1, -1);
  for (const char of inner) if (isLineTerminator(char)) return text;
  return inner;
}

export function classifyCardLane(params: {
  doc?: Pick<IndexedSkill, "invocation"> | null;
  skill?: Pick<NamedSkill, "invocation" | "frontmatter"> | null;
  arbor?: GateArborReport | null;
  manifestEntry?: Pick<CampaignManifestEntry, "lane" | "convergenceOnly"> | null;
}): GateCardLane {
  const { doc, skill, arbor, manifestEntry } = params;
  const frontmatterDisableModel = isYamlTrue(
    skill?.frontmatter?.["disable-model-invocation"],
  );

  // (1) Its own disable-model-invocation flag, or the index/skill says invocation: human,
  // or the approved charter marks it human-led or convergence-only:
  if (
    frontmatterDisableModel ||
    doc?.invocation === "human" ||
    skill?.invocation === "human" ||
    manifestEntry?.convergenceOnly === true ||
    manifestEntry?.lane.lane === "human-led"
  ) {
    return "human-led";
  }

  // (2) The approved charter marks it model-led, which stands because the person reviewed it:
  if (manifestEntry?.lane.lane === "model-led") {
    return "model-led";
  }

  // (3) Arbor carries any human-led claim for it, also when a model-led claim is present:
  if (
    arbor?.lenses?.claims?.availability === "consulted" &&
    arbor.claims.some((claim) => claim.facet === "human-led")
  ) {
    return "human-led";
  }

  // (4) Arbor says model-led only, or the index/skill says invocation: model:
  if (
    (arbor?.lenses?.claims?.availability === "consulted" &&
      arbor.claims.some((claim) => claim.facet === "model-led")) ||
    doc?.invocation === "model" ||
    skill?.invocation === "model"
  ) {
    return "model-led";
  }

  // (5) Otherwise unclassified (treated as model-led by the gate):
  return "unclassified";
}

/**
 * The canonical Tree is the default source's origin, however it was configured:
 * the root, a path under it (the legacy TREE_URL/TREE_NAMED_URL projection URLs
 * point at `/graph/...` there), or a trailing slash. The origin must be https,
 * with no credentials; any other origin, a plain-http one, a lookalike host or
 * something that is not a URL is outside the Tree.
 */
function isCanonicalTreeOrigin(source: string): boolean {
  try {
    const url = new URL(source);
    const canonical = new URL(DEFAULT_SKILL_SOURCE);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.origin === canonical.origin
    );
  } catch {
    return false;
  }
}

export function isExternalUnreviewedSource(
  source: string,
  canonicalTree?: boolean,
): boolean {
  if (canonicalTree === false) return true;
  if (isCanonicalTreeOrigin(source)) return false;
  if (canonicalTree === true && !/^https?:/iu.test(source.trim())) {
    return false;
  }
  // Index storage or Arbor availability says nothing about who curated it.
  return true;
}

export function resolveGateCard(params: {
  skillId: string;
  doc?: Pick<IndexedSkill, "invocation"> | null;
  skill?: Pick<NamedSkill, "invocation" | "frontmatter"> | null;
  arbor?: GateArborReport | null;
  approvedManifest?: CampaignManifest | null;
  source: string;
  canonicalTree?: boolean | undefined;
  payloadUninspectable?: string | undefined;
}): SummonGateCard {
  const manifestEntry = params.approvedManifest?.entries.find(
    (entry) => entry.id === params.skillId,
  );
  const externalUnreviewedSource = isExternalUnreviewedSource(
    params.source,
    params.canonicalTree,
  );
  return Object.freeze({
    skillId: params.skillId,
    lane: classifyCardLane({
      doc: params.doc,
      skill: params.skill,
      arbor: params.arbor,
      manifestEntry,
    }),
    ...(externalUnreviewedSource ? { externalUnreviewedSource: true } : {}),
    ...(params.payloadUninspectable !== undefined
      ? { payloadUninspectable: params.payloadUninspectable }
      : {}),
  });
}

const IN_PROGRESS_UNIT_STATES = new Set<WorkUnitState>([
  WorkUnitStates.active,
  WorkUnitStates.verifying,
  WorkUnitStates.recovering,
  WorkUnitStates.reopened,
]);

export function resolveActiveWorkUnit(
  unitsState: WorkUnitQueueState | null,
  trace: readonly CampaignTraceEntry[],
): WorkUnitRecord | null {
  if (!unitsState) return null;

  for (let i = trace.length - 1; i >= 0; i--) {
    const workUnitId = trace[i]?.workUnit;
    if (!workUnitId) continue;
    const unit = unitsState.units.find((u) => u.id === workUnitId);
    if (
      unit &&
      (IN_PROGRESS_UNIT_STATES.has(unit.state) ||
        unit.state === WorkUnitStates.needsHuman)
    ) {
      return unit;
    }
  }

  const active = unitsState.units.find((u) =>
    IN_PROGRESS_UNIT_STATES.has(u.state),
  );
  if (active) return active;

  return (
    unitsState.units.find((u) => u.state === WorkUnitStates.needsHuman) ?? null
  );
}
