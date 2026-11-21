import {
  CAMPAIGN_GATE_REFUSAL_TEXT,
  CampaignGateDecisions,
  CampaignGateRefusalCodes,
  CampaignStates,
  PUBLISH_CLASS_DENY_LIST,
  PublishDenyListClasses,
  WorkUnitStates,
  type ArborSubjectReport,
  type CampaignGateRefusalCode,
  type CampaignManifest,
  type CampaignManifestEntry,
  type CampaignState,
  type CampaignTraceEntry,
  type IndexedSkill,
  type PublishDenyListClass,
  type WorkUnitQueueState,
  type WorkUnitRecord,
  type WorkUnitState,
} from "skill-zero";

import type { NamedSkill } from "../domain/types.js";

export type GateRequestPath = "automatic" | "person-requested";
export type GateCardLane = "human-led" | "model-led" | "unclassified";

export type SummonGateCard = Readonly<{
  skillId: string;
  lane: GateCardLane;
  denyListClass?: PublishDenyListClass | null;
  /** True when retrieved from an unreviewed external source outside the canonical Skill Tree. */
  externalUnreviewedSource?: boolean;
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

const DENY_LIST_SET = new Set<string>(PUBLISH_CLASS_DENY_LIST);

function refuseGate(code: CampaignGateRefusalCode): SummonGateDecision {
  return Object.freeze({
    decision: CampaignGateDecisions.refuse,
    allowed: false,
    unplanned: false,
    passthrough: false,
    code,
    reason: CAMPAIGN_GATE_REFUSAL_TEXT[code],
  });
}

function isPublishDenyListed(
  denyListClass: PublishDenyListClass | null | undefined,
): denyListClass is PublishDenyListClass {
  return (
    typeof denyListClass === "string" && DENY_LIST_SET.has(denyListClass)
  );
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
 * Pure campaign summon gate (U5).
 *
 * Evaluates rules in strict order before any skill materialization:
 * 1. No live campaign -> pass through unchanged.
 * 2. Human-led skill on the automatic path -> refuse in every state.
 * 3. Publish-class deny-list on the automatic path -> refuse in every state.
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

  const manifestEntry = input.manifest?.entries.find(
    (entry) => entry.id === input.card.skillId,
  );
  const effectiveLane: GateCardLane =
    manifestEntry?.convergenceOnly === true ||
    manifestEntry?.lane.lane === "human-led"
      ? "human-led"
      : input.card.lane;

  // Rule 2: Human-led skill on the automatic path -> refuse in every state (FD-3, INV-U6).
  if (input.requestPath === "automatic" && effectiveLane === "human-led") {
    return refuseGate(CampaignGateRefusalCodes.humanLedAutomatic);
  }

  // Rule 3: Publish-class gate on the automatic path (K3, T8, F31 / D-045).
  // 3a: publish-class deny-list.
  if (
    input.requestPath === "automatic" &&
    isPublishDenyListed(input.card.denyListClass)
  ) {
    return refuseGate(CampaignGateRefusalCodes.publishDenyList);
  }
  // 3b: safe-by-default for sources outside the canonical Skill Tree.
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

export function classifyCardLane(params: {
  doc?: Pick<IndexedSkill, "invocation"> | null;
  skill?: Pick<NamedSkill, "invocation" | "frontmatter"> | null;
  arbor?: Pick<ArborSubjectReport, "lenses" | "claims"> | null;
  manifestEntry?: Pick<CampaignManifestEntry, "lane" | "convergenceOnly"> | null;
}): GateCardLane {
  const { doc, skill, arbor, manifestEntry } = params;
  const frontmatterDisableModel =
    skill?.frontmatter?.["disable-model-invocation"] === true ||
    skill?.frontmatter?.["disable-model-invocation"] === "true";

  if (
    doc?.invocation === "human" ||
    skill?.invocation === "human" ||
    frontmatterDisableModel ||
    manifestEntry?.convergenceOnly === true ||
    manifestEntry?.lane.lane === "human-led"
  ) {
    return "human-led";
  }

  if (
    arbor?.lenses?.claims?.availability === "consulted" &&
    arbor.claims.length > 0
  ) {
    const hasHuman = arbor.claims.some((claim) => claim.facet === "human-led");
    const hasModel = arbor.claims.some((claim) => claim.facet === "model-led");
    if (hasHuman && !hasModel) {
      return "human-led";
    }
  }

  if (
    doc?.invocation === "model" ||
    skill?.invocation === "model" ||
    manifestEntry?.lane.lane === "model-led" ||
    arbor?.claims.some((claim) => claim.facet === "model-led")
  ) {
    return "model-led";
  }

  return "unclassified";
}

function asDenyListClass(value: unknown): PublishDenyListClass | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return DENY_LIST_SET.has(trimmed) ? (trimmed as PublishDenyListClass) : null;
}

/**
 * INTERIM COPY OF TREE-OWNED FACTS (issue #281):
 * This table is an interim copy of Tree-owned facts from one catalog snapshot
 * (`skill-index.json`), classified by an AI worker and read by an AI reviewer,
 * not reviewed by a person. It is to be deleted when Arbor carries these facts
 * (issue #281).
 *
 * A `PublishDenyListClass` value means "T8 class"; `null` means "not T8".
 *
 * Review rules applied to each entry's full description, tags and expansions:
 * - publish-to-external-channels: the skill itself posts, comments, reviews,
 *   approves, assigns, merges, pushes, opens or closes PRs/issues, publishes
 *   releases or registry entries, deploys previews/production, sends email or social
 *   posts, writes shared spreadsheets/wikis/sites, pushes to HF Hub, or manages
 *   hosted SaaS/cloud state.
 * - secret-bearing-writes: the skill configures, injects or persists credentials,
 *   cookies, API keys or OAuth tokens.
 * - destructive-infra-mutation / schema-queue-migrations: the skill applies
 *   destructive infra changes or migrations to hosted databases or queues.
 * - Suite closure: a suite with any T8 component is itself T8 (summoning the suite
 *   brings the component workflow with it).
 * - Not T8: local-only guides, linters, reviewers that report without posting,
 *   read-only retrieval/API lookups, drafting that never auto-posts, local commits,
 *   session-local guard flags, and generic browser drivers with no credential write.
 */
export const COMMITTED_CATALOG_T8_REVIEW: Readonly<
  Record<string, PublishDenyListClass | null>
> = Object.freeze({
    "0xdarkmatter/pytest-patterns": null,
    "Manavarya09/design-extract": null,
    "addy-osmani/agent-skills": null,
    "addy-osmani/api-and-interface-design": null,
    "addy-osmani/browser-testing-with-devtools": null,
    "addy-osmani/ci-cd-and-automation": null,
    "addy-osmani/code-review-and-quality": null,
    "addy-osmani/code-simplification": null,
    "addy-osmani/constraint-driven-development": null,
    "addy-osmani/context-engineering": null,
    "addy-osmani/deprecation-and-migration":
      PublishDenyListClasses.schemaQueueMigrations,
    "addy-osmani/documentation-and-adrs": null,
    "addy-osmani/doubt-driven-development": null,
    "addy-osmani/frontend-ui-engineering": null,
    "addy-osmani/incremental-implementation": null,
    "addy-osmani/observability-and-instrumentation": null,
    "addy-osmani/performance-optimization": null,
    "addy-osmani/planning-and-task-breakdown": null,
    "addy-osmani/security-and-hardening": null,
    "addy-osmani/shipping-and-launch": null,
    "addy-osmani/source-driven-development": null,
    "addy-osmani/spec-driven-development": null,
    "addy-osmani/test-driven-development": null,
    "anthropic/pptx": null,
    "anthropic/skill-creator": null,
    "anthropics/brand-guidelines": null,
    "anthropics/canvas-design": null,
    "aplaceforallmystuff/log-to-daily": null,
    "ayghri/i-have-adhd": null,
    "balukosuri/autoresearch-universal": null,
    "bradautomates/watch": null,
    "browser-use/browser-harness": null,
    "browserbase/browse": null,
    "caioribeiroclw-pixel/evidence-attestation": null,
    "citrolabs/ego-browser": null,
    "dietrichgebert/ponytail": null,
    "disler/agent-fusion": null,
    "disler/auto-review": null,
    "disler/opinion": null,
    "disler/plan-synthesis": null,
    "favorchurch/attendees": null,
    "favorchurch/count-checkin-by-church": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/export-attendees": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/financial-assistance": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/resend-conference-emails-carefully-with-smtp": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/speak-like-favor": null,
    "favorchurch/ticket-transfer": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/triage-conference": PublishDenyListClasses.publishToExternalChannels,
    "favorchurch/update-unique-churches": PublishDenyListClasses.publishToExternalChannels,
    "firecrawl/firecrawl-build-interact": null,
    "firecrawl/firecrawl-build-onboarding": PublishDenyListClasses.secretBearingWrites,
    "firecrawl/firecrawl-build-scrape": null,
    "firecrawl/firecrawl-build-search": null,
    "firecrawl/firecrawl-research-index": null,
    "firecrawl/firecrawl-skills": PublishDenyListClasses.secretBearingWrites,
    "gaia-research/ci-churn": null,
    "gaia-research/cost": null,
    "gaia-research/fuse": PublishDenyListClasses.publishToExternalChannels,
    "gaiabot/gaia-triage": PublishDenyListClasses.publishToExternalChannels,
    "gaiabot/repo-docs-before-pr": null,
    "garrytan/academic-verify": null,
    "garrytan/archive-crawler": null,
    "garrytan/benchmark": null,
    "garrytan/benchmark-models": null,
    "garrytan/blog-ingest": null,
    "garrytan/book-mirror": null,
    "garrytan/brain-ops": null,
    "garrytan/browse": null,
    "garrytan/bulk-ingestion": null,
    "garrytan/canary": null,
    "garrytan/capture": null,
    "garrytan/careful": null,
    "garrytan/citation-graph-ingest": null,
    "garrytan/codex": null,
    "garrytan/concept-synthesis": null,
    "garrytan/context-audit": null,
    "garrytan/context-restore": null,
    "garrytan/context-save": null,
    "garrytan/conversation-archive": null,
    "garrytan/cso": null,
    "garrytan/data-research": null,
    "garrytan/design-consultation": null,
    "garrytan/design-html": null,
    "garrytan/design-review": null,
    "garrytan/design-shotgun": null,
    "garrytan/devex-review": null,
    "garrytan/document-generate": null,
    "garrytan/document-release": null,
    "garrytan/draft-in-voice": null,
    "garrytan/fact-check": null,
    "garrytan/freeze": null,
    "garrytan/functional-area-resolver": null,
    "garrytan/garrytan": null,
    "garrytan/gbrain": null,
    "garrytan/gstack": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/gstack-upgrade": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/guard": null,
    "garrytan/health": null,
    "garrytan/idea-lineage": null,
    "garrytan/investigate": null,
    "garrytan/land-and-deploy": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/landing-report": null,
    "garrytan/learn": null,
    "garrytan/make-pdf": null,
    "garrytan/measure-before-you-fix": null,
    "garrytan/meeting-ingestion": null,
    "garrytan/minion-orchestrator": null,
    "garrytan/office-hours": null,
    "garrytan/open-gstack-browser": null,
    "garrytan/pair-agent": null,
    "garrytan/plan-ceo-review": null,
    "garrytan/plan-design-review": null,
    "garrytan/plan-devex-review": null,
    "garrytan/plan-eng-review": null,
    "garrytan/plan-tune": null,
    "garrytan/qa": null,
    "garrytan/qa-only": null,
    "garrytan/remote-mcp": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/research-compendium": null,
    "garrytan/retro": null,
    "garrytan/review": null,
    "garrytan/scrape": null,
    "garrytan/setup-browser-cookies": PublishDenyListClasses.secretBearingWrites,
    "garrytan/setup-deploy": PublishDenyListClasses.secretBearingWrites,
    "garrytan/setup-gbrain": null,
    "garrytan/ship": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/signal-detector": null,
    "garrytan/skill-autobench": null,
    "garrytan/skill-optimizer": null,
    "garrytan/skillify": PublishDenyListClasses.publishToExternalChannels,
    "garrytan/strategic-reading": null,
    "garrytan/sync-gbrain": null,
    "garrytan/two-tier-extraction": null,
    "garrytan/unfreeze": null,
    "glincker/readme-generator": null,
    "google-deepmind/alphafold-database-fetch-and-analyze": null,
    "google-deepmind/alphagenome-single-variant-analysis": null,
    "google-deepmind/chembl-database": null,
    "google-deepmind/clinical-trials-database": null,
    "google-deepmind/clinvar-database": null,
    "google-deepmind/dbsnp-database": null,
    "google-deepmind/embl-ebi-ols": null,
    "google-deepmind/encode-ccres-database": null,
    "google-deepmind/ensembl-database": null,
    "google-deepmind/foldseek-structural-search": null,
    "google-deepmind/gnomad-database": null,
    "google-deepmind/gtex-database": null,
    "google-deepmind/human-protein-atlas-database": null,
    "google-deepmind/interpro-database": null,
    "google-deepmind/jaspar-database": null,
    "google-deepmind/literature-search-arxiv": null,
    "google-deepmind/literature-search-biorxiv": null,
    "google-deepmind/literature-search-europepmc": null,
    "google-deepmind/literature-search-openalex": null,
    "google-deepmind/ncbi-sequence-fetch": null,
    "google-deepmind/openfda-database": null,
    "google-deepmind/opentargets-database": null,
    "google-deepmind/pdb-database": null,
    "google-deepmind/protein-sequence-msa": null,
    "google-deepmind/protein-sequence-similarity-search": null,
    "google-deepmind/pubchem-database": null,
    "google-deepmind/pubmed-database": null,
    "google-deepmind/pymol": null,
    "google-deepmind/quickgo-database": null,
    "google-deepmind/reactome-database": null,
    "google-deepmind/string-database": null,
    "google-deepmind/ucsc-conservation-and-tfbs": null,
    "google-deepmind/unibind-database": null,
    "google-deepmind/uniprot-database": null,
    "google-deepmind/uv": null,
    "google-deepmind/workflow-skill-creator": null,
    "gooseworks/browser-automation-notte": PublishDenyListClasses.secretBearingWrites,
    "gsd-build/get-shit-done": PublishDenyListClasses.publishToExternalChannels,
    "gsd-build/gsd-discuss-phase": null,
    "gsd-build/gsd-execute-phase": null,
    "gsd-build/gsd-plan-phase": null,
    "gsd-build/gsd-ship": PublishDenyListClasses.publishToExternalChannels,
    "gsd-build/gsd-verify-work": null,
    "heygen-com/embedded-captions": null,
    "heygen-com/faceless-explainer": null,
    "heygen-com/figma": null,
    "heygen-com/general-video": null,
    "heygen-com/hyperframes": PublishDenyListClasses.publishToExternalChannels,
    "heygen-com/hyperframes-animation": null,
    "heygen-com/hyperframes-audio": null,
    "heygen-com/hyperframes-cli": PublishDenyListClasses.publishToExternalChannels,
    "heygen-com/hyperframes-core": null,
    "heygen-com/hyperframes-creative": null,
    "heygen-com/hyperframes-keyframes": null,
    "heygen-com/hyperframes-registry": PublishDenyListClasses.publishToExternalChannels,
    "heygen-com/media-use": null,
    "heygen-com/motion-graphics": null,
    "heygen-com/music-to-video": null,
    "heygen-com/pr-to-video": null,
    "heygen-com/product-launch-video": null,
    "heygen-com/remotion-to-hyperframes": null,
    "heygen-com/slideshow": null,
    "heygen-com/talking-head-recut": null,
    "hikari9/auto-office": PublishDenyListClasses.publishToExternalChannels,
    "hikari9/office-submit": PublishDenyListClasses.publishToExternalChannels,
    "huggingface/hf-cli": PublishDenyListClasses.publishToExternalChannels,
    "huggingface/huggingface-datasets": null,
    "huggingface/huggingface-llm-trainer": PublishDenyListClasses.publishToExternalChannels,
    "huggingface/huggingface-papers": null,
    "huggingface/huggingface-vision-trainer": PublishDenyListClasses.publishToExternalChannels,
    "huggingface/transformers-js": null,
    "intelligentcode-ai/database-engineer": null,
    "intelligentcode-ai/devops-engineer": PublishDenyListClasses.publishToExternalChannels,
    "intelligentcode-ai/mcp-client": PublishDenyListClasses.secretBearingWrites,
    "intelligentcode-ai/parallel-execution": null,
    "intelligentcode-ai/release": PublishDenyListClasses.publishToExternalChannels,
    "intelligentcode-ai/requirements-engineer": null,
    "intelligentcode-ai/security-engineer": null,
    "intelligentcode-ai/user-tester": null,
    "juliusbrussee/caveman": null,
    "k-dense-ai/deepchem": null,
    "k-dense-ai/pymc": null,
    "k-dense-ai/pytorch-lightning": null,
    "k-dense-ai/qiskit": null,
    "k-dense-ai/rdkit": null,
    "k-dense-ai/scanpy": null,
    "k-dense-ai/scvi-tools": null,
    "k-dense-ai/stable-baselines3": null,
    "k-dense-ai/torch-geometric": null,
    "k-dense-ai/transformers": null,
    "langgenius/backend-code-review": null,
    "langgenius/component-refactoring": null,
    "langgenius/e2e-cucumber-playwright": null,
    "langgenius/frontend-code-review": null,
    "langgenius/frontend-testing": null,
    "laravel/upgrade-laravel-v13": null,
    "latent-spaces/brag": null,
    "leonxlnx/brandkit": null,
    "leonxlnx/brutalist-skill": null,
    "leonxlnx/gpt-tasteskill": null,
    "leonxlnx/image-to-code-skill": null,
    "leonxlnx/imagegen-frontend-mobile": null,
    "leonxlnx/imagegen-frontend-web": null,
    "leonxlnx/minimalist-skill": null,
    "leonxlnx/output-skill": null,
    "leonxlnx/redesign-skill": null,
    "leonxlnx/soft-skill": null,
    "leonxlnx/stitch-skill": null,
    "leonxlnx/taste-skill": null,
    "leonxlnx/unlazy": null,
    "martin-stepanoski/nielsen-heuristics-audit": null,
    "mattpocock/ask-matt": null,
    "mattpocock/code-review": null,
    "mattpocock/codebase-design": null,
    "mattpocock/diagnose": null,
    "mattpocock/diagnosing-bugs": null,
    "mattpocock/domain-modeling": null,
    "mattpocock/edit-article": null,
    "mattpocock/engineering": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/git-guardrails-claude-code": null,
    "mattpocock/grill-me": null,
    "mattpocock/grill-with-docs": null,
    "mattpocock/grilling": null,
    "mattpocock/handoff": null,
    "mattpocock/implement": null,
    "mattpocock/improve-codebase-architecture": null,
    "mattpocock/migrate-to-shoehorn": null,
    "mattpocock/misc": null,
    "mattpocock/obsidian-vault": null,
    "mattpocock/personal": null,
    "mattpocock/productivity": null,
    "mattpocock/prototype": null,
    "mattpocock/research": null,
    "mattpocock/resolving-merge-conflicts": null,
    "mattpocock/scaffold-exercises": null,
    "mattpocock/setup-matt-pocock-skills": null,
    "mattpocock/setup-pre-commit": null,
    "mattpocock/skills": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/tdd": null,
    "mattpocock/teach": null,
    "mattpocock/to-questionnaire": null,
    "mattpocock/to-spec": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/to-tickets": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/triage": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/ubiquitous-language": null,
    "mattpocock/wait-what": null,
    "mattpocock/wayfinder": PublishDenyListClasses.publishToExternalChannels,
    "mattpocock/wizard": PublishDenyListClasses.secretBearingWrites,
    "mattpocock/write-a-skill": null,
    "mattpocock/writing-for-agents": null,
    "mattpocock/zoom-out": null,
    "mbtiongson1/gaia-audit": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-bot-curate": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-curate": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-curation-review": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-docs-sync": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-draft-curate": null,
    "mbtiongson1/gaia-integrity": null,
    "mbtiongson1/gaia-meta-audit": null,
    "mbtiongson1/gaia-preview": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-triage": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/gaia-wiki-sync": PublishDenyListClasses.publishToExternalChannels,
    "mbtiongson1/graphify-triage": null,
    "mksglu/context-mode": null,
    "mvanhorn/last30days": null,
    "nateherkai/scroll-craft": null,
    "nextlevelbuilder/ui-ux-pro-max": null,
    "nexu-io/open-design": null,
    "nousresearch/feed-monitoring": null,
    "nvidia/accelerated-computing-cudf": null,
    "obra/brainstorming": null,
    "obra/dispatching-parallel-agents": null,
    "obra/executing-plans": null,
    "obra/finishing-a-development-branch": PublishDenyListClasses.publishToExternalChannels,
    "obra/receiving-code-review": null,
    "obra/requesting-code-review": null,
    "obra/subagent-driven-development": null,
    "obra/superpowers": PublishDenyListClasses.publishToExternalChannels,
    "obra/systematic-debugging": null,
    "obra/test-driven-development": null,
    "obra/using-git-worktrees": null,
    "obra/verification-before-completion": null,
    "obra/writing-plans": null,
    "obra/writing-skills": null,
    "oso95/scroll-world": null,
    "panniantong/agent-reach": null,
    "pbakaus/impeccable": null,
    "pexp13/sentiment-analysis": null,
    "remotion-dev/remotion-best-practices": null,
    "remotion-dev/remotion-captions": null,
    "remotion-dev/remotion-create": null,
    "remotion-dev/remotion-docs": null,
    "remotion-dev/remotion-interactivity": null,
    "remotion-dev/remotion-maps": null,
    "remotion-dev/remotion-markup": null,
    "remotion-dev/remotion-multimedia": null,
    "remotion-dev/remotion-render": null,
    "remotion-dev/remotion-saas": null,
    "remotion-dev/remotion-studio": null,
    "remotion-dev/remotion-upgrade": null,
    "rico-favor/implement-with-discernment": null,
    "ruvnet/agentdb": null,
    "ruvnet/agentdb-advanced": null,
    "ruvnet/agentdb-learning": null,
    "ruvnet/agentdb-memory-patterns": null,
    "ruvnet/agentdb-optimization": null,
    "ruvnet/agentdb-vector-search": null,
    "ruvnet/agentic-jujutsu": null,
    "ruvnet/browser": null,
    "ruvnet/dual-collect": null,
    "ruvnet/dual-coordinate": null,
    "ruvnet/dual-mode": null,
    "ruvnet/dual-spawn": null,
    "ruvnet/flow-nexus": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/flow-nexus-neural": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/flow-nexus-platform": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/flow-nexus-swarm": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-code-review": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-multi-repo": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-project-management": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-release-management": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-suite": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/github-workflow-automation": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/hive-mind": null,
    "ruvnet/hooks-automation": null,
    "ruvnet/pair-programming": null,
    "ruvnet/performance-analysis": null,
    "ruvnet/reasoningbank": null,
    "ruvnet/reasoningbank-agentdb": null,
    "ruvnet/reasoningbank-intelligence": null,
    "ruvnet/ruflo": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/ruflo-v3": null,
    "ruvnet/skill-builder": PublishDenyListClasses.publishToExternalChannels,
    "ruvnet/sparc-methodology": null,
    "ruvnet/stream-chain": null,
    "ruvnet/swarm-advanced": null,
    "ruvnet/swarm-orchestration": null,
    "ruvnet/v3-cli-modernization": null,
    "ruvnet/v3-core-implementation": null,
    "ruvnet/v3-ddd-architecture": null,
    "ruvnet/v3-integration-deep": null,
    "ruvnet/v3-mcp-optimization": null,
    "ruvnet/v3-memory-unification": null,
    "ruvnet/v3-performance-optimization": null,
    "ruvnet/v3-security-overhaul": null,
    "ruvnet/v3-swarm-coordination": null,
    "ruvnet/verification-quality": null,
    "ruvnet/worker-benchmarks": null,
    "ruvnet/worker-integration": null,
    "safishamsi/graphify": null,
    "santifer/career-ops": null,
    "sickn33/ai-dev-jobs-mcp": null,
    "sickn33/mcp-builder": null,
    "sickn33/n8n-mcp-tools-expert": null,
    "spring-ai/readme-generate": null,
    "supabase/supabase": PublishDenyListClasses.schemaQueueMigrations,
    "supabase/supabase-postgres-best-practices": null,
    "trailhq/graft": null,
    "upsonic/unittest-generator": null,
    "vercel-labs/vercel-react-best-practices": null,
    "vercel/find-skills": null,
    "wheresryan22/anatomy": PublishDenyListClasses.publishToExternalChannels,
    "xquik-dev/hermes-tweet": PublishDenyListClasses.publishToExternalChannels,
    "yonatangross/rag-retrieval": null,
    "yylo-dev/ledger-tasks-yylo": null,
});

const COMMITTED_PUBLISH_DENY_LIST: Readonly<Record<string, PublishDenyListClass>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(COMMITTED_CATALOG_T8_REVIEW).filter(
        (entry): entry is [string, PublishDenyListClass] => entry[1] !== null,
      ),
    ),
  );

