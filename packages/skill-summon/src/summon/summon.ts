import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  Bm25fRanker,
  consumeArbor,
  createDecisionBackend,
  decide,
  describeArborIdentityMiss,
  describeArborPublication,
  getSharedJevClient,
  indexAgeDays,
  isStale,
  normalize,
  resolveArborIdentity,
  conditionMatcher,
  withholdReason,
  type ArborCompositionReport,
  type ArborDeliveryContext,
  type CompositionMember,
  type ArborDisclosure,
  type ArborIdentityContext,
  type ArborPublication,
  type ArborSubjectReport,
  type Decision,
  type DecisionMode,
  type DecisionResult,
  type IndexedSkill,
  type InstallabilityAssessment,
  type JevClient,
  type SkillIndex,
} from "skill-zero";

import type { NamedSkill } from "../domain/types.js";
import { resolveArborForIndex } from "../data/arbor-source.js";
import { readConfinedFile } from "../data/confined-file.js";
import { readSkillFrontmatter } from "../data/fleet-source.js";
import {
  sameSource,
  type ResolvedIndex,
  type TreeReadPath,
} from "../data/skill-index-source.js";
import { starCount } from "../service.js";
import type { GaiaService } from "../service.js";
import { trustFields } from "../trust.js";
import { escapeControlText, inspectUrl, notReached, renderSummonCard } from "./card.js";
import { sessionComposition } from "./composition.js";
import {
  discardCachedRepo,
  ensureCachedRepo,
  isCommit,
  RepositoryUnreachableError,
  resolveRemoteCommit,
  SHORT_WAIT_MS,
} from "./clone.js";
import { withoutLogin } from "./git-login.js";
import { hostOf, parseGithubUrl } from "./giturl.js";
import { countFiles, materializeSkillDir, putInPlace } from "./materialize.js";
import { PayloadCache, type BranchLink, type LastSaved, type PayloadIdentity } from "./payload-cache.js";
import { type RankingSummary, type SummonSurface } from "./rank.js";
import { BUSY } from "./replace-file.js";
import { appendSummonLog } from "./log.js";
import { elapsedSeconds, startTiming } from "./timing.js";
import { assertConfinedPath } from "./session.js";
import type { InstalledSkill, MaterializedSkillRecord, OfflineCopy, RetrievalDisclosure, SummonSession } from "./session.js";

export const DEFAULT_LIMIT = 1;
// There is NO upper cap. How many skills a gap warrants is the agent's call —
// nobody assigned a ceiling, and inventing one would let the engine refuse a
// depth the product never ruled out. `limit` must still be a positive integer;
// that is a well-formedness check, not a policy.

export type SummonGateCandidate = {
  doc: IndexedSkill | undefined;
  skill: NamedSkill | undefined;
  arbor: ArborSubjectReport;
  /** Rechecking the retrieved SKILL.md immediately before delivery. */
  fromPayload?: true;
  /** With `fromPayload`: why that SKILL.md could not be read (no paths). */
  payloadUninspectable?: string;
  /**
   * With `fromPayload`: the copy being checked is already in the session (an
   * earlier summon put it there). The gate may evaluate it but must not record a
   * refusal or a prompt: nothing is being delivered.
   */
  resident?: true;
  /** With `fromPayload`: the live copy could not be fetched, and this one is from this local folder (#391). */
  savedCopy?: string;
  /** With `fromPayload`: the repository could not be reached, and this is the last commit saved for the link (#396). */
  offlineCopy?: OfflineCopy;
  /** The ranked skill this one is delivered for: itself, or the suite it is a part of. */
  candidateId?: string;
};

/** What the gate is told about files that are already at hand. */
type PayloadFacts = Pick<SummonGateCandidate, "fromPayload" | "payloadUninspectable" | "resident" | "savedCopy" | "offlineCopy">;

export type SummonBeforeMaterializeContext = {
  preview: boolean;
  noMatch: Decision["noMatch"];
  topRanked: SummonGateCandidate | undefined;
  candidates: readonly SummonGateCandidate[];
  filtered: readonly SummonGateCandidate[];
  ranking: RankingDisclosure;
  arbor: SummonArborDisclosure;
};

export type SummonGateCheckResult =
  | { allow: true }
  | {
      allow: false;
      reason?: string | undefined;
      /**
       * The refusal ends this summon call: no further candidate is materialized.
       * Used when the primary candidate is refused after its payload was read.
       */
      terminal?: boolean | undefined;
    };

export type SummonOptions = {
  query: string;
  limit?: number | undefined;
  surface?: SummonSurface | undefined;
  /**
   * Declares what the CURRENT task is, as exact phrases, so the Heaven/Hell band
   * judgment can decide whether a governed Arbor claim's stated conditions apply
   * here. Omit it and the band abstains with `conditions-unverified`: Arbor
   * carries conditions verbatim and never evaluates prose, so a claim cannot be
   * treated as applicable without the caller saying so.
   *
   * This is a declaration by the caller, not a query. It is not used for
   * retrieval, admission, or ranking, and it never affects which candidates are
   * considered relevant.
   */
  taskSignals?: readonly string[] | undefined;
  /** Override the configured Skill URL for this call. Unresolvable is an error, never a fallback. */
  source?: string | undefined;
  /** Rank and disclose without materialising anything to disk (SPEC §5.1). */
  preview?: boolean | undefined;
  /** Decision backend mode: classic deterministic BM25F, jev probabilistic semantic decision, or compare shadow mode. */
  decision?: DecisionMode | undefined;
  /** Optional custom or pre-configured JevClient instance. */
  jevClient?: JevClient | undefined;
  /** Opt-in to live Jev System One semantic evaluation. */
  live?: boolean | undefined;
  /** Serializes gate validation, skill materialization, and trace append cleanly. */
  withMaterializationLock?:
    | ((fn: () => Promise<SummonOutcome>) => Promise<SummonOutcome>)
    | undefined;
  /** Pre-materialization campaign gate hook evaluated once before install work. */
  onBeforeMaterialize?:
    | ((
        ctx: SummonBeforeMaterializeContext,
      ) => SummonGateCheckResult | Promise<SummonGateCheckResult>)
    | undefined;
  /** Per-skill gate check for suite components and fallback candidates. */
  canMaterializeSkill?:
    | ((candidate: SummonGateCandidate) => SummonGateCheckResult)
    | undefined;
  /**
   * Deliver only this candidate: every other ranked candidate is left alone.
   * Used for the re-run a person's confirmation authorizes, which covers the one
   * skill they were asked about and nothing else.
   */
  onlySkillId?: string | undefined;
  /** Inspect payload frontmatter only for an active campaign's automatic summons. */
  inspectPayloadInvocation?: ((skillId: string) => boolean) | undefined;
  /**
   * Read the payload's frontmatter only so `canMaterializeSkill` can refuse a human-led skill (#432).
   * Nothing else changes: a SKILL.md that cannot be read does not refuse the skill, a suite root is
   * not checked ahead of its parts, and a local copy is not digested again. Ignored for a skill
   * `inspectPayloadInvocation` already covers.
   */
  inspectPayloadLane?: ((skillId: string) => boolean) | undefined;
  /** Leave no line in the summon log: for a check that is not a summon call (#432). */
  noLog?: true | undefined;
  /**
   * False when the campaign gate would refuse a saved copy and nobody can be asked about it. Then a
   * repository that is slow to answer gets the whole wait, as without a saved copy (#396).
   */
  canUseOfflineCopy?: (() => boolean) | undefined;
  /** Post-materialization hook invoked inside the lock before release. */
  onAfterMaterialize?:
    | ((outcome: SummonOutcome) => void | Promise<void>)
    | undefined;
};

/**
 * One ranked candidate that was not delivered or previewed (#126 Phase C, D-088
 * item 4). BM25F's order, shown so the agent can recommend a pick plus
 * alternatives from its own judgement and the person's preferences. Nothing is
 * materialized and no score is disclosed: the order is the whole signal, and it
 * never steers anything on its own.
 */
export type RankedAlternative = {
  id: string;
  name: string;
  about: string;
  /** False when summon's decision did not admit it (the floor, the score band, or an ambiguous name): it would not be delivered unasked. */
  admitted: boolean;
  /** Set when the requested surface withholds it. */
  withheld?: string | undefined;
  /** On a preview only: the same Arbor report a previewed card carries, so lanes are read alike. */
  arbor?: ArborSubjectReport | undefined;
};

/** How many ranked alternatives a summon shows. */
export const SUMMON_ALTERNATIVES = 5;

/**
 * The ranked candidates after the ones this call delivered, previewed or tried, in BM25F order.
 * A candidate that failed to install is reported in `skipped` with its reason, not offered again.
 */
export function rankedAlternatives(
  ranked: readonly { doc: { id: string; name: string; description: string } }[],
  shown: ReadonlySet<string>,
  admitted: ReadonlySet<string>,
  filtered: readonly { id: string; why: string }[],
  n = SUMMON_ALTERNATIVES,
): RankedAlternative[] {
  const why = new Map(filtered.map((f) => [f.id, f.why]));
  const out: RankedAlternative[] = [];
  for (const hit of ranked) {
    if (out.length >= n) break;
    if (shown.has(hit.doc.id)) continue;
    const about = hit.doc.description.replace(/\s+/g, " ").trim();
    out.push({
      id: hit.doc.id,
      name: hit.doc.name,
      about: about.length <= 140 ? about : `${about.slice(0, 139)}…`,
      admitted: admitted.has(hit.doc.id),
      ...(why.has(hit.doc.id) ? { withheld: why.get(hit.doc.id) } : {}),
    });
  }
  return out;
}

/** One ranked candidate, disclosed without being installed (SPEC §5.1 `preview`). */
export type PreviewedSkill = {
  id: string;
  name: string;
  title?: string | undefined;
  description: string;
  level?: string | undefined;
  sourceUrl?: string | undefined;
  source: string;
  installability?: InstallabilityAssessment | undefined;
  retrieval: RetrievalDisclosure;
  /** Which Arbor lenses were consulted for this candidate, and which were not. */
  arbor: ArborSubjectReport;
};

/**
 * The summon-level Arbor disclosure (SPEC INV-13, issue #118 A3/A4).
 *
 * `corpus` is this layer's own honesty note, not an Arbor field: the retrieval
 * index and the Arbor publication are pinned to upstream revisions
 * INDEPENDENTLY, and a reader has to be told when they disagree before drawing
 * any conclusion from an id that appears in both.
 */
export type SummonArborDisclosure = ArborDisclosure & {
  corpus: {
    /** The source the ranked candidates came from. */
    source: string;
    /** The upstream revision the retrieval index was built from, when published. */
    revision: string | null;
    /** True only when the corpus is the canonical Gaia tree projection. */
    canonical: boolean;
    /**
     * Whether the corpus and the Arbor publication pin the SAME upstream
     * revision. `null` when either side does not publish one.
     */
    sameUpstreamRevision: boolean | null;
  };
  /**
   * The canonical identity context this summon could prove candidates against.
   * Separate from the publication on purpose: one answers "which subject is
   * this candidate", the other "what has been published about that subject".
   */
  identity: {
    /** Present only when a usable context was loaded. */
    commit: string | null;
    /** True when the context is pinned at the corpus's own revision. */
    matchesCorpusRevision: boolean;
    /** How many ids the context pins at that revision. */
    pinnedSkills: number;
    /** sha256 of the exact context bytes consulted. */
    sha256: string | null;
    /** Set when a context was found but could not be used. */
    problem: string | null;
  };
};

