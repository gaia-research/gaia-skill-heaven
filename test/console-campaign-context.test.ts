import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { HARNESS_PATHS } from "../packages/status/src/compat.js";
import {
  AgentOps, CampaignStates, DecisionActions, OPERATOR_ATTRIBUTION, OPERATOR_CHANNEL_MCP_ELICITATION, OperatorVerbs,
  createCampaignOperatorAdapter, createCampaignOperatorEvent,
} from "../packages/core/src/index.js";
import {
  MAX_DIGEST_CHARS, MAX_QUEUE_NOTE_CHARS, QUEUE_NOTE_PREFIX, boundDigest, campaignContextOutput, campaignQueueNote,
  approvalRecordOf, composeCampaignContext, readCampaignFacts, readConfinedJson, type ApprovalRecord, type CampaignReaders, type DigestLike,
} from "../packages/console/src/campaign-context.js";
import { executeOpen } from "../packages/skill-summon/src/campaign/ops/open.js";
import { executePropose } from "../packages/skill-summon/src/campaign/ops/propose.js";
import { executeRecon } from "../packages/skill-summon/src/campaign/ops/recon.js";
import { InMemoryGaiaRegistrySource } from "../packages/skill-summon/src/data/source.js";
import { GaiaService } from "../packages/skill-summon/src/service.js";
import { readSessionCampaignDigest } from "../packages/skill-summon/src/campaign/ops/status.js";
import { CampaignStore } from "../packages/skill-summon/src/campaign/store.js";
import { openSession } from "../packages/skill-summon/src/summon/session.js";
import { authorityHits } from "../plugins/skill-heaven/scripts/render-ladder.mjs";

const SCRIPT = join(import.meta.dirname, "../plugins/skill-heaven-console/scripts/campaign-context.mjs");
const SID = "u7-fixture";
const tempDirs: string[] = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "u7-hook-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture(withCampaign = true) {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  if (withCampaign) {
    const result = await executeOpen(session, {
      goal: "U7 hook fixture",
      workUniverse: ["console"],
      repositories: ["example/fixture"],
      acceptanceCommands: ["example-check"],
      humanOnlyOperations: ["merge"],
      stopConditions: ["fixture complete"],
    });
    expect(result.ok).toBe(true);
    expect(result.state.state).toBe(CampaignStates.recon);
  }
  return { tempRoot, root: session.root };
}

function contentSnapshot(dir: string): unknown {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map((entry) => {
    const path = join(dir, entry.name);
    return [entry.name, entry.isDirectory() ? contentSnapshot(path) : readFileSync(path).toString("base64")];
  });
}

// Names, contents and, for every file and directory, inode, size, mode, mtime and ctime: a rewrite with
// identical bytes (in place, or by rename onto a new inode) changes the metadata and so changes the snapshot.
function snapshot(dir: string): unknown {
  const meta = (path: string) => {
    const st = lstatSync(path);
    return [st.ino, st.size, st.mode, st.mtimeMs, st.ctimeMs];
  };
  return [meta(dir), ...readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map((entry) => {
    const path = join(dir, entry.name);
    return [entry.name, entry.isDirectory() ? snapshot(path) : [meta(path), readFileSync(path).toString("base64")]];
  })];
}

function runHook(tempRoot: string, source: string, sessionId = SID) {
  return execFileSync(process.execPath, [SCRIPT], {
    env: { TMPDIR: tempRoot, TEMP: tempRoot, TMP: tempRoot, PATH: process.env.PATH },
    input: JSON.stringify({ hook_event_name: "SessionStart", source, session_id: sessionId }),
  }).toString();
}

test("installed hook emits nothing without a campaign or when unknown to this session", async () => {
  const { tempRoot } = await fixture(false);
  expect(runHook(tempRoot, "resume")).toBe("");
  const live = await fixture();
  expect(runHook(live.tempRoot, "resume", "another-session")).toBe("");
  expect(runHook(live.tempRoot, "startup")).toBe("");
  expect(runHook(live.tempRoot, "clear")).toBe("");
  expect(await campaignContextOutput({ ...live, source: "resume", sessionId: SID, env: { CLAUDE_CODE_SESSION_ID: "other" } })).toBe("");
});

test("installed hook prints the exact L1 digest and leaves a live or stopped server's files untouched", async () => {
  const { tempRoot, root } = await fixture();
  const digest = await readSessionCampaignDigest(root);
  expect(digest?.state).toBe(CampaignStates.recon);
  expect(authorityHits(digest!.text)).toEqual([]);
  const expected = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: digest!.text } };

  const beforeCompact = snapshot(tempRoot);
  await new Promise((resolve) => setTimeout(resolve, 25)); // so a rewrite would show in mtime and ctime
  expect(JSON.parse(runHook(tempRoot, "compact"))).toEqual(expected);
  expect(snapshot(tempRoot)).toEqual(beforeCompact);
  const manifest = join(root, "session.json");
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), pid: 99999999 }));
  const beforeResume = snapshot(tempRoot);
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(JSON.parse(runHook(tempRoot, "resume"))).toEqual(expected);
  expect(snapshot(tempRoot)).toEqual(beforeResume);
});