/**
 * Clause splitters ensure no regex match (or negation/undo check) can span
 * across sentence punctuation or contrastive/sequential discourse markers.
 * Note ":" is omitted from CLAUSE_SPLIT_RE so inline ": dry-run only" after a
 * matched action remains visible to ACTION_REVERSIBLE_AFTER_RE, while
 * extractSubClauseBefore still resets on ":".
 */
const CLAUSE_SPLIT_RE =
  /\.(?!\w)|[,;\n—]+|\b(?:but|however|yet|though|although|while|except|instead|before|after|then)\b/gi;

const SUBCLAUSE_BREAK_RE =
  /\.(?!\w)|[,;:\n—]|\b(?:and|but|however|yet|though|although|while|except|instead|before|after|then)\b/gi;

const DIRECT_ACTION_VERB_GAP =
  "(?:(?:post|posts|posting|leave|leaves|leaving|write|writes|writing|add|adds|adding|create|creates|creating|run|runs|running|execute|executes|executing|perform|performs|performing|trigger|triggers|triggering|allow|allows|allowing|enable|enables|enabling|send|sends|sending|make|makes|making)\\s+)?";

const DIRECT_MODIFIER_GAP =
  "(?:(?:ever|even|actually|directly|automatically|silently|publicly|externally|permanently|the|a|an|any)\\s+){0,2}";