/** Retrieval disclosure attached to every result (SPEC §5.2 `ranking`). */
export type RankingDisclosure = RankingSummary & {
  indexGeneratedAt: string;
  indexAgeDays: number | null;
  stale: boolean;
  /** "committed" needed no network to rank; "fetched" reached the named source. */
  indexOrigin: "committed" | "fetched";
  source: string;
  /** The generic map's address, when it was read from another one than the skills (the TREE_URL pair). */
  genericSource?: string | undefined;
  readPath?: TreeReadPath | undefined;
  canonicalTree?: boolean | undefined;
  sourceRevision?: string | undefined;
  cachedAt?: string | undefined;
  /** The SKILL_TREE_LOCAL_PATH folder, when the website did not answer and this platform cannot read it (#400). */
  unreadFolder?: string | undefined;
  /** The platform that keeps no saved catalog, when a saved one could have been read (#400). */
  catalogNotSavedOn?: string | undefined;
  installability?: {
    status: "not-configured" | "applied" | "not-applicable" | "unavailable";
    projectionIndexPath?: string | undefined;
    sourceUrl?: string | undefined;
    warning?: string | undefined;
  } | undefined;
  decision?: {
    mode: DecisionMode;
    backend: string;
    semantic?: unknown;
    compare?: unknown;
  } | undefined;
};

export type SkippedCandidate = {
  id: string;
  name: string;
  reason: string;
};

export type SuiteAttempt = {
  suiteId: string;
  totalComponents: number;
  succeededComponents: number;
  failedComponents: string[];
  rootHasOwnSource: boolean;
  rootInstalled: boolean;
  ok: boolean;
};

export type SummonOutcome = {
  query: string;
  surface: SummonSurface;
  source: string;
  /** Why this source was read, when it was not simply the configured one answering (#391). */
  sourceNote?: string | undefined;
  summoned: InstalledSkill[];
  /** Populated only for `preview: true`. Nothing was written to disk. */
  previewed: PreviewedSkill[];
  /** Non-null when summon declined. It never returns the best of a bad set (#104). */
  noMatch: Decision["noMatch"];
  /** Every candidate withheld, with the current scoped reason. */
  filtered: Decision["filtered"];
  /** The next ranked candidates not delivered, previewed or tried by this call, for the agent to recommend from. */
  alternatives: RankedAlternative[];
  /** `(top − next) / top` — a retrieval diagnostic, never behavioral transition authority. */
  margin: number;
  skipped: SkippedCandidate[];
  suites: SuiteAttempt[];
  sessionRoot: string;
  ranking: RankingDisclosure;
  /**
   * Which behavioral lenses informed this outcome and which were absent
   * (SPEC INV-13). Always present, including on a refusal: "we consulted
   * nothing" is the answer disclosure asks for, and it is not the same answer
   * as saying nothing at all.
   */
  arbor: SummonArborDisclosure;
  /** Ordered records concerning this session/proposed set; no runtime assurance. */
  composition: ArborCompositionReport;
  cards: string[];
  /** Wall-clock time for this whole invocation, seconds with ms precision. */
  totalSeconds: number;
};

type InstallContext = {
  session: SummonSession;
  registry: readonly NamedSkill[];
  payloadCache: PayloadCache;
  canUseOfflineCopy: () => boolean;
  /** Hosts that did not answer in this summon: a suite's parts with a saved copy do not each wait again. */
  silentHosts: Set<string>;
  ranking: RankingDisclosure;
  disclosures: Map<string, RetrievalDisclosure>;
  surface: SummonSurface;
  index: SkillIndex;
  localRepoRoot?: string | undefined;
  localSkillPaths?: ReadonlyMap<string, string> | undefined;
  /** Arbor disclosure for one candidate id. Never affects what is installed. */
  arborFor: (skillId: string, delivery?: ArborDeliveryContext, savedCopy?: true) => ArborSubjectReport;
  canMaterializeSkill?:
    | ((candidate: SummonGateCandidate) => SummonGateCheckResult)
    | undefined;
  inspectPayloadInvocation?: SummonOptions["inspectPayloadInvocation"];
  inspectPayloadLane?: SummonOptions["inspectPayloadLane"];
  /** The ranked skill being delivered now. */
  candidateId?: string;
  /** Skills whose live copy could not be fetched and whose saved copy was not used (#391). */
  unusedSavedCopies: string[];
  /** The same for a repository that could not be reached and the default cache folder (#396). */
  unusedOfflineCopies: { id: string; offlineCopy: OfflineCopy }[];
};

type InstallOutcome = {
  ok: boolean;
  installed: InstalledSkill[];
  suites: SuiteAttempt[];
  reason?: string;
  /** `reason` for a suite's list of failed parts, where it would name this skill or its own dates. */
  partReason?: string;
  /** A terminal gate refusal: the candidate loop stops here. */
  terminal?: true;
};

/**
 * Rank candidates for `query`, then walk the ranking installing winners
 * (install-parity: clone, validate, materialize the whole skill directory,
 * recursing into suiteComponents) into `session` until `limit` successful
 * top-level installs is reached. A candidate that fails to install — in
 * whole or, for a suite, in part — is skipped (with a reason) in favor of
 * the next-best candidate, rather than failing the whole summon. Partial
 * suite materializations are not rolled back; they stay on disk and in
 * `summoned`, mirroring install.py's own manifest side effects on partial
 * suite failure.
 */
