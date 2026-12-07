// How Arbor knowledge does and does not reach runtime steering.
//
// The only runtime consumer of Arbor claims is the Skill Ultra gate lane
// (`classifyCardLane` -> `evaluateUltraGate`). Interaction edges are disclosure
// only. Nothing here changes any `src/` file: every case drives the real
// `readArborPublication`, `consumeArbor`, `classifyCardLane`, `resolveGateCard`,
// `evaluateUltraGate` and `inspectArborComposition`, on SYNTHETIC publications
// (invented records, not observations of real skills).
//
// Where the code does something other than a sentence in the lane brief says,
// the test asserts what the code does and carries a "FINDING" comment.
//
// Part 2 covers the default live HTTP read path against the Tree-published
// identity (`gaia.arbor-identity/v1`, founder ruling H1): loaded, missing,
// malformed, stale and incompatible, each disclosed, none granting a lane. H3
// (founder ruling): a human-led claim that exists but is not applied is
// disclosed on the Ultra gate's decision, never dropped silently and never
// presented as enforced. The real-data block runs only when
// SKILL_TREE_LOCAL_PATH points at a Tree checkout that publishes identity.json.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  arborIdentitySkillsDigest,
  assertArborIdentityContext,
  buildSkillIndex,
  consumeArbor,
  inspectArborComposition,
  readArborPublication,
  resolveArborIdentity,
  sha256,
  unavailableArborPublication,
  type ArborIdentityContext,
  type ArborPublication,
  type ArborSubjectReport,
} from "skill-zero";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  claim,
  digest,
  edge,
  OTHER,
  profile,
  publicationDocuments,
  runtime,
  SUBJECT,
} from "../../core/test/fixtures/arbor/protocol.js";
import { createConfiguredService } from "../src/configured-service.js";
import { createSkillSummonMcpServer } from "../src/mcp/server.js";
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { loadLocalTreeArbor } from "../src/data/arbor-source.js";
import {
  arborNotAppliedLines,
  classifyCardLane,
  evaluateUltraGate,
  resolveGateCard,
  type GateCardLane,
} from "../src/ultra/gate.js";
import { openSession, type SummonSession } from "../src/summon/session.js";
import { summon } from "../src/summon/summon.js";

type Claim = ReturnType<typeof claim>;

