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
// Part 2 covers the default live HTTP read path: with no
// `/graph/arbor/identity.json` the publication loads but no join can be
// content-pinned. The real-data block runs only when SKILL_TREE_LOCAL_PATH
// points at a Tree checkout; otherwise it is skipped.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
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
import { DEFAULT_SKILL_SOURCE } from "../src/data/configured-source.js";
import { loadLocalTreeArbor } from "../src/data/arbor-source.js";
import {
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

  it("(f) stale knowledge: a subject with applicable=false yields an unknown lens and the unclassified lane", () => {
    // Governed, conclusive, human-led, and inapplicable: still ignored.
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
    expect(stale.lane).toBe("unclassified");
    // FINDING: the restriction a human-led claim carried is silently dropped.
    expect(stale.automatic).toEqual({ allowed: true, planned: false });

    // The skill's own flag still holds when the claim goes stale.
    const flagged = laneOf(
      publicationFor([human()], { applicable: false }),
      { skill: { invocation: undefined as never, frontmatter: { "disable-model-invocation": "true" } } },
    );
    expect(flagged.lane).toBe("human-led");
    expect(flagged.automatic).toMatchObject({ allowed: false, code: "human-led" });
  });

  it("(g) a missing, unpinned, mismatched, non-canonical or unreadable subject falls back to unclassified", () => {
    const publication = publicationFor([human()]);
    const cases: Array<[string, Parameters<typeof consumeArbor>[1], string]> = [
      ["missing subject", { ...pinned, skillId: "synthetic/not-published" }, "no-published-subject"],
      ["unpinned (no content pin)", { ...pinned, contentSha256: null }, "identity-unproven"],
      ["content bytes changed", { ...pinned, contentSha256: digest("9") }, "subject-version-unmatched"],
      ["outside the canonical corpus", { ...pinned, canonicalSource: false }, "source-not-canonical"],
    ];
    for (const [label, candidate, join] of cases) {
      const result = laneOf(publication, {}, candidate);
      expect(result.report.join, label).toBe(join);
      expect(result.report.lenses.claims.availability, label).toBe("unknown");
      expect(result.report.claims, label).toEqual([]);
      expect(result.lane, label).toBe("unclassified");
      expect(result.automatic, label).toEqual({ allowed: true, planned: false });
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

function liveIndex() {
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

function liveFetch(options: { identity: unknown | null; log?: string[] }): typeof fetch {
  const base = `${DEFAULT_SKILL_SOURCE}/graph/arbor`;
  const docs = publicationDocuments([liveRuntime()]);
  const body = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
  return async (input) => {
    const url = String(input);
    options.log?.push(url.replace(DEFAULT_SKILL_SOURCE, ""));
    if (url === `${base}/skill-index.json`) return body(liveIndex());
    if (url === `${base}/edges.json`) return body(docs.edgeIndex);
    if (url === `${base}/runtime/index.json`) {
      return body({ ...docs.runtimeIndex, subjects: [{ id: liveSkillId, contentSha256: liveContentSha }] });
    }
    if (url === `${base}/runtime/${liveSkillId}/${liveContentSha}.json`) return body(liveRuntime());
    if (url === `${base}/identity.json` && options.identity !== null) return body(options.identity);
    return new Response("Not Found", { status: 404 });
  };
}

const liveIdentity: ArborIdentityContext = {
  schema: "skill-heaven.arbor-identity-context/v1",
  upstream: "https://github.com/gaia-research/gaia-skill-tree",
  commit: liveRevision,
  corpusSource: DEFAULT_SKILL_SOURCE,
  derivation: "synthetic fixture",
  routeSource: "synthetic fixture",
  capturedAt: "2026-12-03T00:00:00.000Z",
  counts: { indexed: 1, resolved: 1, unresolved: 0 },
  skills: {
    [liveSkillId]: {
      contentSha256: liveContentSha,
      sourceUrl: liveSourceUrl,
      canonicalPath: "registry/named/obra/executing-plans.md",
    },
  },
};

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

describe("Part 2 - the default live HTTP path and /graph/arbor/identity.json", () => {
  it("with identity.json absent (404): publication loads, but nothing is content-pinned and the human-led claim is not consulted", async () => {
    const log: string[] = [];
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity: null, log }), cacheDir);

    // What is fetched.
    expect(outcome.ranking.readPath).toBe("live-http");
    expect(log).toContain("/graph/arbor/edges.json");
    expect(log).toContain("/graph/arbor/runtime/index.json");
    expect(log).toContain(`/graph/arbor/runtime/${liveSkillId}/${liveContentSha}.json`);
    expect(log).toContain("/graph/arbor/identity.json");

    // What state results: a loaded publication, with no identity context.
    expect(outcome.arbor.publicationState).toBe("loaded");
    expect(outcome.arbor.identity.commit).toBeNull();
    expect(report.join).toBe("identity-unproven");
    expect(report.lenses.claims.availability).toBe("unknown");
    expect(report.claims).toEqual([]);
    expect(report.note).toMatch(/no canonical identity context/u);

    // What reaches the gate: nothing. A human-led claim published for this very
    // subject at this very hash does not restrict it.
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("the persisted cache written after a live read does not repair that: it stores a null identity", async () => {
    const cacheDir = await tempDir("lane-steering-cache-");
    await liveSummon(liveFetch({ identity: null }), cacheDir);
    const offline: typeof fetch = async () => {
      throw new Error("offline");
    };
    const { outcome, report } = await liveSummon(offline, cacheDir);
    expect(outcome.ranking.readPath).toBe("persisted-cache");
    expect(report.join).toBe("identity-unproven");
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("with a well-formed identity.json at the corpus revision: the same record is content-pinned and restricts", async () => {
    assertArborIdentityContext(liveIdentity);
    const cacheDir = await tempDir("lane-steering-cache-");
    const { outcome, report } = await liveSummon(liveFetch({ identity: liveIdentity }), cacheDir);
    expect(outcome.ranking.readPath).toBe("live-http");
    expect(outcome.arbor.identity.commit).toBe(liveRevision);
    expect(report.join).toBe("content-pinned");
    expect(report.lenses.claims.availability).toBe("consulted");
    expect(classifyCardLane({ arbor: report })).toBe("human-led");
  });

  it("an identity.json pinned at a different revision than the corpus is refused as a revision mismatch", async () => {
    const stale = { ...liveIdentity, commit: `sha256:${"b".repeat(64)}` };
    const cacheDir = await tempDir("lane-steering-cache-");
    const { report } = await liveSummon(liveFetch({ identity: stale }), cacheDir);
    expect(report.join).toBe("identity-unproven");
    expect(report.note).toMatch(/different Tree revision/u);
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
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
  existsSync(path.join(treeRoot, "registry", "named", "obra", "executing-plans.md"));

describe.skipIf(!treeAvailable)("Real data - Tree checkout at SKILL_TREE_LOCAL_PATH", () => {
  const readJson = (relative: string) => JSON.parse(readFileSync(path.join(treeRoot, relative), "utf8"));

  async function realReport(skillId: string) {
    const index = readJson("docs/graph/arbor/skill-index.json");
    const local = await loadLocalTreeArbor(treeRoot, index, () => new Date(0), index.source);
    expect(local.publication.state).toBe("loaded");
    expect(local.identity.context).not.toBeNull();
    const doc = index.docs.find((entry: { id: string }) => entry.id === skillId);
    const resolution = resolveArborIdentity(local.identity.context, {
      skillId,
      sourceUrl: doc?.links?.github,
      corpusRevision: index.sourceRevision,
    });
    const report = consumeArbor(local.publication, {
      skillId,
      contentSha256: resolution.pinned ? resolution.contentSha256 : null,
      canonicalSource: true,
    });
    return { report, local, index };
  }

  it("obra/executing-plans: human-led and model-led claims, human-led wins, automatic gate refuses", async () => {
    const { report } = await realReport("obra/executing-plans");
    expect(report.join).toBe("content-pinned");
    expect(report.claims.map((entry) => entry.facet).sort()).toEqual(["human-led", "model-led"]);
    expect(classifyCardLane({ arbor: report })).toBe("human-led");
  });

  it("obra/verification-before-completion: a model-led claim alone gives the model lane", async () => {
    const { report } = await realReport("obra/verification-before-completion");
    expect(report.join).toBe("content-pinned");
    expect(report.claims.map((entry) => entry.facet)).toEqual(["model-led"]);
    expect(classifyCardLane({ arbor: report })).toBe("model-led");
  });

  it("obra/receiving-code-review: a governed model-led inconclusive claim that is NOT applicable is not consulted", async () => {
    const { report } = await realReport("obra/receiving-code-review");
    expect(report.join).toBe("content-pinned");
    expect(report.applicability?.applicable).toBe(false);
    expect(report.lenses.claims.availability).toBe("unknown");
    expect(report.claims).toEqual([]);
    expect(classifyCardLane({ arbor: report })).toBe("unclassified");
  });

  it("Part 2 evidence: identity derived only from files the Tree PUBLISHES equals the identity derived from registry/named bytes", async () => {
    const { local, index } = await realReport("obra/executing-plans");
    const published = readJson("docs/graph/arbor/runtime/index.json") as {
      subjects: Array<{ id: string; contentSha256: string }>;
    };
    const derived: Record<string, { contentSha256: string; sourceUrl: string | null; canonicalPath: string }> = {};
    for (const subject of published.subjects) {
      const doc = index.docs.find((entry: { id: string }) => entry.id === subject.id);
      derived[subject.id] = {
        contentSha256: subject.contentSha256,
        sourceUrl: doc?.links?.github ?? null,
        canonicalPath: `registry/named/${subject.id}.md`,
      };
    }
    const candidate: ArborIdentityContext = {
      ...local.identity.context!,
      commit: index.sourceRevision,
      skills: derived,
    };
    assertArborIdentityContext(candidate);
    expect(published.subjects.length).toBeGreaterThan(0);
    for (const subject of published.subjects) {
      // The published runtime index pin is the sha256 of the Tree's own named file.
      const bytes = readFileSync(path.join(treeRoot, "registry", "named", `${subject.id}.md`));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(subject.contentSha256);
      // And it agrees with what the local-Tree loader derives from those bytes.
      expect(local.identity.context!.skills[subject.id]?.contentSha256).toBe(subject.contentSha256);
      expect(local.identity.context!.skills[subject.id]?.sourceUrl).toBe(derived[subject.id]!.sourceUrl);
    }
    // The Tree publishes no identity.json today.
    expect(existsSync(path.join(treeRoot, "docs", "graph", "arbor", "identity.json"))).toBe(false);
  });
});