export async function summon(
  service: GaiaService,
  session: SummonSession,
  {
    query,
    limit = DEFAULT_LIMIT,
    surface = "hell",
    source,
    preview = false,
    taskSignals,
    decision: requestedDecision,
    jevClient,
    live,
    withMaterializationLock,
    onBeforeMaterialize,
    canMaterializeSkill,
    inspectPayloadInvocation,
    inspectPayloadLane,
    noLog,
    onlySkillId,
    canUseOfflineCopy = () => true,
    onAfterMaterialize,
  }: SummonOptions,
): Promise<SummonOutcome> {
  const runStartedAt = startTiming();
  const trimmedQuery = query.trim();
  if (trimmedQuery.length === 0) {
    throw new Error("Summon query must not be empty.");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(
      `Summon count must be a positive integer, got: ${limit}`,
    );
  }

  // The session root exists before anything else so that a `noMatch` and a
  // `preview` are logged too — the Ultra controller needs the gaps that
  // returned nothing at least as much as the ones that returned a skill.
  await session.ensureRoots();

  // Offline-first: the committed index is the read path (SPEC §2.2). Only an
  // explicit `source` we hold no index for reaches the network, and it fails
  // loudly rather than falling back to the configured source.
  const resolved = await service.skillIndex(source);
  const rawDecision =
    requestedDecision ??
    process.env.SKILL_HEAVEN_DECISION ??
    process.env.SKILL_DECISION_BACKEND ??
    "classic";
  const decisionMode: DecisionMode =
    rawDecision === "classic" || rawDecision === "jev" || rawDecision === "compare"
      ? rawDecision
      : "classic";
  const backend =
    decisionMode === "classic"
      ? createDecisionBackend("classic")
      : createDecisionBackend(decisionMode, { client: jevClient ?? getSharedJevClient(), live });
  const rankedHits = new Bm25fRanker(resolved.index).rank(trimmedQuery);
  const decision = await backend.decide({
    index: resolved.index,
    query: trimmedQuery,
    ranked: rankedHits,
    surface,
    source: resolved.source,
    live,
  });
  const ranking = disclose(resolved, decision, decisionMode);
  const registry = resolved.index.docs.map((doc) =>
    toNamedSkill(doc, resolved.localFrontmatter?.get(doc.id)),
  );
  const disclosures = disclosureById(decision, trimmedQuery);
  const admittedIds = new Set(decision.admitted.map((hit) => hit.doc.id));
  // A skill whose link summon refuses is not offered: a preview says so instead.
  const unusable = (doc: IndexedSkill) => resolved.localSkillPaths?.has(doc.id) ? undefined : linkProblem(doc);
  // Called only after arborFor below is defined. A preview attaches each alternative's Arbor
  // report, as previewed cards have, so reconnaissance classifies lanes from the same evidence.
  const alternativesAfter = (shown: Iterable<string>) =>
    rankedAlternatives(rankedHits.filter((hit) => unusable(hit.doc) === undefined), new Set(shown), admittedIds, decision.filtered).map((alt) =>
      preview ? { ...alt, arbor: arborFor(alt.id) } : alt);

  // Arbor is consumed AFTER the decision is made, and it feeds nothing back
  // into scoring or ordering: `decision.admitted` is already fixed above and
  // is never re-sorted, filtered or re-scored below (SPEC INV-3, §4.2).
  // Reading it cannot fail the summon — a missing or malformed publication
  // degrades to a disclosed unknown (SPEC INV-8).
  const { publication, identity, readPath: arborReadPath } =
    typeof (service as { resolveArbor?: unknown }).resolveArbor === "function"
      ? await service.resolveArbor(resolved)
      : await resolveArborForIndex(resolved);
  // Keep an indexed candidate with no route distinct from an id absent from
  // the index: explicit null is the only value that can match an identity
  // entry recording a canonical source absence.
  const linkById = new Map<string, string | null>(
    resolved.index.docs.map((doc) => [doc.id, doc.links.github ?? null]),
  );
  const isCanonicalCorpus =
    resolved.canonicalTree ??
    (resolved.origin === "committed" &&
      Boolean(resolved.index.sourceWorkflow?.startsWith("gaia-skill-tree/")));
  // A local folder's records join to that folder's own skills, and to nothing else (#391).
  const localFolder = resolved.localTreeRoot !== undefined && publication.localFolder === resolved.localTreeRoot
    ? resolved.localTreeRoot
    : undefined;
  const canonicalIdentity =
    (isCanonicalCorpus || localFolder !== undefined) &&
    resolved.index.sourceWorkflow?.startsWith("gaia-skill-tree/") &&
    resolved.index.sourceRevision !== undefined &&
    identity.context !== null &&
    (identity.context.corpusSource === resolved.index.source ||
      sameSource(identity.context.corpusSource, resolved.source)) &&
    identity.context.upstream === (localFolder ?? "https://github.com/gaia-research/gaia-skill-tree")
      ? identity.context
      : null;
  const knownContentSha256: Record<string, string> = Object.create(null);
  for (const [skillId, sourceUrl] of linkById) {
    const pin = resolveArborIdentity(canonicalIdentity, {
      skillId, sourceUrl, corpusRevision: resolved.index.sourceRevision ?? null,
    });
    if (pin.pinned) knownContentSha256[skillId] = pin.contentSha256;
  }
  const arbor = summonArborDisclosure(
    publication,
    resolved,
    identity,
    Object.keys(knownContentSha256).length,
    arborReadPath,
  );
  const arborFor = (
    skillId: string,
    delivery: ArborDeliveryContext = "not-materialized",
    savedCopy?: true,
  ): ArborSubjectReport => {
    // The records describe the canonical skill, and these files are not known to be it (#391).
    if (savedCopy) {
      return consumeArbor(publication, { skillId, contentSha256: null, canonicalSource: false, delivery });
    }
    // The canonical content pin comes from the identity context, and ONLY when
    // it was pinned at the same Tree revision this corpus was built from. A hash
    // borrowed across revisions — including from a newer Arbor publication —
    // would describe other bytes, so a miss stays honestly unknown.
    const resolution = resolveArborIdentity(canonicalIdentity, {
      skillId,
      sourceUrl: linkById.get(skillId),
      corpusRevision: arbor.corpus.revision,
    });
    return consumeArbor(publication, {
      skillId,
      contentSha256: resolution.pinned ? resolution.contentSha256 : null,
      canonicalSource: arbor.corpus.canonical,
      localFolder,
      ...(resolution.pinned
        ? {}
        : { identityNote: describeArborIdentityMiss(resolution.miss) }),
      delivery,
    }, { knownContentSha256 });
  };

  const before = [...session.skills];
  // The band judgment is the only place accepted Arbor evidence may change
  // composition, and it moves breadth only. Relevance decided `decision.admitted`
  // above; nothing below reorders, rescores, or filters it.
  const bandOptions = taskSignals
    ? { matchesConditions: conditionMatcher(taskSignals) }
    : {};
  const compositionFor = (additions: readonly CompositionMember[]) => sessionComposition(
    publication, resolved.source, linkById, before,
    (id) => arborFor(id, "delivered-unverified"), additions,
    bandOptions,
  );

  const noMatchOutcome = (): SummonOutcome => ({
    query: trimmedQuery,
    surface,
    source: resolved.source,
    ...(resolved.sourceNote === undefined ? {} : { sourceNote: resolved.sourceNote }),
    summoned: [],
    previewed: [],
    noMatch: decision.noMatch,
    filtered: decision.filtered,
    alternatives: alternativesAfter([]),
    margin: 0,
    composition: compositionFor([]),
    skipped: [],
    suites: [],
    sessionRoot: session.root,
    ranking,
    arbor,
    cards: [],
    totalSeconds: elapsedSeconds(runStartedAt),
  });

  if (preview) {
    if (decision.noMatch) {
      const outcome = noMatchOutcome();
      if (noLog !== true) await appendSummonLog(session, outcome);
      return outcome;
    }
    // Rank and disclose, no disk write. A flag rather than a second tool,
    // because agent tool-selection accuracy degrades as the surface grows
    // (SPEC §5.1).
    const offered: typeof decision.admitted = [];
    const skipped: SkippedCandidate[] = [];
    for (const hit of decision.admitted) {
      if (offered.length >= limit) break;
      const reason = unusable(hit.doc);
      if (reason === undefined) offered.push(hit);
      else skipped.push({ id: hit.doc.id, name: hit.doc.name, reason });
    }
    const outcome: SummonOutcome = {
      query: trimmedQuery,
      surface,
      source: resolved.source,
      ...(resolved.sourceNote === undefined ? {} : { sourceNote: resolved.sourceNote }),
      summoned: [],
      previewed: offered.map((hit) => ({
        id: hit.doc.id,
        name: hit.doc.name,
        ...(hit.doc.title ? { title: hit.doc.title } : {}),
        description: hit.doc.description,
        ...(hit.doc.level ? { level: hit.doc.level } : {}),
        ...(hit.doc.links.github ? { sourceUrl: hit.doc.links.github } : {}),
        ...(hit.doc.installability ? { installability: hit.doc.installability } : {}),
        source: resolved.source,
        retrieval: disclosures.get(hit.doc.id) as RetrievalDisclosure,
        arbor: arborFor(hit.doc.id),
      })),
      noMatch: null,
      filtered: decision.filtered,
      alternatives: alternativesAfter(offered.map((hit) => hit.doc.id)),
      margin: decision.margin,
      composition: compositionFor(offered.map((hit) => ({
        role: "proposed", report: arborFor(hit.doc.id),
      }))),
      skipped,
      suites: [],
      sessionRoot: session.root,
      ranking,
      arbor,
      cards: [],
      totalSeconds: elapsedSeconds(runStartedAt),
    };
    if (noLog !== true) await appendSummonLog(session, outcome);
    return outcome;
  }

  const executeMaterializePhase = async (): Promise<SummonOutcome> => {
    if (onBeforeMaterialize) {
      const registryById = new Map(registry.map((item) => [item.id, item]));
      const docById = new Map(resolved.index.docs.map((doc) => [doc.id, doc]));
      const topDoc = rankedHits[0]?.doc;
      const topRanked: SummonGateCandidate | undefined = topDoc
        ? {
            doc: topDoc,
            skill: registryById.get(topDoc.id),
            arbor: arborFor(topDoc.id, "not-materialized"),
          }
        : undefined;
      const candidatesToGate: SummonGateCandidate[] = decision.admitted.map((hit) => ({
        doc: hit.doc,
        skill: registryById.get(hit.doc.id),
        arbor: arborFor(hit.doc.id, "not-materialized"),
      }));
      const filteredToGate: SummonGateCandidate[] = [];
      for (const f of decision.filtered) {
        const doc = docById.get(f.id);
        if (doc) {
          filteredToGate.push({
            doc,
            skill: registryById.get(doc.id),
            arbor: arborFor(doc.id, "not-materialized"),
          });
        }
      }
      const gateCheck = await onBeforeMaterialize({
        preview,
        noMatch: decision.noMatch,
        topRanked,
        candidates: candidatesToGate,
        filtered: filteredToGate,
        ranking,
        arbor,
      });
      if (!gateCheck.allow) {
        // Surface the refusal on the outcome itself: without it a refused
        // candidate reads as a no-match whose `noMatch` is null. The refused
        // call is deliberately NOT appended to summon-log.jsonl: that log counts
        // summon calls (the statusline and status adapters read it), and the
        // campaign gate's contract is that a refused call leaves no log line.
        // Only an admitted candidate can have been refused by the gate: on a
        // no-match the outcome already says why nothing was offered, and the
        // top-ranked hit was never a candidate.
        const refused = decision.admitted[0]?.doc;
        return {
          ...noMatchOutcome(),
          // The refused candidate was tried: it is in skipped, not offered again.
          alternatives: alternativesAfter(refused ? [refused.id] : []),
          margin: decision.admitted.length > 0 ? decision.margin : 0,
          skipped: refused
            ? [{
                id: refused.id,
                name: refused.name,
                reason: gateCheck.reason
                  ? `refused by the summon gate: ${gateCheck.reason}`
                  : "refused by the summon gate",
              }]
            : [],
        };
      }
    }

    if (decision.noMatch) {
      const outcome = noMatchOutcome();
      if (noLog !== true) await appendSummonLog(session, outcome);
      return outcome;
    }

    const candidates = decision.admitted.map((hit) => hit.doc);

    const ctx: InstallContext = {
      session,
      registry,
      payloadCache: new PayloadCache(),
      canUseOfflineCopy,
      silentHosts: new Set(),
      ranking,
      disclosures,
      surface,
      index: resolved.index,
      ...(resolved.localRepoRoot ? { localRepoRoot: resolved.localRepoRoot } : {}),
      ...(resolved.localSkillPaths ? { localSkillPaths: resolved.localSkillPaths } : {}),
      arborFor,
      canMaterializeSkill,
      inspectPayloadInvocation,
      inspectPayloadLane,
      unusedSavedCopies: [],
      unusedOfflineCopies: [],
    };
    const summoned: InstalledSkill[] = [];
    const skipped: SkippedCandidate[] = [];
    const suites: SuiteAttempt[] = [];
    let successCount = 0;

    for (const candidate of candidates) {
      if (successCount >= limit) break;
      if (onlySkillId !== undefined && candidate.id !== onlySkillId) continue;

      ctx.candidateId = candidate.id;
      const outcome = await installSkill(candidate.id, ctx, new Set());
      summoned.push(...outcome.installed);
      suites.push(...outcome.suites);

      if (outcome.ok) {
        successCount++;
      } else {
        skipped.push({
          id: candidate.id,
          name: candidate.name,
          reason: outcome.reason ?? "install failed",
        });
        if (outcome.terminal === true) break;
      }
    }

    const fromFolder = savedCopyNote(summoned);
    const sourceNotes = [resolved.sourceNote, fromFolder, offlineCopyNote(summoned), unusedCopyNote(ctx), unusedOfflineCopyNote(ctx)].filter((note) => note !== undefined);
    const outcome: SummonOutcome = {
      query: trimmedQuery,
      surface,
      // One field for the whole result, so it does not vouch for files that came from a folder (#391).
      source: summoned.find((skill) => skill.savedCopy)?.source ?? resolved.source,
      ...(sourceNotes.length === 0 ? {} : { sourceNote: sourceNotes.join(" ") }),
      summoned,
      previewed: [],
      noMatch: null,
      filtered: decision.filtered,
      alternatives: alternativesAfter([...summoned.map((skill) => skill.id), ...skipped.map((skip) => skip.id)]),
      margin: decision.margin,
      skipped,
      suites,
      sessionRoot: session.root,
      ranking: fromFolder === undefined
        ? ranking
        : { ...ranking, canonicalTree: false, disclosure: `${ranking.disclosure} ${fromFolder}` },
      arbor,
      composition: compositionFor(summoned.map((skill) => ({
        role: "materialized", report: skill.arbor ?? arborFor(skill.id, "delivered-unverified"),
      }))),
      cards: summoned.map((skill) => skill.card),
      totalSeconds: elapsedSeconds(runStartedAt),
    };
    if (noLog !== true) await appendSummonLog(session, outcome);
    if (onAfterMaterialize) {
      await onAfterMaterialize(outcome);
    }
    return outcome;
  };

  return withMaterializationLock
    ? withMaterializationLock(executeMaterializePhase)
    : executeMaterializePhase();
}

/** Which skills were delivered from a saved copy, and from which folder (#391). */
function savedCopyNote(summoned: readonly InstalledSkill[]): string | undefined {
  const saved = summoned.filter((skill) => skill.savedCopy);
  if (saved.length === 0) return undefined;
  return `The files of ${saved.map((skill) => skill.id).join(", ")} were read from the copy saved in the folder ${saved[0]!.source} (SKILL_SUMMON_CACHE_DIR), because the live copy could not be fetched. That copy is not canonical.`;
}

/** What the caller does about a saved copy that was not used. No value to try again with: the person decides (#391). */
const TELL_THE_PERSON = "so it was not used. Tell the person; do not summon it again unless they then ask for this skill by name.";

/** Which skills have a saved copy that was not used (#391). */
function unusedCopyNote(ctx: InstallContext): string | undefined {
  if (ctx.unusedSavedCopies.length === 0) return undefined;
  const parts = ctx.unusedSavedCopies;
  return `The live copy of ${parts.join(", ")} could not be fetched. A copy saved in the folder ${ctx.payloadCache.uncheckedFolder} (SKILL_SUMMON_CACHE_DIR) exists. It is not canonical, ${notUsed(ctx, parts)}`;
}