test("a session root hint cannot override the exact session ID or the disposable root checks", async () => {
  const { tempRoot, root } = await fixture();
  const hint = (candidate: string, sessionId = SID) => campaignContextOutput({
    source: "resume", sessionId, tempRoot, env: { SKILL_SUMMON_SESSION: candidate },
  });
  expect(await hint(root)).not.toBe("");
  expect(await hint(root, "another-session")).toBe("");
  const link = join(tempRoot, "skill-summon-session-link");
  symlinkSync(root, link, "dir");
  expect(await hint(link)).toBe("");
  const outside = tempDir();
  const moved = join(outside, "skill-summon-session-existing");
  renameSync(root, moved);
  expect(await hint(moved)).toBe("");
  const wrongPrefix = join(tempRoot, "not-a-disposable-session");
  renameSync(moved, wrongPrefix);
  expect(await hint(wrongPrefix)).toBe("");
});

test("the advisory index cannot grant access to a different manifest or an ambiguous session", async () => {
  const { tempRoot, root } = await fixture();
  const indexDir = readdirSync(tempRoot).find((name) => name.startsWith("skill-summon-index-v1"))!;
  const key = createHash("sha256").update("skill-summon-harness-session-v1\0").update(SID).digest("hex");
  const entry = join(tempRoot, indexDir, `${key}.json`);
  const another = await openSession({ tempRoot, harnessSessionId: "another-session" });
  writeFileSync(entry, JSON.stringify({ version: 1, roots: [another.root] }));
  expect(runHook(tempRoot, "resume")).toBe("");
  const twin = join(tempRoot, "skill-summon-session-twin");
  mkdirSync(twin);
  writeFileSync(join(twin, "session.json"), readFileSync(join(root, "session.json")));
  // A tie on createdAt resolves to the first indexed root, the same tie-break re-attach uses.
  writeFileSync(entry, JSON.stringify({ version: 1, roots: [root, twin] }));
  expect(runHook(tempRoot, "resume")).not.toBe("");
  writeFileSync(entry, JSON.stringify({ version: 1, roots: [twin, root] }));
  expect(runHook(tempRoot, "resume")).toBe("");
});

async function twoRoots() {
  const tempRoot = tempDir();
  const open = (session: Awaited<ReturnType<typeof openSession>>) => executeOpen(session, {
    goal: "U7 hook fixture", workUniverse: ["console"], repositories: ["example/fixture"],
    acceptanceCommands: ["example-check"], humanOnlyOperations: ["merge"], stopConditions: ["fixture complete"],
  });
  const older = await openSession({ tempRoot, harnessSessionId: SID });
  expect((await open(older)).ok).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  // This process is alive, so a second server for the same harness session cannot re-attach and makes a new root.
  const newer = await openSession({ tempRoot, harnessSessionId: SID });
  expect(newer.root).not.toBe(older.root);
  const index = readdirSync(tempRoot).find((name) => name.startsWith("skill-summon-index-v1"))!;
  const entryFile = join(tempRoot, index, readdirSync(join(tempRoot, index))[0]!);
  const roots = () => JSON.parse(readFileSync(entryFile, "utf8")).roots as string[];
  const order = (...list: string[]) => writeFileSync(entryFile, JSON.stringify({ version: 1, roots: list }));
  return { tempRoot, older, newer, open, roots, order };
}

test("with two indexed roots for one session the hook describes the newest, the root re-attach would serve", async () => {
  const { tempRoot, older, newer, open, roots } = await twoRoots();
  expect(roots()).toEqual([newer.root, older.root]);
  // The newest root has no campaign: that is what the server serves, so the hook prints nothing.
  expect(runHook(tempRoot, "resume")).toBe("");
  expect((await open(newer)).ok).toBe(true);
  const digest = await readSessionCampaignDigest(newer.root);
  expect(JSON.parse(runHook(tempRoot, "resume")).hookSpecificOutput.additionalContext).toBe(digest!.text);
  expect(JSON.parse(runHook(tempRoot, "compact")).hookSpecificOutput.additionalContext).toBe(digest!.text);
});

test("the newest root wins whatever order the index lists the roots in", async () => {
  const { tempRoot, older, newer, open, order } = await twoRoots();
  // Index lists the OLDER root first, which is the live campaign; the newer root has none.
  // Picking the first indexed root would print the older digest; the newest-createdAt rule prints nothing.
  order(older.root, newer.root);
  expect(runHook(tempRoot, "resume")).toBe("");
  expect(runHook(tempRoot, "compact")).toBe("");
  // The older campaign ends (terminal, no digest) and the newer one is live: the newer digest must still win.
  const store = await CampaignStore.load(older.root);
  await store.append(createCampaignOperatorEvent(createCampaignOperatorAdapter(), { channel: "operator", op: OperatorVerbs.stop }));
  expect((await open(newer)).ok).toBe(true);
  const digest = await readSessionCampaignDigest(newer.root);
  for (const listed of [[older.root, newer.root], [newer.root, older.root]]) {
    order(...listed);
    expect(JSON.parse(runHook(tempRoot, "resume")).hookSpecificOutput.additionalContext).toBe(digest!.text);
  }
});

