export {
  DEFAULT_SKILL_SOURCE,
  resolveSkillSource,
  treeProjectionUrls,
} from "./data/configured-source.js";
export type {
  ResolveSkillSourceOptions,
  SkillSourceResolution,
} from "./data/configured-source.js";
export {
  GithubFleetSource,
  checkoutGithubFleet,
  readSkillFrontmatter,
  readVerifiedSkillFrontmatter,
} from "./data/fleet-source.js";
export {
  FileInstallabilitySource,
  GaiaInstallabilityAdapter,
  HttpInstallabilitySource,
  StaticInstallabilitySource,
  parseInstallabilityProjection,
  sourceRouteFromUrl,
} from "./data/installability.js";
export type {
  GaiaInstallabilityAdapterOptions,
  InstallabilityAdapterResult,
  InstallabilityAdapterStatus,
  InstallabilityContextFor,
  InstallabilitySource,
  InstallabilitySourceContext,
} from "./data/installability.js";
export type {
  GithubFleetCheckout,
  GithubFleetSourceOptions,
} from "./data/fleet-source.js";
export {
  DEFAULT_GENERIC_REGISTRY_URL,
  DEFAULT_NAMED_REGISTRY_URL,
  GaiaDataError,
  HttpGaiaRegistrySource,
  InMemoryGaiaRegistrySource,
  resolveConfiguredRegistryUrl,
} from "./data/source.js";
export type {
  GaiaRegistrySource,
  HttpGaiaRegistrySourceOptions,
} from "./data/source.js";
export * from "./domain/types.js";
export { createSkillSummonMcpServer } from "./mcp/server.js";
export { ZERO_CUT_ENV, ZERO_CUT_REFUSAL, ZERO_CUT_SETTING_ENV, normalizeZeroCut, zeroCutFromEnv } from "./zero-cut.js";
export type { ZeroCut } from "./zero-cut.js";
export type {
  CreateSkillSummonMcpServerOptions,
  SummonRequestProvenanceResolver,
} from "./mcp/server.js";
export {
  SKILLS_EXTENSION_ID,
  SKILL_RESOURCE_TEMPLATE,
  skillUri,
} from "./mcp/skills.js";
export type {
  DescribeSkill,
  ReadSkillResource,
  SkillEntry,
  SkillResourceManifestEntry,
  SkillResourceRead,
} from "./mcp/skills.js";
export { GaiaService } from "./service.js";
export type { GaiaServiceOptions } from "./service.js";
export { VERSION } from "./version.js";
export {
  ULTRA_DIR,
  ULTRA_PLAN_JSON,
  ULTRA_PLAN_MD,
  ULTRA_STATUS,
  ULTRA_TRACE,
  appendUltra,
  loadUltra,
  withUltraLock,
  type UltraAppend,
  type UltraLoad,
} from "./ultra/store.js";
export {
  attribution,
  askApproval,
  askLocalSource,
  askPick,
  askWiden,
  MULTIPLEXER_ENV_VARS,
  TEST_DRIVER_ENV,
  type ElicitationClient,
  type ElicitationRequest,
  type ElicitationResponse,
} from "./ultra/operator.js";
export {
  classifyCardLane,
  evaluateUltraGate,
  isExternalUnreviewedSource,
  resolveGateCard,
  type GateCardLane,
  type GateRequestPath,
  type SummonGateCard,
  type UltraGateDecision,
} from "./ultra/gate.js";
export { buildPlan, parsePlanInput, planSha256, reconnoitre, type ReconCard, type ReconResult } from "./ultra/plan.js";
export {
  CAMPAIGN_TOOL_NAME,
  CAMPAIGN_TOOL_TITLE,
  CAMPAIGN_TOOL_DESCRIPTION,
  campaignInputSchema,
  executeCampaignTool,
  getCampaignToolInputJsonSchema,
  measureCampaignToolStandingDose,
  nextBody,
  registerCampaignTool,
  type CampaignToolContext,
} from "./ultra/tool.js";
