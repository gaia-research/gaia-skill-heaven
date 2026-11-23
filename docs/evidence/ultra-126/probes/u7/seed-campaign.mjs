#!/usr/bin/env node
/**
 * Seeds a live EXECUTING campaign into an existing SummonSession root
 * using official test-harness APIs (never operator channel keystrokes).
 *
 * Usage: npx tsx docs/evidence/ultra-126/probes/u7/seed-campaign.mjs <sessionRoot> [--excluded <skillId>]
 */
import path from "node:path";
import {
  DecisionActions,
  OPERATOR_ATTRIBUTION,
  OPERATOR_CHANNEL_MCP_ELICITATION,
  OperatorVerbs,
  createCampaignOperatorAdapter,
  createCampaignOperatorEvent,
} from "../../../../../packages/core/src/index.js";
import { executeOpen } from "../../../../../packages/skill-summon/src/campaign/ops/open.js";
import { executePropose } from "../../../../../packages/skill-summon/src/campaign/ops/propose.js";
import { executeRecon } from "../../../../../packages/skill-summon/src/campaign/ops/recon.js";
import { CampaignStore } from "../../../../../packages/skill-summon/src/campaign/store.js";
import { InMemoryGaiaRegistrySource } from "../../../../../packages/skill-summon/src/data/source.js";
import { GaiaService } from "../../../../../packages/skill-summon/src/service.js";
import { SummonSession } from "../../../../../packages/skill-summon/src/summon/session.js";

const args = process.argv.slice(2);
const sessionRoot = args[0];
if (!sessionRoot) {
  console.error("Usage: seed-campaign.mjs <sessionRoot> [--excluded <skillId>]");
  process.exit(1);
}
const excludedIdx = args.indexOf("--excluded");
const excludedSkill =
  excludedIdx !== -1 && args[excludedIdx + 1]
    ? args[excludedIdx + 1]
    : "langgenius/frontend-code-review";

const tempRoot = path.dirname(path.resolve(sessionRoot));
const session = await SummonSession.loadAt(sessionRoot, tempRoot);

const openRes = await executeOpen(session, {
  goal: "U7 compaction and resume probe campaign",
  workUniverse: ["plugins/skill-heaven-console"],
  repositories: ["gaia-research/gaia-skill-heaven"],
  acceptanceCommands: ["npm test"],
  humanOnlyOperations: ["merge"],
  stopConditions: ["all tests pass"],
});
if (!openRes.ok) {
  throw new Error(`executeOpen failed: ${openRes.error.message}`);
}

const service = new GaiaService(
  new InMemoryGaiaRegistrySource({
    generic: { generatedAt: "2026-09-08T00:00:00Z", skills: [] },
    named: { generatedAt: "2026-09-08T00:00:00Z", buckets: {} },
  }),
  { sourceUrl: "https://gaiaskilltree.com", now: () => new Date("2026-11-22T00:00:00Z") },
);

const reconRes = await executeRecon(service, session, {
  gaps: ["obra/systematic-debugging"],
  surface: "any",
  limit: 1,
});
if (!reconRes.ok) {
  throw new Error(`executeRecon failed: ${reconRes.error.message}`);
}

const cardRef = reconRes.recon.gaps[0]?.candidates[0]?.cardRef;
if (!cardRef) {
  throw new Error("executeRecon returned no candidate cardRef");
}

const proposeRes = await executePropose(session, {
  reconId: reconRes.recon.reconId,
  phases: ["execution"],
  arsenal: [{ cardRef, phase: "execution" }],
  excludedSkills: [excludedSkill],
  recoverLimit: 1,
  reopenLimit: 1,
  sessionRetention: 24,
  queue: [
    {
      id: "u-1",
      skill: "obra/systematic-debugging",
      reconCitation: cardRef,
      phase: "execution",
    },
    {
      id: "u-2",
      skill: "obra/systematic-debugging",
      reconCitation: cardRef,
      phase: "execution",
    },
  ],
});
if (!proposeRes.ok) {
  throw new Error(`executePropose failed: ${proposeRes.error.message}`);
}

const cap = createCampaignOperatorAdapter();
const store = await CampaignStore.load(session.root, {
  authorize: (ev) => ev.op === OperatorVerbs.decide,
});
const stepRes = await store.append(
  createCampaignOperatorEvent(cap, {
    channel: "operator",
    op: OperatorVerbs.decide,
    action: DecisionActions.approve,
    charterRevision: store.state.charterRevision,
    attribution: OPERATOR_ATTRIBUTION,
    operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION,
    multiplexed: false,
    optIn: false,
  }),
);
if (!stepRes.entry.accepted || store.state.state !== "EXECUTING") {
  throw new Error(`Failed to transition to EXECUTING: ${store.state.state}`);
}

console.log(
  JSON.stringify({
    sessionRoot: session.root,
    harnessSessionId: session.harnessSessionId ?? null,
    state: store.state.state,
    charterRevision: store.state.charterRevision,
    excludedSkills: store.state.charter?.excludedSkills ?? [],
    units: store.state.queue.map((q) => q.id),
    // U7H D2: the trace sequence of the approving entry, so the checker can compare the note's "entry <seq>".
    approvalSeq: stepRes.entry.seq,
    // U7H (Terra H2R): the approving trace entry and the queue totals as the seeding fold holds them, so the
    // checker compares the injected note against this evidence. No paths, only trace facts.
    approval: {
      seq: stepRes.entry.seq, from: stepRes.entry.from, to: stepRes.entry.to, trigger: stepRes.entry.trigger,
      charterRevision: stepRes.entry.charterRevision, channel: stepRes.entry.channel, accepted: stepRes.entry.accepted,
      operatorChannel: stepRes.entry.operatorChannel, attribution: stepRes.entry.attribution, multiplexed: stepRes.entry.multiplexed,
    },
    queueTotals: { completed: store.state.completed, total: store.state.total },
  }),
);