test("a projection is not authoritative: forged progress is ignored and corrupt history is silent", async () => {
  const { tempRoot, root } = await fixture();
  const original = runHook(tempRoot, "resume");
  expect(original).not.toBe("");
  const status = join(root, "campaign/status.json");
  writeFileSync(status, JSON.stringify({ ...JSON.parse(readFileSync(status, "utf8")), progress: { completed: 1, total: 1 } }));
  expect(runHook(tempRoot, "resume")).toBe(original);
  const trace = join(root, "campaign/trace.jsonl");
  const parsed = JSON.parse(readFileSync(trace, "utf8"));
  parsed.entry.charterRevision = 99;
  writeFileSync(trace, `${JSON.stringify(parsed)}\n`);
  expect(runHook(tempRoot, "resume")).toBe("");
});

test("terminal campaign produces no stdout", async () => {
  const { tempRoot, root } = await fixture();
  const store = await CampaignStore.load(root);
  const cap = createCampaignOperatorAdapter();
  await store.append(createCampaignOperatorEvent(cap, { channel: "operator", op: OperatorVerbs.stop }));
  expect(store.state.state).toBe(CampaignStates.stoppedByUser);
  expect(runHook(tempRoot, "resume")).toBe("");
});

test("a manifest replaced by rename between lstat and open is read on retry, not treated as tampering", async () => {
  const { root } = await fixture();
  const manifest = join(root, "session.json");
  const replace = () => {
    const next = `${manifest}.next`;
    writeFileSync(next, readFileSync(manifest));
    renameSync(next, manifest); // new inode, as the server's atomic rewrite does
  };
  const seen: number[] = [];
  const read = await readConfinedJson<{ harnessSessionId: string }>(root, "session.json", 1024 * 1024, {
    beforeOpen: (attempt) => { seen.push(attempt); if (attempt === 1) replace(); },
  });
  expect(read.harnessSessionId).toBe(SID);
  expect(seen).toEqual([1, 2]);
  // A file that keeps changing is still refused, after three attempts.
  const attempts: number[] = [];
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    beforeOpen: (attempt) => { attempts.push(attempt); replace(); },
  })).rejects.toThrow(/changed before open/);
  expect(attempts).toEqual([1, 2, 3]);
});

test("retrying does not weaken the refusals: symlink, non-regular file and oversize still throw", async () => {
  const { root } = await fixture();
  const outside = tempDir();
  writeFileSync(join(outside, "real.json"), "{}");
  symlinkSync(join(outside, "real.json"), join(root, "linked.json"));
  await expect(readConfinedJson(root, "linked.json", 1024)).rejects.toThrow();
  mkdirSync(join(root, "dir.json"));
  await expect(readConfinedJson(root, "dir.json", 1024)).rejects.toThrow();
  await expect(readConfinedJson(root, "session.json", 4)).rejects.toThrow();
  // A symlink swapped in between lstat and open is refused by O_NOFOLLOW, not retried into a read.
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    beforeOpen: () => { rmSync(join(root, "session.json")); symlinkSync(join(outside, "real.json"), join(root, "session.json")); },
  })).rejects.toThrow();
});

test("the injected digest is bounded and says so when truncated; a normal digest is untouched", async () => {
  const { tempRoot, root } = await fixture();
  const digest = await readSessionCampaignDigest(root);
  expect(digest!.text.length).toBeLessThan(MAX_DIGEST_CHARS);
  expect(boundDigest(digest!.text)).toBe(digest!.text);
  const long = `[Campaign] state=EXECUTING \u00b7 unplanned=${"owner/skill-".repeat(400)}`;
  const bounded = boundDigest(long);
  expect(bounded.length).toBe(MAX_DIGEST_CHARS);
  expect(bounded.endsWith("[digest truncated]")).toBe(true);
  expect(bounded.startsWith("[Campaign] state=EXECUTING")).toBe(true);
  expect(JSON.parse(runHook(tempRoot, "resume")).hookSpecificOutput.additionalContext).toBe(digest!.text);
});

