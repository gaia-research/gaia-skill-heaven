// The Skill Ultra summon gate (#126 reshape). Kept small on purpose:
// - a human-led skill (INV-U6) comes in only when the approved plan names it for
//   a stated situation, the person widened the plan to it, or the person picked
//   it (at a converge question or in the server's own form);
// - on the automatic path, a skill from outside the canonical Tree, or one whose
//   SKILL.md could not be read, is not delivered (D-047);
// - everything else is allowed. A model-led skill the plan does not name is an
//   unplanned summon: allowed and recorded, never refused.
// - H3: a human-led Arbor claim that exists but was not applied (an
//   inapplicable subject, other canonical bytes, an unproven pin) is disclosed
//   on the decision, never silently dropped, and never presented as enforced.
import type { ArborSubjectReport, ArborWithheldClaim, IndexedSkill } from "skill-zero";

import { DEFAULT_SKILL_SOURCE } from "../data/configured-source.js";
import type { NamedSkill } from "../domain/types.js";

export type GateRequestPath = "automatic" | "person-requested";
export type GateCardLane = "human-led" | "model-led" | "unclassified";

export type SummonGateCard = Readonly<{
  skillId: string;
  lane: GateCardLane;
  /** True when retrieved from an unreviewed external source outside the canonical Skill Tree. */
  externalUnreviewedSource?: boolean;
  /** Set when the skill's own SKILL.md had to be read and could not be: a short, path-free reason. */
  payloadUninspectable?: string;
  /**
   * H3: human-led Arbor claims published for this id that were NOT applied, one
   * line each, saying the claim exists, that it was not applied, and why.
   * Disclosure only: the lane above never reads it.
   */
  arborNotApplied?: readonly string[];
}>;

export type UltraGateDecision =
  | Readonly<{ allowed: true; planned: boolean; disclosures?: readonly string[] }>
  | Readonly<{
      allowed: false;
      code: "human-led" | "external-source" | "payload-uninspectable";
      reason: string;
      disclosures?: readonly string[];
    }>;

export function evaluateUltraGate(input: {
  card: SummonGateCard;
  requestPath: GateRequestPath;
  humanLedAllowed: readonly string[];
  plannedSkills: readonly string[];
}): UltraGateDecision {
  const { card, requestPath } = input;
  // The disclosure rides every decision, allowed or refused, and changes none.
  const disclosed = card.arborNotApplied !== undefined && card.arborNotApplied.length > 0
    ? { disclosures: card.arborNotApplied }
    : {};
  if (requestPath === "automatic") {
    if (card.lane === "human-led" && !input.humanLedAllowed.includes(card.skillId)) {
      return {
        allowed: false,
        code: "human-led",
        reason: `${card.skillId} is human-led, and the approved plan does not name it. Ask the person at a converge question; if they pick it, pass it with their answer (step answers[].skill), or ask to widen the plan.`,
        ...disclosed,
      };
    }
    if (card.payloadUninspectable !== undefined) {
      return { allowed: false, code: "payload-uninspectable", reason: `${card.skillId}'s SKILL.md could not be read (${card.payloadUninspectable}), so it cannot be cleared on the automatic path; the person can ask for it by name.`, ...disclosed };
    }
    if (card.externalUnreviewedSource === true) {
      return { allowed: false, code: "external-source", reason: `${card.skillId} comes from a source outside the canonical Skill Tree; the person can ask for it by name.`, ...disclosed };
    }
  }
  return { allowed: true, planned: input.plannedSkills.includes(card.skillId), ...disclosed };
}

type GateArborReport = Readonly<{
  lenses: { claims: Pick<ArborSubjectReport["lenses"]["claims"], "availability"> };
  claims: readonly Pick<ArborSubjectReport["claims"][number], "facet">[];
  withheldClaims?: readonly Pick<ArborWithheldClaim, "claimId" | "facet" | "reason" | "detail">[] | undefined;
}>;

/**
 * H3: one gate line per human-led claim that exists for this id but was not
 * applied. It says the claim exists, that it was not applied, and why — and
 * that the gate did not enforce it. It never restores the restriction.
 */
export function arborNotAppliedLines(
  skillId: string,
  arbor: GateArborReport | null | undefined,
): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const withheld of arbor?.withheldClaims ?? []) {
    if (withheld.facet !== "human-led") continue;
    const line =
      `${skillId}: a human-led Arbor claim (${withheld.claimId}) is published for this skill but was NOT applied at this gate ` +
      `(${withheld.reason}: ${withheld.detail}). It did not restrict this decision, and no restriction from it is enforced.`;
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  return lines;
}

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
}): GateCardLane {
  const { doc, skill, arbor } = params;
  const frontmatterDisableModel = isYamlTrue(
    skill?.frontmatter?.["disable-model-invocation"],
  );

  // (1) Its own disable-model-invocation flag, or the index/skill says invocation: human:
  if (
    frontmatterDisableModel ||
    doc?.invocation === "human" ||
    skill?.invocation === "human"
  ) {
    return "human-led";
  }

  // (2) Arbor carries any human-led claim for it, also when a model-led claim is present:
  if (
    arbor?.lenses?.claims?.availability === "consulted" &&
    arbor.claims.some((claim) => claim.facet === "human-led")
  ) {
    return "human-led";
  }

  // (3) Arbor says model-led only, or the index/skill says invocation: model:
  if (
    (arbor?.lenses?.claims?.availability === "consulted" &&
      arbor.claims.some((claim) => claim.facet === "model-led")) ||
    doc?.invocation === "model" ||
    skill?.invocation === "model"
  ) {
    return "model-led";
  }

  // (4) Otherwise unclassified (treated as model-led by the gate):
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
  source: string;
  canonicalTree?: boolean | undefined;
  payloadUninspectable?: string | undefined;
}): SummonGateCard {
  const externalUnreviewedSource = isExternalUnreviewedSource(
    params.source,
    params.canonicalTree,
  );
  const arborNotApplied = arborNotAppliedLines(params.skillId, params.arbor);
  return Object.freeze({
    skillId: params.skillId,
    lane: classifyCardLane({
      doc: params.doc,
      skill: params.skill,
      arbor: params.arbor,
    }),
    ...(externalUnreviewedSource ? { externalUnreviewedSource: true } : {}),
    ...(params.payloadUninspectable !== undefined
      ? { payloadUninspectable: params.payloadUninspectable }
      : {}),
    ...(arborNotApplied.length > 0 ? { arborNotApplied } : {}),
  });
}
