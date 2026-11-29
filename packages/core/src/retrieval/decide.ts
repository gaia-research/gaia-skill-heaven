// L2 — decide: refuse, disambiguate, or answer (SPEC §4).
//
// The difference between a tool you trust and one you check. Today's ranker
// has no absolute floor, so a uniformly terrible field still produces a
// winner: `RELEVANCE_BAND` is relative to the best candidate, and the best of
// a bad set is still the best of that set. That is issue #104.

import { marginOf, type ScoredSkill } from "./bm25f.js";
import { isReachable } from "./build-index.js";
import { clearsAdmission, resolveAdmissionCoverage, resolveAdmissionFloor } from "./floor.js";
import type { IndexedSkill, SkillIndex } from "./schema.js";

/** Candidates below `BAND × topScore` are dropped from the result set. PROVISIONAL — SPEC §4.1. */
export const BAND = 0.6;

/** Top two within this normalised margin are ambiguous. PROVISIONAL — SPEC §4.3. */
export const MARGIN = 0.15;

export type SummonSurface = "any" | "heaven" | "hell";

export type FilterReason = {
  id: string;
  name: string;
  why: string;
};

export type NoMatch = {
  reason: "no_candidates" | "below_floor" | "all_filtered" | "ambiguous_name" | "name_not_found";
  query: string;
  /** Shown so the caller can judge, not use. */
  topCandidates: Array<{ id: string; name: string; score: number; floor: number | null }>;
  filtered: FilterReason[];
  suggestion: string;
};

export type Decision = {
  /** Candidates that survived the surface filter, the floor and the band, best first. */
  admitted: ScoredSkill[];
  noMatch: NoMatch | null;
  /** `(top − next) / top` over the admitted set — the Ultra controller's signal. */
  margin: number;
  /** True when the top two are within `MARGIN` and a caller should be asked. */
  ambiguous: boolean;
  /** Everything withheld, with a reason. 98 of 274 skills are uninstallable and today they vanish silently. */
  filtered: FilterReason[];
  floor: number | null;
  /** The coverage threshold that was in force (`null`: raw floor only). Set by `decide`; other backends may omit it. */
  coverage?: number | null;
};

export type DecideOptions = {
  index: SkillIndex;
  query: string;
  ranked: readonly ScoredSkill[];
  surface?: SummonSurface | undefined;
  /** Where the candidates came from, for the `noMatch` suggestion. */
  source?: string | undefined;
  /** Optional explicit floor override (`null` disables floor filtering). */
  floor?: number | null | undefined;
  /** Optional coverage-test override (`null` leaves the raw floor alone). See `ADMISSION_COVERAGE`. */
  coverage?: number | null | undefined;
};

export function decide(options: DecideOptions): Decision {
  const floor = resolveAdmissionFloor(options.index, options.floor);
  const coverage = resolveAdmissionCoverage(floor, options.coverage);
  return { ...decideWith(options, floor, coverage), coverage };
}

function decideWith(
  { index, query, ranked, surface = "any", source }: DecideOptions,
  floor: number | null,
  coverage: number | null,
): Decision {
  const filtered: FilterReason[] = [];
  const eligible: ScoredSkill[] = [];

  for (const hit of ranked) {
    const why = withholdReason(hit.doc, surface);
    if (why) filtered.push({ id: hit.doc.id, name: hit.doc.name, why });
    else eligible.push(hit);
  }

  // #240: a pasted `owner/name` id that names nothing in the index is an
  // honest miss, never a fuzzy neighbour (the #104 failure).
  if (ranked.length > 0 && ranked[0]?.matchKind !== "exact" && isBareId(query)) {
    return noMatchDecision(query, "name_not_found", [], filtered, floor, source);
  }

  const top = eligible[0];
  if (!top) {
    return noMatchDecision(
      query,
      ranked.length === 0 ? "no_candidates" : "all_filtered",
      ranked,
      filtered,
      floor,
      source,
    );
  }

  // An exact name/id/catalogRef hit skips the band and the floor entirely
  // (SPEC §3.4): "summon scout-fleet" must not go through a relevance band.
  if (top.matchKind === "exact") {
    const exact = eligible.filter((hit) => hit.matchKind === "exact");
    // #240: more than one skill answers to the name. Choosing one would be a
    // guess presented as a resolution — list them and let the caller choose.
    if (exact.length > 1) {
      return noMatchDecision(query, "ambiguous_name", exact, filtered, floor, source);
    }
    return {
      admitted: exact,
      noMatch: null,
      margin: marginOf(exact),
      ambiguous: exact.length > 1,
      filtered,
      floor,
    };
  }

  // #296: the raw floor, or the length-fair coverage test for a query too
  // short to reach a raw score calibrated on long requests.
  if (!clearsAdmission(top, floor, coverage)) {
    return noMatchDecision(query, "below_floor", eligible, filtered, floor, source);
  }

  const admitted = eligible.filter((hit) => hit.score >= top.score * BAND);
  const margin = marginOf(admitted);
  return {
    admitted,
    noMatch: null,
    margin,
    ambiguous: admitted.length > 1 && margin < MARGIN,
    filtered,
    floor,
  };
}

