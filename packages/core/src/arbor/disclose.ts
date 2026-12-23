// Rendering the Arbor disclosure onto a human surface.
//
// SPEC INV-13: a surface states which lenses informed it and which were absent,
// and unknown is displayed as unknown — never as a neutral default, an empty
// field, or a passing state. The rules that make these lines honest:
//
//   * A claim NEVER appears without its stated conditions on the same surface
//     (SPEC §4.1). `support` and `facet` without conditions is misreporting, so
//     the conditions are rendered on the claim line itself.
//   * `support` is printed exactly as upstream set it. Nothing is relabelled,
//     ranked, coloured by severity, or reduced to a confidence word.
//   * The absence of a record is printed as absence WITH its meaning attached.

import type {
  ArborDisclosure,
  ArborInteractionReport,
  ArborSubjectReport,
  ArborWithheldClaim,
} from "./consume.js";
import type { ArborClaim } from "./contract.js";

/** What a caller could prove about candidate identity, if anything. */
export type ArborIdentityDisclosure = {
  /** loaded · missing · malformed · stale · incompatible · not-applicable */
  state: string;
  /** The identity's `sourceRevision`, when a conforming identity was read. */
  commit: string | null;
  matchesCorpusRevision: boolean;
  pinnedSkills: number;
  location?: string | null | undefined;
  vendored?: { sourceUrl: string; commit: string | null; sha256: string; capturedAt: string } | null | undefined;
  problem: string | null;
  /** One sentence naming what was and was not proven. */
  note: string;
};

/** Publication-level lines, printed once per summon. */
export function arborPublicationLines(
  disclosure: ArborDisclosure,
  identity?: ArborIdentityDisclosure | undefined,
): string[] {
  const lines = [`  Arbor: ${disclosure.note}`];
  const provenance = disclosure.provenance;
  if (provenance) {
    lines.push(
      `  Arbor source: ${provenance.upstream}@${provenance.commit} ${provenance.path} (captured ${provenance.capturedAt})`,
      // Say exactly what the digest check bought. Hashing files against a
      // manifest that ships beside them proves the cache is internally
      // consistent; it is a self-supplied receipt, not a signature and not
      // upstream's admission that this revision published these bytes.
      `  Arbor receipt: ${Object.keys(provenance.files).length} cached file(s) match the digests recorded next to them — byte consistency only, not an authenticated upstream attestation.`,
    );
  } else if (disclosure.publicationState !== "unavailable") {
    lines.push(
      "  Arbor source: UNAUDITABLE — this cache records no upstream revision and its bytes were checked against no manifest.",
    );
  }
  lines.push(
    `  Arbor contracts: ${disclosure.contracts.runtime} · ${disclosure.contracts.profile} · ${disclosure.contracts.edgeIndex}`,
  );
  if (identity) {
    // Every state but `loaded` is printed by name: an identity that proved no
    // pin is unknown, and a surface must not let it read as a clean pass.
    lines.push(
      identity.state === "loaded"
        ? `  Arbor identity: ${identity.note}`
        : `  Arbor identity: ${identity.state.toUpperCase()} — ${identity.note}${identity.state === "not-applicable" ? "" : " Every join it would have proven is unknown."}`,
    );
    if (identity.location) lines.push(`  Arbor identity source: ${identity.location}`);
    if (identity.vendored) {
      lines.push(
        `  Arbor identity receipt: vendored verbatim from ${identity.vendored.sourceUrl}` +
          `${identity.vendored.commit ? ` at ${identity.vendored.commit}` : ""} (captured ${identity.vendored.capturedAt}, sha256 ${identity.vendored.sha256.slice(0, 12)}) — byte consistency with its receipt only.`,
      );
    }
    if (identity.problem) {
      const label = identity.state === "malformed" || identity.state === "incompatible" ? "defect" : "detail";
      lines.push(`  Arbor identity ${label}: ${identity.problem}`);
    }
  }
  for (const problem of disclosure.problems) {
    lines.push(`  Arbor defect: ${problem.where} — ${problem.detail}`);
  }
  return lines;
}

/** Per-candidate lines. Always printed, including when there is nothing to show. */
export function arborSubjectLines(report: ArborSubjectReport): string[] {
  const lines = [`  Arbor: ${report.note}`];
  for (const claim of report.claims) lines.push(`  Arbor claim: ${claimLine(claim)}`);
  // H3: a human-led claim that exists but was not applied is said out loud, so
  // its absence from the lane cannot be read as "nothing restricts this skill".
  for (const withheld of report.withheldClaims ?? []) {
    if (withheld.facet !== "human-led") continue;
    lines.push(`  Arbor claim NOT APPLIED: ${withheldClaimLine(withheld)}`);
  }
  for (const interaction of report.interactions) {
    lines.push(`  Arbor edge: ${interactionLine(interaction)}`);
  }
  for (const problem of report.problems) {
    lines.push(`  Arbor defect: ${problem.where} — ${problem.detail}`);
  }
  return lines;
}

/**
 * One claim, with its conditions. The order is deliberate: the conditions are
 * not a trailing footnote, they are part of the claim being stated.
 */
export function claimLine(claim: ArborClaim): string {
  const governance =
    claim.interpretationSource === null
      ? "no governed interpretation (support is the declaration's own state)"
      : `governed interpretation ${short(claim.interpretationSource)}`;
  return (
    `${claim.facet} · support ${claim.support} · ONLY UNDER: ${claim.conditions} ` +
    `· ${governance} · declaration ${short(claim.declarationSource)}` +
    (claim.benchmarkSources.length > 0
      ? ` · ${claim.benchmarkSources.length} benchmark receipt(s), which are observations and never verdicts`
      : "")
  );
}

/**
 * One withheld claim: that it exists, that it was not applied, and why. It never
 * says the restriction it describes was enforced, because it was not.
 */
export function withheldClaimLine(withheld: ArborWithheldClaim): string {
  return (
    `${withheld.facet} claim ${withheld.claimId} (support ${withheld.support}, ONLY UNDER: ${withheld.conditions}) ` +
    `is published for ${withheld.subject.id} but was not applied here: ${withheld.detail}. ` +
    "It does not restrict this skill on this path; nothing enforced it."
  );
}

export function interactionLine(interaction: ArborInteractionReport): string {
  const { edge, direction, counterpart, counterpartPin } = interaction;
  const arrow =
    direction === "subject-acts-on"
      ? `this skill ${edge.relation} ${counterpart.id}`
      : `${counterpart.id} ${edge.relation} this skill`;
  const pin =
    counterpartPin === "verified"
      ? "counterpart content pin verified"
      : counterpartPin === "mismatched"
        ? "counterpart content pin MISMATCHED — this edge describes other bytes"
        : "counterpart content pin UNVERIFIED — applicability unknown";
  return `${arrow} · support ${edge.support} · ONLY UNDER: ${edge.conditions} · ${pin}`;
}

function short(digest: string): string {
  return digest.slice(0, 12);
}
