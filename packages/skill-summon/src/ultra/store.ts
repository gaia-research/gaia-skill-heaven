// Session-only persistence for the Skill Ultra campaign (#126 reshape, B2).
// The trace is the only source of truth: <session>/campaign/trace.jsonl, one
// accepted event per line. plan.md, plan.json and status.json are projections
// rewritten after each accepted event. Everything stays inside the disposable
// session root (P3); reads refuse symlinks, foreign owners and oversize files.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rm } from "node:fs/promises";
import path from "node:path";

import {
  applyUltraEvent,
  foldUltra,
  initialUltraState,
  renderUltraPlan,
  ultraControllerStatus,
  ultraPlanJson,
  UltraStates,
  type UltraEvent,
  type UltraState,
} from "skill-zero";

import { replaceFile } from "../summon/replace-file.js";
import { assertConfinedPath } from "../summon/session-ownership.js";

export const ULTRA_DIR = "campaign";
export const ULTRA_TRACE = "trace.jsonl";
export const ULTRA_PLAN_MD = "plan.md";
export const ULTRA_PLAN_JSON = "plan.json";
export const ULTRA_STATUS = "status.json";
export const MAX_ULTRA_TRACE_BYTES = 16 * 1024 * 1024;

export type UltraLoad = Readonly<{
  /** False before any campaign event was written in this session. */
  exists: boolean;
  state: UltraState;
  events: readonly UltraEvent[];
  /** Set when the trace cannot be read or folded; the campaign is then not live. */
  corrupted: string | null;
  /** sha256 of the trace bytes, used to key the pause boundary on resume. */
  recordSha256: string | null;
}>;

/** Session roots with a campaign that was planning or running when this process last read or wrote its record. */
const openCampaigns = new Set<string>();

/** Whether a campaign was open when its record was last seen, for a record that is gone since (#414). */
export function campaignWasOpen(root: string): boolean {
  return openCampaigns.has(path.resolve(root));
}

/** Whether the record of an open campaign is gone. A cleanup of the temp folder can delete files and leave folders. */
export async function campaignRecordIsGone(root: string): Promise<boolean> {
  if (!campaignWasOpen(root)) return false;
  const gone = await lstat(path.join(ultraDir(root), ULTRA_TRACE)).then((st) => st.size === 0, (error) => error.code === "ENOENT");
  return gone && campaignWasOpen(root);
}

/** After its loss was noted: a new campaign can start. */
export function forgetCampaign(root: string): void {
  openCampaigns.delete(path.resolve(root));
}

function seen(root: string, state: UltraState): void {
  const open = state.state === UltraStates.planning || state.state === UltraStates.running;
  if (open) openCampaigns.add(path.resolve(root));
  else openCampaigns.delete(path.resolve(root));
}

const ownedByMe = (uid: number) => process.getuid === undefined || process.getuid() === uid;

export function ultraDir(root: string): string {
  return path.join(root, ULTRA_DIR);
}

