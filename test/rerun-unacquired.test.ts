import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOT_ACQUIRED, maybeRerun, onlyUnacquired } from "../scripts/rerun-unacquired.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(resolve(REPO, path), "utf8");

// #460: GitHub cancels a macOS job that no hosted runner picked up. Nothing of ours ran, so the
// run is re-run once. The cases that matter are the ones that must NOT be re-run: a job that ran
// and failed, a job cancelled by a newer push, a re-run, a fork, a commit nobody needs any more.

const SLUG = "owner/repo";
const missingRunner = { message: `The job ${NOT_ACQUIRED} hosted even after multiple attempts` };
const supersededNote = { message: "Canceling since a higher priority waiting request for group exists" };

const passed = (id: number) => ({ id, name: `job ${id}`, conclusion: "success", runner_name: "GitHub Actions 1" });
const unacquired = (id: number) => ({ id, name: "macos", conclusion: "cancelled", runner_name: "" });

describe("onlyUnacquired", () => {
  it("accepts a run whose only problem is a job that never had a runner", () => {
    expect(onlyUnacquired([passed(1), unacquired(2)], { 2: [missingRunner] })).toBe(true);
  });

  it("accepts every never-started job when there are several", () => {
    expect(onlyUnacquired([unacquired(1), unacquired(2)], { 1: [missingRunner], 2: [missingRunner] })).toBe(true);
  });

  it("ignores skipped jobs", () => {
    expect(onlyUnacquired([{ id: 1, name: "x", conclusion: "skipped" }, unacquired(2)], { 2: [missingRunner] })).toBe(true);
  });

  it("refuses a run with nothing wrong", () => {
    expect(onlyUnacquired([passed(1), passed(2)], {})).toBe(false);
  });

  it("refuses a job that ran and failed, even beside an unacquired one", () => {
    const failed = { id: 3, name: "windows", conclusion: "failure", runner_name: "GitHub Actions 2" };
    expect(onlyUnacquired([unacquired(2), failed], { 2: [missingRunner] })).toBe(false);
  });

  it("refuses a job that ran and was then cancelled", () => {
    const cancelledOnRunner = { id: 2, name: "windows", conclusion: "cancelled", runner_name: "GitHub Actions 2" };
    expect(onlyUnacquired([cancelledOnRunner], { 2: [missingRunner] })).toBe(false);
  });

  it("refuses a never-started job cancelled for another reason, such as a newer push", () => {
    expect(onlyUnacquired([unacquired(2)], { 2: [supersededNote] })).toBe(false);
    expect(onlyUnacquired([unacquired(2)], { 2: [] })).toBe(false);
    expect(onlyUnacquired([unacquired(2)], {})).toBe(false);
  });

  it("does not count an informational cell that ran, whatever its result", () => {
    const info = (id: number, conclusion: string) => ({ id, name: "codex alpha (informational)", conclusion, runner_name: "GitHub Actions 3" });
    expect(onlyUnacquired([unacquired(2), info(3, "failure")], { 2: [missingRunner] })).toBe(true);
    expect(onlyUnacquired([unacquired(2), info(3, "cancelled")], { 2: [missingRunner] })).toBe(true);
  });

  it("still counts an informational cell that never started, and a pinned cell that failed", () => {
    const stuck = { id: 3, name: "agy latest (informational)", conclusion: "cancelled", runner_name: "" };
    expect(onlyUnacquired([unacquired(2), stuck], { 2: [missingRunner] })).toBe(false);
    const midName = { id: 5, name: "x (informational) y", conclusion: "failure", runner_name: "GitHub Actions 3" };
    expect(onlyUnacquired([unacquired(2), midName], { 2: [missingRunner] })).toBe(false);
    const pinned = { id: 4, name: "codex 0.179.0 (pinned, blocking)", conclusion: "failure", runner_name: "GitHub Actions 3" };
    expect(onlyUnacquired([unacquired(2), pinned], { 2: [missingRunner] })).toBe(false);
  });

  it("treats a neutral job as passed", () => {
    expect(onlyUnacquired([{ id: 1, name: "x", conclusion: "neutral" }, unacquired(2)], { 2: [missingRunner] })).toBe(true);
  });

  it("refuses a job that has no conclusion yet", () => {
    expect(onlyUnacquired([{ id: 1, name: "x", conclusion: null }], {})).toBe(false);
  });
});