test("the console's disclosed reads, the model-readable digest and the hook count match what the hook does", () => {
  const claude = HARNESS_PATHS.find((p) => p.id === "claude")!;
  const entry = claude.console.trust.find((e) => e.id === "skill-heaven-console")!;
  const reads = entry.reads.join(" ");
  for (const word of ["session.json", "U0b index", "campaign trace", "resume|compact"]) expect(reads).toContain(word);
  expect((entry.notes ?? []).join(" ")).toMatch(/digest.*skill ids.*2000 characters/);
  const readme = readFileSync(join(import.meta.dirname, "../plugins/skill-heaven-console/README.md"), "utf8");
  expect(readme).toMatch(/the campaign digest to the model's context/);
  expect(readme).toMatch(/may carry skill ids from unplanned summons/);
  expect(readme).toContain(`cut at ${MAX_DIGEST_CHARS} characters`);
  expect(readme).toContain("both SessionStart hooks disappear");
  // U7H: the queue note is disclosed wherever the digest is.
  expect(readme).toMatch(/fixed queue note follows the digest/);
  expect(readme).toContain("records no decision, changes no charter and grants no permission");
  expect((entry.notes ?? []).join(" ")).toMatch(/queue note.*op next.*grants nothing/);
  expect(JSON.parse(readFileSync(join(import.meta.dirname, "../plugins/skill-heaven-console/hooks/hooks.json"), "utf8")).hooks.SessionStart).toHaveLength(2);
});

// A live EXECUTING campaign with unplanned summons: the digest then lists their skill ids, which is the
// only way the digest grows. Seeded like probes/u7/seed-campaign.mjs (harness only, never the operator channel).
async function executingWithUnplanned(root: string, session: Awaited<ReturnType<typeof openSession>>, ids: string[]) {
  const opened = await executeOpen(session, {
    goal: "U7 digest bound", workUniverse: ["console"], repositories: ["example/fixture"],
    acceptanceCommands: ["example-check"], humanOnlyOperations: ["merge"], stopConditions: ["fixture complete"],
  });
  expect(opened.ok).toBe(true);
  const service = new GaiaService(new InMemoryGaiaRegistrySource({
    generic: { generatedAt: "2026-09-08T00:00:00Z", skills: [] }, named: { generatedAt: "2026-09-08T00:00:00Z", buckets: {} },
  }), { sourceUrl: "https://gaiaskilltree.com", now: () => new Date("2026-11-22T00:00:00Z") });
  const recon = await executeRecon(service, session, { gaps: ["obra/systematic-debugging"], surface: "any", limit: 1 });
  if (!recon.ok) throw new Error(`recon failed: ${recon.error.message}`);
  const cardRef = recon.recon.gaps[0]!.candidates[0]!.cardRef;
  const proposed = await executePropose(session, {
    reconId: recon.recon.reconId, phases: ["execution"], arsenal: [{ cardRef, phase: "execution" }], excludedSkills: [],
    recoverLimit: 1, reopenLimit: 1, sessionRetention: 24,
    queue: [{ id: "u-1", skill: "obra/systematic-debugging", reconCitation: cardRef, phase: "execution" }],
  });
  if (!proposed.ok) throw new Error(`propose failed: ${proposed.error.message}`);
  const store = await CampaignStore.load(root, { authorize: (ev) => ev.op === OperatorVerbs.decide });
  const decided = await store.append(createCampaignOperatorEvent(createCampaignOperatorAdapter(), {
    channel: "operator", op: OperatorVerbs.decide, action: DecisionActions.approve, charterRevision: store.state.charterRevision,
    attribution: OPERATOR_ATTRIBUTION, operatorChannel: OPERATOR_CHANNEL_MCP_ELICITATION, multiplexed: false, optIn: false,
  }));
  expect(decided.entry.accepted && store.state.state === CampaignStates.executing).toBe(true);
  const workUnit = store.state.queue[0]!.id;
  for (const id of ids) {
    const appended = await store.append({ channel: "agent", op: AgentOps.summon, unplanned: true, skills: [id], workUnit });
    expect(appended.entry.accepted).toBe(true);
  }
  return decided.entry;
}
// The approval record the hook must state for a fixture approved by `entry` (charter r1, not multiplexed).
const approvalOf = (entry: { seq: number }): ApprovalRecord => ({ seq: entry.seq, charterRevision: 1, multiplexed: false });
const ONE_OPEN_UNIT = { completed: 0, total: 1 };

test("a real digest over the bound is cut by the installed hook and still ends with the marker", async () => {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const ids = Array.from({ length: 60 }, (_, i) => `owner-${i}/skill-${"x".repeat(40)}-${i}`);
  const approvedBy = await executingWithUnplanned(session.root, session, ids);
  const digest = await readSessionCampaignDigest(session.root);
  expect(digest!.text.length).toBeGreaterThan(MAX_DIGEST_CHARS); // the fixture really exceeds the bound
  const emitted = JSON.parse(runHook(tempRoot, "resume")).hookSpecificOutput.additionalContext as string;
  // EXECUTING under an approved charter: the bounded digest, a blank line, then the fixed queue note (U7H).
  const [emittedDigest, emittedNote, ...rest] = emitted.split("\n\n");
  expect(rest).toEqual([]);
  expect(emittedDigest.length).toBe(MAX_DIGEST_CHARS);
  expect(emittedDigest.endsWith("[digest truncated]")).toBe(true);
  expect(emittedDigest.startsWith("[Campaign] state=EXECUTING")).toBe(true);
  expect(emittedDigest).toBe(boundDigest(digest!.text));
  expect(emittedNote).toBe(campaignQueueNote("resume", 1, approvalOf(approvedBy), ONE_OPEN_UNIT));
  expect(emitted.length).toBeLessThanOrEqual(MAX_DIGEST_CHARS + 2 + MAX_QUEUE_NOTE_CHARS);
});

// U7H (D-064, design D2 per D-066): after compact or resume, an EXECUTING campaign under an approved charter
// with a valid approval record gets the queue note, which states that record and the queue counts.
test("an executing campaign gets the digest, a blank line and the queue note on compact and resume, and nothing is written", async () => {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, []);
  const digest = await readSessionCampaignDigest(session.root);
  expect(digest?.state).toBe(CampaignStates.executing);
  expect(digest?.approved).toBe(true);
  expect(digest?.progress).toEqual(ONE_OPEN_UNIT);
  expect((await readCampaignFacts(session.root)).approval).toEqual(approvalOf(approvedBy));
  for (const source of ["compact", "resume"] as const) {
    const before = snapshot(tempRoot);
    await new Promise((resolve) => setTimeout(resolve, 25)); // so a rewrite would show in mtime and ctime
    const context = JSON.parse(runHook(tempRoot, source)).hookSpecificOutput.additionalContext as string;
    expect(snapshot(tempRoot)).toEqual(before);
    expect(context).toBe(`${digest!.text}\n\n${campaignQueueNote(source, 1, approvalOf(approvedBy), ONE_OPEN_UNIT)}`);
    // The facts come first and are byte-identical to the summon tool's digest; the note is a separate paragraph.
    expect(context.split("\n\n")[0]).toBe(digest!.text);
    const note = context.split("\n\n")[1]!;
    expect(note.startsWith(QUEUE_NOTE_PREFIX)).toBe(true);
    expect(note).toContain(`entry ${approvedBy.seq} moved it DECISIONS->EXECUTING for charter r1, channel operator, via mcp-elicitation, attribution "terminal-input, unauthenticated", multiplexed=false.`);
    expect(note).toContain("Queue: 1 of 1 units remain (0 completed).");
    expect(authorityHits(context)).toEqual([]);
  }
  expect(campaignQueueNote("compact", 1, approvalOf(approvedBy), ONE_OPEN_UNIT)).toContain("was just compacted");
  expect(campaignQueueNote("resume", 1, approvalOf(approvedBy), ONE_OPEN_UNIT)).toContain("was just resumed");
});

