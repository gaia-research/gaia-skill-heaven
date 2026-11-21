# Review U5-4cdaa9e

- **Reviewed SHA:** `4cdaa9e984a5e5daa7adeeea91128d0da70646d1`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Exit code:** 0

## Status
issues_found

## Verdict
CHANGES REQUIRED

## Findings

- `packages/skill-summon/src/campaign/gate.ts:352` - **critical**: The committed catalog still contains an unblocked external-publishing skill. `ruvnet/github-code-review` has `invocation: "any"` and describes automating GitHub reviews, including inline comments and review assignments. It is absent from the committed deny-list, and its catalog fields do not match the external-publish regex, so an automatic campaign summon can pass the publish-class check. Add reviewed coverage for this skill and a regression test; re-audit the remaining catalog for comparable external writes.

## Previous Findings Assessment

1. **Excluded-skill elicitation:** Closed. The server independently checks charter exclusion before scheduling elicitation, with tests for excluded human-led and publish-class skills.
2. **Catalog external writes:** Not fully closed. The reported attendee-export example is now covered, but the GitHub review example above remains unblocked.
3. **Absent-campaign race:** Closed on the inspected path. The campaign claim is acquired before checking for the directory and held through the callback; the targeted tests cover claim holding and concurrent campaign creation.

## Verification

- Confirmed HEAD: `4cdaa9e984a5e5daa7adeeea91128d0da70646d1`.
- `npm run typecheck`: passed.
- Fixed-session targeted suite: **11 files, 249 tests passed**.
- Standalone full suite: **123 files passed, 1 failed, 1 skipped; 2,976 tests passed, 1 failed, 1 skipped**. The installer marketplace-clone test timed out at its 20-second limit.
- `npm run build:mcp` and bundle diff: passed; bundle matches.
- `git diff --check`: passed. Neither forbidden-string search found a match in changed files.
- Working tree: only the pre-existing untracked `graft/`.

## Verification Limits

The full suite is not green due to the timeout; its cause was not established. Previously reviewed base files and tests received selective rather than exhaustive inspection. The catalog finding establishes a remaining miss, but this pass does not establish complete classification of every catalog entry. Standing dose 1098 was not independently remeasured.

Blocking findings: yes
