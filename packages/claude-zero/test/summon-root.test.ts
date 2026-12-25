import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openSession } from "../../skill-summon/src/summon/session.js";
import { findSummonRoot } from "../src/summon-root.js";

let temp: string;
beforeEach(() => void (temp = mkdtempSync(join(tmpdir(), "summon-root-"))));
afterEach(() => rmSync(temp, { recursive: true, force: true }));

const index = () => join(temp, readdirSync(temp).find((name) => name.startsWith("skill-summon-index-v1"))!);
const edit = (path: string, change: (json: Record<string, unknown>) => void) => {
  const json = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  change(json);
  writeFileSync(path, JSON.stringify(json));
};

describe("findSummonRoot", () => {
  it("finds the session the real engine opened for this conversation, and no other", async () => {
    const mine = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    await openSession({ tempRoot: temp, harnessSessionId: "other" });
    expect(findSummonRoot("mine", temp)).toBe(mine.root);
    expect(findSummonRoot("unknown", temp)).toBeNull();
  });

  it("answers null without an id, an index or a session", () => {
    for (const id of [undefined, null, "", "  ", 7, "mine"]) expect(findSummonRoot(id, temp)).toBeNull();
    expect(readdirSync(temp)).toEqual([]); // and creates nothing
  });

  it("answers null while two servers run for one conversation, then follows the one left", async () => {
    const first = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    const second = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    expect(second.root).not.toBe(first.root);
    expect(findSummonRoot("mine", temp)).toBeNull();
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    edit(join(second.root, "session.json"), (json) => void (json.pid = gone));
    expect(findSummonRoot("mine", temp)).toBe(first.root);
    // None running: the newest, which a resume picks up again.
    edit(join(first.root, "session.json"), (json) => void Object.assign(json, { pid: gone, createdAt: "2026-01-01T00:00:00.000Z" }));
    expect(findSummonRoot("mine", temp)).toBe(second.root);
  });

  // Where PID 1 does not reap, a finished server still answers kill(pid, 0).
  it.skipIf(process.platform !== "linux")("treats a zombie server as finished, as the engine does", async () => {
    const child = 'while [ "$(cat /proc/$PPID/comm)" != sleep ]; do sleep 0.01; done';
    const holder = spawn("/bin/sh", ["-c", `sh -c '${child}' & echo $!; exec sleep 60`], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      const zombie = await new Promise<number>((resolve, reject) => {
        holder.once("error", reject);
        holder.stdout!.once("data", (chunk) => resolve(Number(String(chunk).trim())));
      });
      await vi.waitFor(() => expect(readFileSync(`/proc/${zombie}/status`, "utf-8")).toMatch(/State:\s+Z/), { timeout: 5000 });
      const older = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
      const newer = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
      const gone = spawnSync(process.execPath, ["-e", ""]).pid;
      edit(join(older.root, "session.json"), (json) => void Object.assign(json, { pid: zombie, createdAt: "2026-01-01T00:00:00.000Z" }));
      edit(join(newer.root, "session.json"), (json) => void (json.pid = gone));
      expect(findSummonRoot("mine", temp)).toBe(newer.root);
    } finally {
      holder.kill("SIGKILL");
    }
  });

  it("refuses a manifest that names another conversation", async () => {
    const { root } = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    edit(join(root, "session.json"), (json) => void (json.harnessSessionId = "other"));
    expect(findSummonRoot("mine", temp)).toBeNull();
  });

  it("refuses roots outside the temp dir, oddly named, or symlinked", async () => {
    const { root } = await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    const [entry] = readdirSync(index());
    const link = join(temp, "skill-summon-session-link");
    symlinkSync(root, link, "junction");
    const outside = mkdtempSync(join(tmpdir(), "skill-summon-session-"));
    try {
      writeFileSync(join(outside, "session.json"), readFileSync(join(root, "session.json")));
      edit(join(index(), entry!), (json) => void (json.roots = [link, `${link}/`, outside, join(root, "skills"), "relative", 7, null]));
      expect(findSummonRoot("mine", temp)).toBeNull();
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("refuses an index others can write", async () => {
    await openSession({ tempRoot: temp, harnessSessionId: "mine" });
    chmodSync(index(), 0o777);
    expect(findSummonRoot("mine", temp)).toBeNull();
  });
});