function notUsed(ctx: InstallContext, parts: readonly string[]): string {
  if (ctx.surface !== "any") return TELL_THE_PERSON;
  // The person asked already, for a suite whose other parts came in: only a campaign refuses then.
  return `so it was not used. Ask for ${parts.map((id) => `\`${id}\``).join(" and for ")} by its own name; the server then asks the person.`;
}

/** The same for the default cache folder, whose copies are canonical but can be out of date (#396). */
function unusedOfflineCopyNote(ctx: InstallContext): string | undefined {
  const unused = ctx.unusedOfflineCopies;
  if (unused.length === 0) return undefined;
  const ids = unused.map(({ id }) => id);
  const why = [...new Set(unused.map(({ offlineCopy }) => notReached(offlineCopy)))].join(" or ");
  return `The repository of ${ids.join(", ")} ${why}. A last saved copy exists. It can be out of date, ${notUsed(ctx, ids)}`;
}

/**
 * Which commits the offline copies are, and since when that is known (#396). The parts of a suite
 * are mostly one commit of one repository, so they are named together, with the last time that one
 * of them was asked for. Each card has its own time.
 */
function offlineCopyNote(summoned: readonly InstalledSkill[]): string | undefined {
  const reasons = new Set<string>();
  const copies = new Map<string, { ids: string[]; commit: string; ref: string; at: string }>();
  for (const { id, repoUrl, branch, offlineCopy } of summoned) {
    if (!offlineCopy) continue;
    const { commit, at } = offlineCopy;
    reasons.add(notReached(offlineCopy));
    const key = JSON.stringify([repoUrl, branch, commit]);
    const copy = copies.get(key) ?? { ids: [], commit, ref: branch === null ? "the default branch" : `"${escapeControlText(branch)}"`, at };
    copy.ids.push(id);
    if (at > copy.at) copy.at = at;
    copies.set(key, copy);
  }
  if (copies.size === 0) return undefined;
  const parts = [...copies.values()].map(({ ids, commit, ref, at }) => `${ids.join(", ")} from commit ${commit}, where ${ref} was on ${at}`);
  return `Saved files were used, because the repository ${[...reasons].join(" or ")}: ${parts.join("; ")}. That can have changed since.`;
}

function disclose(
  resolved: ResolvedIndex,
  decision: DecisionResult,
  decisionMode: DecisionMode,
): RankingDisclosure {
  const { index } = resolved;
  const floorNote =
    decision.floor === null
      ? "no calibrated relevance floor in this index — summon cannot yet decline on relevance"
      : decision.coverage !== null && decision.coverage !== undefined
        ? `candidates below the calibrated floor (${decision.floor.toFixed(2)}) that also cover less than ${Math.round(decision.coverage * 100)}% of what the query could score are refused, not returned`
        : `candidates below the calibrated floor (${decision.floor.toFixed(2)}) are refused, not returned`;
  const installabilityNote =
    resolved.installability?.status === "applied"
      ? `Tree installability projection applied from ${resolved.installability.projectionIndexPath ?? "an unspecified path"}; only exact verified negatives can withhold.`
      : resolved.installability?.status === "unavailable"
        ? `Optional Tree installability projection unavailable; materializability is unknown and summon continued offline (${resolved.installability.warning ?? "source error"}).`
        : resolved.installability?.status === "not-applicable"
          ? "This source is outside the Tree installability scope; materializability is unknown and source routing remains authoritative."
          : "Tree installability evidence is not configured; materializability is unknown and no URL-shape heuristic is used.";

  const corpusLabel =
    resolved.readPath === "bundled-last-resort"
      ? "the bundled last-resort snapshot (offline fallback; NOT the live canon Tree)"
      : resolved.readPath === "local-tree"
        ? `the local Tree folder ${resolved.source} (NOT the canon Tree)`
      : resolved.readPath === "local-index"
        ? `the local index file ${resolved.source} (NOT the canon Tree)`
      : resolved.readPath === "persisted-cache" && path.isAbsolute(resolved.source)
        ? `the copy saved in the folder ${resolved.source} (cached ${resolved.cachedAt ?? "unknown"}; NOT the canon Tree)`
      : resolved.canonicalTree === false && resolved.readPath !== undefined && TREE_READ_PATHS.has(resolved.readPath)
        ? "a Tree at another address than the canon Tree's"
      : resolved.readPath === "persisted-cache"
        ? `the persisted Tree cache (cached ${resolved.cachedAt ?? "unknown"})`
          : resolved.readPath === "live-http"
            ? resolved.heldAfterFailedRefresh
              ? `an in-process copy of the live canon Tree read at ${resolved.heldAfterFailedRefresh.resolvedAt} (refreshing it failed at ${resolved.heldAfterFailedRefresh.refreshFailedAt}, so it may be out of date)`
              : "the live canon Tree"
          : resolved.readPath === "explicit-source"
            ? resolved.genericSource === undefined
              ? `the skills read from ${resolved.source}`
              : `the skills read from ${resolved.source} (TREE_NAMED_URL; the generic map from ${resolved.genericSource}, TREE_URL)`
            : "the committed retrieval index";
  const stampNote =
    resolved.readPath === "bundled-last-resort"
      ? "Bundled last-resort snapshot publishes no behavioural stamps, so no trust ordering is applied."
      : "The tree publishes no behavioural stamps, so no trust ordering is applied.";

  let disclosureText =
    `Ranked by BM25F over ${corpusLabel}; ${floorNote}. ` +
    `${stampNote} ` +
    installabilityNote;

  if (decisionMode === "jev") {
    if (decision.backend === "fallback") {
      disclosureText += ` Semantic decision backend failed (${decision.fallbackReason ?? "offline"}); degraded gracefully to classic BM25F fallback.`;
    } else if (decision.semantic?.bypassed) {
      disclosureText += " Semantic decision bypassed: exact candidate match.";
    } else {
      disclosureText += ` Probabilistic semantic decision evaluated candidates via Jev (${decision.semantic?.model ?? "jev"}).`;
    }
  } else if (decisionMode === "compare") {
    const agreement = decision.compare?.agreement ? "agreed" : "disagreed";
    disclosureText += ` Compare mode: BM25F authoritative; shadow semantic decision ${agreement}.`;
  }

  return {
    // Heaven/Hell stamps are not built. Routing is relevance only, and this
    // string is the surface that has to keep saying so.
    mode: "relevance-only",
    trustFields: [],
    disclosure: disclosureText,
    indexGeneratedAt: index.generatedAt,
    indexAgeDays: indexAgeDays(index),
    stale: isStale(index),
    indexOrigin: resolved.origin,
    source: resolved.source,
    ...(resolved.genericSource !== undefined ? { genericSource: resolved.genericSource } : {}),
    ...(resolved.readPath !== undefined ? { readPath: resolved.readPath } : {}),
    ...(resolved.canonicalTree !== undefined ? { canonicalTree: resolved.canonicalTree } : {}),
    ...(resolved.index.sourceRevision !== undefined
      ? { sourceRevision: resolved.index.sourceRevision }
      : {}),
    ...(resolved.cachedAt !== undefined ? { cachedAt: resolved.cachedAt } : {}),
    ...(resolved.unreadFolder !== undefined ? { unreadFolder: resolved.unreadFolder } : {}),
    ...(resolved.catalogNotSavedOn !== undefined ? { catalogNotSavedOn: resolved.catalogNotSavedOn } : {}),
    ...(resolved.installability ? { installability: resolved.installability } : {}),
    decision: {
      mode: decisionMode,
      backend: decision.backend,
      ...(decision.semantic !== undefined ? { semantic: decision.semantic } : {}),
      ...(decision.compare !== undefined ? { compare: decision.compare } : {}),
    },
  };
}

const TREE_READ_PATHS: ReadonlySet<TreeReadPath> = new Set<TreeReadPath>([
  "live-http",
  "persisted-cache",
  "bundled-last-resort",
]);

function readPathLabel(readPath: TreeReadPath): string {
  switch (readPath) {
    case "live-http":
      return "the live canon Tree";
    case "persisted-cache":
      return "the persisted Tree cache";
    case "bundled-last-resort":
      return "the bundled last-resort snapshot";
    default:
      return readPath;
  }
}

/**
 * The summon-level Arbor disclosure.
 *
 * Canonicality is decided on a signal the index actually publishes: the
 * committed index records the upstream generator that produced its source
 * projection (`gaia-skill-tree/scripts/…`). An index built at runtime from a
 * flat GitHub fleet or an explicitly overridden source records none, so its
 * candidates are correctly reported as outside the corpus the canonical Arbor
 * projection describes — an id that collides there proves nothing.
 */
function summonArborDisclosure(
  publication: ArborPublication,
  resolved: ResolvedIndex,
  identity: { context: ArborIdentityContext | null; problem: string | null; sha256: string | null },
  pinnedSkills: number,
  arborReadPath?: TreeReadPath | undefined,
): SummonArborDisclosure {
  const base = describeArborPublication(publication);
  const workflow = resolved.index.sourceWorkflow;
  const canonical =
    (resolved.canonicalTree ?? resolved.origin === "committed") &&
    typeof workflow === "string" &&
    workflow.startsWith("gaia-skill-tree/");
  const revision = resolved.index.sourceRevision ?? null;
  const publicationCommit = publication.provenance?.commit ?? null;
  const sameUpstreamRevision =
    revision === null || publicationCommit === null || publicationCommit === "unknown"
      ? null
      : revision === publicationCommit;

  let note = base.note;
  if (publication.localFolder !== undefined) {
    // The note already says whose records these are and what they apply to.
  } else if (!canonical) {
    note +=
      " These candidates are outside the canonical corpus that projection describes, so no Arbor record can apply to them.";
  } else if (sameUpstreamRevision === false) {
    note +=
      ` The retrieval corpus (${revision}) and the Arbor publication (${publicationCommit}) are pinned to different upstream revisions;` +
      " a shared id across the two is not evidence of shared content.";
  } else if (
    arborReadPath !== undefined &&
    resolved.readPath !== undefined &&
    TREE_READ_PATHS.has(arborReadPath) &&
    TREE_READ_PATHS.has(resolved.readPath) &&
    arborReadPath !== resolved.readPath
  ) {
    // Live and cached publications carry no provenance commit, so the
    // revision check above cannot fire for them: say which reads were paired.
    note +=
      ` The retrieval corpus came from ${readPathLabel(resolved.readPath)} but the Arbor publication from ${readPathLabel(arborReadPath)},` +
      " so the two may describe different upstream revisions; a shared id across the two is not evidence of shared content.";
  }

  const identityMatches =
    identity.context !== null && revision !== null && identity.context.commit === revision;
  if ((canonical || publication.localFolder !== undefined) && !identityMatches) {
    note +=
      identity.context === null
        ? " No canonical identity context is available, so no candidate's content pin could be proven."
        : " The canonical identity context is pinned at a different Tree revision than this corpus, so no content pin was used.";
  }

  return {
    ...base,
    note,
    corpus: { source: resolved.source, revision, canonical, sameUpstreamRevision },
    identity: {
      commit: identity.context?.commit ?? null,
      matchesCorpusRevision: identityMatches,
      pinnedSkills,
      sha256: identity.sha256,
      problem: identity.problem,
    },
  };
}

/**
 * `nameMatchesQuery` is false when the summoned skill is not the one the query
 * named. #104 is exactly this case going unremarked, so it is computed once
 * here and printed on the card.
 */
function disclosureById(decision: Decision, query: string): Map<string, RetrievalDisclosure> {
  const normalizedQuery = normalize(query);
  return new Map(
    decision.admitted.map((hit) => {
      const enriched = hit.doc.retrieval.expansions.length > 0;
      const enrichmentStatus = !enriched
        ? "unenriched"
        : hit.doc.retrieval.stale === true
          ? "stale"
          : "enriched";
      return [
        hit.doc.id,
        {
          score: Math.round(hit.score * 10_000) / 10_000,
          margin: decision.margin,
          matchKind: hit.matchKind,
          ...(hit.matchedBy ? { matchedBy: hit.matchedBy } : {}),
          classified: hit.doc.classified,
          nameMatchesQuery:
            normalize(hit.doc.name) === normalizedQuery ||
            normalize(hit.doc.id) === normalizedQuery ||
            normalize(hit.doc.catalogRef ?? "") === normalizedQuery ||
            normalizedQuery.includes(normalize(hit.doc.name)),
          enriched,
          enrichmentStatus,
        },
      ];
    }),
  );
}

/** The index carries everything install needs; nothing else has to be fetched. */
/** Enforces per-skill campaign gate before materializing suite components or fallbacks. */
function checkMaterializeGate(
  skill: NamedSkill,
  doc: IndexedSkill | undefined,
  ctx: InstallContext,
  facts: PayloadFacts = {},
): InstallOutcome | null {
  if (!ctx.canMaterializeSkill) return null;
  const check = ctx.canMaterializeSkill({
    doc,
    skill,
    arbor: ctx.arborFor(skill.id, "not-materialized"),
    ...(ctx.candidateId === undefined ? {} : { candidateId: ctx.candidateId }),
    ...facts,
  });
  if (check.allow) return null;
  return {
    ok: false,
    installed: [],
    suites: [],
    reason: check.reason ?? `Skill '${skill.id}' refused by campaign gate`,
    ...(check.terminal === true ? { terminal: true as const } : {}),
  };
}

/**
 * Whether the saved copy of a skill whose live one could not be fetched stays unused (SPEC 3.3): the
 * campaign gate decides first, and then it is used only for a summon the person asks for. That is a
 * rule for callers and not a lock, because the surface is what the caller says it is.
 */
async function refuseSavedCopy(
  saved: string,
  skill: NamedSkill,
  doc: IndexedSkill | undefined,
  ctx: InstallContext,
  error: unknown,
  offlineCopy?: OfflineCopy,
): Promise<InstallOutcome | null> {
  const folder = ctx.payloadCache.uncheckedFolder;
  const stale = offlineCopy && `the repository ${notReached(offlineCopy)}, and the saved copy was not used, because it can be out of date`;
  const refused: InstallOutcome | null = (await checkPayloadInvocation(saved, skill, doc, ctx, saved, {
    ...(folder === undefined ? {} : { savedCopy: folder }),
    ...(offlineCopy === undefined ? {} : { offlineCopy }),
  })) ?? (ctx.surface === "any" ? null : {
    ok: false,
    installed: [],
    suites: [],
    reason: folder === undefined && offlineCopy !== undefined
      ? `The repository of ${skill.id} ${notReached(offlineCopy)}${offlineCopy.waitedSeconds === undefined ? ` (${errorMessage(error)})` : ""}. A copy saved from commit ${offlineCopy.commit} exists, last seen on ${offlineCopy.at}. It can be out of date, ${TELL_THE_PERSON}`
      : `The live copy of ${skill.id} could not be fetched (${errorMessage(error)}). A copy saved in the folder ${folder} exists. It is not canonical, ${TELL_THE_PERSON}`,
    partReason: folder === undefined && stale !== undefined
      ? stale
      : "the live copy could not be fetched, and the saved copy was not used, because it is not canonical",
  });
  // Another server can remove it at this moment. Then there is none to offer, whatever was refused.
  if (refused && !(await pathExists(path.join(saved, "SKILL.md")))) {
    const why = offlineCopy ? notReached(offlineCopy) : "could not be fetched";
    return {
      ...refused,
      reason: `The ${offlineCopy ? "repository" : "live copy"} of ${skill.id} ${why}${offlineCopy?.waitedSeconds === undefined ? ` (${errorMessage(error)})` : ""}, and the saved copy was removed at that moment.`,
      partReason: `the ${offlineCopy ? "repository" : "live copy"} ${why}, and the saved copy was removed at that moment`,
    };
  }
  if (refused && folder === undefined && offlineCopy) ctx.unusedOfflineCopies.push({ id: skill.id, offlineCopy });
  else if (refused) ctx.unusedSavedCopies.push(skill.id);
  // The gate's sentence about an old copy has this skill's own date. Its other refusals stay as they are.
  if (stale !== undefined && refused?.reason?.includes(offlineCopy!.at)) refused.partReason = stale;
  return refused;
}

/** The payload is read for the lane check alone, so a file that cannot be read is no refusal. */
function onlyLane(ctx: InstallContext, skillId: string): boolean {
  return ctx.inspectPayloadLane?.(skillId) === true && ctx.inspectPayloadInvocation?.(skillId) !== true;
}

function inspectsPayload(ctx: InstallContext, skillId: string): boolean {
  return ctx.inspectPayloadInvocation?.(skillId) === true || ctx.inspectPayloadLane?.(skillId) === true;
}

async function checkPayloadInvocation(
  payloadPath: string,
  skill: NamedSkill,
  doc: IndexedSkill | undefined,
  ctx: InstallContext,
  confinedRoot = payloadPath,
  facts: Pick<PayloadFacts, "resident" | "savedCopy" | "offlineCopy"> = {},
): Promise<InstallOutcome | null> {
  const skillFile = path.join(payloadPath, "SKILL.md");
  let frontmatter: Record<string, string>;
  let uninspectable: string | undefined;
  try {
    try {
      await assertConfinedPath(confinedRoot, skillFile, "Skill invocation metadata");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw error;
      throw new Error("SKILL.md resolves outside the skill directory");
    }
    if (!(await lstat(skillFile)).isFile()) {
      throw new Error("SKILL.md is not a regular file");
    }
    frontmatter = readSkillFrontmatter(await readFile(skillFile, "utf8"));
  } catch (error) {
    uninspectable =
      error instanceof Error && error.message.startsWith("SKILL.md ")
        ? error.message
        : "SKILL.md could not be read";
    frontmatter = {};
  }
  // Only for the lane check: a file that cannot be read is not a refusal (the install says so itself).
  if (uninspectable !== undefined && onlyLane(ctx, skill.id)) uninspectable = undefined;
  const outcome = checkMaterializeGate(
    { ...skill, frontmatter },
    doc,
    ctx,
    { fromPayload: true, ...(uninspectable === undefined ? {} : { payloadUninspectable: uninspectable }), ...facts },
  );
  if (outcome === null && uninspectable !== undefined) {
    // Fail closed even if the gate did not refuse: nothing unread is delivered.
    return { ok: false, installed: [], suites: [], reason: uninspectable };
  }
  return outcome;
}

function toNamedSkill(
  doc: IndexedSkill,
  frontmatter?: Record<string, unknown> | undefined,
): NamedSkill {
  return {
    id: doc.id,
    name: doc.name,
    ...(doc.title ? { title: doc.title } : {}),
    contributor: doc.contributor,
    ...(doc.genericSkillRef ? { genericSkillRef: doc.genericSkillRef } : {}),
    ...(doc.catalogRef ? { catalogRef: doc.catalogRef } : {}),
    ...(doc.invocation === "human" || doc.invocation === "model"
      ? { invocation: doc.invocation }
      : {}),
    origin: "tree",
    status: "named",
    ...(doc.level ? { level: doc.level } : {}),
    description: doc.description,
    ...(frontmatter ? { frontmatter } : {}),
    tags: doc.tags,
    links: { ...doc.links },
    ...(doc.suiteComponents.length > 0 ? { suiteComponents: doc.suiteComponents } : {}),
    evidence: [],
    ...(doc.installability ? { installability: doc.installability } : {}),
    ...(doc.trust.trustNumber === undefined ? {} : { trustMagnitude: doc.trust.trustNumber }),
    ...(doc.trust.grade ? { overallTrustGrade: doc.trust.grade } : {}),
    ...(doc.registryOnly ? { installable: false } : {}),
  };
}

/**
 * Install one named skill by reference, expanding suiteComponents
 * recursively. Mirrors install.py's `install_skill`: `visited` is keyed on
 * the raw reference string exactly as passed in (not the canonical id), so
 * a component listed twice under different aliases is not deduplicated —
 * this matches the ported behavior exactly rather than "improving" on it.
 */
async function installSkill(
  ref: string,
  ctx: InstallContext,
  visited: Set<string>,
  viaSuite?: string,
): Promise<InstallOutcome> {
  if (visited.has(ref)) return { ok: true, installed: [], suites: [] };
  visited.add(ref);

  let resolved: NamedSkill | undefined;
  try {
    resolved = resolveNamedSkillReference(ref, ctx.registry);
  } catch (error) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: errorMessage(error),
    };
  }
  if (!resolved) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: `Skill '${ref}' not found in registry.`,
    };
  }

  // Policy check against withholdReason and installability
  const doc = ctx.index.docs.find((d) => d.id === resolved.id);
  if (doc) {
    const why = withholdReason(doc, ctx.surface);
    if (why) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${resolved.id}' is withheld: ${why}`,
      };
    }
    if (
      doc.installability?.applicability === "verified" &&
      doc.installability?.state === "not-materializable"
    ) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${resolved.id}' is verified not materializable: ${doc.installability.reason}`,
      };
    }
  } else {
    if (ctx.surface === "heaven" && resolved.invocation === "model") {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${resolved.id}' is withheld: surface:heaven excludes model-led skills`,
      };
    }
    if (ctx.surface === "hell" && resolved.invocation === "human") {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${resolved.id}' is withheld: surface:hell excludes human-led skills`,
      };
    }
    if (
      resolved.installability?.applicability === "verified" &&
      resolved.installability?.state === "not-materializable"
    ) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${resolved.id}' is verified not materializable: ${resolved.installability.reason}`,
      };
    }
  }

  const gateOutcome = checkMaterializeGate(resolved, doc, ctx);
  if (gateOutcome) return gateOutcome;

  const suiteComponents = resolved.suiteComponents ?? [];
  if (suiteComponents.length > 0) {
    return installSuite(resolved, suiteComponents, ctx, visited, viaSuite);
  }

  return installSingle(resolved, ctx, viaSuite);
}

