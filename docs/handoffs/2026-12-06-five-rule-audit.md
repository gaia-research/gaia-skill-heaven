# Handoff: five-rule audit, gaia-skill-heaven (2026-12-06)

Campaign umbrella: gaia-research/gaia-skill-tree#2668. Audit issue: #312 (refs only).
Baseline: `2d8530f` (default branch tip). Branch: `ccr-3de282f5-mnhd9g`.

## Findings addressed

### F1 (rule 1, local-gap, material): the site and plugin contract doc claimed one MCP tool

The bundled MCP ships two tools, `summon` and `campaign` (#256, 2026-11-24), but present-tense copy still said one.

Reproduction (verified before fixing): `node plugins/skill-heaven/mcp/skill-summon.mjs` over stdio, with a temp `HOME`, `initialize`, `notifications/initialized`, `tools/list` returned `[ 'summon', 'campaign' ]`. The one-tool wording was in `packages/site/src/release.ts` (SHIPPED `mcp`), `docs/AGENT-PLUGIN.md` and `docs/RELEASE-ACCEPTANCE.md`. `test/site-truth.test.ts` passed regardless, because it is keyed to the plugin version (still 0.1.3).

## Implementation

- `packages/site/src/release.ts`, SHIPPED `mcp`: the claim now says "a single bundled stdio server with two tools, summon and campaign". The proof line keeps the dated clean-install fact (one MCP server, no rebuild diff). It also says the acceptance gate now pins the exact tool list and that the 0.1.3 receipt predates `campaign` and records one tool, so the dated figure is not presented as current.
- `docs/AGENT-PLUGIN.md`: the heading "One line, five user-facing surfaces, one tool" became "... one server". The "No second MCP tool is needed" sentence now says the rung commands are not MCP tools and the server exposes `summon` and `campaign`. "What the MCP exposes" now says two tools, points at `EXPECTED_MCP_TOOLS`, and gains a `campaign` bullet. The bullet describes it from the tool's own description (ops plan/approve/step/widen/status; reference data; grants nothing; supervised run still to come, #126).
- `docs/RELEASE-ACCEPTANCE.md`: the phase-4 row now says the exact tool list (`summon`, `campaign`). The phase-5 row also said "one MCP tool"; it had the same staleness, so it now says the exact allowlist. This is a small extension beyond the brief's phase-4 row and matches `scripts/release-acceptance.mjs` (`EXPECTED_LIVE_MCP_TOOLS`).
- `test/site-truth.test.ts`: new test "names every bundled MCP tool the release gate expects (#312)". It imports `EXPECTED_MCP_TOOLS` from `scripts/release-acceptance.mjs` and asserts that the SHIPPED `mcp` claim and `docs/AGENT-PLUGIN.md` name every tool. When the list has more than one entry, it also asserts that neither says "one/single/1 tool".
- Left unchanged on purpose: the dated receipt in `docs/RELEASE-ACCEPTANCE.md` (the check-mark transcripts) and `RECEIPT.groups` in `release.ts` (including "Exactly one tool, summon." and "One MCP server (connected) and one MCP tool"). They are historical records of the 0.1.3 run.

No site styling or layout was touched (factual correction inside existing blocks).

## Validation evidence

| Command | Result |
| --- | --- |
| `npx vitest run test/site-truth.test.ts` (with fix) | exit 0, 13/13 passed |
| Same, with copy/doc changes stashed and the new test kept (pre-fix) | 1 failed: "SHIPPED mcp claim does not name the `campaign` tool"; 12 passed |
| Same, with `EXPECTED_MCP_TOOLS` temporarily set to `["summon","campaign","audit"]` (reverted afterwards) | 1 failed: "SHIPPED mcp claim does not name the `audit` tool" |
| `npm run typecheck` | exit 0 |
| `npm run -w @gaia-skill-heaven/site build` | exit 0, built in 1.93s (only the usual >500 kB chunk warning) |
| `grep -nE 'one tool\|single bundled stdio server with one tool' packages/site/src/release.ts docs/AGENT-PLUGIN.md` | only two hits remain, both deliberate: the dated-receipt sentence in the SHIPPED proof ("records one tool") and the historical `RECEIPT.groups` line 217. No present-tense claim remains. |
| `npm test` | 2192 passed, 8 failed, 1 skipped (3 files). The same 8 fail on the untouched baseline (`git stash`, then the 3 files: 8 failed, 14 passed). They are `test/installer-epilogue.test.ts`, `test/installer-onboarding.test.ts` and `packages/skill-summon/test/hermetic-session-env.test.ts`. Six show `rm: command not found` (restricted PATH in this sandbox). Not caused by this change; CI should run them in a normal environment. |

## Real usage

- Ran the real bundled MCP server over stdio (temp `HOME`): tools/list returned `['summon','campaign']`.
- Built the site, served it with `vite preview`, and rendered `#/live` in headless Chromium (Playwright from the global install). The page text now reads "a single bundled stdio server with two tools, summon and campaign ..." and the evidence line carries the dated-receipt qualifier.

## Findings not addressed

None; F1 was the only finding in the brief and it reproduced.

## Limitations

- The receipt-based figures (RECEIPT, receipt transcripts) were not re-run; a fresh acceptance run against current main is the owner's call and would supersede the "predates campaign" wording.
- The new test checks the SHIPPED `mcp` claim and `AGENT-PLUGIN.md`. It does not check `RELEASE-ACCEPTANCE.md` prose (that file mixes historical receipts with present-tense tables, so a blanket check would be wrong).
- The 8 sandbox-only baseline failures above were not investigated further.

## Owner decisions

- Whether to re-run `scripts/release-acceptance.mjs` on main and record a new receipt (would let the SHIPPED proof drop the "predates campaign" sentence).
- Nothing else is gated: no frontend structure, styling or message changes.

Independent review: pending (separate reviewer, recorded by campaign lead).
