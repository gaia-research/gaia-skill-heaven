# U7 Terra review — evidence slice

- Reviewed SHA: `8b668eae649a1a8798700dd60271de2c471fc224`
- Reviewer: `reviewer`, `openai/gpt-6.1-terra:high`, thinking `high`
- Verdict: **BLOCKED**
- Blocking findings: **yes**

## Status

**BLOCKED** — reviewed HEAD `8b668eae649a1a8798700dd60271de2c471fc224`.

The historic records support narrower observations, but they do not complete the lane’s fresh-config and repaired-hook behavioral evidence.

## Findings

- `docs/evidence/ultra-126/PROBE.md:322` — [warning; blocking]: The fresh-configuration smoke exited unauthenticated without a model turn, and the recorded behavioral runs do not establish the brief’s fresh-config requirement. A fresh working directory and `TMPDIR` are not a fresh authenticated harness configuration. Complete authorized fresh-config behavioral probes, or obtain an explicit waiver; the smoke itself cannot validate them.

- `docs/evidence/ultra-126/PROBE.md:411` — [warning; blocking]: The P4 rates are correctly bounded as **first calls visible to the tee**, not “`next` before anything else.” `probes/u7/check-records.mjs:145` filters only MCP calls to that server, so it cannot establish whether text or a built-in tool preceded `next`, nor reliably associate every call with the post-transition `Continue.` decision. The documented denominator includes no-call runs; in particular, two resume/no-hook runs had a disconnected tool. Capture a timestamped post-transition decision trace covering all relevant actions and distinguish unavailable-tool runs from behavioral negatives.

- `docs/evidence/ultra-126/PROBE.md:417` — [warning; blocking]: The with-hook rates and injection excerpts concern the **earlier hook**, not the repaired hook at this HEAD. The document states that limitation accurately, but those rates do not satisfy a current-hook behavioral validation. Rerun the P4 cells against the repaired hook under the required configuration before clearing the lane.

- `docs/evidence/ultra-126/probes/u7/check-records.mjs:66` — [warning; blocking]: For TUI cells the checker accepts an aggregate `meta.models` list containing Haiku; it does not tie a model receipt to the specific post-transition turn. For example, `p4-resume-hook-r1.meta.json` contains an aggregate model list and assistant-message count, rather than a per-turn model receipt. Preserve or produce a sanitized, session-linked receipt for the relevant turns, or label model identity as an observation rather than verified per-turn evidence.

## Observed command outcomes

- `git rev-parse HEAD`: `8b668eae649a1a8798700dd60271de2c471fc224`.
- Requested checker pipeline: **Node exit 0; `cmp` exit 0**, checked separately via `PIPESTATUS`. This establishes output reproducibility, not every claim’s provenance.
- Independent bounded count of the server-visible P4 first calls reproduced **0/5, 0/5, 3/5, 5/5**, in the documented cell order. The `Continue.` prompt was visible in 19 of 20 pane captures; the missing capture is identified as an observation in the row.
- Independent bounded inspection found `charter-excluded` RPC results for all six P3 attempts and the P5 post-auto-compaction attempt. This establishes those recorded refusals, not an unobserved filesystem outcome.
- Historic P6 operator-channel claims and the earlier-hook P4 observations are explicitly version- or hook-bounded in the documentation.

## Verification Limits

No Vitest, live model calls, edits, or branch changes were performed. The fresh-config authentication failure and absence of repaired-hook rate reruns **block the lane**, rather than demonstrating a product failure. The full test run and implementation review belong to the separate code reviewer. The worktree had a pre-existing untracked `.pi/` directory.
