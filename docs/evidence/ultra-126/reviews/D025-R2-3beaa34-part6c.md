# Historical review D025-R2-3beaa34-part6c

- Reviewed SHA: `3beaa345bb3890e761e22b94a4da9b07da992cd5`
- Reviewer: `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- Runner: `completed` (exit `0`)
- Blocking findings: yes
- Historical run; does not clear the takeover HEAD.

---

## Status
issues_found

## Findings
- `packages/skill-summon/src/campaign/render.ts:930` - **warning**: `displayUnplannedField` starts with `displayField`, which does not escape literal backslashes or quotes. Consequently, the quoted result is not losslessly decodable: an ID containing a literal `\u0072` can be interpreted as `r`, and an ID containing `"` can break out of the quoted field. Use a lossless string encoder that escapes backslashes and quotes before inserting the authority-neutralizing Unicode escapes; add round-trip tests for both characters.

- `packages/skill-summon/src/campaign/ops/report.ts:278` - **warning**: The retrieval-refusal path rebuilds the digest after appending a unit event without passing the unshown unplanned summons. The successful report response therefore temporarily omits them even though they remain in the trace. Pass `collectUnshownUnplannedSummons(store.trace)` as in the other report paths, and test the returned digest after a retrieval refusal.

## Verification Limits
This was a static review; tests were not run. The full operator and U5 test files exceeded the read-output limit, so their remaining portions were not exhaustively inspected.

Blocking findings: yes