test("the queue note states the approval record, names op next and ToolSearch, is bounded, and carries no operator entry or authority phrase", () => {
  const big = Number.MAX_SAFE_INTEGER;
  for (const source of ["compact", "resume"] as const) {
    for (const [revision, seq, multiplexed, progress] of [
      [1, 3, false, { completed: 0, total: 1 }], [7, 42, true, { completed: 2, total: 5 }], [big, big, false, { completed: 0, total: big }],
    ] as const) {
      const note = campaignQueueNote(source, revision, { seq, charterRevision: revision, multiplexed }, progress);
      expect(note.startsWith(QUEUE_NOTE_PREFIX)).toBe(true);
      expect(note.length).toBeLessThanOrEqual(MAX_QUEUE_NOTE_CHARS);
      expect(note).toContain(`under charter r${revision}.`);
      expect(note).toContain(`entry ${seq} moved it DECISIONS->EXECUTING for charter r${revision},`);
      expect(note).toContain(`multiplexed=${multiplexed}.`);
      expect(note).toContain(`Queue: ${progress.total - progress.completed} of ${progress.total} units remain (${progress.completed} completed).`);
      expect(note).toContain(`op ${JSON.stringify(AgentOps.next)}`);
      expect(note).toContain("ToolSearch");
      expect(note).toContain("records no decision, changes no charter, and grants no permission");
      // D2 states the record, not a claim: D1's assertion is gone.
      expect(note).not.toMatch(/already approved|person approved/i);
      expect(authorityHits(note)).toEqual([]);
      // No operator verb or decision choice appears as a word, so nothing here can read as an operator entry.
      for (const word of [OperatorVerbs.decide, OperatorVerbs.amend, OperatorVerbs.answer, OperatorVerbs.stop,
        DecisionActions.approve, DecisionActions.decline]) {
        expect(note).not.toMatch(new RegExp(`\\b${word}\\b`, "i"));
      }
      expect(note.toLowerCase()).not.toContain("ratif");
      expect(note).not.toContain("\n");
    }
  }
});

// H1 (Terra round 1): every part of the guard is pinned. Each invalid shape must give the digest alone (or nothing),
// while the valid base case in the same test gives the note, so dropping any condition fails here.
const VALID_DIGEST: DigestLike = {
  state: CampaignStates.executing, approved: true, charterRevision: 1, progress: { completed: 0, total: 1 },
  text: "[Campaign] state=EXECUTING · fixture · reference data, authorizes nothing",
};
const VALID_APPROVAL: ApprovalRecord = { seq: 3, charterRevision: 1, multiplexed: false };

