/** Campaign control values live here; consumers use named members, never offsets. */
export const CampaignStates = Object.freeze({
  unarmed: "UNARMED",
  recon: "RECON",
  decisions: "DECISIONS",
  executing: "EXECUTING",
  convergence: "CONVERGENCE",
  completed: "COMPLETED",
  stoppedByUser: "STOPPED_BY_USER",
  stoppedByPolicy: "STOPPED_BY_POLICY",
  blocked: "BLOCKED",
  failedSafe: "FAILED_SAFE",
  endedWithSession: "ENDED_WITH_SESSION",
} as const);
export const CampaignDecisions = Object.freeze({
  hold: "HOLD",
  explore: "EXPLORE",
  recover: "RECOVER",
  reopen: "REOPEN",
  checkpoint: "CHECKPOINT",
  close: "CLOSE",
  stop: "STOP",
  recon: "RECON",
  decisions: "DECISIONS",
  convergence: "CONVERGENCE",
} as const);
export const OperatorVerbs = Object.freeze({
  decide: "decide", amend: "amend", answer: "answer", checkpoint: "checkpoint", stop: "stop",
} as const);
export const AgentOps = Object.freeze({
  open: "open", recon: "recon", propose: "propose", next: "next", report: "report", incident: "incident", summon: "summon", status: "status",
} as const);
export const EngineOps = Object.freeze({
  verify: "verify", complete: "complete", policyStop: "policy-stop", block: "block", fail: "fail", sessionEnd: "session-end",
} as const);
export const DecisionActions = Object.freeze({ approve: "approve", decline: "decline" } as const);
export const OPERATOR_ATTRIBUTION = "terminal-input, unauthenticated" as const;
export const OPERATOR_CHANNEL_MCP_ELICITATION = "mcp-elicitation" as const;
export const MULTIPLEXER_ENV_VARS = Object.freeze(["HERDR_ENV", "HERDR_SOCKET_PATH", "TMUX"] as const);
export const OPERATOR_MULTIPLEXED_OPT_IN_ENV = "SKILL_ULTRA_MULTIPLEXED_DECISIONS" as const;
export const OPERATOR_MULTIPLEXED_OPT_IN_VALUE = "accept-risk" as const;
export const ElicitationActions = Object.freeze({ accept: "accept", decline: "decline", cancel: "cancel" } as const);
export const OperatorDecisionChoices = Object.freeze({
  approve: DecisionActions.approve,
  amend: OperatorVerbs.amend,
  decline: DecisionActions.decline,
} as const);
export const UltraSubcommands = Object.freeze({
  decide: OperatorVerbs.decide,
  amend: OperatorVerbs.amend,
  answer: OperatorVerbs.answer,
  status: AgentOps.status,
  stop: OperatorVerbs.stop,
} as const);
export const ULTRA_SUBCOMMANDS = Object.freeze(Object.values(UltraSubcommands));
export const CAMPAIGN_STATES = Object.freeze(Object.values(CampaignStates));
export const CAMPAIGN_DECISIONS = Object.freeze(Object.values(CampaignDecisions));
export const OPERATOR_VERBS = Object.freeze(Object.values(OperatorVerbs));
export const AGENT_OPS = Object.freeze(Object.values(AgentOps));
export const ENGINE_OPS = Object.freeze(Object.values(EngineOps));
export const CAMPAIGN_CHANNELS = Object.freeze(["operator", "agent", "engine", "none"] as const);
export const CAMPAIGN_SIGNALS = Object.freeze([
  "none", "invalid-input", "open-request", "recon-complete", "proposal", "decision", "amendment", "answer",
  "checkpoint-request", "stop-request", "work-ready", "work-reported", "incident-reported", "policy-refusal",
  "session-ended", "behavioral-failure", "behavioral-recovery", "completed", "blocked", "failed-safe", "person-required", "unplanned",
] as const);
export const CampaignPhases = Object.freeze({
  recon: "recon", decisions: "decisions", execution: "execution", convergence: "convergence", terminal: "terminal",
} as const);
export const CampaignSignals = Object.freeze({ answer: "answer", personRequired: "person-required", unplanned: "unplanned" } as const);
export const CAMPAIGN_PHASES = Object.freeze(Object.values(CampaignPhases));
export const TERMINAL_STATES = Object.freeze([
  CampaignStates.completed, CampaignStates.stoppedByUser, CampaignStates.stoppedByPolicy,
  CampaignStates.blocked, CampaignStates.failedSafe, CampaignStates.endedWithSession,
]);
export type CampaignStateName = typeof CAMPAIGN_STATES[number];
export type CampaignDecision = typeof CAMPAIGN_DECISIONS[number];
export type OperatorVerb = typeof OPERATOR_VERBS[number];
export type AgentOp = typeof AGENT_OPS[number];
export type CampaignChannel = typeof CAMPAIGN_CHANNELS[number];
export type CampaignSignal = typeof CAMPAIGN_SIGNALS[number];
export type CampaignPhase = typeof CAMPAIGN_PHASES[number];
export type ElicitationAction = typeof ElicitationActions[keyof typeof ElicitationActions];
export type OperatorDecisionChoice = typeof OperatorDecisionChoices[keyof typeof OperatorDecisionChoices];
export type UltraSubcommand = typeof ULTRA_SUBCOMMANDS[number];
export const CAMPAIGN_SCHEMA_IDS = Object.freeze({
  trace: "skill-heaven/campaign-trace/v1",
  charter: "skill-heaven/campaign-charter/v1",
  recon: "skill-heaven/campaign-recon/v1",
  manifest: "skill-heaven/campaign-manifest/v1",
  incident: "skill-heaven/convergence-incident/v1",
  status: "skill-heaven/controller-status/v1",
  receipt: "skill-heaven/verify-receipt/v1",
  units: "skill-heaven/work-units/v1",
} as const);