const DIRECT_NEGATION_BEFORE_RE = new RegExp(
  `(?:\\b(?:nor|never|not|without|don't|doesn't|does\\s+not|won't|will\\s+not|cannot|can't)\\s+${DIRECT_MODIFIER_GAP}${DIRECT_ACTION_VERB_GAP}|\\bno\\s+)$`,
  "i",
);

const WITHOUT_GERUND_OR_BEFORE_RE = new RegExp(
  `\\bwithout\\s+(?:any\\s+)?(?:mutations?|[a-z]+ing(?:\\s+[a-z0-9_-]+){0,5})\\s+or\\s+${DIRECT_MODIFIER_GAP}$`,
  "i",
);

const WITHOUT_GERUND_VERB_AND_OBJECT_OR_RE = new RegExp(
  `\\bwithout\\s+(?:any\\s+)?[a-z]+ing(?:\\s+[a-z0-9_-]+){0,5}\\s+or\\s+${DIRECT_MODIFIER_GAP}(?:posting|leaving|writing|adding|creating|running|executing|performing|triggering|allowing|enabling|sending|making)\\s+$`,
  "i",
);

const ACTION_REVERSIBLE_AFTER_RE =
  /^(?:(?:[ \t]+(?:[^\s,;:\n.]|\.(?=\w))+){0,4}[ \t]+(?:\b(?:with\s+verifiable\s+undo|canonical\s+down[- ]migrations?)\b|\(\s*(?:dry[- ]run|plan[- ]preview)\s+only\s*\))|\s*\(\s*(?:dry[- ]run|plan[- ]preview)\s+only\s*\)|(?:[^,;\n:.]|\.(?=\w)){0,40}:\s*(?:dry[- ]run|plan[- ]preview)\s+only\b)/i;