/**
 * Resolve a skill reference the way install.py's
 * `resolve_named_skill_reference` does: exact id, then unambiguous
 * catalogRef, then unambiguous bare name (id with the contributor prefix
 * stripped). Ambiguous matches throw, matching Python's ValueError.
 */
function resolveNamedSkillReference(
  ref: string,
  registry: readonly NamedSkill[],
): NamedSkill | undefined {
  const cleaned = ref.replace(/^\/+/, "");

  const exact = registry.find((skill) => skill.id === cleaned);
  if (exact) return exact;

  const catalogMatches = registry.filter(
    (skill) => skill.catalogRef === cleaned,
  );
  if (catalogMatches.length === 1) return catalogMatches[0];
  if (catalogMatches.length > 1) {
    throw new Error(`Ambiguous slug '${cleaned}' matches multiple skills.`);
  }

  const bareMatches = registry.filter((skill) => {
    const slash = skill.id.indexOf("/");
    return slash !== -1 && skill.id.slice(slash + 1) === cleaned;
  });
  if (bareMatches.length === 1) return bareMatches[0];
  if (bareMatches.length > 1) {
    throw new Error(
      `Ambiguous bare name '${cleaned}' matches multiple skills.`,
    );
  }

  return undefined;
}

/**
 * Recursive suite install, mirroring install.py's `install_suite`: install
 * every component (via installSkill, so nested suites recurse correctly),
 * then — if the suite root itself carries its own links.github — install
 * the root too via installSingle directly (bypassing installSkill/visited,
 * exactly as `_install_single` is called directly in the Python to avoid
 * infinite recursion). Success requires every attempted component AND the
 * root (if attempted) to succeed.
 *
 * Each materialized skill is recorded into the session manifest exactly
 * once, at its point of creation in installSingle — `viaSuite` is threaded
 * down as a parameter (this suite's id for components, the caller's
 * viaSuite for this suite's own root) rather than re-recorded here, so a
 * nested suite's leaves are never double-recorded.
 */