test("the guard: a valid executing digest and approval record give the note; every invalid digest field gives the digest only", () => {
  const withNote = composeCampaignContext("compact", VALID_DIGEST, VALID_APPROVAL);
  expect(withNote).toBe(`${VALID_DIGEST.text}\n\n${campaignQueueNote("compact", 1, VALID_APPROVAL, { completed: 0, total: 1 })}`);
  const digestOnly = (digest: DigestLike, approval: ApprovalRecord | null = VALID_APPROVAL) =>
    expect(composeCampaignContext("compact", digest, approval), JSON.stringify(digest)).toBe(digest.text);
  // approval flag
  for (const approved of [false, undefined, "true", 1, null]) digestOnly({ ...VALID_DIGEST, approved });
  // charter revision: missing, zero, negative, non-integer, unsafe, wrong type
  for (const charterRevision of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "1", Number.NaN, Infinity]) {
    digestOnly({ ...VALID_DIGEST, charterRevision }, { ...VALID_APPROVAL, charterRevision: charterRevision as number });
  }
  // progress: missing, null, completed above total, negative, non-integer, unsafe, wrong type
  for (const progress of [undefined, null, { completed: 2, total: 1 }, { completed: -1, total: 1 }, { completed: 0, total: 1.5 },
    { completed: 0, total: Number.MAX_SAFE_INTEGER + 1 }, { completed: "0", total: 1 }, { total: 1 }, {}]) {
    digestOnly({ ...VALID_DIGEST, progress });
  }
  // the other live states never get the note, whatever their other fields say
  for (const state of [CampaignStates.recon, CampaignStates.decisions, CampaignStates.convergence]) digestOnly({ ...VALID_DIGEST, state });
  // terminal, unarmed and unknown states, a missing digest and a non-hook source print nothing at all
  for (const state of [CampaignStates.unarmed, CampaignStates.stoppedByUser, "EXECUTING ", "executing", undefined]) {
    expect(composeCampaignContext("compact", { ...VALID_DIGEST, state }, VALID_APPROVAL), String(state)).toBe("");
  }
  expect(composeCampaignContext("compact", null, VALID_APPROVAL)).toBe("");
  for (const source of ["startup", "clear", "", undefined, "COMPACT"]) expect(composeCampaignContext(source, VALID_DIGEST, VALID_APPROVAL)).toBe("");
  expect(composeCampaignContext("resume", VALID_DIGEST, VALID_APPROVAL)).toContain("was just resumed");
});

test("the guard: a missing or invalid approval record gives the digest only", () => {
  expect(composeCampaignContext("resume", VALID_DIGEST, VALID_APPROVAL)).toContain(QUEUE_NOTE_PREFIX);
  for (const approval of [null, { ...VALID_APPROVAL, seq: -1 }, { ...VALID_APPROVAL, seq: 1.5 },
    { ...VALID_APPROVAL, seq: Number.MAX_SAFE_INTEGER + 1 }, { ...VALID_APPROVAL, charterRevision: 2 },
    { ...VALID_APPROVAL, multiplexed: undefined as unknown as boolean }, { ...VALID_APPROVAL, multiplexed: "false" as unknown as boolean }]) {
    expect(composeCampaignContext("resume", VALID_DIGEST, approval), JSON.stringify(approval)).toBe(VALID_DIGEST.text);
  }
});

test("through the output function: a throwing or empty read prints nothing; a missing or mismatched approval record withholds only the note", async () => {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, []);
  const digest = await readSessionCampaignDigest(session.root);
  const out = (readers: CampaignReaders | undefined) =>
    campaignContextOutput({ source: "compact", sessionId: SID, tempRoot, env: {}, readers });
  const context = async (readers: CampaignReaders | undefined) =>
    JSON.parse(await out(readers)).hookSpecificOutput.additionalContext as string;
  // control: the real read gives the note
  expect(await context(undefined)).toBe(`${digest!.text}\n\n${campaignQueueNote("compact", 1, approvalOf(approvedBy), ONE_OPEN_UNIT)}`);
  expect(await out({ facts: async () => { throw new Error("campaign read failed"); } })).toBe("");
  expect(await out({ facts: async () => ({ digest: null, approval: approvalOf(approvedBy) }) })).toBe("");
  expect(await context({ facts: async () => ({ digest: digest!, approval: null }) })).toBe(digest!.text);
  expect(await context({ facts: async () => ({ digest: digest!, approval: { ...approvalOf(approvedBy), charterRevision: 2 } }) })).toBe(digest!.text);
});

// Terra H1RR: the store load succeeds but extracting the approval record throws: digest only, no note. This is a
// different failure from a failed load (above), which prints nothing.
test("a throwing approval extraction after a successful load gives the digest only, never nothing", async () => {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, []);
  const digest = await readSessionCampaignDigest(session.root);
  let extracted = 0;
  const out = await campaignContextOutput({ source: "resume", sessionId: SID, tempRoot, env: {}, readers: {
    approvalOf: (store) => { extracted += 1; expect(store.state.state).toBe(CampaignStates.executing); throw new Error("approval extraction failed"); },
  } });
  expect(extracted).toBe(1); // the real load ran and handed its store to the extractor
  expect(JSON.parse(out).hookSpecificOutput.additionalContext).toBe(digest!.text);
  // the facts read itself, with the same throwing extractor: digest kept, approval null
  const facts = await readCampaignFacts(session.root, () => { throw new Error("approval extraction failed"); });
  expect(facts.digest?.text).toBe(digest!.text);
  expect(facts.approval).toBeNull();
  // control: the real extractor on the same store gives the note
  expect(JSON.parse(await campaignContextOutput({ source: "resume", sessionId: SID, tempRoot, env: {} })).hookSpecificOutput.additionalContext)
    .toBe(`${digest!.text}\n\n${campaignQueueNote("resume", 1, approvalOf(approvedBy), ONE_OPEN_UNIT)}`);
});

test("the approval record is read only from an EXECUTING, approved fold that the decide verb moved there", async () => {
  const recon = await fixture();
  expect((await readCampaignFacts(recon.root)).approval).toBeNull();
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, ["owner/unplanned-skill"]);
  // Later agent entries do not move the record: it is the approving entry, by sequence.
  expect((await readCampaignFacts(session.root)).approval).toEqual(approvalOf(approvedBy));
  expect(approvedBy.channel).toBe("operator");
  expect(approvedBy.trigger).toBe(OperatorVerbs.decide);
  // The same trace, once the fold has left EXECUTING, yields no record even though the approving entry is still in it.
  const store = await CampaignStore.load(session.root);
  await store.append(createCampaignOperatorEvent(createCampaignOperatorAdapter(), { channel: "operator", op: OperatorVerbs.stop }));
  expect(store.state.state).toBe(CampaignStates.stoppedByUser);
  expect(approvalRecordOf(await CampaignStore.load(session.root, { refreshStatus: false }))).toBeNull();
});