/**
 * Why a plausible skill was withheld. A caller who can see this can act; one
 * who cannot will assume the tool is broken (SPEC §4.2).
 */
export function withholdReason(doc: IndexedSkill, surface: SummonSurface): string | null {
  if (doc.registryOnly) return "registry-only — the tree marks this skill installable: false";
  if (!isReachable(doc)) {
    const evidence = doc.installability;
    if (evidence?.applicability === "verified" && evidence.state === "not-materializable") {
      const upstream = evidence.upstream;
      const provenance = upstream?.observationDigest
        ? `; observation ${upstream.observationDigest}`
        : "";
      return `not materializable — upstream Tree installability reason: ${evidence.reason}${provenance}`;
    }
    return doc.links.github
      ? "not installable — links.github does not resolve to a SKILL.md"
      : "not installable — the tree publishes no links.github and no suiteComponents";
  }
  if (surface === "heaven" && doc.invocation === "model") {
    return "surface:heaven excludes model-led skills";
  }
  if (surface === "hell" && doc.invocation === "human") {
    return "surface:hell excludes human-led skills";
  }
  return null;
}

export function isBareId(query: string): boolean {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(query.trim());
}

export function noMatchDecision(
  query: string,
  reason: NoMatch["reason"],
  considered: readonly ScoredSkill[],
  filtered: FilterReason[],
  floor: number | null,
  source: string | undefined,
): Decision {
  return {
    admitted: [],
    noMatch: {
      reason,
      query,
      topCandidates: considered.slice(0, 3).map((hit) => ({
        id: hit.doc.id,
        name: hit.doc.name,
        score: Math.round(hit.score * 10_000) / 10_000,
        floor,
      })),
      filtered,
      suggestion: suggestionFor(reason, source),
    },
    margin: 0,
    ambiguous: false,
    filtered,
    floor,
  };
}

function suggestionFor(reason: NoMatch["reason"], source: string | undefined): string {
  const where = source ? `\`${source}\`` : "the configured source";
  switch (reason) {
    case "ambiguous_name":
      return `More than one skill in ${where} answers to that name, so nothing was materialized. Re-run with the full owner/name id of the one you want (see topCandidates).`;
    case "name_not_found":
      return `No skill in ${where} has that id. Nothing was substituted; check the owner/name spelling or search by description instead.`;
    case "no_candidates":
      return `No skill in ${where} shares any term with that query. Try naming the repo explicitly: summon(query, source: "owner/repo").`;
    case "below_floor":
      return `Nothing in ${where} cleared the calibrated relevance floor or covered enough of the query. The closest candidates are listed with their scores; none of them is a match. Rephrase once in a different form (a full sentence if this was a short label, a short label or exact owner/name if this was a sentence), or name the repo: summon(query, source: "owner/repo").`;
    case "all_filtered":
      return `Every candidate in ${where} was withheld — see \`filtered\` for why. Most commonly the skill publishes no installable SKILL.md link.`;
  }
}
