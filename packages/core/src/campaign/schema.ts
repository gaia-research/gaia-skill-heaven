import { STEERING_RUNGS, SEARCH_STATES } from "../steering.js";
import {
  CampaignStates as S,
  AgentOps as A,
  OperatorVerbs as O,
  EngineOps as E,
  DecisionActions as D,
  CAMPAIGN_SCHEMA_IDS,
  CAMPAIGN_STATES,
  CAMPAIGN_DECISIONS,
  CAMPAIGN_CHANNELS,
  CAMPAIGN_PHASES,
  CAMPAIGN_SIGNALS,
  AGENT_OPS,
  OPERATOR_VERBS,
  ENGINE_OPS,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  RECEIPT_STATUSES,
  ReceiptStatuses,
  UNIT_REPORT_OUTCOMES,
} from "./vocabulary.js";
import type { CampaignCharter, CampaignQueueItem, CampaignRecon, CampaignTraceEntry, CampaignTraceRecord, CampaignState, CampaignEventDescriptor, ConvergenceIncident, ControllerStatus } from "./types.js";
export { CAMPAIGN_SCHEMA_IDS };
import { parseGapRef } from "./manifest.js";
export { parseCampaignManifest, isValidManifestForRecon } from "./manifest.js";
type Rec = Record<string, unknown>;
type Check = (v: unknown) => boolean;
const str: Check = v => typeof v === "string";
const text: Check = v => typeof v === "string" && v.trim().length > 0;
const bool: Check = v => typeof v === "boolean";
const nat: Check = v => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const sha256: Check = v => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const member = (values: readonly string[]): Check => v => typeof v === "string" && values.includes(v);
const nullable = (check: Check): Check => v => v === null || check(v);
/** Reject accessors, inherited records, symbol/non-enumerable extras and sparse/extended arrays. */
function object(v: unknown, fields: Record<string, Check>, optional: readonly string[] = []): boolean {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  const descriptors = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(v).some(k => typeof k !== "string" || !Object.hasOwn(fields, k))) return false;
  return Object.entries(fields).every(([k, check]) => {
    const d = descriptors[k];
    return d ? Object.hasOwn(d, "value") && d.enumerable === true && check(d.value) : optional.includes(k);
  });
}
const array = (check: Check): Check => v => {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype) return false;
  if (Reflect.ownKeys(v).length !== v.length + 1) return false;
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !Object.hasOwn(d, "value") || !d.enumerable || !check(d.value)) return false;
  }
  return true;
};
const strings = array(text);
const queueItem: Check = v => {
  if (!object(v, { id: text, skill: text, reconCitation: text, phase: text, dependsOn: strings }, ["skill", "phase", "dependsOn"])) return false;
  // A native work unit has no skill; it must cite a recon gap, not a card.
  const q = v as CampaignQueueItem;
  return q.skill !== undefined || parseGapRef(q.reconCitation) !== null;
};
const queue = array(queueItem);
const schema = (id: string): Check => v => v === id;
const charter: Check = v => object(v, {
  schema: schema(CAMPAIGN_SCHEMA_IDS.charter), revision: nat, goal: text,
  allowedSkills: strings, excludedSkills: strings, queue, recoverLimit: nat, reopenLimit: nat,
  sessionRetention: nat, clauses: strings, acceptanceCommands: strings,
}, ["acceptanceCommands", "excludedSkills"]);
const verifyReceipt: Check = v => {
  if (!object(v, {
    schema: schema(CAMPAIGN_SCHEMA_IDS.receipt),
    unitId: text,
    command: text,
    outputSha256: sha256,
    exitCode: nat,
    status: member(RECEIPT_STATUSES),
    replayedExitCode: nat,
    replayedOutputSha256: sha256,
  }, ["replayedExitCode", "replayedOutputSha256"])) return false;
  const r = v as { status: string; replayedExitCode?: number; replayedOutputSha256?: string };
  if (r.status === ReceiptStatuses.attested) {
    return r.replayedExitCode === undefined && r.replayedOutputSha256 === undefined;
  }
  return r.replayedExitCode !== undefined && r.replayedOutputSha256 !== undefined;
};
const recon: Check = v => object(v, {
  schema: schema(CAMPAIGN_SCHEMA_IDS.recon), findings: strings, citations: strings,
});
const incident: Check = v => object(v, {
  schema: schema(CAMPAIGN_SCHEMA_IDS.incident), id: text, description: text,
  skills: strings, requiresPerson: bool,
});
const stateName = member(CAMPAIGN_STATES);
const steering: Check = v => object(v, { rung: member(STEERING_RUNGS), search: member(SEARCH_STATES) });
const RECON_SHA_CITATION_PREFIX = "recon-sha256:";
/**
 * A native unit's gap reference must name the recon record this campaign holds. Whether the gap
 * exists and found nothing is checked against the recon artifact (manifest validation); the trace
 * state carries only the recon's citations, whose `recon-sha256:<reconId>:<sha>` entry names it.
 */