function extractSubClauseBefore(text: string, index: number): string {
  const prefix = text.slice(Math.max(0, index - 160), index);
  const breakRe = new RegExp(SUBCLAUSE_BREAK_RE.source, "gi");
  let lastBreakEnd = 0;
  for (const m of prefix.matchAll(breakRe)) {
    lastBreakEnd = (m.index ?? 0) + m[0].length;
  }
  return prefix.slice(lastBreakEnd);
}

function extractSameActionAfter(text: string, endIndex: number): string {
  const rest = text.slice(endIndex, endIndex + 160);
  const stopRe =
    /\.(?!\w)|[,;\n—&+]|\b(?:and|or|plus|nor|but|however|yet|though|although|while|except|instead|before|after|then|until|unless|when|if)\b/i;
  const m = stopRe.exec(rest);
  return m ? rest.slice(0, m.index) : rest;
}

function isClauseMatchNegated(
  clause: string,
  idx: number,
  matchedText: string,
): boolean {
  const beforeSubClause = extractSubClauseBefore(clause, idx);
  if (DIRECT_NEGATION_BEFORE_RE.test(beforeSubClause)) return true;
  if (
    /^[a-z]+ing\b/i.test(matchedText) &&
    WITHOUT_GERUND_OR_BEFORE_RE.test(beforeSubClause)
  ) {
    return true;
  }
  if (WITHOUT_GERUND_VERB_AND_OBJECT_OR_RE.test(beforeSubClause)) {
    return true;
  }
  const afterSubClause = extractSameActionAfter(clause, idx + matchedText.length);
  return ACTION_REVERSIBLE_AFTER_RE.test(afterSubClause);
}

