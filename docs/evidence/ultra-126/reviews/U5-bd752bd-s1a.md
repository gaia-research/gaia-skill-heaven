# Review U5-bd752bd-s1a (Slice S1a: gate.ts + 400-skill catalog audit)

- **Reviewed SHA:** `bd752bd7ba16cc34dcf95b69516c77a562340e1e`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Exit code:** 0

## Status
issues_found

## Verdict
CHANGES REQUIRED

## Findings
- `packages/skill-summon/src/campaign/gate.ts:718` - **warning**: `CLAUSE_SPLIT_RE` splits on every period before the T8 expressions run, so the explicit `x\.com` and `fly\.io` alternatives can never match. Runtime probes classified both `Post to x.com` and `Deploy to fly.io` as `null`, potentially allowing automatic summons for these publish-class actions. Preserve periods within hostnames when splitting clauses and add regression tests for both domains.

## Coverage
Read in full: `gate.ts`, `u5-s1a-repair-curr.diff`, and `catalog-400-p1.txt` through `catalog-400-p3.txt` (400 rows).

## Verification
- HEAD: `bd752bd7ba16cc34dcf95b69516c77a562340e1e`.
- Repair diff compared byte-for-byte against `git diff c9e485f...bd752bd -- packages/`: matched.
- `npm run typecheck`: passed.
- Focused fixed-session Vitest command: **2 files, 17 tests passed**.
- Eight runtime probes: the two domain cases returned `null`; the six prior-repair and named upload/export cases returned their expected classifications.

## Verification Limits
The exact 400-row correspondence check against the index and review map was not run. The runtime probes did not exhaust all coordinated and gerund-object variants. Non-gate `src/` diffs are assigned to S1b; the test audit and full dual-mode `npm test` suites are assigned to S2.

Blocking findings: yes