async function readTrace(root: string): Promise<string | null> {
  const dir = ultraDir(root);
  const file = path.join(dir, ULTRA_TRACE);
  await assertConfinedPath(root, file, "Campaign trace");
  let dirStat;
  try {
    dirStat = await lstat(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory() || !ownedByMe(dirStat.uid)) {
    throw new Error("Campaign directory must be a real directory owned by this user.");
  }
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    const st = await handle.stat();
    if (!st.isFile() || !ownedByMe(st.uid)) throw new Error("Campaign trace must be a regular file owned by this user.");
    if (st.size > MAX_ULTRA_TRACE_BYTES) throw new Error("Campaign trace is too large.");
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

/** Read-only load: folds the trace without taking any claim or writing anything. */
export async function loadUltra(root: string): Promise<UltraLoad> {
  const empty = { exists: false, state: initialUltraState(), events: [], corrupted: null, recordSha256: null };
  let raw: string | null;
  try {
    raw = await readTrace(root);
  } catch (error) {
    return { ...empty, exists: true, corrupted: error instanceof Error ? error.message : String(error) };
  }
  if (raw === null || raw.length === 0) {
    // Not the same as no campaign: a gate that asks here stays closed.
    return campaignWasOpen(root) ? { ...empty, exists: true, corrupted: "the record of the open campaign is gone" } : empty;
  }
  const recordSha256 = createHash("sha256").update(raw).digest("hex");
  const events: UltraEvent[] = [];
  try {
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as { event?: unknown };
      if (!parsed || typeof parsed !== "object" || !parsed.event || typeof parsed.event !== "object") {
        throw new Error("a trace line has no event");
      }
      events.push(parsed.event as UltraEvent);
    }
    const folded = foldUltra(events);
    if (!folded.ok) return { ...empty, exists: true, events, corrupted: folded.error, recordSha256 };
    seen(root, folded.state);
    return { exists: true, state: folded.state, events, corrupted: null, recordSha256 };
  } catch (error) {
    return { ...empty, exists: true, events, corrupted: `the campaign trace is unreadable (${error instanceof Error ? error.message : String(error)})`, recordSha256 };
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Serialize campaign reads-then-writes for one session root inside this process. */
export function withUltraLock<T>(root: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(root);
  const prior = queues.get(key) ?? Promise.resolve();
  const run = prior.then(fn, fn);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/**
 * Whether the trace has room for this event at its next sequence number. Read under
 * withUltraLock before work that must be recorded, so nothing is delivered that the
 * record cannot hold (pi-reviewer on #298).
 */
export async function ultraTraceHasRoom(root: string, event: UltraEvent, seq: number, headroom = 0): Promise<boolean> {
  const line = `${JSON.stringify({ seq, event })}\n`;
  const size = await lstat(path.join(ultraDir(root), ULTRA_TRACE)).then((st) => st.size, () => 0);
  return size + Buffer.byteLength(line) + headroom <= MAX_ULTRA_TRACE_BYTES;
}

/** Room kept for skill ids a suite adds beyond the candidates a summon can deliver. */
export const ULTRA_SUMMON_HEADROOM = 64 * 1024;

export type UltraAppend = Readonly<{ ok: true; state: UltraState }> | Readonly<{ ok: false; error: string; state: UltraState }>;

/**
 * Apply an event to the state folded from disk and, when it is accepted, append
 * it. Call inside withUltraLock. A refused event writes nothing.
 */
export async function appendUltraUnlocked(root: string, event: UltraEvent): Promise<UltraAppend> {
  const loaded = await loadUltra(root);
  if (loaded.corrupted) return { ok: false, error: `The campaign cannot continue: ${loaded.corrupted}`, state: loaded.state };
  const applied = applyUltraEvent(loaded.state, event);
  if (!applied.ok) return { ok: false, error: applied.error, state: loaded.state };
  const dir = ultraDir(root);
  await assertConfinedPath(root, dir, "Campaign directory");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const dirStat = await lstat(dir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new Error("Campaign directory must be a real directory.");
  const line = `${JSON.stringify({ seq: loaded.events.length, event })}\n`;
  // Never write what the next load could not read back.
  const size = await lstat(path.join(dir, ULTRA_TRACE)).then((st) => st.size, () => 0);
  if (size + Buffer.byteLength(line) > MAX_ULTRA_TRACE_BYTES) {
    return { ok: false, error: "the campaign record would grow past the size it can be read back at; nothing was recorded. Finish or stop this campaign.", state: loaded.state };
  }
  const handle = await open(
    path.join(dir, ULTRA_TRACE),
    constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    await handle.write(line);
  } finally {
    await handle.close();
  }
  seen(root, applied.state);
  // The event is recorded once it is in the trace. The projections are rebuilt
  // from the trace on the next write, so a failure here never un-records it.
  await writeProjections(root, applied.state).catch(() => undefined);
  return { ok: true, state: applied.state };
}

export function appendUltra(root: string, event: UltraEvent): Promise<UltraAppend> {
  return withUltraLock(root, () => appendUltraUnlocked(root, event));
}

async function writeAtomic(dir: string, name: string, content: string): Promise<void> {
  const tmp = path.join(dir, `.${name}.tmp-${process.pid}-${randomUUID()}`);
  try {
    const handle = await open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
    try {
      const target = await lstat(path.join(dir, name));
      if (target.isSymbolicLink() || !target.isFile()) throw new Error(`${name} must be a regular file.`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await replaceFile(tmp, path.join(dir, name));
  } finally {
    await rm(tmp, { force: true });
  }
}

async function writeProjections(root: string, state: UltraState): Promise<void> {
  const dir = ultraDir(root);
  if (state.plan) {
    await writeAtomic(dir, ULTRA_PLAN_MD, renderUltraPlan(state.plan));
    await writeAtomic(dir, ULTRA_PLAN_JSON, `${JSON.stringify(ultraPlanJson(state.plan), null, 2)}\n`);
  }
  await writeAtomic(dir, ULTRA_STATUS, `${JSON.stringify(ultraControllerStatus(state))}\n`);
}