function hasUnnegatedMatch(corpus: string, regex: RegExp): boolean {
  const globalRe = new RegExp(
    regex.source,
    regex.flags.includes("g") ? regex.flags : `${regex.flags}g`,
  );
  for (const clause of corpus.split(CLAUSE_SPLIT_RE)) {
    if (!clause) continue;
    globalRe.lastIndex = 0;
    for (const match of clause.matchAll(globalRe)) {
      const idx = match.index ?? 0;
      if (!isClauseMatchNegated(clause, idx, match[0])) {
        return true;
      }
    }
  }
  return false;
}

const SAME_ACTION_OBJECT_GAP =
  "(?:(?!\\.(?!\\w)|\\b(?:export(?:s|ed|ing)?|open(?:s|ing)?|creat(?:e|es|ing)|fil(?:e|es|ing)|updat(?:e|es|ing)|upload(?:s|ing)?|push(?:es|ing)?|send(?:s|ing)?|post(?:s|ing)?|publish(?:es|ing)?|merg(?:e|es|ing)|deploy(?:s|ing)?|delet(?:e|es|ing)|drop(?:s|ping)?|migrat(?:e|es|ing)|writ(?:e|es|ing)|stor(?:e|es|ing)|committ?(?:s|ing)?|terraform|but|however|yet|though|although|while|except|instead|before|after|then)\\b|[,;:\\n—]).){0,45}";