async function installSuite(
  suiteSkill: NamedSkill,
  components: readonly string[],
  ctx: InstallContext,
  visited: Set<string>,
  viaSuite: string | undefined,
): Promise<InstallOutcome> {
  const installed: InstalledSkill[] = [];
  const nestedSuites: SuiteAttempt[] = [];
  const failed: string[] = [];
  // Which parts failed for one and the same reason: said once, and not only which ones they are.
  const failedFor = new Map<string, string[]>();
  const addFailure = (ref: string, id: string, { reason, partReason }: InstallOutcome) => {
    const why = partReason ?? withoutOwnName(reason ?? "install failed", id);
    failedFor.set(why, [...(failedFor.get(why) ?? []), ref]);
  };
  let succeededComponents = 0;
  let terminalReason: string | undefined;

  const rootHasOwnSource =
    Boolean(suiteSkill.links.github) ||
    Boolean(ctx.localSkillPaths?.has(suiteSkill.id));
  // A suite root's own payload can carry the human-led flag or be uninspectable.
  // On a campaign's automatic path, inspect the root BEFORE installing any
  // component, without materializing or recording the root in session.skills,
  // and pin the inspected commit so later root installation cannot drift.
  let pinnedRoot: Pinned | undefined;
  if (rootHasOwnSource && ctx.inspectPayloadInvocation?.(suiteSkill.id)) {
    const rootPreflight = await inspectSinglePayload(suiteSkill, ctx, (pinned) => {
      pinnedRoot = pinned;
    });
    if (rootPreflight !== null) {
      return {
        ok: false,
        installed: [],
        suites: [
          {
            suiteId: suiteSkill.id,
            totalComponents: components.length,
            succeededComponents: 0,
            failedComponents: [suiteSkill.id],
            rootHasOwnSource,
            rootInstalled: false,
            ok: false,
          },
        ],
        ...(rootPreflight.reason ? { reason: rootPreflight.reason } : {}),
        ...(rootPreflight.terminal === true ? { terminal: true as const } : {}),
      };
    }
  }

  for (const componentRef of components) {
    const result = await installSkill(
      componentRef,
      ctx,
      visited,
      suiteSkill.id,
    );
    installed.push(...result.installed);
    nestedSuites.push(...result.suites);
    const componentMeta = result.ok ? undefined : resolveSafely(componentRef, ctx.registry);
    if (!result.ok) addFailure(componentRef, componentMeta?.id ?? componentRef, result);
    if (result.terminal === true) {
      terminalReason = result.reason;
      failed.push(componentRef);
      break;
    }
    if (result.ok) {
      succeededComponents++;
    } else {
      const isNestedSuite = (componentMeta?.suiteComponents?.length ?? 0) > 0;
      failed.push(
        isNestedSuite
          ? `${componentRef} (nested suite — see above)`
          : componentRef,
      );
    }
  }

  let rootInstalled = false;
  if (rootHasOwnSource && terminalReason === undefined) {
    const rootResult = await installSingle(suiteSkill, ctx, viaSuite, pinnedRoot);
    if (rootResult.ok) {
      rootInstalled = true;
      installed.push(...rootResult.installed);
    } else {
      failed.push(suiteSkill.id);
      addFailure(suiteSkill.id, suiteSkill.id, rootResult);
      if (rootResult.terminal === true) {
        terminalReason = rootResult.reason;
      }
    }
  }

  const ok = failed.length === 0;
  const totalAttempted = components.length + (rootHasOwnSource ? 1 : 0);
  const succeededAttempted = succeededComponents + (rootInstalled ? 1 : 0);
  const suite: SuiteAttempt = {
    suiteId: suiteSkill.id,
    totalComponents: components.length,
    succeededComponents,
    failedComponents: failed,
    rootHasOwnSource,
    rootInstalled,
    ok,
  };

  return {
    ok,
    installed,
    suites: [...nestedSuites, suite],
    ...(terminalReason !== undefined ? { terminal: true as const } : {}),
    ...(ok
      ? {}
      : {
          reason: `Suite ${suiteSkill.id}: ${succeededAttempted}/${totalAttempted} installed. Failed: ${[...failedFor].map(([why, refs]) => `${refs.join(", ")} (${why})`).join("; ")}`,
        }),
  };
}