type Call = [method: string, path: string];

/** A fake GitHub: answers what the script asks and records every call. */
function fakeGithub(answers: { run?: object; jobs?: object[]; annotations?: Record<number, object[]>; tip?: string; pr?: object }) {
  const calls: Call[] = [];
  const api = async (method: string, path: string) => {
    calls.push([method, path]);
    if (method === "POST") return null;
    if (/\/actions\/runs\/\d+$/.test(path)) return { run_attempt: 1, conclusion: "failure", event: "push", head_branch: "main", head_sha: "abc", head_repository: { full_name: SLUG }, ...answers.run };
    if (path.includes("/jobs?")) return { jobs: answers.jobs ?? [passed(1), unacquired(2)] };
    if (path.includes("/annotations")) return answers.annotations?.[Number(/check-runs\/(\d+)/.exec(path)![1])] ?? [missingRunner];
    if (path.includes("/commits/")) return { sha: answers.tip ?? "abc" };
    if (path.includes("/pulls/")) return answers.pr ?? { state: "open", head: { sha: "abc" } };
    throw new Error(`unexpected ${method} ${path}`);
  };
  const rerun = () => calls.filter(([method]) => method === "POST");
  return { api, calls, rerun };
}

const attempt = (g: ReturnType<typeof fakeGithub>) => maybeRerun({ api: g.api, repo: SLUG, runId: "42", defaultBranch: "main", log: () => {} });

describe("maybeRerun", () => {
  it("re-runs the failed jobs of a push to main that only lacked a runner", async () => {
    const g = fakeGithub({});
    expect(await attempt(g)).toBe(true);
    expect(g.rerun()).toEqual([["POST", `/repos/${SLUG}/actions/runs/42/rerun-failed-jobs`]]);
  });

  it("re-runs a scheduled run that is still on the tip of main", async () => {
    const g = fakeGithub({ run: { event: "schedule" } });
    expect(await attempt(g)).toBe(true);
  });

  it("re-runs a run of a pull request whose head has not moved", async () => {
    const g = fakeGithub({ run: { event: "pull_request", head_branch: "feat/x", pull_requests: [{ number: 7 }] } });
    expect(await attempt(g)).toBe(true);
  });

  it("also accepts a run that GitHub reports as cancelled, on the same terms", async () => {
    expect(await attempt(fakeGithub({ run: { conclusion: "cancelled" } }))).toBe(true);
  });

  it("never re-runs a re-run", async () => {
    const g = fakeGithub({ run: { run_attempt: 2 } });
    expect(await attempt(g)).toBe(false);
    expect(g.calls).toHaveLength(1);
  });

  it("does nothing for a run that passed", async () => {
    const g = fakeGithub({ run: { conclusion: "success" } });
    expect(await attempt(g)).toBe(false);
    expect(g.rerun()).toEqual([]);
  });

  it("does nothing for a fork, before it reads any job", async () => {
    const g = fakeGithub({ run: { head_repository: { full_name: "someone/repo" } } });
    expect(await attempt(g)).toBe(false);
    expect(g.calls).toHaveLength(1);
  });

  it("does nothing when main has moved on", async () => {
    const g = fakeGithub({ tip: "newer" });
    expect(await attempt(g)).toBe(false);
    expect(g.rerun()).toEqual([]);
  });

  it("does nothing for a push to another branch", async () => {
    expect(await attempt(fakeGithub({ run: { head_branch: "dev/x" } }))).toBe(false);
  });

  it("does nothing when the pull request has a newer head, or is closed", async () => {
    const run = { event: "pull_request", head_branch: "feat/x", pull_requests: [{ number: 7 }] };
    expect(await attempt(fakeGithub({ run, pr: { state: "open", head: { sha: "newer" } } }))).toBe(false);
    expect(await attempt(fakeGithub({ run, pr: { state: "closed", head: { sha: "abc" } } }))).toBe(false);
  });

  it("does nothing for a pull request run with no pull request attached, and for other events", async () => {
    expect(await attempt(fakeGithub({ run: { event: "pull_request", pull_requests: [] } }))).toBe(false);
    expect(await attempt(fakeGithub({ run: { event: "workflow_dispatch" } }))).toBe(false);
  });

  it("does nothing when a job ran and failed", async () => {
    const failed = { id: 3, name: "windows", conclusion: "failure", runner_name: "GitHub Actions 2" };
    const g = fakeGithub({ jobs: [unacquired(2), failed] });
    expect(await attempt(g)).toBe(false);
    expect(g.rerun()).toEqual([]);
  });

  it("does nothing when a never-started job was cancelled for another reason", async () => {
    const g = fakeGithub({ annotations: { 2: [supersededNote] } });
    expect(await attempt(g)).toBe(false);
    expect(g.rerun()).toEqual([]);
  });

  it("reads every page of jobs, so a real failure past the first hundred still stops the re-run", async () => {
    const calls: Call[] = [];
    const filler = Array.from({ length: 100 }, (_, i) => passed(1000 + i));
    const failed = { id: 5000, name: "windows", conclusion: "failure", runner_name: "GitHub Actions 2" };
    const api = async (method: string, path: string) => {
      calls.push([method, path]);
      if (/\/actions\/runs\/\d+$/.test(path)) return { run_attempt: 1, conclusion: "failure", event: "push", head_branch: "main", head_sha: "abc", head_repository: { full_name: SLUG } };
      if (path.includes("/commits/")) return { sha: "abc" };
      if (path.endsWith("&page=1")) return { jobs: [...filler.slice(0, 99), unacquired(2)] };
      if (path.endsWith("&page=2")) return { jobs: [failed] };
      return [missingRunner];
    };
    expect(await maybeRerun({ api, repo: SLUG, runId: "42", defaultBranch: "main", log: () => {} })).toBe(false);
    expect(calls.some(([m]) => m === "POST")).toBe(false);
  });

  it("only reads annotations for jobs that never started", async () => {
    const g = fakeGithub({ jobs: [passed(1), passed(5), unacquired(2)] });
    await attempt(g);
    expect(g.calls.filter(([, path]) => path.includes("/annotations")).map(([, path]) => path)).toEqual([`/repos/${SLUG}/check-runs/2/annotations`]);
  });

  it("lets an API failure surface instead of hiding it", async () => {
    const api = async () => {
      throw new Error("GET /x answered HTTP 403");
    };
    await expect(maybeRerun({ api, repo: SLUG, runId: "42", defaultBranch: "main", log: () => {} })).rejects.toThrow("HTTP 403");
  });
});