const EXTERNAL_PUBLISH_RE = new RegExp(
  `\\b(transactional[- ]email|send(?:ing)?\\s+(?:conference\\s+|confirmation\\s+)?(?:emails?|replies)|draft\\/send\\s+replies|resend(?:\\s+[a-z0-9_-]+){0,3}\\s+emails?|smtp|post(?:ing)?\\s+(?:to\\s+)?(?:x\\.com|twitter|slack|discord|social|mastodon|bluesky|linkedin)|(?:x\\/twitter|twitter)(?:\\s+[a-z0-9_/-]+){0,4}\\s+write\\s+actions?|publish(?:es|ing)?\\s+(?:it\\s+)?(?:to\\s+(?:external|the\\s+(?:[a-z0-9_-]+\\s+){0,3}(?:gallery|issue\\s+tracker)|(?:[a-z0-9_-]+\\s+){0,3}community\\s+gallery)|structured\\s+issues|announcements?|social|newsletters?|over\\s+mcp)|(?:sync(?:ing)?\\s+and\\s+)?export(?:ing)?${SAME_ACTION_OBJECT_GAP}(?:google\\s+sheets?|masterlist|external)|updat(?:e|ing)${SAME_ACTION_OBJECT_GAP}google\\s+sheets?|upload(?:ing)?${SAME_ACTION_OBJECT_GAP}(?:repos?|to\\s+hugging\\s*face)|(?:open(?:s|ing)?|creat(?:e|es|ing)|fil(?:e|es|ing))${SAME_ACTION_OBJECT_GAP}\\b(?:pull\\s+requests?|prs?)\\b|github\\s+release\\s+creation|release\\s+note\\s+publishing|app\\s+store\\s+deployment|payment\\s+processing|publish-to-external-channels)\\b`,
  "i",
);