const tempDirs: string[] = [];
const sessions: SummonSession[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(sessions.splice(0).map((s) => s.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function trackedSession(): Promise<SummonSession> {
  const s = await openSession();
  sessions.push(s);
  return s;
}

// ---------------------------------------------------------------------------
// Part 1 helpers: synthetic publications through the real consume path
// ---------------------------------------------------------------------------

const pinned = {
  skillId: SUBJECT.id,
  contentSha256: SUBJECT.contentSha256,
  canonicalSource: true,
};

function claimsLens(claims: Claim[], receipts: string[] = []) {
  const base = profile(claims);
  return {
    status: "present" as const,
    sourceDigest: digest("8"),
    profile: { ...base, sources: { ...base.sources, benchmarkReceipts: receipts } },
  };
}

function withApplicability(applicable: boolean, canonical: "behavior-equivalent" | "behavior-changed") {
  const doc = runtime();
  return { ...doc.applicability, applicable, canonical };
}

function publicationFor(claims: Claim[] | null, options: { receipts?: string[]; applicable?: boolean } = {}) {
  const base = runtime(
    claims === null ? {} : { claims: claimsLens(claims, options.receipts ?? []) },
  );
  const doc =
    options.applicable === false
      ? { ...base, applicability: withApplicability(false, "behavior-changed") }
      : base;
  const publication = readArborPublication(publicationDocuments([doc]));
  // Every synthetic fixture must be a clean, loaded publication, or a case below
  // would be measuring a validator rejection instead of the gate.
  expect(publication.state).toBe("loaded");
  expect(publication.problems).toEqual([]);
  return publication;
}

type LaneResult = {
  report: ArborSubjectReport;
  lane: GateCardLane;
  automatic: ReturnType<typeof evaluateUltraGate>;
};

function laneOf(
  publication: ArborPublication,
  extra: Parameters<typeof classifyCardLane>[0] = {},
  candidate: Parameters<typeof consumeArbor>[1] = pinned,
): LaneResult {
  const report = consumeArbor(publication, candidate);
  const lane = classifyCardLane({ ...extra, arbor: report });
  const card = resolveGateCard({
    skillId: SUBJECT.id,
    ...extra,
    arbor: report,
    source: DEFAULT_SKILL_SOURCE,
    canonicalTree: true,
  });
  expect(card.lane).toBe(lane);
  const automatic = evaluateUltraGate({
    card,
    requestPath: "automatic",
    humanLedAllowed: [],
    plannedSkills: [],
  });
  return { report, lane, automatic };
}

const human = (overrides: Partial<Claim> = {}) =>
  claim({ id: "claim.human", facet: "human-led", conditions: "with an operator watching", ...overrides });
const model = (overrides: Partial<Claim> = {}) =>
  claim({ id: "claim.model", facet: "model-led", conditions: "inside a sandbox", ...overrides });

describe("Part 1 - lane steering from Arbor claims (synthetic publications)", () => {
  it("(a) an applicable human-led claim puts the skill on the human-led lane and the automatic gate refuses it", () => {
    const { report, lane, automatic } = laneOf(publicationFor([human()]));
    expect(report.join).toBe("content-pinned");
    expect(report.lenses.claims.availability).toBe("consulted");
    expect(lane).toBe("human-led");
    expect(automatic).toMatchObject({ allowed: false, code: "human-led" });

    // The only ways past it are person-origin: a person-requested path, or the
    // id already in the approved set. A claim cannot add to that set.
    const card = resolveGateCard({ skillId: SUBJECT.id, arbor: report, source: DEFAULT_SKILL_SOURCE, canonicalTree: true });
    expect(
      evaluateUltraGate({ card, requestPath: "person-requested", humanLedAllowed: [], plannedSkills: [] }),
    ).toEqual({ allowed: true, planned: false });
    expect(
      evaluateUltraGate({ card, requestPath: "automatic", humanLedAllowed: [SUBJECT.id], plannedSkills: [SUBJECT.id] }),
    ).toEqual({ allowed: true, planned: true });
  });

  it("(b) an applicable model-led claim alone puts the skill on the model lane, which permits what unclassified permits", () => {
    const withClaim = laneOf(publicationFor([model()]));
    expect(withClaim.lane).toBe("model-led");
    expect(withClaim.automatic).toEqual({ allowed: true, planned: false });

    // It grants nothing: the decision equals that of a skill Arbor says nothing about.
    const silent = laneOf(publicationFor(null));
    expect(silent.report.lenses.claims.availability).toBe("absent");
    expect(silent.lane).toBe("unclassified");
    expect(silent.automatic).toEqual(withClaim.automatic);
  });

  it("(c) both facets on one skill: human-led wins", () => {
    const { lane, automatic, report } = laneOf(publicationFor([model(), human()]));
    expect(report.claims.map((entry) => entry.facet).sort()).toEqual(["human-led", "model-led"]);
    expect(lane).toBe("human-led");
    expect(automatic).toMatchObject({ allowed: false, code: "human-led" });
    // Order of the claims in the profile does not matter.
    expect(laneOf(publicationFor([human(), model()])).lane).toBe("human-led");
  });

  it("(d) receipts alone change nothing: an expert-declared claim with benchmarkSources behaves exactly like the same claim without them", () => {
    for (const make of [human, model]) {
      const plain = laneOf(publicationFor([make()]));
      const withReceipts = laneOf(
        publicationFor([make({ benchmarkSources: [digest("7")], interpretationSource: null })], {
          receipts: [digest("7")],
        }),
      );
      expect(withReceipts.lane).toBe(plain.lane);
      expect(withReceipts.automatic).toEqual(plain.automatic);
      expect(withReceipts.report.lenses.claims.availability).toBe(plain.report.lenses.claims.availability);
      // The receipts are carried verbatim and the record stays "no governed interpretation".
      const carried = withReceipts.report.claims[0]!;
      expect(carried.benchmarkSources).toEqual([digest("7")]);
      expect(carried.support).toBe("expert-declared");
      expect(carried.interpretationSource).toBeNull();
    }
  });

  it("(e) a governed interpretation does not change the lane: the facet decides, support grants nothing", () => {
    for (const support of ["benchmark-qualified", "inconclusive"] as const) {
      const governed = { support, interpretationSource: digest("e"), benchmarkSources: [digest("7")] };
      const options = { receipts: [digest("7")] };
      const humanPlain = laneOf(publicationFor([human()]));
      const humanGoverned = laneOf(publicationFor([human(governed)], options));
      expect(humanGoverned.lane).toBe("human-led");
      expect(humanGoverned.automatic).toEqual(humanPlain.automatic);

      const modelGoverned = laneOf(publicationFor([model(governed)], options));
      expect(modelGoverned.lane).toBe("model-led");
      expect(modelGoverned.automatic).toEqual({ allowed: true, planned: false });
      // A model-led governed claim never becomes human-led and never becomes a permit.
      expect(modelGoverned.automatic).toEqual(laneOf(publicationFor(null)).automatic);
    }
  });

  it("FINDING: an ungoverned (expert-declared) human-led claim restricts exactly like a governed one", () => {
    // The brief for (d) and (e) says support grants nothing. That holds for
    // permission, but it also means a merely PROPOSED human-led claim is already
    // enforced as a restriction. classifyCardLane reads facet and availability only.
    const proposed = laneOf(publicationFor([human({ support: "expert-declared", interpretationSource: null })]));
    const governed = laneOf(
      publicationFor([human({ support: "benchmark-qualified", interpretationSource: digest("e"), benchmarkSources: [digest("7")] })], {
        receipts: [digest("7")],
      }),
    );
    expect(proposed.lane).toBe("human-led");
    expect(proposed.automatic).toEqual(governed.automatic);
  });

  it("(f) H3: an inapplicable subject's human-led claim is not applied, and the gate discloses it instead of dropping it", () => {
    // Governed, conclusive, human-led, and inapplicable.
    const stale = laneOf(
      publicationFor(
        [human({ support: "benchmark-qualified", interpretationSource: digest("e"), benchmarkSources: [digest("7")] })],
        { receipts: [digest("7")], applicable: false },
      ),
    );
    expect(stale.report.join).toBe("content-pinned");
    expect(stale.report.lenses.claims.availability).toBe("unknown");
    expect(stale.report.lenses.claims.upstreamStatus).toBe("present");
    expect(stale.report.lenses.claims.reason).toMatch(/inapplicable/u);
    expect(stale.report.claims).toEqual([]);
    // The restriction is NOT restored: the lane stays unclassified and the
    // automatic path is allowed ...
    expect(stale.lane).toBe("unclassified");
    expect(stale.automatic.allowed).toBe(true);
    // ... but the claim is not silently dropped: it is carried as withheld, and
    // the decision says it exists, was not applied, why, and that nothing enforced it.
    expect(stale.report.withheldClaims).toMatchObject([
      { claimId: "claim.human", facet: "human-led", reason: "subject-inapplicable", subject: SUBJECT },
    ]);
    expect(stale.automatic.disclosures).toHaveLength(1);
    const line = stale.automatic.disclosures![0]!;
    expect(line).toContain(`${SUBJECT.id}: a human-led Arbor claim (claim.human) is published for this skill but was NOT applied at this gate`);
    expect(line).toMatch(/subject-inapplicable: upstream marks this subject inapplicable \(canonical: behavior-changed/u);
    expect(line).toMatch(/It did not restrict this decision, and no restriction from it is enforced\./u);

    // The skill's own flag still holds when the claim is inapplicable, exactly as
    // before; the disclosure rides the refusal too.
    const flagged = laneOf(
      publicationFor([human()], { applicable: false }),
      { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": "true" } } },
    );
    expect(flagged.lane).toBe("human-led");
    expect(flagged.automatic).toMatchObject({ allowed: false, code: "human-led" });
    expect(flagged.automatic.disclosures).toHaveLength(1);

    // An inapplicable model-led claim grants nothing and is not a gate disclosure.
    const modelOnly = laneOf(publicationFor([model()], { applicable: false }));
    expect(modelOnly.report.withheldClaims.map((entry) => entry.facet)).toEqual(["model-led"]);
    expect(modelOnly.automatic).toEqual({ allowed: true, planned: false });
  });
  it("(g) a missing, unpinned, stale-pinned, non-canonical or unreadable subject falls back to unclassified; a withheld human-led claim is disclosed", () => {
    const publication = publicationFor([human()]);
    const cases: Array<[string, Parameters<typeof consumeArbor>[1], string, string | null]> = [
      ["missing subject", { ...pinned, skillId: "synthetic/not-published" }, "no-published-subject", null],
      ["unpinned (no content pin)", { ...pinned, contentSha256: null }, "identity-unproven", "identity-unproven"],
      ["content bytes changed (stale pin)", { ...pinned, contentSha256: digest("9") }, "subject-version-unmatched", "subject-version-unmatched"],
      ["content bytes changed, behavior differs", { ...pinned, contentSha256: digest("9"), behavioralSha256: digest("c") }, "subject-version-unmatched", "subject-version-unmatched"],
      ["outside the canonical corpus", { ...pinned, canonicalSource: false }, "source-not-canonical", null],
    ];
    for (const [label, candidate, join, withheld] of cases) {
      const result = laneOf(publication, {}, candidate);
      expect(result.report.join, label).toBe(join);
      expect(result.report.lenses.claims.availability, label).toBe("unknown");
      expect(result.report.claims, label).toEqual([]);
      expect(result.lane, label).toBe("unclassified");
      expect(result.automatic.allowed, label).toBe(true);
      if (withheld === null) {
        expect(result.report.withheldClaims, label).toEqual([]);
        expect(result.automatic, label).toEqual({ allowed: true, planned: false });
      } else {
        expect(result.report.withheldClaims.map((entry) => entry.reason), label).toEqual([withheld]);
        expect(result.automatic.disclosures?.[0], label).toContain(`NOT applied at this gate (${withheld}: `);
      }
    }

    const unavailable = laneOf(unavailableArborPublication(), {}, pinned);
    expect(unavailable.report.join).toBe("publication-unavailable");
    expect(unavailable.lane).toBe("unclassified");
    expect(unavailable.automatic).toEqual({ allowed: true, planned: false });

    // The one exception on the automatic path is not an Arbor outcome: a source
    // outside the canonical Tree is refused on its own account.
    const external = laneOf(publication, {}, { ...pinned, canonicalSource: false });
    const externalCard = resolveGateCard({
      skillId: SUBJECT.id,
      arbor: external.report,
      source: "https://example.invalid/tree",
      canonicalTree: false,
    });
    expect(
      evaluateUltraGate({ card: externalCard, requestPath: "automatic", humanLedAllowed: [], plannedSkills: [] }),
    ).toMatchObject({ allowed: false, code: "external-source" });
  });

  it("(g2) bytes that differ only in non-behavioral fields join behavior-equivalent, and the human-led claim restricts", () => {
    // The runtime fixture's own behavioral identity is digest("b"). Curation
    // edits (evidence, timeline, trust) change the bytes, not the behavior, so
    // the claim must not disappear (Tree #2441).
    const publication = publicationFor([human()]);
    const equivalent = laneOf(publication, {}, { ...pinned, contentSha256: digest("9"), behavioralSha256: digest("b") });
    expect(equivalent.report.join).toBe("behavior-equivalent");
    expect(equivalent.report.matchedSubject).toEqual(SUBJECT);
    expect(equivalent.report.lenses.claims.availability).toBe("consulted");
    expect(equivalent.report.lenses.claims.reason).toMatch(/behavior-equivalent pin/u);
    expect(equivalent.lane).toBe("human-led");
    expect(equivalent.automatic).toMatchObject({ allowed: false, code: "human-led" });
    expect(equivalent.report.withheldClaims).toEqual([]);

    // Applicability still comes from the runtime record: an inapplicable record
    // stays unapplied under a behavior-equivalent join, and is disclosed.
    const inapplicable = laneOf(
      publicationFor([human()], { applicable: false }),
      {},
      { ...pinned, contentSha256: digest("9"), behavioralSha256: digest("b") },
    );
    expect(inapplicable.report.join).toBe("behavior-equivalent");
    expect(inapplicable.lane).toBe("unclassified");
    expect(inapplicable.report.withheldClaims.map((entry) => entry.reason)).toEqual(["subject-inapplicable"]);
    expect(inapplicable.automatic.disclosures).toHaveLength(1);
  });
  it("(h) no favourable record overrides an explicit invocation restriction", () => {
    const publication = publicationFor([model({ support: "benchmark-confirmed", interpretationSource: digest("e"), benchmarkSources: [digest("7")] })], {
      receipts: [digest("7")],
    });
    const restrictions: Array<[string, Parameters<typeof classifyCardLane>[0]]> = [
      ["frontmatter true", { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": true } } }],
      ["frontmatter 'true'", { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": "true" } } }],
      ["frontmatter yes # comment", { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": "yes # human only" } } }],
      ["index invocation human", { doc: { invocation: "human" } }],
      ["skill invocation human", { skill: { invocation: "human", frontmatter: {} } }],
    ];
    for (const [label, extra] of restrictions) {
      const result = laneOf(publication, extra);
      expect(result.report.lenses.claims.availability, label).toBe("consulted");
      expect(result.report.claims[0]?.facet, label).toBe("model-led");
      expect(result.lane, label).toBe("human-led");
      expect(result.automatic, label).toMatchObject({ allowed: false, code: "human-led" });
    }

    // Not a restriction: an explicit false, and an index that says model.
    expect(laneOf(publication, { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": "false" } } }).lane).toBe("model-led");
    expect(laneOf(publicationFor(null), { doc: { invocation: "model" } }).lane).toBe("model-led");
    // And the index saying "model" cannot soften an applicable human-led Arbor claim.
    expect(laneOf(publicationFor([human()]), { doc: { invocation: "model" } }).lane).toBe("human-led");
  });
});

describe("Part 1 - interaction edges are disclosure only (synthetic)", () => {
  function sessionPair(pairEdge: ReturnType<typeof edge>) {
    const interactionsLens = { status: "present" as const, sourceDigest: digest("8"), edges: [pairEdge] };
    const publication = readArborPublication(
      publicationDocuments(
        [
          runtime({ subject: SUBJECT, interactions: interactionsLens }),
          runtime({ subject: OTHER, interactions: interactionsLens }),
        ],
        [pairEdge],
      ),
    );
    expect(publication.state).toBe("loaded");
    expect(publication.problems).toEqual([]);
    const known = { [SUBJECT.id]: SUBJECT.contentSha256, [OTHER.id]: OTHER.contentSha256 };
    const reportFor = (ref: typeof SUBJECT) =>
      consumeArbor(
        publication,
        { skillId: ref.id, contentSha256: ref.contentSha256, canonicalSource: true },
        { knownContentSha256: known },
      );
    return { publication, alpha: reportFor(SUBJECT), beta: reportFor(OTHER) };
  }

  it("(i) an edge between two session skills is surfaced for disclosure and moves nothing", () => {
    for (const governed of [false, true]) {
      const pairEdge = governed
        ? edge({ support: "benchmark-qualified", interpretationSource: digest("e"), observationSources: [digest("7")] })
        : edge();
      const { publication, alpha, beta } = sessionPair(pairEdge);
      const report = inspectArborComposition(publication, [
        { role: "session-record", report: alpha },
        { role: "proposed", report: beta },
      ]);
      expect(report.mode).toBe("relevance-only");
      expect(report.selectionChanged).toBe(false);
      expect(report.conditionsEvaluated).toBe(false);
      expect(report.deliveryVerified).toBe(false);
      expect(report.interactions).toHaveLength(1);
      const surfaced = report.interactions[0]!;
      expect(surfaced.applicability).toBe("conditions-unverified");
      expect(surfaced.endpointIdentity).toBe("both-pinned");
      expect(surfaced.edge.relation).toBe("stabilizes");
      // The edge is carried verbatim, support and all.
      expect(surfaced.edge.support).toBe(governed ? "benchmark-qualified" : "expert-declared");
      // The band can name no direction: no claim matched, and no direction supplier exists.
      expect(report.band.direction).toBeNull();
      expect(report.band.relevanceUntouched).toBe(true);
      // The per-skill report names the counterpart pin as verified, and still evaluates no conditions.
      expect(alpha.interactions[0]?.counterpartPin).toBe("verified");
      expect(alpha.conditionsEvaluated).toBe(false);
      // Neither skill's lane moved because of the edge.
      expect(classifyCardLane({ arbor: alpha })).toBe("unclassified");
      expect(classifyCardLane({ arbor: beta })).toBe("unclassified");
    }
  });

  it("an edge whose second endpoint is not in the session is not surfaced at all", () => {
    const { publication, alpha } = sessionPair(edge({ support: "benchmark-qualified", interpretationSource: digest("e"), observationSources: [digest("7")] }));
    const report = inspectArborComposition(publication, [{ role: "session-record", report: alpha }]);
    expect(report.interactions).toEqual([]);
    expect(report.selectionChanged).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Part 2: the default live HTTP read path, through the real summon path
// ---------------------------------------------------------------------------

const liveSkillId = "obra/executing-plans";
const liveSourceUrl = "https://github.com/obra/superpowers/blob/main/skills/executing-plans/SKILL.md";
const liveRevision = `sha256:${"a".repeat(64)}`;
const liveContentSha = digest("5");

function liveIndex(invocation?: "human") {
  const built = buildSkillIndex({
    projection: {
      buckets: {
        planning: [
          {
            id: liveSkillId,
            name: "executing-plans",
            contributor: "obra",
            description: "Executes a written implementation plan task by task.",
            links: { github: liveSourceUrl },
            ...(invocation ? { invocation } : {}),
          },
        ],
      },
    },
    source: DEFAULT_SKILL_SOURCE,
    sourceDigest: sha256("live-lane-steering"),
    builderVersion: "skill-index-builder/0.2.0",
    generatedAt: "2026-12-03T00:00:00.000Z",
    sourceRevision: liveRevision,
    sourceWorkflow: "gaia-skill-tree/scripts/generateNamedIndex.py -> registry/named-skills.json",
  });
  delete built.stats.floor;
  delete built.stats.floorCalibration;
  return built;
}

function liveRuntime() {
  const subject = { id: liveSkillId, contentSha256: liveContentSha };
  return runtime({
    subject,
    claims: {
      status: "present",
      sourceDigest: digest("8"),
      profile: { ...profile([human()]), skill: subject },
    },
  });
}

function liveFetch(options: { identity: unknown | null; identityRaw?: string; log?: string[]; invocation?: "human" }): typeof fetch {
  const base = `${DEFAULT_SKILL_SOURCE}/graph/arbor`;
  const docs = publicationDocuments([liveRuntime()]);
  const body = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
  return async (input) => {
    const url = String(input);
    options.log?.push(url.replace(DEFAULT_SKILL_SOURCE, ""));
    if (url === `${base}/skill-index.json`) return body(liveIndex(options.invocation));
    if (url === `${base}/edges.json`) return body(docs.edgeIndex);
    if (url === `${base}/runtime/index.json`) {
      return body({ ...docs.runtimeIndex, subjects: [{ id: liveSkillId, contentSha256: liveContentSha }] });
    }
    if (url === `${base}/runtime/${liveSkillId}/${liveContentSha}.json`) return body(liveRuntime());
    if (url === `${base}/identity.json` && options.identityRaw !== undefined) {
      return new Response(options.identityRaw, { status: 200 });
    }
    if (url === `${base}/identity.json` && options.identity !== null) return body(options.identity);
    return new Response("Not Found", { status: 404 });
  };
}

/** A conforming `gaia.arbor-identity/v1` with the Tree's sourceDigest recomputed. */
function treeIdentity(
  entries: Record<string, { contentSha256: string; canonicalPath: string; sourceUrl: string | null; behavioralSha256?: string | null }>,
  sourceRevision: string = liveRevision,
): ArborIdentityContext {
  return {
    schema: "gaia.arbor-identity/v1",
    sourceRevision,
    sourceDigest: arborIdentitySkillsDigest(entries),
    generatedAt: "2026-12-03T00:00:00.000Z",
    corpus: DEFAULT_SKILL_SOURCE,
    derivation: "contentSha256 = sha256 of the bytes of registry/named/<id>.md at sourceRevision",
    counts: { skills: Object.keys(entries).length },
    skills: entries,
  };
}

const liveEntry = {
  contentSha256: liveContentSha,
  sourceUrl: liveSourceUrl,
  canonicalPath: "registry/named/obra/executing-plans.md",
};

const liveIdentity: ArborIdentityContext = treeIdentity({ [liveSkillId]: liveEntry });
async function liveSummon(fetchFn: typeof fetch, cacheDir: string) {
  const service = createConfiguredService({ env: { SKILL_SUMMON_CACHE_DIR: cacheDir }, fetchFn, timeoutMs: 500 });
  const outcome = await summon(service, await trackedSession(), {
    query: "executing-plans",
    preview: true,
    surface: "any",
  });
  const card = outcome.previewed.find((entry) => entry.id === liveSkillId);
  expect(card, "the live-only skill is previewed").toBeDefined();
  return { outcome, report: card!.arbor };
}

describe("Part 2 - the default live HTTP path consumes the Tree-published identity", () => {
  it("missing (404): the publication loads, nothing is content-pinned, the state is disclosed, and the human-led claim is withheld, not applied", async () => {
    const log: string[] = [];
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity: null, log }), cacheDir);

    // What is fetched.
    expect(outcome.ranking.readPath).toBe("live-http");
    expect(log).toContain("/graph/arbor/edges.json");
    expect(log).toContain("/graph/arbor/runtime/index.json");
    expect(log).toContain(`/graph/arbor/runtime/${liveSkillId}/${liveContentSha}.json`);
    expect(log).toContain("/graph/arbor/identity.json");

    // What state results, and that it is disclosed rather than a silent unknown.
    expect(outcome.arbor.publicationState).toBe("loaded");
    expect(outcome.arbor.identity).toMatchObject({ state: "missing", commit: null, pinnedSkills: 0 });
    expect(outcome.arbor.identity.problem).toMatch(/does not publish an identity at this URL \(404\)/u);
    expect(outcome.arbor.identity.location).toBe(`${DEFAULT_SKILL_SOURCE}/graph/arbor/identity.json`);
    expect(outcome.arbor.note).toMatch(/Arbor identity MISSING/u);
    expect(report.join).toBe("identity-unproven");
    expect(report.lenses.claims.availability).toBe("unknown");
    expect(report.claims).toEqual([]);
    expect(report.note).toMatch(/no usable Tree-published identity/u);

    // Unknown is not negative (INV-4): no lane is granted and no restriction is
    // claimed. The claim that exists is withheld and disclosed (H3).
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
    expect(report.withheldClaims).toMatchObject([{ facet: "human-led", reason: "identity-unproven" }]);
    expect(arborNotAppliedLines(liveSkillId, report)[0]).toContain("NOT applied at this gate (identity-unproven: ");
  });

  it("the persisted cache replays the same missing state offline", async () => {
    const cacheDir = await tempDir("lane-steering-cache-");
    await liveSummon(liveFetch({ identity: null }), cacheDir);
    const offline: typeof fetch = async () => {
      throw new Error("offline");
    };
    const { outcome, report } = await liveSummon(offline, cacheDir);
    expect(outcome.ranking.readPath).toBe("persisted-cache");
    expect(outcome.arbor.identity.state).toBe("missing");
    expect(outcome.arbor.identity.problem).toMatch(/404/u);
    expect(outcome.arbor.identity.location).toMatch(/^persisted tree-cache/u);
    expect(report.join).toBe("identity-unproven");
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("loaded at the corpus revision: the same record is content-pinned and restricts, live and from the cache", async () => {
    assertArborIdentityContext(liveIdentity);
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity: liveIdentity }), cacheDir);
    expect(outcome.ranking.readPath).toBe("live-http");
    expect(outcome.arbor.identity).toMatchObject({ state: "loaded", commit: liveRevision, matchesCorpusRevision: true, pinnedSkills: 1 });
    expect(report.join).toBe("content-pinned");
    expect(report.lenses.claims.availability).toBe("consulted");
    expect(classifyCardLane({ arbor: report })).toBe("human-led");

    const offline: typeof fetch = async () => {
      throw new Error("offline");
    };
    const cached = await liveSummon(offline, cacheDir);
    expect(cached.outcome.ranking.readPath).toBe("persisted-cache");
    expect(cached.outcome.arbor.identity.state).toBe("loaded");
    expect(cached.outcome.arbor.identity.sha256).toBe(outcome.arbor.identity.sha256);
    expect(cached.report.join).toBe("content-pinned");
    expect(classifyCardLane({ arbor: cached.report })).toBe("human-led");
  });

  it("behavior-equivalent: identity bytes differ from the record's pin but the behavioral identity matches, so the claim still restricts", async () => {
    const identity = treeIdentity({
      [liveSkillId]: { ...liveEntry, contentSha256: digest("6"), behavioralSha256: digest("b") },
    });
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity }), cacheDir);
    expect(outcome.arbor.identity.state).toBe("loaded");
    expect(outcome.arbor.identity.subjectsBehaviorEquivalent).toBe(1);
    expect(report.join).toBe("behavior-equivalent");
    expect(classifyCardLane({ arbor: report })).toBe("human-led");
  });

  it("stale pin: identity bytes differ and no behavioral identity matches, so the claim is withheld and disclosed", async () => {
    const identity = treeIdentity({
      [liveSkillId]: { ...liveEntry, contentSha256: digest("6"), behavioralSha256: digest("c") },
    });
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity }), cacheDir);
    expect(outcome.arbor.identity.state).toBe("loaded");
    expect(outcome.arbor.identity.subjectsStalePins).toBe(1);
    expect(outcome.arbor.identity.note).toMatch(/1 carry STALE pins/u);
    expect(report.join).toBe("subject-version-unmatched");
    expect(report.lenses.claims.reason).toMatch(/^stale pin/u);
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
    expect(report.withheldClaims).toMatchObject([{ facet: "human-led", reason: "subject-version-unmatched" }]);
  });

  it("missing subject: an Arbor subject the identity has no entry for is refused and counted", async () => {
    const identity = treeIdentity({
      "someone/else": { contentSha256: digest("4"), sourceUrl: null, canonicalPath: "registry/named/someone/else.md" },
    });
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity }), cacheDir);
    expect(outcome.arbor.identity.subjectsMissingFromIdentity).toBe(1);
    expect(report.join).toBe("identity-unproven");
    expect(report.lenses.claims.reason).toMatch(/missing subject/u);
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("stale (revision): an identity published at a different revision than the corpus is refused and disclosed", async () => {
    const stale = treeIdentity({ [liveSkillId]: liveEntry }, `sha256:${"b".repeat(64)}`);
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity: stale }), cacheDir);
    expect(outcome.arbor.identity).toMatchObject({ state: "stale", matchesCorpusRevision: false, pinnedSkills: 0 });
    expect(outcome.arbor.note).toMatch(/Arbor identity STALE/u);
    expect(report.join).toBe("identity-unproven");
    expect(report.note).toMatch(/stale for this corpus/u);
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("H3 at the MCP surface: the Ultra gate's reply carries the not-applied disclosure; an explicit invocation flag still refuses", async () => {
    // A stale pin withholds the human-led claim. The skill's own explicit
    // `invocation: human` (H2-independent) still refuses it automatically; the
    // reply says the Arbor claim was NOT applied and enforced nothing.
    const identity = treeIdentity({
      [liveSkillId]: { ...liveEntry, contentSha256: digest("6"), behavioralSha256: digest("c") },
    });
    const cacheDir = await tempDir("lane-steering-cache-");
    const session = await trackedSession();
    vi.stubEnv("SKILL_SUMMON_SESSION", session.root);
    const service = createConfiguredService({
      env: { SKILL_SUMMON_CACHE_DIR: cacheDir },
      fetchFn: liveFetch({ identity, invocation: "human" }),
      timeoutMs: 500,
    });
    const server = createSkillSummonMcpServer({
      service,
      elicit: async () => ({ action: "accept", content: { answer: "Approve" } }),
    });
    const client = new Client({ name: "h3-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      type Result = { isError?: boolean; content: { type: string; text?: string }[]; structuredContent?: Record<string, unknown> };
      const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Result;
      await call("campaign", {
        op: "plan",
        goal: "Carry out the written plan",
        strategy: "Work the plan task by task.",
        phases: [{ name: "Execute", rung: "high", queries: ["executing-plans"], skills: [], units: ["Do the first task"] }],
        acceptanceCommands: ["npm test"],
        humanOnly: ["merge"],
        automatic: ["local commits"],
        recoverLimit: 1,
        reopenLimit: 1,
        sessionRetention: 4,
      });
      const approved = await call("campaign", { op: "approve" });
      expect(approved.isError).not.toBe(true);

      const r = await call("summon", { query: liveSkillId, surface: "any" });
      const body = r.content.map((c) => c.text ?? "").join("\n");
      const sc = r.structuredContent as Record<string, unknown>;
      expect(r.isError).toBe(true);
      expect(sc.error).toMatchObject({ code: "human-led", skillId: liveSkillId });
      const disclosures = (sc.gate as { disclosures: string[] }).disclosures;
      expect(disclosures).toHaveLength(1);
      expect(disclosures[0]).toMatch(
        new RegExp(`^${liveSkillId}: a human-led Arbor claim \\(.+\\) is published for this skill but was NOT applied at this gate \\(subject-version-unmatched: stale pin`, "u"),
      );
      expect(disclosures[0]).toMatch(/It did not restrict this decision, and no restriction from it is enforced\.$/u);
      expect(body).toContain(`Ultra gate disclosure: ${disclosures[0]}`);
    } finally {
      await client.close();
      await server.close();
    }
  });

  const failing: Array<[string, { identity: unknown | null; identityRaw?: string }, "malformed" | "incompatible", RegExp]> = [
    ["unparseable bytes", { identity: null, identityRaw: '{"schema":"gaia.arbor-identity/v1"' }, "malformed", /not valid JSON/u],
    ["schema-invalid", { identity: { ...liveIdentity, skills: { [liveSkillId]: { ...liveEntry, contentSha256: "nope" } } } }, "malformed", /contentSha256 must be a sha256 digest/u],
    ["pins that do not match the Tree's sourceDigest", { identity: { ...liveIdentity, sourceDigest: `sha256:${"0".repeat(64)}` } }, "malformed", /sourceDigest does not match/u],
    ["another major version", { identity: { ...liveIdentity, schema: "gaia.arbor-identity/v2" } }, "incompatible", /major version 2/u],
    ["the retired Heaven-built schema", { identity: { ...liveIdentity, schema: "skill-heaven.arbor-identity-context/v1" } }, "incompatible", /retired Skill Heaven-built schema/u],
  ];
  it.each(failing)("%s: disclosed as %s, live and from the cache, granting nothing", async (_label, served, state, problem) => {
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch(served), cacheDir);
    expect(outcome.arbor.identity.state).toBe(state);
    expect(outcome.arbor.identity.problem).toMatch(problem);
    expect(outcome.arbor.identity.sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(outcome.arbor.note).toContain(`Arbor identity ${state.toUpperCase()}`);
    expect(report.join).toBe("identity-unproven");
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");

    const offline: typeof fetch = async () => {
      throw new Error("offline");
    };
    const cached = await liveSummon(offline, cacheDir);
    expect(cached.outcome.ranking.readPath).toBe("persisted-cache");
    expect(cached.outcome.arbor.identity.state).toBe(state);
    expect(cached.outcome.arbor.identity.sha256).toBe(outcome.arbor.identity.sha256);
    expect(classifyCardLane({ arbor: cached.report })).toBe("unclassified");
  });
});
// ---------------------------------------------------------------------------
// Real data: a Tree checkout at SKILL_TREE_LOCAL_PATH (skipped when absent)
// ---------------------------------------------------------------------------

const treeRoot = process.env.SKILL_TREE_LOCAL_PATH?.trim() ?? "";
const treeAvailable =
  treeRoot !== "" &&
  existsSync(path.join(treeRoot, "docs", "graph", "arbor", "runtime", "index.json")) &&
  existsSync(path.join(treeRoot, "docs", "graph", "arbor", "skill-index.json")) &&
  existsSync(path.join(treeRoot, "docs", "graph", "arbor", "identity.json"));

describe.skipIf(!treeAvailable)("Real data - Tree checkout at SKILL_TREE_LOCAL_PATH", () => {
  const readJson = (relative: string) => JSON.parse(readFileSync(path.join(treeRoot, relative), "utf8"));

  async function realReport(skillId: string) {
    const index = readJson("docs/graph/arbor/skill-index.json");
    const local = await loadLocalTreeArbor(treeRoot);
    expect(local.publication.state).toBe("loaded");
    expect(local.identity.state).toBe("loaded");
    // The Tree pairs the identity with its index by revision.
    expect(local.identity.context!.sourceRevision).toBe(index.sourceRevision);
    const doc = index.docs.find((entry: { id: string }) => entry.id === skillId);
    const resolution = resolveArborIdentity(local.identity.context, {
      skillId,
      sourceUrl: doc?.links?.github ?? null,
      corpusRevision: index.sourceRevision,
    });
    const report = consumeArbor(local.publication, {
      skillId,
      contentSha256: resolution.pinned ? resolution.contentSha256 : null,
      behavioralSha256: resolution.pinned ? resolution.entry.behavioralSha256 ?? null : null,
      canonicalSource: true,
    });
    return { report, local, index };
  }

  it("obra/executing-plans: its human-led claim either restricts (pinned) or is withheld and disclosed (stale pin), never silently dropped", async () => {
    const { report } = await realReport("obra/executing-plans");
    if (report.join === "content-pinned" || report.join === "behavior-equivalent") {
      expect(report.claims.map((entry) => entry.facet)).toContain("human-led");
      expect(classifyCardLane({ arbor: report })).toBe("human-led");
    } else {
      expect(report.join).toBe("subject-version-unmatched");
      expect(classifyCardLane({ arbor: report })).toBe("unclassified");
      expect(report.withheldClaims.map((entry) => entry.facet)).toContain("human-led");
      expect(arborNotAppliedLines("obra/executing-plans", report).length).toBeGreaterThan(0);
    }
  });

  it("every identity pin is the sha256 of the Tree's own registry/named file", async () => {
    const { local } = await realReport("obra/executing-plans");
    for (const [id, entry] of Object.entries(local.identity.context!.skills)) {
      const bytes = readFileSync(path.join(treeRoot, ...entry.canonicalPath.split("/")));
      expect(createHash("sha256").update(bytes).digest("hex"), id).toBe(entry.contentSha256);
    }
  });
});