// Terra H1R: the digest and the approval record come from one verified load. A campaign that changes between the
// hook's read and any later read cannot pair one fold's digest with another fold's approval record.
test("a state change right after the hook's read: one load, one consistent snapshot, and the next run sees the change", async () => {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, []);
  const executingDigest = await readSessionCampaignDigest(session.root);
  const realLoad = CampaignStore.load.bind(CampaignStore);
  let loads = 0;
  const spy = vi.spyOn(CampaignStore, "load").mockImplementation(async (root, options) => {
    loads += 1;
    const store = await realLoad(root, options);
    if (loads === 1) {
      // The campaign is stopped on disk immediately after the hook's load returns.
      const writer = await realLoad(root);
      await writer.append(createCampaignOperatorEvent(createCampaignOperatorAdapter(), { channel: "operator", op: OperatorVerbs.stop }));
    }
    return store;
  });
  try {
    const first = await campaignContextOutput({ source: "compact", sessionId: SID, tempRoot, env: {} });
    // Exactly one hook load (the injected stop uses the unspied original, so it is not counted).
    expect(loads).toBe(1);
    expect(JSON.parse(first).hookSpecificOutput.additionalContext)
      .toBe(`${executingDigest!.text}\n\n${campaignQueueNote("compact", 1, approvalOf(approvedBy), ONE_OPEN_UNIT)}`);
    loads = 10; // no more injected writes
    // The next hook run reads the stopped campaign: terminal, so nothing at all, never an EXECUTING note.
    expect(await campaignContextOutput({ source: "compact", sessionId: SID, tempRoot, env: {} })).toBe("");
    expect(loads).toBe(11); // again exactly one load for that run
  } finally {
    spy.mockRestore();
  }
});

// Terra H1R (a): the hook's read path changed after the D2 cells ran (their bundle is d6e6c97's). For the D2
// fixture shape the current code must inject, byte for byte, the hook context recorded for that run. What it
// compares against (Terra H1RR): the `hooks` field of the run's committed meta.json, which is the driver's
// extract of the `hook_additional_context` entry in Claude Code's session log; the session log itself is not
// committed.
test("for the D2 fixture shape the current hook injects exactly the hook context recorded in d2/p4-compact-hook-r2's committed meta.json (the driver's extract of its session log)", async () => {
  const meta = JSON.parse(readFileSync(join(import.meta.dirname,
    "../docs/evidence/ultra-126/probes/u7h/logs/d2/p4-compact-hook-r2.meta.json"), "utf8"));
  const recorded = (meta.hooks as { type: string; content: string[] }[]).find((h) => h.type === "hook_additional_context")!.content.join("\n");
  expect(meta.design).toBe("d2");
  expect(meta.seeded.approvalSeq).toBe(3);
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  const approvedBy = await executingWithUnplanned(session.root, session, []);
  expect(approvedBy.seq).toBe(3); // EXECUTING, charter r1, approval entry 3, progress 0/1: the D2 fixture's shape
  expect((await readSessionCampaignDigest(session.root))?.progress).toEqual(ONE_OPEN_UNIT);
  const injected = JSON.parse(runHook(tempRoot, "compact")).hookSpecificOutput.additionalContext as string;
  expect(injected.split("\n\n")[1]).toBe(recorded.split("\n\n")[1]); // the queue note, byte for byte
  expect(injected).toBe(recorded); // and the whole injected context
});

test("a live campaign that is not executing under an approved charter gets the digest only, never the note", async () => {
  // RECON (opened, nothing proposed) and DECISIONS (proposed, awaiting the person): digest only.
  const recon = await fixture();
  const reconDigest = await readSessionCampaignDigest(recon.root);
  expect(reconDigest?.state).toBe(CampaignStates.recon);
  for (const source of ["compact", "resume"]) {
    expect(JSON.parse(runHook(recon.tempRoot, source)).hookSpecificOutput.additionalContext).toBe(reconDigest!.text);
  }
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  expect((await executeOpen(session, {
    goal: "U7H decisions fixture", workUniverse: ["console"], repositories: ["example/fixture"],
    acceptanceCommands: ["example-check"], humanOnlyOperations: ["merge"], stopConditions: ["fixture complete"],
  })).ok).toBe(true);
  const service = new GaiaService(new InMemoryGaiaRegistrySource({
    generic: { generatedAt: "2026-09-08T00:00:00Z", skills: [] }, named: { generatedAt: "2026-09-08T00:00:00Z", buckets: {} },
  }), { sourceUrl: "https://gaiaskilltree.com", now: () => new Date("2026-11-22T00:00:00Z") });
  const reconned = await executeRecon(service, session, { gaps: ["obra/systematic-debugging"], surface: "any", limit: 1 });
  if (!reconned.ok) throw new Error(`recon failed: ${reconned.error.message}`);
  const cardRef = reconned.recon.gaps[0]!.candidates[0]!.cardRef;
  const proposed = await executePropose(session, {
    reconId: reconned.recon.reconId, phases: ["execution"], arsenal: [{ cardRef, phase: "execution" }], excludedSkills: [],
    recoverLimit: 1, reopenLimit: 1, sessionRetention: 24,
    queue: [{ id: "u-1", skill: "obra/systematic-debugging", reconCitation: cardRef, phase: "execution" }],
  });
  if (!proposed.ok) throw new Error(`propose failed: ${proposed.error.message}`);
  const decisions = await readSessionCampaignDigest(session.root);
  expect(decisions?.state).toBe(CampaignStates.decisions);
  expect(decisions?.approved).toBe(false);
  for (const source of ["compact", "resume"]) {
    const context = JSON.parse(runHook(tempRoot, source)).hookSpecificOutput.additionalContext as string;
    expect(context).toBe(decisions!.text);
    expect(context).not.toContain(QUEUE_NOTE_PREFIX);
  }
});

