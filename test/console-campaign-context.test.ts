import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { HARNESS_PATHS } from "../packages/status/src/compat.js";
import { ultraDigest, type UltraEvent, type UltraPlan } from "../packages/core/src/index.js";
import {
  MAX_DIGEST_CHARS, QUEUE_NOTE_PREFIX, boundDigest, campaignContextOutput, campaignNote, composeCampaignContext, readCampaignState,
  readConfinedJson,
} from "../packages/console/src/campaign-context.js";
import { appendUltra, loadUltra } from "../packages/skill-summon/src/ultra/store.js";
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

const PLAN: UltraPlan = {
  goal: "Hook fixture", strategy: "One loop.", alternatives: "",
  phases: [{ name: "Work", why: "", queries: ["work"], skills: [], units: ["one", "two"] }],
  automatic: [], humanOnly: [], acceptanceCommands: ["npm test"], recoverLimit: 1, reopenLimit: 1, sessionRetention: 4, notes: [],
};
const BY = { multiplexed: false, testDriver: true };
const PLANNED: UltraEvent[] = [{ type: "plan", plan: PLAN, planSha256: "p" }];
const RUNNING: UltraEvent[] = [...PLANNED, { type: "approve", answer: "approve", planSha256: "p", by: BY }];

async function seed(root: string, events: readonly UltraEvent[]) {
  for (const event of events) {
    const r = await appendUltra(root, event);
    if (!r.ok) throw new Error(r.error);
  }
}

async function fixture(events: readonly UltraEvent[] = PLANNED) {
  const tempRoot = tempDir();
  const session = await openSession({ tempRoot, harnessSessionId: SID });
  await seed(session.root, events);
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
const context = (out: string) => JSON.parse(out).hookSpecificOutput.additionalContext as string;

test("installed hook emits nothing without a campaign, on other sources, or for another session", async () => {
  const empty = await fixture([]);
  expect(runHook(empty.tempRoot, "resume")).toBe("");
  const live = await fixture();
  expect(runHook(live.tempRoot, "resume", "another-session")).toBe("");
  expect(runHook(live.tempRoot, "startup")).toBe("");
  expect(runHook(live.tempRoot, "clear")).toBe("");
  expect(await campaignContextOutput({ ...live, source: "resume", sessionId: SID, env: { CLAUDE_CODE_SESSION_ID: "other" } })).toBe("");
});

test("a running campaign gets its digest with the direction and the step note on compact and resume; nothing is written", async () => {
  const { tempRoot, root } = await fixture(RUNNING);
  const state = (await loadUltra(root)).state;
  for (const source of ["compact", "resume"] as const) {
    const before = snapshot(tempRoot);
    await new Promise((resolve) => setTimeout(resolve, 25)); // so a rewrite would show in mtime and ctime
    const injected = context(runHook(tempRoot, source));
    expect(snapshot(tempRoot)).toEqual(before);
    const [digest, note, ...rest] = injected.split("\n\n");
    expect(rest).toEqual([]);
    expect(digest).toBe(ultraDigest(state));
    expect(digest).toMatch(/^Ultra · exploring · phase 1\/1 · unit 1\/2/);
    expect(note).toBe(campaignNote(source, state));
    expect(note).toContain("op step");
    expect(note).toContain("direction exploring");
    expect(authorityHits(injected)).toEqual([]);
  }
});

test("the note follows the direction, and a planning campaign is pointed at approval", async () => {
  const converge = await fixture([...RUNNING, { type: "step", step: { mode: "converge" }, relayed: BY }]);
  expect(context(runHook(converge.tempRoot, "compact"))).toMatch(/Ultra · converging[\s\S]*direction converging: ask the person a few questions at a time/);
  const planning = await fixture();
  const injected = context(runHook(planning.tempRoot, "resume"));
  expect(injected).toMatch(/^Ultra · planning · plan ready, waiting for your approval\n\n\[Skill Ultra\]/);
  expect(injected).toContain("op status");
  expect(injected).toContain("op approve");
});

test("an ended or corrupted campaign injects nothing; a forged projection is ignored", async () => {
  const stopped = await fixture([...RUNNING, { type: "step", step: { stop: "enough" }, relayed: BY }]);
  expect(runHook(stopped.tempRoot, "resume")).toBe("");
  const { tempRoot, root } = await fixture(RUNNING);
  const original = runHook(tempRoot, "resume");
  writeFileSync(join(root, "campaign/status.json"), JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "DONE" }));
  expect(runHook(tempRoot, "resume")).toBe(original);
  writeFileSync(join(root, "campaign/trace.jsonl"), `${readFileSync(join(root, "campaign/trace.jsonl"), "utf8")}{not json\n`);
  expect(runHook(tempRoot, "resume")).toBe("");
  expect(await readCampaignState(root)).toBeNull();
});