function nativeCitationMatchesRecon(recon: CampaignRecon, citation: string): boolean {
  const ref = parseGapRef(citation);
  if (!ref) return false;
  return recon.citations.some(c => c.startsWith(`${RECON_SHA_CITATION_PREFIX}${ref.reconId}:`));
}
export function isValidCharterForRecon(recon: CampaignRecon | null, value: CampaignCharter, revision: number): boolean {
  if (!recon || !Number.isSafeInteger(revision) || revision < 1) return false;
  if (value.revision !== revision || value.clauses.length === 0 || value.queue.length === 0) return false;
  const ids = new Set(value.queue.map(q => q.id));
  if (value.excludedSkills !== undefined) {
    if (new Set(value.excludedSkills).size !== value.excludedSkills.length) return false;
    const excluded = new Set(value.excludedSkills);
    if (value.allowedSkills.some(s => excluded.has(s)) || value.queue.some(q => q.skill !== undefined && excluded.has(q.skill))) {
      return false;
    }
  }
  return (
    ids.size === value.queue.length &&
    new Set(value.allowedSkills).size === value.allowedSkills.length &&
    value.queue.every(q => q.skill === undefined
      ? nativeCitationMatchesRecon(recon, q.reconCitation)
      : value.allowedSkills.includes(q.skill) && recon.citations.includes(q.reconCitation))
  );
}
const queueItemsEqual = (a: CampaignQueueItem, b: CampaignQueueItem): boolean =>
  a.id === b.id &&
  a.skill === b.skill &&
  a.reconCitation === b.reconCitation &&
  a.phase === b.phase &&
  (a.dependsOn === b.dependsOn ||
    (a.dependsOn !== undefined &&
      b.dependsOn !== undefined &&
      a.dependsOn.length === b.dependsOn.length &&
      a.dependsOn.every((dep, idx) => dep === b.dependsOn![idx])));