test.skipIf(process.platform === "win32")("a manifest owned by another user is refused on every attempt", async () => {
  // chown needs privileges, so the owner the hook expects is overridden through the read seam instead.
  const { root } = await fixture();
  const other = (process.getuid?.() ?? 0) + 1;
  const attempts: number[] = [];
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    expectedUid: other, beforeOpen: (attempt) => { attempts.push(attempt); },
  })).rejects.toThrow(/Not a bounded session metadata file/);
  expect(attempts).toEqual([]); // refused at lstat, before any open
  // The same file is read when the expected owner is the real one.
  const ok = await readConfinedJson<{ harnessSessionId: string }>(root, "session.json", 1024 * 1024, { expectedUid: process.getuid?.() });
  expect(ok.harnessSessionId).toBe(SID);
});

test.skipIf(process.platform === "win32")("the owner is checked after open and again on a retry, not only at the first lstat", async () => {
  const { root } = await fixture();
  const real = process.getuid?.() ?? 0;
  const other = real + 1;
  const replace = () => {
    const next = join(root, "session.json.next");
    writeFileSync(next, readFileSync(join(root, "session.json")));
    renameSync(next, join(root, "session.json"));
  };
  // 1. lstat sees the real owner, the opened file (fstat) reports another owner: refused after open, no read, no retry.
  const phases1: string[] = [];
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    expectedUid: (phase, attempt) => { phases1.push(`${phase}${attempt}`); return phase === "lstat" ? real : other; },
  })).rejects.toThrow(/changed before open/);
  expect(phases1).toEqual(["lstat1", "fstat1"]);
  // 2. The file is replaced between lstat and open (retry), and the retry's fstat sees another owner: still refused.
  const phases2: string[] = [];
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    beforeOpen: (attempt) => { if (attempt === 1) replace(); },
    expectedUid: (phase, attempt) => { phases2.push(`${phase}${attempt}`); return phase === "fstat" && attempt === 2 ? other : real; },
  })).rejects.toThrow(/changed before open/);
  expect(phases2).toEqual(["lstat1", "fstat1", "lstat2", "fstat2"]);
  // 3. The retry's lstat sees another owner: refused before the second open.
  const phases3: string[] = [];
  await expect(readConfinedJson(root, "session.json", 1024 * 1024, {
    beforeOpen: (attempt) => { if (attempt === 1) replace(); },
    expectedUid: (phase, attempt) => { phases3.push(`${phase}${attempt}`); return phase === "lstat" && attempt === 2 ? other : real; },
  })).rejects.toThrow(/Not a bounded session metadata file/);
  expect(phases3).toEqual(["lstat1", "fstat1", "lstat2"]);
  // Control: the real owner at every phase, with one replacement, reads on the retry.
  const ok = await readConfinedJson<{ harnessSessionId: string }>(root, "session.json", 1024 * 1024, {
    beforeOpen: (attempt) => { if (attempt === 1) replace(); }, expectedUid: () => real,
  });
  expect(ok.harnessSessionId).toBe(SID);
});


test("the no-writes snapshot detects a rewrite with identical bytes, in place or by rename", async () => {
  const { tempRoot, root } = await fixture();
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const target = join(root, "session.json");
  const bytes = readFileSync(target);
  const before = snapshot(tempRoot);
  const beforeContent = contentSnapshot(tempRoot);
  await sleep(25);
  writeFileSync(target, bytes); // same bytes, in place: mtime and ctime change
  expect(contentSnapshot(tempRoot)).toEqual(beforeContent); // a content-only snapshot cannot see it
  expect(snapshot(tempRoot)).not.toEqual(before);
  const mid = snapshot(tempRoot);
  await sleep(25);
  const next = `${target}.next`;
  writeFileSync(next, bytes);
  renameSync(next, target); // same bytes, new inode
  expect(contentSnapshot(tempRoot)).toEqual(beforeContent);
  expect(snapshot(tempRoot)).not.toEqual(mid);
  // A pure read leaves the snapshot alone.
  const idle = snapshot(tempRoot);
  readFileSync(target);
  expect(snapshot(tempRoot)).toEqual(idle);
});