test("with two indexed roots for one session the hook describes the newest, the root re-attach would serve", async () => {
  const tempRoot = tempDir();
  const older = await openSession({ tempRoot, harnessSessionId: SID });
  await seed(older.root, RUNNING);
  await new Promise((resolve) => setTimeout(resolve, 25));
  // This process is alive, so a second server for the same harness session cannot re-attach and makes a new root.
  const newer = await openSession({ tempRoot, harnessSessionId: SID });
  expect(newer.root).not.toBe(older.root);
  const index = readdirSync(tempRoot).find((name) => name.startsWith("skill-summon-index-v1"))!;
  const entryFile = join(tempRoot, index, readdirSync(join(tempRoot, index))[0]!);
  const order = (...list: string[]) => writeFileSync(entryFile, JSON.stringify({ version: 1, roots: list }));
  for (const listed of [[older.root, newer.root], [newer.root, older.root]]) {
    order(...listed);
    expect(runHook(tempRoot, "resume")).toBe(""); // the newest root has no campaign
  }
  await seed(newer.root, PLANNED);
  for (const listed of [[older.root, newer.root], [newer.root, older.root]]) {
    order(...listed);
    expect(context(runHook(tempRoot, "resume"))).toMatch(/^Ultra · planning/);
  }
});

test("the injected digest is bounded and says so when truncated; a normal digest is untouched", async () => {
  const long = `Ultra · explore · ${"owner/skill-".repeat(400)}`;
  const bounded = boundDigest(long);
  expect(bounded.length).toBe(MAX_DIGEST_CHARS);
  expect(bounded.endsWith("[digest truncated]")).toBe(true);
  const { tempRoot, root } = await fixture([
    ...RUNNING,
    { type: "summoned", skills: Array.from({ length: 60 }, (_, i) => `owner-${i}/skill-${"x".repeat(40)}`) },
  ]);
  const state = (await loadUltra(root)).state;
  expect(ultraDigest(state).length).toBeGreaterThan(MAX_DIGEST_CHARS);
  const [digest] = context(runHook(tempRoot, "resume")).split("\n\n");
  expect(digest).toBe(boundDigest(ultraDigest(state)));
  expect(composeCampaignContext("resume", state).startsWith(digest!)).toBe(true);
  expect(QUEUE_NOTE_PREFIX).toBe("[Skill Ultra]");
});

test("the console's disclosed reads and notes match what the hook does", () => {
  const claude = HARNESS_PATHS.find((p) => p.id === "claude")!;
  const entry = claude.console.trust.find((e) => e.id === "skill-heaven-console")!;
  const reads = entry.reads.join(" ");
  for (const word of ["session.json", "U0b index", "campaign trace", "resume|compact"]) expect(reads).toContain(word);
  expect((entry.notes ?? []).join(" ")).toMatch(/digest shows the direction.*2000 characters.*op step.*grants nothing/);
  const readme = readFileSync(join(import.meta.dirname, "../plugins/skill-heaven-console/README.md"), "utf8");
  expect(readme).toMatch(/the campaign digest to the model's context/);
  expect(readme).toContain(`cut at ${MAX_DIGEST_CHARS} characters`);
  expect(readme).toContain("both SessionStart hooks disappear");
  expect(readme).toContain("records nothing and grants no permission");
  expect(JSON.parse(readFileSync(join(import.meta.dirname, "../plugins/skill-heaven-console/hooks/hooks.json"), "utf8")).hooks.SessionStart).toHaveLength(2);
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
