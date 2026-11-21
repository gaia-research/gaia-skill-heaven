# Historical review D025-R2-2b3fb5c-part3a

- Reviewed SHA: `2b3fb5cd7aa4fff259927155736f43b340338719`
- Reviewer: `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- Runner: `completed` (exit `0`)
- Blocking findings: yes
- Historical run; does not clear the takeover HEAD.

---

## Status
issues_found

## Findings
- `packages/skill-summon/src/campaign/operator.ts:827` - warning: Amendment deduplicates acceptance commands with `new Set`, so entering the same command twice silently removes an occurrence. Repeated commands can be intentional. Preserve the parsed array as entered, and add a test covering duplicates.

## Verification Limits
Reviewed the specified code paths statically; tests were not run. The rendering path preserves command text apart from control-character escaping, and amendment parsing splits string input on newlines rather than commas. The amended commands are included in the recomputed charter digest.

Blocking findings: yes