export const WorkUnitStates = Object.freeze({
  ready: "ready",
  active: "active",
  verifying: "verifying",
  recovering: "recovering",
  reopened: "reopened",
  done: "done",
  needsHuman: "needs-human",
  blocked: "blocked",
} as const);
export const WORK_UNIT_STATES = Object.freeze(Object.values(WorkUnitStates));
export type WorkUnitState = typeof WORK_UNIT_STATES[number];

export const ReceiptStatuses = Object.freeze({
  attested: "attested",
  replayed: "replayed",
} as const);
export const RECEIPT_STATUSES = Object.freeze(Object.values(ReceiptStatuses));
export type ReceiptStatus = typeof RECEIPT_STATUSES[number];

export const UnitReportOutcomes = Object.freeze({
  pass: "pass",
  fail: "fail",
  block: "block",
  unblock: "unblock",
  needsHuman: "needs-human",
  resume: "resume",
  retrievalRefusal: "retrieval-refusal",
} as const);
export const UNIT_REPORT_OUTCOMES = Object.freeze(Object.values(UnitReportOutcomes));
export type UnitReportOutcome = typeof UNIT_REPORT_OUTCOMES[number];

/** T8 rung-independent publish-class deny-list categories. */
export const PublishDenyListClasses = Object.freeze({
  publishToExternalChannels: "publish-to-external-channels",
  secretBearingWrites: "secret-bearing-writes",
  destructiveInfraMutation: "destructive-infra-mutation",
  schemaQueueMigrations: "schema-queue-migrations",
} as const);
export const PUBLISH_CLASS_DENY_LIST = Object.freeze(Object.values(PublishDenyListClasses));
export type PublishDenyListClass = typeof PUBLISH_CLASS_DENY_LIST[number];

export const CampaignGateDecisions = Object.freeze({
  allow: "allow",
  allowUnplanned: "allow-unplanned",
  refuse: "refuse",
} as const);
export const CAMPAIGN_GATE_DECISIONS = Object.freeze(Object.values(CampaignGateDecisions));
export type CampaignGateDecision = typeof CAMPAIGN_GATE_DECISIONS[number];

export const CampaignGateRefusalCodes = Object.freeze({
  humanLedAutomatic: "human-led-automatic",
  publishDenyList: "publish-deny-list",
  externalUnreviewedSource: "external-unreviewed-source",
  charterExcluded: "charter-excluded",
  notExecuting: "campaign-not-executing",
  unitWaitingOnPerson: "unit-waiting-on-person",
} as const);
export const CAMPAIGN_GATE_REFUSAL_CODES = Object.freeze(Object.values(CampaignGateRefusalCodes));
export type CampaignGateRefusalCode = typeof CAMPAIGN_GATE_REFUSAL_CODES[number];

export const CAMPAIGN_GATE_REFUSAL_TEXT: Readonly<Record<CampaignGateRefusalCode, string>> = Object.freeze({
  [CampaignGateRefusalCodes.humanLedAutomatic]:
    "Refused: human-led skills cannot be summoned on the automatic path during a campaign; explicit user invocation is required.",
  [CampaignGateRefusalCodes.publishDenyList]:
    "Refused: skills in the publish-class deny-list cannot be summoned on the automatic path during a campaign; explicit user invocation is required.",
  [CampaignGateRefusalCodes.externalUnreviewedSource]:
    "Refused: this skill comes from a source outside the canonical Skill Tree; a person can request it by name.",
  [CampaignGateRefusalCodes.charterExcluded]:
    "Refused: this skill is excluded by the campaign charter.",
  [CampaignGateRefusalCodes.notExecuting]:
    "Refused: automatic campaign summon is allowed only while the campaign is in EXECUTING.",
  [CampaignGateRefusalCodes.unitWaitingOnPerson]:
    "Refused: automatic campaign summon is blocked while the active work unit is waiting on a person.",
});

export const IncidentReasons = Object.freeze({
  productIntent: "product-intent",
  irreversible: "irreversible",
  authorityBoundary: "authority-boundary",
  charterGap: "charter-gap",
} as const);
export const INCIDENT_REASONS = Object.freeze(Object.values(IncidentReasons));
export type IncidentReason = typeof INCIDENT_REASONS[number];