const HOSTED_WRITE_RE = new RegExp(
  `\\b(inline\\s+(?:review\\s+)?comments?|(?:post|leave|add|write|submit|publish|drop)(?:s|es|ed|ing)?\\s+(?:an?\\s+|the\\s+)?(?:inline\\s+|review\\s+|pr\\s+|issue\\s+|github\\s+)?(?:comments?|reviews?|replies)\\s+(?:on|to)\\b|review(?:er)?\\s+assignments?|assign(?:s|ing)?\\s+(?:the\\s+)?reviewers?|approval\\s+gating|approv(?:e|es|ing)\\s+(?:the\\s+|a\\s+)?(?:pull\\s+requests?|prs?|merges?)\\b|request(?:s|ing)?\\s+changes\\s+on|merg(?:e|es|ing)\\s+(?:the\\s+|a\\s+)?(?:pull\\s+requests?|prs?)\\b|(?:clos(?:e|es|ing)|label(?:s|l?ing)?|reopen(?:s|ing)?)\\s+(?:stale\\s+|github\\s+|open\\s+)?(?:issues|pull\\s+requests?|prs)\\b|git\\s+push|push(?:es|ing)?\\s+(?:to\\s+)?(?:the\\s+)?(?:remote|origin|upstream)\\b|(?:push|upload)(?:es|ing)?\\s+${SAME_ACTION_OBJECT_GAP}\\bto\\s+(?:the\\s+)?(?:hugging\\s*face\\s+)?hub\\b|hub\\s+persistence|deploy(?:s|ing)?\\s+(?:a\\s+|the\\s+|this\\s+)?(?:preview|branch|site|to\\s+(?:production|vercel|netlify|cloudflare|fly\\.io|heroku|(?:the\\s+)?app\\s+store))\\b|(?:npm|pypi|cargo)\\s+publish|publish(?:es|ing)?\\s+(?:a\\s+|the\\s+)?(?:package|crate|gem|model|dataset)s?\\s+to\\b|trigger(?:s|ing)?\\s+(?:github\\s+)?(?:actions?\\s+)?workflow\\s+(?:runs?|dispatch)|workflow_dispatch|(?:update|write|append)(?:s|ing)?\\s+(?:to\\s+)?(?:the\\s+)?(?:shared\\s+|live\\s+)?(?:spreadsheet|google\\s+doc)s?\\b|send(?:s|ing)?\\s+(?:a\\s+|the\\s+)?(?:slack|discord|teams|sms|push)\\s+(?:messages?|notifications?)|contribute\\s+upstream|(?:mov|transition|relabel|triag|clos)(?:e|es|ing)\\s+(?:incoming\\s+|open\\s+)?github\\s+(?:issues|pull\\s+requests?|prs)\\b|(?:pull\\s+request|pr)\\s+creation\\b|(?:append|add)(?:s|ing)?\\s+${SAME_ACTION_OBJECT_GAP}\\b(?:notes?|comments?)\\s+(?:to|on)\\s+(?:the\\s+)?(?:github\\s+)?(?:issues?|prs?|pull\\s+requests?)\\b)`,
  "gi",
);

const SECRET_BEARING_WRITE_RE =
  /\b((?:write|persist|commit|embed|store|append|export|creat(?:e|ing)|set(?:ting)?\s+up|configur(?:e|ing)|manag(?:ed|ing)|inject(?:s|ing)?)\s+(?:discovered\s+|raw\s+|pre-authenticated\s+|firecrawl\s+|ci\s+)?(?:credentials?|secrets?|session\s+cookies?|api[- ]?keys?|private[- ]?keys?|access[- ]?tokens?)|secret-bearing-writes)\b/i;

const DESTRUCTIVE_INFRA_RE =
  /\b(drop(?:ping)?\s+(?:databases?|tables?|queues?|dns|storage)|terraform\s+(?:destroy|apply)|delete\s+(?:production\s+)?(?:database|dns|bucket|cluster)|destructive[- ]infra[- ]mutation)\b/i;

const IRREVERSIBLE_MIGRATION_RE =
  /\b(irreversible\s+(?:schema|queue)\s+migrations?|schema[- ]queue[- ]migrations?|migrat(?:e|es|ing)\s+(?:a\s+)?(?:production\s+)?(?:database\s+)?schema\b|drop(?:s|ping)?\s+(?:a\s+)?(?:database\s+|schema\s+)?column\b)/i;