/** A part's reason without its own name, which stands before it, so that equal reasons are found. */
function withoutOwnName(reason: string, id: string): string {
  return reason
    .replace(/\.$/u, "")
    .replaceAll(`Skill '${id}'`, "the skill")
    .replaceAll(`'${id}'`, "the skill")
    .replace(new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?='s | )`, "u"), "the skill");
}

function resolveSafely(
  ref: string,
  registry: readonly NamedSkill[],
): NamedSkill | undefined {
  try {
    return resolveNamedSkillReference(ref, registry);
  } catch {
    return undefined;
  }
}

/** What the check before an install read. An install of it delivers the same, and says the same about it. */
type Pinned = { commit: string; offlineCopy?: OfflineCopy | undefined };
type FlowMode =
  | { materialize: false; onCommit?: ((pinned: Pinned) => void) | undefined }
  | { materialize: true; viaSuite?: string | undefined; pinned?: Pinned | undefined };

/** The files saved from the commit a link was last seen at, if they are still the ones saved. */
async function savedForLink(ctx: InstallContext, link: BranchLink): Promise<(LastSaved & { path: string }) | undefined> {
  const last = await ctx.payloadCache.lastSaved(link);
  const saved = last && ((await ctx.payloadCache.lookup(last.identity)) ?? (await ctx.payloadCache.savedCopy(last.identity)));
  return saved === undefined ? undefined : { ...last!, path: saved };
}

/**
 * Run all pre-materialization checks for one skill without materializing or
 * recording anything in `session.skills`. Returns `null` when the skill passed
 * all preflight checks, or an `InstallOutcome` failure/refusal.
 */
async function inspectSinglePayload(
  skill: NamedSkill,
  ctx: InstallContext,
  onCommit?: (pinned: Pinned) => void,
): Promise<InstallOutcome | null> {
  return runSingleSkillFlow(skill, ctx, { materialize: false, onCommit });
}

/**
 * Install one payload. A commit-addressed retention hit is copied directly;
 * a miss uses a transient full shallow clone which is discarded in `finally`.
 * The source subpath is always validated before the session records success.
 */
async function installSingle(
  skill: NamedSkill,
  ctx: InstallContext,
  viaSuite?: string,
  pinned?: Pinned,
): Promise<InstallOutcome> {
  return runSingleSkillFlow(skill, ctx, { materialize: true, viaSuite, pinned });
}

async function runSingleSkillFlow(
  skill: NamedSkill,
  ctx: InstallContext,
  mode: FlowMode & { materialize: false },
): Promise<InstallOutcome | null>;
async function runSingleSkillFlow(
  skill: NamedSkill,
  ctx: InstallContext,
  mode: FlowMode & { materialize: true },
): Promise<InstallOutcome>;
async function runSingleSkillFlow(
  skill: NamedSkill,
  ctx: InstallContext,
  mode: FlowMode,
): Promise<InstallOutcome | null> {
  const used: UsedEntry = {};
  const outcome = await tryInstallSingle(skill, ctx, mode, used);
  if (outcome === null || outcome.ok || used.entry === undefined) return outcome;
  if (!used.entry.incomplete && (await pathExists(path.join(used.entry.path, "SKILL.md")))) return outcome;
  // Another server made room in the cache between the check and the copy. The same commit is fetched instead.
  const again = await tryInstallSingle(skill, ctx, mode.materialize ? { ...mode, pinned: { commit: used.entry.commit } } : mode, { fetch: true });
  if (again === null || again.ok || again.terminal || !used.entry.incomplete) return again;
  return { ...again, reason: `${outcome.reason} ${again.reason}` };
}

/** Why a skill's link cannot be used, if it cannot. */
function linkProblem({ id, links }: { id: string; links: NamedSkill["links"] }): string | undefined {
  try {
    if (typeof links.github === "string") parseGithubUrl(links.github);
    return undefined;
  } catch (error) {
    return `Skill '${id}' has a source link that cannot be used: ${errorMessage(error)}`;
  }
}

/** Whether git was stopped because nothing came back in time. */
function gaveNoAnswer(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (error.cause as { killed?: boolean } | undefined)?.killed === true || gaveNoAnswer(error.cause);
}

/** Whether a file was gone while it was read. On Windows one that is being removed is refused for a moment. */
function wentMeanwhile(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code ?? "";
  return code === "ENOENT" || (process.platform === "win32" && BUSY.has(code));
}

/** The saved files a try used, and whether it must do without them. */
type UsedEntry = { entry?: { path: string; commit: string; incomplete?: true }; fetch?: true };

async function tryInstallSingle(
  skill: NamedSkill,
  ctx: InstallContext,
  mode: FlowMode,
  used: UsedEntry,
): Promise<InstallOutcome | null> {
  const skillStartedAt = startTiming();
  const doc = ctx.index.docs.find((d) => d.id === skill.id);
  if (doc) {
    const why = withholdReason(doc, ctx.surface);
    if (why) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${skill.id}' is withheld: ${why}`,
      };
    }
    if (
      doc.installability?.applicability === "verified" &&
      doc.installability?.state === "not-materializable"
    ) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${skill.id}' is verified not materializable: ${doc.installability.reason}`,
      };
    }
  } else {
    if (ctx.surface === "heaven" && skill.invocation === "model") {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${skill.id}' is withheld: surface:heaven excludes model-led skills`,
      };
    }
    if (ctx.surface === "hell" && skill.invocation === "human") {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${skill.id}' is withheld: surface:hell excludes human-led skills`,
      };
    }
    if (
      skill.installability?.applicability === "verified" &&
      skill.installability?.state === "not-materializable"
    ) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Skill '${skill.id}' is verified not materializable: ${skill.installability.reason}`,
      };
    }
  }

  const gateOutcome = checkMaterializeGate(skill, doc, ctx);
  if (gateOutcome) return gateOutcome;

  if (skill.installable === false) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: `Skill '${skill.id}' is marked registry-only (installable: false).`,
    };
  }

  const localSkillDir = ctx.localSkillPaths?.get(skill.id);
  if (localSkillDir !== undefined) {
    return runLocalRepoSkillFlow(skill, doc, localSkillDir, ctx, mode, skillStartedAt);
  }

  const githubUrl =
    typeof skill.links.github === "string" ? skill.links.github : undefined;
  if (!githubUrl) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: `Skill '${skill.id}' has no source repository link.`,
    };
  }

  // One bad link fails this skill, not the whole suite it is a part of.
  const badLink = linkProblem(skill);
  if (badLink !== undefined) return { ok: false, installed: [], suites: [], reason: badLink };
  const link = parseGithubUrl(githubUrl);
  const { repoUrl, branch, subpath } = link;
  const resident = residentRecord(ctx.session, skill.id, githubUrl);
  // A saved copy in the session does not stand in for the live one: that is tried again (#391, #396).
  if (resident && !resident.savedCopy && !resident.offlineCopy && (await isResidentPayload(ctx.session, resident))) {
    if (inspectsPayload(ctx, skill.id)) {
      const payloadGate = await checkPayloadInvocation(
        resident.path, skill, doc, ctx, ctx.session.root, { resident: true },
      );
      if (payloadGate) {
        // Already in this session from an earlier summon: not re-refused (the
        // files stay, and nothing is recorded as an automatic summon), and not
        // delivered again on the automatic path either.
        return {
          ok: false,
          installed: [],
          suites: [],
          reason: `Skill '${skill.id}' is already present in this session from an earlier summon; it is not delivered again on the automatic path.`,
        };
      }
    }
    if (!mode.materialize) {
      return null;
    }
    const base: Omit<InstalledSkill, "card"> = {
      ...installedTrust(skill),
      id: skill.id,
      name: skill.name,
      contributor: skill.contributor,
      ...(skill.invocation ? { invocation: skill.invocation } : {}),
      ...(skill.installability ? { installability: skill.installability } : {}),
      ...(skill.origin ? { origin: skill.origin } : {}),
      sourceUrl: githubUrl,
      repoUrl,
      branch,
      subpath,
      path: resident.path,
      fileCount: resident.fileCount,
      sha256: resident.sha256,
      cacheState: "warm",
      cache: "warm",
      cacheSource: "session",
      inspectUrl: inspectUrl(githubUrl, repoUrl),
      source: ctx.ranking.source,
      ...(ctx.disclosures.get(skill.id) ? { retrieval: ctx.disclosures.get(skill.id) } : {}),
      arbor: ctx.arborFor(skill.id, "delivered-unverified"),
      cloneSeconds: 0,
      materializeSeconds: 0,
      totalSeconds: elapsedSeconds(skillStartedAt),
    };
    const installedSkill: InstalledSkill = {
      ...base,
      card: renderSummonCard(base, ctx.ranking),
    };
    return { ok: true, installed: [installedSkill], suites: [] };
  }

  const sourceStartedAt = startTiming();
  const pinned = mode.materialize ? mode.pinned : undefined;
  const pinnedCommit = pinned?.commit;
  let resolvedCommit: string;
  let sourceSkillPath: string | undefined;
  let savedCopy: true | undefined;
  let offlineCopy: OfflineCopy | undefined;
  if (pinnedCommit !== undefined) {
    resolvedCommit = pinnedCommit;
    if (pinned?.offlineCopy) {
      offlineCopy = pinned.offlineCopy;
      const identity = { repoUrl, commit: resolvedCommit, subpath };
      sourceSkillPath = (await ctx.payloadCache.lookup(identity)) ?? (await ctx.payloadCache.savedCopy(identity));
      if (sourceSkillPath !== undefined && ctx.payloadCache.uncheckedFolder !== undefined) savedCopy = true;
    }
  } else {
    const host = hostOf(repoUrl);
    // A server can be slow, so the short wait is only for a summon that has something to use instead.
    const short = !isCommit(branch) && ctx.surface === "any" && ctx.canUseOfflineCopy() && (await savedForLink(ctx, link)) !== undefined;
    try {
      if (short && ctx.silentHosts.has(host)) {
        throw new RepositoryUnreachableError(`${withoutLogin(host)} did not answer a moment ago`, SHORT_WAIT_MS / 1000);
      }
      resolvedCommit = await resolveRemoteCommit(repoUrl, branch, short ? SHORT_WAIT_MS : undefined);
    } catch (error) {
      // Only when there is no network: a repository that says no, or is gone, is not offline (#396).
      const unreachable = error instanceof RepositoryUnreachableError;
      if (unreachable && error.waitedSeconds !== undefined) ctx.silentHosts.add(host);
      const last = unreachable ? await savedForLink(ctx, link) : undefined;
      if (!unreachable || last === undefined) {
        return {
          ok: false,
          installed: [],
          suites: [],
          reason: `Could not resolve ${withoutLogin(repoUrl)}: ${errorMessage(error)}`,
        };
      }
      offlineCopy = {
        commit: last.identity.commit,
        at: last.at,
        ...(error.waitedSeconds === undefined ? {} : { waitedSeconds: error.waitedSeconds }),
      };
      if (ctx.payloadCache.uncheckedFolder !== undefined) savedCopy = true;
      const refused = await refuseSavedCopy(last.path, skill, doc, ctx, error, offlineCopy);
      if (refused) return refused;
      resolvedCommit = last.identity.commit;
      sourceSkillPath = last.path;
    }
  }

  const requestedIdentity = { repoUrl, commit: resolvedCommit, subpath };
  // Only when the server said just now where the branch is: a saved copy's date stays what it was.
  const sawLink = async (identity: PayloadIdentity) => {
    if (!isCommit(branch) && !offlineCopy) await ctx.payloadCache.sawLink(identity, branch).catch(() => {});
  };
  // Files from before 0.1.10 can have lost some unnoticed, so they are fetched again, and used if that fails.
  let unproven = false;
  if (!sourceSkillPath && !used.fetch) {
    sourceSkillPath = await ctx.payloadCache.lookup(requestedIdentity);
    if (sourceSkillPath && !ctx.payloadCache.wasChecked(sourceSkillPath)) {
      unproven = true;
      sourceSkillPath = undefined;
    }
    if (sourceSkillPath) {
      used.entry = { path: sourceSkillPath, commit: resolvedCommit };
      await sawLink(requestedIdentity);
    }
  }
  let retainedIdentity = requestedIdentity;
  let cacheState: "cold" | "warm" = "warm";
  let cacheSource: "remote" | "payload" = "payload";
  let transientClone: string | undefined;

  try {
    if (!sourceSkillPath) {
      cacheState = "cold";
      cacheSource = "remote";
      // This summon's own: another one, also of another process in this session, can fetch the same
      // repository, and each removes its clone when it is done. Short, because of git's limit on Windows.
      const cacheDir = path.join(ctx.session.cacheRoot, `clone-${randomUUID().slice(0, 13)}`);
      let cloneOutcome;
      let savedPath = "";
      try {
        await assertConfinedPath(ctx.session.root, cacheDir, "Cache path");
        if (unproven && ctx.silentHosts.has(hostOf(repoUrl))) throw new Error("its server did not answer a moment ago");
        transientClone = cacheDir;
        if (pinnedCommit !== undefined) {
          try {
            cloneOutcome = await ensureCachedRepo(cacheDir, repoUrl, pinnedCommit);
          } catch (error) {
            if (branch !== pinnedCommit) {
              cloneOutcome = await ensureCachedRepo(cacheDir, repoUrl, branch);
            } else {
              throw new Error(`Pinned commit ${pinnedCommit} could not be fetched: ${errorMessage(error)}`, { cause: error });
            }
          }
          if (cloneOutcome.commit.toLowerCase() !== pinnedCommit.toLowerCase()) {
            return {
              ok: false,
              installed: [],
              suites: [],
              reason: `Remote branch for '${skill.id}' advanced after suite root preflight; refusing uninspected commit.`,
            };
          }
        } else {
          cloneOutcome = await ensureCachedRepo(cacheDir, repoUrl, branch);
        }
      } catch (error) {
        if (unproven && gaveNoAnswer(error)) ctx.silentHosts.add(hostOf(repoUrl));
        const old = unproven ? await ctx.payloadCache.lookup(requestedIdentity) : undefined;
        const saved = old ?? (await ctx.payloadCache.savedCopy(requestedIdentity));
        if (saved === undefined) {
          return {
            ok: false,
            installed: [],
            suites: [],
            reason: `Could not clone ${withoutLogin(repoUrl)}: ${errorMessage(error)}`,
          };
        }
        if (old === undefined) {
          const refused = await refuseSavedCopy(saved, skill, doc, ctx, error);
          if (refused) return refused;
          savedCopy = true;
        } else {
          await sawLink(requestedIdentity);
        }
        savedPath = saved;
        cacheState = "warm";
        cacheSource = "payload";
      }
      if (cloneOutcome) {
        try {
          const candidatePath = path.resolve(cloneOutcome.path, subpath);
          await assertConfinedPath(cloneOutcome.path, candidatePath, "Skill source path");
          sourceSkillPath = candidatePath;
        } catch (error) {
          return {
            ok: false,
            installed: [],
            suites: [],
            reason: `Unsafe skill subpath '${subpath}' in ${repoUrl}: ${errorMessage(error)}`,
          };
        }
        retainedIdentity = { repoUrl, commit: cloneOutcome.commit, subpath };
      } else {
        sourceSkillPath = savedPath;
      }
    }

    const goneMeanwhile = (): InstallOutcome => {
      if (used.entry) used.entry.incomplete = true;
      return { ok: false, installed: [], suites: [], reason: `The saved files of '${skill.id}' were changed or removed while they were copied.` };
    };
    let sourceStat;
    try {
      sourceStat = await stat(sourceSkillPath);
    } catch {
      return cacheSource === "payload" ? goneMeanwhile() : {
        ok: false,
        installed: [],
        suites: [],
        reason: `subpath '${subpath}' not found in ${repoUrl}; the link may be stale.`,
      };
    }
    if (!sourceStat.isDirectory()) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `links.github for '${skill.id}' points at a file, not a skill directory (${sourceSkillPath}).`,
      };
    }

    if (inspectsPayload(ctx, skill.id)) {
      const payloadGate = await checkPayloadInvocation(sourceSkillPath, skill, doc, ctx);
      if (payloadGate) return payloadGate;
    }

    if (!(await pathExists(path.join(sourceSkillPath, "SKILL.md")))) {
      return cacheSource === "payload" ? goneMeanwhile() : {
        ok: false,
        installed: [],
        suites: [],
        reason: `no SKILL.md at ${sourceSkillPath}.`,
      };
    }

    if (!mode.materialize) {
      mode.onCommit?.({ commit: retainedIdentity.commit, offlineCopy });
      return null;
    }

    const cloneSeconds = elapsedSeconds(sourceStartedAt);
    const safeId = skill.id.replaceAll("/", "__");
    const destDir = path.join(ctx.session.skillsRoot, safeId);
    // Copied next to its place first: a copy that did not work leaves nothing there, and nothing else
    // that was there comes into the skill or into the saved files.
    const copyDir = path.join(ctx.session.cacheRoot, `.copy-${randomUUID()}`);
    let materializeOutcome;
    try {
      await assertConfinedPath(ctx.session.root, copyDir, "Materialization path");
      let whole = true;
      try {
        materializeOutcome = await materializeSkillDir(sourceSkillPath, copyDir);
        if (cacheSource === "payload") whole = await ctx.payloadCache.copiedWhole(sourceSkillPath, copyDir);
      } catch (error) {
        if (cacheSource !== "payload" || !wentMeanwhile(error)) throw error;
        whole = false;
      }
      if (!whole || materializeOutcome === undefined) return goneMeanwhile();
      if (cacheState === "cold") {
        await ctx.payloadCache.store(retainedIdentity, copyDir).catch(() => false);
        await sawLink(retainedIdentity);
      }
      await putInPlace(copyDir, destDir, ctx.session.root);
    } catch (error) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Could not materialize ${sourceSkillPath}: ${errorMessage(error)}`,
      };
    } finally {
      await rm(copyDir, { recursive: true, force: true }).catch(() => {});
    }

    const base: Omit<InstalledSkill, "card"> = {
      // What the Tree says about its skill is not said about files nobody checked against it (#391).
      ...(savedCopy ? {} : installedTrust(skill)),
      id: skill.id,
      name: skill.name,
      contributor: skill.contributor,
      ...(skill.invocation ? { invocation: skill.invocation } : {}),
      ...(skill.installability && !savedCopy ? { installability: skill.installability } : {}),
      ...(skill.origin ? { origin: skill.origin } : {}),
      sourceUrl: githubUrl,
      repoUrl,
      branch,
      subpath,
      path: destDir,
      fileCount: materializeOutcome.fileCount,
      sha256: materializeOutcome.sha256,
      cacheState,
      cache: cacheState,
      cacheSource,
      inspectUrl: inspectUrl(githubUrl, repoUrl),
      source: savedCopy ? ctx.payloadCache.uncheckedFolder : ctx.ranking.source,
      ...(savedCopy ? { savedCopy, canonicalTree: false as const } : {}),
      ...(offlineCopy ? { offlineCopy } : {}),
      ...(ctx.disclosures.get(skill.id) ? { retrieval: ctx.disclosures.get(skill.id) } : {}),
      arbor: ctx.arborFor(skill.id, "delivered-unverified", savedCopy),
      cloneSeconds,
      materializeSeconds: materializeOutcome.materializeSeconds,
      totalSeconds: elapsedSeconds(skillStartedAt),
    };
    const installedSkill: InstalledSkill = {
      ...base,
      card: renderSummonCard(base, ctx.ranking),
    };

    await ctx.session.recordSkill(installedSkill, { viaSuite: mode.viaSuite });
    return { ok: true, installed: [installedSkill], suites: [] };
  } finally {
    if (transientClone) await discardCachedRepo(transientClone);
  }
}

