#!/usr/bin/env node
// Re-runs, once, a finished CI run whose only problem is that GitHub never gave a job a runner.
//
// macOS arm64 hosted runners are scarce. A job that waits for one is sometimes cancelled
// before it starts, with the annotation "The job was not acquired by Runner of type hosted
// even after multiple attempts". Nothing of ours ran, so the red mark says nothing about the
// change, but it is still red on `main` and on the pull request (#460).
//
// This runs from `.github/workflows/rerun-unacquired.yml` after `Platforms` or `Harness
// compat` finishes, and calls "re-run failed jobs" on that run when ALL of this holds:
//
//   - it is the first attempt, so a run is re-run at most once;
//   - it came from this repository, not a fork;
//   - its commit is still the head of `main` (push, schedule) or of its open pull request,
//     so a newer commit never makes us queue for a runner that nobody needs any more;
//   - every job that did not pass was cancelled with no runner and carries the
//     "not acquired" annotation. A job that ran and failed, or was cancelled by a newer push,
//     never matches, so a real failure is never re-run away. The one exception is an
//     "(informational)" cell that ran: the workflows mark those continue-on-error, they never
//     fail the run, and the API still reports them as failed, so they are not counted.
//
// It only ever re-runs; it never changes what a job requires or how a job is judged.
//
//   GH_TOKEN=... GITHUB_REPOSITORY=owner/name RUN_ID=123 DEFAULT_BRANCH=main \
//     node scripts/rerun-unacquired.mjs

import { pathToFileURL } from "node:url";

/** The sentence GitHub puts on a job it could not give a runner. */
export const NOT_ACQUIRED = "was not acquired by Runner";

/**
 * @typedef {{ id: number, name: string, conclusion: string | null, runner_name?: string | null }} Job
 * @typedef {{ message?: string | null }} Annotation
 * @typedef {{
 *   run_attempt: number,
 *   conclusion: string | null,
 *   event: string,
 *   head_branch: string | null,
 *   head_sha: string,
 *   head_repository?: { full_name?: string } | null,
 *   pull_requests?: { number: number }[] | null,
 * }} Run
 * @typedef {(method: "GET" | "POST", path: string) => Promise<any>} Api
 */

/** The suffix the workflows give a cell that may fail without failing the run. */
export const INFORMATIONAL = /\(informational\)$/;

/** A job that never had a runner: it was cancelled and no machine ever picked it up. @param {Job} job */
export const neverStarted = (job) => job.conclusion === "cancelled" && !job.runner_name;

/**
 * True when the jobs that did not pass are all jobs GitHub could not find a runner for.
 * @param {Job[]} jobs
 * @param {Record<number, Annotation[]>} annotations the annotations of each never-started job, by job id
 */
export function onlyUnacquired(jobs, annotations) {
  const problems = jobs.filter(
    (job) =>
      job.conclusion !== "success" &&
      job.conclusion !== "skipped" &&
      job.conclusion !== "neutral" &&
      !(INFORMATIONAL.test(job.name) && !neverStarted(job)),
  );
  return (
    problems.length > 0 &&
    problems.every((job) => neverStarted(job) && (annotations[job.id] ?? []).some((a) => a.message?.includes(NOT_ACQUIRED)))
  );
}

/**
 * @param {{ api: Api, repo: string, runId: string, defaultBranch: string, log?: (line: string) => void }} options
 * @returns {Promise<boolean>} whether a re-run was requested
 */
export async function maybeRerun({ api, repo, runId, defaultBranch, log = console.log }) {
  /** @param {string} why */
  const skip = (why) => {
    log(`Not re-running run ${runId}: ${why}.`);
    return false;
  };

  /** @type {Run} */
  const run = await api("GET", `/repos/${repo}/actions/runs/${runId}`);
  if (run.run_attempt !== 1) return skip("it is already a re-run");
  if (run.conclusion !== "failure" && run.conclusion !== "cancelled") return skip(`it ended ${run.conclusion}`);
  if (run.head_repository?.full_name !== repo) return skip("it comes from a fork");

  if (run.event === "pull_request") {
    const number = run.pull_requests?.[0]?.number;
    if (number === undefined) return skip("no pull request is attached to it");
    const pr = await api("GET", `/repos/${repo}/pulls/${number}`);
    if (pr.state !== "open" || pr.head?.sha !== run.head_sha) return skip(`pull request #${number} has moved on`);
  } else if (run.event === "push" || run.event === "schedule") {
    if (run.head_branch !== defaultBranch) return skip(`it ran on ${run.head_branch}, not ${defaultBranch}`);
    const tip = await api("GET", `/repos/${repo}/commits/${defaultBranch}`);
    if (tip.sha !== run.head_sha) return skip(`${defaultBranch} has moved on`);
  } else {
    return skip(`a ${run.event} run is not covered`);
  }

  /** @type {Job[]} */
  const jobs = [];
  for (let page = 1; ; page++) {
    const batch = await api("GET", `/repos/${repo}/actions/runs/${runId}/jobs?per_page=100&page=${page}`);
    jobs.push(...batch.jobs);
    if (batch.jobs.length < 100) break;
  }

  /** @type {Record<number, Annotation[]>} */
  const annotations = {};
  for (const job of jobs.filter(neverStarted)) annotations[job.id] = await api("GET", `/repos/${repo}/check-runs/${job.id}/annotations`);

  if (!onlyUnacquired(jobs, annotations)) return skip("a job failed for a reason other than a missing runner, or nothing is wrong");

  await api("POST", `/repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`);
  log(`Re-ran the failed jobs of run ${runId}: GitHub never gave them a runner.`);
  return true;
}

/** @param {string} token @returns {Api} */
function githubApi(token) {
  return async (method, path) => {
    const response = await fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "skill-heaven-ci",
      },
    });
    if (!response.ok) throw new Error(`${method} ${path} answered HTTP ${response.status}`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GH_TOKEN, GITHUB_REPOSITORY, RUN_ID, DEFAULT_BRANCH } = process.env;
  if (!GH_TOKEN) throw new Error("GH_TOKEN is not set");
  if (!GITHUB_REPOSITORY || !/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY)) throw new Error("GITHUB_REPOSITORY is not owner/name");
  if (!RUN_ID || !/^\d+$/.test(RUN_ID)) throw new Error("RUN_ID is not a run id");
  if (!DEFAULT_BRANCH) throw new Error("DEFAULT_BRANCH is not set");
  await maybeRerun({ api: githubApi(GH_TOKEN), repo: GITHUB_REPOSITORY, runId: RUN_ID, defaultBranch: DEFAULT_BRANCH });
}