describe("the workflow that calls it", () => {
  const wf = read(".github/workflows/rerun-unacquired.yml");
  const nameOf = (file: string) => /^name:\s*(.+)$/m.exec(read(`.github/workflows/${file}`))![1].trim();

  it("watches exactly the workflows that hold the macOS jobs, by their current names", () => {
    const watched = /workflows:\s*\[([^\]]+)\]/.exec(wf)![1].split(",").map((s) => s.trim());
    expect(watched).toEqual([nameOf("platforms.yml"), nameOf("harness-compat.yml")]);
  });

  it("holds no permission the script does not use, and none on write beyond re-running", () => {
    expect(wf).toMatch(/^permissions: \{\}$/m);
    const block = /^    permissions:\n((?:      .+\n)+)/m.exec(wf)![1];
    expect(block.trim().split("\n").map((l) => l.trim()).sort()).toEqual(["actions: write", "checks: read", "contents: read", "pull-requests: read"]);
  });

  it("runs only the default branch's code: no checkout ref, no event text inside a shell command", () => {
    expect(wf).not.toMatch(/^\s*ref:/m);
    const shell = [...wf.matchAll(/^\s*run:\s*(.+)$/gm)].map((m) => m[1]);
    expect(shell).toEqual(["node scripts/rerun-unacquired.mjs"]);
  });

  it("stops at the first re-run, so a re-run is never re-run again", () => {
    const condition = /^    if: \$\{\{ (.+) \}\}$/m.exec(wf)![1];
    expect(condition).toBe("github.event.workflow_run.run_attempt == 1 && (github.event.workflow_run.conclusion == 'failure' || github.event.workflow_run.conclusion == 'cancelled')");
  });
});