async function runLocalRepoSkillFlow(
  skill: NamedSkill,
  doc: IndexedSkill | undefined,
  localSkillDir: string,
  ctx: InstallContext,
  mode: FlowMode,
  skillStartedAt: number,
): Promise<InstallOutcome | null> {
  const localUrl = pathToFileURL(localSkillDir).href;
  const repoUrl = ctx.localRepoRoot ? pathToFileURL(ctx.localRepoRoot).href : localUrl;
  const subpath = ctx.localRepoRoot
    ? path.relative(ctx.localRepoRoot, localSkillDir).split(path.sep).join("/") || "."
    : ".";
  const inspectFileUrl = pathToFileURL(path.join(localSkillDir, "SKILL.md")).href;

  const resident = residentRecord(ctx.session, skill.id, localUrl);
  if (resident && (await isResidentPayload(ctx.session, resident))) {
    const residentSnapshot = await snapshotLocalSkillDirectory(
      ctx.session.root,
      resident.path,
    );
    if (inspectsPayload(ctx, skill.id)) {
      const payloadGate = checkPayloadInvocationFromSnapshot(
        residentSnapshot,
        skill,
        doc,
        ctx,
        true,
      );
      if (payloadGate) {
        return {
          ok: false,
          installed: [],
          suites: [],
          reason: `Skill '${skill.id}' is already present in this session from an earlier summon; it is not delivered again on the automatic path.`,
        };
      }
    }
    if (residentSnapshot.error !== undefined || residentSnapshot.digest === undefined) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Could not read resident SKILL.md for '${skill.id}': ${residentSnapshot.error ?? "unreadable"}`,
      };
    }
    if (!mode.materialize) {
      mode.onCommit?.({ commit: residentSnapshot.digest });
      return null;
    }
    if (
      mode.pinned !== undefined &&
      residentSnapshot.digest !== mode.pinned.commit
    ) {
      return {
        ok: false,
        installed: [],
        suites: [],
        reason: `Resident skill directory for '${skill.id}' changed after suite root preflight; refusing uninspected payload.`,
      };
    }
    const base: Omit<InstalledSkill, "card"> = {
      ...installedTrust(skill),
      id: skill.id,
      name: skill.name,
      contributor: skill.contributor,
      ...(skill.invocation ? { invocation: skill.invocation } : {}),
      ...(skill.installability ? { installability: skill.installability } : {}),
      ...(skill.origin ? { origin: skill.origin } : {}),
      sourceUrl: localUrl,
      repoUrl,
      branch: null,
      subpath,
      path: resident.path,
      fileCount: resident.fileCount,
      sha256: resident.sha256,
      cacheState: "warm",
      cache: "warm",
      cacheSource: "session",
      inspectUrl: inspectFileUrl,
      source: ctx.ranking.source,
      ...(ctx.disclosures.get(skill.id) ? { retrieval: ctx.disclosures.get(skill.id) } : {}),
      arbor: ctx.arborFor(skill.id, "delivered-unverified"),
      cloneSeconds: 0,
      materializeSeconds: 0,
      totalSeconds: elapsedSeconds(skillStartedAt),
    };
    return {
      ok: true,
      installed: [{ ...base, card: renderSummonCard(base, ctx.ranking) }],
      suites: [],
    };
  }

  const confinedRoot = ctx.localRepoRoot ?? localSkillDir;
  const localSnapshot = await snapshotLocalSkillDirectory(confinedRoot, localSkillDir);
  if (inspectsPayload(ctx, skill.id)) {
    const payloadGate = checkPayloadInvocationFromSnapshot(
      localSnapshot,
      skill,
      doc,
      ctx,
    );
    if (payloadGate) return payloadGate;
  }
  if (localSnapshot.error !== undefined || localSnapshot.digest === undefined) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: `Could not read local SKILL.md for '${skill.id}': ${localSnapshot.error ?? "unreadable"}`,
    };
  }

  if (!mode.materialize) {
    mode.onCommit?.({ commit: localSnapshot.digest });
    return null;
  }

  const safeId = skill.id.replaceAll("/", "__");
  const destDir = path.join(ctx.session.skillsRoot, safeId);
  // As for a fetched skill: checked beside its place, and then moved there.
  const copyDir = path.join(ctx.session.cacheRoot, `.copy-${randomUUID()}`);
  let materializeOutcome;
  try {
    await assertConfinedPath(ctx.session.root, copyDir, "Materialization path");
    materializeOutcome = await materializeSkillDir(localSkillDir, copyDir);
    const expectedDigest =
      mode.pinned?.commit ??
      (ctx.inspectPayloadInvocation?.(skill.id) ? localSnapshot.digest : undefined);
    if (expectedDigest !== undefined) {
      const copied = await snapshotLocalSkillDirectory(ctx.session.root, copyDir);
      if (copied.error !== undefined || copied.digest !== expectedDigest) {
        return {
          ok: false,
          installed: [],
          suites: [],
          reason: `Local skill directory for '${skill.id}' changed after suite root preflight; refusing uninspected payload.`,
        };
      }
    }
    await putInPlace(copyDir, destDir, ctx.session.root);
  } catch (error) {
    return {
      ok: false,
      installed: [],
      suites: [],
      reason: `Could not materialize ${localSkillDir}: ${errorMessage(error)}`,
    };
  } finally {
    await rm(copyDir, { recursive: true, force: true }).catch(() => {});
  }

  const base: Omit<InstalledSkill, "card"> = {
    ...installedTrust(skill),
    id: skill.id,
    name: skill.name,
    contributor: skill.contributor,
    ...(skill.invocation ? { invocation: skill.invocation } : {}),
    ...(skill.installability ? { installability: skill.installability } : {}),
    ...(skill.origin ? { origin: skill.origin } : {}),
    sourceUrl: localUrl,
    repoUrl,
    branch: null,
    subpath,
    path: destDir,
    fileCount: materializeOutcome.fileCount,
    sha256: materializeOutcome.sha256,
    cacheState: "cold",
    cache: "cold",
    cacheSource: "local",
    inspectUrl: inspectFileUrl,
    source: ctx.ranking.source,
    ...(ctx.disclosures.get(skill.id) ? { retrieval: ctx.disclosures.get(skill.id) } : {}),
    arbor: ctx.arborFor(skill.id, "delivered-unverified"),
    cloneSeconds: 0,
    materializeSeconds: materializeOutcome.materializeSeconds,
    totalSeconds: elapsedSeconds(skillStartedAt),
  };
  const installedSkill: InstalledSkill = {
    ...base,
    card: renderSummonCard(base, ctx.ranking),
  };
  await ctx.session.recordSkill(installedSkill, { viaSuite: mode.viaSuite });
  return { ok: true, installed: [installedSkill], suites: [] };
}

type LocalSkillDirectorySnapshot = {
  digest?: string | undefined;
  skillMdText?: string | undefined;
  uninspectable?: string | undefined;
  error?: string | undefined;
};

async function snapshotLocalSkillDirectory(
  confinedRoot: string,
  skillDir: string,
): Promise<LocalSkillDirectorySnapshot> {
  const skillFile = path.join(skillDir, "SKILL.md");
  try {
    await assertConfinedPath(confinedRoot, skillDir, "Local skill directory");
    const dirStat = await lstat(skillDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      return {
        uninspectable: "SKILL.md could not be read",
        error: `Local skill path is not a regular directory: ${skillDir}`,
      };
    }
    try {
      await assertConfinedPath(confinedRoot, skillFile, "Skill invocation metadata");
    } catch {
      return {
        uninspectable: "SKILL.md resolves outside the skill directory",
        error: "SKILL.md resolves outside the skill directory",
      };
    }
    const skillStat = await lstat(skillFile);
    if (!skillStat.isFile()) {
      return {
        uninspectable: "SKILL.md is not a regular file",
        error: "SKILL.md is not a regular file",
      };
    }
  } catch (error) {
    return {
      uninspectable: "SKILL.md could not be read",
      error: errorMessage(error),
    };
  }

  const hash = createHash("sha256");
  let skillMdText: string | undefined;
  try {
    async function walk(currentDir: string, relPrefix: string): Promise<void> {
      const dirStat = await lstat(currentDir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
        throw new Error(`Not a regular directory: ${currentDir}`);
      }
      const entries = (await readdir(currentDir, { withFileTypes: true })).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const entry of entries) {
        if (entry.name === ".git") continue;
        const fullPath = path.join(currentDir, entry.name);
        const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isSymbolicLink()) {
          throw new Error(`Refusing symlink in skill directory: ${fullPath}`);
        }
        if (entry.isDirectory()) {
          hash.update(`D:${relPath}\0`, "utf8");
          await walk(fullPath, relPath);
        } else if (entry.isFile()) {
          const bytes = await readConfinedFile(confinedRoot, fullPath);
          hash.update(`F:${relPath}:${bytes.byteLength}\0`, "utf8");
          hash.update(bytes);
          if (relPath === "SKILL.md") {
            skillMdText = bytes.toString("utf8");
          }
        } else {
          throw new Error(`Refusing non-regular entry in skill directory: ${fullPath}`);
        }
      }
    }
    await walk(skillDir, "");
    if (skillMdText === undefined) {
      return {
        uninspectable: "SKILL.md could not be read",
        error: "SKILL.md could not be read",
      };
    }
    return {
      digest: hash.digest("hex"),
      skillMdText,
    };
  } catch (error) {
    return {
      uninspectable: "SKILL.md could not be read",
      error: errorMessage(error),
    };
  }
}

function checkPayloadInvocationFromSnapshot(
  snapshot: LocalSkillDirectorySnapshot,
  skill: NamedSkill,
  doc: IndexedSkill | undefined,
  ctx: InstallContext,
  resident?: true,
): InstallOutcome | null {
  const unread =
    snapshot.uninspectable ??
    (snapshot.skillMdText === undefined ? "SKILL.md could not be read" : undefined);
  // Only for the lane check: a file that cannot be read is not a refusal (the install says so itself).
  const uninspectable = onlyLane(ctx, skill.id) ? undefined : unread;
  const frontmatter =
    snapshot.skillMdText !== undefined ? readSkillFrontmatter(snapshot.skillMdText) : {};
  const outcome = checkMaterializeGate(
    { ...skill, frontmatter },
    doc,
    ctx,
    {
      fromPayload: true,
      ...(uninspectable === undefined ? {} : { payloadUninspectable: uninspectable }),
      ...(resident ? { resident } : {}),
    },
  );
  if (outcome === null && uninspectable !== undefined) {
    return { ok: false, installed: [], suites: [], reason: uninspectable };
  }
  return outcome;
}

function installedTrust(
  skill: NamedSkill,
): Pick<InstalledSkill, "level" | "trustMagnitude" | "stars" | "trust"> {
  const publishedTrust = trustFields(skill);
  const stars = starCount(skill.level);
  return {
    ...(skill.level === undefined ? {} : { level: skill.level }),
    ...(skill.trustMagnitude === undefined
      ? {}
      : { trustMagnitude: skill.trustMagnitude }),
    ...(stars < 0 ? {} : { stars }),
    ...(Object.keys(publishedTrust).length === 0
      ? {}
      : { trust: publishedTrust }),
  };
}

/** The record of a skill in this session, if its files are from this link: one of another link took their place. */
function residentRecord(session: SummonSession, id: string, sourceUrl: string): MaterializedSkillRecord | undefined {
  const last = [...session.skills].reverse().find((record) => record.id === id);
  return last?.sourceUrl === sourceUrl ? last : undefined;
}

/** Whether the files are still there: a cleanup of the temp folder can delete some of them. Then they are delivered again. */
async function isResidentPayload(
  session: SummonSession,
  { path: payloadPath, fileCount }: MaterializedSkillRecord,
): Promise<boolean> {
  const relative = path.relative(
    path.resolve(session.skillsRoot),
    path.resolve(payloadPath),
  );
  if (relative.startsWith("..") || path.isAbsolute(relative)) return false;
  return (await pathExists(path.join(payloadPath, "SKILL.md"))) && (await countFiles(payloadPath).catch(() => 0)) >= fileCount;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