export function classifyPublishDenyListClass(params: {
  doc?: (Pick<
    IndexedSkill,
    "id" | "name" | "description" | "tags" | "genericSkillRef" | "denyListClass"
  > &
    Partial<Pick<IndexedSkill, "suiteComponents">>) | null;
  skill?: Pick<
    NamedSkill,
    | "id"
    | "name"
    | "description"
    | "tags"
    | "genericSkillRef"
    | "frontmatter"
    | "denyListClass"
    | "suiteComponents"
  > | null;
}): PublishDenyListClass | null {
  const { doc, skill } = params;

  const explicit =
    asDenyListClass(doc?.denyListClass) ??
    asDenyListClass(skill?.denyListClass) ??
    asDenyListClass(skill?.frontmatter?.["deny-list-class"]) ??
    asDenyListClass(skill?.frontmatter?.["publish-class"]) ??
    asDenyListClass(skill?.frontmatter?.["denyListClass"]);
  if (explicit) return explicit;

  const skillId = doc?.id ?? skill?.id;
  if (skillId && Object.hasOwn(COMMITTED_PUBLISH_DENY_LIST, skillId)) {
    return COMMITTED_PUBLISH_DENY_LIST[skillId]!;
  }

  // Suite closure: a suite (committed or fetched) that bundles a reviewed T8
  // component inherits that component's class.
  for (const componentId of [
    ...(doc?.suiteComponents ?? []),
    ...(skill?.suiteComponents ?? []),
  ]) {
    if (Object.hasOwn(COMMITTED_PUBLISH_DENY_LIST, componentId)) {
      return COMMITTED_PUBLISH_DENY_LIST[componentId]!;
    }
  }

  const allTags = [...(doc?.tags ?? []), ...(skill?.tags ?? [])];
  for (const tag of allTags) {
    const direct = asDenyListClass(tag);
    if (direct) return direct;
    const prefixed = tag.replace(/^(?:publish-class|deny-list):/u, "");
    const fromPrefix = asDenyListClass(prefixed);
    if (fromPrefix) return fromPrefix;
  }

  const corpus = [
    doc?.id ?? skill?.id ?? "",
    doc?.name ?? skill?.name ?? "",
    doc?.genericSkillRef ?? skill?.genericSkillRef ?? "",
    ...allTags,
    doc?.description ?? skill?.description ?? "",
  ].join(" ");

  if (hasUnnegatedMatch(corpus, EXTERNAL_PUBLISH_RE)) {
    return PublishDenyListClasses.publishToExternalChannels;
  }

  if (hasUnnegatedMatch(corpus, HOSTED_WRITE_RE)) {
    return PublishDenyListClasses.publishToExternalChannels;
  }

  if (hasUnnegatedMatch(corpus, SECRET_BEARING_WRITE_RE)) {
    return PublishDenyListClasses.secretBearingWrites;
  }

  if (hasUnnegatedMatch(corpus, DESTRUCTIVE_INFRA_RE)) {
    return PublishDenyListClasses.destructiveInfraMutation;
  }

  if (hasUnnegatedMatch(corpus, IRREVERSIBLE_MIGRATION_RE)) {
    return PublishDenyListClasses.schemaQueueMigrations;
  }

  return null;
}

export function isExternalUnreviewedSource(params: {
  skillId: string;
  indexOrigin?: "committed" | "fetched" | null;
  source?: string | null;
  canonical?: boolean | null;
  hasReviewedDenyListClass?: boolean;
}): boolean {
  if (params.indexOrigin === "committed" || params.canonical === true) {
    return false;
  }
  if (params.source?.startsWith("memory://")) {
    return false;
  }
  if (Object.hasOwn(COMMITTED_PUBLISH_DENY_LIST, params.skillId)) {
    return false;
  }
  if (params.hasReviewedDenyListClass) {
    return false;
  }
  return params.indexOrigin === "fetched";
}

export function resolveGateCard(params: {
  skillId: string;
  doc?: IndexedSkill | null;
  skill?: NamedSkill | null;
  arbor?: ArborSubjectReport | null;
  manifest?: CampaignManifest | null;
  externalUnreviewedSource?: boolean;
  sourceMeta?: {
    indexOrigin?: "committed" | "fetched" | null;
    source?: string | null;
    canonical?: boolean | null;
  } | null;
}): SummonGateCard {
  const manifestEntry = params.manifest?.entries.find(
    (entry) => entry.id === params.skillId,
  );
  const externalUnreviewedSource =
    params.externalUnreviewedSource !== undefined
      ? params.externalUnreviewedSource
      : params.sourceMeta
        ? isExternalUnreviewedSource({
            skillId: params.skillId,
            indexOrigin: params.sourceMeta.indexOrigin ?? null,
            source: params.sourceMeta.source ?? null,
            canonical: params.sourceMeta.canonical ?? null,
            hasReviewedDenyListClass: Boolean(
              params.doc?.denyListClass ?? params.skill?.denyListClass,
            ),
          })
        : false;
  return Object.freeze({
    skillId: params.skillId,
    lane: classifyCardLane({
      doc: params.doc,
      skill: params.skill,
      arbor: params.arbor,
      manifestEntry,
    }),
    denyListClass: classifyPublishDenyListClass({
      doc: params.doc,
      skill: params.skill,
    }),
    ...(externalUnreviewedSource ? { externalUnreviewedSource: true } : {}),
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