const state: Check = v => {
  if (!object(v, {
    state: stateName, charter: nullable(charter), recon: nullable(recon), queue,
    charterRevision: nat, approved: bool, incident: nullable(incident), steering,
    completed: nat, total: nat, acceptanceCommands: strings,
  }, ["acceptanceCommands"])) return false;
  const s = v as CampaignState;
  if (s.completed > s.total || s.total !== s.queue.length) return false;
  if (!s.charter) {
    if (s.charterRevision !== 0 || s.approved || s.queue.length !== 0) return false;
  } else {
    if (!isValidCharterForRecon(s.recon, s.charter, s.charterRevision)) return false;
    if (s.charter.queue.length !== s.queue.length || !s.queue.every((q, i) => queueItemsEqual(q, s.charter!.queue[i]!))) return false;
  }
  if (s.state === S.unarmed && (s.charter || s.recon || s.incident || s.completed !== 0 || s.acceptanceCommands !== undefined)) return false;
  if (s.state === S.recon && (s.charter || s.incident)) return false;
  if (s.state === S.decisions && (!s.charter || s.approved || s.incident)) return false;
  if ((s.state === S.executing || s.state === S.convergence || s.state === S.completed) && !s.approved) return false;
  if (s.state === S.executing && s.incident) return false;
  if (s.state === S.convergence && !s.incident) return false;
  return !s.incident || s.incident.skills.every(skill => s.charter?.allowedSkills.includes(skill));
};
const allOps = [...AGENT_OPS, ...OPERATOR_VERBS, ...ENGINE_OPS];
const event: Check = v => {
  // Read only data descriptors before selecting the per-operation schema.
  if (!v || typeof v !== "object") return false;
  const c = Object.getOwnPropertyDescriptor(v, "channel");
  const o = Object.getOwnPropertyDescriptor(v, "op");
  if (!c || !o || !Object.hasOwn(c, "value") || !Object.hasOwn(o, "value")) return false;
  const base = { channel: schema(c.value), op: schema(o.value) };
  if (c.value === "agent") {
    switch (o.value) {
      case A.open: return object(v, { ...base, goalSha256: sha256, acceptanceCommands: strings, sessionId: text }, ["goalSha256", "acceptanceCommands", "sessionId"]);
      case A.next: return object(v, { ...base, workUnit: text, unitsSha256: sha256 }, ["workUnit", "unitsSha256"]);
      case A.report: return object(v, { ...base, workUnit: text, unitsSha256: sha256, outcome: member(UNIT_REPORT_OUTCOMES) }, ["workUnit", "unitsSha256", "outcome"]);
      case A.status: return object(v, base);
      case A.recon: return object(v, { ...base, recon, workUnit: text }, ["workUnit"]);
      case A.propose: return object(v, { ...base, charter });
      case A.incident: return object(v, { ...base, incident, unitsSha256: sha256, incidentSha256: sha256 }, ["unitsSha256", "incidentSha256"]);
      case A.summon: return object(v, { ...base, unplanned: bool, skills: strings, workUnit: text }, ["unplanned", "skills", "workUnit"]);
      case A.checkpoint: return object(v, { ...base, unitsSha256: sha256 }, ["unitsSha256"]);
    }
  }
  if (c.value === "operator") {
    const provenanceFields = {
      attribution: schema(OPERATOR_ATTRIBUTION),
      operatorChannel: schema(OPERATOR_CHANNEL_MCP_ELICITATION),
      multiplexed: bool,
      optIn: bool,
    };
    const provenanceOptional = ["attribution", "operatorChannel", "multiplexed", "optIn"] as const;
    switch (o.value) {
      case O.decide: return object(v, { ...base, ...provenanceFields, action: member(Object.values(D)), charterRevision: nat }, provenanceOptional);
      case O.amend: return object(v, { ...base, ...provenanceFields, charter, unitsSha256: sha256, incidentSha256: sha256 }, [...provenanceOptional, "unitsSha256", "incidentSha256"]);
      case O.answer: {
        if (!object(v, { ...base, ...provenanceFields, incidentId: text, answer: text, nextIncident: incident, nextIncidentWorkUnit: text, unitsSha256: sha256, incidentSha256: sha256 }, [...provenanceOptional, "nextIncident", "nextIncidentWorkUnit", "unitsSha256", "incidentSha256"])) {
          return false;
        }
        const ans = v as { nextIncident?: unknown; nextIncidentWorkUnit?: unknown };
        return !(ans.nextIncidentWorkUnit !== undefined && ans.nextIncident === undefined);
      }
      case O.stop: return object(v, { ...base, ...provenanceFields }, provenanceOptional);
    }
  }
  if (c.value === "engine" && ENGINE_OPS.includes(o.value)) {
    return o.value === E.verify
      ? object(
          v,
          { ...base, passed: bool, clause: text, workUnit: text, receipt: verifyReceipt, closesUnit: bool, convergenceIncident: incident, unitsSha256: sha256 },
          ["workUnit", "receipt", "closesUnit", "convergenceIncident", "unitsSha256"],
        )
      : object(v, { ...base, clause: text });
  }
  return false;
};
const trace: Check = v => {
  if (!object(v, {
    seq: nat, from: stateName, to: stateName, trigger: member([...allOps, "none"]),
    decision: member(CAMPAIGN_DECISIONS), signal: member(CAMPAIGN_SIGNALS),
    charterRevision: nat, charterClause: nullable(text), skills: strings,
    phase: member(CAMPAIGN_PHASES), workUnit: nullable(text), personRequired: bool,
    channel: member(CAMPAIGN_CHANNELS), accepted: bool,
    attribution: schema(OPERATOR_ATTRIBUTION),
    operatorChannel: schema(OPERATOR_CHANNEL_MCP_ELICITATION),
    multiplexed: bool,
    optIn: bool,
  }, ["attribution", "operatorChannel", "multiplexed", "optIn"])) return false;
  const entry = v as CampaignTraceEntry;
  if (
    entry.channel !== "operator" &&
    (entry.attribution !== undefined ||
      entry.operatorChannel !== undefined ||
      entry.multiplexed !== undefined ||
      entry.optIn !== undefined)
  ) {
    return false;
  }
  return true;
};
const record: Check = v => object(v, {
  schema: schema(CAMPAIGN_SCHEMA_IDS.trace), initial: state, final: state,
  events: array(nullable(event)), trace: array(trace),
});
const progress: Check = v => {
  if (!object(v, { completed: nat, total: nat })) return false;
  const p = v as { completed: number; total: number };
  return p.total > 0 && p.completed <= p.total;
};
const status: Check = v => object(v, {
  schema: schema(CAMPAIGN_SCHEMA_IDS.status), state: stateName,
  effective: member(STEERING_RUNGS), progress,
  transition: t => object(t, { from: stateName, to: stateName, reason: str }),
}, ["effective", "progress", "transition"]);
/** Clone then recursively freeze validated data. No authority survives this operation. */
export function immutableSnapshot<T>(v: T): T {
  if (Array.isArray(v)) return Object.freeze(v.map(x => immutableSnapshot(x))) as T;
  if (v !== null && typeof v === "object") return Object.freeze(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, immutableSnapshot(x)]))) as T;
  return v;
}
function parse<T>(v: unknown, check: Check): T | null {
  try { return check(v) ? immutableSnapshot(v) as T : null; } catch { return null; }
}
export const parseCampaignCharter = (v: unknown) => parse<CampaignCharter>(v, charter);
export const parseCampaignRecon = (v: unknown) => parse<CampaignRecon>(v, recon);
export const parseConvergenceIncident = (v: unknown) => parse<ConvergenceIncident>(v, incident);
export const parseCampaignState = (v: unknown) => parse<CampaignState>(v, state);
export const parseCampaignEvent = (v: unknown) => parse<CampaignEventDescriptor>(v, event);
export const parseCampaignTraceEntry = (v: unknown) => parse<CampaignTraceEntry>(v, trace);
export const parseCampaignRecord = (v: unknown) => parse<CampaignTraceRecord>(v, record);
export const parseControllerStatus = (v: unknown) => parse<ControllerStatus>(v, status);
export const isCampaignDecision = member(CAMPAIGN_DECISIONS);
export const isCampaignOp = member(allOps);
export const isCampaignSignal = member(CAMPAIGN_SIGNALS);
