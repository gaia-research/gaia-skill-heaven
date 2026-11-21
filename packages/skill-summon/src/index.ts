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
export { ZERO_CUT_ENV, ZERO_CUT_REFUSAL, normalizeZeroCut, zeroCutFromEnv } from "./zero-cut.js";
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
  CAMPAIGN_DIR_NAME,
  CAMPAIGN_TRACE_FILE,
  CAMPAIGN_EVIDENCE_FILE,
  CAMPAIGN_STATUS_FILE,
  CAMPAIGN_GOAL_FILE,
  CAMPAIGN_RECON_FILE,
  CAMPAIGN_CHARTER_FILE,
  CAMPAIGN_OPERATOR_LOG_FILE,
  CAMPAIGN_UNITS_FILE,
  CAMPAIGN_RECEIPTS_FILE,
  CAMPAIGN_INCIDENTS_FILE,
  CampaignStore,
  computeCharterCoreSha256,
  computeCharterStrategySha256,
  computeIncidentRecordSha256,
  computeIncidentsStoreSha256,
  findQueuedConvergenceVerifyUnitIds,
  formatCharterSha256Clause,
  getActiveIncidentCoveredUnitIds,
  getCoveredUnitIdsForIncidentId,
  parseCampaignGoalContract,
  parsePersistedCampaignIncidentsStore,
  parsePersistedIncidentPacket,
  stripSelfCharterShaClause,
  type CampaignCharterArsenalItem,
  type CampaignCharterAuthoritySplit,
  type CampaignCharterTemplate,
  type CampaignGoalContract,
  type CampaignStoreAppendResult,
  type CampaignStoreLoadOptions,
  type PersistedCampaignCharterStrategy,
  type PersistedCampaignIncidentsStore,
  type PersistedConvergenceIncidentRecord,
  type PersistedIncidentOption,
  type PersistedIncidentPacket,
} from "./campaign/store.js";
export {
  CHARTER_AUTHORITY_SPLIT_TEMPLATE,
  buildCharterTemplate,
  executePropose,
  parseCharterProposalInput,
  type CampaignProposeResult,
  type CharterArsenalProposalItem,
  type CharterProposalInput,
} from "./campaign/ops/propose.js";
export {
  executeOperatorAmend,
  executeOperatorAnswer,
  executeOperatorDecide,
  executeOperatorStop,
  inspectOperatorEnvironment,
  type ElicitationClient,
  type ElicitationFormRequest,
  type ElicitationResponse,
  type OperatorAnswerOptions,
  type OperatorAnswerResult,
  type OperatorCharterAmendment,
  type OperatorDecisionOptions,
  type OperatorDecisionResult,
  type OperatorEnvironment,
  type OperatorLogEntry,
} from "./campaign/operator.js";
export {
  buildCampaignDigest,
  collectAllUnplannedSummons,
  collectUnshownUnplannedSummons,
  readSessionCampaignDigest,
  executeStatus,
  type CampaignDigest,
  type CampaignRefusalError,
  type CampaignStatusResult,
  type UnplannedSummonSummary,
} from "./campaign/ops/status.js";
export {
  collectUnplannedSummonsSinceLastCheckpoint,
  executeCheckpoint,
  loadOrInitializeWorkUnitQueue,
  type CampaignCheckpointResult,
} from "./campaign/ops/checkpoint.js";
export {
  renderCampaignFinalReport,
  renderUnplannedSummonsLines,
  renderUnplannedSummonsSection,
} from "./campaign/render.js";
export {
  classifyCardLane,
  classifyPublishDenyListClass,
  evaluateSummonGate,
  isExternalUnreviewedSource,
  resolveActiveWorkUnit,
  resolveGateCard,
  type GateCardLane,
  type GateRequestPath,
  type SummonGateCard,
  type SummonGateDecision,
  type SummonGateInput,
  type SummonGateUnit,
} from "./campaign/gate.js";
export {
  executeIncident,
  parseConvergenceIncidentPacket,
  checkIncidentPreparationInTrace,
  type CampaignIncidentResult,
  type IncidentPreparationCheck,
} from "./campaign/ops/incident.js";
export {
  executeNext,
  type CampaignNextResult,
} from "./campaign/ops/next.js";
export {
  executeReport,
  type CampaignReportResult,
} from "./campaign/ops/report.js";
export {
  normalizeGoalContractInput,
  executeOpen,
  type CampaignOpenResult,
} from "./campaign/ops/open.js";
export {
  executeRecon,
  readPersistedReconRecord,
  type CampaignReconRecord,
  type ReconGapRecord,
  type ReconCandidateCard,
  type ReconGapRefusal,
  type ReconLaneClassification,
  type ReconCandidateLaneLens,
  type ReconFreshnessLens,
  type ReconCandidateInstallabilityLens,
  type ReconGapInstallabilityLens,
  type ReconCandidateArborLens,
  type ReconCandidateGraphLens,
  type ReconGapArborLens,
  type ReconGapGraphLens,
  type CampaignReconResult,
} from "./campaign/ops/recon.js";
export {
  CONTROL_STRATEGY_GROUP_ID,
  CONTROL_STRATEGY_GROUP_TITLE,
  DECLARED_NOT_MEASURED_GROUP_ID,
  DECLARED_NOT_MEASURED_GROUP_TITLE,
  INCIDENT_PACKET_GROUP_ID,
  INCIDENT_PACKET_GROUP_TITLE,
  buildControlStrategyGroup,
  buildDeclaredNotMeasuredGroup,
  buildIncidentPacketGroup,
  createManifestRenderGroup,
  renderCampaignManifest,
  renderCampaignManifestLines,
  renderControlStrategy,
  renderControlStrategyLines,
  renderIncidentPacket,
  renderIncidentPacketLines,
  renderManifestEntry,
  renderManifestEntryLenses,
  renderManifestGap,
  renderManifestGroup,
  withManifestGroup,
  type ControlStrategyRenderInput,
  type IncidentPacketRenderInput,
  type ManifestGroupBuilder,
  type ManifestRenderGroup,
  type RenderCampaignManifestOptions,
} from "./campaign/render.js";
export {
  CAMPAIGN_TOOL_NAME,
  CAMPAIGN_TOOL_TITLE,
  CAMPAIGN_TOOL_DESCRIPTION,
  campaignInputSchema,
  getCampaignToolInputJsonSchema,
  measureCampaignToolStandingDose,
  executeCampaignTool,
  registerCampaignTool,
  type CampaignToolStandingDose,
} from "./campaign/tool.js";
